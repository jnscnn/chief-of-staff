import { getDb } from "../store/db.js";
import type { CalendarEvent } from "../graph/calendar.js";

export function ensurePostMeetingTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS post_meeting_processed (
      event_id TEXT PRIMARY KEY,
      processed_at INTEGER NOT NULL
    )
  `);
}

function wasProcessed(eventId: string): boolean {
  const db = getDb();
  const row = db.prepare("SELECT 1 FROM post_meeting_processed WHERE event_id = ?").get(eventId);
  return !!row;
}

function markProcessed(eventId: string): void {
  const db = getDb();
  db.prepare("INSERT OR IGNORE INTO post_meeting_processed (event_id, processed_at) VALUES (?, ?)").run(eventId, Date.now());
}

export interface EndedMeeting {
  event: CalendarEvent;
  endedMinutesAgo: number;
}

export function detectEndedMeetings(events: CalendarEvent[], windowMinutes = 30): EndedMeeting[] {
  const now = Date.now();
  const ended: EndedMeeting[] = [];

  for (const e of events) {
    const endMs = new Date(e.end).getTime();
    const minutesAgo = (now - endMs) / 60_000;

    if (minutesAgo >= 0 && minutesAgo <= windowMinutes && !wasProcessed(e.id)) {
      ended.push({ event: e, endedMinutesAgo: Math.round(minutesAgo) });
    }
  }

  return ended;
}

export function markMeetingsProcessed(meetings: EndedMeeting[]): void {
  for (const m of meetings) {
    markProcessed(m.event.id);
  }
}

export function buildPostMeetingPrompt(meeting: EndedMeeting): string {
  const attendees = meeting.event.attendees.map((a) => a.name || a.email).join(", ");
  return [
    `A meeting just ended: "${meeting.event.subject}" (ended ${meeting.endedMinutesAgo} minutes ago).`,
    attendees ? `Attendees: ${attendees}.` : "",
    "Use the `followup-ops` and `chief-of-staff` skills to:",
    "1. Create an Obsidian meeting note using `create_meeting_note` with attendee and context details.",
    "2. Draft follow-up email if external attendees were present — stage as an email proposal (kind='email').",
    "3. Create Todoist tasks for any obvious follow-up actions — stage as todoist proposals.",
    "4. Extract decisions and commitments from the meeting:",
    "   - For each substantive decision made, call `record_decision` with the decision text, context (meeting subject), rationale if known, and contact_id (look up attendees via `get_contacts`). Skip vague or trivial items.",
    "   - For each clear commitment (promises, deadlines, action items with owners), call `record_commitment` with the commitment text, deadline as ISO date if stated, and contact_id of the person who owns it.",
    "All side effects must go through the proposal queue. Do not send emails directly.",
    "Keep the output brief — this is a background automation, not a user-facing report.",
  ].filter(Boolean).join(" ");
}
