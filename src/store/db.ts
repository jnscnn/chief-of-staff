import Database from "better-sqlite3";
import { DB_PATH, ensureMaxHome } from "../paths.js";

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
export const AUTOMATION_PROPOSAL_KINDS = ["todoist", "email", "files", "notes", "custom"] as const;
export const AUTOMATION_PROPOSAL_STATUSES = ["pending", "approved", "rejected", "applied", "failed"] as const;

export type PermissionKind = typeof PERMISSION_KINDS[number];
export type PermissionRuleMode = typeof PERMISSION_RULE_MODES[number];
export type WorkflowScheduleKind = typeof WORKFLOW_SCHEDULE_KINDS[number];
export type AutomationProposalKind = typeof AUTOMATION_PROPOSAL_KINDS[number];
export type AutomationProposalStatus = typeof AUTOMATION_PROPOSAL_STATUSES[number];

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
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  updatedAt: string;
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
  decisionNote: string | null;
  resultNote: string | null;
  createdAt: string;
  updatedAt: string;
  decidedAt: string | null;
  completedAt: string | null;
}

export interface ShownItemRecord {
  workflowSlug: string;
  itemType: string;
  itemKey: string;
  title: string | null;
  summary: string | null;
  firstShownAt: string;
  lastShownAt: string;
  showCount: number;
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
        last_accessed DATETIME DEFAULT CURRENT_TIMESTAMP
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
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'applied', 'failed')),
        source_workflow TEXT,
        decision_note TEXT,
        result_note TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        decided_at DATETIME,
        applied_at DATETIME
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
        first_shown_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_shown_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        show_count INTEGER NOT NULL DEFAULT 1,
        UNIQUE (workflow_slug, item_type, item_key)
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
      CREATE INDEX IF NOT EXISTS idx_shown_items_lookup
      ON shown_items (workflow_slug, item_type, last_shown_at DESC)
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_shown_items_last_shown_at
      ON shown_items (last_shown_at DESC)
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
    db.prepare(`DELETE FROM conversation_log WHERE id NOT IN (SELECT id FROM conversation_log ORDER BY id DESC LIMIT 200)`).run();
    db.prepare(`DELETE FROM permission_events WHERE id NOT IN (SELECT id FROM permission_events ORDER BY id DESC LIMIT 5000)`).run();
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
  limit = 20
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
    db.prepare(`UPDATE memories SET last_accessed = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`).run(...rows.map((r) => r.id));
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
      enabled
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      description = excluded.description,
      prompt = excluded.prompt,
      schedule_kind = excluded.schedule_kind,
      hour = excluded.hour,
      minute = excluded.minute,
      interval_minutes = excluded.interval_minutes,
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
    enabled: row.enabled === 1,
    lastRunAt: row.last_run_at,
    nextRunAt: row.next_run_at,
    updatedAt: row.updated_at,
  }));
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

export function createAutomationProposal(proposal: {
  kind: AutomationProposalKind;
  action: string;
  title: string;
  summary: string;
  details?: string;
  payloadJson?: string;
  sourceWorkflow?: string;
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
      source_workflow
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    proposal.kind,
    proposal.action,
    proposal.title,
    proposal.summary,
    proposal.details ?? null,
    proposal.payloadJson ?? null,
    proposal.sourceWorkflow ?? null,
  );
  return result.lastInsertRowid as number;
}

export function listShownItems(args: {
  workflowSlug: string;
  itemType: string;
  sinceHours?: number;
  limit?: number;
}): ShownItemRecord[] {
  const db = getDb();
  const sinceHours = Math.min(Math.max(args.sinceHours ?? 24, 1), 24 * 30);
  const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
  const rows = db.prepare(`
    SELECT
      workflow_slug,
      item_type,
      item_key,
      title,
      summary,
      first_shown_at,
      last_shown_at,
      show_count
    FROM shown_items
    WHERE workflow_slug = ?
      AND item_type = ?
      AND last_shown_at >= datetime('now', ?)
    ORDER BY last_shown_at DESC
    LIMIT ?
  `).all(
    args.workflowSlug,
    args.itemType,
    `-${sinceHours} hours`,
    limit,
  ) as Array<{
    workflow_slug: string;
    item_type: string;
    item_key: string;
    title: string | null;
    summary: string | null;
    first_shown_at: string;
    last_shown_at: string;
    show_count: number;
  }>;

  return rows.map((row) => ({
    workflowSlug: row.workflow_slug,
    itemType: row.item_type,
    itemKey: row.item_key,
    title: row.title,
    summary: row.summary,
    firstShownAt: row.first_shown_at,
    lastShownAt: row.last_shown_at,
    showCount: row.show_count,
  }));
}

export function markShownItems(items: Array<{
  workflowSlug: string;
  itemType: string;
  itemKey: string;
  title?: string;
  summary?: string;
}>): number {
  if (items.length === 0) return 0;

  const normalizedItems = items.flatMap((item) => {
    const workflowSlug = item.workflowSlug.trim();
    const itemType = item.itemType.trim();
    const itemKey = item.itemKey.trim();
    if (workflowSlug.length === 0 || itemType.length === 0 || itemKey.length === 0) {
      return [];
    }

    return [{
      workflowSlug,
      itemType,
      itemKey,
      title: item.title,
      summary: item.summary,
    }];
  });
  if (normalizedItems.length === 0) return 0;

  const db = getDb();
  const upsert = db.prepare(`
    INSERT INTO shown_items (
      workflow_slug,
      item_type,
      item_key,
      title,
      summary
    ) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(workflow_slug, item_type, item_key) DO UPDATE SET
      title = CASE WHEN excluded.title IS NULL THEN title ELSE excluded.title END,
      summary = CASE WHEN excluded.summary IS NULL THEN summary ELSE excluded.summary END,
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
      );
    }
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
          status,
          source_workflow,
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
          status,
          source_workflow,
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
    status: AutomationProposalStatus;
    source_workflow: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    action: row.action,
    title: row.title,
    summary: row.summary,
    details: null,
    payloadJson: null,
    status: row.status,
    sourceWorkflow: row.source_workflow,
    decisionNote: null,
    resultNote: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    decidedAt: null,
    completedAt: null,
  }));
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
      decision_note,
      result_note,
      created_at,
      updated_at,
      decided_at,
      applied_at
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
    decision_note: string | null;
    result_note: string | null;
    created_at: string;
    updated_at: string;
    decided_at: string | null;
    applied_at: string | null;
  } | undefined;

  if (!row) return undefined;

  return {
    id: row.id,
    kind: row.kind,
    action: row.action,
    title: row.title,
    summary: row.summary,
    details: row.details,
    payloadJson: row.payload_json,
    status: row.status,
    sourceWorkflow: row.source_workflow,
    decisionNote: row.decision_note,
    resultNote: row.result_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    decidedAt: row.decided_at,
    completedAt: row.applied_at,
  };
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
  return result.changes > 0;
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
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'approved'
  `).run(status, note ?? null, status, id);
  return result.changes > 0;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = undefined;
  }
}
