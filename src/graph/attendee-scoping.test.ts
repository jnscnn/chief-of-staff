import assert from "node:assert/strict";
import { test } from "node:test";
import { formatScopedAttendeeSummary, scopeMeetingAttendees } from "./attendee-scoping.js";
import type { CalendarEvent } from "./calendar.js";

function makeEvent(attendees: CalendarEvent["attendees"]): CalendarEvent {
  return {
    id: "event-1",
    subject: "Large review",
    start: "2026-07-30T10:00:00",
    end: "2026-07-30T11:00:00",
    attendees,
    teamsLink: null,
    location: null,
    bodyPreview: null,
    organizerName: "Jonas Coenen",
    organizerEmail: "jcoenen@microsoft.com",
    isOrganizer: false,
  };
}

test("scopeMeetingAttendees keeps organizer and known contacts for large meetings", () => {
  const attendees = [
    { name: "Jonas Coenen", email: "jcoenen@microsoft.com" },
    { name: "Alicia", email: "alicia@contoso.com" },
    { name: "Direct Report", email: "report@microsoft.com" },
    { name: "Conf Room 19", email: "confroom19@microsoft.com" },
    { name: "All Hands DL", email: "all-hands-dl@microsoft.com" },
    ...Array.from({ length: 15 }, (_, index) => ({
      name: `Guest ${index + 1}`,
      email: `guest${index + 1}@example.com`,
    })),
  ];
  const knownContacts = new Map([
    ["alicia@contoso.com", { id: 1, name: "Alicia", email: "alicia@contoso.com", priority: "high" as const }],
    ["report@microsoft.com", { id: 2, name: "Direct Report", email: "report@microsoft.com", relationship: "direct report" }],
  ]);

  const scoped = scopeMeetingAttendees(makeEvent(attendees), { knownContacts });

  assert.deepEqual(
    scoped.relevant.map((entry) => entry.attendee.email),
    ["jcoenen@microsoft.com", "report@microsoft.com", "alicia@contoso.com"],
  );
  assert.equal(scoped.omittedCount, attendees.length - 3);
});

test("formatScopedAttendeeSummary collapses very large meetings", () => {
  const attendees = [
    { name: "Jonas Coenen", email: "jcoenen@microsoft.com" },
    { name: "Alicia", email: "alicia@contoso.com" },
    ...Array.from({ length: 125 }, (_, index) => ({
      name: `Guest ${index + 1}`,
      email: `guest${index + 1}@example.com`,
    })),
  ];
  const knownContacts = new Map([
    ["alicia@contoso.com", { id: 1, name: "Alicia", email: "alicia@contoso.com", priority: "high" as const }],
  ]);

  const summary = formatScopedAttendeeSummary(makeEvent(attendees), { knownContacts });

  assert.match(summary, /^Large meeting \(127 attendees\)\./);
  assert.match(summary, /Jonas Coenen/);
  assert.match(summary, /Alicia/);
  assert.doesNotMatch(summary, /Guest 25/);
});
