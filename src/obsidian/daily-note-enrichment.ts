import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { classifyMeetingTier } from "../graph/attendee-scoping.js";
import { getCachedCalendarEvents, type CalendarEvent } from "../graph/calendar.js";
import { getPriorityBandPresentation, scorePriority, type PriorityBand } from "../intelligence/prioritization.js";
import { computeWorkPulse } from "../intelligence/work-pulse.js";
import { computeAllHealthScores } from "../relationships/index.js";
import { getState, listEntityCatalogRecords } from "../store/db.js";
import { getCommitments, type CommitmentRecord } from "../store/stakeholder-memory.js";
import {
  parseTodoistTaskLifecycleMetadata,
  reconcileManagedTodoistTasks,
  resolveTodoistTaskLifecycle,
} from "../todoist/relevance.js";
import { safeWriteNote } from "./writer.js";

export interface DailyNoteEnrichmentResult {
  dailyNotePath: string;
  sectionsUpdated: string[];
  created: boolean;
}

interface SectionBounds {
  startLine: number;
  endLine: number;
}

interface TodoistTaskSummary {
  title: string;
  dueDate: string | null;
  group: "today" | "overdue" | "upcoming";
  band: PriorityBand;
  priority: number;
}

interface FocusItem {
  score: number;
  emoji: string;
  text: string;
}

const BERLIN_TIME_ZONE = "Europe/Berlin";
const DAILY_NOTE_HEADERS = [
  "Context",
  "Focus",
  "Tasks",
  "Raw notes",
  "Meetings",
  "End-of-day review",
] as const;

function getBerlinDateKey(value: Date): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: BERLIN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "00";
  const day = parts.find((part) => part.type === "day")?.value ?? "00";
  return `${year}-${month}-${day}`;
}

function formatBerlinTime(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: BERLIN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}

function formatMonthDay(value: string | null | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value.slice(0, 10);
  }

  return new Intl.DateTimeFormat("en-US", {
    timeZone: BERLIN_TIME_ZONE,
    month: "short",
    day: "numeric",
  }).format(parsed);
}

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

async function ensureDailyNoteExists(dailyNotePath: string, dateStr: string): Promise<boolean> {
  if (existsSync(dailyNotePath)) {
    return false;
  }

  const shell = renderEmptyDailyNote(dateStr);
  const result = await safeWriteNote(dailyNotePath, shell, {
    noteType: "daily-note",
    entityId: `daily-${dateStr}`,
  });
  if (result.status === "failed") {
    throw new Error(result.error);
  }
  return true;
}

function findSection(lines: string[], heading: string): SectionBounds | null {
  let startLine = -1;
  let endLine = lines.length;

  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim() === `## ${heading}`) {
      startLine = index;
      continue;
    }
    if (startLine >= 0 && /^##\s+/.test(lines[index])) {
      endLine = index;
      break;
    }
  }

  return startLine >= 0 ? { startLine, endLine } : null;
}

function sectionIsEmpty(lines: string[], bounds: SectionBounds): boolean {
  return lines.slice(bounds.startLine + 1, bounds.endLine).every((line) => line.trim().length === 0);
}

function replaceSectionContent(lines: string[], bounds: SectionBounds, contentLines: string[]): string[] {
  return [
    ...lines.slice(0, bounds.startLine + 1),
    "",
    ...contentLines,
    "",
    ...lines.slice(bounds.endLine),
  ];
}

function insertSection(lines: string[], heading: string, contentLines: string[]): string[] {
  const order = DAILY_NOTE_HEADERS.indexOf(heading as (typeof DAILY_NOTE_HEADERS)[number]);
  const anchors = DAILY_NOTE_HEADERS.slice(Math.max(0, order + 1));
  const anchorIndex = lines.findIndex((line) =>
    anchors.some((anchor) => line.trim() === `## ${anchor}`)
  );
  const insertAt = anchorIndex >= 0 ? anchorIndex : lines.length;

  return [
    ...lines.slice(0, insertAt),
    `## ${heading}`,
    "",
    ...contentLines,
    "",
    ...lines.slice(insertAt),
  ];
}

function extractDateKey(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const isoMatch = value.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    return isoMatch[1];
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return getBerlinDateKey(parsed);
}

function startOfUtcDay(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map((value) => Number.parseInt(value, 10));
  return Date.UTC(year, month - 1, day);
}

function differenceInDays(fromDateKey: string, toDateKey: string): number {
  return Math.max(0, Math.floor((startOfUtcDay(toDateKey) - startOfUtcDay(fromDateKey)) / (24 * 60 * 60 * 1000)));
}

function summarizeOvernightReport(report: string | null): string {
  if (!report || report.trim().length === 0) {
    return "No overnight report yet";
  }

  const memoryLine = report.match(/\*\*Memory:\*\*\s*([^\n]+)/i)?.[1] ?? "";
  const connectionCount = Number.parseInt(report.match(/\*\*Connections:\*\*\s*(\d+)/i)?.[1] ?? "0", 10) || 0;
  const memoryNumbers = Array.from(memoryLine.matchAll(/(\d+)/g)).map((match) => Number.parseInt(match[1], 10));
  const memoryChanges = memoryNumbers.reduce((sum, value) => sum + value, 0);

  const parts: string[] = [];
  if (memoryChanges > 0) {
    parts.push(`${memoryChanges} memory change${memoryChanges === 1 ? "" : "s"}`);
  }
  if (connectionCount > 0) {
    parts.push(`${connectionCount} connection insight${connectionCount === 1 ? "" : "s"}`);
  }

  if (parts.length > 0) {
    return parts.join(", ");
  }

  const firstContentLine = report
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith("##"));

  return firstContentLine?.replace(/^\*\*[^*]+:\*\*\s*/, "") ?? "Overnight cycle completed";
}

function formatCommitmentSummary(commitment: CommitmentRecord): string {
  const deadlineLabel = formatMonthDay(commitment.deadline);
  return deadlineLabel ? `${commitment.commitment} (${deadlineLabel})` : commitment.commitment;
}

function getRelationshipFlags(): string {
  const flags = computeAllHealthScores()
    .filter((score) => score.trend === "declining")
    .filter((score) => score.priority === "critical" || score.priority === "high" || score.isStale || score.score < 70)
    .slice(0, 3)
    .map((score) => `${score.contactName} (health declining)`);

  return flags.length > 0 ? flags.join(", ") : "None";
}

function renderContextSection(now: Date): string[] {
  const pulse = computeWorkPulse();
  const overnightSummary = summarizeOvernightReport(getState("overnight_report") ?? null);
  const overdueCommitments = getCommitments({ status: "overdue", limit: 5 })
    .slice(0, 3)
    .map(formatCommitmentSummary);
  const overdueText = overdueCommitments.length > 0 ? overdueCommitments.join(", ") : "None";
  const relationshipFlags = getRelationshipFlags();

  return [
    `> Auto-generated by Max at ${formatBerlinTime(now)}`,
    "",
    `**Work pulse:** ${pulse.score} (${pulse.trend})`,
    `**Overnight:** ${overnightSummary}`,
    `**Overdue:** ${overdueText}`,
    `**Relationship flags:** ${relationshipFlags}`,
  ];
}

function getTodayMeetings(todayKey: string): CalendarEvent[] {
  return (getCachedCalendarEvents() ?? [])
    .filter((event) => extractDateKey(event.start) === todayKey)
    .sort((left, right) => left.start.localeCompare(right.start));
}

function formatMeetingFocusItem(event: CalendarEvent): FocusItem | null {
  const tier = classifyMeetingTier(event);
  if (tier !== "A" && tier !== "B") {
    return null;
  }

  const start = new Date(event.start);
  const time = Number.isNaN(start.getTime())
    ? event.start
    : new Intl.DateTimeFormat("en-GB", {
      timeZone: BERLIN_TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(start);
  const emoji = tier === "A" ? "🔴" : "🟡";
  const score = tier === "A" ? 100 : 70;

  return {
    score,
    emoji,
    text: `${time} ${event.subject} (Tier ${tier} meeting)`,
  };
}

function getTodoistTaskSummaries(now: Date): TodoistTaskSummary[] {
  reconcileManagedTodoistTasks({ now });
  const todayKey = getBerlinDateKey(now);
  const records = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: 500,
  });

  return records
    .flatMap((record) => {
      const metadata = parseTodoistTaskLifecycleMetadata(record.metadataJson);
      if (metadata.isCompleted || metadata.isArchived || resolveTodoistTaskLifecycle(record, { now }).isCompleted) {
        return [];
      }

      const dueDate = extractDateKey(metadata.dueDate ?? metadata.deadlineDate ?? null);
      const group = dueDate == null || dueDate > todayKey
        ? "upcoming"
        : dueDate < todayKey
          ? "overdue"
          : "today";
      const prioritySignal = scorePriority({
        title: record.title ?? "(untitled)",
        dueDate,
        importanceHint: metadata.priority ?? null,
        kind: "task",
      });

      return [{
        title: record.title ?? "(untitled)",
        dueDate,
        group,
        band: prioritySignal.band,
        priority: metadata.priority ?? 1,
      } satisfies TodoistTaskSummary];
    })
    .sort((left, right) => {
      const groupOrder: Record<TodoistTaskSummary["group"], number> = { overdue: 0, today: 1, upcoming: 2 };
      const groupDiff = groupOrder[left.group] - groupOrder[right.group];
      if (groupDiff !== 0) {
        return groupDiff;
      }
      if (right.priority !== left.priority) {
        return right.priority - left.priority;
      }
      if (left.dueDate && right.dueDate) {
        return left.dueDate.localeCompare(right.dueDate);
      }
      if (left.dueDate) {
        return -1;
      }
      if (right.dueDate) {
        return 1;
      }
      return left.title.localeCompare(right.title);
    });
}

function renderFocusSection(now: Date): string[] {
  const todayKey = getBerlinDateKey(now);
  const candidates: FocusItem[] = [];

  for (const event of getTodayMeetings(todayKey)) {
    const meetingFocus = formatMeetingFocusItem(event);
    if (meetingFocus) {
      candidates.push(meetingFocus);
    }
  }

  for (const commitment of getCommitments({ status: "overdue", limit: 5 }).slice(0, 3)) {
    const priority = scorePriority({
      title: commitment.commitment,
      dueDate: extractDateKey(commitment.deadline),
      kind: "commitment",
    });
    candidates.push({
      score: 95 - candidates.length,
      emoji: priority.emoji,
      text: `Close overdue commitment: ${formatCommitmentSummary(commitment)}`,
    });
  }

  const todoistTasks = getTodoistTaskSummaries(now);
  const priorityBands = new Set<PriorityBand>(["critical", "important"]);
  for (const task of todoistTasks.filter((entry) =>
    entry.group === "today" && (entry.priority >= 3 || priorityBands.has(entry.band))
  ).slice(0, 3)) {
    const presentation = getPriorityBandPresentation(task.band);
    candidates.push({
      score: task.band === "critical" ? 90 : 65,
      emoji: presentation.emoji,
      text: `Move Todoist task: ${task.title}`,
    });
  }

  const focusItems = Array.from(new Map(
    candidates
      .sort((left, right) => right.score - left.score || left.text.localeCompare(right.text))
      .map((item) => [item.text, item]),
  ).values()).slice(0, 5);

  if (focusItems.length === 0) {
    return ["1. 🟢 No urgent focus items detected yet — protect the morning for planned work."];
  }

  return focusItems.map((item, index) => `${index + 1}. ${item.emoji} ${item.text}`);
}

function renderTodoistTaskLine(task: TodoistTaskSummary, todayKey: string): string {
  if (task.group === "overdue" && task.dueDate) {
    const overdueDays = differenceInDays(task.dueDate, todayKey);
    return `- [ ] ${task.title} (${overdueDays} day${overdueDays === 1 ? "" : "s"} overdue)`;
  }

  if (task.dueDate) {
    return `- [ ] ${task.title} (deadline: ${task.dueDate === todayKey ? "today" : task.dueDate})`;
  }

  return `- [ ] ${task.title}`;
}

function renderTasksSection(now: Date): string[] {
  const todayKey = getBerlinDateKey(now);
  const taskSummaries = getTodoistTaskSummaries(now);
  const todayTasks = taskSummaries.filter((task) => task.group === "today");
  const overdueTasks = taskSummaries.filter((task) => task.group === "overdue");

  const lines = ["**Today from Todoist:**"];
  if (todayTasks.length === 0) {
    lines.push("- _No Todoist tasks due today_");
  } else {
    for (const task of todayTasks) {
      lines.push(renderTodoistTaskLine(task, todayKey));
    }
  }

  lines.push("**Overdue:**");
  if (overdueTasks.length === 0) {
    lines.push("- _No overdue Todoist tasks_");
  } else {
    for (const task of overdueTasks) {
      lines.push(renderTodoistTaskLine(task, todayKey));
    }
  }

  return lines;
}

function upsertSectionIfEmpty(lines: string[], heading: "Context" | "Focus" | "Tasks", contentLines: string[]): { lines: string[]; updated: boolean } {
  const bounds = findSection(lines, heading);
  if (!bounds) {
    return {
      lines: insertSection(lines, heading, contentLines),
      updated: true,
    };
  }

  if (!sectionIsEmpty(lines, bounds)) {
    return { lines, updated: false };
  }

  return {
    lines: replaceSectionContent(lines, bounds, contentLines),
    updated: true,
  };
}

export async function enrichDailyNote(
  vaultPath: string,
): Promise<DailyNoteEnrichmentResult> {
  if (!vaultPath) {
    throw new Error("Vault path is required for daily note enrichment.");
  }

  const now = new Date();
  const todayKey = getBerlinDateKey(now);
  const dailyNotePath = join(vaultPath, "10 Daily Notes", `${todayKey}.md`);
  const created = await ensureDailyNoteExists(dailyNotePath, todayKey);
  const current = readFileSync(dailyNotePath, "utf-8");
  let lines = current.split("\n");
  const sectionsUpdated: string[] = [];

  const updates: Array<{ heading: "Context" | "Focus" | "Tasks"; content: string[] }> = [
    { heading: "Context", content: renderContextSection(now) },
    { heading: "Focus", content: renderFocusSection(now) },
    { heading: "Tasks", content: renderTasksSection(now) },
  ];

  for (const update of updates) {
    const result = upsertSectionIfEmpty(lines, update.heading, update.content);
    lines = result.lines;
    if (result.updated) {
      sectionsUpdated.push(update.heading);
    }
  }

  if (created || sectionsUpdated.length > 0) {
    const content = lines.join("\n");
    await safeWriteNote(dailyNotePath, content, {
      noteType: "daily-note",
      entityId: `daily-${todayKey}`,
      forceOverwrite: true,
    });
  }

  return {
    dailyNotePath,
    sectionsUpdated,
    created,
  };
}
