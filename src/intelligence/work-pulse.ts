import type { CalendarEvent } from "../graph/calendar.js";
import { getCachedCalendarEvents } from "../graph/calendar.js";
import { getCachedMailMessages } from "../graph/mail.js";
import { computeAllHealthScores } from "../relationships/health-scorer.js";
import type { Priority } from "../relationships/types.js";
import { getDb, setState } from "../store/db.js";
import { computeAllWorkstreamHealth, listHealthSnapshots, upsertHealthSnapshot, type HealthSnapshotRecord } from "./workstream-health.js";

export const WORK_PULSE_WEIGHTS = {
  commitments: 0.25,
  relationships: 0.20,
  workstreams: 0.20,
  calendar: 0.15,
  inbox: 0.10,
  momentum: 0.10,
} as const;

export interface WorkPulseDimensions {
  commitments: number;
  relationships: number;
  workstreams: number;
  calendar: number;
  inbox: number;
  momentum: number;
}

export interface WorkPulseResult {
  score: number;
  dimensions: WorkPulseDimensions;
  trend: "improving" | "stable" | "declining";
  explanation: string;
  snapshotDate: string;
}

interface SnapshotLike {
  score: number;
  signals_json: string;
  snapshot_date: string;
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

function parseSignals(json: string): Record<string, number> {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return Object.entries(parsed as Record<string, unknown>).reduce<Record<string, number>>((acc, [key, value]) => {
      if (typeof value === "number" && Number.isFinite(value)) {
        acc[key] = value;
      }
      return acc;
    }, {});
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

function startOfCurrentWeek(now = new Date()): Date {
  const dayOffset = (now.getDay() + 6) % 7;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - dayOffset);
  return start;
}

function endOfCurrentWeek(now = new Date()): Date {
  const end = startOfCurrentWeek(now);
  end.setDate(end.getDate() + 7);
  return end;
}

function getCommitmentsDimension(): number {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      SUM(CASE WHEN status IN ('open', 'overdue') THEN 1 ELSE 0 END) AS active_total,
      SUM(CASE WHEN status = 'open' AND (deadline IS NULL OR datetime(deadline) >= datetime('now')) THEN 1 ELSE 0 END) AS open_on_track,
      SUM(CASE WHEN status = 'fulfilled' AND datetime(updated_at) >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS fulfilled_recent
    FROM commitments
    WHERE status IN ('open', 'overdue', 'fulfilled')
  `).get() as {
    active_total: number | null;
    open_on_track: number | null;
    fulfilled_recent: number | null;
  };

  const total = (row.active_total ?? 0) + (row.fulfilled_recent ?? 0);
  const onTrack = (row.open_on_track ?? 0) + (row.fulfilled_recent ?? 0);
  return clamp((onTrack / Math.max(total, 1)) * 100, 0, 100);
}

function getRelationshipsDimension(): number {
  const healthScores = computeAllHealthScores()
    .filter((score) => score.priority === "critical" || score.priority === "high" || score.priority === "normal");

  if (healthScores.length === 0) {
    return 0;
  }

  let weightedTotal = 0;
  let totalWeight = 0;
  for (const score of healthScores) {
    const weight = getPriorityWeight(score.priority);
    weightedTotal += score.score * weight;
    totalWeight += weight;
  }

  return totalWeight > 0 ? clamp(weightedTotal / totalWeight, 0, 100) : 0;
}

function getWorkstreamsDimension(snapshotDate: string): number {
  const db = getDb();
  const row = db.prepare(`
    SELECT AVG(score) AS avg_score
    FROM health_snapshots
    WHERE entity_type = 'workstream'
      AND snapshot_date = ?
  `).get(snapshotDate) as { avg_score: number | null };

  if (typeof row.avg_score === "number" && Number.isFinite(row.avg_score)) {
    return clamp(row.avg_score, 0, 100);
  }

  const liveScores = computeAllWorkstreamHealth();
  if (liveScores.length === 0) {
    return 0;
  }

  const total = liveScores.reduce((sum, score) => sum + score.score, 0);
  return clamp(total / liveScores.length, 0, 100);
}

function getMeetingHoursThisWeek(events: CalendarEvent[] | null, now = new Date()): number {
  if (!events || events.length === 0) {
    return 0;
  }

  const weekStart = startOfCurrentWeek(now).getTime();
  const weekEnd = endOfCurrentWeek(now).getTime();

  return events.reduce((sum, event) => {
    const start = new Date(event.start).getTime();
    const end = new Date(event.end).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start || start < weekStart || start >= weekEnd) {
      return sum;
    }
    return sum + ((end - start) / (60 * 60 * 1000));
  }, 0);
}

function mergeTodaysMeetingRanges(events: CalendarEvent[] | null, now = new Date()): Array<{ start: number; end: number }> {
  if (!events || events.length === 0) {
    return [];
  }

  const dayStart = startOfToday().getTime();
  const dayEnd = dayStart + (24 * 60 * 60 * 1000);
  const ranges = events
    .map((event) => ({
      start: new Date(event.start).getTime(),
      end: new Date(event.end).getTime(),
    }))
    .filter((range) =>
      Number.isFinite(range.start)
      && Number.isFinite(range.end)
      && range.end > range.start
      && range.start >= dayStart
      && range.start < dayEnd
    )
    .sort((left, right) => left.start - right.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (!last || range.start > last.end) {
      merged.push({ ...range });
      continue;
    }
    last.end = Math.max(last.end, range.end);
  }

  return merged;
}

function getDeepWorkBlockCount(events: CalendarEvent[] | null, now = new Date()): number {
  const merged = mergeTodaysMeetingRanges(events, now);
  const workDayStart = new Date(now);
  workDayStart.setHours(8, 0, 0, 0);
  const workDayEnd = new Date(now);
  workDayEnd.setHours(18, 0, 0, 0);

  let previousEnd = workDayStart.getTime();
  let deepWorkBlocks = 0;
  for (const range of merged) {
    if (range.start - previousEnd >= 90 * 60 * 1000) {
      deepWorkBlocks += 1;
    }
    previousEnd = Math.max(previousEnd, range.end);
  }

  if (workDayEnd.getTime() - previousEnd >= 90 * 60 * 1000) {
    deepWorkBlocks += 1;
  }

  return deepWorkBlocks;
}

function getCalendarDimension(): number {
  const events = getCachedCalendarEvents();
  if (!events) {
    return 70;
  }

  const meetingHoursThisWeek = getMeetingHoursThisWeek(events);
  const deepWorkBlocks = getDeepWorkBlockCount(events);
  const baseScore = clamp(100 - ((meetingHoursThisWeek / 40) * 100), 0, 100);
  return clamp(baseScore + (deepWorkBlocks >= 2 ? 10 : 0), 0, 100);
}

function getInboxDimension(): number {
  const messages = getCachedMailMessages();
  if (!messages) {
    return 70;
  }

  const unreadCount = messages.filter((message) => !message.isRead).length;
  return clamp(100 - (unreadCount * 2), 0, 100);
}

function getMomentumDimension(): number {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      COUNT(*) AS planned_count,
      SUM(CASE WHEN status = 'applied' THEN 1 ELSE 0 END) AS completed_count
    FROM automation_proposals
    WHERE kind = 'todoist'
      AND created_at >= datetime('now', '-7 days')
  `).get() as {
    planned_count: number;
    completed_count: number | null;
  };

  return clamp(((row.completed_count ?? 0) / Math.max(row.planned_count, 1)) * 100, 0, 100);
}

function buildPulseTrendExplanation(snapshots: SnapshotLike[]): string {
  if (snapshots.length < 4) {
    return "";
  }

  const ordered = [...snapshots].sort((left, right) => left.snapshot_date.localeCompare(right.snapshot_date));
  let streak = 0;
  for (let index = ordered.length - 1; index > 0; index -= 1) {
    if (ordered[index].score < ordered[index - 1].score) {
      streak += 1;
      continue;
    }
    break;
  }

  if (streak < 3) {
    return "";
  }

  const startIndex = ordered.length - (streak + 1);
  const first = ordered[startIndex];
  const last = ordered[ordered.length - 1];
  if ((first.score - last.score) < 5) {
    return "";
  }

  const firstSignals = parseSignals(first.signals_json);
  const lastSignals = parseSignals(last.signals_json);
  let biggestDrop: { name: string; oldValue: number; newValue: number; delta: number } | null = null;
  for (const [name, oldValue] of Object.entries(firstSignals)) {
    const newValue = lastSignals[name];
    if (typeof newValue !== "number") {
      continue;
    }
    const delta = oldValue - newValue;
    if (delta <= 0) {
      continue;
    }
    if (!biggestDrop || delta > biggestDrop.delta) {
      biggestDrop = { name, oldValue, newValue, delta };
    }
  }

  if (!biggestDrop) {
    return `Your pulse has declined for ${streak} days because overall work health is softening.`;
  }

  return `Your pulse has declined for ${streak} days because ${biggestDrop.name} dropped from ${roundScore(biggestDrop.oldValue)} to ${roundScore(biggestDrop.newValue)}.`;
}

function buildCurrentTrend(
  dimensions: WorkPulseDimensions,
  score: number,
  snapshotDate: string,
): Pick<WorkPulseResult, "trend" | "explanation"> {
  const historical = listHealthSnapshots("work_pulse", "global", 7);
  const withoutToday = historical.filter((snapshot) => snapshot.snapshot_date !== snapshotDate);
  const priorScore = withoutToday.length > 0 ? withoutToday[withoutToday.length - 1].score : score;
  const delta = score - priorScore;
  const trend = delta >= 3 ? "improving" : delta <= -3 ? "declining" : "stable";
  const explanation = buildPulseTrendExplanation([
    ...withoutToday,
    {
      score,
      signals_json: JSON.stringify(dimensions),
      snapshot_date: snapshotDate,
    },
  ]);
  return {
    trend,
    explanation,
  };
}

export function computeWorkPulse(): WorkPulseResult {
  const snapshotDate = toIsoDate(startOfToday());
  const dimensions: WorkPulseDimensions = {
    commitments: roundScore(getCommitmentsDimension()),
    relationships: roundScore(getRelationshipsDimension()),
    workstreams: roundScore(getWorkstreamsDimension(snapshotDate)),
    calendar: roundScore(getCalendarDimension()),
    inbox: roundScore(getInboxDimension()),
    momentum: roundScore(getMomentumDimension()),
  };

  const weightedScore =
    (dimensions.commitments * WORK_PULSE_WEIGHTS.commitments) +
    (dimensions.relationships * WORK_PULSE_WEIGHTS.relationships) +
    (dimensions.workstreams * WORK_PULSE_WEIGHTS.workstreams) +
    (dimensions.calendar * WORK_PULSE_WEIGHTS.calendar) +
    (dimensions.inbox * WORK_PULSE_WEIGHTS.inbox) +
    (dimensions.momentum * WORK_PULSE_WEIGHTS.momentum);

  const score = clamp(roundScore(weightedScore), 0, 100);
  const trend = buildCurrentTrend(dimensions, score, snapshotDate);
  return {
    score,
    dimensions,
    trend: trend.trend,
    explanation: trend.explanation,
    snapshotDate,
  };
}

export function refreshWorkPulse(): WorkPulseResult {
  const result = computeWorkPulse();
  upsertHealthSnapshot(
    "work_pulse",
    "global",
    result.score,
    Object.fromEntries(Object.entries(result.dimensions)),
    result.snapshotDate,
  );
  const cached: WorkPulseResult = {
    ...result,
    explanation: explainPulseTrend(7),
  };
  setState("work_pulse", JSON.stringify(cached));
  return cached;
}

export function explainPulseTrend(days = 7): string {
  const snapshots: HealthSnapshotRecord[] = listHealthSnapshots("work_pulse", "global", Math.max(4, days));
  return buildPulseTrendExplanation(snapshots);
}
