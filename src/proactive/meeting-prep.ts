import { getDb } from "../store/db.js";
import type { CalendarEvent } from "../graph/calendar.js";
import { buildMeetingPacket, type MeetingPacket } from "./meeting-packet.js";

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

export function scanForMeetingPrepNudges(events: CalendarEvent[]): MeetingPrepNudge[] {
  const now = Date.now();
  const nudges: MeetingPrepNudge[] = [];

  for (const e of events) {
    const startMs = new Date(e.start).getTime();
    const hoursUntil = (startMs - now) / (60 * 60_000);

    // Skip past events
    if (hoursUntil < 0) continue;

    // Only nudge for meetings with external attendees
    const hasExternal = e.attendees.some((a) => !a.email.endsWith("@microsoft.com"));
    if (!hasExternal && e.attendees.length > 0) continue;

    // 24h nudge: between 20h and 25h before meeting
    if (hoursUntil <= 25 && hoursUntil > 2 && !wasNudged(e.id, "24h")) {
      const attendeeNames = e.attendees.map((a) => a.name || a.email).join(", ");
      nudges.push({
        event: e,
        nudgeType: "24h",
        message: formatNudgeMessage(e, "24h", attendeeNames, hoursUntil),
      });
    }

    // 1h nudge: between 30min and 90min before meeting
    if (hoursUntil <= 1.5 && hoursUntil > 0.5 && !wasNudged(e.id, "1h")) {
      const attendeeNames = e.attendees.map((a) => a.name || a.email).join(", ");
      nudges.push({
        event: e,
        nudgeType: "1h",
        message: formatNudgeMessage(e, "1h", attendeeNames, hoursUntil),
        packet: buildMeetingPacket(e),
      });
    }
  }

  return nudges;
}

function formatNudgeMessage(event: CalendarEvent, type: "24h" | "1h", attendees: string, hoursUntil: number): string {
  const timeStr = new Date(event.start).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const icon = type === "1h" ? "🔔" : "📋";
  const urgency = type === "1h" ? `in ${Math.round(hoursUntil * 60)}min` : `tomorrow at ${timeStr}`;

  let msg = `${icon} <b>Meeting prep: ${event.subject}</b>\n`;
  msg += `⏰ ${urgency}\n`;
  if (attendees) msg += `👥 ${attendees}\n`;
  if (event.teamsLink) msg += `🔗 <a href="${event.teamsLink}">Join Teams</a>\n`;
  if (event.location) msg += `📍 ${event.location}\n`;

  const hasNoBody = !event.bodyPreview || event.bodyPreview.trim().length < 20;
  if (hasNoBody) {
    msg += `\n⚠️ No agenda or prep material found. Consider preparing talking points.`;
  }

  return msg;
}

export function markNudgesSent(nudges: MeetingPrepNudge[]): void {
  for (const n of nudges) {
    recordNudge(n.event.id, n.nudgeType);
  }
}
