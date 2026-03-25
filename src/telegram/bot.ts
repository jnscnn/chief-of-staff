import { Bot, type Context, type InlineKeyboard } from "grammy";
import { config, persistModel } from "../config.js";
import { sendToOrchestrator, cancelCurrentMessage, getLastRouteResult, getWorkers } from "../copilot/orchestrator.js";
import {
  createWorkflowRun,
  decideAutomationProposal,
  getAutomationProposal,
  getWorkflowRun,
  listAutomationProposalEntities,
  listExecutionTraces,
  listWorkflowRuns,
  searchMemories,
  startWorkflowRun,
} from "../store/db.js";
import { listSkills } from "../copilot/skills.js";
import {
  approveProactiveMessageSend,
  type ProactiveMessagePolicyOptions,
} from "./proactive-policy.js";
import {
  buildDailySummaryPrompt,
  buildFollowThroughLoopPrompt,
  buildInboxDeltaPrompt,
  buildMeetingPrepScanPrompt,
  buildMorningBriefPrompt,
  buildTaskSyncPrompt,
} from "../scheduler/index.js";
import {
  buildProposalDetailScreen,
  buildProposalListScreen,
  buildProposalNotFoundScreen,
  buildProposalQuickActionKeyboard,
  parseProposalCallbackData,
  parseProposalId,
  parseProposalListFilter,
  type ProposalListFilter,
  type TelegramInlineScreen,
} from "./proposal-surface.js";
import {
  buildDashboardScreen,
  parseDashboardCallbackData,
  type DashboardTab,
  type PeopleFilter,
} from "./dashboard-surface.js";
import {
  buildRunDetailScreen,
  buildRunListScreen,
  buildRunNotFoundScreen,
  buildRunQuickActionKeyboard,
  parseRunCallbackData,
} from "./workflow-surface.js";
import {
  buildTaskDetailScreen,
  buildTaskListScreen,
  parseTaskCallbackData,
  type TaskListFilter,
} from "./task-surface.js";
import {
  buildCommitmentListScreen,
  buildDecisionDetailScreen,
  buildDecisionListScreen,
  parseDecisionCallbackData,
  type CommitmentListFilter,
  type DecisionListFilter,
  type DecisionNavigation,
} from "./decision-surface.js";
import {
  buildCommandPalette,
  buildContextualPalette,
  mergeInlineKeyboards,
  parseCommandCallbackData,
} from "./command-palette.js";
import {
  buildFastNextCard,
  buildPersonHealthCard,
  buildFastStatusResponse,
  buildFastTaskList,
  buildTodaySummaryCard,
  parseFastTaskListFilter,
} from "./fast-path.js";
import {
  addTurn,
  getSessionContext,
  setLastAction,
} from "./conversation-context.js";
import { classifyIntent, type RoutedIntent } from "./intent-router.js";
import {
  applyCardCallback,
  getRenderedCard,
  parseCardCallbackData,
  rememberRenderedCard,
  renderCard,
} from "./formatter.js";
import {
  handleCommitmentAction,
  handleStalenessAction,
} from "../relationships/index.js";
import { queueApprovedProposalExecution as scheduleApprovedProposalExecution } from "../automation/execution.js";
import {
  formatHumanizedTelegramMessage,
  sanitizeUserFacingText,
  toHumanizedTelegramContent,
} from "../humanize.js";
import { logFeedback } from "../intelligence/learning-loop.js";
import {
  parseWorkflowRunCommand,
} from "../workflow-runs/observability.js";
import {
  clearPendingActionReviewState,
  getPendingActionReviewProgress,
  getPendingActionReviewState,
  recordActionVerdict,
} from "../store/action-log.js";
import {
  parseDailyActionReviewResponse,
  type DailyActionReviewSendResult,
} from "../automation/daily-action-review.js";
let bot: Bot | undefined;
const TELEGRAM_REPLY_STYLE_GUIDANCE =
  "Lead with the answer. Use short sections, short bullets, and blank lines so the reply is easy to scan on mobile. Keep metadata light.";
const TELEGRAM_COMPACT_STYLE_HINT =
  "Respond in Telegram card format: ## TL;DR (3 bullets max), then ## Details. Keep TL;DR under 500 chars.";

type RelationshipCallbackAction =
  | { type: "stale"; action: "action" | "defer" | "dismiss"; contactId: number }
  | { type: "commit"; action: "action" | "fulfill" | "snooze"; commitmentId: number };

function parseRelationshipCallbackData(data: string): RelationshipCallbackAction | null {
  const parts = data.split(":");
  if (parts[0] !== "rel" || parts.length !== 4) {
    return null;
  }

  const id = Number.parseInt(parts[3] ?? "", 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }

  if (parts[1] === "stale" && (parts[2] === "action" || parts[2] === "defer" || parts[2] === "dismiss")) {
    return { type: "stale", action: parts[2], contactId: id };
  }

  if (parts[1] === "commit" && (parts[2] === "action" || parts[2] === "fulfill" || parts[2] === "snooze")) {
    return { type: "commit", action: parts[2], commitmentId: id };
  }

  return null;
}

async function replyWithFormattedMessage(
  ctx: Context,
  text: string,
  replyParams?: { message_id: number },
  replyMarkup?: InlineKeyboard,
): Promise<void> {
  const routeResult = getLastRouteResult();
  const footer = routeResult
    ? (routeResult.routerMode === "auto" ? `⚡ auto · ${routeResult.model}` : routeResult.model)
    : undefined;
  const chunks = formatHumanizedTelegramMessage(text, footer, { variant: "message" });
  const sendChunk = async (chunk: { formatted: string; fallback: string }, isFirst: boolean) => {
    const replyMarkupOption = isFirst && replyMarkup ? { reply_markup: replyMarkup } : {};
    const opts = isFirst && replyParams
      ? { parse_mode: "HTML" as const, reply_parameters: replyParams, ...replyMarkupOption }
      : { parse_mode: "HTML" as const, ...replyMarkupOption };
    await ctx.reply(chunk.formatted, opts).catch(
      () => ctx.reply(
        chunk.fallback,
        isFirst && replyParams
          ? { reply_parameters: replyParams, ...replyMarkupOption }
          : replyMarkupOption,
      )
    );
  };

  try {
    for (let i = 0; i < chunks.length; i++) {
      await sendChunk(chunks[i], i === 0);
    }
  } catch {
    try {
      for (let i = 0; i < chunks.length; i++) {
        const replyMarkupOption = i === 0 && replyMarkup ? { reply_markup: replyMarkup } : {};
        await ctx.reply(
          chunks[i].fallback,
          i === 0 && replyParams
            ? { reply_parameters: replyParams, ...replyMarkupOption }
            : replyMarkupOption,
        );
      }
    } catch {
      // Nothing more we can do
    }
  }
}

async function replyWithHumanizedText(
  ctx: Context,
  text: string,
  replyParams?: { message_id: number },
  replyMarkup?: InlineKeyboard,
): Promise<void> {
  const content = toHumanizedTelegramContent(text, { variant: "message" });
  const replyMarkupOption = replyMarkup ? { reply_markup: replyMarkup } : {};
  try {
    await ctx.reply(
      content.formatted,
      replyParams
        ? { parse_mode: "HTML", reply_parameters: replyParams, ...replyMarkupOption }
        : { parse_mode: "HTML", ...replyMarkupOption },
    );
  } catch {
    await ctx.reply(
      content.fallback,
      replyParams
        ? { reply_parameters: replyParams, ...replyMarkupOption }
        : replyMarkupOption,
    ).catch(() => {});
  }
}

async function editOrReplyWithHumanizedText(
  ctx: Context,
  text: string,
  target?: { chatId: number; messageId: number },
  replyMarkup?: InlineKeyboard,
  replyParams?: { message_id: number },
): Promise<void> {
  const chunks = formatHumanizedTelegramMessage(text, undefined, { variant: "message" });
  if (!target || chunks.length === 0) {
    await replyWithFormattedMessage(ctx, text, replyParams, replyMarkup);
    return;
  }

  const [firstChunk, ...restChunks] = chunks;

  try {
    await ctx.api.editMessageText(target.chatId, target.messageId, firstChunk.formatted, {
      parse_mode: "HTML",
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  } catch {
    try {
      await ctx.api.editMessageText(target.chatId, target.messageId, firstChunk.fallback, {
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    } catch {
      await replyWithFormattedMessage(ctx, text, replyParams, replyMarkup);
      return;
    }
  }

  for (const chunk of restChunks) {
    await ctx.reply(chunk.formatted, { parse_mode: "HTML" }).catch(() => ctx.reply(chunk.fallback).catch(() => {}));
  }
}

function buildTelegramCommandPrompt(command: string, basePrompt: string, scope?: string): string {
  const lines = [
    TELEGRAM_COMPACT_STYLE_HINT,
    basePrompt,
    `This request came from Telegram slash command /${command}. Keep the reply concise and mobile-friendly.`,
    TELEGRAM_REPLY_STYLE_GUIDANCE,
  ];
  const trimmedScope = scope?.trim();
  if (trimmedScope) {
    lines.push(`Additional scope from Jonas: ${trimmedScope}`);
  }
  return lines.join("\n\n");
}

async function replyWithDispatchError(ctx: Context, replyParams: { message_id: number }): Promise<void> {
  await sendFriendlyError(
    ctx,
    "Something went wrong pulling that together.",
    "I'll try again in a moment.",
    "You do not need to do anything right now.",
    replyParams,
  );
}

function buildFriendlyErrorText(what: string, doing: string, userAction?: string): string {
  return sanitizeUserFacingText(
    [what, doing, userAction ?? "You do not need to do anything right now."]
      .filter((part) => part.trim().length > 0)
      .join(" → "),
  );
}

async function sendFriendlyError(
  ctx: Context,
  what: string,
  doing: string,
  userAction?: string,
  replyParams?: { message_id: number },
): Promise<void> {
  const text = buildFriendlyErrorText(what, doing, userAction);
  const alertText = sanitizeUserFacingText(`${what} ${doing}`);
  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery({
      text: alertText.slice(0, 180),
      show_alert: true,
    }).catch(() => {});
  }
  await replyWithHumanizedText(ctx, text, replyParams);
}

function isDispatchErrorText(text: string): boolean {
  return /^Error:\s*/i.test(text.trim());
}

async function handleDailyActionReviewReply(ctx: Context, text: string): Promise<boolean> {
  const replyMessageId = ctx.message?.reply_to_message?.message_id;
  if (!replyMessageId) {
    return false;
  }

  const state = getPendingActionReviewState({ messageId: replyMessageId });
  if (!state) {
    return false;
  }

  const parsed = parseDailyActionReviewResponse(text);
  if (parsed.length === 0) {
    await replyWithHumanizedText(
      ctx,
      'I could not parse that review. Reply like "1👍 2👎 wrong priority 3👍".',
      { message_id: ctx.message!.message_id },
    );
    return true;
  }

  const seenIndexes = new Set<number>();
  let recorded = 0;
  let wrongCount = 0;

  for (const item of parsed) {
    if (item.index > state.actionIds.length || seenIndexes.has(item.index)) {
      continue;
    }
    seenIndexes.add(item.index);
    const actionId = state.actionIds[item.index - 1];
    if (!actionId) {
      continue;
    }
    recordActionVerdict(actionId, item.verdict, item.feedbackText);
    recorded += 1;
    if (item.verdict === "wrong") {
      wrongCount += 1;
    }
  }

  if (recorded === 0) {
    await replyWithHumanizedText(
      ctx,
      "Those item numbers did not match the pending review list.",
      { message_id: ctx.message!.message_id },
    );
    return true;
  }

  const progress = getPendingActionReviewProgress(state);
  const remaining = Math.max(0, progress.total - progress.reviewed);
  if (remaining === 0) {
    clearPendingActionReviewState();
  }

  const correctionText = wrongCount > 0
    ? ` ${wrongCount} correction${wrongCount === 1 ? "" : "s"} captured.`
    : "";
  const summary = remaining === 0
    ? `Captured ${recorded} review verdict${recorded === 1 ? "" : "s"}.${correctionText} Daily review complete.`
    : `Captured ${recorded} review verdict${recorded === 1 ? "" : "s"}.${correctionText} ${remaining} action${remaining === 1 ? "" : "s"} still pending.`;

  await replyWithHumanizedText(ctx, summary, { message_id: ctx.message!.message_id });
  return true;
}

async function runOrchestratorPromptWithRetry(
  prompt: string,
  source: Parameters<typeof sendToOrchestrator>[1],
): Promise<{ text: string; partialText?: string; failed: boolean }> {
  let bestPartial = "";
  let lastError = "Error: Something went wrong.";

  for (let attempt = 0; attempt < 2; attempt++) {
    let partialText = "";
    let finalText = "";

    try {
      await sendToOrchestrator(prompt, source, (text, done) => {
        if (done) {
          finalText = text;
          return;
        }
        partialText = text;
      });
    } catch (error) {
      finalText = `Error: ${error instanceof Error ? error.message : String(error)}`;
    }

    if (partialText.trim().length > 0) {
      bestPartial = partialText;
    }

    if (finalText.trim().length === 0 && partialText.trim().length > 0) {
      return { text: partialText, partialText, failed: false };
    }

    if (!isDispatchErrorText(finalText)) {
      return { text: finalText, partialText: bestPartial || undefined, failed: false };
    }

    lastError = finalText;
  }

  return { text: lastError, partialText: bestPartial || undefined, failed: true };
}

function queueApprovedProposalExecution(proposalId: number): void {
  scheduleApprovedProposalExecution(
    proposalId,
    () => (prompt) => sendToOrchestrator(prompt, { type: "background" }, () => {}),
  );
}

function parseProposalCommand(
  match?: string,
): { kind: "list"; filter: ProposalListFilter } | { kind: "detail"; proposalId: number } | null {
  const trimmed = match?.trim();
  if (!trimmed) {
    return { kind: "list", filter: "pending" };
  }

  const parts = trimmed.split(/\s+/);
  const first = parts[0]?.toLowerCase();

  const directId = parseProposalId(first);
  if (directId !== null) {
    return { kind: "detail", proposalId: directId };
  }

  if ((first === "show" || first === "detail") && parts.length >= 2) {
    const proposalId = parseProposalId(parts[1]);
    return proposalId === null ? null : { kind: "detail", proposalId };
  }

  const filter = parseProposalListFilter(first);
  return filter ? { kind: "list", filter } : null;
}

function isMessageNotModified(error: unknown): boolean {
  return error instanceof Error && /message is not modified/i.test(error.message);
}

async function replyWithInlineScreen(
  ctx: Context,
  screen: TelegramInlineScreen,
  replyParams?: { message_id: number },
): Promise<void> {
  try {
    const options = replyParams
      ? { parse_mode: "HTML" as const, reply_parameters: replyParams, reply_markup: screen.replyMarkup }
      : { parse_mode: "HTML" as const, reply_markup: screen.replyMarkup };
    const message = await ctx.reply(screen.formatted, options);
    if (ctx.chat?.id && screen.cardState) {
      rememberRenderedCard(ctx.chat.id, message.message_id, screen.cardState);
    }
  } catch {
    const fallbackOptions = replyParams
      ? { reply_parameters: replyParams, reply_markup: screen.replyMarkup }
      : { reply_markup: screen.replyMarkup };
    const message = await ctx.reply(screen.fallback, fallbackOptions);
    if (ctx.chat?.id && screen.cardState) {
      rememberRenderedCard(ctx.chat.id, message.message_id, screen.cardState);
    }
  }
}

async function editOrReplyWithInlineScreen(ctx: Context, screen: TelegramInlineScreen): Promise<void> {
  const chatId = ctx.chat?.id;
  const messageId = ctx.callbackQuery?.message?.message_id;
  if (!chatId || !messageId) {
    await replyWithInlineScreen(ctx, screen);
    return;
  }

  try {
    await ctx.api.editMessageText(chatId, messageId, screen.formatted, {
      parse_mode: "HTML",
      reply_markup: screen.replyMarkup,
    });
    if (screen.cardState) {
      rememberRenderedCard(chatId, messageId, screen.cardState);
    }
    return;
  } catch (error) {
    if (isMessageNotModified(error)) {
      return;
    }
  }

  try {
    await ctx.api.editMessageText(chatId, messageId, screen.fallback, {
      reply_markup: screen.replyMarkup,
    });
    if (screen.cardState) {
      rememberRenderedCard(chatId, messageId, screen.cardState);
    }
  } catch (error) {
    if (isMessageNotModified(error)) {
      return;
    }
    await replyWithInlineScreen(ctx, screen);
  }
}

async function showProposalList(
  ctx: Context,
  filter: ProposalListFilter,
  page: number,
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const screen = buildProposalListScreen(filter, page);
  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }

  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

async function showProposalDetail(
  ctx: Context,
  proposalId: number,
  navigation: { filter: ProposalListFilter; page: number },
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const proposal = getAutomationProposal(proposalId);
  const traces = proposal ? listExecutionTraces({ proposalId, limit: 8 }) : [];
  const entities = proposal ? listAutomationProposalEntities(proposalId) : [];
  const screen = proposal
    ? buildProposalDetailScreen(proposal, navigation, traces, entities)
    : buildProposalNotFoundScreen(proposalId, navigation);

  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }

  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

async function showDashboard(
  ctx: Context,
  tab: DashboardTab,
  page: number,
  peopleFilter?: PeopleFilter,
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const screen = buildDashboardScreen(tab, page, peopleFilter ?? "stale");
  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }
  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

async function showRunList(
  ctx: Context,
  filter: "recent" | "running" | "completed" | "failed" | "pending",
  page: number,
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const screen = buildRunListScreen(filter, page);
  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }
  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

async function showRunDetail(
  ctx: Context,
  runId: number,
  navigation: { filter: "recent" | "running" | "completed" | "failed" | "pending"; page: number },
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const run = listWorkflowRuns({ limit: 100 }).find((r) => r.id === runId);
  const screen = run
    ? buildRunDetailScreen(run, navigation)
    : buildRunNotFoundScreen(runId, navigation);
  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }
  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

async function showTaskList(
  ctx: Context,
  filter: TaskListFilter,
  page: number,
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const screen = buildTaskListScreen(filter, page);
  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }
  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

async function showTaskDetail(
  ctx: Context,
  taskId: string,
  navigation: { filter: TaskListFilter; page: number },
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const screen = buildTaskDetailScreen(taskId, navigation);
  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }
  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

async function showDecisionList(
  ctx: Context,
  filter: DecisionListFilter,
  page: number,
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const screen = buildDecisionListScreen(filter, page);
  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }
  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

async function showCommitmentList(
  ctx: Context,
  status: CommitmentListFilter,
  page: number,
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const screen = buildCommitmentListScreen(status, page);
  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }
  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

async function showDecisionDetail(
  ctx: Context,
  id: number,
  navigation: DecisionNavigation,
  mode: "reply" | "edit" = "reply",
): Promise<void> {
  const screen = buildDecisionDetailScreen(id, navigation);
  if (mode === "edit") {
    await editOrReplyWithInlineScreen(ctx, screen);
    return;
  }
  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  await replyWithInlineScreen(ctx, screen, replyParams);
}

function getTomorrowDateString(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const year = tomorrow.getFullYear();
  const month = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const day = String(tomorrow.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function mergeQuickActionKeyboards(text: string): InlineKeyboard | undefined {
  const proposalKb = buildProposalQuickActionKeyboard(text);
  const runKb = buildRunQuickActionKeyboard(text);
  if (!proposalKb && !runKb) {
    return undefined;
  }
  return proposalKb ?? runKb;
}

function buildPromptWithConversationContext(prompt: string, chatId: number): string {
  const sessionContext = getSessionContext(chatId);
  if (!sessionContext) {
    return prompt;
  }

  return [
    prompt,
    "Use the recent Telegram conversation to resolve references like \"that\", \"more\", or implied follow-ups.",
    sessionContext,
  ].join("\n\n");
}

async function handleFastPathIntent(routedIntent: RoutedIntent): Promise<TelegramInlineScreen | null> {
  switch (routedIntent.intent) {
    case "relationship_health": {
      const contactId = Number.parseInt(routedIntent.entities.contactId ?? "", 10);
      return Number.isInteger(contactId) && contactId > 0 ? buildPersonHealthCard(contactId) : null;
    }
    case "today_summary":
      return buildTodaySummaryCard();
    case "task_query":
      return buildFastTaskList();
    case "proposal_query": {
      const screen = buildProposalListScreen("pending", 0);
      return {
        ...screen,
        replyMarkup: mergeInlineKeyboards(screen.replyMarkup, buildContextualPalette("proposal_query")) ?? screen.replyMarkup,
      };
    }
    case "system_status":
      return buildFastStatusResponse();
    default:
      return null;
  }
}

function buildFollowUpPrompt(text: string): string {
  return [
    TELEGRAM_COMPACT_STYLE_HINT,
    `The user said: "${text}"`,
    "Use the recent conversation context to expand the last relevant answer with more detail. Resolve pronouns and references explicitly.",
    TELEGRAM_REPLY_STYLE_GUIDANCE,
  ].join("\n\n");
}

function buildMeetingPrepIntentPrompt(meetingScope?: string): string {
  const scope = meetingScope?.trim();
  return buildTelegramCommandPrompt(
    "prep",
    buildMeetingPrepScanPrompt({ userInitiated: true }),
    scope ? `Focus this reply on: ${scope}` : undefined,
  );
}

async function dispatchTelegramPrompt(
  ctx: Context,
  prompt: string,
  commandName?: string,
  recordAssistantTurn = false,
): Promise<void> {
  if (!ctx.chat || !ctx.message) {
    await replyWithHumanizedText(ctx, "This command is only available from a chat message.");
    return;
  }

  const chatId = ctx.chat.id;
  const userMessageId = ctx.message.message_id;
  const replyParams = { message_id: userMessageId };
  const loadingText = "Pulling that together...";
  let loadingMessageId: number | undefined;
  let loadingTimer: ReturnType<typeof setTimeout> | undefined;

  let typingInterval: ReturnType<typeof setInterval> | undefined;
  const startTyping = () => {
    void ctx.replyWithChatAction("typing").catch(() => {});
    typingInterval = setInterval(() => {
      void ctx.replyWithChatAction("typing").catch(() => {});
    }, 4000);
  };
  const stopTyping = () => {
    if (typingInterval) {
      clearInterval(typingInterval);
      typingInterval = undefined;
    }
  };

  const scheduleLoadingMessage = () => {
    loadingTimer = setTimeout(() => {
      const content = toHumanizedTelegramContent(loadingText, { variant: "message" });
      void ctx.reply(content.formatted, {
        parse_mode: "HTML",
        reply_parameters: replyParams,
      }).then((message) => {
        loadingMessageId = message.message_id;
      }).catch(async () => {
        const sent = await ctx.reply(content.fallback, { reply_parameters: replyParams }).catch(() => undefined);
        loadingMessageId = sent?.message_id;
      });
    }, 3000);
  };

  const clearLoadingTimer = () => {
    if (loadingTimer) {
      clearTimeout(loadingTimer);
      loadingTimer = undefined;
    }
  };

  startTyping();
  scheduleLoadingMessage();

  try {
    const result = await runOrchestratorPromptWithRetry(
      buildPromptWithConversationContext(prompt, chatId),
      { type: "telegram", chatId, messageId: userMessageId },
    );

    clearLoadingTimer();
    stopTyping();

    const partialText = result.partialText?.trim();
    if (result.failed) {
      if (partialText) {
        const partialMessage = `Here's what I have so far...\n\n${partialText}\n\nI'm still checking the rest.`;
        await editOrReplyWithHumanizedText(
          ctx,
          partialMessage,
          loadingMessageId ? { chatId, messageId: loadingMessageId } : undefined,
          undefined,
          replyParams,
        );
      }
      await sendFriendlyError(
        ctx,
        "Something went wrong pulling that together.",
        partialText
          ? "I saved the part that was ready and will keep another pass simple."
          : "I'll try again in a moment.",
        partialText ? "You can use what is here for now." : "You do not need to do anything right now.",
        replyParams,
      );
      return;
    }

    const quickActions = mergeQuickActionKeyboards(result.text);
    const palette = commandName ? buildCommandPalette(commandName) : undefined;
    const keyboard = quickActions ?? palette?.keyboard;
    await editOrReplyWithHumanizedText(
      ctx,
      result.text,
      loadingMessageId ? { chatId, messageId: loadingMessageId } : undefined,
      keyboard,
      replyParams,
    );
    if (recordAssistantTurn) {
      addTurn(chatId, {
        role: "assistant",
        text: result.text,
        timestamp: Date.now(),
      });
    }
  } catch (error) {
    clearLoadingTimer();
    stopTyping();
    console.error("[max] Telegram dispatch failed:", error);
    await replyWithDispatchError(ctx, replyParams);
  }
}

const COMMAND_PROMPTS: Record<string, (scope?: string) => string> = {
  inbox: (scope) => buildTelegramCommandPrompt("inbox", buildInboxDeltaPrompt({ userInitiated: true, forceReviewOnly: true }), scope),
  tasks: (scope) => buildTelegramCommandPrompt("tasks", buildTaskSyncPrompt({ userInitiated: true }), scope),
  briefing: (scope) => buildTelegramCommandPrompt("briefing", buildMorningBriefPrompt({ userInitiated: true }), scope),
  "daily-summary": () => buildDailySummaryPrompt(),
  prep: (scope) => buildTelegramCommandPrompt("prep", buildMeetingPrepScanPrompt({ userInitiated: true }), scope),
  ops: (scope) => buildTelegramCommandPrompt("ops", buildFollowThroughLoopPrompt({ userInitiated: true }), scope),
};

const TRIGGER_SLUG_TO_COMMAND: Record<string, string> = {
  briefing: "briefing",
  tasks: "tasks",
  ops: "ops",
  prep: "prep",
  "daily-summary": "daily-summary",
  "morning-brief": "briefing",
  "task-sync": "tasks",
  "follow-through-loop": "ops",
  "meeting-prep-scan": "prep",
};

async function handleCommandFromCallback(ctx: Context, command: string): Promise<void> {
  const promptBuilder = COMMAND_PROMPTS[command];
  if (!promptBuilder || !bot || !ctx.chat) {
    return;
  }
  const chatId = ctx.chat.id;
  const loadingText = "Pulling that together...";
  let loadingMessageId: number | undefined;
  let loadingTimer: ReturnType<typeof setTimeout> | undefined;
  let typingInterval: ReturnType<typeof setInterval> | undefined;
  const startTyping = () => {
    void ctx.api.sendChatAction(chatId, "typing").catch(() => {});
    typingInterval = setInterval(() => {
      void ctx.api.sendChatAction(chatId, "typing").catch(() => {});
    }, 4000);
  };
  const stopTyping = () => {
    if (typingInterval) {
      clearInterval(typingInterval);
      typingInterval = undefined;
    }
  };
  const scheduleLoadingMessage = () => {
    loadingTimer = setTimeout(() => {
      const content = toHumanizedTelegramContent(loadingText, { variant: "message" });
      void ctx.reply(content.formatted, { parse_mode: "HTML" }).then((message) => {
        loadingMessageId = message.message_id;
      }).catch(async () => {
        const sent = await ctx.reply(content.fallback).catch(() => undefined);
        loadingMessageId = sent?.message_id;
      });
    }, 3000);
  };
  const clearLoadingTimer = () => {
    if (loadingTimer) {
      clearTimeout(loadingTimer);
      loadingTimer = undefined;
    }
  };

  startTyping();
  scheduleLoadingMessage();

  try {
    const result = await runOrchestratorPromptWithRetry(
      promptBuilder(),
      { type: "telegram", chatId, messageId: 0 },
    );
    clearLoadingTimer();
    stopTyping();

    const palette = buildCommandPalette(command);
    const keyboard = mergeQuickActionKeyboards(result.text) ?? palette?.keyboard;
    const target = loadingMessageId ? { chatId, messageId: loadingMessageId } : undefined;
    const partialText = result.partialText?.trim();

    if (result.failed) {
      if (partialText) {
        await editOrReplyWithHumanizedText(
          ctx,
          `Here's what I have so far...\n\n${partialText}\n\nI'm still checking the rest.`,
          target,
        );
      }
      await sendFriendlyError(
        ctx,
        "Something went wrong pulling that together.",
        partialText
          ? "I kept the part that was ready and will keep the retry simple."
          : "I'll try again in a moment.",
        partialText ? "You can use what is here for now." : "You do not need to do anything right now.",
      );
      return;
    }

    await editOrReplyWithHumanizedText(ctx, result.text, target, keyboard);
  } catch (error) {
    clearLoadingTimer();
    stopTyping();
    console.error("[max] Telegram command callback dispatch failed:", error);
    await sendFriendlyError(
      ctx,
      "Something went wrong pulling that together.",
      "I'll try again in a moment.",
    );
  }
}

export function createBot(): Bot {
  if (!config.telegramBotToken) {
    throw new Error("Telegram bot token is missing. Run 'max setup' and enter the bot token from @BotFather.");
  }
  if (config.authorizedUserId === undefined) {
    throw new Error("Telegram user ID is missing. Run 'max setup' and enter your Telegram user ID (get it from @userinfobot).");
  }
  bot = new Bot(config.telegramBotToken);

  // Auth middleware — only allow the authorized user
  bot.use(async (ctx, next) => {
    if (config.authorizedUserId !== undefined && ctx.from?.id !== config.authorizedUserId) {
      return; // Silently ignore unauthorized users
    }
    await next();
  });

  // /start and /help
  bot.command("start", async (ctx) => {
    await replyWithHumanizedText(ctx, "Max is online. Send me anything.");
  });
  bot.command("help", async (ctx) => {
    const text = [
      "# Max",
      "",
      "Send a message and I'll handle it.",
      "",
      "**Workflows**",
      "• /briefing — Full briefing",
      "• /inbox — Inbox triage",
      "• /tasks — Task hygiene",
      "• /prep — Meeting prep",
      "• /ops — Follow-through loop",
      "",
      "**Control**",
      "• /next — Top priorities with actions",
      "• /dashboard — Interactive dashboard",
      "• /status — Quick dashboard",
      "• /proposals — Automation proposals",
      "• /runs — Workflow runs",
      "• /workers — Active workers",
      "• /skills — Installed skills",
      "• /memory — Stored memories",
      "",
      "**System**",
      "• /model — Show or switch model",
      "• /cancel — Cancel current message",
      "• /restart — Restart Max",
    ].join("\n");
    const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
    const palette = buildCommandPalette("status");
    await replyWithHumanizedText(ctx, text, replyParams, palette?.keyboard);
  });
  bot.command("cancel", async (ctx) => {
    const cancelled = await cancelCurrentMessage();
    await replyWithHumanizedText(ctx, cancelled ? "⛔ Cancelled." : "Nothing to cancel.");
  });
  bot.command("model", async (ctx) => {
    const arg = ctx.match?.trim();
    if (arg) {
      // Validate against available models before persisting
      try {
        const { getClient } = await import("../copilot/client.js");
        const client = await getClient();
        const models = await client.listModels();
        const match = models.find((m) => m.id === arg);
        if (!match) {
          const suggestions = models
            .filter((m) => m.id.includes(arg) || m.id.toLowerCase().includes(arg.toLowerCase()))
            .map((m) => m.id);
          const hint = suggestions.length > 0 ? ` Did you mean: ${suggestions.join(", ")}?` : "";
          await replyWithHumanizedText(ctx, `Model '${arg}' not found.${hint}`);
          return;
        }
      } catch {
        // If validation fails (client not ready), allow the switch — will fail on next message if wrong
      }
      const previous = config.copilotModel;
      config.copilotModel = arg;
      persistModel(arg);
      await replyWithHumanizedText(ctx, `Model: ${previous} → ${arg}`);
    } else {
      await replyWithHumanizedText(ctx, `Current model: ${config.copilotModel}`);
    }
  });
  bot.command("inbox", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt(
        "inbox",
        buildInboxDeltaPrompt({ userInitiated: true, forceReviewOnly: true }),
        ctx.match?.trim(),
      ),
      "inbox",
    );
  });
  bot.command("prep", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("prep", buildMeetingPrepScanPrompt({ userInitiated: true }), ctx.match?.trim()),
      "prep",
    );
  });
  bot.command("tasks", async (ctx) => {
    const fastFilter = parseFastTaskListFilter(ctx.match?.trim());
    if (fastFilter) {
      const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
      await replyWithInlineScreen(ctx, buildFastTaskList(fastFilter), replyParams);
      return;
    }
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("tasks", buildTaskSyncPrompt({ userInitiated: true }), ctx.match?.trim()),
      "tasks",
    );
  });
  bot.command("ops", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("ops", buildFollowThroughLoopPrompt({ userInitiated: true }), ctx.match?.trim()),
      "ops",
    );
  });
  bot.command("briefing", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("briefing", buildMorningBriefPrompt({ userInitiated: true }), ctx.match?.trim()),
      "briefing",
    );
  });
  bot.command("memory", async (ctx) => {
    const memories = searchMemories(undefined, undefined, 50);
    if (memories.length === 0) {
      await replyWithHumanizedText(ctx, "No memories stored.");
    } else {
      const lines = memories.map((m) => `#${m.id} [${m.category}] ${m.content}`);
      await replyWithHumanizedText(ctx, lines.join("\n") + `\n\n${memories.length} total`);
    }
  });
  bot.command("proposals", async (ctx) => {
    const command = parseProposalCommand(ctx.match);
    if (!command) {
      await replyWithHumanizedText(ctx, "Usage: /proposals [pending|approved|applied|failed|rejected|all|<id>|show <id>]");
      return;
    }

    if (command.kind === "detail") {
      await showProposalDetail(ctx, command.proposalId, { filter: "pending", page: 0 });
      return;
    }

    await showProposalList(ctx, command.filter, 0);
  });
  bot.command("decisions", async (ctx) => {
    await showDecisionList(ctx, "active", 0);
  });
  bot.command("runs", async (ctx) => {
    const command = parseWorkflowRunCommand(ctx.match, { defaultLimit: 6 });
    if (!command) {
      await replyWithHumanizedText(ctx, "Usage: /runs [recent|failed|show <id>]");
      return;
    }

    if (command.kind === "detail") {
      await showRunDetail(ctx, command.runId, { filter: "recent", page: 0 });
      return;
    }

    const filter = command.filters.status ?? "recent";
    await showRunList(ctx, filter as "recent" | "running" | "completed" | "failed" | "pending", 0);
  });
  bot.command("next", async (ctx) => {
    const screen = buildFastNextCard();
    const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
    await replyWithInlineScreen(ctx, screen, replyParams);
  });
  bot.command("dashboard", async (ctx) => {
    await showDashboard(ctx, "today", 0);
  });
  bot.command("status", async (ctx) => {
    const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
    await replyWithInlineScreen(ctx, buildFastStatusResponse(), replyParams);
  });
  bot.command("skills", async (ctx) => {
    const skills = listSkills();
    if (skills.length === 0) {
      await replyWithHumanizedText(ctx, "No skills installed.");
      return;
    }
    const text = [
      `# Skills (${skills.length})`,
      "",
      ...skills.map((s) => `• **${s.name}** (${s.source})\n  ${s.description}`),
    ].join("\n");
    const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
    await replyWithHumanizedText(ctx, text, replyParams);
  });
  bot.command("workers", async (ctx) => {
    const workers = Array.from(getWorkers().values());
    if (workers.length === 0) {
      await replyWithHumanizedText(ctx, "No active worker sessions.");
      return;
    }
    const statusIcon = (s: string) => s === "running" ? "🏃" : s === "error" ? "⚠️" : "💤";
    const text = [
      `# Workers (${workers.length})`,
      "",
      ...workers.map((w) => {
        const lines = [`• ${statusIcon(w.status)} **${w.name}** — ${w.status}`];
        if (w.workingDir) lines.push(`  📁 ${w.workingDir}`);
        if (w.originChannel) lines.push(`  Channel: ${w.originChannel}`);
        return lines.join("\n");
      }),
    ].join("\n");
    const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
    await replyWithHumanizedText(ctx, text, replyParams);
  });
  bot.command("restart", async (ctx) => {
    await replyWithHumanizedText(ctx, "⏳ Restarting Max...");
    setTimeout(() => {
      void import("../daemon.js").then(({ restartDaemon }) => restartDaemon()).catch((err) => {
        console.error("[max] Restart failed:", err);
      });
    }, 500);
  });
  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;

    const cardAction = parseCardCallbackData(data);
    if (cardAction) {
      const chatId = ctx.chat?.id;
      const messageId = ctx.callbackQuery.message?.message_id;
      if (!chatId || !messageId) {
        await ctx.answerCallbackQuery().catch(() => {});
        return;
      }

      const current = getRenderedCard(chatId, messageId);
      if (!current) {
        await ctx.answerCallbackQuery({ text: sanitizeUserFacingText("That card is no longer active.") }).catch(() => {});
        return;
      }

      const nextState = applyCardCallback(current, cardAction);
      await editOrReplyWithInlineScreen(ctx, renderCard({
        ...nextState.template,
        mode: nextState.mode,
        expandedSections: nextState.expandedSections,
      }));
      await ctx.answerCallbackQuery().catch(() => {});
      return;
    }

    // Route command palette callbacks
    const cmdAction = parseCommandCallbackData(data);
    if (cmdAction) {
      try {
        if (cmdAction.kind === "trigger") {
          const triggerCommand = TRIGGER_SLUG_TO_COMMAND[cmdAction.slug];
          if (!triggerCommand) {
            await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(`Unknown trigger: ${cmdAction.slug}`) }).catch(() => {});
            return;
          }
          await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(`⏳ Triggering ${cmdAction.slug}…`) }).catch(() => {});
          await handleCommandFromCallback(ctx, triggerCommand);
          return;
        }
        switch (cmdAction.command) {
          case "inbox":
          case "briefing":
          case "prep":
          case "ops":
            await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(`Running /${cmdAction.command}…`) }).catch(() => {});
            // Simulate the command by dispatching its prompt
            await handleCommandFromCallback(ctx, cmdAction.command);
            return;
          case "tasks":
            await editOrReplyWithInlineScreen(ctx, buildFastTaskList());
            await ctx.answerCallbackQuery().catch(() => {});
            return;
          case "proposals":
            await showProposalList(ctx, "pending", 0);
            await ctx.answerCallbackQuery().catch(() => {});
            return;
          case "runs":
            await showRunList(ctx, "recent", 0);
            await ctx.answerCallbackQuery().catch(() => {});
            return;
          case "status":
            await editOrReplyWithInlineScreen(ctx, buildFastStatusResponse());
            await ctx.answerCallbackQuery().catch(() => {});
            return;
          case "next": {
            const screen = buildFastNextCard();
            await editOrReplyWithInlineScreen(ctx, screen);
            await ctx.answerCallbackQuery().catch(() => {});
            return;
          }
          case "workers": {
            const workers = Array.from(getWorkers().values());
            const statusIcon = (s: string) => s === "running" ? "🏃" : s === "error" ? "⚠️" : "💤";
            const text = workers.length === 0
              ? "No active worker sessions."
              : [
                `# Workers (${workers.length})`,
                "",
                ...workers.map((w) => {
                  const lines = [`• ${statusIcon(w.status)} **${w.name}** — ${w.status}`];
                  if (w.workingDir) lines.push(`  📁 ${w.workingDir}`);
                  return lines.join("\n");
                }),
              ].join("\n");
            const chatId = ctx.chat?.id;
            const messageId = ctx.callbackQuery?.message?.message_id;
            if (chatId && messageId) {
              await editOrReplyWithHumanizedText(ctx, text, { chatId, messageId });
            } else {
              await replyWithHumanizedText(ctx, text);
            }
            await ctx.answerCallbackQuery().catch(() => {});
            return;
          }
          default:
            await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(`Unknown command: ${cmdAction.command}`) }).catch(() => {});
            return;
        }
      } catch (error) {
        console.error("[max] Telegram command callback failed:", error);
        await sendFriendlyError(
          ctx,
          "Something went wrong.",
          "I'll try again in a moment.",
          "You can tap the button again in a bit.",
        );
        return;
      }
    }

    // Route workflow run callbacks
    const runAction = parseRunCallbackData(data);
    if (runAction) {
      try {
        if (runAction.kind === "run_list") {
          await showRunList(ctx, runAction.navigation.filter, runAction.navigation.page, "edit");
          await ctx.answerCallbackQuery().catch(() => {});
          return;
        }
        if (runAction.kind === "run_detail") {
          await showRunDetail(ctx, runAction.runId, runAction.navigation, "edit");
          await ctx.answerCallbackQuery().catch(() => {});
          return;
        }
        if (runAction.kind === "run_rerun") {
          const originalRun = getWorkflowRun(runAction.runId);
          if (!originalRun) {
            await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(`Run #${runAction.runId} not found.`) }).catch(() => {});
            return;
          }
          const slug = originalRun.workflowSlug;
          const triggerCommand = TRIGGER_SLUG_TO_COMMAND[slug];
          if (!triggerCommand) {
            await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(`No trigger mapping for ${slug}.`) }).catch(() => {});
            return;
          }
          const newRunId = createWorkflowRun({ workflowSlug: slug, triggerKind: "manual" });
          startWorkflowRun(newRunId);
          await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(`⏳ Rerunning ${slug}…`) }).catch(() => {});
          await handleCommandFromCallback(ctx, triggerCommand);
          return;
        }
      } catch (error) {
        console.error("[max] Telegram run interaction failed:", error);
        await sendFriendlyError(
          ctx,
          "Something went wrong opening that run.",
          "I'm keeping the view steady while I retry.",
          "If it still does not load, try /runs again.",
        );
        return;
      }
    }

    // Route task callbacks
    const taskAction = parseTaskCallbackData(data);
    if (taskAction) {
      try {
        if (taskAction.kind === "task_list") {
          await showTaskList(ctx, taskAction.navigation.filter, taskAction.navigation.page, "edit");
          await ctx.answerCallbackQuery().catch(() => {});
          return;
        }
        if (taskAction.kind === "task_detail") {
          await showTaskDetail(ctx, taskAction.taskId, taskAction.navigation, "edit");
          await ctx.answerCallbackQuery().catch(() => {});
          return;
        }
        if (taskAction.kind === "task_done") {
          await ctx.answerCallbackQuery({ text: sanitizeUserFacingText("⏳ Completing task…") }).catch(() => {});
          if (ctx.chat?.id) {
            setLastAction(ctx.chat.id, {
              type: "task_done",
              entityId: taskAction.taskId,
              timestamp: Date.now(),
              reversible: true,
            });
          }
          void sendToOrchestrator(
            `Complete (close) Todoist task with ID "${taskAction.taskId}" using the Todoist MCP tools. Just close it, no other changes. Confirm with a one-line reply.`,
            { type: "background" },
            (text: string, done: boolean) => {
              if (done) {
                void replyWithHumanizedText(ctx, text).catch(() => {});
              }
            },
          ).catch((error) => {
            console.error("[max] Task done dispatch failed:", error);
          });
          // Show refreshed detail screen
          await showTaskDetail(ctx, taskAction.taskId, taskAction.navigation, "edit");
          return;
        }
        if (taskAction.kind === "task_snooze") {
          const tomorrow = getTomorrowDateString();
          await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(`⏳ Rescheduling to ${tomorrow}…`) }).catch(() => {});
          if (ctx.chat?.id) {
            setLastAction(ctx.chat.id, {
              type: "task_snooze",
              entityId: taskAction.taskId,
              timestamp: Date.now(),
              reversible: true,
            });
          }
          void sendToOrchestrator(
            `Reschedule Todoist task with ID "${taskAction.taskId}" to tomorrow (${tomorrow}) using the Todoist MCP tools. Just change the due date, no other changes. Confirm with a one-line reply.`,
            { type: "background" },
            (text: string, done: boolean) => {
              if (done) {
                void replyWithHumanizedText(ctx, text).catch(() => {});
              }
            },
          ).catch((error) => {
            console.error("[max] Task snooze dispatch failed:", error);
          });
          // Show refreshed detail screen
          await showTaskDetail(ctx, taskAction.taskId, taskAction.navigation, "edit");
          return;
        }
      } catch (error) {
        console.error("[max] Telegram task interaction failed:", error);
        await sendFriendlyError(
          ctx,
          "Something went wrong updating that task.",
          "I'll keep the task where it is until I can confirm the change.",
          "Please try again in a bit if you still need it.",
        );
        return;
      }
    }

    // Route decision callbacks
    const decAction = parseDecisionCallbackData(data);
    if (decAction) {
      try {
        if (decAction.kind === "decision_list") {
          await showDecisionList(ctx, decAction.filter, decAction.page, "edit");
          await ctx.answerCallbackQuery().catch(() => {});
          return;
        }
        if (decAction.kind === "commitment_list") {
          await showCommitmentList(ctx, decAction.status, decAction.page, "edit");
          await ctx.answerCallbackQuery().catch(() => {});
          return;
        }
        if (decAction.kind === "decision_detail") {
          await showDecisionDetail(
            ctx,
            decAction.id,
            { filter: decAction.filter, page: decAction.page },
            "edit",
          );
          await ctx.answerCallbackQuery().catch(() => {});
          return;
        }
      } catch (error) {
        console.error("[max] Telegram decision interaction failed:", error);
        await sendFriendlyError(
          ctx,
          "Something went wrong opening that decision.",
          "I'm keeping the current view in place while I retry.",
          "If it still does not load, try /decisions again.",
        );
        return;
      }
    }

    // Route dashboard callbacks
    const dashAction = parseDashboardCallbackData(data);
    if (dashAction) {
      try {
        if (dashAction.kind === "tab" || dashAction.kind === "refresh") {
          await showDashboard(ctx, dashAction.tab, dashAction.page, undefined, "edit");
          await ctx.answerCallbackQuery().catch(() => {});
          return;
        }
        if (dashAction.kind === "people_filter") {
          await showDashboard(ctx, "people", dashAction.page, dashAction.filter, "edit");
          await ctx.answerCallbackQuery().catch(() => {});
          return;
        }
      } catch (error) {
        console.error("[max] Telegram dashboard interaction failed:", error);
        await sendFriendlyError(
          ctx,
          "Something went wrong loading the dashboard.",
          "I'll keep the current view in place.",
          "Try /dashboard again to reload.",
        );
        return;
      }
    }

    const relationshipAction = parseRelationshipCallbackData(data);
    if (relationshipAction) {
      try {
        const replyParams = ctx.callbackQuery?.message?.message_id != null
          ? { message_id: ctx.callbackQuery.message.message_id }
          : undefined;

        if (relationshipAction.type === "stale") {
          handleStalenessAction(relationshipAction.action, relationshipAction.contactId);
          const confirmation = relationshipAction.action === "action"
            ? `Queued a reach-out nudge for contact #${relationshipAction.contactId}.`
            : relationshipAction.action === "defer"
              ? `Deferred that relationship alert for 3 days.`
              : `Dismissed that relationship alert for now.`;
          await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(confirmation) }).catch(() => {});
          await replyWithHumanizedText(ctx, confirmation, replyParams);
          return;
        }

        handleCommitmentAction(relationshipAction.action, relationshipAction.commitmentId);
        const confirmation = relationshipAction.action === "action"
          ? `Queued a follow-up draft for commitment #${relationshipAction.commitmentId}.`
          : relationshipAction.action === "fulfill"
            ? `Marked commitment #${relationshipAction.commitmentId} done.`
            : `Snoozed commitment #${relationshipAction.commitmentId} by 24 hours.`;
        await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(confirmation) }).catch(() => {});
        await replyWithHumanizedText(ctx, confirmation, replyParams);
        return;
      } catch (error) {
        console.error("[max] Telegram relationship interaction failed:", error);
        await sendFriendlyError(
          ctx,
          "Something went wrong updating that relationship item.",
          "I'm leaving the current card alone while I retry.",
          "Please tap again in a bit if you still need it.",
        );
        return;
      }
    }

    // Route proposal callbacks
    const action = parseProposalCallbackData(data);
    if (!action) {
      await ctx.answerCallbackQuery().catch(() => {});
      return;
    }

    try {
      if (action.kind === "list") {
        await showProposalList(ctx, action.navigation.filter, action.navigation.page, "edit");
        await ctx.answerCallbackQuery().catch(() => {});
        return;
      }

      if (action.kind === "detail") {
        await showProposalDetail(ctx, action.proposalId, action.navigation, "edit");
        await ctx.answerCallbackQuery().catch(() => {});
        return;
      }

      const decision = action.kind === "approve" ? "approved" : "rejected";
      const existingProposal = getAutomationProposal(action.proposalId);
      const changed = decideAutomationProposal(action.proposalId, decision);
      if (changed && existingProposal) {
        logFeedback(`proposal:${existingProposal.kind}`, String(action.proposalId), decision);
      }
      if (ctx.chat?.id) {
        setLastAction(ctx.chat.id, {
          type: action.kind === "approve" ? "proposal_approve" : "proposal_reject",
          entityId: String(action.proposalId),
          timestamp: Date.now(),
          reversible: action.kind !== "approve",
        });
      }
      if (changed && decision === "approved") {
        queueApprovedProposalExecution(action.proposalId);
      }
      const proposal = getAutomationProposal(action.proposalId);
      const traces = proposal ? listExecutionTraces({ proposalId: action.proposalId, limit: 8 }) : [];
      const entities = proposal ? listAutomationProposalEntities(action.proposalId) : [];
      const screen = proposal
        ? buildProposalDetailScreen(proposal, action.navigation, traces, entities)
        : buildProposalNotFoundScreen(action.proposalId, action.navigation);
      await editOrReplyWithInlineScreen(ctx, screen);

      const callbackText = !proposal
        ? `Proposal #${action.proposalId} is gone.`
        : changed
          ? `${decision === "approved" ? "Approved and queued" : "Rejected"} proposal #${action.proposalId}.`
          : `Proposal #${action.proposalId} is already ${proposal.status}.`;
      await ctx.answerCallbackQuery({ text: sanitizeUserFacingText(callbackText) }).catch(() => {});
    } catch (error) {
      console.error("[max] Telegram proposal interaction failed:", error);
      await sendFriendlyError(
        ctx,
        "Something went wrong updating that proposal.",
        "I'm keeping the latest saved state on screen.",
        "If it still looks off, try /proposals again.",
      );
    }
  });

  // Handle all text messages
  bot.on("message:text", async (ctx) => {
    const text = ctx.message.text.trim();
    if (!ctx.chat || text.startsWith("/")) {
      return;
    }

    if (await handleDailyActionReviewReply(ctx, text)) {
      return;
    }

    const priorContext = getSessionContext(ctx.chat.id);
    const routedIntent = classifyIntent(text, priorContext);
    addTurn(ctx.chat.id, {
      role: "user",
      text,
      timestamp: Date.now(),
      intent: routedIntent?.intent,
      entities: routedIntent?.entities,
    });

    if (routedIntent && routedIntent.fastPath && routedIntent.confidence >= 0.7) {
      const screen = await handleFastPathIntent(routedIntent);
      if (screen) {
        const replyParams = { message_id: ctx.message.message_id };
        await replyWithInlineScreen(ctx, screen, replyParams);
        addTurn(ctx.chat.id, {
          role: "assistant",
          text: screen.fallback,
          timestamp: Date.now(),
          intent: routedIntent.intent,
          entities: routedIntent.entities,
        });
        return;
      }
    }

    if (routedIntent?.intent === "meeting_prep") {
      await dispatchTelegramPrompt(ctx, buildMeetingPrepIntentPrompt(routedIntent.entities.meeting), undefined, true);
      return;
    }

    if (routedIntent?.intent === "follow_up" && routedIntent.confidence >= 0.7) {
      await dispatchTelegramPrompt(ctx, buildFollowUpPrompt(text), undefined, true);
      return;
    }

    await dispatchTelegramPrompt(ctx, text, undefined, true);
  });

  return bot;
}

export async function startBot(): Promise<void> {
  if (!bot) throw new Error("Bot not created");
  console.log("[max] Telegram bot starting...");

  // Register command menu with Telegram so users see commands in the "/" menu
  await bot.api.setMyCommands([
    // Workflows
    { command: "briefing", description: "Full briefing" },
    { command: "inbox", description: "Inbox triage" },
    { command: "tasks", description: "Task hygiene" },
    { command: "prep", description: "Meeting prep" },
    { command: "ops", description: "Follow-through loop" },
    // Control
    { command: "next", description: "Top priorities with actions" },
    { command: "dashboard", description: "Interactive dashboard" },
    { command: "status", description: "Quick dashboard" },
    { command: "proposals", description: "Automation proposals" },
    { command: "runs", description: "Workflow runs" },
    { command: "workers", description: "Active workers" },
    { command: "skills", description: "Installed skills" },
    { command: "memory", description: "Stored memories" },
    { command: "decisions", description: "Recent decisions" },
    // System
    { command: "model", description: "Show or switch model" },
    { command: "cancel", description: "Cancel current message" },
    { command: "restart", description: "Restart Max" },
    { command: "help", description: "Show all commands" },
  ]).catch((err: unknown) => {
    console.warn("[max] Failed to register Telegram command menu:", err);
  });

  bot.start({
    onStart: () => console.log("[max] Telegram bot connected"),
  }).catch((err: unknown) => {
    const e = err as { error_code?: number; message?: string };
    if (e?.error_code === 401) {
      console.error("[max] ⚠️ Telegram bot token is invalid or expired. Run 'max setup' and re-enter your bot token from @BotFather.");
    } else if (e?.error_code === 409) {
      console.error("[max] ⚠️ Another bot instance is already running with this token. Stop the other instance first.");
    } else {
      console.error("[max] ❌ Telegram bot failed to start:", e?.message || err);
    }
  });
}

export async function stopBot(): Promise<void> {
  if (bot) {
    await bot.stop();
  }
}

/** Send an unsolicited message to the authorized user (for background task completions). */
export async function sendProactiveMessage(
  text: string,
  replyMarkup?: InlineKeyboard,
  options?: ProactiveMessagePolicyOptions,
): Promise<void> {
  await sendProactiveMessageWithMeta(text, replyMarkup, options);
}

export async function sendProactiveMessageWithMeta(
  text: string,
  replyMarkup?: InlineKeyboard,
  options: ProactiveMessagePolicyOptions = {},
): Promise<DailyActionReviewSendResult> {
  if (!bot || config.authorizedUserId === undefined) {
    return { sentCount: 0 };
  }
  const approval = approveProactiveMessageSend(text, options);
  if (!approval.allowed) {
    console.log(`[max] Suppressed proactive Telegram message: ${approval.reason ?? "policy block"}.`);
    return { sentCount: 0 };
  }
  const chunks = formatHumanizedTelegramMessage(text, undefined, { variant: "notification" });
  const effectiveReplyMarkup = replyMarkup ?? mergeQuickActionKeyboards(text);
  let sentCount = 0;
  let firstMessageId: number | undefined;
  for (let i = 0; i < chunks.length; i++) {
    try {
      const sent = await bot.api.sendMessage(config.authorizedUserId, chunks[i].formatted, {
        parse_mode: "HTML",
        ...(i === 0 && effectiveReplyMarkup ? { reply_markup: effectiveReplyMarkup } : {}),
      });
      sentCount += 1;
      firstMessageId ??= sent.message_id;
    } catch {
      try {
        const sent = await bot.api.sendMessage(config.authorizedUserId, chunks[i].fallback, {
          ...(i === 0 && effectiveReplyMarkup ? { reply_markup: effectiveReplyMarkup } : {}),
        });
        sentCount += 1;
        firstMessageId ??= sent.message_id;
      } catch {
        // Bot may not be connected yet
      }
    }
  }
  return { firstMessageId, sentCount };
}

/** Send a photo to the authorized user. Accepts a file path or URL. */
export async function sendPhoto(photo: string, caption?: string): Promise<void> {
  if (!bot || config.authorizedUserId === undefined) return;
  try {
    const { InputFile } = await import("grammy");
    const input = photo.startsWith("http") ? photo : new InputFile(photo);
    await bot.api.sendPhoto(config.authorizedUserId, input, {
      caption,
    });
  } catch (err) {
    console.error("[max] Failed to send photo:", err instanceof Error ? err.message : err);
    throw err;
  }
}
