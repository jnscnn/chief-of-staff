import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { getCachedCalendarEvents, type CalendarEvent } from "../graph/calendar.js";
import { resolvePersonNotePath } from "./paths.js";
import { safeWriteNote } from "./writer.js";
import { getVaultRoot } from "./paths.js";

// ── Types ───────────────────────────────────────────────────────────────────

export interface DailyMeetingPrepResult {
  meetingCount: number;
  dailyNotePath: string;
}

interface PreparedMeetingSection {
  time: string;
  subject: string;
  attendeeLine: string;
  contextLine: string;
}

// ── Daily Note Template ─────────────────────────────────────────────────────

function renderDailyNoteFrontmatter(dateStr: string): string {
  return `---
type: daily-note
area: work
date: "${dateStr}"
tags:
  - daily
  - work
---`;
}

function renderEmptyDailyNote(dateStr: string): string {
  return `${renderDailyNoteFrontmatter(dateStr)}

## Context

## Focus

## Tasks

## Raw notes

## Meetings

## End-of-day review
`;
}

// ── Meeting Section Rendering ───────────────────────────────────────────────

function renderMeetingSection(meeting: PreparedMeetingSection): string {
  return `### ${meeting.time} — ${meeting.subject}
${meeting.attendeeLine}
${meeting.contextLine}

#### Notes

#### Action Items
- [ ] 

#### Decisions

---`;
}

// ── Calendar Filtering ──────────────────────────────────────────────────────

function isAllDayEvent(event: CalendarEvent): boolean {
  if (!event.start || !event.end) return false;
  // All-day events typically have midnight-to-midnight spans or no time component
  const start = new Date(event.start);
  const end = new Date(event.end);
  const durationHours = (end.getTime() - start.getTime()) / (1000 * 60 * 60);
  return durationHours >= 24;
}

function isCancelledEvent(event: CalendarEvent): boolean {
  const subject = event.subject.toLowerCase();
  return subject.startsWith("canceled:") || subject.startsWith("cancelled:");
}

function isTodayEvent(event: CalendarEvent, todayStr: string): boolean {
  return event.start.startsWith(todayStr);
}

function formatEventTime(event: CalendarEvent): string {
  const d = new Date(event.start);
  return d.toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Europe/Berlin",
  });
}

// ── Attendee Resolution ─────────────────────────────────────────────────────

async function buildAttendeeLine(
  attendees: CalendarEvent["attendees"],
): Promise<string> {
  if (!attendees || attendees.length === 0) {
    return "**Attendees:** —";
  }

  const parts: string[] = [];
  for (const a of attendees) {
    if (!a.name || !a.name.trim()) continue;
    const resolved = await resolvePersonNotePath(a.name, a.email);
    if (resolved && resolved.exists) {
      parts.push(`[[${a.name}]]`);
    } else {
      parts.push(a.name);
    }
  }

  return parts.length > 0
    ? `**Attendees:** ${parts.join(", ")}`
    : "**Attendees:** —";
}

// ── Section Parsing ─────────────────────────────────────────────────────────

interface SectionBounds {
  startLine: number; // index of `## Meetings` line
  endLine: number; // index of next H2 or end-of-file
}

function findMeetingsSection(lines: string[]): SectionBounds | null {
  let startLine = -1;
  let endLine = lines.length;

  for (let i = 0; i < lines.length; i++) {
    if (/^## Meetings\s*$/i.test(lines[i])) {
      startLine = i;
      continue;
    }
    if (startLine >= 0 && /^## /i.test(lines[i])) {
      endLine = i;
      break;
    }
  }

  return startLine >= 0 ? { startLine, endLine } : null;
}

function sectionHasUserContent(lines: string[], bounds: SectionBounds): boolean {
  // Check if there's meaningful content between ## Meetings and the next section
  // "meaningful" = anything beyond whitespace, the placeholder markers, empty checkboxes
  const sectionLines = lines.slice(bounds.startLine + 1, bounds.endLine);
  for (const line of sectionLines) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    if (trimmed === "---") continue;
    if (trimmed === "- [ ]") continue;
    if (/^###\s/.test(trimmed)) continue;
    if (/^\*\*Attendees:\*\*/.test(trimmed)) continue;
    if (/^\*\*Context:\*\*/.test(trimmed)) continue;
    if (/^####\s(Notes|Action Items|Decisions)\s*$/.test(trimmed)) continue;
    // If we reach here, there's real user content
    return true;
  }
  return false;
}

function extractExistingMeetingSubjects(lines: string[], bounds: SectionBounds): Set<string> {
  const subjects = new Set<string>();
  for (let i = bounds.startLine + 1; i < bounds.endLine; i++) {
    const match = lines[i].match(/^###\s+\d{2}:\d{2}\s+—\s+(.+)$/);
    if (match) {
      subjects.add(match[1].trim().toLowerCase());
    }
  }
  return subjects;
}

// ── Main Entry Point ────────────────────────────────────────────────────────

export async function prepareDailyMeetingSections(
  vaultPath: string,
): Promise<DailyMeetingPrepResult> {
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10); // YYYY-MM-DD
  const dailyNotePath = join(vaultPath, "10 Daily Notes", `${todayStr}.md`);

  // 1. Get calendar events from cache
  const events = getCachedCalendarEvents();
  if (!events || events.length === 0) {
    console.log("[daily-meeting-prep] No cached calendar events available.");
    return { meetingCount: 0, dailyNotePath };
  }

  // 2. Filter to today's non-all-day, non-cancelled events
  const todayMeetings = events
    .filter((e) => isTodayEvent(e, todayStr))
    .filter((e) => !isAllDayEvent(e))
    .filter((e) => !isCancelledEvent(e))
    .sort((a, b) => a.start.localeCompare(b.start));

  if (todayMeetings.length === 0) {
    console.log("[daily-meeting-prep] No meetings today after filtering.");
    return { meetingCount: 0, dailyNotePath };
  }

  // 3. Build meeting sections
  const sections: PreparedMeetingSection[] = [];
  for (const event of todayMeetings) {
    const time = formatEventTime(event);
    const attendeeLine = await buildAttendeeLine(event.attendees);
    const contextLine = event.bodyPreview
      ? `**Context:** ${event.bodyPreview.slice(0, 200).replace(/\n/g, " ").trim()}`
      : "**Context:** —";

    sections.push({
      time,
      subject: event.subject,
      attendeeLine,
      contextLine,
    });
  }

  const renderedMeetings = sections.map(renderMeetingSection).join("\n\n");

  // 4. Read or create daily note
  if (!existsSync(dailyNotePath)) {
    // Create new daily note with meetings pre-populated
    const template = renderEmptyDailyNote(todayStr);
    const withMeetings = template.replace(
      /^## Meetings\s*$/m,
      `## Meetings\n\n${renderedMeetings}`,
    );
    const result = await safeWriteNote(dailyNotePath, withMeetings, {
      noteType: "daily-note",
      entityId: `daily-${todayStr}`,
    });
    if (result.status === "written") {
      console.log(`[daily-meeting-prep] Created daily note with ${sections.length} meeting(s).`);
    } else {
      console.warn(`[daily-meeting-prep] Failed to create daily note: ${result.status}`);
    }
    return { meetingCount: sections.length, dailyNotePath };
  }

  // 5. Parse existing daily note
  const existingContent = readFileSync(dailyNotePath, "utf-8");
  const lines = existingContent.split("\n");
  const bounds = findMeetingsSection(lines);

  if (!bounds) {
    // No ## Meetings section found — append it before ## End-of-day review
    const eodIndex = lines.findIndex((l) => /^## End-of-day review/i.test(l));
    const insertAt = eodIndex >= 0 ? eodIndex : lines.length;
    const newLines = [
      ...lines.slice(0, insertAt),
      "## Meetings",
      "",
      renderedMeetings,
      "",
      ...lines.slice(insertAt),
    ];
    const result = await safeWriteNote(dailyNotePath, newLines.join("\n"), {
      noteType: "daily-note",
      entityId: `daily-${todayStr}`,
      forceOverwrite: true,
    });
    if (result.status === "written") {
      console.log(`[daily-meeting-prep] Inserted Meetings section with ${sections.length} meeting(s).`);
    }
    return { meetingCount: sections.length, dailyNotePath };
  }

  // 6. Section exists — check if user has written content
  if (sectionHasUserContent(lines, bounds)) {
    // User has real content. Only add placeholders for NEW meetings not already mentioned.
    const existingSubjects = extractExistingMeetingSubjects(lines, bounds);
    const newMeetings = sections.filter(
      (s) => !existingSubjects.has(s.subject.toLowerCase()),
    );

    if (newMeetings.length === 0) {
      console.log("[daily-meeting-prep] All meetings already present in daily note. No changes.");
      return { meetingCount: sections.length, dailyNotePath };
    }

    // Append new meeting placeholders before the section end
    const newRendered = newMeetings.map(renderMeetingSection).join("\n\n");
    const newLines = [
      ...lines.slice(0, bounds.endLine),
      "",
      newRendered,
      "",
      ...lines.slice(bounds.endLine),
    ];
    const result = await safeWriteNote(dailyNotePath, newLines.join("\n"), {
      noteType: "daily-note",
      entityId: `daily-${todayStr}`,
      forceOverwrite: true,
    });
    if (result.status === "written") {
      console.log(`[daily-meeting-prep] Added ${newMeetings.length} new meeting placeholder(s).`);
    }
    return { meetingCount: sections.length, dailyNotePath };
  }

  // 7. Section is empty — fill it with all meeting placeholders
  const newLines = [
    ...lines.slice(0, bounds.startLine + 1),
    "",
    renderedMeetings,
    "",
    ...lines.slice(bounds.endLine),
  ];
  const result = await safeWriteNote(dailyNotePath, newLines.join("\n"), {
    noteType: "daily-note",
    entityId: `daily-${todayStr}`,
    forceOverwrite: true,
  });
  if (result.status === "written") {
    console.log(`[daily-meeting-prep] Populated empty Meetings section with ${sections.length} meeting(s).`);
  }

  return { meetingCount: sections.length, dailyNotePath };
}
