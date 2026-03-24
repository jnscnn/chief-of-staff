export type PhaseStatus = "completed" | "failed" | "skipped" | "timeout";
export type OvernightCycleStatus = "completed" | "failed" | "partial";
export type OvernightRunStatus = "running" | OvernightCycleStatus;

export interface PhaseResult {
  status: PhaseStatus;
  durationMs: number;
  stats: Record<string, number>;
  error?: string;
}

export type OvernightPhase =
  | "memory_consolidation"
  | "connection_discovery"
  | "intelligence_synthesis"
  | "stale_work_detection"
  | "tomorrow_prep"
  | "vault_consolidation"
  | "daily_note_processing"
  | "report";

export interface OvernightCycleResult {
  runId: number;
  status: OvernightCycleStatus;
  phases: Record<OvernightPhase, PhaseResult>;
  summary: string;
  durationMs: number;
}

export interface ConsolidationResult {
  promoted: number;
  demoted: number;
  merged: number;
  summarized: number;
  reflectionsConsolidated: number;
}

export interface EntityRef {
  type: string;
  id: string;
  name?: string;
  content?: string;
}

export interface TopicCluster {
  topic: string;
  relatedEntities: EntityRef[];
  confidence: number;
}

export interface ConnectionInsight {
  type: "topic_bridge" | "person_cluster" | "workstream_link" | "pattern" | "risk";
  title: string;
  description: string;
  sourceEntities: EntityRef[];
  confidence: number;
}

export interface DiscoveryResult {
  insights: ConnectionInsight[];
  topicClusters: TopicCluster[];
}

export interface TomorrowPrepResult {
  meetingsPrepped: number;
  risksFound: number;
  totalAttendees: number;
}

export interface VaultConsolidationResult {
  linksSuggested: number;
  notesUpdated: number;
  orphansFound: number;
  interactionUpdates: number;
}

export interface OvernightReport {
  text: string;
  hasInsights: boolean;
  insightCount: number;
  meetingsPrepped: number;
  memoryChanges: number;
  risksFound: number;
}

export interface StaleWorkDetectionResult {
  overdueCommitments: number;
  staleTodoistTasks: number;
  agingProposals: number;
  summaryText: string;
}

export interface OvernightCycleRunRow {
  id: number;
  started_at: string;
  completed_at: string | null;
  status: OvernightRunStatus;
  phases_json: string;
  summary: string | null;
  stats_json: string | null;
}

export const PHASE_TIME_BUDGETS_MS: Record<OvernightPhase, number> = {
  memory_consolidation: 8 * 60_000,
  connection_discovery: 7 * 60_000,
  intelligence_synthesis: 6 * 60_000,
  stale_work_detection: 1 * 60_000,
  tomorrow_prep: 8 * 60_000,
  vault_consolidation: 5 * 60_000,
  daily_note_processing: 3 * 60_000,
  report: 2 * 60_000,
};
