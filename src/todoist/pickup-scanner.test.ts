import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type StoreEntitiesModule = typeof import("../store/entities.js");
type PickupScannerModule = typeof import("./pickup-scanner.js");

let storeDb: StoreDbModule;
let storeEntities: StoreEntitiesModule;
let pickupScanner: PickupScannerModule;
const testHome = mkdtempSync(join(tmpdir(), "max-pickup-scanner-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  storeEntities = await import("../store/entities.js");
  pickupScanner = await import("./pickup-scanner.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM execution_traces;
    DELETE FROM workflow_entity_events;
    DELETE FROM automation_proposal_entities;
    DELETE FROM entity_relationships;
    DELETE FROM entity_catalog;
    DELETE FROM automation_proposals;
    DELETE FROM workflow_runs;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

function seedManagedTask(args: { sourceId: string; title: string; metadata?: Record<string, unknown> }): void {
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: args.sourceId,
    title: args.title,
    metadata: {
      managedBy: "max",
      scopeClass: "managed",
      workspaceScope: "microsoft",
      ...args.metadata,
    },
  });
}

function seedUserTask(args: { sourceId: string; title: string }): void {
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: args.sourceId,
    title: args.title,
    metadata: {
      managedBy: "user",
      scopeClass: "dedup-only",
      workspaceScope: "microsoft",
    },
  });
}

test("scanForPickupCandidates finds actionable managed tasks", () => {
  seedManagedTask({
    sourceId: "task-email-1",
    title: "Reply to vendor email about pricing",
  });
  seedManagedTask({
    sourceId: "task-note-1",
    title: "Write summary notes for Q3 review recap",
  });
  seedManagedTask({
    sourceId: "task-human-1",
    title: "Build dashboard visualization component",
  });

  const result = pickupScanner.scanForPickupCandidates();
  assert.ok(result.scannedCount >= 3);

  const emailCandidate = result.candidates.find(c => c.taskId === "task-email-1");
  assert.ok(emailCandidate, "should find email task");
  assert.equal(emailCandidate!.action, "draft-email");

  const noteCandidate = result.candidates.find(c => c.taskId === "task-note-1");
  assert.ok(noteCandidate, "should find note task");
  assert.equal(noteCandidate!.action, "create-note");

  // Human task should not be in candidates
  const humanCandidate = result.candidates.find(c => c.taskId === "task-human-1");
  assert.equal(humanCandidate, undefined, "should not include human-only tasks");
});

test("scanForPickupCandidates excludes user-managed tasks", () => {
  seedUserTask({
    sourceId: "user-task-1",
    title: "Reply to boss about quarterly email",
  });
  seedManagedTask({
    sourceId: "managed-task-1",
    title: "Send follow-up email reply to Sarah",
  });

  const result = pickupScanner.scanForPickupCandidates();
  const userCandidate = result.candidates.find(c => c.taskId === "user-task-1");
  assert.equal(userCandidate, undefined, "should not include user-managed tasks");

  const managedCandidate = result.candidates.find(c => c.taskId === "managed-task-1");
  assert.ok(managedCandidate, "should include managed tasks");
});

test("scanForPickupCandidates skips tasks with active proposals", () => {
  seedManagedTask({
    sourceId: "inflight-task",
    title: "Send follow-up email reply to partner",
  });

  // Create a pending proposal for the same task
  storeDb.createAutomationProposal({
    kind: "todoist",
    action: "update_task",
    title: "Update follow-up task",
    summary: "Update the task.",
    payloadJson: JSON.stringify({ task: { id: "inflight-task" } }),
    sourceWorkflow: "task-sync",
  });

  const result = pickupScanner.scanForPickupCandidates();
  const inflightCandidate = result.candidates.find(c => c.taskId === "inflight-task");
  assert.equal(inflightCandidate, undefined, "should skip tasks with active proposals");
  assert.ok(result.skippedInFlight >= 1);
});

test("scanForPickupCandidates respects limit", () => {
  for (let i = 0; i < 5; i++) {
    seedManagedTask({
      sourceId: `batch-task-${i}`,
      title: `Send follow-up email reply number ${i} to team`,
    });
  }

  const result = pickupScanner.scanForPickupCandidates({ limit: 2 });
  assert.ok(result.candidates.length <= 2);
});

test("scanForPickupCandidates respects action filter", () => {
  seedManagedTask({
    sourceId: "email-only-task",
    title: "Reply to vendor email about pricing",
  });
  seedManagedTask({
    sourceId: "note-only-task",
    title: "Write summary notes for standup recap",
  });

  const result = pickupScanner.scanForPickupCandidates({
    actions: ["draft-email"],
  });

  for (const candidate of result.candidates) {
    assert.equal(candidate.action, "draft-email");
  }
});

test("formatPickupScanSummary returns readable text for empty results", () => {
  const result = pickupScanner.scanForPickupCandidates();
  const summary = pickupScanner.formatPickupScanSummary(result);
  assert.ok(summary.includes("No actionable work"));
});

test("formatPickupScanSummary returns structured text for candidates", () => {
  seedManagedTask({
    sourceId: "summary-task-1",
    title: "Send follow-up email reply to client",
  });
  seedManagedTask({
    sourceId: "summary-task-2",
    title: "Write recap notes and summary from meeting",
  });

  const result = pickupScanner.scanForPickupCandidates();
  const summary = pickupScanner.formatPickupScanSummary(result);
  assert.ok(summary.includes("actionable candidate"), `summary should mention candidates: ${summary}`);
  assert.ok(summary.includes("[draft-email]") || summary.includes("[create-note]"), `summary should contain action tags: ${summary}`);
});
