import { chiefOfStaffProfile } from "../config.js";
import { getGoals } from "../goals.js";
import { getCachedCalendarEvents, type CalendarEvent } from "../graph/calendar.js";
import { getRecentWrongActionFeedback } from "../store/action-log.js";
import { getDb, getState, setState, listAutomationProposals } from "../store/db.js";
import { getRecentReflections } from "../store/session-reflections.js";
import { getCommitments } from "../store/stakeholder-memory.js";
import { getContacts, getWorkstreams, type ContactRecord, type WorkstreamRecord } from "../store/work-context.js";
import { reconcileManagedTodoistTasks } from "../todoist/relevance.js";
import { recordRecall } from "./recall-tracker.js";

const CORE_CONTEXT_BLOCK_KEY = "core_context_block";
const CORE_CONTEXT_REFRESHED_AT_KEY = "core_context_refreshed_at";
const CORE_CONTEXT_TTL_MS = 4 * 60 * 60 * 1000;

export interface CoreContextOptions {
  maxTokens?: number;
  includeGoals?: boolean;
  includePromoted?: boolean;
  includeContacts?: boolean;
  includeWorkstreams?: boolean;
}

export interface CoreContextSnapshot {
  text: string;
  tokenEstimate: number;
  sections: {
    userProfileAndPriorities: string;
    activeWorkstreams: string;
    criticalContacts: string;
    promotedFacts: string;
    recentJudgments: string;
    recentActionFeedback: string;
    todaysShape: string;
    pendingWork: string;
  };
}

interface CoreContextSection {
  title: keyof CoreContextSnapshot["sections"];
  text: string;
  budget: number;
}

interface PromotionRow {
  id: number;
  source_type: "memory" | "entity" | "reflection";
  source_id: string;
  content: string;
  category: "priority" | "preference" | "workstream" | "contact" | "fact" | "judgment";
  recall_count: number;
}

export function estimateTokens(text: string): number {
  const normalized = text.trim();
  return normalized ? Math.ceil(normalized.length / 4) : 0;
}

function truncateToTokens(text: string, maxTokens: number): string {
  const normalized = text.trim();
  if (!normalized || estimateTokens(normalized) <= maxTokens) {
    return normalized;
  }

  const maxChars = Math.max(1, maxTokens * 4);
  return `${normalized.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function formatDateLabel(value: string | null | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toISOString().slice(0, 10);
}

function formatTodayShape(events: CalendarEvent[] | null): string {
  const todaysEvents = (events ?? [])
    .filter((event) => {
      const start = new Date(event.start);
      if (Number.isNaN(start.getTime())) {
        return false;
      }
      const now = new Date();
      return start.getFullYear() === now.getFullYear()
        && start.getMonth() === now.getMonth()
        && start.getDate() === now.getDate();
    })
    .sort((left, right) => left.start.localeCompare(right.start));

  const meetingCount = todaysEvents.length;
  const focusWindows = meetingCount >= 4
    ? "Heavy meeting day — protect short recovery buffers."
    : meetingCount <= 1
      ? "Light meeting day — preserve deep-work focus blocks."
      : "Balanced meeting day — keep prep and execution in sync.";

  const meetingLines = todaysEvents.slice(0, 3).map((event) => {
    const start = formatDateLabel(event.start) ?? event.start;
    return `- ${event.subject}${start ? ` (${start})` : ""}`;
  });

  return [
    "## Today's Shape",
    `- Meetings today: ${meetingCount}`,
    ...meetingLines,
    `- Focus guidance: ${focusWindows}`,
  ].join("\n");
}

function buildUserProfileSection(budget: number): string {
  const goals = getGoals();
  const lines = [
    "## User Profile & Priorities",
    "- Role: Microsoft chief-of-staff operating across meetings, follow-through, task hygiene, and knowledge capture.",
    `- Preferred drafting languages: ${chiefOfStaffProfile.primaryLanguage}, ${chiefOfStaffProfile.secondaryLanguage}`,
  ];

  if (goals.exists && goals.priorities.length > 0) {
    for (const goal of goals.priorities.slice(0, 5)) {
      lines.push(`- P${goal.rank}: ${goal.name} — ${goal.description} (${goal.timeTarget})`);
    }
  } else {
    const priorityWorkstreams = getWorkstreams({ status: "active", limit: 3 })
      .filter((workstream) => workstream.priority === "critical" || workstream.priority === "high");
    if (priorityWorkstreams.length > 0) {
      for (const workstream of priorityWorkstreams) {
        lines.push(`- Priority workstream: ${workstream.name} (${workstream.priority}, health ${workstream.health_score}/10)`);
      }
    } else {
      lines.push("- No explicit goals are configured yet.");
    }
  }

  return truncateToTokens(lines.join("\n"), budget);
}

function buildWorkstreamSection(budget: number): string {
  const workstreams = getWorkstreams({ status: "active", limit: 5 });
  const lines = ["## Active Workstreams"];
  if (workstreams.length === 0) {
    lines.push("- No active workstreams tracked.");
    return truncateToTokens(lines.join("\n"), budget);
  }

  for (const workstream of workstreams) {
    recordRecall("workstream", String(workstream.id), "core-context");
    const deadline = formatDateLabel(workstream.deadline);
    lines.push(
      `- ${workstream.name} | priority ${workstream.priority} | health ${workstream.health_score}/10${deadline ? ` | deadline ${deadline}` : ""}`,
    );
  }

  return truncateToTokens(lines.join("\n"), budget);
}

function buildContactSection(budget: number): string {
  const contacts = getContacts({ limit: 20 })
    .filter((contact) => contact.priority === "critical" || contact.priority === "high")
    .slice(0, 8);
  const lines = ["## Critical Contacts"];
  if (contacts.length === 0) {
    lines.push("- No critical contacts tracked.");
    return truncateToTokens(lines.join("\n"), budget);
  }

  for (const contact of contacts) {
    recordRecall("contact", String(contact.id), "core-context");
    lines.push(formatContactLine(contact));
  }

  return truncateToTokens(lines.join("\n"), budget);
}

function formatContactLine(contact: ContactRecord): string {
  const details = [
    contact.role ? `role ${contact.role}` : undefined,
    contact.relationship ? `relationship ${contact.relationship}` : undefined,
    contact.last_interaction ? `last interaction ${formatDateLabel(contact.last_interaction)}` : undefined,
  ].filter((value): value is string => Boolean(value));

  return `- ${contact.name}${details.length > 0 ? ` | ${details.join(" | ")}` : ""}`;
}

function buildPromotedFactsSection(budget: number): string {
  const db = getDb();
  const rows = db.prepare(`
    SELECT id, source_type, source_id, content, category, recall_count
    FROM memory_promotions
    WHERE demoted_at IS NULL
    ORDER BY category ASC, last_used_at DESC, id DESC
  `).all() as PromotionRow[];

  const lines = ["## Promoted Facts"];
  if (rows.length === 0) {
    lines.push("- No promoted core facts yet.");
    return truncateToTokens(lines.join("\n"), budget);
  }

  const grouped = new Map<PromotionRow["category"], PromotionRow[]>();
  for (const row of rows) {
    const existing = grouped.get(row.category) ?? [];
    existing.push(row);
    grouped.set(row.category, existing);
    if (row.source_type === "memory" || row.source_type === "entity") {
      recordRecall(row.source_type, row.source_id, "core-context");
    }
  }

  for (const [category, promotions] of grouped) {
    lines.push(`### ${category[0].toUpperCase()}${category.slice(1)}`);
    for (const promotion of promotions) {
      lines.push(`- ${promotion.content}`);
    }
  }

  return truncateToTokens(lines.join("\n"), budget);
}

function buildRecentJudgmentsSection(budget: number): string {
  const judgments = getRecentReflections({ type: "judgment", days: 30, limit: 3 });
  const lines = ["## Recent Judgments"];
  if (judgments.length === 0) {
    lines.push("- No recent judgment reflections.");
    return truncateToTokens(lines.join("\n"), budget);
  }

  for (const reflection of judgments) {
    lines.push(`- ${reflection.content}`);
  }

  return truncateToTokens(lines.join("\n"), budget);
}

function buildRecentActionFeedbackSection(budget: number): string {
  const corrections = getRecentWrongActionFeedback(5);
  const lines = ["## Recent Action Feedback"];
  if (corrections.length === 0) {
    lines.push("- No recent action corrections.");
    return truncateToTokens(lines.join("\n"), budget);
  }

  for (const correction of corrections) {
    const feedback = correction.feedbackText?.trim();
    lines.push(
      `- ${correction.description}${feedback ? ` — Correction: ${feedback}` : ""}`,
    );
  }

  return truncateToTokens(lines.join("\n"), budget);
}

function buildTodaysShapeSection(budget: number): string {
  return truncateToTokens(formatTodayShape(getCachedCalendarEvents()), budget);
}

function buildPendingWorkSection(budget: number): string {
  const lines = ["## Pending Work"];
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  reconcileManagedTodoistTasks({ now });

  // 1. Overdue commitments (deadline < today, status open/overdue)
  const overdueCommitments = getCommitments({ status: "overdue", limit: 5 });
  const openWithPastDeadline = getCommitments({ status: "open", limit: 10 })
    .filter((c) => c.deadline && c.deadline.slice(0, 10) < todayIso);
  const allOverdue = [...overdueCommitments, ...openWithPastDeadline];
  // Deduplicate by id
  const seenIds = new Set<number>();
  const uniqueOverdue = allOverdue.filter((c) => {
    if (seenIds.has(c.id)) return false;
    seenIds.add(c.id);
    return true;
  });

  if (uniqueOverdue.length > 0) {
    lines.push(`- ⚠️ ${uniqueOverdue.length} overdue commitment${uniqueOverdue.length > 1 ? "s" : ""}:`);
    for (const c of uniqueOverdue.slice(0, 3)) {
      const deadlineLabel = formatDateLabel(c.deadline) ?? "no deadline";
      lines.push(`  - "${c.commitment}" (due ${deadlineLabel})`);
    }
  }

  // 2. Stale Todoist managed tasks — open > 7 days with no activity
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const db = getDb();
  const staleTasks = db.prepare(`
    SELECT title, updated_at
    FROM entity_catalog
    WHERE entity_type = 'task'
      AND source_system = 'todoist'
      AND json_extract(metadata_json, '$.managedBy') = 'max'
      AND json_extract(metadata_json, '$.scopeClass') = 'managed'
      AND COALESCE(json_extract(metadata_json, '$.isCompleted'), 0) = 0
      AND COALESCE(json_extract(metadata_json, '$.isArchived'), 0) = 0
      AND updated_at < ?
    ORDER BY updated_at ASC
    LIMIT 5
  `).all(sevenDaysAgo) as Array<{ title: string | null; updated_at: string }>;

  if (staleTasks.length > 0) {
    lines.push(`- 🕐 ${staleTasks.length} stale managed task${staleTasks.length > 1 ? "s" : ""} (no activity 7+ days):`);
    for (const t of staleTasks.slice(0, 2)) {
      const age = Math.floor((now.getTime() - new Date(t.updated_at).getTime()) / (24 * 60 * 60 * 1000));
      lines.push(`  - "${t.title ?? "Untitled"}" (${age}d stale)`);
    }
  }

  // 3. Pending proposals older than 48h
  const pendingProposals = listAutomationProposals("pending", 50);
  const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString();
  const agingProposals = pendingProposals.filter((p) => p.createdAt < fortyEightHoursAgo);

  if (agingProposals.length > 0) {
    lines.push(`- 📋 ${agingProposals.length} pending proposal${agingProposals.length > 1 ? "s" : ""} awaiting decision (48h+):`);
    for (const p of agingProposals.slice(0, 2)) {
      const age = Math.floor((now.getTime() - new Date(p.createdAt).getTime()) / (24 * 60 * 60 * 1000));
      lines.push(`  - "${p.title}" (${age}d pending)`);
    }
  }

  // If nothing is pending, say so concisely
  if (uniqueOverdue.length === 0 && staleTasks.length === 0 && agingProposals.length === 0) {
    lines.push("- No overdue commitments, stale tasks, or aging proposals.");
  }

  return truncateToTokens(lines.join("\n"), budget);
}

function applyHardCap(sections: CoreContextSection[], maxTokens: number): CoreContextSection[] {
  const included: CoreContextSection[] = [];
  let usedTokens = 0;

  for (const section of sections) {
    const sectionTokens = estimateTokens(section.text);
    if (sectionTokens === 0) {
      continue;
    }

    if (usedTokens + sectionTokens <= maxTokens) {
      included.push(section);
      usedTokens += sectionTokens;
      continue;
    }

    const remaining = maxTokens - usedTokens;
    if (remaining <= 0) {
      break;
    }

    included.push({
      ...section,
      text: truncateToTokens(section.text, remaining),
    });
    break;
  }

  return included;
}

export function buildCoreContextSnapshot(opts: CoreContextOptions = {}): CoreContextSnapshot {
  const sections: CoreContextSection[] = [
    { title: "userProfileAndPriorities", text: buildUserProfileSection(300), budget: 300 },
    {
      title: "activeWorkstreams",
      text: opts.includeWorkstreams === false ? "" : buildWorkstreamSection(400),
      budget: 400,
    },
    {
      title: "criticalContacts",
      text: opts.includeContacts === false ? "" : buildContactSection(300),
      budget: 300,
    },
    {
      title: "promotedFacts",
      text: opts.includePromoted === false ? "" : buildPromotedFactsSection(600),
      budget: 600,
    },
    { title: "recentJudgments", text: buildRecentJudgmentsSection(200), budget: 200 },
    { title: "recentActionFeedback", text: buildRecentActionFeedbackSection(250), budget: 250 },
    { title: "todaysShape", text: buildTodaysShapeSection(200), budget: 200 },
    { title: "pendingWork", text: buildPendingWorkSection(200), budget: 200 },
  ];

  const maxTokens = Math.max(200, opts.maxTokens ?? 2000);
  const includedSections = applyHardCap(sections.filter((section) => section.text.trim().length > 0), maxTokens);
  const snapshotSections: CoreContextSnapshot["sections"] = {
    userProfileAndPriorities: "",
    activeWorkstreams: "",
    criticalContacts: "",
    promotedFacts: "",
    recentJudgments: "",
    recentActionFeedback: "",
    todaysShape: "",
    pendingWork: "",
  };

  for (const section of includedSections) {
    snapshotSections[section.title] = section.text;
  }

  const text = includedSections.map((section) => section.text).join("\n\n").trim();
  return {
    text,
    tokenEstimate: estimateTokens(text),
    sections: snapshotSections,
  };
}

export function buildCoreContextBlock(opts?: CoreContextOptions): string {
  return buildCoreContextSnapshot(opts).text;
}

export function refreshCoreContext(): void {
  const block = buildCoreContextBlock();
  setState(CORE_CONTEXT_BLOCK_KEY, block);
  setState(CORE_CONTEXT_REFRESHED_AT_KEY, new Date().toISOString());
}

export function getCachedCoreContext(): string {
  const cached = getState(CORE_CONTEXT_BLOCK_KEY);
  const refreshedAt = getState(CORE_CONTEXT_REFRESHED_AT_KEY);
  const refreshedMs = refreshedAt ? Date.parse(refreshedAt) : Number.NaN;

  if (cached && Number.isFinite(refreshedMs) && (Date.now() - refreshedMs) < CORE_CONTEXT_TTL_MS) {
    return cached;
  }

  refreshCoreContext();
  return getState(CORE_CONTEXT_BLOCK_KEY) ?? "";
}
