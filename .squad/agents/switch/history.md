# Switch — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** QA Analyst
- **Joined:** 2026-03-20T23:15:25.043Z

## Learnings

<!-- Append learnings below -->

📌 M2 Relationship Intelligence test coverage (2026-07-24):
- **82 new tests** across 3 test files, all passing against the already-landed implementation.
- **`src/relationships/people-notes.test.ts`** (17 tests): Augmented existing 7-test file with 10 new M2.3 spec-coverage tests. Covers: parsePeopleNoteFrontmatter (valid, partial, null, malformed, empty), serializePeopleNoteFrontmatter (omits undefined, roundtrip), mergePeopleNoteFrontmatter (field preservation), updatePeopleNoteFromContact (creates frontmatter, preserves body), scanPeopleNotes (empty dir, missing fields).
- **`src/relationships/health-scorer.test.ts`** (38 tests): Rewrote spec-first draft to match actual DB-backed API. Tests: SIGNAL_WEIGHTS contract (sum=1.0, individual weights), TIER_CONFIG staleness thresholds (7/14/30/60 days), DEPTH_WEIGHTS ordering, computeHealthScore (range, throws, fields, signals, trend), recency/reciprocity/depth/commitments signals via logInteraction seeding, isStale via priority tiers, logInteraction+getInteractions, runHealthRefreshCycle, getWeeklyRelationshipDelta (strengthened/weakened/stable).
- **`src/relationships/commitment-watchdog.test.ts`** (27 tests): Rewrote spec-first draft to match actual API. Tests: getUpcomingDeadlines (filter, sort, contact_name, exclude fulfilled/cancelled), getOverdueCommitments (days_overdue, contact_name, exclusions), generateFollowUpDraft (name, commitment, days, no accusatory language, null contact fallback), scanCommitmentDeadlines (CommitmentNudge shape, overdue-first sort, isOverdue, hoursUntilDeadline sign), getOverdueCommitmentsSection (empty/overdue/upcoming).
- **Key learnings:**
  - `create` tool silently fails on Windows when files already exist or for directories with content exclusion; use `Set-Content` via PowerShell as fallback.
  - `health-scorer.ts` uses a DB-backed `computeHealthScore(contactId)` pattern (not pure function). Spec-first tests must be rewritten after checking actual implementation.
  - `CommitmentWithContact` and `OverdueCommitment` use snake_case (`contact_name`, `days_overdue`); `CommitmentNudge` in types.ts uses camelCase (`contactName`, `hoursUntilDeadline`). Match carefully.
  - `staleness-detector.ts` exists as a separate module from `health-scorer.ts` — not tested in this batch.

📌 M1 "Remembering Machine" proactive test coverage (2026-07-24):
- **3 new test files** written spec-first (before implementation): `tiered-memory.test.ts` (24 tests), `session-reflections.test.ts` (16 tests), `goals.test.ts` (18 tests).
- **All fail with ERR_MODULE_NOT_FOUND** — clean syntax, waiting on implementation of `tiered-memory.ts`, `session-reflections.ts`, `goals.ts` in `src/store/`.
- **M1.1 coverage:** `buildCoreContextBlock` (sections: userProfile, activeWorkstreams, criticalContacts), 2000-token limit enforcement, `compactWorkingMemory` (preserves recent messages, stays under limit), `searchLongTermMemory` (keyword + summary match, case-insensitive).
- **M1.2 coverage:** `recordEntityRecall` (increments recall_count), `getEntityRecallCount`, `getEntitiesAboveRecallThreshold` (threshold=3, exact match, below stays long-term only).
- **M1.3 coverage:** `extractSessionLearnings` (types: preference, fact, workflow-insight), `upsertSessionLearnings` (persists to entity_catalog with `source_system='session-reflection'`, idempotent upsert), `deduplicateLearnings` (fingerprint-based, preserves first occurrence).
- **M1.4 coverage:** `loadGoals` (YAML parse, optional fields, explicit path), missing file → [], invalid YAML → [], empty file → [], non-array YAML → []. `getGoalPriorities` (buckets by priority, no duplicates, loads from disk when called with no argument).
- **Pattern note:** trinity-unified-roadmap.md did not exist at time of writing; spec was inferred from task brief. M1 = "The Remembering Machine", distinct from os-layer-roadmap M1 "Foundation".
- **API assumptions:** Implementation must expose the function signatures defined in each test file's header comment. Adjust tests after implementation finalizes API surface.

📌 Telegram expansion Batch 1+2 test coverage (2026-07-23):
- **24 new tests** added across `formatter.test.ts` (6 tests) and `workflow-surface.test.ts` (18 tests). All pass.
- **Batch 1 coverage:** Rerun callback parsing (4 tests: valid, edge cases, invalid runId, missing parts), rerun button presence on completed/failed runs (2 tests), rerun button absence on pending/running runs (2 tests), trigger callback parsing (4 tests: valid slugs, empty slug, extra parts).
- **Batch 2 coverage:** `formatCompactCard` (6 tests: title+bullets, bullet markers, 1200-char soft cap, empty bullets, oversized bullet truncation, footer). Status card keyboard (4 tests: pending proposals button, zero-pending omission, failed runs button, text content).
- **Fixed broken test:** Existing `buildStatusCard` test was stale (expected string, got `{text, keyboard}` after Tank's implementation). Updated to use `card.text`.
- **Pattern note:** Tank already landed all Batch 1+2 implementation: rerun buttons in `workflow-surface.ts`, trigger parsing in `command-palette.ts`, `formatCompactCard` in `formatter.ts`, status card keyboard in `command-palette.ts`. Tests are post-hoc validation, not TDD.
- **Pre-existing failures:** 2 feedback-proposal tests fail independently (not related to Batch 1/2).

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

### M2 test coverage pass (2026-07-26)

- Added 82 tests across the three M2 relationship files.
- Coverage now spans people-note frontmatter, the DB-backed health scorer, and the commitment watchdog.
- All tests passed against the shipped implementation.

### M6 Decision Intelligence complete (2026-03-24)
- ROADMAP COMPLETE recorded after the M6 decision merge and final history sync.
- The team’s work now ends with Max as a complete OS layer.
