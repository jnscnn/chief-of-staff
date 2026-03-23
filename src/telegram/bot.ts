import { Bot, type Context, type InlineKeyboard } from "grammy";
import { config, persistModel } from "../config.js";
import { sendToOrchestrator, cancelCurrentMessage, getWorkers, getLastRouteResult } from "../copilot/orchestrator.js";
import {
  decideAutomationProposal,
  getAutomationProposal,
  getWorkflowRun,
  listAutomationProposalEntities,
  listExecutionTraces,
  listWorkflowRuns,
  searchMemories,
  type ExecutionTraceRecord,
  type WorkflowRunRecord,
} from "../store/db.js";
import { listSkills } from "../copilot/skills.js";
import {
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
import { queueApprovedProposalExecution as scheduleApprovedProposalExecution } from "../automation/execution.js";
import { formatHumanizedTelegramMessage } from "../humanize.js";
import {
  describeWorkflowRunList,
  formatWorkflowRunListTimestamp,
  formatWorkflowRunStatusText,
  getWorkflowRunOutcomePreview,
  parseWorkflowRunCommand,
  summarizeWorkflowRunText,
  type WorkflowRunCommand,
} from "../workflow-runs/observability.js";

let bot: Bot | undefined;
const TELEGRAM_REPLY_STYLE_GUIDANCE =
  "Lead with the answer. Use short sections, short bullets, and blank lines so the reply is easy to scan on mobile. Keep metadata light.";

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

function buildTelegramCommandPrompt(command: string, basePrompt: string, scope?: string): string {
  const lines = [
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
  await replyWithFormattedMessage(
    ctx,
    "Sorry, something went wrong while I was processing that request. Please try again.",
    replyParams,
  );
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
    await ctx.reply(screen.formatted, options);
  } catch {
    const fallbackOptions = replyParams
      ? { reply_parameters: replyParams, reply_markup: screen.replyMarkup }
      : { reply_markup: screen.replyMarkup };
    await ctx.reply(screen.fallback, fallbackOptions);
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

function formatTraceLines(traces: readonly ExecutionTraceRecord[]): string | undefined {
  if (traces.length === 0) {
    return undefined;
  }
  return traces.map((trace) => `${trace.createdAt} · ${trace.message}`).join("\n");
}

function formatWorkflowRunTelegramStatus(status: WorkflowRunRecord["status"]): string {
  const label = formatWorkflowRunStatusText(status);
  switch (status) {
    case "pending":
      return `⏳ ${label}`;
    case "running":
      return `🏃 ${label}`;
    case "completed":
      return `✅ ${label}`;
    case "failed":
      return `⚠️ ${label}`;
  }
}

function buildWorkflowRunListText(
  command: Extract<WorkflowRunCommand, { kind: "list" }>,
  runs: WorkflowRunRecord[],
): string {
  if (runs.length === 0) {
    const emptyText = command.filters.workflowSlug
      ? `No runs yet for ${command.filters.workflowSlug}.`
      : command.filters.status
        ? `No ${command.filters.status} runs right now.`
        : "No recent runs yet.";
    return `${describeWorkflowRunList(command.filters)}\n\n${emptyText}`;
  }

  const blocks = [
    describeWorkflowRunList(command.filters),
    ...runs.map((run) => {
      const preview = getWorkflowRunOutcomePreview(run, {
        maxLength: 160,
        singleLine: true,
      });
      const lines = [
        `• #${run.id} ${formatWorkflowRunTelegramStatus(run.status)} — ${run.workflowSlug}`,
        `  ${run.triggerKind} · ${formatWorkflowRunListTimestamp(run)}`,
      ];
      if (preview) {
        lines.push(`  ${preview.label}: ${preview.text}`);
      }
      return lines.join("\n");
    }),
    "Use /runs show <id> for details.",
  ];

  return blocks.join("\n\n");
}

function buildWorkflowRunDetailText(run: WorkflowRunRecord): string {
  const header = [
    `Workflow run #${run.id}`,
    `${formatWorkflowRunTelegramStatus(run.status)} · ${run.workflowSlug}`,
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
  header.push(`Updated: ${run.updatedAt}`);

  const blocks = [header.join("\n")];
  if (run.status === "completed") {
    const result = summarizeWorkflowRunText(run.resultSummary, {
      kind: "result",
      workflowSlug: run.workflowSlug,
      maxLength: 1_000,
      maxLines: 6,
      singleLine: false,
    });
    if (result) {
      blocks.push(`Result\n${result}`);
    }
  } else if (run.status === "failed") {
    const error = summarizeWorkflowRunText(run.errorMessage, {
      kind: "error",
      workflowSlug: run.workflowSlug,
      maxLength: 1_000,
      maxLines: 6,
      singleLine: false,
    });
    if (error) {
      blocks.push(`Error\n${error}`);
    }
  } else {
    const preview = getWorkflowRunOutcomePreview(run, {
      maxLength: 320,
      singleLine: false,
    });
    if (preview) {
      blocks.push(`${preview.label}\n${preview.text}`);
    }
  }

  const traceText = formatTraceLines(listExecutionTraces({ workflowRunId: run.id, limit: 8 }));
  if (traceText) {
    blocks.push(`Trace\n${traceText}`);
  }

  return blocks.join("\n\n");
}

async function replyWithWorkflowRunText(ctx: Context, text: string): Promise<void> {
  const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
  if (replyParams) {
    await ctx.reply(text, { reply_parameters: replyParams });
    return;
  }
  await ctx.reply(text);
}

async function showWorkflowRunList(
  ctx: Context,
  command: Extract<WorkflowRunCommand, { kind: "list" }>,
): Promise<void> {
  const runs = listWorkflowRuns(command.filters);
  await replyWithWorkflowRunText(ctx, buildWorkflowRunListText(command, runs));
}

async function showWorkflowRunDetail(ctx: Context, runId: number): Promise<void> {
  const run = getWorkflowRun(runId);
  if (!run) {
    await replyWithWorkflowRunText(ctx, `Workflow run #${runId} not found.`);
    return;
  }
  await replyWithWorkflowRunText(ctx, buildWorkflowRunDetailText(run));
}

async function dispatchTelegramPrompt(ctx: Context, prompt: string): Promise<void> {
  if (!ctx.chat || !ctx.message) {
    await ctx.reply("This command is only available from a chat message.");
    return;
  }

  const chatId = ctx.chat.id;
  const userMessageId = ctx.message.message_id;
  const replyParams = { message_id: userMessageId };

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

  startTyping();
  let delivered = false;
  void sendToOrchestrator(
    prompt,
    { type: "telegram", chatId, messageId: userMessageId },
    (text: string, done: boolean) => {
      if (done) {
        delivered = true;
        stopTyping();
        void replyWithFormattedMessage(ctx, text, replyParams, buildProposalQuickActionKeyboard(text));
      }
    },
  ).catch((error) => {
    console.error("[max] Telegram dispatch failed:", error);
    if (!delivered) {
      return replyWithDispatchError(ctx, replyParams);
    }
    return undefined;
  }).finally(() => {
    stopTyping();
  });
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
  bot.command("start", (ctx) => ctx.reply("Max is online. Send me anything."));
  bot.command("help", (ctx) =>
    ctx.reply(
      "I'm Max, your AI daemon.\n\n" +
        "Just send me a message and I'll handle it.\n\n" +
        "Commands:\n" +
        "/cancel — Cancel the current message\n" +
        "/model — Show current model\n" +
        "/model <name> — Switch model\n" +
        "/inbox — Run inbox triage now\n" +
        "/prep — Prep the next meeting\n" +
        "/tasks — Review task hygiene\n" +
        "/briefing — Run a full briefing now\n" +
        "/memory — Show stored memories\n" +
        "/proposals — Review automation proposals\n" +
        "/runs — Inspect recent or failed workflow runs\n" +
        "/skills — List installed skills\n" +
        "/workers — List active worker sessions\n" +
        "/restart — Restart Max\n" +
        "/help — Show this help"
    )
  );
  bot.command("cancel", async (ctx) => {
    const cancelled = await cancelCurrentMessage();
    await ctx.reply(cancelled ? "⛔ Cancelled." : "Nothing to cancel.");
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
          await ctx.reply(`Model '${arg}' not found.${hint}`);
          return;
        }
      } catch {
        // If validation fails (client not ready), allow the switch — will fail on next message if wrong
      }
      const previous = config.copilotModel;
      config.copilotModel = arg;
      persistModel(arg);
      await ctx.reply(`Model: ${previous} → ${arg}`);
    } else {
      await ctx.reply(`Current model: ${config.copilotModel}`);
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
    );
  });
  bot.command("prep", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("prep", buildMeetingPrepScanPrompt({ userInitiated: true }), ctx.match?.trim()),
    );
  });
  bot.command("tasks", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("tasks", buildTaskSyncPrompt({ userInitiated: true }), ctx.match?.trim()),
    );
  });
  bot.command("ops", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("ops", buildFollowThroughLoopPrompt({ userInitiated: true }), ctx.match?.trim()),
    );
  });
  bot.command("briefing", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("briefing", buildMorningBriefPrompt({ userInitiated: true }), ctx.match?.trim()),
    );
  });
  bot.command("memory", async (ctx) => {
    const memories = searchMemories(undefined, undefined, 50);
    if (memories.length === 0) {
      await ctx.reply("No memories stored.");
    } else {
      const lines = memories.map((m) => `#${m.id} [${m.category}] ${m.content}`);
      await ctx.reply(lines.join("\n") + `\n\n${memories.length} total`);
    }
  });
  bot.command("proposals", async (ctx) => {
    const command = parseProposalCommand(ctx.match);
    if (!command) {
      await ctx.reply("Usage: /proposals [pending|approved|applied|failed|rejected|all|<id>|show <id>]");
      return;
    }

    if (command.kind === "detail") {
      await showProposalDetail(ctx, command.proposalId, { filter: "pending", page: 0 });
      return;
    }

    await showProposalList(ctx, command.filter, 0);
  });
  bot.command("runs", async (ctx) => {
    const command = parseWorkflowRunCommand(ctx.match, { defaultLimit: 6 });
    if (!command) {
      await ctx.reply("Usage: /runs [recent|failed|workflow <slug>|show <id>]");
      return;
    }

    if (command.kind === "detail") {
      await showWorkflowRunDetail(ctx, command.runId);
      return;
    }

    await showWorkflowRunList(ctx, command);
  });
  bot.command("skills", async (ctx) => {
    const skills = listSkills();
    if (skills.length === 0) {
      await ctx.reply("No skills installed.");
    } else {
      const lines = skills.map((s) => `• ${s.name} (${s.source}) — ${s.description}`);
      await ctx.reply(lines.join("\n"));
    }
  });
  bot.command("workers", async (ctx) => {
    const workers = Array.from(getWorkers().values());
    if (workers.length === 0) {
      await ctx.reply("No active worker sessions.");
    } else {
      const lines = workers.map((w) => `• ${w.name} (${w.workingDir}) — ${w.status}`);
      await ctx.reply(lines.join("\n"));
    }
  });
  bot.command("restart", async (ctx) => {
    await ctx.reply("⏳ Restarting Max...");
    setTimeout(() => {
      void import("../daemon.js").then(({ restartDaemon }) => restartDaemon()).catch((err) => {
        console.error("[max] Restart failed:", err);
      });
    }, 500);
  });
  bot.on("callback_query:data", async (ctx) => {
    const action = parseProposalCallbackData(ctx.callbackQuery.data);
    if (!action) {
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
      const changed = decideAutomationProposal(action.proposalId, decision);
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
      await ctx.answerCallbackQuery({ text: callbackText }).catch(() => {});
    } catch (error) {
      console.error("[max] Telegram proposal interaction failed:", error);
      await ctx.answerCallbackQuery({
        text: "Something went wrong. Try /proposals again.",
        show_alert: true,
      }).catch(() => {});
    }
  });

  // Handle all text messages
  bot.on("message:text", async (ctx) => {
    await dispatchTelegramPrompt(ctx, ctx.message.text);
  });

  return bot;
}

export async function startBot(): Promise<void> {
  if (!bot) throw new Error("Bot not created");
  console.log("[max] Telegram bot starting...");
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
export async function sendProactiveMessage(text: string): Promise<void> {
  if (!bot || config.authorizedUserId === undefined) return;
  const chunks = formatHumanizedTelegramMessage(text, undefined, { variant: "notification" });
  const replyMarkup = buildProposalQuickActionKeyboard(text);
  for (let i = 0; i < chunks.length; i++) {
    try {
      await bot.api.sendMessage(config.authorizedUserId, chunks[i].formatted, {
        parse_mode: "HTML",
        ...(i === 0 && replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    } catch {
      try {
        await bot.api.sendMessage(config.authorizedUserId, chunks[i].fallback, {
          ...(i === 0 && replyMarkup ? { reply_markup: replyMarkup } : {}),
        });
      } catch {
        // Bot may not be connected yet
      }
    }
  }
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
