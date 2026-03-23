import { chiefOfStaffProfile } from "../config.js";
import { normalizeTodoistProposalPayload, type NormalizedTodoistProposalWorkgraph } from "../copilot/todoist-workgraph.js";
import type { EntityCatalogRecord } from "../store/db.js";
import { findTodoistTaskEntityMatch, type TodoistTaskEntityMatch } from "./dedup-linking.js";
import type { TodoistManagedBy, TodoistScopeClass } from "./scope.js";

export interface TodoistCreateRequestWorkgraph {
  workspaceScope?: string;
  managedBy?: string;
  primarySourceEntityId?: string;
  supportingEntityIds?: string[];
  originWorkflowSlug?: string;
  originWorkflowRunId?: number | string;
  originProposalId?: number;
  sourceDedupKey?: string;
  familyKey?: string;
  fingerprint?: string;
  taskType?: string;
  explanation?: string;
}

export interface TodoistCreateRequest {
  content: string;
  description?: string;
  projectId?: string;
  projectName?: string;
  sectionId?: string;
  sectionName?: string;
  labels?: string[];
  priority?: 1 | 2 | 3 | 4;
  dueString?: string;
  dueDate?: string;
  deadlineDate?: string;
  sourceEmailId?: string;
  workgraph?: TodoistCreateRequestWorkgraph;
}

export interface TodoistRescheduleRequest {
  id: string;
  date: string;
}

export interface TodoistUpdateRequest {
  id: string;
  dueString?: string;
  deadlineDate?: string;
  duration?: string;
  labels?: string[];
  priority?: 1 | 2 | 3 | 4;
}

export interface TodoistDirectExecutionBatch<TTask> {
  toolName: "todoist-reschedule-tasks" | "todoist-update-tasks";
  args: {
    tasks: TTask[];
  };
}

export interface TodoistProposalCandidate {
  action: "create_task" | "reschedule_task" | "update_task";
  title: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface TodoistPreparedTask {
  taskId: string;
  canonicalId?: string;
  title?: string;
  scopeClass?: TodoistScopeClass;
  managedBy?: TodoistManagedBy;
  path: "direct" | "proposal" | "blocked";
  reason: string;
  directTask?: TodoistRescheduleRequest | TodoistUpdateRequest;
  proposal?: TodoistProposalCandidate;
  enrichment?: TodoistTaskEnrichment;
}

export interface TodoistPreparedExecution<TTask extends TodoistCreateRequest | TodoistRescheduleRequest | TodoistUpdateRequest> {
  operation: "create" | "reschedule" | "update" | "enrich";
  direct: TodoistDirectExecutionBatch<TTask>[];
  proposalCandidates: TodoistPreparedTask[];
  blocked: TodoistPreparedTask[];
  tasks: TodoistPreparedTask[];
  backfillRecommended: boolean;
}

export interface TodoistTaskEnrichment {
  taskType?: string;
  suggestedPriority?: 1 | 2 | 3 | 4;
  suggestedTitle?: string;
  suggestedDescription?: string;
  linkedEntityIds: string[];
  reasons: string[];
  enrichedAt?: string;
  enrichmentVersion?: number;
}

export interface TodoistPreparedEnrichmentExecution extends TodoistPreparedExecution<TodoistUpdateRequest> {
  operation: "enrich";
  analyzed: number;
  suggested: number;
  rewriteProposalCandidates: TodoistPreparedTask[];
}

interface ParsedTodoistTaskMetadata {
  workspaceScope?: string;
  managedBy?: TodoistManagedBy;
  scopeClass?: TodoistScopeClass;
  projectId?: string;
  projectName?: string;
  sectionId?: string;
  sectionName?: string;
  dueDate?: string;
  deadlineDate?: string;
  priority?: number;
  sourceDedupKey?: string;
  familyKey?: string;
  fingerprint?: string;
  taskType?: string;
  explanation?: string;
  primarySourceEntityId?: string;
  supportingEntityIds?: string[];
  originWorkflowSlug?: string;
  originWorkflowRunId?: string;
  originProposalId?: number;
}

interface ParsedTodoistTaskRecord {
  record: EntityCatalogRecord;
  taskId: string;
  metadata: ParsedTodoistTaskMetadata;
}

type NormalizedBatch<TTask> = {
  tasks: TTask[];
  blocked: TodoistPreparedTask[];
};

interface NormalizedTodoistCreateCandidate {
  task: TodoistCreateRequest;
  payload: Record<string, unknown>;
  workgraph?: NormalizedTodoistProposalWorkgraph;
}

export function prepareTodoistCreateExecution(
  records: EntityCatalogRecord[],
  tasks: TodoistCreateRequest[],
): TodoistPreparedExecution<TodoistCreateRequest> {
  const normalized = normalizeCreateRequests(tasks);
  const preparedTasks: TodoistPreparedTask[] = [...normalized.blocked];

  for (const candidate of normalized.tasks) {
    const existingTaskMatch = findTodoistTaskEntityMatch(records, candidate.workgraph
      ? {
        ...candidate.workgraph,
        originWorkflowRunId: candidate.workgraph.originWorkflowRunId === undefined
          ? undefined
          : String(candidate.workgraph.originWorkflowRunId),
        supportingEntityIds: candidate.workgraph.supportingEntityIds ?? [],
      }
      : undefined);
    if (existingTaskMatch) {
      const existingTitle = existingTaskMatch.record.title ?? existingTaskMatch.record.canonicalId;
      preparedTasks.push({
        taskId: resolveCreateTaskKey(candidate),
        canonicalId: existingTaskMatch.record.canonicalId,
        title: candidate.task.content,
        scopeClass: readMatchedScopeClass(existingTaskMatch.record),
        path: "blocked",
        reason:
          `Existing Todoist task '${existingTitle}' already covers this work (${describeTodoistTaskMatch(existingTaskMatch.matchType)}).`,
      });
      continue;
    }

    preparedTasks.push({
      taskId: resolveCreateTaskKey(candidate),
      title: candidate.task.content,
      scopeClass: candidate.workgraph?.scopeClass,
      managedBy: candidate.workgraph?.managedBy,
      path: "proposal",
      reason: "Structured Todoist task creation stays proposal-first so Max can keep dedup and entity context intact.",
      proposal: {
        action: "create_task",
        title: `Create Todoist task · ${candidate.task.content}`,
        summary: `Create '${candidate.task.content}' in Todoist using the structured create contract and existing workgraph context.`,
        payload: candidate.payload,
      },
    });
  }

  return {
    operation: "create",
    direct: [],
    proposalCandidates: preparedTasks.filter((task) => task.path === "proposal"),
    blocked: preparedTasks.filter((task) => task.path === "blocked"),
    tasks: preparedTasks,
    backfillRecommended: false,
  };
}

export function prepareTodoistRescheduleExecution(
  records: EntityCatalogRecord[],
  tasks: TodoistRescheduleRequest[],
): TodoistPreparedExecution<TodoistRescheduleRequest> {
  const normalized = normalizeRescheduleRequests(tasks);
  return buildPreparedExecution("reschedule", records, normalized, (taskId, record) => ({
    action: "reschedule_task",
    title: `Reschedule Todoist task · ${record.title ?? taskId}`,
    summary: `Reschedule '${record.title ?? taskId}' in Todoist while keeping the change proposal-first for non-managed work.`,
    payload: buildTodoistHygieneProposalPayload(record, {
      operation: "reschedule",
      task: { id: taskId, date: normalized.tasks.find((task) => task.id === taskId)?.date ?? "" },
    }),
  }));
}

export function prepareTodoistUpdateExecution(
  records: EntityCatalogRecord[],
  tasks: TodoistUpdateRequest[],
): TodoistPreparedExecution<TodoistUpdateRequest> {
  const normalized = normalizeUpdateRequests(tasks);
  return buildPreparedExecution("update", records, normalized, (taskId, record) => ({
    action: "update_task",
    title: `Update Todoist task · ${record.title ?? taskId}`,
    summary: `Update '${record.title ?? taskId}' in Todoist while keeping the change proposal-first for non-managed work.`,
    payload: buildTodoistHygieneProposalPayload(record, {
      operation: "update",
      task: normalized.tasks.find((task) => task.id === taskId) ?? { id: taskId },
    }),
  }));
}

export function prepareTodoistEnrichmentExecution(
  records: EntityCatalogRecord[],
  taskIds?: string[],
): TodoistPreparedEnrichmentExecution {
  const requestedTaskIds = taskIds
    ?.map((taskId) => normalizeTaskId(taskId))
    .filter((taskId): taskId is string => !!taskId);
  const requestedTaskIdSet = requestedTaskIds && requestedTaskIds.length > 0
    ? new Set(requestedTaskIds)
    : undefined;
  const entityByCanonicalId = new Map(records.map((record) => [record.canonicalId, record]));
  const parsedRecords = records
    .filter((record) => record.entityType === "task" && record.sourceSystem === "todoist")
    .map((record) => parseTodoistTaskRecord(record))
    .filter((parsed) => !requestedTaskIdSet || requestedTaskIdSet.has(parsed.taskId));

  const tasks: TodoistPreparedTask[] = [];
  const directTasks: TodoistUpdateRequest[] = [];
  let backfillRecommended = false;

  for (const parsed of parsedRecords) {
    if (!parsed.metadata.scopeClass) {
      backfillRecommended = true;
      tasks.push({
        taskId: parsed.taskId,
        canonicalId: parsed.record.canonicalId,
        title: parsed.record.title ?? undefined,
        path: "blocked",
        reason:
          `Todoist task '${parsed.taskId}' is not classified yet. Run backfill_todoist_tasks_workgraph before structured enrichment.`,
      });
      continue;
    }

    const enrichmentCooldownDays = 7;
    if (parsed.record.metadataJson) {
      try {
        const meta = JSON.parse(parsed.record.metadataJson) as Record<string, unknown>;
        if (typeof meta.enrichedAt === "string") {
          const enrichedDate = new Date(meta.enrichedAt);
          const cooldownMs = enrichmentCooldownDays * 24 * 60 * 60 * 1000;
          const elapsedMs = Date.now() - enrichedDate.getTime();
          if (elapsedMs < cooldownMs) {
            const elapsedDays = Math.floor(elapsedMs / (24 * 60 * 60 * 1000));
            tasks.push({
              taskId: parsed.taskId,
              canonicalId: parsed.record.canonicalId,
              title: parsed.record.title ?? undefined,
              scopeClass: parsed.metadata.scopeClass,
              managedBy: parsed.metadata.managedBy,
              path: "blocked",
              reason: `Todoist task '${parsed.taskId}' was enriched ${elapsedDays}d ago (cooldown: ${enrichmentCooldownDays}d).`,
            });
            continue;
          }
        }
      } catch {
        // Ignore metadata parse errors
      }
    }

    const enrichment = buildTaskEnrichment(parsed, entityByCanonicalId);
    if (!enrichment) {
      tasks.push({
        taskId: parsed.taskId,
        canonicalId: parsed.record.canonicalId,
        title: parsed.record.title ?? undefined,
        scopeClass: parsed.metadata.scopeClass,
        managedBy: parsed.metadata.managedBy,
        path: "blocked",
        reason: "No high-confidence structured enrichment suggestion is available for this Todoist task.",
      });
      continue;
    }

    if (enrichment.suggestedPriority === undefined) {
      const rewriteProposal = buildTodoistRewriteProposal(parsed, enrichment);
      tasks.push({
        taskId: parsed.taskId,
        canonicalId: parsed.record.canonicalId,
        title: parsed.record.title ?? undefined,
        scopeClass: parsed.metadata.scopeClass,
        managedBy: parsed.metadata.managedBy,
        path: rewriteProposal ? "proposal" : "blocked",
        reason: rewriteProposal
          ? "Structured enrichment found a title/description rewrite and converted it into a proposal-first review packet."
          : "Structured enrichment found a title/description suggestion, but it still needs proposal-first review because the autonomous executor only applies low-risk metadata updates today.",
        enrichment,
        proposal: rewriteProposal,
      });
      continue;
    }

    if (parsed.metadata.scopeClass === "managed") {
      const directTask: TodoistUpdateRequest = {
        id: parsed.taskId,
        priority: enrichment.suggestedPriority,
      };
      directTasks.push(directTask);
      tasks.push({
        taskId: parsed.taskId,
        canonicalId: parsed.record.canonicalId,
        title: parsed.record.title ?? undefined,
        scopeClass: parsed.metadata.scopeClass,
        managedBy: parsed.metadata.managedBy,
        path: "direct",
        reason: "Managed Microsoft task is eligible for structured priority enrichment.",
        directTask,
        enrichment,
      });
      continue;
    }

    if (parsed.metadata.scopeClass === "dedup-only") {
      tasks.push({
        taskId: parsed.taskId,
        canonicalId: parsed.record.canonicalId,
        title: parsed.record.title ?? undefined,
        scopeClass: parsed.metadata.scopeClass,
        managedBy: parsed.metadata.managedBy,
        path: "proposal",
        reason: "Dedup-only Microsoft task keeps structured enrichment proposal-first.",
        enrichment,
        proposal: {
          action: "update_task",
          title: `Enrich Todoist task · ${parsed.record.title ?? parsed.taskId}`,
          summary:
            `Raise priority for '${parsed.record.title ?? parsed.taskId}' using the structured enrichment contract while keeping non-managed work proposal-first.`,
          payload: buildTodoistHygieneProposalPayload(parsed.record, {
            operation: "update",
            task: {
              id: parsed.taskId,
              priority: enrichment.suggestedPriority,
            },
          }),
        },
      });
      continue;
    }

    tasks.push({
      taskId: parsed.taskId,
      canonicalId: parsed.record.canonicalId,
      title: parsed.record.title ?? undefined,
      scopeClass: parsed.metadata.scopeClass,
      managedBy: parsed.metadata.managedBy,
      path: "blocked",
      reason: "Context-only Todoist task stays read-only even when enrichment signals exist.",
      enrichment,
    });
  }

  const direct = directTasks.length > 0
    ? [{
      toolName: "todoist-update-tasks" as const,
      args: {
        tasks: directTasks.sort((left, right) => left.id.localeCompare(right.id)),
      },
    }]
    : [];

  const suggested = tasks.filter((task) => !!task.enrichment).length;
  return {
    operation: "enrich",
    direct,
    proposalCandidates: tasks.filter((task) => task.path === "proposal"),
    rewriteProposalCandidates: tasks.filter((task) => task.path === "proposal" && task.directTask === undefined),
    blocked: tasks.filter((task) => task.path === "blocked"),
    tasks,
    backfillRecommended,
    analyzed: parsedRecords.length,
    suggested,
  };
}

export function buildTodoistHygieneProposalPayload(
  record: EntityCatalogRecord,
  mutation: {
    operation: "reschedule";
    task: TodoistRescheduleRequest;
  } | {
    operation: "update";
    task: TodoistUpdateRequest;
  },
): Record<string, unknown> {
  const parsed = parseTodoistTaskRecord(record);
  const currentTask = compactRecord({
    id: parsed.taskId,
    content: normalizeDisplayText(record.title ?? undefined),
    projectId: parsed.metadata.projectId,
    projectName: parsed.metadata.projectName,
    sectionId: parsed.metadata.sectionId,
    sectionName: parsed.metadata.sectionName,
    dueDate: parsed.metadata.dueDate,
    deadlineDate: parsed.metadata.deadlineDate,
    priority: normalizePriority(parsed.metadata.priority),
  });

  return compactRecord({
    task: currentTask,
    mutation: mutation.operation === "reschedule"
      ? {
        operation: "reschedule",
        tasks: [mutation.task],
      }
      : {
        operation: "update",
        tasks: [compactRecord({
          id: mutation.task.id,
          dueString: normalizeDisplayText(mutation.task.dueString),
          deadlineDate: normalizeDisplayText(mutation.task.deadlineDate),
          duration: normalizeDisplayText(mutation.task.duration),
          labels: normalizeLabels(mutation.task.labels),
          priority: mutation.task.priority,
        })],
      },
    workgraph: compactRecord({
      workspaceScope: parsed.metadata.workspaceScope,
      managedBy: parsed.metadata.managedBy,
      scopeClass: parsed.metadata.scopeClass,
      primarySourceEntityId: parsed.metadata.primarySourceEntityId,
      supportingEntityIds: parsed.metadata.supportingEntityIds,
      originWorkflowSlug: parsed.metadata.originWorkflowSlug,
      originWorkflowRunId: parsed.metadata.originWorkflowRunId,
      originProposalId: parsed.metadata.originProposalId,
      sourceDedupKey: parsed.metadata.sourceDedupKey,
      familyKey: parsed.metadata.familyKey,
      fingerprint: parsed.metadata.fingerprint,
      taskType: parsed.metadata.taskType,
      explanation: parsed.metadata.explanation,
    }),
  });
}

function buildPreparedExecution<TTask extends TodoistRescheduleRequest | TodoistUpdateRequest>(
  operation: "reschedule" | "update",
  records: EntityCatalogRecord[],
  normalized: NormalizedBatch<TTask>,
  buildProposal: (taskId: string, record: EntityCatalogRecord) => TodoistProposalCandidate,
): TodoistPreparedExecution<TTask> {
  const parsedRecords = records
    .filter((record) => record.entityType === "task" && record.sourceSystem === "todoist")
    .map((record) => parseTodoistTaskRecord(record));
  const byTaskId = new Map(parsedRecords.map((record) => [record.taskId, record]));

  const tasks: TodoistPreparedTask[] = [...normalized.blocked];
  const directTasks: TTask[] = [];
  let backfillRecommended = false;

  for (const task of normalized.tasks) {
    const taskId = task.id;
    const record = byTaskId.get(taskId);
    if (!record || !record.metadata.scopeClass) {
      backfillRecommended = true;
      tasks.push({
        taskId,
        path: "blocked",
        reason:
          `Todoist task '${taskId}' is not classified yet. Run backfill_todoist_tasks_workgraph, then keep non-managed work proposal-first.`,
      });
      continue;
    }

    if (record.metadata.scopeClass === "managed") {
      directTasks.push(task);
      tasks.push({
        taskId,
        canonicalId: record.record.canonicalId,
        title: record.record.title ?? undefined,
        scopeClass: record.metadata.scopeClass,
        managedBy: record.metadata.managedBy,
        path: "direct",
        reason: "Managed Microsoft task is eligible for autonomous hygiene.",
        directTask: task,
      });
      continue;
    }

    if (record.metadata.scopeClass === "dedup-only") {
      tasks.push({
        taskId,
        canonicalId: record.record.canonicalId,
        title: record.record.title ?? undefined,
        scopeClass: record.metadata.scopeClass,
        managedBy: record.metadata.managedBy,
        path: "proposal",
        reason: "Dedup-only Microsoft task stays proposal-first for edits.",
        proposal: buildProposal(taskId, record.record),
      });
      continue;
    }

    tasks.push({
      taskId,
      canonicalId: record.record.canonicalId,
      title: record.record.title ?? undefined,
      scopeClass: record.metadata.scopeClass,
      managedBy: record.metadata.managedBy,
      path: "blocked",
      reason: "Context-only Todoist task stays read-only.",
    });
  }

  const direct = directTasks.length > 0
    ? [{
      toolName: operation === "reschedule" ? "todoist-reschedule-tasks" as const : "todoist-update-tasks" as const,
      args: {
        tasks: directTasks.sort((left, right) => left.id.localeCompare(right.id)),
      },
    }]
    : [];

  return {
    operation,
    direct,
    proposalCandidates: tasks.filter((task) => task.path === "proposal"),
    blocked: tasks.filter((task) => task.path === "blocked"),
    tasks,
    backfillRecommended,
  };
}

function normalizeCreateRequests(tasks: TodoistCreateRequest[]): {
  tasks: NormalizedTodoistCreateCandidate[];
  blocked: TodoistPreparedTask[];
} {
  const blocked: TodoistPreparedTask[] = [];
  const deduped = new Map<string, NormalizedTodoistCreateCandidate>();

  for (const task of tasks) {
    const normalized = normalizeCreateRequest(task);
    if (!normalized.ok) {
      blocked.push(normalized.blocked);
      continue;
    }

    const identity = buildCreateCandidateIdentity(normalized.value);
    const existing = deduped.get(identity);
    if (!existing) {
      deduped.set(identity, normalized.value);
      continue;
    }

    if (stableStringify(existing.payload) !== stableStringify(normalized.value.payload)) {
      deduped.delete(identity);
      blocked.push({
        taskId: resolveCreateTaskKey(normalized.value),
        title: normalized.value.task.content,
        path: "blocked",
        reason: "Conflicting Todoist create requests for the same intended work were supplied in one batch.",
      });
    }
  }

  return {
    tasks: Array.from(deduped.values()),
    blocked,
  };
}

function normalizeRescheduleRequests(tasks: TodoistRescheduleRequest[]): NormalizedBatch<TodoistRescheduleRequest> {
  const blocked: TodoistPreparedTask[] = [];
  const deduped = new Map<string, TodoistRescheduleRequest>();

  for (const task of tasks) {
    const id = normalizeTaskId(task.id);
    const date = normalizeDisplayText(task.date);
    if (!id || !date) {
      blocked.push({
        taskId: id ?? task.id.trim(),
        path: "blocked",
        reason: "Structured Todoist reschedules need both a task id and target date.",
      });
      continue;
    }

    const nextTask = { id, date };
    const existing = deduped.get(id);
    if (!existing) {
      deduped.set(id, nextTask);
      continue;
    }
    if (existing.date !== nextTask.date) {
      deduped.delete(id);
      blocked.push({
        taskId: id,
        path: "blocked",
        reason: "Conflicting reschedule requests for the same Todoist task were supplied in one batch.",
      });
    }
  }

  return {
    tasks: Array.from(deduped.values()),
    blocked,
  };
}

function normalizeCreateRequest(task: TodoistCreateRequest):
  | { ok: true; value: NormalizedTodoistCreateCandidate }
  | { ok: false; blocked: TodoistPreparedTask } {
  const content = normalizeDisplayText(task.content);
  if (!content) {
    return {
      ok: false,
      blocked: {
        taskId: "",
        path: "blocked",
        reason: "Structured Todoist task creation needs task content.",
      },
    };
  }

  const normalizedTask = compactRecord({
    content,
    description: normalizeDisplayText(task.description),
    projectId: normalizeDisplayText(task.projectId) ?? chiefOfStaffProfile.todoistUmbrellaProjectId,
    projectName: normalizeDisplayText(task.projectName) ?? chiefOfStaffProfile.todoistUmbrellaProject,
    sectionId: normalizeDisplayText(task.sectionId),
    sectionName: normalizeDisplayText(task.sectionName),
    labels: normalizeLabels(task.labels),
    priority: normalizePriority(task.priority),
    dueString: normalizeDisplayText(task.dueString),
    dueDate: normalizeDisplayText(task.dueDate),
    deadlineDate: normalizeDisplayText(task.deadlineDate),
  }) as TodoistCreateRequest;

  const workgraph = compactRecord({
    workspaceScope: normalizeDisplayText(task.workgraph?.workspaceScope),
    managedBy: task.workgraph?.managedBy,
    primarySourceEntityId: normalizeDisplayText(task.workgraph?.primarySourceEntityId),
    supportingEntityIds: normalizeLabels(task.workgraph?.supportingEntityIds),
    originWorkflowSlug: normalizeDisplayText(task.workgraph?.originWorkflowSlug),
    originWorkflowRunId: task.workgraph?.originWorkflowRunId,
    originProposalId: task.workgraph?.originProposalId,
    sourceDedupKey: normalizeDisplayText(task.workgraph?.sourceDedupKey),
    familyKey: normalizeDisplayText(task.workgraph?.familyKey),
    fingerprint: normalizeDisplayText(task.workgraph?.fingerprint),
    taskType: normalizeDisplayText(task.workgraph?.taskType),
    explanation: normalizeDisplayText(task.workgraph?.explanation),
  });

  const rawPayload = compactRecord({
    task: normalizedTask,
    emailId: normalizeDisplayText(task.sourceEmailId),
    workgraph: Object.keys(workgraph).length > 0 ? workgraph : undefined,
  });

  const normalizedPayload = normalizeTodoistProposalPayload(rawPayload, {
    defaultManagedBy: "max",
    rootProjectId: chiefOfStaffProfile.todoistUmbrellaProjectId,
    rootProjectName: chiefOfStaffProfile.todoistUmbrellaProject,
    allowedSectionNames: chiefOfStaffProfile.todoistSections,
  });

  return {
    ok: true,
    value: {
      task: {
        ...normalizedTask,
        workgraph: task.workgraph,
        sourceEmailId: normalizeDisplayText(task.sourceEmailId),
      },
      payload: normalizedPayload.payload,
      workgraph: normalizedPayload.workgraph,
    },
  };
}

function normalizeUpdateRequests(tasks: TodoistUpdateRequest[]): NormalizedBatch<TodoistUpdateRequest> {
  const blocked: TodoistPreparedTask[] = [];
  const deduped = new Map<string, TodoistUpdateRequest>();

  for (const task of tasks) {
    const id = normalizeTaskId(task.id);
    const normalizedTask = compactRecord({
      id,
      dueString: normalizeDisplayText(task.dueString),
      deadlineDate: normalizeDisplayText(task.deadlineDate),
      duration: normalizeDisplayText(task.duration),
      labels: normalizeLabels(task.labels),
      priority: normalizePriority(task.priority),
    }) as TodoistUpdateRequest;

    if (!id) {
      blocked.push({
        taskId: "",
        path: "blocked",
        reason: "Structured Todoist updates need a task id.",
      });
      continue;
    }

    if (Object.keys(normalizedTask).length <= 1) {
      blocked.push({
        taskId: id,
        path: "blocked",
        reason: "Structured Todoist updates need at least one low-risk field to change.",
      });
      continue;
    }

    const existing = deduped.get(id);
    if (!existing) {
      deduped.set(id, normalizedTask);
      continue;
    }

    if (stableStringify(existing) !== stableStringify(normalizedTask)) {
      deduped.delete(id);
      blocked.push({
        taskId: id,
        path: "blocked",
        reason: "Conflicting Todoist updates for the same task were supplied in one batch.",
      });
    }
  }

  return {
    tasks: Array.from(deduped.values()),
    blocked,
  };
}

function parseTodoistTaskRecord(record: EntityCatalogRecord): ParsedTodoistTaskRecord {
  return {
    record,
    taskId: extractTodoistTaskId(record),
    metadata: parseTodoistTaskMetadata(record.metadataJson),
  };
}

function extractTodoistTaskId(record: EntityCatalogRecord): string {
  try {
    const parsed = JSON.parse(record.sourceKey) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return record.canonicalId;
    }
    const sourceId = (parsed as Record<string, unknown>).sourceId;
    return typeof sourceId === "string" && sourceId.trim().length > 0
      ? sourceId.trim()
      : record.canonicalId;
  } catch {
    return record.canonicalId;
  }
}

function parseTodoistTaskMetadata(metadataJson: string | null): ParsedTodoistTaskMetadata {
  const metadata = parseRecord(metadataJson);
  const supportingSourceEntityIdsJson = metadata?.supportingSourceEntityIdsJson;
  return {
    workspaceScope: readString(metadata, "workspaceScope"),
    managedBy: readManagedBy(metadata, "managedBy"),
    scopeClass: readScopeClass(metadata, "scopeClass"),
    projectId: readString(metadata, "projectId"),
    projectName: readString(metadata, "projectName"),
    sectionId: readString(metadata, "sectionId"),
    sectionName: readString(metadata, "sectionName"),
    dueDate: readString(metadata, "dueDate"),
    deadlineDate: readString(metadata, "deadlineDate"),
    priority: readNumber(metadata, "priority"),
    sourceDedupKey: readString(metadata, "sourceDedupKey"),
    familyKey: readString(metadata, "familyKey"),
    fingerprint: readString(metadata, "fingerprint"),
    taskType: readString(metadata, "taskType"),
    explanation: readString(metadata, "explanation"),
    primarySourceEntityId: readString(metadata, "primarySourceEntityId"),
    supportingEntityIds: parseStringArray(supportingSourceEntityIdsJson),
    originWorkflowSlug: readString(metadata, "originWorkflowSlug"),
    originWorkflowRunId: readString(metadata, "originWorkflowRunId"),
    originProposalId: readNumber(metadata, "originProposalId"),
  };
}

function parseRecord(value: string | null): Record<string, unknown> | undefined {
  if (!value) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function parseStringArray(value: unknown): string[] | undefined {
  if (typeof value !== "string" || value.trim().length === 0) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) {
      return undefined;
    }
    const normalized = parsed
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    return normalized.length > 0 ? normalized : undefined;
  } catch {
    return undefined;
  }
}

function readString(record: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function readNumber(record: Record<string, unknown> | undefined, key: string): number | undefined {
  const value = record?.[key];
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

function readManagedBy(record: Record<string, unknown> | undefined, key: string): TodoistManagedBy | undefined {
  const value = readString(record, key);
  return value === "max" || value === "user" || value === "unknown" ? value : undefined;
}

function readScopeClass(record: Record<string, unknown> | undefined, key: string): TodoistScopeClass | undefined {
  const value = readString(record, key);
  return value === "managed" || value === "dedup-only" || value === "context-only" ? value : undefined;
}

function normalizeTaskId(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeLabels(value: string[] | undefined): string[] | undefined {
  if (!value || value.length === 0) {
    return undefined;
  }
  const normalized = Array.from(
    new Set(
      value
        .map((entry) => normalizeDisplayText(entry))
        .filter((entry): entry is string => !!entry),
    ),
  ).sort((left, right) => left.localeCompare(right));
  return normalized.length > 0 ? normalized : undefined;
}

function buildCreateCandidateIdentity(task: NormalizedTodoistCreateCandidate): string {
  const dedupIdentity = compactRecord({
    sourceDedupKey: task.workgraph?.sourceDedupKey,
    familyKey: task.workgraph?.familyKey,
    primarySourceEntityId: task.workgraph?.primarySourceEntityId,
    fingerprint: task.workgraph?.fingerprint,
  });
  return Object.keys(dedupIdentity).length > 0
    ? stableStringify(dedupIdentity)
    : stableStringify(task.payload);
}

function resolveCreateTaskKey(task: NormalizedTodoistCreateCandidate): string {
  return task.workgraph?.sourceDedupKey
    ?? task.workgraph?.primarySourceEntityId
    ?? task.task.content;
}

function describeTodoistTaskMatch(matchType: TodoistTaskEntityMatch["matchType"]): string {
  switch (matchType) {
    case "source-dedup":
      return "exact source dedup";
    case "family-dedup":
      return "family dedup";
    case "fingerprint-dedup":
      return "fingerprint dedup";
  }
}

function readMatchedScopeClass(record: EntityCatalogRecord): TodoistScopeClass | undefined {
  return parseTodoistTaskRecord(record).metadata.scopeClass;
}

function normalizePriority(value: number | undefined): 1 | 2 | 3 | 4 | undefined {
  return value === 1 || value === 2 || value === 3 || value === 4 ? value : undefined;
}

function buildTaskEnrichment(
  task: ParsedTodoistTaskRecord,
  entityByCanonicalId: ReadonlyMap<string, EntityCatalogRecord>,
): TodoistTaskEnrichment | undefined {
  const linkedEntityIds = [
    task.metadata.primarySourceEntityId,
    ...(task.metadata.supportingEntityIds ?? []),
  ].filter((entityId): entityId is string => !!entityId);
  const linkedEntities = linkedEntityIds
    .map((entityId) => entityByCanonicalId.get(entityId))
    .filter((entity): entity is EntityCatalogRecord => !!entity);
  const reasons: string[] = [];

  const taskType = detectTodoistTaskType(task, linkedEntities);
  if (taskType && taskType !== task.metadata.taskType) {
    reasons.push(`Detected task type '${taskType}'.`);
  }

  const suggestedPriority = inferTodoistTaskPriority(task, linkedEntities, taskType);
  if (suggestedPriority !== undefined && suggestedPriority !== task.metadata.priority) {
    reasons.push(`Priority should move to P${suggestedPriority}.`);
  }

  const suggestedTitle = suggestTodoistTaskTitle(task, linkedEntities, taskType);
  if (suggestedTitle && suggestedTitle !== normalizeDisplayText(task.record.title ?? undefined)) {
    reasons.push("Task title can be made more specific.");
  }

  const suggestedDescription = suggestTodoistTaskDescription(task, linkedEntities, taskType);
  if (suggestedDescription) {
    reasons.push("Source context can be folded into a clearer task description.");
  }

  if (reasons.length === 0) {
    return undefined;
  }

  return compactRecord({
    taskType,
    suggestedPriority,
    suggestedTitle,
    suggestedDescription,
    linkedEntityIds,
    reasons,
  }) as TodoistTaskEnrichment;
}

function buildTodoistRewriteProposal(
  task: ParsedTodoistTaskRecord,
  enrichment: TodoistTaskEnrichment,
): TodoistProposalCandidate | undefined {
  if (!enrichment.suggestedTitle && !enrichment.suggestedDescription) {
    return undefined;
  }

  const currentTask = compactRecord({
    id: task.taskId,
    content: normalizeDisplayText(task.record.title ?? undefined),
    projectId: task.metadata.projectId,
    projectName: task.metadata.projectName,
    sectionId: task.metadata.sectionId,
    sectionName: task.metadata.sectionName,
    dueDate: task.metadata.dueDate,
    deadlineDate: task.metadata.deadlineDate,
    priority: normalizePriority(task.metadata.priority),
  });
  const payload = compactRecord({
    task: currentTask,
    mutation: {
      operation: "rewrite",
      tasks: [compactRecord({
        id: task.taskId,
        content: enrichment.suggestedTitle,
      })],
    },
    enrichment: compactRecord({
      currentTitle: normalizeDisplayText(task.record.title ?? undefined),
      suggestedTitle: enrichment.suggestedTitle,
      suggestedDescription: enrichment.suggestedDescription,
      linkedEntityIds: enrichment.linkedEntityIds,
      taskType: enrichment.taskType,
      reasons: enrichment.reasons,
    }),
    workgraph: compactRecord({
      workspaceScope: task.metadata.workspaceScope,
      managedBy: task.metadata.managedBy,
      scopeClass: task.metadata.scopeClass,
      primarySourceEntityId: task.metadata.primarySourceEntityId,
      supportingEntityIds: task.metadata.supportingEntityIds,
      originWorkflowSlug: task.metadata.originWorkflowSlug,
      originWorkflowRunId: task.metadata.originWorkflowRunId,
      originProposalId: task.metadata.originProposalId,
      sourceDedupKey: task.metadata.sourceDedupKey,
      familyKey: task.metadata.familyKey,
      fingerprint: task.metadata.fingerprint,
      taskType: enrichment.taskType ?? task.metadata.taskType,
      explanation: enrichment.reasons.join(" "),
    }),
  });

  return {
    action: "update_task",
    title: `Rewrite Todoist task · ${task.record.title ?? task.taskId}`,
    summary:
      `Rewrite '${task.record.title ?? task.taskId}' with clearer structured task content while keeping the change proposal-first for review.`,
    payload,
  };
}

function detectTodoistTaskType(
  task: ParsedTodoistTaskRecord,
  linkedEntities: readonly EntityCatalogRecord[],
): string | undefined {
  if (task.metadata.taskType) {
    return task.metadata.taskType;
  }

  const normalizedTitle = normalizeComparableText(task.record.title ?? undefined) ?? "";
  if (linkedEntities.some((entity) => entity.entityType === "meeting")) {
    return "meeting-prep";
  }
  if (linkedEntities.some((entity) => entity.entityType === "email")) {
    return "follow-up";
  }
  if (/follow up|reply|respond|check in/.test(normalizedTitle)) {
    return "follow-up";
  }
  if (/prep|prepare|brief|agenda/.test(normalizedTitle)) {
    return "meeting-prep";
  }
  if (/review|read|inspect/.test(normalizedTitle)) {
    return "review";
  }
  if (/draft|write|compose/.test(normalizedTitle)) {
    return "draft";
  }
  if (/decide|decision|approve/.test(normalizedTitle)) {
    return "decision";
  }
  return undefined;
}

function inferTodoistTaskPriority(
  task: ParsedTodoistTaskRecord,
  linkedEntities: readonly EntityCatalogRecord[],
  taskType: string | undefined,
): 1 | 2 | 3 | 4 | undefined {
  const existingPriority = normalizePriority(task.metadata.priority);
  const evidence = [
    task.record.title ?? "",
    task.record.summary ?? "",
    ...linkedEntities.flatMap((entity) => [entity.title ?? "", entity.summary ?? ""]),
  ].join(" ");
  const normalizedEvidence = normalizeComparableText(evidence) ?? "";

  if (/\burgent\b|\basap\b|\beod\b|\bblocker\b|\bescalat/.test(normalizedEvidence)) {
    return existingPriority && existingPriority >= 4 ? undefined : 4;
  }
  if (taskType === "meeting-prep") {
    return existingPriority && existingPriority >= 3 ? undefined : 3;
  }
  if (taskType === "follow-up" && linkedEntities.some((entity) => entity.entityType === "email")) {
    return existingPriority && existingPriority >= 3 ? undefined : 3;
  }
  return undefined;
}

function suggestTodoistTaskTitle(
  task: ParsedTodoistTaskRecord,
  linkedEntities: readonly EntityCatalogRecord[],
  taskType: string | undefined,
): string | undefined {
  const currentTitle = normalizeDisplayText(task.record.title ?? undefined);
  if (!currentTitle) {
    return undefined;
  }

  const primaryEntity = linkedEntities[0];
  const primaryTitle = shortenSuggestionText(primaryEntity?.title ?? primaryEntity?.summary ?? undefined, 72);
  if (!primaryTitle) {
    return undefined;
  }

  if (taskType === "follow-up" && /^(follow up|reply|respond|check in)\b/i.test(currentTitle)) {
    return `Follow up on ${primaryTitle}`;
  }
  if (taskType === "meeting-prep" && /^(prep|prepare|brief|agenda)\b/i.test(currentTitle)) {
    return `Prepare for ${primaryTitle}`;
  }
  if (taskType === "review" && /^review\b/i.test(currentTitle)) {
    return `Review ${primaryTitle}`;
  }
  return undefined;
}

function suggestTodoistTaskDescription(
  task: ParsedTodoistTaskRecord,
  linkedEntities: readonly EntityCatalogRecord[],
  taskType: string | undefined,
): string | undefined {
  const primaryEntity = linkedEntities[0];
  if (!primaryEntity) {
    return undefined;
  }

  const headline = shortenSuggestionText(primaryEntity.title ?? primaryEntity.summary ?? undefined, 120);
  const context = shortenSuggestionText(primaryEntity.summary ?? undefined, 160);
  const lines = [
    taskType ? `Task type: ${taskType}` : undefined,
    headline ? `Primary context: ${headline}` : undefined,
    context && context !== headline ? `Detail: ${context}` : undefined,
  ].filter((line): line is string => !!line);
  return lines.length > 1 ? lines.join("\n") : undefined;
}

function shortenSuggestionText(value: string | undefined, maxLength: number): string | undefined {
  const normalized = normalizeDisplayText(value);
  if (!normalized) {
    return undefined;
  }
  return normalized.length <= maxLength ? normalized : `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function normalizeComparableText(value: string | undefined): string | undefined {
  const normalized = normalizeDisplayText(value)?.toLowerCase();
  return normalized ? normalized.replace(/\s+/g, " ") : undefined;
}

function normalizeDisplayText(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.replace(/\s+/g, " ") : undefined;
}

function compactRecord<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(",")}}`;
}
