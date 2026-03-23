import { InlineKeyboard } from "grammy";
import {
  getCommitments,
  getDecisions,
  type CommitmentRecord,
  type CommitmentStatus,
  type DecisionStatus,
  type StakeholderDecisionRecord,
} from "../store/stakeholder-memory.js";
import { toHumanizedTelegramContent } from "../humanize.js";
import type { TelegramInlineScreen } from "./proposal-surface.js";

const PAGE_SIZE = 5;
const MAX_FETCH = 200;
const MAX_DETAIL_TEXT_LENGTH = 3200;
const MAX_LIST_TITLE_LENGTH = 44;

export type DecisionListFilter = "active" | "all";
export type CommitmentListFilter = "open" | "overdue" | "fulfilled" | "all";

export type DecisionCallbackAction =
  | { kind: "decision_list"; filter: DecisionListFilter; page: number }
  | { kind: "commitment_list"; status: CommitmentListFilter; page: number }
  | { kind: "decision_detail"; id: number; filter: DecisionListFilter; page: number };

export interface DecisionNavigation {
  filter: DecisionListFilter;
  page: number;
}

const DECISION_STATUS_ICONS: Record<DecisionStatus, string> = {
  active: "🟢",
  superseded: "⚪",
  reversed: "🔴",
};

const COMMITMENT_STATUS_ICONS: Record<CommitmentStatus, string> = {
  open: "⏰",
  overdue: "🔴",
  fulfilled: "🟢",
  cancelled: "🚫",
};

const DECISION_FILTER_LABELS: Record<DecisionListFilter, string> = {
  active: "Active",
  all: "All",
};

const COMMITMENT_FILTER_LABELS: Record<CommitmentListFilter, string> = {
  open: "Open",
  overdue: "Overdue",
  fulfilled: "Fulfilled",
  all: "All",
};

function buildScreen(text: string, replyMarkup: InlineKeyboard): TelegramInlineScreen {
  const content = toHumanizedTelegramContent(text, { variant: "message" });
  return {
    formatted: content.formatted,
    fallback: content.fallback,
    replyMarkup,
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

function parsePageNumber(value?: string): number | null {
  const page = Number.parseInt(value ?? "", 10);
  return Number.isInteger(page) && page >= 0 ? page : null;
}

function parseDecisionId(value?: string): number | null {
  const id = Number.parseInt(value ?? "", 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// ─── Callback Data Builders ────────────────────────────────────────────────

function buildDecisionListCallbackData(filter: DecisionListFilter, page: number): string {
  return `dec:list:${filter}:${page}`;
}

function buildCommitmentListCallbackData(status: CommitmentListFilter, page: number): string {
  return `dec:commit:${status}:${page}`;
}

function buildDecisionDetailCallbackData(
  id: number,
  filter: DecisionListFilter,
  page: number,
): string {
  return `dec:detail:${id}:${filter}:${page}`;
}

// ─── Decision List Screen ──────────────────────────────────────────────────

interface DecisionListPage {
  filter: DecisionListFilter;
  page: number;
  items: StakeholderDecisionRecord[];
  hasNext: boolean;
  hasPrevious: boolean;
  firstItemNumber: number;
  lastItemNumber: number;
}

function loadDecisionListPage(filter: DecisionListFilter, requestedPage: number): DecisionListPage {
  const page = Math.max(0, Math.floor(requestedPage));
  const decisions = filter === "active"
    ? getDecisions({ status: "active", limit: MAX_FETCH })
    : getDecisions({ limit: MAX_FETCH });

  let safePage = page;
  const offset = safePage * PAGE_SIZE;
  if (offset >= decisions.length && safePage > 0) {
    safePage = Math.max(0, Math.ceil(decisions.length / PAGE_SIZE) - 1);
  }

  const safeOffset = safePage * PAGE_SIZE;
  const items = decisions.slice(safeOffset, safeOffset + PAGE_SIZE);
  return {
    filter,
    page: safePage,
    items,
    hasNext: decisions.length > safeOffset + PAGE_SIZE,
    hasPrevious: safePage > 0,
    firstItemNumber: items.length > 0 ? safeOffset + 1 : 0,
    lastItemNumber: safeOffset + items.length,
  };
}

function buildDecisionListKeyboard(page: DecisionListPage): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  for (const filter of ["active", "all"] as DecisionListFilter[]) {
    const label = page.filter === filter
      ? `• ${DECISION_FILTER_LABELS[filter]}`
      : DECISION_FILTER_LABELS[filter];
    keyboard.text(label, buildDecisionListCallbackData(filter, 0));
  }
  keyboard.text("📌 Commitments", buildCommitmentListCallbackData("open", 0));
  keyboard.row();

  for (const decision of page.items) {
    const icon = DECISION_STATUS_ICONS[decision.status];
    const title = truncateText(decision.decision, 28).replace(/\n/g, " ");
    keyboard.text(
      `${icon} ${title}`,
      buildDecisionDetailCallbackData(decision.id, page.filter, page.page),
    ).row();
  }

  if (page.hasPrevious) {
    keyboard.text("⬅️ Prev", buildDecisionListCallbackData(page.filter, page.page - 1));
  }
  keyboard.text("🔄 Refresh", buildDecisionListCallbackData(page.filter, page.page));
  if (page.hasNext) {
    keyboard.text("Next ➡️", buildDecisionListCallbackData(page.filter, page.page + 1));
  }

  return keyboard;
}

function formatDecisionListItem(decision: StakeholderDecisionRecord): string {
  const icon = DECISION_STATUS_ICONS[decision.status];
  const title = truncateText(decision.decision, MAX_LIST_TITLE_LENGTH);
  const context = decision.context
    ? `\n  ${truncateText(decision.context, 80)}`
    : "";
  return `• ${icon} **${title}**\n  ${decision.status} · ${decision.created_at}${context}`;
}

export function buildDecisionListScreen(
  filter: DecisionListFilter,
  requestedPage = 0,
): TelegramInlineScreen {
  const page = loadDecisionListPage(filter, requestedPage);
  const title = filter === "active" ? "Active decisions" : "All decisions";
  const summary = page.items.length === 0
    ? filter === "active"
      ? "No active decisions on record."
      : "No decisions on record."
    : `Showing ${page.firstItemNumber}–${page.lastItemNumber}${page.hasNext ? ", more available." : "."}`;

  const body = page.items.length === 0
    ? undefined
    : page.items.map(formatDecisionListItem).join("\n\n");

  const text = [`# ${title}`, summary, body].filter(Boolean).join("\n\n");
  return buildScreen(text, buildDecisionListKeyboard(page));
}

// ─── Commitment List Screen ────────────────────────────────────────────────

interface CommitmentListPage {
  status: CommitmentListFilter;
  page: number;
  items: CommitmentRecord[];
  hasNext: boolean;
  hasPrevious: boolean;
  firstItemNumber: number;
  lastItemNumber: number;
}

function loadCommitmentListPage(
  status: CommitmentListFilter,
  requestedPage: number,
): CommitmentListPage {
  const page = Math.max(0, Math.floor(requestedPage));
  const commitments = status === "all"
    ? getCommitments({ limit: MAX_FETCH })
    : getCommitments({ status: status as CommitmentStatus, limit: MAX_FETCH });

  let safePage = page;
  const offset = safePage * PAGE_SIZE;
  if (offset >= commitments.length && safePage > 0) {
    safePage = Math.max(0, Math.ceil(commitments.length / PAGE_SIZE) - 1);
  }

  const safeOffset = safePage * PAGE_SIZE;
  const items = commitments.slice(safeOffset, safeOffset + PAGE_SIZE);
  return {
    status,
    page: safePage,
    items,
    hasNext: commitments.length > safeOffset + PAGE_SIZE,
    hasPrevious: safePage > 0,
    firstItemNumber: items.length > 0 ? safeOffset + 1 : 0,
    lastItemNumber: safeOffset + items.length,
  };
}

function buildCommitmentListKeyboard(page: CommitmentListPage): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  for (const filter of ["open", "overdue", "fulfilled", "all"] as CommitmentListFilter[]) {
    const label = page.status === filter
      ? `• ${COMMITMENT_FILTER_LABELS[filter]}`
      : COMMITMENT_FILTER_LABELS[filter];
    keyboard.text(label, buildCommitmentListCallbackData(filter, 0));
  }
  keyboard.row();
  keyboard.text("📋 Decisions", buildDecisionListCallbackData("active", 0));
  keyboard.row();

  if (page.hasPrevious) {
    keyboard.text("⬅️ Prev", buildCommitmentListCallbackData(page.status, page.page - 1));
  }
  keyboard.text("🔄 Refresh", buildCommitmentListCallbackData(page.status, page.page));
  if (page.hasNext) {
    keyboard.text("Next ➡️", buildCommitmentListCallbackData(page.status, page.page + 1));
  }

  return keyboard;
}

function formatDeadlineLabel(deadline: string | null): string {
  if (!deadline) {
    return "no deadline";
  }
  const today = new Date().toISOString().slice(0, 10);
  const deadlineDate = deadline.slice(0, 10);
  if (deadlineDate < today) {
    return `🔴 overdue (${deadlineDate})`;
  }
  return `due ${deadlineDate}`;
}

function formatCommitmentListItem(commitment: CommitmentRecord): string {
  const icon = COMMITMENT_STATUS_ICONS[commitment.status];
  const title = truncateText(commitment.commitment, MAX_LIST_TITLE_LENGTH);
  const deadline = formatDeadlineLabel(commitment.deadline);
  return `• ${icon} **${title}**\n  ${commitment.status} · ${deadline}`;
}

export function buildCommitmentListScreen(
  status: CommitmentListFilter,
  requestedPage = 0,
): TelegramInlineScreen {
  const page = loadCommitmentListPage(status, requestedPage);
  const title = status === "all"
    ? "All commitments"
    : `${COMMITMENT_FILTER_LABELS[status]} commitments`;
  const summary = page.items.length === 0
    ? status === "all"
      ? "No commitments on record."
      : `No ${status} commitments right now.`
    : `Showing ${page.firstItemNumber}–${page.lastItemNumber}${page.hasNext ? ", more available." : "."}`;

  const body = page.items.length === 0
    ? undefined
    : page.items.map(formatCommitmentListItem).join("\n\n");

  const text = [`# ${title}`, summary, body].filter(Boolean).join("\n\n");
  return buildScreen(text, buildCommitmentListKeyboard(page));
}

// ─── Decision Detail Screen ────────────────────────────────────────────────

function buildDecisionDetailKeyboard(
  decision: StakeholderDecisionRecord,
  navigation: DecisionNavigation,
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  keyboard.text("🔙 Back", buildDecisionListCallbackData(navigation.filter, navigation.page));
  if (navigation.filter !== "active") {
    keyboard.text("🟢 Active", buildDecisionListCallbackData("active", 0));
  }
  keyboard.text("📌 Commitments", buildCommitmentListCallbackData("open", 0));
  if (decision.proposal_id != null) {
    keyboard.row();
    keyboard.text(
      `📝 Proposal #${decision.proposal_id}`,
      `proposal:detail:${decision.proposal_id}:applied:0`,
    );
  }
  return keyboard;
}

export function buildDecisionDetailScreen(
  id: number,
  navigation: DecisionNavigation,
): TelegramInlineScreen {
  const decisions = getDecisions({ limit: MAX_FETCH });
  const decision = decisions.find((d) => d.id === id);

  if (!decision) {
    return buildDecisionNotFoundScreen(id, navigation);
  }

  const icon = DECISION_STATUS_ICONS[decision.status];
  const headerLines = [
    `# Decision #${decision.id}`,
    `**${truncateText(decision.decision, 120)}**`,
    `Status: ${icon} ${decision.status}`,
    `Recorded: ${decision.created_at}`,
  ];

  if (decision.contact_id != null) {
    headerLines.push(`Contact: #${decision.contact_id}`);
  }
  if (decision.account_id != null) {
    headerLines.push(`Account: #${decision.account_id}`);
  }
  if (decision.proposal_id != null) {
    headerLines.push(`Linked proposal: #${decision.proposal_id}`);
  }

  const blocks = [headerLines.join("\n")];
  let budget = MAX_DETAIL_TEXT_LENGTH - blocks[0].length;

  if (decision.context && budget > 80) {
    const section = `## Context\n${truncateText(decision.context, Math.min(600, budget - 20))}`;
    blocks.push(section);
    budget -= section.length + 2;
  }

  if (decision.rationale && budget > 80) {
    const section = `## Rationale\n${truncateText(decision.rationale, Math.min(600, budget - 20))}`;
    blocks.push(section);
    budget -= section.length + 2;
  }

  if (decision.outcome && budget > 80) {
    const section = `## Outcome\n${truncateText(decision.outcome, Math.min(400, budget - 20))}`;
    blocks.push(section);
  }

  return buildScreen(blocks.join("\n\n"), buildDecisionDetailKeyboard(decision, navigation));
}

function buildDecisionNotFoundScreen(
  id: number,
  navigation: DecisionNavigation,
): TelegramInlineScreen {
  const keyboard = new InlineKeyboard()
    .text("🔙 Back", buildDecisionListCallbackData(navigation.filter, navigation.page))
    .text("🟢 Active", buildDecisionListCallbackData("active", 0));

  return buildScreen(
    `# Decision #${id}\n\nDecision not found. It may have been removed.`,
    keyboard,
  );
}

// ─── Parser ────────────────────────────────────────────────────────────────

function parseDecisionListFilter(value?: string): DecisionListFilter | null {
  if (!value) return null;
  return value === "active" || value === "all" ? value : null;
}

function parseCommitmentListFilter(value?: string): CommitmentListFilter | null {
  if (!value) return null;
  return value === "open" || value === "overdue" || value === "fulfilled" || value === "all"
    ? value
    : null;
}

export function parseDecisionCallbackData(data: string): DecisionCallbackAction | null {
  const parts = data.split(":");
  if (parts[0] !== "dec") {
    return null;
  }

  if (parts[1] === "list" && parts.length === 4) {
    const filter = parseDecisionListFilter(parts[2]);
    const page = parsePageNumber(parts[3]);
    if (!filter || page === null) return null;
    return { kind: "decision_list", filter, page };
  }

  if (parts[1] === "commit" && parts.length === 4) {
    const status = parseCommitmentListFilter(parts[2]);
    const page = parsePageNumber(parts[3]);
    if (!status || page === null) return null;
    return { kind: "commitment_list", status, page };
  }

  if (parts[1] === "detail" && parts.length === 5) {
    const id = parseDecisionId(parts[2]);
    const filter = parseDecisionListFilter(parts[3]);
    const page = parsePageNumber(parts[4]);
    if (id === null || !filter || page === null) return null;
    return { kind: "decision_detail", id, filter, page };
  }

  return null;
}
