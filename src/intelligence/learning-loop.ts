import { getDb, setState } from "../store/db.js";

export const FEEDBACK_ACTIONS = [
  "approved",
  "rejected",
  "edited",
  "expanded",
  "dismissed",
  "ignored",
] as const;

export type FeedbackAction = typeof FEEDBACK_ACTIONS[number];

export interface ApprovalStats {
  approved: number;
  rejected: number;
  edited: number;
  total: number;
  approvalRate: number;
}

export interface LearningCategoryStats extends ApprovalStats {
  expanded: number;
  dismissed: number;
  ignored: number;
  engagementRate: number;
}

export interface LearningStats {
  windowDays: number;
  computedAt: string;
  categories: Record<string, LearningCategoryStats>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeAction(action: string): FeedbackAction {
  if ((FEEDBACK_ACTIONS as readonly string[]).includes(action)) {
    return action as FeedbackAction;
  }

  throw new Error(`Unsupported feedback action: ${action}`);
}

export function logFeedback(
  category: string,
  itemId: string | null,
  action: FeedbackAction,
  context?: Record<string, unknown>,
): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO feedback_log (category, item_id, action, context_json)
    VALUES (?, ?, ?, ?)
  `).run(
    category,
    itemId,
    normalizeAction(action),
    context ? JSON.stringify(context) : null,
  );
}

export function getApprovalStats(category: string, windowDays = 30): ApprovalStats {
  const db = getDb();
  const rows = db.prepare(`
    SELECT action, COUNT(*) AS count
    FROM feedback_log
    WHERE category = ?
      AND created_at >= datetime('now', ?)
      AND action IN ('approved', 'rejected', 'edited')
    GROUP BY action
  `).all(category, `-${Math.max(1, Math.floor(windowDays))} days`) as Array<{
    action: FeedbackAction;
    count: number;
  }>;

  const counts = new Map(rows.map((row) => [row.action, row.count]));
  const approved = counts.get("approved") ?? 0;
  const rejected = counts.get("rejected") ?? 0;
  const edited = counts.get("edited") ?? 0;
  const total = approved + rejected + edited;

  return {
    approved,
    rejected,
    edited,
    total,
    approvalRate: total > 0 ? clamp(approved / total, 0, 1) : 0,
  };
}

export function getLearningStats(windowDays = 30): LearningStats {
  const db = getDb();
  const rows = db.prepare(`
    SELECT category, action, COUNT(*) AS count
    FROM feedback_log
    WHERE created_at >= datetime('now', ?)
    GROUP BY category, action
    ORDER BY category, action
  `).all(`-${Math.max(1, Math.floor(windowDays))} days`) as Array<{
    category: string;
    action: FeedbackAction;
    count: number;
  }>;

  const categories: Record<string, LearningCategoryStats> = {};
  for (const row of rows) {
    if (!categories[row.category]) {
      categories[row.category] = {
        approved: 0,
        rejected: 0,
        edited: 0,
        expanded: 0,
        dismissed: 0,
        ignored: 0,
        total: 0,
        approvalRate: 0,
        engagementRate: 0,
      };
    }

    const bucket = categories[row.category];
    bucket[row.action] = row.count;
  }

  for (const stats of Object.values(categories)) {
    stats.total = stats.approved + stats.rejected + stats.edited + stats.expanded + stats.dismissed + stats.ignored;
    const approvalTotal = stats.approved + stats.rejected + stats.edited;
    const engagementTotal = stats.expanded + stats.dismissed + stats.ignored;
    stats.approvalRate = approvalTotal > 0 ? clamp(stats.approved / approvalTotal, 0, 1) : 0;
    stats.engagementRate = engagementTotal > 0 ? clamp(stats.expanded / engagementTotal, 0, 1) : 0;
  }

  const result: LearningStats = {
    windowDays,
    computedAt: new Date().toISOString(),
    categories,
  };
  setState("learning_stats", JSON.stringify(result));
  return result;
}
