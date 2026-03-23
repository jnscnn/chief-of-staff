# Tank — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Automation Engineer
- **Joined:** 2026-03-20T23:15:25.040Z

## Learnings

<!-- Append learnings below -->

📌 Team update (2026-07-22): OS layer vision locked. Autonomy model (3-tier gating), Graph API via native TS module, Obsidian auto-upkeep as first-class feature, work-only scope. See decisions.md + .squad/decisions/os-layer-roadmap.md + os-layer-architecture.md for full detail.

### Task-sync closed-loop Phases 1-3 (2026-07-23)

**Phase 1 — Enrichment State Tracking:**
- Added `updateEntityCatalogMetadata()` to `src/store/entities.ts` — read-merge-write pattern using existing `getEntityCatalogRecord` + `upsertEntityCatalogRecord`. No new DB function needed.
- Added `enrichedAt` and `enrichmentVersion` fields to `TodoistTaskEnrichment` in `src/todoist/executor.ts`.
- 7-day cooldown check added in `prepareTodoistEnrichmentExecution()` — reads `metadata_json.enrichedAt`, skips if within cooldown, logs reason in blocked list.
- Enrichment metadata written in `linkAppliedTodoistTaskEntity()` after an `update_task` (non-feedback-source) proposal completes.

**Phase 2 — Entity Relationships on Execution:**
- Added `recordCreatedFromProposalRelationships()` to `src/store/entities.ts` — reusable helper building `created-from-proposal` type relationships.
- Email path: After `createDraft` succeeds, upserts email entity and records `created-from-proposal` from it to source tasks.
- Notes path: After `syncAppliedLocalWriteEntity`, calls `recordCreatedFromProposalForAppliedProposal()` to link note entity → source tasks.
- Todoist path: In `linkAppliedTodoistTaskEntity`, links new/updated task entity → source tasks.
- Common helper `recordCreatedFromProposalForAppliedProposal()` added to `execution.ts` — looks up proposal entities, finds target + source tasks, delegates to the entities.ts function.

**Phase 3 — Auto-Approve Completion Feedback for Managed Tasks:**
- Added `scopeClass` field to `CompletionFeedbackAction` interface — set from `parseTaskMetadata()` in `analyzeCompletionFeedback()`.
- In `stageCompletionFeedbackProposals()`, managed-scope proposals auto-approve via `decideAutomationProposal(id, "approved")` immediately after creation.
- Recursive guard: `triggerCompletionFeedback()` now short-circuits when `proposal.sourceWorkflow === "completion-feedback"`.

**Key files touched:** `src/store/entities.ts`, `src/todoist/executor.ts`, `src/automation/execution.ts`, `src/automation/completion-feedback.ts`.

### Tools overflow fix — orchestrator MCP profile split (2026-07-23)

**Problem:** API limit is 128 tools. Orchestrator had 66 native tools + ~65 MCP tools = 131 total. All background workflows (graph-refresh, etc.) were failing with `CAPIError: 400 Invalid 'tools': array too long`.

**Root cause:** The original MCP fix (commit 9c80eec) used a shared `CORE_MAX_SERVER_NAMES` set for both orchestrator and workers — 6 servers. Since then, native tools grew from ~50 to 66, pushing the total past 128.

**Fix:** Split `CORE_MAX_SERVER_NAMES` into role-specific sets:
- `ORCHESTRATOR_SERVER_NAMES`: `qmd`, `todoist`, `workiq` (workflow-essential only)
- `WORKER_BASE_SERVER_NAMES`: `context7`, `microsoft-learn`, `playwright`, `qmd`, `todoist`, `workiq` (full set for coding/research tasks)

The orchestrator delegates coding/research to workers — it doesn't need reference docs (context7, microsoft-learn) or a headless browser (playwright) directly.

**Files touched:** `src/copilot/mcp-config.ts`, `src/copilot/mcp-config.test.ts`.

**Key insight:** Every new `defineTool()` eats into the 128-tool budget. The orchestrator currently has 66 native tools, leaving room for ~62 MCP tools. Monitor this as new tools are added.

### Task-sync closed-loop Phase 4 — Batch Pickup Staging (2026-07-23)

**What:** Added `batchStagePickupProposals()` to `src/todoist/pickup-scanner.ts` — takes scanner candidates, creates proposals for high/medium-confidence items, links source task entities, deduplicates against in-flight proposals.

- New tool `batch_stage_pickup_proposals` registered in `src/copilot/tools.ts` — scans + stages in one operation. Updated `scan_actionable_tasks` description to clarify it's dry-run only.
- Updated `buildTaskSyncPrompt()` in `src/scheduler/index.ts` to instruct the orchestrator to call `batch_stage_pickup_proposals` instead of manually iterating candidates.
- Action-to-kind mapping: `draft-email`→`email`, `create-note`→`notes`, `enrich-context`→`todoist`.
- Dedup key format: `{sourceWorkflow}:{action}:{taskId}`.

**Tool budget note:** This adds 1 new `defineTool()` to the orchestrator. Budget is now ~67 native tools.

### Telegram Batches 1 & 2 — Rerun, Triggers, Compact Cards (2026-07-23)

**Batch 1 — Workflow Rerun & Trigger Buttons:**
- Added `🔄 Rerun` button to workflow run detail keyboard for `completed` or `failed` runs. Callback format: `run:rerun:<runId>:<filter>:<page>`.
- Added `run_rerun` kind to `RunCallbackAction` union and parser in `workflow-surface.ts`.
- In `bot.ts`: `run_rerun` callback creates a new workflow run (`createWorkflowRun` + `startWorkflowRun`), then dispatches via `handleCommandFromCallback` using `TRIGGER_SLUG_TO_COMMAND` mapping.
- Added `trigger:<slug>` callback prefix. Palette parser (`parseCommandCallbackData`) now handles both `cmd:` and `trigger:` prefixes, returning `{ kind: "trigger", slug }`.
- Added trigger quick-action buttons (▶️ Briefing, ▶️ Tasks, ▶️ Ops) to the `status` palette in `command-palette.ts`.
- `TRIGGER_SLUG_TO_COMMAND` maps both short names (`briefing`, `tasks`, `ops`) and scheduler slugs (`morning-brief`, `task-sync`, `follow-through-loop`) to command names.

**Batch 2 — Compact Summary Cards:**
- Added `formatCompactCard(title, bullets, footer?)` to `formatter.ts`. Builds bold title + bullet list with ~1200 char soft cap.
- `buildStatusCard` now returns `{ text, keyboard }` instead of plain string. Keyboard includes tappable counts (e.g. "📝 5 pending" → `proposal:list:pending:0`) and trigger buttons.
- Added `TELEGRAM_COMPACT_STYLE_HINT` constant in `bot.ts`, prepended to all Telegram-dispatched prompts via `buildTelegramCommandPrompt`.

**Files touched:** `src/telegram/workflow-surface.ts`, `src/telegram/bot.ts`, `src/telegram/command-palette.ts`, `src/telegram/formatter.ts`, `src/telegram/workflow-surface.test.ts`.

### Telegram Batch 3 — Task Surface with Inline Actions (2026-07-23)

**What:** Added a dedicated Telegram surface for Todoist tasks, following the exact same architecture as proposal-surface.ts and workflow-surface.ts.

- **New file:** `src/telegram/task-surface.ts` — `TaskCallbackAction` union, `TaskNavigation`, `buildTaskListScreen()`, `buildTaskDetailScreen()`, `parseTaskCallbackData()`. Reads from `listEntityCatalogRecords({ entityType: "task", sourceSystem: "todoist" })`. Filters: `today` (due <= today), `overdue` (due < today), `all` (non-completed). Priority icons (🔴🟠🔵⚪), project name, due date display. Pagination at 5 items.
- **Detail screen:** Title, priority, due date, project, scope, description (truncated ~500 chars). Buttons: ✅ Done | ⏰ Tomorrow | 🔙 Back.
- **Callback format:** `task:list:<filter>:<page>`, `task:detail:<taskId>:<filter>:<page>`, `task:done:<taskId>:<filter>:<page>`, `task:snooze:<taskId>:<filter>:<page>`.
- **Done/Snooze:** Dispatched to orchestrator via `sendToOrchestrator` (MCP-backed Todoist mutation). Autonomous tier — no proposal needed.
- **bot.ts:** Added `showTaskList`, `showTaskDetail`, `getTomorrowDateString` helpers. Task callback routing between run and proposal blocks.
- **command-palette.ts:** Replaced `tasks` palette with `[📋 Today → task:list:today:0, ⏰ Overdue → task:list:overdue:0, 📝 Proposals → proposal:list:pending:0]`.

**Files touched:** `src/telegram/task-surface.ts` (new), `src/telegram/bot.ts`, `src/telegram/command-palette.ts`.

### Telegram Batches 4 & 5 — /next Command and Richer Proposals (2026-07-23)

**Batch 4 — Quick-Action Stack (`/next` command):**
- **New file:** `src/telegram/next-surface.ts` — `buildNextScreen()` aggregates pending proposals (`listAutomationProposals("pending", 3)`), top task (from entity catalog, same source as task-surface), and next meeting (from `getCachedCalendarEvents()`).
- Compact card format using `formatCompactCard()`. Max 5 items, 3200 char limit. Graceful degradation: if calendar cache is empty, shows proposals + tasks only. If nothing actionable, shows "✅ All clear" message.
- Inline action buttons: ✅/🚫 for proposals (reuses `proposal:approve:/reject:` callbacks), ✅ Done/⏰ Tomorrow for tasks (reuses `task:done:/snooze:` callbacks), 📝 Prep for meetings (triggers `meeting-prep-scan` via existing trigger mechanism).
- **bot.ts:** `/next` command registered, `cmd:next` callback handling added (edit-or-reply pattern). Added `meeting-prep-scan` and `prep` to `TRIGGER_SLUG_TO_COMMAND`. `/help` text updated with `/next`.
- **command-palette.ts:** `⚡ Next` button added to `briefing`, `tasks`, and `status` palettes.

**Batch 5 — Richer Proposal Context:**
- **proposal-surface.ts (5a):** Entity block now shows type icons (`📧 email`, `📋 task`, `📅 meeting`, `📝 note`, `📄 document`) with quoted title preview instead of bare `entityType — label`. Format: `• source: 📧 email: "Re: Azure Private Link question"`.
- **proposal-surface.ts (5b):** Detail keyboard adds `📊 Runs` button when `proposal.sourceWorkflow` is set, linking to `run:list:recent:0`.

**Files touched:** `src/telegram/next-surface.ts` (new), `src/telegram/bot.ts`, `src/telegram/command-palette.ts`, `src/telegram/proposal-surface.ts`.
