import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUTOPILOT_MODES,
  buildContextRefreshPrompt,
  buildDailySummaryPrompt,
  buildFollowThroughLoopPrompt,
  buildInboxDeltaPrompt,
  buildMeetingNoteSyncPrompt,
  buildDefaultWorkflows,
  buildMeetingPrepScanPrompt,
  buildMorningBriefPrompt,
  buildTaskSyncPrompt,
  buildWeeklyReviewDraftPrompt,
  buildWeeklyReviewPrompt,
  computeNextRun,
  getDayProfile,
  getDayShape,
  recordWorkflowRunTimestampForDedup,
  resetWorkflowRunDedupState,
  resolveAutopilotMode,
  shouldSkipWorkflowRunForDedup,
} from "./index.js";

const backgroundPromptCases = [
  {
    name: "morning brief",
    prompt: buildMorningBriefPrompt(),
    workflowSlug: "morning-brief",
    legacyWorkflowSlug: "daily-briefing",
    itemType: "briefing-item",
    steadyStateText: "say the day is steady",
  },
  {
    name: "inbox delta",
    prompt: buildInboxDeltaPrompt(),
    workflowSlug: "inbox-delta",
    legacyWorkflowSlug: "inbox-triage",
    itemType: "email",
    steadyStateText: "no new inbox delta",
  },
  {
    name: "task sync",
    prompt: buildTaskSyncPrompt(),
    workflowSlug: "task-sync",
    legacyWorkflowSlug: "task-hygiene",
    itemType: "task-hygiene-item",
    steadyStateText: "no new task sync delta",
  },
  {
    name: "follow-through loop",
    prompt: buildFollowThroughLoopPrompt(),
    workflowSlug: "follow-through-loop",
    itemType: "follow-through-item",
    steadyStateText: "no new follow-through delta",
  },
  {
    name: "meeting prep",
    prompt: buildMeetingPrepScanPrompt(),
    workflowSlug: "meeting-prep-scan",
    itemType: "meeting-prep-item",
    steadyStateText: "no new meeting prep delta",
  },
] as const;

test("background recurring workflow prompts include shared dedup instructions", () => {
  for (const testCase of backgroundPromptCases) {
    assert.ok(
      testCase.prompt.includes(`workflow_slug \`${testCase.workflowSlug}\``),
      `${testCase.name} should name its shared dedup bucket`,
    );
    assert.ok(
      testCase.prompt.includes(`item_type \`${testCase.itemType}\``),
      `${testCase.name} should name its item type`,
    );
    if ("legacyWorkflowSlug" in testCase) {
      assert.ok(
        testCase.prompt.includes(`workflow_slugs [\`${testCase.legacyWorkflowSlug}\`]`),
        `${testCase.name} should carry forward legacy dedup scope`,
      );
    }
    assert.match(
      testCase.prompt,
      /call `mark_items_shown`/,
      `${testCase.name} should record surfaced items`,
    );
    assert.match(
      testCase.prompt,
      new RegExp(testCase.steadyStateText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      `${testCase.name} should explain the steady-state fallback`,
    );
  }
});

test("task sync prompt bootstraps Todoist task workgraph backfill before reconciliation", () => {
  const prompt = buildTaskSyncPrompt();
  assert.match(prompt, /call `get_goals` before prioritizing tasks/i);
  assert.match(prompt, /call `backfill_todoist_tasks_workgraph`/);
  assert.match(
    prompt,
    /call `prepare_todoist_create_execution`, `prepare_todoist_reschedule_execution`, `prepare_todoist_update_execution`, or `prepare_todoist_enrichment_execution` before mutating anything/i,
  );
  assert.match(prompt, /apply those exact `todoist-update-tasks` batches in the same run/i);
  assert.match(prompt, /stage those exact payloads in the same run/i);
  assert.match(prompt, /explicitly summarize rewrite-only enrichment blocks that still need review/i);
  assert.match(prompt, /call `prepare_note_write_proposal` or `prepare_file_write_proposal` before staging local write proposals/i);
  assert.match(prompt, /Use normal write mode for scheduled runs/);
  assert.match(prompt, /only `managed` tasks may receive autonomous hygiene/i);
  assert.match(prompt, /`dedup-only` tasks should still block duplicate creation, but any edit stays proposal-first/i);
});

test("meeting prep prompt treats Obsidian and QMD as the canonical prep context", () => {
  const prompt = buildMeetingPrepScanPrompt();
  assert.match(prompt, /Obsidian\/QMD as the canonical work knowledge base/i);
  assert.match(prompt, /relevant project, people, and recent meeting-note context/i);
});

test("meeting note sync prompt only writes notes for attended meetings", () => {
  const prompt = buildMeetingNoteSyncPrompt();
  assert.match(prompt, /Only write notes for ended meetings that Jonas actually attended or owned/i);
  assert.match(prompt, /responseStatus as `accepted`, `tentative`, or `organizer`/i);
  assert.match(prompt, /Skip meetings when Jonas declined or never responded/i);
  assert.match(prompt, /skip likely optional meetings with 50\+ attendees/i);
  assert.match(prompt, /skip Training\/Learning sessions/i);
});

test("default workflows include daily note enrichment after daily meeting prep", () => {
  const workflows = buildDefaultWorkflows();
  const meetingPrepIndex = workflows.findIndex((workflow) => workflow.slug === "daily-meeting-prep");
  const enrichmentIndex = workflows.findIndex((workflow) => workflow.slug === "daily-note-enrichment");

  assert.ok(meetingPrepIndex >= 0, "daily meeting prep workflow should exist");
  assert.ok(enrichmentIndex >= 0, "daily note enrichment workflow should exist");
  assert.ok(enrichmentIndex > meetingPrepIndex, "daily note enrichment should run after meeting prep");
  assert.equal(workflows[enrichmentIndex]?.hour, 7);
  assert.equal(workflows[enrichmentIndex]?.minute, 20);
});

test("morning brief prompt mentions workflow health scorecard for degraded automation", () => {
  const prompt = buildMorningBriefPrompt();
  assert.match(prompt, /call `get_workflow_health_scorecard`/i);
  assert.match(prompt, /degraded or failing/i);
});

test("morning brief prompt prioritizes Graph cache and fixed section order", () => {
  const prompt = buildMorningBriefPrompt();
  assert.match(prompt, /call `get_goals` first/i);
  assert.match(prompt, /Start with Graph cache for speed/i);
  assert.match(prompt, /call `get_calendar_events` with days_ahead=1/i);
  assert.match(prompt, /call `get_recent_mail`/i);
  assert.match(prompt, /7-day cache window/i);
  assert.match(prompt, /Missed important emails/i);
  assert.match(prompt, /People Radar/i);
  assert.match(
    prompt,
    /exactly these top-level sections in this order: `Timeline`, `Email highlights`, `Open items`, `Priority alignment`, `Risk flags`, and `Health`/i,
  );
  assert.match(prompt, /meetings with no prep, back-to-back meetings with no buffer, and unanswered email from key contacts older than 24 hours/i);
});

test("morning brief prompt includes priority alignment guidance", () => {
  const prompt = buildMorningBriefPrompt();
  assert.match(prompt, /Use the `Priority alignment` section/i);
  assert.match(prompt, /strategic work vs\. reactive work/i);
});

test("morning brief prompt appends compound risk heads-up guidance", () => {
  const prompt = buildMorningBriefPrompt();
  assert.match(prompt, /`⚠️ Heads up` subsection/i);
  assert.match(prompt, /maximum of 3 items/i);
  assert.match(prompt, /QBR in ≤5 days/i);
  assert.match(prompt, /unanswered email older than 48 hours/i);
  assert.match(prompt, /overdue commitment plus a meeting with that stakeholder this week/i);
});

test("context refresh prompt filters large meeting rosters before upserting contacts", () => {
  const prompt = buildContextRefreshPrompt();
  assert.match(prompt, /Do not dump full attendee rosters/i);
  assert.match(prompt, /more than 15 attendees/i);
  assert.match(prompt, /Exclude room resources, distribution lists, and unknown external attendees/i);
  assert.match(prompt, /do not bulk-create contacts from large meeting rosters/i);
});

test("day shape detection classifies heavy, normal, and light meeting loads", () => {
  const now = new Date("2026-07-24T08:00:00");
  const makeEvent = (hour: number) => ({
    id: `evt-${hour}`,
    subject: `Meeting ${hour}`,
    start: `2026-07-24T${String(hour).padStart(2, "0")}:00:00`,
    end: `2026-07-24T${String(hour + 1).padStart(2, "0")}:00:00`,
    attendees: [],
    teamsLink: null,
    location: null,
    bodyPreview: null,
  });

  assert.equal(getDayShape(now, [makeEvent(9), makeEvent(11), makeEvent(13), makeEvent(15)]), "heavy");
  assert.equal(getDayShape(now, [makeEvent(9), makeEvent(13)]), "normal");
  assert.equal(getDayShape(now, [makeEvent(10)]), "light");
  assert.equal(getDayShape(now, null), "light");
});

test("day profile returns richer meeting telemetry", () => {
  const now = new Date("2026-07-24T08:00:00");
  const events = [
    {
      id: "evt-1",
      subject: "Customer review",
      start: "2026-07-24T09:00:00",
      end: "2026-07-24T10:00:00",
      attendees: [{ name: "Alex", email: "alex@contoso.com" }],
      teamsLink: null,
      location: null,
      bodyPreview: null,
    },
    {
      id: "evt-2",
      subject: "Internal sync",
      start: "2026-07-24T10:10:00",
      end: "2026-07-24T11:10:00",
      attendees: [{ name: "Sam", email: "sam@microsoft.com" }],
      teamsLink: null,
      location: null,
      bodyPreview: null,
    },
  ];

  assert.deepEqual(getDayProfile(now, events), {
    meetingCount: 2,
    meetingHours: 2,
    hasExternalMeetings: true,
    backToBackCount: 1,
    shape: "normal",
  });
});

test("morning brief prompt includes adaptive day-shape guidance and empty-section guardrails", () => {
  const prompt = buildMorningBriefPrompt();
  assert.match(prompt, /Adapt your output length and focus to the day's shape/i);
  assert.match(prompt, /Skip empty sections entirely/i);
  assert.match(prompt, /Today's calendar is (heavy|light|balanced)/i);
});

test("daily summary prompt uses the snapshot tool and suppresses no-op summaries", () => {
  const prompt = buildDailySummaryPrompt();
  assert.match(prompt, /call `get_daily_summary_snapshot` first/i);
  assert.match(prompt, /Return 3-8 short lines total/i);
  assert.match(prompt, /return exactly: No daily summary to send\./i);
});

test("scheduler dedup suppresses repeated workflow bursts inside 15 minutes", () => {
  resetWorkflowRunDedupState();
  const firstRun = new Date("2026-03-25T10:00:00.000Z");
  const duplicateRun = new Date("2026-03-25T10:10:00.000Z");
  const laterRun = new Date("2026-03-25T10:16:00.000Z");

  assert.equal(shouldSkipWorkflowRunForDedup("graph-refresh", firstRun), false);
  recordWorkflowRunTimestampForDedup("graph-refresh", firstRun);
  assert.equal(shouldSkipWorkflowRunForDedup("graph-refresh", duplicateRun), true);
  assert.equal(shouldSkipWorkflowRunForDedup("graph-refresh", laterRun), false);
  resetWorkflowRunDedupState();
});

test("default workflows include daily action review at 18:00", () => {
  const workflows = buildDefaultWorkflows();
  const workflow = workflows.find((entry) => entry.slug === "daily-action-review");
  assert.ok(workflow);
  assert.equal(workflow?.scheduleKind, "daily");
  assert.equal(workflow?.hour, 18);
  assert.equal(workflow?.minute, 0);
  assert.equal(workflow?.enabled, true);
});

test("follow-through loop prompt packages work into the four operating lanes", () => {
  const prompt = buildFollowThroughLoopPrompt();
  assert.match(prompt, /`chief-of-staff`, `followup-ops`, and `asset-generation` skills/i);
  assert.match(prompt, /exactly these headings: `Email drafts`, `Task updates`, `Notes to write`, and `Assets to generate`/i);
  assert.match(prompt, /prepare_todoist_create_execution`, `prepare_todoist_reschedule_execution`, `prepare_todoist_update_execution`, or `prepare_todoist_enrichment_execution`/i);
  assert.match(prompt, /prepare_note_write_proposal` or `prepare_meeting_note_write_proposal`/i);
  assert.match(prompt, /prepare_file_write_proposal` or `prepare_note_write_proposal`/i);
  assert.match(prompt, /Treat assets as the packaging layer for work that is already grounded in email, tasks, and notes/i);
});

test("inbox delta prompt stages follow-up suggestions through the structured Todoist create executor", () => {
  const prompt = buildInboxDeltaPrompt();
  assert.match(prompt, /call `get_goals` before ranking messages/i);
  assert.match(prompt, /call `prepare_todoist_create_execution` before staging anything/i);
  assert.match(prompt, /If it reports an existing Todoist task match, reuse that context instead of staging a duplicate create/i);
  assert.match(prompt, /stage that exact `todoist` payload/i);
});

test("inbox delta graph fallback prompt switches to cached Graph mail triage", () => {
  const prompt = buildInboxDeltaPrompt({ graphFallback: true });
  assert.match(prompt, /Use `get_recent_mail` to fetch cached Graph API inbox data/i);
  assert.match(prompt, /Do not attempt WorkIQ tools or `delegate_followup_email_review`/i);
  assert.match(prompt, /Graph mail cache provides sender, subject, body preview, importance, and read status across a 7-day lookback/i);
  assert.match(prompt, /Missed important emails/i);
  assert.doesNotMatch(prompt, /Start with WorkIQ-backed semantic triage/i);
});

test("user-initiated workflow prompts bypass shared dedup suppression", () => {
  const prompts = [
    buildMorningBriefPrompt({ userInitiated: true }),
    buildInboxDeltaPrompt({ userInitiated: true, forceReviewOnly: true }),
    buildTaskSyncPrompt({ userInitiated: true }),
    buildFollowThroughLoopPrompt({ userInitiated: true }),
    buildMeetingPrepScanPrompt({ userInitiated: true }),
  ];

  for (const prompt of prompts) {
    assert.doesNotMatch(prompt, /call `get_shown_items`/);
    assert.match(
      prompt,
      /Do not suppress items solely because they were shown in an earlier background report\./,
    );
    assert.match(prompt, /call `mark_items_shown`/);
  }
});

test("morning brief prompt calls out stale pending proposals", () => {
  const prompt = buildMorningBriefPrompt();
  assert.match(prompt, /call `list_automation_proposals` with status=`pending`/i);
  assert.match(prompt, /older than 48 hours/i);
  assert.match(prompt, /surface any proposal older than 48 hours in `Open items`/i);
});

test("default workflow seeds match the core cadence plus optional follow-through lanes", () => {
  const workflows = buildDefaultWorkflows();
  const healthRefresh = workflows.find((workflow) => workflow.slug === "health-refresh");
  const memoryPromotion = workflows.find((workflow) => workflow.slug === "memory-promotion");
  const peopleNotesSync = workflows.find((workflow) => workflow.slug === "people-notes-sync");
  const inboxDelta = workflows.find((workflow) => workflow.slug === "inbox-delta");
  const taskSync = workflows.find((workflow) => workflow.slug === "task-sync");
  const dailySummary = workflows.find((workflow) => workflow.slug === "daily-summary");
  const vaultHealthCheck = workflows.find((workflow) => workflow.slug === "vault-health-check");
  const followThrough = workflows.find((workflow) => workflow.slug === "follow-through-loop");
  const meetingPrep = workflows.find((workflow) => workflow.slug === "meeting-prep-scan");
  const weeklyReview = workflows.find((workflow) => workflow.slug === "weekly-review-draft");
  const weeklyReviewLive = workflows.find((workflow) => workflow.slug === "weekly-review");

  assert.deepEqual(
    healthRefresh && {
      scheduleKind: healthRefresh.scheduleKind,
      hour: healthRefresh.hour,
      minute: healthRefresh.minute,
      enabled: healthRefresh.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 7,
      minute: 0,
      enabled: true,
    },
  );
  assert.deepEqual(
    memoryPromotion && {
      scheduleKind: memoryPromotion.scheduleKind,
      hour: memoryPromotion.hour,
      minute: memoryPromotion.minute,
      enabled: memoryPromotion.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 7,
      minute: 15,
      enabled: true,
    },
  );
  assert.deepEqual(
    peopleNotesSync && {
      scheduleKind: peopleNotesSync.scheduleKind,
      hour: peopleNotesSync.hour,
      minute: peopleNotesSync.minute,
      enabled: peopleNotesSync.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 7,
      minute: 15,
      enabled: true,
    },
  );
  assert.deepEqual(
    inboxDelta && {
      scheduleKind: inboxDelta.scheduleKind,
      intervalMinutes: inboxDelta.intervalMinutes,
      activeStartHour: inboxDelta.activeStartHour,
      activeEndHour: inboxDelta.activeEndHour,
      enabled: inboxDelta.enabled,
    },
    {
      scheduleKind: "interval",
      intervalMinutes: 180,
      activeStartHour: 8,
      activeEndHour: 18,
      enabled: true,
    },
  );
  assert.deepEqual(
    taskSync && {
      scheduleKind: taskSync.scheduleKind,
      hour: taskSync.hour,
      minute: taskSync.minute,
      enabled: taskSync.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 9,
      minute: 30,
      enabled: true,
    },
  );
  assert.deepEqual(
    dailySummary && {
      scheduleKind: dailySummary.scheduleKind,
      hour: dailySummary.hour,
      minute: dailySummary.minute,
      enabled: dailySummary.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 17,
      minute: 0,
      enabled: true,
    },
  );
  assert.deepEqual(
    vaultHealthCheck && {
      scheduleKind: vaultHealthCheck.scheduleKind,
      hour: vaultHealthCheck.hour,
      minute: vaultHealthCheck.minute,
      enabled: vaultHealthCheck.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 6,
      minute: 45,
      enabled: true,
    },
  );
  assert.deepEqual(
    followThrough && {
      scheduleKind: followThrough.scheduleKind,
      hour: followThrough.hour,
      minute: followThrough.minute,
      enabled: followThrough.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 11,
      minute: 0,
      enabled: true,
    },
  );
  assert.equal(meetingPrep?.enabled, true);
  assert.equal(meetingPrep?.intervalMinutes, 120);
  assert.equal(meetingPrep?.activeStartHour, 8);
  assert.equal(meetingPrep?.activeEndHour, 18);
  const morningBrief = workflows.find((workflow) => workflow.slug === "morning-brief");
  assert.deepEqual(
    morningBrief && {
      scheduleKind: morningBrief.scheduleKind,
      hour: morningBrief.hour,
      minute: morningBrief.minute,
      enabled: morningBrief.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 7,
      minute: 30,
      enabled: true,
    },
  );
  assert.deepEqual(
    weeklyReview && {
      scheduleKind: weeklyReview.scheduleKind,
      hour: weeklyReview.hour,
      minute: weeklyReview.minute,
      enabled: weeklyReview.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 16,
      minute: 30,
      enabled: true,
    },
  );
  assert.deepEqual(
    weeklyReviewLive && {
      scheduleKind: weeklyReviewLive.scheduleKind,
      hour: weeklyReviewLive.hour,
      minute: weeklyReviewLive.minute,
      enabled: weeklyReviewLive.enabled,
    },
    {
      scheduleKind: "daily",
      hour: 16,
      minute: 0,
      enabled: true,
    },
  );
});

test("weekly review prompt enforces Friday-only fact drafting with vault health findings", () => {
  const prompt = buildWeeklyReviewDraftPrompt();
  assert.match(prompt, /If today is not Friday/i);
  assert.match(prompt, /fact-only weekly review draft/i);
  assert.match(prompt, /never conclusions, reflections/i);
  assert.match(prompt, /call `run_vault_health_check`/i);
  assert.match(prompt, /call `create_weekly_review_draft`/i);
});

test("weekly review prompt enforces the seven-part staff brief", () => {
  const prompt = buildWeeklyReviewPrompt();
  assert.match(prompt, /Friday 16:00 local time/i);
  assert.match(prompt, /staff-style weekly review/i);
  assert.match(prompt, /What moved forward this week/i);
  assert.match(prompt, /What stalled/i);
  assert.match(prompt, /What slipped/i);
  assert.match(prompt, /What requires escalation/i);
  assert.match(prompt, /What changed externally/i);
  assert.match(prompt, /Top 3 priorities for next week/i);
  assert.match(prompt, /What to stop doing/i);
});

test("interval workflows honor active-hour windows", () => {
  const workflow = {
    slug: "inbox-delta",
    description: "Review inbox changes.",
    prompt: "test",
    scheduleKind: "interval" as const,
    hour: null,
    minute: null,
    intervalMinutes: 180,
    activeStartHour: 8,
    activeEndHour: 18,
    enabled: true,
    lastRunAt: null,
    nextRunAt: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  const beforeHours = computeNextRun(workflow, new Date(2026, 0, 1, 6, 30));
  const midday = computeNextRun(workflow, new Date(2026, 0, 1, 12, 5));
  const afterHours = computeNextRun(workflow, new Date(2026, 0, 1, 18, 0));

  assert.deepEqual(
    [beforeHours.getHours(), beforeHours.getMinutes()],
    [8, 0],
  );
  assert.deepEqual(
    [midday.getHours(), midday.getMinutes()],
    [14, 0],
  );
  assert.deepEqual(
    [afterHours.getDate(), afterHours.getHours(), afterHours.getMinutes()],
    [2, 8, 0],
  );
});

test("autopilot modes describe the intended chief-of-staff operating postures", () => {
  assert.deepEqual(
    AUTOPILOT_MODES.map((mode) => mode.slug),
    ["monitor", "delegate", "fully-agentic"],
  );
  assert.equal(
    AUTOPILOT_MODES.find((mode) => mode.slug === "fully-agentic")?.workflowSlugs.includes("meeting-prep-scan"),
    true,
  );
});

test("autopilot mode resolver distinguishes exact presets from custom tuning", () => {
  assert.equal(
    resolveAutopilotMode({
      workflows: [
        { slug: "overnight-consolidation", enabled: true },
        { slug: "morning-brief", enabled: true },
        { slug: "inbox-delta", enabled: true },
        { slug: "task-sync", enabled: true },
        { slug: "daily-summary", enabled: true },
        { slug: "follow-through-loop", enabled: true },
        { slug: "meeting-prep-scan", enabled: true },
      ],
      autoRoutingEnabled: true,
    }),
    "fully-agentic",
  );

  assert.equal(
    resolveAutopilotMode({
      workflows: [
        { slug: "overnight-consolidation", enabled: true },
        { slug: "morning-brief", enabled: true },
        { slug: "inbox-delta", enabled: true },
        { slug: "task-sync", enabled: true },
        { slug: "daily-summary", enabled: false },
        { slug: "follow-through-loop", enabled: false },
        { slug: "meeting-prep-scan", enabled: false },
      ],
      autoRoutingEnabled: true,
    }),
    "custom",
  );
});
