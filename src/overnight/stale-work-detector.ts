import { getDb, listAutomationProposals, setState } from "../store/db.js";
import { getCommitments } from "../store/stakeholder-memory.js";
import type { StaleWorkDetectionResult } from "./types.js";

/**
 * Detects stale work items and persists a summary to max_state
 * so the morning brief and core context can reference it without re-querying.
 *
 * Checks three categories:
 * 1. Open commitments with deadline < today
 * 2. Todoist managed tasks with no update in 7+ days
 * 3. Pending automation proposals older than 48h
 */
export function detectStaleWork(signal: AbortSignal): StaleWorkDetectionResult {
  throwIfAborted(signal);

  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const lines: string[] = [];

  // 1. Overdue commitments (deadline < today, status open/overdue)
  const overdueCommitments = getCommitments({ status: "overdue", limit: 20 });
  const openWithPastDeadline = getCommitments({ status: "open", limit: 50 })
    .filter((c) => c.deadline && c.deadline.slice(0, 10) < todayIso);
  const seenIds = new Set<number>();
  const uniqueOverdue = [...overdueCommitments, ...openWithPastDeadline].filter((c) => {
    if (seenIds.has(c.id)) return false;
    seenIds.add(c.id);
    return true;
  });

  if (uniqueOverdue.length > 0) {
    lines.push(`${uniqueOverdue.length} overdue commitment(s):`);
    for (const c of uniqueOverdue.slice(0, 5)) {
      const deadlineLabel = c.deadline ? c.deadline.slice(0, 10) : "no deadline";
      lines.push(`  - "${c.commitment}" (due ${deadlineLabel})`);
    }
    if (uniqueOverdue.length > 5) {
      lines.push(`  - ...and ${uniqueOverdue.length - 5} more`);
    }
  }

  throwIfAborted(signal);

  // 2. Stale Todoist managed tasks — open > 7 days with no activity
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const db = getDb();
  const staleTasks = db.prepare(`
    SELECT title, updated_at
    FROM entity_catalog
    WHERE entity_type = 'task'
      AND source_system = 'todoist'
      AND json_extract(metadata_json, '$.managedBy') = 'max'
      AND json_extract(metadata_json, '$.scopeClass') = 'managed'
      AND updated_at < ?
    ORDER BY updated_at ASC
    LIMIT 20
  `).all(sevenDaysAgo) as Array<{ title: string | null; updated_at: string }>;

  if (staleTasks.length > 0) {
    lines.push(`${staleTasks.length} stale managed task(s) (no activity 7+ days):`);
    for (const t of staleTasks.slice(0, 5)) {
      const age = Math.floor((now.getTime() - new Date(t.updated_at).getTime()) / (24 * 60 * 60 * 1000));
      lines.push(`  - "${t.title ?? "Untitled"}" (${age}d stale)`);
    }
    if (staleTasks.length > 5) {
      lines.push(`  - ...and ${staleTasks.length - 5} more`);
    }
  }

  throwIfAborted(signal);

  // 3. Pending proposals older than 48h
  const pendingProposals = listAutomationProposals("pending", 50);
  const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString();
  const agingProposals = pendingProposals.filter((p) => p.createdAt < fortyEightHoursAgo);

  if (agingProposals.length > 0) {
    lines.push(`${agingProposals.length} pending proposal(s) awaiting decision (48h+):`);
    for (const p of agingProposals.slice(0, 5)) {
      const age = Math.floor((now.getTime() - new Date(p.createdAt).getTime()) / (24 * 60 * 60 * 1000));
      lines.push(`  - "${p.title}" (${age}d pending)`);
    }
    if (agingProposals.length > 5) {
      lines.push(`  - ...and ${agingProposals.length - 5} more`);
    }
  }

  // Build summary
  const summaryText = lines.length > 0
    ? lines.join("\n")
    : "No stale work detected.";

  // Persist to max_state so morning brief and core context can reference it
  setState("stale_work_summary", JSON.stringify({
    detectedAt: now.toISOString(),
    overdueCommitments: uniqueOverdue.length,
    staleTodoistTasks: staleTasks.length,
    agingProposals: agingProposals.length,
    summary: summaryText,
  }));

  return {
    overdueCommitments: uniqueOverdue.length,
    staleTodoistTasks: staleTasks.length,
    agingProposals: agingProposals.length,
    summaryText,
  };
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw signal.reason instanceof Error ? signal.reason : new Error("Phase aborted.");
  }
}
