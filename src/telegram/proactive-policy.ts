import { deleteState, getState, setState } from "../store/db.js";

const DAILY_PROACTIVE_BUDGET = 10;
const BUDGET_STATE_KEY = "telegram_proactive_budget";

export interface ProactiveMessagePolicyOptions {
  category?: string;
  userInitiated?: boolean;
  budgetExempt?: boolean;
  qualityGateExempt?: boolean;
  now?: Date;
}

type ProactiveBudgetState = {
  date: string;
  count: number;
};

const ACTIONABLE_CATEGORIES = new Set([
  "commitment nudge",
  "context update",
  "meeting prep",
  "relationship alert",
  "workflow error",
]);

const NON_ACTIONABLE_PATTERNS = [
  /\bi(?:'| a)m back online\b/i,
  /\brestarting\b/i,
  /\bcontext refresh complete\b/i,
  /\bgraph refresh\b.*\b(completed|complete|updated)\b/i,
  /\bgraph cache\b.*\b(updated|refreshed)\b/i,
  /\brelationship health refresh completed\b/i,
  /\bvault health check completed successfully\b/i,
  /\binternal status\b/i,
  /\b0 new notes\b/i,
  /\bnext meeting ends at\b/i,
  /\bnothing new to report\b/i,
  /\bno (?:new |meaningful )?(?:inbox delta|task sync delta|follow-?through delta|meeting prep delta)\b/i,
  /\bpicture is (?:materially )?(?:unchanged|steady)\b/i,
  /\bday is steady\b/i,
  /\bno daily summary to send\b/i,
];

const ACTIONABLE_PATTERNS = [
  /⚠️|\berror\b|\bfailed\b|\bfailure\b|\bdegraded\b|\bstuck\b|\brecovered\b|\battention\b|\bneeds attention\b/i,
  /\bnew (?:meeting|task|tasks|email|emails)\b/i,
  /\b(created|flagged|drafted|queued|staged)\b.*\b(task|tasks|email|emails|note|notes|proposal|proposals)\b/i,
  /\b(commitment|commitments|deadline|stale work|aging work|overdue|at risk)\b/i,
  /\bmeeting prep\b|\bmeeting prepared\b/i,
  /\bhigh importance\b|\bcancelled meeting\b|\bcontext update\b/i,
  /\breview\b.*\b(action|thumbs)\b|\bthumbs-up\b|\bthumbs-down\b/i,
  /\bmorning brief\b|\bdaily summary\b|\bemail highlights\b|\brisk flags\b|\bopen items\b/i,
];

function getLocalDateKey(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeText(text: string): string {
  return text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function readBudgetState(now = new Date()): ProactiveBudgetState {
  const today = getLocalDateKey(now);
  const raw = getState(BUDGET_STATE_KEY);
  if (!raw) {
    return { date: today, count: 0 };
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ProactiveBudgetState>;
    if (parsed.date === today && Number.isFinite(parsed.count)) {
      return {
        date: today,
        count: Math.max(0, Math.floor(parsed.count ?? 0)),
      };
    }
  } catch {
    // Ignore malformed persisted state and reset below.
  }

  return { date: today, count: 0 };
}

function writeBudgetState(state: ProactiveBudgetState): void {
  setState(BUDGET_STATE_KEY, JSON.stringify(state));
}

export function resetProactiveMessageBudgetForTests(): void {
  deleteState(BUDGET_STATE_KEY);
}

export function isActionableProactiveMessage(
  text: string,
  options: ProactiveMessagePolicyOptions = {},
): boolean {
  if (options.qualityGateExempt) {
    return true;
  }

  const normalized = normalizeText(text);
  if (!normalized) {
    return false;
  }

  if (NON_ACTIONABLE_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return false;
  }

  const normalizedCategory = options.category?.trim().toLowerCase();
  if (normalizedCategory && ACTIONABLE_CATEGORIES.has(normalizedCategory)) {
    return true;
  }

  if (ACTIONABLE_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return true;
  }

  const hasStructuredSummary = /[\n•]/.test(text) || /\b\d+\./.test(normalized);
  const hasWorkSignals = /\b(meeting|meetings|email|emails|task|tasks|risk|risks|commitment|commitments|deadline|brief)\b/i
    .test(normalized);
  return hasStructuredSummary && hasWorkSignals;
}

export function shouldQueueProactiveMessage(
  text: string,
  options: ProactiveMessagePolicyOptions = {},
): { allowed: boolean; reason?: string } {
  if (isActionableProactiveMessage(text, options)) {
    return { allowed: true };
  }
  return { allowed: false, reason: "message is not actionable" };
}

export function approveProactiveMessageSend(
  text: string,
  options: ProactiveMessagePolicyOptions = {},
): { allowed: boolean; reason?: string; remainingBudget?: number } {
  if (!isActionableProactiveMessage(text, options)) {
    return { allowed: false, reason: "message is not actionable" };
  }

  if (options.userInitiated || options.budgetExempt) {
    return { allowed: true };
  }

  const state = readBudgetState(options.now);
  if (state.count >= DAILY_PROACTIVE_BUDGET) {
    return { allowed: false, reason: `daily proactive budget exhausted (${DAILY_PROACTIVE_BUDGET})`, remainingBudget: 0 };
  }

  const nextState: ProactiveBudgetState = {
    date: state.date,
    count: state.count + 1,
  };
  writeBudgetState(nextState);
  return {
    allowed: true,
    remainingBudget: DAILY_PROACTIVE_BUDGET - nextState.count,
  };
}
