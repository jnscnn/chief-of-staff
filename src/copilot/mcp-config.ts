import { existsSync, readFileSync, readdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import type { MCPServerConfig } from "@github/copilot-sdk";

export type McpTransportType = "stdio" | "http" | "unknown";
export type McpToolFilter = string | string[] | Record<string, string | string[] | boolean>;

export interface McpServerSnapshot {
  name: string;
  transport: McpTransportType;
  command?: string;
  url?: string;
  args?: string[];
  toolFilter?: McpToolFilter;
  hasEnv: boolean;
  hasHeaders: boolean;
  copilotTokenAuth: boolean;
}

export interface McpRuntimeSnapshot {
  loadedAt: string;
  count: number;
  servers: McpServerSnapshot[];
}

export interface MaxSessionMcpSelectionOptions {
  role: "orchestrator" | "worker";
  prompt?: string;
  includeServerNames?: readonly string[];
  excludeServerNames?: readonly string[];
}

export const MAX_COPILOT_SESSION_TOOLS = 125;

const HEADLESS_BROWSER_SERVER_HINTS = [/playwright/iu, /puppeteer/iu, /headless/iu];
const DEVICE_CONTROL_SERVER_HINTS = [/^windows-mcp$/iu, /windows[-_]?mcp/iu, /uiautomation/iu, /device[-_ ]control/iu];
const EXCEL_WORKER_SERVER_HINTS = [/\bexcel\b/iu, /\bxlsx\b/iu, /\bspreadsheet\b/iu, /\bworkbook\b/iu, /\bpivot\b/iu, /\bformula\b/iu];
const POWERPOINT_WORKER_SERVER_HINTS = [/\bpowerpoint\b/iu, /\bpptx?\b/iu, /\bslides?\b/iu, /\bdeck\b/iu, /\bpresentation\b/iu];
const FABRIC_WORKER_SERVER_HINTS = [/\bfabric\b/iu, /\bpower\s*bi\b/iu, /\bdax\b/iu, /\bsemantic model\b/iu, /\bdataset\b/iu, /\bmeasure\b/iu];
/**
 * Conservative per-server tool budgets used to reserve space for MCP-expanded
 * tools before native tools are sent to the Copilot API. Slight overestimates
 * are intentional so future MCP/plugin growth does not push sessions back over
 * the hard 128-tool API limit.
 */
const MCP_SERVER_TOOL_BUDGETS: Record<string, number> = {
  qmd: 24,
  todoist: 20,
  workiq: 22,
  context7: 12,
  "microsoft-learn": 12,
  playwright: 18,
  "excel-mcp": 12,
  powerpoint: 12,
  "ppt-mcp": 12,
  fabric: 12,
};
const DEFAULT_MCP_SERVER_TOOL_BUDGET = 16;
/**
 * Orchestrator only needs workflow-essential servers; reference/browser servers
 * are delegated to workers. Keeps the orchestrator tool count under the API
 * limit (128) as native tools grow.
 */
const ORCHESTRATOR_SERVER_NAMES = new Set(["qmd", "todoist", "workiq"]);
const WORKER_BASE_SERVER_NAMES = new Set(["context7", "microsoft-learn", "playwright", "qmd", "todoist", "workiq"]);
const EXCEL_SERVER_NAMES = ["excel-mcp"] as const;
const POWERPOINT_SERVER_NAMES = ["powerpoint", "ppt-mcp"] as const;
const FABRIC_SERVER_NAMES = ["fabric"] as const;
let loggedBrowserPolicyExclusions = false;
let loggedOrchestratorServerSubset = false;
const loggedCoreServerExclusions = new Set<string>();

/**
 * Load MCP server configs from installed Copilot plugins plus ~/.copilot/mcp-config.json.
 * Installed plugin manifests provide defaults; the user config remains authoritative.
 */
export function loadMcpConfig(): Record<string, MCPServerConfig> {
  const copilotDir = join(homedir(), ".copilot");
  const mergedServers: Record<string, MCPServerConfig> = {};

  for (const configPath of listInstalledPluginConfigPaths(join(copilotDir, "installed-plugins"))) {
    Object.assign(mergedServers, readMcpServers(configPath));
  }

  return {
    ...mergedServers,
    ...readMcpServers(join(copilotDir, "mcp-config.json")),
  };
}

export function createMcpRuntimeSnapshot(
  servers: Record<string, MCPServerConfig>,
  loadedAt = new Date().toISOString(),
): McpRuntimeSnapshot {
  const snapshots = Object.entries(servers)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, config]) => sanitizeMcpServerConfig(name, config));

  return {
    loadedAt,
    count: snapshots.length,
    servers: snapshots,
  };
}

export function estimateMaxSessionMcpToolBudget(
  servers: Record<string, MCPServerConfig>,
): number {
  return Object.keys(servers).reduce(
    (total, serverName) => total + (MCP_SERVER_TOOL_BUDGETS[serverName] ?? DEFAULT_MCP_SERVER_TOOL_BUDGET),
    0,
  );
}

export function applyMaxSessionMcpPolicy(
  servers: Record<string, MCPServerConfig>,
): Record<string, MCPServerConfig> {
  const entries = Object.entries(servers);
  const hasHeadlessBrowser = entries.some(([name, config]) =>
    matchesServerHints(name, config, HEADLESS_BROWSER_SERVER_HINTS),
  );

  if (!hasHeadlessBrowser) {
    return servers;
  }

  const excludedNames = new Set(
    entries
      .filter(([name, config]) => matchesServerHints(name, config, DEVICE_CONTROL_SERVER_HINTS))
      .map(([name]) => name),
  );

  if (excludedNames.size === 0) {
    return servers;
  }

  if (!loggedBrowserPolicyExclusions) {
    console.log(
      `[max] Headless browser policy enabled. Excluding device-control MCP servers from Max sessions: ${Array.from(excludedNames).sort().join(", ")}`,
    );
    loggedBrowserPolicyExclusions = true;
  }

  return Object.fromEntries(entries.filter(([name]) => !excludedNames.has(name)));
}

export function selectMaxSessionMcpServers(
  servers: Record<string, MCPServerConfig>,
  options: MaxSessionMcpSelectionOptions,
): Record<string, MCPServerConfig> {
  const filteredServers = applyMaxSessionMcpPolicy(servers);
  const allowedServerNames = new Set(
    options.role === "orchestrator" ? ORCHESTRATOR_SERVER_NAMES : WORKER_BASE_SERVER_NAMES,
  );
  const prompt = options.prompt ?? "";
  const excludedServerNames = new Set(options.excludeServerNames ?? []);
  warnOnExcludedCoreServers(excludedServerNames);

  if (options.role === "worker") {
    maybeAddServerNames(prompt, EXCEL_WORKER_SERVER_HINTS, EXCEL_SERVER_NAMES, allowedServerNames);
    maybeAddServerNames(prompt, POWERPOINT_WORKER_SERVER_HINTS, POWERPOINT_SERVER_NAMES, allowedServerNames);
    maybeAddServerNames(prompt, FABRIC_WORKER_SERVER_HINTS, FABRIC_SERVER_NAMES, allowedServerNames);
  }
  for (const serverName of options.includeServerNames ?? []) {
    allowedServerNames.add(serverName);
  }

  const selectedServers = Object.fromEntries(
    Object.entries(filteredServers).filter(([name]) =>
      allowedServerNames.has(name) && !excludedServerNames.has(name),
    ),
  );

  if (options.role === "orchestrator" && !loggedOrchestratorServerSubset) {
    const selectedNames = Object.keys(selectedServers).sort();
    console.log(`[max] Orchestrator MCP profile: ${selectedNames.join(", ") || "(none)"}`);
    loggedOrchestratorServerSubset = true;
  }

  return selectedServers;
}

function warnOnExcludedCoreServers(excludedServerNames: ReadonlySet<string>): void {
  const excludedCoreServers = Array.from(WORKER_BASE_SERVER_NAMES)
    .filter((serverName) => excludedServerNames.has(serverName))
    .sort();
  if (excludedCoreServers.length === 0) {
    return;
  }

  const warningKey = excludedCoreServers.join(",");
  if (loggedCoreServerExclusions.has(warningKey)) {
    return;
  }

  console.warn(
    `[max] Specialist MCP profile excludes core server(s): ${excludedCoreServers.join(", ")}. This may break workflows that expect the default Max server set.`,
  );
  loggedCoreServerExclusions.add(warningKey);
}

function sanitizeMcpServerConfig(name: string, config: MCPServerConfig): McpServerSnapshot {
  const record = config as unknown as Record<string, unknown>;
  const records = getCandidateRecords(record);
  const command = getFirstString(records, ["command"]);
  const url = getFirstString(records, ["url", "serverUrl", "endpoint"]);
  const args = sanitizeArgs(getFirstStringArray(records, ["args"]));
  const toolFilter = getToolFilter(records);
  const sanitizedCommand = command ? sanitizeCommand(command) : undefined;

  return {
    name,
    transport: detectTransport(records, command, url),
    ...(sanitizedCommand ? { command: sanitizedCommand } : {}),
    ...(url ? { url: sanitizeUrl(url) } : {}),
    ...(args && args.length > 0 ? { args } : {}),
    ...(toolFilter ? { toolFilter } : {}),
    hasEnv: hasConfiguredEntries(records, ["env"]),
    hasHeaders: hasConfiguredEntries(records, ["headers"]),
    copilotTokenAuth: getCopilotTokenAuth(records),
  };
}

function matchesServerHints(
  name: string,
  config: MCPServerConfig,
  hints: readonly RegExp[],
): boolean {
  const record = config as unknown as Record<string, unknown>;
  const records = getCandidateRecords(record);
  const command = getFirstString(records, ["command"]);
  const url = getFirstString(records, ["url", "serverUrl", "endpoint"]);
  const args = getFirstStringArray(records, ["args"]) ?? [];
  const haystack = [name, command ?? "", url ?? "", ...args].join(" ");
  return hints.some((hint) => hint.test(haystack));
}

function maybeAddServerNames(
  prompt: string,
  hints: readonly RegExp[],
  serverNames: readonly string[],
  sink: Set<string>,
): void {
  if (!prompt || !hints.some((hint) => hint.test(prompt))) {
    return;
  }

  for (const serverName of serverNames) {
    sink.add(serverName);
  }
}

function getCandidateRecords(config: Record<string, unknown>): Record<string, unknown>[] {
  const transport = config.transport;
  return isPlainObject(transport) ? [transport, config] : [config];
}

function detectTransport(
  records: Record<string, unknown>[],
  command: string | undefined,
  url: string | undefined,
): McpTransportType {
  const explicitTransport = getFirstString(records, ["type", "transportType", "transport"]);
  if (explicitTransport === "stdio" || explicitTransport === "http") {
    return explicitTransport;
  }
  if (url) return "http";
  if (command) return "stdio";
  return "unknown";
}

function getFirstString(records: Record<string, unknown>[], keys: string[]): string | undefined {
  for (const record of records) {
    for (const key of keys) {
      const value = record[key];
      if (typeof value === "string" && value.length > 0) {
        return value;
      }
    }
  }
  return undefined;
}

function getFirstStringArray(records: Record<string, unknown>[], keys: string[]): string[] | undefined {
  for (const record of records) {
    for (const key of keys) {
      const value = record[key];
      if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) {
        return value;
      }
    }
  }
  return undefined;
}

function hasConfiguredEntries(records: Record<string, unknown>[], keys: string[]): boolean {
  for (const record of records) {
    for (const key of keys) {
      const value = record[key];
      if (isPlainObject(value) && Object.keys(value).length > 0) {
        return true;
      }
    }
  }
  return false;
}

function getToolFilter(records: Record<string, unknown>[]): McpToolFilter | undefined {
  const candidates = ["toolFilter", "tool_filter", "tools", "allowedTools"];
  for (const record of records) {
    for (const key of candidates) {
      const value = sanitizeToolFilter(record[key]);
      if (value !== undefined) {
        return value;
      }
    }
  }
  return undefined;
}

function sanitizeToolFilter(value: unknown): McpToolFilter | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) {
    return value;
  }
  if (!isPlainObject(value)) {
    return undefined;
  }

  const sanitized: Record<string, string | string[] | boolean> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string" || typeof entry === "boolean") {
      sanitized[key] = entry;
      continue;
    }
    if (Array.isArray(entry) && entry.every((item) => typeof item === "string")) {
      sanitized[key] = entry;
    }
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

function getCopilotTokenAuth(records: Record<string, unknown>[]): boolean {
  const flagKeys = ["copilotTokenAuth", "copilot-token-auth", "copilot_token_auth"];
  for (const record of records) {
    for (const key of flagKeys) {
      if (record[key] === true) {
        return true;
      }
    }

    const copilotTokenAuthentication = record.copilotTokenAuthentication;
    if (isPlainObject(copilotTokenAuthentication) && Object.keys(copilotTokenAuthentication).length > 0) {
      return true;
    }

    const authType = getFirstString([record], ["authType", "auth_type", "auth"]);
    if (authType === "copilot-token") {
      return true;
    }
  }
  return false;
}

function sanitizeArgs(args: string[] | undefined): string[] | undefined {
  if (!args || args.length === 0) {
    return undefined;
  }

  return args.map((arg, index) => sanitizeArg(arg, index > 0 ? args[index - 1] : undefined));
}

function sanitizeCommand(command: string): string {
  if (/^https?:\/\//iu.test(command)) {
    return sanitizeUrl(command);
  }

  return sanitizeInlineSecretText(command);
}

function sanitizeArg(arg: string, previousArg: string | undefined): string {
  if (previousArg && isSensitiveArgName(previousArg)) {
    return "[redacted]";
  }

  const assignmentMatch = arg.match(/^(--?[^=]+)=(.*)$/u);
  if (assignmentMatch && isSensitiveArgName(assignmentMatch[1])) {
    return `${assignmentMatch[1]}=[redacted]`;
  }

  if (/^https?:\/\//iu.test(arg)) {
    return sanitizeInlineSecretText(sanitizeUrl(arg));
  }

  return sanitizeInlineSecretText(arg);
}

function isSensitiveArgName(value: string): boolean {
  const normalized = value.replace(/^-+/u, "");
  return /(^|[-_])(auth|authorization|token|secret|password|passwd|api[-_]?key|bearer|cookie|session)([-_]|$)/iu.test(normalized);
}

function sanitizeInlineSecretText(value: string): string {
  return value
    .replace(/(Bearer\s+)\S+/giu, "$1[redacted]")
    .replace(/("(?:(?:authorization|proxy-authorization)|x[-_]?api[-_]?key|api[-_]?key|apikey|cookie|set-cookie|session(?:-id)?|token|access_token|secret|password)"\s*:\s*")[^"]+(")/giu, "$1[redacted]$2")
    .replace(/('(?:(?:authorization|proxy-authorization)|x[-_]?api[-_]?key|api[-_]?key|apikey|cookie|set-cookie|session(?:-id)?|token|access_token|secret|password)'\s*:\s*')[^']+(')/giu, "$1[redacted]$2")
    .replace(/((?:authorization|proxy-authorization)\s*:\s*).+$/giu, "$1[redacted]")
    .replace(/((?:x[-_]?api[-_]?key|api[-_]?key|apikey|cookie|set-cookie|session(?:-id)?)\s*:\s*).+$/giu, "$1[redacted]")
    .replace(/((?:token|access_token|api[-_]?key|apikey|secret|password)=)[^&\s]+/giu, "$1[redacted]");
}

function sanitizeUrl(value: string): string {
  try {
    const url = new URL(value);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return value;
  }
}

function listInstalledPluginConfigPaths(installedPluginsDir: string): string[] {
  if (!existsSync(installedPluginsDir)) {
    return [];
  }

  try {
    const manifestPaths: string[] = [];
    const channelDirs = readdirSync(installedPluginsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .sort((left, right) => left.name.localeCompare(right.name));

    for (const channelDir of channelDirs) {
      const channelPath = join(installedPluginsDir, channelDir.name);

      try {
        const channelManifestPath = join(channelPath, ".mcp.json");
        if (existsSync(channelManifestPath)) {
          manifestPaths.push(channelManifestPath);
        }

        const pluginDirs = readdirSync(channelPath, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .sort((left, right) => left.name.localeCompare(right.name));

        for (const pluginDir of pluginDirs) {
          const manifestPath = join(channelPath, pluginDir.name, ".mcp.json");
          if (existsSync(manifestPath)) {
            manifestPaths.push(manifestPath);
          }
        }
      } catch (err) {
        console.warn(
          `[max] Failed to inspect installed plugin channel '${channelPath}': ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return manifestPaths;
  } catch (err) {
    console.warn(
      `[max] Failed to discover installed plugin MCP configs in '${installedPluginsDir}': ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return [];
  }
}

function readMcpServers(configPath: string): Record<string, MCPServerConfig> {
  if (!existsSync(configPath)) {
    return {};
  }

  try {
    const raw = readFileSync(configPath, "utf-8");
    const parsed: unknown = JSON.parse(raw);

    if (!isPlainObject(parsed) || !isPlainObject(parsed.mcpServers)) {
      return {};
    }

    return normalizeMcpServers(parsed.mcpServers, configPath);
  } catch (err) {
    console.warn(
      `[max] Failed to load MCP config from '${configPath}': ${err instanceof Error ? err.message : String(err)}`,
    );
    return {};
  }
}

function normalizeMcpServers(
  servers: Record<string, unknown>,
  configPath: string,
): Record<string, MCPServerConfig> {
  const normalized: Record<string, unknown> = {};

  for (const [name, value] of Object.entries(servers)) {
    if (!isPlainObject(value)) {
      continue;
    }

    normalized[name] = normalizeMcpServerConfig(name, value, configPath);
  }

  return normalized as unknown as Record<string, MCPServerConfig>;
}

function normalizeMcpServerConfig(
  name: string,
  config: Record<string, unknown>,
  configPath: string,
): Record<string, unknown> {
  if (getToolFilter(getCandidateRecords(config)) !== undefined) {
    return config;
  }

  console.warn(
    `[max] MCP server '${name}' in '${configPath}' is missing a tool filter; defaulting to ["*"] for backwards compatibility.`,
  );
  return {
    ...config,
    tools: ["*"],
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
