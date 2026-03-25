import type Database from "better-sqlite3";
import type { CalendarEvent } from "../graph/calendar.js";
import { getKnownAttendeeMap, scopeMeetingAttendees } from "../graph/attendee-scoping.js";
import { getDb } from "../store/db.js";
import type { ContactRecord } from "../store/work-context.js";
import type { TomorrowPrepResult } from "./types.js";

interface CacheRow {
  id: string;
  data: string;
  fetched_at: number;
}

interface ContactInteractionRow {
  contact_id: number;
  metadata_json: string | null;
  occurred_at: string;
}

interface CommitmentSummaryRow {
  id: number;
  contact_id: number;
  commitment: string;
  deadline: string | null;
  status: "open" | "fulfilled" | "overdue" | "cancelled";
}

interface DecisionRow {
  contact_id: number | null;
  decision: string;
  context: string | null;
  created_at: string;
}

interface HealthHistoryRow {
  contact_id: number;
  health_score: number;
  snapshot_date: string;
}

interface PriorMeetingRow {
  canonical_id: string;
  title: string | null;
  summary: string | null;
  metadata_json: string | null;
  created_at: string;
  updated_at: string;
}

interface RiskFlag {
  type: "back_to_back" | "no_prep" | "overdue_commitment" | "declining_health";
  severity: "low" | "medium" | "high";
  message: string;
}

interface AttendeeBriefingEntry {
  contact_id?: number;
  name: string;
  email: string | null;
  role: string | null;
  priority: string;
  health_score: number | null;
  last_interaction: string | null;
  open_commitments: number;
  recent_topics: string[];
  relationship_trend: "rising" | "stable" | "declining" | "unknown";
}

const TOPIC_STOPWORDS = new Set([
  "agenda",
  "align",
  "and",
  "chat",
  "checkin",
  "connect",
  "daily",
  "discussion",
  "follow",
  "followup",
  "meeting",
  "planning",
  "prep",
  "project",
  "quick",
  "recap",
  "review",
  "session",
  "status",
  "sync",
  "team",
  "update",
  "weekly",
  "with",
]);

export async function prepareTomorrow(
  cycleRunId: number,
  signal: AbortSignal,
): Promise<TomorrowPrepResult> {
  const db = getDb();

  throwIfAborted(signal);
  pruneOldPrepRows(db);
  normalizeOverdueCommitments(db);

  throwIfAborted(signal);
  const events = loadCachedCalendarEvents(db);
  const tomorrow = addDays(new Date(), 1);
  const prepDate = formatLocalDate(tomorrow);
  const meetings = events
    .filter((event) => formatLocalDate(new Date(event.start)) === prepDate)
    .filter((event) => !isSkippableMeeting(event))
    .sort((left, right) => new Date(left.start).getTime() - new Date(right.start).getTime());

  if (meetings.length === 0) {
    return {
      meetingsPrepped: 0,
      risksFound: 0,
      totalAttendees: 0,
    };
  }

  const knownContacts = getKnownAttendeeMap();
  const scopedMeetingAttendees = new Map(
    meetings.map((meeting) => [
      meeting.id,
      scopeMeetingAttendees(meeting, { knownContacts }).relevant.map((entry) => entry.attendee),
    ]),
  );
  const allAttendeeEmails = Array.from(new Set(
    meetings.flatMap((meeting) =>
      (scopedMeetingAttendees.get(meeting.id) ?? meeting.attendees)
        .map((attendee) => attendee.email.toLowerCase())
        .filter((email) => email.length > 0)
    ),
  ));

  throwIfAborted(signal);
  const contacts = loadContactsByEmail(db, allAttendeeEmails);
  const contactIds = Array.from(new Set(Array.from(contacts.values()).map((contact) => contact.id)));
  const commitmentsByContact = groupBy(
    loadCommitments(db, contactIds),
    (row) => row.contact_id,
  );
  const interactionsByContact = groupBy(
    loadRecentInteractions(db, contactIds),
    (row) => row.contact_id,
  );
  const healthByContact = groupBy(
    loadHealthHistory(db, contactIds),
    (row) => row.contact_id,
  );
  const decisionsByContact = groupBy(
    loadRecentDecisions(db, contactIds).filter((row): row is DecisionRow & { contact_id: number } => row.contact_id != null),
    (row) => row.contact_id,
  );
  const priorMeetings = loadPriorMeetings(db);
  const backToBackMeetingIds = detectBackToBackMeetings(meetings);

  const upsert = db.prepare(`
    INSERT INTO tomorrow_prep (
      prep_date,
      meeting_id,
      meeting_subject,
      meeting_time,
      attendee_briefing_json,
      context_notes,
      risks_json,
      cycle_run_id
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(prep_date, meeting_id) DO UPDATE SET
      meeting_subject = excluded.meeting_subject,
      meeting_time = excluded.meeting_time,
      attendee_briefing_json = excluded.attendee_briefing_json,
      context_notes = excluded.context_notes,
      risks_json = excluded.risks_json,
      cycle_run_id = excluded.cycle_run_id
  `);

  let risksFound = 0;
  let totalAttendees = 0;
  const transaction = db.transaction(() => {
    for (const meeting of meetings) {
      throwIfAborted(signal);
      totalAttendees += meeting.attendees.length;
      const relevantAttendees = scopedMeetingAttendees.get(meeting.id) ?? meeting.attendees;
      const briefing = buildAttendeeBriefings(
        relevantAttendees,
        contacts,
        commitmentsByContact,
        interactionsByContact,
        healthByContact,
      );
      const risks = buildMeetingRisks(
        meeting,
        briefing,
        backToBackMeetingIds,
        commitmentsByContact,
        healthByContact,
      );
      risksFound += risks.length;

      const contextNotes = buildContextNotes(
        meeting,
        relevantAttendees,
        briefing,
        priorMeetings,
        decisionsByContact,
        commitmentsByContact,
      );

      upsert.run(
        prepDate,
        meeting.id,
        meeting.subject,
        meeting.start,
        JSON.stringify({ attendees: briefing }),
        contextNotes,
        JSON.stringify(risks),
        cycleRunId,
      );
    }
  });

  transaction();

  return {
    meetingsPrepped: meetings.length,
    risksFound,
    totalAttendees,
  };
}

function loadCachedCalendarEvents(db: Database.Database): CalendarEvent[] {
  const rows = db.prepare(`
    SELECT id, data, fetched_at
    FROM graph_calendar_cache
    ORDER BY fetched_at DESC
  `).all() as CacheRow[];

  const events: CalendarEvent[] = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.data) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (isCalendarEvent(item)) {
            events.push(item);
          }
        }
      }
    } catch {
      // Ignore malformed cache rows and continue with whatever data is usable.
    }
  }

  return events;
}

function loadContactsByEmail(db: Database.Database, emails: string[]): Map<string, ContactRecord> {
  if (emails.length === 0) {
    return new Map<string, ContactRecord>();
  }

  const placeholders = buildPlaceholders(emails.length);
  const rows = db.prepare(`
    SELECT id, name, email, account_id, role, relationship, priority, last_interaction, notes,
           metadata_json, health_score, health_updated_at, cadence_days, staleness_threshold_days,
           created_at, updated_at
    FROM contacts
    WHERE lower(email) IN (${placeholders})
  `).all(...emails) as ContactRecord[];

  return new Map(
    rows
      .filter((row): row is ContactRecord & { email: string } => typeof row.email === "string" && row.email.length > 0)
      .map((row) => [row.email.toLowerCase(), row]),
  );
}

function loadCommitments(db: Database.Database, contactIds: number[]): CommitmentSummaryRow[] {
  if (contactIds.length === 0) {
    return [];
  }

  const placeholders = buildPlaceholders(contactIds.length);
  return db.prepare(`
    SELECT id, contact_id, commitment, deadline, status
    FROM commitments
    WHERE contact_id IN (${placeholders})
      AND status IN ('open', 'overdue')
    ORDER BY deadline ASC NULLS LAST, id ASC
  `).all(...contactIds) as CommitmentSummaryRow[];
}

function loadRecentInteractions(db: Database.Database, contactIds: number[]): ContactInteractionRow[] {
  if (contactIds.length === 0) {
    return [];
  }

  const placeholders = buildPlaceholders(contactIds.length);
  return db.prepare(`
    SELECT contact_id, metadata_json, occurred_at
    FROM contact_interactions
    WHERE contact_id IN (${placeholders})
      AND occurred_at >= datetime('now', '-30 days')
    ORDER BY occurred_at DESC, id DESC
  `).all(...contactIds) as ContactInteractionRow[];
}

function loadHealthHistory(db: Database.Database, contactIds: number[]): HealthHistoryRow[] {
  if (contactIds.length === 0) {
    return [];
  }

  const placeholders = buildPlaceholders(contactIds.length);
  return db.prepare(`
    SELECT contact_id, health_score, snapshot_date
    FROM relationship_health_history
    WHERE contact_id IN (${placeholders})
      AND snapshot_date >= date('now', '-21 days')
    ORDER BY snapshot_date DESC, id DESC
  `).all(...contactIds) as HealthHistoryRow[];
}

function loadRecentDecisions(db: Database.Database, contactIds: number[]): DecisionRow[] {
  if (contactIds.length === 0) {
    return [];
  }

  const placeholders = buildPlaceholders(contactIds.length);
  return db.prepare(`
    SELECT contact_id, decision, context, created_at
    FROM stakeholder_decisions
    WHERE contact_id IN (${placeholders})
      AND created_at >= datetime('now', '-30 days')
    ORDER BY created_at DESC, id DESC
  `).all(...contactIds) as DecisionRow[];
}

function loadPriorMeetings(db: Database.Database): PriorMeetingRow[] {
  return db.prepare(`
    SELECT canonical_id, title, summary, metadata_json, created_at, updated_at
    FROM entity_catalog
    WHERE entity_type = 'meeting'
      AND (
        created_at >= datetime('now', '-30 days')
        OR updated_at >= datetime('now', '-30 days')
      )
    ORDER BY updated_at DESC, created_at DESC
  `).all() as PriorMeetingRow[];
}

function buildAttendeeBriefings(
  attendees: CalendarEvent["attendees"],
  contacts: Map<string, ContactRecord>,
  commitmentsByContact: Map<number, CommitmentSummaryRow[]>,
  interactionsByContact: Map<number, ContactInteractionRow[]>,
  healthByContact: Map<number, HealthHistoryRow[]>,
): AttendeeBriefingEntry[] {
  return attendees.map((attendee) => {
    const contact = contacts.get(attendee.email.toLowerCase());
    if (!contact) {
      return {
        contact_id: undefined,
        name: attendee.name || attendee.email,
        email: attendee.email || null,
        role: null,
        priority: "unknown",
        health_score: null,
        last_interaction: null,
        open_commitments: 0,
        recent_topics: [],
        relationship_trend: "unknown",
      };
    }

    const commitments = commitmentsByContact.get(contact.id) ?? [];
    const interactions = interactionsByContact.get(contact.id) ?? [];
    const health = healthByContact.get(contact.id) ?? [];

    return {
      contact_id: contact.id,
      name: contact.name,
      email: contact.email ?? attendee.email,
      role: contact.role ?? contact.relationship ?? null,
      priority: contact.priority,
      health_score: typeof contact.health_score === "number" ? roundToTenth(contact.health_score) : null,
      last_interaction: contact.last_interaction,
      open_commitments: commitments.length,
      recent_topics: summarizeRecentTopics(interactions),
      relationship_trend: computeRelationshipTrend(health),
    };
  });
}

function buildContextNotes(
  meeting: CalendarEvent,
  attendees: CalendarEvent["attendees"],
  briefing: AttendeeBriefingEntry[],
  priorMeetings: PriorMeetingRow[],
  decisionsByContact: Map<number, DecisionRow[]>,
  commitmentsByContact: Map<number, CommitmentSummaryRow[]>,
): string {
  const attendeeEmails = new Set(
    attendees.map((attendee) => attendee.email.toLowerCase()).filter((email) => email.length > 0),
  );
  const matchingMeetings = priorMeetings.filter((row) => isRelatedPriorMeeting(row, meeting, attendeeEmails)).slice(0, 2);

  const decisionSnippets = briefing
    .map((entry) => entry.contact_id != null ? decisionsByContact.get(entry.contact_id) ?? [] : [])
    .flat()
    .slice(0, 2)
    .map((row) => {
      const date = formatFriendlyDate(row.created_at);
      return `${date}: ${row.decision}${row.context ? ` (${row.context})` : ""}`;
    });

  const overdueCommitments = briefing
    .map((entry) => entry.contact_id != null ? commitmentsByContact.get(entry.contact_id) ?? [] : [])
    .flat()
    .filter((row) => row.status === "overdue")
    .slice(0, 2)
    .map((row) => row.commitment);

  const parts: string[] = [];
  if (matchingMeetings.length > 0) {
    const prior = matchingMeetings[0];
    const timestamp = readMeetingTimestamp(prior);
    parts.push(`Last related meeting: ${formatFriendlyDate(timestamp)} — ${prior.title ?? "Untitled meeting"}.`);
  }
  if (decisionSnippets.length > 0) {
    parts.push(`Recent decisions: ${decisionSnippets.join("; ")}.`);
  }
  if (overdueCommitments.length > 0) {
    parts.push(`Open items: ${overdueCommitments.join("; ")}.`);
  }

  return parts.join(" ").trim();
}

function buildMeetingRisks(
  meeting: CalendarEvent,
  briefing: AttendeeBriefingEntry[],
  backToBackMeetingIds: Set<string>,
  commitmentsByContact: Map<number, CommitmentSummaryRow[]>,
  healthByContact: Map<number, HealthHistoryRow[]>,
): RiskFlag[] {
  const risks: RiskFlag[] = [];

  if (backToBackMeetingIds.has(meeting.id)) {
    risks.push({
      type: "back_to_back",
      severity: "medium",
      message: "Less than 5 minutes between this meeting and an adjacent calendar block.",
    });
  }

  const unknownAttendees = briefing.filter((entry) => entry.priority === "unknown");
  if (unknownAttendees.length > 0) {
    risks.push({
      type: "no_prep",
      severity: "high",
      message: `No contact record for ${unknownAttendees.length} attendee${unknownAttendees.length === 1 ? "" : "s"}: ${unknownAttendees.map((entry) => entry.name).join(", ")}.`,
    });
  }

  const overdueAttendees = new Set<string>();
  for (const attendee of briefing) {
    const contactId = attendee.contact_id ?? null;
    if (contactId == null) {
      continue;
    }
    const overdue = (commitmentsByContact.get(contactId) ?? []).filter((row) => row.status === "overdue");
    if (overdue.length > 0) {
      overdueAttendees.add(attendee.name);
    }
  }
  if (overdueAttendees.size > 0) {
    risks.push({
      type: "overdue_commitment",
      severity: "high",
      message: `Overdue commitments exist for ${humanJoin(Array.from(overdueAttendees))}.`,
    });
  }

  const decliningContacts = briefing.filter((entry) => {
    if (entry.priority !== "critical" && entry.priority !== "high") {
      return false;
    }
    const contactId = entry.contact_id ?? null;
    if (contactId == null) {
      return false;
    }
    const health = healthByContact.get(contactId) ?? [];
    return computeRelationshipTrend(health) === "declining" && computeHealthDelta(health) <= -8;
  });
  if (decliningContacts.length > 0) {
    risks.push({
      type: "declining_health",
      severity: "medium",
      message: `Relationship health is declining for ${humanJoin(decliningContacts.map((entry) => entry.name))}.`,
    });
  }

  return risks;
}

function detectBackToBackMeetings(meetings: CalendarEvent[]): Set<string> {
  const flagged = new Set<string>();
  for (let index = 0; index < meetings.length; index += 1) {
    const current = meetings[index];
    if (!current) {
      continue;
    }

    const previous = meetings[index - 1];
    if (previous && minutesBetween(previous.end, current.start) < 5) {
      flagged.add(previous.id);
      flagged.add(current.id);
    }

    const next = meetings[index + 1];
    if (next && minutesBetween(current.end, next.start) < 5) {
      flagged.add(current.id);
      flagged.add(next.id);
    }
  }
  return flagged;
}

function summarizeRecentTopics(interactions: ContactInteractionRow[]): string[] {
  const counts = new Map<string, number>();
  for (const row of interactions) {
    for (const topic of extractTopicsFromMetadata(parseJsonRecord(row.metadata_json))) {
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 3)
    .map(([topic]) => topic);
}

function isRelatedPriorMeeting(
  row: PriorMeetingRow,
  meeting: CalendarEvent,
  attendeeEmails: Set<string>,
): boolean {
  const normalizedSubject = normalizeText(meeting.subject);
  const rowMetadata = parseJsonRecord(row.metadata_json);
  const priorSubject = normalizeText(row.title ?? "");
  if (priorSubject && priorSubject === normalizedSubject) {
    return true;
  }

  const priorAttendees = new Set(collectEmailAddresses(rowMetadata));
  for (const email of attendeeEmails) {
    if (priorAttendees.has(email)) {
      return true;
    }
  }

  return false;
}

function readMeetingTimestamp(row: PriorMeetingRow): string {
  const metadata = parseJsonRecord(row.metadata_json);
  const fromMetadata = collectStringValues(metadata, ["startAt", "start", "meetingTime"])[0];
  return fromMetadata ?? row.updated_at ?? row.created_at;
}

function computeRelationshipTrend(rows: HealthHistoryRow[]): "rising" | "stable" | "declining" | "unknown" {
  if (rows.length < 2) {
    return rows.length === 1 ? "stable" : "unknown";
  }

  const delta = computeHealthDelta(rows);
  if (delta >= 5) {
    return "rising";
  }
  if (delta <= -5) {
    return "declining";
  }
  return "stable";
}

function computeHealthDelta(rows: HealthHistoryRow[]): number {
  if (rows.length < 2) {
    return 0;
  }

  const latest = rows[0];
  const oldest = rows[rows.length - 1];
  if (!latest || !oldest) {
    return 0;
  }
  return latest.health_score - oldest.health_score;
}

function normalizeOverdueCommitments(db: Database.Database): void {
  db.prepare(`
    UPDATE commitments
    SET status = 'overdue',
        updated_at = CURRENT_TIMESTAMP
    WHERE status = 'open'
      AND deadline IS NOT NULL
      AND deadline < datetime('now')
  `).run();
}

function pruneOldPrepRows(db: Database.Database): void {
  db.prepare(`
    DELETE FROM tomorrow_prep
    WHERE prep_date < date('now', '-7 days')
  `).run();
}

function isSkippableMeeting(event: CalendarEvent): boolean {
  const subject = event.subject.toLowerCase();
  if (subject.includes("focus time")) {
    return true;
  }
  return minutesBetween(event.start, event.end) >= (23 * 60);
}

function extractTopicsFromMetadata(metadata: Record<string, unknown>): string[] {
  const texts = collectStringValues(metadata, ["subject", "title", "meetingSubject", "threadSubject", "topic"]);
  const phrases = new Set<string>();
  for (const text of texts) {
    const tokens = normalizeText(text)
      .split(/\s+/)
      .filter((token) => token.length >= 3 && !TOPIC_STOPWORDS.has(token));
    for (let index = 0; index < tokens.length - 1; index += 1) {
      const left = tokens[index];
      const right = tokens[index + 1];
      if (left && right) {
        phrases.add(`${left} ${right}`);
      }
    }
    for (const token of tokens) {
      if (token.length >= 5 || token.length === 3) {
        phrases.add(token);
      }
    }
  }
  return Array.from(phrases).slice(0, 5);
}

function collectStringValues(metadata: Record<string, unknown>, keys: string[]): string[] {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  const values: string[] = [];

  const visit = (value: unknown, key?: string): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item, key);
      }
      return;
    }
    if (typeof value === "string") {
      if (!key || wanted.has(key.toLowerCase())) {
        values.push(value);
      }
      return;
    }
    if (!value || typeof value !== "object") {
      return;
    }

    for (const [nestedKey, nestedValue] of Object.entries(value)) {
      if (wanted.has(nestedKey.toLowerCase())) {
        visit(nestedValue, nestedKey);
        continue;
      }
      visit(nestedValue);
    }
  };

  visit(metadata);
  return values;
}

function collectEmailAddresses(metadata: Record<string, unknown>): string[] {
  const emails = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item);
      }
      return;
    }
    if (typeof value === "string") {
      for (const match of value.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) {
        emails.add(match[0].toLowerCase());
      }
      return;
    }
    if (!value || typeof value !== "object") {
      return;
    }
    for (const nested of Object.values(value)) {
      visit(nested);
    }
  };
  visit(metadata);
  return Array.from(emails);
}

function parseJsonRecord(json: string | null): Record<string, unknown> {
  if (!json) {
    return {};
  }

  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function groupBy<T, TKey>(items: T[], keySelector: (item: T) => TKey): Map<TKey, T[]> {
  const grouped = new Map<TKey, T[]>();
  for (const item of items) {
    const key = keySelector(item);
    const bucket = grouped.get(key) ?? [];
    bucket.push(item);
    grouped.set(key, bucket);
  }
  return grouped;
}

function buildPlaceholders(length: number): string {
  return Array.from({ length }, () => "?").join(", ");
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatFriendlyDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 10);
  }
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function humanJoin(values: string[]): string {
  if (values.length <= 1) {
    return values[0] ?? "";
  }
  if (values.length === 2) {
    return `${values[0]} and ${values[1]}`;
  }
  return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function minutesBetween(start: string, end: string): number {
  const startDate = new Date(start);
  const endDate = new Date(end);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.abs(endDate.getTime() - startDate.getTime()) / 60_000;
}

function isCalendarEvent(value: unknown): value is CalendarEvent {
  return Boolean(
    value
      && typeof value === "object"
      && "id" in value
      && "subject" in value
      && "start" in value
      && "end" in value
      && "attendees" in value,
  );
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new Error(typeof signal.reason === "string" ? signal.reason : "Operation aborted.");
  }
}
