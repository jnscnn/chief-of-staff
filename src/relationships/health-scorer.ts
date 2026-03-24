import type { ContactRecord } from "../store/work-context.js";
import { getDb } from "../store/db.js";
import { getCommitments, getDecisions } from "../store/stakeholder-memory.js";
import { getContacts } from "../store/work-context.js";
import {
  DEPTH_WEIGHTS,
  SIGNAL_WEIGHTS,
  TIER_CONFIG,
  type HealthScore,
  type HealthSignals,
  type InteractionDirection,
  type InteractionSource,
  type InteractionType,
  type Priority,
  type TierConfig,
} from "./types.js";

interface ContactInteractionRow {
  id: number;
  contact_id: number;
  interaction_type: InteractionType;
  source: InteractionSource;
  direction: InteractionDirection | null;
  depth_weight: number;
  metadata_json: string | null;
  occurred_at: string;
  recorded_at: string;
}

interface RelationshipHealthHistoryRow {
  contact_id: number;
  health_score: number;
  snapshot_date: string;
}

export interface ContactInteraction {
  id: number;
  contactId: number;
  interactionType: InteractionType;
  source: InteractionSource;
  direction: InteractionDirection | null;
  depthWeight: number;
  metadata: Record<string, unknown> | null;
  occurredAt: string;
  recordedAt: string;
}

export interface WeeklyRelationshipDelta {
  newContacts: ContactRecord[];
  strengthened: Array<{ contact: ContactRecord; delta: number; from: number; to: number; context: string }>;
  weakened: Array<{ contact: ContactRecord; delta: number; from: number; to: number; context: string }>;
  commitmentChanges: {
    fulfilled: number;
    newOverdue: number;
    created: number;
  };
}

export interface ComputeRelationshipHealthInput {
  daysSinceLastInteraction: number;
  interactionCountLast30Days: number;
  sentCount: number;
  receivedCount: number;
  meetingTypes: Array<"one-on-one" | "group">;
  commitmentsFulfilled: number;
  commitmentsTotal: number;
  sentimentScore: number;
}

export type StalenessLevel = "ok" | "warning" | "stale" | "critical";

const DEFAULT_INTERACTION_WINDOW_DAYS = 90;
const DEFAULT_EMPTY_INTERACTION_SIGNALS: Pick<HealthSignals, "recency" | "frequency" | "depth"> = {
  recency: 0.5,
  frequency: 0.5,
  depth: 0.5,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function startOfToday(): Date {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate());
}

function startOfCurrentWorkWeek(): Date {
  const today = startOfToday();
  const dayOffset = (today.getDay() + 6) % 7;
  const weekStart = new Date(today);
  weekStart.setDate(today.getDate() - dayOffset);
  return weekStart;
}

function toIsoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function daysSince(value: string | Date): number {
  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return 0;
  }

  return Math.max(0, Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000)));
}

function toBoundedUnit(value: number): number {
  return clamp(value, 0, 1);
}

function parseMetadata(json: string | null): Record<string, unknown> | null {
  if (!json) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(json);
    return parsed != null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function mapInteraction(row: ContactInteractionRow): ContactInteraction {
  return {
    id: row.id,
    contactId: row.contact_id,
    interactionType: row.interaction_type,
    source: row.source,
    direction: row.direction,
    depthWeight: row.depth_weight,
    metadata: parseMetadata(row.metadata_json),
    occurredAt: row.occurred_at,
    recordedAt: row.recorded_at,
  };
}

function getAllActiveContacts(): Array<ContactRecord & {
  priority: Priority;
  health_score?: number | null;
  health_updated_at?: string | null;
  cadence_days?: number | null;
  staleness_threshold_days?: number | null;
}> {
  return getContacts({ limit: 1000 }).filter((contact): contact is ContactRecord & {
    priority: Priority;
    health_score?: number | null;
    health_updated_at?: string | null;
    cadence_days?: number | null;
    staleness_threshold_days?: number | null;
  } => contact.priority != null);
}

function getContactById(contactId: number): (ContactRecord & {
  priority: Priority;
  health_score?: number | null;
  health_updated_at?: string | null;
  cadence_days?: number | null;
  staleness_threshold_days?: number | null;
}) | null {
  return getAllActiveContacts().find((contact) => contact.id === contactId) ?? null;
}

function getTierConfig(contact: ContactRecord & {
  priority: Priority;
  cadence_days?: number | null;
  staleness_threshold_days?: number | null;
}): TierConfig {
  const baseConfig = TIER_CONFIG[contact.priority];
  return {
    cadenceDays: contact.cadence_days ?? baseConfig.cadenceDays,
    stalenessThresholdDays: contact.staleness_threshold_days ?? baseConfig.stalenessThresholdDays,
    decayHalfLifeDays: baseConfig.decayHalfLifeDays,
  };
}

function getHistoryTrend(contactId: number, currentScore: number): HealthScore["trend"] {
  const db = getDb();
  const priorDate = new Date(startOfToday().getTime() - (7 * 24 * 60 * 60 * 1000));
  const prior = db.prepare(`
    SELECT health_score
    FROM relationship_health_history
    WHERE contact_id = ? AND snapshot_date = ?
    LIMIT 1
  `).get(contactId, toIsoDate(priorDate)) as { health_score: number } | undefined;

  if (!prior) {
    return "stable";
  }

  const delta = currentScore - prior.health_score;
  if (delta > 5) {
    return "rising";
  }
  if (delta < -5) {
    return "declining";
  }
  return "stable";
}

function getLastMeaningfulInteraction(contactId: number): ContactInteraction | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT id, contact_id, interaction_type, source, direction, depth_weight, metadata_json, occurred_at, recorded_at
    FROM contact_interactions
    WHERE contact_id = ? AND depth_weight >= 1.0
    ORDER BY occurred_at DESC
    LIMIT 1
  `).get(contactId) as ContactInteractionRow | undefined;

  return row ? mapInteraction(row) : null;
}

function getLatestInteractionTimestamp(contactId: number, fallback: string | null): string | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT occurred_at
    FROM contact_interactions
    WHERE contact_id = ?
    ORDER BY occurred_at DESC
    LIMIT 1
  `).get(contactId) as { occurred_at: string } | undefined;

  return row?.occurred_at ?? fallback;
}

export function getInteractions(contactId: number, windowDays = DEFAULT_INTERACTION_WINDOW_DAYS): ContactInteraction[] {
  const db = getDb();
  const cutoff = new Date(Date.now() - (windowDays * 24 * 60 * 60 * 1000)).toISOString();
  const rows = db.prepare(`
    SELECT id, contact_id, interaction_type, source, direction, depth_weight, metadata_json, occurred_at, recorded_at
    FROM contact_interactions
    WHERE contact_id = ? AND occurred_at >= ?
    ORDER BY occurred_at DESC
  `).all(contactId, cutoff) as ContactInteractionRow[];

  return rows.map(mapInteraction);
}

function summarizeWeeklyMovementContext(contactId: number, direction: "strengthened" | "weakened"): string {
  const recentInteractions = getInteractions(contactId, 7);
  const meetings = recentInteractions.filter(
    (interaction) => interaction.interactionType === "meeting_1on1" || interaction.interactionType === "meeting_group",
  ).length;
  const fulfilledCommitments = recentInteractions.filter(
    (interaction) => interaction.interactionType === "commitment_fulfilled",
  ).length;
  const recentInbound = recentInteractions.filter(
    (interaction) =>
      interaction.interactionType === "email_received"
      || (interaction.interactionType === "mention" && interaction.direction !== "outbound"),
  ).length;
  const recentOutbound = recentInteractions.filter(
    (interaction) =>
      interaction.interactionType === "email_sent"
      || (interaction.interactionType === "mention" && interaction.direction !== "inbound"),
  ).length;
  const recentDecisions = recentInteractions.filter(
    (interaction) => interaction.interactionType === "decision_recorded",
  ).length;
  const overdueCommitments = getCommitments({ contact_id: contactId, status: "overdue", limit: 100 })
    .filter((commitment) => daysSince(commitment.updated_at) <= 7)
    .length;

  if (direction === "strengthened") {
    const reasons: string[] = [];
    if (meetings > 0) {
      reasons.push(`${meetings} meeting${meetings === 1 ? "" : "s"}`);
    }
    if (fulfilledCommitments > 0) {
      reasons.push(`${fulfilledCommitments} commitment${fulfilledCommitments === 1 ? "" : "s"} fulfilled`);
    }
    if (recentDecisions > 0) {
      reasons.push(`${recentDecisions} decision${recentDecisions === 1 ? "" : "s"} recorded`);
    }
    if (recentInbound > 0 && recentOutbound > 0) {
      reasons.push("active two-way email");
    } else if (recentInbound > 0) {
      reasons.push("responded to outreach");
    } else if (recentOutbound > 0) {
      reasons.push("outreach sent");
    }
    return reasons.length > 0 ? reasons.join(", ") : "stronger engagement this week";
  }

  if (overdueCommitments > 0) {
    return `${overdueCommitments} newly overdue commitment${overdueCommitments === 1 ? "" : "s"}`;
  }

  const latestInteractionAt = getLatestInteractionTimestamp(contactId, getContactById(contactId)?.last_interaction ?? null);
  const daysSilent = latestInteractionAt ? daysSince(latestInteractionAt) : 7;
  if (daysSilent > 0) {
    return `no contact in ${daysSilent} days`;
  }
  if (recentOutbound > 0 && recentInbound === 0) {
    return "waiting on a response";
  }
  return "lower activity this week";
}

export function computeRelationshipHealth(input: ComputeRelationshipHealthInput): number {
  const recency = Math.exp((-Math.log(2) / 14) * Math.max(0, input.daysSinceLastInteraction));
  const frequency = Math.min(1, Math.max(0, input.interactionCountLast30Days) / 8);
  const totalDirectional = Math.max(0, input.sentCount) + Math.max(0, input.receivedCount);
  const reciprocity = totalDirectional === 0
    ? 0.5
    : 1 - (Math.abs((Math.max(0, input.sentCount) / totalDirectional) - 0.5) * 2);
  const depth = input.meetingTypes.length === 0
    ? 0
    : input.meetingTypes.reduce((sum, meetingType) => sum + (meetingType === "one-on-one" ? 1 : 0.6), 0) / input.meetingTypes.length;
  const commitments = input.commitmentsTotal <= 0
    ? 0.7
    : Math.max(0, input.commitmentsFulfilled) / Math.max(1, input.commitmentsTotal);
  const sentiment = toBoundedUnit(input.sentimentScore);

  return roundToTenth(100 * (
    (toBoundedUnit(recency) * SIGNAL_WEIGHTS.recency) +
    (toBoundedUnit(frequency) * SIGNAL_WEIGHTS.frequency) +
    (toBoundedUnit(reciprocity) * SIGNAL_WEIGHTS.reciprocity) +
    (toBoundedUnit(depth) * SIGNAL_WEIGHTS.depth) +
    (toBoundedUnit(commitments) * SIGNAL_WEIGHTS.commitments) +
    (toBoundedUnit(sentiment) * SIGNAL_WEIGHTS.sentiment)
  ));
}

export function detectStaleness(input: {
  priority: Priority;
  daysSinceLastInteraction: number;
}): StalenessLevel {
  const threshold = TIER_CONFIG[input.priority].stalenessThresholdDays;
  if (input.daysSinceLastInteraction >= threshold * 2) {
    return "critical";
  }
  if (input.daysSinceLastInteraction >= Math.round(threshold * 1.5)) {
    return "stale";
  }
  if (input.daysSinceLastInteraction >= threshold) {
    return "warning";
  }
  return "ok";
}

export function computeHealthDelta(before: number, after: number): number {
  return roundToTenth(after - before);
}

export function logInteraction(params: {
  contactId: number;
  type: InteractionType;
  source: InteractionSource;
  direction?: InteractionDirection;
  occurredAt?: Date;
  metadata?: Record<string, unknown>;
}): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO contact_interactions (
      contact_id,
      interaction_type,
      source,
      direction,
      depth_weight,
      metadata_json,
      occurred_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.contactId,
    params.type,
    params.source,
    params.direction ?? null,
    DEPTH_WEIGHTS[params.type],
    params.metadata ? JSON.stringify(params.metadata) : null,
    (params.occurredAt ?? new Date()).toISOString(),
  );
}

export function computeHealthScore(contactId: number): HealthScore {
  const contact = getContactById(contactId);
  if (!contact) {
    throw new Error(`Contact ${contactId} not found`);
  }

  const tierConfig = getTierConfig(contact);
  const interactions90 = getInteractions(contactId, 90);
  const anyInteractions = interactions90.length > 0;
  const lastMeaningfulInteraction = getLastMeaningfulInteraction(contactId);

  const recency = lastMeaningfulInteraction
    ? Math.exp((-Math.log(2) / tierConfig.decayHalfLifeDays) * daysSince(lastMeaningfulInteraction.occurredAt))
    : DEFAULT_EMPTY_INTERACTION_SIGNALS.recency;

  const frequencyWindowDays = tierConfig.cadenceDays * 3;
  const recentInteractions = getInteractions(contactId, frequencyWindowDays);
  const expectedCount = frequencyWindowDays / tierConfig.cadenceDays;
  const frequency = recentInteractions.length > 0
    ? Math.min(1, recentInteractions.length / Math.max(expectedCount, 1))
    : (anyInteractions ? 0 : DEFAULT_EMPTY_INTERACTION_SIGNALS.frequency);

  const inbound = interactions90.filter((interaction) => interaction.direction === "inbound").length;
  const outbound = interactions90.filter((interaction) => interaction.direction === "outbound").length;
  const totalDirectional = inbound + outbound;
  const reciprocity = totalDirectional === 0
    ? 0.5
    : 1 - (Math.abs((inbound / totalDirectional) - 0.5) * 2);

  const weightedSum = interactions90.reduce((sum, interaction) => sum + interaction.depthWeight, 0);
  const maxPossible = interactions90.length * 3.0;
  const depth = interactions90.length > 0
    ? Math.min(1, weightedSum / Math.max(maxPossible, 1))
    : DEFAULT_EMPTY_INTERACTION_SIGNALS.depth;

  const openCommitments = getCommitments({ contact_id: contactId, status: "open", limit: 500 });
  const overdueCommitments = getCommitments({ contact_id: contactId, status: "overdue", limit: 500 });
  const fulfilledCommitments = getCommitments({ contact_id: contactId, status: "fulfilled", limit: 500 })
    .filter((commitment) => daysSince(commitment.updated_at) <= 90);
  const totalCommitments = openCommitments.length + overdueCommitments.length + fulfilledCommitments.length;
  const commitments = totalCommitments === 0
    ? 0.7
    : clamp((fulfilledCommitments.length - (overdueCommitments.length * 1.5)) / totalCommitments, 0, 1);

  const activeDecisions = getDecisions({ contact_id: contactId, status: "active", limit: 500 })
    .filter((decision) => daysSince(decision.created_at) <= 90);
  const reversedDecisions = getDecisions({ contact_id: contactId, status: "reversed", limit: 500 })
    .filter((decision) => daysSince(decision.created_at) <= 90);
  const totalDecisions = activeDecisions.length + reversedDecisions.length;
  const sentiment = totalDecisions === 0 ? 0.7 : activeDecisions.length / totalDecisions;

  const signals: HealthSignals = {
    recency: clamp(recency, 0, 1),
    frequency: clamp(frequency, 0, 1),
    reciprocity: clamp(reciprocity, 0, 1),
    depth: clamp(depth, 0, 1),
    commitments,
    sentiment: clamp(sentiment, 0, 1),
  };

  const score = roundToTenth(100 * (
    (signals.recency * SIGNAL_WEIGHTS.recency) +
    (signals.frequency * SIGNAL_WEIGHTS.frequency) +
    (signals.reciprocity * SIGNAL_WEIGHTS.reciprocity) +
    (signals.depth * SIGNAL_WEIGHTS.depth) +
    (signals.commitments * SIGNAL_WEIGHTS.commitments) +
    (signals.sentiment * SIGNAL_WEIGHTS.sentiment)
  ));

  const latestInteractionAt = getLatestInteractionTimestamp(contactId, contact.last_interaction);
  const daysSinceLastInteraction = latestInteractionAt ? daysSince(latestInteractionAt) : tierConfig.cadenceDays;
  const isStale = daysSinceLastInteraction > tierConfig.stalenessThresholdDays;
  const staleDays = Math.max(0, daysSinceLastInteraction - tierConfig.stalenessThresholdDays);

  return {
    contactId: contact.id,
    contactName: contact.name,
    score,
    signals,
    trend: getHistoryTrend(contactId, score),
    daysSinceLastInteraction,
    isStale,
    staleDays,
    priority: contact.priority,
    tierConfig,
  };
}

export function computeAllHealthScores(): HealthScore[] {
  return getAllActiveContacts()
    .map((contact) => computeHealthScore(contact.id))
    .sort((left, right) => left.score - right.score);
}

export function runHealthRefreshCycle(): number {
  const db = getDb();
  const scores = computeAllHealthScores();
  const snapshotDate = toIsoDate(startOfToday());
  const now = new Date().toISOString();

  const updateContact = db.prepare(`
    UPDATE contacts
    SET health_score = ?,
        health_updated_at = ?
    WHERE id = ?
  `);
  const upsertHistory = db.prepare(`
    INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(contact_id, snapshot_date) DO UPDATE SET
      health_score = excluded.health_score,
      signals_json = excluded.signals_json
  `);
  const pruneHistory = db.prepare(`
    DELETE FROM relationship_health_history
    WHERE snapshot_date < date('now', '-90 days')
  `);

  db.transaction(() => {
    for (const score of scores) {
      updateContact.run(score.score, now, score.contactId);
      upsertHistory.run(score.contactId, score.score, JSON.stringify(score.signals), snapshotDate);
    }
    pruneHistory.run();
  })();

  return scores.length;
}

export function getWeeklyRelationshipDelta(): WeeklyRelationshipDelta {
  const db = getDb();
  const contacts = getAllActiveContacts();
  const contactMap = new Map(contacts.map((contact) => [contact.id, contact]));
  const today = toIsoDate(startOfToday());
  const sevenDaysAgo = toIsoDate(new Date(startOfToday().getTime() - (7 * 24 * 60 * 60 * 1000)));

  const todayRows = db.prepare(`
    SELECT contact_id, health_score, snapshot_date
    FROM relationship_health_history
    WHERE snapshot_date = ?
  `).all(today) as RelationshipHealthHistoryRow[];
  const previousRows = db.prepare(`
    SELECT contact_id, health_score, snapshot_date
    FROM relationship_health_history
    WHERE snapshot_date = ?
  `).all(sevenDaysAgo) as RelationshipHealthHistoryRow[];
  const previousByContactId = new Map(previousRows.map((row) => [row.contact_id, row]));

  const strengthened: WeeklyRelationshipDelta["strengthened"] = [];
  const weakened: WeeklyRelationshipDelta["weakened"] = [];

  for (const row of todayRows) {
    const contact = contactMap.get(row.contact_id);
    const previous = previousByContactId.get(row.contact_id);
    if (!contact || !previous) {
      continue;
    }

    const delta = roundToTenth(row.health_score - previous.health_score);
    if (delta >= 5) {
      strengthened.push({
        contact,
        delta,
        from: previous.health_score,
        to: row.health_score,
        context: summarizeWeeklyMovementContext(contact.id, "strengthened"),
      });
    } else if (delta <= -5) {
      weakened.push({
        contact,
        delta,
        from: previous.health_score,
        to: row.health_score,
        context: summarizeWeeklyMovementContext(contact.id, "weakened"),
      });
    }
  }

  strengthened.sort((left, right) => right.delta - left.delta);
  weakened.sort((left, right) => left.delta - right.delta);

  const windowStart = startOfCurrentWorkWeek();
  const newContacts = contacts
    .filter((contact) => new Date(contact.created_at).getTime() >= windowStart.getTime())
    .sort((left, right) => right.created_at.localeCompare(left.created_at));

  const created = db.prepare(`
    SELECT COUNT(*) AS count
    FROM commitments
    WHERE created_at >= ?
  `).get(windowStart.toISOString()) as { count: number };
  const fulfilled = db.prepare(`
    SELECT COUNT(*) AS count
    FROM commitments
    WHERE status = 'fulfilled' AND updated_at >= ?
  `).get(windowStart.toISOString()) as { count: number };
  const newOverdue = db.prepare(`
    SELECT COUNT(*) AS count
    FROM commitments
    WHERE status = 'overdue' AND updated_at >= ?
  `).get(windowStart.toISOString()) as { count: number };

  return {
    newContacts,
    strengthened,
    weakened,
    commitmentChanges: {
      fulfilled: fulfilled.count,
      newOverdue: newOverdue.count,
      created: created.count,
    },
  };
}
