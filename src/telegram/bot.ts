import { Bot, type Context, type InlineKeyboard } from "grammy";
import { config, persistModel } from "../config.js";
import { sendToOrchestrator, cancelCurrentMessage, getWorkers, getLastRouteResult } from "../copilot/orchestrator.js";
import {
  decideAutomationProposal,
  getAutomationProposal,
  listAutomationProposalEntities,
  listAutomationProposals,
  listExecutionTraces,
  listWorkflowRuns,
  searchMemories,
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
import {
  buildRunDetailScreen,
  buildRunListScreen,
  buildRunNotFoundScreen,
  buildRunQuickActionKeyboard,
  parseRunCallbackData,
} from "./workflow-surface.js";
import {
  buildCommandPalette,
  buildStatusCard,
  parseCommandCallbackData,
} from "./command-palette.js";
import { queueApprovedProposalExecution as scheduleApprovedProposalExecution } from "../automation/execution.js";
import { formatHumanizedTelegramMessage } from "../humanize.js";
import {
  parseWorkflowRunCommand,
} from "../workflow-runs/observability.js";
import { toTelegramHtml, toTelegramText } from "./formatter.js";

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

function mergeQuickActionKeyboards(text: string): InlineKeyboard | undefined {
  const proposalKb = buildProposalQuickActionKeyboard(text);
  const runKb = buildRunQuickActionKeyboard(text);
  if (!proposalKb && !runKb) {
    return undefined;
  }
  return proposalKb ?? runKb;
}

async function dispatchTelegramPrompt(
  ctx: Context,
  prompt: string,
  commandName?: string,
): Promise<void> {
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
        const quickActions = mergeQuickActionKeyboards(text);
        const palette = commandName ? buildCommandPalette(commandName) : undefined;
        const keyboard = quickActions ?? palette?.keyboard;
        void replyWithFormattedMessage(ctx, text, replyParams, keyboard);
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

const COMMAND_PROMPTS: Record<string, (scope?: string) => string> = {
  inbox: (scope) => buildTelegramCommandPrompt("inbox", buildInboxDeltaPrompt({ userInitiated: true, forceReviewOnly: true }), scope),
  tasks: (scope) => buildTelegramCommandPrompt("tasks", buildTaskSyncPrompt({ userInitiated: true }), scope),
  briefing: (scope) => buildTelegramCommandPrompt("briefing", buildMorningBriefPrompt({ userInitiated: true }), scope),
  prep: (scope) => buildTelegramCommandPrompt("prep", buildMeetingPrepScanPrompt({ userInitiated: true }), scope),
  ops: (scope) => buildTelegramCommandPrompt("ops", buildFollowThroughLoopPrompt({ userInitiated: true }), scope),
};

async function handleCommandFromCallback(ctx: Context, command: string): Promise<void> {
  const promptBuilder = COMMAND_PROMPTS[command];
  if (!promptBuilder || !bot || !ctx.chat) {
    return;
  }
  const chatId = ctx.chat.id;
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

  startTyping();
  void sendToOrchestrator(
    promptBuilder(),
    { type: "telegram", chatId, messageId: 0 },
    (text: string, done: boolean) => {
      if (done) {
        stopTyping();
        const quickActions = mergeQuickActionKeyboards(text);
        const palette = buildCommandPalette(command);
        const keyboard = quickActions ?? palette?.keyboard;
        void ctx.reply(toTelegramHtml(text), {
          parse_mode: "HTML",
          ...(keyboard ? { reply_markup: keyboard } : {}),
        }).catch(() =>
          ctx.reply(toTelegramText(text), {
            ...(keyboard ? { reply_markup: keyboard } : {}),
          }).catch(() => {})
        );
      }
    },
  ).catch((error) => {
    console.error("[max] Telegram command callback dispatch failed:", error);
    stopTyping();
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
    try {
      await ctx.reply(toTelegramHtml(text), {
        parse_mode: "HTML",
        ...(replyParams ? { reply_parameters: replyParams } : {}),
        ...(palette ? { reply_markup: palette.keyboard } : {}),
      });
    } catch {
      await ctx.reply(toTelegramText(text), {
        ...(replyParams ? { reply_parameters: replyParams } : {}),
        ...(palette ? { reply_markup: palette.keyboard } : {}),
      });
    }
  });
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
      await ctx.reply("Usage: /runs [recent|failed|show <id>]");
      return;
    }

    if (command.kind === "detail") {
      await showRunDetail(ctx, command.runId, { filter: "recent", page: 0 });
      return;
    }

    const filter = command.filters.status ?? "recent";
    await showRunList(ctx, filter as "recent" | "running" | "completed" | "failed" | "pending", 0);
  });
  bot.command("status", async (ctx) => {
    const workers = Array.from(getWorkers().values());
    const recentRuns = listWorkflowRuns({ limit: 20 });
    const failedRuns = listWorkflowRuns({ status: "failed", limit: 20 });
    const pendingProposals = listAutomationProposals("pending", 100);

    const text = buildStatusCard(
      { model: config.copilotModel },
      { total: workers.length, running: workers.filter((w) => w.status === "running").length },
      { recent: recentRuns.length, failed: failedRuns.length },
      { pending: pendingProposals.length },
    );
    const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
    const palette = buildCommandPalette("status");
    try {
      await ctx.reply(toTelegramHtml(text), {
        parse_mode: "HTML",
        ...(replyParams ? { reply_parameters: replyParams } : {}),
        ...(palette ? { reply_markup: palette.keyboard } : {}),
      });
    } catch {
      await ctx.reply(toTelegramText(text), {
        ...(replyParams ? { reply_parameters: replyParams } : {}),
        ...(palette ? { reply_markup: palette.keyboard } : {}),
      });
    }
  });
  bot.command("skills", async (ctx) => {
    const skills = listSkills();
    if (skills.length === 0) {
      await ctx.reply("No skills installed.");
      return;
    }
    const text = [
      `# Skills (${skills.length})`,
      "",
      ...skills.map((s) => `• **${s.name}** (${s.source})\n  ${s.description}`),
    ].join("\n");
    const replyParams = ctx.message ? { message_id: ctx.message.message_id } : undefined;
    try {
      await ctx.reply(toTelegramHtml(text), {
        parse_mode: "HTML",
        ...(replyParams ? { reply_parameters: replyParams } : {}),
      });
    } catch {
      await ctx.reply(toTelegramText(text), {
        ...(replyParams ? { reply_parameters: replyParams } : {}),
      });
    }
  });
  bot.command("workers", async (ctx) => {
    const workers = Array.from(getWorkers().values());
    if (workers.length === 0) {
      await ctx.reply("No active worker sessions.");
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
    try {
      await ctx.reply(toTelegramHtml(text), {
        parse_mode: "HTML",
        ...(replyParams ? { reply_parameters: replyParams } : {}),
      });
    } catch {
      await ctx.reply(toTelegramText(text), {
        ...(replyParams ? { reply_parameters: replyParams } : {}),
      });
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
    const data = ctx.callbackQuery.data;

    // Route command palette callbacks
    const cmdAction = parseCommandCallbackData(data);
    if (cmdAction) {
      try {
        switch (cmdAction.command) {
          case "inbox":
          case "tasks":
          case "briefing":
          case "prep":
          case "ops":
            await ctx.answerCallbackQuery({ text: `Running /${cmdAction.command}…` }).catch(() => {});
            // Simulate the command by dispatching its prompt
            await handleCommandFromCallback(ctx, cmdAction.command);
            return;
          case "proposals":
            await showProposalList(ctx, "pending", 0);
            await ctx.answerCallbackQuery().catch(() => {});
            return;
          case "runs":
            await showRunList(ctx, "recent", 0);
            await ctx.answerCallbackQuery().catch(() => {});
            return;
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
              try {
                await ctx.api.editMessageText(chatId, messageId, toTelegramHtml(text), { parse_mode: "HTML" });
              } catch {
                await ctx.reply(toTelegramText(text));
              }
            } else {
              await ctx.reply(toTelegramText(text));
            }
            await ctx.answerCallbackQuery().catch(() => {});
            return;
          }
          default:
            await ctx.answerCallbackQuery({ text: `Unknown command: ${cmdAction.command}` }).catch(() => {});
            return;
        }
      } catch (error) {
        console.error("[max] Telegram command callback failed:", error);
        await ctx.answerCallbackQuery({ text: "Something went wrong.", show_alert: true }).catch(() => {});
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
      } catch (error) {
        console.error("[max] Telegram run interaction failed:", error);
        await ctx.answerCallbackQuery({ text: "Something went wrong. Try /runs again.", show_alert: true }).catch(() => {});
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
  const replyMarkup = mergeQuickActionKeyboards(text);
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
