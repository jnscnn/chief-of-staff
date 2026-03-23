import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type StoreEntitiesModule = typeof import("../store/entities.js");
type PickupScannerModule = typeof import("../todoist/pickup-scanner.js");
type CompletionFeedbackModule = typeof import("./completion-feedback.js");

let storeDb: StoreDbModule;
let storeEntities: StoreEntitiesModule;
let pickupScanner: PickupScannerModule;
let completionFeedback: CompletionFeedbackModule;
const testHome = mkdtempSync(join(tmpdir(), "max-task-sync-loop-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  storeEntities = await import("../store/entities.js");
  pickupScanner = await import("../todoist/pickup-scanner.js");
  completionFeedback = await import("./completion-feedback.js");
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

function seedManagedTask(args: {
  sourceId: string;
  title: string;
  metadata?: Record<string, unknown>;
}): void {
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

function seedDedupOnlyTask(args: {
  sourceId: string;
  title: string;
}): void {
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

function seedContextOnlyTask(args: {
  sourceId: string;
  title: string;
}): void {
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: args.sourceId,
    title: args.title,
    metadata: {
      managedBy: "user",
      scopeClass: "context-only",
      workspaceScope: "microsoft",
    },
  });
}

function createApprovedProposal(args: {
  kind: "todoist" | "email" | "notes";
  action: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  sourceWorkflow?: string;
}): number {
  const proposalId = storeDb.createAutomationProposal({
    kind: args.kind,
    action: args.action,
    title: args.title,
    summary: args.summary,
    payloadJson: JSON.stringify(args.payload),
    sourceWorkflow: args.sourceWorkflow ?? "follow-through-loop",
  });
  storeDb.decideAutomationProposal(proposalId, "approved");
  return proposalId;
}

// ──────────────────────────────────────────────────────────────────────
// Scenario 1: Pickup → Execute → Complete cycle
// ──────────────────────────────────────────────────────────────────────

test("full loop: scanner identifies draft-email task, proposal applied, completion feedback fires", () => {
  seedManagedTask({
    sourceId: "loop-email-task-1",
    title: "Reply to vendor email about pricing",
  });

  // Step 1: Scanner picks up the task
  const scanResult = pickupScanner.scanForPickupCandidates();
  const candidate = scanResult.candidates.find(c => c.taskId === "loop-email-task-1");
  assert.ok(candidate, "scanner should identify the email task");
  assert.equal(candidate!.action, "draft-email");

  // Step 2: Create and apply a proposal (simulating execution)
  const proposalId = createApprovedProposal({
    kind: "email",
    action: "create_draft",
    title: "Draft vendor pricing follow-up",
    summary: "Draft a reply to the vendor about pricing.",
    payload: { to: "vendor@example.com", subject: "Re: Pricing", body: "Thanks for the quote." },
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "loop-email-task-1",
    title: "Reply to vendor email about pricing",
    role: "source",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  }]);

  storeDb.completeAutomationProposal(proposalId, "applied", "Draft created in Outlook.");

  // Step 3: Completion feedback should fire
  const feedback = completionFeedback.analyzeCompletionFeedback(proposalId);
  assert.ok(feedback.feedbackActions.length >= 2, "should have at least link-artifact and update-description actions");

  const linkAction = feedback.feedbackActions.find(a => a.kind === "link-artifact");
  assert.ok(linkAction, "should produce link-artifact action");
  assert.equal(linkAction!.targetTaskId, "loop-email-task-1");

  const completeAction = feedback.feedbackActions.find(a => a.kind === "stage-task-complete");
  assert.ok(completeAction, "should produce stage-task-complete for managed task");
  assert.equal(completeAction!.targetTaskId, "loop-email-task-1");
});

test("full loop: scanner identifies create-note task, execution closes the loop with completion staging", () => {
  seedManagedTask({
    sourceId: "loop-note-task-1",
    title: "Write summary notes for quarterly review recap",
  });

  // Step 1: Scanner picks up the task
  const scanResult = pickupScanner.scanForPickupCandidates();
  const candidate = scanResult.candidates.find(c => c.taskId === "loop-note-task-1");
  assert.ok(candidate, "scanner should identify the note task");
  assert.equal(candidate!.action, "create-note");

  // Step 2: Create and apply a note proposal
  const proposalId = createApprovedProposal({
    kind: "notes",
    action: "create_note",
    title: "Q3 review recap note",
    summary: "Create quarterly review recap note.",
    payload: { content: "# Q3 Review Recap", collection: "projects", title: "Q3 Recap" },
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "loop-note-task-1",
    title: "Write summary notes for quarterly review recap",
    role: "source",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  }]);

  storeDb.completeAutomationProposal(proposalId, "applied", "Note written to vault.");

  // Step 3: Completion feedback stages follow-up proposals
  const feedback = completionFeedback.analyzeCompletionFeedback(proposalId);
  const stagedCount = completionFeedback.stageCompletionFeedbackProposals(feedback, "follow-through-loop");
  assert.ok(stagedCount >= 1, "should stage at least 1 follow-up proposal");

  const pendingProposals = storeDb.listAutomationProposals("pending", 50);
  const feedbackProposals = pendingProposals.filter(p =>
    p.sourceWorkflow === "follow-through-loop" && p.dedupKey?.startsWith("completion-feedback:"),
  );
  assert.ok(feedbackProposals.length >= 1, "should have staged feedback proposals in the queue");
});

test("full loop: task no longer appears in scanner after proposal is in flight", () => {
  seedManagedTask({
    sourceId: "inflight-loop-task",
    title: "Send follow-up email reply to customer",
  });

  // Verify it appears initially
  const beforeScan = pickupScanner.scanForPickupCandidates();
  assert.ok(
    beforeScan.candidates.some(c => c.taskId === "inflight-loop-task"),
    "task should appear before proposal",
  );

  // Create a pending proposal for this task
  storeDb.createAutomationProposal({
    kind: "email",
    action: "create_draft",
    title: "Draft follow-up",
    summary: "Draft a follow-up email.",
    payloadJson: JSON.stringify({ task: { id: "inflight-loop-task" } }),
    sourceWorkflow: "follow-through-loop",
  });

  // Task should no longer appear
  const afterScan = pickupScanner.scanForPickupCandidates();
  const inflightCandidate = afterScan.candidates.find(c => c.taskId === "inflight-loop-task");
  assert.equal(inflightCandidate, undefined, "task should be excluded while proposal is in flight");
  assert.ok(afterScan.skippedInFlight >= 1);
});

// ──────────────────────────────────────────────────────────────────────
// Scenario 2: Completion feedback updates task metadata
// ──────────────────────────────────────────────────────────────────────

test("completion feedback: applied email proposal produces update-description with execution record", () => {
  seedManagedTask({
    sourceId: "feedback-email-task",
    title: "Send status update email to leadership",
  });

  const proposalId = createApprovedProposal({
    kind: "email",
    action: "create_draft",
    title: "Leadership status update draft",
    summary: "Draft status update for leadership.",
    payload: { to: "leadership@contoso.com", subject: "Status Update", body: "Update content" },
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "feedback-email-task",
    title: "Send status update email to leadership",
    role: "source",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  }]);

  storeDb.completeAutomationProposal(proposalId, "applied", "Draft created.");

  const feedback = completionFeedback.analyzeCompletionFeedback(proposalId);

  const updateAction = feedback.feedbackActions.find(a => a.kind === "update-task-description");
  assert.ok(updateAction, "should produce update-task-description");
  assert.equal(updateAction!.targetTaskId, "feedback-email-task");
  assert.ok(updateAction!.artifactSummary.includes("Email draft"), "artifact summary should mention email draft");
});

test("completion feedback: create-note proposal stages description update and completion for managed task", () => {
  seedManagedTask({
    sourceId: "feedback-note-task",
    title: "Create meeting recap notes",
  });

  const proposalId = createApprovedProposal({
    kind: "notes",
    action: "create_note",
    title: "Meeting recap",
    summary: "Create meeting recap.",
    payload: { content: "# Recap", collection: "projects", title: "Recap" },
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "feedback-note-task",
    title: "Create meeting recap notes",
    role: "source",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  }]);

  storeDb.completeAutomationProposal(proposalId, "applied", "Note written.");

  const feedback = completionFeedback.analyzeCompletionFeedback(proposalId);

  const noteUpdateAction = feedback.feedbackActions.find(a => a.kind === "update-task-description");
  assert.ok(noteUpdateAction, "should produce update-task-description for note");
  assert.ok(noteUpdateAction!.artifactSummary.includes("Note created"), "should reference the created note");

  const completeAction = feedback.feedbackActions.find(a => a.kind === "stage-task-complete");
  assert.ok(completeAction, "should stage completion for managed task");
  assert.equal(completeAction!.targetTaskId, "feedback-note-task");

  // Stage the proposals and verify they appear in the queue
  const stagedCount = completionFeedback.stageCompletionFeedbackProposals(feedback, "follow-through-loop");
  assert.ok(stagedCount >= 2, "should stage both description update and completion proposals");
});

test("completion feedback: no feedback for non-applied proposals", () => {
  seedManagedTask({
    sourceId: "pending-feedback-task",
    title: "Pending email task",
  });

  const proposalId = storeDb.createAutomationProposal({
    kind: "email",
    action: "create_draft",
    title: "Draft pending",
    summary: "Draft a pending email.",
    payloadJson: JSON.stringify({ to: "a@b.com", subject: "Hi", body: "Hello" }),
    sourceWorkflow: "follow-through-loop",
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "pending-feedback-task",
    title: "Pending email task",
    role: "source",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  }]);

  // Proposal is still pending (not approved or applied)
  const feedback = completionFeedback.analyzeCompletionFeedback(proposalId);
  assert.equal(feedback.feedbackActions.length, 0, "should produce no feedback for non-applied proposals");
});

// ──────────────────────────────────────────────────────────────────────
// Scenario 4: Batch execution — multiple candidates
// ──────────────────────────────────────────────────────────────────────

test("batch: scanner returns multiple candidates and each gets independent completion feedback", () => {
  seedManagedTask({
    sourceId: "batch-task-email",
    title: "Reply to partner email about contract",
  });
  seedManagedTask({
    sourceId: "batch-task-note",
    title: "Write summary notes for team standup recap",
  });
  seedManagedTask({
    sourceId: "batch-task-email-2",
    title: "Send follow-up email reply to vendor",
  });

  // Step 1: Scanner should find all 3
  const scanResult = pickupScanner.scanForPickupCandidates();
  const batchCandidates = scanResult.candidates.filter(c =>
    ["batch-task-email", "batch-task-note", "batch-task-email-2"].includes(c.taskId),
  );
  assert.equal(batchCandidates.length, 3, "should find all 3 batch candidates");

  // Step 2: Create proposals for each
  const proposalIds: number[] = [];
  const candidateConfigs = [
    {
      kind: "email" as const,
      action: "create_draft",
      title: "Contract reply draft",
      summary: "Draft contract reply.",
      taskSourceId: "batch-task-email",
      taskTitle: "Reply to partner email about contract",
      payload: { to: "partner@example.com", subject: "Re: Contract", body: "Agreed." },
    },
    {
      kind: "notes" as const,
      action: "create_note",
      title: "Standup recap note",
      summary: "Create standup recap.",
      taskSourceId: "batch-task-note",
      taskTitle: "Write summary notes for team standup recap",
      payload: { content: "# Standup Recap", collection: "projects", title: "Standup Recap" },
    },
    {
      kind: "email" as const,
      action: "create_draft",
      title: "Vendor follow-up draft",
      summary: "Draft vendor follow-up.",
      taskSourceId: "batch-task-email-2",
      taskTitle: "Send follow-up email reply to vendor",
      payload: { to: "vendor@example.com", subject: "Follow up", body: "Checking in." },
    },
  ];

  for (const config of candidateConfigs) {
    const proposalId = createApprovedProposal({
      kind: config.kind,
      action: config.action,
      title: config.title,
      summary: config.summary,
      payload: config.payload,
    });
    storeEntities.linkAutomationProposalEntities(proposalId, [{
      type: "task",
      provider: "todoist",
      sourceId: config.taskSourceId,
      title: config.taskTitle,
      role: "source",
      metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
    }]);
    storeDb.completeAutomationProposal(proposalId, "applied", `${config.title} completed.`);
    proposalIds.push(proposalId);
  }

  // Step 3: Completion feedback should fire for each
  let totalFeedbackActions = 0;
  for (const proposalId of proposalIds) {
    const feedback = completionFeedback.analyzeCompletionFeedback(proposalId);
    assert.ok(feedback.feedbackActions.length >= 1, `proposal ${proposalId} should have at least 1 feedback action`);
    totalFeedbackActions += feedback.feedbackActions.length;

    const linkAction = feedback.feedbackActions.find(a => a.kind === "link-artifact");
    assert.ok(linkAction, `proposal ${proposalId} should have a link-artifact action`);
  }
  assert.ok(totalFeedbackActions >= 6, "should have at least 6 total feedback actions across 3 proposals");
});

test("batch: all candidates carry correct entity links back to their source tasks", () => {
  seedManagedTask({ sourceId: "link-batch-1", title: "Draft email reply to Alice" });
  seedManagedTask({ sourceId: "link-batch-2", title: "Draft email reply to Bob" });

  const proposals: Array<{ id: number; taskSourceId: string }> = [];
  for (const [sourceId, name] of [["link-batch-1", "Alice"], ["link-batch-2", "Bob"]] as const) {
    const proposalId = createApprovedProposal({
      kind: "email",
      action: "create_draft",
      title: `Draft reply to ${name}`,
      summary: `Draft reply to ${name}.`,
      payload: { to: `${name.toLowerCase()}@example.com`, subject: "Hi", body: "Hello" },
    });
    storeEntities.linkAutomationProposalEntities(proposalId, [{
      type: "task",
      provider: "todoist",
      sourceId,
      title: `Draft email reply to ${name}`,
      role: "source",
      metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
    }]);
    proposals.push({ id: proposalId, taskSourceId: sourceId });
  }

  // Each proposal should have its correct source entity linked
  for (const { id, taskSourceId } of proposals) {
    const entities = storeDb.listAutomationProposalEntities(id);
    const sourceEntity = entities.find(e => e.entityRole === "source" && e.entityType === "task");
    assert.ok(sourceEntity, `proposal ${id} should have a source task entity`);

    const sourceKey = JSON.parse(sourceEntity!.sourceKey) as { sourceId?: string };
    assert.equal(sourceKey.sourceId, taskSourceId, `proposal ${id} entity should link back to ${taskSourceId}`);
  }
});

// ──────────────────────────────────────────────────────────────────────
// Scenario 5: Scope gating — only managed tasks auto-execute
// ──────────────────────────────────────────────────────────────────────

test("scope gating: managed task appears in pickup candidates", () => {
  seedManagedTask({
    sourceId: "scope-managed-1",
    title: "Reply to stakeholder email about timeline",
  });

  const scanResult = pickupScanner.scanForPickupCandidates();
  const candidate = scanResult.candidates.find(c => c.taskId === "scope-managed-1");
  assert.ok(candidate, "managed task should appear in pickup candidates");
  assert.equal(candidate!.action, "draft-email");
});

test("scope gating: dedup-only task does not appear in pickup candidates", () => {
  seedDedupOnlyTask({
    sourceId: "scope-dedup-1",
    title: "Reply to boss about quarterly email update",
  });

  const scanResult = pickupScanner.scanForPickupCandidates();
  const candidate = scanResult.candidates.find(c => c.taskId === "scope-dedup-1");
  assert.equal(candidate, undefined, "dedup-only task should not appear in pickup candidates");
});

test("scope gating: context-only task does not appear in pickup candidates", () => {
  seedContextOnlyTask({
    sourceId: "scope-context-1",
    title: "Send context email follow-up to team",
  });

  const scanResult = pickupScanner.scanForPickupCandidates();
  const candidate = scanResult.candidates.find(c => c.taskId === "scope-context-1");
  assert.equal(candidate, undefined, "context-only task should not appear in pickup candidates");
});

test("scope gating: completion feedback does not auto-complete user-managed tasks", () => {
  seedDedupOnlyTask({
    sourceId: "scope-dedup-complete",
    title: "Review budget proposal document",
  });

  const proposalId = createApprovedProposal({
    kind: "notes",
    action: "create_note",
    title: "Budget review notes",
    summary: "Create budget review notes.",
    payload: { content: "# Budget Review", collection: "projects", title: "Budget Review" },
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "scope-dedup-complete",
    title: "Review budget proposal document",
    role: "source",
    metadata: { managedBy: "user", scopeClass: "dedup-only", workspaceScope: "microsoft" },
  }]);

  storeDb.completeAutomationProposal(proposalId, "applied", "Note written.");

  const feedback = completionFeedback.analyzeCompletionFeedback(proposalId);
  const completeActions = feedback.feedbackActions.filter(a => a.kind === "stage-task-complete");
  assert.equal(completeActions.length, 0, "should not auto-complete user-managed tasks");
});

test("scope gating: all three scope classes behave correctly in a single scan", () => {
  seedManagedTask({
    sourceId: "scope-mix-managed",
    title: "Send follow-up email reply to partner",
  });
  seedDedupOnlyTask({
    sourceId: "scope-mix-dedup",
    title: "Reply to boss about quarterly email schedule",
  });
  seedContextOnlyTask({
    sourceId: "scope-mix-context",
    title: "Send context update email to vendors",
  });

  const scanResult = pickupScanner.scanForPickupCandidates();

  assert.ok(
    scanResult.candidates.some(c => c.taskId === "scope-mix-managed"),
    "managed task should be in candidates",
  );
  assert.equal(
    scanResult.candidates.find(c => c.taskId === "scope-mix-dedup"),
    undefined,
    "dedup-only task should not be in candidates",
  );
  assert.equal(
    scanResult.candidates.find(c => c.taskId === "scope-mix-context"),
    undefined,
    "context-only task should not be in candidates",
  );
});
