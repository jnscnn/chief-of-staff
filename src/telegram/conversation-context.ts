import { randomUUID } from "node:crypto";
import { getDb } from "../store/db.js";

const SESSION_INACTIVITY_MS = 30 * 60 * 1000;
const LAST_ACTION_WINDOW_MS = 5 * 60 * 1000;
const MAX_TURNS = 10;
const MAX_TURN_LENGTH = 500;
const MAX_CONTEXT_LENGTH = 5000;

export interface ConversationTurn {
  role: "user" | "assistant";
  text: string;
  timestamp: number;
  intent?: string;
  entities?: Record<string, string>;
}

export interface LastAction {
  type: "proposal_approve" | "proposal_reject" | "task_done" | "task_snooze";
  entityId: string;
  timestamp: number;
  reversible: boolean;
}

export interface ConversationSession {
  id: string;
  turns: ConversationTurn[];
  startedAt: number;
  lastActivityAt: number;
  lastAction?: LastAction;
}

interface TelegramSessionRow {
  session_id: string;
  turns_json: string;
  started_at: string;
  last_activity_at: string;
}

interface StoredSessionPayload {
  turns: ConversationTurn[];
  lastAction?: LastAction;
}

function now(): number {
  return Date.now();
}

function truncateText(text: string, maxLength = MAX_TURN_LENGTH): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

function normalizeTurn(turn: ConversationTurn): ConversationTurn {
  return {
    ...turn,
    text: truncateText(turn.text),
  };
}

function parsePayload(turnsJson: string): StoredSessionPayload {
  try {
    const parsed = JSON.parse(turnsJson) as unknown;
    if (Array.isArray(parsed)) {
      return {
        turns: parsed.filter((item): item is ConversationTurn =>
          item != null
          && typeof item === "object"
          && ("role" in item)
          && ("text" in item)
          && ("timestamp" in item)
        ).map((turn) => normalizeTurn(turn)),
      };
    }

    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const payload = parsed as Partial<StoredSessionPayload>;
      return {
        turns: Array.isArray(payload.turns)
          ? payload.turns.map((turn) => normalizeTurn(turn))
          : [],
        lastAction: payload.lastAction,
      };
    }
  } catch {
    // Ignore corrupt payloads and reset the session in memory.
  }

  return { turns: [] };
}

function serializePayload(session: ConversationSession): string {
  return JSON.stringify({
    turns: session.turns.map((turn) => normalizeTurn(turn)),
    lastAction: session.lastAction,
  });
}

function createSession(): ConversationSession {
  const timestamp = now();
  return {
    id: randomUUID(),
    turns: [],
    startedAt: timestamp,
    lastActivityAt: timestamp,
  };
}

function hydrateSession(row: TelegramSessionRow): ConversationSession {
  const payload = parsePayload(row.turns_json);
  return {
    id: row.session_id,
    turns: payload.turns.slice(-MAX_TURNS),
    startedAt: Number.isFinite(Date.parse(row.started_at)) ? Date.parse(row.started_at) : now(),
    lastActivityAt: Number.isFinite(Date.parse(row.last_activity_at)) ? Date.parse(row.last_activity_at) : now(),
    ...(payload.lastAction ? { lastAction: payload.lastAction } : {}),
  };
}

function persistSession(chatId: number, session: ConversationSession): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO telegram_sessions (chat_id, session_id, turns_json, started_at, last_activity_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(chat_id) DO UPDATE SET
      session_id = excluded.session_id,
      turns_json = excluded.turns_json,
      started_at = excluded.started_at,
      last_activity_at = excluded.last_activity_at
  `).run(
    chatId,
    session.id,
    serializePayload(session),
    new Date(session.startedAt).toISOString(),
    new Date(session.lastActivityAt).toISOString(),
  );
}

function loadSession(chatId: number): ConversationSession | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT session_id, turns_json, started_at, last_activity_at
    FROM telegram_sessions
    WHERE chat_id = ?
    LIMIT 1
  `).get(chatId) as TelegramSessionRow | undefined;

  return row ? hydrateSession(row) : null;
}

function relativeLabel(timestamp: number): string {
  const diffMs = Math.max(0, now() - timestamp);
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 30) {
    return "just now";
  }

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }

  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function getOrCreateSession(chatId: number): ConversationSession {
  const existing = loadSession(chatId);
  if (!existing) {
    const created = createSession();
    persistSession(chatId, created);
    return created;
  }

  if (now() - existing.lastActivityAt > SESSION_INACTIVITY_MS) {
    const refreshed = createSession();
    persistSession(chatId, refreshed);
    return refreshed;
  }

  return existing;
}

export function addTurn(chatId: number, turn: ConversationTurn): void {
  const session = getOrCreateSession(chatId);
  session.turns = [...session.turns, normalizeTurn({ ...turn, timestamp: turn.timestamp || now() })].slice(-MAX_TURNS);
  session.lastActivityAt = now();
  persistSession(chatId, session);
}

export function setLastAction(chatId: number, action: LastAction): void {
  const session = getOrCreateSession(chatId);
  session.lastAction = {
    ...action,
    timestamp: action.timestamp || now(),
  };
  session.lastActivityAt = now();
  persistSession(chatId, session);
}

export function getLastAction(chatId: number): LastAction | null {
  const session = loadSession(chatId);
  if (!session?.lastAction) {
    return null;
  }

  if (now() - session.lastAction.timestamp > LAST_ACTION_WINDOW_MS) {
    delete session.lastAction;
    persistSession(chatId, session);
    return null;
  }

  return session.lastAction;
}

export function getSessionContext(chatId: number): string {
  const session = loadSession(chatId);
  if (!session || session.turns.length < 2) {
    return "";
  }

  const lines = session.turns.map((turn) => {
    const speaker = turn.role === "user" ? "User" : "Max";
    return `${speaker} (${relativeLabel(turn.timestamp)}): ${truncateText(turn.text)}`;
  });

  const blockLines = [...lines];
  let block = `<recent_conversation>\n${blockLines.join("\n")}\n</recent_conversation>`;
  while (block.length > MAX_CONTEXT_LENGTH && blockLines.length > 2) {
    blockLines.shift();
    block = `<recent_conversation>\n${blockLines.join("\n")}\n</recent_conversation>`;
  }

  return block;
}

export function clearSession(chatId: number): void {
  const db = getDb();
  db.prepare(`DELETE FROM telegram_sessions WHERE chat_id = ?`).run(chatId);
}
