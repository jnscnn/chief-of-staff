import { computeHealthScore } from "../relationships/health-scorer.js";
import type { Priority } from "../relationships/types.js";
import { getDb } from "../store/db.js";
import { getContacts, getWorkstreams, type ContactRecord, type WorkstreamRecord } from "../store/work-context.js";

export const WORKSTREAM_HEALTH_WEIGHTS = {
  cadence: 0.20,
  openItems: 0.25,
  lastTouch: 0.15,
  stakeholder: 0.25,
  commitments: 0.15,
} as const;

export type HealthSnapshotEntityType = "workstream" | "work_pulse";
export type WorkstreamHealthTrend = "improving" | "stable" | "declining";

export interface WorkstreamHealthSignals {
  cadence: number;
  openItems: number;
  lastTouch: number;
  stakeholder: number;
  commitments: number;
}

export interface HealthSnapshotRecord {
  id: number;
  entity_type: HealthSnapshotEntityType;
  entity_id: string;
  score: number;
  signals_json: string;
  snapshot_date: string;
  created_at: string;
}

export interface WorkstreamHealthResult {
  workstreamId: number;
  workstreamName: string;
  score: number;
  mappedScore: number;
  signals: WorkstreamHealthSignals;
  trend: WorkstreamHealthTrend;
  deltaFromLastWeek: number | null;
  snapshotDate: string;
}

interface ContactHealthRow extends ContactRecord {
  health_score?: number | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundScore(value: number): number {
  return Math.round(value);
}

function startOfToday(): Date {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate());
}

function toIsoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function daysSince(value: string | null | undefined): number {
  if (!value) {
    return 365;
  }

  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return 365;
  }

  return Math.max(0, Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000)));
}

function parseMetadata(json: string | null): Record<string, unknown> {
  if (!json) {
    return {};
  }

  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed != null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function getPriorityWeight(priority: Priority | string | null | undefined): number {
  switch (priority) {
    case "critical":
      return 1.5;
    case "high":
      return 1.2;
    case "normal":
      return 1.0;
    case "low":
      return 0.7;
    default:
      return 1.0;
  }
}

function loadWorkstream(workstreamId: number): WorkstreamRecord {
  const workstream = getWorkstreams({ limit: 1000 }).find((item) => item.id === workstreamId);
  if (!workstream) {
    throw new Error(`Workstream ${workstreamId} not found`);
  }

  return workstream;
}

function getStakeholderContacts(workstream: WorkstreamRecord): ContactHealthRow[] {
  if (workstream.account_id == null) {
    return [];
  }

  return getContacts({ account_id: workstream.account_id, limit: 1000 }) as ContactHealthRow[];
}

function resolveContactHealth(contact: ContactHealthRow): number {
  if (typeof contact.health_score === "number") {
    return clamp(contact.health_score, 0, 100);
  }

  try {
    return clamp(computeHealthScore(contact.id).score, 0, 100);
  } catch {
    return 50;
  }
}

function getExpectedCadence(workstream: WorkstreamRecord): number {
  const metadata = parseMetadata(workstream.metadata_json);
  const raw = metadata.expected_meetings_per_month;
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 4;
}

function computeCadenceSignal(workstream: WorkstreamRecord): number {
  if (workstream.account_id == null) {
    return 0;
  }

  const db = getDb();
  const row = db.prepare(`
    SELECT COUNT(*) AS count
    FROM contact_interactions ci
    JOIN contacts c
      ON c.id = ci.contact_id
    WHERE c.account_id = ?
      AND ci.interaction_type IN ('meeting_1on1', 'meeting_group')
      AND ci.occurred_at >= datetime('now', '-30 days')
  `).get(workstream.account_id) as { count: number };

  const expectedCadence = getExpectedCadence(workstream);
  return clamp((row.count / Math.max(expectedCadence, 1)) * 100, 0, 100);
}

function computeOpenItemsSignal(workstream: WorkstreamRecord): number {
  if (workstream.account_id == null) {
    return 100;
  }

  const db = getDb();
  const row = db.prepare(`
    SELECT
      SUM(CASE WHEN status IN ('open', 'overdue') THEN 1 ELSE 0 END) AS total_open,
      SUM(CASE WHEN status = 'overdue' THEN 1 ELSE 0 END) AS overdue_count
    FROM commitments
    WHERE account_id = ?
  `).get(workstream.account_id) as {
    total_open: number | null;
    overdue_count: number | null;
  };

  const totalOpen = row.total_open ?? 0;
  const overdueCount = row.overdue_count ?? 0;
  return clamp(100 - ((overdueCount / Math.max(totalOpen, 1)) * 100), 0, 100);
}

function computeLastTouchSignal(workstream: WorkstreamRecord): number {
  if (workstream.account_id == null) {
    return 0;
  }

  const db = getDb();
  const row = db.prepare(`
    SELECT MAX(ci.occurred_at) AS last_touch
    FROM contact_interactions ci
    JOIN contacts c
      ON c.id = ci.contact_id
    WHERE c.account_id = ?
  `).get(workstream.account_id) as { last_touch: string | null };

  const score = 100 * Math.exp(-daysSince(row.last_touch) / 14);
  return clamp(score, 0, 100);
}

function computeStakeholderSignal(workstream: WorkstreamRecord): number {
  const contacts = getStakeholderContacts(workstream);
  if (contacts.length === 0) {
    return 0;
  }

  let weightedTotal = 0;
  let totalWeight = 0;
  for (const contact of contacts) {
    const weight = getPriorityWeight(contact.priority);
    weightedTotal += resolveContactHealth(contact) * weight;
    totalWeight += weight;
  }

  return totalWeight > 0 ? clamp(weightedTotal / totalWeight, 0, 100) : 0;
}

function computeCommitmentsSignal(workstream: WorkstreamRecord): number {
  if (workstream.account_id == null) {
    return 0;
  }

  const db = getDb();
  const row = db.prepare(`
    SELECT
      COUNT(*) AS total_count,
      SUM(CASE WHEN status = 'fulfilled' THEN 1 ELSE 0 END) AS fulfilled_count
    FROM commitments
    WHERE account_id = ?
      AND created_at >= datetime('now', '-90 days')
  `).get(workstream.account_id) as {
    total_count: number;
    fulfilled_count: number | null;
  };

  return clamp(((row.fulfilled_count ?? 0) / Math.max(row.total_count, 1)) * 100, 0, 100);
}

function getTrendForWorkstream(workstreamId: number, currentScore: number): {
  trend: WorkstreamHealthTrend;
  deltaFromLastWeek: number | null;
} {
  const db = getDb();
  const row = db.prepare(`
    SELECT score
    FROM health_snapshots
    WHERE entity_type = 'workstream'
      AND entity_id = ?
      AND snapshot_date <= date('now', '-7 days')
    ORDER BY snapshot_date DESC
    LIMIT 1
  `).get(String(workstreamId)) as { score: number } | undefined;

  if (!row) {
    return {
      trend: "stable",
      deltaFromLastWeek: null,
    };
  }

  const delta = roundScore(currentScore - row.score);
  if (delta >= 5) {
    return { trend: "improving", deltaFromLastWeek: delta };
  }
  if (delta <= -5) {
    return { trend: "declining", deltaFromLastWeek: delta };
  }
  return { trend: "stable", deltaFromLastWeek: delta };
}

export function upsertHealthSnapshot(
  entityType: HealthSnapshotEntityType,
  entityId: string,
  score: number,
  signals: Record<string, number>,
  snapshotDate = toIsoDate(startOfToday()),
): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO health_snapshots (entity_type, entity_id, score, signals_json, snapshot_date)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(entity_type, entity_id, snapshot_date) DO UPDATE SET
      score = excluded.score,
      signals_json = excluded.signals_json
  `).run(
    entityType,
    entityId,
    clamp(score, 0, 100),
    JSON.stringify(signals),
    snapshotDate,
  );
}

export function listHealthSnapshots(
  entityType: HealthSnapshotEntityType,
  entityId: string,
  days = 30,
): HealthSnapshotRecord[] {
  const db = getDb();
  return db.prepare(`
    SELECT id, entity_type, entity_id, score, signals_json, snapshot_date, created_at
    FROM health_snapshots
    WHERE entity_type = ?
      AND entity_id = ?
      AND snapshot_date >= date('now', ?)
    ORDER BY snapshot_date ASC
  `).all(entityType, entityId, `-${Math.max(1, Math.floor(days))} days`) as HealthSnapshotRecord[];
}

export function computeWorkstreamHealth(workstreamId: number): WorkstreamHealthResult {
  const workstream = loadWorkstream(workstreamId);
  const signals: WorkstreamHealthSignals = {
    cadence: roundScore(computeCadenceSignal(workstream)),
    openItems: roundScore(computeOpenItemsSignal(workstream)),
    lastTouch: roundScore(computeLastTouchSignal(workstream)),
    stakeholder: roundScore(computeStakeholderSignal(workstream)),
    commitments: roundScore(computeCommitmentsSignal(workstream)),
  };

  const weightedScore =
    (signals.cadence * WORKSTREAM_HEALTH_WEIGHTS.cadence) +
    (signals.openItems * WORKSTREAM_HEALTH_WEIGHTS.openItems) +
    (signals.lastTouch * WORKSTREAM_HEALTH_WEIGHTS.lastTouch) +
    (signals.stakeholder * WORKSTREAM_HEALTH_WEIGHTS.stakeholder) +
    (signals.commitments * WORKSTREAM_HEALTH_WEIGHTS.commitments);

  const score = clamp(roundScore(weightedScore), 0, 100);
  const mappedScore = Math.max(1, Math.round(score / 10));
  const trend = getTrendForWorkstream(workstream.id, score);

  return {
    workstreamId: workstream.id,
    workstreamName: workstream.name,
    score,
    mappedScore,
    signals,
    trend: trend.trend,
    deltaFromLastWeek: trend.deltaFromLastWeek,
    snapshotDate: toIsoDate(startOfToday()),
  };
}

export function computeAllWorkstreamHealth(): WorkstreamHealthResult[] {
  return getWorkstreams({ status: "active", limit: 1000 })
    .map((workstream) => computeWorkstreamHealth(workstream.id))
    .sort((left, right) => left.score - right.score);
}

export function refreshWorkstreamHealthSnapshots(): WorkstreamHealthResult[] {
  const db = getDb();
  const snapshotDate = toIsoDate(startOfToday());
  const scores = computeAllWorkstreamHealth();
  const updateWorkstream = db.prepare(`
    UPDATE workstreams
    SET health_score = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `);

  db.transaction((results: WorkstreamHealthResult[]) => {
    for (const result of results) {
      upsertHealthSnapshot(
        "workstream",
        String(result.workstreamId),
        result.score,
        Object.fromEntries(Object.entries(result.signals)),
        snapshotDate,
      );
      updateWorkstream.run(result.mappedScore, result.workstreamId);
    }
  })(scores);

  return scores;
}
