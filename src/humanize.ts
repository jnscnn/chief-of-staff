import {
  formatTelegramMessage,
  toTelegramHtml,
  toTelegramText,
  type TelegramFormattedChunk,
} from "./telegram/formatter.js";

export type HumanizeTextVariant = "message" | "notification" | "proposal-title" | "proposal-body";

export interface HumanizeTextOptions {
  variant?: HumanizeTextVariant;
  singleLine?: boolean;
}

export interface HumanizedTelegramContent {
  raw: string;
  formatted: string;
  fallback: string;
}

export interface BackgroundNotificationContext {
  slug?: string;
  workerName?: string;
  userFacingWorkerCompletion?: boolean;
}

export const HUMANIZE_BANNED_TERMS = [
  "MCP",
  "WorkIQ",
  "SQLite",
  "entity catalog",
  "workflow run",
  "daemon",
  "orchestrator",
  "Playwright",
  "canonical ID",
  "fingerprint",
] as const;

type ProtectedSegment = {
  token: string;
  value: string;
};

const PROTECTED_PATTERNS = [
  /```[\s\S]*?```/g,
  /`[^`\n]+`/g,
  /<(payload_json|details|decision_note|result_note)>[\s\S]*?<\/\1>/gi,
  /https?:\/\/[^\s<>()]+/g,
] as const;

const GENERIC_TRAILING_PATTERNS = [
  /\n?\s*I hope this helps!?[\s\n]*$/i,
  /\n?\s*Let me know if you'd like(?: me)? to [^\n.?!]+[.?!]?[\s\n]*$/i,
  /\n?\s*Let me know if you want [^\n.?!]+[.?!]?[\s\n]*$/i,
  /\n?\s*Happy to help\.?[\s\n]*$/i,
] as const;

const PHRASE_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bIn order to\b/g, "To"],
  [/\bDue to the fact that\b/g, "Because"],
  [/\bAt this point in time\b/g, "Now"],
  [/\bIn the event that\b/g, "If"],
  [/\bIt is important to note that\b/g, ""],
  [/\bIt should be noted that\b/g, ""],
  [/\bThe system has the ability to\b/g, "The system can"],
  [/\bhas the ability to\b/g, "can"],
  [/\bAdditionally,\s*/g, "Also, "],
  [/\bFurthermore,\s*/g, "Also, "],
  [/\bMoreover,\s*/g, "Also, "],
  [/\bIn conclusion,\s*/g, ""],
  [/\bMoving forward,\s*/g, "Next, "],
  [/\bdelve into\b/gi, "look into"],
  [/\balign with\b/gi, "match"],
  [/\butilize\b/gi, "use"],
  [/\bleverage\b/gi, "use"],
  [/\bserves as\b/gi, "is"],
  [/\bstands as\b/gi, "is"],
  [/\bboasts\b/gi, "has"],
  [/\bfosters?\b/gi, "supports"],
  [/\bfacilitates?\b/gi, "helps"],
] as const;

const USER_FACING_TERM_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bworkflow runs?\b/gi, "background task"],
  [/\bdaemons?\b/gi, "Max"],
  [/\borchestrators?\b/gi, "Max"],
  [/\bentity catalog\b[:\s-]*/gi, ""],
  [/\bMCP\b/gi, "tool connection"],
  [/\bWorkIQ\b/gi, "work signals"],
  [/\bSQLite\b/gi, "database"],
  [/\bPlaywright\b/gi, "browser automation"],
  [/\bcanonical ID\b/gi, "ID"],
  [/\bfingerprint\b/gi, "change check"],
] as const;

function applyReplacementCasing(source: string, replacement: string): string {
  if (!replacement) {
    return replacement;
  }
  if (source.toUpperCase() === source) {
    return replacement.toUpperCase();
  }
  if (source[0] && source[0] === source[0].toUpperCase()) {
    return `${replacement[0]?.toUpperCase() ?? ""}${replacement.slice(1)}`;
  }
  return replacement;
}

function protectSegments(text: string): { text: string; segments: ProtectedSegment[] } {
  const segments: ProtectedSegment[] = [];
  let output = text;

  for (const pattern of PROTECTED_PATTERNS) {
    output = output.replace(pattern, (match) => {
      const token = `\u0000MAX_HUMANIZE_${segments.length}\u0000`;
      segments.push({ token, value: match });
      return token;
    });
  }

  return { text: output, segments };
}

function restoreSegments(text: string, segments: ProtectedSegment[]): string {
  let output = text;
  for (const segment of segments) {
    output = output.replaceAll(segment.token, segment.value);
  }
  return output;
}

function stripAssistantArtifacts(text: string): string {
  let output = text.trim();

  output = output.replace(
    /^(?:\s*(?:Great question!?|Of course!?|Certainly!?|Sure!?|Absolutely!?|You're absolutely right!?))+\s*/i,
    "",
  );
  output = output.replace(
    /^Here(?:'s| is)\s+(?:a\s+)?(?:quick|short|brief|concise)\s+(?:update|summary):\s*/i,
    "",
  );

  for (const pattern of GENERIC_TRAILING_PATTERNS) {
    output = output.replace(pattern, "");
  }

  return output.trim();
}

function applyPhraseReplacements(text: string): string {
  let output = text;

  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    output = output.replace(pattern, replacement);
  }

  output = output
    .replace(/[“”]/g, "\"")
    .replace(/[‘’]/g, "'")
    .replace(/\s+—\s+/g, ", ")
    .replace(/\s+–\s+/g, ", ")
    .replace(/([.!?])\s{2,}/g, "$1 ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n +/g, "\n");

  return output.trim();
}

export function sanitizeUserFacingText(text: string): string {
  let output = text.replace(/\r\n/g, "\n");

  for (const [pattern, replacement] of USER_FACING_TERM_REPLACEMENTS) {
    output = output.replace(pattern, (match) => applyReplacementCasing(match, replacement));
  }

  output = output
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([:;,.!?])\s*(?:[:;,.!?]\s*)+/g, "$1 ")
    .replace(/\n([,.;:!?])/g, "$1")
    .replace(/ {2,}/g, " ")
    .replace(/\n +/g, "\n")
    .trim();

  return output;
}

function finalizeHumanizedText(text: string, options: HumanizeTextOptions): string {
  const variant = options.variant ?? "message";
  let output = text;

  if (variant === "proposal-title" || options.singleLine) {
    output = output.replace(/\s*\n+\s*/g, " ").replace(/\s{2,}/g, " ").trim();
  }

  if (variant === "proposal-title") {
    output = output.replace(/[.!?]+$/g, "").trim();
  }

  return output.trim();
}

export function humanizeReadableText(text: string, options: HumanizeTextOptions = {}): string {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (normalized.length === 0) {
    return "";
  }

  const { text: protectedText, segments } = protectSegments(normalized);
  const stripped = stripAssistantArtifacts(protectedText);
  const rewritten = applyPhraseReplacements(stripped);
  const restored = restoreSegments(rewritten, segments);
  const sanitized = sanitizeUserFacingText(restored);
  return finalizeHumanizedText(sanitized, options);
}

export function humanizeProposalTitle(text: string): string {
  return humanizeReadableText(text, { variant: "proposal-title", singleLine: true });
}

export function humanizeProposalBody(text: string): string {
  return humanizeReadableText(text, { variant: "proposal-body" });
}

export function toHumanizedTelegramContent(
  text: string,
  options: HumanizeTextOptions = {},
): HumanizedTelegramContent {
  const raw = humanizeReadableText(text, options);
  return {
    raw,
    formatted: toTelegramHtml(raw),
    fallback: toTelegramText(raw),
  };
}

export function formatHumanizedTelegramMessage(
  text: string,
  footer?: string,
  options: HumanizeTextOptions = {},
): TelegramFormattedChunk[] {
  return formatTelegramMessage(humanizeReadableText(text, options), footer);
}

export function humanizeBackgroundNotification(
  text: string,
  context: BackgroundNotificationContext = {},
): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return undefined;
  }

  const withoutWorkerLabels = trimmed
    .replace(/\bworker\s+'[^']+'\s*/ig, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  const lower = withoutWorkerLabels.toLowerCase();
  const progressOnly =
    lower.includes("running in the background") && lower.includes("summarize the results");
  const retryOnly = lower.startsWith("retrying with a lighter pass");
  if (progressOnly || retryOnly) {
    return undefined;
  }

  const workflowKey = context.slug ?? context.workerName ?? "";
  const timeoutChatter =
    lower.includes("timed out after") ||
    lower.includes("worker timeout") ||
    lower.includes("workertimeout=") ||
    lower.includes("killed at exactly");
  const modelRetryChatter =
    lower.includes("failed to get response from the ai model") ||
    (lower.includes("execution failed") && lower.includes("last error: unknown error")) ||
    (lower.includes("retried") && lower.includes("unknown error"));
  const infraChatter =
    lower.includes("mcp startup") ||
    lower.includes("mcp servers") ||
    lower.includes("playwright/edge");

  if ((timeoutChatter || modelRetryChatter || infraChatter) && context.slug) {
    if (workflowKey.includes("task-hygiene") || workflowKey.includes("task-sync")) {
      return humanizeReadableText(
        modelRetryChatter
          ? "Task sync could not get a usable model response in the background, even after retrying. Ask me to debug it if you want the operational details."
          : "Task sync could not complete cleanly in the background. I'll retry later; ask me to debug it if you want the operational details.",
        { variant: "notification" },
      );
    }
    return humanizeReadableText(
      modelRetryChatter
        ? "A background workflow could not get a usable model response, even after retrying. Ask me to debug it if you want the operational details."
        : "A background workflow could not complete cleanly. I'll retry later; ask me to debug it if you want the operational details.",
      { variant: "notification" },
    );
  }

  if ((timeoutChatter || infraChatter) && context.workerName) {
    if (!context.userFacingWorkerCompletion) {
      return undefined;
    }
    return humanizeReadableText(
      "A background task hit an internal issue. Ask me to debug it if you want the operational details.",
      { variant: "notification" },
    );
  }

  if (timeoutChatter && !workflowKey) {
    return undefined;
  }

  const stripped = withoutWorkerLabels.replace(/^Scheduled workflow '[^']+' completed:\s*/i, "");
  if (context.slug === "context-refresh" || context.slug === "memory-promotion") {
    return undefined;
  }
  if (
    context.slug === "meeting-note-sync"
    && (/0 new notes/i.test(stripped) || /next meeting ends at/i.test(stripped))
  ) {
    return undefined;
  }
  if (
    (context.slug === "graph-refresh"
      || context.slug === "health-refresh"
      || context.slug === "vault-health-check")
    && /(completed successfully|refresh completed|cache updated|scored \d+ contact)/i.test(stripped)
  ) {
    return undefined;
  }
  const humanized = humanizeReadableText(stripped, { variant: "notification" });
  return humanized.length > 0 ? humanized : undefined;
}
