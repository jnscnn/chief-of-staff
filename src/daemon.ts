import { getClient, stopClient } from "./copilot/client.js";
import { initOrchestrator, setMessageLogger, setProactiveNotify, getWorkers, runScheduledWorkflow } from "./copilot/orchestrator.js";
import { startApiServer, broadcastToSSE } from "./api/server.js";
import { createBot, startBot, stopBot, sendProactiveMessage } from "./telegram/bot.js";
import { getDb, closeDb } from "./store/db.js";
import { config } from "./config.js";
import { spawn } from "child_process";
import { checkForUpdate } from "./update.js";
import { startChiefOfStaffScheduler, stopChiefOfStaffScheduler } from "./scheduler/index.js";
import { recoverStuckApprovedProposalExecutions } from "./automation/execution.js";
import { API_TOKEN_PATH } from "./paths.js";
import { initGraph, startGraphRefreshLoop, stopGraphRefreshLoop, runGraphRefresh, getCachedCalendarEvents } from "./graph/index.js";
import type { GraphChangeEvent } from "./graph/change-detection.js";
import { ensureGraphChangeTable } from "./graph/change-detection.js";
import { ensureDailySnapshotTable } from "./risk/daily-snapshot.js";
import { initObsidian } from "./obsidian/index.js";
import { scanForMeetingPrepNudges, markNudgesSent, ensureMeetingNudgeTable } from "./proactive/meeting-prep.js";
import { detectEndedMeetings, markMeetingsProcessed, buildPostMeetingPrompt, ensurePostMeetingTable } from "./proactive/post-meeting.js";

const STUCK_PROPOSAL_RECOVERY_INTERVAL_MS = 5 * 60_000;
const STUCK_PROPOSAL_THRESHOLD_MINUTES = 120;

let proposalRecoveryTimer: ReturnType<typeof setInterval> | undefined;

function truncate(text: string, max = 200): string {
  const oneLine = text.replace(/\n/g, " ").trim();
  return oneLine.length > max ? oneLine.slice(0, max) + "…" : oneLine;
}

const NO_DELTA_PATTERNS = [
  /no (?:new |meaningful )?inbox delta/i,
  /no (?:new |meaningful )?task sync delta/i,
  /no (?:new |meaningful )?follow.through delta/i,
  /no (?:new |meaningful )?meeting prep delta/i,
  /picture is (?:materially )?(?:unchanged|steady)/i,
  /day is steady/i,
  /nothing new to report/i,
];

function isNoDeltaMessage(text: string): boolean {
  const normalized = text.replace(/<[^>]*>/g, "").trim();
  if (normalized.length > 400) return false;
  return NO_DELTA_PATTERNS.some((pattern) => pattern.test(normalized));
}

function formatRecoveredProposalSummary(count: number, titles: readonly string[]): string {
  if (titles.length === 0) {
    return `Recovered ${count} stuck automation proposal${count === 1 ? "" : "s"} and marked ${count === 1 ? "it" : "them"} failed for a clean retry.`;
  }

  const preview = titles.slice(0, 3).map((title) => `'${title}'`).join(", ");
  const remainder = count > 3 ? ` and ${count - 3} more` : "";
  return `Recovered ${count} stuck automation proposal${count === 1 ? "" : "s"} and marked ${count === 1 ? "it" : "them"} failed for a clean retry: ${preview}${remainder}.`;
}

async function notifyRecoveredStuckProposals(message: string): Promise<void> {
  broadcastToSSE(message);
  if (config.telegramEnabled) {
    await sendProactiveMessage(message).catch(() => {});
  }
}

async function recoverStuckProposals(reason: string): Promise<number> {
  const recovered = recoverStuckApprovedProposalExecutions({
    olderThanMinutes: STUCK_PROPOSAL_THRESHOLD_MINUTES,
  });
  if (recovered.length === 0) {
    return 0;
  }

  console.warn(`[max] ${reason}: recovered ${recovered.length} stuck automation proposal(s).`);
  await notifyRecoveredStuckProposals(
    formatRecoveredProposalSummary(recovered.length, recovered.map((proposal) => proposal.title)),
  );
  return recovered.length;
}

function startProposalRecoveryLoop(): void {
  if (proposalRecoveryTimer) {
    return;
  }

  proposalRecoveryTimer = setInterval(() => {
    recoverStuckProposals("Periodic automation recovery")
      .catch((err) => {
        console.error("[max] Stuck proposal recovery failed:", err);
      });
  }, STUCK_PROPOSAL_RECOVERY_INTERVAL_MS);
  proposalRecoveryTimer.unref?.();
}

function stopProposalRecoveryLoop(): void {
  if (!proposalRecoveryTimer) {
    return;
  }
  clearInterval(proposalRecoveryTimer);
  proposalRecoveryTimer = undefined;
}

async function processGraphChanges(changes: GraphChangeEvent[]): Promise<void> {
  // 1. Push breaking changes to Telegram
  const breakingTypes: Set<string> = new Set(["new-meeting", "cancelled-meeting", "high-importance-mail"]);
  const breaking = changes.filter((c) => breakingTypes.has(c.type));
  if (breaking.length > 0) {
    const summary = breaking.map((c) => c.summary).join("\n");
    const text = `📡 <b>Context update</b>\n${summary}`;
    if (config.telegramEnabled) {
      sendProactiveMessage(text);
    }
  }

  // 2. Scan for meeting prep nudges
  const events = getCachedCalendarEvents();
  if (events) {
    const nudges = scanForMeetingPrepNudges(events);
    for (const nudge of nudges) {
      if (config.telegramEnabled) {
        sendProactiveMessage(nudge.message);
      }
    }
    if (nudges.length > 0) {
      markNudgesSent(nudges);
    }
  }

  // 3. Detect ended meetings and trigger post-meeting workflow
  if (events) {
    const ended = detectEndedMeetings(events);
    for (const meeting of ended) {
      const prompt = buildPostMeetingPrompt(meeting);
      console.log(`[max] Post-meeting trigger: ${meeting.event.subject} (ended ${meeting.endedMinutesAgo}min ago)`);
      runScheduledWorkflow("post-meeting-followup", prompt, {});
    }
    if (ended.length > 0) {
      markMeetingsProcessed(ended);
    }
  }
}

async function main(): Promise<void> {
  console.log("[max] Starting Max daemon...");
  if (process.env.MAX_RESTARTED === "1") {
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (config.selfEditEnabled) {
    console.log("[max] ⚠ Self-edit mode enabled — Max can modify his own source code");
  }

  // Set up message logging to daemon console
  setMessageLogger((direction, source, text) => {
    const arrow = direction === "in" ? "⟶" : "⟵";
    const tag = source.padEnd(8);
    console.log(`[max] ${tag} ${arrow}  ${truncate(text)}`);
  });

  // Initialize SQLite
  getDb();
  console.log("[max] Database initialized");
  initGraph();
  ensureDailySnapshotTable();
  ensureGraphChangeTable();
  ensureMeetingNudgeTable();
  ensurePostMeetingTable();
  await initObsidian();

  // Start Copilot SDK client
  console.log("[max] Starting Copilot SDK client...");
  const client = await getClient();
  console.log("[max] Copilot SDK client ready");

  // Initialize orchestrator session
  console.log("[max] Creating orchestrator session...");
  await initOrchestrator(client);
  console.log("[max] Orchestrator session ready");

  // Wire up proactive notifications — route to the originating channel
  setProactiveNotify((text, channel) => {
    console.log(`[max] bg-notify (${channel ?? "all"}) ⟵  ${truncate(text)}`);
    if (!channel || channel === "telegram") {
      if (config.telegramEnabled && !isNoDeltaMessage(text)) sendProactiveMessage(text);
    }
    if (!channel || channel === "tui") {
      broadcastToSSE(text);
    }
  });

  // Start HTTP API for TUI
  await startApiServer();
  console.log(`[max] Dashboard: http://127.0.0.1:${config.apiPort}/dashboard`);
  console.log(`[max] API token path: ${API_TOKEN_PATH}`);

  // Start Telegram bot (if configured)
  if (config.telegramEnabled) {
    createBot();
    await startBot();
  } else if (!config.telegramBotToken && config.authorizedUserId === undefined) {
    console.log("[max] Telegram not configured — skipping bot. Run 'max setup' to configure.");
  } else if (!config.telegramBotToken) {
    console.log("[max] Telegram bot token missing — skipping bot. Run 'max setup' and enter your bot token.");
  } else {
    console.log("[max] Telegram user ID missing — skipping bot. Run 'max setup' and enter your Telegram user ID (get it from @userinfobot).");
  }

  startChiefOfStaffScheduler(async (workflow) => {
    if (workflow.slug === "graph-refresh") {
      try {
        const changes = await runGraphRefresh();
        await processGraphChanges(changes);
      } catch (err) {
        console.error("[max] Graph refresh failed:", err);
      }
      return;
    }
    if (workflow.slug === "vault-health-check") {
      const { toolRunVaultHealthCheck } = await import("./obsidian/index.js");
      await toolRunVaultHealthCheck().catch((err) => console.error("[max] Vault health check failed:", err));
      return;
    }
    runScheduledWorkflow(workflow.slug, workflow.prompt, { runId: workflow.runId });
  });
  startGraphRefreshLoop();
  console.log("[max] Chief-of-staff scheduler ready");

  await recoverStuckProposals("Startup automation recovery");
  startProposalRecoveryLoop();

  console.log("[max] Max is fully operational.");

  // Non-blocking update check
  checkForUpdate()
    .then(({ updateAvailable, current, latest }) => {
      if (updateAvailable) {
        console.log(`[max] ⬆ Update available: v${current} → v${latest}  —  run 'max update' to install`);
      }
    })
    .catch(() => {});  // silent — network may be unavailable

  // Notify user if this is a restart (not a fresh start)
  if (config.telegramEnabled && process.env.MAX_RESTARTED === "1") {
    await sendProactiveMessage("I'm back online 🟢").catch(() => {});
    delete process.env.MAX_RESTARTED;
  }
}

// Graceful shutdown
let shutdownState: "idle" | "warned" | "shutting_down" = "idle";
async function shutdown(): Promise<void> {
  if (shutdownState === "shutting_down") {
    console.log("\n[max] Forced exit.");
    process.exit(1);
  }

  // Check for active workers before shutting down
  const workers = getWorkers();
  const running = Array.from(workers.values()).filter(w => w.status === "running");

  if (running.length > 0 && shutdownState === "idle") {
    const names = running.map(w => w.name).join(", ");
    console.log(`\n[max] ⚠ ${running.length} active worker(s) will be destroyed: ${names}`);
    console.log("[max] Press Ctrl+C again to shut down, or wait for workers to finish.");
    shutdownState = "warned";
    return;
  }

  shutdownState = "shutting_down";
  console.log("\n[max] Shutting down... (Ctrl+C again to force)");

  // Force exit after 3 seconds no matter what
  const forceTimer = setTimeout(() => {
    console.log("[max] Shutdown timed out — forcing exit.");
    process.exit(1);
  }, 3000);
  forceTimer.unref();

  if (config.telegramEnabled) {
    try { await stopBot(); } catch { /* best effort */ }
  }
  stopChiefOfStaffScheduler();
  stopGraphRefreshLoop();
  stopProposalRecoveryLoop();

  // Destroy all active worker sessions to free memory
  await Promise.allSettled(
    Array.from(workers.values()).map((w) => w.session.destroy())
  );
  workers.clear();

  try { await stopClient(); } catch { /* best effort */ }
  closeDb();
  console.log("[max] Goodbye.");
  process.exit(0);
}

/** Restart the daemon by spawning a new process and exiting. */
export async function restartDaemon(): Promise<void> {
  console.log("[max] Restarting...");

  const activeWorkers = getWorkers();
  const runningCount = Array.from(activeWorkers.values()).filter(w => w.status === "running").length;
  if (runningCount > 0) {
    console.log(`[max] ⚠ Destroying ${runningCount} active worker(s) for restart`);
  }

  if (config.telegramEnabled) {
    await sendProactiveMessage("Restarting — back in a sec ⏳").catch(() => {});
    try { await stopBot(); } catch { /* best effort */ }
  }
  stopChiefOfStaffScheduler();
  stopGraphRefreshLoop();
  stopProposalRecoveryLoop();

  // Destroy all active worker sessions to free memory
  await Promise.allSettled(
    Array.from(activeWorkers.values()).map((w) => w.session.destroy())
  );
  activeWorkers.clear();

  try { await stopClient(); } catch { /* best effort */ }
  closeDb();

  // Spawn a detached replacement process with the same args (include execArgv for tsx/loaders)
  const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    env: { ...process.env, MAX_RESTARTED: "1" },
    windowsHide: true,
  });
  child.unref();

  console.log("[max] New process spawned. Exiting old process.");
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// Prevent unhandled errors from crashing the daemon
process.on("unhandledRejection", (reason) => {
  console.error("[max] Unhandled rejection (kept alive):", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[max] Uncaught exception — shutting down:", err);
  process.exit(1);
});

main().catch((err) => {
  console.error("[max] Fatal error:", err);
  process.exit(1);
});
