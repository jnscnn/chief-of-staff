import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type StoreEntitiesModule = typeof import("../store/entities.js");
type CompletionFeedbackModule = typeof import("./completion-feedback.js");

let storeDb: StoreDbModule;
let storeEntities: StoreEntitiesModule;
let completionFeedback: CompletionFeedbackModule;
const testHome = mkdtempSync(join(tmpdir(), "max-completion-feedback-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  storeEntities = await import("../store/entities.js");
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

test("analyzeCompletionFeedback returns empty for non-applied proposals", () => {
  const proposalId = storeDb.createAutomationProposal({
    kind: "email",
    action: "create_draft",
    title: "Draft follow-up email",
    summary: "Draft a follow-up email to the vendor.",
    payloadJson: JSON.stringify({ to: "vendor@example.com", subject: "Follow up", body: "Hi" }),
    sourceWorkflow: "follow-through-loop",
  });

  const result = completionFeedback.analyzeCompletionFeedback(proposalId);
  assert.equal(result.feedbackActions.length, 0);
});

test("analyzeCompletionFeedback returns empty for proposals without linked entities", () => {
  const proposalId = storeDb.createAutomationProposal({
    kind: "email",
    action: "create_draft",
    title: "Draft follow-up email",
    summary: "Draft a follow-up email.",
    payloadJson: JSON.stringify({ to: "a@b.com", subject: "Hi", body: "Hello" }),
    sourceWorkflow: "follow-through-loop",
  });
  storeDb.decideAutomationProposal(proposalId, "approved");
  storeDb.completeAutomationProposal(proposalId, "applied", "Draft created.");

  const result = completionFeedback.analyzeCompletionFeedback(proposalId);
  assert.equal(result.feedbackActions.length, 0);
});

test("analyzeCompletionFeedback produces link-artifact and update-description for email proposals with source task", () => {
  // Create a source task entity
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "task-follow-up-42",
    title: "Send follow-up email to vendor",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  });

  // Create and complete an email proposal
  const proposalId = storeDb.createAutomationProposal({
    kind: "email",
    action: "create_draft",
    title: "Draft vendor follow-up",
    summary: "Draft a follow-up email to the vendor.",
    payloadJson: JSON.stringify({ to: "vendor@example.com", subject: "Follow up", body: "Hello" }),
    sourceWorkflow: "follow-through-loop",
  });

  // Link the source task entity to the proposal as source
  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "task-follow-up-42",
    title: "Send follow-up email to vendor",
    role: "source",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  }]);

  storeDb.decideAutomationProposal(proposalId, "approved");
  storeDb.completeAutomationProposal(proposalId, "applied", "Draft created in Outlook.");

  const result = completionFeedback.analyzeCompletionFeedback(proposalId);
  assert.ok(result.feedbackActions.length >= 2, `expected at least 2 actions, got ${result.feedbackActions.length}`);

  const linkAction = result.feedbackActions.find(a => a.kind === "link-artifact");
  assert.ok(linkAction, "should have a link-artifact action");
  assert.equal(linkAction!.targetTaskId, "task-follow-up-42");

  const updateAction = result.feedbackActions.find(a => a.kind === "update-task-description");
  assert.ok(updateAction, "should have an update-task-description action");
  assert.ok(updateAction!.artifactSummary.includes("Email draft"));
});

test("analyzeCompletionFeedback produces stage-task-complete for managed source tasks", () => {
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "managed-task-99",
    title: "Write meeting recap note",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  });

  const proposalId = storeDb.createAutomationProposal({
    kind: "notes",
    action: "create_note",
    title: "Meeting recap note",
    summary: "Create meeting recap note.",
    payloadJson: JSON.stringify({ content: "# Recap", collection: "projects", title: "Recap" }),
    sourceWorkflow: "follow-through-loop",
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "managed-task-99",
    title: "Write meeting recap note",
    role: "source",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  }]);

  storeDb.decideAutomationProposal(proposalId, "approved");
  storeDb.completeAutomationProposal(proposalId, "applied", "Note written to vault.");

  const result = completionFeedback.analyzeCompletionFeedback(proposalId);
  const completeAction = result.feedbackActions.find(a => a.kind === "stage-task-complete");
  assert.ok(completeAction, "should have a stage-task-complete action");
  assert.equal(completeAction!.targetTaskId, "managed-task-99");
});

test("stageCompletionFeedbackProposals creates follow-up proposals from feedback", () => {
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "stage-task-77",
    title: "Reply to CFO email",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  });

  const proposalId = storeDb.createAutomationProposal({
    kind: "email",
    action: "create_draft",
    title: "CFO follow-up draft",
    summary: "Draft reply to CFO.",
    payloadJson: JSON.stringify({ to: "cfo@contoso.com", subject: "Re: Budget", body: "Thanks" }),
    sourceWorkflow: "follow-through-loop",
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "stage-task-77",
    title: "Reply to CFO email",
    role: "source",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  }]);

  storeDb.decideAutomationProposal(proposalId, "approved");
  storeDb.completeAutomationProposal(proposalId, "applied", "Draft created.");

  const feedback = completionFeedback.analyzeCompletionFeedback(proposalId);
  const stagedCount = completionFeedback.stageCompletionFeedbackProposals(feedback, "follow-through-loop");

  assert.ok(stagedCount >= 1, `expected at least 1 staged proposal, got ${stagedCount}`);

  // Verify the staged proposals exist
  const allProposals = storeDb.listAutomationProposals("pending", 50);
  const feedbackProposals = allProposals.filter(p =>
    p.sourceWorkflow === "follow-through-loop" && p.dedupKey?.startsWith("completion-feedback:"),
  );
  assert.ok(feedbackProposals.length >= 1, `expected at least 1 feedback proposal, got ${feedbackProposals.length}`);
});

test("analyzeCompletionFeedback does not produce stage-task-complete for user-managed tasks", () => {
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "user-task-88",
    title: "Review budget proposal",
    metadata: { managedBy: "user", scopeClass: "dedup-only", workspaceScope: "microsoft" },
  });

  const proposalId = storeDb.createAutomationProposal({
    kind: "notes",
    action: "create_note",
    title: "Budget review notes",
    summary: "Create budget review notes.",
    payloadJson: JSON.stringify({ content: "# Budget", collection: "projects", title: "Budget" }),
    sourceWorkflow: "follow-through-loop",
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "task",
    provider: "todoist",
    sourceId: "user-task-88",
    title: "Review budget proposal",
    role: "source",
    metadata: { managedBy: "user", scopeClass: "dedup-only", workspaceScope: "microsoft" },
  }]);

  storeDb.decideAutomationProposal(proposalId, "approved");
  storeDb.completeAutomationProposal(proposalId, "applied", "Note written.");

  const result = completionFeedback.analyzeCompletionFeedback(proposalId);
  const completeActions = result.feedbackActions.filter(a => a.kind === "stage-task-complete");
  assert.equal(completeActions.length, 0, "should not auto-complete user-managed tasks");
});
