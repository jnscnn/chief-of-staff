/**
 * Tests for M2.5 Commitment Watchdog (commitment-watchdog.ts).
 *
 * Covers:
 *   getUpcomingDeadlines(withinHours) -> CommitmentWithContact[]
 *   getOverdueCommitments()           -> OverdueCommitment[]
 *   generateFollowUpDraft(pick)       -> string
 *   scanCommitmentDeadlines()         -> CommitmentNudge[]
 *   getOverdueCommitmentsSection()    -> string
 *
 * CommitmentWithContact extends CommitmentRecord with contact_name and account_name.
 * OverdueCommitment extends CommitmentWithContact with days_overdue.
 * CommitmentNudge (types.ts) has camelCase fields: commitmentId, contactName, hoursUntilDeadline, isOverdue.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-commitment-watchdog-"));

type StoreDbModule = typeof import("../store/db.js");
type StakeholderMemoryModule = typeof import("../store/stakeholder-memory.js");
type WorkContextModule = typeof import("../store/work-context.js");
type WatchdogModule = typeof import("./commitment-watchdog.js");

let storeDb: StoreDbModule;
let stakeholderMemory: StakeholderMemoryModule;
let workContext: WorkContextModule;
let watchdog: WatchdogModule;

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  workContext = await import("../store/work-context.js");
  stakeholderMemory = await import("../store/stakeholder-memory.js");
  watchdog = await import("./commitment-watchdog.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM push_events;
    DELETE FROM commitments;
    DELETE FROM contacts;
    DELETE FROM accounts;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function hoursFromNow(h: number): string {
  return new Date(Date.now() + h * 3_600_000).toISOString();
}

function daysAgo(d: number): string {
  return new Date(Date.now() - d * 86_400_000).toISOString();
}

function seedContact(name: string, email: string): number {
  return workContext.upsertContact({
    name, email,
    account_id: null,
    role: "customer",
    relationship: "champion",
    priority: "high",
    last_interaction: new Date().toISOString(),
    notes: null,
    metadata_json: null,
  });
}

// ─── getUpcomingDeadlines ─────────────────────────────────────────────────────

describe("M2.5 getUpcomingDeadlines", () => {
  test("returns commitments due within the given window", () => {
    stakeholderMemory.recordCommitment({ commitment: "Send proposal draft", deadline: hoursFromNow(12) });
    stakeholderMemory.recordCommitment({ commitment: "Follow up on contract", deadline: hoursFromNow(60) });

    const upcoming = watchdog.getUpcomingDeadlines(24);

    assert.ok(Array.isArray(upcoming), "should return an array");
    assert.equal(upcoming.length, 1, "only 12-hour deadline falls within 24-hour window");
    assert.ok(upcoming[0].commitment.includes("proposal draft"));
  });

  test("result has contact_name and account_name fields", () => {
    const contactId = seedContact("Jane Doe", "jane@contoso.com");
    stakeholderMemory.recordCommitment({ contact_id: contactId, commitment: "Shape check", deadline: hoursFromNow(6) });

    const [result] = watchdog.getUpcomingDeadlines(24);
    assert.ok("contact_name" in result, "result should have contact_name");
    assert.ok("account_name" in result, "result should have account_name");
  });

  test("excludes fulfilled commitments", () => {
    const id = stakeholderMemory.recordCommitment({ commitment: "Fulfilled task", deadline: hoursFromNow(10) });
    stakeholderMemory.fulfillCommitment(id);
    const upcoming = watchdog.getUpcomingDeadlines(24);
    assert.ok(!upcoming.some((c) => c.commitment === "Fulfilled task"), "fulfilled should be excluded");
  });

  test("excludes cancelled commitments", () => {
    stakeholderMemory.recordCommitment({ commitment: "Cancelled task", deadline: hoursFromNow(6) });
    storeDb.getDb().prepare("UPDATE commitments SET status = 'cancelled' WHERE commitment = 'Cancelled task'").run();
    const upcoming = watchdog.getUpcomingDeadlines(24);
    assert.ok(!upcoming.some((c) => c.commitment === "Cancelled task"), "cancelled should be excluded");
  });

  test("results are sorted by deadline ascending", () => {
    stakeholderMemory.recordCommitment({ commitment: "Due in 20 hours", deadline: hoursFromNow(20) });
    stakeholderMemory.recordCommitment({ commitment: "Due in 5 hours", deadline: hoursFromNow(5) });
    stakeholderMemory.recordCommitment({ commitment: "Due in 15 hours", deadline: hoursFromNow(15) });

    const upcoming = watchdog.getUpcomingDeadlines(24);
    assert.equal(upcoming.length, 3);
    assert.ok(upcoming[0].commitment.includes("5 hours"), "earliest should be first");
    assert.ok(upcoming[2].commitment.includes("20 hours"), "latest should be last");
  });

  test("returns empty array when no commitments fall within window", () => {
    stakeholderMemory.recordCommitment({ commitment: "Far future", deadline: hoursFromNow(200) });
    assert.deepEqual(watchdog.getUpcomingDeadlines(24), []);
  });

  test("contact_name is populated when commitment is linked to a contact", () => {
    const contactId = seedContact("Jane Doe", "jane.doe@contoso.com");
    stakeholderMemory.recordCommitment({ contact_id: contactId, commitment: "Send exec summary", deadline: hoursFromNow(8) });
    const [result] = watchdog.getUpcomingDeadlines(24);
    assert.equal(result.contact_name, "Jane Doe");
  });

  test("contact_name is null for unlinked commitments", () => {
    stakeholderMemory.recordCommitment({ commitment: "Unlinked commitment", deadline: hoursFromNow(10) });
    const [result] = watchdog.getUpcomingDeadlines(24);
    assert.equal(result.contact_name, null);
  });
});

// ─── getOverdueCommitments ────────────────────────────────────────────────────

describe("M2.5 getOverdueCommitments", () => {
  test("returns open commitments past their deadline", () => {
    stakeholderMemory.recordCommitment({ commitment: "Send contract renewal", deadline: daysAgo(3) });

    const overdue = watchdog.getOverdueCommitments();
    assert.ok(Array.isArray(overdue));
    assert.ok(overdue.length >= 1);
    assert.ok(overdue.some((c) => c.commitment.includes("contract renewal")));
  });

  test("each result includes days_overdue", () => {
    stakeholderMemory.recordCommitment({ commitment: "Overdue with days", deadline: daysAgo(5) });

    const overdue = watchdog.getOverdueCommitments();
    const match = overdue.find((c) => c.commitment.includes("Overdue with days"));
    assert.ok(match, "should find the overdue commitment");
    assert.ok(typeof match.days_overdue === "number", "days_overdue should be a number");
    assert.ok(match.days_overdue >= 4, `days_overdue should be ~5, got ${match.days_overdue}`);
  });

  test("excludes fulfilled commitments", () => {
    const id = stakeholderMemory.recordCommitment({ commitment: "Already fulfilled", deadline: daysAgo(2) });
    stakeholderMemory.fulfillCommitment(id);
    const overdue = watchdog.getOverdueCommitments();
    assert.ok(!overdue.some((c) => c.commitment === "Already fulfilled"));
  });

  test("excludes cancelled commitments", () => {
    stakeholderMemory.recordCommitment({ commitment: "Cancelled overdue", deadline: daysAgo(2) });
    storeDb.getDb().prepare("UPDATE commitments SET status = 'cancelled' WHERE commitment = 'Cancelled overdue'").run();
    const overdue = watchdog.getOverdueCommitments();
    assert.ok(!overdue.some((c) => c.commitment === "Cancelled overdue"));
  });

  test("returns empty array when nothing is overdue", () => {
    stakeholderMemory.recordCommitment({ commitment: "Future task", deadline: hoursFromNow(72) });
    assert.deepEqual(watchdog.getOverdueCommitments(), []);
  });

  test("contact_name is resolved for linked overdue commitments", () => {
    const contactId = seedContact("Bob Smith", "bob@contoso.com");
    stakeholderMemory.recordCommitment({ contact_id: contactId, commitment: "Send NDA draft", deadline: daysAgo(4) });

    const overdue = watchdog.getOverdueCommitments();
    const match = overdue.find((c) => c.commitment.includes("NDA draft"));
    assert.ok(match);
    assert.equal(match.contact_name, "Bob Smith");
  });
});

// ─── generateFollowUpDraft ────────────────────────────────────────────────────

describe("M2.5 generateFollowUpDraft", () => {
  function makeInput(overrides: Partial<{
    contact_name: string | null;
    commitment: string;
    days_overdue: number;
  }> = {}) {
    return {
      contact_name: overrides.contact_name !== undefined ? overrides.contact_name : "Jane Doe",
      commitment: overrides.commitment ?? "Send the updated project timeline",
      days_overdue: overrides.days_overdue ?? 3,
    };
  }

  test("returns a non-empty string", () => {
    const draft = watchdog.generateFollowUpDraft(makeInput());
    assert.ok(typeof draft === "string" && draft.length > 0);
  });

  test("draft includes the contact name", () => {
    const draft = watchdog.generateFollowUpDraft(makeInput({ contact_name: "Jane Doe" }));
    assert.ok(draft.includes("Jane Doe"), "draft should mention the contact name");
  });

  test("draft references what was committed", () => {
    const draft = watchdog.generateFollowUpDraft(makeInput({ commitment: "Send updated project timeline" }));
    assert.ok(
      draft.toLowerCase().includes("timeline") || draft.includes("Send updated project timeline"),
      "draft should reference the commitment subject",
    );
  });

  test("draft mentions days_overdue count", () => {
    const draft = watchdog.generateFollowUpDraft(makeInput({ days_overdue: 5 }));
    assert.ok(draft.includes("5"), "draft should mention days overdue");
  });

  test("draft does not use accusatory language", () => {
    const draft = watchdog.generateFollowUpDraft(makeInput());
    const aggressive = ["you forgot", "missed deadline", "overdue notice", "failed to deliver", "breach"];
    for (const phrase of aggressive) {
      assert.ok(!draft.toLowerCase().includes(phrase), `draft should not contain "${phrase}"`);
    }
  });

  test("handles null contact_name by substituting a fallback", () => {
    assert.doesNotThrow(() => {
      const draft = watchdog.generateFollowUpDraft(makeInput({ contact_name: null }));
      assert.ok(draft.length > 0, "should produce a draft even without a contact name");
    });
  });
});

// ─── scanCommitmentDeadlines ──────────────────────────────────────────────────

describe("M2.5 scanCommitmentDeadlines", () => {
  test("returns CommitmentNudge objects with camelCase fields", () => {
    stakeholderMemory.recordCommitment({ commitment: "Upcoming commitment", deadline: hoursFromNow(6) });

    const nudges = watchdog.scanCommitmentDeadlines();
    assert.ok(Array.isArray(nudges));
    assert.equal(nudges.length, 1);

    const nudge = nudges[0];
    assert.ok(typeof nudge.commitmentId === "number", "commitmentId should be a number");
    assert.ok(typeof nudge.commitment === "string", "commitment should be a string");
    assert.ok(typeof nudge.deadline === "string", "deadline should be a string");
    assert.ok(typeof nudge.hoursUntilDeadline === "number", "hoursUntilDeadline should be a number");
    assert.ok(typeof nudge.isOverdue === "boolean", "isOverdue should be a boolean");
  });

  test("overdue commitments appear before upcoming in the returned list", () => {
    stakeholderMemory.recordCommitment({ commitment: "Upcoming", deadline: hoursFromNow(6) });
    stakeholderMemory.recordCommitment({ commitment: "Overdue", deadline: daysAgo(2) });

    const nudges = watchdog.scanCommitmentDeadlines();
    const firstIsOverdue = nudges[0]?.isOverdue === true;
    // Overdue should be sorted before upcoming (earlier deadline = smaller epoch)
    assert.ok(firstIsOverdue, "overdue commitments should sort before upcoming ones");
  });

  test("upcoming nudge has isOverdue = false and positive hoursUntilDeadline", () => {
    stakeholderMemory.recordCommitment({ commitment: "Upcoming check", deadline: hoursFromNow(10) });

    const nudges = watchdog.scanCommitmentDeadlines();
    const nudge = nudges.find((n) => n.commitment === "Upcoming check");
    assert.ok(nudge, "should include the upcoming commitment");
    assert.equal(nudge.isOverdue, false);
    assert.ok(nudge.hoursUntilDeadline > 0, "hoursUntilDeadline should be positive");
  });

  test("overdue nudge has isOverdue = true and negative hoursUntilDeadline", () => {
    stakeholderMemory.recordCommitment({ commitment: "Overdue check", deadline: daysAgo(2) });

    const nudges = watchdog.scanCommitmentDeadlines();
    const nudge = nudges.find((n) => n.commitment === "Overdue check");
    assert.ok(nudge, "should include the overdue commitment");
    assert.equal(nudge.isOverdue, true);
    assert.ok(nudge.hoursUntilDeadline < 0, "hoursUntilDeadline should be negative when overdue");
  });
});

// ─── getOverdueCommitmentsSection ────────────────────────────────────────────

describe("M2.5 getOverdueCommitmentsSection", () => {
  test("returns an empty string when there are no overdue or upcoming commitments", () => {
    const section = watchdog.getOverdueCommitmentsSection();
    assert.equal(section, "");
  });

  test("returns a non-empty string when overdue commitments exist", () => {
    stakeholderMemory.recordCommitment({ commitment: "Deliver report", deadline: daysAgo(3) });
    const section = watchdog.getOverdueCommitmentsSection();
    assert.ok(section.length > 0, "section should be non-empty when commitments are overdue");
    assert.ok(section.includes("Deliver report"), "section should mention the overdue commitment");
  });

  test("returns a non-empty string when upcoming deadlines exist", () => {
    stakeholderMemory.recordCommitment({ commitment: "Upcoming action", deadline: hoursFromNow(8) });
    const section = watchdog.getOverdueCommitmentsSection();
    assert.ok(section.length > 0, "section should be non-empty when upcoming deadlines exist");
    assert.ok(section.includes("Upcoming action"), "section should mention the upcoming commitment");
  });
});
