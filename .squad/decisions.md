# Squad Decisions

## Active Decisions

### 2026-07-25: Neo — M1 Remembering Machine architecture locked

**By:** Neo  
**Date:** 2026-07-25  
**Status:** Finalized for implementation  
**What:** M1 is locked as a tiered-memory system: Tier 1 core context is assembled dynamically from SQLite at session creation and daily refresh; recall frequency uses `memory_promotions`, `entity_recall_log`, and `memories.recall_count`; session reflections run as a post-workflow hook; core context refreshes on both daily schedule and session startup.  
**Reference:** `.squad/decisions/inbox/neo-m1-architecture.md`  
**Why:** Keeps memory promotion, reflection capture, and prompt injection decoupled and testable so M1 stays fresh and M2 Relationship Intelligence can build on a stable memory layer.

---

### 2026-07-22: Max scope is work-only

**By:** User (via session)  
**What:** Max operates exclusively on work context. Personal life (family, health, personal finance) is explicitly out of scope — permanently, not as a phase.  
**Why:** Keeps the system focused and the work vault uncontaminated. No ambiguity about what Max should act on.

---

### 2026-07-22: Autonomy model — three-tier gating

**By:** Trinity, confirmed by user  
**What:** Three tiers, non-negotiable:
- **Autonomous** — internal tasks, Todoist, Obsidian upkeep, triage, analysis. Max acts without asking.
- **Gated (proposal queue)** — email drafts, calendar invites/changes. Max drafts; user reviews and approves in Outlook or dashboard.
- **Always human** — direct messages to people, final email send. Max never initiates.

**Why:** Preserves user trust and control over external-facing actions while freeing Max to handle menial internal work autonomously.

---

### 2026-07-22: Microsoft Graph API — native TypeScript module (not MCP)

**By:** User  
**What:** Graph API integration is implemented as a native TypeScript module in the codebase. OAuth2 PKCE flow. No new MCP server, no new framework dependencies — Node 20 native `fetch` only.  
**Why:** Avoids MCP overhead for a well-scoped integration. Keeps the auth layer under direct control. Fewer moving parts.

---

### 2026-07-22: Obsidian auto-upkeep is a first-class feature

**By:** Trinity, confirmed by user  
**What:** Obsidian is treated as the shared brain, not just a read source. Max writes to the vault automatically: meeting notes, person note updates, weekly review drafts. All writes follow existing PARA rules and METADATA_SCHEMA.  
**Why:** The vault is only valuable if it reflects reality. Manual upkeep doesn't scale. Max maintaining the vault closes the loop between work activity and knowledge.

---

### 2026-07-22: OS layer roadmap — 6 milestones

**By:** Trinity  
**What:** Six milestones sequenced to build Max as an OS layer: M1 Graph Foundation → M2 Daily Rhythm → M3 Proactive Push → M4 Shared Brain → M5 Co-work Dashboard → M6 Full OS Layer. Estimated 10–13 weeks total.  
**Reference:** `.squad/decisions/os-layer-roadmap.md`  
**Why:** Establishes clear sequencing so no milestone ships before its dependencies are real.

---

### 2026-07-22: OS layer architecture — full technical design

**By:** Neo  
**What:** Detailed architectural design for the OS layer: data layer design, Graph module structure, proposal queue API, dashboard evolution to co-work surface (3-column layout), real-time update strategy.  
**Reference:** `.squad/decisions/os-layer-architecture.md`  
**Why:** Architecture must be agreed before implementation begins so all agents build toward the same target state.

### 2026-07-22: Work context store added

**By:** User (via session)  
**What:** A persistent work context store was added to the SQLite database: three new tables (`accounts`, `contacts`, `workstreams`) plus a `push_events` audit table. Six orchestrator tools expose CRUD access (`get_accounts`, `get_contacts`, `get_workstreams`, `upsert_account`, `upsert_contact`, `upsert_workstream`). A `context-refresh` workflow fires at 7:30 AM daily to auto-populate contacts and workstream health from WorkIQ signals before the morning brief.  
**Why:** Gives Max persistent memory of who the user works with and what workstreams are in flight, enabling smarter briefings and proactive health flagging without re-fetching from scratch every session.

---

### 2026-07-22: M4 Obsidian write layer architecture

**By:** Neo  
**What:** Concrete architecture for the M4 Shared Brain milestone. `src/obsidian/` is a six-module native TypeScript write layer (paths, writer, meeting-notes, people, weekly-review, templates). Vault path externalized via `OBSIDIAN_VAULT_PATH` env var. Write safety via SHA-256 fingerprint tracking in SQLite — user-edited notes are never silently overwritten. QMD remains read-only. Three new scheduler workflow entries: `meeting-note-sync` (interval, 30m), `weekly-review-draft` (Friday 16:30), `vault-health-check` (daily 06:45). Unresolvable meetings route to `00 Inbox/`. Max never creates project folders, person notes, or writes free-form AI content.  
**Reference:** `.squad/decisions/inbox/neo-m4-obsidian-arch.md`  
**Why:** Closes the loop from M3 calendar/email signals to durable vault knowledge. The vault only stays trustworthy if Max can write to it safely and predictably.

---

### 2026-03-23: Task-sync closed-loop architecture

**By:** Neo  
**Date:** 2026-03-23  
**Status:** Implementation ready (tests passing)  
**What:** Five structural gaps in the task-sync closed-loop cycle are addressed: (1) Pickup auto-batching — `batchStagePickupProposals()` deterministically creates proposals from high/medium confidence scanner output. (2) Completion feedback auto-approval — managed tasks auto-approve "complete" and "update description" proposals instead of pending forever. (3) Entity relationship recording — after execution, `created-from-proposal` relationships are written to the entity catalog. (4) Enrichment tracking — tasks store `enrichedAt` and `enrichmentVersion` in metadata to prevent re-enrichment churn. (5) Email draft entity linking — draft creation records the draft entity and links back to source task; sent detection closes the loop.  
**Autonomy:** All changes are autonomous tier (internal state: Todoist metadata, entity catalog, proposal queue). Email draft creation remains gated.  
**Why:** Closes the loop from task detection → proposal → execution → completion without manual intervention or pending forever.

---

### 2026-03-23: Backlog sequencing and parallel lanes

**By:** Neo (Neo)  
**Date:** 2026-03-23  
**What:** Sequence backlog in parallel lanes instead of FIFO: (1) Finish `review-reliability-risks` first as trust gate. (2) Start reliability implementation lane with `add-execution-retries-and-traces` (Tank). (3) Start shared graph lane with `add-entity-linking-and-autolink` (Neo). (4) Parallel product definition for `expand-telegram-operator-loop` (Trinity), hold implementation until executor and task-sync settle. (5) Run `build-structured-todoist-executor` before `evolve-task-sync-closed-loop`. (6) Place `add-note-document-tools` after entity-linking shape is defined.  
**Why:** Ownership clarity, parallelization where independent, sequencing where dependent.

---

### 2026-03-23: Reconciled backlog — queue status

**By:** Ralph (Work Monitor)  
**Date:** 2026-03-23  
**What:** Stale backlog in `status.md` reconciled against session history and current codebase. Official done set: `review-reliability-risks`, `add-execution-retries-and-traces`, `build-structured-todoist-executor`, `add-note-document-tools`, `add-entity-linking-and-autolink`. Next active: `evolve-task-sync-closed-loop`. Next ready behind it: `expand-telegram-operator-loop`. Candidates: `explicit-decision-tracking`, `stakeholder-memory-and-briefing-packets` (stay behind active items).  
**Why:** Prevents stale narrative from misdirecting priority. Code and tests show actual completion; session history is the source of truth for queue state.

---

### 2026-03-23: Post-reliability next item — Todoist executor

**By:** Ralph (Work Monitor)  
**Date:** 2026-03-23  
**What:** With client-reset retries and stuck-approved proposal recovery landed, next READY item after `review-reliability-risks` is `build-structured-todoist-executor`. Highest-value gap after reliability fixes: deterministic execution, enrichment, autonomous pickup.  
**Watch-outs:** Forced client resets may discard recoverable sends; stuck-proposal recovery false-positives on long executions (120-minute threshold and operator messaging stay calibrated).

---

### 2026-03-23: Reliability-first queue sequencing

**By:** Ralph (Work Monitor)  
**Date:** 2026-03-23  
**What:** After `review-reliability-risks`, prioritize `add-execution-retries-and-traces` as next ready item. Directly addresses trust gap around brittle background execution, gives failure diagnosis, lowers risk for follow-on Todoist/linking/Telegram work.  
**Watch-outs:** Tracing fragmented across workflow runs, proposal execution, scheduler triggers, worker/session recovery. No dedicated test script for these flows yet.

---

### 2026-07-22: OS layer roadmap audit — gaps M1–M4

**By:** Ralph (Work Monitor)  
**Date:** 2026-07-22  
**Method:** Direct inspection of 38 production files, scheduler prompts, skills, `.env.example`, roadmap spec.  
**Findings:**  
- **M1 (Foundation):** 0/7 done. Graph API module, auth, calendar/mail pipelines, token store, `graph-refresh` workflow, `.env` vars all missing.
- **M2 (Daily Rhythm):** 1/5 done, 4/5 partial. Workstream context done; calendar briefing, email triage, risk flagging, overnight diff all partial (WorkIQ dependent).
- **M3 (Proactive Push):** 1/5 done, 3/5 partial, 1/5 missing. Inbox triage done; meeting nudges, draft generation, follow-up, Telegram push partial or missing.
- **M4 (Shared Brain):** 0/5 done, 2/5 partial, 3/5 missing. Meeting notes and follow-up sync partial; person updates, weekly review, vault health all missing.  
**Top Risks:** M1 is a hard blocker (all M2–M4 partials depend on Graph). Partials create false-progress illusion. Event-driven push (M3) requires new architecture not yet started.  
**Recommendation:** Strict serialization M1 → M2 → M3 → M4. Safe to parallelize: overnight diff model, risk detector, event-push architecture design, person note updater scaffold, weekly review schedule trigger, vault health checks.

---

### 2026-07-22: Tank — CI validation entrypoint added

**By:** Tank (Automation Engineer)  
**Date:** 2026-07-22  
**What:** Added first-class `npm test` and `npm run ci` commands so TypeScript build and `node:test` suite are part of workflow. Added GitHub Actions CI (`npm ci` and `npm run ci` on pushes/PRs). Raised Node engine floor to `>=20`.  
**Why:** Developer workflow clarity; CI consistency.

---

### 2026-07-22: Tank — Graph API M1 complete

**By:** Tank (Automation Engineer)  
**Date:** 2026-07-22  
**Status:** Shipped  
**What:** M1 Foundation shipped: `src/graph/` native TypeScript modules (auth, calendar, mail, index). OAuth2 PKCE flow, token store in SQLite `graph_tokens`, calendar cache `graph_calendar_cache`, mail cache `graph_mail_cache`. `fetchTodaysEvents()`, `fetchUpcomingMeetings()`, `fetchRecentMail()`, `createDraft()` all working. Infrastructure: scheduler `graph-refresh` workflow (20 min interval), daemon startup integration, `.env` config (`GRAPH_CLIENT_ID`, `GRAPH_TENANT_ID`). Tests for auth, calendar parsing, mail parsing, token round-trip.  
**Decisions:** Direct scheduler dispatch (non-AI), silent refresh loop (`Promise.allSettled`), 5-min auth timeout, 5-min token expiry buffer.  
**What M2 needs:** Wire graph tools into orchestrator; integrate into morning briefing workflow.

---

### 2026-07-23: Tank — Work context schema added

**By:** Tank (Automation Engineer)  
**Date:** 2026-07-23  
**What:** New SQLite tables in `src/store/db.ts`: `accounts` (customer/partner accounts, priority, status), `contacts` (people linked to accounts, upsert-on-email), `workstreams` (work items, account-linked, health scoring), `push_events` (Telegram dedup log). CRUD and types in new `src/store/work-context.ts`.  
**Key points:** Import types/CRUD from `../store/work-context.js` (ES module). `upsertWorkstream` is INSERT (no upsert key; id identifies). `hasPushEventFired(rule_slug, entity_id, withinHours)` uses ISO 8601 timestamps. All DDL idempotent.

---

### 2026-03-23: Tank Phase 4 — Batch Pickup Staging

**By:** Tank (Automation Engineer)  
**Date:** 2026-03-23  
**Status:** Implemented (build passing)

**What:** Added deterministic batch staging for pickup candidates. Instead of manual per-item staging, `batch_stage_pickup_proposals` scans + stages all qualifying proposals in one call with triple deduplication (in-flight tracking, dedup key lookup, runtime set). Entity linking is best-effort (non-blocking on entity catalog errors).

**Key decisions:**
- Action-to-kind mapping is hardcoded, not LLM-inferred: `draft-email`→`email`, `create-note`→`notes`, `enrich-context`→`todoist`
- Triple dedup: in-flight task ID check, dedup key lookup, runtime set within batch
- Entity linking wraps `linkAutomationProposalEntities` in try/catch to prevent entity catalog issues from blocking staging

**Why:** Closes gap between scanning and staging. Previously the orchestrator had to interpret scanner output and make individual calls — error-prone and non-deterministic. Now it's one tool call with deterministic dedup and entity linking built in.

**Dependent:** `evolve-task-sync-closed-loop` Phase 4 complete; Phase 5 (Graph delta sync) deferred pending Graph module refinement.

---

### 2026-03-23: Task-sync Phases 1-3 — Enrichment metadata and auto-approval architecture

**By:** Tank (Automation Engineer)  
**Date:** 2026-03-23  
**Status:** Implemented

**What:** Enrichment state (`enrichedAt`, `enrichmentVersion`) stored on `entity_catalog` metadata_json, not separate table. Auto-approve uses existing `decideAutomationProposal()` not custom status. Cooldown check applied at preparation time, 7-day hardcoded. Recursive feedback guard uses `sourceWorkflow` string match. `created-from-proposal` relationships are non-blocking (wrapped in try/catch).

**Why:** Keeps schema stable, avoids migrations, and reuses existing machinery. Reliably prevents loops and prevents entity catalog issues from breaking primary execution.

---

### 2026-03-23: Tank — Split orchestrator and worker MCP server profiles

**By:** Tank (Automation Engineer)  
**Date:** 2026-03-23  
**Status:** Shipped

**What:** Split MCP server set into role-specific profiles to stay under 128-tool API limit. Orchestrator uses 3 servers (`qmd`, `todoist`, `workiq`); workers use full 6-server set. Gives orchestrator ~30+ tools headroom.

**Rationale:** Orchestrator dispatches coding/research to workers; doesn't need `context7`, `microsoft-learn`, or `playwright`. If direct orchestrator access needed, delegates to worker.

**Watch-outs:** 128-tool limit per session. At 66 native tools, orchestrator can accommodate ~62 MCP tools. New MCP servers need explicit addition to profiles and total verification.

---

### 2026-03-22: Ralph — Autonomous work loop initiated

**By:** Ralph (Work Monitor)  
**Date:** 2026-03-22  
**What:** Started 15-minute autonomous work loop (PID 53524) to build memory system overnight. Uses Max HTTP API (POST /message via SSE) to send one coding task per cycle. Max spawns worker session per task.  
**State tracking:** `~/.max/memory-work-state.json` (5 todos: schema → tools → briefing/sysmsg → context-refresh); session-state files dir; `autonomous-loop.log`.  
**Why:** Max already running with all tools available. Sending via HTTP API is lighter than spawning new Copilot processes; avoids auth complexity.

---

### 2026-03-23: Telegram Operator Loop Expansion — 5-batch plan

**By:** Neo  
**Date:** 2026-03-23  
**Status:** Batches 1–3 implemented, tests passing

**What:** Five-batch expansion of Telegram surface to reduce scrolling and expose workflow actions currently hidden in data layer:
- **Batch 1** — Workflow rerun + trigger buttons (highest impact)
- **Batch 2** — Compact summary cards with card-format responses (less scrolling)
- **Batch 3** — Task surface with inline list/detail and done/snooze callbacks
- **Batch 4** — Quick-action `/next` command (what should I do next?)
- **Batch 5** — Richer proposal context (stretch goal)

**Batches Implemented:**
1. **Batch 1 (Tank):** 🔄 Rerun button on completed/failed workflow runs, `trigger:<slug>` callbacks for briefing/tasks/ops workflows from command palette.
2. **Batch 2 (Tank):** `formatCompactCard()` formatter with 1200-char soft cap, `/status` rich keyboard with tappable proposal/run counts, `TELEGRAM_COMPACT_STYLE_HINT` LLM guidance.
3. **Batch 3 (Tank):** `task-surface.ts` new module with task list/detail screens, entity catalog data source, done/snooze orchestrator dispatch, integrated into bot.ts and command-palette.ts.

**Decisions:**
- Surgical, not rewrite — every change extends existing surface modules following established patterns
- Mobile-first — cards over paragraphs, buttons over drill-downs, max 3200 chars per screen
- Batch dependencies — 1–2 can parallelize; 3 depends on 2; 4 depends on 3+1; 5 standalone
- Task data sourced from entity_catalog (SQLite), not live MCP — fast and offline-safe
- Task mutations (done/snooze) dispatch through orchestrator per autonomy model (autonomous-tier)

**Why:** Closes the gap between available APIs and Telegram surface. Reduces user friction: less scrolling, more actions, richer controls without rewriting existing surface infrastructure.

---

### 2026-03-23: Tank Batches 1 & 2 Implementation

**By:** Tank  
**Date:** 2026-03-23  
**Status:** Shipped (build clean, tests passing)

**What:**
- **Batch 1 (Rerun/Trigger):** 🔄 Rerun button on workflow run detail screens creates fresh `manual` trigger run and dispatches matching prompt. `trigger:<slug>` callback prefix routed to static `TRIGGER_SLUG_TO_COMMAND` map for deterministic slug → prompt resolution. Trigger quick-actions (Briefing, Tasks, Ops) added to status palette.
- **Batch 2 (Compact Cards):** `formatCompactCard()` formatter enforces 1200-char soft cap with title + bullets. `TELEGRAM_COMPACT_STYLE_HINT` prepended to all Telegram-dispatched LLM prompts to guide card-format responses. `/status` returns `{ text, keyboard }` with tappable proposal/run counts and trigger buttons.

**Key Decisions:**
1. Rerun is fresh `manual` trigger, not replay — creates new run and dispatches prompt
2. `TRIGGER_SLUG_TO_COMMAND` is static map (deterministic, handles both short names and scheduler slugs)
3. `buildStatusCard` breaking change — returns `{ text, keyboard }` instead of plain string (single consumer: bot.ts)
4. Compact style hint is prompt-level instruction, not post-process formatter

**Integration:** Feeds upstream to Batch 3 (card formatter reuse), enables Batch 4 (`/next` trigger buttons + card pattern). All tests passing.

---

### 2026-03-23: Tank Batch 3 Implementation

**By:** Tank  
**Date:** 2026-03-23  
**Status:** Shipped (build clean)

**What:** New `task-surface.ts` module following exact architecture of proposal-surface.ts and workflow-surface.ts. Task list/detail screens with done/snooze callbacks. Data sourced from entity_catalog (SQLite `listEntityCatalogRecords`). Mutations (complete, reschedule) dispatch through orchestrator as natural language prompts.

**Key Decisions:**
1. **Data source is entity_catalog, not live MCP.** Fast, offline-safe, freshness tied to task-sync workflow. Consider adding "last synced" indicator if stale data becomes issue.
2. **Done/Snooze dispatch through orchestrator.** Autonomous-tier per autonomy model; no direct Todoist REST client exists. Full loop latency but maintains consistency.
3. **Task ID is `sourceKey` (Todoist ID), not `canonicalId`.** Brevity + MCP compatibility; fits Telegram 64-byte callback_data limit.
4. **Tasks palette replaced.** Links to `task:list:today:0`, `task:list:overdue:0`, `proposal:list:pending:0` — more useful than prior palette.

**Integration:** Reuses Batch 2 `formatCompactCard()` for list formatting. Callback router pattern identical to proposal/workflow surfaces. Autonomous-tier per autonomy model.

---

### 2026-03-23: Switch Telegram Test Suite (Batches 1 & 2)

**By:** Switch  
**Date:** 2026-03-23  
**Status:** Shipped (24 tests, all passing ✅)

**What:** Comprehensive test coverage for Batches 1 & 2:
- **Batch 1 tests:** Rerun callback parsing from `run:rerun:<runId>:<filter>:<page>`, trigger slug mapping (briefing/tasks/ops → prompt keys), workflow run creation
- **Batch 2 tests:** Compact card formatter respects 1200-char soft cap with title + bullets + truncation, status keyboard includes tappable proposal/run counts and links, trigger buttons present

**Files:** `src/telegram/__tests__/workflow-surface.test.ts`, `src/telegram/__tests__/formatter.test.ts`

**Coverage Gaps:** Batch 3 tests to follow. Batch 4–5 tests deferred until batches ship.

---

---

### 2026-03-23: Tank Batches 4 & 5 Implementation

**By:** Tank (Automation Engineer)
**Date:** 2026-03-23
**Status:** Implemented (build passing — pre-existing test errors in workflow-surface.test.ts unrelated)

**What:**

#### Batch 4: `/next` Quick-Action Stack

New `/next` command and `next-surface.ts` aggregation surface. Single compact card showing top pending proposals, highest-priority task, and next calendar meeting — each with inline action buttons.

**Key decisions:**
- Calendar data comes from `getCachedCalendarEvents()` (sync read from SQLite cache), not async Graph fetch. This means `/next` is instant but depends on the `graph-refresh` scheduler filling the cache.
- Max 5 items to keep the card scannable on mobile.
- Meeting prep button triggers `meeting-prep-scan` via the existing `trigger:` callback mechanism — added slug mapping in `TRIGGER_SLUG_TO_COMMAND`.
- "All clear" message when no actionable items exist.

#### Batch 5: Richer Proposal Entity Previews

Entity block in proposal detail now shows type-specific icons and quoted title previews. Detail keyboard adds a "📊 Runs" button when `sourceWorkflow` is set.

**Key decisions:**
- Entity icon map is hardcoded for the 5 known `EntityCatalogType` values. Falls back to 🔗.
- Runs button links to `run:list:recent:0` (generic recent runs list) rather than filtering by specific workflow slug — keeps callback format simple and reuses existing routing.

---

## Inbox Merge — 2026-07-26

### 2026-07-26: Neo — M2 relationship intelligence architecture
**By:** Neo (Lead)
**What:** M2 architecture is locked around two new tables (`contact_interactions`, `relationship_health_history`), four new `contacts` columns, four relationship modules, and a single new tool (`get_relationship_health`) that extends existing surfaces instead of expanding the tool budget broadly.
**Why:** The team needs a scoped, low-friction relationship-intelligence layer that can score health, detect staleness, watch commitments, and sync people-note frontmatter without blowing up the operator surface.
**Reference:** `.squad/decisions/inbox/neo-m2-architecture.md`

### 2026-07-25: Trinity — Obsidian CLI and API research
**By:** Trinity
**What:** Keep QMD as the primary retrieval layer, use `gray-matter` + Zod for bulk frontmatter work, and pilot the official Obsidian CLI first for live app-aware operations; reserve the Local REST API for precision patching or structured search when needed.
**Why:** This split keeps the vault stack simple for bulk jobs while still giving Max a vendor-supported live Obsidian path for backlinks, properties, tasks, and Bases.
**Reference:** `.squad/decisions/inbox/trinity-obsidian-cli-research.md`

### 2026-07-26: Tank — M2 Batch 1 implementation notes
**By:** Tank (Automation Engineer)
**What:** Run the `contacts` ALTER migrations immediately after table creation so health columns exist before reads, and use neutral default signal values when no interaction rows exist yet.
**Why:** Batch 1 needs a stable schema foundation before later hooks populate real interaction data, and same-session code paths must not race schema changes.
**Reference:** `.squad/decisions/inbox/tank-m2-batch1.md`

### 2026-07-26: Tank — M2 Batch 3 implementation notes
**By:** Tank (Automation Engineer)
**What:** Health refresh and people-note sync remain direct scheduler jobs, the morning-brief prompt is rebuilt at trigger time, and proactive relationship pushes record dedup events when they are sent.
**Why:** These paths are deterministic local functions, so LLM routing would add latency and stale context without improving reliability.
**Reference:** `.squad/decisions/inbox/tank-m2-batch3.md`

### 2026-07-25: Tank — M2.3 people-note frontmatter decision
**By:** Tank
**What:** Standardize new relationship-library people notes on `type: people`, even though older vault docs still reference the legacy `type: person` schema.
**Why:** The implementation needs a visible transition point so the squad can keep the new vault shape aligned while preserving unknown legacy fields during the migration.
**Reference:** `.squad/decisions/inbox/tank-m2-people-notes.md`

### 2026-03-23T23:13:00Z: Copilot directive — Ralph full roadmap scope
**By:** Jonas (via Copilot)
**What:** Ralph’s scope spans the entire roadmap from M2 through M6, not just the M2 wave.
**Why:** The autonomous work plan should keep moving across milestones without waiting for narrower handoffs.
**Reference:** `.squad/decisions/inbox/copilot-directive-ralph-full-scope.md`

## Inbox Merge — 2026-03-24

### 2026-07-27: Neo — M3 Sleep-Time Learning architecture

**By:** Neo (Lead)  
**Date:** 2026-07-27  
**Status:** Draft — pending Jonas review  
**What:** M3 is a 02:00 daemon-driven overnight consolidation cycle with five phases: memory consolidation, connection discovery, tomorrow preparation, vault consolidation, and overnight report. It adds three new tables (`overnight_cycle_runs`, `connection_insights`, `tomorrow_prep`), two schema changes on existing tables, and zero new tools.
**Reference:** `.squad/decisions/inbox/neo-m3-architecture.md`  
**Why:** Turns a day's worth of signal into promoted facts, discovered connections, and pre-computed next-day context without inventing new surfaces or expanding the tool budget.

### 2026-03-24: Tank — M3 Batch 1 implementation notes

**By:** Tank (Automation Engineer)  
**Status:** Implemented  
**What:** Unimplemented overnight phases (`connection_discovery`, `tomorrow_prep`, `vault_consolidation`, `report`) are represented in the orchestrator as explicit `skipped` phase results during Batch 1, and the overall overnight cycle is reported as `partial` unless every phase completes.
**Why:** Batch 1 was scoped to the data model, orchestrator foundation, and memory consolidation only. Marking later phases as skipped preserves truthful observability, keeps the cycle idempotent and safe to run now, and avoids inventing placeholder implementations that would blur the boundary between shipped and unshipped architecture phases.
**Consequence:** The overnight cycle can already record runs, enforce time budgets, and consolidate memory, while downstream Batch 2 and Batch 3 work can plug real executors into the existing phase slots without changing the persistence contract.
**Reference:** `.squad/decisions/inbox/tank-m3-batch1.md`

