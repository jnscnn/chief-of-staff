import { InlineKeyboard } from "grammy";
import { getDb } from "../store/db.js";
import {
  fulfillCommitment,
  getCommitments,
  type CommitmentRecord,
} from "../store/stakeholder-memory.js";
import { getContacts, recordPushEvent } from "../store/work-context.js";
import type { CommitmentNudge } from "./types.js";

interface PushEventRow {
  pushed_at: string;
  channel: string;
}

export interface CommitmentWithContact extends CommitmentRecord {
  contact_name: string | null;
  account_name: string | null;
}

export interface OverdueCommitment extends CommitmentWithContact {
  days_overdue: number;
}

const COMMITMENT_RULE_SLUG = "commitment_nudge";

function getLatestCommitmentEvent(commitmentId: number): PushEventRow | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT pushed_at, channel
    FROM push_events
    WHERE rule_slug = ? AND entity_id = ?
    ORDER BY pushed_at DESC
    LIMIT 1
  `).get(COMMITMENT_RULE_SLUG, `commitment:${commitmentId}`) as PushEventRow | undefined;

  return row ?? null;
}

function getContactNameMap(): Map<number, string> {
  return new Map(
    getContacts({ limit: 1000 })
      .map((contact) => [contact.id, contact.name] as const),
  );
}

function getAccountNameMap(): Map<number, string> {
  const db = getDb();
  const rows = db.prepare(`
    SELECT id, name
    FROM accounts
  `).all() as Array<{ id: number; name: string }>;

  return new Map(rows.map((row) => [row.id, row.name] as const));
}

function hydrateCommitment(
  commitment: CommitmentRecord,
  contactNames: Map<number, string>,
  accountNames: Map<number, string>,
): CommitmentWithContact {
  return {
    ...commitment,
    contact_name: commitment.contact_id != null ? contactNames.get(commitment.contact_id) ?? null : null,
    account_name: commitment.account_id != null ? accountNames.get(commitment.account_id) ?? null : null,
  };
}

function getDeadlineMs(deadline: string | null): number | null {
  if (!deadline) {
    return null;
  }

  const timestamp = new Date(deadline).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
}

function hoursUntil(deadline: string): number {
  const deadlineMs = getDeadlineMs(deadline);
  if (deadlineMs == null) {
    return 0;
  }

  return Math.round((deadlineMs - Date.now()) / (60 * 60 * 1000));
}

function daysOverdue(deadline: string): number {
  const deadlineMs = getDeadlineMs(deadline);
  if (deadlineMs == null) {
    return 0;
  }

  return Math.max(0, Math.floor((Date.now() - deadlineMs) / (24 * 60 * 60 * 1000)));
}

function shouldSendNudge(commitment: CommitmentRecord, isOverdue: boolean): boolean {
  const latestEvent = getLatestCommitmentEvent(commitment.id);
  if (!latestEvent) {
    return true;
  }

  const latestEventMs = new Date(latestEvent.pushed_at).getTime();
  const updatedAtMs = new Date(commitment.updated_at).getTime();
  if (!Number.isNaN(updatedAtMs) && updatedAtMs > latestEventMs) {
    return true;
  }

  if (isOverdue && commitment.deadline) {
    const deadlineMs = new Date(commitment.deadline).getTime();
    if (!Number.isNaN(deadlineMs) && latestEventMs < deadlineMs) {
      return true;
    }
  }

  return false;
}

function formatDeadlineLabel(deadline: string): string {
  const date = new Date(deadline);
  if (Number.isNaN(date.getTime())) {
    return deadline;
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function getStatusLabel(nudge: CommitmentNudge): string {
  const absoluteHours = Math.abs(nudge.hoursUntilDeadline);
  return nudge.isOverdue
    ? `${absoluteHours}h overdue`
    : `${absoluteHours}h remaining`;
}

export function getUpcomingDeadlines(withinHours: number): CommitmentWithContact[] {
  const contactNames = getContactNameMap();
  const accountNames = getAccountNameMap();
  const horizonMs = Date.now() + (withinHours * 60 * 60 * 1000);

  return getCommitments({ status: "open", limit: 500 })
    .filter((commitment) => commitment.deadline != null)
    .filter((commitment) => {
      const deadlineMs = getDeadlineMs(commitment.deadline);
      return deadlineMs != null && deadlineMs > Date.now() && deadlineMs <= horizonMs;
    })
    .map((commitment) => hydrateCommitment(commitment, contactNames, accountNames))
    .sort((left, right) => {
      const leftMs = getDeadlineMs(left.deadline) ?? Number.MAX_SAFE_INTEGER;
      const rightMs = getDeadlineMs(right.deadline) ?? Number.MAX_SAFE_INTEGER;
      return leftMs - rightMs;
    });
}

export function getOverdueCommitments(): OverdueCommitment[] {
  const contactNames = getContactNameMap();
  const accountNames = getAccountNameMap();

  return getCommitments({ limit: 500 })
    .filter((commitment) => commitment.status === "overdue" && commitment.deadline != null)
    .map((commitment) => ({
      ...hydrateCommitment(commitment, contactNames, accountNames),
      days_overdue: daysOverdue(commitment.deadline!),
    }))
    .sort((left, right) => {
      const leftMs = getDeadlineMs(left.deadline) ?? Number.MAX_SAFE_INTEGER;
      const rightMs = getDeadlineMs(right.deadline) ?? Number.MAX_SAFE_INTEGER;
      return leftMs - rightMs;
    });
}

export function generateFollowUpDraft(commitment: Pick<OverdueCommitment, "contact_name" | "commitment" | "days_overdue">): string {
  const recipient = commitment.contact_name ?? "there";
  return [
    `Hi ${recipient},`,
    "",
    `Quick follow-up on my commitment to ${commitment.commitment}.`,
    `I'm ${commitment.days_overdue} day${commitment.days_overdue === 1 ? "" : "s"} behind where I wanted to be, and I wanted to give you a direct update.`,
    "I'll send the next concrete update shortly.",
    "",
    "Thanks for the patience.",
  ].join("\n");
}

export function scanCommitmentDeadlines(): CommitmentNudge[] {
  const upcoming = getUpcomingDeadlines(24)
    .filter((commitment) => shouldSendNudge(commitment, false))
    .map((commitment) => ({
      commitmentId: commitment.id,
      contactId: commitment.contact_id,
      contactName: commitment.contact_name,
      commitment: commitment.commitment,
      deadline: commitment.deadline!,
      hoursUntilDeadline: hoursUntil(commitment.deadline!),
      isOverdue: false,
      accountName: commitment.account_name,
    } satisfies CommitmentNudge));

  const overdue = getOverdueCommitments()
    .filter((commitment) => shouldSendNudge(commitment, true))
    .map((commitment) => ({
      commitmentId: commitment.id,
      contactId: commitment.contact_id,
      contactName: commitment.contact_name,
      commitment: commitment.commitment,
      deadline: commitment.deadline!,
      hoursUntilDeadline: hoursUntil(commitment.deadline!),
      isOverdue: true,
      accountName: commitment.account_name,
    } satisfies CommitmentNudge));

  return [...overdue, ...upcoming].sort((left, right) => {
    const leftMs = getDeadlineMs(left.deadline) ?? Number.MAX_SAFE_INTEGER;
    const rightMs = getDeadlineMs(right.deadline) ?? Number.MAX_SAFE_INTEGER;
    return leftMs - rightMs;
  });
}

export function formatCommitmentNudge(nudge: CommitmentNudge): { text: string; replyMarkup: InlineKeyboard } {
  const owner = nudge.contactName ?? nudge.accountName ?? "Unlinked commitment";
  const urgency = nudge.isOverdue
    ? `${Math.abs(nudge.hoursUntilDeadline)}h overdue`
    : `${nudge.hoursUntilDeadline}h remaining`;
  const text = [
    "⏰ Commitment Watchdog",
    "",
    `**${nudge.commitment}**`,
    `Owner: ${owner}`,
    `Deadline: ${formatDeadlineLabel(nudge.deadline)}`,
    `Status: ${urgency}`,
  ].join("\n");

  const replyMarkup = new InlineKeyboard()
    .text("📝 Draft follow-up", `rel:commit:action:${nudge.commitmentId}`)
    .text("✅ Mark done", `rel:commit:fulfill:${nudge.commitmentId}`)
    .text("⏸ Snooze 24h", `rel:commit:snooze:${nudge.commitmentId}`);

  return { text, replyMarkup };
}

export function handleCommitmentAction(
  action: "action" | "fulfill" | "snooze",
  commitmentId: number,
): void {
  const db = getDb();
  const entityId = `commitment:${commitmentId}`;

  if (action === "action") {
    recordPushEvent({
      rule_slug: COMMITMENT_RULE_SLUG,
      entity_id: entityId,
      pushed_at: new Date().toISOString(),
      channel: "telegram_commitment_action",
      suppressed: 0,
    });
    return;
  }

  if (action === "fulfill") {
    fulfillCommitment(commitmentId, { evidence: "Fulfilled from Telegram watchdog" });
    recordPushEvent({
      rule_slug: COMMITMENT_RULE_SLUG,
      entity_id: entityId,
      pushed_at: new Date().toISOString(),
      channel: "telegram_commitment_fulfill",
      suppressed: 0,
    });
    return;
  }

  const nextDeadline = new Date(Date.now() + (24 * 60 * 60 * 1000)).toISOString();
  db.prepare(`
    UPDATE commitments
    SET deadline = ?,
        status = 'open',
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status IN ('open', 'overdue')
  `).run(nextDeadline, commitmentId);

  recordPushEvent({
    rule_slug: COMMITMENT_RULE_SLUG,
    entity_id: entityId,
    pushed_at: new Date().toISOString(),
    channel: "telegram_commitment_snooze",
    suppressed: 0,
  });
}

export function getOverdueCommitmentsSection(): string {
  const overdue = getOverdueCommitments();
  const upcoming = getUpcomingDeadlines(24);

  if (overdue.length === 0 && upcoming.length === 0) {
    return "";
  }

  const lines = ["## ⚠️ Overdue Commitments", ""];

  for (const commitment of overdue) {
    lines.push(
      `🔴 **${commitment.commitment}** — ${commitment.days_overdue} day${commitment.days_overdue === 1 ? "" : "s"} overdue (due ${formatDeadlineLabel(commitment.deadline!)})`,
    );
  }

  for (const commitment of upcoming) {
    const hours = Math.max(0, hoursUntil(commitment.deadline!));
    lines.push(`⏰ **${commitment.commitment}** — due in ${hours}h (${formatDeadlineLabel(commitment.deadline!)})`);
  }

  return lines.join("\n");
}

/**
 * Returns commitments that have been open (or overdue) for 7+ days,
 * excluding those already captured by getOverdueCommitments() to avoid
 * double-surfacing. These are aging items that aren't necessarily past
 * their deadline but have been sitting open long enough to warrant a nudge.
 */
export function getAgingCommitmentsSection(minAgeDays = 7): string {
  const contactNames = getContactNameMap();
  const accountNames = getAccountNameMap();
  const cutoffMs = Date.now() - (minAgeDays * 24 * 60 * 60 * 1000);

  const aging = getCommitments({ limit: 500 })
    .filter((c) => (c.status === "open" || c.status === "overdue"))
    .filter((c) => {
      const createdMs = new Date(c.created_at).getTime();
      return !Number.isNaN(createdMs) && createdMs <= cutoffMs;
    })
    .map((c) => {
      const ageDays = Math.floor((Date.now() - new Date(c.created_at).getTime()) / (24 * 60 * 60 * 1000));
      return { ...hydrateCommitment(c, contactNames, accountNames), age_days: ageDays };
    })
    .sort((a, b) => b.age_days - a.age_days);

  if (aging.length === 0) {
    return "";
  }

  const lines = ["## 📋 Still open from last week", ""];
  for (const item of aging) {
    const owner = item.contact_name ?? item.account_name ?? "";
    const ownerSuffix = owner ? ` (${owner})` : "";
    const deadlineSuffix = item.deadline ? ` · deadline ${formatDeadlineLabel(item.deadline)}` : "";
    lines.push(
      `- **${item.commitment}**${ownerSuffix} — open ${item.age_days}d${deadlineSuffix}`,
    );
  }

  return lines.join("\n");
}
