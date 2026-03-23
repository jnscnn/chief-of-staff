/**
 * Proactive tests for M1.1 Tiered Memory + M1.2 Recall-Frequency Promotion.
 *
 * ⚠️  These tests are written against the *spec* (trinity-unified-roadmap M1.1-1.2)
 *     before the implementation module `tiered-memory.ts` exists.
 *     Expect minor API adjustments once implementation lands.
 *
 * Assumed API surface:
 *   buildCoreContextBlock()  → CoreContextBlock { text, tokenEstimate, sections }
 *   estimateTokens(text)     → number
 *   compactWorkingMemory(messages, maxTokens) → Message[]
 *   searchLongTermMemory(query) → EntityCatalogRecord[]
 *   recordEntityRecall(canonicalId) → void
 *   getEntitiesAboveRecallThreshold(threshold) → EntityCatalogRecord[]
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-tiered-memory-"));

type StoreDbModule = typeof import("./db.js");
type WorkContextModule = typeof import("./work-context.js");
type TieredMemoryModule = typeof import("./tiered-memory.js");

let storeDb: StoreDbModule;
let workContext: WorkContextModule;
let tieredMemory: TieredMemoryModule;

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("./db.js");
  workContext = await import("./work-context.js");
  tieredMemory = await import("./tiered-memory.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM entity_catalog;
    DELETE FROM contacts;
    DELETE FROM accounts;
    DELETE FROM workstreams;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function seedWorkstream(name: string, priority: "critical" | "high" | "normal" = "high"): void {
  workContext.upsertWorkstream({
    account_id: null,
    name,
    status: "active",
    priority,
    deadline: null,
    health_score: 7,
    metadata_json: null,
  });
}

function seedContact(name: string, priority: "critical" | "high" | "normal" = "high"): void {
  workContext.upsertContact({
    name,
    email: `${name.toLowerCase().replace(/\s/g, ".")}@example.com`,
    account_id: null,
    role: "customer",
    relationship: "champion",
    priority,
    last_interaction: new Date().toISOString(),
    notes: null,
    metadata_json: null,
  });
}

function seedEntity(canonicalId: string, title: string, type: "note" | "task" | "email" = "note"): void {
  storeDb.upsertEntityCatalogRecord({
    canonicalId,
    entityType: type,
    sourceSystem: "obsidian",
    sourceKey: canonicalId,
    title,
    summary: `Summary for ${title}`,
    fingerprint: undefined,
    metadataJson: undefined,
  });
}

// ─── M1.1: Tiered Memory — Core Context Block ────────────────────────────────

describe("M1.1 buildCoreContextBlock", () => {
  test("core context block includes user profile section", () => {
    const block = tieredMemory.buildCoreContextBlock();

    assert.ok(block.sections.userProfile.length > 0, "userProfile section should be non-empty");
    assert.ok(block.text.includes(block.sections.userProfile), "full text should include userProfile section");
  });

  test("core context block includes active workstreams", () => {
    seedWorkstream("Q3 Migration");
    seedWorkstream("Customer Onboarding");

    const block = tieredMemory.buildCoreContextBlock();

    assert.ok(block.sections.activeWorkstreams.includes("Q3 Migration"), "should mention Q3 Migration workstream");
    assert.ok(block.sections.activeWorkstreams.includes("Customer Onboarding"), "should mention Customer Onboarding workstream");
  });

  test("core context block includes critical contacts", () => {
    seedContact("Alice Champion", "critical");
    seedContact("Bob Champion", "high");

    const block = tieredMemory.buildCoreContextBlock();

    assert.ok(block.sections.criticalContacts.includes("Alice Champion"), "should mention critical contact Alice");
  });

  test("core context block omits low-priority contacts from core", () => {
    seedContact("LowPri Contact", "normal");

    const block = tieredMemory.buildCoreContextBlock();

    // Normal-priority contacts stay in long-term, not core context
    assert.ok(!block.sections.criticalContacts.includes("LowPri Contact"), "should not include normal-priority contact in core");
  });

  test("core context block token estimate stays within ~2000 token limit", () => {
    // Seed enough data to stress the limit
    for (let i = 0; i < 20; i++) {
      seedWorkstream(`Workstream ${i}`, "high");
      seedContact(`Contact ${i}`, "critical");
    }

    const block = tieredMemory.buildCoreContextBlock();

    // ~2000 tokens ≈ 8000 chars at ~4 chars/token; allow ±20% headroom
    assert.ok(
      block.tokenEstimate <= 2400,
      `Core context should stay within ~2000 tokens, got ${block.tokenEstimate}`,
    );
  });

  test("estimateTokens returns a positive integer for non-empty text", () => {
    const estimate = tieredMemory.estimateTokens("Hello, this is a short sentence.");
    assert.ok(estimate > 0, "token estimate should be positive");
    assert.ok(Number.isInteger(estimate), "token estimate should be an integer");
  });

  test("estimateTokens returns 0 for empty string", () => {
    assert.equal(tieredMemory.estimateTokens(""), 0);
  });
});

// ─── M1.1: Working Memory Compaction ─────────────────────────────────────────

describe("M1.1 compactWorkingMemory", () => {
  test("returns messages unchanged when total tokens are below limit", () => {
    const messages = [
      { role: "user", content: "Hello Max" },
      { role: "assistant", content: "Good morning!" },
    ];
    const compacted = tieredMemory.compactWorkingMemory(messages, 2000);
    assert.deepEqual(compacted, messages);
  });

  test("compacts messages when total tokens exceed maxTokens", () => {
    // Generate a history that exceeds a small token budget
    const longContent = "x".repeat(500); // ~125 tokens each
    const messages = Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `Message ${i}: ${longContent}`,
    }));

    const totalBefore = messages.reduce((sum, m) => sum + tieredMemory.estimateTokens(m.content), 0);
    const limit = Math.floor(totalBefore / 2);

    const compacted = tieredMemory.compactWorkingMemory(messages, limit);
    const totalAfter = compacted.reduce((sum, m) => sum + tieredMemory.estimateTokens(m.content), 0);

    assert.ok(compacted.length < messages.length, "should have fewer messages after compaction");
    assert.ok(totalAfter <= limit, `compacted tokens (${totalAfter}) should be within limit (${limit})`);
  });

  test("always preserves the most recent messages during compaction", () => {
    const longContent = "a".repeat(1000);
    const messages = [
      { role: "user", content: `Old message: ${longContent}` },
      { role: "assistant", content: `Old reply: ${longContent}` },
      { role: "user", content: "Recent question" },
      { role: "assistant", content: "Recent answer" },
    ];

    const compacted = tieredMemory.compactWorkingMemory(messages, 100);

    const lastTwo = messages.slice(-2);
    assert.ok(
      compacted.some(m => m.content === "Recent question"),
      "should preserve the most recent user message",
    );
    assert.ok(
      compacted.some(m => m.content === "Recent answer"),
      "should preserve the most recent assistant message",
    );
  });

  test("returns empty array when called with empty messages", () => {
    const compacted = tieredMemory.compactWorkingMemory([], 2000);
    assert.deepEqual(compacted, []);
  });
});

// ─── M1.1: Long-Term Memory Search ───────────────────────────────────────────

describe("M1.1 searchLongTermMemory", () => {
  test("returns matching entities by title keyword", () => {
    seedEntity("note:v1:abc", "QBR Preparation Notes");
    seedEntity("note:v1:def", "Weekly team sync");

    const results = tieredMemory.searchLongTermMemory("QBR");

    assert.ok(results.length >= 1, "should return at least one match");
    assert.ok(results.some(r => r.title?.includes("QBR")), "should include QBR entity");
  });

  test("returns empty array when no entities match the query", () => {
    seedEntity("note:v1:xyz", "Unrelated Note");

    const results = tieredMemory.searchLongTermMemory("completely-unknown-xyz-term-12345");
    assert.deepEqual(results, []);
  });

  test("search is case-insensitive", () => {
    seedEntity("note:v1:case", "Customer Escalation Debrief");

    const upperResults = tieredMemory.searchLongTermMemory("CUSTOMER");
    const lowerResults = tieredMemory.searchLongTermMemory("customer");

    assert.ok(upperResults.length > 0, "uppercase search should return results");
    assert.ok(lowerResults.length > 0, "lowercase search should return results");
    assert.equal(upperResults.length, lowerResults.length, "case should not affect result count");
  });

  test("search also matches entity summaries", () => {
    // The entity title doesn't contain 'migration', but the summary does
    storeDb.upsertEntityCatalogRecord({
      canonicalId: "note:v1:summ",
      entityType: "note",
      sourceSystem: "obsidian",
      sourceKey: "note:v1:summ",
      title: "Project Alpha Update",
      summary: "Details about the database migration timeline.",
      fingerprint: undefined,
      metadataJson: null,
    });

    const results = tieredMemory.searchLongTermMemory("migration");
    assert.ok(results.some(r => r.canonicalId === "note:v1:summ"), "should match on summary field");
  });
});

// ─── M1.2: Recall-Frequency Promotion ────────────────────────────────────────

describe("M1.2 recordEntityRecall", () => {
  test("recall_count increments on each call to recordEntityRecall", () => {
    seedEntity("note:v1:recall", "Recall Target Note");

    tieredMemory.recordEntityRecall("note:v1:recall");
    tieredMemory.recordEntityRecall("note:v1:recall");

    const count = tieredMemory.getEntityRecallCount("note:v1:recall");
    assert.equal(count, 2, "recall_count should be 2 after two recalls");
  });

  test("recordEntityRecall on a non-existent entity does not throw", () => {
    assert.doesNotThrow(() => {
      tieredMemory.recordEntityRecall("note:v1:ghost-entity");
    });
  });

  test("getEntityRecallCount returns 0 for never-recalled entity", () => {
    seedEntity("note:v1:fresh", "Fresh Entity");
    const count = tieredMemory.getEntityRecallCount("note:v1:fresh");
    assert.equal(count, 0);
  });
});

describe("M1.2 getEntitiesAboveRecallThreshold", () => {
  test("returns entities with recall_count >= threshold", () => {
    seedEntity("note:v1:hot", "Hot Entity");
    seedEntity("note:v1:cold", "Cold Entity");

    // Recall "hot" entity 3 times (meets threshold=3)
    tieredMemory.recordEntityRecall("note:v1:hot");
    tieredMemory.recordEntityRecall("note:v1:hot");
    tieredMemory.recordEntityRecall("note:v1:hot");
    // Recall "cold" entity only once (below threshold=3)
    tieredMemory.recordEntityRecall("note:v1:cold");

    const promoted = tieredMemory.getEntitiesAboveRecallThreshold(3);

    assert.ok(promoted.some(e => e.canonicalId === "note:v1:hot"), "hot entity should be above threshold");
    assert.ok(!promoted.some(e => e.canonicalId === "note:v1:cold"), "cold entity should not exceed threshold");
  });

  test("entity with exactly threshold recall_count is included", () => {
    seedEntity("note:v1:exact", "Exact Threshold Entity");
    tieredMemory.recordEntityRecall("note:v1:exact");
    tieredMemory.recordEntityRecall("note:v1:exact");
    tieredMemory.recordEntityRecall("note:v1:exact");

    const promoted = tieredMemory.getEntitiesAboveRecallThreshold(3);
    assert.ok(promoted.some(e => e.canonicalId === "note:v1:exact"), "entity at exact threshold should be included");
  });

  test("entities below threshold remain in long-term only and are not returned", () => {
    seedEntity("note:v1:below", "Below Threshold Entity");
    tieredMemory.recordEntityRecall("note:v1:below");
    tieredMemory.recordEntityRecall("note:v1:below");

    const promoted = tieredMemory.getEntitiesAboveRecallThreshold(3);
    assert.ok(!promoted.some(e => e.canonicalId === "note:v1:below"), "entity with count=2 should not reach threshold=3");
  });

  test("returns empty array when no entities exceed threshold", () => {
    seedEntity("note:v1:zero", "Zero Recall Entity");

    const promoted = tieredMemory.getEntitiesAboveRecallThreshold(3);
    assert.deepEqual(promoted, []);
  });
});
