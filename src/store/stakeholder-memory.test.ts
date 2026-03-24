import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-stakeholder-memory-"));

let storeDb: typeof import("./db.js");
let workContext: typeof import("./work-context.js");
let stakeholderMemory: typeof import("./stakeholder-memory.js");

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("./db.js");
  workContext = await import("./work-context.js");
  stakeholderMemory = await import("./stakeholder-memory.js");
  storeDb.getDb(); // Initialize DB with all tables
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM commitments;
    DELETE FROM stakeholder_decisions;
    DELETE FROM contacts;
    DELETE FROM accounts;
    DELETE FROM entity_catalog;
    DELETE FROM workstreams;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function seedAccount(name = "Contoso"): number {
  return workContext.upsertAccount({
    name,
    slug: name.toLowerCase(),
    owner: "jcoenen",
    priority: "high",
    status: "active",
    metadata_json: null,
  });
}

function seedContact(name = "Jane Doe", accountId?: number): number {
  return workContext.upsertContact({
    name,
    email: `${name.toLowerCase().replace(/\s/g, ".")}@contoso.com`,
    account_id: accountId ?? null,
    role: "customer",
    relationship: "champion",
    priority: "high",
    last_interaction: new Date().toISOString(),
    notes: null,
    metadata_json: null,
  });
}

// ─── Decision CRUD ───────────────────────────────────────────────────────────

describe("Decision CRUD", () => {
  test("recordDecision creates a decision and returns its id", () => {
    const contactId = seedContact();
    const id = stakeholderMemory.recordDecision({
      contact_id: contactId,
      decision: "Extend Contoso contract by 6 months",
      context: "Q3 renewal discussion",
      rationale: "Strong pipeline, good relationship",
    });
    assert.ok(id > 0, "should return a positive id");

    const decisions = stakeholderMemory.getDecisions({ contact_id: contactId });
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].decision, "Extend Contoso contract by 6 months");
    assert.equal(decisions[0].rationale, "Strong pipeline, good relationship");
    assert.equal(decisions[0].status, "active");
    const interactions = storeDb.getDb().prepare(`
      SELECT interaction_type
      FROM contact_interactions
      WHERE contact_id = ?
      ORDER BY occurred_at DESC, id DESC
    `).all(contactId) as Array<{ interaction_type: string }>;
    assert.equal(interactions[0]?.interaction_type, "decision_recorded");
  });

  test("getDecisions filters by account_id", () => {
    const acctId = seedAccount();
    stakeholderMemory.recordDecision({
      account_id: acctId,
      decision: "Account-level decision",
    });
    stakeholderMemory.recordDecision({
      decision: "Unrelated decision",
    });

    const filtered = stakeholderMemory.getDecisions({ account_id: acctId });
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].decision, "Account-level decision");
  });

  test("getDecisions filters by status", () => {
    const contactId = seedContact();
    const id1 = stakeholderMemory.recordDecision({
      contact_id: contactId,
      decision: "Decision A",
    });
    stakeholderMemory.recordDecision({
      contact_id: contactId,
      decision: "Decision B",
    });

    stakeholderMemory.updateDecision(id1, { status: "superseded" });

    const active = stakeholderMemory.getDecisions({ contact_id: contactId, status: "active" });
    assert.equal(active.length, 1);
    assert.equal(active[0].decision, "Decision B");

    const superseded = stakeholderMemory.getDecisions({ contact_id: contactId, status: "superseded" });
    assert.equal(superseded.length, 1);
    assert.equal(superseded[0].decision, "Decision A");
  });

  test("updateDecision updates outcome and status", () => {
    const id = stakeholderMemory.recordDecision({
      decision: "Try new approach",
      rationale: "Current approach is too slow",
    });

    const updated = stakeholderMemory.updateDecision(id, {
      outcome: "New approach reduced latency by 40%",
      status: "active",
    });
    assert.ok(updated);

    const decisions = stakeholderMemory.getDecisions();
    assert.equal(decisions[0].outcome, "New approach reduced latency by 40%");
  });

  test("updateDecision returns false for non-existent id", () => {
    const updated = stakeholderMemory.updateDecision(99999, { outcome: "nope" });
    assert.equal(updated, false);
  });

  test("recordDecision with proposal_id links to proposal", () => {
    const id = stakeholderMemory.recordDecision({
      decision: "Approved email campaign",
      proposal_id: 42,
    });

    const decisions = stakeholderMemory.getDecisions({ proposal_id: 42 });
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].id, id);
    assert.equal(decisions[0].proposal_id, 42);
  });
});

// ─── Commitment CRUD + Status Transitions ────────────────────────────────────

describe("Commitment CRUD and status transitions", () => {
  test("recordCommitment creates a commitment with open status", () => {
    const contactId = seedContact();
    const id = stakeholderMemory.recordCommitment({
      contact_id: contactId,
      commitment: "Send proposal by Friday",
      deadline: "2099-12-31T17:00:00.000Z",
    });
    assert.ok(id > 0);

    const commitments = stakeholderMemory.getCommitments({ contact_id: contactId });
    assert.equal(commitments.length, 1);
    assert.equal(commitments[0].commitment, "Send proposal by Friday");
    assert.equal(commitments[0].status, "open");
    assert.equal(commitments[0].deadline, "2099-12-31T17:00:00.000Z");
    const interactions = storeDb.getDb().prepare(`
      SELECT interaction_type
      FROM contact_interactions
      WHERE contact_id = ?
      ORDER BY occurred_at DESC, id DESC
    `).all(contactId) as Array<{ interaction_type: string }>;
    assert.equal(interactions[0]?.interaction_type, "commitment_made");
  });

  test("fulfillCommitment transitions open → fulfilled with evidence", () => {
    const contactId = seedContact("Delivery Owner");
    const id = stakeholderMemory.recordCommitment({
      contact_id: contactId,
      commitment: "Deliver quarterly report",
    });

    const ok = stakeholderMemory.fulfillCommitment(id, {
      evidence: "Report sent via email on 2026-01-15",
    });
    assert.ok(ok);

    const commitments = stakeholderMemory.getCommitments({ status: "fulfilled" });
    assert.equal(commitments.length, 1);
    assert.equal(commitments[0].evidence, "Report sent via email on 2026-01-15");
    const interactions = storeDb.getDb().prepare(`
      SELECT interaction_type
      FROM contact_interactions
      WHERE contact_id = ?
      ORDER BY occurred_at DESC, id DESC
    `).all(contactId) as Array<{ interaction_type: string }>;
    assert.equal(interactions[0]?.interaction_type, "commitment_fulfilled");
  });

  test("fulfillCommitment transitions overdue → fulfilled", () => {
    const id = stakeholderMemory.recordCommitment({
      commitment: "Late delivery",
      deadline: "2020-01-01T00:00:00.000Z",
    });

    // Trigger overdue check
    stakeholderMemory.getCommitments({ include_overdue_check: true });

    // Verify it's overdue
    const overdue = stakeholderMemory.getCommitments({ status: "overdue", include_overdue_check: false });
    assert.equal(overdue.length, 1);

    // Now fulfill it
    const ok = stakeholderMemory.fulfillCommitment(id, { evidence: "Better late than never" });
    assert.ok(ok);

    const fulfilled = stakeholderMemory.getCommitments({ status: "fulfilled", include_overdue_check: false });
    assert.equal(fulfilled.length, 1);
  });

  test("fulfillCommitment returns false for already-fulfilled commitment", () => {
    const id = stakeholderMemory.recordCommitment({ commitment: "Already done" });
    stakeholderMemory.fulfillCommitment(id);
    const ok = stakeholderMemory.fulfillCommitment(id);
    assert.equal(ok, false);
  });

  test("cancelCommitment transitions open → cancelled with reason", () => {
    const id = stakeholderMemory.recordCommitment({ commitment: "No longer needed" });
    const ok = stakeholderMemory.cancelCommitment(id, "Scope changed");
    assert.ok(ok);

    const commitments = stakeholderMemory.getCommitments({ status: "cancelled", include_overdue_check: false });
    assert.equal(commitments.length, 1);
    assert.equal(commitments[0].evidence, "Scope changed");
  });

  test("overdue auto-detection marks past-due commitments", () => {
    stakeholderMemory.recordCommitment({
      commitment: "Past-due item",
      deadline: "2020-01-01T00:00:00.000Z",
    });
    stakeholderMemory.recordCommitment({
      commitment: "Future item",
      deadline: "2099-12-31T23:59:59.000Z",
    });

    const all = stakeholderMemory.getCommitments({ include_overdue_check: true });
    const overdue = all.filter(c => c.status === "overdue");
    const open = all.filter(c => c.status === "open");
    assert.equal(overdue.length, 1);
    assert.equal(overdue[0].commitment, "Past-due item");
    assert.equal(open.length, 1);
    assert.equal(open[0].commitment, "Future item");
  });

  test("getCommitments sorts overdue first, then open, then by deadline", () => {
    stakeholderMemory.recordCommitment({
      commitment: "Future B",
      deadline: "2099-06-01T00:00:00.000Z",
    });
    stakeholderMemory.recordCommitment({
      commitment: "Overdue A",
      deadline: "2020-01-01T00:00:00.000Z",
    });
    stakeholderMemory.recordCommitment({
      commitment: "Future A",
      deadline: "2099-01-01T00:00:00.000Z",
    });

    const all = stakeholderMemory.getCommitments();
    assert.equal(all[0].commitment, "Overdue A");
    assert.equal(all[1].commitment, "Future A");
    assert.equal(all[2].commitment, "Future B");
  });

  test("commitment with created_from_proposal_id links to source proposal", () => {
    const id = stakeholderMemory.recordCommitment({
      commitment: "Follow up on proposal",
      created_from_proposal_id: 77,
    });

    const commitments = stakeholderMemory.getCommitments();
    assert.equal(commitments[0].created_from_proposal_id, 77);
  });
});

// ─── Commitment ↔ Proposal Fulfillment ───────────────────────────────────────

describe("checkAndFulfillCommitments", () => {
  test("auto-fulfills commitments created from the applied proposal", () => {
    const id = stakeholderMemory.recordCommitment({
      commitment: "Draft follow-up email",
      created_from_proposal_id: 100,
    });

    const fulfilled = stakeholderMemory.checkAndFulfillCommitments(100);
    assert.deepEqual(fulfilled, [id]);

    const commitments = stakeholderMemory.getCommitments({ status: "fulfilled", include_overdue_check: false });
    assert.equal(commitments.length, 1);
    assert.ok(commitments[0].evidence?.includes("proposal #100"));
    assert.equal(commitments[0].fulfilled_by_proposal_id, 100);
  });

  test("returns empty array when no matching commitments exist", () => {
    stakeholderMemory.recordCommitment({
      commitment: "Unrelated commitment",
      created_from_proposal_id: 200,
    });

    const fulfilled = stakeholderMemory.checkAndFulfillCommitments(999);
    assert.deepEqual(fulfilled, []);
  });

  test("does not re-fulfill already-fulfilled commitments", () => {
    const id = stakeholderMemory.recordCommitment({
      commitment: "Already done",
      created_from_proposal_id: 300,
    });
    stakeholderMemory.fulfillCommitment(id, { evidence: "manual" });

    const fulfilled = stakeholderMemory.checkAndFulfillCommitments(300);
    assert.deepEqual(fulfilled, []);
  });
});

// ─── Stakeholder Briefing Assembly ───────────────────────────────────────────

describe("Stakeholder briefing assembly", () => {
  test("generateStakeholderBriefing returns null for non-existent contact", () => {
    const briefing = stakeholderMemory.generateStakeholderBriefing({ contact_id: 99999 });
    assert.equal(briefing, null);
  });

  test("generateStakeholderBriefing returns null for non-existent account", () => {
    const briefing = stakeholderMemory.generateStakeholderBriefing({ account_id: 99999 });
    assert.equal(briefing, null);
  });

  test("generateStakeholderBriefing assembles contact briefing with decisions and commitments", () => {
    const acctId = seedAccount();
    const contactId = seedContact("Jane Doe", acctId);

    stakeholderMemory.recordDecision({
      contact_id: contactId,
      decision: "Extend engagement",
      rationale: "Good ROI",
    });
    stakeholderMemory.recordCommitment({
      contact_id: contactId,
      commitment: "Send SOW by Monday",
      deadline: "2099-12-31T00:00:00.000Z",
    });
    stakeholderMemory.recordCommitment({
      contact_id: contactId,
      commitment: "Overdue follow-up",
      deadline: "2020-01-01T00:00:00.000Z",
    });

    // Add a workstream for the account
    workContext.upsertWorkstream({
      account_id: acctId,
      name: "Migration Phase 1",
      status: "active",
      priority: "high",
      deadline: "2099-06-01",
      health_score: 8,
      metadata_json: null,
    });

    const briefing = stakeholderMemory.generateStakeholderBriefing({ contact_id: contactId });
    assert.ok(briefing);
    assert.equal(briefing.stakeholder.name, "Jane Doe");
    assert.equal(briefing.stakeholder.type, "contact");
    assert.equal(briefing.decisions.length, 1);
    assert.equal(briefing.commitments.open.length, 1);
    assert.equal(briefing.commitments.overdue.length, 1);
    assert.equal(briefing.workstreams.length, 1);
    assert.equal(briefing.workstreams[0].name, "Migration Phase 1");
    assert.ok(briefing.riskFlags.some(f => f.includes("overdue")));
  });

  test("generateStakeholderBriefing includes contact health score from contacts table", () => {
    const contactId = seedContact("Healthy Person");
    storeDb.getDb().prepare(`
      UPDATE contacts
      SET health_score = 72
      WHERE id = ?
    `).run(contactId);

    const briefing = stakeholderMemory.generateStakeholderBriefing({ contact_id: contactId });

    assert.equal(briefing?.healthScore, 72);
    assert.match(stakeholderMemory.formatStakeholderBriefing(briefing!), /Health: 72\/100/);
  });

  test("generateStakeholderBriefing assembles account briefing with all contacts' data", () => {
    const acctId = seedAccount("Fabrikam");
    seedContact("Alice A", acctId);
    seedContact("Bob B", acctId);

    stakeholderMemory.recordDecision({
      account_id: acctId,
      decision: "Account-level strategy change",
    });
    stakeholderMemory.recordCommitment({
      account_id: acctId,
      commitment: "Quarterly review deck",
      deadline: "2099-03-01T00:00:00.000Z",
    });

    workContext.upsertWorkstream({
      account_id: acctId,
      name: "API Integration",
      status: "active",
      priority: "critical",
      deadline: null,
      health_score: 2,
      metadata_json: null,
    });

    const briefing = stakeholderMemory.generateStakeholderBriefing({ account_id: acctId });
    assert.ok(briefing);
    assert.equal(briefing.stakeholder.type, "account");
    assert.equal(briefing.stakeholder.name, "Fabrikam");
    assert.equal(briefing.decisions.length, 1);
    assert.equal(briefing.commitments.open.length, 1);
    assert.equal(briefing.workstreams.length, 1);
    assert.ok(briefing.riskFlags.some(f => f.includes("at-risk")));
  });

  test("formatStakeholderBriefing produces readable output", () => {
    const acctId = seedAccount();
    const contactId = seedContact("Jane Doe", acctId);

    stakeholderMemory.recordDecision({
      contact_id: contactId,
      decision: "Go with Option B",
      rationale: "Lower risk",
      outcome: "Delivered on time",
    });
    stakeholderMemory.recordCommitment({
      contact_id: contactId,
      commitment: "Send recap email",
    });

    const briefing = stakeholderMemory.generateStakeholderBriefing({ contact_id: contactId });
    assert.ok(briefing);

    const text = stakeholderMemory.formatStakeholderBriefing(briefing);
    assert.ok(text.includes("Stakeholder Briefing: Jane Doe"));
    assert.ok(text.includes("Go with Option B"));
    assert.ok(text.includes("Send recap email"));
    assert.ok(text.includes("Lower risk"));
  });

  test("risk flags include near-deadline commitments", () => {
    const contactId = seedContact();
    const soon = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    stakeholderMemory.recordCommitment({
      contact_id: contactId,
      commitment: "Due very soon",
      deadline: soon,
    });

    const briefing = stakeholderMemory.generateStakeholderBriefing({ contact_id: contactId });
    assert.ok(briefing);
    assert.ok(briefing.riskFlags.some(f => f.includes("due within 48h")));
  });

  test("getRiskFlags includes stale relationship alerts", () => {
    seedContact("Stale Person");
    storeDb.getDb().prepare(`
      UPDATE contacts
      SET last_interaction = '2020-01-01T00:00:00.000Z'
      WHERE email = 'stale.person@contoso.com'
    `).run();

    const flags = stakeholderMemory.getRiskFlags();

    assert.ok(flags.some((flag) => flag.includes("🫂 Stale: Stale Person")));
  });

  test("upsertContact logs a mention when last interaction changes", () => {
    const contactId = seedContact("Mention Person");
    workContext.upsertContact({
      name: "Mention Person",
      email: "mention.person@contoso.com",
      account_id: null,
      role: "customer",
      relationship: "champion",
      priority: "high",
      last_interaction: "2026-01-01T00:00:00.000Z",
      notes: null,
      metadata_json: null,
    });

    const interactions = storeDb.getDb().prepare(`
      SELECT interaction_type
      FROM contact_interactions
      WHERE contact_id = ?
      ORDER BY occurred_at DESC, id DESC
    `).all(contactId) as Array<{ interaction_type: string }>;
    assert.equal(interactions[0]?.interaction_type, "mention");
  });
});
