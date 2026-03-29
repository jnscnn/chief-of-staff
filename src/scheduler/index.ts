import {
  createWorkflowRun,
  failWorkflowRun,
  getDb,
  getState,
  listScheduledWorkflows,
  markScheduledWorkflowRun,
  renameScheduledWorkflowSlug,
  seedScheduledWorkflows,
  setScheduledWorkflowEnabled,
  setScheduledWorkflowNextRun,
  startWorkflowRun,
  type ScheduledWorkflowRecord,
  type ScheduledWorkflowSeed,
} from "../store/db.js";
import { chiefOfStaffProfile } from "../config.js";
import { isWorkIqHealthy } from "../copilot/workiq.js";
import { getCachedCalendarEvents, type CalendarEvent } from "../graph/calendar.js";
import { computeWorkPulse, type WorkPulseResult } from "../intelligence/work-pulse.js";
import { getRiskFlags, markOverdueCommitments } from "../store/stakeholder-memory.js";
import { buildReflectionPrompt } from "../store/session-reflections.js";
import { getAgingCommitmentsSection, getOverdueCommitmentsSection, getPeopleRadar, getWeeklyRelationshipDelta } from "../relationships/index.js";
import { getAccounts } from "../store/work-context.js";

type WorkflowTrigger = (workflow: Pick<ScheduledWorkflowRecord, "slug" | "prompt"> & { runId?: number }) => void | Promise<void>;
const TELEGRAM_SUMMARY_STYLE_GUIDANCE =
  "Format the final user-facing summary for Telegram/mobile: lead with the answer, use short sections, bullets, and blank lines, and keep metadata light unless it changes the decision.";
const WORKFLOW_DEDUP_WINDOW_MS = 15 * 60_000;

export const AUTOPILOT_MODE_SLUGS = ["monitor", "delegate", "fully-agentic"] as const;
export type AutopilotModeSlug = typeof AUTOPILOT_MODE_SLUGS[number];
export type ResolvedAutopilotMode = AutopilotModeSlug | "custom";

export interface AutopilotModeDefinition {
  slug: AutopilotModeSlug;
  label: string;
  description: string;
  workflowSlugs: string[];
  autoRoutingEnabled: boolean;
}

export const AUTOPILOT_MODES: readonly AutopilotModeDefinition[] = [
  {
    slug: "monitor",
    label: "Monitor",
    description: "Keep the core executive pulse running without adding heavier autonomous drafting loops.",
    workflowSlugs: ["overnight-consolidation", "morning-brief", "inbox-delta", "task-sync", "daily-summary"],
    autoRoutingEnabled: false,
  },
  {
    slug: "delegate",
    label: "Delegate",
    description: "Keep Max watching the core operating loops, drafting follow-through work, and running live meeting prep scans.",
    workflowSlugs: ["overnight-consolidation", "morning-brief", "inbox-delta", "task-sync", "daily-summary", "follow-through-loop", "meeting-prep-scan"],
    autoRoutingEnabled: true,
  },
  {
    slug: "fully-agentic",
    label: "Fully agentic",
    description: "Run the full chief-of-staff cadence: pulse, inbox, task sync, follow-through, and meeting prep.",
    workflowSlugs: ["overnight-consolidation", "morning-brief", "inbox-delta", "task-sync", "daily-summary", "follow-through-loop", "meeting-prep-scan"],
    autoRoutingEnabled: true,
  },
] as const;

type SharedWorkflowDedupPromptOptions = {
  workflowSlug: string;
  workflowSlugs?: string[];
  itemType: string;
  lookbackHours: number;
  itemLabel: string;
  repeatedChangeGuidance: string;
  noChangeLine: string;
  entityGuidance: string;
  userInitiated?: boolean;
  userInitiatedLine?: string;
};

function appendReflectionInstructions(lines: string[], workflowSlug: string, extraLine?: string): void {
  lines.push(buildReflectionPrompt(workflowSlug));
  if (extraLine) {
    lines.push(extraLine);
  }
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function appendSharedWorkflowDedupLines(lines: string[], options: SharedWorkflowDedupPromptOptions): void {
  if (options.userInitiated) {
    lines.push(
      options.userInitiatedLine
        ?? "This is a user-initiated review, not a background delta ping. Do not suppress items solely because they were shown in an earlier background report.",
    );
  } else {
    const workflowScope = options.workflowSlugs && options.workflowSlugs.length > 0
      ? `workflow_slug \`${options.workflowSlug}\`, workflow_slugs ${formatWorkflowSlugList(options.workflowSlugs)},`
      : `workflow_slug \`${options.workflowSlug}\`,`;
    lines.push(
      `This is a repeating background workflow. Before finalizing the report, call \`get_shown_items\` with ${workflowScope} item_type \`${options.itemType}\`, and a recent lookback window (use ${options.lookbackHours} hours unless the request implies otherwise). Treat it as a shared global dedup memory across recurring workflows: unchanged items should stay suppressed even if another workflow surfaced them first.`,
    );
    lines.push(options.repeatedChangeGuidance);
    lines.push(options.noChangeLine);
  }

  lines.push(
    `After you finalize the visible report, call \`mark_items_shown\` for each ${options.itemLabel} you actually surfaced to Jonas. Include \`state_hash\` when you can express the current status, owner, deadline, urgency, or recommendation as a stable fingerprint; otherwise the dedup engine will fall back to title + summary. ${options.entityGuidance}`,
  );
}

function formatWorkflowSlugList(workflowSlugs: string[]): string {
  return `[${workflowSlugs.map((slug) => `\`${slug}\``).join(", ")}]`;
}

function isSameLocalDay(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function getTodaysMeetings(now: Date, events: CalendarEvent[] | null): CalendarEvent[] {
  if (!events || events.length === 0) {
    return [];
  }

  return events.filter((event) => {
    if (!event.start) {
      return false;
    }
    const start = new Date(event.start);
    return !Number.isNaN(start.getTime()) && isSameLocalDay(start, now);
  });
}

function getMeetingHours(events: CalendarEvent[]): number {
  return events.reduce((total, event) => {
    const start = new Date(event.start).getTime();
    const end = new Date(event.end).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
      return total;
    }
    return total + ((end - start) / (60 * 60 * 1000));
  }, 0);
}

function countBackToBackMeetings(events: CalendarEvent[]): number {
  const ordered = [...events]
    .map((event) => ({
      start: new Date(event.start).getTime(),
      end: new Date(event.end).getTime(),
    }))
    .filter((event) => Number.isFinite(event.start) && Number.isFinite(event.end) && event.end > event.start)
    .sort((left, right) => left.start - right.start);

  let count = 0;
  for (let index = 1; index < ordered.length; index += 1) {
    const gapMinutes = (ordered[index].start - ordered[index - 1].end) / 60_000;
    if (gapMinutes <= 15) {
      count += 1;
    }
  }
  return count;
}

function hasExternalMeetings(events: CalendarEvent[]): boolean {
  return events.some((event) => event.attendees.some((attendee) =>
    !attendee.email.toLowerCase().endsWith("@microsoft.com") && !attendee.email.toLowerCase().endsWith("@onmicrosoft.com")
  ));
}

function loadWorkPulseSummary(): WorkPulseResult {
  const cached = getState("work_pulse");
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as WorkPulseResult;
      if (
        typeof parsed.score === "number"
        && typeof parsed.trend === "string"
        && typeof parsed.snapshotDate === "string"
        && parsed.dimensions
      ) {
        return {
          score: Math.round(parsed.score),
          dimensions: parsed.dimensions,
          trend: parsed.trend,
          explanation: parsed.explanation ?? "",
          snapshotDate: parsed.snapshotDate,
        };
      }
    } catch {
      // Fall through to live computation.
    }
  }
  return computeWorkPulse();
}

const RISK_SEVERITY_BY_TITLE: Record<string, number> = {
  "Unprepped meeting": 4,
  "Workstream spiral": 5,
  "Commitment cluster": 4,
  "Calendar burnout": 3,
  "Stakeholder drift": 4,
  "Follow-through gap": 3,
};

interface BriefingCompoundRisk {
  id: number;
  title: string;
  description: string;
  severity: number;
}

function loadTopCompoundRisks(limit = 3): BriefingCompoundRisk[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT id, title, description, confidence, created_at
    FROM connection_insights
    WHERE insight_type = 'risk'
      AND surfaced = 0
      AND dismissed = 0
      AND (expires_at IS NULL OR datetime(expires_at) >= datetime('now'))
    ORDER BY created_at DESC, id DESC
  `).all() as Array<{
    id: number;
    title: string;
    description: string;
    confidence: number;
    created_at: string;
  }>;

  return rows
    .map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      severity: RISK_SEVERITY_BY_TITLE[row.title] ?? 1,
      confidence: row.confidence ?? 0,
      createdAt: row.created_at,
    }))
    .sort((left, right) => right.severity - left.severity || right.confidence - left.confidence || right.createdAt.localeCompare(left.createdAt))
    .slice(0, limit)
    .map(({ id, title, description, severity }) => ({ id, title, description, severity }));
}

function markConnectionInsightsSurfaced(ids: number[]): void {
  if (ids.length === 0) {
    return;
  }

  const db = getDb();
  const markSurfaced = db.prepare(`
    UPDATE connection_insights
    SET surfaced = 1,
        surfaced_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `);

  db.transaction((insightIds: number[]) => {
    for (const id of insightIds) {
      markSurfaced.run(id);
    }
  })(ids);
}

export interface DayProfile {
  meetingCount: number;
  meetingHours: number;
  hasExternalMeetings: boolean;
  backToBackCount: number;
  shape: "heavy" | "normal" | "light";
}

export function getDayProfile(
  now = new Date(),
  events: CalendarEvent[] | null = getCachedCalendarEvents(),
): DayProfile {
  const todaysMeetings = getTodaysMeetings(now, events);
  const meetingCount = todaysMeetings.length;
  const meetingHours = Number(getMeetingHours(todaysMeetings).toFixed(1));
  const backToBackCount = countBackToBackMeetings(todaysMeetings);
  const shape = meetingCount >= 4 || meetingHours >= 5 || backToBackCount >= 2
    ? "heavy"
    : meetingCount <= 1 && meetingHours <= 1.5
      ? "light"
      : "normal";

  return {
    meetingCount,
    meetingHours,
    hasExternalMeetings: hasExternalMeetings(todaysMeetings),
    backToBackCount,
    shape,
  };
}

export function getDayShape(now = new Date(), events: CalendarEvent[] | null = getCachedCalendarEvents()): "heavy" | "normal" | "light" {
  return getDayProfile(now, events).shape;
}

function formatPeopleRadarSection(topN = 5): string {
  const peopleRadar = getPeopleRadar(topN);
  if (peopleRadar.length === 0) {
    return "";
  }

  const lines = [
    "## 🫂 People Radar",
    "",
    "| Contact | Health | Trend | Last contact | Status |",
    "| --- | --- | --- | --- | --- |",
    ...peopleRadar.map((score) =>
      `| ${score.contactName} | ${score.score}/100 | ${score.trend} | ${score.daysSinceLastInteraction}d ago | ${score.isStale ? `stale +${score.staleDays}d` : "in cadence"} |`
    ),
  ];

  return lines.join("\n");
}

export function buildMorningBriefPrompt(opts?: { userInitiated?: boolean }): string {
  markOverdueCommitments();
  const peopleRadarSection = formatPeopleRadarSection(5);
  const overdueCommitmentsSection = getOverdueCommitmentsSection();
  const agingCommitmentsSection = getAgingCommitmentsSection(7);
  const relationshipRiskFlags = getRiskFlags();
  const overnightReport = getState("overnight_report");
  const dayProfile = getDayProfile();
  const workPulse = loadWorkPulseSummary();
  const compoundRisks = loadTopCompoundRisks(3);
  markConnectionInsightsSurfaced(compoundRisks.map((risk) => risk.id));
  const workPulseIntro = `Work pulse: ${workPulse.score} (${workPulse.trend}).${workPulse.trend === "declining" && workPulse.explanation ? ` ${workPulse.explanation}` : ""}`;
  const lines = [
    "Run the morning briefing using the `briefings` skill.",
    "Use the chief-of-staff profile defaults for Todoist, QMD, languages, and vault conventions.",
    "Call `get_goals` first and treat the returned priorities as the strategic source of truth for this briefing. Compare today's calendar, email, commitments, and task pressure against those priorities before making recommendations.",
    "Start with Graph cache for speed: call `get_calendar_events` with days_ahead=1 to load today's meetings, attendees, and Teams links, then call `get_recent_mail` to load cached overnight mail and threads needing response. Only if Graph cache is empty should you fall back to WorkIQ / M365 context if available.",
    "Use Todoist for task hygiene, QMD for prep notes, and OneDrive / SharePoint context when available. Prefer cached and local reads so the briefing finishes within 60 seconds.",
    "Use the system-message prioritization framework to score every surfaced work item. Order the briefing from highest score to lowest score, and call out the approximate priority score whenever it materially changes why the item is first.",
    overnightReport
      ? `Review the overnight activity report and highlight the most actionable items:\n${overnightReport}`
      : "",
    overnightReport
      ? "Integrate overnight insights naturally into the existing Timeline, Open items, Risk flags, and Health sections instead of creating a separate overnight recap."
      : "",
    overnightReport
      ? "When the overnight report includes pre-computed meeting or attendee context, weave it into the relevant Timeline and Risk flags discussion."
      : "",
    workPulseIntro,
    "Summarize what moved overnight, today's meetings, overdue follow-ups, blocked tasks, and recommended next actions.",
    "When there is actionable content, structure the final briefing with exactly these top-level sections in this order: `Timeline`, `Email highlights`, `Open items`, `Priority alignment`, `Risk flags`, and `Health`. Do not add other top-level headings unless you insert a `⚠️ Compound Risks` subsection inside `Risk flags`.",
    "Adapt your output length and focus to the day's shape. Skip empty sections entirely — never show 'Nothing to report'. If nothing is actionable, say so in one line.",
    TELEGRAM_SUMMARY_STYLE_GUIDANCE,
  ].filter((line) => line.length > 0);
  if (dayProfile.shape === "heavy") {
    lines.push(
      `Today's calendar is heavy (${dayProfile.meetingCount} meetings / ${dayProfile.meetingHours}h, ${dayProfile.backToBackCount} back-to-back chains). Lead with meeting prep and timeline risk, explicitly flag back-to-backs or missing buffer, keep task detail short unless it is urgent today, and prioritize external meeting prep when present.`,
    );
  } else if (dayProfile.shape === "light") {
    lines.push(
      `Today's calendar is light (${dayProfile.meetingCount} meetings / ${dayProfile.meetingHours}h). Lead with strategic items, relationship maintenance, and focus opportunities. Call out the best deep-work windows, recommend proactive follow-through, and keep meeting coverage brief unless a meeting clearly needs prep.`,
    );
  } else {
    lines.push(
      `Today's calendar is balanced (${dayProfile.meetingCount} meetings / ${dayProfile.meetingHours}h). Keep a balanced split between meeting prep, inbox movement, and the highest-value tasks/follow-ups.`,
    );
  }
  appendSharedWorkflowDedupLines(lines, {
    userInitiated: opts?.userInitiated,
    workflowSlug: "morning-brief",
    workflowSlugs: ["daily-briefing"],
    itemType: "briefing-item",
    lookbackHours: 36,
    itemLabel: "briefing item",
    repeatedChangeGuidance:
      "Suppress only briefing items that are materially unchanged from the last briefing. Still re-surface anything due today, any blocker that still affects today's agenda, or any item whose priority, owner, deadline, or recommendation changed.",
    noChangeLine:
      "If the picture is materially unchanged, keep the briefing brief and say the day is steady instead of replaying the same unchanged nudges.",
    entityGuidance:
      "When possible include the strongest underlying `entity` descriptor (email, task, meeting, note, or document). If a briefing item spans several artifacts, anchor it to the one with the clearest owner or next step; otherwise use a stable raw item key.",
  });
  lines.push(
    "Use the `Priority alignment` section to summarize how today's meetings, open items, and reactive work compare to the stated goals from `get_goals`." +
    " Flag clear drift when calendar time or task urgency is pulling attention away from top-ranked priorities." +
    " Mention the strongest evidence for alignment or misalignment, including whether the day appears weighted toward strategic work vs. reactive work." +
    " If no goals are configured, say that priority alignment is unavailable because no goals file is set yet.",
  );
  lines.push(
    "Call `get_workstreams` with status=active to load all active workstreams." +
    " If it returns one or more rows, summarize the active workstreams in the `Health` section, listing each workstream by name with its current health_score." +
    " Flag any workstream whose health_score is ≤ 3 with ⚠️ at-risk." +
    " If the table is empty (zero rows returned), skip that detail entirely — do not say 'no workstreams found'.",
  );
  lines.push(
    "Call `get_accounts` with status=active to load active accounts." +
    " Use this account list as context when discussing today's meetings and emails — where relevant, note which named account a meeting or email relates to (e.g. 'this meeting is with your Contoso account')." +
    " Do not list raw account rows in the briefing unless an account is directly referenced by a meeting or email.",
  );
  lines.push(
    "Call `get_calendar_events` with days_ahead=1 first, then structure the briefing around today's timeline." +
    " In the `Timeline` section, list each named meeting with attendee names, attendee context (cross-reference with `get_accounts` and `get_contacts`), prep status, and Teams link." +
    " If you cannot find clear prep context from QMD, Todoist, or meeting notes, mark the meeting as needing prep." +
    " Use the same section to describe calendar movement from overnight deltas when relevant.",
  );
  lines.push(
    "Call `get_risk_flags` to detect schedule and communication risks, then explicitly check for three risk conditions in the cached Graph data and local prep context: meetings with no prep, back-to-back meetings with no buffer, and unanswered email from key contacts older than 24 hours." +
    " Include any high/medium risk flags in the `Risk flags` section." +
    " If no flags are present, say the day is low-risk instead of inventing issues.",
  );
  lines.push(
    "Review the People Radar after `Risk flags` and before `Priority alignment`. Use it to highlight the 5 weakest relationship-health signals and who most needs attention.",
  );
  if (relationshipRiskFlags.length > 0) {
    lines.push(
      `Use this current relationship risk context as additional evidence in \`Risk flags\`:\n${relationshipRiskFlags.join("\n")}`,
    );
  }
  if (compoundRisks.length > 0) {
    lines.push(
      "Add a `⚠️ Compound Risks` subsection inside `Risk flags` and keep it to the top 3 most severe unsurfaced risks.",
    );
    lines.push(
      `Use these precomputed compound risks as evidence in \`Risk flags\`:\n${compoundRisks.map((risk) => `- ${risk.title} (severity ${risk.severity}): ${risk.description}`).join("\n")}`,
    );
  }
  if (peopleRadarSection) {
    lines.push(
      `Use this precomputed People Radar block after the \`Risk flags\` discussion and before \`Priority alignment\` when it adds signal:\n${peopleRadarSection}`,
    );
  }
  if (overdueCommitmentsSection) {
    lines.push(
      `Use this overdue commitments escalation block in \`Open items\` when relevant:\n${overdueCommitmentsSection}`,
    );
  }
  if (agingCommitmentsSection) {
    lines.push(
      `Use this precomputed aging commitments block as the \`Still open from last week\` sub-section inside \`Open items\`:\n${agingCommitmentsSection}`,
    );
  }
  lines.push(
    "Call `get_overnight_delta` for the overnight comparison, then combine it with `get_recent_mail` so `Timeline` and `Email highlights` show actual calendar and mail deltas, not generic summaries." +
    " `get_recent_mail` now carries a 7-day cache window plus a missed-important-email sweep, so explicitly check for weekend or previously missed high-importance mail before you conclude the inbox is quiet." +
    " In `Email highlights`, name new mail from key contacts, identify threads that still need response, call out any `Missed important emails`, and note why each item matters." +
    " If it's the first snapshot (no previous day), rely on `get_recent_mail` and today's calendar cache without fabricating change deltas.",
  );
  lines.push(
    "Call `get_commitments` with status=open to load open commitments, then call `get_commitments` with status=overdue to load overdue ones." +
    " If there are overdue commitments, include them in `Open items` with each deadline and stakeholder." +
    " If there are commitments due today, include them in `Open items`." +
    " If neither, skip that detail.",
  );
  lines.push(
    "Inside `Open items`, add a `Still open from last week` sub-section listing commitments and Todoist managed tasks that have been open for 7+ days." +
    " For commitments, use the precomputed aging block below when available." +
    " For Todoist tasks, scan the results from `scan_actionable_tasks` and flag any managed task whose creation date is older than 7 days with no recent progress." +
    " Keep the tone direct — these are items that need movement, not a lecture. State each item, its age, and the owner or project, then move on.",
  );
  lines.push(
    "Call `get_decisions` with limit=5 to load recent decisions." +
    " If there are active decisions that change today's execution, include them in `Open items` with the stakeholder context." +
    " Limit to the 5 most recent. If none, skip that detail.",
  );
  lines.push(
    "Call `get_workflow_health_scorecard` to inspect workflow reliability over the last 24 hours." +
    " Use the resulting scorecard to anchor the `Health` section." +
    " If any workflow is degraded or failing, mention it briefly there and call out the most affected workflow in `Open items`." +
    " If all workflows are healthy or there is no recent health data, say so briefly in `Health`.",
  );
  lines.push(
    "Call `list_automation_proposals` with status=`pending` and surface any proposal older than 48 hours in `Open items`." +
    " For each stale proposal, include its title, age, and whether it should be approved, rejected, or refreshed." +
    " If there are no stale pending proposals, skip that detail.",
  );
  lines.push(
    "Check for compound risks using existing tools and keep the output inside the `Risk flags` section as a `⚠️ Heads up` subsection, never as a separate message." +
    " Limit this subsection to a maximum of 3 items so the briefing stays high-signal." +
    " Use `get_calendar_events`, `get_recent_mail`, `get_commitments`, and `get_stakeholder_briefing` to verify cross-system evidence before surfacing a risk." +
    " Explicitly check for: QBR in ≤5 days plus no prep note plus open action items from the last meeting; key contact unanswered email older than 48 hours plus an upcoming meeting with that contact; commitment due today plus no linked completed task; and overdue commitment plus a meeting with that stakeholder this week." +
    " Only include risks that are supported by concrete evidence from the available tools.",
  );
  appendReflectionInstructions(lines, "morning-brief");
  lines.push("Keep any side effects behind the current permission policy.");
  return lines.join(" ");
}

export function buildDailyBriefingPrompt(opts?: { userInitiated?: boolean }): string {
  return buildMorningBriefPrompt(opts);
}

export function buildInboxDeltaPrompt(opts?: {
  userInitiated?: boolean;
  forceReviewOnly?: boolean;
  graphFallback?: boolean;
}): string {
  const lines = [
    "Run inbox triage using the `inbox-triage` skill.",
    "Use the chief-of-staff profile defaults for task routing and vault context.",
    "Call `get_goals` before ranking messages or follow-up suggestions. Treat those goals as the priority source of truth, and flag when incoming work appears reactive but misaligned with the top-ranked goals.",
    "Consult stored inbox triage preferences and feedback before scoring. Use `list_inbox_triage_feedback` first, and fall back to `recall` when needed.",
    opts?.graphFallback
      ? "WorkIQ is unavailable this run. Use `get_recent_mail` to fetch cached Graph API inbox data, then apply the inbox-triage rubric to classify and score each message. Do not attempt WorkIQ tools or `delegate_followup_email_review`."
      : "Start with WorkIQ-backed semantic triage. If WorkIQ is unavailable, low-confidence, or you need folder-complete Outlook coverage, use `delegate_followup_email_review` instead of guessing from partial inbox context.",
    ...(opts?.graphFallback
      ? [
        "Note: Graph mail cache provides sender, subject, body preview, importance, and read status across a 7-day lookback. Apply the same conservative scoring rubric. If the cache is empty or stale, report that inbox review is temporarily unavailable rather than producing speculative results.",
      ]
      : []),
    "Emails flagged by Jonas in Outlook are marked with isFlagged=true. These are Jonas's personal priority markers — always surface them prominently with a 🚩 marker, regardless of other priority signals.",
    "When using `get_recent_mail`, explicitly inspect any `Missed important emails` section and treat unread high-importance messages from the last 7 days as live candidates even if they are older than the normal 24-hour delta window.",
    "Check for important unresponded emails, stakeholders needing a reply, and messages that should become Todoist follow-ups.",
    "Before you decide what to flag, surface, or turn into a task, classify every candidate email into exactly one communication mode: `FYI`, `REPLY_NEEDED`, `DECISION_NEEDED`, or `ESCALATION`.",
    "Use the system-message prioritization framework to assign an explicit priority score before ordering items. Commerzbank-related mail always gets business impact 5 and stakeholder sensitivity 3.",
    "For every surfaced email, answer these five questions in compact form: `What is being asked?`, `By when?`, `What is the political sensitivity?`, `What is the recommended action?`, and `What is the cost of delay?`.",
    "Anything addressed directly to Jonas with a concrete next step should rank above otherwise similar CC or FYI mail.",
    "Separate true inbox urgency from work that should be captured as a Todoist follow-up and from CC-only watchlist items.",
    "If a message clearly requires Jonas to act, keep it on the flag/review path. Do not demote it to watchlist or ignore just because the urgency is moderate.",
    "Follow-up suggestions are additive guidance, not an alternative bucket for action-required mail. If Jonas needs to act, keep the item visible under review/flag consideration even when you also recommend a task.",
    "Keep CC-only customer, deal-desk, billing, or continuity-risk threads visible under `Needs review`, but do not treat them as auto-flag or task candidates unless Jonas is explicitly the next-step owner.",
    "Do not keep account or partner context on the watchlist purely because the account matters; without an explicit ask, named owner, concrete risk, or next step, it can be ignored.",
    "Treat structured internal action systems such as HR, compliance, executive prep, or account-team action mail as real work only when they contain explicit action language, action items, confirmations, or due dates. Add `Follow-up suggestions` when task tracking helps, but keep them visible on the review/flag path whenever Jonas clearly needs to act.",
    "For borderline or uncertain candidates that should be reviewed for missed flagging, stage a `custom` automation proposal with the specific message context and why it may deserve review.",
    "Return a concise user-facing summary only. Group items under `ESCALATIONS`, `DECISIONS NEEDED`, `REPLIES NEEDED`, and `FYI` in that order. Within each group, order by descending priority score. You may note when an item was also flagged in Outlook or converted into a follow-up suggestion, but classification drives the grouping.",
    "Only put items under `Flagged in Outlook` when an Outlook flag mutation actually succeeded and was verified.",
    "Even after auto-flagging, include the item in the visible summary so Jonas can review the system's decision.",
    "Todoist or custom proposals belong under `Follow-up suggestions`; never describe them as auto-flagged emails.",
    "Do not mention proposal IDs, raw scores, worker names, timeout budgets, or execution mechanics unless Jonas explicitly asks for queue/debug details.",
    "Before staging new Todoist follow-up proposals, review existing pending or approved proposals and avoid duplicates for the same work.",
    "For every clearly actionable item that belongs under `Follow-up suggestions`, call `prepare_todoist_create_execution` before staging anything. If it reports an existing Todoist task match, reuse that context instead of staging a duplicate create.",
    "When `prepare_todoist_create_execution` returns a proposal candidate, stage that exact `todoist` payload in the same run unless an equivalent pending or approved proposal already exists. Use `source_workflow` `inbox-delta` and keep the email/workgraph linkage intact in payload JSON.",
    TELEGRAM_SUMMARY_STYLE_GUIDANCE,
  ];

  if (opts?.forceReviewOnly) {
    lines.push("This is an explicit user-initiated inbox review. Stay in `review_only` mode unless Jonas explicitly asks for automatic flagging in the command scope.");
  } else if (chiefOfStaffProfile.inboxAutoFlagEnabled) {
    lines.push(
      "Jonas has explicitly enabled background inbox auto-flagging. Run in `auto_flag_strict` mode only to identify candidates that pass the strict gate, stage `email` automation proposals for them, and never bypass the strict gate or hard disqualifiers.",
    );
  } else {
    lines.push("Stay in `review_only` mode unless Jonas explicitly opts into automatic flagging.");
  }

  if (opts?.userInitiated) {
    lines.push("This is a user-initiated review, not a background delta ping. Do not suppress items solely because they were shown in an earlier background report.");
  } else {
    lines.push("This is a repeating background workflow. Before finalizing the report, call `get_shown_items` with workflow_slug `inbox-delta`, workflow_slugs [`inbox-triage`], item_type `email`, and a recent lookback window (use 24 hours unless the request implies otherwise). Treat it as a shared global dedup memory across recurring workflows: unchanged emails should stay suppressed even if another workflow surfaced them first.");
    lines.push("Suppress previously shown items unless there is materially new urgency, a newly explicit owner or deadline, or the item now belongs in a different bucket than before.");
    lines.push("If the run produces no genuinely new items after dedup, return one short line saying there is no new inbox delta instead of repeating the old queue.");
  }

  lines.push("After you finalize the visible report, call `mark_items_shown` for each email item you actually surfaced to Jonas. Include `state_hash` when you can express the current urgency, owner, deadline, or bucket as a stable fingerprint; otherwise the dedup engine will fall back to title + summary. When possible include the email as an `entity` descriptor so Max stores a canonical email ID; otherwise use a stable raw item key such as an Outlook item ID or deeplink identifier, and only fall back to sender + subject + received timestamp when no better identifier exists.");
  lines.push("Do not apply Outlook flags directly from this background run. Return proposal-ready candidate/action plans for any email mutation instead.");
  lines.push("Do not mutate remote systems unless the permission policy allows it.");
  appendReflectionInstructions(lines, "inbox-delta");
  return lines.join(" ");
}

export function buildInboxTriagePrompt(opts?: {
  userInitiated?: boolean;
  forceReviewOnly?: boolean;
}): string {
  return buildInboxDeltaPrompt(opts);
}

export function buildTaskSyncPrompt(opts?: { userInitiated?: boolean }): string {
  const lines = [
    "Run task sync using the `followup-ops` and `notes-and-scaffolding` skills.",
    "Use the chief-of-staff profile defaults for Todoist, QMD, and vault conventions.",
    "Call `get_goals` before prioritizing tasks. Treat the returned priorities as the source of truth for what should move up, what can wait, and what counts as drift from strategic focus.",
    "Before you reconcile stale or overlapping Todoist work, call `backfill_todoist_tasks_workgraph` so existing Microsoft Todoist tasks carry current workgraph scope metadata. Use normal write mode for scheduled runs and `dry_run` only when Jonas explicitly asks for a preview.",
    "Apply Microsoft task autonomy by scope class: only `managed` tasks may receive autonomous hygiene. `dedup-only` tasks should still block duplicate creation, but any edit stays proposal-first. `context-only` tasks are read-only context and should not be mutated.",
    "For any concrete Todoist create, reschedule, low-risk metadata edit, or structured task enrichment pass, call `prepare_todoist_create_execution`, `prepare_todoist_reschedule_execution`, `prepare_todoist_update_execution`, or `prepare_todoist_enrichment_execution` before mutating anything. For note or document writes, call `prepare_note_write_proposal` or `prepare_file_write_proposal` before staging local write proposals. Use the returned direct MCP batch only for `managed` tasks, stage the returned proposal payloads for proposal-first work instead of improvising your own contract, and explicitly summarize rewrite-only enrichment blocks that still need review.",
    "When `prepare_todoist_enrichment_execution` returns direct managed-task updates, apply those exact `todoist-update-tasks` batches in the same run when the supporting context is still current. When it returns proposal candidates for `dedup-only` tasks, stage those exact payloads in the same run unless an equivalent pending or approved proposal already exists.",
    "After backfilling, call `batch_stage_pickup_proposals` to deterministically scan managed tasks and stage automation proposals for all high/medium-confidence pickup candidates in one operation. Use `scan_actionable_tasks` only as a dry-run preview when you need to inspect candidates without staging proposals. For each staged proposal, the batch tool automatically links the source task entity so the completion feedback loop can update the task after execution.",
    "Inspect Todoist for overdue work, missing structure, waiting items, and follow-ups that should be broken down or rewritten.",
    "Use notes and workplace context when available.",
    "When today's task queue is dominated by low-value reactive work that does not match the goals file, explicitly call out the misalignment and recommend which tasks should be deferred, delegated, or reframed.",
    "If Todoist, QMD, or other supporting systems are unavailable, still summarize the highest-confidence work signals you can verify, but describe Todoist edits or follow-up actions as recommendations unless you actually staged proposals in this run.",
    "Never say you staged, queued, applied, or closed tasks unless the corresponding automation proposal or mutation call succeeded in this run. If nothing was staged, say you can stage it on request.",
    "If you hit internal runtime or tooling problems, do not send raw ops/debug chatter to Jonas. Either retry quietly or return a brief user-facing blocker without worker names, timeout details, MCP startup notes, or env-var instructions unless he explicitly asks to debug Max.",
    TELEGRAM_SUMMARY_STYLE_GUIDANCE,
  ];
  appendSharedWorkflowDedupLines(lines, {
    userInitiated: opts?.userInitiated,
    workflowSlug: "task-sync",
    workflowSlugs: ["task-hygiene"],
    itemType: "task-hygiene-item",
    lookbackHours: 48,
    itemLabel: "task sync item",
    repeatedChangeGuidance:
      "Suppress previously shown task hygiene findings unless the task status, owner, due date, project or section placement, blocker state, or recommended action changed in a meaningful way.",
    noChangeLine:
      "If there is no meaningful task sync delta after dedup, return one short line saying there is no new task sync delta instead of re-listing the same stale queue.",
    entityGuidance:
      "When possible include a `task` entity for an existing Todoist task. For follow-up work that is anchored to an email, meeting, or note instead of an existing task, include that source entity; otherwise use a stable raw task or suggestion key.",
  });
  appendReflectionInstructions(lines, "task-sync");
  return lines.join(" ");
}

export function buildTaskHygienePrompt(opts?: { userInitiated?: boolean }): string {
  return buildTaskSyncPrompt(opts);
}

export function buildMeetingPrepScanPrompt(opts?: { userInitiated?: boolean }): string {
  const lines = [
    "Run the meeting-prep scan using the `chief-of-staff` and `followup-ops` skills.",
    "Use the chief-of-staff profile defaults for notes, tasks, and drafting language.",
    "Treat Obsidian/QMD as the canonical work knowledge base: retrieve relevant project, people, and recent meeting-note context before drafting prep.",
    "Look for upcoming meetings that need agendas, briefing notes, or supporting documents.",
    "",
    "MEETING FILTER — SKIP these meetings entirely (no prep, no notification):",
    "- Meetings with 50+ attendees (office hours, all-hands, brown bags, info sessions)",
    "- Meetings Jonas declined or did not respond to",
    "- Meetings with titles containing: 'Office Hour', 'Brown Bag', 'All Hands', 'Town Hall', 'Learning Session', 'Training', 'Evaluation', 'Info Session'",
    "- Meetings outside Jonas's working hours (before 07:00 or after 20:00 CET) unless they involve Commerzbank or are Tier A",
    "",
    "MEETING TIERS — only prep meetings worth prepping:",
    "- Tier A (full prep): Customer meetings, executive 1:1s, anything Commerzbank → full brief with talking points + objections",
    "- Tier B (standard): Team meetings, project syncs, 2-10 people → brief context summary",
    "- Tier C (light): Recurring standups → skip prep, just note key decisions after",
    "- Tier D (skip): Everything filtered above → NO prep, NO notification",
    "",
    "If a meeting is Tier D, do NOT send any Telegram message about it. Do NOT generate a meeting packet. Just skip it.",
    "",
    "Draft prep suggestions and highlight any missing material.",
    "Return a concise user-facing summary only. Leave proposal IDs and internal execution details out unless Jonas asks for them.",
    TELEGRAM_SUMMARY_STYLE_GUIDANCE,
  ];
  appendSharedWorkflowDedupLines(lines, {
    userInitiated: opts?.userInitiated,
    workflowSlug: "meeting-prep-scan",
    itemType: "meeting-prep-item",
    lookbackHours: 72,
    itemLabel: "meeting prep item",
    repeatedChangeGuidance:
      "Suppress previously shown prep items unless the meeting is materially closer, the owner or agenda changed, required material is still missing, or there is newly relevant prep context worth surfacing.",
    noChangeLine:
      "If there is no new meeting prep delta after dedup, return one short line saying there is no new meeting prep delta instead of repeating the same prep checklist.",
    entityGuidance:
      "When possible include the meeting as an `entity` descriptor. If the prep gap is better anchored to a decisive document or note, use that entity instead; otherwise use a stable meeting ID or deeplink as the raw item key.",
  });
  return lines.join(" ");
}

function formatRelationshipScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "");
}

function formatRelationshipDelta(value: number): string {
  const formatted = formatRelationshipScore(Math.abs(value));
  return value > 0 ? `+${formatted}` : `-${formatted}`;
}

function buildWeeklyRelationshipMovementSection(): string | null {
  try {
    const delta = getWeeklyRelationshipDelta();
    const hasMovements = delta.strengthened.length > 0 || delta.weakened.length > 0 || delta.newContacts.length > 0;
    if (!hasMovements) {
      return null;
    }

    const accountNames = new Map(getAccounts({ limit: 1000 }).map((account) => [account.id, account.name]));
    const lines = [
      "## 🫂 Relationship Movement This Week",
      "Use this precomputed relationship delta as factual source material only; preserve the numbers and do not embellish.",
      "",
    ];

    if (delta.strengthened.length > 0) {
      lines.push("### Strengthened (+5 or more)");
      for (const entry of delta.strengthened) {
        lines.push(
          `- ↗ ${entry.contact.name}: ${formatRelationshipScore(entry.from)} → ${formatRelationshipScore(entry.to)} (${formatRelationshipDelta(entry.delta)}) — ${entry.context}`,
        );
      }
      lines.push("");
    }

    if (delta.weakened.length > 0) {
      lines.push("### Weakened (-5 or more)");
      for (const entry of delta.weakened) {
        lines.push(
          `- ↘ ${entry.contact.name}: ${formatRelationshipScore(entry.from)} → ${formatRelationshipScore(entry.to)} (${formatRelationshipDelta(entry.delta)}) — ${entry.context}`,
        );
      }
      lines.push("");
    }

    if (delta.newContacts.length > 0) {
      lines.push(`### New Contacts (${delta.newContacts.length})`);
      for (const contact of delta.newContacts) {
        const accountName = contact.account_id != null ? accountNames.get(contact.account_id) ?? "Independent" : "Independent";
        lines.push(`- ${contact.name} (${accountName}, ${contact.role ?? "unknown"})`);
      }
      lines.push("");
    }

    lines.push("### Commitment Health");
    lines.push(`- ✅ ${delta.commitmentChanges.fulfilled} fulfilled this week`);
    lines.push(`- 🔴 ${delta.commitmentChanges.newOverdue} newly overdue`);
    lines.push(`- 📝 ${delta.commitmentChanges.created} created`);

    return lines.join("\n");
  } catch {
    return null;
  }
}

export function buildWeeklyReviewDraftPrompt(): string {
  const relationshipMovementSection = buildWeeklyRelationshipMovementSection();
  const lines = [
    "This is the weekly review draft workflow for the Friday 16:30 local-time review window.",
    "If today is not Friday in local time, return exactly `No weekly review due.` and do not write any note.",
    "Use the chief-of-staff profile defaults for Todoist, QMD, languages, and vault conventions.",
    "Create a fact-only weekly review draft for Jonas. Max may write only facts, open items, stale commitments, and health signals — never conclusions, reflections, or personal coaching.",
    "Use the shared PARA review surface in `40 Resources/` by calling `create_weekly_review_draft`; do not create additional project or people notes from this workflow.",
    "Use the existing Todoist and task tools in the chief-of-staff profile to query open items by workstream and list tasks completed during the current local workweek (Monday through today).",
    "Call `get_workstreams` with status=active to load active workstreams, then convert them into `project_scan_rows`." +
      " Put the workstream or project name in `project`, summarize health score and current status in `signal`, and put the strongest factual open item or next follow-up in `next_move`." +
      " Keep `archive_flag` as `no` unless the source explicitly supports archiving or downgrade.",
    relationshipMovementSection,
    "Call `get_commitments` with status=open and again with status=overdue." +
      " Surface stale and overdue commitments as factual open items, including stakeholder and deadline where available." +
      " Do not invent owners, dates, or next steps.",
    "Call `run_vault_health_check` and include stale notes, people notes with no recent interactions, and projects with no linked tasks in `vault_health_findings`." +
      " Flag findings only — never delete, archive, or modify notes from this workflow.",
    "If risk or ownership context is unclear for a critical item, call `get_stakeholder_briefing` for the relevant stakeholder before finalizing the draft.",
    "Build `completed_tasks` from verified completed work this week, `inbox_task_summary` from open items that still need review or carryover, and `meeting_notes_summary` from verified meeting-note writes or important meeting follow-up coverage this week.",
    "Then call `create_weekly_review_draft` with `week_label`, `completed_tasks`, `project_scan_rows`, `project_health_summary` (only if you need a plain-text fallback), `inbox_task_summary`, `meeting_notes_summary`, and `vault_health_findings`.",
    "If evidence is missing, leave fields empty rather than fabricating content.",
    buildReflectionPrompt("weekly-review-draft"),
    "Store any reflections separately via `store_reflection`; never write reflections or coaching into the weekly review note itself.",
    "Keep any side effects behind the current permission policy.",
  ];
  return lines.join(" ");
}

export function buildWeeklyReviewPrompt(): string {
  const lines = [
    "This is the weekly review workflow for Friday 16:00 local time.",
    "If today is not Friday in local time, return exactly `No weekly review due.` and do not write anything.",
    "Generate a staff-style weekly review for Jonas — not a task dump, not a diary entry.",
    "Use the chief-of-staff profile defaults for Todoist, QMD, languages, and vault conventions.",
    "Use the system-message prioritization framework to score and order what matters most. The review should feel like a chief-of-staff situation report.",
    "Gather evidence from this week across mail, calendar, commitments, Todoist, workflow runs, and tracked workstreams before drafting.",
    "Cover exactly these sections in this order: `What moved forward this week`, `What stalled`, `What slipped`, `What requires escalation`, `What changed externally`, `Top 3 priorities for next week`, and `What to stop doing`.",
    "Inside each section, keep the item count tight and high-signal. Prefer a few concrete facts over exhaustive lists.",
    "For `What slipped`, focus on committed work that missed a promised date or is clearly overdue.",
    "For `What requires escalation`, include only issues where political sensitivity, customer exposure, compliance risk, or lack of owner means Jonas should intervene.",
    "For `What changed externally`, include only real outside-in changes such as customer/contact changes, competitor moves, policy/regulatory changes, or incoming external pressure.",
    "For `Top 3 priorities for next week`, give exactly three items and order them by priority score.",
    "For `What to stop doing`, challenge low-leverage loops, stale rituals, and recurring work that no longer helps.",
    "Do not expose raw tool chatter, proposal ids, or execution mechanics. Write it as a human staff brief that can be sent directly over Telegram and copied into an Obsidian daily note.",
    TELEGRAM_SUMMARY_STYLE_GUIDANCE,
    buildReflectionPrompt("weekly-review"),
    "Keep any side effects behind the current permission policy.",
  ];
  return lines.join(" ");
}

export function buildFollowThroughLoopPrompt(opts?: { userInitiated?: boolean }): string {
  const lines = [
    "Run the follow-through loop using the `chief-of-staff`, `followup-ops`, and `asset-generation` skills.",
    "Use the chief-of-staff profile defaults for Todoist, QMD, vault conventions, and drafting language.",
    "Start from first principles: a chief of staff should not drop commitments, should preserve context in notes, should keep the task system honest, and should turn raw work into operator-ready outputs.",
    "Call `get_calendar_events` and `get_recent_mail` for today's context, then review Todoist task state and relevant QMD / Obsidian notes before deciding what to surface.",
    "Call `scan_actionable_tasks` early to identify managed tasks Max can pick up autonomously. For each high-confidence candidate, produce the deliverable in the matching output lane and link the source task entity so the completion feedback loop can close the task after execution.",
    "Prioritize four output lanes in this order: `Email drafts`, `Task updates`, `Notes to write`, and `Assets to generate`.",
    "Use `Email drafts` for replies, nudges, follow-up asks, and stakeholder updates that Jonas is likely to send soon. Draft the email inline first, and keep any remote email mutation proposal-first.",
    "Use `Task updates` for concrete follow-up capture, reschedules, or low-risk hygiene that prevents work from being dropped. Call `prepare_todoist_create_execution`, `prepare_todoist_reschedule_execution`, `prepare_todoist_update_execution`, or `prepare_todoist_enrichment_execution` before mutating or staging Todoist work, reuse exact returned payloads, and avoid duplicates when a matching task already exists.",
    "Use `Notes to write` when knowledge should be preserved in Obsidian. Call `prepare_note_write_proposal` or `prepare_meeting_note_write_proposal` before staging note writes, and route context into project, people, or daily-note surfaces instead of leaving it in ephemeral chat form.",
    "Use `Assets to generate` for agendas, briefs, recaps, stakeholder updates, status summaries, memos, and working documents. Call `prepare_file_write_proposal` or `prepare_note_write_proposal` before staging local asset drafts so the exact output path and mode are explicit.",
    "Treat assets as the packaging layer for work that is already grounded in email, tasks, and notes. Do not generate decorative output without a clear operator use case.",
    "If supporting systems are partially unavailable, still return the highest-confidence drafts and recommendations you can verify, but do not claim a task, note, email, or asset was staged unless the corresponding preparation or proposal call succeeded in this run.",
    "Return a concise user-facing summary grouped under exactly these headings: `Email drafts`, `Task updates`, `Notes to write`, and `Assets to generate`.",
    "Do not mention proposal IDs, worker names, timeout budgets, or internal execution mechanics unless Jonas explicitly asks for them.",
    TELEGRAM_SUMMARY_STYLE_GUIDANCE,
  ];
  appendSharedWorkflowDedupLines(lines, {
    userInitiated: opts?.userInitiated,
    workflowSlug: "follow-through-loop",
    itemType: "follow-through-item",
    lookbackHours: 48,
    itemLabel: "follow-through item",
    repeatedChangeGuidance:
      "Suppress previously shown follow-through items unless the owner, deadline, source signal, recommended lane, or concrete next step changed in a meaningful way.",
    noChangeLine:
      "If there is no meaningful follow-through delta after dedup, return one short line saying there is no new follow-through delta instead of replaying the same suggestions.",
    entityGuidance:
      "When possible include the strongest source `entity` descriptor for the work item, such as the email, task, meeting, note, or document that triggered the recommendation; otherwise use a stable raw item key.",
  });
  return lines.join(" ");
}

export function buildContextRefreshPrompt(): string {
  const lines = [
    "Run a silent background work-context refresh. Do not send any Telegram message or user-facing briefing output — this is an internal store update only.",
    "Step 1: Call `ask_work_iq` with the query: \"What meetings did I have in the last 7 days? For each meeting, return the organizer plus only the key attendees who matter for follow-through — known contacts, direct reports/manager-chain people, and clearly engaged stakeholders. Do not dump full attendee rosters. For meetings with more than 15 attendees, summarize them as a large meeting with attendee count and include at most 15 key people. Exclude room resources, distribution lists, and unknown external attendees.\" For each attendee returned, call `get_contacts` with the attendee's email address as the query to check whether they are already tracked. If the contact is not tracked and the meeting appears substantive (not a one-off calendar block or ad hoc invite with no agenda), call `upsert_contact` with their name, email, and last_interaction set to the meeting date. Keep the tracked active-contact set focused — do not bulk-create contacts from large meeting rosters. If the email domain matches a known account slug (e.g. contoso.com → contoso), include the account_id field.",
    "Step 2: Call `ask_work_iq` with the query: \"Who have I exchanged emails with most frequently in the last 7 days? List names and email addresses.\" Apply the same contact-check-and-upsert pattern as Step 1.",
    "Step 3: Call `get_workstreams` with status set to active. For each active workstream, call `ask_work_iq` asking about recent activity related to that workstream's name. Count this toward the WorkIQ call cap. If the last meeting or email related to that workstream was more than 14 days ago, call `upsert_workstream` to set health_score to 3 (stale). If there has been activity in the last 3 days, call `upsert_workstream` to set health_score to 8 (healthy).",
    "Step 4: Call `refresh_core_context` after the work-context updates finish so the Tier 1 core context cache reflects the latest contacts, workstreams, and promoted facts.",
    "Cap total `ask_work_iq` calls at 5 across all steps to avoid rate limits. Prioritise the meeting-attendee query (Step 1) and the email-frequency query (Step 2) before workstream probes.",
    "Do not surface anything to the user. If there are no contacts or workstreams to update, return a single brief internal status line only.",
  ];
  return lines.join(" ");
}

export function buildMemoryPromotionPrompt(): string {
  return [
    "Run the daily memory promotion cycle silently.",
    "Call `refresh_core_context` exactly once to run recall-frequency promotion and rebuild the Tier 1 core context cache.",
    "Return one short internal status line summarizing how many candidates were reviewed and how many facts were promoted.",
    "Do not send a user-facing briefing or narrate internal mechanics.",
  ].join(" ");
}

export function buildMeetingNoteSyncPrompt(): string {
  const lines = [
    "Run the meeting note sync using the `chief-of-staff` skill.",
    "Call `get_calendar_events` with days_ahead=1 to find today's meetings.",
    "Only write notes for ended meetings that Jonas actually attended or owned.",
    "Treat a meeting as attended when Jonas is the organizer, or when the calendar event shows Jonas's responseStatus as `accepted`, `tentative`, or `organizer`.",
    "Skip meetings when Jonas declined or never responded. At most, leave a one-line internal skip note for obvious FYI meetings — do not create a full meeting note.",
    "If responseStatus is unavailable, use fallback heuristics: skip likely optional meetings with 50+ attendees, skip Training/Learning sessions, and prefer 1:1s or small meetings where Jonas is clearly a core participant.",
    "For each eligible meeting that has ended, check if a meeting note already exists using `find_person_note` and `resolve_project_folder`.",
    "For eligible meetings without notes, create one using `create_meeting_note` with attendee details, project context, and any available action items.",
    "Update `update_person_last_contact` for key external attendees.",
    "Keep all writes idempotent. Do not overwrite user-edited notes.",
  ];
  appendReflectionInstructions(lines, "meeting-note-sync", "Reflections from this workflow should capture reusable meeting-note patterns, attendee context signals, or note-routing judgments.");
  return lines.join(" ");
}

export function buildDailySummaryPrompt(): string {
  return [
    "Run the daily summary using the `briefings` skill.",
    "Call `get_daily_summary_snapshot` first. It returns today's local-time workflow activity, proposal counts, meeting-note writes, commitment activity, and any recovered failures from SQLite-backed cache/state.",
    "Your job is to send a concise end-of-day Telegram summary of what Max actually did today.",
    "Lead with concrete output and outcomes, not process narration.",
    "Mention workflow runs only when they help explain user-visible work. Prefer concrete lines such as task sync, meeting notes, proposals staged/applied/rejected, commitments tracked/fulfilled, and recoveries.",
    "Include recovered failures when present, with the latest local-time recovery moment if you can infer it from the snapshot, for example: 'Recovered from 1 sync failure at 11:23.'",
    "Return 3-8 short lines total. Mention only non-zero categories. Do not include headings, JSON, debug chatter, or empty buckets.",
    "Never send a 'nothing happened' message. If `meaningfulActivity` is false, return exactly: No daily summary to send.",
    TELEGRAM_SUMMARY_STYLE_GUIDANCE,
  ].join(" ");
}

export function buildDefaultWorkflows(): ScheduledWorkflowSeed[] {
  return [
    {
      slug: "health-refresh",
      description: "Refresh relationship health scores and snapshot history for all active contacts.",
      prompt: "",
      scheduleKind: "daily",
      hour: 7,
      minute: 0,
      enabled: true,
    },
    {
      slug: "memory-promotion",
      description: "Run recall-frequency promotion and refresh the Tier 1 core context cache.",
      prompt: buildMemoryPromotionPrompt(),
      scheduleKind: "daily",
      hour: 7,
      minute: 15,
      enabled: true,
    },
    {
      slug: "context-refresh",
      description: "Silently refresh the work context store from WorkIQ signals: contacts, accounts, and workstream health scores.",
      prompt: buildContextRefreshPrompt(),
      scheduleKind: "daily",
      hour: 7,
      minute: 30,
      enabled: true,
    },
    {
      slug: "people-notes-sync",
      description: "Sync refreshed relationship health fields into Obsidian people notes.",
      prompt: "",
      scheduleKind: "daily",
      hour: 7,
      minute: 15,
      enabled: true,
    },
    {
      slug: "overnight-consolidation",
      description: "Run the five-phase overnight consolidation cycle and persist the morning brief summary.",
      prompt: "",
      scheduleKind: "daily",
      hour: 2,
      minute: 0,
      enabled: true,
    },
    {
      slug: "morning-brief",
      description: "Prepare a morning chief-of-staff briefing across mail, meetings, tasks, and notes.",
      prompt: buildMorningBriefPrompt(),
      scheduleKind: "daily",
      hour: 7,
      minute: 30,
      enabled: true,
    },
    {
      slug: "inbox-delta",
      description: "Review new inbox activity and highlight follow-up candidates.",
      prompt: buildInboxDeltaPrompt(),
      scheduleKind: "interval",
      intervalMinutes: 180,
      activeStartHour: chiefOfStaffProfile.schedule.activeHoursStartHour,
      activeEndHour: chiefOfStaffProfile.schedule.activeHoursEndHour,
      enabled: true,
    },
    {
      slug: "task-sync",
      description: "Review Todoist structure, stale tasks, and follow-up drift.",
      prompt: buildTaskSyncPrompt(),
      scheduleKind: "daily",
      hour: 9,
      minute: 30,
      enabled: true,
    },
    {
      slug: "daily-summary",
      description: "Send an end-of-day summary of what Max accomplished and recovered today.",
      prompt: buildDailySummaryPrompt(),
      scheduleKind: "daily",
      hour: 17,
      minute: 0,
      enabled: true,
    },
    {
      slug: "daily-action-review",
      description: "Send Jonas a daily thumbs-up / thumbs-down review of Max's autonomous actions from the last 24 hours.",
      prompt: "",
      scheduleKind: "daily",
      hour: 18,
      minute: 0,
      enabled: true,
    },
    {
      slug: "follow-through-loop",
      description: "Daily operating loop that turns email, tasks, and notes into drafted follow-through and assets.",
      prompt: buildFollowThroughLoopPrompt(),
      scheduleKind: "daily",
      hour: 11,
      minute: 0,
      enabled: true,
    },
    {
      slug: "meeting-prep-scan",
      description: "Live meeting prep scan that keeps proactive nudges and prep deltas flowing during working hours.",
      prompt: buildMeetingPrepScanPrompt(),
      scheduleKind: "interval",
      intervalMinutes: 120,
      activeStartHour: chiefOfStaffProfile.schedule.activeHoursStartHour,
      activeEndHour: chiefOfStaffProfile.schedule.activeHoursEndHour,
      enabled: true,
    },
    {
      slug: "graph-refresh",
      description: "Silently refresh Microsoft Graph calendar and mail cache every 20 minutes.",
      prompt: "",
      scheduleKind: "interval" as const,
      intervalMinutes: 20,
      enabled: true,
    },
    {
      slug: "meeting-note-sync",
      description: "Create Obsidian meeting notes for meetings that ended in the last 2 hours, and update person last-contact fields.",
      prompt: buildMeetingNoteSyncPrompt(),
      scheduleKind: "interval",
      intervalMinutes: 60,
      activeStartHour: chiefOfStaffProfile.schedule.activeHoursStartHour,
      activeEndHour: chiefOfStaffProfile.schedule.activeHoursEndHour,
      enabled: true,
    },
    {
      slug: "daily-meeting-prep",
      description: "Populate today's daily note ## Meetings section with structured placeholders from calendar data.",
      prompt: "",
      scheduleKind: "daily",
      hour: 7,
      minute: 15,
      enabled: true,
    },
    {
      slug: "daily-note-enrichment",
      description: "Populate today's daily note Context, Focus, and Tasks sections with live operating data.",
      prompt: "",
      scheduleKind: "daily",
      hour: 7,
      minute: 20,
      enabled: true,
    },
    {
      slug: "weekly-review-draft",
      description: "Create the weekly review draft note in Obsidian every Friday afternoon.",
      prompt: buildWeeklyReviewDraftPrompt(),
      scheduleKind: "daily",
      hour: 16,
      minute: 30,
      enabled: true,
    },
    {
      slug: "weekly-review",
      description: "Generate the weekly staff-style review, send it via Telegram, and mirror it into today's Obsidian daily note.",
      prompt: buildWeeklyReviewPrompt(),
      scheduleKind: "daily",
      hour: 16,
      minute: 0,
      enabled: true,
    },
    {
      slug: "vault-health-check",
      description: "Scan the Obsidian vault for stale notes, orphaned tasks, and inbox backlog.",
      prompt: "",
      scheduleKind: "daily",
      hour: 6,
      minute: 45,
      enabled: true,
    },
    {
      slug: "aging-reminders",
      description: "Surface aging commitments and stale work via Telegram on Wednesday and Friday afternoons.",
      prompt: "",
      scheduleKind: "daily",
      hour: 15,
      minute: 0,
      enabled: true,
    },
  ];
}

export function getAutopilotModeDefinition(mode: AutopilotModeSlug): AutopilotModeDefinition {
  return AUTOPILOT_MODES.find((entry) => entry.slug === mode) ?? AUTOPILOT_MODES[0];
}

export function resolveAutopilotMode(args: {
  workflows: Pick<ScheduledWorkflowRecord, "slug" | "enabled">[];
  autoRoutingEnabled: boolean;
}): ResolvedAutopilotMode {
  const enabledSlugs = new Set(
    args.workflows
      .filter((workflow) => workflow.enabled)
      .map((workflow) => workflow.slug),
  );

  for (const mode of [...AUTOPILOT_MODES].reverse()) {
    const matchesWorkflowSet = mode.workflowSlugs.every((slug) => enabledSlugs.has(slug))
      && Array.from(enabledSlugs).every((slug) => mode.workflowSlugs.includes(slug));
    if (matchesWorkflowSet && args.autoRoutingEnabled === mode.autoRoutingEnabled) {
      return mode.slug;
    }
  }

  return "custom";
}

function migrateWorkflowCadence(): void {
  renameScheduledWorkflowSlug("daily-briefing", "morning-brief");
  renameScheduledWorkflowSlug("inbox-triage", "inbox-delta");
  renameScheduledWorkflowSlug("task-hygiene", "task-sync");
  setScheduledWorkflowEnabled("daily-briefing", false);
  setScheduledWorkflowEnabled("inbox-triage", false);
  setScheduledWorkflowEnabled("task-hygiene", false);
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const runningWorkflows = new Set<string>();
const lastRunTimestamps = new Map<string, number>();
let triggerWorkflow: WorkflowTrigger | undefined;

function clearTimers(): void {
  for (const timer of timers.values()) {
    clearTimeout(timer);
  }
  timers.clear();
}

function hasActiveHourWindow(workflow: ScheduledWorkflowRecord): boolean {
  return workflow.scheduleKind === "interval"
    && workflow.activeStartHour !== null
    && workflow.activeEndHour !== null;
}

function isWithinActiveHourWindow(workflow: ScheduledWorkflowRecord, timestamp: Date): boolean {
  if (!hasActiveHourWindow(workflow)) {
    return true;
  }

  const dayStart = new Date(timestamp);
  dayStart.setHours(workflow.activeStartHour ?? 0, 0, 0, 0);
  const dayEnd = new Date(timestamp);
  dayEnd.setHours(workflow.activeEndHour ?? 24, 0, 0, 0);
  return timestamp.getTime() >= dayStart.getTime() && timestamp.getTime() < dayEnd.getTime();
}

function computeNextActiveIntervalRun(workflow: ScheduledWorkflowRecord, now: Date): Date {
  const intervalMinutes = workflow.intervalMinutes ?? 60;
  const intervalMs = intervalMinutes * 60_000;
  const dayStart = new Date(now);
  dayStart.setHours(workflow.activeStartHour ?? 0, 0, 0, 0);
  const dayEnd = new Date(now);
  dayEnd.setHours(workflow.activeEndHour ?? 24, 0, 0, 0);

  if (now.getTime() < dayStart.getTime()) {
    return dayStart;
  }
  if (now.getTime() >= dayEnd.getTime()) {
    const nextDayStart = new Date(dayStart);
    nextDayStart.setDate(nextDayStart.getDate() + 1);
    return nextDayStart;
  }

  let next = new Date(dayStart);
  while (next.getTime() < now.getTime()) {
    next = new Date(next.getTime() + intervalMs);
  }
  if (next.getTime() < dayEnd.getTime()) {
    return next;
  }

  const nextDayStart = new Date(dayStart);
  nextDayStart.setDate(nextDayStart.getDate() + 1);
  return nextDayStart;
}

export function computeNextRun(workflow: ScheduledWorkflowRecord, now = new Date()): Date {
  if (workflow.scheduleKind === "daily") {
    const next = new Date(now);
    next.setHours(workflow.hour ?? 8, workflow.minute ?? 0, 0, 0);
    if (next.getTime() <= now.getTime()) {
      next.setDate(next.getDate() + 1);
    }
    return next;
  }

  if (hasActiveHourWindow(workflow)) {
    return computeNextActiveIntervalRun(workflow, now);
  }

  const intervalMinutes = workflow.intervalMinutes ?? 60;
  const intervalMs = intervalMinutes * 60_000;
  if (!workflow.lastRunAt) {
    return new Date(now.getTime() + intervalMs);
  }

  const nowMs = now.getTime();
  const lastRunMs = new Date(workflow.lastRunAt).getTime();
  let nextMs = lastRunMs + intervalMs;
  if (nextMs <= nowMs) {
    const missedIntervals = Math.floor((nowMs - lastRunMs) / intervalMs);
    nextMs = lastRunMs + (missedIntervals + 1) * intervalMs;
  }
  return new Date(nextMs);
}

export function shouldSkipWorkflowRunForDedup(slug: string, startedAt = new Date()): boolean {
  const lastRunTimestamp = lastRunTimestamps.get(slug);
  if (lastRunTimestamp === undefined) {
    return false;
  }
  return startedAt.getTime() - lastRunTimestamp < WORKFLOW_DEDUP_WINDOW_MS;
}

export function recordWorkflowRunTimestampForDedup(slug: string, startedAt = new Date()): void {
  lastRunTimestamps.set(slug, startedAt.getTime());
}

export function resetWorkflowRunDedupState(): void {
  lastRunTimestamps.clear();
}

function scheduleWorkflow(workflow: ScheduledWorkflowRecord): void {
  if (!triggerWorkflow || !workflow.enabled || runningWorkflows.has(workflow.slug)) return;

  const existingNextRun = workflow.nextRunAt ? new Date(workflow.nextRunAt) : undefined;
  const nextRun = !existingNextRun
    || Number.isNaN(existingNextRun.getTime())
    || !isWithinActiveHourWindow(workflow, existingNextRun)
    ? computeNextRun(workflow)
    : existingNextRun;
  const scheduledFor = nextRun.toISOString();
  if (!workflow.nextRunAt || scheduledFor !== workflow.nextRunAt) {
    setScheduledWorkflowNextRun(workflow.slug, scheduledFor);
  }

  const delay = Math.max(1_000, nextRun.getTime() - Date.now());
  const timer = setTimeout(async () => {
    const trigger = triggerWorkflow;
    timers.delete(workflow.slug);
    if (!trigger || runningWorkflows.has(workflow.slug)) {
      refreshChiefOfStaffScheduler();
      return;
    }

    const startedAt = new Date();
    if (shouldSkipWorkflowRunForDedup(workflow.slug, startedAt)) {
      console.log(`[max] Skipping duplicate workflow burst for '${workflow.slug}' — ran within the last 15 minutes.`);
      refreshChiefOfStaffScheduler();
      return;
    }
    recordWorkflowRunTimestampForDedup(workflow.slug, startedAt);
    const next = computeNextRun(
      { ...workflow, lastRunAt: startedAt.toISOString() },
      new Date(startedAt.getTime() + 1_000),
    );
    markScheduledWorkflowRun(workflow.slug, startedAt.toISOString(), next.toISOString());

    let runId: number | undefined;
    try {
      const createdRunId = createWorkflowRun({
        workflowSlug: workflow.slug,
        triggerKind: "scheduled",
        scheduledFor,
      });
      runId = createdRunId;
      startWorkflowRun(createdRunId, { startedAt: startedAt.toISOString() });
    } catch (err) {
      console.error(`[max] Could not persist workflow run for '${workflow.slug}': ${formatError(err)}`);
    }

    runningWorkflows.add(workflow.slug);
    try {
      const prompt = workflow.slug === "inbox-delta"
        ? buildInboxDeltaPrompt({ graphFallback: !isWorkIqHealthy() })
        : workflow.slug === "morning-brief"
          ? buildMorningBriefPrompt()
          : workflow.prompt;
      await Promise.resolve().then(() => trigger({ slug: workflow.slug, prompt, runId }));
    } catch (err) {
      if (runId) {
        try {
          failWorkflowRun(runId, {
            completedAt: new Date().toISOString(),
            errorMessage: formatError(err),
          });
        } catch (persistErr) {
          console.error(`[max] Could not mark workflow run ${runId} as failed: ${formatError(persistErr)}`);
        }
      }
      console.error(`[max] Scheduled workflow '${workflow.slug}' failed: ${formatError(err)}`);
    } finally {
      runningWorkflows.delete(workflow.slug);
      refreshChiefOfStaffScheduler();
    }
  }, delay);

  timer.unref?.();
  timers.set(workflow.slug, timer);
}

export function refreshChiefOfStaffScheduler(): void {
  clearTimers();
  if (!triggerWorkflow) return;

  const workflows = listScheduledWorkflows();
  for (const workflow of workflows) {
    scheduleWorkflow(workflow);
  }
}

export function startChiefOfStaffScheduler(trigger: WorkflowTrigger): void {
  triggerWorkflow = trigger;
  migrateWorkflowCadence();
  seedScheduledWorkflows(buildDefaultWorkflows());
  refreshChiefOfStaffScheduler();
}

export function stopChiefOfStaffScheduler(): void {
  clearTimers();
  resetWorkflowRunDedupState();
  triggerWorkflow = undefined;
}
