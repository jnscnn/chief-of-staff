# Max status

_Last updated: 2026-03-22_

## What you want Max to be

This project is not about a chatbot that occasionally helps. The target is a real chief of staff for your Microsoft job: something you can trust to stay on in the background, keep track of work across systems, and help you actually get things done.

The recurring goals you have pushed for are:

- Max should run headless in the background and not depend on you closing apps or babysitting shell prompts.
- Max should be agentic, but not sloppy. He should prepare, route, stage, and execute work inside clear trust boundaries.
- Max should have his own team. Max should stay the orchestrator and trigger specialist workers with their own skills.
- Max should keep inbox, Todoist, notes, documents, and briefings in sync through one shared state instead of each workflow acting like it lives alone.
- Max should work well from Telegram, not just dump text. The operator loop should feel interactive and useful on mobile.
- Max should sound more human and less robotic.
- Max should stay tightly focused on Microsoft work: Outlook / WorkIQ, Todoist (Microsoft project and subprojects), Obsidian / QMD, OneDrive / SharePoint, meeting prep, follow-up drafting, and structured execution support.

You have also been very clear about some specific asks:

- shared dedup across all recurring workflows
- better HTML / Telegram readability
- hyperlinks instead of full raw URLs
- stronger Todoist structure, dedup, and MECE coverage
- tasks linked back to the right emails and notes
- Max reviewing and enriching Microsoft Todoist tasks
- Max picking up work he can do himself
- richer agent orchestration with ACP in mind

## The frustrations you have raised

These have been the main pain points from your side:

- Max still repeats himself too much when dedup is missing or local to one workflow.
- Some of the output has looked cluttered or hard to read, especially in Telegram.
- The tone can feel too mechanical. You want something that sounds more like a useful human chief of staff.
- The Todoist workflow is not closed-loop enough yet. It still needs better linking, better structure, and better separation of concerns.
- Telegram is useful, but still not interactive enough to feel like a proper control surface.
- Max is not fully "his own team" yet. The specialist model exists, but the operator-to-specialist workflow still needs another step up.
- The biggest trust frustration: Max still occasionally falls back to brittle runtime paths that ask for manual intervention when he should be quietly handling the work in the background.

The sharpest recent example was inbox review failing with a message that basically said:

- WorkIQ was unavailable
- the local runner needed shell approval
- Playwright said Edge was in the way

That is exactly the kind of failure that breaks the "autonomous chief of staff" promise, so it became an urgent fix.

## What has been built so far

There is a lot of real progress here. This is no longer a sketch.

### Core foundation

- Forked and adapted `burkeholland/max` into `C:\Users\jcoenen\chief-of-staff-max`
- Added a Microsoft-focused chief-of-staff profile
- Built a persistent daemon / orchestrator model instead of one-shot chat turns
- Added a permission and audit layer so risky actions can be controlled instead of improvised
- Ported the first chief-of-staff skill pack:
  - `chief-of-staff`
  - `followup-ops`
  - `inbox-triage`
  - `briefings`
  - `notes-and-scaffolding`

### Workflow layer

- Added scheduled workflow registry and cadence handling
- Current workflow shape is:
  - `morning-brief`
  - `inbox-delta`
  - `task-sync`
  - `meeting-prep-scan` (manual / disabled by default)
- Added background dedup memory with persistent shown-item tracking
- Extended dedup beyond inbox into recurring briefing, task, and prep flows

### Trust and approval model

- Added a staged automation proposal queue
- Added review and decision surfaces across API, TUI, and Telegram
- Hardened proposal approval boundaries so Copilot cannot stage and approve or reject the same proposal in one turn
- Kept human approval explicit for higher-risk side effects

### Outlook / WorkIQ / runner side

- Added WorkIQ startup priming and later self-heal logic
- Tightened inbox triage so Outlook mutation stays proposal-first
- Added a local followup-agent fallback path for folder-complete email review
- Enforced headless browser behavior for Max sessions
- Filtered out live device-control MCP when headless browser tooling is available

### Todoist and shared work graph

- Added Todoist workgraph normalization and backfill
- Added Microsoft task scope classes:
  - `managed`
  - `dedup-only`
  - `context-only`
- Added proposal surface visibility for Todoist scope labels
- Added Todoist proposal-first behavior and duplicate suppression work

### Operator surfaces

- Enabled Telegram bot support and authenticated it to your account
- Added Telegram commands for:
  - `/inbox`
  - `/prep`
  - `/tasks`
  - `/briefing`
  - `/proposals`
  - `/runs`
  - `/workers`
  - `/restart`
- Switched Telegram rendering away from fragile MarkdownV2 toward safer HTML
- Fixed link clutter so links can render as hyperlinks instead of dumping full URLs

### Specialist model

- Added a specialist registry scaffold
- Added request-based specialist auto-routing for worker creation
- Kept the design ACP-aware in shape, even though the full orchestration model still needs to go further

## Important fixes that already happened

Some of the work has been straightforward feature work. Some of it has been cleaning up subtle but important failures.

- Fixed missing proposal list payload data that broke Todoist scope visibility in Telegram list views
- Fixed permission test assumptions around async behavior
- Fixed stale test cleanup using the wrong table name
- Fixed worker MCP overload that caused the `"tools array too long"` failure
- Fixed Max's temporary write-confirmation flow so document writes only unlock after explicit confirmation
- Fixed Todoist / QMD MCP availability by normalizing missing MCP `tools` filters
- Fixed noisy and overly technical background summaries so the user-facing messages are cleaner
- Fixed Telegram formatting regressions and raw URL clutter
- Fixed the narrow shell-permission gap that was blocking the safe local `followup-agent` email-review runner

## The main issues we have run into

This project has not been blocked by one giant problem. It has been more like a pile of real reliability gaps that only show up once the system starts acting like a daemon.

### 1. WorkIQ reliability has been uneven

WorkIQ has been useful, but not dependable enough on its own. We hit:

- runtime re-priming needs
- EULA/session weirdness
- MCP availability failures
- the need for local fallback paths when WorkIQ is unavailable or low-confidence

### 2. Background autonomy keeps colliding with safety gates

This is the central tension in the whole project.

You want Max to be genuinely agentic. At the same time, the system cannot quietly mutate the wrong thing. That has led to repeated work around:

- proposal-first side effects
- temporary write access
- shell permission heuristics
- distinguishing safe background work from risky mutation

This is the right tradeoff, but it does mean the rough edges show up fast.

### 3. The local Outlook fallback path was too brittle

The recent inbox-review failure showed a few things at once:

- WorkIQ can fail
- generic shell policy can block a safe local runner
- user-facing error messages can suggest unnecessary manual steps

The followup-agent runner already launches a copied temporary Edge profile in headless mode, so the "close Edge first" message looked suspicious. The shell-policy blocker was the clearer root cause and has now been patched. The exact source of the Edge warning still deserves a cleaner trace.

### 4. Telegram UX still lags the vision

Telegram works, but it is still too much of a message pipe and not enough of an operator console. The interactive proposal flow helped, but this still needs:

- richer inline actions
- better stateful navigation
- more useful task / workflow controls
- a better day-to-day operating feel

### 5. Todoist is better, but not done

The foundation is now much stronger, but your complaints here are still valid:

- dedup needs to feel global, not local
- tasks need better linkage to emails and notes
- the Microsoft-project-only handling needs to stay tight
- task enrichment and autonomous pickup still need a more structured executor

### 6. The last mile is the hard part

The architecture is now fairly strong. The remaining gap is the last mile:

- reliable execution
- clearer traces
- fewer false starts
- better linked context
- better operator UX
- stronger specialist teamwork

That is where most of the remaining effort belongs.

## Current live state

At the moment of the latest restart and verification:

- Max daemon health: `ok`
- API status: `http://127.0.0.1:7777/status`
- Active workers: `0`
- Max daemon was just restarted successfully with the full session change set in place
- Supported daemon restart path verified successfully
- User-initiated `/inbox` rerun completed through the live TUI path without manual rescue prompts
- Latest manual inbox review came back calm rather than brittle: a few new emails, no clearly actionable inbox item surfaced, and Max stayed responsive afterward
- All roadmap items from the prior "Suggested next push" list are now complete

Todo state in the session tracker:

- `restart-max-and-rerun-inbox-review` is now done
- `review-reliability-risks` is now done
- `add-execution-retries-and-traces` is now done
- `build-structured-todoist-executor` is now done
- `add-note-document-tools` is now done
- `add-entity-linking-and-autolink` is now done
- `evolve-task-sync-closed-loop` is now done
- `expand-telegram-operator-loop` is now done
- `explicit-decision-tracking` is now done
- `stakeholder-memory-and-briefing-packets` is now done

Just completed:

- Task-sync closed loop (Phases 1-4) — enrichment state tracking, entity relationships on execution, auto-approve completion feedback for managed tasks, and batch pickup staging are now complete
- Tools overflow hotfix — MCP server sets are now split cleanly between orchestrator and worker processes
- Telegram operator expansion (Batches 1-5) — workflow rerun/trigger buttons, compact summary cards with style hints, task surface with done/snooze, `/next` with aggregated priorities, and richer proposal entity context are now live
- Decision tracking (Batches 1-4) — post-meeting decision/commitment extraction, decision recording on proposal approval, meeting packet generation with stakeholder briefings, Telegram `/decisions`, commitment lifecycle hardening with proactive overdue marking, and decisions in the morning brief are now wired through

Now in progress:

- `evolve-task-sync-closed-loop` — DONE
- `expand-telegram-operator-loop` — DONE
- `explicit-decision-tracking` — DONE
- `stakeholder-memory-and-briefing-packets` — DONE

Pending backlog:

- none from the previous roadmap batch; next work is future push territory

## What still needs to happen to match your vision

If I strip this down to the real remaining work, it looks like this:

### Close the task-sync loop

- finish the closed-loop handoff between task-sync, Todoist execution, and linked note/email context
- improve autonomous pickup of obvious work Max can do himself
- keep task enrichment grounded in the structured executor instead of falling back to loose prompt behavior

### Upgrade Telegram from chat to control surface

- richer inline interactions
- better workflow run inspection
- better proposal and task handling
- less scrolling, less clutter, more action

### Turn the dashboard into a true chief-of-staff surface

- explicit decision tracking instead of summary-only cards
- stakeholder memory that persists across follow-through and briefing work
- briefing and meeting packet generation that packages the right context without manual digging

### Deepen the specialist model

- make the specialist team more real, not just hinted at
- keep Max as the orchestrator
- push more work through explicit specialist lanes
- keep ACP in mind so orchestration does not turn into custom glue everywhere

## My blunt read

Max is already past the "cool prototype" stage. The foundation is real. The trust model is better. The workflow substrate is better. Telegram is better. The specialist shape is better.

But your core complaint is still fair: Max is not yet at the point where you can fully forget about the machinery and just rely on him as a chief of staff.

The biggest gap is not raw capability anymore. It is reliability, cohesion, and operator experience:

- reliability so background work quietly succeeds
- cohesion so inbox, tasks, notes, and docs feel like one system
- operator experience so interacting with Max feels smooth instead of fragile

That is the right roadmap from here.

## Suggested next push

The previous six-item push is now complete. From here, the most valuable next order is:

1. deepen specialist orchestration with ACP explicitly in mind
2. tighten end-to-end reliability hardening across live daemon workflows
3. add Phase 5 email send detection once Graph delta sync is ready
4. keep improving operator observability, traces, and recovery paths as real usage expands
