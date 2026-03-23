/**
 * Proactive tests for M1.3 Session Reflections.
 *
 * ⚠️  These tests are written against the *spec* (trinity-unified-roadmap M1.3)
 *     before the implementation module `session-reflections.ts` exists.
 *     Expect minor API adjustments once implementation lands.
 *
 * Assumed API surface:
 *   extractSessionLearnings(workflowOutput)   → SessionLearning[]
 *   upsertSessionLearnings(learnings)          → void   (writes to entity_catalog)
 *   deduplicateLearnings(learnings)            → SessionLearning[]
 *
 * Assumed types:
 *   SessionLearning {
 *     type: string;           // e.g. "preference", "fact", "workflow-insight"
 *     content: string;        // the extracted learning text
 *     entityType: EntityCatalogType;   // maps to entity_catalog.entity_type
 *     fingerprint: string;    // SHA-based dedup key derived from content
 *   }
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-session-reflections-"));

type StoreDbModule = typeof import("./db.js");
type SessionReflectionsModule = typeof import("./session-reflections.js");

let storeDb: StoreDbModule;
let sessionReflections: SessionReflectionsModule;

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("./db.js");
  sessionReflections = await import("./session-reflections.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`DELETE FROM entity_catalog;`);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Build a realistic workflow output that contains structured learning signals. */
function makeWorkflowOutput(overrides: Partial<{
  preference: string;
  insight: string;
  fact: string;
}> = {}): string {
  const { preference, insight, fact } = {
    preference: "User prefers concise Telegram messages, no more than 3 bullet points.",
    insight: "morning-briefing workflow completes faster when calendar data is pre-fetched.",
    fact: "Contoso renewal deadline is end of Q3 2026.",
    ...overrides,
  };
  return `
## Workflow Completed: morning-briefing

**Result:** Success

**Learnings detected:**
- [preference] ${preference}
- [workflow-insight] ${insight}
- [fact] ${fact}

All tasks dispatched.
  `.trim();
}

// ─── M1.3: Learning Extraction ───────────────────────────────────────────────

describe("M1.3 extractSessionLearnings", () => {
  test("returns structured learnings from a workflow output", () => {
    const output = makeWorkflowOutput();
    const learnings = sessionReflections.extractSessionLearnings(output);

    assert.ok(Array.isArray(learnings), "should return an array");
    assert.ok(learnings.length >= 1, "should extract at least one learning");
  });

  test("each learning has required fields: type, content, entityType, fingerprint", () => {
    const output = makeWorkflowOutput();
    const learnings = sessionReflections.extractSessionLearnings(output);

    for (const learning of learnings) {
      assert.ok(typeof learning.type === "string" && learning.type.length > 0, `learning.type should be a non-empty string, got: ${JSON.stringify(learning.type)}`);
      assert.ok(typeof learning.content === "string" && learning.content.length > 0, `learning.content should be a non-empty string`);
      assert.ok(typeof learning.entityType === "string" && learning.entityType.length > 0, `learning.entityType should be a non-empty string`);
      assert.ok(typeof learning.fingerprint === "string" && learning.fingerprint.length > 0, `learning.fingerprint should be a non-empty string`);
    }
  });

  test("extracts a 'preference' type learning when output contains preference signal", () => {
    const output = makeWorkflowOutput({
      preference: "User wants briefing delivered before 8 AM.",
    });
    const learnings = sessionReflections.extractSessionLearnings(output);
    const pref = learnings.find(l => l.type === "preference");

    assert.ok(pref, "should find a learning with type='preference'");
    assert.ok(
      pref.content.includes("briefing") || pref.content.includes("8 AM"),
      "preference learning should reflect the extracted content",
    );
  });

  test("extracts a 'fact' type learning when output contains fact signal", () => {
    const output = makeWorkflowOutput({
      fact: "Contoso renewal deadline is end of Q3 2026.",
    });
    const learnings = sessionReflections.extractSessionLearnings(output);
    const fact = learnings.find(l => l.type === "fact");

    assert.ok(fact, "should find a learning with type='fact'");
    assert.ok(fact.content.includes("Contoso") || fact.content.includes("Q3 2026"));
  });

  test("extracts a 'workflow-insight' type learning", () => {
    const output = makeWorkflowOutput({
      insight: "inbox-triage runs more reliably after graph-refresh completes.",
    });
    const learnings = sessionReflections.extractSessionLearnings(output);
    const insight = learnings.find(l => l.type === "workflow-insight");

    assert.ok(insight, "should find a learning with type='workflow-insight'");
  });

  test("returns empty array for workflow output with no detectable learnings", () => {
    const output = "Workflow completed. No new information.";
    const learnings = sessionReflections.extractSessionLearnings(output);
    assert.deepEqual(learnings, []);
  });
});

// ─── M1.3: Upsert to Entity Catalog ──────────────────────────────────────────

describe("M1.3 upsertSessionLearnings", () => {
  test("learnings are persisted to entity_catalog", () => {
    const output = makeWorkflowOutput({
      preference: "User wants no emoji in Telegram briefings.",
    });
    const learnings = sessionReflections.extractSessionLearnings(output);
    assert.ok(learnings.length > 0, "precondition: must have learnings to upsert");

    sessionReflections.upsertSessionLearnings(learnings);

    const db = storeDb.getDb();
    const rows = db.prepare("SELECT * FROM entity_catalog WHERE source_system = 'session-reflection'").all();
    assert.ok(rows.length >= 1, "at least one entity_catalog row should be written");
  });

  test("learning entity_type maps to a valid entity_catalog type", () => {
    const output = makeWorkflowOutput();
    const learnings = sessionReflections.extractSessionLearnings(output);
    sessionReflections.upsertSessionLearnings(learnings);

    const db = storeDb.getDb();
    const rows = db.prepare("SELECT entity_type FROM entity_catalog WHERE source_system = 'session-reflection'").all() as Array<{ entity_type: string }>;
    const validTypes = new Set(["email", "task", "meeting", "note", "document"]);

    for (const row of rows) {
      assert.ok(validTypes.has(row.entity_type), `entity_type '${row.entity_type}' must be a valid EntityCatalogType`);
    }
  });

  test("upserting the same learning twice does not create duplicate rows", () => {
    const output = makeWorkflowOutput({
      preference: "Same preference for dedup test.",
    });
    const learnings = sessionReflections.extractSessionLearnings(output);
    const targetLearning = learnings.find(l => l.type === "preference");
    assert.ok(targetLearning, "precondition: preference learning found");

    sessionReflections.upsertSessionLearnings([targetLearning]);
    sessionReflections.upsertSessionLearnings([targetLearning]);

    const db = storeDb.getDb();
    const rows = db.prepare(
      "SELECT * FROM entity_catalog WHERE canonical_id = ?",
    ).all(targetLearning.fingerprint) as unknown[];

    assert.equal(rows.length, 1, "upserting the same learning twice should result in exactly one row");
  });

  test("upsertSessionLearnings with empty array does not throw", () => {
    assert.doesNotThrow(() => {
      sessionReflections.upsertSessionLearnings([]);
    });
  });
});

// ─── M1.3: Deduplication ─────────────────────────────────────────────────────

describe("M1.3 deduplicateLearnings", () => {
  test("removes exact duplicate learnings by fingerprint", () => {
    const learning = {
      type: "preference",
      content: "Prefer short messages.",
      entityType: "note" as const,
      fingerprint: "fp-abc123",
    };
    const duplicates = [learning, { ...learning }, { ...learning }];

    const deduped = sessionReflections.deduplicateLearnings(duplicates);
    assert.equal(deduped.length, 1, "should collapse 3 identical learnings to 1");
    assert.equal(deduped[0].fingerprint, "fp-abc123");
  });

  test("keeps learnings with distinct fingerprints", () => {
    const learnings = [
      { type: "fact", content: "Fact A", entityType: "note" as const, fingerprint: "fp-1" },
      { type: "fact", content: "Fact B", entityType: "note" as const, fingerprint: "fp-2" },
      { type: "preference", content: "Pref C", entityType: "note" as const, fingerprint: "fp-3" },
    ];

    const deduped = sessionReflections.deduplicateLearnings(learnings);
    assert.equal(deduped.length, 3, "should keep all 3 learnings with distinct fingerprints");
  });

  test("returns empty array when input is empty", () => {
    const deduped = sessionReflections.deduplicateLearnings([]);
    assert.deepEqual(deduped, []);
  });

  test("deduplication preserves first occurrence when duplicates exist", () => {
    const first = { type: "fact", content: "Original content", entityType: "note" as const, fingerprint: "fp-dup" };
    const second = { type: "fact", content: "Modified content same key", entityType: "note" as const, fingerprint: "fp-dup" };

    const deduped = sessionReflections.deduplicateLearnings([first, second]);
    assert.equal(deduped.length, 1);
    assert.equal(deduped[0].content, "Original content", "should keep the first occurrence");
  });
});
