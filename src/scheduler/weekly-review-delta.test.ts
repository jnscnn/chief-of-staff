import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

const testHome = join(process.cwd(), ".test-scratch", "scheduler-weekly-review");

let storeDb: typeof import("../store/db.js");
let workContext: typeof import("../store/work-context.js");
let scheduler: typeof import("./index.js");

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

before(async () => {
  rmSync(testHome, { recursive: true, force: true });
  mkdirSync(testHome, { recursive: true });
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;

  storeDb = await import("../store/db.js");
  workContext = await import("../store/work-context.js");
  scheduler = await import("./index.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM relationship_health_history;
    DELETE FROM commitments;
    DELETE FROM contact_interactions;
    DELETE FROM stakeholder_decisions;
    DELETE FROM contacts;
    DELETE FROM accounts;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

test("weekly review prompt includes relationship movement section when there are changes", () => {
  const accountId = workContext.upsertAccount({
    name: "Contoso",
    slug: "contoso",
    owner: null,
    priority: "high",
    status: "active",
    metadata_json: null,
  });
  const contactId = workContext.upsertContact({
    name: "Alice Chen",
    email: "alice.chen@contoso.com",
    account_id: accountId,
    role: "stakeholder",
    relationship: null,
    priority: "high",
    last_interaction: new Date().toISOString(),
    notes: null,
    metadata_json: null,
  });
  const db = storeDb.getDb();
  const todayDate = currentSnapshotDate();
  const sevenDaysAgo = priorSnapshotDate();

  db.prepare(`
    INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
    VALUES (?, ?, ?, ?)
  `).run(contactId, 62, "{}", sevenDaysAgo);
  db.prepare(`
    INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
    VALUES (?, ?, ?, ?)
  `).run(contactId, 78, "{}", todayDate);

  const prompt = scheduler.buildWeeklyReviewDraftPrompt();

  assert.match(prompt, /## 🫂 Relationship Movement This Week/);
  assert.match(prompt, /### Strengthened \(\+5 or more\)/);
  assert.match(prompt, /Alice Chen: 62 → 78 \(\+16\)/);
  assert.match(prompt, /### New Contacts \(1\)/);
  assert.match(prompt, /Alice Chen \(Contoso, stakeholder\)/);
  assert.match(prompt, /### Commitment Health/);
  assert.match(prompt, /relationship patterns, movement between stakeholders, and commitment follow-through themes/i);
});

test("weekly review prompt omits relationship movement section when all relationships are stable", () => {
  const contactId = workContext.upsertContact({
    name: "Stable Contact",
    email: "stable.contact@contoso.com",
    account_id: null,
    role: "stakeholder",
    relationship: null,
    priority: "normal",
    last_interaction: new Date().toISOString(),
    notes: null,
    metadata_json: null,
  });
  const db = storeDb.getDb();
  const todayDate = currentSnapshotDate();
  const sevenDaysAgo = priorSnapshotDate();
  db.prepare(`UPDATE contacts SET created_at = datetime('now', '-14 days') WHERE id = ?`).run(contactId);

  db.prepare(`
    INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
    VALUES (?, ?, ?, ?)
  `).run(contactId, 70, "{}", sevenDaysAgo);
  db.prepare(`
    INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
    VALUES (?, ?, ?, ?)
  `).run(contactId, 72, "{}", todayDate);

  const prompt = scheduler.buildWeeklyReviewDraftPrompt();

  assert.doesNotMatch(prompt, /## 🫂 Relationship Movement This Week/);
});
