import type { CalendarAttendee, CalendarEvent } from "./calendar.js";
import type { ContactRecord } from "../store/work-context.js";
import { getContacts } from "../store/work-context.js";

export const MAX_SCOPED_ATTENDEES = 15;
export const LARGE_MEETING_ATTENDEE_THRESHOLD = 16;
export const VERY_LARGE_MEETING_ATTENDEE_THRESHOLD = 100;

export interface KnownAttendeeContact {
  id: number;
  name: string;
  email: string | null;
  priority?: ContactRecord["priority"];
  relationship?: string | null;
}

export interface ScopedAttendee {
  attendee: CalendarAttendee;
  contact: KnownAttendeeContact | null;
  isOrganizer: boolean;
  isExternal: boolean;
}

export interface AttendeeScopeResult {
  totalCount: number;
  relevant: ScopedAttendee[];
  omittedCount: number;
  largeMeeting: boolean;
  veryLargeMeeting: boolean;
}

interface ScopeMeetingAttendeesOptions {
  maxRelevant?: number;
  externalOnly?: boolean;
  knownContacts?: Map<string, KnownAttendeeContact>;
}

interface AttendeeCandidate extends ScopedAttendee {
  index: number;
}

function normalizeEmail(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? "";
}

function normalizeName(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? "";
}

function isExternalEmail(email: string): boolean {
  return email.length > 0
    && !email.endsWith("@microsoft.com")
    && !email.endsWith("@onmicrosoft.com");
}

function isLikelyRoomOrResource(attendee: CalendarAttendee): boolean {
  const haystack = `${normalizeName(attendee.name)} ${normalizeEmail(attendee.email)}`;
  return /(?:^|[\s._-])(room|resource|facility|boardroom|conf(?:erence)?|meetingroom|teamsroom)(?:$|[\s._-])/.test(haystack)
    || /(conference room|meeting room|teams room|resource account)/.test(haystack);
}

function isLikelyDistributionList(attendee: CalendarAttendee): boolean {
  const email = normalizeEmail(attendee.email);
  const localPart = email.includes("@") ? email.slice(0, email.indexOf("@")) : email;
  const haystack = `${normalizeName(attendee.name)} ${localPart}`;
  return /\b(dl|dist|distribution|listserv|newsletter|announce|alias)\b/.test(haystack)
    || /\b(all|everyone|team|group|staff|community)\b/.test(haystack);
}

function isManagerChainContact(contact: KnownAttendeeContact | null): boolean {
  const relationship = contact?.relationship?.toLowerCase() ?? "";
  return relationship.includes("report")
    || relationship.includes("manager")
    || relationship.includes("skip");
}

function getAttendeeScore(candidate: AttendeeCandidate): number {
  if (candidate.isOrganizer) return 10_000;
  if (isManagerChainContact(candidate.contact)) return 9_000;

  const priority = candidate.contact?.priority ?? null;
  if (priority === "critical") return 8_000;
  if (priority === "high") return 7_000;
  if (priority === "normal") return 6_000;
  if (priority === "low") return 5_000;
  if (candidate.contact) return 4_000;
  return 1_000;
}

function getFallbackName(attendee: CalendarAttendee): string {
  return attendee.name?.trim() || attendee.email?.trim() || "Attendee";
}

export function getKnownAttendeeMap(limit = 1000): Map<string, KnownAttendeeContact> {
  const contacts = getContacts({ limit });
  return new Map(
    contacts
      .filter((contact): contact is ContactRecord & { email: string } => typeof contact.email === "string" && contact.email.trim().length > 0)
      .map((contact) => [
        contact.email.toLowerCase(),
        {
          id: contact.id,
          name: contact.name,
          email: contact.email,
          priority: contact.priority,
          relationship: contact.relationship,
        } satisfies KnownAttendeeContact,
      ]),
  );
}

export function scopeMeetingAttendees(
  event: CalendarEvent,
  options: ScopeMeetingAttendeesOptions = {},
): AttendeeScopeResult {
  const maxRelevant = Math.max(1, options.maxRelevant ?? MAX_SCOPED_ATTENDEES);
  const knownContacts = options.knownContacts ?? getKnownAttendeeMap();
  const organizerEmail = normalizeEmail(event.organizerEmail);
  const organizerName = normalizeName(event.organizerName);
  const totalCount = event.attendees.length;
  const largeMeeting = totalCount >= LARGE_MEETING_ATTENDEE_THRESHOLD;
  const veryLargeMeeting = totalCount >= VERY_LARGE_MEETING_ATTENDEE_THRESHOLD;
  const deduped = new Set<string>();
  const candidates: AttendeeCandidate[] = [];

  for (const [index, attendee] of event.attendees.entries()) {
    const email = normalizeEmail(attendee.email);
    const name = normalizeName(attendee.name);
    const dedupKey = email || name;
    if (!dedupKey || deduped.has(dedupKey)) {
      continue;
    }
    deduped.add(dedupKey);

    const contact = email ? knownContacts.get(email) ?? null : null;
    const isOrganizer = (email.length > 0 && email === organizerEmail)
      || (!email && name.length > 0 && name === organizerName);
    const isExternal = email.length > 0 ? isExternalEmail(email) : false;

    if (options.externalOnly && !isExternal && !isOrganizer) {
      continue;
    }
    if ((isLikelyRoomOrResource(attendee) || isLikelyDistributionList(attendee)) && !isOrganizer && !contact) {
      continue;
    }
    if (largeMeeting && !isOrganizer && !contact) {
      continue;
    }

    candidates.push({
      attendee,
      contact,
      isOrganizer,
      isExternal,
      index,
    });
  }

  let relevant = [...candidates]
    .sort((left, right) => getAttendeeScore(right) - getAttendeeScore(left) || left.index - right.index)
    .slice(0, maxRelevant);

  if (relevant.length === 0) {
    relevant = event.attendees
      .filter((attendee) => {
        if (options.externalOnly && !isExternalEmail(normalizeEmail(attendee.email))) {
          return false;
        }
        return !isLikelyRoomOrResource(attendee) && !isLikelyDistributionList(attendee);
      })
      .slice(0, maxRelevant)
      .map((attendee, index) => ({
        attendee,
        contact: null,
        isOrganizer: false,
        isExternal: isExternalEmail(normalizeEmail(attendee.email)),
        index,
      }));
  }

  return {
    totalCount,
    relevant,
    omittedCount: Math.max(0, totalCount - relevant.length),
    largeMeeting,
    veryLargeMeeting,
  };
}

function formatAttendeeLabel(scoped: ScopedAttendee, includeEmail: boolean): string {
  const name = scoped.contact?.name?.trim() || getFallbackName(scoped.attendee);
  const email = normalizeEmail(scoped.attendee.email);
  if (includeEmail && email) {
    return `${name} <${email}>`;
  }
  return name;
}

export function formatScopedAttendeeSummary(
  event: CalendarEvent,
  options: ScopeMeetingAttendeesOptions & { includeEmail?: boolean } = {},
): string {
  const scoped = scopeMeetingAttendees(event, options);
  if (scoped.totalCount === 0) {
    return "";
  }

  const labels = scoped.relevant.map((entry) => formatAttendeeLabel(entry, options.includeEmail ?? false));
  if (scoped.veryLargeMeeting) {
    const keyLabels = labels.slice(0, 5);
    if (labels.length === 0) {
      return `Large meeting (${scoped.totalCount} attendees)`;
    }
    return `Large meeting (${scoped.totalCount} attendees). Key attendees: ${keyLabels.join(", ")}`;
  }

  if (labels.length === 0) {
    return `${scoped.totalCount} attendee${scoped.totalCount === 1 ? "" : "s"}`;
  }

  if (scoped.omittedCount > 0) {
    return `${labels.join(", ")} (+${scoped.omittedCount} others)`;
  }

  return labels.join(", ");
}
