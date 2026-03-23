import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCalendarEvent } from "./calendar.js";
import type { CalendarEvent } from "./calendar.js";

const fullRawEvent = {
  id: "event-abc-123",
  subject: "Team standup",
  start: { dateTime: "2024-01-15T09:00:00.0000000" },
  end: { dateTime: "2024-01-15T09:30:00.0000000" },
  attendees: [
    { emailAddress: { name: "Alice Smith", address: "alice@example.com" } },
    { emailAddress: { name: "Bob Jones", address: "bob@example.com" } },
  ],
  onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/abc" },
  location: { displayName: "Conference Room A" },
  bodyPreview: "Daily standup meeting",
  organizer: { emailAddress: { name: "Jonas Coenen", address: "jcoenen@microsoft.com" } },
  isOrganizer: true,
};

test("parseCalendarEvent maps all fields from a full Graph API response", () => {
  const event: CalendarEvent = parseCalendarEvent(fullRawEvent);
  assert.equal(event.id, "event-abc-123");
  assert.equal(event.subject, "Team standup");
  assert.equal(event.start, "2024-01-15T09:00:00.0000000");
  assert.equal(event.end, "2024-01-15T09:30:00.0000000");
  assert.equal(event.attendees.length, 2);
  assert.equal(event.attendees[0].name, "Alice Smith");
  assert.equal(event.attendees[0].email, "alice@example.com");
  assert.equal(event.attendees[1].name, "Bob Jones");
  assert.equal(event.teamsLink, "https://teams.microsoft.com/l/meetup-join/abc");
  assert.equal(event.location, "Conference Room A");
  assert.equal(event.bodyPreview, "Daily standup meeting");
  assert.equal(event.organizerName, "Jonas Coenen");
  assert.equal(event.organizerEmail, "jcoenen@microsoft.com");
  assert.equal(event.isOrganizer, true);
});

test("parseCalendarEvent returns null for optional absent fields", () => {
  const sparse = { id: "e1", subject: "Quick sync" };
  const event = parseCalendarEvent(sparse);
  assert.equal(event.teamsLink, null);
  assert.equal(event.location, null);
  assert.equal(event.bodyPreview, null);
  assert.equal(event.organizerName, null);
  assert.equal(event.organizerEmail, null);
  assert.equal(event.isOrganizer, false);
  assert.deepEqual(event.attendees, []);
});

test("parseCalendarEvent uses fallback subject when subject is absent", () => {
  const event = parseCalendarEvent({ id: "e2" });
  assert.equal(event.subject, "(No subject)");
});

test("parseCalendarEvent model shape has all required CalendarEvent fields", () => {
  const event: CalendarEvent = parseCalendarEvent(fullRawEvent);
  const keys: (keyof CalendarEvent)[] = [
    "id",
    "subject",
    "start",
    "end",
    "attendees",
    "teamsLink",
    "location",
    "bodyPreview",
    "organizerName",
    "organizerEmail",
    "isOrganizer",
  ];
  for (const key of keys) {
    assert.ok(key in event, `Missing field: ${key}`);
  }
});

test("parseCalendarEvent handles null onlineMeeting gracefully", () => {
  const event = parseCalendarEvent({ ...fullRawEvent, onlineMeeting: null });
  assert.equal(event.teamsLink, null);
});
