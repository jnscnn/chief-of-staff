import { getDb } from "../store/db.js";
import type { CalendarEvent } from "../graph/calendar.js";
import { formatScopedAttendeeSummary, getKnownAttendeeMap, scopeMeetingAttendees } from "../graph/attendee-scoping.js";
import { getContacts } from "../store/work-context.js";
import { getCommitments } from "../store/stakeholder-memory.js";
import { computeHealthScore } from "../relationships/index.js";
import { buildMeetingPacket, formatMeetingPacket, type MeetingPacket } from "./meeting-packet.js";
import { hasExternalAttendees, isInternalOnlyMeeting, isUserCreatedMeeting } from "./meeting-eligibility.js";

export function ensureMeetingNudgeTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS meeting_prep_nudges (
      event_id TEXT NOT NULL,
      nudge_type TEXT NOT NULL,
      nudged_at INTEGER NOT NULL,
      PRIMARY KEY (event_id, nudge_type)
    )
  `);
}

function wasNudged(eventId: string, nudgeType: string): boolean {
  const db = getDb();
  const row = db.prepare("SELECT 1 FROM meeting_prep_nudges WHERE event_id = ? AND nudge_type = ?").get(eventId, nudgeType);
  return !!row;
}

function recordNudge(eventId: string, nudgeType: string): void {
  const db = getDb();
  db.prepare("INSERT OR IGNORE INTO meeting_prep_nudges (event_id, nudge_type, nudged_at) VALUES (?, ?, ?)").run(eventId, nudgeType, Date.now());
}

export interface MeetingPrepNudge {
  event: CalendarEvent;
  nudgeType: "24h" | "1h";
  message: string;
  packet?: MeetingPacket;
}

interface AttendeePrepContext {
  name: string;
  email: string;
  lastInteraction: string | null;
  openItems: number;
  healthScore: number | null;
  trend: "rising" | "stable" | "declining" | null;
}

function formatTrendEmoji(trend: AttendeePrepContext["trend"]): string {
  switch (trend) {
    case "rising":
      return "↗";
    case "declining":
      return "↘";
    default:
      return "→";
  }
}

export function scanForMeetingPrepNudges(events: CalendarEvent[]): MeetingPrepNudge[] {
  const now = Date.now();
  const nudges: MeetingPrepNudge[] = [];
  const knownContacts = getKnownAttendeeMap();

  for (const e of events) {
    const startMs = new Date(e.start).getTime();
    const hoursUntil = (startMs - now) / (60 * 60_000);

    // Skip past events
    if (hoursUntil < 0) continue;

    if (isUserCreatedMeeting(e)) continue;
    if (isInternalOnlyMeeting(e) || !hasExternalAttendees(e)) continue;

    const scopedAttendees = scopeMeetingAttendees(e, { knownContacts }).relevant.map((entry) => entry.attendee);
    const attendeeSummary = formatScopedAttendeeSummary(e, { knownContacts });
    const attendeeContext = buildAttendeePrepContext(scopedAttendees);

    // 24h nudge: between 20h and 25h before meeting
    if (hoursUntil <= 25 && hoursUntil > 20 && !wasNudged(e.id, "24h")) {
      nudges.push({
        event: e,
        nudgeType: "24h",
        message: formatNudgeMessage(e, "24h", attendeeSummary, attendeeContext, hoursUntil),
      });
    }

    // 1h nudge: between 30min and 90min before meeting
    if (hoursUntil <= 1.5 && hoursUntil > 0.5 && !wasNudged(e.id, "1h")) {
      nudges.push({
        event: e,
        nudgeType: "1h",
        message: formatNudgeMessage(e, "1h", attendeeSummary, attendeeContext, hoursUntil),
        packet: buildMeetingPacket(e),
      });
    }
  }

  return nudges;
}

function buildAttendeePrepContext(attendees: Array<{ name: string; email: string }>): AttendeePrepContext[] {
  return attendees.flatMap<AttendeePrepContext>((attendee) => {
    const email = attendee.email.trim();
    if (!email) {
      return [];
    }

    const contact = getContacts({ query: email, limit: 5 }).find((entry) => entry.email?.toLowerCase() === email.toLowerCase());
    if (!contact) {
      return [{
        name: attendee.name || email,
        email,
        lastInteraction: null,
        openItems: 0,
        healthScore: null,
        trend: null,
      }];
    }

    const openItems = getCommitments({ contact_id: contact.id, status: "open" }).length
      + getCommitments({ contact_id: contact.id, status: "overdue" }).length;
    const computedHealth = computeHealthScore(contact.id);

    return [{
      name: contact.name || attendee.name || email,
      email,
      lastInteraction: contact.last_interaction,
      openItems,
      healthScore: contact.health_score ?? computedHealth.score,
      trend: computedHealth.trend,
    }];
  });
}

function formatAttendeePrepContext(context: AttendeePrepContext[]): string {
  if (context.length === 0) {
    return "";
  }

  const lines = ["", "🧠 Context"];
  for (const attendee of context.slice(0, 4)) {
    const lastInteraction = attendee.lastInteraction ? `last touch ${attendee.lastInteraction}` : "no recorded last touch";
    const health = attendee.healthScore != null
      ? `; Health: ${Math.round(attendee.healthScore)}/100 ${formatTrendEmoji(attendee.trend)}`
      : "";
    lines.push(`• ${attendee.name} — ${lastInteraction}; open items ${attendee.openItems}${health}`);
  }
  return lines.join("\n");
}

function formatNudgeMessage(
  event: CalendarEvent,
  type: "24h" | "1h",
  attendees: string,
  attendeeContext: AttendeePrepContext[],
  hoursUntil: number,
): string {
  const timeStr = new Date(event.start).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const icon = type === "1h" ? "🔔" : "📋";
  const urgency = type === "1h" ? `in ${Math.round(hoursUntil * 60)}min` : `tomorrow at ${timeStr}`;

  let msg = `${icon} <b>Meeting prep: ${event.subject}</b>\n`;
  msg += `⏰ ${urgency}\n`;
  if (attendees) msg += `👥 ${attendees}\n`;
  const attendeeContextBlock = formatAttendeePrepContext(attendeeContext);
  if (attendeeContextBlock) msg += `${attendeeContextBlock}\n`;
  if (event.teamsLink) msg += `🔗 <a href="${event.teamsLink}">Join Teams</a>\n`;
  if (event.location) msg += `📍 ${event.location}\n`;

  const hasNoBody = !event.bodyPreview || event.bodyPreview.trim().length < 20;
  if (hasNoBody) {
    msg += `\n⚠️ No agenda or prep material found. Consider preparing talking points.`;
  }

  return msg;
}

export function formatMeetingPrepNotification(nudge: MeetingPrepNudge): string {
  if (!nudge.packet) {
    return nudge.message;
  }
  return `${nudge.message}\n\n${formatMeetingPacket(nudge.packet)}`;
}

export function markNudgesSent(nudges: MeetingPrepNudge[]): void {
  for (const n of nudges) {
    recordNudge(n.event.id, n.nudgeType);
  }
}
