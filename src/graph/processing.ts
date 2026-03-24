import { config } from "../config.js";
import { queueNotification } from "../telegram/notification-queue.js";
import { runScheduledWorkflow } from "../copilot/orchestrator.js";
import { getCachedCalendarEvents } from "./index.js";
import type { GraphChangeEvent } from "./change-detection.js";
import {
  scanForMeetingPrepNudges,
  markNudgesSent,
  formatMeetingPrepNotification,
} from "../proactive/meeting-prep.js";
import {
  detectEndedMeetings,
  markMeetingsProcessed,
  buildPostMeetingPrompt,
} from "../proactive/post-meeting.js";

export async function processGraphChanges(changes: GraphChangeEvent[]): Promise<void> {
  // 1. Push breaking changes to Telegram
  const breakingTypes: Set<string> = new Set(["new-meeting", "cancelled-meeting", "high-importance-mail"]);
  const breaking = changes.filter((c) => breakingTypes.has(c.type));
  if (breaking.length > 0) {
    const summary = breaking.map((c) => c.summary).join("\n");
    const text = `📡 <b>Context update</b>\n${summary}`;
    if (config.telegramEnabled) {
      queueNotification({ text, priority: "info", category: "Context update" });
    }
  }

  // 2. Scan for meeting prep nudges
  const events = getCachedCalendarEvents();
  if (events) {
    const nudges = scanForMeetingPrepNudges(events);
    for (const nudge of nudges) {
      if (config.telegramEnabled) {
        const nudgeText = formatMeetingPrepNotification(nudge);
        queueNotification({ text: nudgeText, priority: "normal", category: "Meeting prep", dedupKey: `prep:${nudge.event.id ?? nudge.event.subject}` });
      }
    }
    if (nudges.length > 0) {
      markNudgesSent(nudges);
    }
  }

  // 3. Detect ended meetings and trigger post-meeting workflow
  if (events) {
    const ended = detectEndedMeetings(events);
    for (const meeting of ended) {
      const prompt = buildPostMeetingPrompt(meeting);
      console.log(`[max] Post-meeting trigger: ${meeting.event.subject} (ended ${meeting.endedMinutesAgo}min ago)`);
      runScheduledWorkflow("post-meeting-followup", prompt, {}).catch((err) => {
        console.error("[max] Post-meeting follow-up failed:", err);
      });
    }
    if (ended.length > 0) {
      markMeetingsProcessed(ended);
    }
  }
}
