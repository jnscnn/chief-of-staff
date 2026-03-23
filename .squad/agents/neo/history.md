# Neo — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Lead
- **Joined:** 2026-03-20T23:15:25.024Z

## Learnings

<!-- Append learnings below -->

📌 Telegram expansion plan produced (2026-07-23): 5-batch prioritized implementation plan for operator loop expansion. Key architectural findings:
- Workflow rerun APIs (`createWorkflowRun`, `startWorkflowRun`) already exist in `src/store/db.ts` — surface just doesn't expose them. Batch 1 is pure wiring.
- Telegram surfaces follow a strict pattern: `*-surface.ts` module exports `build*Screen()` + `parse*CallbackData()` + callback action types. `bot.ts` routes callbacks. New surfaces (task, next) must follow this exactly.
- The 3200-char `MAX_SCREEN_TEXT_LENGTH` / `MAX_DETAIL_TEXT_LENGTH` constants are the real constraint, not the 4096 Telegram limit — formatter expansion eats chars.
- Task mutations (Todoist done/snooze) are autonomous tier per decisions.md — can bypass proposal queue.
- `command-palette.ts` uses a static `PALETTE_DEFS` record keyed by command name — extensible but no dynamic composition.
- `/next` command is the capstone: aggregates pending proposals + today's tasks + next meeting into a single actionable card. Depends on Batches 1–3.
- Decision written to `.squad/decisions/inbox/neo-telegram-expansion.md`.

📌 Team update (2026-07-22): OS layer vision locked. Autonomy model (3-tier gating), Graph API via native TS module, Obsidian auto-upkeep as first-class feature, work-only scope. See decisions.md + .squad/decisions/os-layer-roadmap.md + os-layer-architecture.md for full detail.

📌 Architecture deep-dive (2026-07-23): Task-sync closed loop plan produced. Key findings:
- `triggerCompletionFeedback()` already auto-fires after proposal execution — but staged proposals stay "pending" forever for managed tasks (bug).
- `created-from-proposal` relationship type defined in schema but never written anywhere — dead code.
- `TodoistTaskEnrichment` is fully transient; no metadata persists after enrichment → repeated runs re-suggest same changes.
- Pickup scanner → proposal staging requires N separate LLM tool calls; no batch path exists.
- Email draft execution writes no entity to catalog and creates no back-link to source task.
- Key files: executor.ts (prep pattern), pickup-scanner.ts (scan+classify), completion-feedback.ts (feedback loop), entities.ts (entity catalog + relationships), automation/execution.ts (proposal dispatch + completion trigger).
- Decision written to `.squad/decisions/inbox/neo-task-sync-closed-loop.md`.

---

## Session: 2026-03-23 — Closed-Loop Task-Sync Planning

**Phase:** Architecture + test suite  
**Outcome:** 5-phase implementation plan locked. Switch authored 17 tests (all pass). Decision merged into decisions.md (active).

**Next responsibilities:**
- Shared entity-linking model architecture (M4-blocking backlog sequencing)
- Product scope coordination for Telegram operator expansion (Trinity partner)
- Implementation oversight for phases 1–5 if pulled as implementation agent

**Parallel work:** Tank implements reliability lane. Trinity owns closed-loop sequencing decisions. Ralph monitors queue state.
