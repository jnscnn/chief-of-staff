# Technical Audit Report — Max runtime

Date: 2026-03-25

## Scope and method

This audit used two evidence sources:

1. **Code-path inspection** in the repository, with file:line references.
2. **Live runtime evidence** from `C:\Users\jcoenen\.max\max.db` (workflow runs, proposals, action log, contacts, commitments, shown-item dedup state).

I did **not** change application code during this audit.

## Executive summary

Max's current failure mode is **not one bug**. It is a stack of four interacting problems:

1. **Background workflow noise is structurally too high.** Every scheduled workflow completion can flow into Telegram through `runScheduledWorkflow()` → `setProactiveNotify()` → `queueNotification()`, and the live DB shows many workflows executing in **6-run duplicate bursts**. (`src/copilot/orchestrator.ts:238-313`, `src/daemon.ts:551-558`, `src/telegram/notification-queue.ts:106-186`)
2. **Autonomy is overstated in the system message.** The system message says Outlook flagging is autonomous, but the background inbox workflow explicitly says **do not apply Outlook flags directly** and to stage proposal-ready actions instead. (`src/copilot/system-message.ts:49-100`, `src/copilot/system-message.ts:280-292`, `src/scheduler/index.ts:529-546`)
3. **Workflow quality depends too much on prompt obedience.** Meeting-note attendance gating lives in the scheduler prompt, but the meeting-note writer itself does not enforce attendance before writing. (`src/scheduler/index.ts:774-785`, `src/obsidian/meeting-notes.ts:41-101`)
4. **The live database says the autonomy loops are mostly not closing.** Pending proposals are heavily backlogged; `contacts`, `commitments`, `push_events`, and today's `autonomous_action_log` are effectively empty. (Live SQLite evidence)

My blunt assessment: **the running system behaves more like a proposal generator with a noisy scheduler than a clean autonomous chief-of-staff loop.**

---

## 1) Proactive Telegram audit

### All non-user-initiated message paths

These are the proactive paths I found:

| Path | What it does | Code refs |
|---|---|---|
| Scheduled workflow completion routing | Any scheduled workflow terminal result can be normalized and forwarded to proactive notifications. | `src/copilot/orchestrator.ts:238-313` |
| Telegram background notification fanout | Background notifications are routed to Telegram unless filtered as a small no-delta message. | `src/daemon.ts:551-558`, `src/daemon.ts:84-99` |
| Notification batching | Normal notifications batch every 15 minutes, info every hour, urgent immediately. | `src/telegram/notification-queue.ts:106-186` |
| Direct proactive send API | Raw proactive message send path. | `src/telegram/bot.ts:1700-1737` |
| Workflow degraded/recovered alerts | Sends direct operator alerts on degraded workflow states or stuck-proposal recovery. | `src/daemon.ts:111-122`, `src/daemon.ts:384-397` |
| Restart / online pings | Sends “Restarting” and “I’m back online”. | `src/daemon.ts:605-607`, `src/daemon.ts:672-693` |
| Graph auth failure alert | Sends a Telegram warning after 4+ consecutive Graph auth failures. | `src/graph/index.ts:44-58` |
| Commitment / stale-contact nudges | Queues relationship and commitment nudges. | `src/daemon.ts:459-478` |
| Aging reminder workflow | Sends a direct Telegram stale-work reminder on Wed/Fri when something is stale. | `src/daemon.ts:310-343`, `src/scheduler/index.ts:963-969` |
| Graph change processing | Queues Graph-driven breaking-change and meeting-prep nudges. | `src/graph/processing.ts:17-57` |

### Configured workflow cadence vs actual live run volume

Configured default workflows are separate jobs, not one mega-brief. (`src/scheduler/index.ts:805-971`)

Live DB evidence for **today** shows:

| Workflow | Runs today | Notes |
|---|---:|---|
| `graph-refresh` | 178 | Should be every 20 minutes; live data shows repeated 6-run bursts. |
| `meeting-note-sync` | 42 | Far above a clean hourly cadence. |
| `inbox-delta` | 19 | Repeated bursts at the same timestamp. |
| `aging-reminders` | 6 | Same timestamp repeated 6×. |
| `daily-summary` | 6 | Same timestamp repeated 6×. |
| `task-sync` | 6 | Same timestamp repeated 6×. |
| `morning-brief` | 1 | Singleton. |
| `context-refresh` | 1 | Singleton, but still user-facing in practice (see below). |

Representative duplicate bursts from the live DB:

- `graph-refresh`: 6 runs at the same `created_at` for many intervals
- `inbox-delta`: 6 runs at `10:00`, `13:00`, and `16:00`
- `daily-summary`: 6 runs at `16:00`
- `aging-reminders`: 6 runs at `14:00`

This strongly suggests **parallel scheduler instances / daemon multiplicity**, even though I did not conclusively identify the owning process from the process listing.

### How many proactive summaries are being generated per day?

On the sampled day, there were at least **75 candidate background summaries** that could feed Telegram **before** event-driven alerts:

- `morning-brief`: 1
- `context-refresh`: 1
- `inbox-delta`: 19
- `task-sync`: 6
- `daily-summary`: 6
- `meeting-note-sync`: 42

That is **not necessarily 75 Telegram pushes**, because normal-priority items batch every 15 minutes. But it **is** 75 background results entering the notification pipeline, which is already far too much signal pressure for a “chief of staff” surface. (`src/telegram/notification-queue.ts:156-180`)

### Are all of those messages useful?

No.

#### Useful by design

- `morning-brief` can be useful when concise. (`src/scheduler/index.ts:319-481`)
- `inbox-delta` can be useful when it surfaces only materially new mail. (`src/scheduler/index.ts:488-549`)
- `task-sync` can be useful when it stays focused on meaningful deltas. (`src/scheduler/index.ts:559-592`)
- `daily-summary` is useful in principle if it stays outcome-focused. (`src/scheduler/index.ts:791-800`)

#### Not reliably useful in the running system

- **`context-refresh` is supposed to be silent**, but the prompt only says “return a single brief internal status line” and `runScheduledWorkflow()` still forwards the final text to proactive notifications. (`src/scheduler/index.ts:752-760`, `src/copilot/orchestrator.ts:308-312`, `src/daemon.ts:551-558`)
  - Live example: `Internal status: Context refresh complete. Added 3 new contacts...`
- **`meeting-note-sync` produces lots of no-op or near-no-op chatter** like “0 new notes” and “next meeting ends at…”, and those lines are **not** covered by the daemon’s no-delta suppression list. (`src/daemon.ts:84-99`)
- **`daily-summary` currently amplifies scheduler duplication** by reporting inflated workflow counts such as `Inbox-Delta 19×` and `Task sync 6×`, which is operational noise, not value. (`src/scheduler/index.ts:793-800`, `src/store/db.ts:2003-2121`)

### Are all six workflows getting stuffed into one morning briefing?

No. The code does **not** funnel all workflows into one morning-brief message.

- Default workflows are registered as separate scheduled jobs. (`src/scheduler/index.ts:805-971`)
- The morning brief explicitly folds in the **overnight report** and several precomputed sections, but not the entire scheduler surface. (`src/scheduler/index.ts:337-345`, `src/scheduler/index.ts:423-479`)

The real problem is different:

- **multiple independent workflows each generate their own background summary**, and
- **the live system is running several of them in parallel duplicate bursts**.

---

## 2) Autonomous action audit

### What Max claims

The system message presents Max as operating with a relatively broad autonomous profile, including Outlook flagging, approved-zone Obsidian writes, and managed Todoist hygiene. (`src/copilot/system-message.ts:49-100`, `src/copilot/system-message.ts:118-145`, `src/copilot/system-message.ts:280-292`)

Config defaults reinforce that story:

- Todoist autonomous scopes include hygiene, task creation, task update, task comment, and managed-task completion.
- Obsidian writes are allowed in approved collections.
- Explicit approval is still required for destructive actions.

(`src/config.ts:167-191`)

### What the background workflows actually do

The clearest mismatch is inbox flagging:

- The system message says email flagging is autonomous. (`src/copilot/system-message.ts:59`, `src/copilot/system-message.ts:281`, `src/copilot/system-message.ts:286`)
- The background `inbox-delta` prompt explicitly says:
  - run in review-first / proposal mode unless explicitly enabled,
  - **do not apply Outlook flags directly from this background run**, and
  - return proposal-ready action plans instead.

(`src/scheduler/index.ts:527-546`)

### What the live DB says

The runtime database strongly supports the conclusion that Max is **not** closing actions autonomously very often:

- **174** pending automation proposals
- **63** pending for more than 48 hours
- oldest pending proposal from **2026-03-18**
- pending mix dominated by:
  - `create_draft`: 69
  - `create_task`: 63
  - `flag_email`: 20
  - `create_note`: 12
- `autonomous_action_log` for **today**: **0**

This is the operational reason Jonas keeps getting asked for confirmation: the system is staging far more than it is executing.

### Durable state that should exist but does not

Live DB counts:

- `contacts`: **0**
- `commitments`: **0**
- `push_events`: **0**

That matters because Max’s autonomy story depends on having durable relationship, commitment, and push-suppression state. Right now, those loops appear either unpopulated or inactive in practice.

---

## 3) Workflow quality audit

### A. Meeting notes: better than before, but still not hard-safe

The scheduler prompt now contains a proper attendance rule:

- only write notes for meetings Jonas attended or owned
- use `responseStatus`
- skip declined or non-responded meetings

(`src/scheduler/index.ts:774-785`)

But the actual meeting-note writer still writes whatever eligible event it is handed; it does **not** independently verify organizer / RSVP status before writing. (`src/obsidian/meeting-notes.ts:41-101`)

So the correctness boundary is still:

- **prompt-enforced**, not
- **tool-enforced**

Live evidence suggests the prompt often behaves sensibly:

- some runs skip 300+ attendee broadcasts
- some runs skip room-booking / FYI meetings

But the architecture still allows false positives when the prompt slips.

### B. “Silent” workflows are not actually silent

`context-refresh` says:

> “Do not send any Telegram message or user-facing briefing output — this is an internal store update only.”

(`src/scheduler/index.ts:752-760`)

But the plumbing does this:

1. run workflow
2. capture final text
3. normalize it
4. proactively notify

(`src/copilot/orchestrator.ts:285-312`)

And the daemon routes that to Telegram unless it matches a short no-delta pattern. (`src/daemon.ts:84-99`, `src/daemon.ts:551-558`)

That means “internal status only” is **not a real silence guarantee**.

### C. Daily summaries are reporting process noise, not just outcomes

The prompt for `daily-summary` is good on paper:

- concise
- outcome-led
- only mention workflow runs when they help explain user-visible work

(`src/scheduler/index.ts:791-800`)

But the summary snapshot currently counts all of today’s workflow runs from `workflow_runs`. (`src/store/db.ts:2003-2121`)

Because the live scheduler is duplicated, the daily summaries are reporting inflated process data such as:

- `Inbox-Delta 19×`
- `Task sync 6×`
- very high meeting-note write counts

That turns the daily summary into an ops-status report instead of a crisp user-value recap.

### D. Giant name dumps are explainable from the overnight path

The overnight report formatter includes **every risk description verbatim** in the final report text. (`src/overnight/overnight-report.ts:60-72`)

The tomorrow-prep phase emits risk messages like:

> `No contact record for N attendees: name1, name2, ...`

(`src/overnight/tomorrow-prep.ts:460-466`)

That is the code path most likely to produce the “hundreds of names in one message/report” effect Jonas complained about. Even when it is not sent directly to Telegram, it:

- bloats the stored overnight report,
- bloats the next morning-brief prompt because that overnight report is injected back into it.

(`src/scheduler/index.ts:337-345`)

### E. Graph issues are a mix of auth problems and orchestration problems

There is a real auth-timeout path:

- PKCE timeout is hardcoded to 5 minutes. (`src/graph/auth.ts:187-190`)
- Telegram auth alert fires after 4+ consecutive failures. (`src/graph/index.ts:44-58`)

But the live DB also shows a separate failure class:

- historical `graph-refresh` runs failing with `Invalid 'tools': array too long. Expected ... max 128`

So “Graph auth timeout” is likely blending two different issues:

1. real Graph/Edge auth fragility
2. oversized orchestration / tool-surface failures

And the live cadence is clearly unhealthy:

- `graph-refresh` ran **178 times today**
- longest observed run duration was about **5303 seconds** (~88 minutes)

That is incompatible with a clean 20-minute refresh loop. (`src/scheduler/index.ts:918-924`)

---

## 4) Current live issues database

### High-confidence live issues

1. **Scheduler duplication / multi-run bursts**
   - repeated 6-run bursts for `graph-refresh`, `inbox-delta`, `daily-summary`, `task-sync`, and `aging-reminders`
2. **Proposal backlog**
   - 174 pending
   - 63 older than 48h
3. **Autonomy loop not really executing**
   - 0 autonomous actions logged today
4. **Relationship / commitment state not populated**
   - 0 contacts
   - 0 commitments
   - 0 push events
5. **Graph refresh health poor**
   - excessive volume
   - very long durations
   - historical `tools` overflow failures

### Disabled workflows in the live DB

In the live scheduler state, these were disabled:

- `follow-through-loop`
- `meeting-prep-scan`
- `vault-health-check`
- `weekly-review-draft`

That matters because it means some advertised proactive surfaces are not even active in the running system.

---

## 5) System message size / bloat

Measured directly from `src/copilot/system-message.ts`:

- **33,080 characters**
- about **8,270 tokens** by a simple chars/4 estimate
- **295 lines**

The file is doing too many jobs at once:

- autonomy profile
- architecture description
- background-worker rules
- behavior policy
- tool-use policy
- reporting style

Relevant dense sections: `src/copilot/system-message.ts:49-100`, `src/copilot/system-message.ts:118-145`, `src/copilot/system-message.ts:208-223`, `src/copilot/system-message.ts:280-292`

I would not call this the root cause of the `tools array too long` errors — that error is specifically about tool payload size/count — but I **would** call it a major contributor to:

- contradictory behavior
- prompt drift
- harder debugging
- background runs that are doing too much reasoning before acting

---

## 6) Direct answers to the audit questions

### Is Telegram noise real?

**Yes.** The code structure already allows many background summaries into the queue, and the live DB shows massive duplicate execution. The primary noise problem is **scheduler multiplicity + over-forwarding**, not just “too many words in one prompt.”

### Why is Max still asking Jonas so many questions?

Because the autonomy contract is inconsistent:

- the system message claims more autonomy than the background workflows actually use,
- the background inbox loop is still proposal-first for flagging,
- the live proposal queue is badly backed up.

### Are the scheduler workflows actually useful?

Some are useful in principle, but several are either:

- too noisy (`meeting-note-sync`, duplicated `inbox-delta`, duplicated `daily-summary`), or
- not truly silent when they claim to be (`context-refresh`), or
- disabled in the live DB (`follow-through-loop`, `meeting-prep-scan`, `weekly-review-draft`).

### Is the database healthy?

No. It is operational, but the contents show clear autonomy-health problems:

- huge pending proposal queue
- no populated contacts/commitments/push state
- no autonomous actions reviewed today

### Is the system message too bloated?

**Yes.** It is now a large accumulated policy file rather than a tight operating spec.

---

## Highest-priority fixes

1. **Stop the duplicate scheduler execution first.**
   - This is the biggest multiplier on noise.
2. **Separate silent/internal workflows from user-facing notifications in code, not just in prompts.**
   - `context-refresh`, `memory-promotion`, and no-op `meeting-note-sync` runs should not hit Telegram.
3. **Pick one inbox autonomy model and make the code, config, and system message agree.**
   - Either truly auto-flag narrow cases, or stop describing it as autonomous.
4. **Add hard enforcement at the tool layer for meeting-note attendance gating.**
5. **Aggressively drain / dedup / expire the proposal queue.**
6. **Split the system message into a short base policy plus workflow-specific addenda.**

---

## Baseline repo health note

- `npm run build` exited successfully in this environment, although the shell output is oddly formatted.
- `npm test` currently fails at least one existing test: `dashboard page renders the core control tower surfaces`. (`src/api/dashboard.test.ts:13-38`)

That test failure is pre-existing baseline noise for this audit; I did not change code to address it here.
