# Neo — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Lead
- **Joined:** 2026-03-20T23:15:25.024Z

## Learnings

<!-- Append learnings below -->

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
