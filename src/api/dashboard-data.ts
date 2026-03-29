import { getCachedCalendarEvents, type CalendarEvent } from "../graph/calendar.js";
import { getCachedMailMessages, type MailMessage } from "../graph/mail.js";
import { computeWorkPulse, type WorkPulseResult } from "../intelligence/work-pulse.js";
import { listHealthSnapshots } from "../intelligence/workstream-health.js";
import {
  computeAllHealthScores,
  computeHealthScore,
  getInteractions,
} from "../relationships/health-scorer.js";
import {
  getDb,
  getState,
  listAutomationProposals,
  listAutomationProposalEntities,
  getEntityCatalogRecord,
  listEntityCatalogRecords,
  listScheduledWorkflows,
  listWorkflowRuns,
} from "../store/db.js";
import { listRecentActions } from "../store/action-log.js";
import { getCommitments, getRiskFlags } from "../store/stakeholder-memory.js";
import { getAccounts, getContacts, getWorkstreams, type ContactRecord } from "../store/work-context.js";
import {
  parseTodoistTaskLifecycleMetadata,
  reconcileManagedTodoistTasks,
  resolveTodoistTaskLifecycle,
} from "../tasks/relevance.js";
import { scorePriority, type PriorityBand } from "../intelligence/prioritization.js";

type ProposalRecord = ReturnType<typeof listAutomationProposals>[number];
type ProposalEntityList = ReturnType<typeof listAutomationProposalEntities>;
type ProposalList = Array<ProposalRecord & { entities?: ProposalEntityList }>;
type WorkflowRunList = ReturnType<typeof listWorkflowRuns>;
type ScheduledWorkflowList = ReturnType<typeof listScheduledWorkflows>;

type TaskGroup = "overdue" | "today" | "upcoming";
type RadarStatus = "at-risk" | "watch" | "healthy";
type RiskSeverity = "bad" | "warn" | "info";

interface TaskMetadata {
  dueDate?: string;
  deadlineDate?: string;
  priority?: number;
  isCompleted?: boolean;
}

interface TomorrowPrepRow {
  prep_date: string;
  meeting_id: string;
  meeting_subject: string;
  meeting_time: string;
  attendee_briefing_json: string | null;
  context_notes: string | null;
  risks_json: string | null;
}

interface OvernightCycleRow {
  id: number;
  started_at: string;
  completed_at: string | null;
  status: string;
  summary: string | null;
  phases_json: string;
  stats_json: string | null;
}

interface PrepAttendee {
  contact_id?: number;
  name?: string;
  email?: string | null;
  role?: string | null;
  priority?: string;
  health_score?: number | null;
  last_interaction?: string | null;
  open_commitments?: number;
  recent_topics?: string[];
  relationship_trend?: "rising" | "stable" | "declining" | "unknown";
}

interface PrepRisk {
  type?: string;
  severity?: string;
  message?: string;
}

interface NoteMetadata {
  path?: string;
}

interface RiskEntityRef {
  type?: string;
  id?: string;
  name?: string;
}

export interface DashboardTaskItem {
  id: string;
  title: string;
  dueDate: string | null;
  priority: number;
  priorityScore: number;
  priorityBand: PriorityBand;
  group: TaskGroup;
}

export interface DashboardMeetingAttendee {
  name: string;
  email: string | null;
  external: boolean;
  healthScore: number | null;
  overdueCommitments: number;
  relationshipStatus: RadarStatus;
}

export interface DashboardTimelineEvent {
  id: string;
  subject: string;
  start: string;
  end: string;
  attendeeCount: number;
  externalAttendeeCount: number;
  averageHealthScore: number | null;
  hasRisk: boolean;
  riskCount: number;
  riskMessages: string[];
  teamsLink: string | null;
  location: string | null;
  attendees: DashboardMeetingAttendee[];
}

export interface DashboardBriefingSection {
  title: string;
  body: string;
}

export interface DashboardBriefingReplay {
  generatedAt: string | null;
  summary: string;
  sections: DashboardBriefingSection[];
}

export interface DashboardWorkPulse {
  score: number;
  trend: "improving" | "stable" | "declining";
  explanation: string;
  trendArrow: string;
  color: "green" | "yellow" | "red";
}

export interface DashboardCompoundRiskCard {
  id: number;
  title: string;
  description: string;
  severity: number;
  confidence: number;
  sourceLabels: string[];
}

export interface DashboardOvernightActivity {
  runId: number | null;
  startedAt: string | null;
  completedAt: string | null;
  status: string | null;
  summary: string;
  insightCount: number;
  memoryChanges: number;
  connectionInsights: number;
  vaultUpdates: number;
  phaseStatuses: Array<{ label: string; status: string }>;
}

export interface DashboardQuickAction {
  label: string;
  prompt?: string;
  view?: "today" | "context" | "decisions" | "comms" | "ops" | "people" | "system";
}

export interface DashboardEmailHighlight {
  id: string;
  sender: string;
  subject: string;
  preview: string;
  receivedAt: string;
  isUnread: boolean;
  isFlagged: boolean;
  isHighImportance: boolean;
}

export interface DashboardEmailSummary {
  unreadCount: number;
  flaggedCount: number;
  highImportanceCount: number;
  highlights: DashboardEmailHighlight[];
}

export interface DashboardCompletedTask {
  title: string;
  completedAt: string | null;
  reason: string | null;
}

export interface DashboardTaskOverview {
  todayCount: number;
  overdueCount: number;
  topTasks: DashboardTaskItem[];
  recentlyCompleted: DashboardCompletedTask[];
}

export interface DashboardNextUp {
  subject: string;
  start: string;
  minutesUntil: number;
  attendeeCount: number;
  teamsLink: string | null;
  prepPrompt: string;
  contextNotes: string | null;
  riskMessages: string[];
  attendees: DashboardMeetingAttendee[];
}

export interface DashboardTodayData {
  dateLabel: string;
  timeline: DashboardTimelineEvent[];
  nextUp: DashboardNextUp | null;
  briefingReplay: DashboardBriefingReplay;
  overnightActivity: DashboardOvernightActivity;
  workPulse: DashboardWorkPulse;
  compoundRisks: DashboardCompoundRiskCard[];
  quickActions: DashboardQuickAction[];
  emailSummary: DashboardEmailSummary;
  taskOverview: DashboardTaskOverview;
}

export interface DashboardWorkstreamCard {
  id: number;
  name: string;
  status: string;
  healthScore: number;
  deadline: string | null;
  accountName: string | null;
  trend: "improving" | "stable" | "declining";
  trendSparkline: string;
}

export interface DashboardRiskFlag {
  label: string;
  severity: RiskSeverity;
}

export interface DashboardPeopleRadarEntry {
  id: number;
  name: string;
  email: string | null;
  accountId: number | null;
  accountName: string | null;
  healthScore: number | null;
  daysSinceLastInteraction: number | null;
  stalenessThreshold: number;
  status: RadarStatus;
  statusColor: "green" | "yellow" | "red";
  notePath: string | null;
  noteUri: string | null;
  trend: "rising" | "stable" | "declining";
  openCommitments: number;
  overdueCommitments: number;
}

export interface DashboardObsidianLink {
  title: string;
  reason: string;
  path: string | null;
  uri: string | null;
  recent: Array<{
    title: string;
    path: string | null;
    uri: string | null;
  }>;
}

export interface DashboardAtRiskCommitment {
  id: number;
  commitment: string;
  deadline: string;
  daysUntil: number;
  contactName: string | null;
  contactEmail: string | null;
}

export interface DashboardContextData {
  workstreams: DashboardWorkstreamCard[];
  tasksDueToday: DashboardTaskItem[];
  riskFlags: DashboardRiskFlag[];
  peopleRadar: DashboardPeopleRadarEntry[];
  obsidianQuickLink: DashboardObsidianLink | null;
  atRiskCommitments: DashboardAtRiskCommitment[];
}

export interface DashboardPeopleListEntry {
  id: number;
  name: string;
  email: string | null;
  accountId: number | null;
  accountName: string | null;
  healthScore: number | null;
  daysSinceLastInteraction: number | null;
  stalenessThreshold: number;
  stalenessStatus: "ok" | "warning" | "stale" | "critical";
  statusColor: "green" | "yellow" | "red";
  trend: "rising" | "stable" | "declining";
  openCommitments: number;
  overdueCommitments: number;
  notePath: string | null;
  noteUri: string | null;
}

export interface DashboardPeoplePanelData {
  radar: DashboardPeopleRadarEntry[];
  contacts: DashboardPeopleListEntry[];
  accounts: Array<{ id: number; name: string }>;
}

export interface DashboardPeopleDetailData {
  id: number;
  name: string;
  email: string | null;
  accountName: string | null;
  healthScore: number | null;
  daysSinceLastInteraction: number | null;
  stalenessThreshold: number;
  trend: "rising" | "stable" | "declining";
  notePath: string | null;
  noteUri: string | null;
  healthSignals: {
    recency: number | null;
    frequency: number | null;
    reciprocity: number | null;
    depth: number | null;
    commitments: number | null;
    sentiment: number | null;
  };
  recentInteractions: Array<{
    id: number;
    occurredAt: string;
    type: string;
    source: string;
    direction: string | null;
    detail: string;
  }>;
  openCommitments: Array<{
    id: number;
    status: string;
    commitment: string;
    deadline: string | null;
    evidence: string | null;
  }>;
  history: Array<{
    snapshotDate: string;
    score: number;
  }>;
  trendChart: string;
}

export interface DashboardDecisionHistoryEntry {
  id: number;
  title: string;
  summary: string;
  kind: string;
  status: string;
  decision: "approved" | "rejected";
  timestamp: string;
  outcome: string;
  sourceWorkflow: string | null;
  entityContext: string[];
  executionStatus: "succeeded" | "failed" | "queued" | "not_applicable";
}

export interface DashboardLivePayload {
  generatedAt: string;
  today: DashboardTodayData;
  context: DashboardContextData;
  people: DashboardPeoplePanelData;
  proposals: ProposalList;
  decisionHistory: DashboardDecisionHistoryEntry[];
  runs: WorkflowRunList;
  workflows: ScheduledWorkflowList;
  recentActions: Array<{
    id: number;
    timestamp: string;
    kind: "action";
    event: string;
    title: string;
    detail: string;
    refKind: "action";
    refId: number;
  }>;
}

function getLocalDateKey(value: Date): string {
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}

function getTodayDateKey(): string {
  return getLocalDateKey(new Date());
}

function daysSince(value: string | null | undefined): number | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return null;
  return Math.max(0, Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000)));
}

function isExternalAttendee(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.toLowerCase();
  return !normalized.endsWith("@microsoft.com") && !normalized.endsWith("@onmicrosoft.com");
}

function parseTaskMetadata(metadataJson: string | null): TaskMetadata {
  if (!metadataJson) return {};
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as TaskMetadata;
  } catch {
    return {};
  }
}

function parseNoteMetadata(metadataJson: string | null): NoteMetadata {
  if (!metadataJson) return {};
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as NoteMetadata;
  } catch {
    return {};
  }
}

function parseAttendeeBriefing(metadataJson: string | null): PrepAttendee[] {
  if (!metadataJson) return [];
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return [];
    }
    const attendees = (parsed as { attendees?: unknown }).attendees;
    return Array.isArray(attendees) ? attendees as PrepAttendee[] : [];
  } catch {
    return [];
  }
}

function parsePrepRisks(risksJson: string | null): PrepRisk[] {
  if (!risksJson) return [];
  try {
    const parsed = JSON.parse(risksJson) as unknown;
    return Array.isArray(parsed) ? parsed as PrepRisk[] : [];
  } catch {
    return [];
  }
}

function parseStatsRecord(statsJson: string | null): Record<string, number> {
  if (!statsJson) return {};
  try {
    const parsed = JSON.parse(statsJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, number] => typeof entry[1] === "number",
      ),
    );
  } catch {
    return {};
  }
}

const RISK_SEVERITY_BY_TITLE: Record<string, number> = {
  "Unprepped meeting": 4,
  "Workstream spiral": 5,
  "Commitment cluster": 4,
  "Calendar burnout": 3,
  "Stakeholder drift": 4,
  "Follow-through gap": 3,
};

function parseRiskSourceEntities(sourceEntitiesJson: string | null): RiskEntityRef[] {
  if (!sourceEntitiesJson) {
    return [];
  }
  try {
    const parsed = JSON.parse(sourceEntitiesJson) as unknown;
    return Array.isArray(parsed) ? parsed as RiskEntityRef[] : [];
  } catch {
    return [];
  }
}

function getPulseColor(score: number): "green" | "yellow" | "red" {
  if (score >= 70) {
    return "green";
  }
  if (score >= 40) {
    return "yellow";
  }
  return "red";
}

function getPulseTrendArrow(trend: DashboardWorkPulse["trend"]): string {
  if (trend === "improving") {
    return "↗";
  }
  if (trend === "declining") {
    return "↘";
  }
  return "→";
}

function loadWorkPulseData(): DashboardWorkPulse {
  const cached = getState("work_pulse");
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as Partial<WorkPulseResult>;
      if (
        typeof parsed.score === "number"
        && typeof parsed.trend === "string"
        && typeof parsed.snapshotDate === "string"
        && parsed.dimensions
      ) {
        return {
          score: Math.round(parsed.score),
          trend: parsed.trend,
          explanation: typeof parsed.explanation === "string" ? parsed.explanation : "",
          trendArrow: getPulseTrendArrow(parsed.trend),
          color: getPulseColor(parsed.score),
        };
      }
    } catch {
      // Fall through to live computation.
    }
  }

  const pulse = computeWorkPulse();
  return {
    score: pulse.score,
    trend: pulse.trend,
    explanation: pulse.explanation,
    trendArrow: getPulseTrendArrow(pulse.trend),
    color: getPulseColor(pulse.score),
  };
}

function sparklineFromScores(scores: number[]): string {
  if (scores.length === 0) {
    return "▁";
  }

  const blocks = ["▁", "▂", "▃", "▄", "▅", "▆", "▇"];
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  if (max === min) {
    return blocks[Math.max(0, Math.min(blocks.length - 1, Math.round((max / 100) * (blocks.length - 1))))].repeat(scores.length);
  }

  return scores.map((score) => {
    const normalized = (score - min) / (max - min);
    const index = Math.max(0, Math.min(blocks.length - 1, Math.round(normalized * (blocks.length - 1))));
    return blocks[index];
  }).join("");
}

function getWorkstreamTrend(
  workstreamId: number,
  fallbackScore: number,
): Pick<DashboardWorkstreamCard, "trend" | "trendSparkline"> {
  const snapshots = listHealthSnapshots("workstream", String(workstreamId), 30);
  const scores = snapshots.map((snapshot) => Math.round(snapshot.score));
  if (scores.length === 0) {
    scores.push(fallbackScore * 10);
  }
  const latest = scores[scores.length - 1] ?? fallbackScore * 10;
  const prior = scores.length > 1 ? scores[scores.length - 2] : latest;
  const delta = latest - prior;
  return {
    trend: delta >= 5 ? "improving" : delta <= -5 ? "declining" : "stable",
    trendSparkline: sparklineFromScores(scores.slice(-7)),
  };
}

function loadCompoundRiskCards(limit = 3): DashboardCompoundRiskCard[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT id, title, description, confidence, source_entities_json, created_at
    FROM connection_insights
    WHERE insight_type = 'risk'
      AND dismissed = 0
      AND (expires_at IS NULL OR datetime(expires_at) >= datetime('now'))
    ORDER BY created_at DESC, id DESC
  `).all() as Array<{
    id: number;
    title: string;
    description: string;
    confidence: number;
    source_entities_json: string | null;
    created_at: string;
  }>;

  return rows
    .map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      severity: RISK_SEVERITY_BY_TITLE[row.title] ?? 1,
      confidence: row.confidence ?? 0,
      sourceLabels: parseRiskSourceEntities(row.source_entities_json)
        .map((entity) => entity.name?.trim())
        .filter((name): name is string => Boolean(name))
        .slice(0, 4),
      createdAt: row.created_at,
    }))
    .sort((left, right) => right.severity - left.severity || right.confidence - left.confidence || right.createdAt.localeCompare(left.createdAt))
    .slice(0, limit)
    .map(({ createdAt: _createdAt, ...row }) => row);
}

function splitBriefingSections(report: string): DashboardBriefingSection[] {
  const normalized = report.trim();
  if (!normalized) {
    return [];
  }

  const sections: DashboardBriefingSection[] = [];
  let currentTitle = "Morning Briefing";
  let currentLines: string[] = [];

  const pushSection = (): void => {
    const body = currentLines.join("\n").trim();
    if (!body) return;
    sections.push({ title: currentTitle, body });
    currentLines = [];
  };

  for (const line of normalized.split(/\r?\n/)) {
    const heading = /^#{1,3}\s+(.+)$/.exec(line.trim());
    if (heading) {
      pushSection();
      currentTitle = heading[1].trim();
      continue;
    }
    currentLines.push(line);
  }
  pushSection();

  if (sections.length === 0) {
    return [{ title: "Morning Briefing", body: normalized }];
  }
  return sections;
}

function summarizeBriefing(report: string): string {
  const lines = report
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  return lines.slice(0, 3).join(" ").slice(0, 280) || "No briefing summary available.";
}

function loadTomorrowPrepRows(): TomorrowPrepRow[] {
  const db = getDb();
  return db.prepare(`
    SELECT
      prep_date,
      meeting_id,
      meeting_subject,
      meeting_time,
      attendee_briefing_json,
      context_notes,
      risks_json
    FROM tomorrow_prep
    ORDER BY prep_date DESC, meeting_time ASC
    LIMIT 120
  `).all() as TomorrowPrepRow[];
}

function loadLatestOvernightRow(): OvernightCycleRow | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      id,
      started_at,
      completed_at,
      status,
      summary,
      phases_json,
      stats_json
    FROM overnight_cycle_runs
    ORDER BY started_at DESC, id DESC
    LIMIT 1
  `).get() as OvernightCycleRow | undefined;
  return row ?? null;
}

function buildDashboardTasks(): DashboardTaskItem[] {
  reconcileManagedTodoistTasks();
  const today = getTodayDateKey();
  const contacts = getContacts({ limit: 300 });
  const accounts = getAccounts({ limit: 300 });
  const records = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: 200,
  });

  return records
    .flatMap((record) => {
      const metadata = parseTaskMetadata(record.metadataJson);
      if (metadata.isCompleted || resolveTodoistTaskLifecycle(record).isCompleted) {
        return [];
      }
      const dueDate = metadata.dueDate ?? metadata.deadlineDate ?? null;
      const group: TaskGroup = dueDate === null || dueDate > today
        ? "upcoming"
        : dueDate < today
          ? "overdue"
          : "today";
      const lifecycleMetadata = parseTodoistTaskLifecycleMetadata(record.metadataJson);
      const linkedSourceIds = new Set<string>();
      if (lifecycleMetadata.primarySourceEntityId?.trim()) {
        linkedSourceIds.add(lifecycleMetadata.primarySourceEntityId.trim());
      }
      if (lifecycleMetadata.supportingSourceEntityIdsJson?.trim()) {
        try {
          const parsed = JSON.parse(lifecycleMetadata.supportingSourceEntityIdsJson) as unknown;
          if (Array.isArray(parsed)) {
            for (const value of parsed) {
              if (typeof value === "string" && value.trim().length > 0) {
                linkedSourceIds.add(value.trim());
              }
            }
          }
        } catch {
          // Ignore malformed linked entity ids in dashboard scoring.
        }
      }
      const sourceRecords = Array.from(linkedSourceIds)
        .map((canonicalId) => getEntityCatalogRecord(canonicalId))
        .filter((source): source is NonNullable<typeof source> => Boolean(source));
      const relatedText = sourceRecords
        .flatMap((source) => [source.title ?? "", source.summary ?? ""])
        .filter((value) => value.trim().length > 0);
      const matchedAccount = accounts.find((account) => {
        const lowerName = account.name.toLowerCase();
        return lowerName.length > 0 && (
          record.title?.toLowerCase().includes(lowerName)
          || relatedText.some((value) => value.toLowerCase().includes(lowerName))
        );
      }) ?? null;
      const matchedContact = contacts.find((contact) => {
        const lowerName = contact.name.toLowerCase();
        return lowerName.length > 0 && (
          record.title?.toLowerCase().includes(lowerName)
          || relatedText.some((value) => value.toLowerCase().includes(lowerName))
        );
      }) ?? null;
      const prioritySignal = scorePriority({
        title: record.title ?? "(untitled)",
        dueDate,
        ageDays: daysSince(record.updatedAt),
        kind: "task",
        importanceHint: metadata.priority ?? null,
        entityTypes: sourceRecords.map((source) => source.entityType),
        accountName: matchedAccount?.name ?? null,
        contact: matchedContact ? {
          name: matchedContact.name,
          role: matchedContact.role,
          priority: matchedContact.priority,
        } : null,
        relatedText,
      });
      return [{
        id: record.sourceKey,
        title: record.title ?? "(untitled)",
        dueDate,
        priority: metadata.priority ?? 1,
        priorityScore: prioritySignal.score,
        priorityBand: prioritySignal.band,
        group,
      }];
    })
    .sort((left, right) => {
      const groupOrder: Record<TaskGroup, number> = { overdue: 0, today: 1, upcoming: 2 };
      const groupDiff = groupOrder[left.group] - groupOrder[right.group];
      if (groupDiff !== 0) return groupDiff;
      if (right.priorityScore !== left.priorityScore) return right.priorityScore - left.priorityScore;
      if (right.priority !== left.priority) return right.priority - left.priority;
      if (left.dueDate && right.dueDate) return left.dueDate.localeCompare(right.dueDate);
      if (left.dueDate) return -1;
      if (right.dueDate) return 1;
      return left.title.localeCompare(right.title);
    });
}

function rankMailHighlight(message: MailMessage): number {
  let score = 0;
  if (message.isFlagged) score += 4;
  if (message.importance === "high") score += 3;
  if (!message.isRead) score += 2;
  return score;
}

function buildEmailSummary(): DashboardEmailSummary {
  const messages = getCachedMailMessages() ?? [];
  const sorted = [...messages].sort((left, right) => {
    const scoreDiff = rankMailHighlight(right) - rankMailHighlight(left);
    if (scoreDiff !== 0) return scoreDiff;
    return new Date(right.receivedAt).getTime() - new Date(left.receivedAt).getTime();
  });

  return {
    unreadCount: messages.filter((message) => !message.isRead).length,
    flaggedCount: messages.filter((message) => message.isFlagged).length,
    highImportanceCount: messages.filter((message) => message.importance === "high").length,
    highlights: sorted.slice(0, 5).map((message) => ({
      id: message.id,
      sender: message.from.name || message.from.email || "Unknown sender",
      subject: message.subject || "(No subject)",
      preview: message.bodyPreview || "",
      receivedAt: message.receivedAt,
      isUnread: !message.isRead,
      isFlagged: message.isFlagged,
      isHighImportance: message.importance === "high",
    })),
  };
}

function buildTaskOverview(): DashboardTaskOverview {
  const openTasks = buildDashboardTasks();
  const records = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: 200,
  });

  const recentlyCompleted = records
    .flatMap((record) => {
      const metadata = parseTaskMetadata(record.metadataJson);
      const lifecycleMetadata = parseTodoistTaskLifecycleMetadata(record.metadataJson);
      const resolvedLifecycle = resolveTodoistTaskLifecycle(record);
      const isCompleted = Boolean(
        metadata.isCompleted
        || lifecycleMetadata.isCompleted
        || lifecycleMetadata.isArchived
        || resolvedLifecycle.isCompleted,
      );
      if (!isCompleted) {
        return [];
      }

      return [{
        title: record.title ?? "(untitled)",
        completedAt: lifecycleMetadata.autoResolvedAt ?? record.updatedAt ?? record.createdAt ?? null,
        reason: lifecycleMetadata.autoResolvedReason ?? resolvedLifecycle.reason ?? null,
      }];
    })
    .sort((left, right) => (
      new Date(right.completedAt ?? 0).getTime() - new Date(left.completedAt ?? 0).getTime()
    ))
    .slice(0, 4);

  return {
    todayCount: openTasks.filter((task) => task.group === "today").length,
    overdueCount: openTasks.filter((task) => task.group === "overdue").length,
    topTasks: openTasks.slice(0, 5),
    recentlyCompleted,
  };
}

function buildCommitmentSummaryByContact(): Map<number, { open: number; overdue: number; dueToday: number }> {
  const today = getTodayDateKey();
  const commitments = getCommitments({ limit: 500 });
  const byContact = new Map<number, { open: number; overdue: number; dueToday: number }>();

  for (const commitment of commitments) {
    if (commitment.contact_id == null) continue;
    const existing = byContact.get(commitment.contact_id) ?? { open: 0, overdue: 0, dueToday: 0 };
    if (commitment.status === "open") existing.open += 1;
    if (commitment.status === "overdue") existing.overdue += 1;
    if (commitment.deadline && commitment.deadline.slice(0, 10) === today && commitment.status !== "fulfilled") {
      existing.dueToday += 1;
    }
    byContact.set(commitment.contact_id, existing);
  }

  return byContact;
}

function buildPeopleNotesIndex(): Map<string, { path: string | null; uri: string | null }> {
  const notes = listEntityCatalogRecords({
    entityType: "note",
    sourceSystem: "obsidian",
    limit: 200,
  });

  const notesByTitle = new Map<string, { path: string | null; uri: string | null }>();
  for (const note of notes) {
    const path = parseNoteMetadata(note.metadataJson).path ?? null;
    notesByTitle.set((note.title ?? "").toLowerCase(), {
      path,
      uri: path ? buildObsidianUri(path) : null,
    });
  }
  return notesByTitle;
}

function buildHealthScoreLookup() {
  const scores = computeAllHealthScores();
  const byContactId = new Map(scores.map((score) => [score.contactId, score]));
  return { scores, byContactId };
}

function getStatusColor(status: "ok" | "warning" | "stale" | "critical"): "green" | "yellow" | "red" {
  if (status === "ok") {
    return "green";
  }
  if (status === "warning") {
    return "yellow";
  }
  return "red";
}

function getPeopleStalenessStatus(
  silentDays: number | null,
  threshold: number,
): "ok" | "warning" | "stale" | "critical" {
  if (silentDays === null) {
    return "critical";
  }
  if (silentDays >= threshold * 2) {
    return "critical";
  }
  if (silentDays >= Math.round(threshold * 1.5)) {
    return "stale";
  }
  if (silentDays >= threshold) {
    return "warning";
  }
  return "ok";
}

function buildPrepByMeetingId(): Map<string, TomorrowPrepRow> {
  const rows = loadTomorrowPrepRows();
  const latest = new Map<string, TomorrowPrepRow>();
  for (const row of rows) {
    if (!latest.has(row.meeting_id)) {
      latest.set(row.meeting_id, row);
    }
  }
  return latest;
}

function resolveRadarStatus(
  healthScore: number | null,
  overdueCommitments: number,
  daysSilent: number | null,
  threshold: number,
): RadarStatus {
  if (overdueCommitments > 0 || (healthScore != null && healthScore < 60) || (daysSilent != null && daysSilent >= threshold)) {
    return "at-risk";
  }
  if ((healthScore != null && healthScore < 75) || (daysSilent != null && daysSilent >= Math.max(3, Math.floor(threshold * 0.7)))) {
    return "watch";
  }
  return "healthy";
}

function buildMeetingAttendees(
  event: CalendarEvent,
  contactsByEmail: Map<string, ContactRecord>,
  commitmentsByContact: Map<number, { open: number; overdue: number; dueToday: number }>,
  prep: TomorrowPrepRow | undefined,
): DashboardMeetingAttendee[] {
  const prepAttendees = new Map<string, PrepAttendee>();
  for (const attendee of parseAttendeeBriefing(prep?.attendee_briefing_json ?? null)) {
    if (attendee.email) {
      prepAttendees.set(attendee.email.toLowerCase(), attendee);
    }
  }

  return event.attendees.map((attendee) => {
    const normalizedEmail = attendee.email.toLowerCase();
    const contact = contactsByEmail.get(normalizedEmail);
    const prepAttendee = prepAttendees.get(normalizedEmail);
    const summary = contact ? commitmentsByContact.get(contact.id) : undefined;
    const healthScore = prepAttendee?.health_score ?? contact?.health_score ?? null;
    const threshold = contact?.staleness_threshold_days ?? contact?.cadence_days ?? 30;
    return {
      name: attendee.name || contact?.name || attendee.email || "Attendee",
      email: attendee.email || null,
      external: isExternalAttendee(attendee.email),
      healthScore,
      overdueCommitments: summary?.overdue ?? 0,
      relationshipStatus: resolveRadarStatus(
        healthScore,
        summary?.overdue ?? 0,
        daysSince(contact?.last_interaction),
        threshold,
      ),
    };
  });
}

function averageHealthScore(attendees: DashboardMeetingAttendee[]): number | null {
  const scores = attendees
    .map((attendee) => attendee.healthScore)
    .filter((score): score is number => typeof score === "number");
  if (scores.length === 0) return null;
  return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

function buildTodayTimeline(
  contactsByEmail: Map<string, ContactRecord>,
  commitmentsByContact: Map<number, { open: number; overdue: number; dueToday: number }>,
  prepByMeetingId: Map<string, TomorrowPrepRow>,
): DashboardTimelineEvent[] {
  const events = (getCachedCalendarEvents() ?? [])
    .filter((event) => event.start && getLocalDateKey(new Date(event.start)) === getTodayDateKey())
    .sort((left, right) => new Date(left.start).getTime() - new Date(right.start).getTime());

  return events.map((event) => {
    const prep = prepByMeetingId.get(event.id);
    const attendees = buildMeetingAttendees(event, contactsByEmail, commitmentsByContact, prep);
    const prepRisks = parsePrepRisks(prep?.risks_json ?? null)
      .map((risk) => risk.message?.trim())
      .filter((message): message is string => Boolean(message));
    const overdueCount = attendees.reduce((sum, attendee) => sum + attendee.overdueCommitments, 0);
    const riskMessages = overdueCount > 0
      ? [...prepRisks, `${overdueCount} overdue commitment${overdueCount === 1 ? "" : "s"} linked to attendees`]
      : prepRisks;

    return {
      id: event.id,
      subject: event.subject || "(No subject)",
      start: event.start,
      end: event.end,
      attendeeCount: event.attendees.length,
      externalAttendeeCount: attendees.filter((attendee) => attendee.external).length,
      averageHealthScore: averageHealthScore(attendees),
      hasRisk: riskMessages.length > 0,
      riskCount: riskMessages.length,
      riskMessages,
      teamsLink: event.teamsLink,
      location: event.location,
      attendees,
    };
  });
}

function buildNextUp(
  timeline: DashboardTimelineEvent[],
  prepByMeetingId: Map<string, TomorrowPrepRow>,
): DashboardNextUp | null {
  const now = Date.now();
  const candidate = timeline.find((event) => new Date(event.end).getTime() >= now - 30 * 60_000);
  if (!candidate) return null;
  const prep = prepByMeetingId.get(candidate.id);
  return {
    subject: candidate.subject,
    start: candidate.start,
    minutesUntil: Math.round((new Date(candidate.start).getTime() - now) / 60_000),
    attendeeCount: candidate.attendeeCount,
    teamsLink: candidate.teamsLink,
    prepPrompt: `Prep me for "${candidate.subject}". Focus on attendee context, open commitments, and next best action.`,
    contextNotes: prep?.context_notes ?? null,
    riskMessages: candidate.riskMessages,
    attendees: candidate.attendees.slice(0, 6),
  };
}

function buildOvernightActivity(): DashboardOvernightActivity {
  const row = loadLatestOvernightRow();
  if (!row) {
    return {
      runId: null,
      startedAt: null,
      completedAt: null,
      status: null,
      summary: "No overnight cycle has completed yet.",
      insightCount: 0,
      memoryChanges: 0,
      connectionInsights: 0,
      vaultUpdates: 0,
      phaseStatuses: [],
    };
  }

  const stats = parseStatsRecord(row.stats_json);
  let phases: Record<string, { status?: string }> = {};
  try {
    phases = JSON.parse(row.phases_json) as Record<string, { status?: string }>;
  } catch {
    phases = {};
  }

  return {
    runId: row.id,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    status: row.status,
    summary: row.summary ?? "No overnight summary available.",
    insightCount: stats.insightCount ?? stats.insightsDiscovered ?? 0,
    memoryChanges: stats.memoryChanges ?? ((stats.promoted ?? 0) + (stats.merged ?? 0) + (stats.demoted ?? 0)),
    connectionInsights: stats.insightsDiscovered ?? stats.insightCount ?? 0,
    vaultUpdates: (stats.notesUpdated ?? 0) + (stats.linksSuggested ?? 0),
     phaseStatuses: [
       ["memory_consolidation", "Memory"],
       ["connection_discovery", "Connections"],
       ["intelligence_synthesis", "Intelligence"],
       ["tomorrow_prep", "Tomorrow"],
       ["vault_consolidation", "Vault"],
       ["report", "Report"],
    ].map(([key, label]) => ({
      label,
      status: phases[key]?.status ?? "unknown",
    })),
  };
}

function buildBriefingReplay(overnightActivity: DashboardOvernightActivity): DashboardBriefingReplay {
  const report = getState("overnight_report") ?? "";
  return {
    generatedAt: overnightActivity.completedAt ?? overnightActivity.startedAt,
    summary: report ? summarizeBriefing(report) : "No morning briefing has been generated yet.",
    sections: report ? splitBriefingSections(report) : [],
  };
}

function buildTodayQuickActions(nextUp: DashboardNextUp | null): DashboardQuickAction[] {
  return [
    { label: "☀ Briefing", prompt: "Draft my morning briefing from mail, meetings, tasks, and notes." },
    { label: "📥 Inbox", prompt: "Triage today's inbox into follow-ups and Todoist tasks." },
    { label: "📋 Decisions", view: "decisions" },
    { label: "👥 People", view: "people" },
    nextUp
      ? { label: "🔎 Prep next", prompt: nextUp.prepPrompt }
      : { label: "📚 Context", view: "context" },
  ];
}

function buildPeopleRadar(
  contacts: ContactRecord[],
  commitmentsByContact: Map<number, { open: number; overdue: number; dueToday: number }>,
): DashboardPeopleRadarEntry[] {
  const notesByTitle = buildPeopleNotesIndex();
  const accounts = getAccounts({ limit: 500 });
  const accountMap = new Map(accounts.map((account) => [account.id, account.name]));
  const { byContactId } = buildHealthScoreLookup();

  return [...contacts]
    .map((contact) => {
      const commitmentSummary = commitmentsByContact.get(contact.id) ?? { open: 0, overdue: 0, dueToday: 0 };
      const score = byContactId.get(contact.id);
      const silentDays = score?.daysSinceLastInteraction ?? daysSince(contact.last_interaction);
      const threshold = score?.tierConfig.stalenessThresholdDays ?? contact.staleness_threshold_days ?? contact.cadence_days ?? 30;
      const healthScore = score?.score ?? contact.health_score ?? null;
      const stalenessStatus = getPeopleStalenessStatus(silentDays, threshold);
      const stalePressure = silentDays == null ? 2 : silentDays / Math.max(threshold, 1);
      const healthPressure = healthScore == null ? 0.6 : (100 - healthScore) / 100;
      const trendPenalty = score?.trend === "declining" ? 0.8 : score?.trend === "stable" ? 0.2 : 0;
      const riskScore = stalePressure * 2.2 + healthPressure + commitmentSummary.overdue * 0.7 + commitmentSummary.dueToday * 0.3 + trendPenalty;
      const note = notesByTitle.get(contact.name.toLowerCase());

      return {
        id: contact.id,
        name: contact.name,
        email: contact.email,
        accountId: contact.account_id ?? null,
        accountName: contact.account_id != null ? accountMap.get(contact.account_id) ?? null : null,
        healthScore,
        daysSinceLastInteraction: silentDays,
        stalenessThreshold: threshold,
        status: resolveRadarStatus(healthScore, commitmentSummary.overdue, silentDays, threshold),
        statusColor: getStatusColor(stalenessStatus),
        notePath: note?.path ?? null,
        noteUri: note?.uri ?? null,
        trend: score?.trend ?? "stable",
        openCommitments: commitmentSummary.open,
        overdueCommitments: commitmentSummary.overdue,
        riskScore,
      };
    })
    .sort((left, right) => right.riskScore - left.riskScore)
    .slice(0, 5)
    .map(({ riskScore: _riskScore, ...entry }) => entry);
}

function buildObsidianUri(path: string): string {
  return `obsidian://open?path=${encodeURIComponent(path)}`;
}

function formatPeopleInteractionLabel(type: string): string {
  switch (type) {
    case "meeting_1on1":
      return "1:1 meeting";
    case "meeting_group":
      return "group meeting";
    case "email_sent":
      return "email sent";
    case "email_received":
      return "email received";
    case "commitment_made":
      return "commitment made";
    case "commitment_fulfilled":
      return "commitment fulfilled";
    case "decision_recorded":
      return "decision recorded";
    case "meeting_prep":
      return "meeting prep";
    default:
      return type.replace(/_/g, " ");
  }
}

function summarizeInteractionDetail(metadata: Record<string, unknown> | null): string {
  if (!metadata) {
    return "No additional detail recorded.";
  }

  const candidates = [
    metadata.subject,
    metadata.title,
    metadata.summary,
    metadata.commitment,
    metadata.decision,
    metadata.outcome,
    metadata.reason,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }

  return "Recorded interaction.";
}

function buildTrendChart(history: Array<{ score: number }>): string {
  if (history.length === 0) {
    return "No history yet";
  }

  const blocks = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];
  const scores = history.map((entry) => entry.score);
  const min = Math.min(...scores);
  const max = Math.max(...scores);

  return scores.map((score) => {
    if (max === min) {
      return "▅";
    }
    const index = Math.max(0, Math.min(blocks.length - 1, Math.round(((score - min) / (max - min)) * (blocks.length - 1))));
    return blocks[index];
  }).join("");
}

function buildPeopleContacts(
  contacts: ContactRecord[],
  commitmentsByContact: Map<number, { open: number; overdue: number; dueToday: number }>,
): DashboardPeopleListEntry[] {
  const { byContactId } = buildHealthScoreLookup();
  const accounts = getAccounts({ limit: 500 });
  const accountMap = new Map(accounts.map((account) => [account.id, account.name]));
  const notesByTitle = buildPeopleNotesIndex();

  const severityRank: Record<DashboardPeopleListEntry["stalenessStatus"], number> = {
    critical: 0,
    stale: 1,
    warning: 2,
    ok: 3,
  };

  return contacts.map((contact) => {
    const score = byContactId.get(contact.id);
    const commitmentSummary = commitmentsByContact.get(contact.id) ?? { open: 0, overdue: 0, dueToday: 0 };
    const healthScore = score?.score ?? contact.health_score ?? null;
    const threshold = score?.tierConfig.stalenessThresholdDays ?? contact.staleness_threshold_days ?? contact.cadence_days ?? 30;
    const daysSilent = score?.daysSinceLastInteraction ?? daysSince(contact.last_interaction);
    const stalenessStatus = getPeopleStalenessStatus(daysSilent, threshold);
    const note = notesByTitle.get(contact.name.toLowerCase());

    return {
      id: contact.id,
      name: contact.name,
      email: contact.email,
      accountId: contact.account_id ?? null,
      accountName: contact.account_id != null ? accountMap.get(contact.account_id) ?? null : null,
      healthScore,
      daysSinceLastInteraction: daysSilent,
      stalenessThreshold: threshold,
      stalenessStatus,
      statusColor: getStatusColor(stalenessStatus),
      trend: score?.trend ?? "stable",
      openCommitments: commitmentSummary.open,
      overdueCommitments: commitmentSummary.overdue,
      notePath: note?.path ?? null,
      noteUri: note?.uri ?? null,
    };
  }).sort((left, right) => {
    const stalenessDiff = severityRank[left.stalenessStatus] - severityRank[right.stalenessStatus];
    if (stalenessDiff !== 0) {
      return stalenessDiff;
    }
    const leftScore = left.healthScore ?? Number.MAX_SAFE_INTEGER;
    const rightScore = right.healthScore ?? Number.MAX_SAFE_INTEGER;
    if (leftScore !== rightScore) {
      return leftScore - rightScore;
    }
    return left.name.localeCompare(right.name);
  });
}

export function buildPeoplePanelData(): DashboardPeoplePanelData {
  const contacts = getContacts({ limit: 400 });
  const commitmentsByContact = buildCommitmentSummaryByContact();
  const accounts = getAccounts({ limit: 500 })
    .map((account) => ({ id: account.id, name: account.name }))
    .sort((left, right) => left.name.localeCompare(right.name));

  return {
    radar: buildPeopleRadar(contacts, commitmentsByContact),
    contacts: buildPeopleContacts(contacts, commitmentsByContact),
    accounts,
  };
}

export function buildPeopleDetailData(contactId: number): DashboardPeopleDetailData | null {
  const contact = getContacts({ limit: 500 }).find((entry) => entry.id === contactId);
  if (!contact) {
    return null;
  }

  const accountName = contact.account_id != null
    ? getAccounts({ limit: 500 }).find((account) => account.id === contact.account_id)?.name ?? null
    : null;
  const note = buildPeopleNotesIndex().get(contact.name.toLowerCase());
  const threshold = contact.staleness_threshold_days ?? contact.cadence_days ?? 30;

  let healthScore: number | null = contact.health_score ?? null;
  let trend: "rising" | "stable" | "declining" = "stable";
  let daysSinceLastInteraction = daysSince(contact.last_interaction);
  let healthSignals: DashboardPeopleDetailData["healthSignals"] = {
    recency: null,
    frequency: null,
    reciprocity: null,
    depth: null,
    commitments: null,
    sentiment: null,
  };

  try {
    const score = computeHealthScore(contactId);
    healthScore = score.score;
    trend = score.trend;
    daysSinceLastInteraction = score.daysSinceLastInteraction;
    healthSignals = {
      recency: score.signals.recency,
      frequency: score.signals.frequency,
      reciprocity: score.signals.reciprocity,
      depth: score.signals.depth,
      commitments: score.signals.commitments,
      sentiment: score.signals.sentiment,
    };
  } catch {
    // Non-prioritized contacts may not have enough relationship metadata for a full score yet.
  }

  const recentInteractions = getInteractions(contactId, 180)
    .slice(0, 12)
    .map((interaction) => ({
      id: interaction.id,
      occurredAt: interaction.occurredAt,
      type: formatPeopleInteractionLabel(interaction.interactionType),
      source: interaction.source.replace(/_/g, " "),
      direction: interaction.direction,
      detail: summarizeInteractionDetail(interaction.metadata),
    }));

  const openCommitments = getCommitments({ contact_id: contactId, limit: 50 })
    .filter((commitment) => commitment.status === "open" || commitment.status === "overdue")
    .sort((left, right) => {
      const leftDeadline = left.deadline ?? "9999-12-31";
      const rightDeadline = right.deadline ?? "9999-12-31";
      return leftDeadline.localeCompare(rightDeadline);
    })
    .slice(0, 10)
    .map((commitment) => ({
      id: commitment.id,
      status: commitment.status,
      commitment: commitment.commitment,
      deadline: commitment.deadline,
      evidence: commitment.evidence,
    }));

  const history = (getDb().prepare(`
    SELECT snapshot_date, health_score
    FROM relationship_health_history
    WHERE contact_id = ?
    ORDER BY snapshot_date DESC
    LIMIT 10
  `).all(contactId) as Array<{ snapshot_date: string; health_score: number }>)
    .reverse()
    .map((row) => ({
      snapshotDate: row.snapshot_date,
      score: row.health_score,
    }));

  return {
    id: contact.id,
    name: contact.name,
    email: contact.email,
    accountName,
    healthScore,
    daysSinceLastInteraction,
    stalenessThreshold: threshold,
    trend,
    notePath: note?.path ?? null,
    noteUri: note?.uri ?? null,
    healthSignals,
    recentInteractions,
    openCommitments,
    history,
    trendChart: buildTrendChart(history),
  };
}

function summarizeProposalEntityContext(entities: ProposalEntityList | undefined): string[] {
  if (!Array.isArray(entities) || entities.length === 0) {
    return [];
  }
  return entities.slice(0, 4).map((entity) => {
    const role = entity.entityRole ? `${entity.entityRole}: ` : "";
    const label = entity.title ?? entity.summary ?? entity.sourceKey ?? entity.canonicalId;
    return `${role}${entity.entityType} · ${label}`;
  });
}

function buildDecisionHistory(proposals: ProposalList): DashboardDecisionHistoryEntry[] {
  return [...proposals]
    .filter((proposal) => proposal.status === "approved"
      || proposal.status === "applied"
      || proposal.status === "failed"
      || proposal.status === "rejected")
    .map((proposal) => ({
      id: proposal.id,
      title: proposal.title,
      summary: proposal.summary,
      kind: proposal.kind,
      status: proposal.status,
      decision: proposal.status === "rejected" ? "rejected" as const : "approved" as const,
      timestamp: proposal.completedAt ?? proposal.decidedAt ?? proposal.updatedAt ?? proposal.createdAt,
      outcome: proposal.resultNote ?? proposal.decisionNote ?? proposal.status,
      sourceWorkflow: proposal.sourceWorkflow,
      entityContext: summarizeProposalEntityContext(proposal.entities),
      executionStatus: proposal.status === "rejected"
        ? "not_applicable" as const
        : proposal.status === "applied"
          ? "succeeded" as const
          : proposal.status === "failed"
            ? "failed" as const
            : "queued" as const,
    }))
    .sort((left, right) => right.timestamp.localeCompare(left.timestamp))
    .slice(0, 10);
}

function tokenizeForNoteMatching(values: Array<string | null | undefined>): string[] {
  const tokens = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    for (const token of value.toLowerCase().split(/[^a-z0-9]+/)) {
      if (token.length >= 3) {
        tokens.add(token);
      }
    }
  }
  return Array.from(tokens);
}

function buildObsidianQuickLink(
  nextUp: DashboardNextUp | null,
  workstreams: DashboardWorkstreamCard[],
  tasks: DashboardTaskItem[],
  peopleRadar: DashboardPeopleRadarEntry[],
): DashboardObsidianLink | null {
  const notes = listEntityCatalogRecords({
    entityType: "note",
    sourceSystem: "obsidian",
    limit: 200,
  });
  if (notes.length === 0) {
    return null;
  }

  const keywords = tokenizeForNoteMatching([
    nextUp?.subject,
    ...workstreams.slice(0, 4).map((item) => item.name),
    ...tasks.slice(0, 4).map((item) => item.title),
    ...peopleRadar.slice(0, 4).map((item) => item.name),
  ]);

  const scored = notes
    .map((note) => {
      const metadata = parseNoteMetadata(note.metadataJson);
      const path = metadata.path ?? null;
      const haystack = `${note.title ?? ""} ${note.summary ?? ""} ${path ?? ""}`.toLowerCase();
      let score = 0;
      for (const keyword of keywords) {
        if (haystack.includes(keyword)) {
          score += 3;
        }
      }
      if (nextUp && haystack.includes(nextUp.subject.toLowerCase())) {
        score += 8;
      }
      if (path) {
        score += 1;
      }
      return {
        title: note.title ?? "Vault note",
        path,
        uri: path ? buildObsidianUri(path) : null,
        updatedAt: note.updatedAt,
        score,
      };
    })
    .sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      return right.updatedAt.localeCompare(left.updatedAt);
    });

  const primary = scored[0];
  const recent = [...scored]
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, 3)
    .map((note) => ({
      title: note.title,
      path: note.path,
      uri: note.uri,
    }));

  return {
    title: primary.title,
    reason: primary.score > 0
      ? "Matched the strongest live context signal from meetings, workstreams, tasks, or people."
      : "Most recently updated work note.",
    path: primary.path,
    uri: primary.uri,
    recent,
  };
}

export function buildTodayPanelData(): DashboardTodayData {
  const contacts = getContacts({ limit: 600 });
  const contactsByEmail = new Map<string, ContactRecord>();
  for (const contact of contacts) {
    if (contact.email) {
      contactsByEmail.set(contact.email.toLowerCase(), contact);
    }
  }

  const commitmentsByContact = buildCommitmentSummaryByContact();
  const prepByMeetingId = buildPrepByMeetingId();
  const timeline = buildTodayTimeline(contactsByEmail, commitmentsByContact, prepByMeetingId);
  const nextUp = buildNextUp(timeline, prepByMeetingId);
  const overnightActivity = buildOvernightActivity();
  const workPulse = loadWorkPulseData();
  const compoundRisks = loadCompoundRiskCards(3);
  const emailSummary = buildEmailSummary();
  const taskOverview = buildTaskOverview();

  return {
    dateLabel: new Date().toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
    }),
    timeline,
    nextUp,
    briefingReplay: buildBriefingReplay(overnightActivity),
    overnightActivity,
    workPulse,
    compoundRisks,
    quickActions: buildTodayQuickActions(nextUp),
    emailSummary,
    taskOverview,
  };
}

export function buildContextPanelData(todayData?: DashboardTodayData): DashboardContextData {
  const today = getTodayDateKey();
  const tasks = buildDashboardTasks().filter((task) => task.group === "overdue" || task.group === "today");
  const workstreams = getWorkstreams({ limit: 50 })
    .filter((workstream) => workstream.status !== "closed")
    .sort((left, right) => {
      if (left.status !== right.status) return left.status === "active" ? -1 : 1;
      if (left.health_score !== right.health_score) return left.health_score - right.health_score;
      if (left.deadline && right.deadline) return left.deadline.localeCompare(right.deadline);
      if (left.deadline) return -1;
      if (right.deadline) return 1;
      return left.name.localeCompare(right.name);
    });
  const accounts = getAccounts({ limit: 500 });
  const accountMap = new Map(accounts.map((account) => [account.id, account.name]));
  const contacts = getContacts({ limit: 300 });
  const commitmentsByContact = buildCommitmentSummaryByContact();
  const peopleRadar = buildPeopleRadar(contacts, commitmentsByContact);

  const rawCommitments = getCommitments({ limit: 200 });
  const overdueCommitments = rawCommitments.filter((commitment) => commitment.status === "overdue").length;
  const dueTodayCommitments = rawCommitments.filter((commitment) => (
    commitment.deadline?.slice(0, 10) === today && commitment.status !== "fulfilled"
  )).length;
  const atRiskWorkstreams = workstreams.filter((workstream) => workstream.health_score <= 3).length;

  const contactsById = new Map(contacts.map((c) => [c.id, c]));
  const nowMs = new Date(today).getTime();
  const atRiskCommitments: DashboardAtRiskCommitment[] = rawCommitments
    .filter((c) => (c.status === "open" || c.status === "overdue") && c.deadline != null)
    .map((c) => {
      const daysUntil = Math.ceil((new Date(c.deadline!).getTime() - nowMs) / (1000 * 60 * 60 * 24));
      const contact = c.contact_id != null ? contactsById.get(c.contact_id) : undefined;
      return {
        id: c.id,
        commitment: c.commitment,
        deadline: c.deadline!,
        daysUntil,
        contactName: contact?.name ?? null,
        contactEmail: contact?.email ?? null,
      };
    })
    .sort((a, b) => a.daysUntil - b.daysUntil)
    .slice(0, 3);

  const riskFlags: DashboardRiskFlag[] = [];
  if (overdueCommitments > 0) {
    riskFlags.push({
      label: `⚠ ${overdueCommitments} commitment${overdueCommitments === 1 ? "" : "s"} overdue`,
      severity: "bad",
    });
  }
  if (dueTodayCommitments > 0) {
    riskFlags.push({
      label: `⏰ ${dueTodayCommitments} commitment${dueTodayCommitments === 1 ? "" : "s"} due today`,
      severity: "warn",
    });
  }
  if (atRiskWorkstreams > 0) {
    riskFlags.push({
      label: `🧭 ${atRiskWorkstreams} active workstream${atRiskWorkstreams === 1 ? "" : "s"} below healthy threshold`,
      severity: "warn",
    });
  }
  for (const flag of getRiskFlags().slice(0, 5)) {
    riskFlags.push({ label: flag, severity: "info" });
  }

  const obsidianQuickLink = buildObsidianQuickLink(
    todayData?.nextUp ?? null,
    workstreams.slice(0, 5).map((workstream) => ({
      id: workstream.id,
      name: workstream.name,
      status: workstream.status,
      healthScore: workstream.health_score,
      deadline: workstream.deadline,
      accountName: workstream.account_id != null ? accountMap.get(workstream.account_id) ?? null : null,
      ...getWorkstreamTrend(workstream.id, workstream.health_score ?? 0),
    })),
    tasks,
    peopleRadar,
  );

  return {
    workstreams: workstreams.slice(0, 6).map((workstream) => ({
      id: workstream.id,
      name: workstream.name,
      status: workstream.status,
      healthScore: workstream.health_score,
      deadline: workstream.deadline,
      accountName: workstream.account_id != null ? accountMap.get(workstream.account_id) ?? null : null,
      ...getWorkstreamTrend(workstream.id, workstream.health_score ?? 0),
    })),
    tasksDueToday: tasks.slice(0, 8),
    riskFlags: riskFlags.slice(0, 8),
    peopleRadar,
    obsidianQuickLink,
    atRiskCommitments,
  };
}

export function buildDashboardLivePayload(): DashboardLivePayload {
  const today = buildTodayPanelData();
  const people = buildPeoplePanelData();
  const proposals = listAutomationProposals(undefined, 50).map((proposal) => ({
    ...proposal,
    entities: listAutomationProposalEntities(proposal.id),
  }));
  return {
    generatedAt: new Date().toISOString(),
    today,
    context: buildContextPanelData(today),
    people,
    proposals,
    decisionHistory: buildDecisionHistory(proposals),
    runs: listWorkflowRuns({ limit: 12 }),
    workflows: listScheduledWorkflows(),
    recentActions: listRecentActions(8).map((action) => ({
      id: action.id,
      timestamp: action.createdAt,
      kind: "action",
      event: action.type,
      title: action.description,
      detail: action.sourceContext ?? "",
      refKind: "action",
      refId: action.id,
    })),
  };
}
