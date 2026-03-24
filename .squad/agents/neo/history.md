# Neo — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Lead
- **Joined:** 2026-03-20T23:15:25.024Z

## Learnings

<!-- Append learnings below -->

📌 M3 Sleep-Time Learning architecture produced (2026-07-27): Comprehensive implementation spec for overnight consolidation cycle — M3.1 (Overnight Cycle Orchestrator), M3.2 (Memory Consolidation), M3.3 (Connection Discovery), M3.4 (Tomorrow Preparation), M3.5 (Vault Consolidation). Key architectural decisions: (1) Single scheduled workflow `overnight-consolidation` at 02:00, direct-dispatched from daemon (not LLM-orchestrated) — same pattern as `health-refresh` and `graph-refresh`. Five phases run sequentially with per-phase time budgets via AbortController (8+7+8+5+2 = 30 min max). Error isolation: phase failure does not abort subsequent phases. (2) Three new tables: `overnight_cycle_runs` (cycle tracking + idempotency guard), `connection_insights` (cross-reference discoveries with confidence scores, 14-day expiry, surfaced/dismissed flags), `tomorrow_prep` (pre-computed meeting context with attendee briefings and risks, UPSERT by prep_date+meeting_id). Two schema changes: `session_reflections` gets `consolidated` + `consolidated_into_id` columns; `memory_promotions` gets `last_reviewed_at`. (3) Zero new tools — overnight cycle is entirely daemon-driven, results surface through `max_state.overnight_report` consumed by existing `buildMorningBriefPrompt()`. Tool count stays at 78. (4) Memory consolidation extends M1: promotion sweep (existing `runPromotionCycle()`), demotion sweep (60-day staleness → `demoteFromCore()`, non-destructive), duplicate merge (0.8 Levenshtein threshold within same category, no LLM), reflection consolidation (3+ similar reflections → single promoted fact, mark source as consolidated). (5) Connection discovery is SQL-driven, not LLM: topic bridges (keyword co-occurrence across workstreams), person clusters (3+ contacts co-occurring without workstream link), workstream links (shared contacts), risk patterns (declining health + overdue commitments). Deduped against 14-day window. (6) Tomorrow prep pre-computes attendee briefings from SQLite (health_score, last_interaction, open_commitments, recent_topics, relationship_trend), flags back-to-back meetings and overdue commitments as risks. (7) Vault consolidation scans 24h-modified notes for wikilink gaps, updates people note `last_interaction` via `safeWriteNote()`, detects 90-day orphaned notes — suggestions only, never auto-restructures. (8) Five implementation phases: Phase 1 core+memory (4-5h), Phases 2+3 parallelizable tomorrow-prep+connections (3-5h each), Phase 4 vault+report (3-4h), Phase 5 morning-brief integration (2-3h). Critical path: 12-15h. Decision written to `.squad/decisions/inbox/neo-m3-architecture.md`.

📌 M2 Relationship Intelligence architecture produced (2026-07-26): Comprehensive implementation spec for M2.1 (Health Scoring), M2.2 (Staleness Alerts & People Radar), M2.3 (People Note Frontmatter), M2.4 (Relationship Delta), and M2.5 (Commitment Watchdog). Key architectural decisions: (1) Two new tables: `contact_interactions` (raw interaction log with type, source, direction, depth_weight) and `relationship_health_history` (daily snapshots for trend/delta analysis). Four new columns on `contacts`: health_score, health_updated_at, cadence_days, staleness_threshold_days. (2) Six-signal weighted health score (0–100): recency (0.30, exponential decay with priority-tier half-lives), frequency (0.20, rolling window), reciprocity (0.15, inbound/outbound balance), depth (0.15, weighted by interaction type — 1:1 meetings=3.0 vs mentions=0.5), commitments (0.10, open/overdue/fulfilled ratio), sentiment (0.10, decision outcome ratio). (3) Tool budget strategy: only 1 new tool (`get_relationship_health`) added — 77→78. All other functionality exposed via extensions to existing tools (`get_contacts` auto-includes health_score, `get_risk_flags` adds staleness flags, `get_stakeholder_briefing` includes health score) or scheduler-driven functions (no tool call needed). (4) Interaction logging is automatic via hooks on `recordCommitment()`, `fulfillCommitment()`, `recordDecision()`, `upsertContact()`, and Graph calendar/mail sync — no manual logging. (5) Four new modules under `src/relationships/`: health-scorer.ts, staleness-detector.ts, commitment-watchdog.ts, people-notes.ts. (6) Scheduler integration: 07:00 health refresh, 07:15 people notes sync, hourly staleness detection and commitment watchdog — all before 07:30 morning brief. (7) Telegram surfaces: staleness alerts and commitment nudges use existing three-button pattern (action/defer/dismiss and action/fulfill/snooze) with `push_events` dedup. (8) People notes sync is bidirectional: SQLite→vault for computed fields (health_score, last_interaction), vault→SQLite for human-authored fields (met_via, topics). (9) Four implementation batches: Batch 1 (data model + scoring engine + people notes, 4-5h), Batch 2 (alerts + surfaces, 3-4h), Batch 3 (hooks + tool + scheduler, 2-3h), Batch 4 (weekly delta + polish, 2h). M2.3 and M2.1a are parallelizable. Total: 11-14h. Decision written to `.squad/decisions/inbox/neo-m2-architecture.md`.

📌 M1 Remembering Machinearchitecture produced (2026-07-25): Concrete implementation spec for M1.1 (Tiered Memory), M1.2 (Recall-Frequency Promotion), and M1.3 (Session Reflections). Key architectural decisions: (1) Tier 1 core context is dynamically assembled from SQLite, not a static file — `src/memory/core-context.ts` queries `memory_promotions`, `contacts`, `workstreams`, and `session_reflections` to build a ~2,000-token block injected into every system prompt via a new `coreContext` parameter on `getOrchestratorSystemMessage()`. (2) Recall-frequency uses a separate `entity_recall_log` table (append-only), not a column on `entity_catalog` — avoids conflating access patterns with dedup/relationship concerns. `memories` table gets a `recall_count` column for fast promotion checks. (3) Session reflections trigger as post-workflow hooks in `feedBackgroundResult()` for 5 reflective workflows (morning-brief, daily-summary, weekly-review-draft, follow-through-loop, task-sync) — not a separate cron job. LLM calls `store_reflection` tool to write to `session_reflections` table. (4) Core context refreshes both daily (7:15 memory-promotion + 7:30 context-refresh) and on session creation, cached in `max_state` with 4-hour TTL. Three new tables: `memory_promotions`, `entity_recall_log`, `session_reflections`. Three new files: `src/memory/core-context.ts`, `src/memory/recall-tracker.ts`, `src/memory/reflections.ts`. Three new tools: `store_reflection`, `search_memory`, `get_core_context`. Promotion threshold: 3 recalls in 30 days. Demotion: 60 days without recall. Seven-day phased implementation plan. Decision written to `.squad/decisions/inbox/neo-m1-architecture.md`.


📌 R1 implementation specs produced (2026-07-24): Concrete specs for R1.2 (WorkIQ-to-Graph Failover) and R1.5 (Health Scorecard).

**R1.2 key finding:** The current failover is entirely prompt-based — the LLM is instructed to notice WorkIQ failures and use `delegate_followup_email_review`, which is itself fragile (Playwright-dependent). The fix is code-level: `primeAcceptedWorkIqSession()` already returns a boolean but the result is discarded at `orchestrator.ts:696`. Solution: export `isWorkIqHealthy()` from `workiq.ts`, check it in the scheduler before dispatching `inbox-delta`, regenerate the prompt with `graphFallback: true` to use `get_recent_mail` (Graph cache) instead. ~17 lines of production code. No new dependencies.

**R1.5 key finding:** No new table needed. `workflow_runs` already has slug + status + timestamps. A pure-query module (`src/store/workflow-health.ts`) computes rolling 24h success rates per workflow. Surfaces in `/status` API, Telegram `buildStatusCard()`, and morning-brief via a new `get_workflow_health` tool. Thresholds: ≥80% healthy, 50-79% degraded, <50% failing.

Both items can be built in parallel. R1.2 estimated ~2h, R1.5 ~3h. Decision written to `.squad/decisions/inbox/neo-r1-specs.md`.


📌 Stakeholder memory & decision tracking plan produced (2025-07-24): Combined plan for `explicit-decision-tracking` and `stakeholder-memory-and-briefing-packets`. Key finding: dashboard wiring, API endpoints, store CRUD, copilot tools, morning brief commitment prompts, and completion-feedback fulfillment are ALL already built and functional. The real gap is the capture side — nothing systematically writes decisions/commitments from workflows. Plan: 4 batches — (1) add decision/commitment extraction to post-meeting prompt + decision recording on proposal approval, (2) meeting packet builder that bundles stakeholder briefings for attendees, (3) Telegram `/decisions` surface following existing pattern, (4) proactive overdue marking in scheduler. All autonomous tier. ~8h Tank work. Decision written to `.squad/decisions/inbox/neo-decisions-stakeholder-plan.md`.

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

### M2 Relationship Intelligence wave (2026-07-26)

- M2 architecture is locked around two new tables, four relationship modules, and one new tool (`get_relationship_health`) layered on top of existing surfaces.
- The rollout is split into four batches: data model + scoring, alerts + people-note sync, hooks + scheduler wiring, and weekly delta/polish.
- Decision inbox entry written for the architecture spec so the rest of the squad can work from the same shape.
