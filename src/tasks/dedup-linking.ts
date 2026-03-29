import type { EntityCatalogRecord } from "../store/db.js";
import type { EntityMetadata } from "../store/entities.js";

export interface TodoistWorkgraphData {
  workspaceScope?: string;
  managedBy?: string;
  scopeClass?: string;
  primarySourceEntityId?: string;
  supportingEntityIds: string[];
  originWorkflowSlug?: string;
  originWorkflowRunId?: string;
  originProposalId?: number;
  sourceDedupKey?: string;
  familyKey?: string;
  fingerprint?: string;
  taskType?: string;
  explanation?: string;
}

export interface TodoistTaskEntityMatch {
  matchType: "source-dedup" | "family-dedup" | "fingerprint-dedup";
  record: EntityCatalogRecord;
}

export interface StoredTodoistTaskMetadata {
  workspaceScope?: string;
  scopeClass?: string;
  sourceDedupKey?: string;
  familyKey?: string;
  fingerprint?: string;
  isCompleted?: boolean;
  isArchived?: boolean;
}

export function buildTodoistTaskFingerprint(args: {
  content?: string;
  projectId?: string;
  projectName?: string;
  sectionName?: string;
  dueDate?: string;
  deadlineDate?: string;
  priority?: number;
  taskType?: string;
}): string | undefined {
  const parts = [
    normalizeFingerprintPart(args.content),
    normalizeFingerprintPart(args.projectId ?? args.projectName),
    normalizeFingerprintPart(args.sectionName),
    normalizeFingerprintPart(args.dueDate),
    normalizeFingerprintPart(args.deadlineDate),
    typeof args.priority === "number" && Number.isInteger(args.priority) ? `p${args.priority}` : undefined,
    normalizeFingerprintPart(args.taskType),
  ].filter((part): part is string => !!part);

  if (parts.length === 0) {
    return undefined;
  }
  return parts.join("|");
}

export function parseTodoistWorkgraph(
  payload: Record<string, unknown> | undefined,
): TodoistWorkgraphData | undefined {
  if (!payload) {
    return undefined;
  }
  const workgraph = asRecord(payload.workgraph);
  if (!workgraph) {
    return undefined;
  }

  return {
    workspaceScope: readString(workgraph, "workspaceScope", "workspace_scope"),
    managedBy: readString(workgraph, "managedBy", "managed_by"),
    scopeClass: readString(workgraph, "scopeClass", "scope_class"),
    primarySourceEntityId: readString(workgraph, "primarySourceEntityId", "primary_source_entity_id"),
    supportingEntityIds: readStringArray(workgraph, "supportingEntityIds", "supporting_entity_ids"),
    originWorkflowSlug: readString(workgraph, "originWorkflowSlug", "origin_workflow_slug"),
    originWorkflowRunId: readString(workgraph, "originWorkflowRunId", "origin_workflow_run_id"),
    originProposalId: readInteger(workgraph, "originProposalId", "origin_proposal_id"),
    sourceDedupKey: readString(workgraph, "sourceDedupKey", "source_dedup_key"),
    familyKey: readString(workgraph, "familyKey", "family_key"),
    fingerprint: readString(workgraph, "fingerprint"),
    taskType: readString(workgraph, "taskType", "task_type"),
    explanation: readString(workgraph, "explanation"),
  };
}

export function buildTodoistTaskEntityMetadata(args: {
  workgraph?: TodoistWorkgraphData;
  proposalId: number;
  sourceWorkflow?: string | null;
  workflowRunId?: number | null;
  rootProjectId?: string;
  rootProjectName?: string;
  task: {
    content?: string;
    projectId?: string;
    projectName?: string;
    sectionId?: string;
    sectionName?: string;
    dueDate?: string;
    deadlineDate?: string;
    priority?: number;
    isCompleted?: boolean;
    isArchived?: boolean;
  };
}): EntityMetadata {
  const metadata: EntityMetadata = {
    originProposalId: args.proposalId,
    isCompleted: args.task.isCompleted ?? false,
    isArchived: args.task.isArchived ?? false,
  };

  assignString(metadata, "workspaceScope", args.workgraph?.workspaceScope);
  assignString(metadata, "managedBy", args.workgraph?.managedBy);
  assignString(metadata, "scopeClass", args.workgraph?.scopeClass);
  assignString(metadata, "rootProjectId", args.rootProjectId);
  assignString(metadata, "rootProjectName", args.rootProjectName);
  assignString(metadata, "projectId", args.task.projectId);
  assignString(metadata, "projectName", args.task.projectName);
  assignString(metadata, "sectionId", args.task.sectionId);
  assignString(metadata, "sectionName", args.task.sectionName);
  assignString(metadata, "primarySourceEntityId", args.workgraph?.primarySourceEntityId);
  if ((args.workgraph?.supportingEntityIds.length ?? 0) > 0) {
    metadata.supportingSourceEntityIdsJson = JSON.stringify(args.workgraph?.supportingEntityIds);
  }
  assignString(metadata, "originWorkflowSlug", args.workgraph?.originWorkflowSlug ?? args.sourceWorkflow ?? undefined);
  const originWorkflowRunId = args.workgraph?.originWorkflowRunId ?? normalizeIntegerString(args.workflowRunId);
  assignString(metadata, "originWorkflowRunId", originWorkflowRunId);
  assignString(metadata, "sourceDedupKey", args.workgraph?.sourceDedupKey);
  assignString(metadata, "familyKey", args.workgraph?.familyKey);
  assignString(
    metadata,
    "fingerprint",
    args.workgraph?.fingerprint
      ?? buildTodoistTaskFingerprint({
        content: args.task.content,
        projectId: args.task.projectId,
        projectName: args.task.projectName,
        sectionName: args.task.sectionName,
        dueDate: args.task.dueDate,
        deadlineDate: args.task.deadlineDate,
        priority: args.task.priority,
        taskType: args.workgraph?.taskType,
      }),
  );
  assignString(metadata, "taskType", args.workgraph?.taskType);
  assignString(metadata, "explanation", args.workgraph?.explanation);
  assignString(metadata, "dueDate", args.task.dueDate);
  assignString(metadata, "deadlineDate", args.task.deadlineDate);

  if (typeof args.task.priority === "number" && Number.isInteger(args.task.priority)) {
    metadata.priority = args.task.priority;
  }

  return metadata;
}

export function findTodoistTaskEntityMatch(
  records: EntityCatalogRecord[],
  workgraph: TodoistWorkgraphData | undefined,
): TodoistTaskEntityMatch | undefined {
  if (!workgraph || workgraph.workspaceScope !== "microsoft") {
    return undefined;
  }

  const eligibleRecords = records.filter((record) => {
    if (record.entityType !== "task" || record.sourceSystem !== "todoist") {
      return false;
    }
    const metadata = parseStoredTodoistTaskMetadata(record);
    if (!metadata || metadata.workspaceScope !== "microsoft") {
      return false;
    }
    if (metadata.scopeClass === "context-only") {
      return false;
    }
    return !metadata.isCompleted && !metadata.isArchived;
  });

  if (workgraph.sourceDedupKey) {
    const exact = eligibleRecords.find((record) => parseStoredTodoistTaskMetadata(record)?.sourceDedupKey === workgraph.sourceDedupKey);
    if (exact) {
      return {
        matchType: "source-dedup",
        record: exact,
      };
    }
  }

  if (workgraph.familyKey) {
    const overlap = eligibleRecords.find((record) => parseStoredTodoistTaskMetadata(record)?.familyKey === workgraph.familyKey);
    if (overlap) {
      return {
        matchType: "family-dedup",
        record: overlap,
      };
    }
  }

  if (workgraph.fingerprint) {
    const overlap = eligibleRecords.find((record) => {
      const metadata = parseStoredTodoistTaskMetadata(record);
      return metadata?.fingerprint === workgraph.fingerprint || record.fingerprint === workgraph.fingerprint;
    });
    if (overlap) {
      return {
        matchType: "fingerprint-dedup",
        record: overlap,
      };
    }
  }

  return undefined;
}

export function parseStoredTodoistTaskMetadata(record: EntityCatalogRecord): StoredTodoistTaskMetadata | undefined {
  if (!record.metadataJson) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(record.metadataJson) as unknown;
    const metadata = asRecord(parsed);
    if (!metadata) {
      return undefined;
    }
    return {
      workspaceScope: readString(metadata, "workspaceScope"),
      scopeClass: readString(metadata, "scopeClass"),
      sourceDedupKey: readString(metadata, "sourceDedupKey"),
      familyKey: readString(metadata, "familyKey"),
      fingerprint: readString(metadata, "fingerprint"),
      isCompleted: readBoolean(metadata, "isCompleted"),
      isArchived: readBoolean(metadata, "isArchived"),
    };
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function readString(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value !== "string") {
      continue;
    }
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return undefined;
}

function readStringArray(record: Record<string, unknown>, ...keys: string[]): string[] {
  for (const key of keys) {
    const value = record[key];
    if (!Array.isArray(value)) {
      continue;
    }
    const normalized = value
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    if (normalized.length > 0) {
      return normalized;
    }
  }
  return [];
}

function readInteger(record: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isInteger(value)) {
      return value;
    }
    if (typeof value === "string" && /^\d+$/.test(value.trim())) {
      return Number.parseInt(value.trim(), 10);
    }
  }
  return undefined;
}

function readBoolean(record: Record<string, unknown>, ...keys: string[]): boolean | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "boolean") {
      return value;
    }
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (normalized === "true") {
        return true;
      }
      if (normalized === "false") {
        return false;
      }
    }
  }
  return undefined;
}

function normalizeIntegerString(value: number | null | undefined): string | undefined {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    return undefined;
  }
  return String(value);
}

function assignString(target: EntityMetadata, key: string, value: string | undefined): void {
  if (typeof value === "string" && value.trim().length > 0) {
    target[key] = value.trim();
  }
}

function normalizeFingerprintPart(value: string | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.trim().toLowerCase().replace(/\s+/g, " ");
  return normalized.length > 0 ? normalized : undefined;
}
