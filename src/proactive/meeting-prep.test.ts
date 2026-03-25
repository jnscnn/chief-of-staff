import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CalendarEvent } from "../graph/calendar.js";
import { ensureMeetingNudgeTable, formatMeetingPrepNotification, markNudgesSent, scanForMeetingPrepNudges } from "./meeting-prep.js";

function makeEvent(overrides: Partial<CalendarEvent> & { id: string; start: string; end: string }): CalendarEvent {
  return {
    subject: "Customer Review",
    attendees: [{ name: "External", email: "ext@contoso.com" }],
    teamsLink: null,
    location: null,
    bodyPreview: null,
    organizerName: null,
    organizerEmail: null,
    isOrganizer: false,
    ...overrides,
  };
}

describe("meeting prep nudge logic", () => {
  it("stages a 24h nudge for external meetings in the live window", () => {
    ensureMeetingNudgeTable();
    const start = new Date(Date.now() + 22 * 60 * 60_000).toISOString();
    const end = new Date(Date.now() + 23 * 60 * 60_000).toISOString();

    const nudges = scanForMeetingPrepNudges([makeEvent({ id: `meeting-prep-24h-${Date.now()}`, start, end })]);

    assert.equal(nudges.length, 1);
    assert.equal(nudges[0]?.nudgeType, "24h");
    assert.match(nudges[0]?.message ?? "", /Context/i);
    assert.match(nudges[0]?.message ?? "", /open items/i);
  });

  it("includes the meeting packet in the 1h notification", () => {
    ensureMeetingNudgeTable();
    const start = new Date(Date.now() + 50 * 60_000).toISOString();
    const end = new Date(Date.now() + 110 * 60_000).toISOString();

    const nudges = scanForMeetingPrepNudges([makeEvent({ id: `meeting-prep-1h-${Date.now()}`, start, end })]);

    assert.equal(nudges.length, 1);
    assert.equal(nudges[0]?.nudgeType, "1h");
    assert.match(formatMeetingPrepNotification(nudges[0]!), /Meeting Packet/i);
  });

  it("skips internal-only meetings", () => {
    ensureMeetingNudgeTable();
    const nudges = scanForMeetingPrepNudges([makeEvent({
      id: `meeting-prep-internal-${Date.now()}`,
      start: new Date(Date.now() + 22 * 60 * 60_000).toISOString(),
      end: new Date(Date.now() + 23 * 60 * 60_000).toISOString(),
      attendees: [{ name: "Colleague", email: "colleague@microsoft.com" }],
    })]);

    assert.equal(nudges.length, 0);
  });

  it("skips meetings the user created", () => {
    ensureMeetingNudgeTable();
    const nudges = scanForMeetingPrepNudges([makeEvent({
      id: `meeting-prep-self-${Date.now()}`,
      start: new Date(Date.now() + 22 * 60 * 60_000).toISOString(),
      end: new Date(Date.now() + 23 * 60 * 60_000).toISOString(),
      organizerEmail: "jcoenen@microsoft.com",
      isOrganizer: true,
    })]);

    assert.equal(nudges.length, 0);
  });

  it("skips past events", () => {
    ensureMeetingNudgeTable();
    const nudges = scanForMeetingPrepNudges([makeEvent({
      id: `meeting-prep-past-${Date.now()}`,
      start: new Date(Date.now() - 60 * 60_000).toISOString(),
      end: new Date(Date.now() - 30 * 60_000).toISOString(),
    })]);

    assert.equal(nudges.length, 0);
  });

  it("deduplicates nudges per event and nudge type", () => {
    ensureMeetingNudgeTable();
    const event = makeEvent({
      id: `meeting-prep-dedup-${Date.now()}`,
      start: new Date(Date.now() + 22 * 60 * 60_000).toISOString(),
      end: new Date(Date.now() + 23 * 60 * 60_000).toISOString(),
    });

    const firstPass = scanForMeetingPrepNudges([event]);
    markNudgesSent(firstPass);
    const secondPass = scanForMeetingPrepNudges([event]);

    assert.equal(firstPass.length, 1);
    assert.equal(secondPass.length, 0);
  });

  it("summarizes very large attendee lists", () => {
    ensureMeetingNudgeTable();
    const attendees = Array.from({ length: 120 }, (_, index) => ({
      name: `Guest ${index + 1}`,
      email: `guest${index + 1}@example.com`,
    }));
    const nudges = scanForMeetingPrepNudges([makeEvent({
      id: `meeting-prep-large-${Date.now()}`,
      start: new Date(Date.now() + 22 * 60 * 60_000).toISOString(),
      end: new Date(Date.now() + 23 * 60 * 60_000).toISOString(),
      attendees,
    })]);

    assert.equal(nudges.length, 1);
    assert.match(nudges[0]?.message ?? "", /Large meeting \(120 attendees\)/);
    assert.doesNotMatch(nudges[0]?.message ?? "", /Guest 25/);
  });
});
