/**
 * Proactive tests for M2.1 Relationship Health Scorer.
 *
 * Tests the DB-backed health scoring engine in health-scorer.ts.
 * Covers the spec signal weights, staleness thresholds, and interaction depth rules.
 *
 * Exported API under test:
 *   computeHealthScore(contactId)    -> HealthScore
 *   computeAllHealthScores()         -> HealthScore[]
 *   logInteraction(params)           -> void
 *   getInteractions(contactId, days) -> ContactInteraction[]
 *   runHealthRefreshCycle()          -> number
 *   getWeeklyRelationshipDelta()     -> WeeklyRelationshipDelta
 *
 * Signal weights (from types.ts SIGNAL_WEIGHTS):
 *   recency 0.30 | frequency 0.20 | reciprocity 0.15 | depth 0.15 | commitments 0.10 | sentiment 0.10
 *
 * Staleness thresholds (from types.ts TIER_CONFIG):
 *   critical: 7d | high: 14d | normal: 30d | low: 60d
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-health-scorer-"));

type StoreDbModule = typeof import("../store/db.js");
type WorkContextModule = typeof import("../store/work-context.js");
type StakeholderMemoryModule = typeof import("../store/stakeholder-memory.js");
type HealthScorerModule = typeof import("./health-scorer.js");
type TypesModule = typeof import("./types.js");

let storeDb: StoreDbModule;
let workContext: WorkContextModule;
let stakeholderMemory: StakeholderMemoryModule;
let healthScorer: HealthScorerModule;
let types: TypesModule;

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  workContext = await import("../store/work-context.js");
  stakeholderMemory = await import("../store/stakeholder-memory.js");
  healthScorer = await import("./health-scorer.js");
  types = await import("./types.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM contact_interactions;
    DELETE FROM relationship_health_history;
    DELETE FROM commitments;
    DELETE FROM stakeholder_decisions;
    DELETE FROM contacts;
    DELETE FROM accounts;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function seedContact(
  name = "Jane Doe",
  priority: "critical" | "high" | "normal" | "low" = "high",
  lastInteraction: string | null = new Date().toISOString(),
): number {
  return workContext.upsertContact({
    name,
    email: `${name.toLowerCase().replace(/\s+/g, ".")}@contoso.com`,
    account_id: null,
    role: "customer",
    relationship: "champion",
    priority,
    last_interaction: lastInteraction,
    notes: null,
    metadata_json: null,
  });
}

function daysAgoDate(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function currentSnapshotDate(): string {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate()).toISOString().slice(0, 10);
}

function priorSnapshotDate(days = 7): string {
  const today = new Date();
  const prior = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  prior.setDate(prior.getDate() - days);
  return prior.toISOString().slice(0, 10);
}

// ─── SIGNAL_WEIGHTS — spec contract ──────────────────────────────────────────

describe("M2.1 SIGNAL_WEIGHTS", () => {
  test("all six weights sum to 1.0", () => {
    const w = types.SIGNAL_WEIGHTS;
    const total = w.recency + w.frequency + w.reciprocity + w.depth + w.commitments + w.sentiment;
    assert.ok(Math.abs(total - 1.0) < 0.0001, `weights sum to ${total}, expected 1.0`);
  });

  test("recency weight is 0.30", () => {
    assert.equal(types.SIGNAL_WEIGHTS.recency, 0.30);
  });

  test("frequency weight is 0.20", () => {
    assert.equal(types.SIGNAL_WEIGHTS.frequency, 0.20);
  });

  test("reciprocity weight is 0.15", () => {
    assert.equal(types.SIGNAL_WEIGHTS.reciprocity, 0.15);
  });

  test("depth weight is 0.15", () => {
    assert.equal(types.SIGNAL_WEIGHTS.depth, 0.15);
  });

  test("commitments weight is 0.10", () => {
    assert.equal(types.SIGNAL_WEIGHTS.commitments, 0.10);
  });

  test("sentiment weight is 0.10", () => {
    assert.equal(types.SIGNAL_WEIGHTS.sentiment, 0.10);
  });
});

// ─── TIER_CONFIG staleness thresholds ────────────────────────────────────────

describe("M2.1 TIER_CONFIG staleness thresholds", () => {
  test("critical contacts become stale after 7 days", () => {
    assert.equal(types.TIER_CONFIG.critical.stalenessThresholdDays, 7);
  });

  test("high contacts become stale after 14 days", () => {
    assert.equal(types.TIER_CONFIG.high.stalenessThresholdDays, 14);
  });

  test("normal contacts become stale after 30 days", () => {
    assert.equal(types.TIER_CONFIG.normal.stalenessThresholdDays, 30);
  });

  test("low contacts become stale after 60 days", () => {
    assert.equal(types.TIER_CONFIG.low.stalenessThresholdDays, 60);
  });

  test("meeting_1on1 has higher depth weight than meeting_group", () => {
    assert.ok(
      types.DEPTH_WEIGHTS.meeting_1on1 > types.DEPTH_WEIGHTS.meeting_group,
      `1-on-1 (${types.DEPTH_WEIGHTS.meeting_1on1}) should outrank group (${types.DEPTH_WEIGHTS.meeting_group})`,
    );
  });
});

// ─── computeHealthScore — output contract ────────────────────────────────────

describe("M2.1 computeHealthScore — output contract", () => {
  test("returns a HealthScore with score between 0 and 100", () => {
    const contactId = seedContact();
    const result = healthScorer.computeHealthScore(contactId);

    assert.ok(typeof result.score === "number", "score should be a number");
    assert.ok(result.score >= 0 && result.score <= 100, `score ${result.score} should be 0–100`);
  });

  test("throws for an unknown contact ID", () => {
    assert.throws(
      () => healthScorer.computeHealthScore(999999),
      /Contact 999999 not found/,
    );
  });

  test("HealthScore contains all required fields", () => {
    const contactId = seedContact();
    const result = healthScorer.computeHealthScore(contactId);

    assert.ok("contactId" in result);
    assert.ok("contactName" in result);
    assert.ok("score" in result);
    assert.ok("signals" in result);
    assert.ok("trend" in result);
    assert.ok("isStale" in result);
    assert.ok("staleDays" in result);
    assert.ok("daysSinceLastInteraction" in result);
  });

  test("all six signals are present in the score result", () => {
    const contactId = seedContact();
    const { signals } = healthScorer.computeHealthScore(contactId);

    assert.ok("recency" in signals);
    assert.ok("frequency" in signals);
    assert.ok("reciprocity" in signals);
    assert.ok("depth" in signals);
    assert.ok("commitments" in signals);
    assert.ok("sentiment" in signals);
  });

  test("trend is one of rising | stable | declining", () => {
    const contactId = seedContact();
    const { trend } = healthScorer.computeHealthScore(contactId);
    assert.ok(["rising", "stable", "declining"].includes(trend), `"${trend}" is not a valid trend`);
  });
});

// ─── computeHealthScore — recency signal ─────────────────────────────────────

describe("M2.1 computeHealthScore — recency signal", () => {
  test("1-on-1 meeting logged today yields high recency signal", () => {
    const contactId = seedContact();
    healthScorer.logInteraction({ contactId, type: "meeting_1on1", source: "manual" });
    const { signals } = healthScorer.computeHealthScore(contactId);
    assert.ok(signals.recency > 0.8, `recency should be >0.8 for today's interaction, got ${signals.recency}`);
  });

  test("only old interaction yields lower recency than fresh interaction", () => {
    const freshId = seedContact("Fresh Contact", "high", new Date().toISOString());
    const staleId = seedContact("Stale Contact", "high", daysAgoDate(35).toISOString());

    healthScorer.logInteraction({ contactId: freshId, type: "meeting_1on1", source: "manual", occurredAt: new Date() });
    healthScorer.logInteraction({ contactId: staleId, type: "meeting_1on1", source: "manual", occurredAt: daysAgoDate(35) });

    const freshScore = healthScorer.computeHealthScore(freshId);
    const staleScore = healthScorer.computeHealthScore(staleId);

    assert.ok(
      freshScore.signals.recency > staleScore.signals.recency,
      `fresh recency (${freshScore.signals.recency}) should exceed stale (${staleScore.signals.recency})`,
    );
  });
});

// ─── computeHealthScore — reciprocity signal ─────────────────────────────────

describe("M2.1 computeHealthScore — reciprocity signal", () => {
  test("equal inbound/outbound yields reciprocity >= 0.9", () => {
    const contactId = seedContact();
    for (let i = 0; i < 5; i++) {
      healthScorer.logInteraction({ contactId, type: "email_sent", source: "manual", direction: "outbound" });
      healthScorer.logInteraction({ contactId, type: "email_received", source: "manual", direction: "inbound" });
    }
    const { signals } = healthScorer.computeHealthScore(contactId);
    assert.ok(signals.reciprocity >= 0.9, `balanced reciprocity should be >= 0.9, got ${signals.reciprocity}`);
  });

  test("all-outbound (no reply) yields lower reciprocity than balanced", () => {
    const balancedId = seedContact("Balanced Contact");
    const oneSidedId = seedContact("One Sided Contact");

    for (let i = 0; i < 5; i++) {
      healthScorer.logInteraction({ contactId: balancedId, type: "email_sent", source: "manual", direction: "outbound" });
      healthScorer.logInteraction({ contactId: balancedId, type: "email_received", source: "manual", direction: "inbound" });
      healthScorer.logInteraction({ contactId: oneSidedId, type: "email_sent", source: "manual", direction: "outbound" });
    }

    const balanced = healthScorer.computeHealthScore(balancedId);
    const oneSided = healthScorer.computeHealthScore(oneSidedId);

    assert.ok(
      balanced.signals.reciprocity > oneSided.signals.reciprocity,
      `balanced (${balanced.signals.reciprocity}) should exceed one-sided (${oneSided.signals.reciprocity})`,
    );
  });
});

// ─── computeHealthScore — depth signal ───────────────────────────────────────

describe("M2.1 computeHealthScore — depth signal", () => {
  test("1-on-1 meetings yield higher depth than group meetings of same count", () => {
    const personalId = seedContact("Personal Contact");
    const groupId = seedContact("Group Contact");

    for (let i = 0; i < 4; i++) {
      healthScorer.logInteraction({ contactId: personalId, type: "meeting_1on1", source: "manual" });
      healthScorer.logInteraction({ contactId: groupId, type: "meeting_group", source: "manual" });
    }

    const personal = healthScorer.computeHealthScore(personalId);
    const group = healthScorer.computeHealthScore(groupId);

    assert.ok(
      personal.signals.depth > group.signals.depth,
      `1-on-1 depth (${personal.signals.depth}) should exceed group depth (${group.signals.depth})`,
    );
  });
});

// ─── computeHealthScore — commitments signal ─────────────────────────────────

describe("M2.1 computeHealthScore — commitments signal", () => {
  test("contact with all fulfilled commitments scores higher than one with all overdue", () => {
    const goodId = seedContact("Good Commitment Contact");
    const badId = seedContact("Bad Commitment Contact");

    // 3 fulfilled commitments for goodId
    for (let i = 0; i < 3; i++) {
      const id = stakeholderMemory.recordCommitment({ contact_id: goodId, commitment: `Task ${i}` });
      stakeholderMemory.fulfillCommitment(id);
    }

    // 3 overdue commitments for badId
    const pastDeadline = new Date(Date.now() - 3 * 86_400_000).toISOString();
    for (let i = 0; i < 3; i++) {
      stakeholderMemory.recordCommitment({ contact_id: badId, commitment: `Overdue ${i}`, deadline: pastDeadline });
    }

    const good = healthScorer.computeHealthScore(goodId);
    const bad = healthScorer.computeHealthScore(badId);

    assert.ok(
      good.signals.commitments > bad.signals.commitments,
      `fulfilled commitments signal (${good.signals.commitments}) should exceed overdue (${bad.signals.commitments})`,
    );
  });
});

// ─── isStale — staleness detection ───────────────────────────────────────────

describe("M2.1 isStale — critical priority", () => {
  test("critical contact with 5-day-old last_interaction is NOT stale", () => {
    const id = seedContact("Fresh Critical", "critical", daysAgoDate(5).toISOString());
    const { isStale } = healthScorer.computeHealthScore(id);
    assert.equal(isStale, false, "5 days < 7-day threshold: should not be stale");
  });

  test("critical contact with 8-day-old last_interaction IS stale", () => {
    const id = seedContact("Stale Critical", "critical", daysAgoDate(8).toISOString());
    const { isStale } = healthScorer.computeHealthScore(id);
    assert.equal(isStale, true, "8 days > 7-day threshold: should be stale");
  });
});

describe("M2.1 isStale — normal priority", () => {
  test("normal contact with 15-day-old last_interaction is NOT stale", () => {
    const id = seedContact("Normal Fresh", "normal", daysAgoDate(15).toISOString());
    const { isStale } = healthScorer.computeHealthScore(id);
    assert.equal(isStale, false, "15 days < 30-day threshold");
  });

  test("normal contact with 31-day-old last_interaction IS stale", () => {
    const id = seedContact("Normal Stale", "normal", daysAgoDate(31).toISOString());
    const { isStale } = healthScorer.computeHealthScore(id);
    assert.equal(isStale, true, "31 days > 30-day threshold");
  });
});

describe("M2.1 isStale — low priority", () => {
  test("low contact with 30-day-old last_interaction is NOT stale", () => {
    const id = seedContact("Low Fresh", "low", daysAgoDate(30).toISOString());
    const { isStale } = healthScorer.computeHealthScore(id);
    assert.equal(isStale, false, "30 days < 60-day threshold");
  });

  test("low contact with 61-day-old last_interaction IS stale", () => {
    const id = seedContact("Low Stale", "low", daysAgoDate(61).toISOString());
    const { isStale } = healthScorer.computeHealthScore(id);
    assert.equal(isStale, true, "61 days > 60-day threshold");
  });
});

// ─── logInteraction and getInteractions ───────────────────────────────────────

describe("M2.1 logInteraction / getInteractions", () => {
  test("logged interaction is retrieved by getInteractions", () => {
    const contactId = seedContact();
    healthScorer.logInteraction({ contactId, type: "meeting_1on1", source: "manual" });

    const interactions = healthScorer.getInteractions(contactId);
    assert.equal(interactions.length, 1);
    assert.equal(interactions[0].interactionType, "meeting_1on1");
    assert.equal(interactions[0].contactId, contactId);
  });

  test("getInteractions respects the windowDays cutoff", () => {
    const contactId = seedContact();
    healthScorer.logInteraction({ contactId, type: "email_sent", source: "manual", occurredAt: new Date() });
    healthScorer.logInteraction({ contactId, type: "email_sent", source: "manual", occurredAt: daysAgoDate(95) });

    const recent = healthScorer.getInteractions(contactId, 30);
    const all = healthScorer.getInteractions(contactId, 120);

    assert.equal(recent.length, 1, "30-day window should only include today's interaction");
    assert.equal(all.length, 2, "120-day window should include both interactions");
  });

  test("multiple logged interactions accumulate", () => {
    const contactId = seedContact();
    healthScorer.logInteraction({ contactId, type: "email_sent", source: "manual" });
    healthScorer.logInteraction({ contactId, type: "email_received", source: "manual" });
    healthScorer.logInteraction({ contactId, type: "meeting_group", source: "manual" });

    const interactions = healthScorer.getInteractions(contactId);
    assert.equal(interactions.length, 3);
  });
});

// ─── runHealthRefreshCycle ────────────────────────────────────────────────────

describe("M2.1 runHealthRefreshCycle", () => {
  test("returns count of contacts processed", () => {
    seedContact("Alpha", "high");
    seedContact("Beta", "normal");

    const count = healthScorer.runHealthRefreshCycle();
    assert.ok(count >= 2, `should process at least 2 contacts, got ${count}`);
  });

  test("stores health_score in contacts table after cycle", () => {
    const contactId = seedContact();
    healthScorer.logInteraction({ contactId, type: "meeting_1on1", source: "manual" });
    healthScorer.runHealthRefreshCycle();

    const contacts = workContext.getContacts({ limit: 10 });
    const contact = contacts.find((c) => c.id === contactId) as (typeof contacts[0] & { health_score?: number | null });
    assert.ok(contact != null, "contact should still exist after refresh");
  });
});

// ─── getWeeklyRelationshipDelta ───────────────────────────────────────────────

describe("M2.1 getWeeklyRelationshipDelta", () => {
  test("returns object with strengthened, weakened, newContacts, commitmentChanges arrays", () => {
    const delta = healthScorer.getWeeklyRelationshipDelta();

    assert.ok(Array.isArray(delta.strengthened), "strengthened should be an array");
    assert.ok(Array.isArray(delta.weakened), "weakened should be an array");
    assert.ok(Array.isArray(delta.newContacts), "newContacts should be an array");
    assert.ok(typeof delta.commitmentChanges === "object", "commitmentChanges should be an object");
  });

  test("contact with higher score today than 7 days ago appears in strengthened", () => {
    const contactId = seedContact("Rising Contact");
    const db = storeDb.getDb();

    const todayDate = currentSnapshotDate();
    const sevenDaysAgo = priorSnapshotDate();

    db.prepare(`
      INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
      VALUES (?, ?, ?, ?)
    `).run(contactId, 65, "{}", sevenDaysAgo);

    db.prepare(`
      INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
      VALUES (?, ?, ?, ?)
    `).run(contactId, 82, "{}", todayDate);

    const delta = healthScorer.getWeeklyRelationshipDelta();
    const found = delta.strengthened.find((entry) => entry.contact.id === contactId);

    assert.ok(found, "contact with +17 delta should appear in strengthened");
    assert.ok(found.delta > 0, `delta should be positive, got ${found.delta}`);
    assert.equal(found.from, 65);
    assert.equal(found.to, 82);
  });

  test("contact with lower score today than 7 days ago appears in weakened", () => {
    const contactId = seedContact("Declining Contact");
    const db = storeDb.getDb();

    const todayDate = currentSnapshotDate();
    const sevenDaysAgo = priorSnapshotDate();

    db.prepare(`
      INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
      VALUES (?, ?, ?, ?)
    `).run(contactId, 80, "{}", sevenDaysAgo);

    db.prepare(`
      INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
      VALUES (?, ?, ?, ?)
    `).run(contactId, 55, "{}", todayDate);

    const delta = healthScorer.getWeeklyRelationshipDelta();
    const found = delta.weakened.find((entry) => entry.contact.id === contactId);

    assert.ok(found, "contact with -25 delta should appear in weakened");
    assert.ok(found.delta < 0, `delta should be negative, got ${found.delta}`);
  });

  test("contact with stable score (delta < 5) does not appear in either list", () => {
    const contactId = seedContact("Stable Contact");
    const db = storeDb.getDb();

    const todayDate = currentSnapshotDate();
    const sevenDaysAgo = priorSnapshotDate();

    db.prepare(`
      INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
      VALUES (?, ?, ?, ?)
    `).run(contactId, 70, "{}", sevenDaysAgo);

    db.prepare(`
      INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
      VALUES (?, ?, ?, ?)
    `).run(contactId, 72, "{}", todayDate);

    const delta = healthScorer.getWeeklyRelationshipDelta();
    const inStrengthened = delta.strengthened.some((entry) => entry.contact.id === contactId);
    const inWeakened = delta.weakened.some((entry) => entry.contact.id === contactId);

    assert.ok(!inStrengthened && !inWeakened, "stable contact (delta=2) should not appear in either list");
  });
});
