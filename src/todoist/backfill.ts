import { chiefOfStaffProfile } from "../config.js";
import {
  listEntityCatalogRecords,
  listWorkflowEntityEvents,
  upsertEntityCatalogRecord,
  type EntityCatalogRecord,
} from "../store/db.js";
import {
  classifyMicrosoftTodoistScope,
  normalizeTodoistManagedBy,
  type TodoistManagedBy,
} from "./scope.js";
import { buildTodoistTaskFingerprint } from "./dedup-linking.js";

export interface TodoistTaskWorkgraphBackfillStats {
  totalScanned: number;
  updated: number;
  skipped: number;
  errors: number;
  dryRun: boolean;
}

export interface TodoistTaskWorkgraphBackfillOptions {
  dryRun?: boolean;
  limit?: number;
}

export function backfillMicrosoftTodoistTaskWorkgraph(
  options: TodoistTaskWorkgraphBackfillOptions = {},
): TodoistTaskWorkgraphBackfillStats {
  const records = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: options.limit ?? 1000,
  });
  const stats: TodoistTaskWorkgraphBackfillStats = {
    totalScanned: 0,
    updated: 0,
    skipped: 0,
    errors: 0,
    dryRun: options.dryRun === true,
  };

  for (const record of records) {
    stats.totalScanned += 1;

    const currentMetadata = parseMetadataJson(record.metadataJson);
    if (!currentMetadata.ok) {
      stats.errors += 1;
      continue;
    }

    try {
      const nextState = buildBackfilledTaskState(record, currentMetadata.value);
      if (!nextState) {
        stats.skipped += 1;
        continue;
      }

      const currentJson = stableStringify(currentMetadata.value);
      const nextJson = stableStringify(nextState.metadata);
      const currentFingerprint = record.fingerprint ?? null;
      const nextFingerprint = nextState.fingerprint ?? null;
      if (currentJson === nextJson && currentFingerprint === nextFingerprint) {
        stats.skipped += 1;
        continue;
      }

      stats.updated += 1;
      if (!stats.dryRun) {
        upsertEntityCatalogRecord({
          canonicalId: record.canonicalId,
          entityType: record.entityType,
          sourceSystem: record.sourceSystem,
          sourceKey: record.sourceKey,
          title: record.title ?? undefined,
          summary: record.summary ?? undefined,
          fingerprint: nextState.fingerprint,
          metadataJson: nextJson,
        });
      }
    } catch {
      stats.errors += 1;
    }
  }

  return stats;
}

function buildBackfilledTaskState(
  record: EntityCatalogRecord,
  currentMetadata: Record<string, unknown>,
): { metadata: Record<string, unknown>; fingerprint?: string } | undefined {
  const projectId = readString(currentMetadata, "projectId");
  const projectName = readString(currentMetadata, "projectName");
  const sectionId = readString(currentMetadata, "sectionId");
  const sectionName = readString(currentMetadata, "sectionName");
  const dueDate = readString(currentMetadata, "dueDate");
  const deadlineDate = readString(currentMetadata, "deadlineDate");
  const taskType = readString(currentMetadata, "taskType");
  const priority = readInteger(currentMetadata, "priority");
  const isCompleted = readBoolean(currentMetadata, "isCompleted") ?? false;
  const isArchived = readBoolean(currentMetadata, "isArchived") ?? false;

  const workspaceScope = inferWorkspaceScope({
    projectId,
    projectName,
    workspaceScope: readString(currentMetadata, "workspaceScope"),
  });
  const managedBy = inferManagedBy(record, currentMetadata);
  const classification = classifyMicrosoftTodoistScope({
    workspaceScope,
    projectId,
    projectName,
    sectionName,
    managedBy,
    isCompleted,
    isArchived,
    rootProjectId: chiefOfStaffProfile.todoistUmbrellaProjectId,
    rootProjectName: chiefOfStaffProfile.todoistUmbrellaProject,
    allowedSectionNames: chiefOfStaffProfile.todoistSections,
  });
  if (classification.scopeClass === "context-only") {
    return undefined;
  }

  const metadata = {
    ...currentMetadata,
    workspaceScope,
    managedBy,
    scopeClass: classification.scopeClass,
    rootProjectId: chiefOfStaffProfile.todoistUmbrellaProjectId,
    rootProjectName: chiefOfStaffProfile.todoistUmbrellaProject,
    projectId: projectId ?? currentMetadata.projectId,
    projectName: projectName ?? currentMetadata.projectName,
    sectionId: sectionId ?? currentMetadata.sectionId,
    sectionName: sectionName ?? currentMetadata.sectionName,
    dueDate: dueDate ?? currentMetadata.dueDate,
    deadlineDate: deadlineDate ?? currentMetadata.deadlineDate,
    priority: priority ?? currentMetadata.priority,
    fingerprint: readString(currentMetadata, "fingerprint")
      ?? buildTodoistTaskFingerprint({
        content: record.title ?? undefined,
        projectId,
        projectName,
        sectionName,
        dueDate,
        deadlineDate,
        priority,
        taskType,
      }),
  };

  return {
    metadata: compactRecord(metadata),
    fingerprint: readString(metadata, "fingerprint") ?? undefined,
  };
}

function inferWorkspaceScope(args: {
  projectId?: string;
  projectName?: string;
  workspaceScope?: string;
}): string | undefined {
  const existing = normalizeText(args.workspaceScope);
  if (existing) {
    return existing;
  }

  const rootProjectId = normalizeToken(chiefOfStaffProfile.todoistUmbrellaProjectId);
  const normalizedProjectId = normalizeToken(args.projectId);
  if (normalizedProjectId && rootProjectId && normalizedProjectId === rootProjectId) {
    return "microsoft";
  }

  const rootProjectName = normalizeText(chiefOfStaffProfile.todoistUmbrellaProject);
  const normalizedProjectName = normalizeText(args.projectName);
  if (normalizedProjectName && rootProjectName && normalizedProjectName === rootProjectName) {
    return "microsoft";
  }

  return existing;
}

function inferManagedBy(record: EntityCatalogRecord, metadata: Record<string, unknown>): TodoistManagedBy {
  const explicit = normalizeTodoistManagedBy(readString(metadata, "managedBy"), "unknown");
  if (explicit !== "unknown") {
    return explicit;
  }

  const originProposalId = readInteger(metadata, "originProposalId");
  const originWorkflowSlug = readString(metadata, "originWorkflowSlug");
  const originWorkflowRunId = readString(metadata, "originWorkflowRunId");
  const proposalAppliedEvents = listWorkflowEntityEvents({
    canonicalEntityId: record.canonicalId,
    eventKinds: ["proposal_applied"],
    limit: 1,
  });
  if (originProposalId || originWorkflowSlug || originWorkflowRunId || proposalAppliedEvents.length > 0) {
    return "max";
  }

  return "user";
}

function parseMetadataJson(
  value: string | null,
): { ok: true; value: Record<string, unknown> } | { ok: false } {
  if (!value) {
    return { ok: true, value: {} };
  }

  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch {
    return { ok: false };
  }
}

function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readInteger(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return undefined;
}

function readBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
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
  return undefined;
}

function compactRecord(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined),
  );
}

function stableStringify(record: Record<string, unknown>): string {
  return JSON.stringify(sortValue(record));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => sortValue(entry));
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortValue(entry)]),
  );
}

function normalizeText(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.replace(/\s+/g, " ").toLowerCase() : undefined;
}

function normalizeToken(value: string | undefined): string | undefined {
  const normalized = normalizeText(value);
  return normalized ? normalized.replace(/\s+/g, "") : undefined;
}
