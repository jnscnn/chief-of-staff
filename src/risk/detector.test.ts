import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { detectBackToBackMeetings, detectUnansweredHighPriorityMail, detectMeetingsWithoutPrep, runAllRiskDetectors } from "./detector.js";
import type { CalendarEvent } from "../graph/calendar.js";
import type { MailMessage } from "../graph/mail.js";

function makeEvent(overrides: Partial<CalendarEvent> & { start: string; end: string }): CalendarEvent {
  return {
    id: overrides.id ?? "evt-1",
    subject: overrides.subject ?? "Test Meeting",
    start: overrides.start,
    end: overrides.end,
    attendees: overrides.attendees ?? [],
    teamsLink: overrides.teamsLink ?? null,
    location: overrides.location ?? null,
    bodyPreview: overrides.bodyPreview ?? null,
  };
}

function makeMessage(overrides: Partial<MailMessage>): MailMessage {
  return {
    id: overrides.id ?? "msg-1",
    from: overrides.from ?? { name: "Alice", email: "alice@contoso.com" },
    subject: overrides.subject ?? "Test Email",
    bodyPreview: overrides.bodyPreview ?? "Preview text",
    receivedAt: overrides.receivedAt ?? new Date().toISOString(),
    isRead: overrides.isRead ?? false,
    isFlagged: overrides.isFlagged ?? false,
    threadId: overrides.threadId ?? "thread-1",
    importance: overrides.importance ?? "normal",
  };
}

describe("detectBackToBackMeetings", () => {
  it("flags meetings with less than 15min gap", () => {
    const events = [
      makeEvent({ id: "e1", subject: "Meeting A", start: "2026-03-23T09:00:00", end: "2026-03-23T09:30:00" }),
      makeEvent({ id: "e2", subject: "Meeting B", start: "2026-03-23T09:35:00", end: "2026-03-23T10:00:00" }),
    ];
    const flags = detectBackToBackMeetings(events);
    assert.equal(flags.length, 1);
    assert.equal(flags[0].type, "back-to-back");
    assert.ok(flags[0].summary.includes("Meeting A"));
    assert.ok(flags[0].summary.includes("Meeting B"));
  });

  it("does not flag meetings with 15min+ buffer", () => {
    const events = [
      makeEvent({ id: "e1", subject: "Meeting A", start: "2026-03-23T09:00:00", end: "2026-03-23T09:30:00" }),
      makeEvent({ id: "e2", subject: "Meeting B", start: "2026-03-23T09:45:00", end: "2026-03-23T10:15:00" }),
    ];
    const flags = detectBackToBackMeetings(events);
    assert.equal(flags.length, 0);
  });

  it("flags overlapping meetings as high severity", () => {
    const events = [
      makeEvent({ id: "e1", subject: "Meeting A", start: "2026-03-23T09:00:00", end: "2026-03-23T10:00:00" }),
      makeEvent({ id: "e2", subject: "Meeting B", start: "2026-03-23T09:30:00", end: "2026-03-23T10:30:00" }),
    ];
    const flags = detectBackToBackMeetings(events);
    assert.equal(flags.length, 1);
    assert.equal(flags[0].severity, "high");
  });
});

describe("detectUnansweredHighPriorityMail", () => {
  it("flags high-importance unread mail older than threshold", () => {
    const old = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
    const messages = [
      makeMessage({ id: "m1", importance: "high", isRead: false, receivedAt: old }),
    ];
    const flags = detectUnansweredHighPriorityMail(messages, 24);
    assert.equal(flags.length, 1);
    assert.equal(flags[0].type, "unanswered-email");
  });

  it("does not flag read high-importance mail", () => {
    const old = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
    const messages = [
      makeMessage({ id: "m1", importance: "high", isRead: true, receivedAt: old }),
    ];
    const flags = detectUnansweredHighPriorityMail(messages, 24);
    assert.equal(flags.length, 0);
  });

  it("does not flag normal-importance unread mail", () => {
    const old = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
    const messages = [
      makeMessage({ id: "m1", importance: "normal", isRead: false, receivedAt: old }),
    ];
    const flags = detectUnansweredHighPriorityMail(messages, 24);
    assert.equal(flags.length, 0);
  });
});

describe("detectMeetingsWithoutPrep", () => {
  it("flags external meetings in next 24h with no body", () => {
    const in4h = new Date(Date.now() + 4 * 60 * 60_000).toISOString();
    const in5h = new Date(Date.now() + 5 * 60 * 60_000).toISOString();
    const events = [
      makeEvent({
        id: "e1",
        subject: "Customer Review",
        start: in4h,
        end: in5h,
        attendees: [{ name: "External", email: "ext@contoso.com" }],
        bodyPreview: "",
      }),
    ];
    const flags = detectMeetingsWithoutPrep(events, true);
    assert.equal(flags.length, 1);
    assert.equal(flags[0].type, "no-prep");
  });

  it("skips internal-only meetings when externalOnly is true", () => {
    const in4h = new Date(Date.now() + 4 * 60 * 60_000).toISOString();
    const in5h = new Date(Date.now() + 5 * 60 * 60_000).toISOString();
    const events = [
      makeEvent({
        id: "e1",
        subject: "Team Standup",
        start: in4h,
        end: in5h,
        attendees: [{ name: "Colleague", email: "colleague@microsoft.com" }],
        bodyPreview: "",
      }),
    ];
    const flags = detectMeetingsWithoutPrep(events, true);
    assert.equal(flags.length, 0);
  });
});

describe("runAllRiskDetectors", () => {
  it("returns empty array for null inputs", () => {
    const flags = runAllRiskDetectors(null, null);
    assert.equal(flags.length, 0);
  });

  it("sorts by severity (high first)", () => {
    const events = [
      makeEvent({ id: "e1", subject: "A", start: "2026-03-23T09:00:00", end: "2026-03-23T10:00:00" }),
      makeEvent({ id: "e2", subject: "B", start: "2026-03-23T09:30:00", end: "2026-03-23T10:30:00" }),
    ];
    const old = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
    const messages = [
      makeMessage({ id: "m1", importance: "high", isRead: false, receivedAt: old }),
    ];
    const flags = runAllRiskDetectors(events, messages);
    assert.ok(flags.length >= 2);
    assert.equal(flags[0].severity, "high");
  });
});
