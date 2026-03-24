import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { resolvePersonNotePath } from "./paths.js";

// ── Types ───────────────────────────────────────────────────────────────────

export interface ParsedMeetingBlock {
  time: string | null;
  subject: string;
  attendees: string[];
  actionItems: string[];
  decisions: string[];
  hasUserContent: boolean;
  rawContent: string;
}

export interface ProcessedMeeting {
  subject: string;
  time: string | null;
  attendees: string[];
  actionItems: string[];
  decisions: string[];
  linkedPeople: string[];
  tags: string[];
}

export interface MeetingPostProcessResult {
  dateStr: string;
  dailyNotePath: string;
  meetingsParsed: number;
  meetingsWithContent: number;
  totalActionItems: number;
  totalDecisions: number;
  linkedPeople: string[];
  meetings: ProcessedMeeting[];
}

// ── Section Parsing ─────────────────────────────────────────────────────────

interface SectionBounds {
  startLine: number;
  endLine: number;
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

// ── Meeting Block Parsing ───────────────────────────────────────────────────

function parseMeetingBlocks(lines: string[], bounds: SectionBounds): ParsedMeetingBlock[] {
  const blocks: ParsedMeetingBlock[] = [];
  let current: Partial<ParsedMeetingBlock> | null = null;
  let contentLines: string[] = [];
  let currentSubSection: "notes" | "action-items" | "decisions" | "none" = "none";

  function flushBlock(): void {
    if (current?.subject) {
      const raw = contentLines.join("\n");
      const hasUser = detectUserContent(contentLines);
      blocks.push({
        time: current.time ?? null,
        subject: current.subject,
        attendees: current.attendees ?? [],
        actionItems: current.actionItems ?? [],
        decisions: current.decisions ?? [],
        hasUserContent: hasUser,
        rawContent: raw,
      });
    }
    current = null;
    contentLines = [];
    currentSubSection = "none";
  }

  for (let i = bounds.startLine + 1; i < bounds.endLine; i++) {
    const line = lines[i];

    // New meeting block: ### HH:MM — Subject
    const headerMatch = line.match(/^###\s+(\d{2}:\d{2})\s+—\s+(.+)$/);
    if (headerMatch) {
      flushBlock();
      current = {
        time: headerMatch[1],
        subject: headerMatch[2].trim(),
        attendees: [],
        actionItems: [],
        decisions: [],
      };
      currentSubSection = "none";
      contentLines = [];
      continue;
    }

    // Alternative header: ### Subject (no time)
    const altHeaderMatch = line.match(/^###\s+(.+)$/);
    if (altHeaderMatch && !current) {
      flushBlock();
      current = {
        time: null,
        subject: altHeaderMatch[1].trim(),
        attendees: [],
        actionItems: [],
        decisions: [],
      };
      currentSubSection = "none";
      contentLines = [];
      continue;
    }

    if (!current) continue;

    contentLines.push(line);

    // Attendee line: **Attendees:** or **Teilnehmer:**
    const attendeeMatch = line.match(/^\*\*(Attendees|Teilnehmer):\*\*\s*(.+)$/);
    if (attendeeMatch) {
      const rawAttendees = attendeeMatch[2];
      current.attendees = parseAttendeeNames(rawAttendees);
      continue;
    }

    // Sub-section headers
    if (/^####\s+Notes\s*$/i.test(line)) {
      currentSubSection = "notes";
      continue;
    }
    if (/^####\s+Action Items\s*$/i.test(line)) {
      currentSubSection = "action-items";
      continue;
    }
    if (/^####\s+Decisions\s*$/i.test(line)) {
      currentSubSection = "decisions";
      continue;
    }

    // Collect action items (checkbox lines)
    if (currentSubSection === "action-items") {
      const taskMatch = line.match(/^\s*- \[[ x]\]\s+(.+)$/);
      if (taskMatch) {
        current.actionItems!.push(taskMatch[1].trim());
      }
    }

    // Collect decisions (non-empty lines under #### Decisions)
    if (currentSubSection === "decisions") {
      const trimmed = line.trim();
      if (trimmed && trimmed !== "---" && !trimmed.startsWith("####")) {
        // Strip leading bullet markers
        const cleaned = trimmed.replace(/^[-*]\s*/, "").trim();
        if (cleaned) {
          current.decisions!.push(cleaned);
        }
      }
    }
  }

  flushBlock();
  return blocks;
}

function parseAttendeeNames(raw: string): string[] {
  // Handle both [[Person Name]] wikilinks and plain names separated by commas
  const names: string[] = [];
  const wikilinkPattern = /\[\[([^\]]+)\]\]/g;
  let match: RegExpExecArray | null;
  let processedText = raw;

  while ((match = wikilinkPattern.exec(raw)) !== null) {
    names.push(match[1]);
    processedText = processedText.replace(match[0], "");
  }

  // Remaining plain-text names (comma-separated)
  const remaining = processedText
    .split(",")
    .map((n) => n.trim())
    .filter((n) => n && n !== "—");

  return [...names, ...remaining];
}

function detectUserContent(contentLines: string[]): boolean {
  for (const line of contentLines) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    if (trimmed === "---") continue;
    if (trimmed === "- [ ]") continue;
    if (/^###\s/.test(trimmed)) continue;
    if (/^\*\*(Attendees|Teilnehmer|Context|Prep):\*\*/.test(trimmed)) continue;
    if (/^####\s+(Notes|Action Items|Decisions)\s*$/.test(trimmed)) continue;
    // Real user content found
    return true;
  }
  return false;
}

// ── People Linking ──────────────────────────────────────────────────────────

async function resolveLinkedPeople(attendees: string[]): Promise<string[]> {
  const linked: string[] = [];
  for (const name of attendees) {
    const resolved = await resolvePersonNotePath(name);
    if (resolved && resolved.exists) {
      linked.push(name);
    }
  }
  return linked;
}

// ── Main Entry Point ────────────────────────────────────────────────────────

export async function postprocessMeetingNotes(
  vaultPath: string,
  dateStr?: string,
): Promise<MeetingPostProcessResult> {
  const targetDate = dateStr ?? new Date().toISOString().slice(0, 10);
  const dailyNotePath = join(vaultPath, "10 Daily Notes", `${targetDate}.md`);

  const emptyResult: MeetingPostProcessResult = {
    dateStr: targetDate,
    dailyNotePath,
    meetingsParsed: 0,
    meetingsWithContent: 0,
    totalActionItems: 0,
    totalDecisions: 0,
    linkedPeople: [],
    meetings: [],
  };

  if (!existsSync(dailyNotePath)) {
    console.log(`[meeting-postprocess] Daily note not found: ${dailyNotePath}`);
    return emptyResult;
  }

  const content = readFileSync(dailyNotePath, "utf-8");
  const lines = content.split("\n");
  const bounds = findMeetingsSection(lines);

  if (!bounds) {
    console.log("[meeting-postprocess] No ## Meetings section found in daily note.");
    return emptyResult;
  }

  const blocks = parseMeetingBlocks(lines, bounds);
  if (blocks.length === 0) {
    console.log("[meeting-postprocess] No meeting blocks parsed from daily note.");
    return emptyResult;
  }

  const processedMeetings: ProcessedMeeting[] = [];
  let totalActionItems = 0;
  let totalDecisions = 0;
  const allLinkedPeople = new Set<string>();

  for (const block of blocks) {
    const linked = await resolveLinkedPeople(block.attendees);
    linked.forEach((p) => allLinkedPeople.add(p));

    const tags = ["#meeting", `#meeting/${targetDate}`];

    processedMeetings.push({
      subject: block.subject,
      time: block.time,
      attendees: block.attendees,
      actionItems: block.actionItems,
      decisions: block.decisions,
      linkedPeople: linked,
      tags,
    });

    if (block.hasUserContent) {
      totalActionItems += block.actionItems.length;
      totalDecisions += block.decisions.length;
    }
  }

  const meetingsWithContent = blocks.filter((b) => b.hasUserContent).length;

  console.log(
    `[meeting-postprocess] Processed ${blocks.length} meeting(s): ` +
    `${meetingsWithContent} with content, ${totalActionItems} action items, ` +
    `${totalDecisions} decisions, ${allLinkedPeople.size} linked people.`,
  );

  return {
    dateStr: targetDate,
    dailyNotePath,
    meetingsParsed: blocks.length,
    meetingsWithContent,
    totalActionItems,
    totalDecisions,
    linkedPeople: [...allLinkedPeople],
    meetings: processedMeetings,
  };
}
