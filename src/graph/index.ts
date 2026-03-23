import { graphConfig } from "../config.js";

export { getAccessToken, isTokenExpired, generateCodeVerifier, generateCodeChallenge } from "./auth.js";
export type { StoredToken } from "./auth.js";

export { fetchTodaysEvents, fetchUpcomingMeetings, cacheCalendarEvents, getCachedCalendarEvents, parseCalendarEvent } from "./calendar.js";
export type { CalendarEvent, CalendarAttendee } from "./calendar.js";

export { fetchRecentMail, createDraft, cacheMailMessages, getCachedMailMessages, parseMailMessage } from "./mail.js";
export type { MailMessage, MailSender, DraftCreated } from "./mail.js";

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

export async function runGraphRefresh(): Promise<void> {
  if (!graphConfig.isConfigured) return;

  const { fetchTodaysEvents: fetchCal, cacheCalendarEvents: cacheCal } = await import("./calendar.js");
  const { fetchRecentMail: fetchMail, cacheMailMessages: cacheMail } = await import("./mail.js");

  const since = new Date(Date.now() - 24 * 60 * 60_000);

  const [calResult, mailResult] = await Promise.allSettled([
    fetchCal().then((events) => { cacheCal(events); return events.length; }),
    fetchMail(since).then((messages) => { cacheMail(messages); return messages.length; }),
  ]);

  if (calResult.status === "rejected") {
    console.error("[max] Graph calendar refresh failed:", calResult.reason);
  }
  if (mailResult.status === "rejected") {
    console.error("[max] Graph mail refresh failed:", mailResult.reason);
  }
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
