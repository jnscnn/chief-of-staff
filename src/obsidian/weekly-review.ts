import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { getVaultRoot, resolveWeeklyReviewPath } from "./paths.js";
import { safeWriteNote, type WriteOptions, type WriteResult } from "./writer.js";
import { renderWeeklyReview } from "./templates.js";
import { scanStaleContacts } from "./people.js";

export interface WeeklyReviewInput {
  weekLabel: string;
  weekStartDate: Date;
  weekEndDate: Date;
  meetingNotesSummary: string[];
  completedTasks: string[];
  projectHealthSummary: string[];
  projectScanRows?: Array<{ project: string; signal: string; nextMove?: string; archiveFlag?: string }>;
  staleContacts?: Array<{ name: string; daysSince: number }>;
  inboxTaskSummary: string[];
  vaultHealthFindings?: string[];
}

function isoWeekLabel(date: Date): string {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function getCurrentWeekLabel(): string {
  return isoWeekLabel(new Date());
}

function getCurrentDailyNotePath(now = new Date()): string {
  const dateKey = now.toISOString().slice(0, 10);
  return join(getVaultRoot(), "10 Daily Notes", `${dateKey}.md`);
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

function renderDailyNoteShell(dateStr: string): string {
  return `${renderDailyNoteFrontmatter(dateStr)}

## Context

## Focus

## Tasks

## Raw notes

## Weekly Review

## End-of-day review
`;
}

function upsertWeeklyReviewSection(content: string, reviewText: string): string {
  const lines = content.split("\n");
  const headingPattern = /^## Weekly Review\s*$/i;
  const nextHeadingPattern = /^## /i;
  const startIndex = lines.findIndex((line) => headingPattern.test(line));

  if (startIndex === -1) {
    const endOfDayIndex = lines.findIndex((line) => /^## End-of-day review\s*$/i.test(line));
    const insertAt = endOfDayIndex >= 0 ? endOfDayIndex : lines.length;
    return [
      ...lines.slice(0, insertAt),
      "## Weekly Review",
      "",
      reviewText.trim(),
      "",
      ...lines.slice(insertAt),
    ].join("\n");
  }

  let endIndex = lines.length;
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    if (nextHeadingPattern.test(lines[index])) {
      endIndex = index;
      break;
    }
  }

  return [
    ...lines.slice(0, startIndex + 1),
    "",
    reviewText.trim(),
    "",
    ...lines.slice(endIndex),
  ].join("\n");
}

export async function createWeeklyReviewDraft(
  input: WeeklyReviewInput,
  opts?: WriteOptions,
): Promise<WriteResult> {
  // Auto-populate stale contacts if not provided
  const staleContacts = input.staleContacts ?? await scanStaleContacts(45).catch(() => []);

  const taskControlRows = [
    ...input.completedTasks.map((t) => ({ item: t, decision: "(draft — confirm)", location: "Todoist" })),
    ...input.inboxTaskSummary.map((t) => ({ item: t, decision: "(draft — confirm)", location: "00 Inbox" })),
  ];

  const projectScanRows = input.projectScanRows && input.projectScanRows.length > 0
    ? input.projectScanRows.map((row) => ({
      project: row.project,
      signal: row.signal,
      nextMove: row.nextMove ?? "",
      archiveFlag: row.archiveFlag ?? "no",
    }))
    : input.projectHealthSummary.map((line) => ({
      project: line,
      signal: "(draft — confirm)",
      nextMove: "",
      archiveFlag: "no",
    }));

  const peopleScanRows = staleContacts.map((c) => ({
    person: c.name,
    whyNow: `${c.daysSince} days since last contact`,
    nextTouch: "",
    done: "[ ]",
  }));

  const content = renderWeeklyReview({
    week: input.weekLabel,
    taskControlRows,
    projectScanRows,
    peopleScanRows,
    vaultHealthFindings: input.vaultHealthFindings,
  });

  const resolved = resolveWeeklyReviewPath(input.weekLabel);
  return safeWriteNote(resolved.absolutePath, content, {
    ...opts,
    noteType: "weekly-review",
  });
}

export async function createCurrentWeekReviewDraft(
  partialInput: Omit<WeeklyReviewInput, "weekLabel" | "weekStartDate" | "weekEndDate">,
  opts?: WriteOptions,
): Promise<WriteResult> {
  const now = new Date();
  const weekLabel = getCurrentWeekLabel();
  // Compute week start (Monday) and end (Sunday)
  const dayOfWeek = (now.getDay() + 6) % 7; // Mon=0
  const weekStartDate = new Date(now);
  weekStartDate.setDate(now.getDate() - dayOfWeek);
  const weekEndDate = new Date(weekStartDate);
  weekEndDate.setDate(weekStartDate.getDate() + 6);

  return createWeeklyReviewDraft(
    { ...partialInput, weekLabel, weekStartDate, weekEndDate },
    opts,
  );
}

export async function writeWeeklyReviewToCurrentDailyNote(
  reviewText: string,
  opts?: WriteOptions,
): Promise<WriteResult> {
  const now = new Date();
  const dateKey = now.toISOString().slice(0, 10);
  const dailyNotePath = getCurrentDailyNotePath(now);
  const baseContent = existsSync(dailyNotePath)
    ? readFileSync(dailyNotePath, "utf-8")
    : renderDailyNoteShell(dateKey);
  const nextContent = upsertWeeklyReviewSection(baseContent, reviewText);
  return safeWriteNote(dailyNotePath, nextContent, {
    ...opts,
    noteType: "daily-note",
    entityId: `daily-${dateKey}`,
    forceOverwrite: true,
  });
}
