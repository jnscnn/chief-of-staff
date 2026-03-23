import { InlineKeyboard } from "grammy";
import {
  getWorkflowRun,
  listExecutionTraces,
  listWorkflowRuns,
  type WorkflowRunRecord,
  type WorkflowRunStatus,
} from "../store/db.js";
import {
  describeWorkflowRunList,
  formatWorkflowRunListTimestamp,
  formatWorkflowRunStatusText,
  getWorkflowRunOutcomePreview,
  summarizeWorkflowRunText,
  type WorkflowRunListFilters,
} from "../workflow-runs/observability.js";
import { toHumanizedTelegramContent } from "../humanize.js";
import type { TelegramInlineScreen } from "./proposal-surface.js";

const RUN_PAGE_SIZE = 5;
const MAX_DETAIL_TEXT_LENGTH = 3200;

export type RunListFilter = WorkflowRunStatus | "recent";

export interface RunNavigation {
  filter: RunListFilter;
  page: number;
}

export type RunCallbackAction =
  | { kind: "run_list"; navigation: RunNavigation }
  | { kind: "run_detail"; runId: number; navigation: RunNavigation }
  | { kind: "run_rerun"; runId: number; navigation: RunNavigation };

const STATUS_ICONS: Record<WorkflowRunStatus | "recent", string> = {
  pending: "⏳",
  running: "🏃",
  completed: "✅",
  failed: "⚠️",
  recent: "🕐",
};

const FILTER_LABELS: Record<RunListFilter, string> = {
  recent: "Recent",
  running: "Running",
  completed: "Done",
  failed: "Failed",
  pending: "Pending",
};

const FILTER_ROW: RunListFilter[] = ["recent", "running", "completed", "failed"];

interface RunListPage extends RunNavigation {
  items: WorkflowRunRecord[];
  hasNext: boolean;
  hasPrevious: boolean;
  firstItemNumber: number;
  lastItemNumber: number;
}

function buildScreen(text: string, replyMarkup: InlineKeyboard): TelegramInlineScreen {
  const content = toHumanizedTelegramContent(text, { variant: "message" });
  return {
    formatted: content.formatted,
    fallback: content.fallback,
    replyMarkup,
  };
}

function filtersForRunListFilter(filter: RunListFilter): WorkflowRunListFilters {
  if (filter === "recent") {
    return {};
  }
  return { status: filter };
}

function loadRunListPage(filter: RunListFilter, requestedPage: number): RunListPage {
  const page = Math.max(0, Math.floor(requestedPage));
  const offset = page * RUN_PAGE_SIZE;
  const limit = Math.max(RUN_PAGE_SIZE + 1, offset + RUN_PAGE_SIZE + 1);
  const runs = listWorkflowRuns({ ...filtersForRunListFilter(filter), limit });

  let safePage = page;
  if (offset >= runs.length && safePage > 0) {
    safePage = Math.max(0, Math.ceil(runs.length / RUN_PAGE_SIZE) - 1);
  }

  const safeOffset = safePage * RUN_PAGE_SIZE;
  const items = runs.slice(safeOffset, safeOffset + RUN_PAGE_SIZE);
  return {
    filter,
    page: safePage,
    items,
    hasNext: runs.length > safeOffset + RUN_PAGE_SIZE,
    hasPrevious: safePage > 0,
    firstItemNumber: items.length > 0 ? safeOffset + 1 : 0,
    lastItemNumber: safeOffset + items.length,
  };
}

function formatRunStatus(status: WorkflowRunStatus): string {
  return `${STATUS_ICONS[status]} ${formatWorkflowRunStatusText(status)}`;
}

function buildRunListCallbackData(filter: RunListFilter, page: number): string {
  return `run:list:${filter}:${page}`;
}

function buildRunDetailCallbackData(runId: number, navigation: RunNavigation): string {
  return `run:detail:${runId}:${navigation.filter}:${navigation.page}`;
}

function buildRunListKeyboard(page: RunListPage): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  for (const filter of FILTER_ROW) {
    const label = page.filter === filter
      ? `• ${FILTER_LABELS[filter]}`
      : FILTER_LABELS[filter];
    keyboard.text(label, buildRunListCallbackData(filter, 0));
  }
  keyboard.row();

  for (const run of page.items) {
    const icon = STATUS_ICONS[run.status];
    const slug = run.workflowSlug.length > 20
      ? `${run.workflowSlug.slice(0, 18)}…`
      : run.workflowSlug;
    keyboard.text(
      `${icon} #${run.id} ${slug}`,
      buildRunDetailCallbackData(run.id, { filter: page.filter, page: page.page }),
    ).row();
  }

  if (page.hasPrevious) {
    keyboard.text("⬅️ Prev", buildRunListCallbackData(page.filter, page.page - 1));
  }
  keyboard.text("🔄 Refresh", buildRunListCallbackData(page.filter, page.page));
  if (page.hasNext) {
    keyboard.text("Next ➡️", buildRunListCallbackData(page.filter, page.page + 1));
  }

  return keyboard;
}

function formatRunListItem(run: WorkflowRunRecord): string {
  const preview = getWorkflowRunOutcomePreview(run, { maxLength: 120, singleLine: true });
  const lines = [
    `• ${formatRunStatus(run.status)} — **${run.workflowSlug}** #${run.id}`,
    `  ${run.triggerKind} · ${formatWorkflowRunListTimestamp(run)}`,
  ];
  if (preview) {
    lines.push(`  ${preview.text}`);
  }
  return lines.join("\n");
}

export function buildRunListScreen(
  filter: RunListFilter,
  requestedPage = 0,
): TelegramInlineScreen {
  const page = loadRunListPage(filter, requestedPage);
  const title = filter === "recent"
    ? "Recent workflow runs"
    : `${FILTER_LABELS[filter]} runs`;
  const summary = page.items.length === 0
    ? filter === "recent"
      ? "No runs yet."
      : `No ${filter} runs right now.`
    : `Showing ${page.firstItemNumber}–${page.lastItemNumber}${page.hasNext ? ", more available." : "."}`;

  const body = page.items.length === 0
    ? undefined
    : page.items.map((run) => formatRunListItem(run)).join("\n\n");

  const text = [`# ${title}`, summary, body].filter(Boolean).join("\n\n");
  return buildScreen(text, buildRunListKeyboard(page));
}

function buildRunRerunCallbackData(runId: number, navigation: RunNavigation): string {
  return `run:rerun:${runId}:${navigation.filter}:${navigation.page}`;
}

function buildRunDetailKeyboard(run: WorkflowRunRecord, navigation: RunNavigation): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  keyboard.text("🔙 Back", buildRunListCallbackData(navigation.filter, navigation.page));
  if (run.status === "completed" || run.status === "failed") {
    keyboard.text("🔄 Rerun", buildRunRerunCallbackData(run.id, navigation));
  }
  if (navigation.filter !== "recent") {
    keyboard.text("🕐 Recent", buildRunListCallbackData("recent", 0));
  }
  if (navigation.filter !== "failed" && run.status === "failed") {
    keyboard.text("⚠️ Failed", buildRunListCallbackData("failed", 0));
  }
  return keyboard;
}

export function buildRunDetailScreen(
  run: WorkflowRunRecord,
  navigation: RunNavigation,
): TelegramInlineScreen {
  const header = [
    `# Run #${run.id}`,
    `**${run.workflowSlug}**`,
    `Status: ${formatRunStatus(run.status)}`,
    `Trigger: ${run.triggerKind}`,
    `Created: ${run.createdAt}`,
  ];
  if (run.scheduledFor) {
    header.push(`Scheduled: ${run.scheduledFor}`);
  }
  if (run.startedAt) {
    header.push(`Started: ${run.startedAt}`);
  }
  if (run.completedAt) {
    header.push(`Completed: ${run.completedAt}`);
  }

  const blocks = [header.join("\n")];
  let budget = MAX_DETAIL_TEXT_LENGTH - blocks[0].length;

  if (run.status === "completed" && run.resultSummary) {
    const result = summarizeWorkflowRunText(run.resultSummary, {
      kind: "result",
      workflowSlug: run.workflowSlug,
      maxLength: Math.min(1200, budget - 20),
      maxLines: 8,
      singleLine: false,
    });
    if (result) {
      const section = `## Result\n${result}`;
      blocks.push(section);
      budget -= section.length + 2;
    }
  } else if (run.status === "failed" && run.errorMessage) {
    const error = summarizeWorkflowRunText(run.errorMessage, {
      kind: "error",
      workflowSlug: run.workflowSlug,
      maxLength: Math.min(1200, budget - 20),
      maxLines: 8,
      singleLine: false,
    });
    if (error) {
      const section = `## Error\n${error}`;
      blocks.push(section);
      budget -= section.length + 2;
    }
  } else {
    const preview = getWorkflowRunOutcomePreview(run, { maxLength: 400, singleLine: false });
    if (preview) {
      const section = `## ${preview.label}\n${preview.text}`;
      blocks.push(section);
      budget -= section.length + 2;
    }
  }

  if (budget > 100) {
    const traces = listExecutionTraces({ workflowRunId: run.id, limit: 6 });
    if (traces.length > 0) {
      const traceText = traces
        .map((t) => `${t.createdAt} · ${t.message}`)
        .join("\n");
      const section = `## Trace\n${traceText}`;
      if (section.length < budget) {
        blocks.push(section);
      }
    }
  }

  return buildScreen(
    blocks.join("\n\n"),
    buildRunDetailKeyboard(run, navigation),
  );
}

export function buildRunNotFoundScreen(
  runId: number,
  navigation: RunNavigation,
): TelegramInlineScreen {
  const keyboard = new InlineKeyboard()
    .text("🔙 Back", buildRunListCallbackData(navigation.filter, navigation.page))
    .text("🕐 Recent", buildRunListCallbackData("recent", 0));

  return buildScreen(
    `# Run #${runId}\n\nWorkflow run not found.`,
    keyboard,
  );
}

export function parseRunCallbackData(data: string): RunCallbackAction | null {
  const parts = data.split(":");
  if (parts[0] !== "run") {
    return null;
  }

  if (parts[1] === "list" && parts.length === 4) {
    const filter = parseRunListFilter(parts[2]);
    const page = parsePageNumber(parts[3]);
    if (!filter || page === null) {
      return null;
    }
    return { kind: "run_list", navigation: { filter, page } };
  }

  if (parts[1] === "detail" && parts.length === 5) {
    const runId = parseRunId(parts[2]);
    const filter = parseRunListFilter(parts[3]);
    const page = parsePageNumber(parts[4]);
    if (runId === null || !filter || page === null) {
      return null;
    }
    return { kind: "run_detail", runId, navigation: { filter, page } };
  }

  if (parts[1] === "rerun" && parts.length === 5) {
    const runId = parseRunId(parts[2]);
    const filter = parseRunListFilter(parts[3]);
    const page = parsePageNumber(parts[4]);
    if (runId === null || !filter || page === null) {
      return null;
    }
    return { kind: "run_rerun", runId, navigation: { filter, page } };
  }

  return null;
}

function parseRunListFilter(value?: string): RunListFilter | null {
  if (!value) {
    return null;
  }
  return value in FILTER_LABELS ? value as RunListFilter : null;
}

function parseRunId(value?: string): number | null {
  const id = Number.parseInt(value ?? "", 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function parsePageNumber(value?: string): number | null {
  const page = Number.parseInt(value ?? "", 10);
  return Number.isInteger(page) && page >= 0 ? page : null;
}

export function buildRunQuickActionKeyboard(text: string): InlineKeyboard | undefined {
  const ids = Array.from(
    new Set(
      Array.from(text.matchAll(/\bworkflow\s+run\s+#(\d+)\b/gi))
        .map((match) => parseRunId(match[1]))
        .filter((id): id is number => id !== null),
    ),
  ).slice(0, 3);

  if (ids.length === 0) {
    return undefined;
  }

  const keyboard = new InlineKeyboard();
  for (const runId of ids) {
    keyboard.text(
      `Run #${runId}`,
      buildRunDetailCallbackData(runId, { filter: "recent", page: 0 }),
    ).row();
  }
  keyboard
    .text("🕐 Recent", buildRunListCallbackData("recent", 0))
    .text("⚠️ Failed", buildRunListCallbackData("failed", 0));
  return keyboard;
}
