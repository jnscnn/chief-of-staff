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
