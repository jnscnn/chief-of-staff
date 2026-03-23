import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { basename, dirname, extname, isAbsolute, join, resolve } from "path";
import { setTimeout as sleep } from "timers/promises";
import { chiefOfStaffProfile } from "../config.js";
import { MAX_HOME } from "../paths.js";
import {
  appendExecutionTrace,
  claimAutomationProposalExecution,
  completeAutomationProposal,
  getAutomationProposal,
  getEntityCatalogRecord,
  listStuckAutomationProposals,
  listEntityCatalogRecords,
  listAutomationProposalEntities,
  type AutomationProposalRecord,
  type EntityCatalogRecord,
} from "../store/db.js";
import {
  createEntityFingerprint,
  linkAutomationProposalEntities,
  recordAutomationProposalAutolinkEvents,
  recordAutomationProposalEntityRelationships,
  recordCreatedFromProposalRelationships,
  updateEntityCatalogMetadata,
  upsertCanonicalEntity,
} from "../store/entities.js";
import {
  formatWorkflowRetryLine,
  getWorkflowRetryDecision,
  isWorkflowRetryableError,
  summarizeWorkflowRetryLines,
  WORKFLOW_MAX_ATTEMPTS,
} from "../workflow-runs/retries.js";
import { normalizeTodoistProposalPayload } from "../copilot/todoist-workgraph.js";
import {
  buildTodoistTaskEntityMetadata,
  findTodoistTaskEntityMatch,
  parseTodoistWorkgraph,
  type TodoistTaskEntityMatch,
} from "../todoist/dedup-linking.js";
import {
  analyzeCompletionFeedback,
  stageCompletionFeedbackProposals,
} from "./completion-feedback.js";

export type ProposalExecutionDispatcher = (prompt: string) => Promise<void>;
export type ProposalExecutionDispatcherResolver =
  () => ProposalExecutionDispatcher | Promise<ProposalExecutionDispatcher | undefined> | undefined;

export interface RecoveredStuckProposalExecution {
  proposalId: number;
  title: string;
  workflowRunId: number | null;
  executionStartedAt: string;
}

interface ProposalExecutionOptions {
  sleep?: (ms: number) => Promise<unknown>;
}

type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; note: string };

type LocalWriteMode = "create" | "update" | "write";

interface LocalWritePlan {
  targetPath: string;
  content: string;
  mode: LocalWriteMode;
}

export interface PreparedLocalWriteProposal {
  kind: "notes" | "files";
  action: "create_note" | "update_note" | "write_note" | "create_file" | "update_file" | "write_file";
  title: string;
  summary: string;
  targetPath: string;
  mode: LocalWriteMode;
  payload: Record<string, unknown>;
}

interface TodoistTaskPlan {
  content: string;
  description?: string;
  projectId?: string;
  projectName?: string;
  sectionId?: string;
  sectionName?: string;
  labels?: string[];
  priority?: 1 | 2 | 3 | 4;
  dueString?: string;
  dueDate?: string;
  deadlineDate?: string;
  sourceEmailId?: string;
}

interface TodoistTaskUpdatePlan {
  taskId: string;
  content?: string;
  projectId?: string;
  projectName?: string;
  sectionId?: string;
  sectionName?: string;
  labels?: string[];
  priority?: 1 | 2 | 3 | 4;
  dueString?: string;
  dueDate?: string;
  deadlineDate?: string;
  duration?: string;
}

type TodoistMutationPlan =
  | { operation: "create"; task: TodoistTaskPlan }
  | { operation: "update"; task: TodoistTaskUpdatePlan }
  | { operation: "reschedule"; task: TodoistTaskUpdatePlan & { dueDate: string } }
  | { operation: "complete"; task: { taskId: string; content?: string } };

export interface AppliedTodoistTaskResult {
  taskId: string;
  content?: string;
  projectId?: string;
  projectName?: string;
  sectionId?: string;
  sectionName?: string;
  dueDate?: string;
  deadlineDate?: string;
  priority?: 1 | 2 | 3 | 4;
  url?: string;
}

const TODOIST_CREATE_ACTIONS = new Set(["create", "create_followup_task", "create_task"]);
const TODOIST_UPDATE_ACTIONS = new Set(["update", "update_task"]);
const TODOIST_RESCHEDULE_ACTIONS = new Set(["reschedule", "reschedule_task"]);
const TODOIST_COMPLETE_ACTIONS = new Set(["complete", "complete_task", "close", "close_task"]);
const TODOIST_AUTO_ACTIONS = new Set([
  ...TODOIST_CREATE_ACTIONS,
  ...TODOIST_UPDATE_ACTIONS,
  ...TODOIST_RESCHEDULE_ACTIONS,
  ...TODOIST_COMPLETE_ACTIONS,
]);
const LOCAL_CREATE_ACTIONS = new Set(["create", "create_file", "create_note", "scaffold_note"]);
const LOCAL_UPDATE_ACTIONS = new Set(["replace", "update", "update_file", "update_note"]);
const LOCAL_WRITE_ACTIONS = new Set([
  "upsert",
  "upsert_file",
  "upsert_note",
  "write",
  "write_file",
  "write_note",
]);
const BLOCKED_WRITE_ROOTS = [
  join(homedir(), ".aws"),
  join(homedir(), ".azure"),
  join(homedir(), ".copilot"),
  join(homedir(), ".docker"),
  join(homedir(), ".gnupg"),
  join(homedir(), ".kube"),
  join(homedir(), ".ssh"),
  MAX_HOME,
];
const NOTE_BLOCKED_SEGMENTS = new Set([".git", ".obsidian", ".trash", "templates"]);
const FILE_BLOCKED_SEGMENTS = new Set([".git", ".copilot", "node_modules"]);
const NOTE_COLLECTION_ROOTS: Record<string, readonly string[]> = {
  inbox: ["00 Inbox"],
  "daily-notes": ["10 Daily Notes"],
  projects: ["20 Projects"],
  areas: ["30 Areas"],
  reference: ["40 Resources", "40 Reference"],
  people: ["50 People"],
  archive: ["60 Archive"],
};

export async function autoExecuteApprovedProposal(
  proposalId: number,
  dispatch?: ProposalExecutionDispatcher,
  options: ProposalExecutionOptions = {},
): Promise<void> {
  const proposal = getAutomationProposal(proposalId);
  if (!proposal || proposal.status !== "approved") {
    return;
  }

  if (proposal.kind === "notes") {
    executeLocalNotesProposal(proposal);
    return;
  }

  if (proposal.kind === "files") {
    executeLocalFilesProposal(proposal);
    return;
  }

  if (proposal.kind === "email") {
    await executeEmailDraftProposal(proposal);
    return;
  }

  if (proposal.kind === "todoist") {
    if (!dispatch) {
      recordProposalExecutionTrace(proposal.id, "dispatcher_missing", "Automatic Todoist execution is unavailable because no dispatcher is configured.");
      completeIfStillApproved(
        proposalId,
        "Automatic execution is unavailable because no Todoist dispatcher was configured.",
      );
      return;
    }

    await dispatchTodoistProposal(proposal, dispatch, options);
    return;
  }

  completeIfStillApproved(
    proposalId,
    `Automatic execution is not supported for ${proposal.kind}/${proposal.action}. Marked failed so the proposal does not stay approved without a verified result.`,
  );
}

export function queueApprovedProposalExecution(
  proposalId: number,
  resolveDispatch?: ProposalExecutionDispatcherResolver,
  options: ProposalExecutionOptions & { failurePrefix?: string } = {},
): void {
  const failurePrefix = options.failurePrefix
    ?? "Automatic execution crashed before it could record a result";

  recordProposalExecutionTrace(proposalId, "queued", "Automatic execution was queued.");

  void Promise.resolve()
    .then(() => resolveDispatch?.())
    .then((dispatch) => autoExecuteApprovedProposal(proposalId, dispatch, options))
    .catch((err) => {
      completeIfStillApproved(proposalId, `${failurePrefix}: ${formatError(err)}`);
    });
}

export function recoverStuckApprovedProposalExecutions(options: {
  olderThanMinutes?: number;
  limit?: number;
} = {}): RecoveredStuckProposalExecution[] {
  const stuckProposals = listStuckAutomationProposals(options);
  const recovered: RecoveredStuckProposalExecution[] = [];

  for (const proposal of stuckProposals) {
    const executionStartedAt = proposal.executionStartedAt;
    if (!executionStartedAt) {
      continue;
    }

    const note =
      `Automatic execution was marked failed after remaining in progress since ${executionStartedAt}. ` +
      "Start a fresh execution attempt if this work should still happen.";
    if (!completeAutomationProposal(proposal.id, "failed", note)) {
      continue;
    }

    appendExecutionTrace({
      proposalId: proposal.id,
      eventKind: "execution_recovered",
      message: note,
    });

    recovered.push({
      proposalId: proposal.id,
      title: proposal.title,
      workflowRunId: proposal.workflowRunId,
      executionStartedAt,
    });
  }

  return recovered;
}

function executeLocalNotesProposal(proposal: AutomationProposalRecord): void {
  const plan = buildNotesWritePlan(proposal);
  if (!plan.ok) {
    recordProposalExecutionTrace(proposal.id, "validation_failed", plan.note);
    completeIfStillApproved(proposal.id, plan.note);
    return;
  }

  if (!claimAutomationProposalExecution(proposal.id)) {
    return;
  }

  recordProposalExecutionTrace(proposal.id, "local_write_started", `Writing note to ${plan.value.targetPath}.`);
  const outcome = applyLocalWritePlan("note", plan.value, NOTE_BLOCKED_SEGMENTS);
  const catalogWarning = outcome.ok
    ? syncAppliedLocalWriteEntity(proposal, "note", plan.value)
    : undefined;
  const applied = outcome.ok;
  if (applied) {
    recordCreatedFromProposalForAppliedProposal(proposal);
  }
  completeAutomationProposal(
    proposal.id,
    applied ? "applied" : "failed",
    applied ? appendCatalogWarning(outcome.value, catalogWarning) : outcome.note,
  );
  if (applied) triggerCompletionFeedback(proposal.id);
}

function executeLocalFilesProposal(proposal: AutomationProposalRecord): void {
  const plan = buildFilesWritePlan(proposal);
  if (!plan.ok) {
    recordProposalExecutionTrace(proposal.id, "validation_failed", plan.note);
    completeIfStillApproved(proposal.id, plan.note);
    return;
  }

  if (!claimAutomationProposalExecution(proposal.id)) {
    return;
  }

  recordProposalExecutionTrace(proposal.id, "local_write_started", `Writing file to ${plan.value.targetPath}.`);
  const outcome = applyLocalWritePlan("file", plan.value, FILE_BLOCKED_SEGMENTS);
  const catalogWarning = outcome.ok
    ? syncAppliedLocalWriteEntity(proposal, "document", plan.value)
    : undefined;
  const applied = outcome.ok;
  completeAutomationProposal(
    proposal.id,
    applied ? "applied" : "failed",
    applied ? appendCatalogWarning(outcome.value, catalogWarning) : outcome.note,
  );
  if (applied) triggerCompletionFeedback(proposal.id);
}

async function executeEmailDraftProposal(proposal: AutomationProposalRecord): Promise<void> {
  let payload: { to: string; subject: string; body: string; threadId?: string };
  try {
    payload = JSON.parse(proposal.payloadJson ?? "{}");
    if (!payload.to || !payload.subject || !payload.body) {
      throw new Error("Missing required fields: to, subject, body");
    }
  } catch (err) {
    recordProposalExecutionTrace(proposal.id, "validation_failed", `Invalid email draft payload: ${err instanceof Error ? err.message : String(err)}`);
    completeIfStillApproved(
      proposal.id,
      `Email draft failed: invalid payload — ${err instanceof Error ? err.message : String(err)}`,
    );
    return;
  }

  if (!claimAutomationProposalExecution(proposal.id)) return;

  recordProposalExecutionTrace(proposal.id, "email_draft_started", `Creating Outlook draft: to=${payload.to}, subject="${payload.subject}"`);

  try {
    const { createDraft } = await import("../graph/mail.js");
    const result = await createDraft(payload.to, payload.subject, payload.body, payload.threadId);
    recordProposalExecutionTrace(proposal.id, "email_draft_created", `Draft created in Outlook: id=${result.id}`);

    try {
      const emailEntity = upsertCanonicalEntity({
        type: "email",
        provider: "outlook",
        sourceId: result.id,
        title: payload.subject,
        summary: proposal.summary,
        role: "target",
      });
      linkAutomationProposalEntities(proposal.id, [{
        type: "email",
        canonicalId: emailEntity.canonicalId,
        role: "target",
      }], {
        workflowRunId: proposal.workflowRunId ?? undefined,
        workflowEntityEventKind: "proposal_applied",
      });
      recordCreatedFromProposalForAppliedProposal(proposal, emailEntity.canonicalId);
    } catch {
      // Entity tracking is non-blocking
    }

    completeAutomationProposal(proposal.id, "applied", `Email draft created in Outlook Drafts (id: ${result.id}). Review and send from Outlook.`);
    triggerCompletionFeedback(proposal.id);
  } catch (err) {
    recordProposalExecutionTrace(proposal.id, "email_draft_failed", `Draft creation failed: ${err instanceof Error ? err.message : String(err)}`);
    completeAutomationProposal(proposal.id, "failed", `Email draft failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function dispatchTodoistProposal(
  proposal: AutomationProposalRecord,
  dispatch: ProposalExecutionDispatcher,
  options: ProposalExecutionOptions = {},
): Promise<void> {
  const plan = normalizeTodoistMutationPlan(proposal);
  if (!plan.ok) {
    recordProposalExecutionTrace(proposal.id, "validation_failed", plan.note);
    completeIfStillApproved(proposal.id, plan.note);
    return;
  }

  if (!claimAutomationProposalExecution(proposal.id)) {
    return;
  }

  const existingTaskMatch = plan.value.operation === "create"
    ? findExistingTodoistTaskMatch(proposal)
    : undefined;
  if (existingTaskMatch) {
    const existingTitle = existingTaskMatch.record.title ?? existingTaskMatch.record.canonicalId;
    const relationshipSuffix = recordExistingTodoistTaskRelationships(proposal, existingTaskMatch);
    recordProposalExecutionTrace(
      proposal.id,
      "dedup_short_circuit",
      `Skipped Todoist create because existing task '${existingTitle}' already covers this work (${describeTodoistTaskMatch(existingTaskMatch.matchType)}).`,
    );
    completeAutomationProposal(
      proposal.id,
      "applied",
      [
        `Skipped Todoist create because existing task '${existingTitle}' already covers this work (${describeTodoistTaskMatch(existingTaskMatch.matchType)}).`,
        relationshipSuffix,
      ].filter((part): part is string => !!part).join(" "),
    );
    return;
  }

  const retryLines: string[] = [];
  for (let attempt = 1; attempt <= WORKFLOW_MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      recordProposalExecutionTrace(
        proposal.id,
        "retry_started",
        `Retry attempt ${attempt}/${WORKFLOW_MAX_ATTEMPTS} started for Todoist proposal execution.`,
      );
    }

    try {
      recordProposalExecutionTrace(
        proposal.id,
        "dispatch_started",
        `Dispatching Todoist ${plan.value.operation} execution for task '${describeTodoistMutationTarget(plan.value)}'.`,
      );
      await dispatch(buildTodoistExecutionPrompt(proposal.id, plan.value, proposal));
      if (attempt > 1) {
        const recoveredLine = formatWorkflowRetryLine({
          attempt,
          reason: "Todoist proposal dispatch recovered after a retry.",
          recovered: true,
        });
        retryLines.push(recoveredLine);
        recordProposalExecutionTrace(proposal.id, "recovered", recoveredLine);
      }
      break;
    } catch (err) {
      const retryDecision = isWorkflowRetryableError(err)
        ? getWorkflowRetryDecision(attempt)
        : { retry: false as const };
      const retryLine = formatWorkflowRetryLine({
        attempt,
        reason: `Recoverable execution error: ${formatError(err)}`,
        delayMs: retryDecision.delayMs,
      });
      retryLines.push(retryLine);

      if (retryDecision.retry && retryDecision.delayMs) {
        recordProposalExecutionTrace(proposal.id, "retry_scheduled", retryLine);
        await (options.sleep ?? sleep)(retryDecision.delayMs);
        continue;
      }

      const summary = summarizeWorkflowRetryLines([
        ...retryLines,
        `Final failure: Automatic Todoist execution could not be started: ${formatError(err)}`,
      ]) ?? `Automatic Todoist execution could not be started: ${formatError(err)}`;
      recordProposalExecutionTrace(
        proposal.id,
        "dispatch_failed",
        `Automatic Todoist execution could not be started: ${formatError(err)}`,
      );
      completeAutomationProposal(proposal.id, "failed", summary);
      return;
    }
  }

  failTodoistProposalIfStillOpen(
    proposal.id,
    "Automatic Todoist execution returned without marking the proposal applied or failed, so Max could not verify the final result.",
  );
}

function recordProposalExecutionTrace(proposalId: number, eventKind: string, message: string): void {
  appendExecutionTrace({
    proposalId,
    eventKind,
    message,
  });
}

/**
 * After a proposal is successfully applied, analyze whether related Todoist
 * tasks should be updated (description update, mark complete, link artifact).
 * Stages follow-up proposals when feedback actions are detected.
 */
export function triggerCompletionFeedback(proposalId: number): number {
  try {
    const proposal = getAutomationProposal(proposalId);
    if (!proposal || proposal.status !== "applied") return 0;

    // Guard: prevent recursive feedback loops from completion-feedback proposals
    if (proposal.sourceWorkflow === "completion-feedback") return 0;

    const feedback = analyzeCompletionFeedback(proposalId);
    if (feedback.feedbackActions.length === 0) return 0;

    return stageCompletionFeedbackProposals(
      feedback,
      proposal.sourceWorkflow ?? undefined,
      proposal.workflowRunId ?? undefined,
    );
  } catch {
    return 0;
  }
}

function failTodoistProposalIfStillOpen(proposalId: number, note: string): void {
  const current = getAutomationProposal(proposalId);
  if (current?.status !== "approved") {
    return;
  }

  recordProposalExecutionTrace(proposalId, "dispatch_incomplete", note);
  completeAutomationProposal(proposalId, "failed", note);
}

function buildFilesWritePlan(proposal: AutomationProposalRecord): ParseResult<LocalWritePlan> {
  const payload = parseProposalPayload(proposal);
  if (!payload.ok) {
    return payload;
  }

  const source = firstRecord(payload.value.file)
    ?? firstRecord(payload.value.document)
    ?? firstRecord(payload.value.target)
    ?? payload.value;
  const normalizedPayload = { ...payload.value, ...source };
  const mode = parseLocalWriteMode("files", proposal.action, normalizedPayload);
  if (!mode.ok) {
    return mode;
  }

  const content = firstString(normalizedPayload, ["content", "body", "markdown", "text"]);
  if (!content) {
    return {
      ok: false,
      note: `Unsupported files proposal #${proposal.id}: automatic execution needs payload_json with a string \`content\` (or \`body\` / \`markdown\` / \`text\`).`,
    };
  }

  const targetPath = resolveFilesTargetPath(normalizedPayload);
  if (!targetPath.ok) {
    return targetPath;
  }

  return {
    ok: true,
    value: {
      targetPath: targetPath.value,
      content,
      mode: mode.value,
    },
  };
}

function buildNotesWritePlan(proposal: AutomationProposalRecord): ParseResult<LocalWritePlan> {
  const payload = parseProposalPayload(proposal);
  if (!payload.ok) {
    return payload;
  }

  const source = firstRecord(payload.value.note)
    ?? firstRecord(payload.value.document)
    ?? firstRecord(payload.value.target)
    ?? payload.value;
  const normalizedPayload = { ...payload.value, ...source };
  const mode = parseLocalWriteMode("notes", proposal.action, normalizedPayload);
  if (!mode.ok) {
    return mode;
  }

  const content = firstString(normalizedPayload, ["content", "body", "markdown", "text"]);
  if (!content) {
    return {
      ok: false,
      note: `Unsupported notes proposal #${proposal.id}: automatic execution needs payload_json with a string \`content\` (or \`body\` / \`markdown\` / \`text\`).`,
    };
  }

  const targetPath = resolveNotesTargetPath(normalizedPayload);
  if (!targetPath.ok) {
    return targetPath;
  }

  return {
    ok: true,
    value: {
      targetPath: targetPath.value,
      content,
      mode: mode.value,
    },
  };
}

export function prepareNoteWriteProposal(payload: Record<string, unknown>): ParseResult<PreparedLocalWriteProposal> {
  return prepareLocalWriteProposal("notes", payload);
}

export function prepareFileWriteProposal(payload: Record<string, unknown>): ParseResult<PreparedLocalWriteProposal> {
  return prepareLocalWriteProposal("files", payload);
}

export function prepareMeetingNoteWriteProposal(payload: Record<string, unknown>): ParseResult<PreparedLocalWriteProposal> {
  const meeting = firstRecord(payload.meeting)
    ?? firstRecord(payload.meetingNote)
    ?? firstRecord(payload.meeting_note)
    ?? payload;
  const topic = firstString(meeting, ["topic", "title", "subject", "name"]);
  const date = firstString(meeting, ["date", "meetingDate", "meeting_date", "startDate", "start_date"]);
  const project = firstString(meeting, ["project", "projectName", "project_name"]);
  const person = firstString(meeting, ["person", "personName", "person_name", "owner"]);
  const sourceEmailId = firstString(meeting, ["sourceEmailId", "emailId", "messageId", "outlookItemId"]);
  const meetingId = firstString(meeting, ["id", "meetingId", "meeting_id", "eventId", "event_id"]);
  const conversationId = firstString(meeting, ["conversationId", "conversation_id"]);
  const startAt = firstString(meeting, ["startAt", "start_at", "start"]);
  const endAt = firstString(meeting, ["endAt", "end_at", "end"]);
  const organizer = firstString(meeting, ["organizer"]);
  const attendees = firstStringArray(meeting, ["attendees", "participants", "people"]);
  const summary = firstString(meeting, ["summary", "overview"]);
  const notes = firstString(meeting, ["notes", "body", "content"]);
  const actionItems = firstStringArray(meeting, ["actionItems", "action_items", "followUps", "follow_ups"]);
  const decisions = firstStringArray(meeting, ["decisions"]);
  const followUps = firstStringArray(meeting, ["followUps", "follow_ups", "nextSteps", "next_steps"]);
  const relatedTaskIds = firstStringArray(meeting, ["relatedTaskIds", "taskIds", "task_ids"]);
  const surface = resolveMeetingNoteSurface({
    requestedSurface: firstString(meeting, ["surface", "targetSurface", "target_surface"]),
    project,
    person,
  });
  if (!surface.ok) {
    return surface;
  }

  const title = buildMeetingNoteTitle({ explicitTitle: topic, date, project, person });
  const folder = buildMeetingNoteFolder({ surface: surface.value, project, person });
  const content = buildMeetingNoteMarkdown({
    title,
    date,
    project,
    person,
    attendees,
    organizer,
    summary,
    notes,
    decisions,
    actionItems,
    followUps,
    relatedTaskIds,
    startAt,
    endAt,
    meetingId,
    sourceEmailId,
  });
  const prepared = prepareNoteWriteProposal({
    note: {
      collection: surface.value.collection,
      folder,
      title,
      content,
      mode: firstString(meeting, ["mode", "action", "operation"]) ?? "write",
    },
  });
  if (!prepared.ok) {
    return prepared;
  }

  return {
    ok: true,
    value: {
      ...prepared.value,
      title: `Write meeting note · ${basename(prepared.value.targetPath)}`,
      summary:
        `Write a structured meeting note to ${prepared.value.targetPath} ` +
        `using the chief-of-staff meeting-notes contract.`,
      payload: {
        ...prepared.value.payload,
        meeting: {
          ...(meetingId ? { id: meetingId } : {}),
          ...(topic ? { title: topic } : {}),
          ...(startAt ? { startAt } : {}),
          ...(endAt ? { endAt } : {}),
          ...(organizer ? { organizer } : {}),
          provider: firstString(meeting, ["provider", "calendarProvider", "calendar_provider"]) ?? "unknown",
        },
        ...(sourceEmailId ? { sourceEmailId } : {}),
        metadata: {
          noteType: "meeting-note",
          surface: surface.value.name,
          ...(project ? { project } : {}),
          ...(person ? { person } : {}),
          ...(attendees ? { attendees } : {}),
          ...(relatedTaskIds ? { relatedTaskIds } : {}),
          ...(conversationId ? { conversationId } : {}),
        },
      },
    },
  };
}

function normalizeTodoistMutationPlan(proposal: AutomationProposalRecord): ParseResult<TodoistMutationPlan> {
  const normalizedAction = normalizeActionAlias(proposal.action);
  if (!TODOIST_AUTO_ACTIONS.has(normalizedAction)) {
    return {
      ok: false,
      note: `Unsupported Todoist proposal #${proposal.id}: automatic execution currently supports only create, update, reschedule, or complete Todoist actions.`,
    };
  }

  const payload = parseProposalPayload(proposal);
  if (!payload.ok) {
    return payload;
  }

  if (TODOIST_CREATE_ACTIONS.has(normalizedAction)) {
    const createPlan = normalizeTodoistCreatePlan(proposal, payload.value);
    return createPlan.ok ? { ok: true, value: { operation: "create", task: createPlan.value } } : createPlan;
  }

  if (TODOIST_COMPLETE_ACTIONS.has(normalizedAction)) {
    const task = firstRecord(payload.value.task) ?? payload.value;
    const taskId = firstString(task, ["id", "taskId", "task_id"]);
    if (!taskId) {
      return {
        ok: false,
        note: `Unsupported Todoist proposal #${proposal.id}: complete execution requires a task id in payload_json.task.id.`,
      };
    }
    const content = firstString(task, ["content", "title", "name"]);
    return { ok: true, value: { operation: "complete", task: { taskId, content } } };
  }

  const mutation = firstRecord(payload.value.mutation);
  const mutationTasks = Array.isArray(mutation?.tasks)
    ? mutation.tasks.filter((entry): entry is Record<string, unknown> => isRecord(entry))
    : [];
  const mutationTask = mutationTasks[0];
  if (!mutationTask) {
    return {
      ok: false,
      note:
        `Unsupported Todoist proposal #${proposal.id}: update/reschedule execution requires payload_json.mutation.tasks with exactly one task contract.`,
    };
  }

  const task = firstRecord(payload.value.task)
    ?? firstRecord(payload.value.todoistTask)
    ?? firstRecord(payload.value.todoist_task)
    ?? payload.value;
  const taskInput = { ...payload.value, ...task };
  const taskId = firstString(taskInput, ["id", "taskId", "task_id"]) ?? firstString(mutationTask, ["id", "taskId", "task_id"]);
  if (!taskId) {
    return {
      ok: false,
      note: `Unsupported Todoist proposal #${proposal.id}: update/reschedule execution requires a task id in payload_json.task.id or payload_json.mutation.tasks[0].id.`,
    };
  }

  const priority = parsePriority(mutationTask.priority, proposal.id);
  if (!priority.ok) {
    return priority;
  }

  const plan: TodoistTaskUpdatePlan = {
    taskId,
    content: firstString(taskInput, ["content", "title", "name"]),
    projectId: firstString(taskInput, ["projectId", "project_id"]),
    projectName: firstString(taskInput, ["projectName", "project_name", "project"]),
    sectionId: firstString(taskInput, ["sectionId", "section_id"]),
    sectionName: firstString(taskInput, ["sectionName", "section_name", "section"]),
    dueString: firstString(mutationTask, ["dueString", "due_string"]),
    dueDate: firstString(mutationTask, ["dueDate", "due_date", "date"]),
    deadlineDate: firstString(mutationTask, ["deadlineDate", "deadline_date"]),
    duration: firstString(mutationTask, ["duration"]),
    labels: firstStringArray(mutationTask, ["labels", "tags"]),
    priority: priority.value,
  };

  if (TODOIST_RESCHEDULE_ACTIONS.has(normalizedAction)) {
    const dueDate = firstString(mutationTask, ["date", "dueDate", "due_date"]);
    if (!dueDate) {
      return {
        ok: false,
        note: `Unsupported Todoist proposal #${proposal.id}: reschedule execution requires payload_json.mutation.tasks[0].date.`,
      };
    }
    return {
      ok: true,
      value: {
        operation: "reschedule",
        task: {
          ...plan,
          dueDate,
        },
      },
    };
  }

  if (
    !plan.dueString
    && !plan.deadlineDate
    && !plan.duration
    && !(plan.labels && plan.labels.length > 0)
    && plan.priority === undefined
  ) {
    return {
      ok: false,
      note: `Unsupported Todoist proposal #${proposal.id}: update execution needs at least one supported low-risk field (dueString, deadlineDate, duration, labels, or priority).`,
    };
  }

  return {
    ok: true,
    value: {
      operation: "update",
      task: plan,
    },
  };
}

function normalizeTodoistCreatePlan(
  proposal: AutomationProposalRecord,
  payload: Record<string, unknown>,
): ParseResult<TodoistTaskPlan> {
  const task = firstRecord(payload.task)
    ?? firstRecord(payload.todoistTask)
    ?? firstRecord(payload.todoist_task)
    ?? firstRecord(payload.task_plan)
    ?? firstRecord(payload.suggestedTask)
    ?? firstRecord(payload.suggested_task)
    ?? payload;
  const taskInput = { ...payload, ...task };
  const due = firstRecord(taskInput.due);
  const deadline = firstRecord(taskInput.deadline);

  const content = firstString(taskInput, ["content", "title", "name"]);
  if (!content) {
    return {
      ok: false,
      note: `Unsupported Todoist proposal #${proposal.id}: automatic execution needs a task title in payload_json (\`task.content\`, \`task.title\`, or \`content\`).`,
    };
  }

  const labels = firstStringArray(taskInput, ["labels", "tags"]);
  const priority = parsePriority(taskInput.priority, proposal.id);
  if (!priority.ok) {
    return priority;
  }

  const projectId = firstString(taskInput, ["projectId", "project_id"]);
  const projectName = firstString(taskInput, ["projectName", "project_name", "project"]);
  const plan: TodoistTaskPlan = { content };

  const description = firstString(taskInput, ["description", "notes", "note"]);
  const sectionId = firstString(taskInput, ["sectionId", "section_id"]);
  const sectionName = firstString(taskInput, ["sectionName", "section_name", "section"]);
  const dueString = firstString(taskInput, ["dueString", "due_string"]) ?? firstString(due, ["string", "naturalLanguage"]);
  const dueDate = firstString(taskInput, ["dueDate", "due_date", "date"]) ?? firstString(due, ["date"]);
  const deadlineDate = firstString(taskInput, ["deadlineDate", "deadline_date"]) ?? firstString(deadline, ["date"]);
  const sourceEmailId = firstString(payload, ["emailId", "messageId", "outlookItemId"]);

  if (projectId) {
    plan.projectId = projectId;
  }
  if (projectName) {
    plan.projectName = projectName;
  }
  if (!projectId && !projectName) {
    plan.projectId = chiefOfStaffProfile.todoistUmbrellaProjectId;
    plan.projectName = chiefOfStaffProfile.todoistUmbrellaProject;
  }
  if (description) plan.description = description;
  if (sectionId) plan.sectionId = sectionId;
  if (sectionName) plan.sectionName = sectionName;
  if (labels && labels.length > 0) plan.labels = labels;
  if (priority.value !== undefined) plan.priority = priority.value;
  if (dueString) plan.dueString = dueString;
  if (dueDate) plan.dueDate = dueDate;
  if (deadlineDate) plan.deadlineDate = deadlineDate;
  if (sourceEmailId) plan.sourceEmailId = sourceEmailId;

  return { ok: true, value: plan };
}

function parseProposalPayload(proposal: AutomationProposalRecord): ParseResult<Record<string, unknown>> {
  if (!proposal.payloadJson) {
    return {
      ok: false,
      note: `Unsupported ${proposal.kind} proposal #${proposal.id}: automatic execution requires payload_json with an explicit machine-readable contract.`,
    };
  }

  try {
    const parsed = JSON.parse(proposal.payloadJson) as unknown;
    if (!isRecord(parsed)) {
      return {
        ok: false,
        note: `Unsupported ${proposal.kind} proposal #${proposal.id}: payload_json must be a JSON object.`,
      };
    }
    return { ok: true, value: parsed };
  } catch (err) {
    return {
      ok: false,
      note: `Unsupported ${proposal.kind} proposal #${proposal.id}: payload_json is invalid JSON (${formatError(err)}).`,
    };
  }
}

function parseLocalWriteMode(
  kind: "files" | "notes",
  action: string,
  payload: Record<string, unknown>,
): ParseResult<LocalWriteMode> {
  const rawMode = firstString(payload, ["operation", "mode"]);
  const normalizedMode = normalizeActionAlias(rawMode ?? action);

  if (!rawMode && action.trim().length === 0) {
    return { ok: true, value: "write" };
  }
  if (LOCAL_CREATE_ACTIONS.has(normalizedMode)) {
    return { ok: true, value: "create" };
  }
  if (LOCAL_UPDATE_ACTIONS.has(normalizedMode)) {
    return { ok: true, value: "update" };
  }
  if (LOCAL_WRITE_ACTIONS.has(normalizedMode) || normalizedMode.length === 0) {
    return { ok: true, value: "write" };
  }

  return {
    ok: false,
    note: `Unsupported ${kind} proposal action '${action}': automatic execution only supports non-destructive create/update/write-style proposals with exact file content.`,
  };
}

function prepareLocalWriteProposal(
  kind: "files" | "notes",
  payload: Record<string, unknown>,
): ParseResult<PreparedLocalWriteProposal> {
  const source = kind === "notes"
    ? firstRecord(payload.note) ?? firstRecord(payload.document) ?? firstRecord(payload.target) ?? payload
    : firstRecord(payload.file) ?? firstRecord(payload.document) ?? firstRecord(payload.target) ?? payload;
  const normalizedPayload = { ...payload, ...source };
  const requestedAction = firstString(normalizedPayload, ["action", "operation", "mode"]) ?? "";
  const mode = parseLocalWriteMode(kind, requestedAction, normalizedPayload);
  if (!mode.ok) {
    return mode;
  }

  const content = firstString(normalizedPayload, ["content", "body", "markdown", "text"]);
  if (!content) {
    return {
      ok: false,
      note: `Structured ${kind === "notes" ? "note" : "file"} writes need a string \`content\` (or \`body\` / \`markdown\` / \`text\`).`,
    };
  }

  const targetPath = kind === "notes"
    ? resolveNotesTargetPath(normalizedPayload)
    : resolveFilesTargetPath(normalizedPayload);
  if (!targetPath.ok) {
    return targetPath;
  }

  const action = kind === "notes"
    ? mode.value === "create"
      ? "create_note"
      : mode.value === "update"
        ? "update_note"
        : "write_note"
    : mode.value === "create"
      ? "create_file"
      : mode.value === "update"
        ? "update_file"
        : "write_file";
  const label = kind === "notes" ? "note" : "file";
  const fileName = basename(targetPath.value);
  return {
    ok: true,
    value: {
      kind,
      action,
      title: `${capitalize(mode.value)} ${label} · ${fileName}`,
      summary: `${capitalize(mode.value)} ${label} at ${targetPath.value} using the normalized local write contract.`,
      targetPath: targetPath.value,
      mode: mode.value,
      payload: kind === "notes"
        ? {
          note: {
            path: targetPath.value,
            content,
            mode: mode.value,
          },
        }
        : {
          file: {
            path: targetPath.value,
            content,
            mode: mode.value,
          },
        },
    },
  };
}

function resolveFilesTargetPath(payload: Record<string, unknown>): ParseResult<string> {
  const explicitPath = firstString(payload, ["path", "filePath", "targetPath", "absolutePath"]);
  if (explicitPath && isAbsolute(explicitPath)) {
    return { ok: true, value: resolve(explicitPath) };
  }

  const relativePath = firstString(payload, ["relativePath", "relative_path"]);
  const baseDir = firstString(payload, ["baseDir", "base_dir", "root"]);
  if (relativePath && baseDir && isAbsolute(baseDir)) {
    return { ok: true, value: resolve(baseDir, relativePath) };
  }

  return {
    ok: false,
    note: "Unsupported files proposal payload: provide an absolute `path` or a `relativePath` plus absolute `baseDir` / `root`.",
  };
}

function resolveNotesTargetPath(payload: Record<string, unknown>): ParseResult<string> {
  const vaultRoot = resolve(chiefOfStaffProfile.vaultHint);
  const explicitPath = firstString(payload, ["path", "notePath", "targetPath", "relativePath", "relative_path"]);
  if (explicitPath) {
    const resolved = isAbsolute(explicitPath)
      ? resolve(explicitPath)
      : resolve(vaultRoot, explicitPath);
    if (!isWithinPath(resolved, vaultRoot)) {
      return {
        ok: false,
        note: `Unsupported notes proposal payload: ${resolved} is outside the work vault root ${vaultRoot}.`,
      };
    }
    const notePath = ensureMarkdownExtension(resolved);
    if (extname(notePath).toLowerCase() !== ".md") {
      return {
        ok: false,
        note: `Unsupported notes proposal payload: ${notePath} must be a Markdown note ending in .md.`,
      };
    }
    return { ok: true, value: notePath };
  }

  const collection = firstString(payload, ["collection"]);
  const title = firstString(payload, ["title", "name"]);
  if (!collection || !title) {
    return {
      ok: false,
      note: "Unsupported notes proposal payload: provide either a vault-relative `path` or `collection` + `title`.",
    };
  }

  const collectionRoot = resolveCollectionRoot(collection);
  if (!collectionRoot) {
    return {
      ok: false,
      note: `Unsupported notes proposal payload: unknown collection '${collection}'. Supported collections: ${Object.keys(NOTE_COLLECTION_ROOTS).join(", ")}.`,
    };
  }

  const fileName = sanitizeNoteFileName(title);
  if (!fileName) {
    return {
      ok: false,
      note: "Unsupported notes proposal payload: note title must contain at least one valid filename character.",
    };
  }

  const folder = firstString(payload, ["folder", "directory", "subfolder"]);
  const resolved = folder
    ? resolve(collectionRoot, folder, fileName)
    : resolve(collectionRoot, fileName);
  if (!isWithinPath(resolved, collectionRoot)) {
    return {
      ok: false,
      note: `Unsupported notes proposal payload: folder '${folder}' escapes the '${collection}' collection root.`,
    };
  }

  if (extname(resolved).toLowerCase() !== ".md") {
    return {
      ok: false,
      note: `Unsupported notes proposal payload: ${resolved} must be a Markdown note ending in .md.`,
    };
  }

  return { ok: true, value: resolved };
}

function applyLocalWritePlan(
  label: "file" | "note",
  plan: LocalWritePlan,
  blockedSegments: ReadonlySet<string>,
): ParseResult<string> {
  const blockedRoot = findBlockedRoot(plan.targetPath);
  if (blockedRoot) {
    return {
      ok: false,
      note: `Refused to ${label === "note" ? "write note" : "write file"}: ${plan.targetPath} is inside protected path ${blockedRoot}.`,
    };
  }
  const blockedSegment = findBlockedSegment(plan.targetPath, blockedSegments);
  if (blockedSegment) {
    return {
      ok: false,
      note: `Refused to ${label === "note" ? "write note" : "write file"}: ${plan.targetPath} targets blocked folder '${blockedSegment}'.`,
    };
  }

  const existedBefore = existsSync(plan.targetPath);
  if (plan.mode === "create" && existedBefore) {
    return {
      ok: false,
      note: `${capitalize(label)} proposal failed: ${plan.targetPath} already exists and the proposal requested create-only semantics.`,
    };
  }
  if (plan.mode === "update" && !existedBefore) {
    return {
      ok: false,
      note: `${capitalize(label)} proposal failed: ${plan.targetPath} does not exist and the proposal requested update-only semantics.`,
    };
  }

  try {
    mkdirSync(dirname(plan.targetPath), { recursive: true });
    writeFileSync(plan.targetPath, plan.content, "utf8");
  } catch (err) {
    return {
      ok: false,
      note: `${capitalize(label)} proposal failed while writing ${plan.targetPath}: ${formatError(err)}`,
    };
  }

  let verifiedContent: string;
  try {
    verifiedContent = readFileSync(plan.targetPath, "utf8");
  } catch (err) {
    return {
      ok: false,
      note: `${capitalize(label)} proposal wrote ${plan.targetPath} but could not verify the result: ${formatError(err)}`,
    };
  }

  if (verifiedContent !== plan.content) {
    return {
      ok: false,
      note: `${capitalize(label)} proposal wrote ${plan.targetPath} but verification failed because the read-back content did not match the requested payload exactly.`,
    };
  }

  const verb = existedBefore ? "updated" : "created";
  return {
    ok: true,
    value: `${capitalize(label)} ${verb} at ${plan.targetPath} and verified exact content (${verifiedContent.length} chars).`,
  };
}

function buildTodoistExecutionPrompt(
  proposalId: number,
  plan: TodoistMutationPlan,
  proposal: AutomationProposalRecord,
): string {
  const payload = proposal.payloadJson ? JSON.parse(proposal.payloadJson) as Record<string, unknown> : {};
  const normalized = normalizeTodoistProposalPayload(payload, {
    sourceWorkflow: proposal.sourceWorkflow ?? undefined,
    workflowRunId: proposal.workflowRunId ?? undefined,
    originProposalId: proposal.id,
    defaultManagedBy: "max",
    rootProjectId: chiefOfStaffProfile.todoistUmbrellaProjectId,
    rootProjectName: chiefOfStaffProfile.todoistUmbrellaProject,
    allowedSectionNames: chiefOfStaffProfile.todoistSections,
  });
  const executionGuidance = plan.operation === "create"
    ? [
      "3. Use Todoist MCP tools only. Create exactly one task that matches the normalized task plan below.",
      "4. Verify the final task exists by reading it back or by using a tool response that includes the created task identifier and the fields you applied.",
      "5. If verification succeeds, call `complete_todoist_automation_proposal` with outcome `applied`, a short result note, and the verified Todoist task details (task ID required; include project/section/due fields when you actually verified them).",
    ]
    : plan.operation === "reschedule"
      ? [
        "3. Use Todoist MCP tools only. Call `todoist-reschedule-tasks` with exactly the single-task batch from the normalized contract below.",
        "4. Verify the reschedule by reading the updated task back or by using a tool response that includes the mutated task identifier and resulting due date.",
        "5. If verification succeeds, call `complete_todoist_automation_proposal` with outcome `applied`, a short result note, and the verified Todoist task details (task ID required; include due/project/section fields when you actually verified them).",
      ]
      : plan.operation === "complete"
        ? [
          "3. Use Todoist MCP tools only. Close (complete) the task identified in the contract below.",
          "4. Verify the task was closed by reading it back or confirming the close operation succeeded.",
          "5. If verification succeeds, call `complete_todoist_automation_proposal` with outcome `applied`, a short result note, and the verified Todoist task details (task ID required).",
        ]
        : [
          "3. Use Todoist MCP tools only. Call `todoist-update-tasks` with exactly the single-task batch from the normalized contract below.",
          "4. Verify the update by reading the updated task back or by using a tool response that includes the mutated task identifier and resulting fields.",
          "5. If verification succeeds, call `complete_todoist_automation_proposal` with outcome `applied`, a short result note, and the verified Todoist task details (task ID required; include due/project/section/priority fields when you actually verified them).",
        ];
  return [
    `[Approved automation proposal #${proposalId}]`,
    "Execute this approved Todoist proposal automatically using the normalized contract below.",
    "",
    "Rules:",
    "1. This proposal has already been claimed for execution by Max. Do not call `claim_automation_proposal_execution` again.",
    "2. Call `get_automation_proposal` for the same proposal ID and confirm it is still approved before any Todoist mutation.",
    ...executionGuidance,
    "6. If the mutation or verification fails, call `complete_todoist_automation_proposal` with outcome `failed` and a clear failure note.",
    "7. Do not improvise unsupported fields, create extra tasks/comments, or widen the scope beyond this contract.",
    "",
    "<normalized_todoist_execution_contract>",
    JSON.stringify({
      proposalId,
      sourceWorkflow: proposal.sourceWorkflow ?? null,
      workflowRunId: proposal.workflowRunId ?? null,
      operation: plan.operation,
      taskPlan: plan.operation === "create" ? plan.task : undefined,
      updatePlan: plan.operation === "update" ? plan.task : undefined,
      reschedulePlan: plan.operation === "reschedule" ? plan.task : undefined,
      completePlan: plan.operation === "complete" ? plan.task : undefined,
      workgraph: normalized.workgraph ?? null,
      linkedEntityRefs: normalized.entityRefs,
    }, null, 2),
    "</normalized_todoist_execution_contract>",
    "",
    "Keep the final response to one short sentence.",
  ].join("\n");
}

function describeTodoistMutationTarget(plan: TodoistMutationPlan): string {
  switch (plan.operation) {
    case "create":
      return plan.task.content;
    case "update":
      return plan.task.content ?? plan.task.taskId;
    case "reschedule":
      return plan.task.content ?? plan.task.taskId;
    case "complete":
      return plan.task.content ?? plan.task.taskId;
  }
}

function findExistingTodoistTaskMatch(proposal: AutomationProposalRecord): TodoistTaskEntityMatch | undefined {
  const payload = parseProposalPayload(proposal);
  if (!payload.ok) {
    return undefined;
  }

  const normalizedPayload = normalizeTodoistProposalPayload(payload.value, {
    sourceWorkflow: proposal.sourceWorkflow ?? undefined,
    workflowRunId: proposal.workflowRunId ?? undefined,
    originProposalId: proposal.id,
    defaultManagedBy: "max",
    rootProjectId: chiefOfStaffProfile.todoistUmbrellaProjectId,
    rootProjectName: chiefOfStaffProfile.todoistUmbrellaProject,
    allowedSectionNames: chiefOfStaffProfile.todoistSections,
  }).payload;

  return findTodoistTaskEntityMatch(
    listEntityCatalogRecords({
      entityType: "task",
      sourceSystem: "todoist",
      limit: 500,
    }),
    parseTodoistWorkgraph(normalizedPayload),
  );
}

function recordExistingTodoistTaskRelationships(
  proposal: AutomationProposalRecord,
  match: TodoistTaskEntityMatch,
): string | undefined {
  try {
    const linkedEntities = linkAutomationProposalEntities(proposal.id, [{
      type: "task",
      canonicalId: match.record.canonicalId,
      role: "target",
    }], {
      workflowRunId: proposal.workflowRunId ?? undefined,
      workflowEntityEventKind: "proposal_applied",
      workflowEntityEventPayload: {
        proposalKind: proposal.kind,
        proposalAction: proposal.action,
        sourceWorkflow: proposal.sourceWorkflow,
        dedupMatch: match.matchType,
        todoistTaskId: extractTodoistTaskId(match.record),
      },
    });
    const recorded = recordAutomationProposalEntityRelationships(
      linkedEntities,
      {
        proposalId: proposal.id,
        workflowRunId: proposal.workflowRunId ?? undefined,
        createdBy: "mutation",
      },
    );
    if (recorded > 0) {
      recordAutomationProposalAutolinkEvents(linkedEntities, {
        proposalId: proposal.id,
        workflowRunId: proposal.workflowRunId ?? undefined,
        payload: {
          proposalKind: proposal.kind,
          proposalAction: proposal.action,
          sourceWorkflow: proposal.sourceWorkflow,
          dedupMatch: match.matchType,
          todoistTaskId: extractTodoistTaskId(match.record),
        },
      });
    }
    return recorded > 0
      ? `Linked ${recorded} relationship${recorded === 1 ? "" : "s"} to the existing task entity.`
      : undefined;
  } catch (err) {
    return `Relationship warning: ${formatError(err)}.`;
  }
}

function describeTodoistTaskMatch(matchType: TodoistTaskEntityMatch["matchType"]): string {
  switch (matchType) {
    case "source-dedup":
      return "exact source dedup";
    case "family-dedup":
      return "family dedup";
    case "fingerprint-dedup":
      return "fingerprint dedup";
  }
}

function extractTodoistTaskId(record: EntityCatalogRecord): string | undefined {
  try {
    const parsed = JSON.parse(record.sourceKey) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return undefined;
    }
    const sourceId = (parsed as Record<string, unknown>).sourceId;
    return typeof sourceId === "string" && sourceId.trim().length > 0 ? sourceId.trim() : undefined;
  } catch {
    return undefined;
  }
}

function completeIfStillApproved(proposalId: number, note: string): void {
  const current = getAutomationProposal(proposalId);
  if (current?.status === "approved") {
    completeAutomationProposal(proposalId, "failed", note);
  }
}

function recordAppliedProposalAutolinks(
  proposal: AutomationProposalRecord,
  linkedEntities: ReturnType<typeof linkAutomationProposalEntities>,
  payload: Record<string, unknown>,
): void {
  const recorded = recordAutomationProposalEntityRelationships(linkedEntities, {
    proposalId: proposal.id,
    workflowRunId: proposal.workflowRunId ?? undefined,
    createdBy: "mutation",
  });
  if (recorded > 0) {
    recordAutomationProposalAutolinkEvents(linkedEntities, {
      proposalId: proposal.id,
      workflowRunId: proposal.workflowRunId ?? undefined,
      payload,
    });
  }
}

function recordCreatedFromProposalForAppliedProposal(
  proposal: AutomationProposalRecord,
  createdEntityId?: string,
): void {
  try {
    const entities = listAutomationProposalEntities(proposal.id);
    const targetId = createdEntityId
      ?? entities.find((e) => e.entityRole === "target")?.canonicalId;
    if (!targetId) return;

    const sourceEntities = entities.filter(
      (e) => e.entityType === "task"
        && e.sourceSystem === "todoist"
        && (e.entityRole === "source" || e.entityRole === "context"),
    );
    recordCreatedFromProposalRelationships(targetId, proposal.id, sourceEntities, {
      workflowRunId: proposal.workflowRunId,
    });
  } catch {
    // Entity relationship tracking is non-blocking
  }
}

function parseEnrichmentVersion(canonicalId: string): number {
  try {
    const record = getEntityCatalogRecord(canonicalId);
    if (!record?.metadataJson) return 0;
    const meta = JSON.parse(record.metadataJson) as Record<string, unknown>;
    return typeof meta.enrichmentVersion === "number" ? meta.enrichmentVersion : 0;
  } catch {
    return 0;
  }
}

export function linkAppliedTodoistTaskEntity(
  proposalId: number,
  task: AppliedTodoistTaskResult,
): string | undefined {
  const proposal = getAutomationProposal(proposalId);
  if (!proposal || proposal.kind !== "todoist") {
    return `Task catalog sync skipped: automation proposal #${proposalId} is not a Todoist proposal.`;
  }

  const taskId = normalizeDisplayText(task.taskId);
  if (!taskId) {
    return `Task catalog sync skipped: automation proposal #${proposalId} did not provide a verified Todoist task ID.`;
  }

  try {
    const payload = parseProposalPayload(proposal);
    if (!payload.ok) {
      return `Task catalog sync skipped: ${payload.note}`;
    }

    const normalizedPayload = normalizeTodoistProposalPayload(payload.value, {
      sourceWorkflow: proposal.sourceWorkflow ?? undefined,
      workflowRunId: proposal.workflowRunId ?? undefined,
      defaultManagedBy: "max",
    }).payload;
    const workgraph = parseTodoistWorkgraph(normalizedPayload);
    const plan = normalizeTodoistMutationPlan(proposal);
    if (!plan.ok) {
      return `Task catalog sync skipped: ${plan.note}`;
    }
    const taskPlan = plan.value.task as Record<string, unknown>;

    const title = normalizeDisplayText(task.content) ?? String(taskPlan.content ?? "");
    const projectId = normalizeDisplayText(task.projectId) ?? (String(taskPlan.projectId ?? "") || undefined);
    const projectName = normalizeDisplayText(task.projectName) ?? (String(taskPlan.projectName ?? "") || undefined);
    const sectionId = normalizeDisplayText(task.sectionId) ?? (String(taskPlan.sectionId ?? "") || undefined);
    const sectionName = normalizeDisplayText(task.sectionName) ?? (String(taskPlan.sectionName ?? "") || undefined);
    const dueDate = normalizeDisplayText(task.dueDate) ?? (String(taskPlan.dueDate ?? "") || undefined);
    const deadlineDate = normalizeDisplayText(task.deadlineDate) ?? (String(taskPlan.deadlineDate ?? "") || undefined);
    const priority = task.priority ?? (typeof taskPlan.priority === "number" ? taskPlan.priority as (1 | 2 | 3 | 4) : undefined);
    const fingerprint = workgraph?.fingerprint
      ?? createEntityFingerprint(
        title,
        sectionName,
        dueDate,
        deadlineDate,
        priority ? String(priority) : undefined,
      );

    const linkedEntities = linkAutomationProposalEntities(proposal.id, [{
      type: "task",
      provider: "todoist",
      sourceId: taskId,
      projectId,
      dueDate,
      title,
      summary: proposal.summary,
      url: normalizeDisplayText(task.url),
      fingerprint,
      metadata: buildTodoistTaskEntityMetadata({
        workgraph,
        proposalId: proposal.id,
        sourceWorkflow: proposal.sourceWorkflow,
        workflowRunId: proposal.workflowRunId,
        rootProjectId: chiefOfStaffProfile.todoistUmbrellaProjectId,
        rootProjectName: chiefOfStaffProfile.todoistUmbrellaProject,
        task: {
          content: title,
          projectId,
          projectName,
          sectionId,
          sectionName,
          dueDate,
          deadlineDate,
          priority,
          isCompleted: false,
          isArchived: false,
        },
      }),
      role: "target",
    }], {
      workflowRunId: proposal.workflowRunId ?? undefined,
      workflowEntityEventKind: "proposal_applied",
      workflowEntityEventPayload: {
        proposalKind: proposal.kind,
        proposalAction: proposal.action,
        sourceWorkflow: proposal.sourceWorkflow,
        todoistTaskId: taskId,
      },
    });
    recordAppliedProposalAutolinks(proposal, linkedEntities, {
      proposalKind: proposal.kind,
      proposalAction: proposal.action,
      sourceWorkflow: proposal.sourceWorkflow,
      todoistTaskId: taskId,
    });

    // Phase 2: Record created-from-proposal relationships from this task to source entities
    const taskEntityId = linkedEntities.find((e) => e.entityRole === "target")?.canonicalId;
    if (taskEntityId) {
      recordCreatedFromProposalForAppliedProposal(proposal, taskEntityId);

      // Phase 1: Track enrichment state if this was an enrichment-type update
      const hasFeedbackSource = payload.value.feedbackSource !== undefined
        && payload.value.feedbackSource !== null;
      if (proposal.action === "update_task" && !hasFeedbackSource) {
        const prevVersion = parseEnrichmentVersion(taskEntityId);
        updateEntityCatalogMetadata(taskEntityId, {
          enrichedAt: new Date().toISOString(),
          enrichmentVersion: prevVersion + 1,
        });
      }
    }

    return undefined;
  } catch (err) {
    return `Task catalog sync failed for automation proposal #${proposalId}: ${formatError(err)}`;
  }
}

function syncAppliedLocalWriteEntity(
  proposal: AutomationProposalRecord,
  entityType: "note" | "document",
  plan: LocalWritePlan,
): string | undefined {
  try {
    const linkedEntities = linkAutomationProposalEntities(proposal.id, [{
      type: entityType,
      path: plan.targetPath,
      title: proposal.title,
      summary: proposal.summary,
      content: plan.content,
      fingerprint: createEntityFingerprint(plan.content, proposal.summary, proposal.title),
      role: "target",
    }], {
      workflowRunId: proposal.workflowRunId ?? undefined,
      workflowEntityEventKind: "proposal_applied",
      workflowEntityEventPayload: {
        proposalKind: proposal.kind,
        proposalAction: proposal.action,
        sourceWorkflow: proposal.sourceWorkflow,
        targetPath: plan.targetPath,
      },
    });
    recordAppliedProposalAutolinks(proposal, linkedEntities, {
      proposalKind: proposal.kind,
      proposalAction: proposal.action,
      sourceWorkflow: proposal.sourceWorkflow,
      targetPath: plan.targetPath,
    });
    return undefined;
  } catch (err) {
    return `Entity catalog sync warning: ${formatError(err)}`;
  }
}

function appendCatalogWarning(note: string, warning: string | undefined): string {
  return warning ? `${note} ${warning}` : note;
}

function resolveCollectionRoot(collection: string): string | undefined {
  const candidates = NOTE_COLLECTION_ROOTS[collection.trim().toLowerCase()];
  if (!candidates || candidates.length === 0) {
    return undefined;
  }

  const vaultRoot = resolve(chiefOfStaffProfile.vaultHint);
  for (const candidate of candidates) {
    const fullPath = resolve(vaultRoot, candidate);
    if (existsSync(fullPath)) {
      return fullPath;
    }
  }

  return resolve(vaultRoot, candidates[0]);
}

function ensureMarkdownExtension(filePath: string): string {
  return extname(filePath).length > 0 ? filePath : `${filePath}.md`;
}

function sanitizeNoteFileName(title: string): string | undefined {
  const trimmed = title.trim();
  if (!trimmed) {
    return undefined;
  }

  const sanitized = trimmed
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  if (!sanitized) {
    return undefined;
  }
  return ensureMarkdownExtension(sanitized);
}

function findBlockedRoot(targetPath: string): string | undefined {
  return BLOCKED_WRITE_ROOTS.find((root) => isWithinPath(targetPath, root));
}

function findBlockedSegment(targetPath: string, blockedSegments: ReadonlySet<string>): string | undefined {
  const parts = resolve(targetPath).split(/[\\/]+/);
  return parts.find((part) => blockedSegments.has(part.toLowerCase()));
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

function normalizeActionAlias(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function normalizeDisplayText(value: string | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parsePriority(rawValue: unknown, proposalId: number): ParseResult<1 | 2 | 3 | 4 | undefined> {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return { ok: true, value: undefined };
  }

  const numeric = typeof rawValue === "number"
    ? rawValue
    : typeof rawValue === "string"
      ? Number.parseInt(rawValue, 10)
      : Number.NaN;
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 4) {
    return {
      ok: false,
      note: `Unsupported Todoist proposal #${proposalId}: priority must be an integer from 1 to 4.`,
    };
  }

  return { ok: true, value: numeric as 1 | 2 | 3 | 4 };
}

function firstRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function firstString(record: Record<string, unknown> | undefined, keys: readonly string[]): string | undefined {
  if (!record) {
    return undefined;
  }

  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }

  return undefined;
}

function firstStringArray(
  record: Record<string, unknown> | undefined,
  keys: readonly string[],
): string[] | undefined {
  if (!record) {
    return undefined;
  }

  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) {
      const normalized = value
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);
      return normalized.length > 0 ? normalized : undefined;
    }
    if (typeof value === "string" && value.trim().length > 0) {
      const normalized = value
        .split(/[,\n;]+/)
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);
      return normalized.length > 0 ? normalized : undefined;
    }
  }

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function capitalize(value: string): string {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
}

function resolveMeetingNoteSurface(args: {
  requestedSurface: string | undefined;
  project: string | undefined;
  person: string | undefined;
}): ParseResult<{ name: "project-meetings" | "people" | "daily-notes"; collection: string }> {
  const requested = args.requestedSurface?.trim().toLowerCase();
  if (!requested) {
    if (args.project) {
      return { ok: true, value: { name: "project-meetings", collection: "projects" } };
    }
    if (args.person) {
      return { ok: true, value: { name: "people", collection: "people" } };
    }
    return { ok: true, value: { name: "daily-notes", collection: "daily-notes" } };
  }

  if (requested === "project" || requested === "project-meetings" || requested === "projects") {
    return { ok: true, value: { name: "project-meetings", collection: "projects" } };
  }
  if (requested === "people" || requested === "person") {
    return { ok: true, value: { name: "people", collection: "people" } };
  }
  if (requested === "daily" || requested === "daily-note" || requested === "daily-notes") {
    return { ok: true, value: { name: "daily-notes", collection: "daily-notes" } };
  }

  return {
    ok: false,
    note:
      "Unsupported meeting-note surface. Use `project-meetings`, `people`, or `daily-notes`, " +
      "or omit it and let Max infer the route.",
  };
}

function buildMeetingNoteFolder(args: {
  surface: { name: "project-meetings" | "people" | "daily-notes"; collection: string };
  project: string | undefined;
  person: string | undefined;
}): string | undefined {
  if (args.surface.name === "project-meetings" && args.project) {
    return join(args.project, "Meetings");
  }
  if (args.surface.name === "people" && args.person) {
    return args.person;
  }
  return undefined;
}

function buildMeetingNoteTitle(args: {
  explicitTitle: string | undefined;
  date: string | undefined;
  project: string | undefined;
  person: string | undefined;
}): string {
  const title = normalizeDisplayText(args.explicitTitle);
  if (title) {
    return args.date ? `${args.date} ${title}` : title;
  }
  if (args.project) {
    return args.date ? `${args.date} ${args.project} Meeting Notes` : `${args.project} Meeting Notes`;
  }
  if (args.person) {
    return args.date ? `${args.date} ${args.person} Meeting Notes` : `${args.person} Meeting Notes`;
  }
  return args.date ? `${args.date} Meeting Notes` : "Meeting Notes";
}

function buildMeetingNoteMarkdown(args: {
  title: string;
  date: string | undefined;
  project: string | undefined;
  person: string | undefined;
  attendees: string[] | undefined;
  organizer: string | undefined;
  summary: string | undefined;
  notes: string | undefined;
  decisions: string[] | undefined;
  actionItems: string[] | undefined;
  followUps: string[] | undefined;
  relatedTaskIds: string[] | undefined;
  startAt: string | undefined;
  endAt: string | undefined;
  meetingId: string | undefined;
  sourceEmailId: string | undefined;
}): string {
  const lines = [`# ${args.title}`, ""];

  const metadata: string[] = [];
  if (args.date) {
    metadata.push(`- Date: ${args.date}`);
  }
  if (args.startAt) {
    metadata.push(`- Start: ${args.startAt}`);
  }
  if (args.endAt) {
    metadata.push(`- End: ${args.endAt}`);
  }
  if (args.project) {
    metadata.push(`- Project: ${args.project}`);
  }
  if (args.person) {
    metadata.push(`- Person: ${args.person}`);
  }
  if (args.organizer) {
    metadata.push(`- Organizer: ${args.organizer}`);
  }
  if (args.attendees && args.attendees.length > 0) {
    metadata.push(`- Attendees: ${args.attendees.join(", ")}`);
  }
  if (args.meetingId) {
    metadata.push(`- Meeting ID: ${args.meetingId}`);
  }
  if (args.sourceEmailId) {
    metadata.push(`- Source email ID: ${args.sourceEmailId}`);
  }
  if (metadata.length > 0) {
    lines.push(...metadata, "");
  }

  lines.push("## Summary", args.summary ?? "_Add a concise summary._", "");
  lines.push("## Notes", args.notes ?? "_Add meeting notes._", "");
  lines.push("## Decisions");
  lines.push(...formatMeetingNoteBulletSection(args.decisions, "No decisions recorded yet."));
  lines.push("");
  lines.push("## Action Items");
  lines.push(...formatMeetingNoteBulletSection(args.actionItems, "No action items captured yet."));
  lines.push("");
  lines.push("## Follow-Ups");
  lines.push(...formatMeetingNoteBulletSection(args.followUps, "No follow-ups captured yet."));
  if (args.relatedTaskIds && args.relatedTaskIds.length > 0) {
    lines.push("", "## Related Tasks", ...args.relatedTaskIds.map((taskId) => `- ${taskId}`));
  }

  return lines.join("\n");
}

function formatMeetingNoteBulletSection(items: string[] | undefined, emptyText: string): string[] {
  return items && items.length > 0
    ? items.map((item) => `- ${item}`)
    : [`- ${emptyText}`];
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
