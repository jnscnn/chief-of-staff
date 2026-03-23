import {
  getAutomationProposal,
  listAutomationProposalEntities,
  createAutomationProposal,
  appendExecutionTrace,
  decideAutomationProposal,
  type AutomationProposalRecord,
  type AutomationProposalEntityRecord,
  type EntityCatalogRecord,
} from "../store/db.js";
import { checkAndFulfillCommitments, recordDecision } from "../store/stakeholder-memory.js";

export interface CompletionFeedbackResult {
  proposalId: number;
  feedbackActions: CompletionFeedbackAction[];
}

export interface CompletionFeedbackAction {
  kind: "update-task-description" | "stage-task-complete" | "link-artifact";
  targetTaskId: string;
  targetTaskTitle: string;
  artifactSummary: string;
  proposalId?: number;
  scopeClass?: string;
}

export interface CompletionFeedbackOptions {
  autoStageDescriptionUpdate?: boolean;
}

/**
 * After a proposal is applied, check for related Todoist tasks and produce
 * feedback actions that close the loop (update description, link artifact,
 * or stage task completion).
 */
export function analyzeCompletionFeedback(
  proposalId: number,
  options: CompletionFeedbackOptions = {},
): CompletionFeedbackResult {
  const proposal = getAutomationProposal(proposalId);
  if (!proposal || proposal.status !== "applied") {
    return { proposalId, feedbackActions: [] };
  }

  const entities = listAutomationProposalEntities(proposalId);
  if (entities.length === 0) {
    return { proposalId, feedbackActions: [] };
  }

  const feedbackActions: CompletionFeedbackAction[] = [];

  // Find source tasks that originated this proposal
  const sourceTasks = findSourceTasks(entities);
  if (sourceTasks.length === 0) {
    return { proposalId, feedbackActions };
  }

  const artifactSummary = buildArtifactSummary(proposal);

  for (const sourceTask of sourceTasks) {
    const taskMetadata = parseTaskMetadata(sourceTask);

    // Link artifact back to source task
    feedbackActions.push({
      kind: "link-artifact",
      targetTaskId: extractSourceId(sourceTask),
      targetTaskTitle: sourceTask.title ?? sourceTask.canonicalId,
      artifactSummary,
      scopeClass: taskMetadata?.scopeClass,
    });

    // If this was an email draft for a follow-up task, update the task description
    if (proposal.kind === "email" && proposal.status === "applied") {
      feedbackActions.push({
        kind: "update-task-description",
        targetTaskId: extractSourceId(sourceTask),
        targetTaskTitle: sourceTask.title ?? sourceTask.canonicalId,
        artifactSummary: `Email draft created: ${proposal.title}`,
        scopeClass: taskMetadata?.scopeClass,
      });
    }

    // If this was a note creation for a task, update the task description
    if (proposal.kind === "notes" && proposal.status === "applied") {
      feedbackActions.push({
        kind: "update-task-description",
        targetTaskId: extractSourceId(sourceTask),
        targetTaskTitle: sourceTask.title ?? sourceTask.canonicalId,
        artifactSummary: `Note created: ${proposal.title}`,
        scopeClass: taskMetadata?.scopeClass,
      });
    }

    // Check if all work for this task is now complete
    if (isTaskWorkComplete(sourceTask, entities, proposal)) {
      feedbackActions.push({
        kind: "stage-task-complete",
        targetTaskId: extractSourceId(sourceTask),
        targetTaskTitle: sourceTask.title ?? sourceTask.canonicalId,
        artifactSummary: `All deliverables completed via proposal #${proposalId}.`,
        scopeClass: taskMetadata?.scopeClass,
      });
    }
  }

  // Check if this proposal fulfills any tracked commitments
  const fulfilledIds = checkAndFulfillCommitments(proposalId);
  if (fulfilledIds.length > 0) {
    appendExecutionTrace({
      proposalId,
      eventKind: "commitment_fulfilled",
      message: `Proposal #${proposalId} auto-fulfilled ${fulfilledIds.length} commitment(s): [${fulfilledIds.join(", ")}]`,
    });
  }

  // Record substantive approved proposals as decisions
  if (
    proposal.status === "applied"
    && (proposal.kind === "email" || proposal.kind === "todoist")
  ) {
    let contactId: number | null = null;
    const proposalEntities = listAutomationProposalEntities(proposalId);
    const contactEntity = proposalEntities.find(
      (e) => e.entityRole === "target" && e.sourceSystem === "contacts",
    );
    if (contactEntity) {
      const parsed = parseInt(contactEntity.canonicalId, 10);
      if (!Number.isNaN(parsed)) contactId = parsed;
    }

    recordDecision({
      contact_id: contactId,
      decision: `Approved: ${proposal.summary}`,
      context: proposal.sourceWorkflow ? `Workflow: ${proposal.sourceWorkflow}` : "Proposal approval",
      rationale: proposal.decisionNote ?? undefined,
      proposal_id: proposalId,
    });
  }

  return { proposalId, feedbackActions };
}

/**
 * Build feedback proposals from a completed proposal's analysis.
 * Returns the number of feedback proposals staged.
 */
export function stageCompletionFeedbackProposals(
  feedback: CompletionFeedbackResult,
  sourceWorkflow?: string,
  workflowRunId?: number,
): number {
  let stagedCount = 0;

  const descriptionUpdates = feedback.feedbackActions.filter(a => a.kind === "update-task-description");
  const completionActions = feedback.feedbackActions.filter(a => a.kind === "stage-task-complete");

  for (const update of descriptionUpdates) {
    const proposalId = createAutomationProposal({
      kind: "todoist",
      action: "update_task",
      title: `Update task · ${truncate(update.targetTaskTitle, 60)}`,
      summary: `Update '${update.targetTaskTitle}' description with: ${update.artifactSummary}`,
      payloadJson: JSON.stringify({
        task: { id: update.targetTaskId },
        mutation: {
          tasks: [{
            id: update.targetTaskId,
            description: `✅ ${update.artifactSummary}`,
          }],
        },
        workgraph: { managedBy: "max", workspaceScope: "microsoft" },
        feedbackSource: { proposalId: feedback.proposalId },
      }),
      sourceWorkflow: sourceWorkflow ?? "completion-feedback",
      workflowRunId,
      dedupKey: `completion-feedback:desc:${update.targetTaskId}:${feedback.proposalId}`,
    });

    if (proposalId) {
      if (update.scopeClass === "managed") {
        decideAutomationProposal(proposalId, "approved", "Auto-approved: source task is managed.");
      }
      appendExecutionTrace({
        proposalId: feedback.proposalId,
        eventKind: "completion_feedback_staged",
        message: `Staged task description update proposal #${proposalId} for task '${update.targetTaskTitle}'${update.scopeClass === "managed" ? " (auto-approved)" : ""}.`,
      });
      stagedCount++;
    }
  }

  for (const completion of completionActions) {
    const proposalId = createAutomationProposal({
      kind: "todoist",
      action: "complete_task",
      title: `Complete task · ${truncate(completion.targetTaskTitle, 60)}`,
      summary: `Mark '${completion.targetTaskTitle}' complete: ${completion.artifactSummary}`,
      payloadJson: JSON.stringify({
        task: { id: completion.targetTaskId },
        action: "complete_task",
        workgraph: { managedBy: "max", workspaceScope: "microsoft" },
        feedbackSource: { proposalId: feedback.proposalId },
      }),
      sourceWorkflow: sourceWorkflow ?? "completion-feedback",
      workflowRunId,
      dedupKey: `completion-feedback:complete:${completion.targetTaskId}:${feedback.proposalId}`,
    });

    if (proposalId) {
      if (completion.scopeClass === "managed") {
        decideAutomationProposal(proposalId, "approved", "Auto-approved: source task is managed.");
      }
      appendExecutionTrace({
        proposalId: feedback.proposalId,
        eventKind: "completion_feedback_staged",
        message: `Staged task completion proposal #${proposalId} for task '${completion.targetTaskTitle}'${completion.scopeClass === "managed" ? " (auto-approved)" : ""}.`,
      });
      stagedCount++;
    }
  }

  return stagedCount;
}

function findSourceTasks(entities: AutomationProposalEntityRecord[]): AutomationProposalEntityRecord[] {
  return entities.filter(e =>
    e.entityType === "task"
    && e.sourceSystem === "todoist"
    && (e.entityRole === "source" || e.entityRole === "context"),
  );
}

function extractSourceId(entity: EntityCatalogRecord): string {
  try {
    const key = JSON.parse(entity.sourceKey) as { sourceId?: string };
    return key.sourceId ?? entity.canonicalId;
  } catch {
    return entity.canonicalId;
  }
}

function buildArtifactSummary(proposal: AutomationProposalRecord): string {
  const parts: string[] = [];
  switch (proposal.kind) {
    case "email":
      parts.push("Email draft");
      break;
    case "notes":
      parts.push("Note");
      break;
    case "files":
      parts.push("Document");
      break;
    case "todoist":
      parts.push("Task update");
      break;
    default:
      parts.push("Artifact");
  }
  if (proposal.resultNote) {
    parts.push(`— ${proposal.resultNote}`);
  }
  return parts.join(" ");
}

/**
 * Check if all deliverables for a task are now complete.
 * A task's work is considered complete when:
 * 1. The source proposal is applied
 * 2. There are no other pending/approved proposals for the same source task
 */
function isTaskWorkComplete(
  sourceTask: AutomationProposalEntityRecord,
  _allEntities: AutomationProposalEntityRecord[],
  appliedProposal: AutomationProposalRecord,
): boolean {
  // Only consider work complete for email/notes proposals that directly deliver
  if (appliedProposal.kind !== "email" && appliedProposal.kind !== "notes") {
    return false;
  }

  // Check if the source task is managed by Max (only auto-complete managed tasks)
  const metadata = parseTaskMetadata(sourceTask);
  if (metadata?.managedBy !== "max") {
    return false;
  }

  return true;
}

function parseTaskMetadata(entity: EntityCatalogRecord): { managedBy?: string; scopeClass?: string } | undefined {
  if (!entity.metadataJson) return undefined;
  try {
    return JSON.parse(entity.metadataJson) as { managedBy?: string; scopeClass?: string };
  } catch {
    return undefined;
  }
}

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 1) + "…";
}
