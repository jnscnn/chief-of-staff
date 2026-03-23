import { getDb } from "../store/db.js";
import type { CalendarEvent } from "../graph/calendar.js";
import type { MailMessage } from "../graph/mail.js";

export interface DailySnapshot {
  date: string;
  calendarCount: number;
  mailUnreadCount: number;
  mailTotalCount: number;
  eventSubjects: string[];
  highImportanceCount: number;
  capturedAt: number;
}

export interface OvernightDelta {
  newEvents: number;
  removedEvents: number;
  newMail: number;
  addedEventSubjects: string[];
  removedEventSubjects: string[];
  highImportanceDelta: number;
  hasPreviousSnapshot: boolean;
}

export function ensureDailySnapshotTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS daily_snapshots (
      date TEXT PRIMARY KEY,
      calendar_count INTEGER NOT NULL DEFAULT 0,
      mail_unread_count INTEGER NOT NULL DEFAULT 0,
      mail_total_count INTEGER NOT NULL DEFAULT 0,
      event_subjects_json TEXT NOT NULL DEFAULT '[]',
      high_importance_count INTEGER NOT NULL DEFAULT 0,
      captured_at INTEGER NOT NULL
    )
  `);
}

export function captureDailySnapshot(
  date: string,
  events: CalendarEvent[] | null,
  messages: MailMessage[] | null,
): DailySnapshot {
  const snapshot: DailySnapshot = {
    date,
    calendarCount: events?.length ?? 0,
    mailUnreadCount: messages?.filter((m) => !m.isRead).length ?? 0,
    mailTotalCount: messages?.length ?? 0,
    eventSubjects: events?.map((e) => e.subject) ?? [],
    highImportanceCount: messages?.filter((m) => m.importance === "high").length ?? 0,
    capturedAt: Date.now(),
  };

  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO daily_snapshots (date, calendar_count, mail_unread_count, mail_total_count, event_subjects_json, high_importance_count, captured_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    snapshot.date,
    snapshot.calendarCount,
    snapshot.mailUnreadCount,
    snapshot.mailTotalCount,
    JSON.stringify(snapshot.eventSubjects),
    snapshot.highImportanceCount,
    snapshot.capturedAt,
  );

  return snapshot;
}

export function getSnapshot(date: string): DailySnapshot | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM daily_snapshots WHERE date = ?`).get(date) as {
    date: string;
    calendar_count: number;
    mail_unread_count: number;
    mail_total_count: number;
    event_subjects_json: string;
    high_importance_count: number;
    captured_at: number;
  } | undefined;
  if (!row) return null;
  return {
    date: row.date,
    calendarCount: row.calendar_count,
    mailUnreadCount: row.mail_unread_count,
    mailTotalCount: row.mail_total_count,
    eventSubjects: JSON.parse(row.event_subjects_json) as string[],
    highImportanceCount: row.high_importance_count,
    capturedAt: row.captured_at,
  };
}

function yesterday(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function computeOvernightDelta(todayDate: string): OvernightDelta {
  const today = getSnapshot(todayDate);
  const yest = getSnapshot(yesterday(todayDate));

  if (!today) {
    return {
      newEvents: 0, removedEvents: 0, newMail: 0,
      addedEventSubjects: [], removedEventSubjects: [],
      highImportanceDelta: 0, hasPreviousSnapshot: false,
    };
  }

  if (!yest) {
    return {
      newEvents: today.calendarCount,
      removedEvents: 0,
      newMail: today.mailUnreadCount,
      addedEventSubjects: today.eventSubjects,
      removedEventSubjects: [],
      highImportanceDelta: today.highImportanceCount,
      hasPreviousSnapshot: false,
    };
  }

  const todaySubjects = new Set(today.eventSubjects);
  const yestSubjects = new Set(yest.eventSubjects);
  const added = today.eventSubjects.filter((s) => !yestSubjects.has(s));
  const removed = yest.eventSubjects.filter((s) => !todaySubjects.has(s));

  return {
    newEvents: Math.max(0, today.calendarCount - yest.calendarCount),
    removedEvents: Math.max(0, yest.calendarCount - today.calendarCount),
    newMail: Math.max(0, today.mailUnreadCount - yest.mailUnreadCount),
    addedEventSubjects: added,
    removedEventSubjects: removed,
    highImportanceDelta: today.highImportanceCount - yest.highImportanceCount,
    hasPreviousSnapshot: true,
  };
}
