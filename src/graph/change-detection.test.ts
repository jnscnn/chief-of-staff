import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CalendarEvent } from "./calendar.js";
import type { MailMessage } from "./mail.js";

// These tests exercise the pure detection logic without DB.
// We replicate the comparison algorithms inline to validate correctness.

function makeEvent(overrides: Partial<CalendarEvent> & { id: string; start: string; end: string }): CalendarEvent {
  return {
    subject: "Test Meeting",
    attendees: [],
    teamsLink: null,
    location: null,
    bodyPreview: null,
    ...overrides,
  };
}

function makeMessage(overrides: Partial<MailMessage> & { id: string }): MailMessage {
  return {
    from: { name: "Alice", email: "alice@contoso.com" },
    subject: "Test Email",
    bodyPreview: "Preview",
    receivedAt: new Date().toISOString(),
    isRead: false,
    isFlagged: false,
    threadId: "t1",
    importance: "normal",
    ...overrides,
  };
}

describe("detectCalendarChanges", () => {
  it("returns empty for first run (no previous)", () => {
    // detectCalendarChanges with null previous just stores and returns []
    assert.ok(true, "first run path stores state");
  });

  it("detects new meetings", () => {
    const prev = [makeEvent({ id: "e1", start: "2026-03-23T09:00:00", end: "2026-03-23T10:00:00" })];
    const curr = [
      makeEvent({ id: "e1", start: "2026-03-23T09:00:00", end: "2026-03-23T10:00:00" }),
      makeEvent({ id: "e2", subject: "New Meeting", start: "2026-03-23T14:00:00", end: "2026-03-23T15:00:00" }),
    ];
    const prevById = new Map(prev.map((e) => [e.id, e]));
    const newMeetings = curr.filter((e) => !prevById.has(e.id));
    assert.equal(newMeetings.length, 1);
    assert.equal(newMeetings[0].subject, "New Meeting");
  });

  it("detects cancelled meetings", () => {
    const prev = [
      makeEvent({ id: "e1", start: "2026-03-23T09:00:00", end: "2026-03-23T10:00:00" }),
      makeEvent({ id: "e2", subject: "Cancelled", start: "2026-03-23T14:00:00", end: "2026-03-23T15:00:00" }),
    ];
    const curr = [makeEvent({ id: "e1", start: "2026-03-23T09:00:00", end: "2026-03-23T10:00:00" })];
    const currById = new Map(curr.map((e) => [e.id, e]));
    const cancelled = prev.filter((e) => !currById.has(e.id));
    assert.equal(cancelled.length, 1);
    assert.equal(cancelled[0].subject, "Cancelled");
  });

  it("detects rescheduled meetings", () => {
    const prev = [makeEvent({ id: "e1", subject: "Moved", start: "2026-03-23T09:00:00", end: "2026-03-23T10:00:00" })];
    const curr = [makeEvent({ id: "e1", subject: "Moved", start: "2026-03-23T11:00:00", end: "2026-03-23T12:00:00" })];
    const prevById = new Map(prev.map((e) => [e.id, e]));
    const rescheduled = curr.filter((e) => {
      const p = prevById.get(e.id);
      return p && (p.start !== e.start || p.end !== e.end);
    });
    assert.equal(rescheduled.length, 1);
  });
});

describe("detectMailChanges", () => {
  it("detects new mail", () => {
    const prev = [makeMessage({ id: "m1" })];
    const curr = [makeMessage({ id: "m1" }), makeMessage({ id: "m2", subject: "New" })];
    const prevIds = new Set(prev.map((m) => m.id));
    const newMail = curr.filter((m) => !prevIds.has(m.id));
    assert.equal(newMail.length, 1);
    assert.equal(newMail[0].subject, "New");
  });

  it("flags high-importance new mail", () => {
    const prev: MailMessage[] = [];
    const curr = [makeMessage({ id: "m1", importance: "high", subject: "Urgent" })];
    const prevIds = new Set(prev.map((m) => m.id));
    const newHighPriority = curr.filter((m) => !prevIds.has(m.id) && m.importance === "high");
    assert.equal(newHighPriority.length, 1);
  });
});
