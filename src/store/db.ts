import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { DB_PATH, ensureMaxHome } from "../paths.js";
import { recordRecall } from "../memory/recall-tracker.js";
import { publishDashboardEvent } from "../api/dashboard-stream.js";

let db: Database.Database | undefined;
let logInsertCount = 0;
let permissionEventInsertCount = 0;

export const PERMISSION_KINDS = [
  "shell",
  "write",
  "mcp",
  "read",
  "url",
  "custom-tool",
] as const;

export const PERMISSION_RULE_MODES = ["allow", "deny", "heuristic"] as const;
export const WORKFLOW_SCHEDULE_KINDS = ["daily", "interval"] as const;
export const WORKFLOW_RUN_TRIGGER_KINDS = ["scheduled", "manual"] as const;
export const WORKFLOW_RUN_STATUSES = ["pending", "running", "completed", "failed"] as const;
export const AUTOMATION_PROPOSAL_KINDS = ["todoist", "email", "files", "notes", "custom"] as const;
export const AUTOMATION_PROPOSAL_STATUSES = ["pending", "approved", "rejected", "applied", "failed", "expired"] as const;
export const ENTITY_CATALOG_TYPES = ["email", "task", "meeting", "note", "document"] as const;
export const ENTITY_RELATIONSHIP_TYPES = ["originates-from", "supports", "created-from-proposal", "duplicates", "supersedes"] as const;
export const ENTITY_RELATIONSHIP_CREATED_BY = ["workflow", "proposal", "mutation", "backfill", "manual"] as const;
export const EXECUTION_TRACE_OWNER_KINDS = ["workflow-run", "proposal"] as const;
export const WORKFLOW_ENTITY_EVENT_KINDS = [
  "shown",
  "proposal_staged",
  "proposal_execution_started",
  "proposal_applied",
  "proposal_autolinked",
  "proposal_failed",
] as const;

export type PermissionKind = typeof PERMISSION_KINDS[number];
export type PermissionRuleMode = typeof PERMISSION_RULE_MODES[number];
export type WorkflowScheduleKind = typeof WORKFLOW_SCHEDULE_KINDS[number];
export type WorkflowRunTriggerKind = typeof WORKFLOW_RUN_TRIGGER_KINDS[number];
export type WorkflowRunStatus = typeof WORKFLOW_RUN_STATUSES[number];
export type AutomationProposalKind = typeof AUTOMATION_PROPOSAL_KINDS[number];
export type AutomationProposalStatus = typeof AUTOMATION_PROPOSAL_STATUSES[number];
export type EntityCatalogType = typeof ENTITY_CATALOG_TYPES[number];
export type EntityRelationshipType = typeof ENTITY_RELATIONSHIP_TYPES[number];
export type EntityRelationshipCreatedBy = typeof ENTITY_RELATIONSHIP_CREATED_BY[number];
export type ExecutionTraceOwnerKind = typeof EXECUTION_TRACE_OWNER_KINDS[number];
export type WorkflowEntityEventKind = typeof WORKFLOW_ENTITY_EVENT_KINDS[number];

export interface PermissionRuleRecord {
  kind: PermissionKind;
  mode: PermissionRuleMode;
  note: string | null;
  updated_at: string;
}

export interface PermissionEventRecord {
  id: number;
  kind: PermissionKind;
  session_id: string;
  mode: PermissionRuleMode;
  decision: string;
  summary: string;
  request_json: string;
  created_at: string;
}

export interface ScheduledWorkflowSeed {
  slug: string;
  description: string;
  prompt: string;
  scheduleKind: WorkflowScheduleKind;
  hour?: number;
  minute?: number;
  intervalMinutes?: number;
  activeStartHour?: number;
  activeEndHour?: number;
  enabled?: boolean;
}

export interface ScheduledWorkflowRecord {
  slug: string;
  description: string;
  prompt: string;
  scheduleKind: WorkflowScheduleKind;
  hour: number | null;
  minute: number | null;
  intervalMinutes: number | null;
  activeStartHour: number | null;
  activeEndHour: number | null;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  updatedAt: string;
}

export interface WorkflowRunRecord {
  id: number;
  workflowSlug: string;
  triggerKind: WorkflowRunTriggerKind;
  status: WorkflowRunStatus;
  scheduledFor: string | null;
  startedAt: string | null;
  completedAt: string | null;
  resultSummary: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export type WorkflowHealthStatus = "healthy" | "degraded" | "failing";

export interface WorkflowHealthScorecardEntry {
  workflowSlug: string;
  totalRuns: number;
  successfulRuns: number;
  failedRuns: number;
  successRate: number;
  status: WorkflowHealthStatus;
  icon: "✅" | "⚠️" | "❌";
  lastRunAt: string | null;
}

export interface DailySummaryWorkflowRunSnapshot {
  workflowSlug: string;
  totalRuns: number;
  successfulRuns: number;
  failedRuns: number;
}

export interface DailySummaryRecoverySnapshot {
  ownerKind: ExecutionTraceOwnerKind;
  count: number;
  latestAt: string | null;
  latestMessage: string | null;
}

export interface DailySummarySnapshot {
  workflowRuns: DailySummaryWorkflowRunSnapshot[];
  meaningfulWorkflowRuns: DailySummaryWorkflowRunSnapshot[];
  proposals: {
    staged: number;
    applied: number;
    rejected: number;
  };
  meetingNotesCreated: number;
  commitments: {
    tracked: number;
    fulfilled: number;
  };
  recoveredFailures: DailySummaryRecoverySnapshot[];
  meaningfulActivity: boolean;
}

export interface AutomationProposalRecord {
  id: number;
  kind: AutomationProposalKind;
  action: string;
  title: string;
  summary: string;
  details: string | null;
  payloadJson: string | null;
  status: AutomationProposalStatus;
  sourceWorkflow: string | null;
  workflowRunId: number | null;
  primaryEntityId: string | null;
  linkedEntityIdsJson: string | null;
  dedupKey: string | null;
  decisionNote: string | null;
  resultNote: string | null;
  createdAt: string;
  updatedAt: string;
  decidedAt: string | null;
  completedAt: string | null;
  executionStartedAt: string | null;
}

export interface ExecutionTraceRecord {
  id: number;
  ownerKind: ExecutionTraceOwnerKind;
  workflowRunId: number | null;
  proposalId: number | null;
  eventKind: string;
  message: string;
  detailJson: string | null;
  createdAt: string;
}

export interface ShownItemRecord {
  workflowSlug: string;
  itemType: string;
  itemKey: string;
  title: string | null;
  summary: string | null;
  stateHash: string | null;
  workflowRunId: number | null;
  firstShownAt: string;
  lastShownAt: string;
  showCount: number;
}

export interface EntityCatalogRecord {
  canonicalId: string;
  entityType: EntityCatalogType;
  sourceSystem: string;
  sourceKey: string;
  title: string | null;
  summary: string | null;
  fingerprint: string | null;
  metadataJson: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationProposalEntityRecord extends EntityCatalogRecord {
  proposalId: number;
  entityRole: string;
  linkedAt: string;
}

export interface WorkflowEntityEventRecord {
  id: number;
  workflowRunId: number;
  canonicalEntityId: string;
  eventKind: WorkflowEntityEventKind;
  payloadJson: string | null;
  createdAt: string;
}

export const SESSION_REFLECTION_TYPES = ["learning", "preference", "pattern", "judgment"] as const;
export type SessionReflectionType = typeof SESSION_REFLECTION_TYPES[number];

const SHARED_SHOWN_ITEM_TYPES_BY_QUERY: Record<string, string[]> = {
  "briefing-item": ["briefing-item", ...ENTITY_CATALOG_TYPES],
  "follow-through-item": ["follow-through-item", ...ENTITY_CATALOG_TYPES],
  "meeting-prep-item": ["meeting-prep-item", "meeting"],
  "task-hygiene-item": ["task-hygiene-item", "task"],
};

export interface EntityRelationshipRecord {
  id: number;
  relationKey: string;
  fromEntityId: string;
  relationshipType: EntityRelationshipType;
  toEntityId: string;
  workflowRunId: number | null;
  proposalId: number | null;
  createdBy: EntityRelationshipCreatedBy;
  metadataJson: string | null;
  createdAt: string;
}

export interface WorkflowEntityEventWrite {
  workflowRunId?: number | null;
  canonicalEntityId?: string | null;
  eventKind: WorkflowEntityEventKind;
  payload?: Record<string, unknown>;
}

export interface EntityRelationshipWrite {
  relationKey: string;
  fromEntityId: string;
  relationshipType: EntityRelationshipType;
  toEntityId: string;
  workflowRunId?: number | null;
  proposalId?: number | null;
  createdBy: EntityRelationshipCreatedBy;
  metadata?: Record<string, unknown>;
}

interface NormalizedWorkflowEntityEventWrite {
  workflowRunId: number;
  canonicalEntityId: string;
  eventKind: WorkflowEntityEventKind;
  payloadJson: string | null;
}

interface NormalizedEntityRelationshipWrite {
  relationKey: string;
  fromEntityId: string;
  relationshipType: EntityRelationshipType;
  toEntityId: string;
  workflowRunId: number | null;
  proposalId: number | null;
  createdBy: EntityRelationshipCreatedBy;
  metadataJson: string | null;
}

export function getDb(): Database.Database {
  if (!db) {
    ensureMaxHome();
    db = new Database(DB_PATH);
    db.pragma("journal_mode = WAL");
    db.exec(`
      CREATE TABLE IF NOT EXISTS worker_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        copilot_session_id TEXT,
        working_dir TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'idle',
        last_output TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS max_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS conversation_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'unknown',
        ts DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL CHECK(category IN ('preference', 'fact', 'project', 'person', 'routine')),
        content TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'user',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_accessed DATETIME DEFAULT CURRENT_TIMESTAMP,
        recall_count INTEGER NOT NULL DEFAULT 0
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS memory_promotions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_type TEXT NOT NULL CHECK(source_type IN ('memory', 'entity', 'reflection')),
        source_id TEXT NOT NULL,
        content TEXT NOT NULL,
        category TEXT NOT NULL CHECK(category IN ('priority', 'preference', 'workstream', 'contact', 'fact', 'judgment')),
        recall_count INTEGER NOT NULL DEFAULT 0,
        promoted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_used_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        demoted_at DATETIME,
        UNIQUE(source_type, source_id)
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS entity_recall_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type TEXT NOT NULL CHECK(entity_type IN ('memory', 'entity', 'contact', 'workstream', 'account')),
        entity_id TEXT NOT NULL,
        recall_context TEXT,
        recalled_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS permission_rules (
        kind TEXT PRIMARY KEY CHECK(kind IN ('shell', 'write', 'mcp', 'read', 'url', 'custom-tool')),
        mode TEXT NOT NULL CHECK(mode IN ('allow', 'deny', 'heuristic')),
        note TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS permission_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK(kind IN ('shell', 'write', 'mcp', 'read', 'url', 'custom-tool')),
        session_id TEXT NOT NULL,
        mode TEXT NOT NULL CHECK(mode IN ('allow', 'deny', 'heuristic')),
        decision TEXT NOT NULL,
        summary TEXT NOT NULL,
        request_json TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS scheduled_workflows (
        slug TEXT PRIMARY KEY,
        description TEXT NOT NULL,
        prompt TEXT NOT NULL,
        schedule_kind TEXT NOT NULL CHECK(schedule_kind IN ('daily', 'interval')),
        hour INTEGER,
        minute INTEGER,
        interval_minutes INTEGER,
        active_start_hour INTEGER,
        active_end_hour INTEGER,
        enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0, 1)),
        last_run_at DATETIME,
        next_run_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS automation_proposals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK(kind IN ('todoist', 'email', 'files', 'notes', 'custom')),
        action TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        details TEXT,
        payload_json TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'applied', 'failed', 'expired')),
        source_workflow TEXT,
        workflow_run_id INTEGER,
        primary_entity_id TEXT,
        linked_entity_ids_json TEXT,
        dedup_key TEXT,
        decision_note TEXT,
        result_note TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        decided_at DATETIME,
        applied_at DATETIME,
        completed_at DATETIME,
        execution_started_at DATETIME
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS workflow_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workflow_slug TEXT NOT NULL,
        trigger_kind TEXT NOT NULL CHECK(trigger_kind IN ('scheduled', 'manual')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'completed', 'failed')),
        scheduled_for DATETIME,
        started_at DATETIME,
        completed_at DATETIME,
        result_summary TEXT,
        error_message TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS execution_traces (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_kind TEXT NOT NULL CHECK(owner_kind IN ('workflow-run', 'proposal')),
        workflow_run_id INTEGER,
        proposal_id INTEGER,
        event_kind TEXT NOT NULL,
        message TEXT NOT NULL,
        detail_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        CHECK (
          (workflow_run_id IS NOT NULL AND proposal_id IS NULL)
          OR (workflow_run_id IS NULL AND proposal_id IS NOT NULL)
        )
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS entity_catalog (
        canonical_id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL CHECK(entity_type IN ('email', 'task', 'meeting', 'note', 'document')),
        source_system TEXT NOT NULL,
        source_key TEXT NOT NULL,
        title TEXT,
        summary TEXT,
        fingerprint TEXT,
        metadata_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (entity_type, source_system, source_key)
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS automation_proposal_entities (
        proposal_id INTEGER NOT NULL,
        canonical_entity_id TEXT NOT NULL,
        entity_role TEXT NOT NULL DEFAULT 'related',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (proposal_id, canonical_entity_id, entity_role)
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS workflow_entity_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workflow_run_id INTEGER NOT NULL,
        canonical_entity_id TEXT NOT NULL,
        event_kind TEXT NOT NULL CHECK(event_kind IN ('shown', 'proposal_staged', 'proposal_execution_started', 'proposal_applied', 'proposal_autolinked', 'proposal_failed')),
        payload_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS entity_relationships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        relation_key TEXT NOT NULL UNIQUE,
        from_entity_id TEXT NOT NULL,
        relationship_type TEXT NOT NULL CHECK(relationship_type IN ('originates-from', 'supports', 'created-from-proposal', 'duplicates', 'supersedes')),
        to_entity_id TEXT NOT NULL,
        workflow_run_id INTEGER,
        proposal_id INTEGER,
        created_by TEXT NOT NULL CHECK(created_by IN ('workflow', 'proposal', 'mutation', 'backfill', 'manual')),
        metadata_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS shown_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workflow_slug TEXT NOT NULL,
        item_type TEXT NOT NULL,
        item_key TEXT NOT NULL,
        title TEXT,
        summary TEXT,
        state_hash TEXT,
        workflow_run_id INTEGER,
        first_shown_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_shown_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        show_count INTEGER NOT NULL DEFAULT 1,
        UNIQUE (workflow_slug, item_type, item_key)
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS session_reflections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workflow_slug TEXT,
        workflow_run_id INTEGER,
        reflection_type TEXT NOT NULL CHECK(reflection_type IN ('learning', 'preference', 'pattern', 'judgment')),
        content TEXT NOT NULL,
        confidence REAL NOT NULL DEFAULT 0.8 CHECK(confidence BETWEEN 0 AND 1),
        entity_ids_json TEXT,
        promoted INTEGER NOT NULL DEFAULT 0 CHECK(promoted IN (0, 1)),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS autonomous_action_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        description TEXT NOT NULL,
        entity_id TEXT,
        source_context TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS action_review_verdicts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action_id INTEGER NOT NULL UNIQUE REFERENCES autonomous_action_log(id),
        verdict TEXT NOT NULL CHECK(verdict IN ('correct', 'wrong')),
        feedback_text TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS overnight_cycle_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at DATETIME,
        status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'failed', 'partial')),
        phases_json TEXT NOT NULL DEFAULT '{}',
        summary TEXT,
        stats_json TEXT
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS connection_insights (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        insight_type TEXT NOT NULL CHECK(insight_type IN ('topic_bridge', 'person_cluster', 'workstream_link', 'pattern', 'risk')),
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        source_entities_json TEXT NOT NULL,
        confidence REAL NOT NULL DEFAULT 0.7 CHECK(confidence BETWEEN 0 AND 1),
        surfaced INTEGER NOT NULL DEFAULT 0 CHECK(surfaced IN (0, 1)),
        surfaced_at DATETIME,
        dismissed INTEGER NOT NULL DEFAULT 0 CHECK(dismissed IN (0, 1)),
        cycle_run_id INTEGER REFERENCES overnight_cycle_runs(id),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS tomorrow_prep (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        prep_date DATE NOT NULL,
        meeting_id TEXT,
        meeting_subject TEXT,
        meeting_time TEXT,
        attendee_briefing_json TEXT,
        context_notes TEXT,
        risks_json TEXT,
        cycle_run_id INTEGER REFERENCES overnight_cycle_runs(id),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(prep_date, meeting_id)
      )
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_permission_events_created_at
      ON permission_events (created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_scheduled_workflows_enabled_next_run
      ON scheduled_workflows (enabled, next_run_at)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_automation_proposals_status_created_at
      ON automation_proposals (status, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_automation_proposals_status_execution_started_at
      ON automation_proposals (status, execution_started_at)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_workflow_runs_slug_created_at
      ON workflow_runs (workflow_slug, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_workflow_runs_status_created_at
      ON workflow_runs (status, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_execution_traces_workflow_run_created_at
      ON execution_traces (workflow_run_id, created_at DESC, id DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_execution_traces_proposal_created_at
      ON execution_traces (proposal_id, created_at DESC, id DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_entity_catalog_type_updated_at
      ON entity_catalog (entity_type, updated_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_automation_proposal_entities_proposal_id
      ON automation_proposal_entities (proposal_id, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_automation_proposal_entities_entity_id
      ON automation_proposal_entities (canonical_entity_id, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_workflow_entity_events_run_created_at
      ON workflow_entity_events (workflow_run_id, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_workflow_entity_events_entity_created_at
      ON workflow_entity_events (canonical_entity_id, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_workflow_entity_events_kind_created_at
      ON workflow_entity_events (event_kind, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_entity_relationships_from_entity_id
      ON entity_relationships (from_entity_id, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_entity_relationships_to_entity_id
      ON entity_relationships (to_entity_id, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_entity_relationships_relationship_type
      ON entity_relationships (relationship_type, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_shown_items_lookup
      ON shown_items (workflow_slug, item_type, last_shown_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_shown_items_last_shown_at
      ON shown_items (last_shown_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_session_reflections_type
      ON session_reflections (reflection_type, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_session_reflections_workflow
      ON session_reflections (workflow_slug, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_autonomous_action_log_created_at
      ON autonomous_action_log (created_at DESC, id DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_autonomous_action_log_type_created_at
      ON autonomous_action_log (type, created_at DESC, id DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_action_review_verdicts_created_at
      ON action_review_verdicts (created_at DESC, id DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_memory_promotions_active
      ON memory_promotions (demoted_at, category, last_used_at DESC)
      WHERE demoted_at IS NULL
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_overnight_cycle_runs_date
      ON overnight_cycle_runs(started_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_connection_insights_unsurfaced
      ON connection_insights(surfaced, dismissed, created_at DESC)
      WHERE surfaced = 0 AND dismissed = 0
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_tomorrow_prep_date
      ON tomorrow_prep(prep_date DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_entity_recall_log_entity
      ON entity_recall_log (entity_type, entity_id, recalled_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_entity_recall_log_recent
      ON entity_recall_log (recalled_at DESC)
    `);
    try {
      db.prepare(`INSERT INTO conversation_log (role, content, source) VALUES ('system', '__migration_test__', 'test')`).run();
      db.prepare(`DELETE FROM conversation_log WHERE content = '__migration_test__'`).run();
    } catch {
      db.exec(`ALTER TABLE conversation_log RENAME TO conversation_log_old`);
      db.exec(`
        CREATE TABLE conversation_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
          content TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'unknown',
          ts DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);
      db.exec(`INSERT INTO conversation_log (role, content, source, ts) SELECT role, content, source, ts FROM conversation_log_old`);
      db.exec(`DROP TABLE conversation_log_old`);
    }
    try {
      db.exec(`ALTER TABLE automation_proposals ADD COLUMN execution_started_at DATETIME`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE memories ADD COLUMN recall_count INTEGER NOT NULL DEFAULT 0`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`
        ALTER TABLE session_reflections
        ADD COLUMN consolidated INTEGER NOT NULL DEFAULT 0 CHECK(consolidated IN (0, 1))
      `);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE session_reflections ADD COLUMN consolidated_into_id INTEGER`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE memory_promotions ADD COLUMN last_reviewed_at DATETIME`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE automation_proposals ADD COLUMN completed_at DATETIME`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE automation_proposals ADD COLUMN workflow_run_id INTEGER`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE automation_proposals ADD COLUMN primary_entity_id TEXT`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE automation_proposals ADD COLUMN linked_entity_ids_json TEXT`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE automation_proposals ADD COLUMN dedup_key TEXT`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE shown_items ADD COLUMN workflow_run_id INTEGER`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE shown_items ADD COLUMN state_hash TEXT`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE scheduled_workflows ADD COLUMN active_start_hour INTEGER`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE scheduled_workflows ADD COLUMN active_end_hour INTEGER`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE workflow_entity_events ADD COLUMN payload_json TEXT`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`SAVEPOINT automation_proposals_status_check`);
      db.prepare(`
        INSERT INTO automation_proposals (kind, action, title, summary, status)
        VALUES ('custom', '__status_migration__', '__status_migration__', '__status_migration__', 'expired')
      `).run();
      db.exec(`ROLLBACK TO automation_proposals_status_check`);
      db.exec(`RELEASE automation_proposals_status_check`);
    } catch {
      try {
        db.exec(`ROLLBACK TO automation_proposals_status_check`);
        db.exec(`RELEASE automation_proposals_status_check`);
      } catch {
        // Best-effort cleanup if the savepoint was never created.
      }
      db.exec(`ALTER TABLE automation_proposals RENAME TO automation_proposals_old`);
      db.exec(`
        CREATE TABLE automation_proposals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL CHECK(kind IN ('todoist', 'email', 'files', 'notes', 'custom')),
          action TEXT NOT NULL,
          title TEXT NOT NULL,
          summary TEXT NOT NULL,
          details TEXT,
          payload_json TEXT,
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'applied', 'failed', 'expired')),
          source_workflow TEXT,
          workflow_run_id INTEGER,
          primary_entity_id TEXT,
          linked_entity_ids_json TEXT,
          dedup_key TEXT,
          decision_note TEXT,
          result_note TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          decided_at DATETIME,
          applied_at DATETIME,
          completed_at DATETIME,
          execution_started_at DATETIME
        )
      `);
      db.exec(`
        INSERT INTO automation_proposals (
          id,
          kind,
          action,
          title,
          summary,
          details,
          payload_json,
          status,
          source_workflow,
          workflow_run_id,
          primary_entity_id,
          linked_entity_ids_json,
          dedup_key,
          decision_note,
          result_note,
          created_at,
          updated_at,
          decided_at,
          applied_at,
          completed_at,
          execution_started_at
        )
        SELECT
          id,
          kind,
          action,
          title,
          summary,
          details,
          payload_json,
          status,
          source_workflow,
          workflow_run_id,
          primary_entity_id,
          linked_entity_ids_json,
          dedup_key,
          decision_note,
          result_note,
          created_at,
          updated_at,
          decided_at,
          applied_at,
          completed_at,
          execution_started_at
        FROM automation_proposals_old
      `);
      db.exec(`DROP TABLE automation_proposals_old`);
    }
    try {
      db.prepare(`
        INSERT INTO workflow_entity_events (workflow_run_id, canonical_entity_id, event_kind)
        VALUES (1, '__workflow_entity_event_migration_test__', 'proposal_autolinked')
      `).run();
      db.prepare(`
        DELETE FROM workflow_entity_events
        WHERE canonical_entity_id = '__workflow_entity_event_migration_test__'
      `).run();
    } catch {
      db.exec(`ALTER TABLE workflow_entity_events RENAME TO workflow_entity_events_old`);
      db.exec(`
        CREATE TABLE workflow_entity_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          workflow_run_id INTEGER NOT NULL,
          canonical_entity_id TEXT NOT NULL,
          event_kind TEXT NOT NULL CHECK(event_kind IN ('shown', 'proposal_staged', 'proposal_execution_started', 'proposal_applied', 'proposal_autolinked', 'proposal_failed')),
          payload_json TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);
      db.exec(`
        INSERT INTO workflow_entity_events (id, workflow_run_id, canonical_entity_id, event_kind, payload_json, created_at)
        SELECT id, workflow_run_id, canonical_entity_id, event_kind, payload_json, created_at
        FROM workflow_entity_events_old
      `);
      db.exec(`DROP TABLE workflow_entity_events_old`);
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_automation_proposals_workflow_run_id
      ON automation_proposals (workflow_run_id, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_automation_proposals_primary_entity_id
      ON automation_proposals (primary_entity_id, created_at DESC)
    `);
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_automation_proposals_open_dedup_key
      ON automation_proposals (dedup_key)
      WHERE dedup_key IS NOT NULL AND status IN ('pending', 'approved')
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_shown_items_workflow_run_id
      ON shown_items (workflow_run_id, last_shown_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_shown_items_global_lookup
      ON shown_items (item_type, item_key, last_shown_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_shown_items_state_lookup
      ON shown_items (item_type, item_key, state_hash, last_shown_at DESC)
    `);
    db.prepare(`
      UPDATE automation_proposals
      SET completed_at = COALESCE(completed_at, applied_at)
      WHERE applied_at IS NOT NULL
    `).run();
    db.prepare(`DELETE FROM conversation_log WHERE id NOT IN (SELECT id FROM conversation_log ORDER BY id DESC LIMIT 200)`).run();
    db.prepare(`DELETE FROM permission_events WHERE id NOT IN (SELECT id FROM permission_events ORDER BY id DESC LIMIT 5000)`).run();
    db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT NOT NULL,
        slug        TEXT UNIQUE,
        owner       TEXT,
        priority    TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('critical','high','normal','low')),
        status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','closed')),
        metadata_json TEXT,
        created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS contacts (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        name             TEXT NOT NULL,
        email            TEXT UNIQUE,
        account_id       INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
        role             TEXT CHECK(role IN ('customer','partner','internal','stakeholder')),
        relationship     TEXT,
        priority         TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('critical','high','normal','low')),
        last_interaction TEXT,
        notes            TEXT,
        metadata_json    TEXT,
        created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    try {
      db.exec(`ALTER TABLE contacts ADD COLUMN health_score REAL CHECK(health_score BETWEEN 0 AND 100)`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE contacts ADD COLUMN health_updated_at DATETIME`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE contacts ADD COLUMN cadence_days INTEGER`);
    } catch {
      // Column already exists on upgraded databases.
    }
    try {
      db.exec(`ALTER TABLE contacts ADD COLUMN staleness_threshold_days INTEGER`);
    } catch {
      // Column already exists on upgraded databases.
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS workstreams (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id    INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
        name          TEXT NOT NULL,
        status        TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','closed')),
        priority      TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('critical','high','normal','low')),
        deadline      TEXT,
        health_score  INTEGER NOT NULL DEFAULT 5 CHECK(health_score BETWEEN 1 AND 10),
        metadata_json TEXT,
        created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS push_events (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        rule_slug   TEXT NOT NULL,
        entity_id   TEXT,
        pushed_at   TEXT NOT NULL,
        channel     TEXT NOT NULL DEFAULT 'telegram',
        suppressed  INTEGER NOT NULL DEFAULT 0
      )
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_push_events_rule
      ON push_events(rule_slug, entity_id)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_contacts_email
      ON contacts(email)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_contacts_account_id
      ON contacts(account_id)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_workstreams_account_id
      ON workstreams(account_id)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_workstreams_status
      ON workstreams(status)
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS graph_tokens (
        id TEXT PRIMARY KEY DEFAULT 'singleton',
        access_token TEXT NOT NULL,
        refresh_token TEXT,
        expires_at INTEGER NOT NULL
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS graph_calendar_cache (
        id TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS graph_mail_cache (
        id TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS telegram_sessions (
        chat_id INTEGER PRIMARY KEY,
        session_id TEXT NOT NULL,
        turns_json TEXT NOT NULL,
        started_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS stakeholder_decisions (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        contact_id  INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
        account_id  INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
        decision    TEXT NOT NULL,
        context     TEXT,
        rationale   TEXT,
        outcome     TEXT,
        status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','superseded','reversed')),
        proposal_id INTEGER,
        created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS commitments (
        id                        INTEGER PRIMARY KEY AUTOINCREMENT,
        contact_id                INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
        account_id                INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
        commitment                TEXT NOT NULL,
        deadline                  DATETIME,
        status                    TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','fulfilled','overdue','cancelled')),
        evidence                  TEXT,
        created_from_proposal_id  INTEGER,
        fulfilled_by_proposal_id  INTEGER,
        created_at                DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at                DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS contact_interactions (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        contact_id       INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
        interaction_type TEXT NOT NULL CHECK(interaction_type IN (
          'meeting_1on1', 'meeting_group', 'email_sent', 'email_received',
          'commitment_made', 'commitment_fulfilled', 'decision_recorded',
          'mention', 'meeting_prep'
        )),
        source           TEXT NOT NULL CHECK(source IN ('graph_calendar', 'graph_mail', 'manual', 'workflow', 'recall')),
        direction        TEXT CHECK(direction IN ('inbound', 'outbound', 'bilateral')),
        depth_weight     REAL NOT NULL DEFAULT 1.0,
        metadata_json    TEXT,
        occurred_at      DATETIME NOT NULL,
        recorded_at      DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS relationship_health_history (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        contact_id    INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
        health_score  REAL NOT NULL CHECK(health_score BETWEEN 0 AND 100),
        signals_json  TEXT NOT NULL,
        snapshot_date DATE NOT NULL,
        UNIQUE(contact_id, snapshot_date)
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS health_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type TEXT NOT NULL CHECK(entity_type IN ('workstream', 'work_pulse')),
        entity_id TEXT NOT NULL,
        score REAL NOT NULL CHECK(score BETWEEN 0 AND 100),
        signals_json TEXT NOT NULL,
        snapshot_date DATE NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(entity_type, entity_id, snapshot_date)
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS feedback_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        item_id TEXT,
        action TEXT NOT NULL CHECK(action IN ('approved','rejected','edited','expanded','dismissed','ignored')),
        context_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_stakeholder_decisions_contact
      ON stakeholder_decisions (contact_id, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_stakeholder_decisions_account
      ON stakeholder_decisions (account_id, created_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_commitments_contact
      ON commitments (contact_id, status, deadline)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_commitments_account
      ON commitments (account_id, status, deadline)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_commitments_status
      ON commitments (status, deadline)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_commitments_proposal
      ON commitments (created_from_proposal_id)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_contact_interactions_contact_date
      ON contact_interactions(contact_id, occurred_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_contact_interactions_type
      ON contact_interactions(interaction_type, occurred_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_contact_interactions_occurred
      ON contact_interactions(occurred_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_health_history_contact_date
      ON relationship_health_history(contact_id, snapshot_date DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_health_history_date
      ON relationship_health_history(snapshot_date DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_health_snapshots_lookup
      ON health_snapshots (entity_type, entity_id, snapshot_date DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_feedback_log_category
      ON feedback_log (category, created_at DESC)
    `);
  }
  return db;
}

export function getState(key: string): string | undefined {
  const db = getDb();
  const row = db.prepare(`SELECT value FROM max_state WHERE key = ?`).get(key) as { value: string } | undefined;
  return row?.value;
}

export function setState(key: string, value: string): void {
  const db = getDb();
  db.prepare(`INSERT OR REPLACE INTO max_state (key, value) VALUES (?, ?)`).run(key, value);
}

export function deleteState(key: string): void {
  const db = getDb();
  db.prepare(`DELETE FROM max_state WHERE key = ?`).run(key);
}

export function logConversation(role: "user" | "assistant" | "system", content: string, source: string): void {
  const db = getDb();
  db.prepare(`INSERT INTO conversation_log (role, content, source) VALUES (?, ?, ?)`).run(role, content, source);
  logInsertCount++;
  if (logInsertCount % 50 === 0) {
    db.prepare(`DELETE FROM conversation_log WHERE id NOT IN (SELECT id FROM conversation_log ORDER BY id DESC LIMIT 200)`).run();
  }
}

export function getRecentConversation(limit = 20): string {
  const db = getDb();
  const rows = db.prepare(
    `SELECT role, content, source, ts FROM conversation_log ORDER BY id DESC LIMIT ?`
  ).all(limit) as { role: string; content: string; source: string; ts: string }[];

  if (rows.length === 0) return "";

  rows.reverse();

  return rows.map((r) => {
    const tag = r.role === "user"
      ? `[${r.source}] User`
      : r.role === "system"
        ? `[${r.source}] System`
        : "Max";
    const content = r.content.length > 500 ? r.content.slice(0, 500) + "…" : r.content;
    return `${tag}: ${content}`;
  }).join("\n\n");
}

export function addMemory(
  category: "preference" | "fact" | "project" | "person" | "routine",
  content: string,
  source: "user" | "auto" = "user"
): number {
  const db = getDb();
  const result = db.prepare(
    `INSERT INTO memories (category, content, source) VALUES (?, ?, ?)`
  ).run(category, content, source);
  return result.lastInsertRowid as number;
}

export function searchMemories(
  keyword?: string,
  category?: string,
  limit = 20,
  context?: string,
): { id: number; category: string; content: string; source: string; created_at: string }[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (keyword) {
    conditions.push(`content LIKE ?`);
    params.push(`%${keyword}%`);
  }
  if (category) {
    conditions.push(`category = ?`);
    params.push(category);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  params.push(limit);

  const rows = db.prepare(
    `SELECT id, category, content, source, created_at FROM memories ${where} ORDER BY last_accessed DESC LIMIT ?`
  ).all(...params) as { id: number; category: string; content: string; source: string; created_at: string }[];

  if (rows.length > 0) {
    const placeholders = rows.map(() => "?").join(",");
    db.prepare(`
      UPDATE memories
      SET last_accessed = CURRENT_TIMESTAMP,
          recall_count = recall_count + 1
      WHERE id IN (${placeholders})
    `).run(...rows.map((r) => r.id));
    const recallContext = context ?? [
      "search",
      keyword ? `keyword=${keyword}` : undefined,
      category ? `category=${category}` : undefined,
    ].filter((value): value is string => Boolean(value)).join(":");
    for (const row of rows) {
      recordRecall("memory", String(row.id), recallContext);
    }
  }

  return rows;
}

export function removeMemory(id: number): boolean {
  const db = getDb();
  const result = db.prepare(`DELETE FROM memories WHERE id = ?`).run(id);
  return result.changes > 0;
}

export function getMemorySummary(): string {
  const db = getDb();
  const rows = db.prepare(
    `SELECT id, category, content FROM memories ORDER BY category, last_accessed DESC`
  ).all() as { id: number; category: string; content: string }[];

  if (rows.length === 0) return "";

  const grouped: Record<string, { id: number; content: string }[]> = {};
  for (const r of rows) {
    if (!grouped[r.category]) grouped[r.category] = [];
    grouped[r.category].push({ id: r.id, content: r.content });
  }

  const sections = Object.entries(grouped).map(([cat, items]) => {
    const lines = items.map((i) => `  - [#${i.id}] ${i.content}`).join("\n");
    return `**${cat}**:\n${lines}`;
  });

  return sections.join("\n");
}

export function listPermissionRules(): PermissionRuleRecord[] {
  const db = getDb();
  return db.prepare(
    `SELECT kind, mode, note, updated_at FROM permission_rules ORDER BY kind`
  ).all() as PermissionRuleRecord[];
}

export function upsertPermissionRule(kind: PermissionKind, mode: PermissionRuleMode, note?: string): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO permission_rules (kind, mode, note, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(kind) DO UPDATE SET
      mode = excluded.mode,
      note = excluded.note,
      updated_at = CURRENT_TIMESTAMP
  `).run(kind, mode, note ?? null);
}

export function deletePermissionRule(kind: PermissionKind): void {
  const db = getDb();
  db.prepare(`DELETE FROM permission_rules WHERE kind = ?`).run(kind);
}

export function logPermissionEvent(event: {
  kind: PermissionKind;
  sessionId: string;
  mode: PermissionRuleMode;
  decision: string;
  summary: string;
  requestJson: string;
}): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO permission_events (kind, session_id, mode, decision, summary, request_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    event.kind,
    event.sessionId,
    event.mode,
    event.decision,
    event.summary,
    event.requestJson,
  );
  permissionEventInsertCount++;
  if (permissionEventInsertCount % 50 === 0) {
    db.prepare(`DELETE FROM permission_events WHERE id NOT IN (SELECT id FROM permission_events ORDER BY id DESC LIMIT 5000)`).run();
  }
}

export function listPermissionEvents(limit = 20): PermissionEventRecord[] {
  const db = getDb();
  return db.prepare(`
    SELECT id, kind, session_id, mode, decision, summary, request_json, created_at
    FROM permission_events
    ORDER BY id DESC
    LIMIT ?
  `).all(limit) as PermissionEventRecord[];
}

export function seedScheduledWorkflows(seeds: ScheduledWorkflowSeed[]): void {
  const db = getDb();
  const statement = db.prepare(`
    INSERT INTO scheduled_workflows (
      slug,
      description,
      prompt,
      schedule_kind,
      hour,
      minute,
      interval_minutes,
      active_start_hour,
      active_end_hour,
      enabled
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      description = excluded.description,
      prompt = excluded.prompt,
      schedule_kind = excluded.schedule_kind,
      hour = excluded.hour,
      minute = excluded.minute,
      interval_minutes = excluded.interval_minutes,
      active_start_hour = excluded.active_start_hour,
      active_end_hour = excluded.active_end_hour,
      updated_at = CURRENT_TIMESTAMP
  `);

  for (const seed of seeds) {
    statement.run(
      seed.slug,
      seed.description,
      seed.prompt,
      seed.scheduleKind,
      seed.hour ?? null,
      seed.minute ?? null,
      seed.intervalMinutes ?? null,
      seed.activeStartHour ?? null,
      seed.activeEndHour ?? null,
      seed.enabled ? 1 : 0,
    );
  }
}

export function listScheduledWorkflows(): ScheduledWorkflowRecord[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      slug,
      description,
      prompt,
      schedule_kind,
      hour,
      minute,
      interval_minutes,
      active_start_hour,
      active_end_hour,
      enabled,
      last_run_at,
      next_run_at,
      updated_at
    FROM scheduled_workflows
    ORDER BY slug
  `).all() as Array<{
    slug: string;
    description: string;
    prompt: string;
      schedule_kind: WorkflowScheduleKind;
      hour: number | null;
      minute: number | null;
      interval_minutes: number | null;
      active_start_hour: number | null;
      active_end_hour: number | null;
      enabled: number;
      last_run_at: string | null;
      next_run_at: string | null;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    slug: row.slug,
    description: row.description,
    prompt: row.prompt,
    scheduleKind: row.schedule_kind,
    hour: row.hour,
    minute: row.minute,
    intervalMinutes: row.interval_minutes,
    activeStartHour: row.active_start_hour,
    activeEndHour: row.active_end_hour,
    enabled: row.enabled === 1,
    lastRunAt: row.last_run_at,
    nextRunAt: row.next_run_at,
    updatedAt: row.updated_at,
  }));
}

export function renameScheduledWorkflowSlug(oldSlug: string, newSlug: string): boolean {
  const db = getDb();
  const normalizedOldSlug = oldSlug.trim();
  const normalizedNewSlug = newSlug.trim();
  if (normalizedOldSlug.length === 0 || normalizedNewSlug.length === 0 || normalizedOldSlug === normalizedNewSlug) {
    return false;
  }

  const existingNew = db.prepare(`SELECT slug FROM scheduled_workflows WHERE slug = ?`).get(normalizedNewSlug) as { slug: string } | undefined;
  if (existingNew) {
    return false;
  }

  const result = db.prepare(`
    UPDATE scheduled_workflows
    SET slug = ?, updated_at = CURRENT_TIMESTAMP
    WHERE slug = ?
  `).run(normalizedNewSlug, normalizedOldSlug);
  return result.changes > 0;
}

export function setScheduledWorkflowEnabled(slug: string, enabled: boolean): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE scheduled_workflows
    SET enabled = ?, updated_at = CURRENT_TIMESTAMP
    WHERE slug = ?
  `).run(enabled ? 1 : 0, slug);
  return result.changes > 0;
}

export function setScheduledWorkflowNextRun(slug: string, nextRunAt: string): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE scheduled_workflows
    SET next_run_at = ?, updated_at = CURRENT_TIMESTAMP
    WHERE slug = ?
  `).run(nextRunAt, slug);
  return result.changes > 0;
}

export function markScheduledWorkflowRun(slug: string, lastRunAt: string, nextRunAt: string): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE scheduled_workflows
    SET last_run_at = ?, next_run_at = ?, updated_at = CURRENT_TIMESTAMP
    WHERE slug = ?
  `).run(lastRunAt, nextRunAt, slug);
  return result.changes > 0;
}

type WorkflowRunRow = {
  id: number;
  workflow_slug: string;
  trigger_kind: WorkflowRunTriggerKind;
  status: WorkflowRunStatus;
  scheduled_for: string | null;
  started_at: string | null;
  completed_at: string | null;
  result_summary: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
};

type WorkflowHealthScorecardRow = {
  workflow_slug: string;
  successful_runs: number;
  failed_runs: number;
  total_runs: number;
  last_run_at: string | null;
};

type ExecutionTraceRow = {
  id: number;
  owner_kind: ExecutionTraceOwnerKind;
  workflow_run_id: number | null;
  proposal_id: number | null;
  event_kind: string;
  message: string;
  detail_json: string | null;
  created_at: string;
};

function normalizeExecutionTraceMessage(message: string): string {
  return message
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 2_000);
}

function mapExecutionTraceRecord(row: ExecutionTraceRow): ExecutionTraceRecord {
  return {
    id: row.id,
    ownerKind: row.owner_kind,
    workflowRunId: row.workflow_run_id,
    proposalId: row.proposal_id,
    eventKind: row.event_kind,
    message: row.message,
    detailJson: row.detail_json,
    createdAt: row.created_at,
  };
}

function mapWorkflowRunRecord(row: WorkflowRunRow): WorkflowRunRecord {
  return {
    id: row.id,
    workflowSlug: row.workflow_slug,
    triggerKind: row.trigger_kind,
    status: row.status,
    scheduledFor: row.scheduled_for,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    resultSummary: row.result_summary,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function classifyWorkflowHealth(successRate: number): {
  status: WorkflowHealthStatus;
  icon: WorkflowHealthScorecardEntry["icon"];
} {
  if (successRate > 0.8) {
    return { status: "healthy", icon: "✅" };
  }
  if (successRate >= 0.5) {
    return { status: "degraded", icon: "⚠️" };
  }
  return { status: "failing", icon: "❌" };
}

export function appendExecutionTrace(args: {
  workflowRunId?: number;
  proposalId?: number;
  eventKind: string;
  message: string;
  detailJson?: string | null;
  createdAt?: string;
}): number {
  const eventKind = args.eventKind.trim();
  const message = normalizeExecutionTraceMessage(args.message);
  if (eventKind.length === 0 || message.length === 0) {
    return 0;
  }

  const hasWorkflowRunId = Number.isInteger(args.workflowRunId) && (args.workflowRunId ?? 0) > 0;
  const hasProposalId = Number.isInteger(args.proposalId) && (args.proposalId ?? 0) > 0;
  if (hasWorkflowRunId === hasProposalId) {
    return 0;
  }

  const db = getDb();
  const result = db.prepare(`
    INSERT INTO execution_traces (
      owner_kind,
      workflow_run_id,
      proposal_id,
      event_kind,
      message,
      detail_json,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
  `).run(
    hasWorkflowRunId ? "workflow-run" : "proposal",
    hasWorkflowRunId ? args.workflowRunId ?? null : null,
    hasProposalId ? args.proposalId ?? null : null,
    eventKind,
    message,
    args.detailJson ?? null,
    args.createdAt ?? null,
  );
  return result.lastInsertRowid as number;
}

export function listExecutionTraces(args: {
  workflowRunId?: number | null;
  proposalId?: number | null;
  limit?: number | null;
}): ExecutionTraceRecord[] {
  const hasWorkflowRunId = Number.isInteger(args.workflowRunId) && (args.workflowRunId ?? 0) > 0;
  const hasProposalId = Number.isInteger(args.proposalId) && (args.proposalId ?? 0) > 0;
  if (hasWorkflowRunId === hasProposalId) {
    return [];
  }

  const limit = Math.min(Math.max(args.limit ?? 12, 1), 100);
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      id,
      owner_kind,
      workflow_run_id,
      proposal_id,
      event_kind,
      message,
      detail_json,
      created_at
    FROM execution_traces
    WHERE ${hasWorkflowRunId ? "workflow_run_id = ?" : "proposal_id = ?"}
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(
    hasWorkflowRunId ? args.workflowRunId ?? null : args.proposalId ?? null,
    limit,
  ) as ExecutionTraceRow[];

  return rows.reverse().map(mapExecutionTraceRecord);
}

export function createWorkflowRun(run: {
  workflowSlug: string;
  triggerKind: WorkflowRunTriggerKind;
  scheduledFor?: string;
}): number {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO workflow_runs (
      workflow_slug,
      trigger_kind,
      scheduled_for
    ) VALUES (?, ?, ?)
  `).run(run.workflowSlug, run.triggerKind, run.scheduledFor ?? null);
  const runId = result.lastInsertRowid as number;
  const scheduleMessage = run.scheduledFor
    ? `Workflow run queued for ${run.workflowSlug} (${run.triggerKind}) and scheduled for ${run.scheduledFor}.`
    : `Workflow run queued for ${run.workflowSlug} (${run.triggerKind}).`;
  appendExecutionTrace({
    workflowRunId: runId,
    eventKind: "queued",
    message: scheduleMessage,
  });
  publishDashboardEvent("workflow_update", {
    runId,
    status: "pending",
  });
  return runId;
}

export function startWorkflowRun(
  id: number,
  args?: {
    startedAt?: string;
    resultSummary?: string;
  },
): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE workflow_runs
    SET
      status = 'running',
      started_at = CASE
        WHEN started_at IS NULL THEN COALESCE(?, CURRENT_TIMESTAMP)
        ELSE started_at
      END,
      result_summary = COALESCE(?, result_summary),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'pending'
  `).run(args?.startedAt ?? null, args?.resultSummary ?? null, id);
  if (result.changes > 0) {
    appendExecutionTrace({
      workflowRunId: id,
      eventKind: "started",
      message: args?.startedAt
        ? `Workflow execution started at ${args.startedAt}.`
        : "Workflow execution started.",
    });
    publishDashboardEvent("workflow_update", {
      runId: id,
      status: "running",
    });
    return true;
  }
  return false;
}

export function updateWorkflowRun(
  id: number,
  update: {
    scheduledFor?: string | null;
    resultSummary?: string | null;
    errorMessage?: string | null;
  },
): boolean {
  const assignments: string[] = [];
  const params: Array<number | string | null> = [];

  if ("scheduledFor" in update) {
    assignments.push(`scheduled_for = ?`);
    params.push(update.scheduledFor ?? null);
  }
  if ("resultSummary" in update) {
    assignments.push(`result_summary = ?`);
    params.push(update.resultSummary ?? null);
  }
  if ("errorMessage" in update) {
    assignments.push(`error_message = ?`);
    params.push(update.errorMessage ?? null);
  }
  if (assignments.length === 0) {
    return false;
  }

  assignments.push(`updated_at = CURRENT_TIMESTAMP`);
  const db = getDb();
  const result = db.prepare(`
    UPDATE workflow_runs
    SET ${assignments.join(", ")}
    WHERE id = ?
  `).run(...params, id);
  return result.changes > 0;
}

export function completeWorkflowRun(
  id: number,
  args?: {
    completedAt?: string;
    resultSummary?: string;
  },
): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE workflow_runs
    SET
      status = 'completed',
      started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
      completed_at = COALESCE(?, CURRENT_TIMESTAMP),
      result_summary = COALESCE(?, result_summary),
      error_message = NULL,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status IN ('pending', 'running')
  `).run(args?.completedAt ?? null, args?.resultSummary ?? null, id);
  if (result.changes > 0) {
    appendExecutionTrace({
      workflowRunId: id,
      eventKind: "completed",
      message: normalizeExecutionTraceMessage(args?.resultSummary ?? "Workflow completed successfully."),
    });
    publishDashboardEvent("workflow_update", {
      runId: id,
      status: "completed",
    });
    return true;
  }
  return false;
}

export function failWorkflowRun(
  id: number,
  args?: {
    completedAt?: string;
    resultSummary?: string;
    errorMessage?: string;
  },
): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE workflow_runs
    SET
      status = 'failed',
      started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
      completed_at = COALESCE(?, CURRENT_TIMESTAMP),
      result_summary = COALESCE(?, result_summary),
      error_message = COALESCE(?, error_message),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status IN ('pending', 'running')
  `).run(
    args?.completedAt ?? null,
    args?.resultSummary ?? null,
    args?.errorMessage ?? null,
    id,
  );
  if (result.changes > 0) {
    appendExecutionTrace({
      workflowRunId: id,
      eventKind: "failed",
      message: normalizeExecutionTraceMessage(args?.errorMessage ?? args?.resultSummary ?? "Workflow failed."),
    });
    publishDashboardEvent("workflow_update", {
      runId: id,
      status: "failed",
    });
    return true;
  }
  return false;
}

export function getWorkflowRun(id: number): WorkflowRunRecord | undefined {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      id,
      workflow_slug,
      trigger_kind,
      status,
      scheduled_for,
      started_at,
      completed_at,
      result_summary,
      error_message,
      created_at,
      updated_at
    FROM workflow_runs
    WHERE id = ?
  `).get(id) as WorkflowRunRow | undefined;

  return row ? mapWorkflowRunRecord(row) : undefined;
}

export function listWorkflowRuns(args?: {
  workflowSlug?: string | null;
  triggerKind?: WorkflowRunTriggerKind | null;
  status?: WorkflowRunStatus | null;
  limit?: number | null;
}): WorkflowRunRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: Array<number | string> = [];

  if (args?.workflowSlug) {
    conditions.push(`workflow_slug = ?`);
    params.push(args.workflowSlug);
  }
  if (args?.triggerKind) {
    conditions.push(`trigger_kind = ?`);
    params.push(args.triggerKind);
  }
  if (args?.status) {
    conditions.push(`status = ?`);
    params.push(args.status);
  }

  const limit = Math.min(Math.max(args?.limit ?? 20, 1), 100);
  params.push(limit);
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const rows = db.prepare(`
    SELECT
      id,
      workflow_slug,
      trigger_kind,
      status,
      scheduled_for,
      started_at,
      completed_at,
      result_summary,
      error_message,
      created_at,
      updated_at
    FROM workflow_runs
    ${whereClause}
    ORDER BY COALESCE(started_at, scheduled_for, created_at) DESC, id DESC
    LIMIT ?
  `).all(...params) as WorkflowRunRow[];

  return rows.map(mapWorkflowRunRecord);
}

export function getWorkflowHealthScorecard(): WorkflowHealthScorecardEntry[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      workflow_slug,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS successful_runs,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_runs,
      COUNT(*) AS total_runs,
      MAX(COALESCE(completed_at, started_at, scheduled_for, created_at)) AS last_run_at
    FROM workflow_runs
    WHERE status IN ('completed', 'failed')
      AND datetime(COALESCE(completed_at, started_at, scheduled_for, created_at)) >= datetime('now', '-24 hours')
    GROUP BY workflow_slug
    ORDER BY total_runs DESC, workflow_slug COLLATE NOCASE ASC
  `).all() as WorkflowHealthScorecardRow[];

  return rows.map((row) => {
    const successRate = row.total_runs > 0 ? row.successful_runs / row.total_runs : 0;
    const health = classifyWorkflowHealth(successRate);
    return {
      workflowSlug: row.workflow_slug,
      totalRuns: row.total_runs,
      successfulRuns: row.successful_runs,
      failedRuns: row.failed_runs,
      successRate,
      status: health.status,
      icon: health.icon,
      lastRunAt: row.last_run_at,
    };
  });
}

const NON_MEANINGFUL_DAILY_SUMMARY_WORKFLOWS = new Set([
  "context-refresh",
  "daily-summary",
  "graph-refresh",
  "vault-health-check",
]);

export function getDailySummarySnapshot(): DailySummarySnapshot {
  const db = getDb();
  const workflowRuns = db.prepare(`
    SELECT
      workflow_slug,
      COUNT(*) AS total_runs,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS successful_runs,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_runs
    FROM workflow_runs
    WHERE date(COALESCE(completed_at, started_at, scheduled_for, created_at), 'localtime') = date('now', 'localtime')
    GROUP BY workflow_slug
    ORDER BY total_runs DESC, workflow_slug COLLATE NOCASE ASC
  `).all() as Array<{
    workflow_slug: string;
    total_runs: number;
    successful_runs: number;
    failed_runs: number;
  }>;

  const mappedWorkflowRuns = workflowRuns.map((row) => ({
    workflowSlug: row.workflow_slug,
    totalRuns: row.total_runs,
    successfulRuns: row.successful_runs,
    failedRuns: row.failed_runs,
  }));
  const meaningfulWorkflowRuns = mappedWorkflowRuns.filter(
    (row) => !NON_MEANINGFUL_DAILY_SUMMARY_WORKFLOWS.has(row.workflowSlug),
  );

  const proposalStats = db.prepare(`
    SELECT
      SUM(CASE WHEN date(created_at, 'localtime') = date('now', 'localtime') THEN 1 ELSE 0 END) AS staged,
      SUM(CASE WHEN status = 'applied' AND completed_at IS NOT NULL AND date(completed_at, 'localtime') = date('now', 'localtime') THEN 1 ELSE 0 END) AS applied,
      SUM(CASE WHEN status = 'rejected' AND decided_at IS NOT NULL AND date(decided_at, 'localtime') = date('now', 'localtime') THEN 1 ELSE 0 END) AS rejected
    FROM automation_proposals
  `).get() as {
    staged: number | null;
    applied: number | null;
    rejected: number | null;
  };

  const hasObsidianWriteLog = Boolean(
    db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'obsidian_write_log'`).get(),
  );
  const meetingNotesRow = hasObsidianWriteLog
    ? db.prepare(`
        SELECT COUNT(*) AS count
        FROM obsidian_write_log
        WHERE note_type = 'meeting-note'
          AND date(written_at, 'localtime') = date('now', 'localtime')
      `).get() as { count: number }
    : { count: 0 };

  const commitmentsRow = db.prepare(`
    SELECT
      SUM(CASE WHEN date(created_at, 'localtime') = date('now', 'localtime') THEN 1 ELSE 0 END) AS tracked,
      SUM(CASE WHEN status = 'fulfilled' AND date(updated_at, 'localtime') = date('now', 'localtime') THEN 1 ELSE 0 END) AS fulfilled
    FROM commitments
  `).get() as {
    tracked: number | null;
    fulfilled: number | null;
  };

  const recoveryRows = db.prepare(`
    SELECT owner_kind, created_at, message
    FROM execution_traces
    WHERE event_kind IN ('recovered', 'execution_recovered')
      AND date(created_at, 'localtime') = date('now', 'localtime')
    ORDER BY datetime(created_at) DESC, id DESC
  `).all() as Array<{
    owner_kind: ExecutionTraceOwnerKind;
    created_at: string;
    message: string;
  }>;

  const recoveryMap = new Map<ExecutionTraceOwnerKind, DailySummaryRecoverySnapshot>();
  for (const row of recoveryRows) {
    const existing = recoveryMap.get(row.owner_kind);
    if (existing) {
      existing.count += 1;
      continue;
    }
    recoveryMap.set(row.owner_kind, {
      ownerKind: row.owner_kind,
      count: 1,
      latestAt: row.created_at,
      latestMessage: row.message,
    });
  }

  const proposals = {
    staged: proposalStats.staged ?? 0,
    applied: proposalStats.applied ?? 0,
    rejected: proposalStats.rejected ?? 0,
  };
  const commitments = {
    tracked: commitmentsRow.tracked ?? 0,
    fulfilled: commitmentsRow.fulfilled ?? 0,
  };
  const meetingNotesCreated = meetingNotesRow.count ?? 0;
  const recoveredFailures = Array.from(recoveryMap.values());
  const meaningfulActivity =
    meaningfulWorkflowRuns.length > 0
    || proposals.staged > 0
    || proposals.applied > 0
    || proposals.rejected > 0
    || meetingNotesCreated > 0
    || commitments.tracked > 0
    || commitments.fulfilled > 0
    || recoveredFailures.length > 0;

  return {
    workflowRuns: mappedWorkflowRuns,
    meaningfulWorkflowRuns,
    proposals,
    meetingNotesCreated,
    commitments,
    recoveredFailures,
    meaningfulActivity,
  };
}

export function createAutomationProposal(proposal: {
  kind: AutomationProposalKind;
  action: string;
  title: string;
  summary: string;
  details?: string;
  payloadJson?: string;
  sourceWorkflow?: string;
  workflowRunId?: number;
  primaryEntityId?: string | null;
  linkedEntityIdsJson?: string | null;
  dedupKey?: string | null;
}): number {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO automation_proposals (
      kind,
      action,
      title,
      summary,
      details,
      payload_json,
      source_workflow,
      workflow_run_id,
      primary_entity_id,
      linked_entity_ids_json,
      dedup_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    proposal.kind,
    proposal.action,
    proposal.title,
    proposal.summary,
    proposal.details ?? null,
    proposal.payloadJson ?? null,
    proposal.sourceWorkflow ?? null,
    proposal.workflowRunId ?? null,
    proposal.primaryEntityId ?? null,
    proposal.linkedEntityIdsJson ?? null,
    proposal.dedupKey ?? null,
  );
  const proposalId = result.lastInsertRowid as number;
  appendExecutionTrace({
    proposalId,
    eventKind: "staged",
    message: proposal.sourceWorkflow
      ? `Proposal staged from ${proposal.sourceWorkflow}: ${proposal.title}.`
      : `Proposal staged: ${proposal.title}.`,
  });
  publishDashboardEvent("proposal_update", {
    proposalId,
    status: "pending",
  });
  return proposalId;
}

function mapAutomationProposalRecord(row: {
  id: number;
  kind: AutomationProposalKind;
  action: string;
  title: string;
  summary: string;
  details?: string | null;
  payload_json?: string | null;
  status: AutomationProposalStatus;
  source_workflow: string | null;
  workflow_run_id: number | null;
  primary_entity_id?: string | null;
  linked_entity_ids_json?: string | null;
  dedup_key?: string | null;
  decision_note?: string | null;
  result_note?: string | null;
  created_at: string;
  updated_at: string;
  decided_at?: string | null;
  applied_at?: string | null;
  completed_at?: string | null;
  execution_started_at: string | null;
}): AutomationProposalRecord {
  return {
    id: row.id,
    kind: row.kind,
    action: row.action,
    title: row.title,
    summary: row.summary,
    details: row.details ?? null,
    payloadJson: row.payload_json ?? null,
    status: row.status,
    sourceWorkflow: row.source_workflow,
    workflowRunId: row.workflow_run_id,
    primaryEntityId: row.primary_entity_id ?? null,
    linkedEntityIdsJson: row.linked_entity_ids_json ?? null,
    dedupKey: row.dedup_key ?? null,
    decisionNote: row.decision_note ?? null,
    resultNote: row.result_note ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    decidedAt: row.decided_at ?? null,
    completedAt: row.completed_at ?? row.applied_at ?? null,
    executionStartedAt: row.execution_started_at,
  };
}

export function getEntityCatalogRecord(canonicalId: string): EntityCatalogRecord | undefined {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      canonical_id,
      entity_type,
      source_system,
      source_key,
      title,
      summary,
      fingerprint,
      metadata_json,
      created_at,
      updated_at
    FROM entity_catalog
    WHERE canonical_id = ?
  `).get(canonicalId) as {
    canonical_id: string;
    entity_type: EntityCatalogType;
    source_system: string;
    source_key: string;
    title: string | null;
    summary: string | null;
    fingerprint: string | null;
    metadata_json: string | null;
    created_at: string;
    updated_at: string;
  } | undefined;

  if (!row) return undefined;

  return {
    canonicalId: row.canonical_id,
    entityType: row.entity_type,
    sourceSystem: row.source_system,
    sourceKey: row.source_key,
    title: row.title,
    summary: row.summary,
    fingerprint: row.fingerprint,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getEntityCatalogRecordBySource(args: {
  entityType: EntityCatalogType;
  sourceSystem: string;
  sourceKey: string;
}): EntityCatalogRecord | undefined {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      canonical_id,
      entity_type,
      source_system,
      source_key,
      title,
      summary,
      fingerprint,
      metadata_json,
      created_at,
      updated_at
    FROM entity_catalog
    WHERE entity_type = ? AND source_system = ? AND source_key = ?
  `).get(args.entityType, args.sourceSystem, args.sourceKey) as {
    canonical_id: string;
    entity_type: EntityCatalogType;
    source_system: string;
    source_key: string;
    title: string | null;
    summary: string | null;
    fingerprint: string | null;
    metadata_json: string | null;
    created_at: string;
    updated_at: string;
  } | undefined;

  if (!row) return undefined;

  return {
    canonicalId: row.canonical_id,
    entityType: row.entity_type,
    sourceSystem: row.source_system,
    sourceKey: row.source_key,
    title: row.title,
    summary: row.summary,
    fingerprint: row.fingerprint,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listEntityCatalogRecords(args: {
  entityType?: EntityCatalogType | null;
  sourceSystem?: string | null;
  limit?: number | null;
} = {}): EntityCatalogRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (args.entityType && ENTITY_CATALOG_TYPES.includes(args.entityType)) {
    conditions.push("entity_type = ?");
    params.push(args.entityType);
  }
  const sourceSystem = args.sourceSystem?.trim();
  if (sourceSystem) {
    conditions.push("source_system = ?");
    params.push(sourceSystem);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(args.limit ?? 200, 1), 1000);
  const rows = db.prepare(`
    SELECT
      canonical_id,
      entity_type,
      source_system,
      source_key,
      title,
      summary,
      fingerprint,
      metadata_json,
      created_at,
      updated_at
    FROM entity_catalog
    ${whereClause}
    ORDER BY updated_at DESC, created_at DESC
    LIMIT ?
  `).all(...params, limit) as Array<{
    canonical_id: string;
    entity_type: EntityCatalogType;
    source_system: string;
    source_key: string;
    title: string | null;
    summary: string | null;
    fingerprint: string | null;
    metadata_json: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    canonicalId: row.canonical_id,
    entityType: row.entity_type,
    sourceSystem: row.source_system,
    sourceKey: row.source_key,
    title: row.title,
    summary: row.summary,
    fingerprint: row.fingerprint,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export function upsertEntityCatalogRecord(entity: {
  canonicalId: string;
  entityType: EntityCatalogType;
  sourceSystem: string;
  sourceKey: string;
  title?: string;
  summary?: string;
  fingerprint?: string;
  metadataJson?: string | null;
}): EntityCatalogRecord {
  const db = getDb();
  db.prepare(`
    INSERT INTO entity_catalog (
      canonical_id,
      entity_type,
      source_system,
      source_key,
      title,
      summary,
      fingerprint,
      metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(entity_type, source_system, source_key) DO UPDATE SET
      title = COALESCE(excluded.title, entity_catalog.title),
      summary = COALESCE(excluded.summary, entity_catalog.summary),
      fingerprint = COALESCE(excluded.fingerprint, entity_catalog.fingerprint),
      metadata_json = COALESCE(excluded.metadata_json, entity_catalog.metadata_json),
      updated_at = CURRENT_TIMESTAMP
  `).run(
    entity.canonicalId,
    entity.entityType,
    entity.sourceSystem,
    entity.sourceKey,
    entity.title ?? null,
    entity.summary ?? null,
    entity.fingerprint ?? null,
    entity.metadataJson ?? null,
  );
  return getEntityCatalogRecordBySource({
    entityType: entity.entityType,
    sourceSystem: entity.sourceSystem,
    sourceKey: entity.sourceKey,
  })!;
}

export function linkAutomationProposalEntity(args: {
  proposalId: number;
  canonicalEntityId: string;
  entityRole?: string;
}): void {
  const db = getDb();
  const entityRole = args.entityRole?.trim() || "related";
  db.prepare(`
    INSERT INTO automation_proposal_entities (
      proposal_id,
      canonical_entity_id,
      entity_role
    ) VALUES (?, ?, ?)
    ON CONFLICT(proposal_id, canonical_entity_id, entity_role) DO NOTHING
  `).run(args.proposalId, args.canonicalEntityId, entityRole);
}

export function listAutomationProposalEntities(proposalId: number): AutomationProposalEntityRecord[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      ape.proposal_id,
      ape.entity_role,
      ape.created_at AS linked_at,
      ec.canonical_id,
      ec.entity_type,
      ec.source_system,
      ec.source_key,
      ec.title,
      ec.summary,
      ec.fingerprint,
      ec.metadata_json,
      ec.created_at,
      ec.updated_at
    FROM automation_proposal_entities ape
    JOIN entity_catalog ec
      ON ec.canonical_id = ape.canonical_entity_id
    WHERE ape.proposal_id = ?
    ORDER BY
      CASE ape.entity_role
        WHEN 'source' THEN 0
        WHEN 'target' THEN 1
        ELSE 2
      END ASC,
      ape.created_at ASC,
      ec.created_at ASC
  `).all(proposalId) as Array<{
    proposal_id: number;
    entity_role: string;
    linked_at: string;
    canonical_id: string;
    entity_type: EntityCatalogType;
    source_system: string;
    source_key: string;
    title: string | null;
    summary: string | null;
    fingerprint: string | null;
    metadata_json: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    proposalId: row.proposal_id,
    entityRole: row.entity_role,
    linkedAt: row.linked_at,
    canonicalId: row.canonical_id,
    entityType: row.entity_type,
    sourceSystem: row.source_system,
    sourceKey: row.source_key,
    title: row.title,
    summary: row.summary,
    fingerprint: row.fingerprint,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

function mapWorkflowEntityEventRecord(row: {
  id: number;
  workflow_run_id: number;
  canonical_entity_id: string;
  event_kind: WorkflowEntityEventKind;
  payload_json: string | null;
  created_at: string;
}): WorkflowEntityEventRecord {
  return {
    id: row.id,
    workflowRunId: row.workflow_run_id,
    canonicalEntityId: row.canonical_entity_id,
    eventKind: row.event_kind,
    payloadJson: row.payload_json,
    createdAt: row.created_at,
  };
}

function normalizeWorkflowEntityEventWrites(
  events: WorkflowEntityEventWrite[],
): NormalizedWorkflowEntityEventWrite[] {
  return events.flatMap((event) => {
    if (typeof event.workflowRunId !== "number" || !Number.isInteger(event.workflowRunId) || event.workflowRunId <= 0) {
      return [];
    }

    const canonicalEntityId = event.canonicalEntityId?.trim();
    if (!canonicalEntityId) {
      return [];
    }

    return [{
      workflowRunId: event.workflowRunId,
      canonicalEntityId,
      eventKind: event.eventKind,
      payloadJson: event.payload ? JSON.stringify(event.payload) : null,
    }];
  });
}

function insertWorkflowEntityEventRows(
  db: Database.Database,
  events: NormalizedWorkflowEntityEventWrite[],
): number {
  if (events.length === 0) {
    return 0;
  }

  const insert = db.prepare(`
    INSERT INTO workflow_entity_events (
      workflow_run_id,
      canonical_entity_id,
      event_kind,
      payload_json
    ) VALUES (?, ?, ?, ?)
  `);

  for (const event of events) {
    insert.run(
      event.workflowRunId,
      event.canonicalEntityId,
      event.eventKind,
      event.payloadJson,
    );
  }

  return events.length;
}

export function recordWorkflowEntityEvents(events: WorkflowEntityEventWrite[]): number {
  const normalizedEvents = normalizeWorkflowEntityEventWrites(events);
  if (normalizedEvents.length === 0) {
    return 0;
  }

  const db = getDb();
  db.transaction(() => {
    insertWorkflowEntityEventRows(db, normalizedEvents);
  })();

  return normalizedEvents.length;
}

export function listWorkflowEntityEvents(args: {
  workflowRunId?: number | null;
  canonicalEntityId?: string | null;
  eventKinds?: WorkflowEntityEventKind[] | null;
  limit?: number | null;
} = {}): WorkflowEntityEventRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: Array<string | number> = [];
  const canonicalEntityId = args.canonicalEntityId?.trim();
  const eventKinds = args.eventKinds?.filter((kind) => WORKFLOW_ENTITY_EVENT_KINDS.includes(kind));

  if (typeof args.workflowRunId === "number" && Number.isInteger(args.workflowRunId) && args.workflowRunId > 0) {
    conditions.push("workflow_run_id = ?");
    params.push(args.workflowRunId);
  }
  if (canonicalEntityId) {
    conditions.push("canonical_entity_id = ?");
    params.push(canonicalEntityId);
  }
  if (eventKinds && eventKinds.length > 0) {
    conditions.push(`event_kind IN (${eventKinds.map(() => "?").join(", ")})`);
    params.push(...eventKinds);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(args.limit ?? 100, 1), 500);
  const rows = db.prepare(`
    SELECT
      id,
      workflow_run_id,
      canonical_entity_id,
      event_kind,
      payload_json,
      created_at
    FROM workflow_entity_events
    ${whereClause}
    ORDER BY id ASC
    LIMIT ?
  `).all(...params, limit) as Array<{
    id: number;
    workflow_run_id: number;
    canonical_entity_id: string;
    event_kind: WorkflowEntityEventKind;
    payload_json: string | null;
    created_at: string;
  }>;

  return rows.map(mapWorkflowEntityEventRecord);
}

function mapEntityRelationshipRecord(row: {
  id: number;
  relation_key: string;
  from_entity_id: string;
  relationship_type: EntityRelationshipType;
  to_entity_id: string;
  workflow_run_id: number | null;
  proposal_id: number | null;
  created_by: EntityRelationshipCreatedBy;
  metadata_json: string | null;
  created_at: string;
}): EntityRelationshipRecord {
  return {
    id: row.id,
    relationKey: row.relation_key,
    fromEntityId: row.from_entity_id,
    relationshipType: row.relationship_type,
    toEntityId: row.to_entity_id,
    workflowRunId: row.workflow_run_id,
    proposalId: row.proposal_id,
    createdBy: row.created_by,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
  };
}

function normalizeEntityRelationshipWrites(
  relationships: EntityRelationshipWrite[],
): NormalizedEntityRelationshipWrite[] {
  const seen = new Set<string>();
  return relationships.flatMap((relationship) => {
    const relationKey = relationship.relationKey.trim();
    const fromEntityId = relationship.fromEntityId.trim();
    const toEntityId = relationship.toEntityId.trim();
    if (
      relationKey.length === 0
      || fromEntityId.length === 0
      || toEntityId.length === 0
      || !ENTITY_RELATIONSHIP_TYPES.includes(relationship.relationshipType)
      || !ENTITY_RELATIONSHIP_CREATED_BY.includes(relationship.createdBy)
    ) {
      return [];
    }

    const dedupeKey = `${relationKey}\u0000${relationship.relationshipType}\u0000${relationship.createdBy}`;
    if (seen.has(dedupeKey)) {
      return [];
    }
    seen.add(dedupeKey);

    const workflowRunId = typeof relationship.workflowRunId === "number"
      && Number.isInteger(relationship.workflowRunId)
      && relationship.workflowRunId > 0
      ? relationship.workflowRunId
      : null;
    const proposalId = typeof relationship.proposalId === "number"
      && Number.isInteger(relationship.proposalId)
      && relationship.proposalId > 0
      ? relationship.proposalId
      : null;
    const metadataJson = relationship.metadata ? JSON.stringify(relationship.metadata) : null;

    return [{
      relationKey,
      fromEntityId,
      relationshipType: relationship.relationshipType,
      toEntityId,
      workflowRunId,
      proposalId,
      createdBy: relationship.createdBy,
      metadataJson,
    }];
  });
}

export function recordEntityRelationships(relationships: EntityRelationshipWrite[]): number {
  const normalizedRelationships = normalizeEntityRelationshipWrites(relationships);
  if (normalizedRelationships.length === 0) {
    return 0;
  }

  const db = getDb();
  const insert = db.prepare(`
    INSERT INTO entity_relationships (
      relation_key,
      from_entity_id,
      relationship_type,
      to_entity_id,
      workflow_run_id,
      proposal_id,
      created_by,
      metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(relation_key) DO UPDATE SET
      workflow_run_id = COALESCE(excluded.workflow_run_id, entity_relationships.workflow_run_id),
      proposal_id = COALESCE(excluded.proposal_id, entity_relationships.proposal_id),
      metadata_json = COALESCE(excluded.metadata_json, entity_relationships.metadata_json)
  `);

  db.transaction(() => {
    for (const relationship of normalizedRelationships) {
      insert.run(
        relationship.relationKey,
        relationship.fromEntityId,
        relationship.relationshipType,
        relationship.toEntityId,
        relationship.workflowRunId,
        relationship.proposalId,
        relationship.createdBy,
        relationship.metadataJson,
      );
    }
  })();

  return normalizedRelationships.length;
}

export function listEntityRelationships(args: {
  fromEntityId?: string | null;
  toEntityId?: string | null;
  relationshipTypes?: EntityRelationshipType[] | null;
  proposalId?: number | null;
  workflowRunId?: number | null;
  limit?: number | null;
} = {}): EntityRelationshipRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: Array<string | number> = [];
  const fromEntityId = args.fromEntityId?.trim();
  const toEntityId = args.toEntityId?.trim();
  const relationshipTypes = args.relationshipTypes?.filter((type) => ENTITY_RELATIONSHIP_TYPES.includes(type));

  if (fromEntityId) {
    conditions.push("from_entity_id = ?");
    params.push(fromEntityId);
  }
  if (toEntityId) {
    conditions.push("to_entity_id = ?");
    params.push(toEntityId);
  }
  if (relationshipTypes && relationshipTypes.length > 0) {
    conditions.push(`relationship_type IN (${relationshipTypes.map(() => "?").join(", ")})`);
    params.push(...relationshipTypes);
  }
  if (typeof args.proposalId === "number" && Number.isInteger(args.proposalId) && args.proposalId > 0) {
    conditions.push("proposal_id = ?");
    params.push(args.proposalId);
  }
  if (typeof args.workflowRunId === "number" && Number.isInteger(args.workflowRunId) && args.workflowRunId > 0) {
    conditions.push("workflow_run_id = ?");
    params.push(args.workflowRunId);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(args.limit ?? 100, 1), 500);
  const rows = db.prepare(`
    SELECT
      id,
      relation_key,
      from_entity_id,
      relationship_type,
      to_entity_id,
      workflow_run_id,
      proposal_id,
      created_by,
      metadata_json,
      created_at
    FROM entity_relationships
    ${whereClause}
    ORDER BY id ASC
    LIMIT ?
  `).all(...params, limit) as Array<{
    id: number;
    relation_key: string;
    from_entity_id: string;
    relationship_type: EntityRelationshipType;
    to_entity_id: string;
    workflow_run_id: number | null;
    proposal_id: number | null;
    created_by: EntityRelationshipCreatedBy;
    metadata_json: string | null;
    created_at: string;
  }>;

  return rows.map(mapEntityRelationshipRecord);
}

export function listShownItems(args: {
  workflowSlug: string;
  workflowSlugs?: string[];
  itemType: string;
  sinceHours?: number;
  limit?: number;
  preferCanonical?: boolean;
  stateHash?: string;
}): ShownItemRecord[] {
  const sinceHours = Math.min(Math.max(args.sinceHours ?? 24, 1), 24 * 30);
  const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
  const itemTypes = resolveShownItemTypeAliases(args.itemType);
  if (args.preferCanonical === false) {
    return listLegacyShownItems({
      itemTypes,
      sinceHours,
      limit,
      stateHash: normalizeShownItemStateHash(args.stateHash),
    });
  }

  const canonical = listCanonicalShownItems({
    queryItemType: args.itemType,
    itemTypes,
    sinceHours,
    limit,
    stateHash: normalizeShownItemStateHash(args.stateHash),
  });
  const legacy = listLegacyShownItems({
    itemTypes,
    sinceHours,
    limit: Math.min(limit * 4, 500),
    stateHash: normalizeShownItemStateHash(args.stateHash),
  });

  const merged = new Map<string, ShownItemRecord>();
  for (const item of canonical.items) {
    merged.set(item.itemKey, item);
  }
  for (const item of legacy) {
    if (merged.has(item.itemKey) || canonical.representedRawKeys.has(item.itemKey)) {
      continue;
    }
    merged.set(item.itemKey, item);
  }

  return Array.from(merged.values())
    .sort((left, right) => (
      right.lastShownAt.localeCompare(left.lastShownAt)
      || right.showCount - left.showCount
      || left.itemKey.localeCompare(right.itemKey)
    ))
    .slice(0, limit);
}

function listLegacyShownItems(args: {
  itemTypes: string[];
  sinceHours: number;
  limit: number;
  stateHash?: string;
}): ShownItemRecord[] {
  const db = getDb();
  const typePlaceholders = args.itemTypes.map(() => "?").join(", ");
  const rows = db.prepare(`
    SELECT
      id,
      workflow_slug,
      item_type,
      item_key,
      title,
      summary,
      state_hash,
      workflow_run_id,
      first_shown_at,
      last_shown_at,
      show_count
    FROM shown_items
    WHERE item_type IN (${typePlaceholders})
      AND last_shown_at >= datetime('now', ?)
    ORDER BY last_shown_at DESC
      , id DESC
    LIMIT ?
  `).all(
    ...args.itemTypes,
    `-${args.sinceHours} hours`,
    Math.min(Math.max(args.limit * 4, 50), 500),
  ) as Array<{
    id: number;
    workflow_slug: string;
    item_type: string;
    item_key: string;
    title: string | null;
    summary: string | null;
    state_hash: string | null;
    workflow_run_id: number | null;
    first_shown_at: string;
    last_shown_at: string;
    show_count: number;
  }>;

  const merged = new Map<string, ShownItemRecord>();
  for (const row of rows) {
    const existing = merged.get(row.item_key);
    if (!existing) {
      merged.set(row.item_key, {
        workflowSlug: row.workflow_slug,
        itemType: row.item_type,
        itemKey: row.item_key,
        title: row.title,
        summary: row.summary,
        stateHash: row.state_hash,
        workflowRunId: row.workflow_run_id,
        firstShownAt: row.first_shown_at,
        lastShownAt: row.last_shown_at,
        showCount: row.show_count,
      });
      continue;
    }

    existing.firstShownAt = existing.firstShownAt.localeCompare(row.first_shown_at) <= 0
      ? existing.firstShownAt
      : row.first_shown_at;
    existing.showCount += row.show_count;
  }

  return Array.from(merged.values())
    .filter((item) => !args.stateHash || item.stateHash === args.stateHash)
    .sort((left, right) => (
      right.lastShownAt.localeCompare(left.lastShownAt)
      || right.showCount - left.showCount
      || left.itemKey.localeCompare(right.itemKey)
    ))
    .slice(0, args.limit);
}

function listCanonicalShownItems(args: {
  queryItemType: string;
  itemTypes: string[];
  sinceHours: number;
  limit: number;
  stateHash?: string;
}): { items: ShownItemRecord[]; representedRawKeys: Set<string> } {
  const db = getDb();
  const fetchLimit = Math.min(Math.max(args.limit * 6, 50), 500);
  const rows = db.prepare(`
    SELECT
      wee.id,
      wee.workflow_run_id,
      wr.workflow_slug AS workflow_slug,
      wee.canonical_entity_id,
      wee.payload_json,
      wee.created_at,
      ec.title AS entity_title,
      ec.summary AS entity_summary
    FROM workflow_entity_events wee
    JOIN workflow_runs wr
      ON wr.id = wee.workflow_run_id
    LEFT JOIN entity_catalog ec
      ON ec.canonical_id = wee.canonical_entity_id
    WHERE wee.event_kind = 'shown'
      AND wee.created_at >= datetime('now', ?)
    ORDER BY wee.created_at DESC, wee.id DESC
    LIMIT ?
  `).all(
    `-${args.sinceHours} hours`,
    fetchLimit,
  ) as Array<{
    id: number;
    workflow_run_id: number;
    workflow_slug: string;
    canonical_entity_id: string;
    payload_json: string | null;
    created_at: string;
    entity_title: string | null;
    entity_summary: string | null;
  }>;

  const representedRawKeys = new Set<string>();
  const canonicalItems = new Map<string, ShownItemRecord>();
  for (const row of rows) {
    const payload = parseShownEventPayload(row.payload_json);
    if (
      !payload
      || !payload.workflowSlug
      || !matchesShownItemTypeQuery(args.itemTypes, args.queryItemType, row.canonical_entity_id, payload)
    ) {
      continue;
    }

    if (payload.itemKey) {
      representedRawKeys.add(payload.itemKey);
    }

    const existing = canonicalItems.get(row.canonical_entity_id);
    if (!existing) {
      const resolvedItemType = resolveStoredShownItemType({
        rawItemType: payload.itemType,
        canonicalEntityId: row.canonical_entity_id,
        fallbackItemType: args.queryItemType,
        globalItemType: payload.globalItemType,
      });
      canonicalItems.set(row.canonical_entity_id, {
        workflowSlug: row.workflow_slug ?? payload.workflowSlug,
        itemType: resolvedItemType,
        itemKey: row.canonical_entity_id,
        title: payload.title ?? row.entity_title,
        summary: payload.summary ?? row.entity_summary,
        stateHash: payload.stateHash ?? null,
        workflowRunId: row.workflow_run_id,
        firstShownAt: row.created_at,
        lastShownAt: row.created_at,
        showCount: 1,
      });
      continue;
    }

    existing.firstShownAt = row.created_at;
    existing.showCount += 1;
    if (!existing.title && payload.title) {
      existing.title = payload.title;
    }
    if (!existing.summary && payload.summary) {
      existing.summary = payload.summary;
    }
    if (!existing.stateHash && payload.stateHash) {
      existing.stateHash = payload.stateHash;
    }
  }

  return {
    items: Array.from(canonicalItems.values())
      .filter((item) => !args.stateHash || item.stateHash === args.stateHash)
      .sort((left, right) => (
        right.lastShownAt.localeCompare(left.lastShownAt)
        || right.showCount - left.showCount
        || left.itemKey.localeCompare(right.itemKey)
      ))
      .slice(0, args.limit),
    representedRawKeys,
  };
}

function resolveShownItemTypeAliases(itemType: string): string[] {
  const normalized = itemType.trim();
  const aliases = SHARED_SHOWN_ITEM_TYPES_BY_QUERY[normalized];
  return aliases ? [...aliases] : [normalized];
}

function normalizeShownItemStateHash(stateHash?: string): string | undefined {
  const normalized = stateHash?.trim();
  return normalized ? normalized : undefined;
}

function parseCanonicalEntityType(canonicalEntityId?: string): EntityCatalogType | undefined {
  const prefix = canonicalEntityId?.split(":", 1)[0];
  if (!prefix) {
    return undefined;
  }
  return ENTITY_CATALOG_TYPES.find((candidate) => candidate === prefix);
}

function resolveStoredShownItemType(args: {
  rawItemType?: string;
  canonicalEntityId?: string;
  fallbackItemType: string;
  globalItemType?: string;
}): string {
  return args.globalItemType
    ?? parseCanonicalEntityType(args.canonicalEntityId)
    ?? args.rawItemType
    ?? args.fallbackItemType;
}

function matchesShownItemTypeQuery(
  itemTypes: string[],
  queryItemType: string,
  canonicalEntityId: string,
  payload: {
    itemType?: string;
    globalItemType?: string;
  },
): boolean {
  const resolvedItemType = resolveStoredShownItemType({
    rawItemType: payload.itemType,
    canonicalEntityId,
    fallbackItemType: queryItemType,
    globalItemType: payload.globalItemType,
  });
  return itemTypes.includes(resolvedItemType) || itemTypes.includes(payload.itemType ?? "");
}

function computeShownItemStateHash(args: {
  itemType: string;
  itemKey: string;
  title?: string;
  summary?: string;
  stateHash?: string;
}): string | null {
  const explicitStateHash = normalizeShownItemStateHash(args.stateHash);
  if (explicitStateHash) {
    return explicitStateHash;
  }

  const title = args.title?.trim() ?? "";
  const summary = args.summary?.trim() ?? "";
  if (title.length === 0 && summary.length === 0) {
    return null;
  }

  return createHash("sha256")
    .update(JSON.stringify([args.itemType, args.itemKey, title, summary]))
    .digest("hex");
}

function parseShownEventPayload(payloadJson: string | null): {
  workflowSlug?: string;
  itemType?: string;
  globalItemType?: string;
  itemKey?: string;
  title?: string;
  summary?: string;
  stateHash?: string;
} | undefined {
  if (!payloadJson) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(payloadJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return undefined;
    }

    const payload = parsed as Record<string, unknown>;
    return {
      workflowSlug: typeof payload.workflowSlug === "string" ? payload.workflowSlug : undefined,
      itemType: typeof payload.itemType === "string" ? payload.itemType : undefined,
      globalItemType: typeof payload.globalItemType === "string" ? payload.globalItemType : undefined,
      itemKey: typeof payload.itemKey === "string" ? payload.itemKey : undefined,
      title: typeof payload.title === "string" ? payload.title : undefined,
      summary: typeof payload.summary === "string" ? payload.summary : undefined,
      stateHash: typeof payload.stateHash === "string" ? payload.stateHash : undefined,
    };
  } catch {
    return undefined;
  }
}

export function wasItemSurfaced(args: {
  itemKey: string;
  itemType: string;
  sinceHours?: number;
  stateHash?: string;
}): boolean {
  const itemKey = args.itemKey.trim();
  const itemType = args.itemType.trim();
  if (itemKey.length === 0 || itemType.length === 0) {
    return false;
  }

  const sinceHours = Math.min(Math.max(args.sinceHours ?? 24, 1), 24 * 30);
  const itemTypes = resolveShownItemTypeAliases(itemType);
  const normalizedStateHash = normalizeShownItemStateHash(args.stateHash);
  const db = getDb();
  const typePlaceholders = itemTypes.map(() => "?").join(", ");
  const row = db.prepare(`
    SELECT state_hash
    FROM shown_items
    WHERE item_key = ?
      AND item_type IN (${typePlaceholders})
      AND last_shown_at >= datetime('now', ?)
    ORDER BY last_shown_at DESC
      , id DESC
    LIMIT 1
  `).get(
    itemKey,
    ...itemTypes,
    `-${sinceHours} hours`,
  ) as { state_hash: string | null } | undefined;
  if (!row) {
    return false;
  }
  return normalizedStateHash ? row.state_hash === normalizedStateHash : true;
}

export function markItemSurfaced(args: {
  workflowSlug: string;
  itemType: string;
  itemKey: string;
  title?: string;
  summary?: string;
  workflowRunId?: number;
  canonicalEntityId?: string;
  stateHash?: string;
}): boolean {
  return markShownItems([args]) === 1;
}

export function markShownItems(items: Array<{
  workflowSlug: string;
  itemType: string;
  itemKey: string;
  title?: string;
  summary?: string;
  workflowRunId?: number;
  canonicalEntityId?: string;
  stateHash?: string;
}>): number {
  if (items.length === 0) return 0;

  const normalizedItems = items.flatMap((item) => {
    const workflowSlug = item.workflowSlug.trim();
    const rawItemType = item.itemType.trim();
    const itemKey = item.itemKey.trim();
    if (workflowSlug.length === 0 || rawItemType.length === 0 || itemKey.length === 0) {
      return [];
    }

    const canonicalEntityId = item.canonicalEntityId?.trim() || undefined;
    const itemType = resolveStoredShownItemType({
      rawItemType,
      canonicalEntityId,
      fallbackItemType: rawItemType,
    });
    const stateHash = computeShownItemStateHash({
      itemType,
      itemKey,
      title: item.title,
      summary: item.summary,
      stateHash: item.stateHash,
    });

    return [{
      workflowSlug,
      itemType,
      rawItemType,
      itemKey,
      title: item.title,
      summary: item.summary,
      workflowRunId: item.workflowRunId,
      canonicalEntityId,
      stateHash,
    }];
  });
  if (normalizedItems.length === 0) return 0;

  const db = getDb();
  const workflowEntityEvents = normalizeWorkflowEntityEventWrites(normalizedItems.map((item) => ({
    workflowRunId: item.workflowRunId,
    canonicalEntityId: item.canonicalEntityId,
    eventKind: "shown",
    payload: {
      workflowSlug: item.workflowSlug,
      itemType: item.rawItemType,
      globalItemType: item.itemType,
      itemKey: item.itemKey,
      title: item.title,
      summary: item.summary,
      stateHash: item.stateHash,
    },
  })));
  const upsert = db.prepare(`
    INSERT INTO shown_items (
      workflow_slug,
      item_type,
      item_key,
      title,
      summary,
      state_hash,
      workflow_run_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(workflow_slug, item_type, item_key) DO UPDATE SET
      title = CASE WHEN excluded.title IS NULL THEN title ELSE excluded.title END,
      summary = CASE WHEN excluded.summary IS NULL THEN summary ELSE excluded.summary END,
      state_hash = CASE WHEN excluded.state_hash IS NULL THEN shown_items.state_hash ELSE excluded.state_hash END,
      workflow_run_id = CASE
        WHEN excluded.workflow_run_id IS NULL THEN shown_items.workflow_run_id
        ELSE excluded.workflow_run_id
      END,
      last_shown_at = CURRENT_TIMESTAMP,
      show_count = shown_items.show_count + 1
  `);
  const cleanup = db.prepare(`
    DELETE FROM shown_items
    WHERE last_shown_at < datetime('now', '-30 days')
  `);

  db.transaction(() => {
    for (const item of normalizedItems) {
      upsert.run(
        item.workflowSlug,
        item.itemType,
        item.itemKey,
        item.title ?? null,
        item.summary ?? null,
        item.stateHash,
        item.workflowRunId ?? null,
      );
    }
    insertWorkflowEntityEventRows(db, workflowEntityEvents);
    cleanup.run();
  })();

  return normalizedItems.length;
}

export function listAutomationProposals(
  status?: AutomationProposalStatus,
  limit = 20,
): AutomationProposalRecord[] {
  const db = getDb();
  const rows = (status
    ? db.prepare(`
        SELECT
          id,
          kind,
          action,
          title,
          summary,
          details,
          payload_json,
          status,
          source_workflow,
          workflow_run_id,
          primary_entity_id,
          linked_entity_ids_json,
          dedup_key,
          decision_note,
          result_note,
          decided_at,
          applied_at,
          execution_started_at,
          completed_at,
          created_at,
          updated_at
        FROM automation_proposals
        WHERE status = ?
        ORDER BY id DESC
        LIMIT ?
      `).all(status, limit)
    : db.prepare(`
        SELECT
          id,
          kind,
          action,
          title,
          summary,
          details,
          payload_json,
          status,
          source_workflow,
          workflow_run_id,
          primary_entity_id,
          linked_entity_ids_json,
          dedup_key,
          decision_note,
          result_note,
          decided_at,
          applied_at,
          execution_started_at,
          completed_at,
          created_at,
          updated_at
        FROM automation_proposals
        ORDER BY id DESC
        LIMIT ?
      `).all(limit)
  ) as Array<{
    id: number;
    kind: AutomationProposalKind;
    action: string;
    title: string;
    summary: string;
    details: string | null;
    payload_json: string | null;
    status: AutomationProposalStatus;
    source_workflow: string | null;
    workflow_run_id: number | null;
    primary_entity_id: string | null;
    linked_entity_ids_json: string | null;
    dedup_key: string | null;
    decision_note: string | null;
    result_note: string | null;
    decided_at: string | null;
    applied_at: string | null;
    execution_started_at: string | null;
    completed_at: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => mapAutomationProposalRecord(row));
}

export function listStuckAutomationProposals(options: {
  olderThanMinutes?: number;
  limit?: number;
} = {}): AutomationProposalRecord[] {
  const olderThanMinutes = Number.isFinite(options.olderThanMinutes)
    ? Math.max(1, Math.floor(options.olderThanMinutes ?? 0))
    : 120;
  const limit = Number.isFinite(options.limit)
    ? Math.max(1, Math.floor(options.limit ?? 0))
    : 50;
  const db = getDb();
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000).toISOString();
  const rows = db.prepare(`
    SELECT
      id,
      kind,
      action,
      title,
      summary,
      details,
      payload_json,
      status,
      source_workflow,
      workflow_run_id,
      primary_entity_id,
      linked_entity_ids_json,
      dedup_key,
      decision_note,
      result_note,
      created_at,
      updated_at,
      decided_at,
      applied_at,
      completed_at,
      execution_started_at
    FROM automation_proposals
    WHERE status = 'approved'
      AND execution_started_at IS NOT NULL
      AND completed_at IS NULL
      AND datetime(execution_started_at) <= datetime(?)
    ORDER BY datetime(execution_started_at) ASC, id ASC
    LIMIT ?
  `).all(cutoff, Math.min(limit, 500)) as Array<{
    id: number;
    kind: AutomationProposalKind;
    action: string;
    title: string;
    summary: string;
    details: string | null;
    payload_json: string | null;
    status: AutomationProposalStatus;
    source_workflow: string | null;
    workflow_run_id: number | null;
    primary_entity_id: string | null;
    linked_entity_ids_json: string | null;
    dedup_key: string | null;
    decision_note: string | null;
    result_note: string | null;
    created_at: string;
    updated_at: string;
    decided_at: string | null;
    applied_at: string | null;
    completed_at: string | null;
    execution_started_at: string | null;
  }>;
  return rows.map((row) => mapAutomationProposalRecord(row));
}

export function getAutomationProposal(id: number): AutomationProposalRecord | undefined {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      id,
      kind,
      action,
      title,
      summary,
      details,
      payload_json,
      status,
      source_workflow,
      workflow_run_id,
      primary_entity_id,
      linked_entity_ids_json,
      dedup_key,
      decision_note,
      result_note,
      created_at,
      updated_at,
      decided_at,
      applied_at,
      completed_at,
      execution_started_at
    FROM automation_proposals
    WHERE id = ?
  `).get(id) as {
    id: number;
    kind: AutomationProposalKind;
    action: string;
    title: string;
    summary: string;
    details: string | null;
    payload_json: string | null;
    status: AutomationProposalStatus;
    source_workflow: string | null;
    workflow_run_id: number | null;
    primary_entity_id: string | null;
    linked_entity_ids_json: string | null;
    dedup_key: string | null;
    decision_note: string | null;
    result_note: string | null;
    created_at: string;
    updated_at: string;
    decided_at: string | null;
    applied_at: string | null;
    completed_at: string | null;
    execution_started_at: string | null;
  } | undefined;

  if (!row) return undefined;

  return mapAutomationProposalRecord(row);
}

export function findOpenAutomationProposalByDedupKey(dedupKey: string): AutomationProposalRecord | undefined {
  const db = getDb();
  const row = db.prepare(`
    SELECT id
    FROM automation_proposals
    WHERE dedup_key = ? AND status IN ('pending', 'approved')
    ORDER BY id DESC
    LIMIT 1
  `).get(dedupKey) as { id: number } | undefined;
  return row ? getAutomationProposal(row.id) : undefined;
}

export function updateAutomationProposalDedupFields(args: {
  id: number;
  primaryEntityId?: string | null;
  linkedEntityIdsJson?: string | null;
  dedupKey?: string | null;
}): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE automation_proposals
    SET
      primary_entity_id = ?,
      linked_entity_ids_json = ?,
      dedup_key = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    args.primaryEntityId ?? null,
    args.linkedEntityIdsJson ?? null,
    args.dedupKey ?? null,
    args.id,
  );
  return result.changes > 0;
}

export function claimAutomationProposalExecution(id: number): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE automation_proposals
    SET
      execution_started_at = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'approved' AND execution_started_at IS NULL
  `).run(id);
  if (result.changes > 0) {
    appendExecutionTrace({
      proposalId: id,
      eventKind: "execution_started",
      message: "Automatic execution started.",
    });
    publishDashboardEvent("proposal_update", {
      proposalId: id,
      status: "approved",
      execution: "started",
    });
    return true;
  }
  return false;
}

export function decideAutomationProposal(
  id: number,
  status: Extract<AutomationProposalStatus, "approved" | "rejected">,
  note?: string,
): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE automation_proposals
    SET
      status = ?,
      decision_note = ?,
      decided_at = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'pending'
  `).run(status, note ?? null, id);
  if (result.changes > 0) {
    appendExecutionTrace({
      proposalId: id,
      eventKind: status,
      message: note?.trim()
        ? `Operator ${status === "approved" ? "approved" : "rejected"} this proposal. Note: ${note.trim()}`
        : `Operator ${status === "approved" ? "approved" : "rejected"} this proposal.`,
    });
    publishDashboardEvent("proposal_update", {
      proposalId: id,
      status,
    });
    return true;
  }
  return false;
}

export function completeAutomationProposal(
  id: number,
  status: Extract<AutomationProposalStatus, "applied" | "failed">,
  note?: string,
): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE automation_proposals
    SET
      status = ?,
      result_note = ?,
      applied_at = CASE WHEN ? = 'applied' THEN CURRENT_TIMESTAMP ELSE NULL END,
      completed_at = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'approved'
  `).run(status, note ?? null, status, id);
  if (result.changes > 0) {
    appendExecutionTrace({
      proposalId: id,
      eventKind: status,
      message: note?.trim()
        ? normalizeExecutionTraceMessage(note)
        : status === "applied"
          ? "Automatic execution completed successfully."
          : "Automatic execution failed.",
    });
    publishDashboardEvent("proposal_update", {
      proposalId: id,
      status,
    });
    return true;
  }
  return false;
}

export function expirePendingAutomationProposals(options: {
  olderThanHours?: number;
  limit?: number;
} = {}): AutomationProposalRecord[] {
  const olderThanHours = Number.isFinite(options.olderThanHours)
    ? Math.max(1, Math.floor(options.olderThanHours ?? 0))
    : 24 * 7;
  const limit = Number.isFinite(options.limit)
    ? Math.max(1, Math.floor(options.limit ?? 0))
    : 100;
  const db = getDb();
  const cutoff = new Date(Date.now() - olderThanHours * 60 * 60_000).toISOString();
  const rows = db.prepare(`
    SELECT
      id,
      kind,
      action,
      title,
      summary,
      details,
      payload_json,
      status,
      source_workflow,
      workflow_run_id,
      primary_entity_id,
      linked_entity_ids_json,
      dedup_key,
      decision_note,
      result_note,
      created_at,
      updated_at,
      decided_at,
      applied_at,
      completed_at,
      execution_started_at
    FROM automation_proposals
    WHERE status = 'pending'
      AND datetime(created_at) <= datetime(?)
    ORDER BY datetime(created_at) ASC, id ASC
    LIMIT ?
  `).all(cutoff, Math.min(limit, 500)) as Array<{
    id: number;
    kind: AutomationProposalKind;
    action: string;
    title: string;
    summary: string;
    details: string | null;
    payload_json: string | null;
    status: AutomationProposalStatus;
    source_workflow: string | null;
    workflow_run_id: number | null;
    primary_entity_id: string | null;
    linked_entity_ids_json: string | null;
    dedup_key: string | null;
    decision_note: string | null;
    result_note: string | null;
    created_at: string;
    updated_at: string;
    decided_at: string | null;
    applied_at: string | null;
    completed_at: string | null;
    execution_started_at: string | null;
  }>;

  const expired: AutomationProposalRecord[] = [];
  const updateStmt = db.prepare(`
    UPDATE automation_proposals
    SET
      status = 'expired',
      result_note = ?,
      completed_at = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'pending'
  `);

  for (const row of rows) {
    const note =
      `Proposal expired after remaining pending since ${row.created_at}. ` +
      "Review and restage it if the action is still needed.";
    const result = updateStmt.run(note, row.id);
    if (result.changes <= 0) {
      continue;
    }
    appendExecutionTrace({
      proposalId: row.id,
      eventKind: "expired",
      message: note,
    });
    publishDashboardEvent("proposal_update", {
      proposalId: row.id,
      status: "expired",
    });
    expired.push(
      mapAutomationProposalRecord({
        ...row,
        status: "expired",
        result_note: note,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }),
    );
  }

  return expired;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = undefined;
  }
}
