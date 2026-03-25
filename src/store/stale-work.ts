/**
 * Stale work scanner — queries managed Todoist tasks with no update in 7+ days,
 * overdue commitments, and aging proposals, then persists a structured summary
 * to the `stale_work_summary` max_state key.
 *
 * Used by:
 *  - C4: context-refresh workflow (7:30 AM daily)
 *  - C3: overnight stale_work_detection phase (when implemented)
 */

import { getDb, setState, listAutomationProposals } from "./db.js";
import { getCommitments } from "./stakeholder-memory.js";
import { reconcileManagedTodoistTasks } from "../todoist/relevance.js";

export interface StaleManagedTask {
  title: string;
  updatedAt: string;
  ageDays: number;
}

export interface OverdueCommitmentEntry {
  commitment: string;
  deadline: string | null;
}

export interface AgingProposalEntry {
  title: string;
  createdAt: string;
  ageDays: number;
}

export interface StaleWorkSummary {
  staleTasks: StaleManagedTask[];
  overdueCommitments: OverdueCommitmentEntry[];
  agingProposals: AgingProposalEntry[];
  scannedAt: string;
}

export interface StaleWorkScanResult {
  summary: string;
  data: StaleWorkSummary;
}

/**
 * Scan for stale managed Todoist tasks, overdue commitments, and aging proposals,
 * then persist a structured summary to `max_state` key `stale_work_summary`.
 *
 * Reuses the same entity_catalog query pattern as the Pending Work core context
 * section (core-context.ts buildPendingWorkSection).
 */
export function scanAndPersistStaleWork(): StaleWorkScanResult {
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const db = getDb();
  reconcileManagedTodoistTasks({ now });

  // 1. Stale managed Todoist tasks — open > 7 days with no activity
  const staleTasks = db.prepare(`
    SELECT title, updated_at
    FROM entity_catalog
    WHERE entity_type = 'task'
      AND source_system = 'todoist'
      AND json_extract(metadata_json, '$.managedBy') = 'max'
      AND json_extract(metadata_json, '$.scopeClass') = 'managed'
      AND COALESCE(json_extract(metadata_json, '$.isCompleted'), 0) = 0
      AND COALESCE(json_extract(metadata_json, '$.isArchived'), 0) = 0
      AND updated_at < ?
    ORDER BY updated_at ASC
    LIMIT 20
  `).all(sevenDaysAgo) as Array<{ title: string | null; updated_at: string }>;

  // 2. Overdue commitments (deadline < today, status open/overdue)
  const todayIso = now.toISOString().slice(0, 10);
  const overdueCommitments = getCommitments({ status: "overdue", limit: 10 });
  const openWithPastDeadline = getCommitments({ status: "open", limit: 20 })
    .filter(c => c.deadline && c.deadline.slice(0, 10) < todayIso);
  const allOverdue = [...overdueCommitments, ...openWithPastDeadline];
  const seenIds = new Set<number>();
  const uniqueOverdue = allOverdue.filter(c => {
    if (seenIds.has(c.id)) return false;
    seenIds.add(c.id);
    return true;
  });

  // 3. Aging proposals (pending > 48h)
  const pendingProposals = listAutomationProposals("pending", 50);
  const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString();
  const agingProposals = pendingProposals.filter(p => p.createdAt < fortyEightHoursAgo);

  const data: StaleWorkSummary = {
    staleTasks: staleTasks.map(t => ({
      title: t.title ?? "Untitled",
      updatedAt: t.updated_at,
      ageDays: Math.floor((now.getTime() - new Date(t.updated_at).getTime()) / (24 * 60 * 60 * 1000)),
    })),
    overdueCommitments: uniqueOverdue.map(c => ({
      commitment: c.commitment,
      deadline: c.deadline,
    })),
    agingProposals: agingProposals.map(p => ({
      title: p.title,
      createdAt: p.createdAt,
      ageDays: Math.floor((now.getTime() - new Date(p.createdAt).getTime()) / (24 * 60 * 60 * 1000)),
    })),
    scannedAt: now.toISOString(),
  };

  setState("stale_work_summary", JSON.stringify(data));

  const summary = `${data.staleTasks.length} stale task(s), ${data.overdueCommitments.length} overdue commitment(s), ${data.agingProposals.length} aging proposal(s)`;
  return { summary, data };
}
