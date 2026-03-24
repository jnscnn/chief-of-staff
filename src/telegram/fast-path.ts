import { config } from "../config.js";
import { getWorkers } from "../copilot/orchestrator.js";
import {
  getDb,
  getState,
  getWorkflowHealthScorecard,
  listAutomationProposals,
  listWorkflowRuns,
  listEntityCatalogRecords,
} from "../store/db.js";
import { getContacts } from "../store/work-context.js";
import { getCachedCalendarEvents, type CalendarEvent } from "../graph/calendar.js";
import { computeWorkPulse, type WorkPulseResult } from "../intelligence/work-pulse.js";
import { toHumanizedTelegramContent } from "../humanize.js";
import { buildContextualPalette, buildStatusCard, mergeInlineKeyboards } from "./command-palette.js";
import type { TelegramInlineScreen } from "./proposal-surface.js";
import { buildTaskListScreen, type TaskListFilter } from "./task-surface.js";
import { buildNextScreen } from "./next-surface.js";
import { renderCard, TELEGRAM_EMOJI, type CardSection } from "./formatter.js";

function buildScreen(text: string, replyMarkup: TelegramInlineScreen["replyMarkup"]): TelegramInlineScreen {
  const content = toHumanizedTelegramContent(text, { variant: "message" });
  return {
    formatted: content.formatted,
    fallback: content.fallback,
    replyMarkup,
  };
}

interface TaskMetadata {
  dueDate?: string;
  deadlineDate?: string;
  priority?: number;
  isCompleted?: boolean;
}

function parseTaskMetadata(metadataJson: string | null): TaskMetadata {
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

function getTodayDateString(): string {
  const today = new Date();
  return today.toISOString().slice(0, 10);
}

function daysSince(value: string | null | undefined): string {
  if (!value) {
    return "unknown";
  }
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return "unknown";
  }
  const days = Math.max(0, Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000)));
  if (days === 0) {
    return "today";
  }
  if (days === 1) {
    return "1d ago";
  }
  return `${days}d ago`;
}

function formatMinutesUntil(minutes: number): string {
  if (minutes <= 0) {
    return "now";
  }
  if (minutes < 60) {
    return `in ${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder > 0 ? `in ${hours}h ${remainder}m` : `in ${hours}h`;
}

function findNextMeeting(): { subject: string; minutesUntil: number } | null {
  const events = getCachedCalendarEvents();
  if (!events || events.length === 0) {
    return null;
  }

  const now = new Date();
  let closest: CalendarEvent | null = null;
  let closestMinutes = Number.POSITIVE_INFINITY;

  for (const event of events) {
    if (!event.start) {
      continue;
    }

    const startTime = new Date(event.start);
    const diffMinutes = Math.round((startTime.getTime() - now.getTime()) / 60_000);
    if (diffMinutes < -30) {
      continue;
    }
    if (diffMinutes < closestMinutes) {
      closest = event;
      closestMinutes = diffMinutes;
    }
  }

  if (!closest) {
    return null;
  }

  return {
    subject: closest.subject,
    minutesUntil: closestMinutes,
  };
}

function getTodayTaskSummary(): {
  dueToday: number;
  overdue: number;
  topTask?: { id: string; title: string; due: string };
} {
  const today = getTodayDateString();
  const tasks = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: 200,
  });

  let dueToday = 0;
  let overdue = 0;
  let topTask: { id: string; title: string; due: string; priority: number } | undefined;

  for (const task of tasks) {
    const metadata = parseTaskMetadata(task.metadataJson);
    if (metadata.isCompleted) {
      continue;
    }

    const due = metadata.dueDate ?? metadata.deadlineDate ?? null;
    if (!due) {
      continue;
    }

    if (due < today) {
      overdue += 1;
    }
    if (due <= today) {
      dueToday += 1;
    }

    if (!topTask || (metadata.priority ?? 1) > topTask.priority || due < topTask.due) {
      topTask = {
        id: task.sourceKey,
        title: task.title ?? "(untitled)",
        due,
        priority: metadata.priority ?? 1,
      };
    }
  }

  return {
    dueToday,
    overdue,
    ...(topTask ? { topTask: { id: topTask.id, title: topTask.title, due: topTask.due } } : {}),
  };
}

function summarizeSignals(signalsJson: string | null): string[] {
  if (!signalsJson) {
    return ["No detailed health signals are cached yet."];
  }

  try {
    const parsed = JSON.parse(signalsJson) as Record<string, number>;
    const signalLabels: Record<string, string> = {
      recency: "Recency",
      frequency: "Frequency",
      reciprocity: "Reciprocity",
      depth: "Depth",
      commitments: "Commitments",
      sentiment: "Sentiment",
    };

    return Object.entries(signalLabels)
      .filter(([key]) => typeof parsed[key] === "number")
      .sort((a, b) => (parsed[b[0]] ?? 0) - (parsed[a[0]] ?? 0))
      .map(([key, label]) => `${label}: ${Math.round((parsed[key] ?? 0) * 100)}%`);
  } catch {
    return ["Health signals are available, but the details could not be parsed cleanly."];
  }
}

function trendEmoji(delta: number): string {
  if (delta > 2) {
    return TELEGRAM_EMOJI.trend.up;
  }
  if (delta < -2) {
    return TELEGRAM_EMOJI.trend.down;
  }
  return TELEGRAM_EMOJI.trend.stable;
}

function loadWorkPulse(): WorkPulseResult {
  const cached = getState("work_pulse");
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as WorkPulseResult;
      if (
        typeof parsed.score === "number"
        && typeof parsed.trend === "string"
        && typeof parsed.snapshotDate === "string"
        && parsed.dimensions
      ) {
        return {
          score: Math.round(parsed.score),
          dimensions: parsed.dimensions,
          trend: parsed.trend,
          explanation: parsed.explanation ?? "",
          snapshotDate: parsed.snapshotDate,
        };
      }
    } catch {
      // Fall through to live computation.
    }
  }

  return computeWorkPulse();
}

function getPulseTrendArrow(trend: WorkPulseResult["trend"]): string {
  if (trend === "improving") {
    return TELEGRAM_EMOJI.trend.up;
  }
  if (trend === "declining") {
    return TELEGRAM_EMOJI.trend.down;
  }
  return TELEGRAM_EMOJI.trend.stable;
}

export function buildFastStatusResponse(): TelegramInlineScreen {
  const workers = Array.from(getWorkers().values());
  const recentRuns = listWorkflowRuns({ limit: 20 });
  const failedRuns = listWorkflowRuns({ status: "failed", limit: 20 });
  const pendingProposals = listAutomationProposals("pending", 100);
  const workflowHealth = getWorkflowHealthScorecard();
  const workPulse = loadWorkPulse();

  const statusCard = buildStatusCard(
    { model: config.copilotModel },
    { total: workers.length, running: workers.filter((worker) => worker.status === "running").length },
    { recent: recentRuns.length, failed: failedRuns.length },
    { pending: pendingProposals.length },
    workflowHealth,
  );
  const statusText = [
    statusCard.text,
    "",
    `🫀 **Work Pulse:** ${workPulse.score} ${getPulseTrendArrow(workPulse.trend)}`,
    ...(workPulse.trend === "declining" && workPulse.explanation ? [workPulse.explanation] : []),
  ].join("\n");

  return buildScreen(
    statusText,
    mergeInlineKeyboards(statusCard.keyboard, buildContextualPalette("system_status")) ?? statusCard.keyboard,
  );
}

export function buildFastTaskList(filter: TaskListFilter = "today"): TelegramInlineScreen {
  const screen = buildTaskListScreen(filter, 0);
  return {
    ...screen,
    replyMarkup: mergeInlineKeyboards(screen.replyMarkup, buildContextualPalette("task_query")) ?? screen.replyMarkup,
  };
}

export function buildFastNextCard(): TelegramInlineScreen {
  const screen = buildNextScreen();
  return {
    ...screen,
    replyMarkup: mergeInlineKeyboards(screen.replyMarkup, buildContextualPalette("today_summary")) ?? screen.replyMarkup,
  };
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

export function buildPersonHealthCard(contactId: number): TelegramInlineScreen {
  const contact = getContacts({ limit: 500 }).find((candidate) => candidate.id === contactId);
  if (!contact) {
    return renderCard({
      icon: TELEGRAM_EMOJI.domain.people,
      title: "Relationship health",
      sections: [
        { type: "bullets", content: ["I could not find that contact in the local relationship graph."] },
        { type: "footer", content: "Try a more specific name or refresh contacts." },
      ],
      actions: buildContextualPalette("relationship_health"),
    });
  }

  const db = getDb();
  const latest = db.prepare(`
    SELECT health_score, signals_json, snapshot_date
    FROM relationship_health_history
    WHERE contact_id = ?
    ORDER BY snapshot_date DESC
    LIMIT 1
  `).get(contactId) as { health_score: number; signals_json: string | null; snapshot_date: string } | undefined;
  const prior = db.prepare(`
    SELECT health_score
    FROM relationship_health_history
    WHERE contact_id = ?
    ORDER BY snapshot_date DESC
    LIMIT 1 OFFSET 1
  `).get(contactId) as { health_score: number } | undefined;
  const commitments = db.prepare(`
    SELECT
      SUM(CASE WHEN status IN ('open', 'overdue') THEN 1 ELSE 0 END) AS open_count,
      SUM(CASE WHEN status = 'overdue' THEN 1 ELSE 0 END) AS overdue_count
    FROM commitments
    WHERE contact_id = ?
  `).get(contactId) as { open_count: number | null; overdue_count: number | null } | undefined;

  const currentScore = Math.round(latest?.health_score ?? contact.health_score ?? 0);
  const previousScore = Math.round(prior?.health_score ?? currentScore);
  const delta = currentScore - previousScore;
  const relationshipContext = [
    contact.relationship ? `Relationship: ${contact.relationship}` : undefined,
    contact.role ? `Role: ${contact.role}` : undefined,
    contact.email ? `Email: ${contact.email}` : undefined,
  ].filter((value): value is string => Boolean(value));

  const signalBullets = summarizeSignals(latest?.signals_json ?? null);
  const sections: CardSection[] = [
    {
      type: "header",
      content: relationshipContext.join(" · "),
    },
    {
      type: "kv",
      content: [
        { key: "Health", value: `${currentScore}/100` },
        { key: "Trend", value: `${trendEmoji(delta)} ${delta === 0 ? "steady" : `${delta > 0 ? "+" : ""}${delta}`}` },
        { key: "Last seen", value: daysSince(contact.last_interaction) },
      ],
    },
    {
      id: "signals",
      title: "signals",
      type: "bullets",
      content: signalBullets,
      collapsible: true,
      summary: `${TELEGRAM_EMOJI.domain.health} Signal mix: ${signalBullets.length} tracked inputs`,
    },
    {
      type: "bullets",
      content: [
        `${TELEGRAM_EMOJI.status.pending} ${(commitments?.open_count ?? 0)} open commitment${(commitments?.open_count ?? 0) === 1 ? "" : "s"}`,
        `${TELEGRAM_EMOJI.status.warning} ${(commitments?.overdue_count ?? 0)} overdue commitment${(commitments?.overdue_count ?? 0) === 1 ? "" : "s"}`,
      ],
    },
    {
      type: "footer",
      content: latest?.snapshot_date
        ? `Updated from ${latest.snapshot_date} · tap Detail for full signal view`
        : "Updated from the latest cached contact snapshot",
    },
  ];

  return renderCard({
    icon: TELEGRAM_EMOJI.domain.people,
    title: `${contact.name} health`,
    sections,
    actions: buildContextualPalette("relationship_health"),
  });
}

export function buildTodaySummaryCard(): TelegramInlineScreen {
  const proposals = listAutomationProposals("pending", 3);
  const taskSummary = getTodayTaskSummary();
  const nextMeeting = findNextMeeting();

  const proposalBullets = proposals.length > 0
    ? proposals.map((proposal) => `#${proposal.id} ${proposal.title}`)
    : ["No pending proposals right now."];

  const sections: CardSection[] = [
    {
      type: "kv",
      content: [
        { key: "Due today", value: String(taskSummary.dueToday) },
        { key: "Overdue", value: String(taskSummary.overdue) },
        { key: "Pending proposals", value: String(proposals.length) },
      ],
    },
    {
      type: "bullets",
      content: [
        nextMeeting
          ? `${TELEGRAM_EMOJI.domain.calendar} Next meeting: ${nextMeeting.subject} ${formatMinutesUntil(nextMeeting.minutesUntil)}`
          : `${TELEGRAM_EMOJI.domain.calendar} No upcoming meeting is cached right now.`,
        taskSummary.topTask
          ? `${TELEGRAM_EMOJI.domain.tasks} Top task: ${taskSummary.topTask.title} (due ${taskSummary.topTask.due})`
          : `${TELEGRAM_EMOJI.domain.tasks} No urgent tasks are due today.`,
      ],
    },
    {
      id: "proposals",
      title: "proposals",
      type: "bullets",
      content: proposalBullets,
      collapsible: true,
      summary: `${TELEGRAM_EMOJI.domain.inbox} ${proposals.length} proposal${proposals.length === 1 ? "" : "s"} waiting`,
    },
    {
      type: "footer",
      content: "Use Detail for the full proposal list or jump into Tasks/Status below.",
    },
  ];

  return renderCard({
    icon: TELEGRAM_EMOJI.domain.calendar,
    title: "Today at a glance",
    sections,
    actions: buildContextualPalette("today_summary"),
  });
}
