import { resolveWeeklyReviewPath } from "./paths.js";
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
