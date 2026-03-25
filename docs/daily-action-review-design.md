# Daily Action Review — Design Document

**Author:** Neo (Lead/Architect)  
**Date:** 2026-07-31  
**Status:** Ready for implementation  
**Implements:** Jonas's calibration mechanism + inverted-autonomy fix  
**Implementor:** Tank

---

## 1. Problem Statement

Two things are wrong with Max's current autonomy model:

1. **Inverted boundaries**: Email auto-flagging and task creation (low-risk, fully reversible) are proposal-gated. Meeting notes for internal meetings Jonas didn't attend are written automatically. The risk allocation is backwards.

2. **No calibration loop**: Max has no way to learn from Jonas's reactions to its autonomous actions. The `record_inbox_triage_feedback` tool handles email corrections, but there's no general mechanism to say "that task creation was wrong" or "that meeting note was unnecessary."

---

## 2. Architecture Overview

```
┌─────────────────────────────────────────────────────────┐
│                   MAX AUTONOMOUS ACTIONS                 │
│  create_task │ write_note │ flag_email │ fulfill_commit   │
└─────────────────────┬───────────────────────────────────┘
                       │ log_autonomous_action()
                       ▼
         ┌─────────────────────────────┐
         │   autonomous_action_log     │  ← new SQLite table
         │   (id, type, description,  │
         │    entity_id, triggered_at) │
         └─────────────┬───────────────┘
                       │
            18:00 daily workflow
                       │
                       ▼
         ┌─────────────────────────────┐
         │  daily-action-review        │  ← new scheduler workflow
         │  workflow prompt            │
         └─────────────┬───────────────┘
                       │ send Telegram card with buttons
                       ▼
         ┌─────────────────────────────────────────────────┐
         │  Telegram Review Card                           │
         │  ┌──────────────────────────────────────────┐  │
         │  │ 🔍 Daily Review — Thu Jul 31              │  │
         │  │ Max took 5 actions today                  │  │
         │  │                                           │  │
         │  │ 1. 📋 Created task "Follow-up w/ Sarah"   │  │
         │  │    Source: Design Review meeting           │  │
         │  │    [👍 Good]  [👎 Wrong]                  │  │
         │  │                                           │  │
         │  │ 2. 📝 Wrote meeting note: Design Review   │  │
         │  │    Path: 20 Projects/X/Meetings/...       │  │
         │  │    [👍 Good]  [👎 Wrong]                  │  │
         │  └──────────────────────────────────────────┘  │
         └─────────────┬───────────────────────────────────┘
                       │ callback: review:verdict:{id}:{👍|👎}
                       ▼
         ┌─────────────────────────────┐
         │   feedback_log              │  ← existing table (M6)
         │   + action_review_verdicts  │  ← new table
         └─────────────┬───────────────┘
                       │
          ┌────────────┴──────────────┐
          │                           │
          ▼                           ▼
  session_reflections          approval_rates
  type='judgment'              per action_type
  (→ recent_judgments          (→ autonomy boundary
  in core context)              calibration)
```

---

## 3. Database Schema

### 3.1 New Table: `autonomous_action_log`

```sql
CREATE TABLE IF NOT EXISTS autonomous_action_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action_type TEXT NOT NULL CHECK(action_type IN (
    'task_created',
    'task_completed',
    'note_written',
    'email_flagged',
    'commitment_fulfilled',
    'contact_updated',
    'workstream_updated',
    'memory_saved'
  )),
  description TEXT NOT NULL,      -- Human-readable: "Created task 'Follow-up with Sarah'"
  entity_id TEXT,                 -- entity_catalog ID or external ID if available
  entity_type TEXT,               -- 'task', 'note', 'email', 'meeting'
  workflow_slug TEXT,             -- which workflow triggered this action
  workflow_run_id INTEGER,        -- FK to workflow_runs.id
  source_context TEXT,            -- e.g. meeting title, email subject, that caused the action
  review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK(review_status IN ('pending', 'reviewed', 'skipped', 'expired')),
  triggered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_autonomous_action_log_review_status
  ON autonomous_action_log (review_status, triggered_at DESC);

CREATE INDEX IF NOT EXISTS idx_autonomous_action_log_action_type
  ON autonomous_action_log (action_type, triggered_at DESC);
```

### 3.2 New Table: `action_review_verdicts`

```sql
CREATE TABLE IF NOT EXISTS action_review_verdicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action_id INTEGER NOT NULL REFERENCES autonomous_action_log(id),
  verdict TEXT NOT NULL CHECK(verdict IN ('good', 'wrong')),
  feedback_text TEXT,             -- optional freeform comment from Jonas
  recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_action_review_verdicts_action_id
  ON action_review_verdicts (action_id);
```

### 3.3 Existing Table: `feedback_log` (M6, extend usage)

The `feedback_log` table (already created in M6) tracks proposal decisions. Extend its `category` usage to include `'autonomous_action'` and `'autonomy_calibration'`:

```sql
-- No schema change needed; new categories are text values
-- feedback_log.category: 'autonomous_action' | 'autonomy_calibration'
-- feedback_log.item_id: autonomous_action_log.id (as TEXT)
-- feedback_log.action: 'approved' | 'rejected'
-- feedback_log.context_json: { action_type, description, workflow_slug }
```

Both tables are updated on verdict receipt. `action_review_verdicts` is the primary store; `feedback_log` provides unified ML signal across proposals + actions.

### 3.4 New DB Functions

```typescript
// Store an autonomous action for review
export function logAutonomousAction(opts: {
  actionType: AutonomousActionType;
  description: string;
  entityId?: string;
  entityType?: string;
  workflowSlug?: string;
  workflowRunId?: number;
  sourceContext?: string;
}): number;  // returns id

// Get today's pending review actions (for daily-action-review workflow)
export function getTodaysPendingActions(sinceHours?: number): AutonomousActionRow[];

// Record a verdict from Telegram callback
export function recordActionVerdict(actionId: number, verdict: 'good' | 'wrong', feedbackText?: string): void;

// Compute approval rate per action_type (last N days)
export function getApprovalRates(days?: number): ApprovalRateSummary[];
```

---

## 4. Scheduler Integration

### 4.1 New Workflow: `daily-action-review`

Add to `buildDefaultWorkflows()` in `src/scheduler/index.ts`:

```typescript
{
  slug: "daily-action-review",
  description: "Send end-of-day action review card to Telegram for Jonas to judge each autonomous action.",
  prompt: buildDailyActionReviewPrompt(),
  scheduleKind: "daily",
  hour: 18,
  minute: 0,
  enabled: true,
},
```

**Timing rationale**: 18:00 is after work hours start to wind down, after the 17:00 daily-summary, and before Jonas likely disengages from work context.

### 4.2 Workflow Prompt: `buildDailyActionReviewPrompt()`

```typescript
export function buildDailyActionReviewPrompt(): string {
  return [
    "Run the daily action review.",
    "Call `get_todays_autonomous_actions` to get today's pending autonomous actions (last 24h).",
    "If there are 0 actions, send a single Telegram message: 'No autonomous actions to review today.'",
    "Otherwise, format a Telegram review card with the following structure:",
    "  Line 1: '🔍 Daily Review — {weekday date}'",
    "  Line 2: 'Max took {N} action{s} today. Tap 👍 Good or 👎 Wrong for each:'",
    "  Line 3: blank",
    "  For each action (max 10, skip memory_saved): numbered item with emoji by type, description, source context on second line, then [👍 Good] [👎 Wrong] inline keyboard buttons.",
    "  Use emoji: 📋 for tasks, 📝 for notes, 📧 for email flags, ✅ for commitments fulfilled, 👤 for contact updates.",
    "  Final line: 'Reply /skip_review to mark all as OK.' followed by your action review message ID stored in max_state as 'daily_review_message_id'.",
    "Send via Telegram bot. Store the list of action_ids in max_state as 'daily_review_pending_ids' (JSON array).",
    "This is a silent background workflow — do not send secondary messages or summaries beyond the review card.",
  ].join(" ");
}
```

### 4.3 New Tool: `get_todays_autonomous_actions`

Add to `src/copilot/tools.ts`:

```typescript
defineTool("get_todays_autonomous_actions", {
  description: "Get autonomous actions Max took in the last 24h that are pending review.",
  parameters: z.object({
    hours: z.number().int().min(1).max(48).optional()
      .describe("How many hours to look back (default 24)"),
  }),
  handler: async (args) => {
    const actions = getTodaysPendingActions(args.hours ?? 24);
    if (actions.length === 0) return "No pending actions to review.";
    return JSON.stringify(actions, null, 2);
  },
}),
```

---

## 5. Telegram UI Mockup

```
🔍 Daily Review — Thursday Jul 31
Max took 5 actions today. Tap 👍 or 👎 for each:

1. 📋 Created task "Follow up with Sarah on budget"
   Source: Design Review meeting
[👍 Good] [👎 Wrong]

2. 📝 Wrote meeting note: 2026-07-31 Design Review.md
   Path: 20 Projects/Copilot Platform/Meetings/
[👍 Good] [👎 Wrong]

3. 📧 Flagged email "Q3 Budget Signoff" from Alex Chen
   Reason: High-priority external, action required
[👍 Good] [👎 Wrong]

4. ✅ Fulfilled commitment "Send budget template to Alex"
   Due: 2026-07-31
[👍 Good] [👎 Wrong]

5. 👤 Updated last-contact for Sarah Mitchell
   Source: Design Review meeting
[👍 Good] [👎 Wrong]

/skip_review to mark all as OK
```

### Callback Format

```
review:verdict:{action_id}:{good|wrong}
```

On receipt:
1. Call `recordActionVerdict(action_id, verdict)`
2. Edit the Telegram message to replace that action's buttons with `✅ Marked good` or `❌ Marked wrong`
3. When all actions reviewed (or user sends `/skip_review`): send one-line summary "Review done. 4 good, 1 wrong. Learning updated."

### Optional Follow-up

If verdict is `wrong`, Telegram sends:
```
What was wrong with that? (optional — reply or tap Skip)
[Skip] [Task shouldn't exist] [Wrong content] [Wrong timing] [Other]
```

Capture the category as `feedback_text` in `action_review_verdicts`.

---

## 6. Feedback → Learning Loop

### 6.1 Immediate Effect (same day)

When a `wrong` verdict is received:
1. Write a `session_reflections` entry:
   - `reflection_type = 'judgment'`
   - `content = "Action '${action_type}' on '${description}' was judged wrong by Jonas. Source: ${source_context}. Feedback: ${feedback_text ?? 'none'}"`
   - `workflow_slug = 'daily-action-review'`
2. Call `refreshCoreContext()` to rebuild Tier 1 with the new judgment

The `recent_judgments` section of core context (already wired in `core-context.ts`) will surface this in the next session.

### 6.2 Medium-Term (weekly, 7+ verdicts per type)

Weekly (run as part of `memory-promotion` workflow or new `autonomy-calibration` sub-phase):

```typescript
const rates = getApprovalRates(14);  // last 14 days
for (const rate of rates) {
  if (rate.total >= 7) {
    if (rate.approvalRate < 0.50) {
      // Too many wrong verdicts — write a preference memory
      addMemory("preference", 
        `Action type '${rate.actionType}' has ${Math.round(rate.approvalRate*100)}% approval over 14 days. ` +
        `Jonas wants this gated more carefully.`
      );
    } else if (rate.approvalRate >= 0.90 && rate.total >= 14) {
      // High confidence approval — write an expansion memory
      addMemory("preference",
        `Action type '${rate.actionType}' has ${Math.round(rate.approvalRate*100)}% approval over 14 days (${rate.total} samples). ` +
        `Jonas trusts Max's judgment here — no proposals needed.`
      );
    }
  }
}
```

These land in `memory_promotions` via the existing recall-frequency promotion system.

### 6.3 Long-Term (automated scope expansion)

After 14+ days with ≥90% approval rate on a specific action_type, write a formal autonomy expansion record to `session_reflections` type='preference':

```
"After 14 days of 93% approval on 'email_flagged' actions, email flagging has earned full autonomy. No calibration needed."
```

This surfaces in `recent_judgments` and informs Max's behavior without requiring a code change to `system-message.ts`.

---

## 7. Immediate Autonomy Fixes (system-message.ts)

These are code changes to make now, before the review system ships.

### Fix 1: Email Flagging → Autonomous

**Current (wrong)**:
```
- **Email sends and Outlook mutations** (flag, move, archive): Always stage a proposal. Never send, flag, or move email without Jonas's explicit approval.
```

**Fix**:
```
- **Email sends** (external-facing): Always stage a proposal. Never send email without Jonas's explicit approval.
- **Email flagging**: Autonomous. Flag important emails and report what you flagged. Flagging is fully reversible and has zero external side effects.
- **Email moves to folders and archive**: Stage a proposal. These reorganize the inbox in ways that may be hard to undo.
```

**Rationale**: Flagging is a local annotation with zero external impact. The current rule treats it identically to sending an email — that's wrong.

### Fix 2: Meeting Notes for Non-Attended Meetings → Gated

**Add to meeting-note-sync workflow prompt** (`buildMeetingNoteSyncPrompt()`):

```typescript
"Before writing a meeting note, check if Jonas was an active participant: look at isOrganizer on the event, or check if Jonas's email (from chiefOfStaffProfile) appears in the attendees list. If Jonas is neither the organizer nor an attendee, skip the meeting note entirely — it is not his meeting to document.",
"If the meeting is ambiguous (Jonas invited but no response status available), write a minimal stub note with just title, date, and attendees — do not attempt to reconstruct content.",
```

**Note on responseStatus**: The current `CalendarEvent` type does not expose attendee response status (accepted/declined). Tank should add `responseStatus?: 'accepted' | 'tentative' | 'declined' | 'none'` to `CalendarAttendee` by fetching `attendees.status.response` from the Graph calendarView endpoint. Until that's done, use `isOrganizer` as the primary signal.

### Fix 3: Task Creation → Already Correct, But Clarify

The system message already says task creation is autonomous. The confusion is likely in the `follow-through-loop` prompt which says to call `prepare_todoist_create_execution` before mutating. That call is fine — it's not a proposal, it's a preparation step. No change needed. The issue is Max sometimes double-checks by staging proposals anyway. Add to system message:

```
- **Todoist task creation from meetings and follow-ups**: Do it immediately, no proposal. The `prepare_todoist_create_execution` tool is a preparation step, not a gate — execute the result directly after calling it.
```

---

## 8. Prior Art Integration

### 8.1 `record_inbox_triage_feedback` → Extend Pattern

The existing tool stores email feedback as `memories` with the `INBOX_TRIAGE_MEMORY_TAG` prefix. The daily action review system is the generalization of this pattern to all action types.

The `getInboxTriageFeedback()` query pulls these memories back when needed for triage context. The parallel for action review is `getApprovalRates()` — statistical aggregation rather than verbatim replay.

### 8.2 `memory_promotions` → Auto-promotion of Calibration Facts

Once a preference memory is written (section 6.2 above), the existing `memory-promotion` workflow naturally promotes it into core context via recall frequency. No new machinery needed.

### 8.3 `recent_judgments` → Already Wired

`buildRecentJudgmentsSection()` in `core-context.ts` pulls `session_reflections` type='judgment' from the last 30 days. Writing verdicts as judgments means they automatically surface in the next Copilot session. Zero integration work.

### 8.4 `feedback_log` → Dual Write

The M6 `feedback_log` table is already written to when Jonas approves/rejects proposals. Dual-writing `action_review_verdicts` to `feedback_log` with category `'autonomous_action'` gives a unified approval-rate source for M6's learning-loop analytics. The `get_workflow_health_scorecard` tool can then include action calibration stats.

---

## 9. Implementation Phases

### Phase 1 — Foundation (Tank, ~4h)

1. Add `autonomous_action_log` table to `db.ts` (migration)
2. Add `action_review_verdicts` table to `db.ts` (migration)
3. Add `logAutonomousAction()` function to `db.ts`
4. Add `getTodaysPendingActions()` function to `db.ts`
5. Add `recordActionVerdict()` function to `db.ts`
6. Add `getApprovalRates()` function to `db.ts`
7. Add `get_todays_autonomous_actions` tool to `tools.ts`

### Phase 2 — Autonomy Fixes (Tank, ~2h)

1. Edit `system-message.ts`: separate email flagging from email sends
2. Edit `system-message.ts`: clarify task creation is proposal-free
3. Edit `buildMeetingNoteSyncPrompt()`: add attendance check
4. Expose `responseStatus` in `CalendarAttendee` + `parseCalendarEvent` + Graph query

### Phase 3 — Review Workflow (Tank, ~3h)

1. Add `buildDailyActionReviewPrompt()` to `scheduler/index.ts`
2. Add `daily-action-review` to `buildDefaultWorkflows()`
3. Add Telegram callback handler for `review:verdict:{id}:{verdict}`
4. Wire `/skip_review` command in bot

### Phase 4 — Feedback Loop (Tank, ~3h)

1. Write `wrong` verdicts as `session_reflections` type='judgment'
2. Call `refreshCoreContext()` after verdict write
3. Add approval-rate computation to `memory-promotion` workflow
4. Dual-write to `feedback_log` for unified analytics

### Phase 5 — Action Logging Instrumentation (Tank, ~3h)

Insert `logAutonomousAction()` calls at key action sites:
- `create_meeting_note` tool handler
- Todoist task creation in tools.ts
- Email flag proposal approval handler
- `fulfill_commitment` tool handler
- `update_person_last_contact` tool handler

---

## 10. Open Questions for Jonas

1. **Max 10 actions per review**: Is 10 items too many? Should we cap at 7 and roll smaller reviews into the next day?
2. **Skip threshold**: After how many consecutive 👍 verdicts on a type should Max stop asking for reviews on that type? Suggested: 20 consecutive good verdicts = earned trust, skip that type from future reviews.
3. **Feedback categories for 👎**: The preset options (Task shouldn't exist / Wrong content / Wrong timing / Other) — do these cover your mental model or should we start simpler with just freeform text?
4. **Review window**: 24h lookback vs. rolling to next review (catching actions Max took late at night for yesterday). Suggested: rolling to last review time stored in `max_state`.

---

## 11. Files to Change

| File | Change |
|------|--------|
| `src/store/db.ts` | Add tables + functions (Phase 1) |
| `src/copilot/system-message.ts` | Autonomy fixes (Phase 2) |
| `src/graph/calendar.ts` | Add responseStatus to CalendarAttendee (Phase 2) |
| `src/obsidian/meeting-notes.ts` | MeetingAttendee update for responseStatus (Phase 2) |
| `src/scheduler/index.ts` | New workflow + prompt (Phase 3) |
| `src/copilot/tools.ts` | New tool + logging calls (Phase 1 + 5) |
| `src/telegram/bot.ts` | Callback handler + /skip_review (Phase 3) |
| `src/memory/core-context.ts` | No change needed (already wired) |
