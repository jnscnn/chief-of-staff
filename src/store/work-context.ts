import { getDb } from "./db.js";
import { recordRecall } from "../memory/recall-tracker.js";
import { logInteraction } from "../relationships/health-scorer.js";
import { publishDashboardEvent } from "../api/dashboard-stream.js";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface AccountRecord {
  id: number;
  name: string;
  slug: string | null;
  owner: string | null;
  priority: "critical" | "high" | "normal" | "low";
  status: "active" | "paused" | "closed";
  metadata_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContactRecord {
  id: number;
  name: string;
  email: string | null;
  account_id: number | null;
  role: "customer" | "partner" | "internal" | "stakeholder" | null;
  relationship: string | null;
  priority: "critical" | "high" | "normal" | "low";
  last_interaction: string | null;
  notes: string | null;
  metadata_json: string | null;
  health_score?: number | null;
  health_updated_at?: string | null;
  cadence_days?: number | null;
  staleness_threshold_days?: number | null;
  created_at: string;
  updated_at: string;
}

export interface WorkstreamRecord {
  id: number;
  account_id: number | null;
  name: string;
  status: "active" | "paused" | "closed";
  priority: "critical" | "high" | "normal" | "low";
  deadline: string | null;
  health_score: number;
  metadata_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface PushEventRecord {
  id: number;
  rule_slug: string;
  entity_id: string | null;
  pushed_at: string;
  channel: string;
  suppressed: number;
}

// ─── Accounts ────────────────────────────────────────────────────────────────

export function upsertAccount(
  data: Omit<AccountRecord, "id" | "created_at" | "updated_at">,
): number {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO accounts (name, slug, owner, priority, status, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      name          = excluded.name,
      owner         = excluded.owner,
      priority      = excluded.priority,
      status        = excluded.status,
      metadata_json = excluded.metadata_json,
      updated_at    = CURRENT_TIMESTAMP
    WHERE slug IS NOT NULL
  `).run(
    data.name,
    data.slug ?? null,
    data.owner ?? null,
    data.priority,
    data.status,
    data.metadata_json ?? null,
  );
  return result.lastInsertRowid as number;
}

export function getAccounts(opts?: {
  status?: string;
  priority?: string;
  limit?: number;
}): AccountRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (opts?.status) {
    conditions.push(`status = ?`);
    params.push(opts.status);
  }
  if (opts?.priority) {
    conditions.push(`priority = ?`);
    params.push(opts.priority);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(opts?.limit ?? 100, 1), 1000);
  params.push(limit);

  const rows = db.prepare(`
    SELECT id, name, slug, owner, priority, status, metadata_json, created_at, updated_at
    FROM accounts
    ${where}
    ORDER BY priority, name
    LIMIT ?
  `).all(...params) as AccountRecord[];

  const recallContext = [
    "get_accounts",
    opts?.status ? `status=${opts.status}` : undefined,
    opts?.priority ? `priority=${opts.priority}` : undefined,
  ].filter((value): value is string => Boolean(value)).join(":");
  for (const row of rows) {
    recordRecall("account", String(row.id), recallContext);
  }

  return rows;
}

// ─── Contacts ────────────────────────────────────────────────────────────────

export function upsertContact(
  data: Omit<ContactRecord, "id" | "created_at" | "updated_at">,
): number {
  const db = getDb();
  if (data.email) {
    const existing = db.prepare(`
      SELECT id, last_interaction
      FROM contacts
      WHERE email = ?
      LIMIT 1
    `).get(data.email) as { id: number; last_interaction: string | null } | undefined;
    const result = db.prepare(`
      INSERT INTO contacts (name, email, account_id, role, relationship, priority, last_interaction, notes, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET
        name             = excluded.name,
        account_id       = excluded.account_id,
        role             = excluded.role,
        relationship     = excluded.relationship,
        priority         = excluded.priority,
        last_interaction = excluded.last_interaction,
        notes            = excluded.notes,
        metadata_json    = excluded.metadata_json,
        updated_at       = CURRENT_TIMESTAMP
    `).run(
      data.name,
      data.email,
      data.account_id ?? null,
      data.role ?? null,
      data.relationship ?? null,
      data.priority,
        data.last_interaction ?? null,
        data.notes ?? null,
        data.metadata_json ?? null,
      );
    const contactId = existing?.id ?? (result.lastInsertRowid as number);
    if (existing && existing.last_interaction !== (data.last_interaction ?? null)) {
      try {
        logInteraction({
          contactId,
          type: "mention",
          source: "manual",
          direction: "bilateral",
          occurredAt: new Date(),
        });
      } catch {
        // Interaction logging must never block the primary contact update.
      }
    }
    publishDashboardEvent("health_update", {
      entity: "contact",
      contactId,
    });
    return contactId;
  }

  const result = db.prepare(`
    INSERT INTO contacts (name, email, account_id, role, relationship, priority, last_interaction, notes, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.name,
    null,
    data.account_id ?? null,
    data.role ?? null,
    data.relationship ?? null,
    data.priority,
    data.last_interaction ?? null,
    data.notes ?? null,
    data.metadata_json ?? null,
  );
  const contactId = result.lastInsertRowid as number;
  publishDashboardEvent("health_update", {
    entity: "contact",
    contactId,
  });
  return contactId;
}

export function getContacts(opts?: {
  query?: string;
  account_id?: number;
  role?: string;
  limit?: number;
}): ContactRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (opts?.query) {
    conditions.push(`(name LIKE ? OR email LIKE ? OR notes LIKE ?)`);
    const like = `%${opts.query}%`;
    params.push(like, like, like);
  }
  if (opts?.account_id != null) {
    conditions.push(`account_id = ?`);
    params.push(opts.account_id);
  }
  if (opts?.role) {
    conditions.push(`role = ?`);
    params.push(opts.role);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(opts?.limit ?? 100, 1), 1000);
  params.push(limit);

  const rows = db.prepare(`
    SELECT id, name, email, account_id, role, relationship, priority, last_interaction, notes,
           metadata_json, health_score, health_updated_at, cadence_days, staleness_threshold_days,
           created_at, updated_at
    FROM contacts
    ${where}
    ORDER BY priority, name
    LIMIT ?
  `).all(...params) as ContactRecord[];

  const recallContext = [
    "get_contacts",
    opts?.query ? `query=${opts.query}` : undefined,
    opts?.account_id != null ? `account_id=${opts.account_id}` : undefined,
    opts?.role ? `role=${opts.role}` : undefined,
  ].filter((value): value is string => Boolean(value)).join(":");
  for (const row of rows) {
    recordRecall("contact", String(row.id), recallContext);
  }

  return rows;
}

// ─── Workstreams ─────────────────────────────────────────────────────────────

export function upsertWorkstream(
  data: Omit<WorkstreamRecord, "id" | "created_at" | "updated_at">,
): number {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO workstreams (account_id, name, status, priority, deadline, health_score, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.account_id ?? null,
    data.name,
    data.status,
    data.priority,
    data.deadline ?? null,
    data.health_score,
    data.metadata_json ?? null,
  );
  const workstreamId = result.lastInsertRowid as number;
  publishDashboardEvent("health_update", {
    entity: "workstream",
    workstreamId,
  });
  return workstreamId;
}

export function getWorkstreams(opts?: {
  account_id?: number;
  status?: string;
  priority?: string;
  limit?: number;
}): WorkstreamRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (opts?.account_id != null) {
    conditions.push(`account_id = ?`);
    params.push(opts.account_id);
  }
  if (opts?.status) {
    conditions.push(`status = ?`);
    params.push(opts.status);
  }
  if (opts?.priority) {
    conditions.push(`priority = ?`);
    params.push(opts.priority);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(opts?.limit ?? 100, 1), 1000);
  params.push(limit);

  const rows = db.prepare(`
    SELECT id, account_id, name, status, priority, deadline, health_score, metadata_json, created_at, updated_at
    FROM workstreams
    ${where}
    ORDER BY priority, name
    LIMIT ?
  `).all(...params) as WorkstreamRecord[];

  const recallContext = [
    "get_workstreams",
    opts?.account_id != null ? `account_id=${opts.account_id}` : undefined,
    opts?.status ? `status=${opts.status}` : undefined,
    opts?.priority ? `priority=${opts.priority}` : undefined,
  ].filter((value): value is string => Boolean(value)).join(":");
  for (const row of rows) {
    recordRecall("workstream", String(row.id), recallContext);
  }

  return rows;
}

// ─── Push Events ─────────────────────────────────────────────────────────────

export function recordPushEvent(
  data: Omit<PushEventRecord, "id">,
): number {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO push_events (rule_slug, entity_id, pushed_at, channel, suppressed)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    data.rule_slug,
    data.entity_id ?? null,
    data.pushed_at,
    data.channel,
    data.suppressed,
  );
  return result.lastInsertRowid as number;
}

export function hasPushEventFired(
  rule_slug: string,
  entity_id: string,
  withinHours: number,
): boolean {
  const db = getDb();
  const cutoff = new Date(Date.now() - withinHours * 60 * 60 * 1000).toISOString();
  const row = db.prepare(`
    SELECT 1 FROM push_events
    WHERE rule_slug = ? AND entity_id = ? AND suppressed = 0 AND pushed_at >= ?
    LIMIT 1
  `).get(rule_slug, entity_id, cutoff);
  return row != null;
}
