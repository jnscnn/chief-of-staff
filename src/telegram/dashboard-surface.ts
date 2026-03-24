import { InlineKeyboard } from "grammy";
import {
  getDb,
  getState,
  getWorkflowHealthScorecard,
  listAutomationProposals,
  listEntityCatalogRecords,
  type AutomationProposalRecord,
} from "../store/db.js";
import { buildCoreContextSnapshot } from "../memory/core-context.js";
import { computeWorkPulse, type WorkPulseResult } from "../intelligence/work-pulse.js";
import { listHealthSnapshots } from "../intelligence/workstream-health.js";
import { getContacts, getWorkstreams, type ContactRecord } from "../store/work-context.js";
import { getCachedCalendarEvents, type CalendarEvent } from "../graph/calendar.js";
import { toHumanizedTelegramContent } from "../humanize.js";
import type { TelegramInlineScreen } from "./proposal-surface.js";

export type DashboardTab = "today" | "people" | "tasks" | "health";
export type PeopleFilter = "stale" | "all";

export type DashboardCallbackAction =
  | { kind: "tab"; tab: DashboardTab; page: number }
  | { kind: "refresh"; tab: DashboardTab; page: number }
  | { kind: "people_filter"; filter: PeopleFilter; page: number };

interface TaskMetadata {
  dueDate?: string;
  deadlineDate?: string;
  priority?: number;
  isCompleted?: boolean;
}

interface OvernightCycleRow {
  id: number;
  started_at: string;
  status: string;
  summary: string | null;
  phases_json: string;
}

interface DashTaskItem {
  id: string;
  title: string;
  dueDate: string | null;
  priority: number;
  group: "overdue" | "today" | "upcoming";
}

interface OvernightRunSummary {
  id: number;
  startedAt: string;
  status: string;
  summary: string;
  insightCount: number;
  phaseStatuses: Array<{ label: string; status: string }>;
}

const PAGE_SIZE = 5;
const STALE_DEFAULT_DAYS = 30;
const TAB_ORDER: DashboardTab[] = ["today", "people", "tasks", "health"];

const TAB_LABELS: Record<DashboardTab, string> = {
  today: "📅 Today",
  people: "👤 People",
  tasks: "📋 Tasks",
  health: "💚 Health",
};

const TASK_GROUP_LABELS: Record<DashTaskItem["group"], string> = {
  overdue: "Overdue",
  today: "Due today",
  upcoming: "Upcoming",
};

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
    return "↗";
  }
  if (trend === "declining") {
    return "↘";
  }
  return "→";
}

function sparklineFromScores(scores: number[]): string {
  if (scores.length === 0) {
    return "▁";
  }
  const blocks = ["▁", "▂", "▃", "▄", "▅", "▆", "▇"];
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  if (max === min) {
    return blocks[Math.max(0, Math.min(blocks.length - 1, Math.round((max / 100) * (blocks.length - 1))))].repeat(scores.length);
  }
  return scores.map((score) => {
    const normalized = (score - min) / (max - min);
    const index = Math.max(0, Math.min(blocks.length - 1, Math.round(normalized * (blocks.length - 1))));
    return blocks[index];
  }).join("");
}

function loadWorkstreamHealthLines(): string[] {
  return getWorkstreams({ status: "active", limit: 5 }).map((workstream) => {
    const snapshots = listHealthSnapshots("workstream", String(workstream.id), 30).map((snapshot) => Math.round(snapshot.score));
    return `• ${workstream.name} — ${workstream.health_score}/10 ${sparklineFromScores(snapshots.slice(-7))}`;
  });
}

function buildScreen(text: string, replyMarkup: InlineKeyboard): TelegramInlineScreen {
  const content = toHumanizedTelegramContent(text, { variant: "message" });
  return {
    formatted: content.formatted,
    fallback: content.fallback,
    replyMarkup,
  };
}

function getTodayString(): string {
  return new Date().toISOString().slice(0, 10);
}

function truncate(text: string, max: number): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\n+/g, " ").trim();
  return normalized.length <= max ? normalized : `${normalized.slice(0, max - 1).trimEnd()}…`;
}

function daysSince(dateStr: string | null | undefined): number | null {
  if (!dateStr) {
    return null;
  }
  const timestamp = Date.parse(dateStr);
  if (Number.isNaN(timestamp)) {
    return null;
  }
  return Math.max(0, Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000)));
}

function formatDaysAgo(dateStr: string | null | undefined): string {
  const days = daysSince(dateStr);
  if (days === null) {
    return "never";
  }
  if (days === 0) {
    return "today";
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

function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

function parseTaskMeta(metadataJson: string | null): TaskMetadata {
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

function buildTabRow(activeTab: DashboardTab): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const tab of TAB_ORDER) {
    const label = tab === activeTab ? `[ ${TAB_LABELS[tab]} ]` : TAB_LABELS[tab];
    keyboard.text(label, `dash:tab:${tab}:0`);
  }
  return keyboard;
}

function findNextMeeting(): { subject: string; attendeeCount: number; minutesUntil: number } | null {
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
    subject: closest.subject || "(No subject)",
    attendeeCount: Array.isArray(closest.attendees) ? closest.attendees.length : 0,
    minutesUntil: closestMinutes,
  };
}

function loadDashTasks(): DashTaskItem[] {
  const today = getTodayString();
  const records = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: 200,
  });

  const items: DashTaskItem[] = [];
  for (const record of records) {
    const meta = parseTaskMeta(record.metadataJson);
    if (meta.isCompleted) {
      continue;
    }
    const dueDate = meta.dueDate ?? meta.deadlineDate ?? null;
    const group = dueDate === null || dueDate > today
      ? "upcoming"
      : dueDate < today
        ? "overdue"
        : "today";
    items.push({
      id: record.sourceKey,
      title: record.title ?? "(untitled)",
      dueDate,
      priority: meta.priority ?? 1,
      group,
    });
  }

  const groupOrder: Record<DashTaskItem["group"], number> = {
    overdue: 0,
    today: 1,
    upcoming: 2,
  };

  return items.sort((left, right) => {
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

function isStaleContact(contact: ContactRecord): boolean {
  const threshold = contact.staleness_threshold_days ?? contact.cadence_days ?? STALE_DEFAULT_DAYS;
  const silentDays = daysSince(contact.last_interaction);
  return silentDays === null || silentDays >= threshold;
}

function sortContactsByStaleness(contacts: ContactRecord[]): ContactRecord[] {
  return [...contacts].sort((left, right) => {
    const leftDays = daysSince(left.last_interaction) ?? Number.MAX_SAFE_INTEGER;
    const rightDays = daysSince(right.last_interaction) ?? Number.MAX_SAFE_INTEGER;
    if (rightDays !== leftDays) {
      return rightDays - leftDays;
    }
    const leftScore = left.health_score ?? 0;
    const rightScore = right.health_score ?? 0;
    return leftScore - rightScore;
  });
}

function loadLatestOvernightRun(): OvernightRunSummary | null {
  try {
    const db = getDb();
    const row = db.prepare(`
      SELECT id, started_at, status, summary, phases_json
      FROM overnight_cycle_runs
      ORDER BY started_at DESC, id DESC
      LIMIT 1
    `).get() as OvernightCycleRow | undefined;

    if (!row) {
      return null;
    }

    const insightCount = (db.prepare(`
      SELECT COUNT(*) AS count
      FROM connection_insights
      WHERE cycle_run_id = ?
    `).get(row.id) as { count: number } | undefined)?.count ?? 0;

    const parsedPhases = (() => {
      try {
        return JSON.parse(row.phases_json) as Record<string, { status?: string }>;
      } catch {
        return {};
      }
    })();

    const phaseStatuses = [
      ["memory_consolidation", "Memory"],
      ["connection_discovery", "Connections"],
      ["intelligence_synthesis", "Intelligence"],
      ["tomorrow_prep", "Tomorrow"],
      ["vault_consolidation", "Vault"],
      ["report", "Report"],
    ].map(([key, label]) => ({
      label,
      status: parsedPhases[key]?.status ?? "unknown",
    }));

    return {
      id: row.id,
      startedAt: row.started_at,
      status: row.status,
      summary: row.summary ?? "No summary available.",
      insightCount,
      phaseStatuses,
    };
  } catch {
    return null;
  }
}

function getMemoryStats(): { activePromotions: number; pendingPromotions: number; tokenEstimate: number } {
  try {
    const db = getDb();
    const activePromotions = (db.prepare(`
      SELECT COUNT(*) AS count
      FROM memory_promotions
      WHERE demoted_at IS NULL
    `).get() as { count: number } | undefined)?.count ?? 0;
    const pendingPromotions = (db.prepare(`
      SELECT COUNT(*) AS count
      FROM session_reflections
      WHERE promoted = 0
    `).get() as { count: number } | undefined)?.count ?? 0;
    const tokenEstimate = buildCoreContextSnapshot({ maxTokens: 2000 }).tokenEstimate;
    return { activePromotions, pendingPromotions, tokenEstimate };
  } catch {
    return { activePromotions: 0, pendingPromotions: 0, tokenEstimate: 0 };
  }
}

function buildTodayContent(proposals: AutomationProposalRecord[], tasks: DashTaskItem[], overnight: OvernightRunSummary | null): string {
  const lines: string[] = ["# 📅 Dashboard — Today"];
  const workPulse = loadWorkPulse();

  lines.push("", `🫀 **Work Pulse:** ${workPulse.score} ${getPulseTrendArrow(workPulse.trend)}`);
  if (workPulse.trend === "declining" && workPulse.explanation) {
    lines.push(workPulse.explanation);
  }

  const meeting = findNextMeeting();
  if (meeting) {
    const attendeeSuffix = meeting.attendeeCount > 0 ? ` · ${meeting.attendeeCount} attendees` : "";
    lines.push(
      "",
      `🗓 **Next meeting** ${formatMinutesUntil(meeting.minutesUntil)}`,
      `${truncate(meeting.subject, 64)}${attendeeSuffix}`,
    );
  } else {
    lines.push("", "🗓 **Next meeting**", "No upcoming meetings in cache.");
  }

  lines.push("", `⏳ **Pending proposals** (${proposals.length})`);
  if (proposals.length === 0) {
    lines.push("None waiting right now.");
  } else {
    for (const proposal of proposals.slice(0, 3)) {
      lines.push(`• #${proposal.id} ${truncate(proposal.title, 56)}`);
    }
  }

  const dueNow = tasks.filter((task) => task.group === "overdue" || task.group === "today");
  lines.push("", `📋 **Tasks due today** (${dueNow.length})`);
  if (dueNow.length === 0) {
    lines.push("All clear.");
  } else {
    for (const task of dueNow.slice(0, 3)) {
      const dueLabel = task.group === "overdue" ? "overdue" : "today";
      lines.push(`• ${truncate(task.title, 56)} · ${dueLabel}`);
    }
  }

  if (overnight) {
    lines.push("", `🌙 **Overnight insights** — ${overnight.insightCount} from last run (${overnight.status})`);
  } else {
    lines.push("", "🌙 **Overnight insights** — No overnight run yet");
  }

  return lines.join("\n");
}

function buildTodayKeyboard(proposals: AutomationProposalRecord[]): InlineKeyboard {
  const keyboard = buildTabRow("today");
  keyboard.row();

  for (const proposal of proposals.slice(0, 3)) {
    keyboard
      .text(`✅ #${proposal.id}`, `proposal:approve:${proposal.id}:pending:0`)
      .text(`🚫 #${proposal.id}`, `proposal:reject:${proposal.id}:pending:0`)
      .row();
  }

  keyboard
    .text("👤 People", "dash:tab:people:0")
    .text("📋 Tasks", "dash:tab:tasks:0")
    .text("📝 Proposals", "proposal:list:pending:0")
    .row()
    .text("🔄 Refresh", "dash:refresh:today:0");

  return keyboard;
}

function buildPeopleContent(contacts: ContactRecord[], filter: PeopleFilter, page: number): string {
  const filteredContacts = (filter === "stale"
    ? sortContactsByStaleness(contacts).filter(isStaleContact)
    : sortContactsByStaleness(contacts)
  );
  const offset = page * PAGE_SIZE;
  const items = filteredContacts.slice(offset, offset + PAGE_SIZE);

  const lines: string[] = [
    "# 👤 Dashboard — People",
    `${filter === "stale" ? "Stale only" : "All contacts"} · ${filteredContacts.length} total`,
    "",
  ];

  if (items.length === 0) {
    lines.push(filter === "stale" ? "✅ No stale contacts right now." : "No contacts available.");
    return lines.join("\n");
  }

  for (const contact of items) {
    const score = contact.health_score == null ? "📊 —" : `📊 ${Math.round(contact.health_score)}`;
    const status = isStaleContact(contact) ? "stale" : "active";
    lines.push(`👤 **${contact.name}** · ${score} · ${formatDaysAgo(contact.last_interaction)} · ${status}`);
  }

  return lines.join("\n");
}

function buildPeopleKeyboard(contacts: ContactRecord[], filter: PeopleFilter, page: number): InlineKeyboard {
  const filteredContacts = (filter === "stale"
    ? sortContactsByStaleness(contacts).filter(isStaleContact)
    : sortContactsByStaleness(contacts)
  );
  const hasNext = filteredContacts.length > (page + 1) * PAGE_SIZE;
  const hasPrevious = page > 0;

  const keyboard = buildTabRow("people");
  keyboard.row();
  keyboard
    .text(filter === "stale" ? "• Stale" : "Stale", "dash:people:filter:stale:0")
    .text(filter === "all" ? "• All" : "All", "dash:people:filter:all:0")
    .row();

  if (hasPrevious) {
    keyboard.text("⬅️ Prev", `dash:people:filter:${filter}:${page - 1}`);
  }
  keyboard.text("🔄 Refresh", `dash:people:filter:${filter}:${page}`);
  if (hasNext) {
    keyboard.text("Next ➡️", `dash:people:filter:${filter}:${page + 1}`);
  }

  return keyboard;
}

function buildTasksContent(page: number, tasks: DashTaskItem[]): string {
  const total = tasks.length;
  const overdue = tasks.filter((task) => task.group === "overdue").length;
  const dueToday = tasks.filter((task) => task.group === "today").length;
  const offset = page * PAGE_SIZE;
  const items = tasks.slice(offset, offset + PAGE_SIZE);

  const priorityIcons: Record<number, string> = {
    4: "🔴",
    3: "🟠",
    2: "🔵",
    1: "⚪",
  };

  const lines: string[] = [
    "# 📋 Dashboard — Tasks",
    `Total: ${total} · Overdue: ${overdue} · Due today: ${dueToday}`,
    "",
  ];

  if (items.length === 0) {
    lines.push("✅ No tasks to show.");
    return lines.join("\n");
  }

  let lastGroup: DashTaskItem["group"] | null = null;
  for (const task of items) {
    if (task.group !== lastGroup) {
      if (lastGroup !== null) {
        lines.push("");
      }
      lines.push(`**${TASK_GROUP_LABELS[task.group]}**`);
      lastGroup = task.group;
    }
    const dueLabel = task.dueDate ? ` · ${task.dueDate}` : "";
    lines.push(`${priorityIcons[task.priority] ?? "⚪"} ${truncate(task.title, 52)}${dueLabel}`);
  }

  return lines.join("\n");
}

function buildTasksKeyboard(page: number, tasks: DashTaskItem[]): InlineKeyboard {
  const hasNext = tasks.length > (page + 1) * PAGE_SIZE;
  const hasPrevious = page > 0;
  const visibleItems = tasks.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  const keyboard = buildTabRow("tasks");
  keyboard.row();

  for (const task of visibleItems.slice(0, 3)) {
    keyboard
      .text(`✅ ${truncate(task.title, 16)}`, `task:done:${task.id}:all:${page}`)
      .text("⏰", `task:snooze:${task.id}:all:${page}`)
      .row();
  }

  if (hasPrevious) {
    keyboard.text("⬅️ Prev", `dash:tab:tasks:${page - 1}`);
  }
  keyboard.text("🔄 Refresh", `dash:refresh:tasks:${page}`);
  if (hasNext) {
    keyboard.text("Next ➡️", `dash:tab:tasks:${page + 1}`);
  }

  return keyboard;
}

function buildHealthContent(): string {
  const scorecard = getWorkflowHealthScorecard();
  const memory = getMemoryStats();
  const overnight = loadLatestOvernightRun();
  const workstreams = loadWorkstreamHealthLines();
  const lines: string[] = ["# 💚 Dashboard — Health"];

  lines.push("", "**Workflow health (last 24h)**");
  if (scorecard.length === 0) {
    lines.push("• No workflow runs recorded.");
  } else {
    for (const entry of scorecard.slice(0, 6)) {
      lines.push(
        `• ${entry.icon} ${entry.workflowSlug} · ${Math.round(entry.successRate * 100)}% · ${entry.totalRuns} runs`,
      );
    }
  }

  lines.push("", "**Memory**");
  lines.push(`• Core context: ~${memory.tokenEstimate} tokens`);
  lines.push(`• Active promotions: ${memory.activePromotions}`);
  lines.push(`• Pending promotions: ${memory.pendingPromotions}`);

  lines.push("", "**Workstream health**");
  if (workstreams.length === 0) {
    lines.push("• No active workstreams tracked.");
  } else {
    lines.push(...workstreams);
  }

  lines.push("", "**Overnight cycle**");
  if (!overnight) {
    lines.push("• No overnight cycle runs recorded yet.");
  } else {
    lines.push(`• Last run: ${overnight.status} · ${formatDaysAgo(overnight.startedAt)}`);
    lines.push(`• Insights: ${overnight.insightCount}`);
    lines.push(
      `• Phases: ${overnight.phaseStatuses.map((phase) => `${phase.label} ${phase.status}`).join(" · ")}`,
    );
    lines.push(`• ${truncate(overnight.summary, 120)}`);
  }

  lines.push("", "**System**");
  lines.push(`• Uptime: ${formatUptime(Math.floor(process.uptime()))}`);

  return lines.join("\n");
}

function buildHealthKeyboard(): InlineKeyboard {
  const keyboard = buildTabRow("health");
  keyboard.row();
  keyboard.text("🔄 Refresh", "dash:refresh:health:0");
  return keyboard;
}

const VALID_TABS = new Set<DashboardTab>(TAB_ORDER);

function parseTab(value?: string): DashboardTab | null {
  return value && VALID_TABS.has(value as DashboardTab) ? value as DashboardTab : null;
}

function parsePage(value?: string): number | null {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parsePeopleFilter(value?: string): PeopleFilter | null {
  return value === "stale" || value === "all" ? value : null;
}

export function parseDashboardCallbackData(data: string): DashboardCallbackAction | null {
  const parts = data.split(":");
  if (parts[0] !== "dash") {
    return null;
  }

  if (parts[1] === "tab" && parts.length === 4) {
    const tab = parseTab(parts[2]);
    const page = parsePage(parts[3]);
    if (!tab || page === null) {
      return null;
    }
    return { kind: "tab", tab, page };
  }

  if (parts[1] === "refresh" && parts.length === 4) {
    const tab = parseTab(parts[2]);
    const page = parsePage(parts[3]);
    if (!tab || page === null) {
      return null;
    }
    return { kind: "refresh", tab, page };
  }

  if (parts[1] === "people" && parts[2] === "filter" && parts.length === 5) {
    const filter = parsePeopleFilter(parts[3]);
    const page = parsePage(parts[4]);
    if (!filter || page === null) {
      return null;
    }
    return { kind: "people_filter", filter, page };
  }

  return null;
}

export function buildDashboardScreen(
  tab: DashboardTab,
  page = 0,
  peopleFilter: PeopleFilter = "stale",
): TelegramInlineScreen {
  const pendingProposals = listAutomationProposals("pending", 10);
  const tasks = loadDashTasks();
  const overnight = loadLatestOvernightRun();

  switch (tab) {
    case "today":
      return buildScreen(buildTodayContent(pendingProposals, tasks, overnight), buildTodayKeyboard(pendingProposals));
    case "people": {
      const contacts = getContacts({ limit: 200 });
      return buildScreen(
        buildPeopleContent(contacts, peopleFilter, page),
        buildPeopleKeyboard(contacts, peopleFilter, page),
      );
    }
    case "tasks":
      return buildScreen(buildTasksContent(page, tasks), buildTasksKeyboard(page, tasks));
    case "health":
      return buildScreen(buildHealthContent(), buildHealthKeyboard());
  }
}
