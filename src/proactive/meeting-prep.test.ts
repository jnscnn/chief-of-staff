import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CalendarEvent } from "../graph/calendar.js";

// Test the pure logic of nudge scanning (time window detection)

function makeEvent(overrides: Partial<CalendarEvent> & { id: string; start: string; end: string }): CalendarEvent {
  return {
    subject: "Customer Review",
    attendees: [{ name: "External", email: "ext@contoso.com" }],
    teamsLink: null,
    location: null,
    bodyPreview: null,
    ...overrides,
  };
}

describe("meeting prep nudge logic", () => {
  it("identifies meetings within 24h window as nudge candidates", () => {
    const in22h = new Date(Date.now() + 22 * 60 * 60_000).toISOString();
    const in23h = new Date(Date.now() + 23 * 60 * 60_000).toISOString();
    const event = makeEvent({ id: "e1", start: in22h, end: in23h });

    const hoursUntil = (new Date(event.start).getTime() - Date.now()) / (60 * 60_000);
    const is24hWindow = hoursUntil <= 25 && hoursUntil > 2;
    assert.ok(is24hWindow, "22h ahead should be in 24h nudge window");
  });

  it("identifies meetings within 1h window as nudge candidates", () => {
    const in50min = new Date(Date.now() + 50 * 60_000).toISOString();
    const in110min = new Date(Date.now() + 110 * 60_000).toISOString();
    const event = makeEvent({ id: "e1", start: in50min, end: in110min });

    const hoursUntil = (new Date(event.start).getTime() - Date.now()) / (60 * 60_000);
    const is1hWindow = hoursUntil <= 1.5 && hoursUntil > 0.5;
    assert.ok(is1hWindow, "50min ahead should be in 1h nudge window");
  });

  it("skips internal-only meetings", () => {
    const event = makeEvent({
      id: "e1",
      start: new Date(Date.now() + 22 * 60 * 60_000).toISOString(),
      end: new Date(Date.now() + 23 * 60 * 60_000).toISOString(),
      attendees: [{ name: "Colleague", email: "colleague@microsoft.com" }],
    });

    const hasExternal = event.attendees.some((a) => !a.email.endsWith("@microsoft.com"));
    assert.equal(hasExternal, false, "internal-only meeting should be skipped");
  });

  it("skips past events", () => {
    const event = makeEvent({
      id: "e1",
      start: new Date(Date.now() - 60 * 60_000).toISOString(),
      end: new Date(Date.now() - 30 * 60_000).toISOString(),
    });

    const hoursUntil = (new Date(event.start).getTime() - Date.now()) / (60 * 60_000);
    assert.ok(hoursUntil < 0, "past event should be skipped");
  });
});
