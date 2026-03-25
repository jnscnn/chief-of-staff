import { config, graphConfig } from "../config.js";
import type { CalendarEvent } from "./calendar.js";
import type { MailMessage } from "./mail.js";
import { getAccessToken } from "./auth.js";

export { getAccessToken, isTokenExpired, generateCodeVerifier, generateCodeChallenge } from "./auth.js";
export type { StoredToken } from "./auth.js";

export { fetchTodaysEvents, fetchUpcomingMeetings, cacheCalendarEvents, getCachedCalendarEvents, parseCalendarEvent } from "./calendar.js";
export type { CalendarEvent, CalendarAttendee } from "./calendar.js";

export { fetchRecentMail, createDraft, cacheMailMessages, getCachedMailMessages, parseMailMessage } from "./mail.js";
export type { MailMessage, MailSender, DraftCreated } from "./mail.js";

export { runGraphChangeDetection, ensureGraphChangeTable, getUnnotifiedChanges, markChangesNotified } from "./change-detection.js";
export type { GraphChangeEvent, GraphChangeType } from "./change-detection.js";

export { fetchGraphDataViaEdge, isEdgeSessionAvailable } from "./edge-session.js";

export function initGraph(): void {
  if (!graphConfig.isConfigured) {
    console.warn(
      "[max] Graph API not configured — calendar and mail features are disabled. " +
      "Set GRAPH_CLIENT_ID (and optionally GRAPH_TENANT_ID) in ~/.max/.env, " +
      "or set GRAPH_AUTH_MODE=edge-session to use your Edge browser session.",
    );
    return;
  }
  const mode = graphConfig.authMode;
  if (mode === "edge-session") {
    console.log("[max] Graph API configured (mode: edge-session — uses Edge browser cookies)");
  } else if (mode === "auto" && graphConfig.clientId) {
    console.log(`[max] Graph API configured (tenant: ${graphConfig.tenantId}, mode: auto — PKCE with edge-session fallback)`);
  } else {
    console.log(`[max] Graph API configured (tenant: ${graphConfig.tenantId})`);
  }
}

let refreshTimer: ReturnType<typeof setInterval> | undefined;
const GRAPH_REFRESH_INTERVAL_MS = 20 * 60_000;
let graphAuthAlertSent = false;
let graphConsecutiveFailures = 0;

async function notifyGraphAuthFailure(err: unknown): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  graphConsecutiveFailures++;
  console.error(`[max] Graph auth refresh failed (consecutive: ${graphConsecutiveFailures}):`, message);

  // Don't alarm until 4+ consecutive failures — transient Edge profile locks are common
  // when the visible browser is active. Each attempt already retries once internally.
  if (graphConsecutiveFailures < 4 || graphAuthAlertSent || !config.telegramEnabled) {
    return;
  }
  graphAuthAlertSent = true;
  const { sendProactiveMessage } = await import("../telegram/bot.js");
  await sendProactiveMessage(
    `⚠️ Graph refresh has been failing for ~1 hour (${graphConsecutiveFailures} attempts). Edge session may need attention. Will keep retrying automatically.`,
    undefined,
    { budgetExempt: true },
  ).catch(() => {});
}

export async function runGraphRefresh(): Promise<import("./change-detection.js").GraphChangeEvent[]> {
  if (!graphConfig.isConfigured) return [];

  const useEdgeSession = graphConfig.authMode === "edge-session";
  let authOk = false;

  // --- Token-based auth (PKCE / refresh) ---
  if (!useEdgeSession) {
    try {
      await getAccessToken({ interactive: false });
      graphAuthAlertSent = false;
      graphConsecutiveFailures = 0;
      authOk = true;
    } catch (err) {
      if (graphConfig.authMode === "pkce") {
        // PKCE-only mode — no fallback
        await notifyGraphAuthFailure(err);
        return [];
      }
      // auto mode — fall through to edge-session fallback
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[max] Graph PKCE auth failed, trying edge-session fallback: ${msg}`);
    }
  }

  // --- Edge-session fallback (or primary if authMode=edge-session) ---
  if (!authOk) {
    try {
      const { fetchGraphDataViaEdge } = await import("./edge-session.js");
      const edgeData = await fetchGraphDataViaEdge();

      const { cacheCalendarEvents: cacheCal } = await import("./calendar.js");
      const { cacheMailMessages: cacheMail } = await import("./mail.js");
      const { runGraphChangeDetection: detectChanges } = await import("./change-detection.js");
      const { reconcileManagedTodoistTasks } = await import("../todoist/relevance.js");

      cacheCal(edgeData.calendar);
      cacheMail(edgeData.mail);
      reconcileManagedTodoistTasks({
        calendarEvents: edgeData.calendar,
        mailMessages: edgeData.mail,
      });

      graphAuthAlertSent = false;
      graphConsecutiveFailures = 0;

      const changes = detectChanges(edgeData.calendar, edgeData.mail);
      if (changes.length > 0) {
        console.log(`[max] Graph change detection (edge-session): ${changes.length} change(s)`);
      }
      return changes;
    } catch (edgeErr) {
      await notifyGraphAuthFailure(edgeErr);
      return [];
    }
  }

  // --- Standard Graph API fetch (token auth succeeded) ---
  const { fetchTodaysEvents: fetchCal, cacheCalendarEvents: cacheCal } = await import("./calendar.js");
  const { fetchRecentMail: fetchMail, cacheMailMessages: cacheMail } = await import("./mail.js");
  const { runGraphChangeDetection: detectChanges } = await import("./change-detection.js");
  const { reconcileManagedTodoistTasks } = await import("../todoist/relevance.js");

  const since = new Date(Date.now() - 7 * 24 * 60 * 60_000);

  let events: CalendarEvent[] = [];
  let messages: MailMessage[] = [];

  const [calResult, mailResult] = await Promise.allSettled([
    fetchCal().then((e) => { cacheCal(e); events = e; return e.length; }),
    fetchMail(since).then((m) => { cacheMail(m); messages = m; return m.length; }),
  ]);

  if (calResult.status === "rejected") {
    console.error("[max] Graph calendar refresh failed:", calResult.reason);
  }
  if (mailResult.status === "rejected") {
    console.error("[max] Graph mail refresh failed:", mailResult.reason);
  }

  reconcileManagedTodoistTasks({
    calendarEvents: events,
    mailMessages: messages,
  });

  // Detect changes compared to previous state
  const changes = detectChanges(events, messages);
  if (changes.length > 0) {
    console.log(`[max] Graph change detection: ${changes.length} change(s) detected`);
  }
  return changes;
}

export function startGraphRefreshLoop(): void {
  if (refreshTimer || !graphConfig.isConfigured) return;
  refreshTimer = setInterval(() => {
    runGraphRefresh().catch((err) => console.error("[max] Graph refresh loop error:", err));
  }, GRAPH_REFRESH_INTERVAL_MS);
  refreshTimer.unref?.();
}

export function stopGraphRefreshLoop(): void {
  if (!refreshTimer) return;
  clearInterval(refreshTimer);
  refreshTimer = undefined;
}
