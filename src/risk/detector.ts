import type { CalendarEvent } from "../graph/calendar.js";
import type { MailMessage } from "../graph/mail.js";

export interface RiskFlag {
  type: "back-to-back" | "unanswered-email" | "no-prep" | "overdue-followup";
  severity: "high" | "medium" | "low";
  summary: string;
  relatedEventId?: string;
  relatedMailId?: string;
}

export function detectBackToBackMeetings(
  events: CalendarEvent[],
  minBufferMinutes = 15,
): RiskFlag[] {
  const sorted = [...events].sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  const flags: RiskFlag[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const endCurrent = new Date(sorted[i].end).getTime();
    const startNext = new Date(sorted[i + 1].start).getTime();
    const bufferMs = startNext - endCurrent;
    if (bufferMs < minBufferMinutes * 60_000) {
      flags.push({
        type: "back-to-back",
        severity: bufferMs <= 0 ? "high" : "medium",
        summary: `${sorted[i].subject} → ${sorted[i + 1].subject} (${Math.max(0, Math.round(bufferMs / 60_000))}min gap)`,
        relatedEventId: sorted[i + 1].id,
      });
    }
  }
  return flags;
}

export function detectUnansweredHighPriorityMail(
  messages: MailMessage[],
  hoursThreshold = 24,
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const cutoff = Date.now() - hoursThreshold * 60 * 60_000;
  for (const m of messages) {
    if (!m.isRead && m.importance === "high" && new Date(m.receivedAt).getTime() < cutoff) {
      flags.push({
        type: "unanswered-email",
        severity: "high",
        summary: `High-importance email from ${m.from.name || m.from.email}: "${m.subject}" — unanswered >${hoursThreshold}h`,
        relatedMailId: m.id,
      });
    }
  }
  return flags;
}

export function detectMeetingsWithoutPrep(
  events: CalendarEvent[],
  externalOnly = true,
): RiskFlag[] {
  const now = new Date();
  const in24h = new Date(now.getTime() + 24 * 60 * 60_000);
  const flags: RiskFlag[] = [];
  for (const e of events) {
    const start = new Date(e.start);
    if (start < now || start > in24h) continue;
    const hasExternalAttendees = externalOnly
      ? e.attendees.some((a) => !a.email.endsWith("@microsoft.com"))
      : true;
    if (!hasExternalAttendees) continue;
    const hasNoBody = !e.bodyPreview || e.bodyPreview.trim().length < 20;
    if (hasNoBody) {
      flags.push({
        type: "no-prep",
        severity: "medium",
        summary: `Meeting "${e.subject}" in ${Math.round((start.getTime() - now.getTime()) / 3_600_000)}h has no agenda/body`,
        relatedEventId: e.id,
      });
    }
  }
  return flags;
}

export function runAllRiskDetectors(
  events: CalendarEvent[] | null,
  messages: MailMessage[] | null,
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (events) {
    flags.push(...detectBackToBackMeetings(events));
    flags.push(...detectMeetingsWithoutPrep(events));
  }
  if (messages) {
    flags.push(...detectUnansweredHighPriorityMail(messages));
  }
  // Sort by severity: high first
  const order = { high: 0, medium: 1, low: 2 };
  flags.sort((a, b) => order[a.severity] - order[b.severity]);
  return flags;
}
