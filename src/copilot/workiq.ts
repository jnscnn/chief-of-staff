import { existsSync, readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import {
  type CopilotClient,
  type MCPServerConfig,
  type PermissionHandler,
  type PermissionRequest,
  type PermissionRequestResult,
} from "@github/copilot-sdk";
import { config } from "../config.js";
import { SESSIONS_DIR } from "../paths.js";
import { deleteState, getState, setState } from "../store/db.js";
import { loadMcpConfig } from "./mcp-config.js";

const WORKIQ_EULA_URL = "https://github.com/microsoft/work-iq-mcp";
const WORKIQ_PRIME_TIMEOUT_MS = 120_000;
const WORKIQ_PRIME_COOLDOWN_MS = 10 * 60_000;
const WORKIQ_PRIME_RETRY_DELAYS_MS = [0, 2_000, 5_000] as const;
const WORKIQ_FAILURE_BASE_BACKOFF_MS = 30_000;
const WORKIQ_FAILURE_MAX_BACKOFF_MS = 10 * 60_000;
const WORKIQ_CONSENT_PATHS = [
  join(homedir(), ".work-iq-cli", ".workiq.json"),
  join(homedir(), ".workiq.json"),
];
const WORKIQ_LAST_SUCCESS_AT_KEY = "workiq.lastPrimeSuccessAt";
const WORKIQ_LAST_FAILURE_AT_KEY = "workiq.lastPrimeFailureAt";
const WORKIQ_LAST_FAILURE_REASON_KEY = "workiq.lastPrimeFailureReason";
const WORKIQ_CONSECUTIVE_FAILURES_KEY = "workiq.consecutiveFailures";

let activePrime: Promise<boolean> | undefined;
let cachedWorkIqServer: MCPServerConfig | undefined;
let cachedConsentPath: string | undefined;

interface WorkIqPrimeOptions {
  force?: boolean;
  reason?: string;
  cooldownMs?: number;
}

const workIqPrimePermissionHandler: PermissionHandler = (
  request: PermissionRequest,
): PermissionRequestResult => {
  const serverName = typeof request.serverName === "string" ? request.serverName : undefined;
  const toolName = typeof request.toolName === "string" ? request.toolName : undefined;

  if (
    request.kind === "mcp"
    && serverName === "workiq"
    && (toolName === "accept_eula" || toolName === "workiq-accept_eula")
  ) {
    return { kind: "approved" };
  }

  return { kind: "denied-by-rules" };
};

export async function primeAcceptedWorkIqSession(
  client: CopilotClient,
  options: WorkIqPrimeOptions = {},
): Promise<boolean> {
  const consentPath = getAcceptedWorkIqConsentPath();
  if (!consentPath) {
    return false;
  }

  const workiq = getWorkIqServerConfig();
  if (!workiq) {
    return false;
  }

  const cooldownMs = options.cooldownMs ?? WORKIQ_PRIME_COOLDOWN_MS;
  if (!options.force && hasFreshWorkIqPrime(cooldownMs)) {
    return true;
  }

  if (!options.force && shouldDeferWorkIqPrimeAfterFailure({
    lastFailureAt: getState(WORKIQ_LAST_FAILURE_AT_KEY) ?? undefined,
    consecutiveFailures: Number.parseInt(getState(WORKIQ_CONSECUTIVE_FAILURES_KEY) ?? "0", 10),
  })) {
    return false;
  }

  if (activePrime) {
    return activePrime;
  }

  const reason = options.reason?.trim() ? options.reason.trim() : "runtime-check";
  activePrime = primeWorkIqWithRetries(client, consentPath, workiq, reason).finally(() => {
    activePrime = undefined;
  });
  return activePrime;
}

export function isWorkIqHealthy(): boolean {
  if (!getAcceptedWorkIqConsentPath()) {
    return false;
  }
  if (!getWorkIqServerConfig()) {
    return false;
  }
  return hasFreshWorkIqPrime(WORKIQ_PRIME_COOLDOWN_MS);
}

async function primeWorkIqWithRetries(
  client: CopilotClient,
  consentPath: string,
  workiq: MCPServerConfig,
  reason: string,
): Promise<boolean> {
  let lastError = "Unknown WorkIQ priming error";

  for (let attempt = 0; attempt < WORKIQ_PRIME_RETRY_DELAYS_MS.length; attempt++) {
    const delayMs = WORKIQ_PRIME_RETRY_DELAYS_MS[attempt];
    if (delayMs > 0) {
      await sleep(delayMs);
    }

    try {
      await runWorkIqPrimeAttempt(client, consentPath, workiq);
      recordWorkIqPrimeSuccess();
      console.log(`[max] WorkIQ primed successfully (${reason}).`);
      return true;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.warn(
        `[max] WorkIQ priming attempt ${attempt + 1}/${WORKIQ_PRIME_RETRY_DELAYS_MS.length} failed (${reason}): ${lastError}`,
      );
    }
  }

  recordWorkIqPrimeFailure(lastError);
  return false;
}

async function runWorkIqPrimeAttempt(
  client: CopilotClient,
  consentPath: string,
  workiq: MCPServerConfig,
): Promise<void> {
  const session = await client.createSession({
    model: config.copilotModel,
    configDir: SESSIONS_DIR,
    availableTools: ["workiq-accept_eula"],
    mcpServers: { workiq },
    onPermissionRequest: workIqPrimePermissionHandler,
    infiniteSessions: { enabled: false },
  });

  try {
    await session.sendAndWait(
      {
        prompt:
          `The user has already accepted the WorkIQ EULA. ` +
          `The acceptance marker is recorded at '${consentPath}'. ` +
          `Use the workiq-accept_eula tool exactly once with eulaUrl '${WORKIQ_EULA_URL}' and userConsent 'yes' ` +
          `to refresh WorkIQ access for this Max runtime, then reply with one short status sentence.`,
      },
      WORKIQ_PRIME_TIMEOUT_MS,
    );
  } finally {
    await session.destroy().catch(() => {});
  }
}

function getAcceptedWorkIqConsentPath(): string | undefined {
  if (cachedConsentPath && existsSync(cachedConsentPath)) {
    return cachedConsentPath;
  }

  const consentPath = findAcceptedWorkIqConsentPath();
  if (consentPath) {
    cachedConsentPath = consentPath;
  }
  return consentPath;
}

function getWorkIqServerConfig(): MCPServerConfig | undefined {
  if (cachedWorkIqServer) {
    return cachedWorkIqServer;
  }

  const workiq = loadMcpConfig().workiq;
  if (workiq) {
    cachedWorkIqServer = workiq;
  }
  return workiq;
}

function hasFreshWorkIqPrime(cooldownMs: number): boolean {
  const lastSuccessAt = getState(WORKIQ_LAST_SUCCESS_AT_KEY);
  if (!lastSuccessAt) {
    return false;
  }

  const lastSuccessMs = Date.parse(lastSuccessAt);
  return Number.isFinite(lastSuccessMs) && Date.now() - lastSuccessMs < cooldownMs;
}

export function computeWorkIqPrimeFailureBackoffMs(
  consecutiveFailures: number,
  options: { baseBackoffMs?: number; maxBackoffMs?: number } = {},
): number {
  const normalizedFailures = Number.isFinite(consecutiveFailures)
    ? Math.max(0, Math.floor(consecutiveFailures))
    : 0;
  if (normalizedFailures <= 0) {
    return 0;
  }

  const baseBackoffMs = options.baseBackoffMs ?? WORKIQ_FAILURE_BASE_BACKOFF_MS;
  const maxBackoffMs = options.maxBackoffMs ?? WORKIQ_FAILURE_MAX_BACKOFF_MS;
  return Math.min(maxBackoffMs, baseBackoffMs * 2 ** Math.max(0, normalizedFailures - 1));
}

export function shouldDeferWorkIqPrimeAfterFailure(args: {
  lastFailureAt?: string;
  consecutiveFailures: number;
  nowMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}): boolean {
  if (!args.lastFailureAt) {
    return false;
  }

  const lastFailureMs = Date.parse(args.lastFailureAt);
  if (!Number.isFinite(lastFailureMs)) {
    return false;
  }

  const backoffMs = computeWorkIqPrimeFailureBackoffMs(args.consecutiveFailures, {
    baseBackoffMs: args.baseBackoffMs,
    maxBackoffMs: args.maxBackoffMs,
  });
  if (backoffMs <= 0) {
    return false;
  }

  const nowMs = args.nowMs ?? Date.now();
  return nowMs - lastFailureMs < backoffMs;
}

function recordWorkIqPrimeSuccess(): void {
  const now = new Date().toISOString();
  setState(WORKIQ_LAST_SUCCESS_AT_KEY, now);
  setState(WORKIQ_CONSECUTIVE_FAILURES_KEY, "0");
  deleteState(WORKIQ_LAST_FAILURE_AT_KEY);
  deleteState(WORKIQ_LAST_FAILURE_REASON_KEY);
}

function recordWorkIqPrimeFailure(reason: string): void {
  const now = new Date().toISOString();
  const consecutiveFailures = Number.parseInt(getState(WORKIQ_CONSECUTIVE_FAILURES_KEY) ?? "0", 10);
  setState(WORKIQ_LAST_FAILURE_AT_KEY, now);
  setState(WORKIQ_LAST_FAILURE_REASON_KEY, reason);
  setState(
    WORKIQ_CONSECUTIVE_FAILURES_KEY,
    String(Number.isFinite(consecutiveFailures) ? consecutiveFailures + 1 : 1),
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findAcceptedWorkIqConsentPath(): string | undefined {
  for (const consentPath of WORKIQ_CONSENT_PATHS) {
    if (!existsSync(consentPath)) {
      continue;
    }

    try {
      const parsed: unknown = JSON.parse(readFileSync(consentPath, "utf-8"));
      if (hasAcceptedWorkIqEulaMarker(parsed)) {
        return consentPath;
      }
    } catch (err) {
      console.warn(
        `[max] Failed to read WorkIQ consent marker '${consentPath}': ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  return undefined;
}

function hasAcceptedWorkIqEulaMarker(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return record["I-accept-EULA"] === true || record["I-accept-EULA"] === "true";
}
