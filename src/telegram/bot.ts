import { Bot, type Context } from "grammy";
import { config, persistModel } from "../config.js";
import { sendToOrchestrator, cancelCurrentMessage, getWorkers, getLastRouteResult } from "../copilot/orchestrator.js";
import { formatTelegramMessage } from "./formatter.js";
import { searchMemories } from "../store/db.js";
import { listSkills } from "../copilot/skills.js";
import {
  buildDailyBriefingPrompt,
  buildInboxTriagePrompt,
  buildMeetingPrepScanPrompt,
  buildTaskHygienePrompt,
} from "../scheduler/index.js";

let bot: Bot | undefined;

async function replyWithFormattedMessage(
  ctx: Context,
  text: string,
  replyParams?: { message_id: number },
): Promise<void> {
  const routeResult = getLastRouteResult();
  const footer = routeResult
    ? (routeResult.routerMode === "auto" ? `⚡ auto · ${routeResult.model}` : routeResult.model)
    : undefined;
  const chunks = formatTelegramMessage(text, footer);
  const sendChunk = async (chunk: { formatted: string; fallback: string }, isFirst: boolean) => {
    const opts = isFirst && replyParams
      ? { parse_mode: "HTML" as const, reply_parameters: replyParams }
      : { parse_mode: "HTML" as const };
    await ctx.reply(chunk.formatted, opts).catch(
      () => ctx.reply(chunk.fallback, isFirst && replyParams ? { reply_parameters: replyParams } : {})
    );
  };

  try {
    for (let i = 0; i < chunks.length; i++) {
      await sendChunk(chunks[i], i === 0);
    }
  } catch {
    try {
      for (let i = 0; i < chunks.length; i++) {
        await ctx.reply(chunks[i].fallback, i === 0 && replyParams ? { reply_parameters: replyParams } : {});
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
        void replyWithFormattedMessage(ctx, text, replyParams);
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
        buildInboxTriagePrompt({ userInitiated: true, forceReviewOnly: true }),
        ctx.match?.trim(),
      ),
    );
  });
  bot.command("prep", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("prep", buildMeetingPrepScanPrompt(), ctx.match?.trim()),
    );
  });
  bot.command("tasks", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("tasks", buildTaskHygienePrompt(), ctx.match?.trim()),
    );
  });
  bot.command("briefing", async (ctx) => {
    await dispatchTelegramPrompt(
      ctx,
      buildTelegramCommandPrompt("briefing", buildDailyBriefingPrompt(), ctx.match?.trim()),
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
  }).catch((err: any) => {
    if (err?.error_code === 401) {
      console.error("[max] ⚠️ Telegram bot token is invalid or expired. Run 'max setup' and re-enter your bot token from @BotFather.");
    } else if (err?.error_code === 409) {
      console.error("[max] ⚠️ Another bot instance is already running with this token. Stop the other instance first.");
    } else {
      console.error("[max] ❌ Telegram bot failed to start:", err?.message || err);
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
  const chunks = formatTelegramMessage(text);
  for (let i = 0; i < chunks.length; i++) {
    try {
      await bot.api.sendMessage(config.authorizedUserId, chunks[i].formatted, { parse_mode: "HTML" });
    } catch {
      try {
        await bot.api.sendMessage(config.authorizedUserId, chunks[i].fallback);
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
