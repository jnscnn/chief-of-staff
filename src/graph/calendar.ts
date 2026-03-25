import { getDb } from "../store/db.js";
import { getAccessToken } from "./auth.js";
import { publishDashboardEvent } from "../api/dashboard-stream.js";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";
const CALENDAR_CACHE_KEY = "today-and-7days";

export interface CalendarAttendee {
  name: string;
  email: string;
  responseStatus?: CalendarResponseStatus;
}

export type CalendarResponseStatus =
  | "accepted"
  | "tentative"
  | "declined"
  | "none"
  | "organizer"
  | "unknown";

export interface CalendarEvent {
  id: string;
  subject: string;
  start: string;
  end: string;
  attendees: CalendarAttendee[];
  teamsLink: string | null;
  location: string | null;
  bodyPreview: string | null;
  organizerName?: string | null;
  organizerEmail?: string | null;
  isOrganizer?: boolean;
  responseStatus?: CalendarResponseStatus;
}

interface RawAttendee {
  emailAddress?: { name?: string; address?: string };
  status?: { response?: string | null } | null;
}

interface RawEvent {
  id?: string;
  subject?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  attendees?: RawAttendee[];
  onlineMeeting?: { joinUrl?: string } | null;
  location?: { displayName?: string } | null;
  bodyPreview?: string | null;
  organizer?: { emailAddress?: { name?: string; address?: string } } | null;
  isOrganizer?: boolean | null;
  responseStatus?: { response?: string | null } | null;
}

function normalizeResponseStatus(value: string | null | undefined): CalendarResponseStatus {
  const normalized = value?.trim().toLowerCase();
  switch (normalized) {
    case "accepted":
    case "tentativelyaccepted":
    case "tentative":
      return normalized.startsWith("tentative") ? "tentative" : "accepted";
    case "declined":
      return "declined";
    case "none":
    case "notresponded":
      return "none";
    case "organizer":
      return "organizer";
    default:
      return "unknown";
  }
}

export function parseCalendarEvent(raw: RawEvent): CalendarEvent {
  const isOrganizer = raw.isOrganizer ?? false;
  return {
    id: raw.id ?? "",
    subject: raw.subject ?? "(No subject)",
    start: raw.start?.dateTime ?? "",
    end: raw.end?.dateTime ?? "",
    attendees: (raw.attendees ?? []).map((a) => ({
      name: a.emailAddress?.name ?? "",
      email: a.emailAddress?.address ?? "",
      responseStatus: normalizeResponseStatus(a.status?.response),
    })),
    teamsLink: raw.onlineMeeting?.joinUrl ?? null,
    location: raw.location?.displayName ?? null,
    bodyPreview: raw.bodyPreview ?? null,
    organizerName: raw.organizer?.emailAddress?.name ?? null,
    organizerEmail: raw.organizer?.emailAddress?.address ?? null,
    isOrganizer,
    responseStatus: isOrganizer ? "organizer" : normalizeResponseStatus(raw.responseStatus?.response),
  };
}

async function fetchCalendarRange(startIso: string, endIso: string): Promise<CalendarEvent[]> {
  const token = await getAccessToken();
  const url = new URL(`${GRAPH_BASE}/me/calendarView`);
  url.searchParams.set("startDateTime", startIso);
  url.searchParams.set("endDateTime", endIso);
  url.searchParams.set(
    "$select",
    "id,subject,start,end,attendees,responseStatus,onlineMeeting,location,bodyPreview,organizer,isOrganizer",
  );
  url.searchParams.set("$top", "100");
  url.searchParams.set("$orderby", "start/dateTime asc");

  const resp = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) {
    throw new Error(`Graph calendar fetch failed: HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { value?: RawEvent[] };
  return (data.value ?? []).map(parseCalendarEvent);
}

export async function fetchTodaysEvents(): Promise<CalendarEvent[]> {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return fetchCalendarRange(start.toISOString(), end.toISOString());
}

export async function fetchUpcomingMeetings(hoursAhead: number): Promise<CalendarEvent[]> {
  const start = new Date();
  const end = new Date(start.getTime() + hoursAhead * 60 * 60_000);
  return fetchCalendarRange(start.toISOString(), end.toISOString());
}

export function cacheCalendarEvents(events: CalendarEvent[]): void {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO graph_calendar_cache (id, data, fetched_at) VALUES (?, ?, ?)`,
  ).run(CALENDAR_CACHE_KEY, JSON.stringify(events), Date.now());
  publishDashboardEvent("calendar_update", {
    eventCount: events.length,
  });
}

export function getCachedCalendarEvents(): CalendarEvent[] | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT data FROM graph_calendar_cache WHERE id = ?`)
    .get(CALENDAR_CACHE_KEY) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as CalendarEvent[]) : null;
}
