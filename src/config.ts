import { config as loadEnv } from "dotenv";
import { homedir } from "os";
import { join } from "path";
import { z } from "zod";
import { readFileSync, writeFileSync } from "fs";
import { ENV_PATH, MAX_HOME, ensureMaxHome } from "./paths.js";

// Load from ~/.max/.env, fall back to cwd .env for dev
loadEnv({ path: ENV_PATH });
loadEnv(); // also check cwd for backwards compat

const configSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
  AUTHORIZED_USER_ID: z.string().min(1).optional(),
  API_PORT: z.string().optional(),
  COPILOT_MODEL: z.string().optional(),
  WORKER_TIMEOUT: z.string().optional(),
  CHIEF_OF_STAFF_TODOIST_PROJECT: z.string().optional(),
  CHIEF_OF_STAFF_TODOIST_PROJECT_ID: z.string().optional(),
  CHIEF_OF_STAFF_TODOIST_SECTIONS: z.string().optional(),
  CHIEF_OF_STAFF_QMD_INDEX: z.string().optional(),
  CHIEF_OF_STAFF_QMD_COLLECTIONS: z.string().optional(),
  CHIEF_OF_STAFF_PRIMARY_LANGUAGE: z.string().optional(),
  CHIEF_OF_STAFF_SECONDARY_LANGUAGE: z.string().optional(),
  CHIEF_OF_STAFF_VAULT_HINT: z.string().optional(),
  CHIEF_OF_STAFF_INBOX_AUTO_FLAG: z.string().optional(),
  CHIEF_OF_STAFF_FOLLOWUP_AGENT_ROOT: z.string().optional(),
  CHIEF_OF_STAFF_TODOIST_AUTONOMOUS_SCOPES: z.string().optional(),
  CHIEF_OF_STAFF_TODOIST_PROPOSAL_REQUIRED_SCOPES: z.string().optional(),
  CHIEF_OF_STAFF_OBSIDIAN_APPROVED_COLLECTIONS: z.string().optional(),
  CHIEF_OF_STAFF_DOCUMENT_APPROVED_FOLDERS: z.string().optional(),
  CHIEF_OF_STAFF_DESTRUCTIVE_ACTION_SCOPES: z.string().optional(),
  CHIEF_OF_STAFF_ACTIVE_HOURS_START: z.string().optional(),
  CHIEF_OF_STAFF_ACTIVE_HOURS_END: z.string().optional(),
  CHIEF_OF_STAFF_GOALS_PATH: z.string().optional(),
  // Provider-agnostic task config
  CHIEF_OF_STAFF_TASK_PROVIDER: z.enum(["todo", "planner", "ado", "todoist"]).optional(),
  CHIEF_OF_STAFF_TASK_CONTAINER_ID: z.string().optional(),
  CHIEF_OF_STAFF_TASK_CONTAINER_NAME: z.string().optional(),
  CHIEF_OF_STAFF_TASK_LANES: z.string().optional(),
  CHIEF_OF_STAFF_TASK_AUTONOMOUS_SCOPES: z.string().optional(),
  CHIEF_OF_STAFF_TASK_PROPOSAL_REQUIRED_SCOPES: z.string().optional(),
  CHIEF_OF_STAFF_ADO_ORG: z.string().optional(),
  CHIEF_OF_STAFF_ADO_PROJECT: z.string().optional(),
  CHIEF_OF_STAFF_ADO_PAT: z.string().optional(),
  CHIEF_OF_STAFF_USER_NAME: z.string().optional(),
  CHIEF_OF_STAFF_PRIORITY_ACCOUNTS: z.string().optional(),
  GRAPH_CLIENT_ID: z.string().min(1).optional(),
  GRAPH_TENANT_ID: z.string().optional(),
  GRAPH_AUTH_MODE: z.enum(["pkce", "edge-session", "auto"]).optional(),
  EDGE_USER_DATA_DIR: z.string().optional(),
  TELEGRAM_QUIET_HOURS: z.string().optional(),
});

const raw = configSchema.parse(process.env);

function parseList(value: string | undefined, fallback: string[]): string[] {
  const parsed = value
    ?.split(/[,\n;]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  return parsed && parsed.length > 0 ? parsed : fallback;
}

function parseJsonArray(value: string | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function parseBooleanFlag(value: string | undefined, key: string, fallback = false): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  throw new Error(`${key} must be one of: true, false, 1, 0, yes, no, on, off. Got: "${value}"`);
}

function parseIntegerInRange(
  value: string | undefined,
  key: string,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined) {
    return fallback;
  }
  const parsed = Number(value.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${key} must be an integer between ${min} and ${max}, got: "${value}"`);
  }
  return parsed;
}

const parsedUserId = raw.AUTHORIZED_USER_ID
  ? parseInt(raw.AUTHORIZED_USER_ID, 10)
  : undefined;
const parsedPort = parseInt(raw.API_PORT || "7777", 10);

if (parsedUserId !== undefined && (Number.isNaN(parsedUserId) || parsedUserId <= 0)) {
  throw new Error(`AUTHORIZED_USER_ID must be a positive integer, got: "${raw.AUTHORIZED_USER_ID}"`);
}
if (Number.isNaN(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
  throw new Error(`API_PORT must be 1-65535, got: "${raw.API_PORT}"`);
}

function parseQuietHours(
  value: string | undefined,
): { start: string; end: string } {
  const DEFAULT = { start: "23:00", end: "07:00" };
  if (!value) return DEFAULT;
  const match = /^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/.exec(value.trim());
  if (!match) {
    throw new Error(
      `TELEGRAM_QUIET_HOURS must be in HH:MM-HH:MM format, got: "${value}"`,
    );
  }
  const [startHour, startMinute] = match[1].split(":").map((part) => Number(part));
  const [endHour, endMinute] = match[2].split(":").map((part) => Number(part));
  const isValidTime = (hours: number, minutes: number): boolean =>
    Number.isInteger(hours) && Number.isInteger(minutes) && hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
  if (!isValidTime(startHour, startMinute) || !isValidTime(endHour, endMinute)) {
    throw new Error(`TELEGRAM_QUIET_HOURS contains an invalid time, got: "${value}"`);
  }
  return { start: match[1] as string, end: match[2] as string };
}

const parsedQuietHours = parseQuietHours(raw.TELEGRAM_QUIET_HOURS);

const DEFAULT_WORKER_TIMEOUT_MS = 600_000; // 10 minutes
const parsedWorkerTimeout = raw.WORKER_TIMEOUT
  ? Number(raw.WORKER_TIMEOUT)
  : DEFAULT_WORKER_TIMEOUT_MS;
const parsedInboxAutoFlag = parseBooleanFlag(
  raw.CHIEF_OF_STAFF_INBOX_AUTO_FLAG,
  "CHIEF_OF_STAFF_INBOX_AUTO_FLAG",
  false,
);
const parsedActiveHoursStart = parseIntegerInRange(
  raw.CHIEF_OF_STAFF_ACTIVE_HOURS_START,
  "CHIEF_OF_STAFF_ACTIVE_HOURS_START",
  0,
  23,
  8,
);
const parsedActiveHoursEnd = parseIntegerInRange(
  raw.CHIEF_OF_STAFF_ACTIVE_HOURS_END,
  "CHIEF_OF_STAFF_ACTIVE_HOURS_END",
  1,
  24,
  18,
);

if (!Number.isInteger(parsedWorkerTimeout) || parsedWorkerTimeout <= 0) {
  throw new Error(`WORKER_TIMEOUT must be a positive integer (ms), got: "${raw.WORKER_TIMEOUT}"`);
}
if (parsedActiveHoursEnd <= parsedActiveHoursStart) {
  throw new Error(
    "CHIEF_OF_STAFF_ACTIVE_HOURS_END must be later than CHIEF_OF_STAFF_ACTIVE_HOURS_START.",
  );
}

export const DEFAULT_MODEL = "claude-sonnet-4.6";
const DEFAULT_TODOIST_SECTIONS = ["🔥 This Week", "📋 Backlog", "⏸️ Waiting"];
const DEFAULT_QMD_COLLECTIONS = ["inbox", "daily-notes", "projects", "areas", "reference", "people", "archive"];
const DEFAULT_TODOIST_AUTONOMOUS_SCOPES = ["hygiene", "task_creation", "task_update", "task_comment", "task_completion_managed"];
const DEFAULT_TODOIST_PROPOSAL_REQUIRED_SCOPES = ["task_completion_user", "task_deletion"];
const DEFAULT_OBSIDIAN_APPROVED_COLLECTIONS = ["inbox", "daily-notes", "projects", "areas", "people", "resources"];
const DEFAULT_DESTRUCTIVE_ACTION_SCOPES = ["delete", "archive", "move", "rename"];

export const chiefOfStaffProfile = {
  todoistUmbrellaProject: raw.CHIEF_OF_STAFF_TODOIST_PROJECT || "Microsoft",
  todoistUmbrellaProjectId: raw.CHIEF_OF_STAFF_TODOIST_PROJECT_ID || "6g4X2V2rJgHHXWQv",
  todoistSections: parseList(raw.CHIEF_OF_STAFF_TODOIST_SECTIONS, DEFAULT_TODOIST_SECTIONS),
  qmdIndex: raw.CHIEF_OF_STAFF_QMD_INDEX || "jc-microsoft",
  qmdCollections: parseList(raw.CHIEF_OF_STAFF_QMD_COLLECTIONS, DEFAULT_QMD_COLLECTIONS),
  primaryLanguage: raw.CHIEF_OF_STAFF_PRIMARY_LANGUAGE || "English",
  secondaryLanguage: raw.CHIEF_OF_STAFF_SECONDARY_LANGUAGE || "English",
  vaultHint: raw.CHIEF_OF_STAFF_VAULT_HINT || "G:\\My Drive\\2 Work\\Obsidian\\jc-microsoft",
  inboxAutoFlagEnabled: parsedInboxAutoFlag,
  followupAgentRoot: raw.CHIEF_OF_STAFF_FOLLOWUP_AGENT_ROOT || join(homedir(), "followup-agent"),
  goalsPath: raw.CHIEF_OF_STAFF_GOALS_PATH || join(MAX_HOME, "goals.yaml"),
  userName: raw.CHIEF_OF_STAFF_USER_NAME || "",
  priorityAccounts: parseJsonArray(raw.CHIEF_OF_STAFF_PRIORITY_ACCOUNTS, []),
  // Provider-agnostic task config with backward compatibility to Todoist
  taskProvider: (raw.CHIEF_OF_STAFF_TASK_PROVIDER || "todoist") as "todo" | "planner" | "ado" | "todoist",
  taskContainerId: raw.CHIEF_OF_STAFF_TASK_CONTAINER_ID || raw.CHIEF_OF_STAFF_TODOIST_PROJECT_ID || "6g4X2V2rJgHHXWQv",
  taskContainerName: raw.CHIEF_OF_STAFF_TASK_CONTAINER_NAME || raw.CHIEF_OF_STAFF_TODOIST_PROJECT || "Microsoft",
  taskLanes: parseList(
    raw.CHIEF_OF_STAFF_TASK_LANES || raw.CHIEF_OF_STAFF_TODOIST_SECTIONS,
    DEFAULT_TODOIST_SECTIONS,
  ),
  autonomy: {
    todoist: {
      autonomousScopes: parseList(raw.CHIEF_OF_STAFF_TODOIST_AUTONOMOUS_SCOPES, DEFAULT_TODOIST_AUTONOMOUS_SCOPES),
      proposalRequiredScopes: parseList(
        raw.CHIEF_OF_STAFF_TODOIST_PROPOSAL_REQUIRED_SCOPES,
        DEFAULT_TODOIST_PROPOSAL_REQUIRED_SCOPES,
      ),
    },
    obsidian: {
      readScope: "anywhere",
      writeScope: "approved_collections_only",
      approvedWriteCollections: parseList(
        raw.CHIEF_OF_STAFF_OBSIDIAN_APPROVED_COLLECTIONS,
        DEFAULT_OBSIDIAN_APPROVED_COLLECTIONS,
      ),
    },
    documents: {
      writeScope: "approved_folders_only",
      approvedWriteFolders: parseList(raw.CHIEF_OF_STAFF_DOCUMENT_APPROVED_FOLDERS, []),
    },
    destructiveActions: {
      approvalPolicy: "explicit_approval_only",
      scopes: parseList(raw.CHIEF_OF_STAFF_DESTRUCTIVE_ACTION_SCOPES, DEFAULT_DESTRUCTIVE_ACTION_SCOPES),
    },
  },
  schedule: {
    activeHoursStartHour: parsedActiveHoursStart,
    activeHoursEndHour: parsedActiveHoursEnd,
  },
} as const;

let _copilotModel = raw.COPILOT_MODEL || DEFAULT_MODEL;

export const config = {
  telegramBotToken: raw.TELEGRAM_BOT_TOKEN,
  authorizedUserId: parsedUserId,
  apiPort: parsedPort,
  workerTimeoutMs: parsedWorkerTimeout,
  telegramQuietHours: parsedQuietHours,
  get copilotModel(): string {
    return _copilotModel;
  },
  set copilotModel(model: string) {
    _copilotModel = model;
  },
  get telegramEnabled(): boolean {
    return !!this.telegramBotToken && this.authorizedUserId !== undefined;
  },
  get selfEditEnabled(): boolean {
    return process.env.MAX_SELF_EDIT === "1";
  },
};

/** Update or append an env var in ~/.max/.env */
function persistEnvVar(key: string, value: string): void {
  ensureMaxHome();
  try {
    const content = readFileSync(ENV_PATH, "utf-8");
    const lines = content.split("\n");
    let found = false;
    const updated = lines.map((line) => {
      if (line.startsWith(`${key}=`)) {
        found = true;
        return `${key}=${value}`;
      }
      return line;
    });
    if (!found) updated.push(`${key}=${value}`);
    writeFileSync(ENV_PATH, updated.join("\n"));
  } catch {
    // File doesn't exist — create it
    writeFileSync(ENV_PATH, `${key}=${value}\n`);
  }
}

/** Persist the current model choice to ~/.max/.env */
export function persistModel(model: string): void {
  persistEnvVar("COPILOT_MODEL", model);
}

const _graphAuthMode = (raw.GRAPH_AUTH_MODE || "auto") as "pkce" | "edge-session" | "auto";

export const graphConfig = {
  clientId: raw.GRAPH_CLIENT_ID,
  tenantId: raw.GRAPH_TENANT_ID || "common",
  authMode: _graphAuthMode,
  get isConfigured(): boolean {
    // edge-session mode doesn't need a client ID — it uses browser cookies
    return !!this.clientId || this.authMode === "edge-session";
  },
};
