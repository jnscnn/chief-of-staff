import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("./db.js");
type StoreEntitiesModule = typeof import("./entities.js");
type AutomationExecutionModule = typeof import("../automation/execution.js");
type ConfigModule = typeof import("../config.js");

let storeDb: StoreDbModule;
let storeEntities: StoreEntitiesModule;
let automationExecution: AutomationExecutionModule;
let configModule: ConfigModule;
const testHome = mkdtempSync(join(tmpdir(), "max-workflow-run-context-"));

function createScheduledRun(workflowSlug: string): number {
  const runId = storeDb.createWorkflowRun({
    workflowSlug,
    triggerKind: "scheduled",
    scheduledFor: "2026-01-01T08:00:00.000Z",
  });
  storeDb.startWorkflowRun(runId, {
    startedAt: "2026-01-01T08:00:05.000Z",
  });
  return runId;
}

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("./db.js");
  storeEntities = await import("./entities.js");
  automationExecution = await import("../automation/execution.js");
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
    DELETE FROM shown_items;
    DELETE FROM workflow_runs;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

test("workflow and proposal lifecycle writes operator-visible execution traces", () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "task-sync",
    triggerKind: "scheduled",
    scheduledFor: "2026-01-01T08:00:00.000Z",
  });
  storeDb.startWorkflowRun(runId, {
    startedAt: "2026-01-01T08:00:05.000Z",
  });
  storeDb.appendExecutionTrace({
    workflowRunId: runId,
    eventKind: "retry_scheduled",
    message: "Attempt 1/3 failed. Recoverable execution error: socket closed. Retrying in 5s.",
    createdAt: "2026-01-01T08:00:06.000Z",
  });
  storeDb.completeWorkflowRun(runId, {
    completedAt: "2026-01-01T08:00:20.000Z",
    resultSummary: "Attempt 2/3 recovered. The workflow completed after a retry.\n\nFinal result:\nAll clear.",
  });

  const runTraces = storeDb.listExecutionTraces({ workflowRunId: runId, limit: 10 });
  assert.deepEqual(
    new Set(runTraces.map((trace) => trace.eventKind)),
    new Set(["queued", "started", "retry_scheduled", "completed"]),
  );

  const proposalId = storeDb.createAutomationProposal({
    kind: "files",
    action: "write_file",
    title: "Write status export",
    summary: "Write an updated status export.",
    sourceWorkflow: "task-sync",
    workflowRunId: runId,
  });
  const approved = storeDb.decideAutomationProposal(proposalId, "approved", "Looks good.");
  assert.equal(approved, true);
  const claimed = storeDb.claimAutomationProposalExecution(proposalId);
  assert.equal(claimed, true);
  const completed = storeDb.completeAutomationProposal(proposalId, "failed", "Write path was blocked.");
  assert.equal(completed, true);

  const proposal = storeDb.getAutomationProposal(proposalId);
  assert.ok(proposal?.completedAt);

  const proposalTraces = storeDb.listExecutionTraces({ proposalId, limit: 10 });
  assert.deepEqual(
    new Set(proposalTraces.map((trace) => trace.eventKind)),
    new Set(["staged", "approved", "execution_started", "failed"]),
  );
});

test("workflow health scorecard summarizes the last 24 hours by workflow slug", () => {
  const healthyRunA = storeDb.createWorkflowRun({ workflowSlug: "morning-brief", triggerKind: "scheduled" });
  const healthyRunB = storeDb.createWorkflowRun({ workflowSlug: "morning-brief", triggerKind: "scheduled" });
  const failingRun = storeDb.createWorkflowRun({ workflowSlug: "task-sync", triggerKind: "scheduled" });
  const oldRun = storeDb.createWorkflowRun({ workflowSlug: "old-workflow", triggerKind: "scheduled" });

  storeDb.completeWorkflowRun(healthyRunA, { resultSummary: "Done" });
  storeDb.failWorkflowRun(healthyRunB, { errorMessage: "Transient issue" });
  storeDb.failWorkflowRun(failingRun, { errorMessage: "Broken MCP session" });
  storeDb.completeWorkflowRun(oldRun, { resultSummary: "Old success" });

  const db = storeDb.getDb();
  db.prepare(
    `UPDATE workflow_runs
     SET created_at = datetime('now', '-2 hours'),
         started_at = datetime('now', '-119 minutes'),
         completed_at = datetime('now', '-118 minutes'),
         updated_at = datetime('now', '-118 minutes')
     WHERE id = ?`,
  ).run(healthyRunA);
  db.prepare(
    `UPDATE workflow_runs
     SET created_at = datetime('now', '-90 minutes'),
         started_at = datetime('now', '-89 minutes'),
         completed_at = datetime('now', '-88 minutes'),
         updated_at = datetime('now', '-88 minutes')
     WHERE id = ?`,
  ).run(healthyRunB);
  db.prepare(
    `UPDATE workflow_runs
     SET created_at = datetime('now', '-45 minutes'),
         started_at = datetime('now', '-44 minutes'),
         completed_at = datetime('now', '-43 minutes'),
         updated_at = datetime('now', '-43 minutes')
     WHERE id = ?`,
  ).run(failingRun);
  db.prepare(
    `UPDATE workflow_runs
     SET created_at = datetime('now', '-30 hours'),
         started_at = datetime('now', '-29 hours'),
         completed_at = datetime('now', '-29 hours'),
         updated_at = datetime('now', '-29 hours')
     WHERE id = ?`,
  ).run(oldRun);

  const scorecard = storeDb.getWorkflowHealthScorecard();
  assert.deepEqual(
    scorecard.map((entry) => ({
      workflowSlug: entry.workflowSlug,
      totalRuns: entry.totalRuns,
      successfulRuns: entry.successfulRuns,
      failedRuns: entry.failedRuns,
      status: entry.status,
      icon: entry.icon,
    })),
    [
      {
        workflowSlug: "morning-brief",
        totalRuns: 2,
        successfulRuns: 1,
        failedRuns: 1,
        status: "degraded",
        icon: "⚠️",
      },
      {
        workflowSlug: "task-sync",
        totalRuns: 1,
        successfulRuns: 0,
        failedRuns: 1,
        status: "failing",
        icon: "❌",
      },
    ],
  );
});

test("scheduled workflow linkage records workflow entity events for staged proposals and shown items", () => {
  const runId = createScheduledRun("inbox-triage");
  const emailEntity = {
    type: "email" as const,
    provider: "outlook",
    sourceId: "outlook:item-123",
    title: "Customer escalation",
    summary: "Escalation email surfaced in the scheduled report.",
    role: "source",
  };

  const proposalId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with customer",
    summary: "Create a follow-up task from the inbox triage run.",
    sourceWorkflow: "inbox-triage",
    workflowRunId: runId,
  });

  const proposal = storeDb.getAutomationProposal(proposalId);
  assert.equal(proposal?.workflowRunId, runId);

  const linkedEntities = storeEntities.linkAutomationProposalEntities(proposalId, [emailEntity], {
    workflowRunId: runId,
    workflowEntityEventKind: "proposal_staged",
    workflowEntityEventPayload: {
      proposalKind: "todoist",
      proposalAction: "create_task",
      sourceWorkflow: "inbox-triage",
    },
  });
  assert.equal(linkedEntities.length, 1);

  const resolvedShownItem = storeEntities.resolveShownItemKey({
    itemKey: "outlook:item-123",
    entity: emailEntity,
  });
  assert.equal(resolvedShownItem.canonicalEntityId, linkedEntities[0]?.canonicalId);

  const recorded = storeDb.markShownItems([
    {
      workflowSlug: "inbox-triage",
      itemType: "email",
      itemKey: resolvedShownItem.itemKey,
      title: "Customer escalation",
      summary: "Escalation email surfaced in the scheduled report.",
      workflowRunId: runId,
      canonicalEntityId: resolvedShownItem.canonicalEntityId,
    },
  ]);

  assert.equal(recorded, 1);

  const shownItems = storeDb.listShownItems({
    workflowSlug: "inbox-triage",
    itemType: "email",
    sinceHours: 24,
    limit: 10,
  });
  const shownItem = shownItems.find((item) => item.itemKey === resolvedShownItem.itemKey);

  assert.equal(shownItem?.workflowRunId, runId);
  assert.equal(shownItem?.showCount, 1);

  const events = storeDb.listWorkflowEntityEvents({
    workflowRunId: runId,
    limit: 10,
  });
  assert.equal(events.length, 2);

  const proposalEvent = events.find((event) => event.eventKind === "proposal_staged");
  const shownEvent = events.find((event) => event.eventKind === "shown");
  assert.equal(proposalEvent?.canonicalEntityId, linkedEntities[0]?.canonicalId);
  assert.equal(shownEvent?.canonicalEntityId, resolvedShownItem.canonicalEntityId);
  assert.deepEqual(JSON.parse(proposalEvent?.payloadJson ?? "{}"), {
    proposalId,
    proposalKind: "todoist",
    proposalAction: "create_task",
    sourceWorkflow: "inbox-triage",
    entityRole: "source",
  });
  const shownPayload = JSON.parse(shownEvent?.payloadJson ?? "{}") as Record<string, unknown>;
  assert.equal(shownPayload.workflowSlug, "inbox-triage");
  assert.equal(shownPayload.itemType, "email");
  assert.equal(shownPayload.globalItemType, "email");
  assert.equal(shownPayload.itemKey, resolvedShownItem.itemKey);
  assert.equal(shownPayload.title, "Customer escalation");
  assert.equal(shownPayload.summary, "Escalation email surfaced in the scheduled report.");
  assert.equal(typeof shownPayload.stateHash, "string");
});

test("shown-item reads prefer shared canonical events over legacy raw keys", () => {
  const runId = createScheduledRun("inbox-triage");

  storeDb.markShownItems([
    {
      workflowSlug: "inbox-triage",
      itemType: "email",
      itemKey: "outlook:item-raw-1",
      title: "Customer escalation",
      summary: "First raw key for the same canonical email.",
      workflowRunId: runId,
      canonicalEntityId: "email:v1:shared-canonical",
    },
  ]);
  storeDb.markShownItems([
    {
      workflowSlug: "inbox-triage",
      itemType: "email",
      itemKey: "outlook:item-raw-2",
      title: "Customer escalation",
      summary: "Second raw key for the same canonical email.",
      workflowRunId: runId,
      canonicalEntityId: "email:v1:shared-canonical",
    },
  ]);

  const shownItems = storeDb.listShownItems({
    workflowSlug: "inbox-triage",
    itemType: "email",
    sinceHours: 24,
    limit: 10,
  });

  assert.equal(shownItems.length, 1);
  assert.equal(shownItems[0]?.itemKey, "email:v1:shared-canonical");
  assert.equal(shownItems[0]?.showCount, 2);
  assert.equal(shownItems[0]?.workflowRunId, runId);
});

test("proposal entity relationships connect targets to sources and supporting entities idempotently", () => {
  const runId = createScheduledRun("inbox-triage");
  const proposalId = storeDb.createAutomationProposal({
    kind: "notes",
    action: "draft_note",
    title: "Draft the escalation note",
    summary: "Create a working note from the escalation email and supporting brief.",
    sourceWorkflow: "inbox-triage",
    workflowRunId: runId,
  });

  const linkedEntities = storeEntities.linkAutomationProposalEntities(proposalId, [
    {
      type: "email",
      provider: "outlook",
      sourceId: "outlook:item-relationship-source",
      title: "Customer escalation",
      role: "source",
    },
    {
      type: "note",
      path: join(testHome, "Notes", "Escalation Draft.md"),
      title: "Escalation draft",
      role: "target",
    },
    {
      type: "document",
      path: join(testHome, "Docs", "Escalation Brief.docx"),
      title: "Escalation brief",
      role: "related",
    },
  ]);

  storeEntities.recordAutomationProposalEntityRelationships(linkedEntities, {
    proposalId,
    workflowRunId: runId,
    createdBy: "workflow",
  });
  storeEntities.recordAutomationProposalEntityRelationships(linkedEntities, {
    proposalId,
    workflowRunId: runId,
    createdBy: "workflow",
  });

  const relationships = storeDb.listEntityRelationships({ proposalId, limit: 10 });
  assert.equal(relationships.length, 2);

  const noteTarget = linkedEntities.find((entity) => entity.entityRole === "target");
  const emailSource = linkedEntities.find((entity) => entity.entityRole === "source");
  const supportingDocument = linkedEntities.find((entity) => entity.entityRole === "related");

  assert.deepEqual(relationships.map((relationship) => ({
    fromEntityId: relationship.fromEntityId,
    relationshipType: relationship.relationshipType,
    toEntityId: relationship.toEntityId,
    createdBy: relationship.createdBy,
    workflowRunId: relationship.workflowRunId,
  })), [
    {
      fromEntityId: noteTarget?.canonicalId,
      relationshipType: "originates-from",
      toEntityId: emailSource?.canonicalId,
      createdBy: "workflow",
      workflowRunId: runId,
    },
    {
      fromEntityId: supportingDocument?.canonicalId,
      relationshipType: "supports",
      toEntityId: noteTarget?.canonicalId,
      createdBy: "workflow",
      workflowRunId: runId,
    },
  ]);
});

test("applied Todoist proposals register the created task entity and provenance links", () => {
  const runId = createScheduledRun("inbox-delta");
  const rootProjectId = configModule.chiefOfStaffProfile.todoistUmbrellaProjectId;
  const rootProjectName = configModule.chiefOfStaffProfile.todoistUmbrellaProject;
  const proposalId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with customer",
    summary: "Create the Microsoft follow-up task from the escalation email.",
    sourceWorkflow: "inbox-delta",
    workflowRunId: runId,
    payloadJson: JSON.stringify({
      task: {
        content: "Follow up with customer",
        projectId: rootProjectId,
        projectName: rootProjectName,
        sectionName: "📋 Backlog",
        priority: 2,
      },
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        scopeClass: "managed",
        primarySourceEntityId: "email:v1:source-email",
        sourceDedupKey: "microsoft|email:v1:source-email|follow-up-check",
        familyKey: "microsoft|jonas|follow-up-check|customer-escalation",
        fingerprint: "backlog|p2|follow-up-check",
        taskType: "follow-up-check",
        explanation: "The customer asked Jonas for a follow-up.",
      },
    }),
  });
  const linkedEntities = storeEntities.linkAutomationProposalEntities(proposalId, [{
    type: "email",
    provider: "outlook",
    sourceId: "outlook:item-todoist-source",
    title: "Customer escalation",
    role: "source",
  }]);
  const emailSource = linkedEntities.find((entity) => entity.entityRole === "source");

  const warning = automationExecution.linkAppliedTodoistTaskEntity(proposalId, {
    taskId: "todoist-task-123",
    content: "Follow up with customer",
    projectId: rootProjectId,
    projectName: rootProjectName,
    sectionName: "📋 Backlog",
    dueDate: "2026-03-21",
    priority: 2,
  });

  assert.equal(warning, undefined);

  const proposalEntities = storeDb.listAutomationProposalEntities(proposalId);
  const taskTarget = proposalEntities.find((entity) => entity.entityRole === "target");
  assert.ok(taskTarget);
  const refreshedProposal = storeDb.getAutomationProposal(proposalId);
  assert.ok(refreshedProposal?.linkedEntityIdsJson);
  assert.match(refreshedProposal?.linkedEntityIdsJson ?? "", new RegExp(taskTarget.canonicalId));

  const metadata = JSON.parse(taskTarget.metadataJson ?? "{}") as Record<string, unknown>;
  assert.equal(metadata.workspaceScope, "microsoft");
  assert.equal(metadata.managedBy, "max");
  assert.equal(metadata.scopeClass, "managed");
  assert.equal(metadata.sourceDedupKey, "microsoft|email:v1:source-email|follow-up-check");
  assert.equal(metadata.familyKey, "microsoft|jonas|follow-up-check|customer-escalation");
  assert.equal(metadata.originWorkflowSlug, "inbox-delta");
  assert.equal(metadata.originWorkflowRunId, String(runId));
  assert.equal(metadata.originProposalId, proposalId);
  assert.equal(metadata.projectId, rootProjectId);
  assert.equal(metadata.sectionName, "📋 Backlog");
  assert.equal(metadata.priority, 2);
  assert.equal(metadata.isCompleted, false);
  assert.equal(metadata.isArchived, false);

  const relationships = storeDb.listEntityRelationships({ proposalId, limit: 10 });
  assert.equal(relationships.length, 1);
  assert.equal(relationships[0]?.fromEntityId, taskTarget.canonicalId);
  assert.equal(relationships[0]?.relationshipType, "originates-from");
  assert.equal(relationships[0]?.toEntityId, emailSource?.canonicalId);
  assert.equal(relationships[0]?.createdBy, "mutation");
  assert.equal(relationships[0]?.workflowRunId, runId);

  const events = storeDb.listWorkflowEntityEvents({ workflowRunId: runId, limit: 10 });
  const appliedEvent = events.find(
    (event) => event.eventKind === "proposal_applied" && event.canonicalEntityId === taskTarget.canonicalId,
  );
  const autolinkEvent = events.find(
    (event) => event.eventKind === "proposal_autolinked" && event.canonicalEntityId === emailSource?.canonicalId,
  );
  assert.ok(appliedEvent);
  assert.ok(autolinkEvent);
  assert.deepEqual(JSON.parse(appliedEvent.payloadJson ?? "{}"), {
    proposalId,
    proposalKind: "todoist",
    proposalAction: "create_task",
    sourceWorkflow: "inbox-delta",
    todoistTaskId: "todoist-task-123",
    entityRole: "target",
  });
  assert.deepEqual(JSON.parse(autolinkEvent?.payloadJson ?? "{}"), {
    proposalId,
    proposalKind: "todoist",
    proposalAction: "create_task",
    sourceWorkflow: "inbox-delta",
    entityRole: "source",
    relationshipType: "originates-from",
    linkedTargetEntityId: taskTarget.canonicalId,
    linkedTargetEntityType: "task",
    linkedTargetEntityRole: "target",
    todoistTaskId: "todoist-task-123",
  });
});

test("task-target autolink events surface dedup-suppressed links to an existing Todoist task", () => {
  const runId = createScheduledRun("inbox-delta");
  const sourceEntity = storeEntities.resolveAutomationProposalEntities([{
    type: "email",
    provider: "outlook",
    sourceId: "outlook:item-existing-task-source",
    title: "Customer follow-up request",
    role: "source",
  }])[0];
  const supportingEntity = storeEntities.resolveAutomationProposalEntities([{
    type: "note",
    path: join(testHome, "Notes", "Customer Follow-up.md"),
    title: "Customer follow-up note",
    role: "related",
  }])[0];
  const targetTask = storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "todoist-existing-followup",
    title: "Follow up with customer",
  });

  const recorded = storeEntities.recordTaskTargetAutolinkEvents(
    targetTask.canonicalId,
    [
      {
        canonicalId: sourceEntity.record.canonicalId,
        entityRole: "source",
      },
      {
        canonicalId: supportingEntity.record.canonicalId,
        entityRole: "related",
      },
    ],
    {
      workflowRunId: runId,
      payload: {
        dedupMatch: "source-dedup",
        sourceWorkflow: "inbox-delta",
      },
    },
  );

  assert.equal(recorded, 2);

  const events = storeDb.listWorkflowEntityEvents({ workflowRunId: runId, limit: 10 });
  const sourceEvent = events.find(
    (event) => event.eventKind === "proposal_autolinked" && event.canonicalEntityId === sourceEntity?.record.canonicalId,
  );
  const supportingEvent = events.find(
    (event) => event.eventKind === "proposal_autolinked" && event.canonicalEntityId === supportingEntity?.record.canonicalId,
  );

  assert.ok(sourceEvent);
  assert.ok(supportingEvent);
  assert.deepEqual(JSON.parse(sourceEvent?.payloadJson ?? "{}"), {
    dedupMatch: "source-dedup",
    sourceWorkflow: "inbox-delta",
    entityRole: "source",
    relationshipType: "originates-from",
    linkedTargetEntityId: targetTask.canonicalId,
    linkedTargetEntityType: "task",
    linkedTargetEntityRole: "target",
  });
  assert.deepEqual(JSON.parse(supportingEvent?.payloadJson ?? "{}"), {
    dedupMatch: "source-dedup",
    sourceWorkflow: "inbox-delta",
    entityRole: "related",
    relationshipType: "supports",
    linkedTargetEntityId: targetTask.canonicalId,
    linkedTargetEntityType: "task",
    linkedTargetEntityRole: "target",
  });
});

test("shown-item reads fall back to legacy raw rows when no canonical event exists", () => {
  storeDb.markShownItems([
    {
      workflowSlug: "task-hygiene",
      itemType: "task-hygiene-item",
      itemKey: "raw-suggestion-key-123",
      title: "Break down the large follow-up task",
      summary: "Synthetic task-hygiene suggestion without a canonical entity.",
    },
  ]);

  const shownItems = storeDb.listShownItems({
    workflowSlug: "task-hygiene",
    itemType: "task-hygiene-item",
    sinceHours: 24,
    limit: 10,
  });

  assert.equal(shownItems.length, 1);
  assert.equal(shownItems[0]?.itemKey, "raw-suggestion-key-123");
  assert.equal(shownItems[0]?.showCount, 1);
  assert.equal(shownItems[0]?.workflowRunId, null);
});

test("shown-item reads can include related workflow scopes when requested", () => {
  const briefingRunId = createScheduledRun("daily-briefing");

  storeDb.markShownItems([
    {
      workflowSlug: "daily-briefing",
      itemType: "email",
      itemKey: "outlook:item-briefing",
      title: "Shared customer escalation",
      summary: "Daily briefing surfaced the escalation first.",
      workflowRunId: briefingRunId,
      canonicalEntityId: "email:v1:cross-workflow",
    },
  ]);

  const shownItems = storeDb.listShownItems({
    workflowSlug: "inbox-triage",
    workflowSlugs: ["daily-briefing"],
    itemType: "email",
    sinceHours: 24,
    limit: 10,
  });

  assert.equal(shownItems.length, 1);
  assert.equal(shownItems[0]?.workflowSlug, "daily-briefing");
  assert.equal(shownItems[0]?.itemKey, "email:v1:cross-workflow");
});

test("shown-item reads use the global dedup pool across workflows for canonical entities", () => {
  const taskSyncRunId = createScheduledRun("task-sync");

  storeDb.markShownItems([
    {
      workflowSlug: "task-sync",
      itemType: "task-hygiene-item",
      itemKey: "task:v1:global-shared-task",
      title: "Follow up with customer",
      summary: "Status=open|owner=Jonas|due=2026-01-02|recommendation=follow-up",
      workflowRunId: taskSyncRunId,
      canonicalEntityId: "task:v1:global-shared-task",
    },
  ]);

  const shownItems = storeDb.listShownItems({
    workflowSlug: "morning-brief",
    itemType: "briefing-item",
    sinceHours: 24,
    limit: 10,
  });

  assert.equal(shownItems.length, 1);
  assert.equal(shownItems[0]?.workflowSlug, "task-sync");
  assert.equal(shownItems[0]?.itemType, "task");
  assert.equal(shownItems[0]?.itemKey, "task:v1:global-shared-task");
});

test("global dedup only suppresses unchanged state hashes", () => {
  const runId = createScheduledRun("morning-brief");
  const itemKey = "email:v1:stateful-item";

  const firstMarked = storeDb.markItemSurfaced({
    workflowSlug: "morning-brief",
    itemType: "briefing-item",
    itemKey,
    title: "Customer escalation",
    summary: "urgency=high|owner=Jonas|bucket=Needs review",
    workflowRunId: runId,
    canonicalEntityId: itemKey,
    stateHash: "state:v1",
  });
  assert.equal(firstMarked, true);
  assert.equal(storeDb.wasItemSurfaced({ itemKey, itemType: "email", sinceHours: 24, stateHash: "state:v1" }), true);
  assert.equal(storeDb.wasItemSurfaced({ itemKey, itemType: "email", sinceHours: 24, stateHash: "state:v2" }), false);

  const secondMarked = storeDb.markItemSurfaced({
    workflowSlug: "inbox-delta",
    itemType: "email",
    itemKey,
    title: "Customer escalation",
    summary: "urgency=critical|owner=Jonas|bucket=Flagged in Outlook",
    stateHash: "state:v2",
    canonicalEntityId: itemKey,
  });
  assert.equal(secondMarked, true);
  assert.equal(storeDb.wasItemSurfaced({ itemKey, itemType: "email", sinceHours: 24, stateHash: "state:v1" }), false);
  assert.equal(storeDb.wasItemSurfaced({ itemKey, itemType: "email", sinceHours: 24, stateHash: "state:v2" }), true);
});

test("manual and non-canonical paths remain compatible and skip workflow entity events", () => {
  const scheduledRunId = createScheduledRun("inbox-triage");

  storeDb.markShownItems([
    {
      workflowSlug: "inbox-triage",
      itemType: "email",
      itemKey: "outlook:item-123",
      title: "Customer escalation",
      workflowRunId: scheduledRunId,
    },
  ]);
  assert.equal(storeDb.listWorkflowEntityEvents({ workflowRunId: scheduledRunId, limit: 10 }).length, 0);

  const manualProposalId = storeDb.createAutomationProposal({
    kind: "custom",
    action: "review_email",
    title: "Manual review",
    summary: "User-triggered review with no workflow run context.",
    sourceWorkflow: "manual-review",
  });
  const manualProposal = storeDb.getAutomationProposal(manualProposalId);
  assert.equal(manualProposal?.workflowRunId, null);

  const manualLinkedEntities = storeEntities.linkAutomationProposalEntities(
    manualProposalId,
    [{
      type: "task",
      provider: "todoist",
      sourceId: "todoist:task-manual",
      title: "Manual follow-up",
      role: "target",
    }],
    {
      workflowEntityEventKind: "proposal_staged",
      workflowEntityEventPayload: {
        proposalKind: "custom",
        proposalAction: "review_email",
        sourceWorkflow: "manual-review",
      },
    },
  );
  assert.equal(manualLinkedEntities.length, 1);

  const manualResolvedShownItem = storeEntities.resolveShownItemKey({
    itemKey: "outlook:item-manual",
    entity: {
      type: "email",
      provider: "outlook",
      sourceId: "outlook:item-manual",
      title: "Manual inbox check",
    },
  });

  const manualRecorded = storeDb.markShownItems([
    {
      workflowSlug: "manual-review",
      itemType: "email",
      itemKey: manualResolvedShownItem.itemKey,
      title: "Manual inbox check",
      canonicalEntityId: manualResolvedShownItem.canonicalEntityId,
    },
  ]);
  assert.equal(manualRecorded, 1);

  const manualShownItems = storeDb.listShownItems({
    workflowSlug: "manual-review",
    itemType: "email",
    sinceHours: 24,
    limit: 10,
  });
  assert.equal(manualShownItems[0]?.workflowRunId, null);
  assert.equal(storeDb.listWorkflowEntityEvents({ limit: 10 }).length, 0);

  storeDb.markShownItems([
    {
      workflowSlug: "inbox-triage",
      itemType: "email",
      itemKey: "outlook:item-123",
      title: "Customer escalation",
    },
  ]);

  const updatedShownItems = storeDb.listShownItems({
    workflowSlug: "inbox-triage",
    itemType: "email",
    sinceHours: 24,
    limit: 10,
  });
  const updatedShownItem = updatedShownItems.find((item) => item.itemKey === "outlook:item-123");

  assert.equal(updatedShownItem?.workflowRunId, scheduledRunId);
  assert.equal(updatedShownItem?.showCount, 2);
});

test("workflow runs can be listed by recent, failure status, and workflow slug", () => {
  const completedRunId = createScheduledRun("inbox-triage");
  storeDb.completeWorkflowRun(completedRunId, {
    completedAt: "2026-01-01T08:10:00.000Z",
    resultSummary: "Created follow-up tasks for 2 open threads.",
  });

  const failedRunId = createScheduledRun("task-hygiene");
  storeDb.failWorkflowRun(failedRunId, {
    completedAt: "2026-01-01T09:05:00.000Z",
    errorMessage: "worker timeout=300000\nat runTaskHygiene (file:///tmp/task.js:17:5)",
  });

  const recentRuns = storeDb.listWorkflowRuns({ limit: 10 });
  assert.ok(recentRuns.some((run) => run.id === completedRunId));
  assert.ok(recentRuns.some((run) => run.id === failedRunId));

  const failedRuns = storeDb.listWorkflowRuns({ status: "failed", limit: 10 });
  assert.deepEqual(failedRuns.map((run) => run.id), [failedRunId]);

  const workflowHistory = storeDb.listWorkflowRuns({ workflowSlug: "inbox-triage", limit: 10 });
  assert.deepEqual(workflowHistory.map((run) => run.id), [completedRunId]);

  const failedRun = storeDb.getWorkflowRun(failedRunId);
  assert.equal(failedRun?.status, "failed");
});

test("open proposal dedup keys stay unique while a proposal is pending or approved", () => {
  const dedupKey = "todoist:create_task:email:v1:customer-follow-up";
  const linkedEntityIdsJson = JSON.stringify(["email:v1:customer"]);

  const firstId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with customer",
    summary: "Create the customer follow-up task.",
    dedupKey,
    primaryEntityId: "email:v1:customer",
    linkedEntityIdsJson,
  });

  const firstProposal = storeDb.getAutomationProposal(firstId);
  assert.equal(firstProposal?.dedupKey, dedupKey);
  assert.equal(firstProposal?.primaryEntityId, "email:v1:customer");
  assert.equal(firstProposal?.linkedEntityIdsJson, linkedEntityIdsJson);
  assert.equal(storeDb.findOpenAutomationProposalByDedupKey(dedupKey)?.id, firstId);

  assert.equal(storeDb.decideAutomationProposal(firstId, "approved"), true);
  assert.throws(() => {
    storeDb.createAutomationProposal({
      kind: "todoist",
      action: "create_task",
      title: "Follow up with customer",
      summary: "Create the customer follow-up task.",
      dedupKey,
      primaryEntityId: "email:v1:customer",
      linkedEntityIdsJson,
    });
  }, /UNIQUE constraint failed/i);

  assert.equal(storeDb.completeAutomationProposal(firstId, "failed", "Task creation failed."), true);
  assert.equal(storeDb.findOpenAutomationProposalByDedupKey(dedupKey), undefined);

  const secondId = storeDb.createAutomationProposal({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with customer",
    summary: "Create the customer follow-up task.",
    dedupKey,
    primaryEntityId: "email:v1:customer",
    linkedEntityIdsJson,
  });
  assert.notEqual(secondId, firstId);
  assert.equal(storeDb.findOpenAutomationProposalByDedupKey(dedupKey)?.id, secondId);
});

test("entity catalog upserts reuse the existing row for the same source tuple", () => {
  const original = storeDb.upsertEntityCatalogRecord({
    canonicalId: "email:v1:test-original",
    entityType: "email",
    sourceSystem: "outlook",
    sourceKey: "source-key-test",
    title: "Original title",
  });

  const reused = storeDb.upsertEntityCatalogRecord({
    canonicalId: "email:v2:test-new",
    entityType: "email",
    sourceSystem: "outlook",
    sourceKey: "source-key-test",
    summary: "Updated summary",
  });

  assert.equal(reused.canonicalId, original.canonicalId);

  const bySource = storeDb.getEntityCatalogRecordBySource({
    entityType: "email",
    sourceSystem: "outlook",
    sourceKey: "source-key-test",
  });
  assert.equal(bySource?.canonicalId, original.canonicalId);
  assert.equal(bySource?.summary, "Updated summary");
});

test("proposal entity resolution can reuse an existing canonical id directly", () => {
  const source = storeEntities.upsertCanonicalEntity({
    type: "email",
    provider: "outlook",
    sourceId: "outlook:item-999",
    title: "Existing customer escalation",
    summary: "Pre-existing entity catalog record.",
    role: "source",
  });

  const resolved = storeEntities.resolveAutomationProposalEntities([
    {
      canonicalId: source.canonicalId,
      type: "email",
      role: "source",
    },
  ]);

  assert.equal(resolved.length, 1);
  assert.equal(resolved[0]?.record.canonicalId, source.canonicalId);
  assert.equal(resolved[0]?.entityRole, "source");
});
