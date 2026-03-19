import { z } from "zod";
import { defineTool, type CopilotClient, type CopilotSession, type MCPServerConfig, type PermissionHandler, type Tool } from "@github/copilot-sdk";
import {
  AUTOMATION_PROPOSAL_KINDS,
  AUTOMATION_PROPOSAL_STATUSES,
  PERMISSION_KINDS,
  PERMISSION_RULE_MODES,
  addMemory,
  completeAutomationProposal,
  createAutomationProposal,
  decideAutomationProposal,
  getAutomationProposal,
  getDb,
  listAutomationProposals,
  listScheduledWorkflows,
  removeMemory,
  searchMemories,
  setScheduledWorkflowEnabled,
} from "../store/db.js";
import { readdirSync, readFileSync, statSync } from "fs";
import { join, sep, resolve } from "path";
import { homedir } from "os";
import { listSkills, createSkill, removeSkill } from "./skills.js";
import { config, persistModel } from "../config.js";
import { SESSIONS_DIR } from "../paths.js";
import { selectMaxSessionMcpServers } from "./mcp-config.js";
import { getCurrentSourceChannel } from "./orchestrator.js";
import { getRouterConfig, updateRouterConfig } from "./router.js";
import { primeAcceptedWorkIqSession } from "./workiq.js";
import { getEffectivePermissionRules, getRecentPermissionEvents, setPermissionRule } from "../permissions/policy.js";
import { refreshChiefOfStaffScheduler } from "../scheduler/index.js";

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /timeout|timed?\s*out/i.test(msg);
}

function formatWorkerError(workerName: string, startedAt: number, timeoutMs: number, err: unknown): string {
  const elapsed = Math.round((Date.now() - startedAt) / 1000);
  const limit = Math.round(timeoutMs / 1000);
  const msg = err instanceof Error ? err.message : String(err);

  if (isTimeoutError(err)) {
    return `Worker '${workerName}' timed out after ${elapsed}s (limit: ${limit}s). The task was still running but had to be stopped. To allow more time, set WORKER_TIMEOUT=${timeoutMs * 2} in ~/.max/.env`;
  }
  return `Worker '${workerName}' failed after ${elapsed}s: ${msg}`;
}

function formatAutomationProposalSummary(proposal: {
  id: number;
  status: string;
  kind: string;
  action: string;
  title: string;
  summary: string;
  createdAt: string;
  sourceWorkflow?: string | null;
}): string {
  const source = proposal.sourceWorkflow ? ` via ${proposal.sourceWorkflow}` : "";
  return `• #${proposal.id} [${proposal.status}] ${proposal.kind}/${proposal.action}${source}\n  ${proposal.title}\n  ${proposal.summary}\n  created: ${proposal.createdAt}`;
}

const INBOX_TRIAGE_MEMORY_TAG = "[inbox-triage]";

function formatInboxTriageFeedbackMemory(args: {
  kind: "preference" | "false_positive" | "false_negative";
  learning: string;
  messageContext?: string;
  reason?: string;
}): string {
  const parts = [
    `${INBOX_TRIAGE_MEMORY_TAG}[${args.kind}]`,
    args.learning.trim(),
  ];
  if (args.messageContext?.trim()) {
    parts.push(`Context: ${args.messageContext.trim()}`);
  }
  if (args.reason?.trim()) {
    parts.push(`Reason: ${args.reason.trim()}`);
  }
  return parts.join(" ");
}

function getInboxTriageFeedback(limit = 10) {
  return searchMemories("inbox-triage", "preference", limit)
    .filter((memory) => memory.content.includes(INBOX_TRIAGE_MEMORY_TAG));
}

const BLOCKED_WORKER_DIRS = [
  ".ssh", ".gnupg", ".aws", ".azure", ".config/gcloud",
  ".kube", ".docker", ".npmrc", ".pypirc",
];

const MAX_CONCURRENT_WORKERS = 5;
const WORKER_BROWSER_POLICY = [
  "Execution policy:",
  "- When browser or website interaction is needed, use the Playwright MCP server headlessly.",
  "- Never use device-control or desktop UI automation for browser tasks.",
  "- If headless browser tools are unavailable, report the blocker instead of driving the user's device.",
].join("\n");
const PERMISSION_RULE_ORDER: Record<(typeof PERMISSION_RULE_MODES)[number], number> = {
  deny: 0,
  heuristic: 1,
  allow: 2,
};

export interface WorkerInfo {
  name: string;
  session: CopilotSession;
  workingDir: string;
  status: "idle" | "running" | "error";
  lastOutput?: string;
  /** Timestamp (ms) when the worker started its current task. */
  startedAt?: number;
  /** Channel that created this worker — completions route back here. */
  originChannel?: "telegram" | "tui";
  /** Selected MCP profile for Max-managed worker sessions. */
  mcpServerKey?: string;
  /** True when attached to an external session that Max should not recreate. */
  attached?: boolean;
}

export interface ToolDeps {
  client: CopilotClient;
  workers: Map<string, WorkerInfo>;
  onWorkerComplete: (name: string, result: string) => void;
  permissionHandler: PermissionHandler;
  mcpServers: Record<string, MCPServerConfig>;
  allMcpServers: Record<string, MCPServerConfig>;
  skillDirectories: string[];
}

function buildMcpServerKey(servers: Record<string, MCPServerConfig>): string {
  return Object.keys(servers).sort().join("|");
}

async function createManagedWorkerSession(
  deps: ToolDeps,
  workingDir: string,
  prompt?: string,
): Promise<{ session: CopilotSession; mcpServerKey: string }> {
  const selectedMcpServers = selectMaxSessionMcpServers(deps.allMcpServers, {
    role: "worker",
    prompt,
  });
  const session = await deps.client.createSession({
    model: config.copilotModel,
    configDir: SESSIONS_DIR,
    workingDirectory: workingDir,
    onPermissionRequest: deps.permissionHandler,
    mcpServers: selectedMcpServers,
    skillDirectories: deps.skillDirectories,
  });

  return {
    session,
    mcpServerKey: buildMcpServerKey(selectedMcpServers),
  };
}

export function createTools(deps: ToolDeps): Tool<any>[] {
  return [
    defineTool("create_worker_session", {
      description:
        "Create a new Copilot CLI worker session in a specific directory. " +
        "Use for coding tasks, debugging, file operations. " +
        "Returns confirmation with session name.",
      parameters: z.object({
        name: z.string().describe("Short descriptive name for the session, e.g. 'auth-fix'"),
        working_dir: z.string().describe("Absolute path to the directory to work in"),
        initial_prompt: z.string().optional().describe("Optional initial prompt to send to the worker"),
      }),
      handler: async (args) => {
        if (deps.workers.has(args.name)) {
          return `Worker '${args.name}' already exists. Use send_to_worker to interact with it.`;
        }

        const home = homedir();
        const resolvedDir = resolve(args.working_dir);
        for (const blocked of BLOCKED_WORKER_DIRS) {
          const blockedPath = join(home, blocked);
          if (resolvedDir === blockedPath || resolvedDir.startsWith(blockedPath + sep)) {
            return `Refused: '${args.working_dir}' is a sensitive directory. Workers cannot operate in ${blocked}.`;
          }
        }

        if (deps.workers.size >= MAX_CONCURRENT_WORKERS) {
          const names = Array.from(deps.workers.keys()).join(", ");
          return `Worker limit reached (${MAX_CONCURRENT_WORKERS}). Active: ${names}. Kill a session first.`;
        }

        await primeAcceptedWorkIqSession(deps.client, { reason: `worker-create:${args.name}` });

        const { session, mcpServerKey } = await createManagedWorkerSession(
          deps,
          args.working_dir,
          args.initial_prompt,
        );

        const worker: WorkerInfo = {
          name: args.name,
          session,
          workingDir: args.working_dir,
          status: "idle",
          originChannel: getCurrentSourceChannel(),
          mcpServerKey,
        };
        deps.workers.set(args.name, worker);

        // Persist to SQLite
        const db = getDb();
        db.prepare(
          `INSERT OR REPLACE INTO worker_sessions (name, copilot_session_id, working_dir, status)
           VALUES (?, ?, ?, 'idle')`
        ).run(args.name, session.sessionId, args.working_dir);

        if (args.initial_prompt) {
          worker.status = "running";
          worker.startedAt = Date.now();
          db.prepare(
            `UPDATE worker_sessions SET status = 'running', updated_at = CURRENT_TIMESTAMP WHERE name = ?`
          ).run(args.name);

          const timeoutMs = config.workerTimeoutMs;
          // Non-blocking: dispatch work and return immediately
          session.sendAndWait({
            prompt: `Working directory: ${args.working_dir}\n\n${WORKER_BROWSER_POLICY}\n\n${args.initial_prompt}`,
          }, timeoutMs).then((result) => {
            worker.lastOutput = result?.data?.content || "No response";
            deps.onWorkerComplete(args.name, worker.lastOutput);
          }).catch((err) => {
            const errMsg = formatWorkerError(args.name, worker.startedAt!, timeoutMs, err);
            worker.lastOutput = errMsg;
            deps.onWorkerComplete(args.name, errMsg);
          }).finally(() => {
            // Auto-destroy background workers after completion to free memory (~400MB per worker)
            session.destroy().catch(() => {});
            deps.workers.delete(args.name);
            getDb().prepare(`DELETE FROM worker_sessions WHERE name = ?`).run(args.name);
          });

          return `Worker '${args.name}' created in ${args.working_dir}. Task dispatched — I'll notify you when it's done.`;
        }

        return `Worker '${args.name}' created in ${args.working_dir}. Use send_to_worker to send it prompts.`;
      },
    }),

    defineTool("send_to_worker", {
      description:
        "Send a prompt to an existing worker session and wait for its response. " +
        "Use for follow-up instructions or questions about ongoing work.",
      parameters: z.object({
        name: z.string().describe("Name of the worker session"),
        prompt: z.string().describe("The prompt to send"),
      }),
      handler: async (args) => {
        const worker = deps.workers.get(args.name);
        if (!worker) {
          return `No worker named '${args.name}'. Use list_sessions to see available workers.`;
        }
        if (worker.status === "running") {
          return `Worker '${args.name}' is currently busy. Wait for it to finish or kill it.`;
        }

        worker.status = "running";
        worker.startedAt = Date.now();
        const db = getDb();
        db.prepare(`UPDATE worker_sessions SET status = 'running', updated_at = CURRENT_TIMESTAMP WHERE name = ?`).run(
          args.name
        );

        const timeoutMs = config.workerTimeoutMs;
        await primeAcceptedWorkIqSession(deps.client, { reason: `worker-send:${args.name}` });
        try {
          if (!worker.attached) {
            const nextMcpServerKey = buildMcpServerKey(
              selectMaxSessionMcpServers(deps.allMcpServers, {
                role: "worker",
                prompt: args.prompt,
              }),
            );
            if (worker.mcpServerKey !== nextMcpServerKey) {
              const { session: nextSession } = await createManagedWorkerSession(
                deps,
                worker.workingDir,
                args.prompt,
              );
              const previousSession = worker.session;
              worker.session = nextSession;
              worker.mcpServerKey = nextMcpServerKey;
              await previousSession.destroy().catch(() => {});
            }
          }
        } catch (err) {
          const errMsg = formatWorkerError(args.name, worker.startedAt!, timeoutMs, err);
          worker.status = "idle";
          worker.lastOutput = errMsg;
          db.prepare(`UPDATE worker_sessions SET status = 'idle', updated_at = CURRENT_TIMESTAMP WHERE name = ?`).run(
            args.name
          );
          return `Failed to prepare worker '${args.name}': ${errMsg}`;
        }
        // Non-blocking: dispatch work and return immediately
        worker.session.sendAndWait({ prompt: `${WORKER_BROWSER_POLICY}\n\n${args.prompt}` }, timeoutMs).then((result) => {
          worker.lastOutput = result?.data?.content || "No response";
          deps.onWorkerComplete(args.name, worker.lastOutput);
        }).catch((err) => {
          const errMsg = formatWorkerError(args.name, worker.startedAt!, timeoutMs, err);
          worker.lastOutput = errMsg;
          deps.onWorkerComplete(args.name, errMsg);
        }).finally(() => {
          if (worker.attached) {
            worker.status = "idle";
            getDb().prepare(
              `UPDATE worker_sessions SET status = 'idle', updated_at = CURRENT_TIMESTAMP WHERE name = ?`
            ).run(args.name);
            return;
          }
          // Auto-destroy after each send_to_worker dispatch to free memory
          worker.session.destroy().catch(() => {});
          deps.workers.delete(args.name);
          getDb().prepare(`DELETE FROM worker_sessions WHERE name = ?`).run(args.name);
        });

        return `Task dispatched to worker '${args.name}'. I'll notify you when it's done.`;
      },
    }),

    defineTool("list_sessions", {
      description: "List all active worker sessions with their name, status, and working directory.",
      parameters: z.object({}),
      handler: async () => {
        if (deps.workers.size === 0) {
          return "No active worker sessions.";
        }
        const lines = Array.from(deps.workers.values()).map(
          (w) => `• ${w.name} (${w.workingDir}) — ${w.status}`
        );
        return `Active sessions:\n${lines.join("\n")}`;
      },
    }),

    defineTool("check_session_status", {
      description: "Get detailed status of a specific worker session, including its last output.",
      parameters: z.object({
        name: z.string().describe("Name of the worker session"),
      }),
      handler: async (args) => {
        const worker = deps.workers.get(args.name);
        if (!worker) {
          return `No worker named '${args.name}'.`;
        }
        const output = worker.lastOutput
          ? `\n\nLast output:\n${worker.lastOutput.slice(0, 2000)}`
          : "";
        return `Worker '${args.name}'\nDirectory: ${worker.workingDir}\nStatus: ${worker.status}${output}`;
      },
    }),

    defineTool("kill_session", {
      description: "Terminate a worker session and free its resources.",
      parameters: z.object({
        name: z.string().describe("Name of the worker session to kill"),
      }),
      handler: async (args) => {
        const worker = deps.workers.get(args.name);
        if (!worker) {
          return `No worker named '${args.name}'.`;
        }
        try {
          await worker.session.destroy();
        } catch {
          // Session may already be gone
        }
        deps.workers.delete(args.name);

        const db = getDb();
        db.prepare(`DELETE FROM worker_sessions WHERE name = ?`).run(args.name);

        return `Worker '${args.name}' terminated.`;
      },
    }),

    defineTool("list_machine_sessions", {
      description:
        "List ALL Copilot CLI sessions on this machine — including sessions started from VS Code, " +
        "the terminal, or other tools. Shows session ID, summary, working directory. " +
        "Use this when the user asks about existing sessions running on the machine. " +
        "By default shows the 20 most recently active sessions.",
      parameters: z.object({
        cwd_filter: z.string().optional().describe("Optional: only show sessions whose working directory contains this string"),
        limit: z.number().int().min(1).max(100).optional().describe("Max sessions to return (default 20)"),
      }),
      handler: async (args) => {
        const sessionStateDir = join(homedir(), ".copilot", "session-state");
        const limit = args.limit || 20;

        let entries: { id: string; cwd: string; summary: string; updatedAt: Date }[] = [];

        try {
          const dirs = readdirSync(sessionStateDir);
          for (const dir of dirs) {
            const yamlPath = join(sessionStateDir, dir, "workspace.yaml");
            try {
              const content = readFileSync(yamlPath, "utf-8");
              const parsed = parseSimpleYaml(content);
              if (args.cwd_filter && !parsed.cwd?.includes(args.cwd_filter)) continue;
              entries.push({
                id: parsed.id || dir,
                cwd: parsed.cwd || "unknown",
                summary: parsed.summary || "",
                updatedAt: parsed.updated_at ? new Date(parsed.updated_at) : new Date(0),
              });
            } catch {
              // Skip dirs without valid workspace.yaml
            }
          }
        } catch (err: unknown) {
          if (err instanceof Error && "code" in err && (err as NodeJS.ErrnoException).code === "ENOENT") {
            return "No Copilot sessions found on this machine (session state directory does not exist yet).";
          }
          return "Could not read session state directory.";
        }

        // Sort by most recently updated
        entries.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
        entries = entries.slice(0, limit);

        if (entries.length === 0) {
          return "No Copilot sessions found on this machine.";
        }

        const lines = entries.map((s) => {
          const age = formatAge(s.updatedAt);
          const summary = s.summary ? ` — ${s.summary}` : "";
          return `• ID: ${s.id}\n  ${s.cwd} (${age})${summary}`;
        });

        return `Found ${entries.length} session(s) (most recent first):\n${lines.join("\n")}`;
      },
    }),

    defineTool("attach_machine_session", {
      description:
        "Attach to an existing Copilot CLI session on this machine (e.g. one started from VS Code or terminal). " +
        "Resumes the session and adds it as a managed worker so you can send prompts to it.",
      parameters: z.object({
        session_id: z.string().describe("The session ID to attach to (from list_machine_sessions)"),
        name: z.string().describe("A short name to reference this session by, e.g. 'vscode-main'"),
      }),
      handler: async (args) => {
        if (deps.workers.has(args.name)) {
          return `A worker named '${args.name}' already exists. Choose a different name.`;
        }

        try {
          const session = await deps.client.resumeSession(args.session_id, {
            model: config.copilotModel,
            onPermissionRequest: deps.permissionHandler,
          });

          const worker: WorkerInfo = {
            name: args.name,
            session,
            workingDir: "(attached)",
            status: "idle",
            originChannel: getCurrentSourceChannel(),
            attached: true,
          };
          deps.workers.set(args.name, worker);

          const db = getDb();
          db.prepare(
            `INSERT OR REPLACE INTO worker_sessions (name, copilot_session_id, working_dir, status)
             VALUES (?, ?, '(attached)', 'idle')`
          ).run(args.name, args.session_id);

          return `Attached to session ${args.session_id.slice(0, 8)}… as worker '${args.name}'. You can now send_to_worker to interact with it.`;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return `Failed to attach to session: ${msg}`;
        }
      },
    }),

    defineTool("list_skills", {
      description:
        "List all available skills that Max knows. Skills are instruction documents that teach Max " +
        "how to use external tools and services (e.g. Gmail, browser automation, YouTube transcripts). " +
        "Shows skill name, description, and whether it's a local or global skill.",
      parameters: z.object({}),
      handler: async () => {
        const skills = listSkills();
        if (skills.length === 0) {
          return "No skills installed yet. Use learn_skill to teach me something new.";
        }
        const lines = skills.map(
          (s) => `• ${s.name} (${s.source}) — ${s.description}`
        );
        return `Available skills (${skills.length}):\n${lines.join("\n")}`;
      },
    }),

    defineTool("learn_skill", {
      description:
        "Teach Max a new skill by creating a SKILL.md instruction file. Use this when the user asks Max " +
        "to do something it doesn't know how to do yet (e.g. 'check my email', 'search the web'). " +
        "First, use a worker session to research what CLI tools are available on the system (run 'which', " +
        "'--help', etc.), then create the skill with the instructions you've learned. " +
        "The skill becomes available on the next message (no restart needed).",
      parameters: z.object({
        slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).describe("Short kebab-case identifier for the skill, e.g. 'gmail', 'web-search'"),
        name: z.string().refine(s => !s.includes('\n'), "must be single-line").describe("Human-readable name for the skill, e.g. 'Gmail', 'Web Search'"),
        description: z.string().refine(s => !s.includes('\n'), "must be single-line").describe("One-line description of when to use this skill"),
        instructions: z.string().describe(
          "Markdown instructions for how to use the skill. Include: what CLI tool to use, " +
          "common commands with examples, authentication steps if needed, tips and gotchas. " +
          "This becomes the SKILL.md content body."
        ),
      }),
      handler: async (args) => {
        return createSkill(args.slug, args.name, args.description, args.instructions);
      },
    }),

    defineTool("uninstall_skill", {
      description:
        "Remove a skill from Max's local skills directory (~/.max/skills/). " +
        "The skill will no longer be available on the next message. " +
        "Only works for local skills — bundled and global skills cannot be removed this way.",
      parameters: z.object({
        slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).describe("The kebab-case slug of the skill to remove, e.g. 'gmail', 'web-search'"),
      }),
      handler: async (args) => {
        const result = removeSkill(args.slug);
        return result.message;
      },
    }),

    defineTool("list_models", {
      description:
        "List all available Copilot models. Shows model id, name, and billing tier. " +
        "Marks the currently active model. Use when the user asks what models are available " +
        "or wants to know which model is in use.",
      parameters: z.object({}),
      handler: async () => {
        try {
          const models = await deps.client.listModels();
          if (models.length === 0) {
            return "No models available.";
          }
          const current = config.copilotModel;
          const lines = models.map((m) => {
            const active = m.id === current ? " ← active" : "";
            const billing = m.billing ? ` (${m.billing.multiplier}x)` : "";
            return `• ${m.id}${billing}${active}`;
          });
          return `Available models (${models.length}):\n${lines.join("\n")}\n\nCurrent: ${current}`;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return `Failed to list models: ${msg}`;
        }
      },
    }),

    defineTool("switch_model", {
      description:
        "Switch the Copilot model Max uses for conversations. Takes effect on the next message. " +
        "The change is persisted across restarts. Use when the user asks to change or switch models.",
      parameters: z.object({
        model_id: z.string().describe("The model id to switch to (from list_models)"),
      }),
      handler: async (args) => {
        try {
          const models = await deps.client.listModels();
          const match = models.find((m) => m.id === args.model_id);
          if (!match) {
            const suggestions = models
              .filter((m) => m.id.includes(args.model_id) || m.id.toLowerCase().includes(args.model_id.toLowerCase()))
              .map((m) => m.id);
            const hint = suggestions.length > 0
              ? ` Did you mean: ${suggestions.join(", ")}?`
              : " Use list_models to see available options.";
            return `Model '${args.model_id}' not found.${hint}`;
          }

          const previous = config.copilotModel;
          config.copilotModel = args.model_id;
          persistModel(args.model_id);

          // Disable router when manually switching — user has explicit preference
          if (getRouterConfig().enabled) {
            updateRouterConfig({ enabled: false });
            return `Switched model from '${previous}' to '${args.model_id}'. Auto-routing disabled (use /auto or toggle_auto to re-enable). Takes effect on next message.`;
          }

          return `Switched model from '${previous}' to '${args.model_id}'. Takes effect on next message.`;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return `Failed to switch model: ${msg}`;
        }
      },
    }),

    defineTool("toggle_auto", {
      description:
        "Enable or disable automatic model routing (auto mode). When enabled, Max automatically picks " +
        "the best model (fast/standard/premium) for each message to save cost and optimize speed. " +
        "Use when the user asks to turn auto-routing on or off.",
      parameters: z.object({
        enabled: z.boolean().describe("true to enable auto-routing, false to disable"),
      }),
      handler: async (args) => {
        const updated = updateRouterConfig({ enabled: args.enabled });
        if (args.enabled) {
          const tiers = updated.tierModels;
          return `Auto-routing enabled. Tier models:\n• fast: ${tiers.fast}\n• standard: ${tiers.standard}\n• premium: ${tiers.premium}\n\nMax will automatically pick the best model for each message.`;
        }
        return `Auto-routing disabled. Using fixed model: ${config.copilotModel}`;
      },
    }),

    defineTool("list_permission_rules", {
      description:
        "List the active permission rules Max uses when the Copilot SDK asks to approve shell, write, MCP, or other operations. " +
        "Use when the user asks what is allowed, blocked, or currently gated.",
      parameters: z.object({}),
      handler: async () => {
        const rules = getEffectivePermissionRules();
        const lines = rules.map((rule) => {
          const source = rule.source === "override" ? "override" : "default";
          const note = rule.note ? ` — ${rule.note}` : "";
          return `• ${rule.kind}: ${rule.mode} (${source})${note}`;
        });
        return `Permission rules:\n${lines.join("\n")}\n\nModes:\n• allow — always approve\n• deny — always block\n• heuristic — allow only when the request looks read-only / low-risk`;
      },
    }),

    defineTool("set_permission_rule", {
      description:
        "Change the permission rule for a specific request kind (shell, write, mcp, read, url, or custom-tool). " +
        "Use when the user explicitly wants Max to become more or less permissive.",
      parameters: z.object({
        kind: z.enum(PERMISSION_KINDS).describe("Permission kind to update"),
        mode: z.enum(PERMISSION_RULE_MODES).describe("allow, deny, or heuristic"),
        note: z.string().optional().describe("Optional note describing why this override exists"),
      }),
      handler: async (args) => {
        const current = getEffectivePermissionRules().find((rule) => rule.kind === args.kind)?.mode ?? "deny";
        if (PERMISSION_RULE_ORDER[args.mode] > PERMISSION_RULE_ORDER[current]) {
          return `Blocked: Max can tighten permission rules from inside the model, but cannot relax ${args.kind} from ${current} to ${args.mode} without an external confirmation flow. Current rule unchanged.`;
        }
        setPermissionRule(args.kind, args.mode, args.note);
        return `Permission rule updated: ${args.kind} → ${args.mode}. This takes effect immediately for new requests.`;
      },
    }),

    defineTool("list_permission_events", {
      description:
        "Show the most recent permission decisions Max made. Use for auditing or debugging why an action was approved or denied.",
      parameters: z.object({
        limit: z.number().int().min(1).max(50).optional().describe("Number of recent events to return (default 10)"),
      }),
      handler: async (args) => {
        const events = getRecentPermissionEvents(args.limit || 10);
        if (events.length === 0) {
          return "No permission events have been recorded yet.";
        }
        const lines = events.map((event) => (
          `• #${event.id} [${event.kind}] ${event.decision} via ${event.mode} @ ${event.created_at}\n  ${event.summary}`
        ));
        return `Recent permission events:\n${lines.join("\n")}`;
      },
    }),

    defineTool("list_scheduled_workflows", {
      description:
        "List the built-in chief-of-staff workflows Max can run proactively in the background. " +
        "Use when the user asks what scheduled routines are active or available.",
      parameters: z.object({}),
      handler: async () => {
        const workflows = listScheduledWorkflows();
        if (workflows.length === 0) {
          return "No scheduled workflows are configured yet.";
        }

        const lines = workflows.map((workflow) => {
          const schedule = workflow.scheduleKind === "daily"
            ? `daily at ${String(workflow.hour ?? 0).padStart(2, "0")}:${String(workflow.minute ?? 0).padStart(2, "0")}`
            : `every ${workflow.intervalMinutes ?? 0} minutes`;
          const next = workflow.nextRunAt ? ` next: ${workflow.nextRunAt}` : "";
          return `• ${workflow.slug} — ${workflow.enabled ? "enabled" : "disabled"} — ${schedule}${next}\n  ${workflow.description}`;
        });

        return `Scheduled workflows:\n${lines.join("\n")}`;
      },
    }),

    defineTool("set_scheduled_workflow_state", {
      description:
        "Enable or disable one of Max's built-in scheduled chief-of-staff workflows. " +
        "Use when the user wants a routine turned on or off.",
      parameters: z.object({
        slug: z.string().describe("Workflow slug from list_scheduled_workflows"),
        enabled: z.boolean().describe("true to enable, false to disable"),
      }),
      handler: async (args) => {
        const updated = setScheduledWorkflowEnabled(args.slug, args.enabled);
        if (!updated) {
          return `No scheduled workflow named '${args.slug}' was found. Use list_scheduled_workflows first.`;
        }
        refreshChiefOfStaffScheduler();
        return `Scheduled workflow '${args.slug}' ${args.enabled ? "enabled" : "disabled"}.`;
      },
    }),

    defineTool("stage_automation_proposal", {
      description:
        "Stage a Todoist, email, file, note, or custom side effect for explicit approval before execution. " +
        "Use when you have determined a concrete mutation should happen, but Jonas has not approved the action yet.",
      parameters: z.object({
        kind: z.enum(AUTOMATION_PROPOSAL_KINDS).describe("Target system for the mutation"),
        action: z.string().describe("Short action slug like create_task, flag_email, or scaffold_project"),
        title: z.string().describe("Short review title shown in proposal lists"),
        summary: z.string().describe("Concise human summary of what would change and why"),
        details: z.string().optional().describe("Optional richer review notes, bullets, or operator guidance"),
        payload_json: z.string().optional().describe("Optional machine-readable JSON plan the model can inspect later when applying the approved action"),
        source_workflow: z.string().optional().describe("Optional workflow slug or skill name that produced the proposal"),
      }),
      handler: async (args) => {
        if (args.payload_json) {
          try {
            JSON.parse(args.payload_json);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return `Invalid payload_json: ${msg}`;
          }
        }
        const id = createAutomationProposal({
          kind: args.kind,
          action: args.action,
          title: args.title,
          summary: args.summary,
          details: args.details,
          payloadJson: args.payload_json,
          sourceWorkflow: args.source_workflow,
        });
        return `Automation proposal #${id} staged [${args.kind}/${args.action}]. Review it with get_automation_proposal or list_automation_proposals before asking Jonas to approve.`;
      },
    }),

    defineTool("list_automation_proposals", {
      description:
        "List staged automation proposals and their review status. " +
        "Use when Jonas asks what is waiting for approval or what staged automations exist.",
      parameters: z.object({
        status: z.enum(AUTOMATION_PROPOSAL_STATUSES).optional().describe("Optional status filter"),
        limit: z.number().int().min(1).max(50).optional().describe("Number of proposals to return (default 10)"),
      }),
      handler: async (args) => {
        const proposals = listAutomationProposals(args.status, args.limit || 10);
        if (proposals.length === 0) {
          const scope = args.status ? ` with status '${args.status}'` : "";
          return `No automation proposals found${scope}.`;
        }
        const lines = proposals.map((proposal) => formatAutomationProposalSummary(proposal));
        return `Automation proposals:\n${lines.join("\n")}`;
      },
    }),

    defineTool("get_automation_proposal", {
      description:
        "Get the full details for one staged automation proposal, including any payload JSON and decision notes. " +
        "Use before approving, rejecting, or applying a proposal.",
      parameters: z.object({
        proposal_id: z.number().int().describe("Automation proposal ID"),
      }),
      handler: async (args) => {
        const proposal = getAutomationProposal(args.proposal_id);
        if (!proposal) {
          return `Automation proposal #${args.proposal_id} not found.`;
        }
        const details = proposal.details ? `\n\n<details>\n${proposal.details}\n</details>` : "";
        const payload = proposal.payloadJson ? `\n\n<payload_json>\n${proposal.payloadJson}\n</payload_json>` : "";
        const decision = proposal.decisionNote ? `\n\n<decision_note>\n${proposal.decisionNote}\n</decision_note>` : "";
        const result = proposal.resultNote ? `\n\n<result_note>\n${proposal.resultNote}\n</result_note>` : "";
        const source = proposal.sourceWorkflow ? `\nSource workflow: ${proposal.sourceWorkflow}` : "";
        const decided = proposal.decidedAt ? `\nDecided at: ${proposal.decidedAt}` : "";
        const completedLabel = proposal.status === "failed" ? "Failed at" : proposal.status === "applied" ? "Applied at" : "Completed at";
        const completed = proposal.completedAt ? `\n${completedLabel}: ${proposal.completedAt}` : "";
        return `Automation proposal #${proposal.id}\nStatus: ${proposal.status}\nTarget: ${proposal.kind}/${proposal.action}\nTitle: ${proposal.title}\nSummary: ${proposal.summary}${source}\nCreated: ${proposal.createdAt}${decided}${completed}${details}${payload}${decision}${result}`;
      },
    }),

    defineTool("approve_automation_proposal", {
      description:
        "Mark a staged automation proposal as approved after Jonas explicitly confirms it. " +
        "Use before executing the corresponding Todoist, email, file, or note mutation.",
      parameters: z.object({
        proposal_id: z.number().int().describe("Automation proposal ID"),
        note: z.string().optional().describe("Optional approval note or scope clarification"),
      }),
      handler: async (args) => {
        const updated = decideAutomationProposal(args.proposal_id, "approved", args.note);
        return updated
          ? `Automation proposal #${args.proposal_id} approved. You may now execute the approved action and then mark it applied or failed.`
          : `Automation proposal #${args.proposal_id} could not be approved. It may not exist or may already be decided.`;
      },
    }),

    defineTool("reject_automation_proposal", {
      description:
        "Reject a staged automation proposal when Jonas does not want the mutation executed. " +
        "Use to clear pending side effects without deleting the audit trail.",
      parameters: z.object({
        proposal_id: z.number().int().describe("Automation proposal ID"),
        note: z.string().optional().describe("Optional rejection note"),
      }),
      handler: async (args) => {
        const updated = decideAutomationProposal(args.proposal_id, "rejected", args.note);
        return updated
          ? `Automation proposal #${args.proposal_id} rejected.`
          : `Automation proposal #${args.proposal_id} could not be rejected. It may not exist or may already be decided.`;
      },
    }),

    defineTool("complete_automation_proposal", {
      description:
        "Mark an approved automation proposal as applied or failed after execution. " +
        "Use immediately after running the approved mutation so the queue stays truthful.",
      parameters: z.object({
        proposal_id: z.number().int().describe("Automation proposal ID"),
        outcome: z.enum(["applied", "failed"]).describe("Execution result"),
        note: z.string().optional().describe("Optional execution note or failure reason"),
      }),
      handler: async (args) => {
        const updated = completeAutomationProposal(args.proposal_id, args.outcome, args.note);
        return updated
          ? `Automation proposal #${args.proposal_id} marked ${args.outcome}.`
          : `Automation proposal #${args.proposal_id} could not be marked ${args.outcome}. It may not exist or may not be approved yet.`;
      },
    }),

    defineTool("remember", {
      description:
        "Save something to Max's long-term memory. Use when the user says 'remember that...', " +
        "states a preference, shares a fact about themselves, or mentions something important " +
        "that should be remembered across conversations. Also use proactively when you detect " +
        "important information worth persisting.",
      parameters: z.object({
        category: z.enum(["preference", "fact", "project", "person", "routine"])
          .describe("Category: preference (likes/dislikes/settings), fact (general knowledge), project (codebase/repo info), person (people info), routine (schedules/habits)"),
        content: z.string().describe("The thing to remember — a concise, self-contained statement"),
        source: z.enum(["user", "auto"]).optional().describe("'user' if explicitly asked to remember, 'auto' if Max detected it (default: 'user')"),
      }),
      handler: async (args) => {
        const id = addMemory(args.category, args.content, args.source || "user");
        return `Remembered (#${id}, ${args.category}): "${args.content}"`;
      },
    }),

    defineTool("record_inbox_triage_feedback", {
      description:
        "Persist a correction or durable preference for inbox triage. " +
        "Use when Jonas says an email should have been flagged, should not have been flagged, " +
        "or explains a stable rule like how to treat CC vs TO, executives, customers, or sender types.",
      parameters: z.object({
        kind: z.enum(["preference", "false_positive", "false_negative"])
          .describe("preference for durable heuristics, false_positive for wrongly flagged mail, false_negative for missed mail"),
        learning: z.string().describe("The durable lesson Max should apply in future inbox triage runs"),
        message_context: z.string().optional().describe("Optional sender/subject/time context for the corrected email"),
        reason: z.string().optional().describe("Why the previous triage outcome was wrong"),
        source: z.enum(["user", "auto"]).optional().describe("'user' for direct corrections, 'auto' for distilled patterns"),
      }),
      handler: async (args) => {
        const content = formatInboxTriageFeedbackMemory({
          kind: args.kind,
          learning: args.learning,
          messageContext: args.message_context,
          reason: args.reason,
        });
        const id = addMemory("preference", content, args.source || "user");
        return `Inbox triage feedback recorded (#${id}): ${content}`;
      },
    }),

    defineTool("list_inbox_triage_feedback", {
      description:
        "List stored inbox-triage preferences and correction history. " +
        "Use before triage runs and when the user wants to review or calibrate how Max thinks about email priority.",
      parameters: z.object({
        limit: z.number().int().min(1).max(20).optional().describe("How many feedback entries to return (default 10)"),
      }),
      handler: async (args) => {
        const results = getInboxTriageFeedback(args.limit || 10);
        if (results.length === 0) {
          return "No inbox-triage feedback has been recorded yet.";
        }
        const lines = results.map(
          (memory) => `• #${memory.id} ${memory.content} (${memory.source}, ${memory.created_at})`,
        );
        return `Inbox triage feedback:\n${lines.join("\n")}`;
      },
    }),

    defineTool("recall", {
      description:
        "Search Max's long-term memory for stored facts, preferences, or information. " +
        "Use when you need to look up something the user told you before, or when the user " +
        "asks 'do you remember...?' or 'what do you know about...?'",
      parameters: z.object({
        keyword: z.string().optional().describe("Search term to match against memory content"),
        category: z.enum(["preference", "fact", "project", "person", "routine"]).optional()
          .describe("Optional: filter by category"),
      }),
      handler: async (args) => {
        const results = searchMemories(args.keyword, args.category);
        if (results.length === 0) {
          return "No matching memories found.";
        }
        const lines = results.map(
          (m) => `• #${m.id} [${m.category}] ${m.content} (${m.source}, ${m.created_at})`
        );
        return `Found ${results.length} memory/memories:\n${lines.join("\n")}`;
      },
    }),

    defineTool("forget", {
      description:
        "Remove a specific memory from Max's long-term storage. Use when the user asks " +
        "to forget something, or when a memory is outdated/incorrect. Requires the memory ID " +
        "(use recall to find it first).",
      parameters: z.object({
        memory_id: z.number().int().describe("The memory ID to remove (from recall results)"),
      }),
      handler: async (args) => {
        const removed = removeMemory(args.memory_id);
        return removed
          ? `Memory #${args.memory_id} forgotten.`
          : `Memory #${args.memory_id} not found — it may have already been removed.`;
      },
    }),

    defineTool("restart_max", {
      description:
        "Restart the Max daemon process. Use when the user asks Max to restart himself, " +
        "or when a restart is needed to pick up configuration changes. " +
        "Spawns a new process and exits the current one.",
      parameters: z.object({
        reason: z.string().optional().describe("Optional reason for the restart"),
      }),
      handler: async (args) => {
        const reason = args.reason ? ` (${args.reason})` : "";
        // Dynamic import to avoid circular dependency
        const { restartDaemon } = await import("../daemon.js");
        // Schedule restart after returning the response
        setTimeout(() => {
          restartDaemon().catch((err) => {
            console.error("[max] Restart failed:", err);
          });
        }, 1000);
        return `Restarting Max${reason}. I'll be back in a few seconds.`;
      },
    }),
  ];
}

function formatAge(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

function parseSimpleYaml(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const idx = line.indexOf(": ");
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 2).trim();
      result[key] = value;
    }
  }
  return result;
}
