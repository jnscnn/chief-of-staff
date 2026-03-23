import { getDb } from "../store/db.js";
import type { CalendarEvent } from "./calendar.js";
import type { MailMessage } from "./mail.js";

export type GraphChangeType =
  | "new-meeting"
  | "cancelled-meeting"
  | "rescheduled-meeting"
  | "new-mail"
  | "high-importance-mail"
  | "meeting-ended";

export interface GraphChangeEvent {
  type: GraphChangeType;
  summary: string;
  eventId?: string;
  mailId?: string;
  timestamp: number;
}

export function ensureGraphChangeTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS graph_change_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      summary TEXT NOT NULL,
      event_id TEXT,
      mail_id TEXT,
      timestamp INTEGER NOT NULL,
      notified INTEGER NOT NULL DEFAULT 0
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS graph_previous_state (
      key TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `);
}

function getPreviousState<T>(key: string): T[] | null {
  const db = getDb();
  const row = db.prepare("SELECT data FROM graph_previous_state WHERE key = ?").get(key) as { data: string } | undefined;
  return row ? JSON.parse(row.data) as T[] : null;
}

function setPreviousState(key: string, data: unknown): void {
  const db = getDb();
  db.prepare("INSERT OR REPLACE INTO graph_previous_state (key, data, updated_at) VALUES (?, ?, ?)").run(key, JSON.stringify(data), Date.now());
}

function recordChangeEvent(event: GraphChangeEvent): void {
  const db = getDb();
  db.prepare(
    "INSERT INTO graph_change_events (type, summary, event_id, mail_id, timestamp) VALUES (?, ?, ?, ?, ?)"
  ).run(event.type, event.summary, event.eventId ?? null, event.mailId ?? null, event.timestamp);
}

export function detectCalendarChanges(current: CalendarEvent[], previous: CalendarEvent[] | null): GraphChangeEvent[] {
  const changes: GraphChangeEvent[] = [];
  const now = Date.now();
  if (!previous) {
    setPreviousState("calendar", current);
    return changes;
  }

  const prevById = new Map(previous.map((e) => [e.id, e]));
  const currById = new Map(current.map((e) => [e.id, e]));

  // New meetings
  for (const e of current) {
    if (!prevById.has(e.id)) {
      changes.push({ type: "new-meeting", summary: `New meeting: ${e.subject} at ${e.start}`, eventId: e.id, timestamp: now });
    }
  }

  // Cancelled meetings
  for (const e of previous) {
    if (!currById.has(e.id)) {
      changes.push({ type: "cancelled-meeting", summary: `Cancelled: ${e.subject} (was at ${e.start})`, eventId: e.id, timestamp: now });
    }
  }

  // Rescheduled meetings
  for (const e of current) {
    const prev = prevById.get(e.id);
    if (prev && (prev.start !== e.start || prev.end !== e.end)) {
      changes.push({ type: "rescheduled-meeting", summary: `Rescheduled: ${e.subject} from ${prev.start} to ${e.start}`, eventId: e.id, timestamp: now });
    }
  }

  // Meetings that just ended (within last 25 minutes to catch within refresh window)
  for (const e of current) {
    const endTime = new Date(e.end).getTime();
    if (endTime > now - 25 * 60_000 && endTime <= now) {
      changes.push({ type: "meeting-ended", summary: `Meeting ended: ${e.subject}`, eventId: e.id, timestamp: now });
    }
  }

  setPreviousState("calendar", current);
  return changes;
}

export function detectMailChanges(current: MailMessage[], previous: MailMessage[] | null): GraphChangeEvent[] {
  const changes: GraphChangeEvent[] = [];
  const now = Date.now();
  if (!previous) {
    setPreviousState("mail", current);
    return changes;
  }

  const prevIds = new Set(previous.map((m) => m.id));

  for (const m of current) {
    if (!prevIds.has(m.id)) {
      if (m.importance === "high") {
        changes.push({ type: "high-importance-mail", summary: `⚠️ High-importance email from ${m.from.name || m.from.email}: ${m.subject}`, mailId: m.id, timestamp: now });
      } else {
        changes.push({ type: "new-mail", summary: `New email from ${m.from.name || m.from.email}: ${m.subject}`, mailId: m.id, timestamp: now });
      }
    }
  }

  setPreviousState("mail", current);
  return changes;
}

export function runGraphChangeDetection(
  currentEvents: CalendarEvent[],
  currentMail: MailMessage[],
): GraphChangeEvent[] {
  const prevEvents = getPreviousState<CalendarEvent>("calendar");
  const prevMail = getPreviousState<MailMessage>("mail");

  const calChanges = detectCalendarChanges(currentEvents, prevEvents);
  const mailChanges = detectMailChanges(currentMail, prevMail);

  const all = [...calChanges, ...mailChanges];
  for (const event of all) {
    recordChangeEvent(event);
  }
  return all;
}

export function getUnnotifiedChanges(): GraphChangeEvent[] {
  const db = getDb();
  const rows = db.prepare(
    "SELECT id, type, summary, event_id, mail_id, timestamp FROM graph_change_events WHERE notified = 0 ORDER BY timestamp ASC"
  ).all() as Array<{ id: number; type: string; summary: string; event_id: string | null; mail_id: string | null; timestamp: number }>;
  return rows.map((r) => ({
    type: r.type as GraphChangeType,
    summary: r.summary,
    eventId: r.event_id ?? undefined,
    mailId: r.mail_id ?? undefined,
    timestamp: r.timestamp,
  }));
}

export function markChangesNotified(beforeTimestamp: number): void {
  const db = getDb();
  db.prepare("UPDATE graph_change_events SET notified = 1 WHERE notified = 0 AND timestamp <= ?").run(beforeTimestamp);
}
