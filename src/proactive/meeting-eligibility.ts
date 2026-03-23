import type { CalendarAttendee, CalendarEvent } from "../graph/calendar.js";

export const INTERNAL_EMAIL_DOMAIN = "microsoft.com";

function normalizeEmail(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? "";
}

function normalizeDomain(value: string | null | undefined): string {
  return value?.trim().toLowerCase().replace(/^@+/, "") ?? "";
}

export function getEmailDomain(email: string | null | undefined): string | null {
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf("@");
  if (at < 0 || at === normalized.length - 1) {
    return null;
  }
  return normalized.slice(at + 1);
}

export function isInternalEmail(email: string | null | undefined, internalDomain = INTERNAL_EMAIL_DOMAIN): boolean {
  const domain = getEmailDomain(email);
  return domain !== null && domain === normalizeDomain(internalDomain);
}

export function getExternalAttendees(
  event: CalendarEvent,
  internalDomain = INTERNAL_EMAIL_DOMAIN,
): CalendarAttendee[] {
  return event.attendees.filter((attendee) => attendee.email && !isInternalEmail(attendee.email, internalDomain));
}

export function hasExternalAttendees(event: CalendarEvent, internalDomain = INTERNAL_EMAIL_DOMAIN): boolean {
  return getExternalAttendees(event, internalDomain).length > 0;
}

export function isInternalOnlyMeeting(event: CalendarEvent, internalDomain = INTERNAL_EMAIL_DOMAIN): boolean {
  const attendeesWithEmail = event.attendees.filter((attendee) => attendee.email?.trim());
  return attendeesWithEmail.length > 0
    && attendeesWithEmail.every((attendee) => isInternalEmail(attendee.email, internalDomain));
}

export function isUserCreatedMeeting(event: CalendarEvent): boolean {
  return event.isOrganizer === true;
}
