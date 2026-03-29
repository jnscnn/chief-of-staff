import assert from "node:assert/strict";
import test from "node:test";

import type { EntityCatalogRecord } from "../store/db.js";
import {
  prepareTodoistCreateExecution,
  buildTodoistHygieneProposalPayload,
  prepareTodoistEnrichmentExecution,
  prepareTodoistRescheduleExecution,
  prepareTodoistUpdateExecution,
} from "./executor.js";

function createTaskRecord(args: {
  canonicalId: string;
  sourceId: string;
  title: string;
  metadata: Record<string, unknown>;
}): EntityCatalogRecord {
  return {
    canonicalId: args.canonicalId,
    entityType: "task",
    sourceSystem: "todoist",
    sourceKey: JSON.stringify({ provider: "todoist", sourceId: args.sourceId }),
    title: args.title,
    summary: null,
    fingerprint: null,
    metadataJson: JSON.stringify(args.metadata),
    createdAt: "2026-03-21 08:00:00",
    updatedAt: "2026-03-21 08:00:00",
  };
}

function createEntityRecord(args: {
  canonicalId: string;
  entityType: EntityCatalogRecord["entityType"];
  sourceSystem: string;
  sourceKey: string;
  title?: string | null;
  summary?: string | null;
}): EntityCatalogRecord {
  return {
    canonicalId: args.canonicalId,
    entityType: args.entityType,
    sourceSystem: args.sourceSystem,
    sourceKey: args.sourceKey,
    title: args.title ?? null,
    summary: args.summary ?? null,
    fingerprint: null,
    metadataJson: null,
    createdAt: "2026-03-21 08:00:00",
    updatedAt: "2026-03-21 08:00:00",
  };
}

test("prepareTodoistRescheduleExecution separates managed, proposal-first, and blocked work", () => {
  const records = [
    createTaskRecord({
      canonicalId: "task:v1:managed",
      sourceId: "task-managed",
      title: "Managed task",
      metadata: {
        workspaceScope: "microsoft",
        managedBy: "max",
        scopeClass: "managed",
        projectId: "microsoft-root",
        projectName: "Microsoft",
        sectionName: "📋 Backlog",
        dueDate: "2026-03-21",
      },
    }),
    createTaskRecord({
      canonicalId: "task:v1:dedup",
      sourceId: "task-dedup",
      title: "Proposal-first task",
      metadata: {
        workspaceScope: "microsoft",
        managedBy: "user",
        scopeClass: "dedup-only",
        projectId: "microsoft-root",
        projectName: "Microsoft",
        sectionName: "⏸️ Waiting",
        dueDate: "2026-03-22",
        sourceDedupKey: "todoist|task-dedup",
        familyKey: "family|task-dedup",
      },
    }),
    createTaskRecord({
      canonicalId: "task:v1:context",
      sourceId: "task-context",
      title: "Read-only task",
      metadata: {
        workspaceScope: "microsoft",
        managedBy: "user",
        scopeClass: "context-only",
      },
    }),
  ];

  const plan = prepareTodoistRescheduleExecution(records, [
    { id: "task-managed", date: "2026-03-24" },
    { id: "task-dedup", date: "2026-03-25" },
    { id: "task-context", date: "2026-03-26" },
    { id: "task-unknown", date: "2026-03-27" },
  ]);

  assert.equal(plan.direct.length, 1);
  assert.deepEqual(plan.direct[0], {
    toolName: "todoist-reschedule-tasks",
    args: {
      tasks: [{ id: "task-managed", date: "2026-03-24" }],
    },
  });
  assert.equal(plan.proposalCandidates.length, 1);
  assert.equal(plan.proposalCandidates[0]?.proposal?.action, "reschedule_task");
  assert.match(plan.proposalCandidates[0]?.proposal?.summary ?? "", /proposal-first/i);
  assert.deepEqual(
    (plan.proposalCandidates[0]?.proposal?.payload as { mutation?: { operation?: string; tasks?: Array<{ id: string; date: string }> } }).mutation,
    {
      operation: "reschedule",
      tasks: [{ id: "task-dedup", date: "2026-03-25" }],
    },
  );
  assert.equal(plan.blocked.length, 2);
  assert.ok(plan.backfillRecommended);
  assert.ok(plan.blocked.some((task) => task.taskId === "task-context" && /read-only/i.test(task.reason)));
  assert.ok(plan.blocked.some((task) => task.taskId === "task-unknown" && /not classified yet/i.test(task.reason)));
});

test("prepareTodoistCreateExecution returns proposal-ready creates and blocks duplicates covered by existing tasks", () => {
  const records = [
    createTaskRecord({
      canonicalId: "task:v1:existing-followup",
      sourceId: "task-existing-followup",
      title: "Follow up with customer",
      metadata: {
        workspaceScope: "microsoft",
        managedBy: "max",
        scopeClass: "managed",
        projectId: "microsoft-root",
        projectName: "Microsoft",
        sectionName: "📋 Backlog",
        sourceDedupKey: "email|customer-123",
        familyKey: "family|customer-123",
        fingerprint: "follow-up|customer",
        primarySourceEntityId: "email:v1:customer-123",
      },
    }),
  ];

  const plan = prepareTodoistCreateExecution(records, [
    {
      content: "Follow up with customer",
      dueString: "tomorrow",
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        primarySourceEntityId: "email:v1:customer-123",
        sourceDedupKey: "email|customer-123",
        familyKey: "family|customer-123",
        taskType: "follow-up",
      },
    },
    {
      content: "Draft briefing for leadership sync",
      sectionName: "📋 Backlog",
      priority: 3,
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        primarySourceEntityId: "meeting:v1:leadership-sync",
        sourceDedupKey: "meeting|leadership-sync",
        taskType: "meeting-prep",
      },
    },
    {
      content: "Draft briefing for leadership sync",
      sectionName: "📋 Backlog",
      priority: 3,
      workgraph: {
        workspaceScope: "microsoft",
        managedBy: "max",
        primarySourceEntityId: "meeting:v1:leadership-sync",
        sourceDedupKey: "meeting|leadership-sync",
        taskType: "meeting-prep",
      },
    },
  ]);

  assert.equal(plan.direct.length, 0);
  assert.equal(plan.proposalCandidates.length, 1);
  assert.equal(plan.proposalCandidates[0]?.proposal?.action, "create_task");
  assert.match(plan.proposalCandidates[0]?.proposal?.summary ?? "", /structured create contract/i);
  assert.deepEqual((plan.proposalCandidates[0]?.proposal?.payload as { task?: unknown }).task, {
    content: "Draft briefing for leadership sync",
    projectId: "6g4X2V2rJgHHXWQv",
    projectName: "Microsoft",
    sectionName: "📋 Backlog",
    priority: 3,
  });
  assert.deepEqual((plan.proposalCandidates[0]?.proposal?.payload as { workgraph?: unknown }).workgraph, {
    workspaceScope: "microsoft",
    managedBy: "max",
    scopeClass: "managed",
    primarySourceEntityId: "meeting:v1:leadership-sync",
    sourceDedupKey: "meeting|leadership-sync",
    fingerprint: "draft briefing for leadership sync|6g4x2v2rjghhxwqv|📋 backlog|p3|meeting-prep",
    taskType: "meeting-prep",
  });
  assert.equal(plan.blocked.length, 1);
  assert.ok(plan.blocked.some((task) => /already covers this work/i.test(task.reason)));
});

test("prepareTodoistUpdateExecution deduplicates updates and blocks conflicting duplicates", () => {
  const records = [
    createTaskRecord({
      canonicalId: "task:v1:managed",
      sourceId: "task-managed",
      title: "Managed task",
      metadata: {
        workspaceScope: "microsoft",
        managedBy: "max",
        scopeClass: "managed",
      },
    }),
  ];

  const plan = prepareTodoistUpdateExecution(records, [
    { id: "task-managed", priority: 4, labels: ["alpha", "beta", "alpha"] },
    { id: "task-managed", priority: 4, labels: ["beta", "alpha"] },
    { id: "task-managed-2", priority: 3 },
    { id: "task-managed-2", priority: 2 },
    { id: "task-empty" },
  ]);

  assert.equal(plan.direct.length, 1);
  assert.deepEqual(plan.direct[0], {
    toolName: "todoist-update-tasks",
    args: {
      tasks: [{ id: "task-managed", labels: ["alpha", "beta"], priority: 4 }],
    },
  });
  assert.equal(plan.blocked.length, 2);
  assert.ok(plan.blocked.some((task) => task.taskId === "task-managed-2" && /conflicting/i.test(task.reason)));
  assert.ok(plan.blocked.some((task) => task.taskId === "task-empty" && /at least one low-risk field/i.test(task.reason)));
});

test("buildTodoistHygieneProposalPayload preserves existing task context and workgraph provenance", () => {
  const record = createTaskRecord({
    canonicalId: "task:v1:dedup",
    sourceId: "task-dedup",
    title: "Proposal-first task",
    metadata: {
      workspaceScope: "microsoft",
      managedBy: "user",
      scopeClass: "dedup-only",
      projectId: "microsoft-root",
      projectName: "Microsoft",
      sectionId: "waiting",
      sectionName: "⏸️ Waiting",
      dueDate: "2026-03-22",
      deadlineDate: "2026-03-23",
      priority: 2,
      sourceDedupKey: "todoist|task-dedup",
      familyKey: "family|task-dedup",
      fingerprint: "fingerprint-1",
      taskType: "follow-up",
      explanation: "Keep this moving.",
      primarySourceEntityId: "email:v1:abc",
      supportingSourceEntityIdsJson: JSON.stringify(["note:v1:def"]),
      originWorkflowSlug: "task-sync",
      originWorkflowRunId: "44",
      originProposalId: 10,
    },
  });

  const payload = buildTodoistHygieneProposalPayload(record, {
    operation: "update",
    task: {
      id: "task-dedup",
      dueString: "tomorrow",
      priority: 3,
    },
  });

  assert.deepEqual(payload.task, {
    id: "task-dedup",
    content: "Proposal-first task",
    projectId: "microsoft-root",
    projectName: "Microsoft",
    sectionId: "waiting",
    sectionName: "⏸️ Waiting",
    dueDate: "2026-03-22",
    deadlineDate: "2026-03-23",
    priority: 2,
  });
  assert.deepEqual(payload.mutation, {
    operation: "update",
    tasks: [{
      id: "task-dedup",
      dueString: "tomorrow",
      priority: 3,
    }],
  });
  assert.deepEqual(payload.workgraph, {
    workspaceScope: "microsoft",
    managedBy: "user",
    scopeClass: "dedup-only",
    primarySourceEntityId: "email:v1:abc",
    supportingEntityIds: ["note:v1:def"],
    originWorkflowSlug: "task-sync",
    originWorkflowRunId: "44",
    originProposalId: 10,
    sourceDedupKey: "todoist|task-dedup",
    familyKey: "family|task-dedup",
    fingerprint: "fingerprint-1",
    taskType: "follow-up",
    explanation: "Keep this moving.",
  });
});

test("prepareTodoistEnrichmentExecution returns direct managed updates and proposal-first dedup updates", () => {
  const records = [
    createTaskRecord({
      canonicalId: "task:v1:managed-followup",
      sourceId: "task-managed-followup",
      title: "Follow up",
      metadata: {
        workspaceScope: "microsoft",
        managedBy: "max",
        scopeClass: "managed",
        projectId: "microsoft-root",
        projectName: "Microsoft",
        sectionName: "📋 Backlog",
        primarySourceEntityId: "email:v1:customer-123",
      },
    }),
    createTaskRecord({
      canonicalId: "task:v1:dedup-prep",
      sourceId: "task-dedup-prep",
      title: "Prep",
      metadata: {
        workspaceScope: "microsoft",
        managedBy: "user",
        scopeClass: "dedup-only",
        projectId: "microsoft-root",
        projectName: "Microsoft",
        sectionName: "📋 Backlog",
        primarySourceEntityId: "meeting:v1:leadership-sync",
      },
    }),
    createEntityRecord({
      canonicalId: "email:v1:customer-123",
      entityType: "email",
      sourceSystem: "outlook",
      sourceKey: JSON.stringify({ provider: "outlook", sourceId: "customer-123" }),
      title: "Customer escalation on renewal blockers",
      summary: "Urgent follow-up needed today to unblock the renewal.",
    }),
    createEntityRecord({
      canonicalId: "meeting:v1:leadership-sync",
      entityType: "meeting",
      sourceSystem: "outlook",
      sourceKey: JSON.stringify({ provider: "outlook", sourceId: "leadership-sync" }),
      title: "Leadership sync",
      summary: "Prep notes for tomorrow's leadership sync.",
    }),
  ];

  const plan = prepareTodoistEnrichmentExecution(records);

  assert.equal(plan.operation, "enrich");
  assert.equal(plan.analyzed, 2);
  assert.equal(plan.suggested, 2);
  assert.deepEqual(plan.direct, [{
    toolName: "todoist-update-tasks",
    args: {
      tasks: [{ id: "task-managed-followup", priority: 4 }],
    },
  }]);
  assert.equal(plan.proposalCandidates.length, 1);
  assert.equal(plan.proposalCandidates[0]?.taskId, "task-dedup-prep");
  assert.equal(plan.proposalCandidates[0]?.proposal?.action, "update_task");
  assert.deepEqual((plan.proposalCandidates[0]?.proposal?.payload as { mutation?: unknown }).mutation, {
    operation: "update",
    tasks: [{ id: "task-dedup-prep", priority: 3 }],
  });
  assert.deepEqual(plan.tasks.find((task) => task.taskId === "task-managed-followup")?.enrichment, {
    taskType: "follow-up",
    suggestedPriority: 4,
    suggestedTitle: "Follow up on Customer escalation on renewal blockers",
    suggestedDescription:
      "Task type: follow-up\n" +
      "Primary context: Customer escalation on renewal blockers\n" +
      "Detail: Urgent follow-up needed today to unblock the renewal.",
    linkedEntityIds: ["email:v1:customer-123"],
    reasons: [
      "Detected task type 'follow-up'.",
      "Priority should move to P4.",
      "Task title can be made more specific.",
      "Source context can be folded into a clearer task description.",
    ],
  });
});

test("prepareTodoistEnrichmentExecution blocks rewrite-only suggestions that are not low-risk updates", () => {
  const records = [
    createTaskRecord({
      canonicalId: "task:v1:rewrite-only",
      sourceId: "task-rewrite-only",
      title: "Review",
      metadata: {
        workspaceScope: "microsoft",
        managedBy: "max",
        scopeClass: "managed",
        projectId: "microsoft-root",
        projectName: "Microsoft",
        sectionName: "📋 Backlog",
        primarySourceEntityId: "document:v1:qbr",
        priority: 4,
      },
    }),
    createEntityRecord({
      canonicalId: "document:v1:qbr",
      entityType: "document",
      sourceSystem: "sharepoint",
      sourceKey: JSON.stringify({ provider: "sharepoint", sourceId: "qbr" }),
      title: "QBR draft",
      summary: "Review the QBR deck before Friday.",
    }),
  ];

  const plan = prepareTodoistEnrichmentExecution(records, ["task-rewrite-only"]);

  assert.equal(plan.direct.length, 0);
  assert.equal(plan.proposalCandidates.length, 1);
  assert.equal(plan.rewriteProposalCandidates.length, 1);
  assert.equal(plan.blocked.length, 0);
  assert.match(plan.proposalCandidates[0]?.reason ?? "", /converted it into a proposal-first review packet/i);
  assert.equal(plan.proposalCandidates[0]?.enrichment?.suggestedPriority, undefined);
  assert.equal(plan.proposalCandidates[0]?.enrichment?.taskType, "review");
  assert.equal(plan.proposalCandidates[0]?.enrichment?.suggestedTitle, "Review QBR draft");
  assert.deepEqual((plan.proposalCandidates[0]?.proposal?.payload as { mutation?: unknown }).mutation, {
    operation: "rewrite",
    tasks: [{ id: "task-rewrite-only", content: "Review QBR draft" }],
  });
  assert.deepEqual((plan.proposalCandidates[0]?.proposal?.payload as { enrichment?: unknown }).enrichment, {
    currentTitle: "Review",
    suggestedTitle: "Review QBR draft",
    suggestedDescription: "Task type: review\nPrimary context: QBR draft\nDetail: Review the QBR deck before Friday.",
    linkedEntityIds: ["document:v1:qbr"],
    taskType: "review",
    reasons: [
      "Detected task type 'review'.",
      "Task title can be made more specific.",
      "Source context can be folded into a clearer task description.",
    ],
  });
});
