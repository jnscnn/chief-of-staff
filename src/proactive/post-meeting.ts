import { getDb } from "../store/db.js";
import { getExternalAttendees, hasExternalAttendees } from "./meeting-eligibility.js";
import type { CalendarEvent } from "../graph/calendar.js";
import { formatScopedAttendeeSummary, getKnownAttendeeMap } from "../graph/attendee-scoping.js";

export function ensurePostMeetingTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS post_meeting_processed (
      event_id TEXT PRIMARY KEY,
      processed_at INTEGER NOT NULL
    )
  `);
}

function wasProcessed(eventId: string): boolean {
  const db = getDb();
  const row = db.prepare("SELECT 1 FROM post_meeting_processed WHERE event_id = ?").get(eventId);
  return !!row;
}

function markProcessed(eventId: string): void {
  const db = getDb();
  db.prepare("INSERT OR IGNORE INTO post_meeting_processed (event_id, processed_at) VALUES (?, ?)").run(eventId, Date.now());
}

export function buildPostMeetingDraftSourceKey(eventId: string): string {
  return `post-meeting-email:${eventId}`;
}

export function hasExistingFollowUpDraftProposal(eventId: string): boolean {
  const db = getDb();
  const row = db.prepare(`
    SELECT 1
    FROM automation_proposals ap
    JOIN automation_proposal_entities ape
      ON ape.proposal_id = ap.id
    JOIN entity_catalog ec
      ON ec.canonical_id = ape.canonical_entity_id
    WHERE ap.kind = 'email'
      AND ap.action = 'create_draft'
      AND ap.status IN ('pending', 'approved', 'applied', 'expired')
      AND ec.entity_type = 'email'
      AND ec.source_system = 'outlook'
      AND ec.source_key = ?
    LIMIT 1
  `).get(buildPostMeetingDraftSourceKey(eventId));
  return !!row;
}

export interface EndedMeeting {
  event: CalendarEvent;
  endedMinutesAgo: number;
}

export function detectEndedMeetings(events: CalendarEvent[], windowMinutes = 30): EndedMeeting[] {
  const now = Date.now();
  const ended: EndedMeeting[] = [];

  for (const e of events) {
    if (!hasExternalAttendees(e)) {
      continue;
    }
    if (hasExistingFollowUpDraftProposal(e.id)) {
      continue;
    }
    const endMs = new Date(e.end).getTime();
    const minutesAgo = (now - endMs) / 60_000;

    if (minutesAgo >= 0 && minutesAgo <= windowMinutes && !wasProcessed(e.id)) {
      ended.push({ event: e, endedMinutesAgo: Math.round(minutesAgo) });
    }
  }

  return ended;
}

export function markMeetingsProcessed(meetings: EndedMeeting[]): void {
  for (const m of meetings) {
    markProcessed(m.event.id);
  }
}

export function buildPostMeetingPrompt(meeting: EndedMeeting): string {
  const knownContacts = getKnownAttendeeMap();
  const attendees = formatScopedAttendeeSummary(meeting.event, { knownContacts });
  const externalRecipientList = formatScopedAttendeeSummary(
    { ...meeting.event, attendees: getExternalAttendees(meeting.event) },
    { knownContacts, includeEmail: true },
  );
  const meetingEntity = JSON.stringify({
    type: "meeting",
    provider: "outlook-calendar",
    source_id: meeting.event.id,
    title: meeting.event.subject,
    start_at: meeting.event.start,
    end_at: meeting.event.end,
    summary: `Post-meeting pipeline for ${meeting.event.subject}`,
    role: "source",
  });
  const noteEntityTemplate = JSON.stringify({
    type: "note",
    provider: "obsidian",
    path: "<path returned by create_meeting_note>",
    title: meeting.event.subject,
    summary: `Meeting note for ${meeting.event.subject}`,
    role: "related",
    metadata: {
      calendarEventId: meeting.event.id,
      noteType: "meeting-note",
    },
  });
  const emailTargetTemplate = JSON.stringify({
    type: "email",
    provider: "outlook",
    source_id: buildPostMeetingDraftSourceKey(meeting.event.id),
    title: `Follow-up · ${meeting.event.subject}`,
    summary: `Draft follow-up email for ${meeting.event.subject}`,
    role: "target",
    metadata: {
      calendarEventId: meeting.event.id,
      gated: true,
    },
  });
  return [
    `A meeting just ended: "${meeting.event.subject}" (ended ${meeting.endedMinutesAgo} minutes ago).`,
    `Calendar event ID: ${meeting.event.id}.`,
    `Start: ${meeting.event.start}. End: ${meeting.event.end}.`,
    attendees ? `Attendees: ${attendees}.` : "",
    meeting.event.location ? `Location: ${meeting.event.location}.` : "",
    meeting.event.teamsLink ? `Teams link: ${meeting.event.teamsLink}.` : "",
    meeting.event.bodyPreview ? `Body preview: ${meeting.event.bodyPreview}.` : "",
    "Run a resilient post-meeting pipeline. Treat each stage as independent: if note creation fails, still continue with tasks and email; if task extraction or staging fails, still continue with the email draft; if email staging fails, still capture decisions and commitments.",
    "Use the `followup-ops` and `chief-of-staff` skills to execute this exact order:",
    "1. Create or update the Obsidian meeting note with `create_meeting_note` using this exact calendar event ID so reruns update in place instead of creating a duplicate note. Resolve `project_id` or `area_name` from existing work context, include the attendee/context details, and pass extracted action items when you already know them. If the tool succeeds, capture the returned path and treat that note as a canonical artifact for later entity linking.",
    `   - Meeting source entity for later proposal linking: ${meetingEntity}`,
    `   - If the note is written successfully, represent it as a supporting note entity like: ${noteEntityTemplate}`,
    "2. Extract concrete action items and create Todoist work through the structured task-sync path: call `prepare_todoist_create_execution`, then stage each returned proposal candidate with `stage_automation_proposal` (kind=`todoist`, action=`create_task`). Do not create raw Todoist proposals by hand unless the preparer cannot express the task.",
    `   - Deduplicate every task by calendar event ID: set workgraph.workspaceScope='microsoft', managedBy='max', originWorkflowSlug='post-meeting-followup', familyKey='meeting:${meeting.event.id}', and a stable sourceDedupKey derived from the calendar event ID plus the owner/action text. This must prevent duplicate tasks on reruns.`,
    "   - When staging each Todoist proposal, include the meeting entity as `role: source`. If the note exists, include it as a supporting/related note entity so the entity catalog can connect the meeting, note, and downstream tasks.",
    "3. Draft the follow-up email after task extraction, but keep it gated. Stage exactly one email draft proposal with `stage_automation_proposal` (kind=`email`, action=`create_draft`) when a substantive follow-up is warranted. Never send the email directly, never approve it in the same turn, and never auto-send it.",
    `   - External recipients only: ${externalRecipientList || "none detected — skip the draft if no external attendee remains after filtering"}. Exclude Microsoft/internal attendees from the draft recipients unless they are strictly needed as informational CC context. For large meetings, target only the clearly engaged external stakeholders instead of the full roster.`,
    "   - Before staging the draft, check whether a follow-up draft proposal already exists for this meeting event. If any pending, approved, applied, or expired email draft already targets this event, skip staging another one.",
    "   - Ground the email in the action items captured in step 2 and the meeting note from step 1. Reference the concrete action items, owners, deadlines, and promised follow-ups from the note instead of writing a generic recap.",
    `   - Keep reruns idempotent by using a stable subject/body intent plus a deterministic target email entity such as: ${emailTargetTemplate}`,
    "   - Include the meeting entity as `role: source`. If available, include the note entity and any relevant task entities as supporting context so the entity catalog links meeting → email draft and preserves surrounding context.",
    "4. Link all artifacts in the entity catalog. Minimum target state: meeting event → note, meeting → Todoist tasks, meeting → email draft. Prefer explicit `entities` arrays on staged proposals and keep provider/source identifiers stable across reruns.",
    "5. Extract decisions and commitments from the meeting:",
    "   - For each substantive decision made, call `record_decision` with the decision text, context (meeting subject), rationale if known, and contact_id (look up attendees via `get_contacts`). Skip vague or trivial items.",
    "   - For each clear commitment (promises, deadlines, action items with owners), call `record_commitment` with the commitment text, deadline as ISO date if stated, and contact_id of the person who owns it.",
    "Important dedup contract: the calendar event ID is the root identity for this entire pipeline. Reuse it for the meeting note write, Todoist task workgraph dedup fields, and the email-draft proposal/entity metadata so reruns refresh or reuse existing artifacts instead of creating duplicates.",
    "Email drafts are always gated. All email side effects must go through the proposal queue, and no email may be sent directly from this background run.",
    "Keep the output brief — this is a background automation, not a user-facing report.",
  ].filter(Boolean).join(" ");
}
