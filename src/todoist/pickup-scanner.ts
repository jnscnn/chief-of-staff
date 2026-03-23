import {
  listEntityCatalogRecords,
  listAutomationProposals,
  type EntityCatalogRecord,
} from "../store/db.js";
import {
  classifyTaskAction,
  filterActionableTasks,
  type TaskActionClassification,
  type TaskActionKind,
} from "./action-classifier.js";

export interface PickupCandidate {
  taskId: string;
  title: string;
  action: TaskActionKind;
  confidence: "high" | "medium" | "low";
  executionHint: string;
  reasons: string[];
  entityRecord: EntityCatalogRecord;
}

export interface PickupScanResult {
  scannedCount: number;
  actionableCount: number;
  candidates: PickupCandidate[];
  skippedInFlight: number;
}

export interface PickupScanOptions {
  limit?: number;
  minConfidence?: "high" | "medium" | "low";
  actions?: TaskActionKind[];
}

/**
 * Scan managed Todoist tasks in the entity catalog for work Max can
 * autonomously pick up (draft emails, create notes, enrich context).
 * Filters out tasks that already have active proposals in flight.
 */
export function scanForPickupCandidates(
  options: PickupScanOptions = {},
): PickupScanResult {
  const limit = options.limit ?? 20;

  // Fetch managed tasks from entity catalog
  const taskRecords = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: 500,
  });

  // Only consider managed tasks
  const managedTasks = taskRecords.filter(isManagedTask);

  // Classify all managed tasks
  const classifications = managedTasks.map(record => ({
    classification: classifyTaskAction(record),
    record,
  }));

  // Filter to actionable classifications
  const excludeActions: TaskActionKind[] = options.actions
    ? (["draft-email", "create-note", "enrich-context", "needs-human"] as TaskActionKind[])
      .filter(a => !options.actions!.includes(a))
    : ["needs-human"];

  const actionable = filterActionableTasks(
    classifications.map(c => c.classification),
    {
      minConfidence: options.minConfidence ?? "medium",
      excludeActions,
    },
  );

  // Build a lookup from taskId to record
  const classificationMap = new Map(
    classifications.map(c => [c.classification.taskId, c]),
  );

  // Find active proposals to exclude tasks already in flight
  const activeProposals = listAutomationProposals("pending", 200);
  const approvedProposals = listAutomationProposals("approved", 200);
  const inFlightTaskIds = new Set<string>();
  for (const proposal of [...activeProposals, ...approvedProposals]) {
    const taskId = extractProposalTaskId(proposal);
    if (taskId) inFlightTaskIds.add(taskId);
  }

  let skippedInFlight = 0;
  const candidates: PickupCandidate[] = [];

  for (const classification of actionable) {
    if (candidates.length >= limit) break;

    if (inFlightTaskIds.has(classification.taskId)) {
      skippedInFlight++;
      continue;
    }

    const entry = classificationMap.get(classification.taskId);
    if (!entry) continue;

    candidates.push({
      taskId: classification.taskId,
      title: classification.title,
      action: classification.action,
      confidence: classification.confidence,
      executionHint: classification.executionHint ?? describeAction(classification),
      reasons: classification.reasons,
      entityRecord: entry.record,
    });
  }

  return {
    scannedCount: managedTasks.length,
    actionableCount: actionable.length,
    candidates,
    skippedInFlight,
  };
}

/**
 * Format pickup candidates into a structured summary for the LLM to act on.
 */
export function formatPickupScanSummary(result: PickupScanResult): string {
  if (result.candidates.length === 0) {
    return `Scanned ${result.scannedCount} managed tasks. No actionable work for Max to pick up${result.skippedInFlight > 0 ? ` (${result.skippedInFlight} already in flight)` : ""}.`;
  }

  const lines: string[] = [
    `Scanned ${result.scannedCount} managed tasks. Found ${result.candidates.length} actionable candidate(s)${result.skippedInFlight > 0 ? ` (${result.skippedInFlight} skipped, already in flight)` : ""}:`,
    "",
  ];

  for (const candidate of result.candidates) {
    lines.push(`• [${candidate.action}] ${candidate.title} (${candidate.confidence} confidence)`);
    lines.push(`  Hint: ${candidate.executionHint}`);
  }

  return lines.join("\n");
}

function isManagedTask(record: EntityCatalogRecord): boolean {
  if (!record.metadataJson) return false;
  try {
    const metadata = JSON.parse(record.metadataJson) as {
      managedBy?: string;
      scopeClass?: string;
      workspaceScope?: string;
    };
    return metadata.managedBy === "max" && metadata.scopeClass === "managed";
  } catch {
    return false;
  }
}

function extractProposalTaskId(proposal: { payloadJson: string | null }): string | undefined {
  if (!proposal.payloadJson) return undefined;
  try {
    const payload = JSON.parse(proposal.payloadJson) as Record<string, unknown>;
    const task = (payload.task ?? payload.todoistTask ?? payload) as Record<string, unknown>;
    const id = task.id ?? task.taskId ?? task.task_id;
    return typeof id === "string" ? id : undefined;
  } catch {
    return undefined;
  }
}

function describeAction(classification: TaskActionClassification): string {
  switch (classification.action) {
    case "draft-email":
      return "Draft a follow-up email based on task context.";
    case "create-note":
      return "Create or update an Obsidian note to capture this work.";
    case "enrich-context":
      return "Update the task description with linked context.";
    default:
      return "Review and take appropriate action.";
  }
}
