import { createHash } from "crypto";
import {
  findOpenAutomationProposalByDedupKey,
  listEntityCatalogRecords,
} from "../store/db.js";
import { logAutonomousAction } from "../store/action-log.js";
import { upsertCanonicalEntity } from "../store/entities.js";
import {
  buildTodoistTaskFingerprint,
  parseStoredTodoistTaskMetadata,
} from "../todoist/dedup-linking.js";
import {
  prepareTodoistCreateExecution,
  type TodoistCreateRequest,
} from "../todoist/executor.js";
import type { MeetingPostProcessResult } from "./meeting-postprocess.js";

interface ActionItemTaskCandidate {
  meetingSubject: string;
  meetingTime: string | null;
  content: string;
  description: string;
  dedupKey: string;
  familyKey: string;
  fingerprint: string;
  dueDate: string;
  labels: string[];
  projectHints: string[];
  request: TodoistCreateRequest;
}

interface TodoistBatchCreateSuccess {
  dedupKey: string;
  taskId: string;
  content?: string;
  projectId?: string;
  projectName?: string;
  sectionId?: string;
  sectionName?: string;
  dueDate?: string;
  url?: string;
}

interface TodoistBatchCreateSkipped {
  dedupKey: string;
  reason: string;
  existingTaskId?: string;
}

interface TodoistBatchCreateResult {
  created: TodoistBatchCreateSuccess[];
  skipped: TodoistBatchCreateSkipped[];
}

const DEFAULT_LABELS = ["max-created", "meeting-action"];
const PROJECT_HINT_STOPWORDS = new Set([
  "1:1",
  "agenda",
  "and",
  "check-in",
  "checkin",
  "daily",
  "for",
  "meeting",
  "office",
  "project",
  "review",
  "sync",
  "the",
  "weekly",
  "with",
]);
const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

export async function createTasksFromActionItems(
  meetingResults: MeetingPostProcessResult,
): Promise<{ created: number; skipped: number }> {
  const candidates = buildCandidates(meetingResults);
  if (candidates.length === 0) {
    return { created: 0, skipped: 0 };
  }

  const todoistRecords = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: 1_000,
  });
  const prepared = prepareTodoistCreateExecution(
    todoistRecords,
    candidates.map((candidate) => candidate.request),
  );

  const candidateByDedupKey = new Map(
    candidates.map((candidate) => [candidate.dedupKey, candidate] as const),
  );
  const skipped = new Map<string, string>();
  const readyCandidates: ActionItemTaskCandidate[] = [];

  for (const blocked of prepared.blocked) {
    const candidate = candidateByDedupKey.get(blocked.taskId);
    if (candidate) {
      skipped.set(candidate.dedupKey, blocked.reason);
    }
  }

  for (const candidate of candidates) {
    if (skipped.has(candidate.dedupKey)) {
      continue;
    }
    const openProposal = findOpenAutomationProposalByDedupKey(candidate.dedupKey);
    if (openProposal) {
      skipped.set(
        candidate.dedupKey,
        `Open Todoist proposal #${openProposal.id} already exists for this action item.`,
      );
      continue;
    }
    const titleMatch = findSimilarOpenTask(todoistRecords, candidate.content);
    if (titleMatch) {
      skipped.set(
        candidate.dedupKey,
        `Existing Todoist task '${titleMatch.title}' already appears to cover this action item.`,
      );
      continue;
    }
    readyCandidates.push(candidate);
  }

  if (readyCandidates.length === 0) {
    return { created: 0, skipped: skipped.size };
  }

  const batchResult = await createTodoistTasksBatch(meetingResults.dateStr, readyCandidates);
  const batchCreatedKeys = new Set<string>();
  const batchSkippedKeys = new Set<string>();

  for (const created of batchResult.created) {
    const candidate = candidateByDedupKey.get(created.dedupKey);
    if (!candidate) {
      continue;
    }
    batchCreatedKeys.add(created.dedupKey);
    persistCreatedTask(candidate, created);
  }

  for (const skippedItem of batchResult.skipped) {
    if (!candidateByDedupKey.has(skippedItem.dedupKey)) {
      continue;
    }
    skipped.set(skippedItem.dedupKey, skippedItem.reason);
    batchSkippedKeys.add(skippedItem.dedupKey);
  }

  for (const candidate of readyCandidates) {
    if (batchCreatedKeys.has(candidate.dedupKey) || batchSkippedKeys.has(candidate.dedupKey)) {
      continue;
    }
    skipped.set(candidate.dedupKey, "No terminal Todoist result was returned for this action item.");
  }

  return {
    created: batchCreatedKeys.size,
    skipped: skipped.size,
  };
}

function buildCandidates(meetingResults: MeetingPostProcessResult): ActionItemTaskCandidate[] {
  const candidates: ActionItemTaskCandidate[] = [];
  const seenDedupKeys = new Set<string>();
  for (const meeting of meetingResults.meetings) {
    for (const actionItem of meeting.actionItems) {
      const content = normalizeText(actionItem);
      if (!content) {
        continue;
      }
      const dedupKey = buildDedupKey(meetingResults.dateStr, content);
      if (seenDedupKeys.has(dedupKey)) {
        continue;
      }
      seenDedupKeys.add(dedupKey);
      const familyKey = `meeting-action|${hashText(content)}`;
      const dueDate = parseDueDate(content, meetingResults.dateStr) ?? addDays(meetingResults.dateStr, 1);
      const description = `From meeting: ${meeting.subject} on ${meetingResults.dateStr}\nDedup key: ${dedupKey}`;
      const projectHints = inferProjectHints(meeting.subject);
      const fingerprint = buildTodoistTaskFingerprint({
        content,
        projectName: projectHints[0] ?? "Inbox",
        dueDate,
        taskType: "meeting-action",
      }) ?? `${content.toLowerCase()}|${dueDate}|meeting-action`;
      candidates.push({
        meetingSubject: meeting.subject,
        meetingTime: meeting.time,
        content,
        description,
        dedupKey,
        familyKey,
        fingerprint,
        dueDate,
        labels: DEFAULT_LABELS,
        projectHints,
        request: {
          content,
          description,
          dueDate,
          labels: DEFAULT_LABELS,
          workgraph: {
            workspaceScope: "microsoft",
            managedBy: "max",
            sourceDedupKey: dedupKey,
            familyKey,
            fingerprint,
            taskType: "meeting-action",
            explanation: `Meeting action item from '${meeting.subject}' on ${meetingResults.dateStr}.`,
          },
        },
      });
    }
  }
  return candidates;
}

async function createTodoistTasksBatch(
  dateStr: string,
  candidates: ActionItemTaskCandidate[],
): Promise<TodoistBatchCreateResult> {
  const prompt = buildTodoistBatchPrompt(dateStr, candidates);
  let finalResponse = "";
  const { sendToOrchestrator } = await import("../copilot/orchestrator.js");
  await sendToOrchestrator(
    prompt,
    { type: "background" },
    (text, done) => {
      if (done) {
        finalResponse = text;
      }
    },
  );
  return parseTodoistBatchResult(finalResponse);
}

function buildTodoistBatchPrompt(dateStr: string, candidates: ActionItemTaskCandidate[]): string {
  return [
    "[Automated Todoist action-item capture]",
    `Process the meeting action items for ${dateStr}.`,
    "",
    "Use Todoist MCP tools only.",
    "",
    "For every candidate below:",
    "1. Check for an active duplicate with `todoist-find-tasks` using the task content and, when useful, the dedup key in the description text.",
    "2. If you find a clear duplicate, do not create a new task; report it as skipped.",
    "3. If there is no clear duplicate, try `todoist-find-projects` with the supplied projectHints. Use the best confident match. If nothing is confident, create the task in Inbox.",
    "4. Create the task with exactly the supplied content, description, due date, and labels.",
    "5. Return one terminal result per candidate.",
    "",
    "Return only this machine-readable block:",
    "TASK_BATCH_RESULT_BEGIN",
    "{",
    '  "created": [',
    '    { "dedupKey": "string", "taskId": "string", "content": "string", "projectId": "string|null", "projectName": "string|null", "sectionId": "string|null", "sectionName": "string|null", "dueDate": "YYYY-MM-DD|null", "url": "string|null" }',
    "  ],",
    '  "skipped": [',
    '    { "dedupKey": "string", "reason": "string", "existingTaskId": "string|null" }',
    "  ]",
    "}",
    "TASK_BATCH_RESULT_END",
    "",
    JSON.stringify({
      date: dateStr,
      candidates: candidates.map((candidate) => ({
        dedupKey: candidate.dedupKey,
        content: candidate.content,
        description: candidate.description,
        dueDate: candidate.dueDate,
        labels: candidate.labels,
        projectHints: candidate.projectHints,
        meetingSubject: candidate.meetingSubject,
        meetingTime: candidate.meetingTime,
      })),
    }, null, 2),
  ].join("\n");
}

function parseTodoistBatchResult(raw: string): TodoistBatchCreateResult {
  const blockMatch = raw.match(/TASK_BATCH_RESULT_BEGIN\s*([\s\S]*?)\s*TASK_BATCH_RESULT_END/iu);
  const jsonText = blockMatch?.[1]?.trim() ?? extractJsonObject(raw);
  if (!jsonText) {
    throw new Error("Todoist batch creation did not return a machine-readable result.");
  }

  const parsed = JSON.parse(jsonText) as Partial<TodoistBatchCreateResult>;
  return {
    created: Array.isArray(parsed.created)
      ? parsed.created.flatMap((item) => normalizeCreatedItem(item))
      : [],
    skipped: Array.isArray(parsed.skipped)
      ? parsed.skipped.flatMap((item) => normalizeSkippedItem(item))
      : [],
  };
}

function normalizeCreatedItem(value: unknown): TodoistBatchCreateSuccess[] {
  if (!isRecord(value)) {
    return [];
  }
  const dedupKey = normalizeText(value.dedupKey);
  const taskId = normalizeText(value.taskId);
  if (!dedupKey || !taskId) {
    return [];
  }
  return [{
    dedupKey,
    taskId,
    content: normalizeText(value.content),
    projectId: normalizeText(value.projectId),
    projectName: normalizeText(value.projectName),
    sectionId: normalizeText(value.sectionId),
    sectionName: normalizeText(value.sectionName),
    dueDate: normalizeText(value.dueDate),
    url: normalizeText(value.url),
  }];
}

function normalizeSkippedItem(value: unknown): TodoistBatchCreateSkipped[] {
  if (!isRecord(value)) {
    return [];
  }
  const dedupKey = normalizeText(value.dedupKey);
  const reason = normalizeText(value.reason);
  if (!dedupKey || !reason) {
    return [];
  }
  return [{
    dedupKey,
    reason,
    existingTaskId: normalizeText(value.existingTaskId),
  }];
}

function persistCreatedTask(
  candidate: ActionItemTaskCandidate,
  created: TodoistBatchCreateSuccess,
): void {
  const title = created.content ?? candidate.content;
  upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: created.taskId,
    projectId: created.projectId,
    dueDate: created.dueDate ?? candidate.dueDate,
    title,
    summary: candidate.description,
    url: created.url,
    fingerprint: candidate.fingerprint,
    metadata: {
      workspaceScope: "microsoft",
      managedBy: "max",
      scopeClass: "managed",
      projectId: created.projectId ?? null,
      projectName: created.projectName ?? null,
      sectionId: created.sectionId ?? null,
      sectionName: created.sectionName ?? null,
      sourceDedupKey: candidate.dedupKey,
      familyKey: candidate.familyKey,
      fingerprint: candidate.fingerprint,
      taskType: "meeting-action",
      explanation: `Meeting action item from '${candidate.meetingSubject}'.`,
      dueDate: created.dueDate ?? candidate.dueDate,
      isCompleted: false,
      isArchived: false,
    },
  });

  logAutonomousAction(
    "task_create",
    `Created Todoist task '${title}' from meeting '${candidate.meetingSubject}'.`,
    created.taskId,
    `meeting-action:${candidate.dedupKey}`,
  );
}

function findSimilarOpenTask(
  records: ReturnType<typeof listEntityCatalogRecords>,
  content: string,
): { title: string } | undefined {
  const normalizedContent = normalizeForSimilarity(content);
  if (!normalizedContent) {
    return undefined;
  }

  for (const record of records) {
    const metadata = parseStoredTodoistTaskMetadata(record);
    if (metadata?.isCompleted || metadata?.isArchived) {
      continue;
    }
    const title = normalizeText(record.title);
    const normalizedTitle = normalizeForSimilarity(title);
    if (!normalizedTitle) {
      continue;
    }
    if (normalizedTitle === normalizedContent || similarityScore(normalizedTitle, normalizedContent) >= 0.92) {
      return { title: title ?? record.canonicalId };
    }
  }

  return undefined;
}

function similarityScore(left: string, right: string): number {
  const leftTokens = new Set(left.split(" ").filter(Boolean));
  const rightTokens = new Set(right.split(" ").filter(Boolean));
  if (leftTokens.size === 0 || rightTokens.size === 0) {
    return 0;
  }
  let overlap = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      overlap += 1;
    }
  }
  return overlap / Math.max(leftTokens.size, rightTokens.size);
}

function buildDedupKey(dateStr: string, content: string): string {
  return `meeting-action|${dateStr}|${hashText(content)}`;
}

function hashText(value: string): string {
  return createHash("sha1").update(normalizeForSimilarity(value)).digest("hex").slice(0, 16);
}

function inferProjectHints(subject: string): string[] {
  return Array.from(new Set(
    normalizeText(subject)
      ?.split(/[^a-z0-9+#&/.-]+/iu)
      .map((part) => part.trim())
      .filter((part) => part.length >= 3)
      .filter((part) => !PROJECT_HINT_STOPWORDS.has(part.toLowerCase()))
      .slice(0, 5) ?? [],
  ));
}

function parseDueDate(actionItem: string, meetingDate: string): string | undefined {
  const normalized = normalizeText(actionItem)?.toLowerCase() ?? "";
  if (!normalized) {
    return undefined;
  }

  const isoMatch = normalized.match(/\b(20\d{2}-\d{2}-\d{2})\b/u);
  if (isoMatch) {
    return isoMatch[1];
  }

  const dottedMatch = normalized.match(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/u);
  if (dottedMatch) {
    return toIsoDate(Number(dottedMatch[3]), Number(dottedMatch[2]), Number(dottedMatch[1]));
  }

  const slashMatch = normalized.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\b/u);
  if (slashMatch) {
    const meetingYear = Number(meetingDate.slice(0, 4));
    return toIsoDate(
      slashMatch[3] ? Number(slashMatch[3]) : meetingYear,
      Number(slashMatch[1]),
      Number(slashMatch[2]),
    );
  }

  if (normalized.includes("today")) {
    return meetingDate;
  }
  if (normalized.includes("tomorrow")) {
    return addDays(meetingDate, 1);
  }

  const weekdayMatch = normalized.match(/\b(?:by|before|on|next)?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/u);
  if (weekdayMatch) {
    return resolveWeekdayDate(meetingDate, weekdayMatch[1]);
  }

  return undefined;
}

function resolveWeekdayDate(baseDate: string, weekdayName: string): string | undefined {
  const targetWeekday = WEEKDAY_INDEX[weekdayName.toLowerCase()];
  if (targetWeekday === undefined) {
    return undefined;
  }
  const base = new Date(`${baseDate}T12:00:00`);
  if (Number.isNaN(base.getTime())) {
    return undefined;
  }
  let delta = targetWeekday - base.getDay();
  if (delta <= 0) {
    delta += 7;
  }
  base.setDate(base.getDate() + delta);
  return base.toISOString().slice(0, 10);
}

function addDays(baseDate: string, days: number): string {
  const base = new Date(`${baseDate}T12:00:00`);
  if (Number.isNaN(base.getTime())) {
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
  base.setDate(base.getDate() + days);
  return base.toISOString().slice(0, 10);
}

function toIsoDate(year: number, month: number, day: number): string | undefined {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return undefined;
  }
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return date.toISOString().slice(0, 10);
}

function extractJsonObject(raw: string): string | undefined {
  const fencedMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/iu);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }
  const firstBrace = raw.indexOf("{");
  const lastBrace = raw.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return raw.slice(firstBrace, lastBrace + 1).trim();
  }
  return undefined;
}

function normalizeText(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > 0 ? normalized : undefined;
}

function normalizeForSimilarity(value: string | undefined): string {
  return normalizeText(value)
    ?.toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim() ?? "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
