import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type StoreEntitiesModule = typeof import("../store/entities.js");
type ProposalSurfaceModule = typeof import("./proposal-surface.js");

let storeDb: StoreDbModule;
let storeEntities: StoreEntitiesModule;
let proposalSurface: ProposalSurfaceModule;
const testHome = mkdtempSync(join(tmpdir(), "max-proposal-surface-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  storeEntities = await import("../store/entities.js");
  proposalSurface = await import("./proposal-surface.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM execution_traces;
    DELETE FROM entity_relationships;
    DELETE FROM automation_proposal_entities;
    DELETE FROM entity_catalog;
    DELETE FROM automation_proposals;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

test("proposal list screen shows Todoist autonomy scope for scoped proposals", () => {
  storeDb.createAutomationProposal({
    kind: "todoist",
    action: "reschedule",
    title: "Reschedule follow-up",
    summary: "Move the follow-up task by one day.",
    payloadJson: JSON.stringify({
      task: {
        content: "Follow up with customer",
      },
      workgraph: {
        scopeClass: "dedup-only",
      },
    }),
    sourceWorkflow: "task-sync",
  });

  const screen = proposalSurface.buildProposalListScreen("pending", 0);
  assert.match(screen.fallback, /Scope: dedup-only \(proposal-first\)/);
});

test("proposal detail screen shows Todoist autonomy scope for scoped proposals", () => {
  const proposalId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: "update_task",
    title: "Update Microsoft task",
    summary: "Adjust a managed task.",
    payloadJson: JSON.stringify({
      task: {
        content: "Adjust Microsoft task",
      },
      workgraph: {
        scopeClass: "managed",
      },
    }),
    sourceWorkflow: "task-sync",
  });
  const proposal = storeDb.getAutomationProposal(proposalId);
  assert.ok(proposal);

  const screen = proposalSurface.buildProposalDetailScreen(
    proposal!,
    { filter: "pending", page: 0 },
  );
  assert.match(screen.fallback, /Scope: managed \(autonomous hygiene\)/);
});

test("proposal detail screen includes execution trace lines when present", () => {
  const proposalId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: "create_task",
    title: "Create follow-up",
    summary: "Create the follow-up task.",
    sourceWorkflow: "task-sync",
  });
  const proposal = storeDb.getAutomationProposal(proposalId);
  assert.ok(proposal);

  storeDb.appendExecutionTrace({
    proposalId,
    eventKind: "approved",
    message: "Operator approved this proposal.",
    createdAt: "2026-03-21T08:00:00.000Z",
  });
  storeDb.appendExecutionTrace({
    proposalId,
    eventKind: "execution_started",
    message: "Automatic execution started.",
    createdAt: "2026-03-21T08:00:01.000Z",
  });

  const screen = proposalSurface.buildProposalDetailScreen(
    proposal!,
    { filter: "pending", page: 0 },
    storeDb.listExecutionTraces({ proposalId, limit: 10 }),
  );
  assert.match(screen.fallback, /Execution trace/);
  assert.match(screen.fallback, /Operator approved this proposal\./);
  assert.match(screen.fallback, /Automatic execution started\./);
});

test("proposal detail screen includes linked entities when present", () => {
  const proposalId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: "create_task",
    title: "Create linked follow-up",
    summary: "Stage a task from an escalation email.",
    sourceWorkflow: "task-sync",
  });
  const proposal = storeDb.getAutomationProposal(proposalId);
  assert.ok(proposal);

  storeEntities.linkAutomationProposalEntities(proposalId, [
    {
      type: "email",
      provider: "outlook",
      sourceId: "message-linked-1",
      title: "Escalation email",
      role: "source",
    },
    {
      type: "task",
      provider: "todoist",
      sourceId: "todoist-linked-1",
      title: "Follow up with customer",
      role: "target",
    },
  ]);

  const screen = proposalSurface.buildProposalDetailScreen(
    proposal!,
    { filter: "pending", page: 0 },
    [],
    storeDb.listAutomationProposalEntities(proposalId),
  );
  assert.match(screen.fallback, /Linked entities: 2/);
  assert.match(screen.fallback, /source: email[,—] Escalation email/);
  assert.match(screen.fallback, /target: task[,—] Follow up with customer/);
});

test("proposal detail screen shows provenance chain from linked task to source email", () => {
  const proposalId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: "create_task",
    title: "Create follow-up from task",
    summary: "Draft a follow-up based on an existing task.",
    sourceWorkflow: "task-sync",
  });
  const proposal = storeDb.getAutomationProposal(proposalId);
  assert.ok(proposal);

  const sourceEmail = storeEntities.upsertCanonicalEntity({
    type: "email",
    provider: "outlook",
    sourceId: "proposal-source-email",
    title: "Azure escalation",
    role: "source",
  });
  const sourceTask = storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "proposal-source-task",
    title: "Follow up with Alex",
    role: "source",
  });

  storeEntities.recordTaskTargetEntityRelationships(
    sourceTask.canonicalId,
    [{ canonicalId: sourceEmail.canonicalId, entityRole: "source" }],
    { createdBy: "manual" },
  );
  storeEntities.linkAutomationProposalEntities(proposalId, [
    {
      canonicalId: sourceTask.canonicalId,
      type: "task",
      role: "source",
    },
  ]);

  const screen = proposalSurface.buildProposalDetailScreen(
    proposal!,
    { filter: "pending", page: 0 },
    [],
    storeDb.listAutomationProposalEntities(proposalId),
  );
  assert.match(screen.fallback, /Provenance/);
  assert.match(screen.fallback, /Created from ✅ Follow up with Alex which originated from 📧 Azure escalation\./);
});
