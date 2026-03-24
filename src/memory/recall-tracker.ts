import type Database from "better-sqlite3";
import {
  getDb,
  getEntityCatalogRecord,
} from "../store/db.js";

export type RecallEntityType = "memory" | "entity" | "contact" | "workstream" | "account";
export type PromotionSourceType = "memory" | "entity" | "reflection";
export type PromotionCategory = "priority" | "preference" | "workstream" | "contact" | "fact" | "judgment";

interface PromotionCandidateRow {
  entity_type: RecallEntityType;
  entity_id: string;
  recall_count: number;
  last_recalled_at: string;
}

interface MemoryRow {
  id: number;
  category: "preference" | "fact" | "project" | "person" | "routine";
  content: string;
}

interface ContactSummaryRow {
  id: number;
  name: string;
  role: string | null;
  relationship: string | null;
  priority: string;
  last_interaction: string | null;
}

interface WorkstreamSummaryRow {
  id: number;
  name: string;
  status: string;
  priority: string;
  deadline: string | null;
  health_score: number;
}

interface AccountSummaryRow {
  id: number;
  name: string;
  owner: string | null;
  priority: string;
  status: string;
}

export function recordRecall(
  entityType: RecallEntityType,
  entityId: string,
  context?: string,
): void {
  const normalizedEntityId = entityId.trim();
  if (!normalizedEntityId) {
    return;
  }

  getDb().prepare(`
    INSERT INTO entity_recall_log (entity_type, entity_id, recall_context)
    VALUES (?, ?, ?)
  `).run(entityType, normalizedEntityId, context?.trim() || null);
}

export function getRecallCount(
  entityType: string,
  entityId: string,
  windowDays = 30,
): number {
  const normalizedEntityId = entityId.trim();
  if (!normalizedEntityId) {
    return 0;
  }

  const row = getDb().prepare(`
    SELECT COUNT(*) AS recall_count
    FROM entity_recall_log
    WHERE entity_type = ?
      AND entity_id = ?
      AND recalled_at >= datetime('now', ?)
  `).get(entityType, normalizedEntityId, `-${Math.max(1, Math.floor(windowDays))} days`) as { recall_count: number } | undefined;

  return row?.recall_count ?? 0;
}

export function getPromotionCandidates(
  threshold = 3,
  windowDays = 30,
): Array<{
  entityType: string;
  entityId: string;
  recallCount: number;
  lastRecalledAt: string;
}> {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      erl.entity_type,
      erl.entity_id,
      COUNT(*) AS recall_count,
      MAX(erl.recalled_at) AS last_recalled_at
    FROM entity_recall_log erl
    LEFT JOIN memory_promotions mp
      ON mp.source_type = CASE WHEN erl.entity_type = 'memory' THEN 'memory' ELSE 'entity' END
     AND mp.source_id = CASE
       WHEN erl.entity_type IN ('contact', 'workstream', 'account') THEN erl.entity_type || ':' || erl.entity_id
       ELSE erl.entity_id
     END
     AND mp.demoted_at IS NULL
    WHERE erl.recalled_at >= datetime('now', ?)
      AND mp.id IS NULL
    GROUP BY erl.entity_type, erl.entity_id
    HAVING COUNT(*) >= ?
    ORDER BY recall_count DESC, last_recalled_at DESC
  `).all(`-${Math.max(1, Math.floor(windowDays))} days`, Math.max(1, Math.floor(threshold))) as PromotionCandidateRow[];

  return rows.map((row) => ({
    entityType: row.entity_type,
    entityId: row.entity_id,
    recallCount: row.recall_count,
    lastRecalledAt: row.last_recalled_at,
  }));
}

export function promoteToCore(
  sourceType: PromotionSourceType,
  sourceId: string,
  content: string,
  category: PromotionCategory,
): void {
  const normalizedSourceId = sourceId.trim();
  const normalizedContent = truncatePromotionContent(content);
  if (!normalizedSourceId || !normalizedContent) {
    return;
  }

  const recallCount = sourceType === "reflection"
    ? 0
    : getRecallCount(
      sourceType === "memory" ? "memory" : inferEntityTypeFromSourceId(normalizedSourceId),
      sourceType === "memory" ? normalizedSourceId : stripSourcePrefix(normalizedSourceId),
    );

  getDb().prepare(`
    INSERT INTO memory_promotions (
      source_type,
      source_id,
      content,
      category,
      recall_count,
      promoted_at,
      last_used_at,
      demoted_at
    ) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
    ON CONFLICT(source_type, source_id) DO UPDATE SET
      content = excluded.content,
      category = excluded.category,
      recall_count = excluded.recall_count,
      promoted_at = excluded.promoted_at,
      last_used_at = CURRENT_TIMESTAMP,
      demoted_at = NULL
  `).run(sourceType, normalizedSourceId, normalizedContent, category, recallCount);

  if (sourceType === "reflection") {
    getDb().prepare(`
      UPDATE session_reflections
      SET promoted = 1
      WHERE id = ?
    `).run(Number.parseInt(normalizedSourceId, 10));
  }
}

export function demoteFromCore(promotionId: number): void {
  getDb().prepare(`
    UPDATE memory_promotions
    SET demoted_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(promotionId);
}

export function runPromotionCycle(opts?: {
  threshold?: number;
  windowDays?: number;
  dryRun?: boolean;
}): { promoted: number; candidates: number } {
  const threshold = opts?.threshold ?? 3;
  const windowDays = opts?.windowDays ?? 30;
  const candidates = getPromotionCandidates(threshold, windowDays);
  if (opts?.dryRun) {
    return { promoted: 0, candidates: candidates.length };
  }

  let promoted = 0;
  for (const candidate of candidates) {
    const promotion = buildPromotionForCandidate(candidate.entityType as RecallEntityType, candidate.entityId);
    if (!promotion) {
      continue;
    }
    promoteToCore(promotion.sourceType, promotion.sourceId, promotion.content, promotion.category);
    promoted += 1;
  }

  return { promoted, candidates: candidates.length };
}

export function searchAllMemoryTiers(args: {
  query: string;
  tier?: "core" | "memory" | "reflection" | "entity" | "all";
  limit?: number;
}): Array<{
  tier: "core" | "memory" | "reflection" | "entity";
  id: string;
  title: string;
  content: string;
}> {
  const query = args.query.trim();
  if (!query) {
    return [];
  }

  const tier = args.tier ?? "all";
  const limit = Math.min(Math.max(args.limit ?? 10, 1), 50);
  const db = getDb();
  const like = `%${query}%`;
  const results: Array<{ tier: "core" | "memory" | "reflection" | "entity"; id: string; title: string; content: string }> = [];

  if (tier === "all" || tier === "core") {
    const rows = db.prepare(`
      SELECT id, category, content
      FROM memory_promotions
      WHERE demoted_at IS NULL
        AND (content LIKE ? OR category LIKE ?)
      ORDER BY last_used_at DESC, promoted_at DESC
      LIMIT ?
    `).all(like, like, limit) as Array<{ id: number; category: string; content: string }>;
    for (const row of rows) {
      results.push({
        tier: "core",
        id: String(row.id),
        title: `Promoted ${row.category}`,
        content: row.content,
      });
    }
  }

  if (tier === "all" || tier === "memory") {
    const rows = db.prepare(`
      SELECT id, category, content
      FROM memories
      WHERE content LIKE ?
      ORDER BY last_accessed DESC, created_at DESC
      LIMIT ?
    `).all(like, limit) as Array<{ id: number; category: string; content: string }>;
    for (const row of rows) {
      results.push({
        tier: "memory",
        id: String(row.id),
        title: `Memory ${row.category}`,
        content: row.content,
      });
    }
  }

  if (tier === "all" || tier === "reflection") {
    const rows = db.prepare(`
      SELECT id, reflection_type, content
      FROM session_reflections
      WHERE content LIKE ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `).all(like, limit) as Array<{ id: number; reflection_type: string; content: string }>;
    for (const row of rows) {
      results.push({
        tier: "reflection",
        id: String(row.id),
        title: `Reflection ${row.reflection_type}`,
        content: row.content,
      });
    }
  }

  if (tier === "all" || tier === "entity") {
    const rows = db.prepare(`
      SELECT canonical_id, entity_type, title, summary
      FROM entity_catalog
      WHERE title LIKE ? OR summary LIKE ?
      ORDER BY updated_at DESC, created_at DESC
      LIMIT ?
    `).all(like, like, limit) as Array<{ canonical_id: string; entity_type: string; title: string | null; summary: string | null }>;
    for (const row of rows) {
      results.push({
        tier: "entity",
        id: row.canonical_id,
        title: row.title ?? `${row.entity_type} entity`,
        content: row.summary ?? row.title ?? row.canonical_id,
      });
    }
  }

  return results.slice(0, limit);
}

export function buildPromotionForCandidate(
  entityType: RecallEntityType,
  entityId: string,
): {
  sourceType: PromotionSourceType;
  sourceId: string;
  category: PromotionCategory;
  content: string;
} | null {
  switch (entityType) {
    case "memory":
      return buildMemoryPromotion(entityId);
    case "entity":
      return buildEntityPromotion(entityId);
    case "contact":
      return buildContactPromotion(entityId);
    case "workstream":
      return buildWorkstreamPromotion(entityId);
    case "account":
      return buildAccountPromotion(entityId);
  }
}

function buildMemoryPromotion(memoryId: string) {
  const row = getDb().prepare(`
    SELECT id, category, content
    FROM memories
    WHERE id = ?
  `).get(memoryId) as MemoryRow | undefined;
  if (!row) {
    return null;
  }

  return {
    sourceType: "memory" as const,
    sourceId: String(row.id),
    category: mapMemoryCategory(row.category),
    content: row.content,
  };
}

function buildEntityPromotion(canonicalId: string) {
  const record = getEntityCatalogRecord(canonicalId);
  if (!record) {
    return null;
  }

  const content = [record.title, record.summary].filter((value): value is string => Boolean(value)).join(". ");
  return {
    sourceType: "entity" as const,
    sourceId: canonicalId,
    category: mapEntityCategory(record.entityType),
    content: content || canonicalId,
  };
}

function buildContactPromotion(contactId: string) {
  const row = getDb().prepare(`
    SELECT id, name, role, relationship, priority, last_interaction
    FROM contacts
    WHERE id = ?
  `).get(contactId) as ContactSummaryRow | undefined;
  if (!row) {
    return null;
  }

  const details = [
    row.role ? `${row.role}` : undefined,
    row.relationship ? row.relationship : undefined,
    row.priority ? `priority ${row.priority}` : undefined,
    row.last_interaction ? `last interaction ${row.last_interaction.slice(0, 10)}` : undefined,
  ].filter((value): value is string => Boolean(value));

  return {
    sourceType: "entity" as const,
    sourceId: `contact:${row.id}`,
    category: "contact" as const,
    content: `${row.name}${details.length > 0 ? ` — ${details.join(", ")}` : ""}`,
  };
}

function buildWorkstreamPromotion(workstreamId: string) {
  const row = getDb().prepare(`
    SELECT id, name, status, priority, deadline, health_score
    FROM workstreams
    WHERE id = ?
  `).get(workstreamId) as WorkstreamSummaryRow | undefined;
  if (!row) {
    return null;
  }

  return {
    sourceType: "entity" as const,
    sourceId: `workstream:${row.id}`,
    category: "workstream" as const,
    content:
      `${row.name} — ${row.status}, priority ${row.priority}, health ${row.health_score}/10` +
      `${row.deadline ? `, deadline ${row.deadline.slice(0, 10)}` : ""}`,
  };
}

function buildAccountPromotion(accountId: string) {
  const row = getDb().prepare(`
    SELECT id, name, owner, priority, status
    FROM accounts
    WHERE id = ?
  `).get(accountId) as AccountSummaryRow | undefined;
  if (!row) {
    return null;
  }

  return {
    sourceType: "entity" as const,
    sourceId: `account:${row.id}`,
    category: "fact" as const,
    content: `${row.name} account — ${row.status}, priority ${row.priority}${row.owner ? `, owner ${row.owner}` : ""}`,
  };
}

function mapMemoryCategory(category: MemoryRow["category"]): PromotionCategory {
  switch (category) {
    case "preference":
    case "fact":
      return category;
    case "project":
      return "priority";
    case "person":
      return "contact";
    case "routine":
      return "preference";
  }
}

function mapEntityCategory(entityType: ReturnType<typeof getEntityCatalogRecord> extends infer T ? T extends { entityType: infer U } ? U : never : never): PromotionCategory {
  switch (entityType) {
    case "task":
    case "meeting":
      return "workstream";
    case "email":
    case "note":
    case "document":
      return "fact";
  }
}

function truncatePromotionContent(content: string): string {
  const normalized = content.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "";
  }

  const maxChars = 400;
  return normalized.length <= maxChars ? normalized : `${normalized.slice(0, maxChars - 1).trimEnd()}…`;
}

function inferEntityTypeFromSourceId(sourceId: string): RecallEntityType {
  if (sourceId.startsWith("contact:")) {
    return "contact";
  }
  if (sourceId.startsWith("workstream:")) {
    return "workstream";
  }
  if (sourceId.startsWith("account:")) {
    return "account";
  }
  return "entity";
}

function stripSourcePrefix(sourceId: string): string {
  const [, rawId] = sourceId.split(":");
  return rawId ?? sourceId;
}
