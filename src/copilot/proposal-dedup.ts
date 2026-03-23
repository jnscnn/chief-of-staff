import { createHash } from "crypto";
import type { AutomationProposalKind } from "../store/db.js";
import { normalizeTodoistProposalPayload } from "./todoist-workgraph.js";

export interface ProposalDedupResolvedEntity {
  canonicalId: string;
  entityRole: string;
}

export interface AutomationProposalDedupState {
  primaryEntityId: string | null;
  linkedEntityIdsJson: string | null;
  dedupKey: string | null;
}

export function buildAutomationProposalDedupState(args: {
  kind: AutomationProposalKind;
  action: string;
  title: string;
  summary: string;
  payload: Record<string, unknown> | undefined;
  resolvedEntities: ProposalDedupResolvedEntity[];
}): AutomationProposalDedupState {
  const linkedEntityIds = Array.from(new Set(args.resolvedEntities.map((entity) => entity.canonicalId))).sort();
  const primaryEntityId = selectPrimaryEntityId(args.resolvedEntities);
  const normalizedTarget = buildNormalizedTargetFingerprint(args);

  return {
    primaryEntityId,
    linkedEntityIdsJson: linkedEntityIds.length > 0 ? JSON.stringify(linkedEntityIds) : null,
    dedupKey: `${normalizeToken(args.kind)}:${normalizeToken(args.action)}:${primaryEntityId ?? "none"}:${normalizedTarget}`,
  };
}

function selectPrimaryEntityId(entities: ProposalDedupResolvedEntity[]): string | null {
  if (entities.length === 0) {
    return null;
  }

  const sorted = [...entities].sort((left, right) => {
    const roleDelta = getEntityRolePriority(left.entityRole) - getEntityRolePriority(right.entityRole);
    if (roleDelta !== 0) {
      return roleDelta;
    }
    return left.canonicalId.localeCompare(right.canonicalId);
  });
  return sorted[0]?.canonicalId ?? null;
}

function getEntityRolePriority(role: string): number {
  switch (normalizeToken(role)) {
    case "source":
      return 0;
    case "target":
      return 1;
    default:
      return 2;
  }
}

function buildNormalizedTargetFingerprint(args: {
  kind: AutomationProposalKind;
  title: string;
  summary: string;
  payload: Record<string, unknown> | undefined;
}): string {
  const normalizedTarget = compactRecord({
    title: normalizeText(args.title),
    summary: normalizeText(args.summary),
    payload: normalizeTargetPayload(args.kind, args.payload),
  });
  return hashValue(stableStringify(normalizedTarget));
}

function normalizeTargetPayload(
  kind: AutomationProposalKind,
  payload: Record<string, unknown> | undefined,
): unknown {
  if (!payload) {
    return undefined;
  }

  switch (kind) {
    case "todoist":
      return normalizeTodoistPayload(payload);
    case "email":
      return normalizeEmailPayload(payload);
    case "notes":
      return normalizePathPayload(payload, ["path", "notePath", "targetPath", "relativePath", "relative_path"]);
    case "files":
      return normalizePathPayload(payload, ["path", "filePath", "targetPath", "absolutePath", "relativePath", "relative_path"]);
    case "custom":
      return normalizeUnknownValue(payload);
  }
}

function normalizeTodoistPayload(payload: Record<string, unknown>): unknown {
  const normalizedPayload = normalizeTodoistProposalPayload(payload);
  const task = firstRecord(normalizedPayload.payload.task)
    ?? firstRecord(normalizedPayload.payload.todoistTask)
    ?? firstRecord(normalizedPayload.payload.todoist_task)
    ?? firstRecord(normalizedPayload.payload.task_plan);
  const source = task ? { ...normalizedPayload.payload, ...task } : normalizedPayload.payload;
  const normalizedWorkgraph = normalizedPayload.workgraph;
  return compactRecord({
    content: normalizeText(firstString(source, ["content", "title", "name"])),
    projectId: normalizeToken(firstString(source, ["projectId", "project_id"])),
    projectName: normalizeText(firstString(source, ["projectName", "project_name"])),
    sectionId: normalizeToken(firstString(source, ["sectionId", "section_id"])),
    sectionName: normalizeText(firstString(source, ["sectionName", "section_name"])),
    dueDate: normalizeToken(firstString(source, ["dueDate", "due_date", "date"])),
    priority: normalizeNumber(source.priority),
    labels: normalizeLabels(source.labels),
    workgraph: normalizedWorkgraph
      ? compactRecord({
        workspaceScope: normalizeText(normalizedWorkgraph.workspaceScope),
        primarySourceEntityId: normalizeText(normalizedWorkgraph.primarySourceEntityId),
        supportingEntityIds: normalizedWorkgraph.supportingEntityIds
          ?.map((canonicalId) => normalizeText(canonicalId))
          .filter((canonicalId): canonicalId is string => !!canonicalId),
        sourceDedupKey: normalizeText(normalizedWorkgraph.sourceDedupKey),
        familyKey: normalizeText(normalizedWorkgraph.familyKey),
        fingerprint: normalizeText(normalizedWorkgraph.fingerprint),
        taskType: normalizeText(normalizedWorkgraph.taskType),
      })
      : undefined,
  });
}

function normalizeEmailPayload(payload: Record<string, unknown>): unknown {
  return compactRecord({
    emailId: normalizeToken(firstString(payload, ["sourceEmailId", "emailId", "messageId", "outlookItemId"])),
    conversationId: normalizeToken(firstString(payload, ["conversationId", "conversation_id"])),
    threadId: normalizeToken(firstString(payload, ["threadId", "thread_id"])),
    folder: normalizeText(firstString(payload, ["folder", "targetFolder", "target_folder"])),
    category: normalizeText(firstString(payload, ["category", "flagCategory", "flag_category"])),
    flagStatus: normalizeText(firstString(payload, ["flagStatus", "flag_status", "status"])),
  });
}

function normalizePathPayload(payload: Record<string, unknown>, pathKeys: string[]): unknown {
  return compactRecord({
    path: normalizeText(firstString(payload, pathKeys)),
    title: normalizeText(firstString(payload, ["title", "name"])),
    content: normalizeText(firstString(payload, ["content", "body", "markdown", "text"])),
  });
}

function normalizeLabels(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    const single = typeof value === "string" ? normalizeText(value) : undefined;
    return single ? [single] : undefined;
  }

  const normalized = value
    .map((entry) => (typeof entry === "string" ? normalizeText(entry) : undefined))
    .filter((entry): entry is string => !!entry)
    .sort((left, right) => left.localeCompare(right));
  return normalized.length > 0 ? normalized : undefined;
}

function normalizeUnknownValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === "string") {
    return normalizeText(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    const normalized = value
      .map((entry) => normalizeUnknownValue(entry))
      .filter((entry) => entry !== undefined);
    return normalized.length > 0 ? normalized : undefined;
  }
  if (typeof value !== "object") {
    return undefined;
  }

  const normalizedEntries = Object.entries(value as Record<string, unknown>)
    .map(([key, entryValue]) => [key, normalizeUnknownValue(entryValue)] as const)
    .filter(([, entryValue]) => entryValue !== undefined);
  if (normalizedEntries.length === 0) {
    return undefined;
  }
  return Object.fromEntries(normalizedEntries);
}

function normalizeText(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.replace(/\s+/g, " ").toLowerCase() : undefined;
}

function normalizeToken(value: string | undefined): string {
  return normalizeText(value)?.replace(/[^a-z0-9._:-]+/g, "-") ?? "unknown";
}

function normalizeNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function firstRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function firstString(source: Record<string, unknown> | undefined, keys: string[]): string | undefined {
  if (!source) {
    return undefined;
  }
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return undefined;
}

function compactRecord(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

function hashValue(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`).join(",")}}`;
}
