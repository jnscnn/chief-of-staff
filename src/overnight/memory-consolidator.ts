import type Database from "better-sqlite3";
import type { SessionReflectionType } from "../store/db.js";
import { getDb } from "../store/db.js";
import {
  buildPromotionForCandidate,
  demoteFromCore,
  getPromotionCandidates,
  promoteToCore,
  type PromotionCategory,
  type RecallEntityType,
} from "../memory/recall-tracker.js";
import type { ConsolidationResult } from "./types.js";

interface PromotionReviewRow {
  id: number;
}

interface PromotionMergeRow {
  id: number;
  category: PromotionCategory;
  content: string;
  recall_count: number;
}

interface ReflectionRow {
  id: number;
  reflection_type: SessionReflectionType;
  content: string;
  confidence: number;
  entity_ids_json: string | null;
  created_at: string;
}

interface ParsedReflection {
  id: number;
  reflectionType: SessionReflectionType;
  content: string;
  normalizedContent: string;
  confidence: number;
  entityIds: string[];
  createdAt: string;
}

interface ReflectionConsolidationStats {
  summarized: number;
  reflectionsConsolidated: number;
}

const DEFAULT_PROMOTION_THRESHOLD = 3;
const DEFAULT_PROMOTION_WINDOW_DAYS = 30;
const RECENCY_PROMOTION_THRESHOLD = 2;
const RECENCY_PROMOTION_WINDOW = "-1 day";
const STALE_PROMOTION_WINDOW = "-60 days";
const STALE_REFLECTION_WINDOW = "-90 days";
const REFLECTION_LOOKBACK_DAYS = 7;
const DUPLICATE_SIMILARITY_THRESHOLD = 0.8;
const REFLECTION_SIMILARITY_THRESHOLD = 0.72;

export async function consolidateMemory(
  _cycleRunId: number,
  signal: AbortSignal,
): Promise<ConsolidationResult> {
  const db = getDb();
  const result: ConsolidationResult = {
    promoted: 0,
    demoted: 0,
    merged: 0,
    summarized: 0,
    reflectionsConsolidated: 0,
  };

  throwIfAborted(signal);
  result.promoted += runPromotionSweep(db, signal);

  throwIfAborted(signal);
  result.demoted += runDemotionSweep(db, signal);

  throwIfAborted(signal);
  result.merged += mergeDuplicatePromotions(db, signal);

  throwIfAborted(signal);
  const reflectionStats = consolidateRecentReflections(db, signal);
  result.summarized += reflectionStats.summarized;
  result.reflectionsConsolidated += reflectionStats.reflectionsConsolidated;

  throwIfAborted(signal);
  result.reflectionsConsolidated += archiveStaleReflections(db, signal);

  return result;
}

function runPromotionSweep(db: Database.Database, signal: AbortSignal): number {
  const candidates = new Map<string, { entityType: RecallEntityType; entityId: string }>();

  for (const candidate of getPromotionCandidates(DEFAULT_PROMOTION_THRESHOLD, DEFAULT_PROMOTION_WINDOW_DAYS)) {
    candidates.set(
      buildCandidateKey(candidate.entityType as RecallEntityType, candidate.entityId),
      { entityType: candidate.entityType as RecallEntityType, entityId: candidate.entityId },
    );
  }

  const recencyRows = db.prepare(`
    SELECT
      erl.entity_type,
      erl.entity_id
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
  `).all(RECENCY_PROMOTION_WINDOW, RECENCY_PROMOTION_THRESHOLD) as Array<{
    entity_type: RecallEntityType;
    entity_id: string;
  }>;

  for (const row of recencyRows) {
    candidates.set(buildCandidateKey(row.entity_type, row.entity_id), {
      entityType: row.entity_type,
      entityId: row.entity_id,
    });
  }

  let promoted = 0;
  for (const candidate of candidates.values()) {
    throwIfAborted(signal);
    const promotion = buildPromotionForCandidate(candidate.entityType, candidate.entityId);
    if (!promotion) {
      continue;
    }
    promoteToCore(promotion.sourceType, promotion.sourceId, promotion.content, promotion.category);
    promoted += 1;
  }

  return promoted;
}

function runDemotionSweep(db: Database.Database, signal: AbortSignal): number {
  db.prepare(`
    UPDATE memory_promotions
    SET last_reviewed_at = CURRENT_TIMESTAMP
    WHERE demoted_at IS NULL
  `).run();

  const staleRows = db.prepare(`
    SELECT id
    FROM memory_promotions
    WHERE demoted_at IS NULL
      AND last_used_at < datetime('now', ?)
    ORDER BY last_used_at ASC, id ASC
  `).all(STALE_PROMOTION_WINDOW) as PromotionReviewRow[];

  let demoted = 0;
  for (const row of staleRows) {
    throwIfAborted(signal);
    demoteFromCore(row.id);
    demoted += 1;
  }

  return demoted;
}

function mergeDuplicatePromotions(db: Database.Database, signal: AbortSignal): number {
  const rows = db.prepare(`
    SELECT id, category, content, recall_count
    FROM memory_promotions
    WHERE demoted_at IS NULL
    ORDER BY category ASC, recall_count DESC, id ASC
  `).all() as PromotionMergeRow[];

  const grouped = new Map<PromotionCategory, PromotionMergeRow[]>();
  for (const row of rows) {
    const existing = grouped.get(row.category) ?? [];
    existing.push(row);
    grouped.set(row.category, existing);
  }

  const demotedIds = new Set<number>();
  let merged = 0;

  for (const promotions of grouped.values()) {
    for (let index = 0; index < promotions.length; index += 1) {
      const left = promotions[index];
      if (!left || demotedIds.has(left.id)) {
        continue;
      }

      for (let candidateIndex = index + 1; candidateIndex < promotions.length; candidateIndex += 1) {
        const right = promotions[candidateIndex];
        if (!right || demotedIds.has(right.id)) {
          continue;
        }

        throwIfAborted(signal);
        if (normalizedSimilarity(left.content, right.content) < DUPLICATE_SIMILARITY_THRESHOLD) {
          continue;
        }

        const [keeper, duplicate] = chooseKeeper(left, right);
        if (demotedIds.has(duplicate.id)) {
          continue;
        }

        demoteFromCore(duplicate.id);
        demotedIds.add(duplicate.id);
        merged += 1;

        if (keeper.id === right.id) {
          promotions[index] = keeper;
        }
      }
    }
  }

  return merged;
}

function chooseKeeper(
  left: PromotionMergeRow,
  right: PromotionMergeRow,
): [PromotionMergeRow, PromotionMergeRow] {
  if (right.recall_count > left.recall_count) {
    return [right, left];
  }
  if (left.recall_count > right.recall_count) {
    return [left, right];
  }
  return left.id <= right.id ? [left, right] : [right, left];
}

function consolidateRecentReflections(
  db: Database.Database,
  signal: AbortSignal,
): ReflectionConsolidationStats {
  const rows = db.prepare(`
    SELECT id, reflection_type, content, confidence, entity_ids_json, created_at
    FROM session_reflections
    WHERE consolidated = 0
      AND created_at > datetime('now', ?)
    ORDER BY created_at DESC, id DESC
  `).all(`-${REFLECTION_LOOKBACK_DAYS} days`) as ReflectionRow[];

  if (rows.length < 3) {
    return { summarized: 0, reflectionsConsolidated: 0 };
  }

  const reflections = rows.map(parseReflectionRow);
  const groups = buildReflectionGroups(reflections, signal).filter((group) => group.length >= 3);
  let summarized = 0;
  let reflectionsConsolidated = 0;

  for (const group of groups) {
    throwIfAborted(signal);
    const bestReflection = selectBestReflection(group);
    const category = mapReflectionTypeToCategory(bestReflection.reflectionType);
    promoteToCore("reflection", String(bestReflection.id), bestReflection.content, category);

    const promotionRow = db.prepare(`
      SELECT id
      FROM memory_promotions
      WHERE source_type = 'reflection'
        AND source_id = ?
        AND demoted_at IS NULL
    `).get(String(bestReflection.id)) as { id: number } | undefined;

    if (!promotionRow) {
      continue;
    }

    const reflectionIds = group.map((reflection) => reflection.id);
    db.prepare(`
      UPDATE session_reflections
      SET consolidated = 1,
          consolidated_into_id = ?
      WHERE id IN (${buildPlaceholders(reflectionIds.length)})
    `).run(promotionRow.id, ...reflectionIds);

    summarized += 1;
    reflectionsConsolidated += reflectionIds.length;
  }

  return { summarized, reflectionsConsolidated };
}

function buildReflectionGroups(
  reflections: ParsedReflection[],
  signal: AbortSignal,
): ParsedReflection[][] {
  const parent = reflections.map((_, index) => index);

  const find = (index: number): number => {
    let current = index;
    while (parent[current] !== current) {
      const next = parent[current];
      if (next === undefined) {
        break;
      }
      const nextParent = parent[next];
      if (nextParent !== undefined) {
        parent[current] = nextParent;
      }
      current = next;
    }
    return current;
  };

  const union = (left: number, right: number): void => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) {
      parent[rightRoot] = leftRoot;
    }
  };

  for (let leftIndex = 0; leftIndex < reflections.length; leftIndex += 1) {
    const left = reflections[leftIndex];
    if (!left) {
      continue;
    }

    for (let rightIndex = leftIndex + 1; rightIndex < reflections.length; rightIndex += 1) {
      const right = reflections[rightIndex];
      if (!right) {
        continue;
      }

      throwIfAborted(signal);
      if (areReflectionsCompatible(left, right)) {
        union(leftIndex, rightIndex);
      }
    }
  }

  const grouped = new Map<number, ParsedReflection[]>();
  reflections.forEach((reflection, index) => {
    const root = find(index);
    const existing = grouped.get(root) ?? [];
    existing.push(reflection);
    grouped.set(root, existing);
  });

  return [...grouped.values()];
}

function areReflectionsCompatible(left: ParsedReflection, right: ParsedReflection): boolean {
  if (left.reflectionType !== right.reflectionType) {
    return false;
  }

  const sharedEntities = countSharedEntityIds(left.entityIds, right.entityIds);
  if (sharedEntities === 0) {
    return false;
  }

  return normalizedSimilarity(left.normalizedContent, right.normalizedContent) >= REFLECTION_SIMILARITY_THRESHOLD;
}

function selectBestReflection(reflections: ParsedReflection[]): ParsedReflection {
  return [...reflections].sort((left, right) => {
    if (right.confidence !== left.confidence) {
      return right.confidence - left.confidence;
    }
    return right.createdAt.localeCompare(left.createdAt);
  })[0]!;
}

function archiveStaleReflections(db: Database.Database, signal: AbortSignal): number {
  throwIfAborted(signal);
  const result = db.prepare(`
    UPDATE session_reflections
    SET consolidated = 1,
        consolidated_into_id = NULL
    WHERE consolidated = 0
      AND created_at < datetime('now', ?)
  `).run(STALE_REFLECTION_WINDOW);

  return result.changes;
}

function parseReflectionRow(row: ReflectionRow): ParsedReflection {
  const entityIds = row.entity_ids_json ? JSON.parse(row.entity_ids_json) as unknown : [];

  return {
    id: row.id,
    reflectionType: row.reflection_type,
    content: row.content,
    normalizedContent: normalizeText(row.content),
    confidence: row.confidence,
    entityIds: Array.isArray(entityIds)
      ? [...new Set(entityIds.filter((value): value is string => typeof value === "string" && value.trim().length > 0).map((value) => value.trim()))]
      : [],
    createdAt: row.created_at,
  };
}

function mapReflectionTypeToCategory(reflectionType: SessionReflectionType): PromotionCategory {
  switch (reflectionType) {
    case "preference":
      return "preference";
    case "judgment":
      return "judgment";
    case "learning":
    case "pattern":
      return "fact";
  }
}

function buildCandidateKey(entityType: RecallEntityType, entityId: string): string {
  return `${entityType}:${entityId}`;
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").toLowerCase().trim();
}

function normalizedSimilarity(left: string, right: string): number {
  const normalizedLeft = normalizeText(left);
  const normalizedRight = normalizeText(right);

  if (!normalizedLeft || !normalizedRight) {
    return 0;
  }

  if (normalizedLeft === normalizedRight) {
    return 1;
  }

  const maxLength = Math.max(normalizedLeft.length, normalizedRight.length);
  if (maxLength === 0) {
    return 1;
  }

  return 1 - (levenshteinDistance(normalizedLeft, normalizedRight) / maxLength);
}

function levenshteinDistance(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  const current = new Array<number>(right.length + 1).fill(0);

  for (let leftIndex = 0; leftIndex < left.length; leftIndex += 1) {
    current[0] = leftIndex + 1;
    for (let rightIndex = 0; rightIndex < right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex] === right[rightIndex] ? 0 : 1;
      current[rightIndex + 1] = Math.min(
        current[rightIndex] + 1,
        previous[rightIndex + 1] + 1,
        previous[rightIndex] + substitutionCost,
      );
    }
    for (let index = 0; index < previous.length; index += 1) {
      previous[index] = current[index] ?? 0;
    }
  }

  return previous[right.length] ?? right.length;
}

function countSharedEntityIds(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) {
    return 0;
  }

  const rightSet = new Set(right);
  return left.reduce((count, entityId) => count + (rightSet.has(entityId) ? 1 : 0), 0);
}

function buildPlaceholders(length: number): string {
  return Array.from({ length }, () => "?").join(", ");
}

function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) {
    return;
  }

  const reason = signal.reason;
  if (reason instanceof Error) {
    throw reason;
  }

  const error = new Error(typeof reason === "string" ? reason : "Operation aborted.");
  error.name = "AbortError";
  throw error;
}
