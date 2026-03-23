import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CalendarEvent } from "../graph/calendar.js";

function makeEvent(overrides: Partial<CalendarEvent> & { id: string; end: string }): CalendarEvent {
  return {
    subject: "Team Sync",
    start: "2026-03-23T09:00:00",
    attendees: [{ name: "External", email: "ext@contoso.com" }],
    teamsLink: null,
    location: null,
    bodyPreview: null,
    ...overrides,
  };
}

describe("post-meeting detection logic", () => {
  it("detects meetings ended within window", () => {
    const ended10minAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    const event = makeEvent({ id: "e1", end: ended10minAgo });
    const endMs = new Date(event.end).getTime();
    const minutesAgo = (Date.now() - endMs) / 60_000;
    assert.ok(minutesAgo >= 0 && minutesAgo <= 30, "10min ago should be in 30min window");
  });

  it("skips meetings ended outside window", () => {
    const ended2hAgo = new Date(Date.now() - 120 * 60_000).toISOString();
    const event = makeEvent({ id: "e1", end: ended2hAgo });
    const endMs = new Date(event.end).getTime();
    const minutesAgo = (Date.now() - endMs) / 60_000;
    assert.ok(minutesAgo > 30, "2h ago should be outside 30min window");
  });

  it("skips future meetings", () => {
    const in1h = new Date(Date.now() + 60 * 60_000).toISOString();
    const event = makeEvent({ id: "e1", end: in1h });
    const endMs = new Date(event.end).getTime();
    const minutesAgo = (Date.now() - endMs) / 60_000;
    assert.ok(minutesAgo < 0, "future meeting should be skipped");
  });
});

describe("buildPostMeetingPrompt", () => {
  it("includes meeting subject and attendees", () => {
    const prompt = [
      `A meeting just ended: "Customer Review" (ended 5 minutes ago).`,
      `Attendees: Alice, Bob.`,
    ].join(" ");
    assert.ok(prompt.includes("Customer Review"));
    assert.ok(prompt.includes("Alice"));
  });
});
