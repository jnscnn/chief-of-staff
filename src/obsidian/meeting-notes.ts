import { join } from "path";
import { getDb } from "../store/db.js";
import {
  resolveMeetingNoteFolder,
  formatMeetingNoteFilename,
  resolvePersonNotePath,
} from "./paths.js";
import { safeWriteNote, type WriteOptions, type WriteResult } from "./writer.js";
import { enrichPersonNotes } from "./people.js";
import { renderMeetingNote } from "./templates.js";

export interface MeetingAttendee {
  displayName: string;
  email: string;
}

export interface MeetingNoteInput {
  event: {
    id: string;
    title: string;
    startAt: Date;
    endAt: Date;
    attendees: MeetingAttendee[];
    organizer: MeetingAttendee;
    bodyPreview?: string;
  };
  projectId: string | null;
  areaName: string | null;
  emailContextSnippets?: string[];
  actionItems?: string[];
}

function toWikilink(name: string): string {
  return `[[${name}]]`;
}

function tagSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

export async function createOrUpdateMeetingNote(
  input: MeetingNoteInput,
  opts?: WriteOptions,
): Promise<WriteResult> {
  const db = getDb();

  // Dedup check: if we already wrote a note for this Graph event ID, update in place
  const existing = db
    .prepare(`SELECT path FROM obsidian_write_log WHERE entity_id = ? AND note_type = 'meeting-note'`)
    .get(input.event.id) as { path: string } | undefined;

  const resolved = await resolveMeetingNoteFolder(input.projectId, input.areaName);

  if (!resolved.folderPath) {
    return { status: "failed", path: "", error: "Obsidian vault not configured (OBSIDIAN_VAULT_PATH missing)" };
  }
  const filename = formatMeetingNoteFilename(input.event.startAt, input.event.title);
  const absolutePath = existing?.path ?? join(resolved.folderPath, filename);

  // Build participant wikilinks — only for attendees we can find in the person index
  const participantWikilinks: string[] = [];
  for (const attendee of input.event.attendees) {
    const match = await resolvePersonNotePath(attendee.displayName, attendee.email);
    if (match) {
      participantWikilinks.push(toWikilink(attendee.displayName));
    }
  }

  const areaWikilink = toWikilink(resolved.label);
  const areaTags = ["meeting", tagSlug(resolved.label)];

  const content = renderMeetingNote({
    date: input.event.startAt.toISOString().slice(0, 10),
    areaWikilink,
    areaTags,
    title: `${input.event.startAt.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} ${input.event.title}`,
    participantWikilinks,
    bodyPreview: input.event.bodyPreview ?? (input.emailContextSnippets?.[0] ?? ""),
    actionItems: input.actionItems ?? [],
  });

  const result = await safeWriteNote(absolutePath, content, {
    ...opts,
    noteType: "meeting-note",
    entityId: input.event.id,
  });

  // On successful write, silently enrich existing People notes for matched attendees
  if (result.status === "written") {
    const enrichment = await enrichPersonNotes(input.event.attendees, {
      eventId: input.event.id,
      title: input.event.title,
      occurredAt: input.event.startAt,
      contextSnippet: input.event.bodyPreview ?? input.emailContextSnippets?.[0] ?? "",
    });
    if (enrichment.failed > 0) {
      console.warn(`[obsidian] Failed to enrich ${enrichment.failed} person note(s) for ${input.event.title}`);
    }
  }

  return result;
}

export async function syncMeetingNotesForWindow(
  events: MeetingNoteInput[],
  opts?: WriteOptions,
): Promise<{ written: number; skipped: number; failed: number; skippedUserEdits: string[] }> {
  let written = 0, skipped = 0, failed = 0;
  const skippedUserEdits: string[] = [];

  for (const event of events) {
    const result = await createOrUpdateMeetingNote(event, opts);
    if (result.status === "written") written++;
    else if (result.status === "skipped_user_edit") {
      skipped++;
      skippedUserEdits.push(event.event.title);
    } else if (result.status === "failed") {
      failed++;
      console.error(`[obsidian] Failed to write meeting note for "${event.event.title}": ${result.error}`);
    }
  }

  return { written, skipped, failed, skippedUserEdits };
}
