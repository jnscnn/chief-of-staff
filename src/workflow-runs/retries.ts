export const WORKFLOW_RETRY_DELAYS_MS = [5_000, 15_000] as const;
export const WORKFLOW_MAX_ATTEMPTS = WORKFLOW_RETRY_DELAYS_MS.length + 1;
export const SCHEDULED_WORKFLOW_RETRY_BASE_MS = 30_000;
export const SCHEDULED_WORKFLOW_RETRY_MAX_MS = 15 * 60_000;
export const SCHEDULED_WORKFLOW_DEGRADED_FAILURE_THRESHOLD = 3;
export const SCHEDULED_WORKFLOW_FAILURE_WINDOW_MS = 2 * 60 * 60_000;

export interface WorkflowRetryDecision {
  retry: boolean;
  delayMs?: number;
}

export function isWorkflowRetryableError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return /timeout|timed out|disconnect|connection|EPIPE|ECONNRESET|ECONNREFUSED|socket|closed|ENOENT|spawn|not found|expired|stale/i.test(text);
}

export function getWorkflowRetryDecision(attempt: number, totalAttempts = WORKFLOW_MAX_ATTEMPTS): WorkflowRetryDecision {
  if (attempt >= totalAttempts) {
    return { retry: false };
  }

  const delayMs = WORKFLOW_RETRY_DELAYS_MS[Math.min(attempt - 1, WORKFLOW_RETRY_DELAYS_MS.length - 1)];
  return { retry: true, delayMs };
}

export function formatWorkflowRetryLine(args: {
  attempt: number;
  totalAttempts?: number;
  reason: string;
  delayMs?: number;
  recovered?: boolean;
}): string {
  const totalAttempts = args.totalAttempts ?? WORKFLOW_MAX_ATTEMPTS;
  const normalizedReason = args.reason.trim();
  if (args.recovered) {
    return `Attempt ${args.attempt}/${totalAttempts} recovered. ${normalizedReason}`;
  }
  if (typeof args.delayMs === "number" && Number.isFinite(args.delayMs) && args.delayMs > 0) {
    const seconds = args.delayMs / 1_000;
    return `Attempt ${args.attempt}/${totalAttempts} failed. ${normalizedReason} Retrying in ${seconds}s.`;
  }
  return `Attempt ${args.attempt}/${totalAttempts} failed. ${normalizedReason}`;
}

export function summarizeWorkflowRetryLines(lines: readonly string[]): string | undefined {
  const normalized = lines
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return normalized.length > 0 ? normalized.join("\n") : undefined;
}

export function getScheduledWorkflowRetryDelayMs(
  failureCount: number,
  random: () => number = Math.random,
): number {
  const normalizedFailureCount = Math.max(1, Math.floor(failureCount));
  const exponent = normalizedFailureCount - 1;
  const baseDelay = Math.min(
    SCHEDULED_WORKFLOW_RETRY_MAX_MS,
    SCHEDULED_WORKFLOW_RETRY_BASE_MS * (2 ** exponent),
  );
  const jitterRatio = (random() * 0.4) - 0.2;
  const jitteredDelay = Math.round(baseDelay * (1 + jitterRatio));
  return Math.max(SCHEDULED_WORKFLOW_RETRY_BASE_MS, Math.min(SCHEDULED_WORKFLOW_RETRY_MAX_MS, jitteredDelay));
}
