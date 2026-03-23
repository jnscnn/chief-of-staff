import { InlineKeyboard } from "grammy";
import {
  listAutomationProposals,
  listEntityCatalogRecords,
  type AutomationProposalRecord,
  type EntityCatalogRecord,
} from "../store/db.js";
import { getCachedCalendarEvents, type CalendarEvent } from "../graph/calendar.js";
import { humanizeProposalTitle, toHumanizedTelegramContent } from "../humanize.js";
import { formatCompactCard } from "./formatter.js";
import type { TelegramInlineScreen } from "./proposal-surface.js";

const MAX_ITEMS = 5;
const MAX_PROPOSALS = 3;
const MAX_SCREEN_LENGTH = 3200;

interface NextScreenData {
  proposals: AutomationProposalRecord[];
  topTask: TaskItem | null;
  nextMeeting: MeetingItem | null;
}

interface TaskItem {
  taskId: string;
  title: string;
  dueLabel: string;
}

interface MeetingItem {
  subject: string;
  minutesUntil: number;
}

function buildScreen(text: string, replyMarkup: InlineKeyboard): TelegramInlineScreen {
  const content = toHumanizedTelegramContent(text, { variant: "message" });
  return {
    formatted: content.formatted,
    fallback: content.fallback,
    replyMarkup,
  };
}

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

interface TaskMetadata {
  dueDate?: string;
  deadlineDate?: string;
  priority?: number;
  isCompleted?: boolean;
}

function parseTaskMetadata(metadataJson: string | null): TaskMetadata {
  if (!metadataJson) return {};
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as TaskMetadata;
  } catch {
    return {};
  }
}

function loadTopTask(): TaskItem | null {
  const records = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: 200,
  });

  const today = getTodayDateString();
  const candidates: Array<{ record: EntityCatalogRecord; meta: TaskMetadata }> = [];

  for (const record of records) {
    const meta = parseTaskMetadata(record.metadataJson);
    if (meta.isCompleted) continue;
    const due = meta.dueDate ?? meta.deadlineDate ?? null;
    if (due && due <= today) {
      candidates.push({ record, meta });
    }
  }

  if (candidates.length === 0) {
    // Fall back to any non-completed task
    for (const record of records) {
      const meta = parseTaskMetadata(record.metadataJson);
      if (!meta.isCompleted) {
        candidates.push({ record, meta });
        break;
      }
    }
  }

  if (candidates.length === 0) return null;

  // Sort by priority desc, then due date asc
  candidates.sort((a, b) => {
    const pa = a.meta.priority ?? 1;
    const pb = b.meta.priority ?? 1;
    if (pb !== pa) return pb - pa;
    const da = a.meta.dueDate ?? a.meta.deadlineDate ?? "9999";
    const db = b.meta.dueDate ?? b.meta.deadlineDate ?? "9999";
    return da.localeCompare(db);
  });

  const best = candidates[0];
  const due = best.meta.dueDate ?? best.meta.deadlineDate ?? null;
  let dueLabel: string;
  if (!due) {
    dueLabel = "no due date";
  } else if (due === today) {
    dueLabel = "due today";
  } else if (due < today) {
    dueLabel = `overdue (${due})`;
  } else {
    dueLabel = `due ${due}`;
  }

  return {
    taskId: best.record.sourceKey,
    title: best.record.title ?? "(untitled)",
    dueLabel,
  };
}

function loadNextMeeting(): MeetingItem | null {
  const events = getCachedCalendarEvents();
  if (!events || events.length === 0) return null;

  const now = new Date();
  let closest: CalendarEvent | null = null;
  let closestMinutes = Infinity;

  for (const event of events) {
    if (!event.start) continue;
    const startTime = new Date(event.start);
    const diffMs = startTime.getTime() - now.getTime();
    if (diffMs < -30 * 60_000) continue; // skip meetings that started >30min ago
    const minutes = Math.round(diffMs / 60_000);
    if (minutes < closestMinutes) {
      closest = event;
      closestMinutes = minutes;
    }
  }

  if (!closest) return null;

  return {
    subject: closest.subject,
    minutesUntil: closestMinutes,
  };
}

function formatMinutesUntil(minutes: number): string {
  if (minutes <= 0) return "now";
  if (minutes < 60) return `in ${minutes}min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder > 0 ? `in ${hours}h ${remainder}min` : `in ${hours}h`;
}

function loadNextScreenData(): NextScreenData {
  const proposals = listAutomationProposals("pending", MAX_PROPOSALS);
  const topTask = loadTopTask();
  const nextMeeting = loadNextMeeting();
  return { proposals, topTask, nextMeeting };
}

function truncateTitle(title: string, maxLen: number): string {
  if (title.length <= maxLen) return title;
  return `${title.slice(0, maxLen - 1).trimEnd()}…`;
}

export function buildNextScreen(): TelegramInlineScreen {
  const data = loadNextScreenData();
  const { proposals, topTask, nextMeeting } = data;

  const hasAnything = proposals.length > 0 || topTask || nextMeeting;
  if (!hasAnything) {
    const keyboard = new InlineKeyboard()
      .text("📋 Tasks", "task:list:today:0")
      .text("📝 Proposals", "proposal:list:pending:0")
      .row()
      .text("🔄 Refresh", "cmd:next");
    return buildScreen("⚡ **What's Next**\n\n✅ All clear — nothing actionable right now.", keyboard);
  }

  const bullets: string[] = [];
  const keyboard = new InlineKeyboard();
  let itemCount = 0;

  // Proposals section
  if (proposals.length > 0) {
    bullets.push(`📝 **${proposals.length} proposal${proposals.length === 1 ? "" : "s"} waiting**`);
    for (const p of proposals) {
      if (itemCount >= MAX_ITEMS) break;
      const title = truncateTitle(humanizeProposalTitle(p.title), 32);
      bullets.push(`  #${p.id} ${title}`);
      itemCount++;
    }
    // Add approve/reject buttons for pending proposals
    for (const p of proposals.slice(0, 3)) {
      keyboard
        .text(`✅ #${p.id}`, `proposal:approve:${p.id}:pending:0`)
        .text(`🚫 #${p.id}`, `proposal:reject:${p.id}:pending:0`)
        .row();
    }
  }

  // Task section
  if (topTask && itemCount < MAX_ITEMS) {
    const title = truncateTitle(topTask.title, 36);
    bullets.push(`📋 **Top task**`);
    bullets.push(`  ${title} (${topTask.dueLabel})`);
    keyboard
      .text("✅ Done", `task:done:${topTask.taskId}:today:0`)
      .text("⏰ Tomorrow", `task:snooze:${topTask.taskId}:today:0`)
      .row();
    itemCount++;
  }

  // Meeting section
  if (nextMeeting && itemCount < MAX_ITEMS) {
    const title = truncateTitle(nextMeeting.subject, 36);
    const timeLabel = formatMinutesUntil(nextMeeting.minutesUntil);
    bullets.push(`📅 **Next meeting**`);
    bullets.push(`  ${title} ${timeLabel}`);
    keyboard.text("📝 Prep", "trigger:meeting-prep-scan").row();
    itemCount++;
  }

  // Navigation row
  keyboard
    .text("📋 Tasks", "task:list:today:0")
    .text("📝 Proposals", "proposal:list:pending:0")
    .row()
    .text("🔄 Refresh", "cmd:next");

  let text = formatCompactCard("⚡ What's Next", bullets);
  if (text.length > MAX_SCREEN_LENGTH) {
    text = text.slice(0, MAX_SCREEN_LENGTH - 1) + "…";
  }

  return buildScreen(text, keyboard);
}
