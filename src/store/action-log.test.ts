import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("./db.js");
type ActionLogModule = typeof import("./action-log.js");
type SessionReflectionsModule = typeof import("./session-reflections.js");

const testHome = mkdtempSync(join(tmpdir(), "max-action-log-"));

let storeDb: StoreDbModule;
let actionLog: ActionLogModule;
let sessionReflections: SessionReflectionsModule;

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("./db.js");
  actionLog = await import("./action-log.js");
  sessionReflections = await import("./session-reflections.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM action_review_verdicts;
    DELETE FROM autonomous_action_log;
    DELETE FROM session_reflections;
    DELETE FROM max_state WHERE key = 'daily_action_review_pending';
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

test("logAutonomousAction writes entries and getUnreviewedActions returns them", () => {
  const action = actionLog.logAutonomousAction(
    "note_write",
    "Updated person note for Sarah Chen after 1:1",
    "person:sarah-chen",
    "meeting-note-sync",
  );

  assert.ok(action.id > 0);
  const unreviewed = actionLog.getUnreviewedActions(new Date(Date.now() - 60_000));
  assert.equal(unreviewed.length, 1);
  assert.equal(unreviewed[0]?.description, "Updated person note for Sarah Chen after 1:1");
});

test("recordActionVerdict removes actions from the unreviewed queue", () => {
  const action = actionLog.logAutonomousAction(
    "meeting_prep",
    "Prepped meeting notes for Commerzbank Architecture Review",
    "meeting:cbank-arch-review",
    "daily-meeting-prep",
  );

  actionLog.recordActionVerdict(action.id, "correct");

  const unreviewed = actionLog.getUnreviewedActions(new Date(Date.now() - 60_000));
  assert.equal(unreviewed.length, 0);
});

test("wrong verdicts are mirrored into judgment reflections and recent feedback", () => {
  const action = actionLog.logAutonomousAction(
    "email_flag",
    "Flagged email from Azure Support re: VM quota",
    "email:azure-support-vm-quota",
    "inbox-delta",
  );

  const verdict = actionLog.recordActionVerdict(action.id, "wrong", "noise email");
  assert.equal(verdict.verdict, "wrong");

  const reflections = sessionReflections.getRecentReflections({ type: "judgment", limit: 5 });
  assert.equal(reflections.length, 1);
  assert.match(reflections[0]?.content ?? "", /noise email/i);

  const feedback = actionLog.getRecentWrongActionFeedback(5);
  assert.equal(feedback.length, 1);
  assert.equal(feedback[0]?.feedbackText, "noise email");
});

test("pending action review state round-trips and tracks progress", () => {
  const first = actionLog.logAutonomousAction("task_create", "Created task: Send updated timeline to procurement");
  const second = actionLog.logAutonomousAction("note_write", "Updated person note for Thomas Weber after 1:1");

  actionLog.savePendingActionReviewState({
    messageId: 12345,
    actionIds: [first.id, second.id],
    createdAt: new Date().toISOString(),
  });

  const state = actionLog.getPendingActionReviewState({ messageId: 12345 });
  assert.ok(state);
  assert.deepEqual(state?.actionIds, [first.id, second.id]);

  actionLog.recordActionVerdict(first.id, "correct");
  const progress = actionLog.getPendingActionReviewProgress(state!);
  assert.deepEqual(progress, { reviewed: 1, total: 2 });
});
