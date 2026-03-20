import {
  listScheduledWorkflows,
  markScheduledWorkflowRun,
  seedScheduledWorkflows,
  setScheduledWorkflowNextRun,
  type ScheduledWorkflowRecord,
  type ScheduledWorkflowSeed,
} from "../store/db.js";
import { chiefOfStaffProfile } from "../config.js";

type WorkflowTrigger = (workflow: Pick<ScheduledWorkflowRecord, "slug" | "prompt">) => void | Promise<void>;

export function buildDailyBriefingPrompt(): string {
  return [
    "Run the daily briefing using the `briefings` skill.",
    "Use the chief-of-staff profile defaults for Todoist, QMD, languages, and vault conventions.",
    "Use WorkIQ / M365 for email, calendar, and document context if available.",
    "Use Todoist for task hygiene, QMD for notes, and OneDrive / SharePoint context when available.",
    "Summarize urgent items, today's meetings, overdue follow-ups, blocked tasks, and recommended next actions.",
    "Keep any side effects behind the current permission policy.",
  ].join(" ");
}

export function buildInboxTriagePrompt(opts?: {
  userInitiated?: boolean;
  forceReviewOnly?: boolean;
}): string {
  const lines = [
    "Run inbox triage using the `inbox-triage` skill.",
    "Use the chief-of-staff profile defaults for task routing and vault context.",
    "Consult stored inbox triage preferences and feedback before scoring. Use `list_inbox_triage_feedback` first, and fall back to `recall` when needed.",
    "Start with WorkIQ-backed semantic triage. If WorkIQ is unavailable, low-confidence, or you need folder-complete Outlook coverage, use `delegate_followup_email_review` instead of guessing from partial inbox context.",
    "Check for important unresponded emails, stakeholders needing a reply, and messages that should become Todoist follow-ups.",
    "Anything addressed directly to Jonas with a concrete next step should rank above otherwise similar CC or FYI mail.",
    "Separate true inbox urgency from work that should be captured as a Todoist follow-up and from CC-only watchlist items.",
    "If a message clearly requires Jonas to act, keep it on the flag/review path. Do not demote it to watchlist or ignore just because the urgency is moderate.",
    "Follow-up suggestions are additive guidance, not an alternative bucket for action-required mail. If Jonas needs to act, keep the item visible under review/flag consideration even when you also recommend a task.",
    "Keep CC-only customer, deal-desk, billing, or continuity-risk threads visible under `Needs review`, but do not treat them as auto-flag or task candidates unless Jonas is explicitly the next-step owner.",
    "Do not keep account or partner context on the watchlist purely because the account matters; without an explicit ask, named owner, concrete risk, or next step, it can be ignored.",
    "Treat structured internal action systems such as HR, compliance, executive prep, or account-team action mail as real work only when they contain explicit action language, action items, confirmations, or due dates. Add `Follow-up suggestions` when task tracking helps, but keep them visible on the review/flag path whenever Jonas clearly needs to act.",
    "For borderline or uncertain candidates that should be reviewed for missed flagging, stage a `custom` automation proposal with the specific message context and why it may deserve review.",
    "Return a concise user-facing summary only. Use separate groups for `Flagged in Outlook`, `Needs review`, and `Follow-up suggestions`.",
    "Only put items under `Flagged in Outlook` when an Outlook flag mutation actually succeeded and was verified.",
    "Even after auto-flagging, include the item in the visible summary so Jonas can review the system's decision.",
    "Todoist or custom proposals belong under `Follow-up suggestions`; never describe them as auto-flagged emails.",
    "Do not mention proposal IDs, raw scores, worker names, timeout budgets, or execution mechanics unless Jonas explicitly asks for queue/debug details.",
    "Before staging new Todoist follow-up proposals, review existing pending or approved proposals and avoid duplicates for the same work.",
    "For every clearly actionable item that belongs under `Follow-up suggestions`, stage a `todoist` automation proposal in the same run unless an equivalent pending or approved proposal already exists. Use `source_workflow` `inbox-triage` and include payload JSON that identifies the email and suggested task plan.",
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
    lines.push("This is a repeating background workflow. Before finalizing the report, call `get_shown_items` with workflow_slug `inbox-triage`, item_type `email`, and a recent lookback window (use 24 hours unless the request implies otherwise).");
    lines.push("Suppress previously shown items unless there is materially new urgency, a newly explicit owner or deadline, or the item now belongs in a different bucket than before.");
    lines.push("If the run produces no genuinely new items after dedup, return one short line saying there is no new inbox delta instead of repeating the old queue.");
  }

  lines.push("After you finalize the visible report, call `mark_items_shown` for each email item you actually surfaced to Jonas. Use stable item keys: prefer an Outlook item ID or deeplink identifier; otherwise use sender + subject + received timestamp.");
  lines.push("Do not apply Outlook flags directly from this background run. Return proposal-ready candidate/action plans for any email mutation instead.");
  lines.push("Do not mutate remote systems unless the permission policy allows it.");
  return lines.join(" ");
}

export function buildTaskHygienePrompt(): string {
  return [
    "Run task hygiene using the `followup-ops` and `notes-and-scaffolding` skills.",
    "Use the chief-of-staff profile defaults for Todoist, QMD, and vault conventions.",
    "Inspect Todoist for overdue work, missing structure, waiting items, and follow-ups that should be broken down or rewritten.",
    "Use notes and workplace context when available.",
    "If Todoist, QMD, or other supporting systems are unavailable, still summarize the highest-confidence work signals you can verify, but describe Todoist edits or follow-up actions as recommendations unless you actually staged proposals in this run.",
    "Never say you staged, queued, applied, or closed tasks unless the corresponding automation proposal or mutation call succeeded in this run. If nothing was staged, say you can stage it on request.",
    "If you hit internal runtime or tooling problems, do not send raw ops/debug chatter to Jonas. Either retry quietly or return a brief user-facing blocker without worker names, timeout details, MCP startup notes, or env-var instructions unless he explicitly asks to debug Max.",
  ].join(" ");
}

export function buildMeetingPrepScanPrompt(): string {
  return [
    "Run the meeting-prep scan using the `chief-of-staff` and `followup-ops` skills.",
    "Use the chief-of-staff profile defaults for notes, tasks, and drafting language.",
    "Look for upcoming meetings that need agendas, briefing notes, or supporting documents.",
    "Draft prep suggestions and highlight any missing material.",
    "Return a concise user-facing summary only. Leave proposal IDs and internal execution details out unless Jonas asks for them.",
  ].join(" ");
}

function buildDefaultWorkflows(): ScheduledWorkflowSeed[] {
  return [
    {
      slug: "daily-briefing",
      description: "Prepare a morning chief-of-staff briefing across mail, meetings, tasks, and notes.",
      prompt: buildDailyBriefingPrompt(),
      scheduleKind: "daily",
      hour: 8,
      minute: 0,
      enabled: true,
    },
    {
      slug: "inbox-triage",
      description: "Review new inbox activity and highlight follow-up candidates.",
      prompt: buildInboxTriagePrompt(),
      scheduleKind: "interval",
      intervalMinutes: 180,
      enabled: false,
    },
    {
      slug: "task-hygiene",
      description: "Review Todoist structure, stale tasks, and follow-up drift.",
      prompt: buildTaskHygienePrompt(),
      scheduleKind: "interval",
      intervalMinutes: 360,
      enabled: false,
    },
    {
      slug: "meeting-prep-scan",
      description: "Look ahead for upcoming meetings that need preparation.",
      prompt: buildMeetingPrepScanPrompt(),
      scheduleKind: "interval",
      intervalMinutes: 240,
      enabled: false,
    },
  ];
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const runningWorkflows = new Set<string>();
let triggerWorkflow: WorkflowTrigger | undefined;

function clearTimers(): void {
  for (const timer of timers.values()) {
    clearTimeout(timer);
  }
  timers.clear();
}

function computeNextRun(workflow: ScheduledWorkflowRecord, now = new Date()): Date {
  if (workflow.scheduleKind === "daily") {
    const next = new Date(now);
    next.setHours(workflow.hour ?? 8, workflow.minute ?? 0, 0, 0);
    if (next.getTime() <= now.getTime()) {
      next.setDate(next.getDate() + 1);
    }
    return next;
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

function scheduleWorkflow(workflow: ScheduledWorkflowRecord): void {
  if (!triggerWorkflow || !workflow.enabled || runningWorkflows.has(workflow.slug)) return;

  const nextRun = workflow.nextRunAt ? new Date(workflow.nextRunAt) : computeNextRun(workflow);
  if (!workflow.nextRunAt) {
    setScheduledWorkflowNextRun(workflow.slug, nextRun.toISOString());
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
    const next = computeNextRun(
      { ...workflow, lastRunAt: startedAt.toISOString() },
      new Date(startedAt.getTime() + 1_000),
    );
    markScheduledWorkflowRun(workflow.slug, startedAt.toISOString(), next.toISOString());

    runningWorkflows.add(workflow.slug);
    try {
      await Promise.resolve().then(() => trigger({ slug: workflow.slug, prompt: workflow.prompt }));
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
  seedScheduledWorkflows(buildDefaultWorkflows());
  refreshChiefOfStaffScheduler();
}

export function stopChiefOfStaffScheduler(): void {
  clearTimers();
  triggerWorkflow = undefined;
}
