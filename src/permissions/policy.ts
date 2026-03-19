import type { PermissionHandler, PermissionRequest, PermissionRequestResult } from "@github/copilot-sdk";
import {
  PERMISSION_KINDS,
  PERMISSION_RULE_MODES,
  deletePermissionRule,
  deleteState,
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

export interface EffectivePermissionRule {
  kind: PermissionKind;
  mode: PermissionRuleMode;
  source: "default" | "override";
  note?: string;
  temporary?: boolean;
  expiresAt?: string;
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

function hasToken(tokens: readonly string[], keywords: readonly string[]): boolean {
  return keywords.some((keyword) => tokens.includes(keyword));
}

function hasShellRedirection(text: string): boolean {
  return /(^|[\s])(?:>|>>|1>|1>>|2>|2>>|<|<<)\s*\S/.test(text);
}

function hasShellControlOperators(text: string): boolean {
  return /(?:\|\||&&|[|;`]|[$][(])/.test(text);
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

    const result = mode === "allow"
      ? approvedResult(mode)
      : mode === "deny"
        ? deniedResult(mode)
        : heuristicDecision(kind, requestText);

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
