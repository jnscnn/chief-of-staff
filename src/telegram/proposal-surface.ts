import { InlineKeyboard } from "grammy";
import type { CardRenderState } from "./formatter.js";
import {
  getAutomationProposal,
  listAutomationProposals,
  type AutomationProposalRecord,
  type AutomationProposalEntityRecord,
  type AutomationProposalStatus,
  type ExecutionTraceRecord,
} from "../store/db.js";
import { getEntityTimeline, type EntityTimelineEntry } from "../store/entities.js";
import { humanizeProposalBody, humanizeProposalTitle, toHumanizedTelegramContent } from "../humanize.js";

const PROPOSAL_PAGE_SIZE = 5;
const MAX_PROPOSAL_FETCH = 100;
const MAX_SCREEN_TEXT_LENGTH = 3200;
const MAX_LIST_TITLE_LENGTH = 48;
const MAX_LIST_SUMMARY_LENGTH = 140;
const MIN_SECTION_SPACE = 140;
const FILTER_ROWS: ProposalListFilter[][] = [
  ["pending", "approved", "applied"],
  ["failed", "expired", "rejected"],
  ["all"],
];

const FILTER_LABELS: Record<ProposalListFilter, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  applied: "Applied",
  failed: "Failed",
  expired: "Expired",
  all: "All",
};

const STATUS_ICONS: Record<AutomationProposalStatus, string> = {
  pending: "⏳",
  approved: "✅",
  rejected: "🚫",
  applied: "📦",
  failed: "⚠️",
  expired: "⌛",
};

const ENTITY_TYPE_ICONS: Record<EntityTimelineEntry["entityType"], string> = {
  email: "📧",
  task: "✅",
  meeting: "📅",
  note: "📝",
  document: "📄",
  proposal: "🧠",
};

export type ProposalListFilter = AutomationProposalStatus | "all";

export interface ProposalNavigation {
  filter: ProposalListFilter;
  page: number;
}

interface ProposalListPage extends ProposalNavigation {
  items: AutomationProposalRecord[];
  hasNext: boolean;
  hasPrevious: boolean;
  firstItemNumber: number;
  lastItemNumber: number;
}

export interface TelegramInlineScreen {
  formatted: string;
  fallback: string;
  replyMarkup: InlineKeyboard;
  cardState?: CardRenderState;
}

export type ProposalCallbackAction =
  | { kind: "list"; navigation: ProposalNavigation }
  | { kind: "detail"; proposalId: number; navigation: ProposalNavigation }
  | { kind: "approve"; proposalId: number; navigation: ProposalNavigation }
  | { kind: "reject"; proposalId: number; navigation: ProposalNavigation };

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

function normalizeBlock(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function buildScreen(text: string, replyMarkup: InlineKeyboard): TelegramInlineScreen {
  const content = toHumanizedTelegramContent(text, { variant: "message" });
  return {
    formatted: content.formatted,
    fallback: content.fallback,
    replyMarkup,
  };
}

function buildListCallbackData(filter: ProposalListFilter, page: number): string {
  return `proposal:list:${filter}:${page}`;
}

function buildDetailCallbackData(proposalId: number, navigation: ProposalNavigation): string {
  return `proposal:detail:${proposalId}:${navigation.filter}:${navigation.page}`;
}

function buildDecisionCallbackData(
  action: "approve" | "reject",
  proposalId: number,
  navigation: ProposalNavigation,
): string {
  return `proposal:${action}:${proposalId}:${navigation.filter}:${navigation.page}`;
}

function formatFilterLabel(filter: ProposalListFilter): string {
  return FILTER_LABELS[filter];
}

function formatStatusLabel(status: AutomationProposalStatus): string {
  return `${STATUS_ICONS[status]} ${FILTER_LABELS[status]}`;
}

function describeTodoistProposalScope(proposal: AutomationProposalRecord): string | undefined {
  if (proposal.kind !== "todoist" || !proposal.payloadJson) {
    return undefined;
  }

  try {
    const payload = JSON.parse(proposal.payloadJson) as unknown;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return undefined;
    }
    const workgraph = (payload as Record<string, unknown>).workgraph;
    if (!workgraph || typeof workgraph !== "object" || Array.isArray(workgraph)) {
      return undefined;
    }
    const scopeClass = readDisplayString((workgraph as Record<string, unknown>).scopeClass)
      ?? readDisplayString((workgraph as Record<string, unknown>).scope_class);
    switch (scopeClass) {
      case "managed":
        return "managed (autonomous hygiene)";
      case "dedup-only":
        return "dedup-only (proposal-first)";
      case "context-only":
        return "context-only (read-only)";
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

function readDisplayString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parsePageNumber(value?: string): number | null {
  const page = Number.parseInt(value ?? "", 10);
  if (!Number.isInteger(page) || page < 0) {
    return null;
  }
  return page;
}

function loadProposalListPage(filter: ProposalListFilter, requestedPage: number): ProposalListPage {
  const page = Math.max(0, Math.floor(requestedPage));
  const offset = page * PROPOSAL_PAGE_SIZE;
  const limit = Math.min(MAX_PROPOSAL_FETCH, Math.max(PROPOSAL_PAGE_SIZE + 1, offset + PROPOSAL_PAGE_SIZE + 1));
  const proposals = filter === "all"
    ? listAutomationProposals(undefined, limit)
    : listAutomationProposals(filter, limit);

  let safePage = page;
  if (offset >= proposals.length && safePage > 0) {
    safePage = Math.max(0, Math.ceil(proposals.length / PROPOSAL_PAGE_SIZE) - 1);
  }

  const safeOffset = safePage * PROPOSAL_PAGE_SIZE;
  const items = proposals.slice(safeOffset, safeOffset + PROPOSAL_PAGE_SIZE);
  return {
    filter,
    page: safePage,
    items,
    hasNext: proposals.length > safeOffset + PROPOSAL_PAGE_SIZE,
    hasPrevious: safePage > 0,
    firstItemNumber: items.length > 0 ? safeOffset + 1 : 0,
    lastItemNumber: safeOffset + items.length,
  };
}

function buildProposalListKeyboard(page: ProposalListPage): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  for (const filterRow of FILTER_ROWS) {
    for (const filter of filterRow) {
      const label = page.filter === filter ? `• ${formatFilterLabel(filter)}` : formatFilterLabel(filter);
      keyboard.text(label, buildListCallbackData(filter, 0));
    }
    keyboard.row();
  }

  for (const proposal of page.items) {
    const statusPrefix = page.filter === "all" ? `${STATUS_ICONS[proposal.status]} ` : "";
    const title = truncateText(humanizeProposalTitle(proposal.title), 28).replace(/\n/g, " ");
    keyboard.text(
      `${statusPrefix}#${proposal.id} ${title}`,
      buildDetailCallbackData(proposal.id, { filter: page.filter, page: page.page }),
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

function formatProposalListItem(proposal: AutomationProposalRecord, includeStatus: boolean): string {
  const source = proposal.sourceWorkflow ? ` • ${proposal.sourceWorkflow}` : "";
  const status = includeStatus ? `${formatStatusLabel(proposal.status)} • ` : "";
  const title = truncateText(humanizeProposalTitle(proposal.title), MAX_LIST_TITLE_LENGTH);
  const summary = truncateText(humanizeProposalBody(proposal.summary), MAX_LIST_SUMMARY_LENGTH);
  const scope = describeTodoistProposalScope(proposal);
  return [
    `• ${status}#${proposal.id} **${title}**`,
    `  ${proposal.kind}/${proposal.action}${source}`,
    ...(scope ? [`  Scope: ${scope}`] : []),
    `  ${summary}`,
    `  Created ${proposal.createdAt}`,
  ].join("\n");
}

function formatPayloadJson(payloadJson: string): string {
  try {
    return JSON.stringify(JSON.parse(payloadJson), null, 2);
  } catch {
    return payloadJson;
  }
}

function formatExecutionTraceBlock(traces: readonly ExecutionTraceRecord[]): string | undefined {
  if (traces.length === 0) {
    return undefined;
  }
  return traces
    .map((trace) => `${trace.createdAt} — ${trace.message}`)
    .join("\n");
}

function formatProposalEntityBlock(entities: readonly AutomationProposalEntityRecord[]): string | undefined {
  if (entities.length === 0) {
    return undefined;
  }

  return entities
    .map((entity) => {
      const label = readDisplayString(entity.title)
        ?? readDisplayString(entity.summary)
        ?? entity.canonicalId;
      const preview = truncateText(label, 60).replace(/\n/g, " ");
      return `• ${entity.entityRole}: ${entity.entityType} — ${preview}`;
    })
    .join("\n");
}

function getEntityTypePriority(entityType: AutomationProposalEntityRecord["entityType"]): number {
  switch (entityType) {
    case "task":
      return 0;
    case "email":
      return 1;
    case "meeting":
      return 2;
    case "note":
      return 3;
    case "document":
      return 4;
  }
}

function getProvenanceRolePriority(entityRole: string): number {
  switch (entityRole) {
    case "source":
      return 0;
    case "related":
      return 1;
    case "target":
      return 2;
    default:
      return 3;
  }
}

function selectProvenanceAnchor(
  entities: readonly AutomationProposalEntityRecord[],
): AutomationProposalEntityRecord | undefined {
  const candidates = entities.filter((entity) => entity.entityRole !== "target");
  const pool = candidates.length > 0 ? candidates : entities;
  return [...pool].sort((left, right) => {
    const roleDelta = getProvenanceRolePriority(left.entityRole) - getProvenanceRolePriority(right.entityRole);
    if (roleDelta !== 0) {
      return roleDelta;
    }
    return getEntityTypePriority(left.entityType) - getEntityTypePriority(right.entityType);
  })[0];
}

function getProvenanceRelationshipPriority(relationship: string): number {
  switch (relationship) {
    case "originates-from":
      return 0;
    case "supported-by":
      return 1;
    case "created-from-proposal":
      return 2;
    default:
      return 3;
  }
}

function selectUpstreamTimelineEntry(
  entries: readonly EntityTimelineEntry[],
): EntityTimelineEntry | undefined {
  const candidates = entries.filter((entry) => (
    entry.entityType !== "proposal"
    && entry.relationship !== "linked-proposal"
    && entry.relationship !== "originated"
    && entry.relationship !== "supports"
    && entry.relationship !== "duplicates"
    && entry.relationship !== "duplicated-by"
    && entry.relationship !== "supersedes"
    && entry.relationship !== "superseded-by"
    && entry.relationship !== "spawned"
  ));
  return [...candidates].sort((left, right) => {
    const relationshipDelta = getProvenanceRelationshipPriority(left.relationship)
      - getProvenanceRelationshipPriority(right.relationship);
    if (relationshipDelta !== 0) {
      return relationshipDelta;
    }
    return left.timestamp.localeCompare(right.timestamp);
  })[0];
}

function formatProvenanceEntity(entity: { entityType: EntityTimelineEntry["entityType"]; title: string }): string {
  const icon = ENTITY_TYPE_ICONS[entity.entityType] ?? "📎";
  return `${icon} ${truncateText(entity.title, 60).replace(/\n/g, " ")}`;
}

function describeProvenanceLink(relationship: string): string {
  switch (relationship) {
    case "originates-from":
      return "originated from";
    case "supported-by":
      return "was supported by";
    case "created-from-proposal":
      return "was created from";
    default:
      return "was linked to";
  }
}

function formatProvenanceBlock(entities: readonly AutomationProposalEntityRecord[]): string | undefined {
  const anchor = selectProvenanceAnchor(entities);
  if (!anchor) {
    return undefined;
  }

  const anchorLabel = formatProvenanceEntity({
    entityType: anchor.entityType,
    title: readDisplayString(anchor.title) ?? readDisplayString(anchor.summary) ?? anchor.canonicalId,
  });
  const upstream = selectUpstreamTimelineEntry(getEntityTimeline(anchor.canonicalId));
  if (!upstream) {
    return `Created from ${anchorLabel}.`;
  }

  return `Created from ${anchorLabel} which ${describeProvenanceLink(upstream.relationship)} ${formatProvenanceEntity(upstream)}.`;
}

function appendSection(
  blocks: string[],
  title: string,
  content: string | null | undefined,
  budget: { remaining: number },
  options?: { code?: boolean; preferredLength?: number },
): void {
  if (!content) {
    return;
  }

  const normalized = normalizeBlock(options?.code ? content : humanizeProposalBody(content));
  if (normalized.length === 0 || budget.remaining < MIN_SECTION_SPACE) {
    return;
  }

  const maxContentLength = Math.min(
    options?.preferredLength ?? 900,
    Math.max(80, budget.remaining - (options?.code ? 28 : 12)),
  );
  const truncated = truncateText(normalized, maxContentLength);
  const section = options?.code
    ? `## ${title}\n\`\`\`\n${truncated}\n\`\`\``
    : `## ${title}\n${truncated}`;
  blocks.push(section);
  budget.remaining -= section.length + 2;
}

function buildProposalDetailKeyboard(
  proposal: AutomationProposalRecord,
  navigation: ProposalNavigation,
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (proposal.status === "pending") {
    keyboard
      .text("✅ Approve", buildDecisionCallbackData("approve", proposal.id, navigation))
      .text("🚫 Reject", buildDecisionCallbackData("reject", proposal.id, navigation))
      .row();
  }

  keyboard.text("🔙 Back", buildListCallbackData(navigation.filter, navigation.page));
  if (navigation.filter !== "pending") {
    keyboard.text("⏳ Pending", buildListCallbackData("pending", 0));
  } else {
    keyboard.text("📦 Applied", buildListCallbackData("applied", 0));
  }
  if (proposal.sourceWorkflow) {
    keyboard.text("📊 Runs", "run:list:recent:0");
  }

  return keyboard;
}

export function parseProposalListFilter(value?: string): ProposalListFilter | null {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return normalized in FILTER_LABELS ? normalized as ProposalListFilter : null;
}

export function parseProposalId(value?: string): number | null {
  const id = Number.parseInt(value ?? "", 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

export function buildProposalListScreen(
  filter: ProposalListFilter,
  requestedPage = 0,
): TelegramInlineScreen {
  const page = loadProposalListPage(filter, requestedPage);
  const title = page.filter === "all" ? "All proposals" : `${formatFilterLabel(page.filter)} proposals`;
  const summary = page.items.length === 0
    ? page.filter === "all"
      ? "No proposals yet."
      : `No ${page.filter} proposals right now.`
    : `Showing ${page.firstItemNumber}-${page.lastItemNumber} on page ${page.page + 1}${page.hasNext ? " with more available." : "."}`;

  const intro = page.items.length === 0
    ? "Use the filter buttons below to check a different queue."
    : "Tap a proposal below for the full detail view and actions.";

  const body = page.items.length === 0
    ? undefined
    : page.items.map((proposal) => formatProposalListItem(proposal, page.filter === "all")).join("\n\n");

  const text = [title ? `# ${title}` : "", summary, intro, body].filter(Boolean).join("\n\n");
  return buildScreen(text, buildProposalListKeyboard(page));
}

export function buildProposalDetailScreen(
  proposal: AutomationProposalRecord,
  navigation: ProposalNavigation,
  traces: readonly ExecutionTraceRecord[] = [],
  entities: readonly AutomationProposalEntityRecord[] = [],
): TelegramInlineScreen {
  const completedLabel = proposal.status === "failed"
    ? "Failed"
    : proposal.status === "applied"
      ? "Applied"
      : proposal.status === "expired"
        ? "Expired"
      : "Completed";
  const headerLines = [
    `# Proposal #${proposal.id}`,
    `**${humanizeProposalTitle(proposal.title)}**`,
    `Status: ${formatStatusLabel(proposal.status)}`,
    `Target: ${proposal.kind}/${proposal.action}`,
    `Created: ${proposal.createdAt}`,
    `Updated: ${proposal.updatedAt}`,
  ];

  if (proposal.sourceWorkflow) {
    headerLines.push(`Source workflow: ${proposal.sourceWorkflow}`);
  }
  const scope = describeTodoistProposalScope(proposal);
  if (scope) {
    headerLines.push(`Scope: ${scope}`);
  }
  if (proposal.decidedAt) {
    headerLines.push(`Decided: ${proposal.decidedAt}`);
  }
  if (proposal.executionStartedAt) {
    headerLines.push(`Execution started: ${proposal.executionStartedAt}`);
  }
  if (proposal.completedAt) {
    headerLines.push(`${completedLabel}: ${proposal.completedAt}`);
  }
  if (entities.length > 0) {
    headerLines.push(`Linked entities: ${entities.length}`);
  }

  const blocks = [
    headerLines.join("\n"),
    `## Summary\n${truncateText(normalizeBlock(humanizeProposalBody(proposal.summary)), 600)}`,
  ];
  const budget = {
    remaining: MAX_SCREEN_TEXT_LENGTH - blocks.join("\n\n").length,
  };

  const resultFirst = proposal.status === "applied" || proposal.status === "failed" || proposal.status === "expired";
  if (resultFirst) {
    appendSection(blocks, "Result note", proposal.resultNote, budget, { preferredLength: 1000 });
  }
  appendSection(blocks, "Details", proposal.details, budget, { preferredLength: 1100 });
  appendSection(blocks, "Decision note", proposal.decisionNote, budget, { preferredLength: 500 });
  appendSection(blocks, "Execution trace", formatExecutionTraceBlock(traces), budget, { preferredLength: 900 });
  appendSection(blocks, "Provenance", formatProvenanceBlock(entities), budget, { preferredLength: 280 });
  appendSection(blocks, "Linked entities", formatProposalEntityBlock(entities), budget, { preferredLength: 700 });
  appendSection(
    blocks,
    "Payload JSON",
    proposal.payloadJson ? formatPayloadJson(proposal.payloadJson) : null,
    budget,
    { code: true, preferredLength: 1000 },
  );
  if (!resultFirst) {
    appendSection(blocks, "Result note", proposal.resultNote, budget, { preferredLength: 1000 });
  }

  return buildScreen(blocks.join("\n\n"), buildProposalDetailKeyboard(proposal, navigation));
}

export function buildProposalNotFoundScreen(
  proposalId: number,
  navigation: ProposalNavigation,
): TelegramInlineScreen {
  const keyboard = new InlineKeyboard()
    .text("🔙 Back", buildListCallbackData(navigation.filter, navigation.page))
    .text("⏳ Pending", buildListCallbackData("pending", 0));

  return buildScreen(
    `# Proposal #${proposalId}\n\nI couldn't find that proposal anymore. It may have already been handled.`,
    keyboard,
  );
}

export function buildProposalQuickActionKeyboard(text: string): InlineKeyboard | undefined {
  const ids = Array.from(
    new Set(
      Array.from(text.matchAll(/\b(?:automation\s+)?proposal\s+#(\d+)\b/gi))
        .map((match) => parseProposalId(match[1]))
        .filter((id): id is number => id !== null),
    ),
  ).slice(0, 3);

  if (ids.length === 0) {
    return undefined;
  }

  const nav: ProposalNavigation = { filter: "pending", page: 0 };
  const keyboard = new InlineKeyboard();
  for (const proposalId of ids) {
    const proposal = getAutomationProposal(proposalId);
    if (proposal?.status === "pending") {
      keyboard
        .text(`✅ Approve #${proposalId}`, buildDecisionCallbackData("approve", proposalId, nav))
        .text(`🚫 Reject #${proposalId}`, buildDecisionCallbackData("reject", proposalId, nav))
        .row();
    } else {
      keyboard.text(
        `Open #${proposalId}`,
        buildDetailCallbackData(proposalId, nav),
      ).row();
    }
  }
  keyboard
    .text("⏳ Pending", buildListCallbackData("pending", 0))
    .text("📦 Applied", buildListCallbackData("applied", 0));
  return keyboard;
}

export function parseProposalCallbackData(data: string): ProposalCallbackAction | null {
  const parts = data.split(":");
  if (parts[0] !== "proposal") {
    return null;
  }

  if (parts[1] === "list" && parts.length === 4) {
    const filter = parseProposalListFilter(parts[2]);
    const page = parsePageNumber(parts[3]);
    if (!filter || page === null) {
      return null;
    }
    return {
      kind: "list",
      navigation: { filter, page },
    };
  }

  if ((parts[1] === "detail" || parts[1] === "approve" || parts[1] === "reject") && parts.length === 5) {
    const proposalId = parseProposalId(parts[2]);
    const filter = parseProposalListFilter(parts[3]);
    const page = parsePageNumber(parts[4]);
    if (proposalId === null || !filter || page === null) {
      return null;
    }
    return {
      kind: parts[1],
      proposalId,
      navigation: { filter, page },
    };
  }

  return null;
}
