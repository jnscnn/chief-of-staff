import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CalendarEvent } from "../graph/calendar.js";
import { createAutomationProposal, linkAutomationProposalEntity, upsertEntityCatalogRecord } from "../store/db.js";
import {
  buildPostMeetingDraftSourceKey,
  buildPostMeetingPrompt,
  detectEndedMeetings,
  ensurePostMeetingTable,
  hasExistingFollowUpDraftProposal,
  markMeetingsProcessed,
  type EndedMeeting,
} from "./post-meeting.js";

function makeEvent(overrides: Partial<CalendarEvent> & { id: string; end: string }): CalendarEvent {
  return {
    subject: "Team Sync",
    start: "2026-03-23T09:00:00",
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

describe("post-meeting detection logic", () => {
  it("detects meetings ended within window", () => {
    ensurePostMeetingTable();
    const event = makeEvent({ id: `post-meeting-window-${Date.now()}`, end: new Date(Date.now() - 10 * 60_000).toISOString() });
    const detected = detectEndedMeetings([event]);
    assert.equal(detected.length, 1);
  });

  it("skips meetings ended outside window", () => {
    ensurePostMeetingTable();
    const event = makeEvent({ id: `post-meeting-late-${Date.now()}`, end: new Date(Date.now() - 120 * 60_000).toISOString() });
    const detected = detectEndedMeetings([event]);
    assert.equal(detected.length, 0);
  });

  it("skips future meetings", () => {
    ensurePostMeetingTable();
    const event = makeEvent({ id: `post-meeting-future-${Date.now()}`, end: new Date(Date.now() + 60 * 60_000).toISOString() });
    const detected = detectEndedMeetings([event]);
    assert.equal(detected.length, 0);
  });

  it("skips internal-only meetings", () => {
    ensurePostMeetingTable();
    const detected = detectEndedMeetings([makeEvent({
      id: `post-meeting-internal-${Date.now()}`,
      end: new Date(Date.now() - 10 * 60_000).toISOString(),
      attendees: [{ name: "Colleague", email: "colleague@microsoft.com" }],
    })]);
    assert.equal(detected.length, 0);
  });

  it("deduplicates processed meetings across reruns", () => {
    ensurePostMeetingTable();
    const event = makeEvent({
      id: `post-meeting-processed-${Date.now()}`,
      end: new Date(Date.now() - 10 * 60_000).toISOString(),
    });

    const firstPass = detectEndedMeetings([event]);
    markMeetingsProcessed(firstPass);
    const secondPass = detectEndedMeetings([event]);

    assert.equal(firstPass.length, 1);
    assert.equal(secondPass.length, 0);
  });

  it("skips meetings with an existing follow-up draft proposal", () => {
    ensurePostMeetingTable();
    const eventId = `post-meeting-proposal-${Date.now()}`;
    const proposalId = createAutomationProposal({
      kind: "email",
      action: "create_draft",
      title: "Follow-up",
      summary: "Queued follow-up draft",
      dedupKey: `email:create_draft:meeting-${eventId}`,
    });
    const emailEntity = upsertEntityCatalogRecord({
      canonicalId: `email:v1:${eventId}`,
      entityType: "email",
      sourceSystem: "outlook",
      sourceKey: buildPostMeetingDraftSourceKey(eventId),
      title: "Follow-up draft",
      summary: "Queued follow-up draft",
    });
    linkAutomationProposalEntity({ proposalId, canonicalEntityId: emailEntity.canonicalId, entityRole: "target" });

    assert.equal(hasExistingFollowUpDraftProposal(eventId), true);
    const detected = detectEndedMeetings([makeEvent({
      id: eventId,
      end: new Date(Date.now() - 10 * 60_000).toISOString(),
    })]);
    assert.equal(detected.length, 0);
  });
});

describe("buildPostMeetingPrompt", () => {
  it("includes pipeline, dedup, and gating instructions", () => {
    const endedMeeting: EndedMeeting = {
      event: makeEvent({
        id: "meeting-123",
        subject: "Customer Review",
        start: "2026-03-23T09:00:00",
        end: "2026-03-23T10:00:00",
        attendees: [
          { name: "Alice", email: "alice@example.com" },
          { name: "Bob", email: "bob@microsoft.com" },
        ],
        location: "Teams",
        bodyPreview: "Discuss rollout risks and next actions",
      }),
      endedMinutesAgo: 5,
    };

    const prompt = buildPostMeetingPrompt(endedMeeting);

    assert.ok(prompt.includes("Customer Review"));
    assert.ok(prompt.includes("Alice"));
    assert.match(prompt, /create_meeting_note/i);
    assert.match(prompt, /prepare_todoist_create_execution/i);
    assert.match(prompt, /stage_automation_proposal/i);
    assert.match(prompt, /meeting-123/);
    assert.match(prompt, /sourceDedupKey/i);
    assert.match(prompt, /familyKey='meeting:meeting-123'/i);
    assert.match(prompt, /if note creation fails, still continue with tasks and email/i);
    assert.match(prompt, /never send the email directly/i);
    assert.match(prompt, /External recipients only: Alice <alice@example\.com>/i);
    assert.match(prompt, /action items captured in step 2 and the meeting note/i);
    assert.match(prompt, /check whether a follow-up draft proposal already exists/i);
    assert.match(prompt, /meeting event → note, meeting → Todoist tasks, meeting → email draft/i);
  });

  it("summarizes large attendee rosters in the prompt", () => {
    const endedMeeting: EndedMeeting = {
      event: makeEvent({
        id: "meeting-large",
        end: "2026-03-23T10:00:00",
        attendees: Array.from({ length: 110 }, (_, index) => ({
          name: `Guest ${index + 1}`,
          email: `guest${index + 1}@example.com`,
        })),
      }),
      endedMinutesAgo: 5,
    };

    const prompt = buildPostMeetingPrompt(endedMeeting);

    assert.match(prompt, /Large meeting \(110 attendees\)/);
    assert.doesNotMatch(prompt, /Guest 25/);
  });
});
