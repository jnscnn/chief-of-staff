import { getDb, getState, setState } from "./db.js";
import { storeReflection } from "./session-reflections.js";

export const ACTION_REVIEW_VERDICTS = ["correct", "wrong"] as const;

export type ActionReviewVerdict = typeof ACTION_REVIEW_VERDICTS[number];

export interface ActionLogEntry {
  id: number;
  type: string;
  description: string;
  entityId: string | null;
  sourceContext: string | null;
  createdAt: string;
}

export interface ActionReviewVerdictRecord {
  id: number;
  actionId: number;
  verdict: ActionReviewVerdict;
  feedbackText: string | null;
  createdAt: string;
}

export interface WrongActionFeedbackEntry {
  actionId: number;
  actionType: string;
  description: string;
  feedbackText: string | null;
  createdAt: string;
}

export interface PendingActionReviewState {
  messageId: number | null;
  actionIds: number[];
  createdAt: string;
}

const PENDING_ACTION_REVIEW_STATE_KEY = "daily_action_review_pending";

function normalizeText(value?: string | null): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > 0 ? normalized : null;
}

function mapActionRow(row: {
  id: number;
  type: string;
  description: string;
  entity_id: string | null;
  source_context: string | null;
  created_at: string;
}): ActionLogEntry {
  return {
    id: row.id,
    type: row.type,
    description: row.description,
    entityId: row.entity_id,
    sourceContext: row.source_context,
    createdAt: row.created_at,
  };
}

function getActionById(actionId: number): ActionLogEntry | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT id, type, description, entity_id, source_context, created_at
    FROM autonomous_action_log
    WHERE id = ?
    LIMIT 1
  `).get(actionId) as {
    id: number;
    type: string;
    description: string;
    entity_id: string | null;
    source_context: string | null;
    created_at: string;
  } | undefined;

  return row ? mapActionRow(row) : null;
}

function formatWrongVerdictReflection(action: ActionLogEntry, feedbackText?: string | null): string {
  const actionType = action.type.replaceAll("_", " ");
  const feedback = normalizeText(feedbackText);
  return feedback
    ? `Jonas corrected an autonomous ${actionType} action: ${action.description}. Correction: ${feedback}`
    : `Jonas marked an autonomous ${actionType} action wrong: ${action.description}`;
}

export function logAutonomousAction(
  type: string,
  description: string,
  entityId?: string | null,
  sourceContext?: string | null,
): ActionLogEntry {
  const normalizedType = normalizeText(type);
  const normalizedDescription = normalizeText(description);
  if (!normalizedType) {
    throw new Error("Autonomous action type is required.");
  }
  if (!normalizedDescription) {
    throw new Error("Autonomous action description is required.");
  }

  const db = getDb();
  const result = db.prepare(`
    INSERT INTO autonomous_action_log (type, description, entity_id, source_context)
    VALUES (?, ?, ?, ?)
  `).run(
    normalizedType,
    normalizedDescription,
    normalizeText(entityId),
    normalizeText(sourceContext),
  );

  const action = getActionById(Number(result.lastInsertRowid));
  if (!action) {
    throw new Error("Autonomous action write succeeded but could not be reloaded.");
  }
  return action;
}

export function getUnreviewedActions(since: Date): ActionLogEntry[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      action.id,
      action.type,
      action.description,
      action.entity_id,
      action.source_context,
      action.created_at
    FROM autonomous_action_log action
    LEFT JOIN action_review_verdicts verdict
      ON verdict.action_id = action.id
    WHERE datetime(action.created_at) >= datetime(?)
      AND verdict.id IS NULL
    ORDER BY datetime(action.created_at) ASC, action.id ASC
  `).all(since.toISOString()) as Array<{
    id: number;
    type: string;
    description: string;
    entity_id: string | null;
    source_context: string | null;
    created_at: string;
  }>;

  return rows.map(mapActionRow);
}

export function listRecentActions(limit = 10): ActionLogEntry[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT id, type, description, entity_id, source_context, created_at
    FROM autonomous_action_log
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(Math.max(1, Math.min(limit, 50))) as Array<{
    id: number;
    type: string;
    description: string;
    entity_id: string | null;
    source_context: string | null;
    created_at: string;
  }>;

  return rows.map(mapActionRow);
}

export function recordActionVerdict(
  actionId: number,
  verdict: ActionReviewVerdict,
  feedbackText?: string | null,
): ActionReviewVerdictRecord {
  if (!ACTION_REVIEW_VERDICTS.includes(verdict)) {
    throw new Error(`Unsupported action verdict '${verdict}'.`);
  }

  const action = getActionById(actionId);
  if (!action) {
    throw new Error(`Autonomous action #${actionId} was not found.`);
  }

  const normalizedFeedback = normalizeText(feedbackText);
  const db = getDb();
  db.prepare(`
    INSERT INTO action_review_verdicts (action_id, verdict, feedback_text, created_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(action_id) DO UPDATE SET
      verdict = excluded.verdict,
      feedback_text = excluded.feedback_text,
      created_at = CURRENT_TIMESTAMP
  `).run(actionId, verdict, normalizedFeedback);

  if (verdict === "wrong") {
    storeReflection({
      workflowSlug: "daily-action-review",
      reflectionType: "judgment",
      content: formatWrongVerdictReflection(action, normalizedFeedback),
      confidence: 0.95,
      entityIds: action.entityId ? [action.entityId] : undefined,
    });
  }

  const row = db.prepare(`
    SELECT id, action_id, verdict, feedback_text, created_at
    FROM action_review_verdicts
    WHERE action_id = ?
    LIMIT 1
  `).get(actionId) as {
    id: number;
    action_id: number;
    verdict: ActionReviewVerdict;
    feedback_text: string | null;
    created_at: string;
  } | undefined;

  if (!row) {
    throw new Error("Action verdict write succeeded but could not be reloaded.");
  }

  return {
    id: row.id,
    actionId: row.action_id,
    verdict: row.verdict,
    feedbackText: row.feedback_text,
    createdAt: row.created_at,
  };
}

export function getRecentWrongActionFeedback(limit = 5): WrongActionFeedbackEntry[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      action.id AS action_id,
      action.type,
      action.description,
      verdict.feedback_text,
      verdict.created_at
    FROM action_review_verdicts verdict
    JOIN autonomous_action_log action
      ON action.id = verdict.action_id
    WHERE verdict.verdict = 'wrong'
    ORDER BY verdict.created_at DESC, verdict.id DESC
    LIMIT ?
  `).all(Math.max(1, Math.min(limit, 50))) as Array<{
    action_id: number;
    type: string;
    description: string;
    feedback_text: string | null;
    created_at: string;
  }>;

  return rows.map((row) => ({
    actionId: row.action_id,
    actionType: row.type,
    description: row.description,
    feedbackText: row.feedback_text,
    createdAt: row.created_at,
  }));
}

export function savePendingActionReviewState(state: PendingActionReviewState): void {
  const actionIds = Array.from(new Set(state.actionIds.filter((value) => Number.isInteger(value) && value > 0)));
  if (actionIds.length === 0) {
    clearPendingActionReviewState();
    return;
  }

  setState(PENDING_ACTION_REVIEW_STATE_KEY, JSON.stringify({
    messageId: typeof state.messageId === "number" && Number.isInteger(state.messageId) ? state.messageId : null,
    actionIds,
    createdAt: state.createdAt,
  }));
}

export function getPendingActionReviewState(opts?: {
  messageId?: number | null;
  maxAgeHours?: number;
}): PendingActionReviewState | null {
  const raw = getState(PENDING_ACTION_REVIEW_STATE_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<PendingActionReviewState>;
    const actionIds = Array.isArray(parsed.actionIds)
      ? parsed.actionIds.filter((value): value is number => Number.isInteger(value) && value > 0)
      : [];
    if (actionIds.length === 0 || typeof parsed.createdAt !== "string") {
      return null;
    }

    const createdMs = Date.parse(parsed.createdAt);
    const maxAgeHours = Math.max(1, Math.floor(opts?.maxAgeHours ?? 72));
    if (Number.isFinite(createdMs) && (Date.now() - createdMs) > maxAgeHours * 60 * 60 * 1000) {
      clearPendingActionReviewState();
      return null;
    }

    const state: PendingActionReviewState = {
      messageId: typeof parsed.messageId === "number" && Number.isInteger(parsed.messageId) ? parsed.messageId : null,
      actionIds,
      createdAt: parsed.createdAt,
    };

    if (typeof opts?.messageId === "number" && state.messageId !== null && state.messageId !== opts.messageId) {
      return null;
    }

    return state;
  } catch {
    return null;
  }
}

export function clearPendingActionReviewState(): void {
  setState(PENDING_ACTION_REVIEW_STATE_KEY, "");
}

export function getPendingActionReviewProgress(state: PendingActionReviewState): {
  reviewed: number;
  total: number;
} {
  const actionIds = Array.from(new Set(state.actionIds.filter((value) => Number.isInteger(value) && value > 0)));
  if (actionIds.length === 0) {
    return { reviewed: 0, total: 0 };
  }

  const placeholders = actionIds.map(() => "?").join(", ");
  const db = getDb();
  const row = db.prepare(`
    SELECT COUNT(*) AS reviewed
    FROM action_review_verdicts
    WHERE action_id IN (${placeholders})
  `).get(...actionIds) as { reviewed: number } | undefined;

  return {
    reviewed: row?.reviewed ?? 0,
    total: actionIds.length,
  };
}
