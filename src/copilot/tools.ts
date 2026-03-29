import { z } from "zod";
import { defineTool, type CopilotClient, type CopilotSession, type MCPServerConfig, type PermissionHandler, type Tool } from "@github/copilot-sdk";
import {
  AUTOMATION_PROPOSAL_KINDS,
  AUTOMATION_PROPOSAL_STATUSES,
  ENTITY_CATALOG_TYPES,
  PERMISSION_KINDS,
  PERMISSION_RULE_MODES,
  SESSION_REFLECTION_TYPES,
  addMemory,
  claimAutomationProposalExecution,
  completeAutomationProposal,
  createAutomationProposal,
  decideAutomationProposal,
  findOpenAutomationProposalByDedupKey,
  getDailySummarySnapshot,
  getAutomationProposal,
  getDb,
  getWorkflowHealthScorecard,
  listAutomationProposalEntities,
  listEntityCatalogRecords,
  listAutomationProposals,
  listScheduledWorkflows,
  listShownItems,
  markShownItems,
  removeMemory,
  searchMemories,
  setScheduledWorkflowEnabled,
  updateAutomationProposalDedupFields,
} from "../store/db.js";
import {
  linkAppliedTodoistTaskEntity,
  prepareFileWriteProposal,
  prepareMeetingNoteWriteProposal,
  prepareNoteWriteProposal,
  queueApprovedProposalExecution as scheduleApprovedProposalExecution,
} from "../automation/execution.js";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { extname, isAbsolute, join, sep, resolve } from "path";
import { homedir } from "os";
import { listSkills, createSkill, removeSkill } from "./skills.js";
import { chiefOfStaffProfile, config, persistModel } from "../config.js";
import { getGoals } from "../goals.js";
import { SESSIONS_DIR } from "../paths.js";
import {
  MAX_COPILOT_SESSION_TOOLS,
  estimateMaxSessionMcpToolBudget,
  selectMaxSessionMcpServers,
} from "./mcp-config.js";
import { getCurrentSourceChannel } from "./orchestrator.js";
import { getOrchestratorSystemMessage } from "./system-message.js";
import { getRouterConfig, updateRouterConfig } from "./router.js";
import { formatScopedAttendeeSummary, getKnownAttendeeMap, classifyMeetingTier, isTierDMeeting } from "../graph/attendee-scoping.js";
import { getCachedCalendarEvents, getCachedMailMessages } from "../graph/index.js";
import { runAllRiskDetectors } from "../risk/detector.js";
import { ensureDailySnapshotTable, captureDailySnapshot, computeOvernightDelta } from "../risk/daily-snapshot.js";
import {
  FOLLOWUP_EMAIL_EXECUTION_SHAPES,
  FOLLOWUP_EMAIL_REVIEW_MODES,
  SPECIALIST_IDS,
  getSpecialistDefinition,
  resolveSpecialistSessionPlan,
  resolveSpecialistSessionPlanForRequest,
  type SpecialistDefinition,
  type SpecialistId,
} from "./specialist-registry.js";
import { primeAcceptedWorkIqSession } from "./workiq.js";
import { getEffectivePermissionRules, getRecentPermissionEvents, grantTemporaryPermissionRule, setPermissionRule } from "../permissions/policy.js";
import { refreshChiefOfStaffScheduler } from "../scheduler/index.js";
import { humanizeProposalBody, humanizeProposalTitle, humanizeReadableText } from "../humanize.js";
import {
  guardAutomationProposalDecision,
  recordStagedAutomationProposalId,
} from "./proposal-approval.js";
import {
  deriveCanonicalEntityId,
  getEntityTimeline,
  linkAutomationProposalEntities,
  recordAutomationProposalEntityRelationships,
  recordTaskTargetAutolinkEvents,
  recordTaskTargetEntityRelationships,
  resolveAutomationProposalEntities,
  resolveShownItemKey,
  type CanonicalEntityDescriptor,
} from "../store/entities.js";
import { buildAutomationProposalDedupState } from "./proposal-dedup.js";
import { normalizeTodoistProposalPayload } from "./todoist-workgraph.js";
import {
  findTodoistTaskEntityMatch,
  parseTodoistWorkgraph,
} from "../todoist/dedup-linking.js";
import { backfillMicrosoftTodoistTaskWorkgraph } from "../todoist/backfill.js";
import {
  getAccounts,
  getContacts,
  getWorkstreams,
  upsertAccount,
  upsertContact,
  upsertWorkstream,
} from "../store/work-context.js";
import {
  recordDecision,
  getDecisions,
  getRiskFlags as getRelationshipRiskFlags,
  recordCommitment,
  getCommitments,
  fulfillCommitment,
  generateStakeholderBriefing,
  formatStakeholderBriefing,
} from "../store/stakeholder-memory.js";
import { computeAllHealthScores, computeHealthScore } from "../relationships/health-scorer.js";
import { getRecentReflections, storeReflection } from "../store/session-reflections.js";
import { logAutonomousAction } from "../store/action-log.js";
import { getCachedCoreContext, refreshCoreContext, runPromotionCycle, searchAllMemoryTiers } from "../memory/index.js";
import { buildMeetingPacket, formatMeetingPacket } from "../proactive/meeting-packet.js";
import {
  prepareTodoistCreateExecution,
  prepareTodoistEnrichmentExecution,
  prepareTodoistRescheduleExecution,
  prepareTodoistUpdateExecution,
} from "../todoist/executor.js";
import {
  scanForPickupCandidates,
  formatPickupScanSummary,
  batchStagePickupProposals,
  formatBatchStageResult,
} from "../todoist/pickup-scanner.js";
import { triggerCompletionFeedback } from "../automation/execution.js";
import {
  toolCreateMeetingNote,
  toolUpdatePersonLastContact,
  toolCreateWeeklyReviewDraft,
  toolRunVaultHealthCheck,
  toolResolveProjectFolder,
  toolFindPersonNote,
  toolSyncMeetingNotes,
  isObsidianEnabled,
} from "../obsidian/index.js";

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /timeout|timed?\s*out/i.test(msg);
}

function formatWorkerError(workerName: string, startedAt: number, timeoutMs: number, err: unknown): string {
  const elapsed = Math.round((Date.now() - startedAt) / 1000);
  const limit = Math.round(timeoutMs / 1000);
  const msg = err instanceof Error ? err.message : String(err);

  if (isTimeoutError(err)) {
    return humanizeReadableText(
      `Worker '${workerName}' hit the ${limit}s limit after ${elapsed}s. It was still running, so I stopped it. To allow more time, set WORKER_TIMEOUT=${timeoutMs * 2} in ~/.max/.env.`,
      { variant: "notification" },
    );
  }
  return humanizeReadableText(
    `Worker '${workerName}' failed after ${elapsed}s: ${msg}`,
    { variant: "notification" },
  );
}

const WORKER_SESSION_RECONNECT_DELAYS_MS = [1_000, 3_000, 10_000] as const;

function isRecoverableWorkerSessionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /timeout|timed?\s*out|disconnect|connection|EPIPE|ECONNRESET|ECONNREFUSED|socket|closed|expired|stale|mcp/i.test(msg);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  executionStartedAt?: string | null;
}): string {
  const source = proposal.sourceWorkflow ? ` • via ${proposal.sourceWorkflow}` : "";
  const execution = proposal.status === "approved" && proposal.executionStartedAt
    ? `\n  execution started: ${proposal.executionStartedAt}`
    : "";
  return [
    `• #${proposal.id} ${humanizeProposalTitle(proposal.title)}`,
    `  status: ${proposal.status} • target: ${proposal.kind}/${proposal.action}${source}`,
    `  summary: ${humanizeProposalBody(proposal.summary)}`,
    `  created: ${proposal.createdAt}${execution}`,
  ].join("\n");
}

function isTodoistCreateAction(action: string): boolean {
  const normalized = action.trim().toLowerCase();
  return normalized === "create"
    || normalized === "create_task"
    || normalized === "create_followup_task";
}

function describeTodoistTaskMatch(matchType: "source-dedup" | "family-dedup" | "fingerprint-dedup"): string {
  switch (matchType) {
    case "source-dedup":
      return "exact source dedup";
    case "family-dedup":
      return "family dedup";
    case "fingerprint-dedup":
      return "fingerprint dedup";
  }
}

const APPROVED_OBSIDIAN_WRITE_COLLECTIONS = chiefOfStaffProfile.autonomy.obsidian.approvedWriteCollections
  .map((collection) => `\`${collection}\``)
  .join(", ");
const APPROVED_DOCUMENT_WRITE_FOLDERS = chiefOfStaffProfile.autonomy.documents.approvedWriteFolders.length > 0
  ? chiefOfStaffProfile.autonomy.documents.approvedWriteFolders.map((folder) => `\`${folder}\``).join(", ")
  : "no approved folders are configured yet";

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

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function logWrittenObsidianAction(
  actionType: string,
  description: string,
  result: { status: string; path: string },
  sourceContext?: string | null,
): void {
  if (result.status !== "written") {
    return;
  }
  logAutonomousAction(actionType, description, result.path, sourceContext);
}

function isAutomationProposalDedupConstraintError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed: automation_proposals\.dedup_key/i.test(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function firstRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function firstString(source: Record<string, unknown> | undefined, keys: string[]): string | undefined {
  if (!source) {
    return undefined;
  }

  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }

  return undefined;
}

function mapToolEntityDescriptor(entity: ToolEntityDescriptor): CanonicalEntityDescriptor {
  return {
    type: entity.type,
    provider: entity.provider,
    sourceId: entity.source_id,
    conversationId: entity.conversation_id,
    threadId: entity.thread_id,
    from: entity.from,
    receivedAt: entity.received_at,
    path: entity.path,
    url: entity.url,
    projectId: entity.project_id,
    dueDate: entity.due_date,
    startAt: entity.start_at,
    endAt: entity.end_at,
    organizer: entity.organizer,
    title: entity.title,
    summary: entity.summary,
    content: entity.content,
    fingerprint: entity.fingerprint,
    metadata: entity.metadata,
    role: entity.role,
  };
}

function validateCanonicalEntities(entities: CanonicalEntityDescriptor[]): string | undefined {
  for (const entity of entities) {
    try {
      deriveCanonicalEntityId(entity);
    } catch (err) {
      return describeError(err);
    }
  }
  return undefined;
}

function extractProposalEntities(args: {
  kind: typeof AUTOMATION_PROPOSAL_KINDS[number];
  title: string;
  summary: string;
}, payload: Record<string, unknown> | undefined): CanonicalEntityDescriptor[] {
  if (!payload) {
    return [];
  }

  const entities: CanonicalEntityDescriptor[] = [];
  const sourceEmailId = firstString(payload, ["sourceEmailId", "emailId", "messageId", "outlookItemId"]);
  if (sourceEmailId) {
    entities.push({
      type: "email",
      provider: "outlook",
      sourceId: sourceEmailId,
      conversationId: firstString(payload, ["conversationId", "conversation_id"]),
      threadId: firstString(payload, ["threadId", "thread_id"]),
      from: firstString(payload, ["from", "sender", "fromAddress"]),
      receivedAt: firstString(payload, ["receivedAt", "received_at"]),
      title: firstString(payload, ["emailSubject", "subject", "title"]) ?? args.title,
      summary: args.summary,
      role: "source",
    });
  }

  const taskEntity = args.kind === "todoist" ? extractTaskProposalEntity(payload, args.title, args.summary) : undefined;
  if (taskEntity) {
    entities.push(taskEntity);
  }
  if (args.kind === "todoist") {
    entities.push(...extractTodoistWorkgraphProposalEntities(payload));
  }

  const meetingEntity = extractMeetingProposalEntity(payload, args.summary);
  if (meetingEntity) {
    entities.push(meetingEntity);
  }

  if (args.kind === "notes") {
    const noteEntity = extractPathBackedProposalEntity("note", payload, args.title, args.summary);
    if (noteEntity) {
      entities.push(noteEntity);
    }
  }

  if (args.kind === "files") {
    const documentEntity = extractPathBackedProposalEntity("document", payload, args.title, args.summary);
    if (documentEntity) {
      entities.push(documentEntity);
    }
  }

  return entities;
}

function extractTaskProposalEntity(
  payload: Record<string, unknown>,
  fallbackTitle: string,
  fallbackSummary: string,
): CanonicalEntityDescriptor | undefined {
  const task = firstRecord(payload.task)
    ?? firstRecord(payload.todoistTask)
    ?? firstRecord(payload.todoist_task)
    ?? firstRecord(payload.task_plan);
  const taskInput = task ? { ...payload, ...task } : payload;
  const sourceId = firstString(taskInput, ["id", "taskId", "task_id"]);
  if (!sourceId) {
    return undefined;
  }

  return {
    type: "task",
    provider: firstString(taskInput, ["provider"]) ?? "todoist",
    sourceId,
    projectId: firstString(taskInput, ["projectId", "project_id"]),
    dueDate: firstString(taskInput, ["dueDate", "due_date", "date"]),
    title: firstString(taskInput, ["content", "title", "name"]) ?? fallbackTitle,
    summary: fallbackSummary,
    role: "target",
  };
}

function extractTodoistWorkgraphProposalEntities(
  payload: Record<string, unknown>,
): CanonicalEntityDescriptor[] {
  const { entityRefs } = normalizeTodoistProposalPayload(payload);
  return entityRefs.map((entity) => ({
    canonicalId: entity.canonicalId,
    type: entity.entityType,
    role: entity.role === "source" ? "source" : "supporting",
  }));
}

function extractMeetingProposalEntity(
  payload: Record<string, unknown>,
  fallbackSummary: string,
): CanonicalEntityDescriptor | undefined {
  const meeting = firstRecord(payload.meeting)
    ?? firstRecord(payload.event)
    ?? firstRecord(payload.calendarEvent)
    ?? firstRecord(payload.calendar_event);
  if (!meeting) {
    return undefined;
  }

  const sourceId = firstString(meeting, ["id", "meetingId", "meeting_id", "eventId", "event_id"]);
  const title = firstString(meeting, ["title", "subject", "name"]);
  const startAt = firstString(meeting, ["startAt", "start_at", "start"]);
  if (!sourceId && !(title && startAt)) {
    return undefined;
  }

  return {
    type: "meeting",
    provider: firstString(meeting, ["provider", "calendarProvider", "calendar_provider"]),
    sourceId,
    organizer: firstString(meeting, ["organizer", "organizerEmail", "organizer_email"]),
    startAt,
    endAt: firstString(meeting, ["endAt", "end_at", "end"]),
    title,
    summary: fallbackSummary,
    role: "source",
  };
}

function extractPathBackedProposalEntity(
  type: "note" | "document",
  payload: Record<string, unknown>,
  fallbackTitle: string,
  fallbackSummary: string,
): CanonicalEntityDescriptor | undefined {
  const nested = type === "note"
    ? firstRecord(payload.note) ?? firstRecord(payload.document) ?? firstRecord(payload.target)
    : firstRecord(payload.file) ?? firstRecord(payload.document) ?? firstRecord(payload.target);
  const candidate = nested ? { ...payload, ...nested } : payload;
  const path = type === "note"
    ? resolveCatalogNotePath(candidate)
    : resolveCatalogDocumentPath(candidate);
  if (!path) {
    return undefined;
  }

  return {
    type,
    path,
    title: firstString(candidate, ["title", "name"]) ?? fallbackTitle,
    summary: fallbackSummary,
    content: firstString(candidate, ["content", "body", "markdown", "text"]),
    role: "target",
  };
}

function resolveCatalogDocumentPath(payload: Record<string, unknown>): string | undefined {
  const explicitPath = firstString(payload, ["path", "filePath", "targetPath", "absolutePath"]);
  if (explicitPath && isAbsolute(explicitPath)) {
    return resolve(explicitPath);
  }

  const relativePath = firstString(payload, ["relativePath", "relative_path"]);
  const baseDir = firstString(payload, ["baseDir", "base_dir", "root"]);
  if (relativePath && baseDir && isAbsolute(baseDir)) {
    return resolve(baseDir, relativePath);
  }

  return undefined;
}

function resolveCatalogNotePath(payload: Record<string, unknown>): string | undefined {
  const explicitPath = firstString(payload, ["path", "notePath", "targetPath", "relativePath", "relative_path"]);
  if (!explicitPath) {
    return undefined;
  }

  const vaultRoot = resolve(chiefOfStaffProfile.vaultHint);
  const resolvedPath = isAbsolute(explicitPath)
    ? resolve(explicitPath)
    : resolve(vaultRoot, explicitPath);
  if (!isWithinPath(resolvedPath, vaultRoot)) {
    return undefined;
  }

  return ensureMarkdownPath(resolvedPath);
}

function ensureMarkdownPath(filePath: string): string {
  return extname(filePath).toLowerCase() === ".md" ? filePath : `${filePath}.md`;
}

function normalizeFsPath(value: string): string {
  const resolvedPath = resolve(value).replace(/[\\/]+/g, "/");
  return process.platform === "win32" ? resolvedPath.toLowerCase() : resolvedPath;
}

function isWithinPath(targetPath: string, rootPath: string): boolean {
  const target = normalizeFsPath(targetPath);
  const root = normalizeFsPath(rootPath);
  return target === root || target.startsWith(`${root}/`);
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
const reservedWorkerNames = new Set<string>();
const ENTITY_METADATA_VALUE_SCHEMA = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const ENTITY_DESCRIPTOR_SCHEMA = z.object({
  type: z.enum(ENTITY_CATALOG_TYPES).describe("Canonical entity type such as email, task, meeting, note, or document"),
  provider: z.string().trim().min(1).optional().describe("Optional source system such as outlook, todoist, obsidian, or sharepoint"),
  source_id: z.string().trim().min(1).optional().describe("Stable provider-native ID when available"),
  conversation_id: z.string().trim().min(1).optional().describe("Optional email conversation or thread identifier"),
  thread_id: z.string().trim().min(1).optional().describe("Optional alternate thread identifier"),
  from: z.string().trim().min(1).optional().describe("Email sender address for fallback identity"),
  received_at: z.string().trim().min(1).optional().describe("Email receive timestamp for fallback identity"),
  path: z.string().trim().min(1).optional().describe("Stable path for note or document entities"),
  url: z.string().trim().min(1).optional().describe("Stable URL for note or document entities"),
  project_id: z.string().trim().min(1).optional().describe("Task project identifier when no native task ID exists yet"),
  due_date: z.string().trim().min(1).optional().describe("Task due date for fallback task identity"),
  start_at: z.string().trim().min(1).optional().describe("Meeting start timestamp for fallback meeting identity"),
  end_at: z.string().trim().min(1).optional().describe("Meeting end timestamp"),
  organizer: z.string().trim().min(1).optional().describe("Meeting organizer email"),
  title: z.string().trim().min(1).optional().describe("Display title or subject"),
  summary: z.string().trim().min(1).optional().describe("Optional short summary"),
  content: z.string().trim().min(1).optional().describe("Optional content/body for fingerprinting"),
  fingerprint: z.string().trim().min(1).optional().describe("Optional precomputed content fingerprint"),
  role: z.string().trim().min(1).optional().describe("Optional relation label such as source, target, or related"),
  metadata: z.record(z.string(), ENTITY_METADATA_VALUE_SCHEMA).optional().describe("Optional scalar metadata stored with the entity record"),
});
type ToolEntityDescriptor = z.infer<typeof ENTITY_DESCRIPTOR_SCHEMA>;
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
const DEFAULT_WRITE_GRANT_MINUTES = 15;
const MAX_WRITE_GRANT_MINUTES = 60;
const WRITE_GRANT_CONFIRMATION_PATTERNS = [
  /^\s*(?:bitte\s+)?write\s+freigeben[.!]*\s*$/iu,
  /^\s*(?:bitte\s+)?schreib(?:rechte|zugriff)?\s+freigeben[.!]*\s*$/iu,
  /^\s*(?:bitte\s+)?schreiben\s+erlauben[.!]*\s*$/iu,
  /^\s*(?:please\s+)?allow\s+write(?:\s+(?:access|permission))?[.!]*\s*$/iu,
  /^\s*(?:please\s+)?enable\s+write(?:\s+(?:access|permission))?[.!]*\s*$/iu,
  /^\s*(?:please\s+)?unlock\s+write(?:\s+(?:access|permission))?[.!]*\s*$/iu,
] as const;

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
  /** Workflow run that dispatched the current work, if any. */
  workflowRunId?: number;
  /** Selected MCP profile for Max-managed worker sessions. */
  mcpServerKey?: string;
  /** True when attached to an external session that Max should not recreate. */
  attached?: boolean;
  /** Specialist template applied to this worker, if any. */
  specialistId?: SpecialistId;
  /** Whether this worker should skip WorkIQ priming. */
  skipWorkIqPrime?: boolean;
}

export interface ToolDeps {
  client: CopilotClient;
  workers: Map<string, WorkerInfo>;
  onWorkerComplete: (name: string, result: string) => void;
  permissionHandler: PermissionHandler;
  mcpServers: Record<string, MCPServerConfig>;
  allMcpServers: Record<string, MCPServerConfig>;
  skillDirectories: string[];
  getCurrentMessageContext?: () => {
    prompt: string;
    sourceType: "telegram" | "tui" | "background";
    workflowRunId?: number;
    stagedProposalIds?: number[];
  } | undefined;
}

function stripSourceTag(prompt: string): string {
  return prompt.replace(/^\[via [^\]]+\]\s*/iu, "").trim();
}

function isExplicitWriteGrant(prompt: string): boolean {
  const normalized = stripSourceTag(prompt);
  return WRITE_GRANT_CONFIRMATION_PATTERNS.some((pattern) => pattern.test(normalized));
}

function buildMcpServerKey(servers: Record<string, MCPServerConfig>): string {
  return Object.keys(servers).sort().join("|");
}

/**
 * Workflow-critical tools that should survive budget pressure.
 * Any new tool not added here is treated as lower-priority and will be trimmed
 * before these core tools if the Copilot API tool budget is exceeded.
 */
const CORE_ORCHESTRATOR_TOOL_NAMES = new Set([
  "create_worker_session",
  "delegate_followup_email_review",
  "send_to_worker",
  "list_sessions",
  "check_session_status",
  "kill_session",
  "grant_temporary_write_access",
  "set_permission_rule",
  "prepare_note_write_proposal",
  "prepare_meeting_note_write_proposal",
  "prepare_file_write_proposal",
  "list_scheduled_workflows",
  "backfill_todoist_tasks_workgraph",
  "prepare_todoist_create_execution",
  "prepare_todoist_reschedule_execution",
  "prepare_todoist_update_execution",
  "prepare_todoist_enrichment_execution",
  "set_scheduled_workflow_state",
  "get_shown_items",
  "mark_items_shown",
  "stage_automation_proposal",
  "list_automation_proposals",
  "get_automation_proposal",
  "claim_automation_proposal_execution",
  "approve_automation_proposal",
  "reject_automation_proposal",
  "complete_automation_proposal",
  "complete_todoist_automation_proposal",
  "remember",
  "store_reflection",
  "get_recent_reflections",
  "record_inbox_triage_feedback",
  "list_inbox_triage_feedback",
  "recall",
  "search_memory",
  "get_core_context",
  "refresh_core_context",
  "forget",
  "get_accounts",
  "get_contacts",
  "get_workstreams",
  "get_goals",
  "get_workflow_health_scorecard",
  "get_daily_summary_snapshot",
  "upsert_account",
  "upsert_contact",
  "upsert_workstream",
  "create_meeting_note",
  "update_person_last_contact",
  "create_weekly_review_draft",
  "run_vault_health_check",
  "find_person_note",
  "resolve_project_folder",
  "get_calendar_events",
  "get_recent_mail",
  "get_risk_flags",
  "get_overnight_delta",
  "scan_actionable_tasks",
  "batch_stage_pickup_proposals",
  "record_decision",
  "record_commitment",
  "get_stakeholder_briefing",
  "get_relationship_health",
  "get_meeting_packet",
  "get_commitments",
  "fulfill_commitment",
]);

function enforceNativeToolBudget(
  tools: Tool<any>[],
  mcpServers: Record<string, MCPServerConfig>,
): Tool<any>[] {
  const reservedMcpToolBudget = estimateMaxSessionMcpToolBudget(mcpServers);
  const nativeToolBudget = Math.max(0, MAX_COPILOT_SESSION_TOOLS - reservedMcpToolBudget);
  const estimatedTotal = tools.length + reservedMcpToolBudget;

  if (estimatedTotal <= MAX_COPILOT_SESSION_TOOLS) {
    return tools;
  }

  const prioritized = tools.map((tool, index) => ({
    tool,
    index,
    priority: CORE_ORCHESTRATOR_TOOL_NAMES.has(tool.name) ? 0 : 1,
  }));
  const keptIndexes = new Set(
    [...prioritized]
      .sort((left, right) => left.priority - right.priority || left.index - right.index)
      .slice(0, nativeToolBudget)
      .map(({ index }) => index),
  );
  const keptTools = prioritized
    .filter(({ index }) => keptIndexes.has(index))
    .sort((left, right) => left.index - right.index)
    .map(({ tool }) => tool);
  const trimmedToolNames = prioritized
    .filter(({ index }) => !keptIndexes.has(index))
    .map(({ tool }) => tool.name);

  console.warn(
    `[max] Tool budget warning: estimated ${estimatedTotal} total tools (${tools.length} native + ${reservedMcpToolBudget} MCP reserve). ` +
      `Capping native tools to ${nativeToolBudget}/${MAX_COPILOT_SESSION_TOOLS}. Trimmed ${trimmedToolNames.length} tool(s): ${trimmedToolNames.join(", ")}`,
  );
  return keptTools;
}

async function getWorkerSystemMessage(specialist?: SpecialistDefinition): Promise<string> {
  const specialistBlock = specialist
    ? [
      "## Specialist Assignment",
      `You are assigned as the \`${specialist.id}\` specialist (${specialist.name}).`,
      specialist.systemMessageAddendum,
      specialist.preferredSkills && specialist.preferredSkills.length > 0
        ? `Prefer these bundled skills when they fit: ${specialist.preferredSkills.map((skill) => `\`${skill}\``).join(", ")}.`
        : undefined,
    ].filter((line): line is string => !!line).join("\n")
    : undefined;

  return [
    await getOrchestratorSystemMessage(undefined, { selfEditEnabled: config.selfEditEnabled }),
    "## Worker Session Addendum",
    "You are a Max-managed worker session.",
    "- Inherit the same autonomy profile, permission posture, and chief-of-staff defaults as the orchestrator.",
    "- For work in approved zones (Todoist creation, approved-zone Obsidian writes, managed-task hygiene, and Outlook email flagging): act and report what you did. For email sends, destructive Outlook mutations, calendar mutations, destructive actions, and out-of-zone writes: stage proposals.",
    "- Finish the delegated task and return a concise, operator-friendly result for Max to relay.",
    "- Use headless browser tooling only for web work; never drive the user's live desktop.",
    specialistBlock,
  ].join("\n\n");
}

async function createManagedWorkerSession(
  deps: ToolDeps,
  workingDir: string,
  prompt?: string,
  specialist?: SpecialistDefinition,
): Promise<{ session: CopilotSession; mcpServerKey: string }> {
  const selectedMcpServers = selectMaxSessionMcpServers(deps.allMcpServers, {
    role: "worker",
    prompt,
    includeServerNames: specialist?.mcpProfile?.includeServerNames,
    excludeServerNames: specialist?.mcpProfile?.excludeServerNames,
  });
  const session = await deps.client.createSession({
    model: config.copilotModel,
    configDir: SESSIONS_DIR,
    workingDirectory: workingDir,
    systemMessage: {
      content: await getWorkerSystemMessage(specialist),
    },
    onPermissionRequest: deps.permissionHandler,
    mcpServers: selectedMcpServers,
    skillDirectories: deps.skillDirectories,
  });

  return {
    session,
    mcpServerKey: buildMcpServerKey(selectedMcpServers),
  };
}

function validateWorkerDirectory(workingDir: string): { ok: true; resolvedDir: string } | { ok: false; message: string } {
  const home = homedir();
  const resolvedDir = resolve(workingDir);
  for (const blocked of BLOCKED_WORKER_DIRS) {
    const blockedPath = join(home, blocked);
    if (resolvedDir === blockedPath || resolvedDir.startsWith(blockedPath + sep)) {
      return {
        ok: false,
        message: `Refused: '${workingDir}' is a sensitive directory. Workers cannot operate in ${blocked}.`,
      };
    }
  }
  return { ok: true, resolvedDir };
}

function nextWorkerName(workers: Map<string, WorkerInfo>, preferred: string): string {
  if (!workers.has(preferred) && !reservedWorkerNames.has(preferred)) return preferred;
  let suffix = 2;
  while (workers.has(`${preferred}-${suffix}`) || reservedWorkerNames.has(`${preferred}-${suffix}`)) {
    suffix += 1;
  }
  return `${preferred}-${suffix}`;
}

function reserveNextWorkerName(workers: Map<string, WorkerInfo>, preferred: string): string {
  const name = nextWorkerName(workers, preferred);
  reservedWorkerNames.add(name);
  return name;
}

function getWorkerSpecialist(worker: WorkerInfo): SpecialistDefinition | undefined {
  return worker.specialistId ? getSpecialistDefinition(worker.specialistId) : undefined;
}

async function ensureManagedWorkerSessionForPrompt(
  deps: ToolDeps,
  worker: WorkerInfo,
  prompt: string,
  options: { forceReset?: boolean } = {},
): Promise<void> {
  if (worker.attached) {
    return;
  }

  const specialist = getWorkerSpecialist(worker);
  const nextMcpServerKey = buildMcpServerKey(
    selectMaxSessionMcpServers(deps.allMcpServers, {
      role: "worker",
      prompt,
      includeServerNames: specialist?.mcpProfile?.includeServerNames,
      excludeServerNames: specialist?.mcpProfile?.excludeServerNames,
    }),
  );

  if (!options.forceReset && worker.mcpServerKey === nextMcpServerKey) {
    return;
  }

  const { session: nextSession, mcpServerKey } = await createManagedWorkerSession(
    deps,
    worker.workingDir,
    prompt,
    specialist,
  );
  const previousSession = worker.session;
  worker.session = nextSession;
  worker.mcpServerKey = mcpServerKey;
  await previousSession.destroy().catch(() => {});
}

async function runWorkerPromptWithReconnect(
  deps: ToolDeps,
  worker: WorkerInfo,
  prompt: string,
  timeoutMs: number,
): Promise<string> {
  for (let attempt = 0; attempt <= WORKER_SESSION_RECONNECT_DELAYS_MS.length; attempt++) {
    try {
      await ensureManagedWorkerSessionForPrompt(deps, worker, prompt, { forceReset: attempt > 0 });
      const result = await worker.session.sendAndWait({ prompt }, timeoutMs);
      return result?.data?.content || "No response";
    } catch (err) {
      if (
        worker.attached
        || !isRecoverableWorkerSessionError(err)
        || attempt >= WORKER_SESSION_RECONNECT_DELAYS_MS.length
      ) {
        throw err;
      }

      const delayMs = WORKER_SESSION_RECONNECT_DELAYS_MS[attempt];
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        `[max] Worker '${worker.name}' session error: ${message}. Reconnecting after ${delayMs}ms…`,
      );
      await sleep(delayMs);
    }
  }

  return "No response";
}

async function spawnWorkerSession(
  deps: ToolDeps,
  args: {
    name: string;
    workingDir: string;
    initialPrompt?: string;
    skipWorkIqPrime?: boolean;
    nameReserved?: boolean;
    specialistId?: SpecialistId;
  },
): Promise<string> {
  const alreadyReserved = args.nameReserved === true;
  const specialist = args.specialistId ? getSpecialistDefinition(args.specialistId) : undefined;

  if ((deps.workers.has(args.name) || reservedWorkerNames.has(args.name)) && !alreadyReserved) {
    return `Worker '${args.name}' already exists. Use send_to_worker to interact with it.`;
  }

  const validatedDir = validateWorkerDirectory(args.workingDir);
  if (!validatedDir.ok) {
    if (alreadyReserved) {
      reservedWorkerNames.delete(args.name);
    }
    return validatedDir.message;
  }

  const activeReservations = deps.workers.size + reservedWorkerNames.size - (alreadyReserved ? 1 : 0);
  if (activeReservations >= MAX_CONCURRENT_WORKERS) {
    if (alreadyReserved) {
      reservedWorkerNames.delete(args.name);
    }
    const names = Array.from(deps.workers.keys()).join(", ");
    return `Worker limit reached (${MAX_CONCURRENT_WORKERS}). Active: ${names}. Kill a session first.`;
  }

  if (!alreadyReserved) {
    reservedWorkerNames.add(args.name);
  }

  try {
    if (!args.skipWorkIqPrime) {
      await primeAcceptedWorkIqSession(deps.client, { reason: `worker-create:${args.name}` });
    }

    const { session, mcpServerKey } = await createManagedWorkerSession(
      deps,
      validatedDir.resolvedDir,
      args.initialPrompt,
      specialist,
    );

    const worker: WorkerInfo = {
      name: args.name,
      session,
      workingDir: validatedDir.resolvedDir,
      status: "idle",
      originChannel: getCurrentSourceChannel(),
      workflowRunId: deps.getCurrentMessageContext?.()?.workflowRunId,
      mcpServerKey,
      specialistId: args.specialistId,
      skipWorkIqPrime: args.skipWorkIqPrime ?? false,
    };
    deps.workers.set(args.name, worker);
    reservedWorkerNames.delete(args.name);

    const db = getDb();
    db.prepare(
      `INSERT OR REPLACE INTO worker_sessions (name, copilot_session_id, working_dir, status)
       VALUES (?, ?, ?, 'idle')`
    ).run(args.name, session.sessionId, validatedDir.resolvedDir);

    if (!args.initialPrompt) {
      return `Worker '${args.name}' created in ${validatedDir.resolvedDir}. Use send_to_worker to send it prompts.`;
    }

    worker.status = "running";
    worker.startedAt = Date.now();
    db.prepare(
      `UPDATE worker_sessions SET status = 'running', updated_at = CURRENT_TIMESTAMP WHERE name = ?`
    ).run(args.name);

    const timeoutMs = config.workerTimeoutMs;
    runWorkerPromptWithReconnect(
      deps,
      worker,
      `Working directory: ${validatedDir.resolvedDir}\n\n${WORKER_BROWSER_POLICY}\n\n${args.initialPrompt}`,
      timeoutMs,
    ).then((result) => {
      worker.lastOutput = result;
      deps.onWorkerComplete(args.name, worker.lastOutput);
    }).catch((err) => {
      const errMsg = formatWorkerError(args.name, worker.startedAt!, timeoutMs, err);
      worker.lastOutput = errMsg;
      deps.onWorkerComplete(args.name, errMsg);
    }).finally(() => {
      worker.session.destroy().catch(() => {});
      deps.workers.delete(args.name);
      getDb().prepare(`DELETE FROM worker_sessions WHERE name = ?`).run(args.name);
    });

    return `Worker '${args.name}' created in ${validatedDir.resolvedDir}. Task dispatched — I'll notify you when it's done.`;
  } catch (err) {
    reservedWorkerNames.delete(args.name);
    const message = err instanceof Error ? err.message : String(err);
    return `Failed to create worker '${args.name}': ${message}`;
  }
}

function queueApprovedProposalExecution(proposalId: number): void {
  scheduleApprovedProposalExecution(
    proposalId,
    async () => {
      const { sendToOrchestrator } = await import("./orchestrator.js");
      return (prompt) => sendToOrchestrator(prompt, { type: "background" }, () => {});
    },
    { failurePrefix: "Automatic execution could not be scheduled" },
  );
}

export function createTools(deps: ToolDeps): Tool<any>[] {
  const tools: Tool<any>[] = [
    defineTool("create_worker_session", {
      description:
        "Create a new Copilot CLI worker session in a specific directory. " +
        "Use for coding tasks, debugging, file operations, or known specialist templates. " +
        "If the initial prompt clearly matches a known specialist, Max may auto-apply that template even without specialist_id. " +
        "Returns confirmation with session name.",
      parameters: z.object({
        name: z.string().describe("Short descriptive name for the session, e.g. 'auth-fix'"),
        working_dir: z.string().optional().describe("Absolute path to the directory to work in. Required unless the chosen specialist provides a default."),
        initial_prompt: z.string().optional().describe("Optional initial prompt to send to the worker"),
        specialist_id: z.enum(SPECIALIST_IDS).optional().describe("Optional specialist template such as followup-email-review, workspace-research, document-prep, or knowledge-base-curation"),
      }),
      handler: async (args) => {
        if (!args.specialist_id) {
          const autoPlan = resolveSpecialistSessionPlanForRequest({
            request: args.initial_prompt,
            workingDir: args.working_dir,
          });
          if (autoPlan) {
            if (!autoPlan.ok) {
              return autoPlan.message;
            }

            const result = await spawnWorkerSession(deps, {
              name: args.name,
              workingDir: autoPlan.value.workingDir,
              initialPrompt: autoPlan.value.initialPrompt,
              skipWorkIqPrime: autoPlan.value.skipWorkIqPrime,
              specialistId: autoPlan.value.specialist.id,
            });
            return `Auto-routed to specialist '${autoPlan.value.specialist.id}'. ${result}`;
          }

          if (!args.working_dir) {
            return "create_worker_session requires working_dir unless a specialist template provides one.";
          }
          return spawnWorkerSession(deps, {
            name: args.name,
            workingDir: args.working_dir,
            initialPrompt: args.initial_prompt,
          });
        }

        const plan = resolveSpecialistSessionPlan({
          specialistId: args.specialist_id,
          workingDir: args.working_dir,
          request: args.initial_prompt,
        });
        if (!plan.ok) {
          return plan.message;
        }

        return spawnWorkerSession(deps, {
          name: args.name,
          workingDir: plan.value.workingDir,
          initialPrompt: plan.value.initialPrompt,
          skipWorkIqPrime: plan.value.skipWorkIqPrime,
          specialistId: args.specialist_id,
        });
      },
    }),

    defineTool("delegate_followup_email_review", {
      description:
        "Launch a background Outlook-review worker in the local followup-agent repo. " +
        "Use when WorkIQ is unavailable, low-confidence, or Jonas wants exhaustive folder coverage in Outlook. " +
        "This path stays review-first and should return candidate plans instead of mutating Outlook directly.",
      parameters: z.object({
        request: z.string().describe("Concrete inbox review request or Outlook scope to investigate"),
        mode: z.enum(FOLLOWUP_EMAIL_REVIEW_MODES).optional().describe("review_only by default; auto_flag_strict only changes the candidate thresholding"),
        execution_shape: z.enum(FOLLOWUP_EMAIL_EXECUTION_SHAPES).optional().describe("semantic_triage for fast recent review, folder_exhaustive for named folders or backlog coverage"),
        worker_name: z.string().optional().describe("Optional worker name override"),
      }),
      handler: async (args) => {
        const specialist = getSpecialistDefinition("followup-email-review");
        const workerName = reserveNextWorkerName(deps.workers, args.worker_name?.trim() || specialist.defaultWorkerName);
        const plan = resolveSpecialistSessionPlan({
          specialistId: "followup-email-review",
          request: args.request,
          mode: args.mode,
          executionShape: args.execution_shape,
        });
        if (!plan.ok) {
          reservedWorkerNames.delete(workerName);
          return plan.message;
        }

        return spawnWorkerSession(deps, {
          name: workerName,
          workingDir: plan.value.workingDir,
          initialPrompt: plan.value.initialPrompt,
          skipWorkIqPrime: plan.value.skipWorkIqPrime,
          nameReserved: true,
          specialistId: "followup-email-review",
        });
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
        worker.workflowRunId = deps.getCurrentMessageContext?.()?.workflowRunId;
        const db = getDb();
        db.prepare(`UPDATE worker_sessions SET status = 'running', updated_at = CURRENT_TIMESTAMP WHERE name = ?`).run(
          args.name
        );

        const timeoutMs = config.workerTimeoutMs;
        if (!worker.skipWorkIqPrime) {
          await primeAcceptedWorkIqSession(deps.client, { reason: `worker-send:${args.name}` });
        }
        // Non-blocking: dispatch work and return immediately
        runWorkerPromptWithReconnect(
          deps,
          worker,
          `${WORKER_BROWSER_POLICY}\n\n${args.prompt}`,
          timeoutMs,
        ).then((result) => {
          worker.lastOutput = result;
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
        if (deps.workers.has(args.name) || reservedWorkerNames.has(args.name)) {
          return `A worker named '${args.name}' already exists. Choose a different name.`;
        }

        reservedWorkerNames.add(args.name);
        let session: WorkerInfo["session"] | undefined;

        try {
          session = await deps.client.resumeSession(args.session_id, {
            model: config.copilotModel,
            onPermissionRequest: deps.permissionHandler,
          });

          const worker: WorkerInfo = {
            name: args.name,
            session,
            workingDir: "(attached)",
            status: "idle",
            originChannel: getCurrentSourceChannel(),
            workflowRunId: deps.getCurrentMessageContext?.()?.workflowRunId,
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
          if (session && !deps.workers.has(args.name)) {
            await session.destroy().catch(() => {});
          }
          const msg = err instanceof Error ? err.message : String(err);
          return `Failed to attach to session: ${msg}`;
        } finally {
          reservedWorkerNames.delete(args.name);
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
          const extras: string[] = [];
          if (rule.temporary && rule.expiresAt) {
            extras.push(`temporary until ${new Date(rule.expiresAt).toLocaleTimeString()}`);
          }
          if (rule.note) {
            extras.push(rule.note);
          }
          const detail = extras.length > 0 ? ` — ${extras.join(" — ")}` : "";
          return `• ${rule.kind}: ${rule.mode} (${source})${detail}`;
        });
        return `Permission rules:\n${lines.join("\n")}\n\nModes:\n• allow — always approve\n• deny — always block\n• heuristic — allow only when the request looks read-only / low-risk`;
      },
    }),

    defineTool("grant_temporary_write_access", {
      description:
        "Grant temporary write access only when Jonas explicitly confirms it in the current user message " +
        "(for example: 'write freigeben' or 'allow write'). Use this immediately before approved-zone " +
        "document/file edits that are blocked by the default write-deny policy, then restore write to deny when the work is done. " +
        "This does not bypass proposal-first or approval-only rules.",
      parameters: z.object({
        minutes: z.number().int().min(1).max(MAX_WRITE_GRANT_MINUTES).optional().describe(
          `How long the temporary write window should stay open (default ${DEFAULT_WRITE_GRANT_MINUTES}, max ${MAX_WRITE_GRANT_MINUTES})`
        ),
        note: z.string().optional().describe("Optional audit note explaining why the temporary write window exists"),
      }),
      handler: async (args) => {
        const context = deps.getCurrentMessageContext?.();
        if (!context || context.sourceType === "background") {
          return "Blocked: temporary write access can only be granted while responding to an explicit user message. Ask Jonas to reply exactly `write freigeben` or `allow write`.";
        }

        const prompt = stripSourceTag(context.prompt);
        if (!isExplicitWriteGrant(prompt)) {
          return "Blocked: temporary write access requires an explicit confirmation in the current message. Ask Jonas to reply exactly `write freigeben` or `allow write`.";
        }

        const minutes = args.minutes ?? DEFAULT_WRITE_GRANT_MINUTES;
        const note = args.note?.trim() || `Temporary write access approved from explicit ${context.sourceType} message: ${prompt}`;
        const expiresAt = grantTemporaryPermissionRule("write", "allow", minutes * 60_000, note);
        return `Temporary write access granted for ${minutes} minute(s), until ${new Date(expiresAt).toLocaleTimeString()}. Do the document work now, stay inside approved autonomy zones (Obsidian: ${APPROVED_OBSIDIAN_WRITE_COLLECTIONS}; documents: ${APPROVED_DOCUMENT_WRITE_FOLDERS}), and restore \`write\` to \`deny\` with \`set_permission_rule\` when finished. Out-of-zone or destructive work still needs a staged proposal and explicit approval. If you forget, it will expire automatically.`;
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
        if (args.kind === "write" && args.mode !== "deny") {
          return "Blocked: `set_permission_rule` can only tighten `write` back to `deny`. Use `grant_temporary_write_access` only when Jonas explicitly replies `write freigeben` or `allow write` in the current turn.";
        }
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

    defineTool("prepare_note_write_proposal", {
      description:
        "Prepare a structured Obsidian note write. " +
        "It resolves the final note path inside the configured work vault and normalizes create/update/write mode. " +
        "If the target collection is in the approved write list, write directly — no proposal needed. " +
        "Only pass the result to `stage_automation_proposal` when the target is outside approved zones.",
      parameters: z.object({
        path: z.string().trim().min(1).optional().describe("Absolute or vault-relative note path"),
        collection: z.string().trim().min(1).optional().describe("Collection like inbox, projects, areas, reference, people, or archive"),
        title: z.string().trim().min(1).optional().describe("Note title when using collection-based routing"),
        folder: z.string().trim().min(1).optional().describe("Optional subfolder inside the collection"),
        content: z.string().trim().min(1).describe("Exact markdown content to write"),
        mode: z.enum(["create", "update", "write"]).optional().describe("Create-only, update-only, or write/upsert semantics"),
      }),
      handler: async (args) => {
        const prepared = prepareNoteWriteProposal({
          note: {
            path: args.path,
            collection: args.collection,
            title: args.title,
            folder: args.folder,
            content: args.content,
            mode: args.mode,
          },
        });
        return prepared.ok ? JSON.stringify(prepared.value, null, 2) : prepared.note;
      },
    }),

    defineTool("prepare_meeting_note_write_proposal", {
      description:
        "Prepare a structured Obsidian meeting-note write. " +
        "It routes the note into the right vault surface when possible and builds a meeting-note markdown scaffold. " +
        "If the target collection is in the approved write list, write directly — no proposal needed. " +
        "Only stage a proposal via `stage_automation_proposal` when the target is outside approved zones.",
      parameters: z.object({
        surface: z.enum(["project-meetings", "people", "daily-notes"]).optional()
          .describe("Optional target surface. Omit it to let Max infer project-meetings, people, or daily-notes."),
        topic: z.string().trim().min(1).optional().describe("Meeting topic or title"),
        date: z.string().trim().min(1).optional().describe("Meeting date or day label"),
        project: z.string().trim().min(1).optional().describe("Project name for project-scoped meeting notes"),
        person: z.string().trim().min(1).optional().describe("Primary person note for relationship-scoped notes"),
        organizer: z.string().trim().min(1).optional().describe("Meeting organizer"),
        attendees: z.array(z.string().trim().min(1)).optional().describe("Meeting attendees"),
        summary: z.string().trim().min(1).optional().describe("Short summary"),
        notes: z.string().trim().min(1).optional().describe("Raw notes or structured meeting notes"),
        decisions: z.array(z.string().trim().min(1)).optional().describe("Decision bullets"),
        actionItems: z.array(z.string().trim().min(1)).optional().describe("Action item bullets"),
        followUps: z.array(z.string().trim().min(1)).optional().describe("Follow-up bullets"),
        relatedTaskIds: z.array(z.string().trim().min(1)).optional().describe("Linked Todoist task IDs or task references"),
        meetingId: z.string().trim().min(1).optional().describe("Calendar event or meeting identifier"),
        startAt: z.string().trim().min(1).optional().describe("Meeting start timestamp"),
        endAt: z.string().trim().min(1).optional().describe("Meeting end timestamp"),
        sourceEmailId: z.string().trim().min(1).optional().describe("Source Outlook message ID when the note comes from an invite or email"),
        mode: z.enum(["create", "update", "write"]).optional().describe("Create-only, update-only, or write/upsert semantics"),
      }),
      handler: async (args) => {
        const prepared = prepareMeetingNoteWriteProposal({
          meeting: {
            surface: args.surface,
            topic: args.topic,
            date: args.date,
            project: args.project,
            person: args.person,
            organizer: args.organizer,
            attendees: args.attendees,
            summary: args.summary,
            notes: args.notes,
            decisions: args.decisions,
            actionItems: args.actionItems,
            followUps: args.followUps,
            relatedTaskIds: args.relatedTaskIds,
            meetingId: args.meetingId,
            startAt: args.startAt,
            endAt: args.endAt,
            sourceEmailId: args.sourceEmailId,
            mode: args.mode,
          },
        });
        return prepared.ok ? JSON.stringify(prepared.value, null, 2) : prepared.note;
      },
    }),

    defineTool("prepare_file_write_proposal", {
      description:
        "Prepare a structured file or document write proposal before staging it. " +
        "It resolves the final target path, normalizes create/update/write mode, " +
        "and returns an exact payload you can pass to `stage_automation_proposal`.",
      parameters: z.object({
        path: z.string().trim().min(1).optional().describe("Absolute target path"),
        relativePath: z.string().trim().min(1).optional().describe("Relative target path when paired with baseDir"),
        baseDir: z.string().trim().min(1).optional().describe("Absolute base directory used with relativePath"),
        content: z.string().trim().min(1).describe("Exact file content to write"),
        mode: z.enum(["create", "update", "write"]).optional().describe("Create-only, update-only, or write/upsert semantics"),
      }),
      handler: async (args) => {
        const prepared = prepareFileWriteProposal({
          file: {
            path: args.path,
            relativePath: args.relativePath,
            baseDir: args.baseDir,
            content: args.content,
            mode: args.mode,
          },
        });
        return prepared.ok ? JSON.stringify(prepared.value, null, 2) : prepared.note;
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
            : workflow.activeStartHour !== null && workflow.activeEndHour !== null
            ? `every ${workflow.intervalMinutes ?? 0} minutes between ${String(workflow.activeStartHour).padStart(2, "0")}:00 and ${String(workflow.activeEndHour).padStart(2, "0")}:00`
            : `every ${workflow.intervalMinutes ?? 0} minutes`;
          const next = workflow.nextRunAt ? ` next: ${workflow.nextRunAt}` : "";
          return `• ${workflow.slug} — ${workflow.enabled ? "enabled" : "disabled"} — ${schedule}${next}\n  ${workflow.description}`;
        });

        return `Scheduled workflows:\n${lines.join("\n")}`;
      },
    }),

    defineTool("backfill_todoist_tasks_workgraph", {
      description:
        "Backfill workgraph metadata for existing Microsoft-scoped Todoist task entities so older tasks participate in dedup and scope classification. " +
        "Useful before task-sync reconciliation or when bootstrapping older task history.",
      parameters: z.object({
        dry_run: z.boolean().optional().describe("If true, report the changes without writing them"),
      }),
      handler: async (args) => {
        const stats = backfillMicrosoftTodoistTaskWorkgraph({
          dryRun: args.dry_run ?? false,
        });
        return [
          `Todoist task workgraph backfill ${stats.dryRun ? "previewed" : "completed"}.`,
          `scanned: ${stats.totalScanned}`,
          `updated: ${stats.updated}`,
          `skipped: ${stats.skipped}`,
          `errors: ${stats.errors}`,
        ].join("\n");
      },
    }),

    defineTool("prepare_todoist_create_execution", {
      description:
        "Prepare a structured Todoist create batch before staging proposals. " +
        "It normalizes new task payloads, applies workgraph defaults, suppresses duplicate creates that are already covered by existing Todoist task entities, " +
        "and returns ready-to-stage `create_task` proposal payloads.",
      parameters: z.object({
        tasks: z.array(
          z.object({
            content: z.string().trim().min(1).describe("Todoist task content/title"),
            description: z.string().trim().min(1).optional().describe("Optional task description"),
            projectId: z.string().trim().min(1).optional().describe("Todoist project ID"),
            projectName: z.string().trim().min(1).optional().describe("Todoist project name"),
            sectionId: z.string().trim().min(1).optional().describe("Todoist section ID"),
            sectionName: z.string().trim().min(1).optional().describe("Todoist section name"),
            labels: z.array(z.string().trim().min(1)).max(20).optional().describe("Labels to apply"),
            priority: z.number().int().min(1).max(4).optional().describe("Todoist priority 1-4"),
            dueString: z.string().trim().min(1).optional().describe("Natural-language due value"),
            dueDate: z.string().trim().min(1).optional().describe("Due date in YYYY-MM-DD form"),
            deadlineDate: z.string().trim().min(1).optional().describe("Deadline date in YYYY-MM-DD form"),
            sourceEmailId: z.string().trim().min(1).optional().describe("Optional source email/message ID"),
            workgraph: z.object({
              workspaceScope: z.string().trim().min(1).optional().describe("Workspace scope such as microsoft"),
              managedBy: z.string().trim().min(1).optional().describe("Max/user ownership hint"),
              primarySourceEntityId: z.string().trim().min(1).optional().describe("Primary canonical source entity"),
              supportingEntityIds: z.array(z.string().trim().min(1)).max(10).optional().describe("Supporting canonical entity IDs"),
              originWorkflowSlug: z.string().trim().min(1).optional().describe("Workflow slug that produced this create"),
              originWorkflowRunId: z.union([z.string().trim().min(1), z.number().int().positive()]).optional().describe("Workflow run reference"),
              originProposalId: z.number().int().positive().optional().describe("Prior proposal reference if applicable"),
              sourceDedupKey: z.string().trim().min(1).optional().describe("Source dedup key"),
              familyKey: z.string().trim().min(1).optional().describe("Family dedup key"),
              fingerprint: z.string().trim().min(1).optional().describe("Optional deterministic fingerprint override"),
              taskType: z.string().trim().min(1).optional().describe("Task type label"),
              explanation: z.string().trim().min(1).optional().describe("Why the task should exist"),
            }).optional().describe("Optional workgraph context used for scope classification and dedup"),
          }),
        ).min(1).max(50).describe("Requested Todoist tasks to normalize and stage"),
      }),
      handler: async (args) => {
        const records = listEntityCatalogRecords({
          entityType: "task",
          sourceSystem: "todoist",
          limit: 1000,
        });
        return JSON.stringify(
          prepareTodoistCreateExecution(
            records,
            args.tasks.map((task) => ({
              ...task,
              priority: task.priority === 1 || task.priority === 2 || task.priority === 3 || task.priority === 4
                ? task.priority
                : undefined,
            })),
          ),
          null,
          2,
        );
      },
    }),

    defineTool("prepare_todoist_reschedule_execution", {
      description:
        "Prepare a structured Todoist reschedule batch before mutating tasks. " +
        "It classifies each task by Microsoft scope, returns direct MCP batches for `managed` tasks, " +
        "and returns ready-to-stage proposal payloads for `dedup-only` tasks while keeping `context-only` or unclassified work blocked.",
      parameters: z.object({
        tasks: z.array(
          z.object({
            id: z.string().trim().min(1).describe("Todoist task ID"),
            date: z.string().trim().min(1).describe("Target due date or natural-language date"),
          }),
        ).min(1).max(50).describe("Requested reschedules to classify and normalize"),
      }),
      handler: async (args) => {
        const records = listEntityCatalogRecords({
          entityType: "task",
          sourceSystem: "todoist",
          limit: 1000,
        });
        return JSON.stringify(
          prepareTodoistRescheduleExecution(records, args.tasks),
          null,
          2,
        );
      },
    }),

    defineTool("prepare_todoist_update_execution", {
      description:
        "Prepare a structured Todoist low-risk update batch before mutating tasks. " +
        "Use this for dueString, deadlineDate, duration, labels, or priority changes. " +
        "It returns direct MCP batches for `managed` tasks, ready-to-stage proposal payloads for `dedup-only` tasks, " +
        "and blocks `context-only` or unclassified work.",
      parameters: z.object({
        tasks: z.array(
          z.object({
            id: z.string().trim().min(1).describe("Todoist task ID"),
            dueString: z.string().trim().min(1).optional().describe("Natural-language due value"),
            deadlineDate: z.string().trim().min(1).optional().describe("Deadline date in YYYY-MM-DD form"),
            duration: z.string().trim().min(1).optional().describe("Duration value supported by the Todoist MCP"),
            labels: z.array(z.string().trim().min(1)).max(20).optional().describe("Labels to set on the task"),
            priority: z.number().int().min(1).max(4).optional().describe("Todoist priority 1-4"),
          }),
        ).min(1).max(50).describe("Requested low-risk updates to classify and normalize"),
      }),
      handler: async (args) => {
        const records = listEntityCatalogRecords({
          entityType: "task",
          sourceSystem: "todoist",
          limit: 1000,
        });
        return JSON.stringify(
          prepareTodoistUpdateExecution(
            records,
            args.tasks.map((task) => ({
              ...task,
              priority: task.priority === 1 || task.priority === 2 || task.priority === 3 || task.priority === 4
                ? task.priority
                : undefined,
            })),
          ),
          null,
          2,
        );
      },
    }),

    defineTool("prepare_todoist_enrichment_execution", {
      description:
        "Prepare a structured Todoist enrichment batch for Microsoft tasks. " +
        "It inspects existing Todoist task entities, detects higher-confidence priority or clarity improvements, " +
        "returns direct low-risk updates for `managed` tasks, proposal payloads for `dedup-only` tasks and rewrite-only suggestions, " +
        "and explains blocked rewrite suggestions that still need human review.",
      parameters: z.object({
        taskIds: z.array(z.string().trim().min(1)).max(100).optional()
          .describe("Optional Todoist task IDs to scope enrichment; omit to inspect recent Microsoft Todoist tasks."),
      }),
      handler: async (args) => {
        const records = listEntityCatalogRecords({
          limit: 1000,
        });
        return JSON.stringify(
          prepareTodoistEnrichmentExecution(records, args.taskIds),
          null,
          2,
        );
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

    defineTool("get_shown_items", {
      description:
        "List recently shown workflow items so recurring background routines can avoid resurfacing the same emails or suggestions every run. " +
        "Use before generating recurring inbox, task, briefing, or prep reports.",
      parameters: z.object({
        workflow_slug: z.string().trim().min(1).describe("Workflow slug such as inbox-delta, task-sync, or morning-brief"),
        workflow_slugs: z.array(z.string().trim().min(1)).max(10).optional().describe("Optional additional workflow slugs to search when related recurring lanes should share dedup memory"),
        item_type: z.string().trim().min(1).describe("Item bucket such as email, task-hygiene-item, meeting-prep-item, or briefing-item"),
        since_hours: z.number().int().min(1).max(24 * 30).optional().describe("Lookback window in hours (default 24)"),
        state_hash: z.string().trim().min(1).optional().describe("Optional current-state fingerprint; when provided, only unchanged previously surfaced items are returned"),
        limit: z.number().int().min(1).max(200).optional().describe("Maximum records to return (default 50)"),
      }),
      handler: async (args) => {
        const items = listShownItems({
          workflowSlug: args.workflow_slug,
          workflowSlugs: args.workflow_slugs,
          itemType: args.item_type,
          sinceHours: args.since_hours,
          stateHash: args.state_hash,
          limit: args.limit,
        });
        return items.length === 0 ? "[]" : JSON.stringify(items, null, 2);
      },
    }),

    defineTool("mark_items_shown", {
      description:
        "Record the exact items you surfaced in a recurring workflow report so future runs can suppress duplicates until something materially changes. " +
        "When you know the underlying entity, include it so Max can store a canonical entity-backed dedup key instead of a workflow-local raw key.",
      parameters: z.object({
        items: z.array(
          z.object({
            workflow_slug: z.string().trim().min(1).describe("Workflow slug such as inbox-delta, task-sync, or morning-brief"),
            item_type: z.string().trim().min(1).describe("Item bucket such as email or todoist-followup"),
            item_key: z.string().trim().min(1).describe("Stable dedup key such as an Outlook item ID or sender+subject+timestamp"),
            title: z.string().optional().describe("Optional short title for operator review"),
            summary: z.string().optional().describe("Optional short summary of why the item was shown"),
            state_hash: z.string().optional().describe("Optional current-state fingerprint so unchanged items stay suppressed until their state changes"),
            entity: ENTITY_DESCRIPTOR_SCHEMA.optional().describe("Optional canonical entity descriptor; when present, Max stores the entity's canonical ID as the dedup key"),
          }),
        ).min(1).max(50).describe("Items actually surfaced to Jonas in the visible report"),
      }),
      handler: async (args) => {
        const workflowRunId = deps.getCurrentMessageContext?.()?.workflowRunId;
        const normalizedItems: Array<{
          workflowSlug: string;
          itemType: string;
          itemKey: string;
          title?: string;
          summary?: string;
          stateHash?: string;
          workflowRunId?: number;
          canonicalEntityId?: string;
        }> = [];
        let canonicalized = 0;
        for (const item of args.items) {
          let itemKey = item.item_key;
          let canonicalEntityId: string | undefined;
          if (item.entity) {
            try {
              const resolvedItem = resolveShownItemKey({
                itemKey: item.item_key,
                entity: mapToolEntityDescriptor(item.entity),
              });
              itemKey = resolvedItem.itemKey;
              canonicalEntityId = resolvedItem.canonicalEntityId;
              if (canonicalEntityId) {
                canonicalized += 1;
              }
            } catch (err) {
              return `Invalid entity on shown item '${item.title ?? item.item_key}': ${describeError(err)}`;
            }
          }

          normalizedItems.push({
            workflowSlug: item.workflow_slug,
            itemType: item.item_type,
            itemKey,
            title: item.title,
            summary: item.summary,
            stateHash: item.state_hash,
            workflowRunId,
            canonicalEntityId,
          });
        }

        const recorded = markShownItems(normalizedItems);
        return canonicalized > 0
          ? `Recorded ${recorded} shown item(s); ${canonicalized} use canonical entity IDs.`
          : `Recorded ${recorded} shown item(s).`;
      },
    }),

    defineTool("stage_automation_proposal", {
      description:
        "Stage a side effect for explicit approval before execution. " +
        "Use for work that the autonomy profile classifies as proposal-required: " +
        "email sends, calendar mutations, Todoist task deletion, completing user-created tasks, " +
        "Obsidian writes outside approved collections, document writes outside approved folders, or destructive actions. " +
        "Do NOT use for autonomous work (task creation, approved-zone note writes, managed-task hygiene) — just do that directly and report. " +
        "Attach canonical entities when known so later workflows can deduplicate and trace the work by entity. " +
        "For Microsoft Todoist work, keep `dedup-only` and `context-only` tasks proposal-first; only `managed` tasks are eligible for autonomous work.",
      parameters: z.object({
        kind: z.enum(AUTOMATION_PROPOSAL_KINDS).describe("Target system for the mutation"),
        action: z.string().describe("Short action slug like create_task, flag_email, or scaffold_project"),
        title: z.string().describe("Short review title shown in proposal lists"),
        summary: z.string().describe("Concise human summary of what would change and why"),
        details: z.string().optional().describe("Optional richer review notes, bullets, or operator guidance"),
        payload_json: z.string().optional().describe("Optional machine-readable JSON plan the model can inspect later when applying the approved action"),
        source_workflow: z.string().optional().describe("Optional workflow slug or skill name that produced the proposal"),
        entities: z.array(ENTITY_DESCRIPTOR_SCHEMA).max(10).optional().describe("Optional source/target entities to link to the proposal using canonical IDs"),
      }),
      handler: async (args) => {
        const workflowRunId = deps.getCurrentMessageContext?.()?.workflowRunId;
        let payload: Record<string, unknown> | undefined;
        let todoistWorkgraph: ReturnType<typeof parseTodoistWorkgraph> | undefined;
        if (args.payload_json) {
          try {
            const parsed = JSON.parse(args.payload_json) as unknown;
            if (isRecord(parsed)) {
              payload = parsed;
            }
          } catch (err) {
            return `Invalid payload_json: ${describeError(err)}`;
          }
        }
        if (payload && args.kind === "todoist") {
          try {
            payload = normalizeTodoistProposalPayload(payload, {
              sourceWorkflow: args.source_workflow,
              workflowRunId,
              defaultManagedBy: "max",
            }).payload;
            todoistWorkgraph = parseTodoistWorkgraph(payload);
          } catch (err) {
            return `Invalid payload_json: ${describeError(err)}`;
          }
        }
        const payloadJson = payload ? JSON.stringify(payload) : undefined;

        const explicitEntities = (args.entities ?? []).map((entity) => mapToolEntityDescriptor(entity));
        const inferredEntities = extractProposalEntities({
          kind: args.kind,
          title: args.title,
          summary: args.summary,
        }, payload);
        const proposalEntities = [...explicitEntities, ...inferredEntities];
        const entityValidationError = validateCanonicalEntities(proposalEntities);
        if (entityValidationError) {
          return `Invalid entity descriptor: ${entityValidationError}`;
        }
        let resolvedProposalEntities: ReturnType<typeof resolveAutomationProposalEntities>;
        try {
          resolvedProposalEntities = resolveAutomationProposalEntities(proposalEntities);
        } catch (err) {
          return `Invalid entity descriptor: ${describeError(err)}`;
        }
        const proposalDedupState = buildAutomationProposalDedupState({
          kind: args.kind,
          action: args.action,
          title: args.title,
          summary: args.summary,
          payload,
          resolvedEntities: resolvedProposalEntities.map((entity) => ({
            canonicalId: entity.record.canonicalId,
            entityRole: entity.entityRole,
          })),
        });

        const openDuplicate = proposalDedupState.dedupKey
          ? findOpenAutomationProposalByDedupKey(proposalDedupState.dedupKey)
          : undefined;
        if (openDuplicate) {
          recordStagedAutomationProposalId(deps.getCurrentMessageContext?.(), openDuplicate.id);
          let entitySuffix = "";
          if (proposalEntities.length > 0) {
            try {
              const linkedEntities = linkAutomationProposalEntities(openDuplicate.id, proposalEntities, {
                workflowRunId,
                workflowEntityEventKind: "proposal_staged",
                workflowEntityEventPayload: {
                  proposalKind: args.kind,
                  proposalAction: args.action,
                  sourceWorkflow: args.source_workflow,
                  dedupReused: true,
                },
              });
              const refreshedDedupState = buildAutomationProposalDedupState({
                kind: args.kind,
                action: args.action,
                title: args.title,
                summary: args.summary,
                payload,
                resolvedEntities: linkedEntities.map((entity) => ({
                  canonicalId: entity.canonicalId,
                  entityRole: entity.entityRole,
                })),
              });
              updateAutomationProposalDedupFields({
                id: openDuplicate.id,
                primaryEntityId: refreshedDedupState.primaryEntityId,
                linkedEntityIdsJson: refreshedDedupState.linkedEntityIdsJson,
                dedupKey: refreshedDedupState.dedupKey,
              });
              recordAutomationProposalEntityRelationships(linkedEntities, {
                proposalId: openDuplicate.id,
                workflowRunId,
                createdBy: workflowRunId ? "workflow" : "manual",
              });
              entitySuffix = ` Refreshed ${linkedEntities.length} canonical entit${linkedEntities.length === 1 ? "y" : "ies"}.`;
            } catch (err) {
              entitySuffix = ` Entity catalog warning: ${describeError(err)}.`;
            }
          }
          return `Equivalent automation proposal #${openDuplicate.id} is already ${openDuplicate.status}; reused it instead of staging a duplicate. Show it to Jonas and wait for a fresh user reply or explicit Telegram/TUI approval before deciding it.${entitySuffix}`;
        }

        if (args.kind === "todoist" && isTodoistCreateAction(args.action)) {
          const existingTaskMatch = findTodoistTaskEntityMatch(
            listEntityCatalogRecords({
              entityType: "task",
              sourceSystem: "todoist",
              limit: 500,
            }),
            todoistWorkgraph,
          );
          if (existingTaskMatch) {
            let relationshipSuffix = "";
            if (resolvedProposalEntities.length > 0) {
              try {
                const recorded = recordTaskTargetEntityRelationships(
                  existingTaskMatch.record.canonicalId,
                  resolvedProposalEntities.map((entity) => ({
                    canonicalId: entity.record.canonicalId,
                    entityRole: entity.entityRole,
                  })),
                  {
                    workflowRunId,
                    createdBy: workflowRunId ? "workflow" : "manual",
                    metadata: {
                      dedupMatch: existingTaskMatch.matchType,
                      sourceWorkflow: args.source_workflow ?? null,
                    },
                  },
                );
                if (recorded > 0) {
                  recordTaskTargetAutolinkEvents(
                    existingTaskMatch.record.canonicalId,
                    resolvedProposalEntities.map((entity) => ({
                      canonicalId: entity.record.canonicalId,
                      entityRole: entity.entityRole,
                    })),
                    {
                      workflowRunId,
                      payload: {
                        dedupMatch: existingTaskMatch.matchType,
                        sourceWorkflow: args.source_workflow ?? null,
                      },
                    },
                  );
                  relationshipSuffix = ` Linked ${recorded} relationship${recorded === 1 ? "" : "s"} to the existing task entity.`;
                }
              } catch (err) {
                relationshipSuffix = ` Relationship warning: ${describeError(err)}.`;
              }
            }
            const existingTitle = existingTaskMatch.record.title ?? existingTaskMatch.record.canonicalId;
            return `Existing Todoist task '${existingTitle}' already covers this work (${describeTodoistTaskMatch(existingTaskMatch.matchType)}); skipped staging a duplicate proposal.${relationshipSuffix}`;
          }
        }

        let id: number;
        try {
          id = createAutomationProposal({
            kind: args.kind,
            action: args.action,
            title: args.title,
            summary: args.summary,
            details: args.details,
            payloadJson,
            sourceWorkflow: args.source_workflow,
            workflowRunId,
            primaryEntityId: proposalDedupState.primaryEntityId,
            linkedEntityIdsJson: proposalDedupState.linkedEntityIdsJson,
            dedupKey: proposalDedupState.dedupKey,
          });
        } catch (err) {
          if (!proposalDedupState.dedupKey || !isAutomationProposalDedupConstraintError(err)) {
            throw err;
          }
          const existingProposal = findOpenAutomationProposalByDedupKey(proposalDedupState.dedupKey);
          if (!existingProposal) {
            throw err;
          }
          recordStagedAutomationProposalId(deps.getCurrentMessageContext?.(), existingProposal.id);
          let entitySuffix = "";
          if (proposalEntities.length > 0) {
            try {
              const linkedEntities = linkAutomationProposalEntities(existingProposal.id, proposalEntities, {
                workflowRunId,
                workflowEntityEventKind: "proposal_staged",
                workflowEntityEventPayload: {
                  proposalKind: args.kind,
                  proposalAction: args.action,
                  sourceWorkflow: args.source_workflow,
                  dedupReused: true,
                },
              });
              const refreshedDedupState = buildAutomationProposalDedupState({
                kind: args.kind,
                action: args.action,
                title: args.title,
                summary: args.summary,
                payload,
                resolvedEntities: linkedEntities.map((entity) => ({
                  canonicalId: entity.canonicalId,
                  entityRole: entity.entityRole,
                })),
              });
              updateAutomationProposalDedupFields({
                id: existingProposal.id,
                primaryEntityId: refreshedDedupState.primaryEntityId,
                linkedEntityIdsJson: refreshedDedupState.linkedEntityIdsJson,
                dedupKey: refreshedDedupState.dedupKey,
              });
              recordAutomationProposalEntityRelationships(linkedEntities, {
                proposalId: existingProposal.id,
                workflowRunId,
                createdBy: workflowRunId ? "workflow" : "manual",
              });
              entitySuffix = ` Refreshed ${linkedEntities.length} canonical entit${linkedEntities.length === 1 ? "y" : "ies"}.`;
            } catch (linkErr) {
              entitySuffix = ` Entity catalog warning: ${describeError(linkErr)}.`;
            }
          }
          return `Equivalent automation proposal #${existingProposal.id} is already ${existingProposal.status}; reused it instead of staging a duplicate. Show it to Jonas and wait for a fresh user reply or explicit Telegram/TUI approval before deciding it.${entitySuffix}`;
        }

        recordStagedAutomationProposalId(deps.getCurrentMessageContext?.(), id);
        let entitySuffix = "";
        if (proposalEntities.length > 0) {
          try {
            const linkedEntities = linkAutomationProposalEntities(id, proposalEntities, {
              workflowRunId,
              workflowEntityEventKind: "proposal_staged",
              workflowEntityEventPayload: {
                proposalKind: args.kind,
                proposalAction: args.action,
                sourceWorkflow: args.source_workflow,
              },
            });
            recordAutomationProposalEntityRelationships(linkedEntities, {
              proposalId: id,
              workflowRunId,
              createdBy: workflowRunId ? "workflow" : "manual",
            });
            entitySuffix = ` Linked ${linkedEntities.length} canonical entit${linkedEntities.length === 1 ? "y" : "ies"}.`;
          } catch (err) {
            entitySuffix = ` Entity catalog warning: ${describeError(err)}.`;
          }
        }

        return `Automation proposal #${id} staged [${args.kind}/${args.action}]. Review it with get_automation_proposal or list_automation_proposals, then wait for a fresh user reply or explicit Telegram/TUI approval before deciding it.${entitySuffix}`;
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
        return `Automation proposals:\n${lines.join("\n\n")}`;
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
        const linkedEntities = listAutomationProposalEntities(args.proposal_id);
        const details = proposal.details
          ? `\n\n<details>\n${humanizeProposalBody(proposal.details)}\n</details>`
          : "";
        const payload = proposal.payloadJson ? `\n\n<payload_json>\n${proposal.payloadJson}\n</payload_json>` : "";
        const entities = linkedEntities.length > 0
          ? `\n\n<entities>\n${JSON.stringify(linkedEntities.map((entity) => ({
            role: entity.entityRole,
            canonical_id: entity.canonicalId,
            type: entity.entityType,
            source_system: entity.sourceSystem,
            title: entity.title,
            summary: entity.summary,
            linked_at: entity.linkedAt,
          })), null, 2)}\n</entities>`
          : "";
        const decision = proposal.decisionNote
          ? `\n\n<decision_note>\n${humanizeProposalBody(proposal.decisionNote)}\n</decision_note>`
          : "";
        const result = proposal.resultNote
          ? `\n\n<result_note>\n${humanizeProposalBody(proposal.resultNote)}\n</result_note>`
          : "";
        const source = proposal.sourceWorkflow ? `\nSource workflow: ${proposal.sourceWorkflow}` : "";
        const decided = proposal.decidedAt ? `\nDecided at: ${proposal.decidedAt}` : "";
        const executionStarted = proposal.executionStartedAt ? `\nExecution started: ${proposal.executionStartedAt}` : "";
        const completedLabel = proposal.status === "failed"
          ? "Failed at"
          : proposal.status === "applied"
            ? "Applied at"
            : proposal.status === "expired"
              ? "Expired at"
              : "Completed at";
        const completed = proposal.completedAt ? `\n${completedLabel}: ${proposal.completedAt}` : "";
        return `Automation proposal #${proposal.id}\nStatus: ${proposal.status}\nTarget: ${proposal.kind}/${proposal.action}\nTitle: ${humanizeProposalTitle(proposal.title)}\nSummary: ${humanizeProposalBody(proposal.summary)}${source}\nCreated: ${proposal.createdAt}${decided}${executionStarted}${completed}${details}${payload}${entities}${decision}${result}`;
      },
    }),

    defineTool("get_entity_timeline", {
      description:
        "Get the related-entity timeline for one canonical entity. " +
        "Returns linked proposals plus connected tasks, emails, meetings, notes, and documents in date order.",
      parameters: z.object({
        canonical_id: z.string().describe("Canonical entity ID such as task:v1:... or email:v1:..."),
      }),
      handler: async (args) => {
        const timeline = getEntityTimeline(args.canonical_id);
        if (timeline.length === 0) {
          return `No related timeline entries found for ${args.canonical_id}.`;
        }

        const lines = timeline.map((entry) => {
          const icon = entry.entityType === "email"
            ? "📧"
            : entry.entityType === "task"
              ? "✅"
              : entry.entityType === "meeting"
                ? "📅"
                : entry.entityType === "note"
                  ? "📝"
                  : entry.entityType === "document"
                    ? "📄"
                    : "🧠";
          return `• ${entry.timestamp} | ${icon} ${entry.title} | ${entry.relationship} | ${entry.canonicalId}`;
        });
        return `Entity timeline for ${args.canonical_id}:\n${lines.join("\n")}`;
      },
    }),

    defineTool("claim_automation_proposal_execution", {
      description:
        "Claim one approved automation proposal for execution so automatic workers do not apply it twice. " +
        "Use this immediately before any non-local side effect for an approved proposal.",
      parameters: z.object({
        proposal_id: z.number().int().describe("Automation proposal ID"),
      }),
      handler: async (args) => {
        const claimed = claimAutomationProposalExecution(args.proposal_id);
        if (claimed) {
          return `Automation proposal #${args.proposal_id} claimed for execution.`;
        }

        const proposal = getAutomationProposal(args.proposal_id);
        if (!proposal) {
          return `Automation proposal #${args.proposal_id} not found.`;
        }
        if (proposal.status !== "approved") {
          return `Automation proposal #${args.proposal_id} was not claimed because it is ${proposal.status}.`;
        }
        if (proposal.executionStartedAt) {
          return `Automation proposal #${args.proposal_id} was already claimed for execution at ${proposal.executionStartedAt}.`;
        }
        return `Automation proposal #${args.proposal_id} was not claimed.`;
      },
    }),

    defineTool("approve_automation_proposal", {
      description:
        "Mark a staged automation proposal as approved after Jonas explicitly confirms it in a later user turn. " +
        "Never use this in the same turn that staged or reused the proposal. " +
        "Supported proposals will auto-execute in the background after approval.",
      parameters: z.object({
        proposal_id: z.number().int().describe("Automation proposal ID"),
        note: z.string().optional().describe("Optional approval note or scope clarification"),
      }),
      handler: async (args) => {
        const blocked = guardAutomationProposalDecision({
          proposalId: args.proposal_id,
          decision: "approved",
          context: deps.getCurrentMessageContext?.(),
        });
        if (blocked) {
          return blocked;
        }

        const updated = decideAutomationProposal(args.proposal_id, "approved", args.note);
        if (!updated) {
          return `Automation proposal #${args.proposal_id} could not be approved. It may not exist or may already be decided.`;
        }

        queueApprovedProposalExecution(args.proposal_id);
        return `Automation proposal #${args.proposal_id} approved. Automatic execution has been queued; do not execute it again manually unless Jonas explicitly asks for a retry after it fails.`;
      },
    }),

    defineTool("reject_automation_proposal", {
      description:
        "Reject a staged automation proposal after Jonas explicitly declines it in a later user turn. " +
        "Never use this in the same turn that staged or reused the proposal. " +
        "Use to clear pending side effects without deleting the audit trail.",
      parameters: z.object({
        proposal_id: z.number().int().describe("Automation proposal ID"),
        note: z.string().optional().describe("Optional rejection note"),
      }),
      handler: async (args) => {
        const blocked = guardAutomationProposalDecision({
          proposalId: args.proposal_id,
          decision: "rejected",
          context: deps.getCurrentMessageContext?.(),
        });
        if (blocked) {
          return blocked;
        }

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

    defineTool("complete_todoist_automation_proposal", {
      description:
        "Mark an approved Todoist automation proposal as applied or failed after execution, " +
        "and register the verified Todoist task in the local work graph when creation succeeds.",
      parameters: z.object({
        proposal_id: z.number().int().describe("Automation proposal ID"),
        outcome: z.enum(["applied", "failed"]).describe("Execution result"),
        note: z.string().optional().describe("Optional execution note or failure reason"),
        task: z.object({
          id: z.string().describe("Verified Todoist task ID"),
          content: z.string().optional().describe("Verified task title/content"),
          projectId: z.string().optional().describe("Verified Todoist project ID"),
          projectName: z.string().optional().describe("Verified project name"),
          sectionId: z.string().optional().describe("Verified Todoist section ID"),
          sectionName: z.string().optional().describe("Verified section name"),
          dueDate: z.string().optional().describe("Verified due date in YYYY-MM-DD form when available"),
          deadlineDate: z.string().optional().describe("Verified deadline date in YYYY-MM-DD form when available"),
          priority: z.number().int().min(1).max(4).optional().describe("Verified Todoist priority"),
          url: z.string().optional().describe("Verified Todoist deeplink or web URL"),
        }).optional().describe("Required when outcome is applied"),
      }),
      handler: async (args) => {
        if (args.outcome === "applied" && !args.task) {
          return `Automation proposal #${args.proposal_id} could not be marked applied because the verified Todoist task details were missing.`;
        }
        const proposal = getAutomationProposal(args.proposal_id);
        if (!proposal || proposal.kind !== "todoist") {
          return `Automation proposal #${args.proposal_id} is not a Todoist proposal.`;
        }

        let note = args.note;
        if (args.outcome === "applied" && args.task) {
          const catalogWarning = linkAppliedTodoistTaskEntity(args.proposal_id, {
            taskId: args.task.id,
            content: args.task.content,
            projectId: args.task.projectId,
            projectName: args.task.projectName,
            sectionId: args.task.sectionId,
            sectionName: args.task.sectionName,
            dueDate: args.task.dueDate,
            deadlineDate: args.task.deadlineDate,
            priority: args.task.priority as 1 | 2 | 3 | 4 | undefined,
            url: args.task.url,
          });
          if (catalogWarning) {
            note = note
              ? `${note}\n\n${catalogWarning}`
              : catalogWarning;
          }
        }

        const updated = completeAutomationProposal(args.proposal_id, args.outcome, note);
        if (updated && args.outcome === "applied") {
          triggerCompletionFeedback(args.proposal_id);
        }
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

    defineTool("store_reflection", {
      description:
        "Store a structured reflection from the current session or workflow run. " +
        "Use after completing key workflows to capture durable learnings, preferences, patterns, or judgment calls.",
      parameters: z.object({
        reflection_type: z.enum(SESSION_REFLECTION_TYPES)
          .describe("Type of reflection: learning, preference, pattern, or judgment"),
        content: z.string().trim().min(1).describe("The reflection itself in 1-2 crisp sentences"),
        confidence: z.number().min(0).max(1).optional().describe("Optional confidence score from 0.0 to 1.0"),
        entity_ids: z.array(z.string().trim().min(1)).max(12).optional()
          .describe("Optional related canonical entity IDs or stable labels"),
        workflow_slug: z.string().trim().min(1).optional()
          .describe("Optional workflow slug override when storing outside the active workflow context"),
      }),
      handler: async (args) => {
        const reflection = storeReflection({
          workflowSlug: args.workflow_slug,
          workflowRunId: deps.getCurrentMessageContext?.()?.workflowRunId,
          reflectionType: args.reflection_type,
          content: args.content,
          confidence: args.confidence,
          entityIds: args.entity_ids,
        });
        return `Reflection #${reflection.id} stored for ${reflection.workflowSlug ?? "interactive-session"}: ${reflection.content}`;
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

    defineTool("search_memory", {
      description:
        "Search across all memory tiers: promoted core facts, long-term memories, session reflections, and the entity catalog.",
      parameters: z.object({
        query: z.string().trim().min(1).describe("Search term"),
        tier: z.enum(["core", "memory", "reflection", "entity", "all"]).optional()
          .describe("Optional tier filter (default: all)"),
        limit: z.number().int().min(1).max(20).optional().describe("Max results to return (default 10)"),
      }),
      handler: async (args) => {
        const results = searchAllMemoryTiers({
          query: args.query,
          tier: args.tier,
          limit: args.limit,
        });
        if (results.length === 0) {
          return "No matching memory results found.";
        }

        const lines = results.map((result) =>
          `• [${result.tier}] ${result.title} | ${result.content} | ${result.id}`
        );
        return `Memory search results:\n${lines.join("\n")}`;
      },
    }),

    defineTool("get_core_context", {
      description:
        "View the cached Tier 1 core context block that is injected into every orchestrator session.",
      parameters: z.object({}),
      handler: async () => {
        const block = getCachedCoreContext();
        return block || "The core context cache is empty.";
      },
    }),

    defineTool("refresh_core_context", {
      description:
        "Refresh the Tier 1 core context cache and run the recall-frequency promotion cycle before rebuilding it.",
      parameters: z.object({}),
      handler: async () => {
        const cycle = runPromotionCycle();
        refreshCoreContext();
        return `Core context refreshed. Promotion candidates: ${cycle.candidates}. Newly promoted: ${cycle.promoted}.`;
      },
    }),

    defineTool("get_recent_reflections", {
      description:
        "List recent stored reflections. Use to inspect what Max has learned from recent workflows " +
        "or to review learnings for a specific workflow lane.",
      parameters: z.object({
        workflow_slug: z.string().trim().min(1).optional().describe("Optional workflow slug filter"),
        reflection_type: z.enum(SESSION_REFLECTION_TYPES).optional().describe("Optional reflection type filter"),
        days: z.number().int().min(1).max(90).optional().describe("Only include reflections from the last N days"),
        limit: z.number().int().min(1).max(25).optional().describe("Max reflections to return (default 10)"),
      }),
      handler: async (args) => {
        const reflections = getRecentReflections({
          workflowSlug: args.workflow_slug,
          type: args.reflection_type,
          days: args.days,
          limit: args.limit,
        });
        if (reflections.length === 0) {
          return "No recent reflections found.";
        }
        const lines = reflections.map((reflection) => {
          const entities = reflection.entityIds.length > 0 ? ` | entities: ${reflection.entityIds.join(", ")}` : "";
          return `• #${reflection.id} [${reflection.reflectionType}] ${reflection.workflowSlug ?? "interactive"} | ${reflection.content} | confidence ${reflection.confidence.toFixed(2)}${entities}`;
        });
        return `Recent reflections:\n${lines.join("\n")}`;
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

    // Work Context
    defineTool("get_accounts", {
      description:
        "List active accounts and customers Max is tracking. Use proactively when generating briefings, " +
        "answering questions about work, or identifying which account a contact belongs to.",
      parameters: z.object({
        status: z.string().optional().default("active").describe("Filter by status (default: active)"),
        priority: z.string().optional().describe("Filter by priority (critical/high/normal/low)"),
        limit: z.number().int().optional().default(20).describe("Max results to return (default: 20)"),
      }),
      handler: async (args) => {
        const rows = getAccounts({ status: args.status, priority: args.priority, limit: args.limit });
        if (rows.length === 0) return "No accounts found.";
        const lines = rows.map(
          (a) => `• [${a.id}] ${a.name} | priority: ${a.priority} | status: ${a.status}${a.owner ? ` | owner: ${a.owner}` : ""}`,
        );
        return `${rows.length} account(s):\n${lines.join("\n")}`;
      },
    }),    defineTool("get_contacts", {
      description:
        "Search contacts Max is tracking. Use to find key people by name or email, " +
        "or list contacts for a specific account.",
      parameters: z.object({
        query: z.string().optional().describe("Name or email search string"),
        account_id: z.number().int().optional().describe("Filter by account ID"),
        role: z.string().optional().describe("Filter by role (customer/partner/internal/stakeholder)"),
        limit: z.number().int().optional().default(20).describe("Max results to return (default: 20)"),
      }),
      handler: async (args) => {
        const rows = getContacts({ query: args.query, account_id: args.account_id, role: args.role, limit: args.limit });
        if (rows.length === 0) return "No contacts found.";
        const lines = rows.map(
          (c) =>
            `• ${c.name}${c.email ? ` <${c.email}>` : ""}` +
            `${c.role ? ` | role: ${c.role}` : ""}` +
            `${c.account_id ? ` | account_id: ${c.account_id}` : ""}` +
            `${c.last_interaction ? ` | last: ${c.last_interaction}` : ""}`,
        );
        return `${rows.length} contact(s):\n${lines.join("\n")}`;
      },
    }),    defineTool("get_workstreams", {
      description:
        "List active workstreams and projects Max is tracking, with health scores. " +
        "Use when briefing, identifying at-risk work, or checking project status.",
      parameters: z.object({
        account_id: z.number().int().optional().describe("Filter by account ID"),
        status: z.string().optional().default("active").describe("Filter by status (default: active)"),
        priority: z.string().optional().describe("Filter by priority"),
        limit: z.number().int().optional().default(20).describe("Max results to return (default: 20)"),
      }),
      handler: async (args) => {
        const rows = getWorkstreams({ account_id: args.account_id, status: args.status, priority: args.priority, limit: args.limit });
        if (rows.length === 0) return "No workstreams found.";
        const lines = rows.map(
          (w) =>
            `• ${w.name}${w.health_score <= 3 ? " ⚠️" : ""}` +
            ` | status: ${w.status} | priority: ${w.priority}` +
            ` | health: ${w.health_score}/10` +
            `${w.deadline ? ` | deadline: ${w.deadline}` : ""}` +
            `${w.account_id ? ` | account_id: ${w.account_id}` : ""}`,
        );
        return `${rows.length} workstream(s):\n${lines.join("\n")}`;
      },
    }),    defineTool("get_goals", {
      description:
        "Read the current strategic priorities from the user-managed goals file. " +
        "Use before triage, scheduling, morning briefing, or task prioritization so Max can align recommendations to stated goals.",
      parameters: z.object({}),
      handler: async () => {
        try {
          const goals = getGoals();
          if (!goals.exists) {
            return JSON.stringify({
              sourcePath: goals.sourcePath,
              sourceType: goals.sourceType,
              exists: false,
              priorities: [],
              guidance:
                "No goals file exists yet. Create this file with a top-level `priorities` array containing `name`, `rank`, `description`, and `time_target`.",
            }, null, 2);
          }
          return JSON.stringify(goals, null, 2);
        } catch (err) {
          return `Could not read goals from ${chiefOfStaffProfile.goalsPath}: ${describeError(err)}`;
        }
      },
    }),    defineTool("get_workflow_health_scorecard", {
      description:
        "Summarize workflow success rates over the last 24 hours. " +
        "Use in status checks and briefings to spot degraded or failing automation.",
      parameters: z.object({}),
      handler: async () => {
        const rows = getWorkflowHealthScorecard();
        if (rows.length === 0) {
          return "No completed or failed workflow runs were recorded in the last 24 hours.";
        }
        const lines = rows.map(
          (row) =>
            `• ${row.icon} ${row.workflowSlug} | ${Math.round(row.successRate * 100)}% success` +
            ` | ${row.successfulRuns}/${row.totalRuns} successful` +
            `${row.failedRuns > 0 ? ` | ${row.failedRuns} failed` : ""}`,
        );
        return `Workflow health (24h):\n${lines.join("\n")}`;
      },
    }),    defineTool("get_daily_summary_snapshot", {
      description:
        "Return today's local-time activity snapshot for the daily summary workflow: " +
        "workflow runs, proposal activity, meeting notes, commitments, and recovered failures.",
      parameters: z.object({}),
      handler: async () => {
        return JSON.stringify(getDailySummarySnapshot(), null, 2);
      },
    }),    defineTool("upsert_account", {
      description:
        "Create or update an account/customer Max is tracking. Call when the user mentions a customer, " +
        "or when you detect a new account from WorkIQ context.",
      parameters: z.object({
        name: z.string().describe("Account name"),
        slug: z.string().optional().describe("URL-safe unique identifier for the account"),
        owner: z.string().optional().describe("Owner or primary contact at Max's org"),
        priority: z.enum(["critical", "high", "normal", "low"]).optional().describe("Account priority"),
        status: z.enum(["active", "paused", "closed"]).optional().describe("Account status"),
        metadata_json: z.string().optional().describe("Optional JSON metadata string"),
      }),
      handler: async (args) => {
        const id = upsertAccount({
          name: args.name,
          slug: args.slug ?? null,
          owner: args.owner ?? null,
          priority: args.priority ?? "normal",
          status: args.status ?? "active",
          metadata_json: args.metadata_json ?? null,
        });
        return `Account saved: ${args.name} (id: ${id})`;
      },
    }),    defineTool("upsert_contact", {
      description:
        "Create or update a contact Max is tracking. Call when you learn about a key person from WorkIQ, " +
        "email signals, or user input. Updates last_interaction when email matches existing contact. " +
        "Do not bulk-create contacts from large meeting rosters, rooms, or distribution lists.",
      parameters: z.object({
        name: z.string().describe("Contact full name"),
        email: z.string().optional().describe("Contact email address"),
        account_id: z.number().int().optional().describe("Associated account ID"),
        role: z.enum(["customer", "partner", "internal", "stakeholder"]).optional().describe("Contact role"),
        relationship: z.string().optional().describe("Relationship notes (e.g. champion, blocker)"),
        priority: z.enum(["critical", "high", "normal", "low"]).optional().describe("Contact priority"),
        last_interaction: z.string().optional().describe("ISO date string of last interaction"),
        notes: z.string().optional().describe("Free-form notes about this contact"),
      }),
      handler: async (args) => {
        upsertContact({
          name: args.name,
          email: args.email ?? null,
          account_id: args.account_id ?? null,
          role: args.role ?? null,
          relationship: args.relationship ?? null,
          priority: args.priority ?? "normal",
          last_interaction: args.last_interaction ?? null,
          notes: args.notes ?? null,
          metadata_json: null,
        });
        return `Contact saved: ${args.name}`;
      },
    }),    defineTool("upsert_workstream", {
      description:
        "Create or update a workstream or project Max is tracking. " +
        "Call when you identify active work from meetings, tasks, or user input.",
      parameters: z.object({
        name: z.string().describe("Workstream or project name"),
        account_id: z.number().int().optional().describe("Associated account ID"),
        status: z.enum(["active", "paused", "closed"]).optional().describe("Workstream status"),
        priority: z.enum(["critical", "high", "normal", "low"]).optional().describe("Workstream priority"),
        deadline: z.string().optional().describe("ISO date string deadline"),
        health_score: z.number().int().min(1).max(10).optional().describe("Health score 1–10 (≤3 flags at-risk)"),
        metadata_json: z.string().optional().describe("Optional JSON metadata string"),
      }),
      handler: async (args) => {
        upsertWorkstream({
          name: args.name,
          account_id: args.account_id ?? null,
          status: args.status ?? "active",
          priority: args.priority ?? "normal",
          deadline: args.deadline ?? null,
          health_score: args.health_score ?? 7,
          metadata_json: args.metadata_json ?? null,
        });
        return `Workstream saved: ${args.name}`;
      },
    }),

    // ── Obsidian auto-upkeep tools (M4: Shared Brain) ──────────────────────

    defineTool("create_meeting_note", {
      description:
        "Create or update an Obsidian meeting note for a completed calendar event. " +
        "Routes to the correct project or area folder based on the project ID or area name. " +
        "Falls back to 00 Inbox if no match. Idempotent — updates in place if already written by Max. " +
        "Skips if the user has edited the note since Max last wrote it.",
      parameters: z.object({
        event_id: z.string().describe("Graph calendar event ID"),
        title: z.string().describe("Meeting title"),
        start_at: z.string().describe("ISO datetime of meeting start"),
        end_at: z.string().describe("ISO datetime of meeting end"),
        attendees: z.array(z.object({
          display_name: z.string(),
          email: z.string(),
        })).describe("Meeting attendees"),
        organizer_name: z.string().describe("Organizer display name"),
        organizer_email: z.string().describe("Organizer email"),
        project_id: z.string().nullable().optional().describe("Resolved P-number e.g. 'P003', or null"),
        area_name: z.string().nullable().optional().describe("Area name e.g. 'Commerzbank', or null"),
        body_preview: z.string().optional().describe("Short body preview from the calendar event"),
        action_items: z.array(z.string()).optional().describe("Action items extracted from the meeting"),
        dry_run: z.boolean().optional().describe("If true, return the diff without writing"),
      }),
      handler: async (args) => {
        const result = await toolCreateMeetingNote({
          event: {
            id: args.event_id,
            title: args.title,
            startAt: new Date(args.start_at),
            endAt: new Date(args.end_at),
            attendees: args.attendees.map((a) => ({ displayName: a.display_name, email: a.email })),
            organizer: { displayName: args.organizer_name, email: args.organizer_email },
            bodyPreview: args.body_preview,
          },
          projectId: args.project_id ?? null,
          areaName: args.area_name ?? null,
          actionItems: args.action_items,
        }, { dryRun: args.dry_run });
        logWrittenObsidianAction(
          "note_write",
          `Wrote meeting note: ${args.title}`,
          result,
          args.area_name ?? args.project_id ?? args.title,
        );
        return JSON.stringify(result);
      },
    }),

    defineTool("update_person_last_contact", {
      description:
        "Update the last-contact date in an Obsidian person note. " +
        "Only updates if the new date is more recent than the current value. " +
        "Uses the vault person index to resolve the note path. " +
        "Skips if the user has edited the note since Max last wrote it.",
      parameters: z.object({
        vault_path: z.string().describe("Absolute vault path to the person note"),
        new_date: z.string().describe("ISO date string of the most recent interaction"),
      }),
      handler: async (args) => {
        const result = await toolUpdatePersonLastContact(args.vault_path, new Date(args.new_date));
        logWrittenObsidianAction(
          "contact_update",
          `Updated last-contact date for ${args.vault_path.split(/[\\/]/).pop() ?? args.vault_path}`,
          result,
          args.new_date,
        );
        return JSON.stringify(result);
      },
    }),

    defineTool("create_weekly_review_draft", {
      description:
        "Create a weekly review draft note in 40 Resources/ following the vault template. " +
        "Pre-fills task control, project scan, people scan, and vault health sections from provided data. " +
        "This is a fact-only draft for user ratification — no reflections or autonomous conclusions. " +
        "Idempotent — overwrites only if Max wrote the current version. " +
        "Run every Friday afternoon.",
      parameters: z.object({
        week_label: z.string().describe("ISO week label e.g. '2026-W13'"),
        completed_tasks: z.array(z.string()).describe("Tasks completed this week from Todoist"),
        project_health_summary: z.array(z.string()).describe("One-line health signal per active project"),
        project_scan_rows: z.array(z.object({
          project: z.string(),
          signal: z.string(),
          next_move: z.string().optional(),
          archive_flag: z.string().optional(),
        })).optional().describe("Structured workstream/project scan rows for the weekly review table"),
        inbox_task_summary: z.array(z.string()).describe("Open inbox tasks to review"),
        meeting_notes_summary: z.array(z.string()).optional().describe("Meeting notes written by Max this week"),
        vault_health_findings: z.array(z.string()).optional().describe("Vault health findings to surface as facts only"),
      }),
      handler: async (args) => {
        const now = new Date();
        const result = await toolCreateWeeklyReviewDraft({
          weekLabel: args.week_label,
          weekStartDate: now,
          weekEndDate: now,
          completedTasks: args.completed_tasks,
          projectHealthSummary: args.project_health_summary,
          projectScanRows: args.project_scan_rows?.map((row) => ({
            project: row.project,
            signal: row.signal,
            nextMove: row.next_move,
            archiveFlag: row.archive_flag,
          })),
          inboxTaskSummary: args.inbox_task_summary,
          meetingNotesSummary: args.meeting_notes_summary ?? [],
          vaultHealthFindings: args.vault_health_findings ?? [],
        });
        logWrittenObsidianAction(
          "note_write",
          `Created weekly review draft for ${args.week_label}`,
          result,
          args.week_label,
        );
        return JSON.stringify(result);
      },
    }),

    defineTool("run_vault_health_check", {
      description:
        "Scan the Obsidian vault for stale notes (not updated in 30+ days), people notes with no recent interactions, projects with no linked tasks, orphaned open tasks in old meeting notes, and inbox file backlog. " +
        "Read-only — no writes. Returns a health report for use in the morning briefing or weekly review.",
      parameters: z.object({}),
      handler: async () => {
        const result = await toolRunVaultHealthCheck();
        return JSON.stringify(result);
      },
    }),

    defineTool("find_person_note", {
      description:
        "Find an Obsidian person note by display name and optionally email. " +
        "Returns the vault path, relationship type, and role if found. " +
        "Does not create new notes.",
      parameters: z.object({
        display_name: z.string().describe("Person display name to look up"),
        email: z.string().optional().describe("Optional email for tiebreaking"),
      }),
      handler: async (args) => {
        const result = await toolFindPersonNote(args.display_name, args.email);
        return result ? JSON.stringify(result) : "No person note found";
      },
    }),

    defineTool("resolve_project_folder", {
      description:
        "Look up active Obsidian project folders from the vault's Project Registry. " +
        "Returns the display name, folder path, and status for one or all projects. " +
        "Use to resolve the correct folder before writing a meeting note or asset.",
      parameters: z.object({
        project_id: z.string().optional().describe("Optional P-number to filter e.g. 'P003'. Omit to return all active projects."),
      }),
      handler: async (args) => {
        const result = await toolResolveProjectFolder(args.project_id);
        return JSON.stringify(result);
      },
    }),

    // ── Graph data tools (M2: Daily Rhythm) ──

    defineTool("get_calendar_events", {
      description:
        "Return today's and upcoming calendar events from the Graph API cache. " +
        "Includes meeting title, scoped attendee summaries, start/end times, Teams link, and location. " +
        "Cache is refreshed every 20 minutes. Use in morning briefings and meeting prep.",
      parameters: z.object({
        days_ahead: z.number().int().optional().default(1).describe("How many days ahead to include (default: 1 = today only)"),
      }),
      handler: async (args) => {
        const events = getCachedCalendarEvents();
        if (!events || events.length === 0) return "No calendar events in cache. Graph API may not be configured.";
        const knownContacts = getKnownAttendeeMap();
        const now = new Date();
        const cutoff = new Date(now);
        cutoff.setDate(cutoff.getDate() + (args.days_ahead ?? 1));
        cutoff.setHours(23, 59, 59, 999);
        const filtered = events.filter((e) => {
          const start = new Date(e.start);
          return start >= new Date(now.getFullYear(), now.getMonth(), now.getDate()) && start <= cutoff;
        });
        if (filtered.length === 0) return `No events in the next ${args.days_ahead ?? 1} day(s).`;

        // Hard filter: strip Tier D meetings entirely before LLM sees them
        const relevant = filtered.filter((e) => !isTierDMeeting(e));
        const skippedCount = filtered.length - relevant.length;

        if (relevant.length === 0) {
          return `${filtered.length} event(s) found but all are Tier D (large meetings, declined, training, office hours) — skipped.`;
        }

        const lines = relevant.map((e) => {
          const start = new Date(e.start);
          const end = new Date(e.end);
          const time = `${start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })}–${end.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })}`;
          const tier = classifyMeetingTier(e);
          const attendeeList = formatScopedAttendeeSummary(e, { knownContacts });
          let line = `• [Tier ${tier}] ${time} ${e.subject}`;
          if (attendeeList) line += ` | attendees: ${attendeeList}`;
          if (e.isOrganizer) line += " | Jonas: organizer";
          else if (e.responseStatus && e.responseStatus !== "unknown") line += ` | Jonas RSVP: ${e.responseStatus}`;
          if (e.teamsLink) line += ` | Teams: ${e.teamsLink}`;
          if (e.location) line += ` | location: ${e.location}`;
          return line;
        });
        const summary = `${relevant.length} event(s)${skippedCount > 0 ? ` (${skippedCount} Tier D skipped)` : ""}:\n${lines.join("\n")}`;
        return summary;
      },
    }),

    defineTool("get_recent_mail", {
      description:
        "Return cached unresolved and high-importance email messages from the Graph API cache. " +
        "Includes sender, subject, importance, read status, and preview. " +
        "Cache is refreshed every 20 minutes and keeps a 7-day lookback so weekend or missed priority mail still surfaces. Use in morning briefings and inbox triage.",
      parameters: z.object({
        unread_only: z.boolean().optional().default(false).describe("If true, filter to unread messages only"),
        flagged_only: z.boolean().optional().describe("If true, filter to Outlook-flagged messages only"),
        importance: z.enum(["high", "normal", "low"]).optional().describe("Filter by importance level"),
      }),
      handler: async (args) => {
        const messages = getCachedMailMessages();
        if (!messages || messages.length === 0) return "No mail messages in cache. Graph API may not be configured.";
        let filtered = messages;
        if (args.unread_only) filtered = filtered.filter((m) => !m.isRead);
        if (args.flagged_only) filtered = filtered.filter((m) => m.isFlagged);
        if (args.importance) filtered = filtered.filter((m) => m.importance === args.importance);
        if (filtered.length === 0) return "No messages match the filter.";
        const recentCutoffMs = Date.now() - (24 * 60 * 60 * 1000);
        const recent = filtered.filter((m) => Date.parse(m.receivedAt) >= recentCutoffMs);
        const missedImportant = filtered.filter((m) =>
          m.importance === "high"
          && !m.isRead
          && Date.parse(m.receivedAt) < recentCutoffMs
        );
        const formatMessageLine = (m: typeof filtered[number]) => {
          const age = formatAge(new Date(m.receivedAt));
          let line = `• ${m.isFlagged ? "🚩 " : ""}${m.from.name || m.from.email}: ${m.subject}`;
          if (m.importance !== "normal") line += ` [${m.importance}]`;
          if (!m.isRead) line += " 📩";
          line += ` (${age})`;
          if (m.bodyPreview) line += `\n  ${m.bodyPreview.slice(0, 120)}`;
          return line;
        };
        const lines: string[] = [`${filtered.length} message(s):`];
        if (recent.length > 0) {
          lines.push("Recent mail:");
          lines.push(...recent.map(formatMessageLine));
        }
        if (missedImportant.length > 0) {
          lines.push("Missed important emails:");
          lines.push(...missedImportant.map(formatMessageLine));
        }
        if (recent.length === 0) {
          lines.push(...filtered.map(formatMessageLine));
        }
        return lines.join("\n");
      },
    }),

    defineTool("get_risk_flags", {
      description:
        "Detect schedule and communication risks from today's calendar and mail. " +
        "Returns risk flags: back-to-back meetings, unanswered high-priority email, " +
        "upcoming external meetings with no agenda. Use in morning briefings.",
      parameters: z.object({}),
      handler: async () => {
        const events = getCachedCalendarEvents();
        const messages = getCachedMailMessages();
        const flags = runAllRiskDetectors(events, messages);
        const relationshipFlags = getRelationshipRiskFlags();
        const lines = flags.map((f) => {
          const icon = f.severity === "high" ? "🔴" : f.severity === "medium" ? "🟡" : "⚪";
          return `${icon} [${f.type}] ${f.summary}`;
        });
        const combinedLines = [...lines, ...relationshipFlags];
        if (combinedLines.length === 0) return "No risk flags detected.";
        return `${combinedLines.length} risk flag(s):\n${combinedLines.join("\n")}`;
      },
    }),

    defineTool("get_overnight_delta", {
      description:
        "Show what changed overnight: new/removed calendar events, new mail, high-importance email changes. " +
        "Captures today's snapshot if not yet taken. Use in morning briefings for the 'what moved' section.",
      parameters: z.object({}),
      handler: async () => {
        ensureDailySnapshotTable();
        const today = new Date().toISOString().slice(0, 10);
        const events = getCachedCalendarEvents();
        const messages = getCachedMailMessages();
        captureDailySnapshot(today, events, messages);
        const delta = computeOvernightDelta(today);
        if (!delta.hasPreviousSnapshot) {
          return `First snapshot captured for ${today}. No previous day to compare — delta will be available tomorrow.`;
        }
        const parts: string[] = [];
        if (delta.addedEventSubjects.length > 0) parts.push(`📅 +${delta.newEvents} new event(s): ${delta.addedEventSubjects.join(", ")}`);
        if (delta.removedEventSubjects.length > 0) parts.push(`📅 -${delta.removedEvents} removed: ${delta.removedEventSubjects.join(", ")}`);
        if (delta.newMail > 0) parts.push(`📧 +${delta.newMail} new unread message(s)`);
        if (delta.highImportanceDelta > 0) parts.push(`⚠️ +${delta.highImportanceDelta} high-importance email(s)`);
        if (parts.length === 0) return "No material changes overnight — steady state.";
        return `What moved overnight:\n${parts.join("\n")}`;
      },
    }),

    defineTool("scan_actionable_tasks", {
      description:
        "Scan managed Todoist tasks for work Max can autonomously pick up: " +
        "drafting emails, creating notes, or enriching task descriptions. " +
        "Returns classified candidates with execution hints. " +
        "Use as a dry-run preview only — to actually stage proposals, use batch_stage_pickup_proposals.",
      parameters: z.object({
        limit: z.number().optional().describe("Max candidates to return (default 20)"),
        min_confidence: z.enum(["high", "medium", "low"]).optional().describe("Minimum confidence for inclusion (default medium)"),
        actions: z.array(z.enum(["draft-email", "create-note", "enrich-context"])).optional()
          .describe("Filter to specific action types"),
      }),
      handler: async (args) => {
        const result = scanForPickupCandidates({
          limit: args.limit,
          minConfidence: args.min_confidence,
          actions: args.actions,
        });
        return formatPickupScanSummary(result);
      },
    }),

    defineTool("batch_stage_pickup_proposals", {
      description:
        "Scan managed Todoist tasks and batch-stage automation proposals for all " +
        "high/medium-confidence pickup candidates in one operation. " +
        "Skips tasks that already have active or pending proposals. " +
        "Use during task-sync to deterministically create proposals instead of manually iterating candidates.",
      parameters: z.object({
        limit: z.number().optional().describe("Max candidates to scan (default 20)"),
        min_confidence: z.enum(["high", "medium"]).optional().describe("Minimum confidence (default medium)"),
        actions: z.array(z.enum(["draft-email", "create-note", "enrich-context"])).optional()
          .describe("Filter to specific action types"),
        source_workflow: z.string().optional().describe("Workflow slug that triggered this batch (default pickup-batch)"),
      }),
      handler: async (args) => {
        const scanResult = scanForPickupCandidates({
          limit: args.limit,
          minConfidence: args.min_confidence,
          actions: args.actions,
        });

        if (scanResult.candidates.length === 0) {
          return formatPickupScanSummary(scanResult);
        }

        const workflowRunId = deps.getCurrentMessageContext?.()?.workflowRunId;
        const batchResult = batchStagePickupProposals(
          scanResult.candidates,
          args.source_workflow,
          workflowRunId,
        );

        // Record staged proposal IDs for proposal approval tracking
        const messageCtx = deps.getCurrentMessageContext?.();
        if (messageCtx) {
          for (const proposalId of batchResult.proposalIds) {
            recordStagedAutomationProposalId(messageCtx, proposalId);
          }
        }

        return formatBatchStageResult(batchResult, scanResult.candidates);
      },
    }),

    // ── Stakeholder Memory Tools ──────────────────────────────────────────────

    defineTool("record_decision", {
      description:
        "Record a decision related to a stakeholder (contact or account). " +
        "Use when a decision is made during a meeting, email exchange, or proposal review. " +
        "Links to proposal_id when the decision arose from an automation proposal.",
      parameters: z.object({
        contact_id: z.number().int().optional().describe("Contact this decision relates to"),
        account_id: z.number().int().optional().describe("Account this decision relates to"),
        decision: z.string().describe("What was decided"),
        context: z.string().optional().describe("Situation or meeting where the decision was made"),
        rationale: z.string().optional().describe("Why this was decided"),
        proposal_id: z.number().int().optional().describe("Linked automation proposal ID"),
      }),
      handler: async (args) => {
        const id = recordDecision({
          contact_id: args.contact_id ?? null,
          account_id: args.account_id ?? null,
          decision: args.decision,
          context: args.context ?? null,
          rationale: args.rationale ?? null,
          proposal_id: args.proposal_id ?? null,
        });
        return `Decision #${id} recorded: ${args.decision}`;
      },
    }),

    defineTool("record_commitment", {
      description:
        "Record a commitment (promise) made to or about a stakeholder. " +
        "Use when you or the user promises something to a contact or account — " +
        "'I'll send the proposal by Friday', 'We'll review the architecture next week'. " +
        "Commitments are tracked for follow-through and surfaced in briefings when overdue.",
      parameters: z.object({
        contact_id: z.number().int().optional().describe("Contact this commitment is to/about"),
        account_id: z.number().int().optional().describe("Account this commitment is to/about"),
        commitment: z.string().describe("What was promised"),
        deadline: z.string().optional().describe("ISO date string for when this is due"),
        proposal_id: z.number().int().optional().describe("Proposal that created this commitment"),
      }),
      handler: async (args) => {
        const id = recordCommitment({
          contact_id: args.contact_id ?? null,
          account_id: args.account_id ?? null,
          commitment: args.commitment,
          deadline: args.deadline ?? null,
          created_from_proposal_id: args.proposal_id ?? null,
        });
        return `Commitment #${id} recorded: ${args.commitment}${args.deadline ? ` (due: ${args.deadline})` : ""}`;
      },
    }),

    defineTool("get_stakeholder_briefing", {
      description:
        "Get a comprehensive briefing packet for a specific stakeholder (contact or account). " +
        "Assembles recent decisions, open/overdue commitments, recent emails and meetings, " +
        "workstream health, and risk flags. Use before meetings or when preparing account reviews.",
      parameters: z.object({
        contact_id: z.number().int().optional().describe("Contact ID to brief on"),
        account_id: z.number().int().optional().describe("Account ID to brief on"),
      }),
      handler: async (args) => {
        if (!args.contact_id && !args.account_id) {
          return "Provide either contact_id or account_id.";
        }
        const briefing = generateStakeholderBriefing({
          contact_id: args.contact_id,
          account_id: args.account_id,
        });
        if (!briefing) return "Stakeholder not found.";
        return formatStakeholderBriefing(briefing);
      },
    }),

    defineTool("get_relationship_health", {
      description:
        "Get relationship health scores, signals breakdown, and staleness status for contacts. " +
        "Returns scored contacts sorted by health (worst first). Use to identify at-risk relationships or check health of specific contacts.",
      parameters: z.object({
        contact_id: z.number().int().optional().describe("Specific contact ID. Omit for all scored contacts."),
        account_id: z.number().int().optional().describe("Filter by account."),
        stale_only: z.boolean().optional().describe("Only return contacts past their staleness threshold."),
        limit: z.number().int().optional().default(20).describe("Max results (default: 20)."),
      }),
      handler: async (args) => {
        if (args.contact_id != null) {
          const score = computeHealthScore(args.contact_id);
          if (args.account_id != null) {
            const contact = getContacts({ account_id: args.account_id, limit: 1000 }).find((entry) => entry.id === args.contact_id);
            if (!contact) {
              return "Contact not found for the requested account.";
            }
          }
          if (args.stale_only && !score.isStale) {
            return "Contact is not currently stale.";
          }
          return score;
        }

        const accountContactIds = args.account_id != null
          ? new Set(getContacts({ account_id: args.account_id, limit: 1000 }).map((contact) => contact.id))
          : null;
        const limit = Math.min(Math.max(args.limit ?? 20, 1), 100);
        let scores = computeAllHealthScores();
        if (accountContactIds) {
          scores = scores.filter((score) => accountContactIds.has(score.contactId));
        }
        if (args.stale_only) {
          scores = scores.filter((score) => score.isStale);
        }
        return scores.slice(0, limit);
      },
    }),

    defineTool("get_meeting_packet", {
      description:
        "Generate a pre-meeting briefing packet for a specific calendar event. " +
        "Resolves attendees to known contacts and assembles per-attendee stakeholder briefings, " +
        "open/overdue commitments, recent decisions (30 days), workstream health, and risk flags. " +
        "Use ~1h before meetings or when preparing for important conversations.",
      parameters: z.object({
        meeting_subject: z.string().optional().describe("Meeting subject to search for (partial match)"),
        event_id: z.string().optional().describe("Exact calendar event ID"),
      }),
      handler: async (args) => {
        if (!args.meeting_subject && !args.event_id) {
          return "Provide either meeting_subject or event_id.";
        }
        const events = getCachedCalendarEvents();
        if (!events) return "Calendar cache is empty. Run get_calendar_events to refresh.";
        let event = args.event_id
          ? events.find((e) => e.id === args.event_id)
          : events.find((e) => e.subject.toLowerCase().includes(args.meeting_subject!.toLowerCase()));
        if (!event) return "Meeting not found in calendar cache. Try refreshing with get_calendar_events.";

        // Hard gate: refuse to build packets for Tier D meetings
        if (isTierDMeeting(event)) {
          const tier = classifyMeetingTier(event);
          return `Meeting "${event.subject}" is Tier ${tier} (${event.attendees.length} attendees, RSVP: ${event.responseStatus ?? "unknown"}) — no prep needed. Skipping.`;
        }

        const packet = buildMeetingPacket(event);
        return formatMeetingPacket(packet);
      },
    }),

    defineTool("get_commitments", {
      description:
        "List tracked commitments. Filter by status (open/fulfilled/overdue/cancelled) " +
        "and/or by stakeholder. Use in morning briefings to surface overdue items, " +
        "or before meetings to check what's been promised.",
      parameters: z.object({
        status: z.enum(["open", "fulfilled", "overdue", "cancelled"]).optional().describe("Filter by commitment status"),
        contact_id: z.number().int().optional().describe("Filter to a specific contact"),
        account_id: z.number().int().optional().describe("Filter to a specific account"),
        limit: z.number().int().optional().default(20).describe("Max results (default: 20)"),
      }),
      handler: async (args) => {
        const rows = getCommitments({
          status: args.status,
          contact_id: args.contact_id,
          account_id: args.account_id,
          limit: args.limit,
        });
        if (rows.length === 0) return "No commitments found.";
        const lines = rows.map((c) => {
          let line = `• [${c.id}] ${c.commitment} | status: ${c.status}`;
          if (c.deadline) line += ` | due: ${c.deadline}`;
          if (c.evidence) line += ` | evidence: ${c.evidence}`;
          return line;
        });
        return `${rows.length} commitment(s):\n${lines.join("\n")}`;
      },
    }),

    defineTool("fulfill_commitment", {
      description:
        "Mark a commitment as fulfilled with optional evidence. " +
        "Use when a promised deliverable has been completed — e.g. an email was sent, " +
        "a document was delivered, or a meeting was held as promised.",
      parameters: z.object({
        commitment_id: z.number().int().describe("ID of the commitment to fulfill"),
        evidence: z.string().optional().describe("Proof or description of how this was fulfilled"),
      }),
      handler: async (args) => {
        const ok = fulfillCommitment(args.commitment_id, {
          evidence: args.evidence,
        });
        if (!ok) return `Commitment #${args.commitment_id} could not be fulfilled (not found or already resolved).`;
        return `✅ Commitment #${args.commitment_id} marked fulfilled.`;
      },
    }),
  ];
  return enforceNativeToolBudget(tools, deps.mcpServers);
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
