import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type StoreEntitiesModule = typeof import("../store/entities.js");
type AutomationExecutionModule = typeof import("./execution.js");
type ConfigModule = typeof import("../config.js");

let storeDb: StoreDbModule;
let storeEntities: StoreEntitiesModule;
let automationExecution: AutomationExecutionModule;
let configModule: ConfigModule;
const testHome = mkdtempSync(join(tmpdir(), "max-automation-execution-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  storeEntities = await import("../store/entities.js");
  automationExecution = await import("./execution.js");
  configModule = await import("../config.js");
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

test("approved Todoist execution claims the proposal before dispatch and emits a structured contract", async () => {
  const proposalId = createApprovedTodoistProposal({
    payload: {
      task: {
        content: "Follow up with customer",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        sourceDedupKey: "email-123",
      },
    },
  });

  let capturedPrompt = "";
  await automationExecution.autoExecuteApprovedProposal(proposalId, async (prompt) => {
    capturedPrompt = prompt;
    storeDb.completeAutomationProposal(proposalId, "applied", "Created the Todoist task and verified it.");
  });

  const proposal = storeDb.getAutomationProposal(proposalId);
  const traces = storeDb.listExecutionTraces({ proposalId, limit: 10 });
  assert.match(capturedPrompt, /normalized_todoist_execution_contract/);
  assert.match(capturedPrompt, /Do not call `claim_automation_proposal_execution` again\./);
  assert.match(capturedPrompt, /"proposalId":\s*\d+/);
  assert.equal(typeof proposal?.executionStartedAt, "string");
  assert.equal(proposal?.status, "applied");
  assert.deepEqual(
    traces.map((trace) => trace.eventKind),
    ["staged", "approved", "execution_started", "dispatch_started", "applied"],
  );
});

test("approved Todoist update execution emits a single-task update contract", async () => {
  const proposalId = createApprovedTodoistProposal({
    action: "update_task",
    payload: {
      task: {
        id: "todoist-task-123",
        content: "Follow up with customer",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      mutation: {
        operation: "update",
        tasks: [{
          id: "todoist-task-123",
          dueString: "tomorrow",
          priority: 4,
          labels: ["follow-up"],
        }],
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "user",
        scopeClass: "dedup-only",
        sourceDedupKey: "email-124",
      },
    },
  });

  let capturedPrompt = "";
  await automationExecution.autoExecuteApprovedProposal(proposalId, async (prompt) => {
    capturedPrompt = prompt;
    storeDb.completeAutomationProposal(proposalId, "applied", "Updated the Todoist task and verified the result.");
  });

  const proposal = storeDb.getAutomationProposal(proposalId);
  assert.equal(proposal?.status, "applied");
  assert.equal(typeof proposal?.executionStartedAt, "string");
  assert.match(capturedPrompt, /todoist-update-tasks/);
  assert.match(capturedPrompt, /"operation":\s*"update"/);
  assert.match(capturedPrompt, /"updatePlan":\s*\{/);
  assert.match(capturedPrompt, /"taskId":\s*"todoist-task-123"/);
  assert.doesNotMatch(capturedPrompt, /"reschedulePlan":\s*\{/);
});

test("stuck approved executions are marked failed for a clean retry", () => {
  const proposalId = createApprovedTodoistProposal({
    payload: {
      task: {
        content: "Recover a stuck task",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        sourceDedupKey: "email-stuck-1",
      },
    },
  });

  assert.equal(storeDb.claimAutomationProposalExecution(proposalId), true);
  storeDb.getDb().prepare(`
    UPDATE automation_proposals
    SET
      execution_started_at = ?,
      updated_at = ?
    WHERE id = ?
  `).run("2026-03-20T08:00:00.000Z", "2026-03-20T08:00:00.000Z", proposalId);

  const recovered = automationExecution.recoverStuckApprovedProposalExecutions({
    olderThanMinutes: 120,
  });
  const proposal = storeDb.getAutomationProposal(proposalId);
  const traces = storeDb.listExecutionTraces({ proposalId, limit: 10 });

  assert.equal(recovered.length, 1);
  assert.deepEqual(recovered[0], {
    proposalId,
    title: "Create Todoist follow-up",
    workflowRunId: null,
    executionStartedAt: "2026-03-20T08:00:00.000Z",
  });
  assert.equal(proposal?.status, "failed");
  assert.match(proposal?.resultNote ?? "", /remaining in progress since 2026-03-20T08:00:00.000Z/i);
  assert.ok(traces.some((trace) => trace.eventKind === "execution_recovered"));
  assert.ok(traces.some((trace) => trace.eventKind === "failed"));
});

test("stale pending proposals are expired during cleanup", () => {
  const proposalId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: "create",
    title: "Stale pending follow-up",
    summary: "This proposal has been waiting too long.",
  });

  const staleCreatedAt = new Date(Date.now() - (8 * 24 * 60 * 60_000)).toISOString();
  storeDb.getDb().prepare(`
    UPDATE automation_proposals
    SET created_at = ?, updated_at = ?
    WHERE id = ?
  `).run(staleCreatedAt, staleCreatedAt, proposalId);

  const expired = storeDb.expirePendingAutomationProposals({ olderThanHours: 24 * 7 });
  const proposal = storeDb.getAutomationProposal(proposalId);
  const traces = storeDb.listExecutionTraces({ proposalId, limit: 10 });

  assert.ok(expired.some((item) => item.id === proposalId));
  assert.equal(proposal?.status, "expired");
  assert.match(proposal?.resultNote ?? "", /Proposal expired after remaining pending/i);
  assert.ok(traces.some((trace) => trace.eventKind === "expired"));
});

test("approved Todoist reschedule execution emits a single-task reschedule contract", async () => {
  const proposalId = createApprovedTodoistProposal({
    action: "reschedule_task",
    payload: {
      task: {
        id: "todoist-task-456",
        content: "Book follow-up meeting",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      mutation: {
        operation: "reschedule",
        tasks: [{
          id: "todoist-task-456",
          date: "2026-03-25",
        }],
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "user",
        scopeClass: "dedup-only",
        sourceDedupKey: "email-125",
      },
    },
  });

  let capturedPrompt = "";
  await automationExecution.autoExecuteApprovedProposal(proposalId, async (prompt) => {
    capturedPrompt = prompt;
    storeDb.completeAutomationProposal(proposalId, "applied", "Rescheduled the Todoist task and verified the due date.");
  });

  const proposal = storeDb.getAutomationProposal(proposalId);
  assert.equal(proposal?.status, "applied");
  assert.equal(typeof proposal?.executionStartedAt, "string");
  assert.match(capturedPrompt, /todoist-reschedule-tasks/);
  assert.match(capturedPrompt, /"operation":\s*"reschedule"/);
  assert.match(capturedPrompt, /"reschedulePlan":\s*\{/);
  assert.match(capturedPrompt, /"dueDate":\s*"2026-03-25"/);
  assert.doesNotMatch(capturedPrompt, /"updatePlan":\s*\{/);
});

test("approved Todoist execution short-circuits duplicate task matches before dispatch", async () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "inbox-delta",
    triggerKind: "scheduled",
    scheduledFor: "2026-03-20T23:00:00.000Z",
  });
  storeDb.startWorkflowRun(runId, {
    startedAt: "2026-03-20T23:00:05.000Z",
  });

  storeDb.upsertEntityCatalogRecord({
    canonicalId: "task:v1:existing-1",
    entityType: "task",
    sourceSystem: "todoist",
    sourceKey: JSON.stringify({ provider: "todoist", sourceId: "existing-1" }),
    title: "Follow up with customer",
    metadataJson: JSON.stringify({
      workspaceScope: "microsoft",
      scopeClass: "managed",
      sourceDedupKey: "email-123",
      isCompleted: false,
      isArchived: false,
    }),
  });

  const proposalId = createApprovedTodoistProposal({
    payload: {
      task: {
        content: "Follow up with customer",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        sourceDedupKey: "email-123",
      },
    },
    workflowRunId: runId,
  });
  storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "email",
    provider: "outlook",
    sourceId: "message-123",
    title: "Customer asked for follow-up",
    role: "source",
  }]);

  let dispatched = false;
  await automationExecution.autoExecuteApprovedProposal(proposalId, async () => {
    dispatched = true;
  });

  const proposal = storeDb.getAutomationProposal(proposalId);
  const traces = storeDb.listExecutionTraces({ proposalId, limit: 10 });
  assert.equal(dispatched, false);
  assert.equal(proposal?.status, "applied");
  assert.match(proposal?.resultNote ?? "", /existing task 'Follow up with customer' already covers this work/i);
  assert.match(proposal?.resultNote ?? "", /exact source dedup/i);
  assert.ok(proposal?.completedAt);
  assert.ok(traces.some((trace) => trace.eventKind === "dedup_short_circuit"));
  assert.ok(traces.some((trace) => trace.eventKind === "applied"));

  const proposalEntities = storeDb.listAutomationProposalEntities(proposalId);
  assert.ok(
    proposalEntities.some((entity) => entity.canonicalId === "task:v1:existing-1" && entity.entityRole === "target"),
  );

  const events = storeDb.listWorkflowEntityEvents({ workflowRunId: runId, limit: 10 });
  assert.ok(
    events.some((event) => event.eventKind === "proposal_applied" && event.canonicalEntityId === "task:v1:existing-1"),
  );
});

test("prepareNoteWriteProposal resolves collection-based notes into a normalized contract", () => {
  const prepared = automationExecution.prepareNoteWriteProposal({
    note: {
      collection: "projects",
      folder: "Alpha",
      title: "Launch Plan",
      content: "# Launch Plan",
      mode: "create",
    },
  });

  assert.equal(prepared.ok, true);
  if (!prepared.ok) {
    return;
  }

  assert.equal(prepared.value.kind, "notes");
  assert.equal(prepared.value.action, "create_note");
  assert.equal(prepared.value.mode, "create");
  assert.match(prepared.value.targetPath, /20 Projects[\\/]Alpha[\\/]Launch Plan\.md$/);
  assert.deepEqual(prepared.value.payload, {
    note: {
      path: prepared.value.targetPath,
      content: "# Launch Plan",
      mode: "create",
    },
  });
});

test("prepareMeetingNoteWriteProposal routes project meeting notes into the project Meetings surface", () => {
  const prepared = automationExecution.prepareMeetingNoteWriteProposal({
    meeting: {
      project: "Alpha",
      topic: "Weekly Sync",
      date: "2026-03-21",
      attendees: ["Jonas", "Max"],
      summary: "Aligned on next steps.",
      decisions: ["Ship the briefing update this week."],
      actionItems: ["Draft the briefing outline."],
      followUps: ["Check open risks on Friday."],
      meetingId: "meeting-123",
      sourceEmailId: "email-456",
    },
  });

  assert.equal(prepared.ok, true);
  if (!prepared.ok) {
    return;
  }

  assert.equal(prepared.value.kind, "notes");
  assert.equal(prepared.value.action, "write_note");
  assert.match(prepared.value.targetPath, /20 Projects[\\/]Alpha[\\/]Meetings[\\/]2026-03-21 Weekly Sync\.md$/);
  assert.deepEqual(prepared.value.payload.meeting, {
    id: "meeting-123",
    title: "Weekly Sync",
    provider: "unknown",
  });
  assert.equal(prepared.value.payload.sourceEmailId, "email-456");
  assert.deepEqual(prepared.value.payload.metadata, {
    noteType: "meeting-note",
    surface: "project-meetings",
    project: "Alpha",
    attendees: ["Jonas", "Max"],
  });

  const notePayload = prepared.value.payload.note;
  assert.equal(typeof notePayload, "object");
  if (!notePayload || typeof notePayload !== "object") {
    return;
  }
  const content = "content" in notePayload && typeof notePayload.content === "string" ? notePayload.content : "";
  assert.match(content, /^# 2026-03-21 Weekly Sync/m);
  assert.match(content, /## Decisions/);
  assert.match(content, /- Ship the briefing update this week\./);
  assert.match(content, /## Action Items/);
  assert.match(content, /## Follow-Ups/);
});

test("prepareFileWriteProposal resolves relative file targets into a normalized contract", () => {
  const baseDir = join(testHome, "Docs");
  const prepared = automationExecution.prepareFileWriteProposal({
    file: {
      relativePath: "Status\\weekly.txt",
      baseDir,
      content: "steady",
      mode: "update",
    },
  });

  assert.equal(prepared.ok, true);
  if (!prepared.ok) {
    return;
  }

  assert.equal(prepared.value.kind, "files");
  assert.equal(prepared.value.action, "update_file");
  assert.equal(prepared.value.mode, "update");
  assert.equal(prepared.value.targetPath, join(baseDir, "Status", "weekly.txt"));
  assert.deepEqual(prepared.value.payload, {
    file: {
      path: join(baseDir, "Status", "weekly.txt"),
      content: "steady",
      mode: "update",
    },
  });
});

test("queued approved Todoist execution fails the proposal when dispatcher resolution crashes", async () => {
  const proposalId = createApprovedTodoistProposal({
    payload: {
      task: {
        content: "Follow up with customer",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        sourceDedupKey: "email-999",
      },
    },
  });

  automationExecution.queueApprovedProposalExecution(proposalId, async () => {
    throw new Error("dispatcher offline");
  });
  await new Promise((resolve) => setTimeout(resolve, 0));

  const proposal = storeDb.getAutomationProposal(proposalId);
  const traces = storeDb.listExecutionTraces({ proposalId, limit: 10 });
  assert.equal(proposal?.status, "failed");
  assert.match(proposal?.resultNote ?? "", /dispatcher offline/i);
  assert.ok(proposal?.completedAt);
  assert.deepEqual(
    traces.map((trace) => trace.eventKind),
    ["staged", "approved", "queued", "failed"],
  );
});

test("approved Todoist execution fails closed when dispatch returns without completing the proposal", async () => {
  const proposalId = createApprovedTodoistProposal({
    payload: {
      task: {
        content: "Follow up with customer",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        sourceDedupKey: "email-321",
      },
    },
  });

  await automationExecution.autoExecuteApprovedProposal(proposalId, async () => {});

  const proposal = storeDb.getAutomationProposal(proposalId);
  const traces = storeDb.listExecutionTraces({ proposalId, limit: 10 });
  assert.equal(proposal?.status, "failed");
  assert.match(
    proposal?.resultNote ?? "",
    /returned without marking the proposal applied or failed/i,
  );
  assert.ok(proposal?.completedAt);
  assert.deepEqual(
    traces.map((trace) => trace.eventKind),
    ["staged", "approved", "execution_started", "dispatch_started", "dispatch_incomplete", "failed"],
  );
});

test("approved Todoist execution retries transient dispatch failures and records recovery", async () => {
  const proposalId = createApprovedTodoistProposal({
    payload: {
      task: {
        content: "Follow up with customer",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        sourceDedupKey: "email-654",
      },
    },
  });

  let attempts = 0;
  await automationExecution.autoExecuteApprovedProposal(proposalId, async () => {
    attempts += 1;
    if (attempts === 1) {
      throw new Error("socket timeout");
    }
    storeDb.completeAutomationProposal(
      proposalId,
      "applied",
      "Created the Todoist task and verified the result.",
    );
  }, {
    sleep: async () => undefined,
  });

  const proposal = storeDb.getAutomationProposal(proposalId);
  const traces = storeDb.listExecutionTraces({ proposalId, limit: 20 });
  assert.equal(attempts, 2);
  assert.equal(proposal?.status, "applied");
  assert.deepEqual(
    traces.map((trace) => trace.eventKind),
    [
      "staged",
      "approved",
      "execution_started",
      "dispatch_started",
      "retry_scheduled",
      "retry_started",
      "dispatch_started",
      "applied",
      "recovered",
    ],
  );
});

test("approved Todoist execution exhausts retries for persistent transient dispatch failures", async () => {
  const proposalId = createApprovedTodoistProposal({
    payload: {
      task: {
        content: "Follow up with customer",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        sourceDedupKey: "email-777",
      },
    },
  });

  let attempts = 0;
  await automationExecution.autoExecuteApprovedProposal(proposalId, async () => {
    attempts += 1;
    throw new Error("ECONNREFUSED");
  }, {
    sleep: async () => undefined,
  });

  const proposal = storeDb.getAutomationProposal(proposalId);
  const traces = storeDb.listExecutionTraces({ proposalId, limit: 20 });
  assert.equal(attempts, 3);
  assert.equal(proposal?.status, "failed");
  assert.match(proposal?.resultNote ?? "", /Attempt 1\/3 failed\./);
  assert.match(proposal?.resultNote ?? "", /Attempt 2\/3 failed\./);
  assert.match(proposal?.resultNote ?? "", /Final failure: Automatic Todoist execution could not be started: ECONNREFUSED/);
  assert.deepEqual(
    traces.map((trace) => trace.eventKind),
    [
      "staged",
      "approved",
      "execution_started",
      "dispatch_started",
      "retry_scheduled",
      "retry_started",
      "dispatch_started",
      "retry_scheduled",
      "retry_started",
      "dispatch_started",
      "dispatch_failed",
      "failed",
    ],
  );
});

test("approved Todoist execution does not retry non-retryable dispatch failures", async () => {
  const proposalId = createApprovedTodoistProposal({
    payload: {
      task: {
        content: "Follow up with customer",
        projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
        projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
        sectionName: "📋 Backlog",
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        sourceDedupKey: "email-888",
      },
    },
  });

  let attempts = 0;
  await automationExecution.autoExecuteApprovedProposal(proposalId, async () => {
    attempts += 1;
    throw new Error("invalid request payload");
  }, {
    sleep: async () => undefined,
  });

  const proposal = storeDb.getAutomationProposal(proposalId);
  const traces = storeDb.listExecutionTraces({ proposalId, limit: 20 });
  assert.equal(attempts, 1);
  assert.equal(proposal?.status, "failed");
  assert.doesNotMatch(proposal?.resultNote ?? "", /Retrying in/);
  assert.deepEqual(
    traces.map((trace) => trace.eventKind),
    ["staged", "approved", "execution_started", "dispatch_started", "dispatch_failed", "failed"],
  );
});

function createApprovedTodoistProposal(args: {
  payload: Record<string, unknown>;
  workflowRunId?: number;
  action?: string;
}): number {
  const proposalId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: args.action ?? "create_task",
    title: "Create Todoist follow-up",
    summary: "Create the follow-up task in Todoist.",
    payloadJson: JSON.stringify(args.payload),
    sourceWorkflow: "inbox-delta",
    workflowRunId: args.workflowRunId,
  });
  const approved = storeDb.decideAutomationProposal(proposalId, "approved");
  assert.equal(approved, true);
  return proposalId;
}
