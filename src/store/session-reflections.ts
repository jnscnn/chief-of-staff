import { createHash } from "node:crypto";
import type { EntityCatalogType, SessionReflectionType } from "./db.js";
import { SESSION_REFLECTION_TYPES, getDb, getWorkflowRun, upsertEntityCatalogRecord } from "./db.js";

export interface SessionLearning {
  type: string;
  content: string;
  entityType: EntityCatalogType;
  fingerprint: string;
}

export interface SessionReflectionRecord {
  id: number;
  workflowSlug: string | null;
  workflowRunId: number | null;
  reflectionType: SessionReflectionType;
  content: string;
  confidence: number;
  entityIds: string[];
  promoted: boolean;
  createdAt: string;
}

export interface StoreReflectionInput {
  workflowSlug?: string | null;
  workflowRunId?: number | null;
  reflectionType: SessionReflectionType;
  content: string;
  confidence?: number;
  entityIds?: string[];
}

function clampConfidence(value?: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return 0.8;
  }
  return Math.min(1, Math.max(0, value));
}

function normalizeContent(content: string): string {
  return content.replace(/\s+/g, " ").trim();
}

function normalizeEntityIds(entityIds?: string[]): string[] {
  if (!Array.isArray(entityIds)) {
    return [];
  }

  return [...new Set(
    entityIds
      .map((entityId) => entityId.trim())
      .filter((entityId) => entityId.length > 0),
  )];
}

function normalizeWorkflowSlug(args: {
  workflowSlug?: string | null;
  workflowRunId?: number | null;
}): string | null {
  const workflowSlug = args.workflowSlug?.trim();
  if (workflowSlug) {
    return workflowSlug;
  }

  if (typeof args.workflowRunId === "number" && Number.isInteger(args.workflowRunId) && args.workflowRunId > 0) {
    return getWorkflowRun(args.workflowRunId)?.workflowSlug ?? null;
  }

  return null;
}

function fingerprintText(content: string): string {
  return createHash("sha256")
    .update(content)
    .digest("hex");
}

export function buildReflectionPrompt(workflowSlug: string): string {
  const lines = [
    `After completing the main ${workflowSlug} workflow work, extract 1-3 durable reflections from this run.`,
    "For each reflection, call `store_reflection` with `reflection_type`, `content`, optional `confidence`, and any related `entity_ids`.",
    "Only capture stable learnings, preferences, patterns, or judgment calls that would help future runs.",
    "Skip generic status updates, one-off noise, and anything already obvious from the final summary.",
  ];

  if (workflowSlug === "weekly-review-draft") {
    lines.push(
      "For weekly reviews, prioritize relationship patterns, movement between stakeholders, and commitment follow-through themes that would sharpen future reviews.",
    );
  }

  return lines.join(" ");
}

export function storeReflection(input: StoreReflectionInput): SessionReflectionRecord {
  const db = getDb();
  const content = normalizeContent(input.content);
  if (!content) {
    throw new Error("Reflection content is required.");
  }

  const workflowSlug = normalizeWorkflowSlug(input);
  const workflowRunId = typeof input.workflowRunId === "number"
    && Number.isInteger(input.workflowRunId)
    && input.workflowRunId > 0
    ? input.workflowRunId
    : null;
  const entityIds = normalizeEntityIds(input.entityIds);
  const result = db.prepare(`
    INSERT INTO session_reflections (
      workflow_slug,
      workflow_run_id,
      reflection_type,
      content,
      confidence,
      entity_ids_json
    ) VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    workflowSlug,
    workflowRunId,
    input.reflectionType,
    content,
    clampConfidence(input.confidence),
    entityIds.length > 0 ? JSON.stringify(entityIds) : null,
  );

  const row = db.prepare(`
    SELECT
      id,
      workflow_slug,
      workflow_run_id,
      reflection_type,
      content,
      confidence,
      entity_ids_json,
      promoted,
      created_at
    FROM session_reflections
    WHERE id = ?
  `).get(result.lastInsertRowid) as {
    id: number;
    workflow_slug: string | null;
    workflow_run_id: number | null;
    reflection_type: SessionReflectionType;
    content: string;
    confidence: number;
    entity_ids_json: string | null;
    promoted: number;
    created_at: string;
  } | undefined;

  if (!row) {
    throw new Error("Reflection write succeeded but could not be reloaded.");
  }

  return {
    id: row.id,
    workflowSlug: row.workflow_slug,
    workflowRunId: row.workflow_run_id,
    reflectionType: row.reflection_type,
    content: row.content,
    confidence: row.confidence,
    entityIds: row.entity_ids_json ? JSON.parse(row.entity_ids_json) as string[] : [],
    promoted: row.promoted === 1,
    createdAt: row.created_at,
  };
}

export function getRecentReflections(opts?: {
  type?: SessionReflectionType;
  workflowSlug?: string;
  limit?: number;
  days?: number;
}): SessionReflectionRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (opts?.type && SESSION_REFLECTION_TYPES.includes(opts.type)) {
    conditions.push("reflection_type = ?");
    params.push(opts.type);
  }

  const workflowSlug = opts?.workflowSlug?.trim();
  if (workflowSlug) {
    conditions.push("workflow_slug = ?");
    params.push(workflowSlug);
  }

  const days = typeof opts?.days === "number" && Number.isFinite(opts.days)
    ? Math.max(1, Math.floor(opts.days))
    : undefined;
  if (days) {
    conditions.push("created_at >= datetime('now', ?)");
    params.push(`-${days} days`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(opts?.limit ?? 10, 1), 100);
  const rows = db.prepare(`
    SELECT
      id,
      workflow_slug,
      workflow_run_id,
      reflection_type,
      content,
      confidence,
      entity_ids_json,
      promoted,
      created_at
    FROM session_reflections
    ${whereClause}
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(...params, limit) as Array<{
    id: number;
    workflow_slug: string | null;
    workflow_run_id: number | null;
    reflection_type: SessionReflectionType;
    content: string;
    confidence: number;
    entity_ids_json: string | null;
    promoted: number;
    created_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    workflowSlug: row.workflow_slug,
    workflowRunId: row.workflow_run_id,
    reflectionType: row.reflection_type,
    content: row.content,
    confidence: row.confidence,
    entityIds: row.entity_ids_json ? JSON.parse(row.entity_ids_json) as string[] : [],
    promoted: row.promoted === 1,
    createdAt: row.created_at,
  }));
}

export function findSimilarReflections(content: string, limit = 5): Array<{
  id: number;
  content: string;
  similarity: number;
}> {
  const db = getDb();
  const normalized = normalizeContent(content);
  if (!normalized) {
    return [];
  }

  const needle = normalized.slice(0, 48);
  const rows = db.prepare(`
    SELECT id, content
    FROM session_reflections
    WHERE content LIKE ?
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(`%${needle}%`, Math.min(Math.max(limit, 1), 20)) as Array<{
    id: number;
    content: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    similarity: row.content.toLowerCase() === normalized.toLowerCase() ? 1 : 0.7,
  }));
}

function mapLearningTypeToEntityType(type: string): EntityCatalogType {
  switch (type) {
    case "preference":
    case "fact":
    case "workflow-insight":
      return "note";
    default:
      return "document";
  }
}

export function extractSessionLearnings(workflowOutput: string): SessionLearning[] {
  const learnings: SessionLearning[] = [];
  const matches = workflowOutput.matchAll(/^\s*-\s*\[([^\]]+)\]\s+(.+)$/gmu);
  for (const match of matches) {
    const type = match[1]?.trim();
    const content = normalizeContent(match[2] ?? "");
    if (!type || !content) {
      continue;
    }
    learnings.push({
      type,
      content,
      entityType: mapLearningTypeToEntityType(type),
      fingerprint: `session-reflection:${fingerprintText(`${type}:${content}`)}`,
    });
  }
  return learnings;
}

export function deduplicateLearnings(learnings: SessionLearning[]): SessionLearning[] {
  const seen = new Set<string>();
  const deduped: SessionLearning[] = [];
  for (const learning of learnings) {
    if (seen.has(learning.fingerprint)) {
      continue;
    }
    seen.add(learning.fingerprint);
    deduped.push(learning);
  }
  return deduped;
}

export function upsertSessionLearnings(learnings: SessionLearning[]): void {
  for (const learning of deduplicateLearnings(learnings)) {
    upsertEntityCatalogRecord({
      canonicalId: learning.fingerprint,
      entityType: learning.entityType,
      sourceSystem: "session-reflection",
      sourceKey: learning.fingerprint,
      title: learning.type,
      summary: learning.content,
      fingerprint: learning.fingerprint,
      metadataJson: JSON.stringify({ type: learning.type }),
    });
  }
}
