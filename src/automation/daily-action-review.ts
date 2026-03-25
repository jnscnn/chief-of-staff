import {
  type ActionLogEntry,
  getUnreviewedActions,
  savePendingActionReviewState,
} from "../store/action-log.js";

export interface ParsedDailyActionReviewVerdict {
  index: number;
  verdict: "correct" | "wrong";
  feedbackText?: string;
}

export interface DailyActionReviewSendResult {
  firstMessageId?: number;
  sentCount: number;
}

const ACTION_TYPE_EMOJIS: Record<string, string> = {
  email_flag: "📧",
  task_create: "✅",
  task_complete: "✅",
  note_write: "📝",
  meeting_prep: "🗓️",
  contact_update: "👤",
  commitment_fulfill: "☑️",
};

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function truncateDescription(value: string, maxLength = 120): string {
  const normalized = collapseWhitespace(value);
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export function getActionTypeEmoji(type: string): string {
  return ACTION_TYPE_EMOJIS[type] ?? "🤖";
}

export function buildDailyActionReviewMessage(actions: ActionLogEntry[]): string {
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(new Date());
  const lines = actions.flatMap((action, index) => {
    const actionLines = [
      `${index + 1}. ${getActionTypeEmoji(action.type)} ${truncateDescription(action.description)}`,
    ];
    if (action.sourceContext) {
      actionLines.push(`   ↳ ${truncateDescription(action.sourceContext, 90)}`);
    }
    return actionLines;
  });

  return [
    `🔍 Daily Review — ${dateLabel}`,
    `Max took ${actions.length} action${actions.length === 1 ? "" : "s"} today. Reply with verdicts:`,
    "",
    ...lines,
    "",
    'Reply with verdicts: e.g. "1👍 2👎 wrong priority 3👍"',
  ].join("\n");
}

export function parseDailyActionReviewResponse(text: string): ParsedDailyActionReviewVerdict[] {
  const matches = Array.from(text.matchAll(/(\d+)\s*(👍|👎)([\s\S]*?)(?=(?:\d+\s*[👍👎])|$)/g));
  return matches
    .map((match) => {
      const index = Number.parseInt(match[1] ?? "", 10);
      if (!Number.isInteger(index) || index <= 0) {
        return null;
      }
      const feedbackText = collapseWhitespace(match[3] ?? "");
      return {
        index,
        verdict: match[2] === "👎" ? "wrong" : "correct",
        ...(feedbackText ? { feedbackText } : {}),
      } satisfies ParsedDailyActionReviewVerdict;
    })
    .filter((value): value is ParsedDailyActionReviewVerdict => value !== null);
}

export async function sendDailyActionReview(
  sender: (text: string) => Promise<DailyActionReviewSendResult>,
  since = new Date(Date.now() - 24 * 60 * 60 * 1000),
): Promise<{ summary: string; actionCount: number }> {
  const actions = getUnreviewedActions(since);
  if (actions.length === 0) {
    return {
      summary: "No autonomous actions to review in the last 24 hours — skipped silently.",
      actionCount: 0,
    };
  }

  const message = buildDailyActionReviewMessage(actions);
  const sent = await sender(message);
  if (sent.sentCount > 0) {
    savePendingActionReviewState({
      messageId: sent.firstMessageId ?? null,
      actionIds: actions.map((action) => action.id),
      createdAt: new Date().toISOString(),
    });
    return {
      summary: `Sent daily action review via Telegram for ${actions.length} action(s).`,
      actionCount: actions.length,
    };
  }

  return {
    summary: `Daily action review found ${actions.length} action(s), but Telegram delivery was unavailable.`,
    actionCount: actions.length,
  };
}
