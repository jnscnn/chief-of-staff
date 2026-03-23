# Switch — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** QA Analyst
- **Joined:** 2026-03-20T23:15:25.043Z

## Learnings

<!-- Append learnings below -->

📌 Team update (2026-07-22): OS layer vision locked. Autonomy model (3-tier gating), Graph API via native TS module, Obsidian auto-upkeep as first-class feature, work-only scope. See decisions.md + .squad/decisions/os-layer-roadmap.md + os-layer-architecture.md for full detail.

📌 Task-sync closed-loop test coverage (2026-07-23):
- **Test files created:** `src/automation/task-sync-loop.test.ts` (13 tests), `src/todoist/entity-linking-roundtrip.test.ts` (4 tests). All 17 pass.
- **Testing patterns:** Tests use `node:test` + `node:assert/strict` (not vitest). DB-dependent tests use dynamic imports after setting temp HOME/USERPROFILE. Each test file manages its own SQLite instance via `mkdtempSync`. Tables cleaned in `beforeEach`.
- **Key files:** `src/todoist/pickup-scanner.ts` (scan), `src/automation/completion-feedback.ts` (close loop), `src/automation/execution.ts` (execute proposals), `src/store/entities.ts` (entity linking + autolink events), `src/store/db.ts` (all persistence).
- **Scope gating:** Only `managed` tasks (managedBy=max, scopeClass=managed) are picked up by the scanner. `dedup-only` and `context-only` tasks are excluded. Completion auto-staging only fires for managed tasks.
- **Edge cases found:** Proposals in flight correctly block re-scanning of the same task. Non-applied proposals produce zero feedback actions. Autolink events require a valid workflowRunId > 0.

---

## Session: 2026-03-23 — Closed-Loop Task-Sync Test Suite

**Phase:** TDD — test-first validation  
**Outcome:** Pickup → execute → complete cycle verified across 17 passing tests. Scope gating, entity linking, batch execution, enrichment tracking all covered.

**Next responsibilities:**
- Ongoing test maintenance as implementation proceeds (phases 1–5)
- New test cases if implementation diverges from neo-plan spec
- QA sign-off before Neo/implementation agent merges closed-loop changes

**Parallel work:** Neo owns architecture + sequencing. Tank owns reliability lane. Implementation phase follows test pass.
