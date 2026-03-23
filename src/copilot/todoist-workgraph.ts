import type { EntityCatalogType } from "../store/db.js";
import { chiefOfStaffProfile } from "../config.js";
import {
  classifyMicrosoftTodoistScope,
  normalizeTodoistManagedBy,
  type TodoistManagedBy,
} from "../todoist/scope.js";
import { buildTodoistTaskFingerprint } from "../todoist/dedup-linking.js";

const ENTITY_TYPES = ["email", "task", "meeting", "note", "document"] as const;
const ENTITY_TYPE_SET = new Set<EntityCatalogType>(ENTITY_TYPES);

export interface TodoistWorkgraphEntityRef {
  canonicalId: string;
  entityType: EntityCatalogType;
  role: "source" | "supporting";
}

export interface NormalizedTodoistProposalWorkgraph {
  workspaceScope?: string;
  managedBy?: TodoistManagedBy;
  scopeClass?: "managed" | "dedup-only" | "context-only";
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

export function normalizeTodoistProposalPayload(
  payload: Record<string, unknown>,
  defaults: {
    sourceWorkflow?: string;
    workflowRunId?: number;
    originProposalId?: number;
    defaultManagedBy?: TodoistManagedBy;
    allowedProjectIds?: string[];
    allowedSectionNames?: string[];
    rootProjectId?: string;
    rootProjectName?: string;
  } = {},
): {
  payload: Record<string, unknown>;
  workgraph?: NormalizedTodoistProposalWorkgraph;
  entityRefs: TodoistWorkgraphEntityRef[];
} {
  const workgraph = normalizeTodoistWorkgraph(payload, firstRecord(payload.workgraph), defaults);
  if (!workgraph) {
    return { payload, entityRefs: [] };
  }

  return {
    payload: {
      ...payload,
      workgraph,
    },
    workgraph,
    entityRefs: extractTodoistWorkgraphEntityRefs(workgraph),
  };
}

export function extractTodoistWorkgraphEntityRefs(
  workgraph: NormalizedTodoistProposalWorkgraph | undefined,
): TodoistWorkgraphEntityRef[] {
  if (!workgraph) {
    return [];
  }

  const refs: TodoistWorkgraphEntityRef[] = [];
  if (workgraph.primarySourceEntityId) {
    refs.push({
      canonicalId: workgraph.primarySourceEntityId,
      entityType: parseCanonicalEntityType(workgraph.primarySourceEntityId, "primarySourceEntityId"),
      role: "source",
    });
  }

  for (const canonicalId of workgraph.supportingEntityIds ?? []) {
    refs.push({
      canonicalId,
      entityType: parseCanonicalEntityType(canonicalId, "supportingEntityIds"),
      role: "supporting",
    });
  }

  return refs;
}

function normalizeTodoistWorkgraph(
  payload: Record<string, unknown>,
  workgraph: Record<string, unknown> | undefined,
  defaults: {
    sourceWorkflow?: string;
    workflowRunId?: number;
    originProposalId?: number;
    defaultManagedBy?: TodoistManagedBy;
    allowedProjectIds?: string[];
    allowedSectionNames?: string[];
    rootProjectId?: string;
    rootProjectName?: string;
  },
): NormalizedTodoistProposalWorkgraph | undefined {
  if (!workgraph) {
    return undefined;
  }

  const taskInput = resolveTodoistTaskInput(payload);
  const workspaceScope = normalizeLowerText(
    readStringField(workgraph, ["workspaceScope", "workspace_scope"]),
  );
  const managedBy = normalizeTodoistManagedBy(
    readStringField(workgraph, ["managedBy", "managed_by"]),
    defaults.defaultManagedBy ?? "unknown",
  );
  const scopeClassification = classifyMicrosoftTodoistScope({
    workspaceScope,
    projectId: readStringField(taskInput, ["projectId", "project_id"]),
    projectName: readStringField(taskInput, ["projectName", "project_name", "project"]),
    sectionName: readStringField(taskInput, ["sectionName", "section_name", "section"]),
    managedBy,
    rootProjectId: defaults.rootProjectId ?? chiefOfStaffProfile.todoistUmbrellaProjectId,
    rootProjectName: defaults.rootProjectName ?? chiefOfStaffProfile.todoistUmbrellaProject,
    allowedProjectIds: defaults.allowedProjectIds,
    allowedSectionNames: defaults.allowedSectionNames ?? chiefOfStaffProfile.todoistSections,
  });

  const primarySourceEntityId = normalizeCanonicalEntityId(
    readStringField(workgraph, ["primarySourceEntityId", "primary_source_entity_id"]),
    "primarySourceEntityId",
  );
  const supportingEntityIds = normalizeCanonicalEntityIds(
    readStringArrayField(workgraph, [
      "supportingEntityIds",
      "supporting_entity_ids",
      "supportingSourceEntityIds",
      "supporting_source_entity_ids",
    ]),
    "supportingEntityIds",
  )?.filter((canonicalId) => canonicalId !== primarySourceEntityId);

  const normalized = compactRecord({
    workspaceScope,
    managedBy,
    scopeClass: scopeClassification.scopeClass,
    primarySourceEntityId,
    supportingEntityIds: supportingEntityIds && supportingEntityIds.length > 0
      ? Array.from(new Set(supportingEntityIds)).sort((left, right) => left.localeCompare(right))
      : undefined,
    originWorkflowSlug: normalizeDisplayText(
      readStringField(workgraph, ["originWorkflowSlug", "origin_workflow_slug"]),
    ) ?? normalizeDisplayText(defaults.sourceWorkflow),
    originWorkflowRunId: normalizeWorkflowRunReference(
      readDefinedField(workgraph, ["originWorkflowRunId", "origin_workflow_run_id"]),
    ) ?? normalizeWorkflowRunReference(defaults.workflowRunId),
    originProposalId: normalizePositiveInteger(
      readDefinedField(workgraph, ["originProposalId", "origin_proposal_id"]),
      "originProposalId",
    ) ?? normalizePositiveInteger(defaults.originProposalId, "originProposalId"),
    sourceDedupKey: normalizeLowerText(
      readStringField(workgraph, ["sourceDedupKey", "source_dedup_key"]),
    ),
    familyKey: normalizeLowerText(
      readStringField(workgraph, ["familyKey", "family_key"]),
    ),
    fingerprint: normalizeLowerText(
      readStringField(workgraph, ["fingerprint"]),
    ) ?? buildTodoistTaskFingerprint({
      content: readStringField(taskInput, ["content"]),
      projectId: readStringField(taskInput, ["projectId", "project_id"]),
      projectName: readStringField(taskInput, ["projectName", "project_name", "project"]),
      sectionName: readStringField(taskInput, ["sectionName", "section_name", "section"]),
      dueDate: readStringField(taskInput, ["dueDate", "due_date"]),
      deadlineDate: readStringField(taskInput, ["deadlineDate", "deadline_date"]),
      priority: readPositiveIntegerField(taskInput, ["priority"]),
      taskType: normalizeLowerText(
        readStringField(workgraph, ["taskType", "task_type"]),
      ),
    }),
    taskType: normalizeLowerText(
      readStringField(workgraph, ["taskType", "task_type"]),
    ),
    explanation: normalizeDisplayText(
      readStringField(workgraph, ["explanation"]),
    ),
  });

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function resolveTodoistTaskInput(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const task = firstRecord(payload.task)
    ?? firstRecord(payload.todoistTask)
    ?? firstRecord(payload.todoist_task)
    ?? firstRecord(payload.task_plan);
  return task ? { ...payload, ...task } : payload;
}

function readDefinedField(
  source: Record<string, unknown>,
  keys: string[],
): unknown {
  for (const key of keys) {
    if (Object.hasOwn(source, key)) {
      return source[key];
    }
  }
  return undefined;
}

function readStringField(
  source: Record<string, unknown>,
  keys: string[],
): string | undefined {
  const value = readDefinedField(source, keys);
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new Error(`Todoist workgraph \`${keys[0]}\` must be a string.`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readPositiveIntegerField(
  source: Record<string, unknown>,
  keys: string[],
): number | undefined {
  const value = readDefinedField(source, keys);
  return normalizePositiveInteger(value, keys[0] ?? "value");
}

function readStringArrayField(
  source: Record<string, unknown>,
  keys: string[],
): string[] | undefined {
  const value = readDefinedField(source, keys);
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? [trimmed] : undefined;
  }
  if (!Array.isArray(value)) {
    throw new Error(`Todoist workgraph \`${keys[0]}\` must be a string or array of strings.`);
  }

  const normalized = value.map((entry) => {
    if (typeof entry !== "string") {
      throw new Error(`Todoist workgraph \`${keys[0]}\` must only contain strings.`);
    }
    const trimmed = entry.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }).filter((entry): entry is string => !!entry);

  return normalized.length > 0 ? normalized : undefined;
}

function normalizeCanonicalEntityId(
  value: string | undefined,
  label: string,
): string | undefined {
  if (!value) {
    return undefined;
  }
  parseCanonicalEntityType(value, label);
  return value;
}

function normalizeCanonicalEntityIds(
  values: string[] | undefined,
  label: string,
): string[] | undefined {
  if (!values || values.length === 0) {
    return undefined;
  }

  return values.map((value) => normalizeCanonicalEntityId(value, label) ?? value);
}

function parseCanonicalEntityType(
  canonicalId: string,
  label: string,
): EntityCatalogType {
  const [rawType] = canonicalId.split(":");
  if (!rawType || !ENTITY_TYPE_SET.has(rawType as EntityCatalogType)) {
    throw new Error(
      `Todoist workgraph \`${label}\` must reference a known canonical entity id; received \`${canonicalId}\`.`,
    );
  }
  return rawType as EntityCatalogType;
}

function normalizeWorkflowRunReference(value: unknown): number | string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error("Todoist workgraph `originWorkflowRunId` must be a positive integer or string.");
    }
    return value;
  }
  if (typeof value !== "string") {
    throw new Error("Todoist workgraph `originWorkflowRunId` must be a positive integer or string.");
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return trimmed.replace(/\s+/g, " ");
}

function normalizePositiveInteger(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  throw new Error(`Todoist workgraph \`${label}\` must be a positive integer.`);
}

function firstRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function normalizeLowerText(value: string | undefined): string | undefined {
  const trimmed = normalizeDisplayText(value);
  return trimmed ? trimmed.toLowerCase() : undefined;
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
