import {
  WORKFLOW_RUN_STATUSES,
  type WorkflowRunRecord,
  type WorkflowRunStatus,
} from "../store/db.js";
import { humanizeBackgroundNotification, humanizeReadableText } from "../humanize.js";

const STACK_TRACE_LINE_PATTERN = /^\s*at\s+(?:async\s+)?[\w$.<>\[\]]+/;
const NOISY_LINE_PATTERNS = [
  /^```/,
  /^node:\w+/i,
  /^npm ERR!/i,
  /^Process exited with code/i,
  /^Exit code:/i,
] as const;

export interface WorkflowRunListFilters {
  status?: WorkflowRunStatus;
  workflowSlug?: string;
  limit?: number;
}

export type WorkflowRunListScope = "recent" | "status" | "workflow";

export type WorkflowRunCommand =
  | { kind: "detail"; runId: number }
  | { kind: "list"; scope: WorkflowRunListScope; filters: Required<Pick<WorkflowRunListFilters, "limit">> & WorkflowRunListFilters };

interface WorkflowRunTextOptions {
  kind?: "result" | "error";
  workflowSlug?: string;
  maxLength?: number;
  maxLines?: number;
  singleLine?: boolean;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function truncateText(text: string, maxLength: number): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  const slice = normalized.slice(0, Math.max(0, maxLength - 1));
  const splitAt = Math.max(slice.lastIndexOf("\n"), slice.lastIndexOf(" "));
  const cutoff = splitAt >= Math.floor(maxLength * 0.6) ? splitAt : slice.length;
  return `${slice.slice(0, cutoff).trimEnd()}…`;
}

function dedupeLines(lines: string[]): string[] {
  const deduped: string[] = [];
  for (const line of lines) {
    if (deduped[deduped.length - 1] !== line) {
      deduped.push(line);
    }
  }
  return deduped;
}

function compactWorkflowRunText(
  text: string,
  options: { singleLine: boolean; maxLines: number },
): string {
  const filtered = dedupeLines(
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .filter((line) => !STACK_TRACE_LINE_PATTERN.test(line))
      .filter((line) => !NOISY_LINE_PATTERNS.some((pattern) => pattern.test(line))),
  );

  if (filtered.length === 0) {
    return "";
  }

  const slice = filtered.slice(0, options.maxLines);
  return options.singleLine ? slice.join(" · ") : slice.join("\n");
}

export function parseWorkflowRunStatus(value: unknown): WorkflowRunStatus | undefined {
  if (typeof value !== "string" || value.trim().length === 0) {
    return undefined;
  }

  const normalized = value.trim().toLowerCase();
  return WORKFLOW_RUN_STATUSES.includes(normalized as WorkflowRunStatus)
    ? (normalized as WorkflowRunStatus)
    : undefined;
}

export function parseWorkflowRunId(value?: string | null): number | null {
  const normalized = value?.trim();
  if (!normalized || !/^[1-9]\d*$/.test(normalized)) {
    return null;
  }
  return Number(normalized);
}

export function parseWorkflowRunCommand(
  input?: string,
  options: { defaultLimit?: number } = {},
): WorkflowRunCommand | null {
  const limit = clampNumber(options.defaultLimit ?? 8, 1, 100);
  const trimmed = input?.trim() ?? "";

  if (!trimmed) {
    return {
      kind: "list",
      scope: "recent",
      filters: { limit },
    };
  }

  const parts = trimmed.split(/\s+/);
  const first = parts[0]?.toLowerCase();
  if (!first) {
    return {
      kind: "list",
      scope: "recent",
      filters: { limit },
    };
  }

  const directId = parseWorkflowRunId(first);
  if (directId !== null) {
    return { kind: "detail", runId: directId };
  }

  if ((first === "show" || first === "detail") && parts.length >= 2) {
    const runId = parseWorkflowRunId(parts[1]);
    return runId === null ? null : { kind: "detail", runId };
  }

  if (first === "recent") {
    return {
      kind: "list",
      scope: "recent",
      filters: { limit },
    };
  }

  const status = parseWorkflowRunStatus(first);
  if (status) {
    return {
      kind: "list",
      scope: "status",
      filters: { status, limit },
    };
  }

  if (first === "workflow") {
    const workflowSlug = parts.slice(1).join(" ").trim();
    if (!workflowSlug) {
      return null;
    }
    return {
      kind: "list",
      scope: "workflow",
      filters: { workflowSlug, limit },
    };
  }

  return parts.length === 1
    ? {
      kind: "list",
      scope: "workflow",
      filters: { workflowSlug: trimmed, limit },
    }
    : null;
}

export function formatWorkflowRunStatusText(status: WorkflowRunStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
  }
}

export function describeWorkflowRunList(filters: WorkflowRunListFilters): string {
  if (filters.workflowSlug) {
    return `Workflow history · ${filters.workflowSlug}`;
  }
  if (filters.status) {
    return `${formatWorkflowRunStatusText(filters.status)} runs`;
  }
  return "Recent workflow runs";
}

export function summarizeWorkflowRunText(
  text: string | null | undefined,
  options: WorkflowRunTextOptions = {},
): string | undefined {
  const normalized = text?.trim();
  if (!normalized) {
    return undefined;
  }

  const singleLine = options.singleLine ?? true;
  const maxLines = clampNumber(options.maxLines ?? (singleLine ? 2 : 4), 1, 8);
  const maxLength = clampNumber(options.maxLength ?? (singleLine ? 140 : 420), 40, 2_000);
  const kind = options.kind ?? "result";

  const humanized = kind === "error"
    ? humanizeBackgroundNotification(normalized, { slug: options.workflowSlug })
      ?? humanizeReadableText(normalized, { variant: "notification", singleLine })
    : humanizeReadableText(normalized, { variant: "notification", singleLine });

  const compacted = compactWorkflowRunText(humanized, { singleLine, maxLines });
  if (!compacted) {
    return undefined;
  }

  return truncateText(compacted, maxLength);
}

export function getWorkflowRunOutcomePreview(
  run: WorkflowRunRecord,
  options: { maxLength?: number; singleLine?: boolean } = {},
): { label: "Result" | "Error" | "Status"; text: string } | undefined {
  if (run.status === "failed") {
    const text = summarizeWorkflowRunText(run.errorMessage, {
      kind: "error",
      workflowSlug: run.workflowSlug,
      maxLength: options.maxLength,
      singleLine: options.singleLine,
    });
    return text
      ? { label: "Error", text }
      : { label: "Status", text: "Failed with no recorded error summary." };
  }

  if (run.status === "completed") {
    const text = summarizeWorkflowRunText(run.resultSummary, {
      kind: "result",
      workflowSlug: run.workflowSlug,
      maxLength: options.maxLength,
      singleLine: options.singleLine,
    });
    return text
      ? { label: "Result", text }
      : { label: "Status", text: "Completed with no recorded result summary." };
  }

  if (run.status === "running") {
    return {
      label: "Status",
      text: run.startedAt ? `Started ${run.startedAt}` : "Run in progress.",
    };
  }

  if (run.scheduledFor) {
    return {
      label: "Status",
      text: `Scheduled for ${run.scheduledFor}`,
    };
  }

  return {
    label: "Status",
    text: "Queued but not started yet.",
  };
}

export function formatWorkflowRunListTimestamp(run: WorkflowRunRecord): string {
  if (run.completedAt) {
    return `completed ${run.completedAt}`;
  }
  if (run.startedAt) {
    return `started ${run.startedAt}`;
  }
  if (run.scheduledFor) {
    return `scheduled ${run.scheduledFor}`;
  }
  return `created ${run.createdAt}`;
}
