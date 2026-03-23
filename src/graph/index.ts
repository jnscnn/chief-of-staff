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

export function initGraph(): void {
  if (!graphConfig.isConfigured) {
    console.warn(
      "[max] Graph API not configured — calendar and mail features are disabled. " +
      "Set GRAPH_CLIENT_ID (and optionally GRAPH_TENANT_ID) in ~/.max/.env to enable.",
    );
    return;
  }
  console.log(`[max] Graph API configured (tenant: ${graphConfig.tenantId})`);
}

let refreshTimer: ReturnType<typeof setInterval> | undefined;
const GRAPH_REFRESH_INTERVAL_MS = 20 * 60_000;
let graphAuthAlertSent = false;

async function notifyGraphAuthFailure(err: unknown): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  console.error("[max] Graph auth refresh failed:", message);
  if (graphAuthAlertSent || !config.telegramEnabled) {
    return;
  }
  graphAuthAlertSent = true;
  const { sendProactiveMessage } = await import("../telegram/bot.js");
  await sendProactiveMessage(
    `⚠️ Graph auth needs attention\nSilent refresh failed, so Graph workflows are paused until credentials recover.\n${message}`,
  ).catch(() => {});
}

export async function runGraphRefresh(): Promise<import("./change-detection.js").GraphChangeEvent[]> {
  if (!graphConfig.isConfigured) return [];

  try {
    await getAccessToken({ interactive: false });
    graphAuthAlertSent = false;
  } catch (err) {
    await notifyGraphAuthFailure(err);
    return [];
  }

  const { fetchTodaysEvents: fetchCal, cacheCalendarEvents: cacheCal } = await import("./calendar.js");
  const { fetchRecentMail: fetchMail, cacheMailMessages: cacheMail } = await import("./mail.js");
  const { runGraphChangeDetection: detectChanges } = await import("./change-detection.js");

  const since = new Date(Date.now() - 24 * 60 * 60_000);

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
