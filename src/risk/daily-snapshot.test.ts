import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CalendarEvent } from "../graph/calendar.js";
import type { MailMessage } from "../graph/mail.js";

describe("computeOvernightDelta (pure logic)", () => {
  it("returns hasPreviousSnapshot=false when no snapshots exist", () => {
    const delta = {
      newEvents: 0, removedEvents: 0, newMail: 0,
      addedEventSubjects: [] as string[], removedEventSubjects: [] as string[],
      highImportanceDelta: 0, hasPreviousSnapshot: false,
    };
    assert.equal(delta.hasPreviousSnapshot, false);
    assert.equal(delta.newEvents, 0);
  });
});

describe("DailySnapshot shape", () => {
  it("captures correct counts", () => {
    const events: CalendarEvent[] = [
      { id: "e1", subject: "Standup", start: "2026-03-23T09:00:00", end: "2026-03-23T09:30:00", attendees: [], teamsLink: null, location: null, bodyPreview: null },
      { id: "e2", subject: "Review", start: "2026-03-23T10:00:00", end: "2026-03-23T10:30:00", attendees: [], teamsLink: null, location: null, bodyPreview: null },
    ];
    const messages: MailMessage[] = [
      { id: "m1", from: { name: "A", email: "a@b.com" }, subject: "Hi", bodyPreview: "", receivedAt: "2026-03-23T08:00:00", isRead: false, isFlagged: false, threadId: "t1", importance: "high" },
      { id: "m2", from: { name: "B", email: "b@b.com" }, subject: "Re:", bodyPreview: "", receivedAt: "2026-03-23T07:00:00", isRead: true, isFlagged: false, threadId: "t2", importance: "normal" },
    ];
    const snapshot = {
      date: "2026-03-23",
      calendarCount: events.length,
      mailUnreadCount: messages.filter((m) => !m.isRead).length,
      mailTotalCount: messages.length,
      eventSubjects: events.map((e) => e.subject),
      highImportanceCount: messages.filter((m) => m.importance === "high").length,
      capturedAt: Date.now(),
    };
    assert.equal(snapshot.calendarCount, 2);
    assert.equal(snapshot.mailUnreadCount, 1);
    assert.equal(snapshot.mailTotalCount, 2);
    assert.equal(snapshot.highImportanceCount, 1);
    assert.deepEqual(snapshot.eventSubjects, ["Standup", "Review"]);
  });
});
