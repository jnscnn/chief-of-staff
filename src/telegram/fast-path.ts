import { config } from "../config.js";
import { getWorkers } from "../copilot/orchestrator.js";
import {
  getWorkflowHealthScorecard,
  listAutomationProposals,
  listWorkflowRuns,
} from "../store/db.js";
import { toHumanizedTelegramContent } from "../humanize.js";
import { buildStatusCard } from "./command-palette.js";
import type { TelegramInlineScreen } from "./proposal-surface.js";
import { buildTaskListScreen, type TaskListFilter } from "./task-surface.js";
import { buildNextScreen } from "./next-surface.js";

function buildScreen(text: string, replyMarkup: TelegramInlineScreen["replyMarkup"]): TelegramInlineScreen {
  const content = toHumanizedTelegramContent(text, { variant: "message" });
  return {
    formatted: content.formatted,
    fallback: content.fallback,
    replyMarkup,
  };
}

export function buildFastStatusResponse(): TelegramInlineScreen {
  const workers = Array.from(getWorkers().values());
  const recentRuns = listWorkflowRuns({ limit: 20 });
  const failedRuns = listWorkflowRuns({ status: "failed", limit: 20 });
  const pendingProposals = listAutomationProposals("pending", 100);
  const workflowHealth = getWorkflowHealthScorecard();

  const statusCard = buildStatusCard(
    { model: config.copilotModel },
    { total: workers.length, running: workers.filter((worker) => worker.status === "running").length },
    { recent: recentRuns.length, failed: failedRuns.length },
    { pending: pendingProposals.length },
    workflowHealth,
  );

  return buildScreen(statusCard.text, statusCard.keyboard);
}

export function buildFastTaskList(filter: TaskListFilter = "today"): TelegramInlineScreen {
  return buildTaskListScreen(filter, 0);
}

export function buildFastNextCard(): TelegramInlineScreen {
  return buildNextScreen();
}

export function parseFastTaskListFilter(scope?: string): TaskListFilter | null {
  const normalized = scope?.trim().toLowerCase();
  if (!normalized) {
    return "today";
  }
  if (normalized === "today") {
    return "today";
  }
  if (normalized === "overdue") {
    return "overdue";
  }
  if (normalized === "all") {
    return "all";
  }
  return null;
}
