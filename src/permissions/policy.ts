import type { PermissionHandler, PermissionRequest, PermissionRequestResult } from "@github/copilot-sdk";
import {
  PERMISSION_KINDS,
  PERMISSION_RULE_MODES,
  deletePermissionRule,
  deleteState,
  getEntityCatalogRecordBySource,
  getDb,
  getState,
  listPermissionEvents,
  listPermissionRules,
  logPermissionEvent,
  type PermissionKind,
  type PermissionRuleMode,
  setState,
  upsertPermissionRule,
} from "../store/db.js";
import { chiefOfStaffProfile } from "../config.js";
import { extname, join, resolve } from "path";
import { parseStoredTodoistTaskMetadata } from "../todoist/dedup-linking.js";

const DEFAULT_RULES: Record<PermissionKind, PermissionRuleMode> = {
  shell: "heuristic",
  write: "deny",
  mcp: "heuristic",
  read: "allow",
  url: "deny",
  "custom-tool": "allow",
};

const SAFE_SHELL_KEYWORDS = [
  "cat",
  "get-content",
  "get-childitem",
  "find",
  "grep",
  "head",
  "ls",
  "pwd",
  "read",
  "rg",
  "search",
  "select-string",
  "status",
  "tail",
  "type",
  "where",
  "which",
];

const FOLLOWUP_RUNNER_PACKAGE_SCRIPTS = [
  "email-review:folder-exhaustive",
  "email-review:inspect-folders",
  "email-review:probe-api",
  "email-review:test-service-call",
] as const;

const SAFE_MCP_KEYWORDS = [
  "fetch",
  "find",
  "get",
  "info",
  "inspect",
  "list",
  "preview",
  "query",
  "read",
  "search",
  "show",
  "status",
  "summary",
];

const MUTATING_KEYWORDS = [
  "add",
  "append",
  "archive",
  "chmod",
  "clear-content",
  "clear-item",
  "complete",
  "copy",
  "copy-item",
  "create",
  "curl",
  "delete",
  "deploy",
  "edit",
  "insert",
  "install",
  "invoke-restmethod",
  "invoke-webrequest",
  "mkdir",
  "move-item",
  "mv",
  "new-item",
  "out-file",
  "move",
  "publish",
  "push",
  "remove",
  "remove-item",
  "rename",
  "replace",
  "restart-service",
  "rm",
  "rmdir",
  "rsync",
  "scp",
  "send",
  "set",
  "set-content",
  "start-process",
  "stop-process",
  "stop-service",
  "tee",
  "touch",
  "unlink",
  "update",
  "upload",
  "wget",
  "write",
  "-delete",
];

const DOCUMENT_LIKE_EXTENSIONS = new Set([
  ".csv",
  ".doc",
  ".docx",
  ".md",
  ".markdown",
  ".ppt",
  ".pptx",
  ".rtf",
  ".txt",
  ".xls",
  ".xlsx",
]);

const TODOIST_AUTONOMOUS_HYGIENE_TOOLS = new Set([
  "todoist-add-tasks",
  "todoist-add-comments",
  "todoist-reschedule-tasks",
  "todoist-update-tasks",
]);

const TODOIST_UPDATE_TASK_ALLOWED_KEYS = new Set([
  "id",
  "deadlineDate",
  "dueString",
  "duration",
  "labels",
  "priority",
]);

const TODOIST_DESTRUCTIVE_TOOL_PATTERNS = [
  "archive",
  "complete",
  "delete",
  "move",
  "rename",
  "uncomplete",
] as const;

export interface EffectivePermissionRule {
  kind: PermissionKind;
  mode: PermissionRuleMode;
  source: "default" | "override";
  note?: string;
  temporary?: boolean;
  expiresAt?: string;
}

interface WritePermissionRequestLike {
  [key: string]: unknown;
  kind: "write";
  intention: string;
  fileName: string;
  diff: string;
  newFileContents?: string;
}

interface MCPPermissionRequestLike {
  [key: string]: unknown;
  kind: "mcp";
  serverName: string;
  toolName: string;
  toolTitle: string;
  args: unknown;
  readOnly: boolean;
}

interface TemporaryPermissionGrantState {
  previousMode: PermissionRuleMode | null;
  previousNote: string | null;
  expiresAt: string;
}

const TEMP_PERMISSION_STATE_PREFIX = "temporary_permission_rule:";
const MAX_TEMP_PERMISSION_TTL_MS = 60 * 60 * 1000;

function getTemporaryPermissionStateKey(kind: PermissionKind): string {
  return `${TEMP_PERMISSION_STATE_PREFIX}${kind}`;
}

function parseTemporaryPermissionGrantState(value: string | undefined): TemporaryPermissionGrantState | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<TemporaryPermissionGrantState>;
    const previousMode = parsed.previousMode;
    if (previousMode !== null && previousMode !== undefined && !PERMISSION_RULE_MODES.includes(previousMode)) {
      return undefined;
    }
    if (typeof parsed.expiresAt !== "string" || Number.isNaN(Date.parse(parsed.expiresAt))) {
      return undefined;
    }
    return {
      previousMode: previousMode ?? null,
      previousNote: typeof parsed.previousNote === "string" ? parsed.previousNote : null,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return undefined;
  }
}

function readTemporaryPermissionGrant(kind: PermissionKind): TemporaryPermissionGrantState | undefined {
  const key = getTemporaryPermissionStateKey(kind);
  const rawState = getState(key);
  const parsed = parseTemporaryPermissionGrantState(rawState);
  if (!parsed && rawState !== undefined) {
    deletePermissionRule(kind);
    deleteState(key);
  }
  return parsed;
}

function restorePermissionRuleFromGrant(kind: PermissionKind, grant: TemporaryPermissionGrantState): void {
  if (grant.previousMode) {
    upsertPermissionRule(kind, grant.previousMode, grant.previousNote ?? undefined);
  } else {
    deletePermissionRule(kind);
  }
  deleteState(getTemporaryPermissionStateKey(kind));
}

function syncTemporaryPermissionGrant(kind: PermissionKind): TemporaryPermissionGrantState | undefined {
  const grant = readTemporaryPermissionGrant(kind);
  if (!grant) {
    const override = listPermissionRules().find((rule) => rule.kind === kind);
    if (kind === "write" && override && override.mode !== "deny") {
      deletePermissionRule(kind);
    }
    return undefined;
  }
  if (Date.parse(grant.expiresAt) <= Date.now()) {
    restorePermissionRuleFromGrant(kind, grant);
    return undefined;
  }
  return grant;
}

function collectStrings(value: unknown, sink: string[]): void {
  if (typeof value === "string") {
    sink.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, sink);
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, sink);
  }
}

function extractRequestText(request: PermissionRequest): string {
  const parts: string[] = [];
  collectStrings(request, parts);
  return parts.join(" ");
}

function extractHeuristicText(request: PermissionRequest): string {
  const parts: string[] = [];
  if (request && typeof request === "object") {
    for (const [key, value] of Object.entries(request)) {
      if (key === "kind") continue;
      collectStrings(value, parts);
    }
    return parts.join(" ");
  }
  return extractRequestText(request);
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9._+-]+/)
    .filter(Boolean);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isWritePermissionRequestLike(request: PermissionRequest): request is WritePermissionRequestLike {
  return request.kind === "write"
    && "fileName" in request
    && typeof request.fileName === "string";
}

function isMCPPermissionRequestLike(request: PermissionRequest): request is MCPPermissionRequestLike {
  return request.kind === "mcp"
    && "serverName" in request
    && "toolName" in request
    && typeof request.serverName === "string"
    && typeof request.toolName === "string";
}

function normalizeFsPath(value: string): string {
  const resolved = resolve(value).replace(/[\\/]+/g, "/");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isWithinPath(targetPath: string, rootPath: string): boolean {
  const target = normalizeFsPath(targetPath);
  const root = normalizeFsPath(rootPath);
  return target === root || target.startsWith(`${root}/`);
}

function isDocumentLikePath(fileName: string): boolean {
  return DOCUMENT_LIKE_EXTENSIONS.has(extname(fileName).toLowerCase());
}

function denyForAutonomy(mode: PermissionRuleMode, reason: string): PermissionRequestResult {
  return {
    kind: "denied-by-rules",
    rules: [{ source: "bounded-autonomy-profile", mode, reason }] as unknown[],
  };
}

function enforceWriteAutonomy(
  request: WritePermissionRequestLike,
  mode: PermissionRuleMode,
  hasTemporaryWriteGrant: boolean,
): PermissionRequestResult | undefined {
  const fileName = request.fileName;
  const vaultRoot = chiefOfStaffProfile.vaultHint;
  if (isWithinPath(fileName, vaultRoot)) {
    const approvedRoots = chiefOfStaffProfile.autonomy.obsidian.approvedWriteCollections
      .map((collection) => join(vaultRoot, collection));
    if (!approvedRoots.some((root) => isWithinPath(fileName, root))) {
      return denyForAutonomy(
        mode,
        `Obsidian writes are limited to approved collections (${chiefOfStaffProfile.autonomy.obsidian.approvedWriteCollections.join(", ")}); stage a proposal first for ${fileName}.`,
      );
    }
    return undefined;
  }

  const approvedDocumentRoots = chiefOfStaffProfile.autonomy.documents.approvedWriteFolders;
  if (!isDocumentLikePath(fileName) && approvedDocumentRoots.length === 0) {
    return undefined;
  }

  if (approvedDocumentRoots.some((root) => isWithinPath(fileName, root))) {
    return undefined;
  }

  if (isDocumentLikePath(fileName) && approvedDocumentRoots.length === 0) {
    return denyForAutonomy(
      mode,
      `No approved document folders are configured, so direct document writes stay proposal-first; stage a proposal first for ${fileName}.`,
    );
  }

  if (isDocumentLikePath(fileName) && hasTemporaryWriteGrant) {
    return denyForAutonomy(
      mode,
      `Document writes are limited to approved folders (${approvedDocumentRoots.join(", ")}); stage a proposal first for ${fileName}.`,
    );
  }

  if (approvedDocumentRoots.length > 0 && isDocumentLikePath(fileName)) {
    return denyForAutonomy(
      mode,
      `Document writes are limited to approved folders (${approvedDocumentRoots.join(", ")}); stage a proposal first for ${fileName}.`,
    );
  }

  return undefined;
}

function isTodoistAutonomousUpdate(args: unknown): boolean {
  if (!isPlainObject(args) || !Array.isArray(args.tasks) || args.tasks.length === 0) return false;
  return args.tasks.every((task) => {
    if (!isPlainObject(task) || typeof task.id !== "string" || task.id.trim().length === 0) {
      return false;
    }
    return Object.keys(task).every((key) => TODOIST_UPDATE_TASK_ALLOWED_KEYS.has(key));
  });
}

function isTodoistAutonomousReschedule(args: unknown): boolean {
  if (!isPlainObject(args) || !Array.isArray(args.tasks) || args.tasks.length === 0) return false;
  return args.tasks.every((task) => {
    if (!isPlainObject(task)) return false;
    const keys = Object.keys(task).sort();
    return keys.length === 2
      && keys[0] === "date"
      && keys[1] === "id"
      && typeof task.id === "string"
      && typeof task.date === "string"
      && task.id.trim().length > 0
      && task.date.trim().length > 0;
  });
}

function enforceTodoistAutonomy(
  request: MCPPermissionRequestLike,
  mode: PermissionRuleMode,
): PermissionRequestResult | undefined {
  if (request.serverName !== "todoist" || request.readOnly) {
    return undefined;
  }

  const toolName = request.toolName.toLowerCase();
  if (TODOIST_DESTRUCTIVE_TOOL_PATTERNS.some((pattern) => toolName.includes(pattern))) {
    return denyForAutonomy(
      mode,
      `Todoist action '${request.toolName}' is destructive and stays approval-only under the bounded autonomy profile.`,
    );
  }

  if (!chiefOfStaffProfile.autonomy.todoist.autonomousScopes.includes("hygiene")) {
    return denyForAutonomy(
      mode,
      `Direct Todoist mutation '${request.toolName}' is proposal-first because autonomous hygiene is not enabled.`,
    );
  }

  if (!TODOIST_AUTONOMOUS_HYGIENE_TOOLS.has(toolName)) {
    return denyForAutonomy(
      mode,
      `Direct Todoist mutation '${request.toolName}' is proposal-first under the bounded autonomy profile.`,
    );
  }

  if (toolName === "todoist-update-tasks" && !isTodoistAutonomousUpdate(request.args)) {
    return denyForAutonomy(
      mode,
      `Only low-risk Todoist hygiene updates (dates, duration, priority, labels) may run directly; stage a proposal for '${request.toolName}'.`,
    );
  }

  if (toolName === "todoist-reschedule-tasks" && !isTodoistAutonomousReschedule(request.args)) {
    return denyForAutonomy(
      mode,
      `Only structured Todoist reschedules may run directly; stage a proposal for '${request.toolName}'.`,
    );
  }

  const scopeRestriction = describeTodoistTaskAutonomyRestriction(request.args);
  if (scopeRestriction) {
    return denyForAutonomy(mode, scopeRestriction);
  }

  return undefined;
}

function describeTodoistTaskAutonomyRestriction(args: unknown): string | undefined {
  const taskIds = extractTodoistTaskIds(args);
  if (taskIds.length === 0) {
    return undefined;
  }

  for (const taskId of taskIds) {
    const record = getEntityCatalogRecordBySource({
      entityType: "task",
      sourceSystem: "todoist",
      sourceKey: buildTodoistTaskSourceKey(taskId),
    });
    const scopeClass = record ? parseStoredTodoistTaskMetadata(record)?.scopeClass : undefined;
    if (scopeClass === "managed") {
      continue;
    }

    if (!record || !scopeClass) {
      return `Todoist hygiene is limited to managed Microsoft tasks; task '${taskId}' is not classified yet, so stage a proposal first or run backfill_todoist_tasks_workgraph.`;
    }
    if (scopeClass === "dedup-only") {
      return `Todoist hygiene is limited to managed Microsoft tasks; task '${taskId}' is dedup-only, so any edit stays proposal-first.`;
    }
    if (scopeClass === "context-only") {
      return `Todoist hygiene is limited to managed Microsoft tasks; task '${taskId}' is context-only and stays read-only.`;
    }

    return `Todoist hygiene is limited to managed Microsoft tasks; task '${taskId}' has unsupported scope '${scopeClass}', so stage a proposal first.`;
  }

  return undefined;
}

function extractTodoistTaskIds(args: unknown): string[] {
  if (!isPlainObject(args) || !Array.isArray(args.tasks)) {
    return [];
  }

  return Array.from(
    new Set(
      args.tasks
        .filter((task): task is Record<string, unknown> => isPlainObject(task))
        .map((task) => (typeof task.id === "string" ? task.id.trim() : ""))
        .filter((taskId) => taskId.length > 0),
    ),
  );
}

function buildTodoistTaskSourceKey(taskId: string): string {
  return JSON.stringify({
    provider: "todoist",
    sourceId: taskId.trim(),
  });
}

function hasToken(tokens: readonly string[], keywords: readonly string[]): boolean {
  return keywords.some((keyword) => tokens.includes(keyword));
}

function hasShellRedirection(text: string): boolean {
  return /(^|[\s])(?:>|>>|1>|1>>|2>|2>>|<|<<)\s*\S/.test(text);
}

function hasShellControlOperators(text: string): boolean {
  return /(?:\|\||&&|[|;`]|[$][(])/.test(text);
}

function isSafeFollowupRunnerShellRequest(text: string, tokens: readonly string[]): boolean {
  const normalizedText = text.toLowerCase();
  const primaryToken = tokens[0];
  const allowedLaunchers = new Set(["node", "node.exe", "npm", "npm.cmd", "pnpm", "pnpm.cmd", "yarn", "yarn.cmd"]);
  if (!primaryToken || !allowedLaunchers.has(primaryToken)) {
    return false;
  }

  if (hasShellControlOperators(normalizedText) || hasShellRedirection(normalizedText)) {
    return false;
  }

  const mentionsRunnerScript =
    normalizedText.includes("email-review-runner")
    && normalizedText.includes(".mjs");
  const mentionsApprovedScript = FOLLOWUP_RUNNER_PACKAGE_SCRIPTS.some((scriptName) => normalizedText.includes(scriptName));

  return mentionsRunnerScript || mentionsApprovedScript;
}

function normalizeKind(kind: PermissionRequest["kind"]): PermissionKind | undefined {
  return PERMISSION_KINDS.includes(kind as PermissionKind)
    ? kind as PermissionKind
    : undefined;
}

function summarizeRequest(request: PermissionRequest): string {
  const summary = JSON.stringify(request);
  return summary.length > 500 ? summary.slice(0, 500) + "…" : summary;
}

function getRuleMode(kind: PermissionKind): PermissionRuleMode {
  syncTemporaryPermissionGrant(kind);
  const override = listPermissionRules().find((rule) => rule.kind === kind);
  return override?.mode ?? DEFAULT_RULES[kind];
}

function heuristicDecision(kind: PermissionKind, requestText: string): PermissionRequestResult {
  const normalizedText = requestText.toLowerCase();
  const tokens = tokenize(normalizedText);
  const primaryToken = tokens[0];
  const mutating = hasToken(tokens, MUTATING_KEYWORDS) || hasShellRedirection(normalizedText);

  if (kind === "shell") {
    const safeShellCommand = primaryToken ? SAFE_SHELL_KEYWORDS.includes(primaryToken) : false;
    if (isSafeFollowupRunnerShellRequest(normalizedText, tokens)) {
      return { kind: "approved", rules: [{ source: "bounded-autonomy-profile", mode: "heuristic", reason: "approved followup-agent email review runner" }] };
    }
    if (!mutating && !hasShellControlOperators(normalizedText) && safeShellCommand) {
      return { kind: "approved", rules: [{ source: "chief-of-staff-defaults", mode: "heuristic", reason: "read-only shell pattern" }] };
    }
    return { kind: "denied-by-rules", rules: [{ source: "chief-of-staff-defaults", mode: "heuristic", reason: "shell request looked mutating or unknown" }] };
  }

  if (kind === "mcp") {
    if (!mutating && hasToken(tokens, SAFE_MCP_KEYWORDS)) {
      return { kind: "approved", rules: [{ source: "chief-of-staff-defaults", mode: "heuristic", reason: "mcp request matched read-only pattern" }] };
    }
    return { kind: "denied-by-rules", rules: [{ source: "chief-of-staff-defaults", mode: "heuristic", reason: "mcp request looked mutating or unknown" }] };
  }

  return { kind: "denied-by-rules", rules: [{ source: "chief-of-staff-defaults", mode: "heuristic", reason: "no heuristic approval path" }] };
}

function approvedResult(mode: PermissionRuleMode): PermissionRequestResult {
  return { kind: "approved", rules: [{ source: "chief-of-staff-defaults", mode }] as unknown[] };
}

function deniedResult(mode: PermissionRuleMode): PermissionRequestResult {
  return { kind: "denied-by-rules", rules: [{ source: "chief-of-staff-defaults", mode }] as unknown[] };
}

export function getEffectivePermissionRules(): EffectivePermissionRule[] {
  const temporaryGrants = new Map(
    PERMISSION_KINDS.map((kind) => [kind, syncTemporaryPermissionGrant(kind)]),
  );
  const overrides = new Map(
    listPermissionRules().map((rule) => [rule.kind, rule]),
  );

  return PERMISSION_KINDS.map((kind) => {
    const override = overrides.get(kind);
    const temporaryGrant = temporaryGrants.get(kind);
    if (override) {
      return {
        kind,
        mode: override.mode,
        source: "override" as const,
        ...(override.note ? { note: override.note } : {}),
        ...(temporaryGrant ? { temporary: true, expiresAt: temporaryGrant.expiresAt } : {}),
      };
    }
    return {
      kind,
      mode: DEFAULT_RULES[kind],
      source: "default" as const,
    };
  });
}

export function setPermissionRule(kind: PermissionKind, mode: PermissionRuleMode, note?: string): void {
  const db = getDb();
  db.transaction(() => {
    deleteState(getTemporaryPermissionStateKey(kind));
    upsertPermissionRule(kind, mode, note);
  })();
}

export function grantTemporaryPermissionRule(
  kind: PermissionKind,
  mode: PermissionRuleMode,
  ttlMs: number,
  note?: string,
): string {
  const boundedTtl = Math.min(Math.max(ttlMs, 60_000), MAX_TEMP_PERMISSION_TTL_MS);
  const activeGrant = syncTemporaryPermissionGrant(kind);
  const currentOverride = listPermissionRules().find((rule) => rule.kind === kind);
  const previousMode = activeGrant
    ? activeGrant.previousMode
    : currentOverride?.mode ?? null;
  const previousNote = activeGrant
    ? activeGrant.previousNote
    : currentOverride?.note ?? null;
  const expiresAt = new Date(Date.now() + boundedTtl).toISOString();

  const persistGrant = {
    previousMode,
    previousNote,
    expiresAt,
  } satisfies TemporaryPermissionGrantState;
  const db = getDb();
  db.transaction(() => {
    upsertPermissionRule(kind, mode, note);
    setState(getTemporaryPermissionStateKey(kind), JSON.stringify(persistGrant));
  })();

  return expiresAt;
}

export function getRecentPermissionEvents(limit = 20) {
  return listPermissionEvents(limit);
}

export function createPermissionHandler(): PermissionHandler {
  return (request, invocation) => {
    const kind = normalizeKind(request.kind);
    const summary = summarizeRequest(request);
    const requestText = extractHeuristicText(request);

    if (!kind) {
      const result = deniedResult("deny");
      logPermissionEvent({
        kind: "custom-tool",
        sessionId: invocation.sessionId,
        mode: "deny",
        decision: result.kind,
        summary: `[unknown permission kind: ${String(request.kind)}] ${summary}`,
        requestJson: JSON.stringify(request),
      });
      return result;
    }

    const mode = getRuleMode(kind);
    const activeTemporaryWriteGrant = kind === "write" ? syncTemporaryPermissionGrant("write") : undefined;

    let result = mode === "allow"
      ? approvedResult(mode)
      : mode === "deny"
        ? deniedResult(mode)
        : heuristicDecision(kind, requestText);

    if (result.kind === "approved") {
      if (kind === "write" && isWritePermissionRequestLike(request)) {
        result = enforceWriteAutonomy(
          request,
          mode,
          !!activeTemporaryWriteGrant,
        ) ?? result;
      } else if (kind === "mcp" && isMCPPermissionRequestLike(request)) {
        result = enforceTodoistAutonomy(request, mode) ?? result;
      }
    }

    logPermissionEvent({
      kind,
      sessionId: invocation.sessionId,
      mode,
      decision: result.kind,
      summary,
      requestJson: JSON.stringify(request),
    });

    return result;
  };
}
