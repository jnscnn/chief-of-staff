import express from "express";
import type { Request, Response, NextFunction } from "express";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { randomBytes } from "crypto";
import { renderDashboardPage } from "./dashboard.js";
import { buildDashboardLivePayload, buildPeopleDetailData } from "./dashboard-data.js";
import { publishDashboardEvent, subscribeDashboardEvents } from "./dashboard-stream.js";
import {
  sendToOrchestrator,
  getWorkers,
  cancelCurrentMessage,
  getLastRouteResult,
  getLoadedMcpSnapshot,
  runScheduledWorkflow,
} from "../copilot/orchestrator.js";
import { sendPhoto, sendProactiveMessage, sendProactiveMessageWithMeta } from "../telegram/bot.js";
import { config, graphConfig, persistModel } from "../config.js";
import { getRouterConfig, updateRouterConfig } from "../copilot/router.js";
import {
  AUTOMATION_PROPOSAL_STATUSES,
  WORKFLOW_RUN_STATUSES,
  decideAutomationProposal,
  getAutomationProposal,
  getState,
  getWorkflowRun,
  listAutomationProposalEntities,
  listExecutionTraces,
  listAutomationProposals,
  listScheduledWorkflows,
  listWorkflowRuns,
  setScheduledWorkflowEnabled,
  searchMemories,
  createWorkflowRun,
  startWorkflowRun,
  completeWorkflowRun,
  failWorkflowRun,
  type AutomationProposalStatus,
} from "../store/db.js";
import { queueApprovedProposalExecution } from "../automation/execution.js";
import { logFeedback } from "../intelligence/learning-loop.js";
import { listSkills, removeSkill } from "../copilot/skills.js";
import { restartDaemon } from "../daemon.js";
import { API_TOKEN_PATH, ensureMaxHome } from "../paths.js";
import { parseWorkflowRunId, parseWorkflowRunStatus } from "../workflow-runs/observability.js";
import {
  AUTOPILOT_MODES,
  AUTOPILOT_MODE_SLUGS,
  getAutopilotModeDefinition,
  refreshChiefOfStaffScheduler,
  resolveAutopilotMode,
  type AutopilotModeSlug,
} from "../scheduler/index.js";
import { runOvernightCycle } from "../overnight/index.js";
import { sendDailyActionReview } from "../automation/daily-action-review.js";
import { isEdgeSessionAvailable, runGraphRefresh } from "../graph/index.js";
import { processGraphChanges } from "../graph/processing.js";
import { runHealthRefreshCycle, syncHealthToVault } from "../relationships/index.js";
import {
  getDecisions,
  getCommitments,
  generateStakeholderBriefing,
  type DecisionStatus,
  type CommitmentStatus,
} from "../store/stakeholder-memory.js";
import { getContacts, getAccounts } from "../store/work-context.js";
import { scanAndPersistStaleWork } from "../store/stale-work.js";
import type { StaleWorkSummary } from "../store/stale-work.js";

// Ensure token file exists (generate on first run)
let apiToken: string | null = null;
try {
  if (existsSync(API_TOKEN_PATH)) {
    apiToken = readFileSync(API_TOKEN_PATH, "utf-8").trim();
  } else {
    ensureMaxHome();
    apiToken = randomBytes(32).toString("hex");
    writeFileSync(API_TOKEN_PATH, apiToken, { mode: 0o600 });
  }
} catch (err) {
  console.error(`[auth] Failed to load/generate API token: ${err}`);
  process.exit(1);
}

const app = express();
app.use(express.json());

function getQueryToken(req: Request): string | undefined {
  const rawToken = Array.isArray(req.query.token) ? req.query.token[0] : req.query.token;
  return typeof rawToken === "string" && rawToken.length > 0 ? rawToken : undefined;
}

function isPublicPath(path: string): boolean {
  return path === "/" || path === "/dashboard" || path === "/status" || path === "/send-photo";
}

function isAuthorizedRequest(req: Request): boolean {
  if (!apiToken) {
    return true;
  }
  const auth = req.headers.authorization;
  if (auth === `Bearer ${apiToken}`) {
    return true;
  }
  return getQueryToken(req) === apiToken;
}

// Bearer token authentication middleware (skip /status health check)
app.use((req: Request, res: Response, next: NextFunction) => {
  if (isPublicPath(req.path) || isAuthorizedRequest(req)) {
    return next();
  }
  if (!apiToken) {
    return next();
  }
  if (!isAuthorizedRequest(req)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
});

// Active SSE connections
const sseClients = new Map<string, Response>();
const dashboardClients = new Map<string, Response>();
let connectionCounter = 0;

function writeDashboardEvent(res: Response, type: string, data: unknown): void {
  res.write(`event: ${type}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function writeDashboardSnapshot(type: string): void {
  if (dashboardClients.size === 0) {
    return;
  }
  const payload = buildDashboardLivePayload();
  for (const [, client] of dashboardClients) {
    writeDashboardEvent(client, type, payload);
  }
}

subscribeDashboardEvents((type) => {
  writeDashboardSnapshot(type);
});

// Health check
app.get("/status", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    workers: Array.from(getWorkers().values()).map((w) => ({
      name: w.name,
      workingDir: w.workingDir,
      status: w.status,
    })),
  });
});

app.get("/", (_req: Request, res: Response) => {
  res.redirect("/dashboard");
});

app.get("/dashboard", (_req: Request, res: Response) => {
  res.type("html").send(renderDashboardPage());
});

function parseProposalId(value: string | undefined): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  return Number(value);
}

function parseProposalStatus(value: unknown): AutomationProposalStatus | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  return AUTOMATION_PROPOSAL_STATUSES.includes(value as AutomationProposalStatus)
    ? (value as AutomationProposalStatus)
    : undefined;
}

function parsePositiveIntegerQuery(value: unknown): number | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    return null;
  }
  return Number(value);
}

function parseAutopilotMode(value: unknown): AutopilotModeSlug | undefined {
  if (typeof value !== "string" || value.length === 0) {
    return undefined;
  }
  return AUTOPILOT_MODE_SLUGS.includes(value as AutopilotModeSlug)
    ? (value as AutopilotModeSlug)
    : undefined;
}

function buildAutopilotState(): {
  currentMode: ReturnType<typeof resolveAutopilotMode>;
  modes: typeof AUTOPILOT_MODES;
  autoRoutingEnabled: boolean;
} {
  const workflows = listScheduledWorkflows();
  const routerConfig = getRouterConfig();
  return {
    currentMode: resolveAutopilotMode({
      workflows,
      autoRoutingEnabled: routerConfig.enabled,
    }),
    modes: AUTOPILOT_MODES,
    autoRoutingEnabled: routerConfig.enabled,
  };
}

// List worker sessions
app.get("/sessions", (_req: Request, res: Response) => {
  const workers = Array.from(getWorkers().values()).map((w) => ({
    name: w.name,
    workingDir: w.workingDir,
    status: w.status,
    lastOutput: w.lastOutput?.slice(0, 500),
  }));
  res.json(workers);
});

app.get("/dashboard/bootstrap", (_req: Request, res: Response) => {
  const livePayload = buildDashboardLivePayload();
  const workers = Array.from(getWorkers().values()).map((worker) => ({
    name: worker.name,
    workingDir: worker.workingDir,
    status: worker.status,
    lastOutput: worker.lastOutput?.slice(0, 500),
  }));
  const routerConfig = getRouterConfig();
  const lastRoute = getLastRouteResult();
  const snapshot = getLoadedMcpSnapshot();
  const uptimeSeconds = Math.floor(process.uptime());
  const edgeAvailable = isEdgeSessionAvailable();
  const edgeState = !graphConfig.isConfigured
    ? "warn"
    : graphConfig.authMode === "edge-session"
      ? (edgeAvailable ? "good" : "bad")
      : (edgeAvailable ? "good" : "info");
  const edgeLabel = !graphConfig.isConfigured
    ? "Graph offline"
    : graphConfig.authMode === "edge-session"
      ? (edgeAvailable ? "Edge session healthy" : "Edge session unavailable")
      : (edgeAvailable ? "Edge fallback ready" : "PKCE mode");

  res.json({
    status: {
      status: "ok",
      uptimeSeconds,
      startedAt: new Date(Date.now() - uptimeSeconds * 1000).toISOString(),
      edgeSession: {
        authMode: graphConfig.authMode,
        available: edgeAvailable,
        state: edgeState,
        label: edgeLabel,
      },
      workers: workers.map((worker) => ({
        name: worker.name,
        workingDir: worker.workingDir,
        status: worker.status,
      })),
    },
    sessions: workers,
    model: { model: config.copilotModel },
    auto: {
      ...routerConfig,
      currentModel: config.copilotModel,
      lastRoute: lastRoute || null,
    },
    autopilot: buildAutopilotState(),
    mcp: snapshot ?? {
      loadedAt: null,
      count: 0,
      servers: [],
    },
    workflows: livePayload.workflows,
    proposals: livePayload.proposals,
    decisionHistory: livePayload.decisionHistory,
    runs: livePayload.runs,
    skills: listSkills(),
    today: livePayload.today,
    context: livePayload.context,
    people: livePayload.people,
    generatedAt: livePayload.generatedAt,
  });
});

app.get("/dashboard/people/:id", (req: Request, res: Response) => {
  const contactId = Number(req.params.id);
  if (!Number.isInteger(contactId) || contactId <= 0) {
    res.status(400).json({ error: "Contact ID must be a positive integer." });
    return;
  }

  const detail = buildPeopleDetailData(contactId);
  if (!detail) {
    res.status(404).json({ error: `Contact #${contactId} not found.` });
    return;
  }

  res.json(detail);
});

// Decision timeline: enriched proposal + run events for the causal-chain view
app.get("/dashboard/timeline", (_req: Request, res: Response) => {
  const proposals = listAutomationProposals(undefined, 30);
  const runs = listWorkflowRuns({ limit: 20 });

  interface TimelineEvent {
    timestamp: string;
    kind: string;
    event: string;
    title: string;
    detail: string;
    refKind: string;
    refId: number;
    status?: string;
    entities?: Array<{ entityType: string; title: string | null; sourceSystem: string }>;
  }

  const events: TimelineEvent[] = [];

  for (const p of proposals) {
    const entities = listAutomationProposalEntities(p.id);
    const entitySummary = entities.length > 0
      ? entities.slice(0, 3).map((e) => ({
          entityType: e.entityType,
          title: e.title,
          sourceSystem: e.sourceSystem,
        }))
      : undefined;

    events.push({
      timestamp: p.createdAt,
      kind: "proposal",
      event: "created",
      title: p.title,
      detail: p.summary,
      refKind: "proposal",
      refId: p.id,
      status: p.status,
      entities: entitySummary,
    });

    if (p.decidedAt) {
      events.push({
        timestamp: p.decidedAt,
        kind: "decision",
        event: p.status === "rejected" ? "rejected" : "approved",
        title: p.title,
        detail: p.decisionNote || "",
        refKind: "proposal",
        refId: p.id,
        status: p.status,
      });
    }

    if (p.executionStartedAt) {
      events.push({
        timestamp: p.executionStartedAt,
        kind: "execution",
        event: "started",
        title: p.title,
        detail: "Execution started",
        refKind: "proposal",
        refId: p.id,
        status: p.status,
      });
    }

    if (p.completedAt && (p.status === "applied" || p.status === "failed" || p.status === "expired")) {
      events.push({
        timestamp: p.completedAt,
        kind: "outcome",
        event: p.status,
        title: p.title,
        detail: p.resultNote || (p.status === "applied" ? "Applied" : p.status === "expired" ? "Expired" : "Failed"),
        refKind: "proposal",
        refId: p.id,
        status: p.status,
      });
    }
  }

  for (const r of runs) {
    if (r.startedAt) {
      events.push({
        timestamp: r.startedAt,
        kind: "workflow",
        event: "started",
        title: r.workflowSlug,
        detail: r.triggerKind + " run",
        refKind: "run",
        refId: r.id,
        status: r.status,
      });
    }
    if (r.completedAt) {
      events.push({
        timestamp: r.completedAt,
        kind: "workflow",
        event: r.status === "failed" ? "failed" : "completed",
        title: r.workflowSlug,
        detail: r.errorMessage || r.resultSummary || "",
        refKind: "run",
        refId: r.id,
        status: r.status,
      });
    }
  }

  events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  res.json({ events: events.slice(0, 50) });
});

// List MCP servers loaded for the current session
app.get("/mcp", (_req: Request, res: Response) => {
  const snapshot = getLoadedMcpSnapshot();
  res.json(snapshot ?? {
    loadedAt: null,
    count: 0,
    servers: [],
  });
});

app.get("/models", async (_req: Request, res: Response) => {
  try {
    const { getClient } = await import("../copilot/client.js");
    const client = await getClient();
    const models = await client.listModels();
    res.json({
      current: config.copilotModel,
      models: models.map((model) => ({
        id: model.id,
        name: model.name,
      })),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

// SSE stream for real-time responses
app.get("/stream", (req: Request, res: Response) => {
  const connectionId = `tui-${++connectionCounter}`;

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.write(`data: ${JSON.stringify({ type: "connected", connectionId })}\n\n`);

  sseClients.set(connectionId, res);

  // Heartbeat to keep connection alive
  const heartbeat = setInterval(() => {
    res.write(`:ping\n\n`);
  }, 20_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    sseClients.delete(connectionId);
  });
});

app.get("/stream/dashboard", (req: Request, res: Response) => {
  const connectionId = `dash-${++connectionCounter}`;

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  writeDashboardEvent(res, "connected", {
    connectionId,
    generatedAt: new Date().toISOString(),
  });
  writeDashboardEvent(res, "health_update", buildDashboardLivePayload());

  dashboardClients.set(connectionId, res);

  const heartbeat = setInterval(() => {
    res.write(`:ping\n\n`);
  }, 20_000);

  res.flushHeaders?.();

  req.on("close", () => {
    clearInterval(heartbeat);
    dashboardClients.delete(connectionId);
  });
});

// Send a message to the orchestrator
app.post("/message", (req: Request, res: Response) => {
  const { prompt, connectionId } = req.body as { prompt?: string; connectionId?: string };

  if (!prompt || typeof prompt !== "string") {
    res.status(400).json({ error: "Missing 'prompt' in request body" });
    return;
  }

  if (!connectionId || !sseClients.has(connectionId)) {
    res.status(400).json({ error: "Missing or invalid 'connectionId'. Connect to /stream first." });
    return;
  }

  sendToOrchestrator(
    prompt,
    { type: "tui", connectionId },
    (text: string, done: boolean) => {
      const sseRes = sseClients.get(connectionId);
      if (sseRes) {
        const event: Record<string, unknown> = {
          type: done ? "message" : "delta",
          content: text,
        };
        if (done) {
          const routeResult = getLastRouteResult();
          if (routeResult) {
            event.route = {
              model: routeResult.model,
              routerMode: routeResult.routerMode,
              tier: routeResult.tier,
              ...(routeResult.overrideName ? { overrideName: routeResult.overrideName } : {}),
            };
          }
        }
        sseRes.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    }
  );

  res.json({ status: "queued" });
});

// Cancel the current in-flight message
app.post("/cancel", async (_req: Request, res: Response) => {
  const cancelled = await cancelCurrentMessage();
  // Notify all SSE clients that the message was cancelled
  for (const [, sseRes] of sseClients) {
    sseRes.write(
      `data: ${JSON.stringify({ type: "cancelled" })}\n\n`
    );
  }
  res.json({ status: "ok", cancelled });
});

// Get or switch model
app.get("/model", (_req: Request, res: Response) => {
  res.json({ model: config.copilotModel });
});
app.post("/model", async (req: Request, res: Response) => {
  const { model } = req.body as { model?: string };
  if (!model || typeof model !== "string") {
    res.status(400).json({ error: "Missing 'model' in request body" });
    return;
  }
  // Validate against available models before persisting
  try {
    const { getClient } = await import("../copilot/client.js");
    const client = await getClient();
    const models = await client.listModels();
    const match = models.find((m) => m.id === model);
    if (!match) {
      const suggestions = models
        .filter((m) => m.id.includes(model) || m.id.toLowerCase().includes(model.toLowerCase()))
        .map((m) => m.id);
      const hint = suggestions.length > 0 ? ` Did you mean: ${suggestions.join(", ")}?` : "";
      res.status(400).json({ error: `Model '${model}' not found.${hint}` });
      return;
    }
  } catch {
    // If we can't validate (client not ready), allow the switch — it'll fail on next message if wrong
  }
  const previous = config.copilotModel;
  config.copilotModel = model;
  persistModel(model);
  res.json({ previous, current: model });
});

// Get auto-routing config
app.get("/auto", (_req: Request, res: Response) => {
  const routerConfig = getRouterConfig();
  const lastRoute = getLastRouteResult();
  res.json({
    ...routerConfig,
    currentModel: config.copilotModel,
    lastRoute: lastRoute || null,
  });
});

// Update auto-routing config
app.post("/auto", (req: Request, res: Response) => {
  const body = req.body as Partial<{
    enabled: boolean;
    tierModels: Record<string, string>;
    cooldownMessages: number;
  }>;

  const updated = updateRouterConfig(body);
  console.log(`[max] Auto-routing ${updated.enabled ? "enabled" : "disabled"}`);
  broadcastDashboardEvent("workflow_update", {
    autoRoutingEnabled: updated.enabled,
  });

  res.json(updated);
});

// List memories
app.get("/memory", (_req: Request, res: Response) => {
  const memories = searchMemories(undefined, undefined, 100);
  res.json(memories);
});

app.get("/workflows", (_req: Request, res: Response) => {
  res.json(listScheduledWorkflows());
});

app.post("/workflows/:slug", (req: Request, res: Response) => {
  const slug = Array.isArray(req.params.slug) ? req.params.slug[0] : req.params.slug;
  const { enabled } = req.body as { enabled?: unknown };
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "Body must include boolean 'enabled'." });
    return;
  }

  const updated = setScheduledWorkflowEnabled(slug, enabled);
  if (!updated) {
    res.status(404).json({ error: `No scheduled workflow named '${slug}' was found.` });
    return;
  }

  refreshChiefOfStaffScheduler();
  broadcastDashboardEvent("workflow_update", {
    workflow: slug,
    enabled,
  });
  res.json({
    ok: true,
    workflow: listScheduledWorkflows().find((workflow) => workflow.slug === slug) ?? null,
  });
});

/** Format the stale work summary as a coworker-tone Telegram nudge. Returns null if nothing is stale. */
function formatAgingReminderForApi(data: StaleWorkSummary): string | null {
  const items: Array<{ score: number; line: string }> = [];
  for (const c of data.overdueCommitments) {
    const deadline = c.deadline ? ` (was due ${c.deadline})` : "";
    items.push({ score: c.priorityScore, line: `• ${c.priorityBand.toUpperCase()} P=${c.priorityScore} · Commitment: ${c.commitment}${deadline}` });
  }
  for (const t of data.staleTasks) {
    items.push({ score: t.priorityScore, line: `• ${t.priorityBand.toUpperCase()} P=${t.priorityScore} · Task idle ${t.ageDays}d: ${t.title}` });
  }
  for (const p of data.agingProposals) {
    items.push({ score: p.priorityScore, line: `• ${p.priorityBand.toUpperCase()} P=${p.priorityScore} · Proposal waiting ${p.ageDays}d: ${p.title}` });
  }
  if (items.length === 0) return null;
  const ordered = items.sort((left, right) => right.score - left.score);
  const count = ordered.length;
  const noun = count === 1 ? "item is" : "items are";
  return `Hey, ${count} ${noun} getting old — want me to follow up or close them?\n\n${ordered.map((item) => item.line).join("\n")}`;
}

app.post("/workflows/:slug/run", (req: Request, res: Response) => {
  const slug = Array.isArray(req.params.slug) ? req.params.slug[0] : req.params.slug;
  const workflow = listScheduledWorkflows().find((entry) => entry.slug === slug);
  if (!workflow) {
    res.status(404).json({ error: `No scheduled workflow named '${slug}' was found.` });
    return;
  }

  const runId = createWorkflowRun({
    workflowSlug: workflow.slug,
    triggerKind: "manual",
  });
  startWorkflowRun(runId, {
    startedAt: new Date().toISOString(),
    resultSummary: "Manual workflow run requested from the dashboard.",
  });

  if (workflow.slug === "overnight-consolidation") {
    void runOvernightCycle()
      .then((result) => {
        completeWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          resultSummary: result.summary,
        });
      })
      .catch((err) => {
        failWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
      });
  } else if (workflow.slug === "graph-refresh") {
    void runGraphRefresh()
      .then(async (changes) => {
        await processGraphChanges(changes);
        completeWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          resultSummary: `Graph refresh completed with ${changes.length} change(s).`,
        });
      })
      .catch((err) => {
        failWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
      });
  } else if (workflow.slug === "health-refresh") {
    void Promise.resolve()
      .then(() => {
        const scored = runHealthRefreshCycle();
        completeWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          resultSummary: `Relationship health refresh completed for ${scored} contact(s).`,
        });
      })
      .catch((err) => {
        failWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
      });
  } else if (workflow.slug === "people-notes-sync") {
    void syncHealthToVault()
      .then((updated) => {
        completeWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          resultSummary: `People note health sync updated ${updated} note(s).`,
        });
      })
      .catch((err) => {
        failWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
      });
  } else if (workflow.slug === "vault-health-check") {
    void import("../obsidian/index.js")
      .then(({ toolRunVaultHealthCheck }) => toolRunVaultHealthCheck())
      .then(() => {
        completeWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          resultSummary: "Vault health check completed successfully.",
        });
      })
      .catch((err) => {
        failWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
      });
  } else if (workflow.slug === "daily-meeting-prep") {
    void import("../obsidian/index.js")
      .then(({ prepareDailyMeetingSections }) =>
        prepareDailyMeetingSections(process.env.OBSIDIAN_VAULT_PATH ?? ""),
      )
      .then((result) => {
        completeWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          resultSummary: `Daily meeting prep completed: ${result.meetingCount} meeting(s) prepared.`,
        });
      })
      .catch((err) => {
        failWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
      });
  } else if (workflow.slug === "daily-action-review") {
    void Promise.resolve()
      .then(async () => {
        const result = await sendDailyActionReview((text) => sendProactiveMessageWithMeta(text, undefined, {
          userInitiated: true,
        }));
        completeWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          resultSummary: result.summary,
        });
      })
      .catch((err) => {
        failWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
      });
  } else if (workflow.slug === "context-refresh") {
    // Native pre-step: scan stale tasks and persist to max_state
    try {
      const staleResult = scanAndPersistStaleWork();
      console.log(`[max] Stale work scan: ${staleResult.summary}`);
    } catch (err) {
      console.error("[max] Stale work scan failed (continuing with LLM refresh):", err);
    }
    void runScheduledWorkflow(workflow.slug, workflow.prompt, { runId }).catch((err) => {
      console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
    });
  } else if (workflow.slug === "aging-reminders") {
    // Native workflow: read stale_work_summary and send Telegram nudge (C5)
    // Manual trigger ignores the day-of-week gate
    void Promise.resolve()
      .then(async () => {
        const raw = getState("stale_work_summary");
        let message: string | null = null;
        if (raw) {
          try {
            message = formatAgingReminderForApi(JSON.parse(raw) as StaleWorkSummary);
          } catch {
            console.warn("[max] Failed to parse stale_work_summary state.");
          }
        }
        if (message) {
          await sendProactiveMessage(message, undefined, { userInitiated: true }).catch(() => {});
        }
        completeWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          resultSummary: message ? "Sent aging work reminder via Telegram." : "Nothing stale — skipped silently.",
        });
      })
      .catch((err) => {
        failWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
      });
  } else if (workflow.slug === "weekly-review") {
    void runScheduledWorkflow(workflow.slug, workflow.prompt, {
      runId,
      finalizeFailure: false,
      suppressSuccessPersistence: true,
      suppressNotification: true,
    })
      .then(async (reviewText) => {
        const { writeWeeklyReviewToCurrentDailyNote } = await import("../obsidian/index.js");
        const noteResult = await writeWeeklyReviewToCurrentDailyNote(reviewText);
        if (noteResult.status !== "written") {
          const errorMessage = "error" in noteResult
            ? noteResult.error
            : `Weekly review daily-note write returned '${noteResult.status}'.`;
          throw new Error(errorMessage);
        }
        await sendProactiveMessage(reviewText);
        completeWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          resultSummary: `Weekly review sent via Telegram and written to ${noteResult.path}.`,
        });
      })
      .catch((err) => {
        failWorkflowRun(runId, {
          completedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
      });
  } else {
    void runScheduledWorkflow(workflow.slug, workflow.prompt, { runId }).catch((err) => {
      console.error(`[max] Manual workflow '${workflow.slug}' failed:`, err);
    });
  }

  res.json({
    ok: true,
    workflow: workflow.slug,
    runId,
    status: "queued",
  });
});

app.get("/autopilot", (_req: Request, res: Response) => {
  res.json(buildAutopilotState());
});

app.post("/autopilot", (req: Request, res: Response) => {
  const mode = parseAutopilotMode((req.body as { mode?: unknown }).mode);
  if (!mode) {
    res.status(400).json({
      error: `Mode must be one of: ${AUTOPILOT_MODE_SLUGS.join(", ")}.`,
    });
    return;
  }

  const definition = getAutopilotModeDefinition(mode);
  const workflows = listScheduledWorkflows();
  for (const workflow of workflows) {
    setScheduledWorkflowEnabled(workflow.slug, definition.workflowSlugs.includes(workflow.slug));
  }
  updateRouterConfig({ enabled: definition.autoRoutingEnabled });
  refreshChiefOfStaffScheduler();
  broadcastDashboardEvent("workflow_update", {
    mode: definition.slug,
  });

  res.json({
    ok: true,
    appliedMode: definition.slug,
    autopilot: buildAutopilotState(),
    workflows: listScheduledWorkflows(),
  });
});

// List automation proposals
app.get("/proposals", (req: Request, res: Response) => {
  const rawStatus = Array.isArray(req.query.status) ? req.query.status[0] : req.query.status;
  const status = parseProposalStatus(rawStatus);
  if (rawStatus !== undefined && status === undefined) {
    res.status(400).json({
      error: `Invalid proposal status '${rawStatus}'. Expected one of: ${AUTOMATION_PROPOSAL_STATUSES.join(", ")}.`,
    });
    return;
  }
  res.json(listAutomationProposals(status, 50));
});

// Get one automation proposal
app.get("/proposals/:id", (req: Request, res: Response) => {
  const id = parseProposalId(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  if (id === null) {
    res.status(400).json({ error: "Proposal ID must be a positive integer." });
    return;
  }

  const proposal = getAutomationProposal(id);
  if (!proposal) {
    res.status(404).json({ error: `Automation proposal #${id} not found.` });
    return;
  }

  res.json({
    ...proposal,
    entities: listAutomationProposalEntities(id),
    traces: listExecutionTraces({ proposalId: id, limit: 12 }),
  });
});

// Approve or reject an automation proposal
app.post("/proposals/:id/decision", (req: Request, res: Response) => {
  const id = parseProposalId(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  if (id === null) {
    res.status(400).json({ error: "Proposal ID must be a positive integer." });
    return;
  }

  const { decision, note } = req.body as { decision?: unknown; note?: unknown };
  if (decision !== "approved" && decision !== "rejected") {
    res.status(400).json({ error: "Decision must be 'approved' or 'rejected'." });
    return;
  }
  if (note !== undefined && typeof note !== "string") {
    res.status(400).json({ error: "Decision note must be a string when provided." });
    return;
  }

  const proposal = getAutomationProposal(id);
  if (!proposal) {
    res.status(404).json({ error: `Automation proposal #${id} not found.` });
    return;
  }
  if (proposal.status !== "pending") {
    res.status(409).json({ error: `Automation proposal #${id} is already ${proposal.status}.` });
    return;
  }

  const decided = decideAutomationProposal(id, decision, note);
  if (!decided) {
    res.status(409).json({ error: `Automation proposal #${id} could not be updated.` });
    return;
  }
  logFeedback(`proposal:${proposal.kind}`, String(id), decision);

  if (decision === "approved") {
    queueApprovedProposalExecution(
      id,
      () => (prompt) => sendToOrchestrator(prompt, { type: "background" }, () => {}),
    );
  }

  res.json({
    ok: true,
    proposalId: id,
    status: decision,
    ...(decision === "approved" ? { execution: "queued" } : {}),
  });
});

// List workflow runs
app.get("/runs", (req: Request, res: Response) => {
  const rawStatus = Array.isArray(req.query.status) ? req.query.status[0] : req.query.status;
  const status = parseWorkflowRunStatus(rawStatus);
  if (rawStatus !== undefined && status === undefined) {
    res.status(400).json({
      error: `Invalid workflow run status '${rawStatus}'. Expected one of: ${WORKFLOW_RUN_STATUSES.join(", ")}.`,
    });
    return;
  }

  const workflowParam = req.query.workflow ?? req.query.workflowSlug;
  const rawWorkflowSlug = Array.isArray(workflowParam) ? workflowParam[0] : workflowParam;
  const workflowSlug = typeof rawWorkflowSlug === "string" && rawWorkflowSlug.trim().length > 0
    ? rawWorkflowSlug.trim()
    : undefined;

  const rawLimit = Array.isArray(req.query.limit) ? req.query.limit[0] : req.query.limit;
  const parsedLimit = parsePositiveIntegerQuery(rawLimit);
  if (rawLimit !== undefined && parsedLimit === null) {
    res.status(400).json({ error: "Workflow run limit must be a positive integer." });
    return;
  }
  const limit = parsedLimit ?? undefined;

  res.json(listWorkflowRuns({
    workflowSlug,
    status,
    limit,
  }));
});

// Get one workflow run
app.get("/runs/:id", (req: Request, res: Response) => {
  const id = parseWorkflowRunId(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  if (id === null) {
    res.status(400).json({ error: "Workflow run ID must be a positive integer." });
    return;
  }

  const run = getWorkflowRun(id);
  if (!run) {
    res.status(404).json({ error: `Workflow run #${id} not found.` });
    return;
  }

  res.json({
    ...run,
    traces: listExecutionTraces({ workflowRunId: id, limit: 12 }),
  });
});

// List skills
app.get("/skills", (_req: Request, res: Response) => {
  const skills = listSkills();
  res.json(skills);
});

// Remove a local skill
app.delete("/skills/:slug", (req: Request, res: Response) => {
  const slug = Array.isArray(req.params.slug) ? req.params.slug[0] : req.params.slug;
  const result = removeSkill(slug);
  if (!result.ok) {
    res.status(400).json({ error: result.message });
  } else {
    res.json({ ok: true, message: result.message });
  }
});

// Restart daemon
app.post("/restart", (_req: Request, res: Response) => {
  res.json({ status: "restarting" });
  setTimeout(() => {
    restartDaemon().catch((err) => {
      console.error("[max] Restart failed:", err);
    });
  }, 500);
});

// Send a photo to Telegram (protected by bearer token auth middleware)
app.post("/send-photo", async (req: Request, res: Response) => {
  const { photo, caption } = req.body as { photo?: string; caption?: string };

  if (!photo || typeof photo !== "string") {
    res.status(400).json({ error: "Missing 'photo' (file path or URL) in request body" });
    return;
  }

  try {
    await sendPhoto(photo, caption);
    res.json({ status: "sent" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ─── Stakeholder Memory API ──────────────────────────────────────────────────

app.get("/api/stakeholders/decisions", (req: Request, res: Response) => {
  const contactId = req.query.contact_id ? Number(req.query.contact_id) : undefined;
  const accountId = req.query.account_id ? Number(req.query.account_id) : undefined;
  const status = req.query.status as DecisionStatus | undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 30;

  const decisions = getDecisions({ contact_id: contactId, account_id: accountId, status, limit });

  // Enrich with contact/account names
  const contacts = getContacts({ limit: 500 });
  const accounts = getAccounts({ limit: 500 });
  const contactMap = new Map(contacts.map((c) => [c.id, c]));
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  const enriched = decisions.map((d) => ({
    ...d,
    contact_name: d.contact_id ? contactMap.get(d.contact_id)?.name ?? null : null,
    account_name: d.account_id ? accountMap.get(d.account_id)?.name ?? null : null,
  }));

  res.json({ decisions: enriched });
});

app.get("/api/stakeholders/commitments", (req: Request, res: Response) => {
  const contactId = req.query.contact_id ? Number(req.query.contact_id) : undefined;
  const accountId = req.query.account_id ? Number(req.query.account_id) : undefined;
  const status = req.query.status as CommitmentStatus | undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 50;

  const commitments = getCommitments({ contact_id: contactId, account_id: accountId, status, limit });

  const contacts = getContacts({ limit: 500 });
  const accounts = getAccounts({ limit: 500 });
  const contactMap = new Map(contacts.map((c) => [c.id, c]));
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  const enriched = commitments.map((c) => ({
    ...c,
    contact_name: c.contact_id ? contactMap.get(c.contact_id)?.name ?? null : null,
    account_name: c.account_id ? accountMap.get(c.account_id)?.name ?? null : null,
  }));

  res.json({ commitments: enriched });
});

app.get("/api/stakeholders/briefing/:contactId", (req: Request, res: Response) => {
  const contactId = Number(req.params.contactId);
  if (Number.isNaN(contactId)) {
    res.status(400).json({ error: "Invalid contact ID" });
    return;
  }

  const briefing = generateStakeholderBriefing({ contact_id: contactId });
  if (!briefing) {
    res.status(404).json({ error: "Contact not found" });
    return;
  }

  res.json(briefing);
});

export function startApiServer(): Promise<void> {
  return new Promise((resolve, reject) => {
    const server = app.listen(config.apiPort, "127.0.0.1", () => {
      console.log(`[max] HTTP API listening on http://127.0.0.1:${config.apiPort}`);
      resolve();
    });
    server.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") {
        reject(new Error(`Port ${config.apiPort} is already in use. Is another Max instance running?`));
      } else {
        reject(err);
      }
    });
  });
}

/** Broadcast a proactive message to all connected SSE clients (for background task completions). */
export function broadcastToSSE(text: string): void {
  for (const [, res] of sseClients) {
    res.write(
      `data: ${JSON.stringify({ type: "message", content: text })}\n\n`
    );
  }
}

export function broadcastDashboardEvent(type: string, data: unknown): void {
  publishDashboardEvent(type, data);
}
