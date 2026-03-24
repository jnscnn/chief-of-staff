import { InlineKeyboard } from "grammy";
import { getDb } from "../store/db.js";
import { recordPushEvent } from "../store/work-context.js";
import { computeAllHealthScores, computeHealthScore } from "./health-scorer.js";
import {
  TIER_CONFIG,
  type HealthScore,
  type InteractionType,
  type Priority,
  type StalenessAlert,
} from "./types.js";

interface LatestInteractionRow {
  occurred_at: string;
  interaction_type: InteractionType;
  metadata_json: string | null;
}

interface PushEventRow {
  pushed_at: string;
  channel: string;
}

const STALENESS_RULE_SLUG = "staleness_alert";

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

function getLatestInteraction(contactId: number): LatestInteractionRow | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT occurred_at, interaction_type, metadata_json
    FROM contact_interactions
    WHERE contact_id = ?
    ORDER BY occurred_at DESC
    LIMIT 1
  `).get(contactId) as LatestInteractionRow | undefined;

  return row ?? null;
}

function getLatestInteractionTimestamp(contactId: number): string | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT COALESCE(
      (
        SELECT occurred_at
        FROM contact_interactions
        WHERE contact_id = contacts.id
        ORDER BY occurred_at DESC
        LIMIT 1
      ),
      contacts.last_interaction
    ) AS last_seen
    FROM contacts
    WHERE id = ?
    LIMIT 1
  `).get(contactId) as { last_seen: string | null } | undefined;

  return row?.last_seen ?? null;
}

function getLatestStalenessEvent(contactId: number): PushEventRow | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT pushed_at, channel
    FROM push_events
    WHERE rule_slug = ? AND entity_id = ?
    ORDER BY pushed_at DESC
    LIMIT 1
  `).get(STALENESS_RULE_SLUG, `contact:${contactId}`) as PushEventRow | undefined;

  return row ?? null;
}

function daysSince(timestamp: string | null): number {
  if (!timestamp) {
    return 0;
  }

  const value = new Date(timestamp).getTime();
  if (Number.isNaN(value)) {
    return 0;
  }

  return Math.max(0, Math.floor((Date.now() - value) / (24 * 60 * 60 * 1000)));
}

function isAfter(left: string | null, right: string | null): boolean {
  if (!left || !right) {
    return false;
  }

  return new Date(left).getTime() > new Date(right).getTime();
}

function getStalenessSuppressionHours(channel: string): number {
  switch (channel) {
    case "telegram_stale_action":
      return 7 * 24;
    case "telegram_stale_defer":
    case "telegram_stale_dismiss":
      return 3 * 24;
    default:
      return 24;
  }
}

function isWithinHours(timestamp: string, hours: number): boolean {
  return (Date.now() - new Date(timestamp).getTime()) < (hours * 60 * 60 * 1000);
}

function getSuggestedAction(interactionType: InteractionType | null): string {
  switch (interactionType) {
    case "meeting_1on1":
      return "Follow up on the last 1:1";
    case "meeting_group":
      return "Turn the group thread into a direct check-in";
    case "email_received":
      return "Reply while their note is still warm";
    case "email_sent":
      return "Nudge the thread you already opened";
    case "commitment_made":
      return "Close the loop on the commitment";
    case "commitment_fulfilled":
      return "Share the next step after delivery";
    case "decision_recorded":
      return "Check in on the decision outcome";
    case "mention":
      return "Send a quick touchpoint";
    case "meeting_prep":
      return "Convert prep into a real outreach";
    default:
      return "Send a lightweight reach-out";
  }
}

function formatTrend(trend: HealthScore["trend"]): string {
  switch (trend) {
    case "rising":
      return "↗ rising";
    case "declining":
      return "↘ declining";
    default:
      return "→ stable";
  }
}

function formatTrendArrow(trend: HealthScore["trend"]): string {
  switch (trend) {
    case "rising":
      return "↗";
    case "declining":
      return "↘";
    default:
      return "→";
  }
}

function formatDateLabel(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return timestamp;
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
}

function stringifyContextValue(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }

  return null;
}

function getLastInteractionContext(contactId: number): string {
  const interaction = getLatestInteraction(contactId);
  if (!interaction) {
    return "No recent interaction on record";
  }

  const metadata = parseMetadata(interaction.metadata_json);
  const explicitContext =
    stringifyContextValue(metadata?.subject)
    ?? stringifyContextValue(metadata?.title)
    ?? stringifyContextValue(metadata?.context)
    ?? stringifyContextValue(metadata?.summary)
    ?? stringifyContextValue(metadata?.note);

  if (explicitContext) {
    return `${explicitContext} (${formatDateLabel(interaction.occurred_at)})`;
  }

  const fallbackLabel = (() => {
    switch (interaction.interaction_type) {
      case "meeting_1on1":
        return "1:1 meeting";
      case "meeting_group":
        return "Group meeting";
      case "email_received":
        return "Inbound email";
      case "email_sent":
        return "Outbound email";
      case "commitment_made":
        return "Commitment created";
      case "commitment_fulfilled":
        return "Commitment fulfilled";
      case "decision_recorded":
        return "Decision captured";
      case "mention":
        return "Mention";
      case "meeting_prep":
        return "Meeting prep";
    }
  })();

  return `${fallbackLabel} (${formatDateLabel(interaction.occurred_at)})`;
}

function shouldAlert(score: HealthScore): boolean {
  const latestInteractionAt = getLatestInteractionTimestamp(score.contactId);
  const latestEvent = getLatestStalenessEvent(score.contactId);

  if (!latestEvent) {
    return true;
  }

  if (isAfter(latestInteractionAt, latestEvent.pushed_at)) {
    return true;
  }

  return !isWithinHours(latestEvent.pushed_at, getStalenessSuppressionHours(latestEvent.channel));
}

function toPriorityThreshold(priority: Priority, overrideThreshold?: number): number {
  return overrideThreshold ?? TIER_CONFIG[priority].stalenessThresholdDays;
}

export function detectStaleContacts(): StalenessAlert[] {
  const scores = computeAllHealthScores();

  return scores
    .filter((score) => score.priority != null)
    .filter((score) => score.daysSinceLastInteraction > toPriorityThreshold(score.priority, score.tierConfig.stalenessThresholdDays))
    .filter(shouldAlert)
    .map((score) => {
      const latestInteraction = getLatestInteraction(score.contactId);
      const stalenessThreshold = toPriorityThreshold(score.priority, score.tierConfig.stalenessThresholdDays);

      return {
        contactId: score.contactId,
        contactName: score.contactName,
        priority: score.priority,
        daysSinceLastInteraction: score.daysSinceLastInteraction,
        stalenessThreshold,
        daysOverdue: Math.max(0, score.daysSinceLastInteraction - stalenessThreshold),
        healthScore: score.score,
        suggestedAction: getSuggestedAction(latestInteraction?.interaction_type ?? null),
      };
    })
    .sort((left, right) => right.daysOverdue - left.daysOverdue || left.healthScore - right.healthScore);
}

export function getPeopleRadar(topN = 5): HealthScore[] {
  return computeAllHealthScores()
    .sort((left, right) => {
      if (left.isStale !== right.isStale) {
        return left.isStale ? -1 : 1;
      }
      if (left.isStale && right.isStale && left.staleDays !== right.staleDays) {
        return right.staleDays - left.staleDays;
      }
      if (left.score !== right.score) {
        return left.score - right.score;
      }
      return right.daysSinceLastInteraction - left.daysSinceLastInteraction;
    })
    .slice(0, Math.max(0, topN));
}

export function formatStalenessAlert(alert: StalenessAlert): { text: string; replyMarkup: InlineKeyboard } {
  const score = computeHealthScore(alert.contactId);
  const text = [
    "🔔 Relationship Alert",
    "",
    `${alert.contactName} hasn't been contacted in ${alert.daysSinceLastInteraction} days (threshold: ${alert.stalenessThreshold}d).`,
    `Health: ${Math.round(score.score)}/100 ${formatTrend(score.trend)}`,
    `Last: ${getLastInteractionContext(alert.contactId)}`,
  ].join("\n");

  const replyMarkup = new InlineKeyboard()
    .text("📬 Draft reach-out", `rel:stale:action:${alert.contactId}`)
    .text("⏸ Defer 3d", `rel:stale:defer:${alert.contactId}`)
    .text("✖ Dismiss", `rel:stale:dismiss:${alert.contactId}`);

  return { text, replyMarkup };
}

export function handleStalenessAction(
  action: "action" | "defer" | "dismiss",
  contactId: number,
): void {
  const channel = action === "action"
    ? "telegram_stale_action"
    : action === "defer"
      ? "telegram_stale_defer"
      : "telegram_stale_dismiss";

  recordPushEvent({
    rule_slug: STALENESS_RULE_SLUG,
    entity_id: `contact:${contactId}`,
    pushed_at: new Date().toISOString(),
    channel,
    suppressed: 0,
  });
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function formatPeopleRadarSection(scores: HealthScore[]): string {
  if (scores.length === 0) {
    return "";
  }

  const lines = [
    "## 🫂 People Radar",
    "",
    "| Contact | Health | Days Silent | Trend | Action Needed |",
    "|---------|--------|-------------|-------|--------------|",
  ];

  for (const score of scores) {
    const latestInteraction = getLatestInteraction(score.contactId);
    const action = getSuggestedAction(latestInteraction?.interaction_type ?? null);
    lines.push(
      `| ${escapeMarkdownCell(score.contactName)} | ${Math.round(score.score)}/100 | ${score.daysSinceLastInteraction} days | ${formatTrendArrow(score.trend)} | ${escapeMarkdownCell(action)} |`,
    );
  }

  return lines.join("\n");
}
