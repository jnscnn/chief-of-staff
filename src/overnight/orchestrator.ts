import {
  detectCompoundRisks,
  refreshWorkPulse,
  refreshWorkstreamHealthSnapshots,
} from "../intelligence/index.js";
import { getDb, setState } from "../store/db.js";
import { discoverConnections } from "./connection-discoverer.js";
import { consolidateMemory } from "./memory-consolidator.js";
import { buildOvernightReport } from "./overnight-report.js";
import { detectStaleWork } from "./stale-work-detector.js";
import { prepareTomorrow } from "./tomorrow-prep.js";
import { consolidateVault } from "./vault-consolidator.js";
import { postprocessMeetingNotes } from "../obsidian/meeting-postprocess.js";
import { createTasksFromActionItems } from "../obsidian/action-item-tasks.js";
import {
  PHASE_TIME_BUDGETS_MS,
  type ConsolidationResult,
  type DiscoveryResult,
  type OvernightCycleResult,
  type OvernightCycleStatus,
  type OvernightPhase,
  type OvernightCycleRunRow,
  type OvernightReport,
  type PhaseResult,
  type StaleWorkDetectionResult,
  type TomorrowPrepResult,
  type VaultConsolidationResult,
} from "./types.js";

type PhaseExecutor = (runId: number, signal: AbortSignal) => Promise<Record<string, number>>;

const PHASE_ORDER: OvernightPhase[] = [
  "memory_consolidation",
  "connection_discovery",
  "intelligence_synthesis",
  "stale_work_detection",
  "tomorrow_prep",
  "vault_consolidation",
  "daily_note_processing",
  "report",
];

const PHASE_EXECUTORS: Partial<Record<OvernightPhase, PhaseExecutor>> = {
  memory_consolidation: async (runId, signal) => {
    const result = await consolidateMemory(runId, signal);
    return consolidationStatsToRecord(result);
  },
  connection_discovery: async (runId, signal) => {
    const result = await discoverConnections(runId, signal);
    return discoveryStatsToRecord(result);
  },
  intelligence_synthesis: async (runId, signal) => {
    throwIfAborted(signal);
    const workstreams = refreshWorkstreamHealthSnapshots();
    throwIfAborted(signal);
    const pulse = refreshWorkPulse();
    throwIfAborted(signal);
    const risks = detectCompoundRisks({ cycleRunId: runId });
    return intelligenceSynthesisStatsToRecord(workstreams.length, pulse.score, risks.length);
  },
  stale_work_detection: async (_runId, signal) => {
    const result = detectStaleWork(signal);
    return staleWorkStatsToRecord(result);
  },
  tomorrow_prep: async (runId, signal) => {
    const result = await prepareTomorrow(runId, signal);
    return tomorrowPrepStatsToRecord(result);
  },
  vault_consolidation: async (runId, signal) => {
    const result = await consolidateVault(runId, signal);
    return vaultConsolidationStatsToRecord(result);
  },
  daily_note_processing: async (_runId, signal) => {
    throwIfAborted(signal);
    const vaultPath = process.env.OBSIDIAN_VAULT_PATH ?? "";
    if (!vaultPath) {
      return {
        meetings_parsed: 0,
        meetings_with_content: 0,
        action_items: 0,
        decisions: 0,
        linked_people: 0,
        tasks_created: 0,
        tasks_skipped: 0,
      };
    }
    const result = await postprocessMeetingNotes(vaultPath);
    throwIfAborted(signal);
    const taskResults = await createTasksFromActionItems(result);
    return {
      meetings_parsed: result.meetingsParsed,
      meetings_with_content: result.meetingsWithContent,
      action_items: result.totalActionItems,
      decisions: result.totalDecisions,
      linked_people: result.linkedPeople.length,
      tasks_created: taskResults.created,
      tasks_skipped: taskResults.skipped,
    };
  },
};

export async function runOvernightCycle(): Promise<OvernightCycleResult> {
  const db = getDb();
  const startedAt = Date.now();
  const existingRun = db.prepare(`
    SELECT id, started_at, completed_at, status, phases_json, summary, stats_json
    FROM overnight_cycle_runs
    WHERE DATE(started_at) = DATE('now')
      AND status IN ('completed', 'partial')
    ORDER BY started_at DESC, id DESC
    LIMIT 1
  `).get() as OvernightCycleRunRow | undefined;

  if (existingRun) {
    return {
      runId: existingRun.id,
      status: existingRun.status === "running" ? "partial" : existingRun.status,
      phases: createSkippedPhases("Already ran today."),
      summary: existingRun.summary ?? "Overnight cycle already ran today.",
      durationMs: 0,
    };
  }

  const insertResult = db.prepare(`
    INSERT INTO overnight_cycle_runs (status, phases_json)
    VALUES ('running', '{}')
  `).run();
  const runId = Number(insertResult.lastInsertRowid);
  const phases = createSkippedPhases();

  try {
    for (const phase of PHASE_ORDER) {
      if (phase === "report") {
        continue;
      }
      const executor = PHASE_EXECUTORS[phase];
      if (!executor) {
        phases[phase] = {
          status: "skipped",
          durationMs: 0,
          stats: {},
          error: "Phase not implemented in Batch 1.",
        };
        continue;
      }

      phases[phase] = await executePhase(phase, runId, executor);
    }

    const reportOutcome = await executeReportPhase(runId, phases);
    phases.report = reportOutcome.phaseResult;

    const status = determineCycleStatus(phases);
    const summary = reportOutcome.report?.text ?? buildCycleSummary(status, phases);
    const durationMs = Date.now() - startedAt;

    if (reportOutcome.report) {
      setState("overnight_report", reportOutcome.report.text);
    }

    db.prepare(`
      UPDATE overnight_cycle_runs
      SET completed_at = CURRENT_TIMESTAMP,
          status = ?,
          phases_json = ?,
          summary = ?,
          stats_json = ?
      WHERE id = ?
    `).run(status, JSON.stringify(phases), summary, JSON.stringify(aggregateStats(phases)), runId);

    return {
      runId,
      status,
      phases,
      summary,
      durationMs,
    };
  } catch (error) {
    const summary = `Overnight cycle failed before completion: ${getErrorMessage(error)}`;
    db.prepare(`
      UPDATE overnight_cycle_runs
      SET completed_at = CURRENT_TIMESTAMP,
          status = 'failed',
          phases_json = ?,
          summary = ?,
          stats_json = ?
      WHERE id = ?
    `).run(JSON.stringify(phases), summary, JSON.stringify(aggregateStats(phases)), runId);

    return {
      runId,
      status: "failed",
      phases,
      summary,
      durationMs: Date.now() - startedAt,
    };
  }
}

async function executeReportPhase(
  runId: number,
  phases: Record<OvernightPhase, PhaseResult>,
): Promise<{ phaseResult: PhaseResult; report?: OvernightReport }> {
  const phaseStartedAt = Date.now();
  try {
    const report = buildOvernightReport({
      runId,
      status: determineCycleStatus({ ...phases, report: createPhaseResult("completed") }),
      phases,
      summary: "",
      durationMs: 0,
    });
    return {
      phaseResult: {
        status: "completed",
        durationMs: Date.now() - phaseStartedAt,
        stats: reportStatsToRecord(report),
      },
      report,
    };
  } catch (error) {
    return {
      phaseResult: {
        status: "failed",
        durationMs: Date.now() - phaseStartedAt,
        stats: {},
        error: getErrorMessage(error),
      },
    };
  }
}

async function executePhase(
  phase: OvernightPhase,
  runId: number,
  executor: PhaseExecutor,
): Promise<PhaseResult> {
  const phaseStartedAt = Date.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new Error(`${phase} exceeded its time budget.`));
  }, PHASE_TIME_BUDGETS_MS[phase]);

  try {
    const stats = await executor(runId, controller.signal);
    if (controller.signal.aborted) {
      return {
        status: "timeout",
        durationMs: Date.now() - phaseStartedAt,
        stats,
        error: getAbortMessage(controller.signal.reason),
      };
    }

    return {
      status: "completed",
      durationMs: Date.now() - phaseStartedAt,
      stats,
    };
  } catch (error) {
    return {
      status: isAbortError(error) || controller.signal.aborted ? "timeout" : "failed",
      durationMs: Date.now() - phaseStartedAt,
      stats: {},
      error: getErrorMessage(error),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

function createSkippedPhases(error?: string): Record<OvernightPhase, PhaseResult> {
    return {
      memory_consolidation: createPhaseResult("skipped", error),
      connection_discovery: createPhaseResult("skipped", error),
      intelligence_synthesis: createPhaseResult("skipped", error),
      stale_work_detection: createPhaseResult("skipped", error),
      tomorrow_prep: createPhaseResult("skipped", error),
      vault_consolidation: createPhaseResult("skipped", error),
      daily_note_processing: createPhaseResult("skipped", error),
      report: createPhaseResult("skipped", error),
  };
}

function createPhaseResult(status: PhaseResult["status"], error?: string): PhaseResult {
  return {
    status,
    durationMs: 0,
    stats: {},
    ...(error ? { error } : {}),
  };
}

function determineCycleStatus(phases: Record<OvernightPhase, PhaseResult>): OvernightCycleStatus {
  const statuses = PHASE_ORDER.map((phase) => phases[phase].status);
  const hasCompleted = statuses.includes("completed");
  const hasNonCompleted = statuses.some((status) => status !== "completed");
  const allFailed = statuses.every((status) => status === "failed" || status === "timeout");

  if (allFailed) {
    return "failed";
  }

  if (hasCompleted && !hasNonCompleted) {
    return "completed";
  }

  return "partial";
}

function buildCycleSummary(
  status: OvernightCycleStatus,
  phases: Record<OvernightPhase, PhaseResult>,
): string {
  const completed = PHASE_ORDER.filter((phase) => phases[phase].status === "completed").length;
  const timedOut = PHASE_ORDER.filter((phase) => phases[phase].status === "timeout").length;
  const failed = PHASE_ORDER.filter((phase) => phases[phase].status === "failed").length;
  const skipped = PHASE_ORDER.filter((phase) => phases[phase].status === "skipped").length;
  const stats = aggregateStats(phases);
  const memoryChanges = [
    stats.promoted ? `${stats.promoted} promoted` : undefined,
    stats.demoted ? `${stats.demoted} demoted` : undefined,
    stats.merged ? `${stats.merged} merged` : undefined,
    stats.summarized ? `${stats.summarized} summarized` : undefined,
  ].filter((value): value is string => Boolean(value));

  const suffix = [
    `${completed}/${PHASE_ORDER.length} phases completed`,
    failed > 0 ? `${failed} failed` : undefined,
    timedOut > 0 ? `${timedOut} timed out` : undefined,
    skipped > 0 ? `${skipped} skipped` : undefined,
    memoryChanges.length > 0 ? `memory: ${memoryChanges.join(", ")}` : undefined,
  ].filter((value): value is string => Boolean(value));

  return `Overnight cycle ${status}. ${suffix.join("; ")}`.trim();
}

function aggregateStats(phases: Record<OvernightPhase, PhaseResult>): Record<string, number> {
  const aggregated = new Map<string, number>();

  for (const phase of PHASE_ORDER) {
    for (const [key, value] of Object.entries(phases[phase].stats)) {
      aggregated.set(key, (aggregated.get(key) ?? 0) + value);
    }
  }

  return Object.fromEntries(aggregated);
}

function consolidationStatsToRecord(result: ConsolidationResult): Record<string, number> {
  return {
    promoted: result.promoted,
    demoted: result.demoted,
    merged: result.merged,
    summarized: result.summarized,
    reflectionsConsolidated: result.reflectionsConsolidated,
  };
}

function discoveryStatsToRecord(result: DiscoveryResult): Record<string, number> {
  return {
    insightsDiscovered: result.insights.length,
    topicClusters: result.topicClusters.length,
    topicBridges: result.insights.filter((insight) => insight.type === "topic_bridge").length,
    personClusters: result.insights.filter((insight) => insight.type === "person_cluster").length,
    workstreamLinks: result.insights.filter((insight) => insight.type === "workstream_link").length,
    risks: result.insights.filter((insight) => insight.type === "risk").length,
  };
}

function tomorrowPrepStatsToRecord(result: TomorrowPrepResult): Record<string, number> {
  return {
    meetingsPrepped: result.meetingsPrepped,
    tomorrowPrepRisks: result.risksFound,
    prepAttendees: result.totalAttendees,
  };
}

function intelligenceSynthesisStatsToRecord(
  workstreamsScored: number,
  pulseScore: number,
  risksDetected: number,
): Record<string, number> {
  return {
    workstreamsScored,
    pulseScore,
    risksDetected,
  };
}

function vaultConsolidationStatsToRecord(result: VaultConsolidationResult): Record<string, number> {
  return {
    linksSuggested: result.linksSuggested,
    notesUpdated: result.notesUpdated,
    orphansFound: result.orphansFound,
    interactionUpdates: result.interactionUpdates,
  };
}

function staleWorkStatsToRecord(result: StaleWorkDetectionResult): Record<string, number> {
  return {
    overdueCommitments: result.overdueCommitments,
    staleTodoistTasks: result.staleTodoistTasks,
    agingProposals: result.agingProposals,
  };
}

function reportStatsToRecord(result: OvernightReport): Record<string, number> {
  return {
    insightCount: result.insightCount,
    meetingsPrepped: result.meetingsPrepped,
    memoryChanges: result.memoryChanges,
    risksFound: result.risksFound,
  };
}

function getAbortMessage(reason: unknown): string {
  if (reason instanceof Error) {
    return reason.message;
  }

  return typeof reason === "string" ? reason : "Phase timed out.";
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw signal.reason instanceof Error ? signal.reason : new Error(getAbortMessage(signal.reason));
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return typeof error === "string" ? error : "Unknown error.";
}
