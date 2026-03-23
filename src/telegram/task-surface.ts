import { InlineKeyboard } from "grammy";
import {
  listEntityCatalogRecords,
  type EntityCatalogRecord,
} from "../store/db.js";
import { getEntityTimeline, type EntityTimelineEntry } from "../store/entities.js";
import { toHumanizedTelegramContent } from "../humanize.js";
import type { TelegramInlineScreen } from "./proposal-surface.js";

const TASK_PAGE_SIZE = 5;
const MAX_TASK_FETCH = 200;
const MAX_DETAIL_TEXT_LENGTH = 3200;
const MAX_LIST_TITLE_LENGTH = 44;
const MAX_RELATED_ENTRIES = 4;

export type TaskListFilter = "today" | "overdue" | "all";

export interface TaskNavigation {
  filter: TaskListFilter;
  page: number;
}

export type TaskCallbackAction =
  | { kind: "task_list"; navigation: TaskNavigation }
  | { kind: "task_detail"; taskId: string; navigation: TaskNavigation }
  | { kind: "task_done"; taskId: string; navigation: TaskNavigation }
  | { kind: "task_snooze"; taskId: string; navigation: TaskNavigation };

interface TaskMetadata {
  dueDate?: string;
  deadlineDate?: string;
  priority?: number;
  projectName?: string;
  projectId?: string;
  isCompleted?: boolean;
  scopeClass?: string;
  managedBy?: string;
}

interface TaskDisplayItem {
  taskId: string;
  title: string;
  description: string | null;
  dueDate: string | null;
  priority: number;
  projectName: string | null;
  isCompleted: boolean;
  updatedAt: string;
}

interface TaskListPage extends TaskNavigation {
  items: TaskDisplayItem[];
  hasNext: boolean;
  hasPrevious: boolean;
  firstItemNumber: number;
  lastItemNumber: number;
}

const FILTER_LABELS: Record<TaskListFilter, string> = {
  today: "Today",
  overdue: "Overdue",
  all: "All",
};

const FILTER_ROW: TaskListFilter[] = ["today", "overdue", "all"];

const PRIORITY_ICONS: Record<number, string> = {
  4: "🔴",
  3: "🟠",
  2: "🔵",
  1: "⚪",
};

const ENTITY_TYPE_ICONS: Record<EntityTimelineEntry["entityType"], string> = {
  email: "📧",
  task: "✅",
  meeting: "📅",
  note: "📝",
  document: "📄",
  proposal: "🧠",
};

function buildScreen(text: string, replyMarkup: InlineKeyboard): TelegramInlineScreen {
  const content = toHumanizedTelegramContent(text, { variant: "message" });
  return {
    formatted: content.formatted,
    fallback: content.fallback,
    replyMarkup,
  };
}

function parseMetadata(metadataJson: string | null): TaskMetadata {
  if (!metadataJson) {
    return {};
  }
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as TaskMetadata;
  } catch {
    return {};
  }
}

function toDisplayItem(record: EntityCatalogRecord): TaskDisplayItem {
  const metadata = parseMetadata(record.metadataJson);
  return {
    taskId: record.sourceKey,
    title: record.title ?? "(untitled)",
    description: record.summary,
    dueDate: metadata.dueDate ?? metadata.deadlineDate ?? null,
    priority: metadata.priority ?? 1,
    projectName: metadata.projectName ?? null,
    isCompleted: metadata.isCompleted ?? false,
    updatedAt: record.updatedAt,
  };
}

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function filterTasks(tasks: TaskDisplayItem[], filter: TaskListFilter): TaskDisplayItem[] {
  if (filter === "all") {
    return tasks.filter((t) => !t.isCompleted);
  }
  const today = getTodayDateString();
  if (filter === "today") {
    return tasks.filter((t) => !t.isCompleted && t.dueDate !== null && t.dueDate <= today);
  }
  // overdue
  return tasks.filter((t) => !t.isCompleted && t.dueDate !== null && t.dueDate < today);
}

function sortTasks(tasks: TaskDisplayItem[]): TaskDisplayItem[] {
  return [...tasks].sort((a, b) => {
    // Higher priority first (4 = urgent, 1 = normal in Todoist)
    if (b.priority !== a.priority) {
      return b.priority - a.priority;
    }
    // Earlier due dates first
    if (a.dueDate && b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate);
    }
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return 0;
  });
}

function loadTaskListPage(filter: TaskListFilter, requestedPage: number): TaskListPage {
  const page = Math.max(0, Math.floor(requestedPage));
  const records = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: MAX_TASK_FETCH,
  });
  const allTasks = records.map(toDisplayItem);
  const filtered = sortTasks(filterTasks(allTasks, filter));

  let safePage = page;
  const offset = safePage * TASK_PAGE_SIZE;
  if (offset >= filtered.length && safePage > 0) {
    safePage = Math.max(0, Math.ceil(filtered.length / TASK_PAGE_SIZE) - 1);
  }

  const safeOffset = safePage * TASK_PAGE_SIZE;
  const items = filtered.slice(safeOffset, safeOffset + TASK_PAGE_SIZE);
  return {
    filter,
    page: safePage,
    items,
    hasNext: filtered.length > safeOffset + TASK_PAGE_SIZE,
    hasPrevious: safePage > 0,
    firstItemNumber: items.length > 0 ? safeOffset + 1 : 0,
    lastItemNumber: safeOffset + items.length,
  };
}

function truncateText(text: string, maxLength: number): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  const slice = normalized.slice(0, Math.max(0, maxLength - 1));
  const splitAt = Math.max(slice.lastIndexOf("\n"), slice.lastIndexOf(" "));
  const cutoff = splitAt >= Math.floor(maxLength * 0.6) ? splitAt : slice.length;
  return `${slice.slice(0, cutoff).trimEnd()}…`;
}

function priorityIcon(priority: number): string {
  return PRIORITY_ICONS[priority] ?? "⚪";
}

function formatDueLabel(dueDate: string | null): string {
  if (!dueDate) {
    return "no due date";
  }
  const today = getTodayDateString();
  if (dueDate === today) {
    return "due today";
  }
  if (dueDate < today) {
    return `overdue (${dueDate})`;
  }
  return `due ${dueDate}`;
}

function buildListCallbackData(filter: TaskListFilter, page: number): string {
  return `task:list:${filter}:${page}`;
}

function buildDetailCallbackData(taskId: string, navigation: TaskNavigation): string {
  return `task:detail:${taskId}:${navigation.filter}:${navigation.page}`;
}

function buildDoneCallbackData(taskId: string, navigation: TaskNavigation): string {
  return `task:done:${taskId}:${navigation.filter}:${navigation.page}`;
}

function buildSnoozeCallbackData(taskId: string, navigation: TaskNavigation): string {
  return `task:snooze:${taskId}:${navigation.filter}:${navigation.page}`;
}

function buildTaskListKeyboard(page: TaskListPage): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  for (const filter of FILTER_ROW) {
    const label = page.filter === filter
      ? `• ${FILTER_LABELS[filter]}`
      : FILTER_LABELS[filter];
    keyboard.text(label, buildListCallbackData(filter, 0));
  }
  keyboard.row();

  for (const task of page.items) {
    const icon = priorityIcon(task.priority);
    const title = truncateText(task.title, 28).replace(/\n/g, " ");
    keyboard.text(
      `${icon} ${title}`,
      buildDetailCallbackData(task.taskId, { filter: page.filter, page: page.page }),
    ).row();
  }

  if (page.hasPrevious) {
    keyboard.text("⬅️ Prev", buildListCallbackData(page.filter, page.page - 1));
  }
  keyboard.text("🔄 Refresh", buildListCallbackData(page.filter, page.page));
  if (page.hasNext) {
    keyboard.text("Next ➡️", buildListCallbackData(page.filter, page.page + 1));
  }

  return keyboard;
}

function formatTaskListItem(task: TaskDisplayItem): string {
  const icon = priorityIcon(task.priority);
  const project = task.projectName ? ` · ${task.projectName}` : "";
  const due = formatDueLabel(task.dueDate);
  return `• ${icon} **${truncateText(task.title, MAX_LIST_TITLE_LENGTH)}**\n  ${due}${project}`;
}

function formatRelatedEntries(
  entries: readonly EntityTimelineEntry[],
): string | undefined {
  const nonProposal = entries.filter((entry) => entry.entityType !== "proposal");
  const preferred = nonProposal.filter((entry) => entry.entityType !== "task");
  const selected = (preferred.length > 0 ? preferred : nonProposal).slice(0, MAX_RELATED_ENTRIES);
  if (selected.length === 0) {
    return undefined;
  }

  return selected
    .map((entry) => {
      const icon = ENTITY_TYPE_ICONS[entry.entityType] ?? "📎";
      return `• ${icon} ${truncateText(entry.title, 72).replace(/\n/g, " ")}`;
    })
    .join("\n");
}

function buildTaskDetailKeyboard(task: TaskDisplayItem, navigation: TaskNavigation): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  keyboard
    .text("✅ Done", buildDoneCallbackData(task.taskId, navigation))
    .text("⏰ Tomorrow", buildSnoozeCallbackData(task.taskId, navigation))
    .row();
  keyboard.text("🔙 Back", buildListCallbackData(navigation.filter, navigation.page));
  if (navigation.filter !== "today") {
    keyboard.text("📋 Today", buildListCallbackData("today", 0));
  }
  if (navigation.filter !== "overdue") {
    keyboard.text("⏰ Overdue", buildListCallbackData("overdue", 0));
  }
  return keyboard;
}

export function buildTaskListScreen(
  filter: TaskListFilter,
  requestedPage = 0,
): TelegramInlineScreen {
  const page = loadTaskListPage(filter, requestedPage);
  const title = filter === "all"
    ? "All tasks"
    : `${FILTER_LABELS[filter]} tasks`;
  const summary = page.items.length === 0
    ? filter === "all"
      ? "No tasks in the entity catalog."
      : `No ${filter} tasks right now.`
    : `Showing ${page.firstItemNumber}–${page.lastItemNumber}${page.hasNext ? ", more available." : "."}`;

  const body = page.items.length === 0
    ? undefined
    : page.items.map((task) => formatTaskListItem(task)).join("\n\n");

  const text = [`# ${title}`, summary, body].filter(Boolean).join("\n\n");
  return buildScreen(text, buildTaskListKeyboard(page));
}

export function buildTaskDetailScreen(
  taskId: string,
  navigation: TaskNavigation,
): TelegramInlineScreen {
  const records = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: MAX_TASK_FETCH,
  });
  const record = records.find((r) => r.sourceKey === taskId);

  if (!record) {
    return buildTaskNotFoundScreen(taskId, navigation);
  }

  const task = toDisplayItem(record);
  const metadata = parseMetadata(record.metadataJson);

  const header = [
    `# Task`,
    `**${task.title}**`,
    `Priority: ${priorityIcon(task.priority)} ${task.priority === 4 ? "Urgent" : task.priority === 3 ? "High" : task.priority === 2 ? "Medium" : "Normal"}`,
    `Due: ${formatDueLabel(task.dueDate)}`,
  ];

  if (task.projectName) {
    header.push(`Project: ${task.projectName}`);
  }
  if (metadata.scopeClass) {
    header.push(`Scope: ${metadata.scopeClass}`);
  }
  header.push(`Updated: ${record.updatedAt}`);

  const blocks = [header.join("\n")];
  let budget = MAX_DETAIL_TEXT_LENGTH - blocks[0].length;

  if (task.description && budget > 80) {
    const desc = truncateText(task.description, Math.min(500, budget - 20));
    const section = `## Description\n${desc}`;
    blocks.push(section);
    budget -= section.length + 2;
  }

  if (budget > 80) {
    const relatedBlock = formatRelatedEntries(getEntityTimeline(record.canonicalId));
    if (relatedBlock) {
      const section = `## 📎 Related\n${relatedBlock}`;
      blocks.push(section);
      budget -= section.length + 2;
    }
  }

  return buildScreen(
    blocks.join("\n\n"),
    buildTaskDetailKeyboard(task, navigation),
  );
}

function buildTaskNotFoundScreen(
  taskId: string,
  navigation: TaskNavigation,
): TelegramInlineScreen {
  const keyboard = new InlineKeyboard()
    .text("🔙 Back", buildListCallbackData(navigation.filter, navigation.page))
    .text("📋 Today", buildListCallbackData("today", 0));

  return buildScreen(
    `# Task\n\nTask ${taskId} not found in the entity catalog. It may have been completed or removed.`,
    keyboard,
  );
}

function parseTaskListFilter(value?: string): TaskListFilter | null {
  if (!value) {
    return null;
  }
  return value in FILTER_LABELS ? value as TaskListFilter : null;
}

function parsePageNumber(value?: string): number | null {
  const page = Number.parseInt(value ?? "", 10);
  return Number.isInteger(page) && page >= 0 ? page : null;
}

export function parseTaskCallbackData(data: string): TaskCallbackAction | null {
  const parts = data.split(":");
  if (parts[0] !== "task") {
    return null;
  }

  if (parts[1] === "list" && parts.length === 4) {
    const filter = parseTaskListFilter(parts[2]);
    const page = parsePageNumber(parts[3]);
    if (!filter || page === null) {
      return null;
    }
    return { kind: "task_list", navigation: { filter, page } };
  }

  if (
    (parts[1] === "detail" || parts[1] === "done" || parts[1] === "snooze") &&
    parts.length === 5
  ) {
    const taskId = parts[2];
    const filter = parseTaskListFilter(parts[3]);
    const page = parsePageNumber(parts[4]);
    if (!taskId || !filter || page === null) {
      return null;
    }
    const kind = parts[1] === "detail"
      ? "task_detail" as const
      : parts[1] === "done"
        ? "task_done" as const
        : "task_snooze" as const;
    return { kind, taskId, navigation: { filter, page } };
  }

  return null;
}
