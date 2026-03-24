import { getDb } from "./db.js";
import { getContacts, getWorkstreams } from "./work-context.js";
import { recordRecall } from "../memory/recall-tracker.js";
import { logInteraction } from "../relationships/health-scorer.js";
import { detectStaleContacts } from "../relationships/staleness-detector.js";
import { publishDashboardEvent } from "../api/dashboard-stream.js";

// ─── Constants ───────────────────────────────────────────────────────────────

export const DECISION_STATUSES = ["active", "superseded", "reversed"] as const;
export const COMMITMENT_STATUSES = ["open", "fulfilled", "overdue", "cancelled"] as const;

export type DecisionStatus = typeof DECISION_STATUSES[number];
export type CommitmentStatus = typeof COMMITMENT_STATUSES[number];

// ─── Types ───────────────────────────────────────────────────────────────────

export interface StakeholderDecisionRecord {
  id: number;
  contact_id: number | null;
  account_id: number | null;
  decision: string;
  context: string | null;
  rationale: string | null;
  outcome: string | null;
  status: DecisionStatus;
  proposal_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface CommitmentRecord {
  id: number;
  contact_id: number | null;
  account_id: number | null;
  commitment: string;
  deadline: string | null;
  status: CommitmentStatus;
  evidence: string | null;
  created_from_proposal_id: number | null;
  fulfilled_by_proposal_id: number | null;
  created_at: string;
  updated_at: string;
}

// ─── Decisions ───────────────────────────────────────────────────────────────

export function recordDecision(data: {
  contact_id?: number | null;
  account_id?: number | null;
  decision: string;
  context?: string | null;
  rationale?: string | null;
  outcome?: string | null;
  proposal_id?: number | null;
}): number {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO stakeholder_decisions
      (contact_id, account_id, decision, context, rationale, outcome, proposal_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.contact_id ?? null,
    data.account_id ?? null,
    data.decision,
    data.context ?? null,
    data.rationale ?? null,
    data.outcome ?? null,
    data.proposal_id ?? null,
  );
  if (data.contact_id != null) {
    try {
      logInteraction({
        contactId: data.contact_id,
        type: "decision_recorded",
        source: "workflow",
        direction: "bilateral",
        occurredAt: new Date(),
      });
    } catch {
      // Interaction logging must never block the primary workflow write.
    }
  }
  const commitmentId = result.lastInsertRowid as number;
  publishDashboardEvent("task_update", {
    commitmentId,
    status: "open",
  });
  return commitmentId;
}

export function getDecisions(opts?: {
  contact_id?: number;
  account_id?: number;
  status?: DecisionStatus;
  proposal_id?: number;
  limit?: number;
}): StakeholderDecisionRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (opts?.contact_id != null) {
    conditions.push(`contact_id = ?`);
    params.push(opts.contact_id);
  }
  if (opts?.account_id != null) {
    conditions.push(`account_id = ?`);
    params.push(opts.account_id);
  }
  if (opts?.status) {
    conditions.push(`status = ?`);
    params.push(opts.status);
  }
  if (opts?.proposal_id != null) {
    conditions.push(`proposal_id = ?`);
    params.push(opts.proposal_id);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 500);
  params.push(limit);

  return db.prepare(`
    SELECT id, contact_id, account_id, decision, context, rationale, outcome, status,
           proposal_id, created_at, updated_at
    FROM stakeholder_decisions
    ${where}
    ORDER BY created_at DESC
    LIMIT ?
  `).all(...params) as StakeholderDecisionRecord[];
}

export function updateDecision(id: number, data: {
  outcome?: string;
  status?: DecisionStatus;
}): boolean {
  const db = getDb();
  const sets: string[] = ["updated_at = CURRENT_TIMESTAMP"];
  const params: (string | number)[] = [];

  if (data.outcome !== undefined) {
    sets.push("outcome = ?");
    params.push(data.outcome);
  }
  if (data.status !== undefined) {
    sets.push("status = ?");
    params.push(data.status);
  }

  params.push(id);
  const result = db.prepare(`
    UPDATE stakeholder_decisions SET ${sets.join(", ")} WHERE id = ?
  `).run(...params);
  return result.changes > 0;
}

// ─── Commitments ─────────────────────────────────────────────────────────────

export function recordCommitment(data: {
  contact_id?: number | null;
  account_id?: number | null;
  commitment: string;
  deadline?: string | null;
  created_from_proposal_id?: number | null;
}): number {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO commitments
      (contact_id, account_id, commitment, deadline, created_from_proposal_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    data.contact_id ?? null,
    data.account_id ?? null,
    data.commitment,
    data.deadline ?? null,
    data.created_from_proposal_id ?? null,
  );
  if (data.contact_id != null) {
    try {
      logInteraction({
        contactId: data.contact_id,
        type: "commitment_made",
        source: "workflow",
        direction: "outbound",
        occurredAt: new Date(),
      });
    } catch {
      // Interaction logging must never block the primary workflow write.
    }
  }
  return result.lastInsertRowid as number;
}

export function getCommitments(opts?: {
  contact_id?: number;
  account_id?: number;
  status?: CommitmentStatus;
  include_overdue_check?: boolean;
  limit?: number;
}): CommitmentRecord[] {
  const db = getDb();

  // Auto-mark overdue commitments before querying
  if (opts?.include_overdue_check !== false) {
    db.prepare(`
      UPDATE commitments
      SET status = 'overdue', updated_at = CURRENT_TIMESTAMP
      WHERE status = 'open'
        AND deadline IS NOT NULL
        AND deadline < datetime('now')
    `).run();
  }

  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (opts?.contact_id != null) {
    conditions.push(`contact_id = ?`);
    params.push(opts.contact_id);
  }
  if (opts?.account_id != null) {
    conditions.push(`account_id = ?`);
    params.push(opts.account_id);
  }
  if (opts?.status) {
    conditions.push(`status = ?`);
    params.push(opts.status);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 500);
  params.push(limit);

  return db.prepare(`
    SELECT id, contact_id, account_id, commitment, deadline, status, evidence,
           created_from_proposal_id, fulfilled_by_proposal_id, created_at, updated_at
    FROM commitments
    ${where}
    ORDER BY
      CASE status WHEN 'overdue' THEN 0 WHEN 'open' THEN 1 ELSE 2 END,
      deadline ASC NULLS LAST,
      created_at DESC
    LIMIT ?
  `).all(...params) as CommitmentRecord[];
}

export function fulfillCommitment(id: number, data?: {
  evidence?: string;
  fulfilled_by_proposal_id?: number;
}): boolean {
  const db = getDb();
  const commitment = db.prepare(`
    SELECT contact_id
    FROM commitments
    WHERE id = ?
    LIMIT 1
  `).get(id) as { contact_id: number | null } | undefined;
  const result = db.prepare(`
    UPDATE commitments
    SET status = 'fulfilled',
        evidence = COALESCE(?, evidence),
        fulfilled_by_proposal_id = COALESCE(?, fulfilled_by_proposal_id),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status IN ('open', 'overdue')
  `).run(
    data?.evidence ?? null,
    data?.fulfilled_by_proposal_id ?? null,
    id,
  );
  if (result.changes > 0 && commitment?.contact_id != null) {
    try {
      logInteraction({
        contactId: commitment.contact_id,
        type: "commitment_fulfilled",
        source: "workflow",
        direction: "bilateral",
        occurredAt: new Date(),
      });
    } catch {
      // Interaction logging must never block the primary workflow write.
    }
  }
  if (result.changes > 0) {
    publishDashboardEvent("task_update", {
      commitmentId: id,
      status: "fulfilled",
    });
  }
  return result.changes > 0;
}

export function cancelCommitment(id: number, reason?: string): boolean {
  const db = getDb();
  const result = db.prepare(`
    UPDATE commitments
    SET status = 'cancelled',
        evidence = COALESCE(?, evidence),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status IN ('open', 'overdue')
  `).run(reason ?? null, id);
  if (result.changes > 0) {
    publishDashboardEvent("task_update", {
      commitmentId: id,
      status: "cancelled",
    });
  }
  return result.changes > 0;
}

// ─── Proactive Overdue Marking ────────────────────────────────────────────────

/**
 * Mark all open commitments whose deadline has passed as overdue.
 * Returns the count of newly overdue commitments.
 */
export function markOverdueCommitments(): number {
  const db = getDb();
  const result = db.prepare(`
    UPDATE commitments
    SET status = 'overdue', updated_at = CURRENT_TIMESTAMP
    WHERE status = 'open'
      AND deadline IS NOT NULL
      AND deadline < datetime('now')
  `).run();
  if (result.changes > 0) {
    publishDashboardEvent("task_update", {
      status: "overdue",
      count: result.changes,
    });
  }
  return result.changes;
}

// ─── Commitment ↔ Proposal Integration ───────────────────────────────────────

/**
 * When a proposal is applied, check if it fulfills any open commitments
 * for the same stakeholder. Returns the IDs of commitments that were fulfilled.
 */
export function checkAndFulfillCommitments(proposalId: number): number[] {
  const db = getDb();

  // Find commitments that were created from this proposal
  const directMatches = db.prepare(`
    SELECT id FROM commitments
    WHERE created_from_proposal_id = ?
      AND status IN ('open', 'overdue')
  `).all(proposalId) as Array<{ id: number }>;

  const fulfilled: number[] = [];
  for (const row of directMatches) {
    const ok = fulfillCommitment(row.id, {
      evidence: `Auto-fulfilled: proposal #${proposalId} applied`,
      fulfilled_by_proposal_id: proposalId,
    });
    if (ok) fulfilled.push(row.id);
  }

  return fulfilled;
}

// ─── Stakeholder Briefing ────────────────────────────────────────────────────

export interface StakeholderBriefing {
  stakeholder: {
    type: "contact" | "account";
    id: number;
    name: string;
  };
  healthScore: number | null;
  decisions: StakeholderDecisionRecord[];
  commitments: {
    open: CommitmentRecord[];
    overdue: CommitmentRecord[];
    recently_fulfilled: CommitmentRecord[];
  };
  recentEntities: Array<{
    canonical_id: string;
    entity_type: string;
    title: string | null;
    summary: string | null;
    updated_at: string;
  }>;
  workstreams: Array<{
    id: number;
    name: string;
    status: string;
    health_score: number;
    deadline: string | null;
  }>;
  riskFlags: string[];
}

export function generateStakeholderBriefing(opts: {
  contact_id?: number;
  account_id?: number;
}): StakeholderBriefing | null {
  const db = getDb();

  if (opts.contact_id != null) {
    recordRecall("contact", String(opts.contact_id), "stakeholder-briefing");
  }
  if (opts.account_id != null) {
    recordRecall("account", String(opts.account_id), "stakeholder-briefing");
  }

  // Resolve stakeholder identity
  let stakeholder: StakeholderBriefing["stakeholder"] | null = null;
  let contactIds: number[] = [];
  let accountId: number | null = null;

  if (opts.contact_id != null) {
    const contact = db.prepare(
      `SELECT id, name, account_id, health_score FROM contacts WHERE id = ?`,
    ).get(opts.contact_id) as {
      id: number;
      name: string;
      account_id: number | null;
      health_score: number | null;
    } | undefined;
    if (!contact) return null;
    stakeholder = { type: "contact", id: contact.id, name: contact.name };
    contactIds = [contact.id];
    accountId = contact.account_id;
  } else if (opts.account_id != null) {
    const account = db.prepare(
      `SELECT id, name FROM accounts WHERE id = ?`,
    ).get(opts.account_id) as { id: number; name: string } | undefined;
    if (!account) return null;
    stakeholder = { type: "account", id: account.id, name: account.name };
    accountId = account.id;
    const accountContacts = getContacts({ account_id: account.id });
    contactIds = accountContacts.map(c => c.id);
  }

  if (!stakeholder) return null;
  const healthScore = opts.contact_id != null
    ? db.prepare(`
      SELECT health_score
      FROM contacts
      WHERE id = ?
      LIMIT 1
    `).get(opts.contact_id) as { health_score: number | null } | undefined
    : undefined;

  // For contact briefings, query decisions/commitments by contact_id only.
  // For account briefings, query by account_id only.
  const decisionFilter = opts.contact_id != null
    ? { contact_id: opts.contact_id }
    : { account_id: accountId! };
  const commitmentFilter = { ...decisionFilter };

  // Decisions
  const decisions = getDecisions({ ...decisionFilter, limit: 20 });

  // Commitments by status
  const openCommitments = getCommitments({ ...commitmentFilter, status: "open" });
  const overdueCommitments = getCommitments({ ...commitmentFilter, status: "overdue" });
  const fulfilledCommitments = getCommitments({ ...commitmentFilter, status: "fulfilled", limit: 5 });

  // Recent entities (emails, meetings) involving this stakeholder's contact emails
  let recentEntities: StakeholderBriefing["recentEntities"] = [];
  if (contactIds.length > 0) {
    const contactEmails = db.prepare(`
      SELECT email FROM contacts WHERE id IN (${contactIds.map(() => "?").join(",")}) AND email IS NOT NULL
    `).all(...contactIds) as Array<{ email: string }>;

    if (contactEmails.length > 0) {
      const emailConditions = contactEmails.map(() => `metadata_json LIKE ?`).join(" OR ");
      const emailParams = contactEmails.map(c => `%${c.email}%`);

      recentEntities = db.prepare(`
        SELECT canonical_id, entity_type, title, summary, updated_at
        FROM entity_catalog
        WHERE (${emailConditions})
          AND entity_type IN ('email', 'meeting')
        ORDER BY updated_at DESC
        LIMIT 15
      `).all(...emailParams) as StakeholderBriefing["recentEntities"];
    }
  }

  // Workstream health for this account
  let workstreamData: StakeholderBriefing["workstreams"] = [];
  if (accountId != null) {
    workstreamData = getWorkstreams({ account_id: accountId, status: "active" }).map(w => ({
      id: w.id,
      name: w.name,
      status: w.status,
      health_score: w.health_score,
      deadline: w.deadline,
    }));
  }

  // Risk flags
  const riskFlags: string[] = [];
  if (overdueCommitments.length > 0) {
    riskFlags.push(`🔴 ${overdueCommitments.length} overdue commitment(s)`);
  }
  const atRiskWorkstreams = workstreamData.filter(w => w.health_score <= 3);
  if (atRiskWorkstreams.length > 0) {
    riskFlags.push(`⚠️ ${atRiskWorkstreams.length} at-risk workstream(s): ${atRiskWorkstreams.map(w => w.name).join(", ")}`);
  }
  if (openCommitments.some(c => c.deadline)) {
    const soon = openCommitments.filter(c => {
      if (!c.deadline) return false;
      const deadlineMs = new Date(c.deadline).getTime();
      const in48h = Date.now() + 48 * 60 * 60 * 1000;
      return deadlineMs <= in48h && deadlineMs > Date.now();
    });
    if (soon.length > 0) {
      riskFlags.push(`⏰ ${soon.length} commitment(s) due within 48h`);
    }
  }
  for (const alert of detectStaleContacts()) {
    if (opts.contact_id != null && alert.contactId !== opts.contact_id) {
      continue;
    }
    if (opts.account_id != null) {
      const belongsToAccount = contactIds.includes(alert.contactId);
      if (!belongsToAccount) {
        continue;
      }
    }
    riskFlags.push(
      `🫂 Stale: ${alert.contactName} — ${alert.daysSinceLastInteraction}d since last contact (threshold: ${alert.stalenessThreshold}d)`,
    );
  }

  return {
    stakeholder,
    healthScore: healthScore?.health_score ?? null,
    decisions,
    commitments: {
      open: openCommitments,
      overdue: overdueCommitments,
      recently_fulfilled: fulfilledCommitments,
    },
    recentEntities,
    workstreams: workstreamData,
    riskFlags,
  };
}

export function getRiskFlags(): string[] {
  return detectStaleContacts().map((alert) =>
    `🫂 Stale: ${alert.contactName} — ${alert.daysSinceLastInteraction}d since last contact (threshold: ${alert.stalenessThreshold}d)`
  );
}

/**
 * Format a stakeholder briefing into a readable text summary.
 */
export function formatStakeholderBriefing(briefing: StakeholderBriefing): string {
  const lines: string[] = [];

  lines.push(`📋 Stakeholder Briefing: ${briefing.stakeholder.name}`);
  lines.push(`   (${briefing.stakeholder.type} #${briefing.stakeholder.id})`);
  if (briefing.healthScore != null) {
    lines.push(`   Health: ${briefing.healthScore}/100`);
  }
  lines.push("");

  // Risk flags
  if (briefing.riskFlags.length > 0) {
    lines.push("── Risk Flags ──");
    for (const flag of briefing.riskFlags) {
      lines.push(`  ${flag}`);
    }
    lines.push("");
  }

  // Overdue commitments (highest priority)
  if (briefing.commitments.overdue.length > 0) {
    lines.push("── 🔴 Overdue Commitments ──");
    for (const c of briefing.commitments.overdue) {
      lines.push(`  • [${c.id}] ${c.commitment}`);
      if (c.deadline) lines.push(`    Due: ${c.deadline}`);
    }
    lines.push("");
  }

  // Open commitments
  if (briefing.commitments.open.length > 0) {
    lines.push("── Open Commitments ──");
    for (const c of briefing.commitments.open) {
      lines.push(`  • [${c.id}] ${c.commitment}`);
      if (c.deadline) lines.push(`    Due: ${c.deadline}`);
    }
    lines.push("");
  }

  // Recent decisions
  if (briefing.decisions.length > 0) {
    lines.push("── Recent Decisions ──");
    for (const d of briefing.decisions.slice(0, 10)) {
      lines.push(`  • [${d.id}] ${d.decision}`);
      if (d.rationale) lines.push(`    Rationale: ${d.rationale}`);
      if (d.outcome) lines.push(`    Outcome: ${d.outcome}`);
    }
    lines.push("");
  }

  // Workstream health
  if (briefing.workstreams.length > 0) {
    lines.push("── Workstream Health ──");
    for (const w of briefing.workstreams) {
      const icon = w.health_score <= 3 ? "⚠️" : w.health_score >= 7 ? "✅" : "🔶";
      lines.push(`  ${icon} ${w.name}: ${w.health_score}/10${w.deadline ? ` (deadline: ${w.deadline})` : ""}`);
    }
    lines.push("");
  }

  // Recent entities
  if (briefing.recentEntities.length > 0) {
    lines.push("── Recent Interactions ──");
    for (const e of briefing.recentEntities.slice(0, 10)) {
      const typeIcon = e.entity_type === "email" ? "📧" : e.entity_type === "meeting" ? "📅" : "📄";
      lines.push(`  ${typeIcon} ${e.title ?? e.canonical_id} (${e.updated_at})`);
    }
    lines.push("");
  }

  // Recently fulfilled
  if (briefing.commitments.recently_fulfilled.length > 0) {
    lines.push("── ✅ Recently Fulfilled ──");
    for (const c of briefing.commitments.recently_fulfilled) {
      lines.push(`  • [${c.id}] ${c.commitment}`);
      if (c.evidence) lines.push(`    Evidence: ${c.evidence}`);
    }
    lines.push("");
  }

  if (lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}
