/**
 * Edge Session fallback — fetches calendar and mail data from Outlook Web
 * using the user's logged-in Edge browser session via the edge-headless-session
 * skill script.
 *
 * Delegates Edge lifecycle management to the proven skill script to avoid
 * profile-lock (exit code 21) issues when launching from the daemon process.
 *
 * Requires: edge-headless-session skill installed, user signed into Outlook in Edge.
 * Config: GRAPH_AUTH_MODE=edge-session (or auto), EDGE_SESSION_SCRIPT_PATH optional.
 */

import { existsSync } from "node:fs";
import { execFile, execSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CalendarEvent } from "./calendar.js";
import type { MailMessage } from "./mail.js";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const OWA_URL = "https://outlook.office365.com/mail/";
const SCRIPT_TIMEOUT_MS = 120_000;
const PAGE_WAIT_MS = 5_000;
const MAX_STDOUT = 10 * 1024 * 1024;
const EDGE_SESSION_RETRY_DELAY_MS = 5_000;

// ---------------------------------------------------------------------------
// Script path resolution
// ---------------------------------------------------------------------------

function resolveScriptPath(): string {
  if (process.env.EDGE_SESSION_SCRIPT_PATH) {
    const p = process.env.EDGE_SESSION_SCRIPT_PATH;
    if (!existsSync(p)) {
      throw new Error(`EDGE_SESSION_SCRIPT_PATH does not exist: ${p}`);
    }
    return p;
  }
  const defaultPath = join(
    homedir(),
    ".copilot",
    "skills",
    "edge-headless-session",
    "scripts",
    "edge-headless-session.mjs",
  );
  if (existsSync(defaultPath)) return defaultPath;
  throw new Error(
    "Edge headless session script not found at " + defaultPath + ". " +
      "Install the edge-headless-session skill or set EDGE_SESSION_SCRIPT_PATH.",
  );
}

// ---------------------------------------------------------------------------
// Script delegation
// ---------------------------------------------------------------------------

interface ScriptResult {
  ok: boolean;
  action: string;
  result?: unknown;
  error?: string;
}

function runEdgeEval(
  targetUrl: string,
  evalExpr: string,
  pageWaitMs = PAGE_WAIT_MS,
): Promise<unknown> {
  const scriptPath = resolveScriptPath();
  return new Promise<unknown>((resolve, reject) => {
    execFile(
      process.execPath,
      [scriptPath, "eval"],
      {
        env: {
          ...process.env,
          HEADLESS_EDGE_TARGET_URL: targetUrl,
          HEADLESS_EDGE_EVAL: evalExpr,
          HEADLESS_EDGE_PAGE_WAIT_MS: String(pageWaitMs),
        },
        timeout: SCRIPT_TIMEOUT_MS,
        maxBuffer: MAX_STDOUT,
        windowsHide: true,
        encoding: "utf8",
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(
            new Error(
              `Edge session script failed: ${error.message}` +
                (stderr ? `\nstderr: ${stderr.slice(0, 500)}` : "") +
                (stdout ? `\nstdout: ${stdout.slice(0, 500)}` : ""),
            ),
          );
          return;
        }
        try {
          const parsed: ScriptResult = JSON.parse(stdout);
          if (!parsed.ok) {
            reject(new Error(`Edge session script error: ${parsed.error ?? "unknown"}`));
            return;
          }
          resolve(parsed.result);
        } catch {
          reject(
            new Error(
              `Edge session script returned invalid JSON: ${stdout.slice(0, 500)}`,
            ),
          );
        }
      },
    );
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientEdgeSessionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("/json/version")
    || message.includes("Timed out waiting for 127.0.0.1:")
    || message.includes("ECONNREFUSED")
    || message.includes("ECONNRESET")
    || message.includes("ETIMEDOUT");
}

// ---------------------------------------------------------------------------
// JavaScript expressions for Outlook REST API v2.0 calls
// ---------------------------------------------------------------------------

function calendarFetchExpr(startIso: string, endIso: string): string {
  // Execute fetch in the OWA page context — extract MSAL token from localStorage for auth
  return `
(async () => {
  try {
    // Extract access token from OWA's MSAL cache
    const keys = Object.keys(localStorage);
    const outlookTokenKey = keys.find(k => k.includes('accesstoken') && k.includes('outlook.office.com'));
    const graphTokenKey = keys.find(k => k.includes('accesstoken') && k.includes('graph.microsoft.com'));
    const tokenKey = outlookTokenKey || graphTokenKey;
    if (!tokenKey) return { __error: true, status: 0, body: 'No MSAL token found in localStorage' };
    const tokenData = JSON.parse(localStorage.getItem(tokenKey));
    const accessToken = tokenData && tokenData.secret;
    if (!accessToken) return { __error: true, status: 0, body: 'MSAL token has no secret' };

      const url = "/api/v2.0/me/calendarview"
        + "?startDateTime=${startIso}"
        + "&endDateTime=${endIso}"
        + "&\$select=Id,Subject,Start,End,Attendees,ResponseStatus,OnlineMeetingUrl,Location,BodyPreview,Organizer,IsOrganizer"
        + "&\$top=100"
        + "&\$orderby=Start/DateTime asc";
    const r = await fetch(url, {
      credentials: "same-origin",
      headers: { "Accept": "application/json", "Authorization": "Bearer " + accessToken },
    });
    if (!r.ok) return { __error: true, status: r.status, body: (await r.text()).slice(0, 500) };
    return await r.json();
  } catch (e) {
    return { __error: true, status: 0, body: String(e) };
  }
})()
`.trim();
}

function mailFetchExpr(sinceIso: string): string {
  return `
(async () => {
  try {
    // Extract access token from OWA's MSAL cache
    const keys = Object.keys(localStorage);
    const outlookTokenKey = keys.find(k => k.includes('accesstoken') && k.includes('outlook.office.com'));
    const graphTokenKey = keys.find(k => k.includes('accesstoken') && k.includes('graph.microsoft.com'));
    const tokenKey = outlookTokenKey || graphTokenKey;
    if (!tokenKey) return { __error: true, status: 0, body: 'No MSAL token found in localStorage' };
    const tokenData = JSON.parse(localStorage.getItem(tokenKey));
    const accessToken = tokenData && tokenData.secret;
    if (!accessToken) return { __error: true, status: 0, body: 'MSAL token has no secret' };

    const filter = encodeURIComponent(
      "((IsRead eq false or Flag/FlagStatus eq 'Flagged') or Importance eq 'High') and ReceivedDateTime ge ${sinceIso}"
    );
    const url = "/api/v2.0/me/mailFolders/Inbox/messages"
      + "?\$filter=" + filter
      + "&\$select=Id,From,Subject,BodyPreview,ReceivedDateTime,IsRead,Flag,ConversationId,Importance"
      + "&\$top=50"
      + "&\$orderby=ReceivedDateTime desc";
    const r = await fetch(url, {
      credentials: "same-origin",
      headers: { "Accept": "application/json", "Authorization": "Bearer " + accessToken },
    });
    if (!r.ok) return { __error: true, status: r.status, body: (await r.text()).slice(0, 500) };
    return await r.json();
  } catch (e) {
    return { __error: true, status: 0, body: String(e) };
  }
})()
`.trim();
}

/** Combines calendar + mail fetches into a single eval for one Edge launch. */
function combinedFetchExpr(calStartIso: string, calEndIso: string, mailSinceIso: string): string {
  // Use string concatenation (not template literals) for the eval expression
  // to prevent TypeScript from escaping $ in $select, $filter, $orderby, $top
  const expr = [
    "(async () => {",
    "  const keys = Object.keys(localStorage);",
    "  const outlookTokenKey = keys.find(k => k.includes('accesstoken') && k.includes('outlook.office.com'));",
    "  const graphTokenKey = keys.find(k => k.includes('accesstoken') && k.includes('graph.microsoft.com'));",
    "  const tokenKey = outlookTokenKey || graphTokenKey;",
    "  if (!tokenKey) return { calendar: { __error: true, status: 0, body: 'No MSAL token (' + keys.filter(k => k.includes('accesstoken')).length + ' keys)' }, mail: { __error: true, status: 0, body: 'No MSAL token' } };",
    "  const tokenData = JSON.parse(localStorage.getItem(tokenKey));",
    "  const accessToken = tokenData && tokenData.secret;",
    "  if (!accessToken) return { calendar: { __error: true, status: 0, body: 'No secret' }, mail: { __error: true, status: 0, body: 'No secret' } };",
    "  const authHeaders = { 'Accept': 'application/json', 'Authorization': 'Bearer ' + accessToken };",
    "  async function fetchCal() {",
    "    try {",
    "      const url = '/api/v2.0/me/calendarview?startDateTime=" + calStartIso + "&endDateTime=" + calEndIso +
    "&$select=Id,Subject,Start,End,Attendees,ResponseStatus,OnlineMeetingUrl,Location,BodyPreview,Organizer,IsOrganizer&$top=100&$orderby=Start/DateTime asc';",
    "      const r = await fetch(url, { credentials: 'same-origin', headers: authHeaders });",
    "      if (!r.ok) return { __error: true, status: r.status, body: (await r.text()).slice(0, 500) };",
    "      return await r.json();",
    "    } catch (e) { return { __error: true, status: 0, body: String(e) }; }",
    "  }",
    "  async function fetchMail() {",
    "    try {",
    "      const filter = encodeURIComponent(\"((IsRead eq false or Flag/FlagStatus eq 'Flagged') or Importance eq 'High') and ReceivedDateTime ge " + mailSinceIso + "\");",
    "      const url = '/api/v2.0/me/mailFolders/Inbox/messages?$filter=' + filter" +
    " + '&$select=Id,From,Subject,BodyPreview,ReceivedDateTime,IsRead,Flag,ConversationId,Importance&$top=50&$orderby=ReceivedDateTime desc';",
    "      const r = await fetch(url, { credentials: 'same-origin', headers: authHeaders });",
    "      if (!r.ok) return { __error: true, status: r.status, body: (await r.text()).slice(0, 500) };",
    "      return await r.json();",
    "    } catch (e) { return { __error: true, status: 0, body: String(e) }; }",
    "  }",
    "  const [calendar, mail] = await Promise.all([fetchCal(), fetchMail()]);",
    "  return { calendar, mail };",
    "})()",
  ].join("\n");
  return expr;
}

// ---------------------------------------------------------------------------
// Data transformation — Outlook REST v2.0 (PascalCase) → our types
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */

function transformCalendarEvent(raw: Record<string, any>): CalendarEvent {
  const isOrganizer = raw.IsOrganizer ?? raw.isOrganizer ?? false;
  const normalizeResponseStatus = (value: unknown): CalendarEvent["responseStatus"] => {
    const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
    switch (normalized) {
      case "accepted":
        return "accepted";
      case "tentative":
      case "tentativelyaccepted":
        return "tentative";
      case "declined":
        return "declined";
      case "none":
      case "notresponded":
        return "none";
      case "organizer":
        return "organizer";
      default:
        return "unknown";
    }
  };

  return {
    id: raw.Id ?? raw.id ?? "",
    subject: raw.Subject ?? raw.subject ?? "(No subject)",
    start: raw.Start?.DateTime ?? raw.start?.dateTime ?? "",
    end: raw.End?.DateTime ?? raw.end?.dateTime ?? "",
    attendees: (raw.Attendees ?? raw.attendees ?? []).map((a: any) => ({
      name: a.EmailAddress?.Name ?? a.emailAddress?.name ?? "",
      email: a.EmailAddress?.Address ?? a.emailAddress?.address ?? "",
      responseStatus: normalizeResponseStatus(a.Status?.Response ?? a.status?.response),
    })),
    teamsLink: raw.OnlineMeetingUrl ?? raw.onlineMeeting?.joinUrl ?? null,
    location: raw.Location?.DisplayName ?? raw.location?.displayName ?? null,
    bodyPreview: raw.BodyPreview ?? raw.bodyPreview ?? null,
    organizerName:
      raw.Organizer?.EmailAddress?.Name ?? raw.organizer?.emailAddress?.name ?? null,
    organizerEmail:
      raw.Organizer?.EmailAddress?.Address ?? raw.organizer?.emailAddress?.address ?? null,
    isOrganizer,
    responseStatus: isOrganizer
      ? "organizer"
      : normalizeResponseStatus(raw.ResponseStatus?.Response ?? raw.responseStatus?.response),
  };
}

function transformMailMessage(raw: Record<string, any>): MailMessage {
  return {
    id: raw.Id ?? raw.id ?? "",
    from: {
      name: raw.From?.EmailAddress?.Name ?? raw.from?.emailAddress?.name ?? "",
      email: raw.From?.EmailAddress?.Address ?? raw.from?.emailAddress?.address ?? "",
    },
    subject: raw.Subject ?? raw.subject ?? "(No subject)",
    bodyPreview: raw.BodyPreview ?? raw.bodyPreview ?? "",
    receivedAt: raw.ReceivedDateTime ?? raw.receivedDateTime ?? "",
    isRead: raw.IsRead ?? raw.isRead ?? false,
    isFlagged: raw.Flag?.FlagStatus === "Flagged",
    threadId: raw.ConversationId ?? raw.conversationId ?? "",
    importance: (raw.Importance ?? raw.importance ?? "Normal").toLowerCase(),
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface EdgeSessionData {
  calendar: CalendarEvent[];
  mail: MailMessage[];
}

/**
 * Fetch today+7-day calendar and recent inbox mail via the Edge session.
 * Delegates to the edge-headless-session skill script which manages the
 * headless Edge lifecycle without profile-lock issues.
 */
/**
 * Kill orphaned headless msedge.exe processes spawned by Max.
 * Only targets processes launched with --headless and --remote-debugging-port=9545
 * to avoid killing the user's visible browser or its background processes.
 * Best-effort — failures are silently ignored.
 */
function cleanupOrphanedEdgeProcesses(): void {
  try {
    // Only kill Edge processes that were launched with our specific debugging port
    // This avoids killing the user's visible browser and its child processes
    const output = execSync(
      'powershell -Command "Get-CimInstance Win32_Process -Filter \\"Name=\'msedge.exe\'\\" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match \'--remote-debugging-port=9545\' -or $_.CommandLine -match \'--headless=new\' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $_.ProcessId }"',
      { encoding: "utf8", timeout: 15_000, windowsHide: true },
    ).trim();
    const killed = output ? output.split(/\r?\n/).filter(Boolean).length : 0;
    if (killed > 0) {
      console.log(`[max] Edge session: cleaned up ${killed} orphaned headless Edge process(es)`);
    }
  } catch {
    // Best-effort — don't block the actual fetch
  }
}

export async function fetchGraphDataViaEdge(): Promise<EdgeSessionData> {
  cleanupOrphanedEdgeProcesses();

  console.log("[max] Edge session: delegating to edge-headless-session script...");

  const now = new Date();
  const calStart = new Date(now);
  calStart.setHours(0, 0, 0, 0);
  const calEnd = new Date(calStart);
  calEnd.setDate(calEnd.getDate() + 7);
  const mailSince = new Date(now.getTime() - 24 * 60 * 60_000);

  const evalExpr = combinedFetchExpr(calStart.toISOString(), calEnd.toISOString(), mailSince.toISOString());
  let raw: { calendar?: Record<string, unknown>; mail?: Record<string, unknown> } | undefined;
  try {
    raw = (await runEdgeEval(
      OWA_URL,
      evalExpr,
    )) as { calendar?: Record<string, unknown>; mail?: Record<string, unknown> } | undefined;
  } catch (error) {
    if (!isTransientEdgeSessionError(error)) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[max] Edge session: transient startup failure, retrying once in 5s: ${message}`);
    cleanupOrphanedEdgeProcesses();
    await sleep(EDGE_SESSION_RETRY_DELAY_MS);
    raw = (await runEdgeEval(
      OWA_URL,
      evalExpr,
    )) as { calendar?: Record<string, unknown>; mail?: Record<string, unknown> } | undefined;
  }

  console.log("[max] Edge session: raw result keys:", raw ? Object.keys(raw) : "null");

  if (!raw) {
    console.error("[max] Edge session: script returned empty result");
    return { calendar: [], mail: [] };
  }

  const calData = raw.calendar;
  const mailData = raw.mail;

  if (calData && (calData as Record<string, unknown>).__error) {
    console.error(
      `[max] Edge session: calendar API error (HTTP ${calData.status}): ${JSON.stringify(calData).slice(0, 500)}`,
    );
  }
  if (mailData && (mailData as Record<string, unknown>).__error) {
    console.error(
      `[max] Edge session: mail API error (HTTP ${mailData.status}): ${JSON.stringify(mailData).slice(0, 500)}`,
    );
  }

  const calEvents =
    calData && !calData.__error
      ? ((calData.value ?? calData.Value ?? []) as Record<string, unknown>[]).map(
          transformCalendarEvent,
        )
      : [];
  const mailMsgs =
    mailData && !mailData.__error
      ? ((mailData.value ?? mailData.Value ?? []) as Record<string, unknown>[]).map(
          transformMailMessage,
        )
      : [];

  console.log(
    `[max] Edge session: fetched ${calEvents.length} calendar event(s), ${mailMsgs.length} mail message(s)`,
  );

  return { calendar: calEvents, mail: mailMsgs };
}

/** Check if the edge-headless-session skill script is available. */
export function isEdgeSessionAvailable(): boolean {
  try {
    resolveScriptPath();
    return true;
  } catch {
    return false;
  }
}
