import { getClient, stopClient } from "./copilot/client.js";
import {
  initOrchestrator,
  setMessageLogger,
  setProactiveNotify,
  getWorkers,
  runScheduledWorkflow,
  selfCheckOrchestratorSession,
} from "./copilot/orchestrator.js";
import { startApiServer, broadcastToSSE } from "./api/server.js";
import { createBot, startBot, stopBot, sendProactiveMessage, sendProactiveMessageWithMeta } from "./telegram/bot.js";
import {
  initNotificationQueue,
  queueNotification,
  stopNotificationQueue,
} from "./telegram/notification-queue.js";
import {
  appendExecutionTrace,
  completeWorkflowRun,
  expirePendingAutomationProposals,
  getDb,
  getState,
  closeDb,
  updateWorkflowRun,
} from "./store/db.js";
import { config } from "./config.js";
import { spawn } from "child_process";
import { checkForUpdate } from "./update.js";
import { startChiefOfStaffScheduler, stopChiefOfStaffScheduler } from "./scheduler/index.js";
import { recoverStuckApprovedProposalExecutions } from "./automation/execution.js";
import { API_TOKEN_PATH } from "./paths.js";
import { initGraph, stopGraphRefreshLoop, runGraphRefresh } from "./graph/index.js";
import type { GraphChangeEvent } from "./graph/change-detection.js";
import { ensureGraphChangeTable } from "./graph/change-detection.js";
import { processGraphChanges } from "./graph/processing.js";
import { ensureDailySnapshotTable } from "./risk/daily-snapshot.js";
import { initObsidian } from "./obsidian/index.js";
import {
  ensureMeetingNudgeTable,
} from "./proactive/meeting-prep.js";
import { ensurePostMeetingTable } from "./proactive/post-meeting.js";
import {
  detectStaleContacts,
  formatStalenessAlert,
  formatCommitmentNudge,
  runHealthRefreshCycle,
  scanCommitmentDeadlines,
  syncHealthToVault,
} from "./relationships/index.js";
import { runOvernightCycle } from "./overnight/index.js";
import { sendDailyActionReview } from "./automation/daily-action-review.js";
import { recordPushEvent } from "./store/work-context.js";
import { scanAndPersistStaleWork } from "./store/stale-work.js";
import type { StaleWorkSummary } from "./store/stale-work.js";
import {
  getScheduledWorkflowRetryDelayMs,
  SCHEDULED_WORKFLOW_DEGRADED_FAILURE_THRESHOLD,
  SCHEDULED_WORKFLOW_FAILURE_WINDOW_MS,
  summarizeWorkflowRetryLines,
} from "./workflow-runs/retries.js";

const MAINTENANCE_INTERVAL_MS = 5 * 60_000;
const STUCK_PROPOSAL_THRESHOLD_MINUTES = 120;
const STALE_PENDING_PROPOSAL_EXPIRY_HOURS = 24 * 7;
const ZOMBIE_WORKER_THRESHOLD_MS = 30 * 60_000;

let maintenanceTimer: ReturnType<typeof setInterval> | undefined;
let lastOvernightMaintenanceAttemptDate: string | undefined;

type WorkflowHealingState = {
  consecutiveFailures: number;
  firstFailureAt: number;
  degraded: boolean;
  retryLines: string[];
};

const workflowHealingState = new Map<string, WorkflowHealingState>();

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
  /no daily summary to send/i,
  /nothing new to report/i,
  /context refresh complete/i,
  /graph refresh .*?(?:completed|complete|updated)/i,
  /relationship health refresh completed/i,
  /vault health check completed successfully/i,
  /0 new notes/i,
  /next meeting ends at/i,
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

async function notifyDegradedWorkflow(message: string): Promise<void> {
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Format the stale work summary as a coworker-tone Telegram nudge. Returns null if nothing is stale. */
function formatAgingReminder(data: StaleWorkSummary): string | null {
  const items: Array<{ score: number; line: string }> = [];

  for (const c of data.overdueCommitments) {
    const deadline = c.deadline ? ` (was due ${c.deadline})` : "";
    items.push({ score: c.priorityScore, line: `• ${c.priorityBand.toUpperCase()} P=${c.priorityScore} · Commitment: ${c.commitment}${deadline}` });
  }
  for (const t of data.staleTasks) {
    items.push({ score: t.priorityScore, line: `• ${t.priorityBand.toUpperCase()} P=${t.priorityScore} · Task idle ${t.ageDays}d: ${t.title}` });
  }
  for (const p of data.agingProposals) {
    items.push({ score: p.priorityScore, line: `• ${p.priorityBand.toUpperCase()} P=${p.priorityScore} · Proposal waiting ${p.ageDays}d: ${p.title}` });
  }

  if (items.length === 0) return null;

  const ordered = items.sort((left, right) => right.score - left.score);
  const count = ordered.length;
  const noun = count === 1 ? "item is" : "items are";
  const header = `Hey, ${count} ${noun} getting old — want me to follow up or close them?`;
  return `${header}\n\n${ordered.map((item) => item.line).join("\n")}`;
}

function startMaintenanceLoop(): void {
  if (maintenanceTimer) {
    return;
  }

  maintenanceTimer = setInterval(() => {
    runDaemonMaintenance("Periodic daemon maintenance")
      .catch((err) => {
        console.error("[max] Daemon maintenance failed:", err);
      });
  }, MAINTENANCE_INTERVAL_MS);
  maintenanceTimer.unref?.();
}

function stopMaintenanceLoop(): void {
  if (!maintenanceTimer) {
    return;
  }
  clearInterval(maintenanceTimer);
  maintenanceTimer = undefined;
}

function getWorkflowHealingState(slug: string, now = Date.now()): WorkflowHealingState {
  const existing = workflowHealingState.get(slug);
  if (!existing || (!existing.degraded && now - existing.firstFailureAt > SCHEDULED_WORKFLOW_FAILURE_WINDOW_MS)) {
    const nextState: WorkflowHealingState = {
      consecutiveFailures: 0,
      firstFailureAt: now,
      degraded: false,
      retryLines: [],
    };
    workflowHealingState.set(slug, nextState);
    return nextState;
  }
  return existing;
}

function recordWorkflowRetry(runId: number | undefined, line: string): void {
  if (!runId) {
    return;
  }
  appendExecutionTrace({
    workflowRunId: runId,
    eventKind: "retry_scheduled",
    message: line,
  });
  updateWorkflowRun(runId, {
    resultSummary: summarizeWorkflowRetryLines([line]),
    errorMessage: line,
  });
}

async function runScheduledWorkflowWithHealing(workflow: {
  slug: string;
  prompt: string;
  runId?: number;
}): Promise<void> {
  let retryAttempt = 0;
  const runId = workflow.runId;

  while (true) {
    if (retryAttempt > 0 && runId) {
      appendExecutionTrace({
        workflowRunId: runId,
        eventKind: "retry_started",
        message: `Retry attempt ${retryAttempt + 1} started for workflow '${workflow.slug}'.`,
      });
      updateWorkflowRun(runId, {
        errorMessage: null,
      });
    }

    try {
      if (workflow.slug === "graph-refresh") {
        const changes = await runGraphRefresh();
        await processGraphChanges(changes);
        if (runId) {
          completeWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            resultSummary: `Graph refresh completed with ${changes.length} change(s).`,
          });
        }
      } else if (workflow.slug === "health-refresh") {
        const scored = runHealthRefreshCycle();
        if (runId) {
          completeWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            resultSummary: `Relationship health refresh completed for ${scored} contact(s).`,
          });
        }
      } else if (workflow.slug === "people-notes-sync") {
        const updated = await syncHealthToVault();
        if (runId) {
          completeWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            resultSummary: `People note health sync updated ${updated} note(s).`,
          });
        }
      } else if (workflow.slug === "vault-health-check") {
        const { toolRunVaultHealthCheck } = await import("./obsidian/index.js");
        await toolRunVaultHealthCheck();
        if (runId) {
          completeWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            resultSummary: "Vault health check completed successfully.",
          });
        }
      } else if (workflow.slug === "daily-meeting-prep") {
        const { prepareDailyMeetingSections } = await import("./obsidian/index.js");
        const vaultPath = process.env.OBSIDIAN_VAULT_PATH ?? "";
        const result = await prepareDailyMeetingSections(vaultPath);
        if (runId) {
          completeWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            resultSummary: `Daily meeting prep completed: ${result.meetingCount} meeting(s) prepared.`,
          });
        }
      } else if (workflow.slug === "daily-note-enrichment") {
        const { enrichDailyNote } = await import("./obsidian/index.js");
        const vaultPath = process.env.OBSIDIAN_VAULT_PATH ?? "";
        const result = await enrichDailyNote(vaultPath);
        if (runId) {
          completeWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            resultSummary: result.sectionsUpdated.length > 0
              ? `Daily note enrichment updated: ${result.sectionsUpdated.join(", ")}.`
              : "Daily note enrichment found existing user content and made no changes.",
          });
        }
      } else if (workflow.slug === "overnight-consolidation") {
        const result = await runOvernightCycle();
        console.log(`[max] Overnight cycle ${result.status}: ${result.summary}`);
        if (runId) {
          completeWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            resultSummary: result.summary,
          });
        }
      } else if (workflow.slug === "daily-action-review") {
        const result = await sendDailyActionReview((text) => sendProactiveMessageWithMeta(text));
        if (runId) {
          completeWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            resultSummary: result.summary,
          });
        }
      } else if (workflow.slug === "context-refresh") {
        // Native pre-step: scan stale tasks and persist to max_state
        const staleResult = scanAndPersistStaleWork();
        console.log(`[max] Stale work scan: ${staleResult.summary}`);
        // Then run the LLM workflow for contact/workstream refresh
        await runScheduledWorkflow(workflow.slug, workflow.prompt, {
          runId,
          finalizeFailure: false,
        });
      } else if (workflow.slug === "aging-reminders") {
        // Native workflow: Wed/Fri afternoon nudge for stale work (C5)
        const day = new Date().getDay(); // 0=Sun … 3=Wed 5=Fri
        if (day !== 3 && day !== 5) {
          console.log(`[max] Aging reminders skipped — today is not Wednesday or Friday.`);
          if (runId) {
            completeWorkflowRun(runId, {
              completedAt: new Date().toISOString(),
              resultSummary: "Skipped — not a Wednesday or Friday.",
            });
          }
        } else {
          const raw = getState("stale_work_summary");
          let message: string | null = null;
          if (raw) {
            try {
              const data = JSON.parse(raw) as StaleWorkSummary;
              message = formatAgingReminder(data);
            } catch {
              console.warn("[max] Failed to parse stale_work_summary state.");
            }
          }
          if (message) {
            console.log(`[max] Sending aging reminder via Telegram.`);
            await sendProactiveMessage(message).catch(() => {});
          } else {
            console.log(`[max] No aging items — skipping Telegram nudge.`);
          }
          if (runId) {
            completeWorkflowRun(runId, {
              completedAt: new Date().toISOString(),
              resultSummary: message ? "Sent aging work reminder via Telegram." : "Nothing stale — skipped silently.",
            });
          }
        }
      } else if (workflow.slug === "weekly-review") {
        const reviewText = await runScheduledWorkflow(workflow.slug, workflow.prompt, {
          runId,
          finalizeFailure: false,
          suppressSuccessPersistence: true,
          suppressNotification: true,
        });
        const { writeWeeklyReviewToCurrentDailyNote } = await import("./obsidian/index.js");
        const noteResult = await writeWeeklyReviewToCurrentDailyNote(reviewText);
        if (noteResult.status !== "written") {
          const errorMessage = "error" in noteResult
            ? noteResult.error
            : `Weekly review daily-note write returned '${noteResult.status}'.`;
          throw new Error(errorMessage);
        }
        await sendProactiveMessage(reviewText);
        if (runId) {
          completeWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            resultSummary: `Weekly review sent via Telegram and written to ${noteResult.path}.`,
          });
        }
      } else {
        await runScheduledWorkflow(workflow.slug, workflow.prompt, {
          runId,
          finalizeFailure: false,
        });
      }

      const state = workflowHealingState.get(workflow.slug);
      if (state?.degraded && runId) {
        appendExecutionTrace({
          workflowRunId: runId,
          eventKind: "recovered",
          message: `Workflow '${workflow.slug}' recovered after ${state.consecutiveFailures} consecutive failure(s).`,
        });
      }
      workflowHealingState.delete(workflow.slug);
      if (runId) {
        updateWorkflowRun(runId, {
          errorMessage: null,
        });
      }
      return;
    } catch (err) {
      retryAttempt += 1;
      const now = Date.now();
      const state = getWorkflowHealingState(workflow.slug, now);
      if (state.consecutiveFailures === 0) {
        state.firstFailureAt = now;
      }
      state.consecutiveFailures += 1;

      const delayMs = getScheduledWorkflowRetryDelayMs(state.consecutiveFailures);
      const reason = err instanceof Error ? err.message : String(err);
      const line =
        `Attempt ${state.consecutiveFailures} failed. ${reason} ` +
        `Retrying in ${Math.round(delayMs / 1000)}s.`;
      state.retryLines = [...state.retryLines.slice(-9), line];
      recordWorkflowRetry(runId, summarizeWorkflowRetryLines(state.retryLines) ?? line);

      if (!state.degraded && state.consecutiveFailures >= SCHEDULED_WORKFLOW_DEGRADED_FAILURE_THRESHOLD) {
        state.degraded = true;
        const degradedMessage =
          `⚠️ Workflow degraded: ${workflow.slug} has failed ${state.consecutiveFailures} consecutive times. ` +
          "Max is continuing retries with exponential backoff until it recovers.";
        if (runId) {
          appendExecutionTrace({
            workflowRunId: runId,
            eventKind: "degraded",
            message: degradedMessage,
          });
        }
        await notifyDegradedWorkflow(degradedMessage);
      }

      await sleep(delayMs);
    }
  }
}

async function expireStalePendingProposals(): Promise<number> {
  const expired = expirePendingAutomationProposals({
    olderThanHours: STALE_PENDING_PROPOSAL_EXPIRY_HOURS,
  });
  if (expired.length > 0) {
    console.warn(`[max] Periodic cleanup expired ${expired.length} stale automation proposal(s).`);
  }
  return expired.length;
}

async function reapZombieWorkers(): Promise<number> {
  const workers = getWorkers();
  const runningWorkers = Array.from(workers.values());
  const now = Date.now();
  let reaped = 0;

  await Promise.allSettled(
    runningWorkers.map(async (worker) => {
      if (worker.status !== "running" || !worker.startedAt) {
        return;
      }
      const elapsedMs = now - worker.startedAt;
      if (elapsedMs < ZOMBIE_WORKER_THRESHOLD_MS) {
        return;
      }

      const elapsedMinutes = Math.round(elapsedMs / 60_000);
      const message =
        `Worker '${worker.name}' exceeded the ${Math.round(ZOMBIE_WORKER_THRESHOLD_MS / 60_000)} minute limit ` +
        `and was reaped after ${elapsedMinutes} minutes.`;

      if (worker.workflowRunId) {
        appendExecutionTrace({
          workflowRunId: worker.workflowRunId,
          eventKind: "worker_reaped",
          message,
        });
      }

      try {
        await worker.session.destroy();
      } catch {
        // Best effort cleanup.
      }

      workers.delete(worker.name);
      getDb().prepare(`DELETE FROM worker_sessions WHERE name = ?`).run(worker.name);
      console.warn(`[max] ${message}`);
      reaped += 1;
    }),
  );

  return reaped;
}

async function runDaemonMaintenance(reason: string): Promise<void> {
  await recoverStuckProposals(reason);
  await expireStalePendingProposals();
  await reapZombieWorkers();
  await maybeRunOvernightCycleFromMaintenance();
  if (config.telegramEnabled) {
    for (const nudge of scanCommitmentDeadlines()) {
      const { text, replyMarkup } = formatCommitmentNudge(nudge);
      queueNotification({ text, priority: "normal", replyMarkup, category: "Commitment nudge", dedupKey: `commitment:${nudge.commitmentId}` });
      recordPushEvent({
        rule_slug: "commitment_nudge",
        entity_id: `commitment:${nudge.commitmentId}`,
        pushed_at: new Date().toISOString(),
        channel: "telegram_commitment_alert",
        suppressed: 0,
      });
    }
    for (const alert of detectStaleContacts()) {
      const { text, replyMarkup } = formatStalenessAlert(alert);
      queueNotification({ text, priority: "normal", replyMarkup, category: "Relationship alert", dedupKey: `stale:${alert.contactId}` });
      recordPushEvent({
        rule_slug: "staleness_alert",
        entity_id: `contact:${alert.contactId}`,
        pushed_at: new Date().toISOString(),
        channel: "telegram_stale_alert",
        suppressed: 0,
      });
    }
  }
  const orchestratorHealth = await selfCheckOrchestratorSession();
  if (orchestratorHealth.restarted) {
    console.warn(`[max] ${orchestratorHealth.message}`);
  }
}

async function maybeRunOvernightCycleFromMaintenance(now = new Date()): Promise<void> {
  if (now.getHours() !== 2) {
    return;
  }

  const todayKey = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
  if (lastOvernightMaintenanceAttemptDate === todayKey) {
    return;
  }

  lastOvernightMaintenanceAttemptDate = todayKey;
  const result = await runOvernightCycle();
  console.log(`[max] Overnight maintenance run ${result.status}: ${result.summary}`);
}

// processGraphChanges is imported from ./graph/processing.js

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
      if (config.telegramEnabled && !isNoDeltaMessage(text)) {
        queueNotification({ text, priority: "normal", category: "Max" });
      }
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
    initNotificationQueue(
      (text, replyMarkup) => sendProactiveMessage(text, replyMarkup),
      config.telegramQuietHours,
    );
    await startBot();
  } else if (!config.telegramBotToken && config.authorizedUserId === undefined) {
    console.log("[max] Telegram not configured — skipping bot. Run 'max setup' to configure.");
  } else if (!config.telegramBotToken) {
    console.log("[max] Telegram bot token missing — skipping bot. Run 'max setup' and enter your bot token.");
  } else {
    console.log("[max] Telegram user ID missing — skipping bot. Run 'max setup' and enter your Telegram user ID (get it from @userinfobot).");
  }

  startChiefOfStaffScheduler(async (workflow) => {
    await runScheduledWorkflowWithHealing(workflow);
  });
  console.log("[max] Chief-of-staff scheduler ready");

  await runDaemonMaintenance("Startup daemon maintenance");
  startMaintenanceLoop();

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
    stopNotificationQueue();
  }
  stopChiefOfStaffScheduler();
  stopGraphRefreshLoop();
  stopMaintenanceLoop();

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
  stopMaintenanceLoop();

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
