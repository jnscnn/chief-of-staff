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


## Inbox Merge — 2026-03-23

### 2026-03-23T20:10: User directive — frontier models required
**By:** jcoenen (via Copilot)
**What:** Use frontier state-of-the-art models for all agent spawns. claude-sonnet-4.5 is not acceptable — use claude-sonnet-4.6, claude-opus-4.6, gpt-5.3-codex, or equivalent latest-generation models.
**Why:** User request — captured for team memory

### 2025-07-24: Stakeholder memory & decision tracking implementation plan
**By:** Neo
**What:** Most decision-tracking infrastructure already exists. Remaining work is wiring workflow capture, meeting packets, Telegram /decisions, and lifecycle hardening.
**Why:** The read/display side was done; implementation should focus on capture and surfacing.

### 2026-03-23: Decision tracking batches 1 & 4
**By:** Tank (Automation Engineer)
**What:** Decision capture from meetings and proposal approvals is now wired, and overdue commitments are marked proactively before the morning brief. Recent decisions are included in the brief.
**Why:** Keeps decision and commitment state current without adding new user-facing friction.

## Inbox Merge — 2026-07-24

### 2026-07-24: Neo — R1.2 WorkIQ-to-Graph failover
**By:** Neo  
**What:** Deterministic inbox-delta failover now switches at dispatch time. `isWorkIqHealthy()` checks consent, MCP config, and a fresh successful prime; the scheduler regenerates the prompt with `graphFallback: true`; Graph mail cache becomes the fallback input; WorkIQ and `delegate_followup_email_review` stay out of the fallback path.
**Why:** Silent code-level switching is safer than asking the LLM to notice infra failures, and it keeps the user-facing triage flow stable when WorkIQ is down.
**Reference:** `.squad/decisions/inbox/neo-r1-specs.md`

### 2026-07-24: Neo — R1.5 operational health scorecard
**By:** Neo  
**What:** Workflow health is computed from the existing `workflow_runs` table over a 24h rolling window, with healthy/degraded/failing thresholds surfaced in `/status`, Telegram, and the morning brief. No new table is required.
**Why:** One source of truth for workflow reliability makes health visible without adding persistence or duplicated logic.
**Reference:** `.squad/decisions/inbox/neo-r1-specs.md`

### 2026-07-24: Tank — R1.1 self-healing and R1.3 stuck-state recovery
**By:** Tank (Automation Engineer)  
**What:** Workflow self-healing moved to the daemon scheduler dispatch path with exponential backoff and degraded-state tracking, scheduled runs stay open during retry loops, and the maintenance loop now reaps zombies, expires stale proposals after 7 days, flags long-lived proposal state in the morning brief, and restarts the orchestrator when needed.
**Why:** Recovery has to be system-wide and consistent so transient failures do not turn into false terminal failures or stale queue state.
**Reference:** `.squad/decisions/inbox/tank-r1-healing.md`

### 2026-07-24: Tank — R1.4 silent credential refresh and R1.5 health scorecard
**By:** Tank (Automation Engineer)  
**What:** Graph auth now fails closed with non-interactive checks, outage alerting is latched to one Telegram message per window, MCP reconnects back off independently, and workflow health is surfaced directly from `workflow_runs` through `get_workflow_health_scorecard`.
**Why:** Background auth should never block unrelated work or spam the operator, and the health view should come from the same runtime data that records workflow outcomes.
**Reference:** `.squad/decisions/inbox/tank-r1-health.md`

### 2026-07-24: Trinity — R1-R4 next roadmap
**By:** Trinity  
**What:** The next roadmap is locked as four milestones with 19 work items over roughly 7–10 weeks, starting with Bulletproof Background (R1) and then One System (R2), Smooth Operator (R3), and Max Initiates (R4).
**Why:** The system has moved past core feature delivery; the next phase is cohesion, reliability, and the user experience of a system that feels integrated instead of stitched together.
**Reference:** `.squad/decisions/inbox/trinity-next-roadmap.md`

## Inbox Merge — 2026-03-23 (R4 Max Initiates)

### 2026-03-23: Tank — R4.1 meeting prep nudges and R4.2 follow-up draft automation

**By:** Tank (Automation Engineer)  
**What:** Meeting prep nudges are external-only, deduped, include a meeting packet, and run in delegate mode; follow-up draft automation is gated, external-attendee only, action-grounded, and deduped by event.  
**Why:** Keeps proactive outreach safe and deterministic while preserving human review on external send paths.  
**Status:** Build/tests clean.

### 2026-03-23: Tank — R4.3 weekly review auto-draft, R4.4 cross-signal risk detection, R4.5 vault health scan

**By:** Tank (Automation Engineer)  
**What:** Weekly review auto-draft runs Friday 16:30, writes facts-only structured project rows; morning brief gets a compound-risk “Heads up” section; vault health scan finds stale notes/people/unlinked projects and feeds the weekly review.  
**Why:** Automates the weekly maintenance loop and surfaces compound risk early without adding noise.  
**Status:** Build/tests clean.

## Governance

- All meaningful changes require team consensus
- Document architectural decisions here
- Keep history focused on work, decisions focused on direction

# Deep Research: Building a World-Class AI Chief of Staff

**Author:** Trinity (Product Strategist)
**Date:** 2026-07-23
**Type:** Research synthesis — not a plan, not a spec

---

## 1. Key Findings

### Finding 1: The best products feel like they read your mind — because they eliminate the gap between intent and action

**Product example:** Superhuman Mail + Superhuman Go

Superhuman's entire thesis is that AI should work *everywhere you already are* — not in a separate tab you have to remember to open. Their new product, Superhuman Go, deploys a team of agents that activate proactively: if you're in a conversation thread and someone suggests a meeting, Go surfaces your availability *in the moment*. If you're writing to a customer, it pulls pricing from your CRM and flags a recent support issue — all without being asked.

The CEO Shishir Mehrotra said it best: *"You don't have to pause, prompt, paste, or even think about it. The AI naturally fits into where you work, and only then does it really start to change how you work."*

**Max implication:** Max should never require the user to context-switch into a separate app to get value. The Telegram conversation should feel like the AI is already inside your workflow, not a tool you visit.

---

### Finding 2: Structured UI inside chat is the frontier — not chat OR dashboard, but chat WITH embedded UI

**Product example:** Claude's AskUserQuestion widget, Google AI Mode checkboxes

NNGroup's March 2026 research on generative UI (genUI) documents a breakthrough pattern: AI chat interfaces generating *interactive form elements* (buttons, checkboxes, multiple-choice) inline within conversations. Claude generates a structured clarification widget when it needs context — walking users through questions one at a time with selectable options instead of forcing them to type.

Google AI Mode adds checkboxes to search results that populate as chips in the chat input. The key insight from NNGroup: *"It was never realistic to expect consumers to become perfect prompt engineers."* These simple interactive elements reduce friction massively — people already understand buttons and checkboxes.

**Max implication:** Telegram Mini Apps let us do this. Instead of Max saying "here are your 5 proposals, reply with a number," Max should render an inline approval card with tap targets. The conversation becomes a control surface, not just a text stream.

---

### Finding 3: Density with restraint — the Linear philosophy

**Product example:** Linear

Linear's design philosophy is radical: it shows enormous amounts of information (issue lists, project timelines, agent activity, team velocity) but never feels cluttered. How? Three principles:
- **Progressive disclosure** — the overview is sparse; detail emerges on hover/click
- **Keyboard-first navigation** — power users never touch the mouse
- **AI agents as first-class team members** — their interface treats Codex and Cursor agents as assignees alongside humans, with the same status indicators and activity feeds

Their project status updates are particularly elegant: a one-line summary ("At risk"), the author, the timestamp, and 2-3 bullet points. No dashboards full of charts — just the *minimum viable context* to make a decision.

**Max implication:** The dashboard shouldn't be a wall of charts. It should be a Linear-style feed of *decisions that need attention*, each with just enough context to act. Think "issue tracker for your work life" not "analytics dashboard."

---

### Finding 4: Most AI chatbots fail because users can't tell what they do

**Product example:** Home Depot's Magic Apron, Turo's Ask Turo (anti-patterns)

NNGroup's March 2026 research is devastating: users *rarely use* site AI chatbots, often *don't notice them*, and when they do, *can't tell what they offer* beyond regular search. The killer finding: *"Users will not experiment to discover a chatbot's value. If its benefit is not obvious immediately, they will move on."*

Turo's chatbot promised to "help you find any info you need" — a vague opening that led to a terrible user experience where users expected it to recommend cars but it just told them to use the search bar. One user said: *"Why am I going through all this? I could have done that already, instead of wasting my time."*

Past bad experiences create deep skepticism. Users carry bias from years of terrible customer service bots. The bar for earning trust is extremely high.

**Max implication:** Max must lead with *demonstrated capability*, not vague promises. The morning brief should immediately prove value by surfacing something the user didn't know they needed. Every interaction should make Max's capabilities obvious through action, not description.

---

### Finding 5: Palantir's "single pane of glass" — operational intelligence means fusing data, not displaying it

**Product example:** Palantir Gotham

Gotham's tagline: "Thousands of Users. Millions of Sensors. A Single Pane of Glass." The insight isn't about dashboards — it's about *joining and enriching* massive volumes of near-real-time data into a unified view that enables *faster, more confident decisions, together.*

The key is that Gotham doesn't just aggregate — it surfaces *insights from complex data*. Decision makers from HQ to the forward-deployed edge access the *most recent understanding of the world* and can *act while accounting for global tradeoffs and dependencies.*

**Max implication:** Max's dashboard shouldn't show email + calendar + tasks in three panels. It should fuse them into a *single narrative*: "Your 2pm with Sarah is about the Contoso deal, which has 3 open action items from last week's meeting, and Sarah sent a follow-up email this morning you haven't read." That's operational intelligence.

---

### Finding 6: Copilot Workspace proved that steerability beats autonomy

**Product example:** GitHub Copilot Workspace

Copilot Workspace's design philosophy is instructive: it breaks AI task execution into *steerable checkpoints* (specification → plan → implementation). At each step, the user can edit, regenerate, or pivot. The key insight: *"When you can steer the system at each of these steps, you are supplying crucial information that helps the model generate code, and the resulting code is more likely to be correct."*

The pattern: AI proposes → user refines → AI executes. This mirrors the three-tier autonomy model we've already defined (autonomous / gated / always-human), but adds a crucial insight: even autonomous actions benefit from showing their reasoning trail so the user can steer *retroactively*.

**Max implication:** Max's proposal queue should show *why* Max is recommending an action, not just *what* it recommends. The user should be able to edit Max's understanding of a situation, not just approve/reject the proposed action.

---

### Finding 7: Raycast proved that the command palette is the ultimate operator interface

**Product example:** Raycast

Raycast's entire product is a command palette: a keyboard-activated launcher that provides instant access to everything. No navigation, no menus, no browsing. Type what you want, get it instantly. Their success comes from three principles:
- **Speed measured in milliseconds** — every interaction must feel instant
- **Extensibility** — anyone can add commands, integrations, AI workflows
- **Keyboard-first** — the fastest interface is the one that never makes you reach for the mouse

Their AI integration is particularly smart: "Quick AI" answers questions from anywhere in the OS. It's not a separate app — it's a layer on top of everything.

**Max implication:** Max needs a "command mode" — not just conversational chat, but a fast-action interface where power users can type "/approve all", "/brief tomorrow", "/status contoso" and get instant results. The Telegram interface should support both natural language *and* structured commands.

---

## 2. Telegram Innovation Opportunities

### Opportunity A: Telegram Mini App as Embedded Dashboard

**What Telegram supports (as of Bot API 9.5):**
- Full web apps inside Telegram with seamless auth
- Full-screen mode (portrait + landscape) since Nov 2024
- Home screen shortcuts (users can pin Mini App to phone home screen)
- Device storage (persistent local storage for the app)
- Secure storage (for sensitive data like tokens)
- Secondary buttons, bottom bar customization
- Geolocation, device motion, file download
- Payments via Telegram Stars
- Media sharing back into Telegram chats

**Specific feature: The "Max Control Center" Mini App**

A full Mini App that opens from Max's bot profile button. When opened, it shows:

1. **Status Bar** — one-line summary: "3 items need your attention. Next meeting in 47 minutes."
2. **Proposal Queue** — swipeable cards (like Tinder for work decisions). Swipe right to approve, left to dismiss, tap for detail.
3. **Today View** — timeline of the day with meetings, deadlines, and Max's proactive suggestions interspersed
4. **People Radar** — last touchpoint with key stakeholders, color-coded by staleness (green = recent, amber = getting stale, red = overdue)

This is NOT the web dashboard — it's a lighter, mobile-first control surface that lives *inside* Telegram.

### Opportunity B: Inline Approval Cards

Instead of text-based proposal queues, Max sends Telegram inline keyboard buttons:

```
📧 Email draft ready: Follow-up to Sarah Chen re: Contoso review

[👀 Preview] [✅ Send] [✏️ Edit] [❌ Dismiss]
```

Each button triggers an immediate action. No typing required. The approval flow should feel like swiping through notifications, not managing a queue.

### Opportunity C: Morning Brief as Interactive Story

The morning brief shouldn't be a wall of text. Using Telegram's web app buttons, Max can deliver a "story-style" brief:

- Card 1: "☀️ Good morning. You have 4 meetings today." [See schedule →]
- Card 2: "⚠️ The Contoso deal needs attention." [Show details →]
- Card 3: "📬 3 emails need replies. I've drafted 2." [Review drafts →]
- Card 4: "✅ You completed 7/9 tasks yesterday." [See carry-over →]

Each card is a tappable web app button that expands into the relevant Mini App section. The brief becomes a navigation device, not a report.

### Opportunity D: "Max Whisper" — Proactive Nudges with Escape Hatches

When Max detects something worth surfacing (a meeting conflict, a forgotten follow-up, a stakeholder going cold), it sends a minimal notification:

```
💡 Reminder: You committed to send David the proposal by today. Want me to draft it?

[Draft it] [Snooze 2h] [I'll handle it]
```

The three-button pattern is critical: action, defer, dismiss. Never force a binary choice.

### Opportunity E: Voice Memos → Action Items

Telegram natively supports voice messages. Max could:
1. Receive a voice memo from the user
2. Transcribe and extract action items
3. Reply with structured tasks: "I heard 3 action items. Confirm?"
4. On confirmation, create Todoist tasks and update relevant Obsidian notes

This turns Telegram into a hands-free capture device for thoughts-in-motion.

---

## 3. Dashboard Vision

### The Dashboard Should Feel Like: A Calm Command Center

Not Datadog (too dense, too metric-heavy). Not a Notion page (too unstructured). Not a Jira board (too rigid).

The north star is **Linear meets a Bloomberg Terminal for your work life** — high information density, but every pixel earns its place.

### Three-Column Layout (stolen from the OS layer architecture)

**Column 1: Activity Feed (narrow)**
A real-time stream of what Max is doing and what's happening. Like a git log for your work:
- "Max drafted reply to Sarah Chen" (2 min ago)
- "Meeting with David starts in 30 min" (alert)
- "Contoso workstream health: declining ↓" (flagged)

Each item is clickable for detail. Most items are informational — only items needing action have prominent CTAs.

**Column 2: Focus Area (wide)**
Whatever the user clicked on from the feed, or a default "Today" view. This is where detail lives:
- Email draft preview with edit-in-place
- Meeting prep package with agenda, attendee context, and open items
- Workstream deep dive with timeline, stakeholders, and risk flags

**Column 3: Context Sidebar (medium)**
Persistent context about whatever is in the focus area:
- Person cards for meeting attendees
- Related documents from Obsidian
- Recent interaction history
- Linked tasks from Todoist

### Key UX Patterns Stolen from the Best

**From Linear:** Status updates as structured micro-reports, not charts. "On track / At risk / Off track" with 2-3 bullets. Keyboard shortcuts for everything. Cmd+K command palette.

**From Figma:** Multiplayer cursors aren't relevant, but the Dev Mode pattern is: a dedicated view that translates design artifacts into actionable specs. Max's dashboard equivalent: a "Decision Mode" that translates raw signals (emails, calendar, tasks) into decision-ready packages.

**From Superhuman Mail:** Split inbox categories (Important / Calendar / Docs / Other). Max's dashboard should auto-categorize the activity feed: "Needs Action" / "FYI" / "Completed" — with the "Needs Action" count always visible.

**From Datadog:** Correlation across data sources. When you click on a metric anomaly in Datadog, it instantly shows related logs, traces, and events. Max should do the same: click on a workstream health decline, instantly see the emails, meetings, and missed tasks that explain why.

**From Arc Browser:** Spaces. Arc lets you organize your browser into contexts (Work / Personal / Project). Max's dashboard should support workstream-based views — click "Contoso" and see everything related to that workstream, across all data sources. This is the fused intelligence from Finding 5.

### What Makes Dashboards Get Used Daily vs. Ignored

From Datadog's success: dashboards get used when they **show you something you didn't know** and **give you a way to act on it immediately**. Monitoring dashboards are passive — you look when something's wrong. Decision support surfaces are active — they tell you what to do next.

Max's dashboard should answer one question every morning: **"What should I focus on right now?"** If it can answer that reliably, it becomes the first tab opened every day.

---

## 4. Proactive Intelligence Model

### The Core Problem: When to Interrupt vs. Stay Silent

The research shows notification fatigue is real and devastating. Apple's approach with Siri Suggestions and Focus modes offers a model: the system learns *when* you're receptive and *what* you care about, and gates notifications accordingly.

### Max's Interruption Framework

**Tier 1: Always Push (time-sensitive, high-stakes)**
- Meeting starting in 15 minutes with no prep done
- Approval request sitting for > 4 hours
- Deadline today with incomplete tasks
- Conflict detected in calendar

**Tier 2: Bundle into Briefs (important but not urgent)**
- Stakeholder hasn't been contacted in 2 weeks
- Workstream health declining
- New email from high-priority contact
- Task completions and progress updates

**Tier 3: Available on Request (context, not action)**
- Background research summaries
- Meeting transcript summaries
- Trend analysis and patterns
- Relationship history

### Signal Fusion: What to Watch

Max should maintain a *continuous attention model* across:
- **Calendar** — upcoming meetings, conflicts, prep gaps
- **Email** — unreplied messages, aging drafts, commitment detection
- **Todoist** — overdue tasks, incomplete sprint items, blocked work
- **Obsidian** — stale person notes, unprocessed meeting notes
- **Workstream health** — composite score from task completion, email responsiveness, meeting frequency

### The "Overnight Diff" Pattern

Every morning, Max computes what changed while you slept:
- New emails from priority contacts
- Calendar changes (added, moved, cancelled)
- Tasks completed by others
- Workstream health changes

This becomes the morning brief — not a status report, but a **diff between yesterday's state and today's reality**.

### Learning from Superhuman Go's "Proactive Without Prompting" Model

The key insight from Superhuman Go: proactive AI shouldn't just push notifications. It should *enrich the context you're already looking at*. When you open a meeting invite, Max should have already populated the prep. When you look at a person's Todoist tasks, Max should show their recent email context. The intelligence is ambient, not interruptive.

---

## 5. Wild Ideas

### Wild Idea 1: "Decision Replay" — Organizational Memory as a Superpower

What if Max maintained a structured log of every decision you made — who was involved, what the alternatives were, what you chose, and what happened after? Like git blame for business decisions. Six months later, when someone asks "why did we go with vendor X?", Max can instantly surface the decision, the context, and the outcome.

No human chief of staff can do this. They forget, they paraphrase, they lose nuance. Max would have perfect recall of every decision's context.

### Wild Idea 2: "Stakeholder Simulation" — Pre-Meeting Role Play

Before a difficult meeting, Max could simulate the other attendees based on their communication patterns, known priorities, and recent interactions. "If you propose extending the timeline, Sarah will likely push back because she mentioned Q3 deadline pressure in her last 3 emails. David will probably support it — he flagged resource constraints twice this month."

This isn't general AI chat — it's grounded in real data from the user's own email, calendar, and notes.

### Wild Idea 3: "Relationship Entropy Detector"

Relationships decay without maintenance. Max could track "relationship entropy" — how long since meaningful contact, whether recent interactions were transactional or substantive, whether the communication pattern is trending toward silence. When a key stakeholder relationship is cooling, Max proactively suggests a touchpoint: "You haven't had a non-transactional conversation with David in 3 weeks. His team just shipped a major release — consider sending a congratulatory note."

### Wild Idea 4: "The Anti-Meeting" — Async Decision Packets

What if Max could detect when a meeting is actually a decision that could be made asynchronously? When someone sends a meeting invite titled "Discuss Q3 budget allocation," Max could propose: "This looks like a decision meeting. Want me to prepare a decision packet instead? I can draft the options, gather input from stakeholders via email, and bring you a recommendation — saving everyone 30 minutes."

### Wild Idea 5: "Work Pulse" — A Single Number

Like a credit score for your work life. Max computes a daily "Work Pulse" — a composite number (0-100) that reflects:
- Are you on track with commitments?
- Are key relationships maintained?
- Are workstreams healthy?
- Is your calendar sustainable?
- Are you making progress on strategic priorities vs. getting lost in reactive work?

You don't need to read a dashboard. You glance at one number, and if it's dropping, you dig in.

---

## 6. Design Principles for the Max Experience

### Principle 1: Show, Don't Tell
Max proves its value through action, not description. Never say "I can help you with meeting prep" — instead, automatically prepare the brief and present it. The user should discover capabilities by receiving them, not by reading about them.

### Principle 2: Density Without Clutter
Every pixel must earn its place. Follow Linear's lead: show the *minimum viable context* for a decision, with progressive disclosure for depth. No charts for the sake of charts. No dashboards that require scrolling.

### Principle 3: Speed as a Feature
Steal from Superhuman's obsession with sub-100ms interactions. Every Max response should feel instant. Precompute briefings. Cache context. If the user asks "what's happening with Contoso?", the answer should already be assembled.

### Principle 4: Conversation + Structure, Not Either/Or
The future of AI interfaces is hybrid — chat for exploration and ambiguous tasks, structured UI for decisions and approvals. Use Telegram Mini Apps to render structured controls inline. Use conversation for nuance and new situations.

### Principle 5: Ambient, Not Interruptive
Steal from Superhuman Go: intelligence should *enrich the context you're already in*, not force you to switch contexts. When you're looking at a meeting, the prep is already there. When you're reading an email, the related tasks are visible. The best chief of staff is one you don't have to summon.

### Principle 6: Steer, Don't Just Approve
Steal from Copilot Workspace: show Max's reasoning, not just its conclusions. Let users edit Max's understanding of a situation, not just approve/reject its proposals. This builds trust and improves accuracy over time.

### Principle 7: Perfect Memory, Graceful Forgetting
Max remembers every decision, every commitment, every relationship touchpoint — forever. But it presents this memory with restraint. Surface the right context at the right moment. Don't overwhelm with everything you know. The art is in what you *choose* to surface, not what you *have*.

---

## Sources Consulted

- Linear (https://linear.app) — product positioning, AI agent integration, project status patterns
- Superhuman / Superhuman Go (https://superhuman.com, blog.superhuman.com) — proactive AI vision, "works everywhere" philosophy, split inbox categories
- Raycast (https://raycast.com) — command palette UX, keyboard-first design, OS-level AI integration
- Arc Browser (https://arc.net) — Spaces concept, zero-chrome philosophy
- Notion AI (https://notion.com/product/ai) — Custom Agents, Enterprise Search, workspace-integrated AI
- GitHub Copilot Workspace (https://githubnext.com/projects/copilot-workspace) — steerable multi-step AI, spec → plan → implementation pattern
- Telegram Bot API / Mini Apps (https://core.telegram.org/bots/webapps) — full-screen mode, home screen shortcuts, device storage, payments, media sharing
- Palantir Gotham (https://palantir.com/platforms/gotham/) — "single pane of glass" operational intelligence, data fusion
- Datadog (https://datadog.com/product/) — cross-source correlation, real-time dashboards, alerting patterns
- Figma (https://figma.com) — Dev Mode, design systems, collaborative workspaces
- NNGroup — "What Is Your Site's AI Chatbot for? Users Can't Tell" (March 2026), "The Most Exciting Development in GenUI: Buttons and Checkboxes" (March 2026), "AI Is Changing Search Behaviors" (2025), "Outcome-Oriented Design: The Era of AI Design" (March 2026)

---

# Deep Research: Agentic Personal CRM, Knowledge Graph & Memory Architecture

**Author:** Trinity (Product Strategist)
**Date:** 2026-07-24
**Status:** Research deliverable — ready for team review

---

## 1. The Vision

What an agentic personal CRM + knowledge graph should feel like, synthesized from the best examples across the landscape:

**You walk into a meeting. Your agent already knows:** this person last committed to reviewing your proposal three weeks ago (commitment tracking), they're connected to two other stakeholders you met last month (graph traversal), they recently changed roles (LinkedIn signal via Dex-style monitoring), and the topic on the agenda is related to a decision your skip-level made in a different workstream (cross-domain linking). Your agent doesn't just show you this — it pre-populated your briefing, flagged that the old commitment is overdue, and drafted a graceful way to re-raise it.

This is the convergence of three things that currently exist separately:

1. **Personal CRM** (Clay, Dex, Monica) — "who do I know and when did I last talk to them?"
2. **Knowledge graph** (Obsidian graph view, Roam's bidirectional links, GraphRAG) — "how do topics, decisions, and people connect?"
3. **Agentic memory** (Letta/MemGPT, LangMem) — "what has the agent learned across all interactions that it can recall contextually?"

No product today fuses all three into a single system that actively works for you. The closest analogue is a skilled executive assistant who's been with you for years — they remember everything, see connections you miss, and nudge you before things slip. That's what Max should become.

---

## 2. Obsidian as Substrate

### What Obsidian Already Does Well

Obsidian is the right platform. Here's what the research confirms:

**Native graph infrastructure.** Obsidian's graph view treats every note as a node and every `[[wikilink]]` as an edge. Tags are also nodes (visible when you enable tag filtering). This means Max's `50 People/` notes, `20 Projects/` indices, and `30 Areas/` notes already form an implicit knowledge graph — every `[[person]]` mention in a meeting note creates a graph edge.

**Dataview as a query engine.** The Dataview plugin (the most-downloaded Obsidian community plugin) treats the vault as a queryable database. Frontmatter fields become columns. This means structured metadata in People notes (role, account, last-interaction, priority) is already SQL-queryable without any external infrastructure. Example: `TABLE name, role, last-interaction FROM "50 People" SORT last-interaction ASC` gives you a "going cold" list instantly.

**Smart Connections for semantic search.** Smart Connections (by Brian Petro) is the leading AI plugin for Obsidian. It creates local embeddings of every note and surfaces semantically related content in real-time as you write. Zero setup, runs locally, works on mobile. This is essentially RAG for your personal vault — and it's what QMD already approximates for Max externally.

**Copilot for Obsidian as an agent interface.** The Obsidian Copilot plugin (by Logan Yang) adds a chat interface inside Obsidian with vault search, agent mode (autonomous tool calling), long-term memory, and Project Mode (folder/tag-scoped context). V3 introduced autonomous agents that can search the vault, browse the web, and compose notes. This validates the "agent-in-the-vault" pattern.

**Graph Analysis plugin for relationship intelligence.** The Graph Analysis plugin (SkepticMystic) adds real algorithms to Obsidian's graph: Jaccard Similarity (how similar are two notes by their connections), Adamic-Adar link prediction (which notes *should* be linked but aren't), Co-Citations (2nd-order backlinks — "these notes are always cited together"), and Community Detection (clustering). This is exactly the algorithmic layer Max needs for relationship intelligence.

### Where Obsidian Falls Short (and Max Fills the Gap)

| Obsidian Limitation | Max's Advantage |
|---|---|
| Graph view is visual-only, not queryable | Max has SQLite entity catalog + Dataview |
| No automatic note creation from signals | Max writes meeting notes, updates People notes |
| No proactive "you should reach out" nudges | Max has push_events + Telegram |
| No cross-system data (email, calendar, tasks) | Max has Graph API + Todoist integration |
| Smart Connections is passive | Max can actively traverse and synthesize |
| No relationship decay scoring | Max can compute this from interaction data |

### The Obsidian Zettelkasten Connection

Zettelkasten (German: "slip box") is the note-taking method that inspired Obsidian, Roam, and the entire "tools for thought" movement. Key principles from Niklas Luhmann's practice, relevant to Max:

1. **Atomic notes.** Each note captures one idea. Max already follows this — each Person note is about one person, each meeting note about one meeting.
2. **Connections over categories.** Notes link to each other, not to folders. The PARA structure provides navigation, but the real value is in `[[wikilinks]]` between notes. Max should aggressively cross-link.
3. **Emergent structure.** The knowledge graph isn't designed top-down — it emerges from bottom-up linking. Max's job is to create links that the user would never have time to create manually.
4. **The index note.** A "Map of Content" (MoC) is a higher-order note that curates links to related notes. Max's `_index.md` files in each project folder already serve this function.

**Insight for Max:** An AI Zettelkasten agent doesn't just file notes — it creates connections. Every meeting note should automatically link to relevant People, Projects, and previous decisions. Every person note should accumulate context from every interaction. The agent is the librarian that Luhmann had to be for himself.

---

## 3. Relationship Intelligence Model

### What the Best CRMs Measure

**Clay** (enterprise GTM, 300K+ teams): Clay is a data enrichment platform, not a personal CRM. Its innovation is aggregating 150+ data providers to build complete profiles and detect signals (job changes, company news, website visits). The relevant pattern for Max: **multi-signal enrichment** — don't just track meetings, track every touchpoint.

**Dex** (personal CRM): Dex's key insight: "Built for people, not sales pipeline." It syncs LinkedIn, email, and calendar to maintain a contact database. Core features: (1) Automatic contact sync with LinkedIn job change detection, (2) "Remember where you left off" — notes per person, (3) Keep-in-touch reminders with configurable frequency, (4) Group-based organization. What Max can steal: **job change alerts and keep-in-touch cadence reminders.**

**Monica CRM** (open-source personal CRM): Monica is explicitly designed for people who are "too busy to remember to call a friend." Features that matter: (1) Relationship tracking per person, (2) Reminders for birthdays and important dates, (3) Activity logging ("called John, discussed X"), (4) Gift tracking, (5) Debt tracking. The pattern: **life context per relationship**, not just work context.

**Folk** (lightweight CRM): Folk's innovation is the Chrome extension (folkX) that captures contacts from LinkedIn in one click and auto-enriches. The relevant insight: **capture should be frictionless** — Max already does this better because it captures contacts from meetings automatically.

### Concrete Relationship Health Signals

Based on enterprise tools (Salesforce Einstein, Gainsight) and personal CRM patterns, here are the signals that matter for a Microsoft employee's relationship graph:

| Signal | Source | Weight | Decay Rate |
|---|---|---|---|
| **Meeting frequency** | Calendar (Graph API) | High | Weekly half-life |
| **Meeting recency** | Calendar | High | Exponential decay |
| **Email volume** | Email (Graph API) | Medium | Bi-weekly half-life |
| **Email response time** | Email | Medium | Sentiment proxy |
| **Reciprocity ratio** | Email + Calendar | High | Are they reaching out to you, or only you to them? |
| **Meeting 1:1 vs. group** | Calendar | Medium | 1:1s signal stronger relationship |
| **Decision involvement** | Stakeholder memory | High | Were they part of a key decision? |
| **Commitment fulfillment** | Commitment tracking | High | Do they follow through? |
| **Topic overlap** | Meeting notes | Medium | Shared workstream = strong tie |
| **Org proximity** | Org chart data | Low (static) | Same team > same org > same division |

### Relationship Health Score Formula

```
health_score = (
  recency_score * 0.30 +      // When was last interaction? (exponential decay, half-life 14 days)
  frequency_score * 0.20 +     // How often do you interact? (normalized to expected cadence)
  reciprocity_score * 0.15 +   // Is communication two-way? (ratio of inbound/outbound)
  depth_score * 0.15 +         // 1:1 meetings vs. group? Decisions made together?
  commitment_score * 0.10 +    // Open commitments between you?
  sentiment_score * 0.10       // Positive/neutral/negative tone in recent interactions?
)
```

### Relationship Decay Model

Stolen from Dex's keep-in-touch reminders + Gainsight's health scoring:

- **Critical contacts** (skip-level, key customers): alert after 7 days of no interaction
- **High-priority contacts**: alert after 14 days
- **Normal contacts**: alert after 30 days
- **Low-priority contacts**: alert after 60 days

The decay function should be **exponential**, not linear. A contact you spoke to yesterday who goes quiet for 14 days is more alarming than one you speak to monthly who's at day 20.

### Influence Network Detection

Enterprise tools like LinkedIn's Social Selling Index and Salesforce's relationship mapping try to answer: "Who are the connectors? Who are the decision-makers?"

For Max, this can be computed from the graph:

- **Connectors:** People who appear in meetings with many different groups of other people (high betweenness centrality)
- **Decision-makers:** People associated with many `stakeholder_decisions` records
- **Gatekeepers:** People who control access to decision-makers (appear in meetings with them but rarely with you)
- **Champions:** People with high reciprocity + positive sentiment + frequent interaction

---

## 4. Knowledge Graph Architecture

### What a Personal Knowledge Graph Looks Like

A personal knowledge graph for Max should have these entity types and relationship types:

**Entities (Nodes):**
- `Person` — from 50 People/ notes + contacts table
- `Account` — from accounts table + 20 Projects/ folders
- `Meeting` — from meeting notes
- `Decision` — from stakeholder_decisions table
- `Commitment` — from commitments table
- `Workstream` — from workstreams table
- `Topic` — extracted from meeting notes, email subjects, tags
- `Document` — proposals, artefacts, reference docs
- `Action Item` — from Todoist tasks

**Relationships (Edges):**
- `Person —ATTENDED→ Meeting`
- `Person —MADE→ Decision`
- `Person —COMMITTED_TO→ Commitment`
- `Person —WORKS_ON→ Workstream`
- `Person —BELONGS_TO→ Account`
- `Meeting —DISCUSSED→ Topic`
- `Decision —RELATES_TO→ Topic`
- `Decision —SUPERSEDES→ Decision`
- `Workstream —DEPENDS_ON→ Workstream`
- `Document —SUPPORTS→ Decision`
- `Action_Item —ASSIGNED_TO→ Person`
- `Action_Item —BELONGS_TO→ Workstream`

### How This Maps to Obsidian

The graph already partially exists in two places:

1. **Obsidian's wikilink graph:** Every `[[Person Name]]` mention in a meeting note creates a Person→Meeting edge. Every `[[Project Name]]` reference creates a Topic→Meeting edge. Tags create implicit category nodes.

2. **SQLite entity catalog:** The `entity_catalog`, `entity_relationships`, `contacts`, `accounts`, `workstreams`, `stakeholder_decisions`, and `commitments` tables already store structured relationships.

**The gap:** These two graphs don't talk to each other. Obsidian doesn't know about the SQLite relationships, and SQLite doesn't know about the wikilink topology.

### Bridging the Gap: GraphRAG Meets Personal Knowledge

Microsoft's GraphRAG (2024) demonstrated that LLMs can build knowledge graphs from unstructured text and use them for retrieval. The approach:

1. **Indexing:** LLM extracts entities and relationships from text → builds a graph
2. **Community detection:** Graph clustering identifies related groups of entities
3. **Community summaries:** LLM generates summaries for each cluster
4. **Query:** Questions are answered by traversing the graph and reading community summaries

For Max, the equivalent would be:
1. After each meeting, extract entities (people, topics, decisions) and relationships
2. Link them to existing graph nodes (or create new ones)
3. Periodically generate "cluster summaries" — e.g., "The Azure Migration workstream involves [Person A], [Person B], and [Person C]. Key decisions: [D1], [D2]. Open commitments: [C1]. Last activity: 3 days ago."
4. Use these summaries for briefings, weekly reviews, and proactive alerts

### Roam Research's Key Insight: Block References

Roam Research (described as "a note taking tool for networked thought, as powerful as a graph database") pioneered **block-level referencing** — you can link to a specific paragraph, not just a whole page. This enables fine-grained knowledge graph edges.

For Max, the equivalent is linking to specific sections of meeting notes: "In the 2026-07-15 meeting with [Person], they said [specific quote] which relates to [Decision]." The entity catalog's relationship system already supports this level of granularity.

---

## 5. Memory Architecture

### The State of the Art: Letta (formerly MemGPT)

Letta's architecture, based on the MemGPT paper (Packer et al., 2023), is the most mature approach to AI agent memory. Key concepts:

**Virtual context management.** Inspired by OS memory hierarchies (registers → cache → RAM → disk), MemGPT manages context tiers:
- **Core memory** (in-context): Always in the LLM's system prompt. Small, structured. Contains persona, user profile, key facts. The agent can read and modify this memory via tools.
- **Recall memory** (searchable): Full conversation history, searchable by the agent. Out of context but retrievable.
- **Archival memory** (long-term): Large document store, semantic search. For reference material and historical context.

**Self-editing memory.** The agent has tools to modify its own core memory. If it learns your name is Lex and you prefer casual communication, it writes this to its `human` memory block. This persists across sessions.

**Background memory subagents.** Letta Code uses background processes that analyze conversations after they end, extracting memories and improving prompts asynchronously. This is "sleep-time" learning.

**Memory blocks are portable.** Blocks can be detached from one agent and attached to another. Shared blocks let multiple agents maintain consistent memory about the same user.

### LangMem's Memory Taxonomy

LangChain's LangMem library provides the clearest framework for memory types:

| Memory Type | Purpose | Example | Storage Pattern |
|---|---|---|---|
| **Semantic** | Facts & knowledge | "User works at Microsoft in the Azure org" | Profile (structured) or Collection (searchable) |
| **Episodic** | Past experiences | "Last time we discussed X, the approach that worked was Y" | Collection of episodes |
| **Procedural** | Behavioral rules | "Always draft emails formally for VP-level contacts" | Prompt rules |

**Key insight from LangMem:** The distinction between *profiles* and *collections* is critical:
- **Profiles** are single documents representing current state (like a user preference card). Easy to read, easy for users to edit, but lose history.
- **Collections** are append-only stores of individual memories, searchable by semantic similarity. Preserve history but require search to recall.

Best practice: use profiles for "always-needed" state (user identity, preferences, current priorities) and collections for "contextually-recalled" knowledge (past decisions, relationship history, episodic memories).

### Memory Architecture for Max

Max should implement a three-tier memory system:

**Tier 1: Core Context (Always Present)**
What: User profile, current priorities, active workstreams, today's calendar, critical contacts list.
Where: Injected into every LLM system prompt.
Size: ~2,000 tokens.
Update: Daily refresh from SQLite + Obsidian.
Analogy: Letta's core memory blocks.

**Tier 2: Working Memory (Session-Scoped)**
What: Current conversation context, recently retrieved notes, active briefing data.
Where: In the conversation's message history.
Size: Bounded by context window.
Update: Per-turn, with compaction when exceeding limits.
Analogy: Letta's recall memory.

**Tier 3: Long-Term Memory (Persistent, Searchable)**
What: Full interaction history, all meeting notes, all decisions, all commitments, relationship history, episodic memories.
Where: SQLite entity catalog + Obsidian vault (via QMD semantic search).
Size: Unbounded.
Update: After every interaction (background extraction).
Analogy: Letta's archival memory + LangMem collections.

**Background Memory Processing (Sleep-Time)**
After each significant interaction (meeting brief, weekly review, person update), Max should run a background pass that:
1. Extracts new facts → upserts to entity catalog
2. Detects relationship changes → updates contact records
3. Identifies new connections → creates wikilinks in Obsidian
4. Updates relationship health scores → triggers alerts if decay detected
5. Consolidates duplicate/conflicting memories → merges or marks as superseded

### What Rewind AI / Recall Teaches Us

Rewind AI (now rebranded) and Recall.ai take different approaches to memory:

- **Recall.ai** is infrastructure for meeting recording — it provides APIs for bots that join video calls, capture transcripts, and extract metadata. It powers 3,000+ conversation intelligence tools. The insight for Max: **meeting transcripts are the richest source of relationship and decision data.** Max should treat every meeting transcript as a memory ingestion event.

- **Rewind AI** captured everything on your screen and made it searchable. The insight: **passive capture at scale** — don't rely on the user to decide what's important. Capture everything, then use AI to surface what matters. Max's entity catalog already works this way for emails and meetings.

---

## 6. Concrete Features

Ten specific features that would make Max's CRM + knowledge graph + memory system world-class:

### Feature 1: Relationship Radar
**One-line:** A weekly digest showing your top 5 at-risk relationships with specific action suggestions.
**Stolen from:** Dex's keep-in-touch reminders + Gainsight's health scoring.
**Implementation:** Compute health_score for all contacts weekly. Surface contacts where score dropped below threshold. Suggest: "You haven't spoken to [X] in 18 days. They have an open commitment on [Y]. Send a check-in?"

### Feature 2: Meeting Memory Pre-load
**One-line:** Before every meeting, auto-load all relevant context about attendees, shared history, and open items into the briefing.
**Stolen from:** Notion AI's "ask about any page" + Clay's meeting prep feature.
**Implementation:** On calendar event trigger, query entity catalog for all attendees → retrieve their People notes → find shared meetings, decisions, commitments → generate a 200-word briefing. Already partially built in morning brief.

### Feature 3: Connection Discovery
**One-line:** "Did you know [Person A] and [Person B] are both working on the same topic but have never been in a meeting together?"
**Stolen from:** Graph Analysis plugin's Adamic-Adar link prediction + LinkedIn's "People You May Know."
**Implementation:** Run co-citation analysis on meeting notes. Find person-pairs that share many topics/workstreams but have no direct meeting edge. Surface as a proactive insight.

### Feature 4: Decision Thread Tracking
**One-line:** Automatically link every decision to the meetings, people, and documents that led to it, creating a traceable decision thread.
**Stolen from:** Palantir Gotham's entity-relationship graphs + Roam's block references.
**Implementation:** When a decision is recorded, backlink it to the meeting note where it was made, the people who were present, and any prior decisions it supersedes. Create a `Decision Thread` note in Obsidian that shows the full provenance chain.

### Feature 5: Relationship Graph Visualization
**One-line:** A queryable relationship map showing how your network clusters around accounts, topics, and workstreams.
**Stolen from:** Obsidian's graph view + Salesforce Einstein Relationship Insights.
**Implementation:** Export the entity graph to a format that Obsidian's graph view can render. Annotate edges with relationship type and strength. Use community detection to identify clusters.

### Feature 6: Commitment Watchdog
**One-line:** Track every commitment made by or to you, with automatic deadline alerts and escalation when commitments go stale.
**Stolen from:** Monica CRM's debt tracking + Salesforce's activity tracking.
**Implementation:** Already partially built in stakeholder-memory. Extend with: (1) automatic extraction of commitments from meeting transcripts, (2) linking commitments to Todoist tasks, (3) proactive "this commitment is 5 days overdue — draft a follow-up?"

### Feature 7: Topic Knowledge Graph
**One-line:** Auto-extract topics from every meeting and email, build a topic graph, and show how topics evolve and connect over time.
**Stolen from:** Microsoft GraphRAG's entity extraction + Smart Connections' semantic clustering.
**Implementation:** After each meeting note is written, LLM-extract 3-5 key topics. Upsert as Topic entities in the entity catalog. Link to meeting, people, and workstream. Over time, build a topic evolution timeline: "Azure Migration was first discussed on [date], involved [N] meetings with [people], and resulted in [decisions]."

### Feature 8: Stakeholder Simulation
**One-line:** "How would [Person X] react to this proposal?" — answered using accumulated context about their priorities, past decisions, and communication style.
**Stolen from:** My previous research on "Stakeholder Simulation" concept.
**Implementation:** Retrieve all context about a person: their decisions, commitments, meeting notes where they expressed opinions, their role and priorities. Inject as context for an LLM prompt that role-plays their perspective. This is memory-powered synthesis.

### Feature 9: Weekly Relationship Review
**One-line:** A structured weekly review section that shows: new contacts met, relationships strengthened, relationships weakening, commitments fulfilled, commitments overdue.
**Stolen from:** Dex's weekly relationship summary + Monica CRM's activity dashboard.
**Implementation:** Already built weekly-review module. Extend with relationship delta: compare this week's health scores to last week's. Highlight changes. Include in the Obsidian weekly review note.

### Feature 10: Sleep-Time Memory Consolidation
**One-line:** After each day, a background process reviews all interactions, extracts memories, updates the knowledge graph, and refines Max's understanding.
**Stolen from:** Letta/MemGPT's sleep-time compute + LangMem's background memory manager.
**Implementation:** Nightly job that: (1) reviews all meeting notes created today, (2) extracts new entities and relationships, (3) updates contact records with latest interaction data, (4) runs relationship health recalculation, (5) generates a "what I learned today" internal log. This is the single most important architectural piece — it's what makes the system get smarter over time.

---

## 7. What Max Already Has

Mapping existing capabilities to this vision:

### Strong Foundation (>70% there)
| Capability | Current State | Gap |
|---|---|---|
| **People notes in Obsidian** | `50 People/` with PARA structure | Need systematic frontmatter: role, account, priority, last-interaction |
| **Entity catalog in SQLite** | Full entity catalog with relationships | Need topic entities + better graph traversal queries |
| **Stakeholder memory** | Decisions + commitments tracking | Need automatic extraction from meetings, not just manual recording |
| **Meeting note generation** | `src/obsidian/meeting-notes.ts` | Need post-meeting entity extraction pipeline |
| **Person context enrichment** | R2.5 appending interaction history | Need relationship health scoring on top |
| **Weekly review** | `src/obsidian/weekly-review.ts` | Need relationship delta section |
| **Work context store** | accounts, contacts, workstreams tables | Need health_score computation, decay alerts |
| **QMD vault search** | Running as MCP server | Need to treat as Tier 3 memory retrieval layer |
| **Morning brief / push events** | Exists via Telegram | Ideal channel for relationship decay alerts |

### Needs Extension (40-70% there)
| Capability | Current State | What's Needed |
|---|---|---|
| **Relationship health scoring** | `last_interaction` field on contacts | Compute score from multiple signals (meetings, emails, reciprocity) |
| **Connection discovery** | Entity relationships exist | Co-citation algorithm + link prediction |
| **Decision thread tracking** | Decisions recorded with contact_id | Backlinks to meetings, documents, and prior decisions |
| **Topic extraction** | Not systematically done | LLM-extract topics from meeting notes, create Topic entities |

### Needs to Be Built (<40% there)
| Capability | Current State | What's Needed |
|---|---|---|
| **Sleep-time memory consolidation** | No background learning loop | Nightly job: extract → update → score → alert |
| **Relationship graph visualization** | No graph export | Generate Obsidian-compatible graph data or use Dataview |
| **Commitment watchdog** | Commitments exist but no proactive alerts | Deadline monitoring + auto-draft follow-ups |
| **Stakeholder simulation** | Not built | Context aggregation + LLM role-play prompt |
| **Influence network detection** | No centrality computation | Graph algorithms on the entity relationship graph |
| **Multi-signal enrichment** | Email + calendar, but not analyzed for relationship signals | Parse email volume, response time, reciprocity from Graph API data |

---

## 8. Build Recommendations

### Phase 1: Wire the Graph (Weeks 1-2)
**What:** Connect the existing SQLite entity graph to Obsidian's wikilink graph. Make them one queryable surface.

1. **Standardize People note frontmatter.** Every `50 People/` note should have: `account`, `role`, `priority`, `health_score`, `last_interaction`, `cadence` (expected contact frequency). Max's people.ts writer should enforce this on create/update.
2. **Add Topic entities to the entity catalog.** After every meeting note, extract 3-5 topics and upsert as entities with relationships to the meeting and attendees.
3. **Build a `graph-query` tool** that can answer: "Who is connected to [topic]?", "What decisions has [person] been involved in?", "What meetings discussed [workstream]?"

**Infrastructure:** No new infrastructure. SQLite + existing Obsidian writer.

### Phase 2: Relationship Intelligence (Weeks 3-4)
**What:** Compute relationship health scores and surface decay alerts.

1. **Implement health_score computation.** Pull meeting and email data from Graph API. Compute the weighted score formula from Section 3. Store on contact records.
2. **Implement relationship decay alerts.** Compare current health_score to threshold based on contact priority. Push alerts to Telegram when a contact is "going cold."
3. **Add relationship delta to weekly review.** Show: new contacts, strengthened relationships, weakening relationships, commitment status changes.

**Infrastructure:** Graph API email data (already planned in M1). Computation is pure SQLite/TS.

### Phase 3: Sleep-Time Learning (Weeks 5-6)
**What:** Build the background memory consolidation loop.

1. **Post-meeting entity extraction pipeline.** After meeting-notes.ts writes a note, trigger an LLM pass that extracts: people mentioned, topics discussed, decisions made, commitments given, action items. Upsert all to entity catalog.
2. **Nightly memory consolidation job.** Review all day's interactions. Update relationship scores. Detect new connections. Generate internal "what I learned today" log.
3. **Memory-enriched briefings.** Morning brief pulls from consolidated memory, not just raw calendar data.

**Infrastructure:** New scheduler job (nightly). LLM calls for extraction (already have the pattern in workflow runs).

### Phase 4: Knowledge Graph Features (Weeks 7-8)
**What:** Build the advanced graph features that create real "aha" moments.

1. **Connection Discovery.** Run co-citation analysis: find person-pairs that share topics but have never met. Surface as proactive insights.
2. **Decision Thread Tracking.** Link decisions to their full provenance chain. Create Obsidian notes showing decision history.
3. **Commitment Watchdog.** Monitor commitment deadlines. Auto-draft follow-up messages when commitments go stale.
4. **Stakeholder Simulation.** Aggregate all context about a person. Enable "how would they react?" queries.

**Infrastructure:** Graph algorithms (pure TS computation on SQLite data). No new external dependencies.

### What to Defer
- **Full GraphRAG pipeline**: Overkill for a personal knowledge graph. The entity catalog + QMD semantic search provides 80% of the value without the indexing cost.
- **Real-time graph visualization**: Obsidian's native graph view is good enough for now. Building a custom graph UI is a large effort with limited marginal value.
- **LinkedIn/social media signal ingestion**: High value but complex (API access, rate limits, ToS concerns). Can be added later as a signal source.
- **Sentiment analysis on communications**: Useful but not critical. Start with simpler signals (frequency, recency, reciprocity) and add sentiment later.

---

## Appendix: Product & Tool References

| Product | Type | Key Pattern Stolen |
|---|---|---|
| Clay | Enterprise GTM enrichment | Multi-signal enrichment, 150+ data provider aggregation |
| Dex | Personal CRM | Keep-in-touch reminders, LinkedIn sync, relationship-first design |
| Monica CRM | Open-source personal CRM | Life context per relationship, activity logging, open-source ethos |
| Folk | Lightweight CRM | Frictionless capture via browser extension, auto-enrichment |
| Letta/MemGPT | Agentic memory platform | Tiered memory (core/recall/archival), self-editing memory, sleep-time learning |
| LangMem | Memory framework | Semantic/episodic/procedural taxonomy, profiles vs. collections |
| Microsoft GraphRAG | Knowledge graph + RAG | LLM-built knowledge graphs, community detection, narrative retrieval |
| Smart Connections | Obsidian AI plugin | Local embeddings, semantic note connections, zero-setup |
| Copilot for Obsidian | Obsidian AI plugin | In-vault agent with vault search, long-term memory, agent mode |
| Graph Analysis | Obsidian plugin | Jaccard similarity, co-citations, link prediction, community detection |
| Dataview | Obsidian plugin | Vault-as-database queries, frontmatter-based structured data |
| Roam Research | Networked note-taking | Bidirectional linking, block references, graph-database-like querying |
| Notion AI | Team AI workspace | Custom agents, enterprise search, model-agnostic, connected app context |
| Recall.ai | Meeting recording infra | Meeting transcripts as memory ingestion events |
| Salesforce Einstein | Enterprise AI CRM | Predictive lead scoring, relationship insights, activity intelligence |
| Zettelkasten | Note-taking method | Atomic notes, emergent connections, index notes as navigation |

---

*This research is grounded in real products, real open-source projects, and real community practices. Every feature recommendation maps to something that exists in production somewhere — the innovation is combining them into a single agentic system that works inside a tool the user already lives in.*

---

# GitHub Landscape Research: Memory, CRM, Knowledge, and Agent Patterns

**Author:** Trinity (Product Strategist)
**Date:** 2026-07-24
**Status:** Research complete

---

## 1. User's Relevant Stars

The user (jnscnn) has ~200 starred repos. The following are directly relevant to Max's domain:

### Tier 1 — Directly Applicable

| Repo | Stars | Why It Matters |
|------|-------|---------------|
| **thedotmack/claude-mem** | ~40K | Persistent memory compression for Claude Code. Auto-captures tool usage, generates semantic summaries, injects context into future sessions. The exact pattern Max needs for cross-session memory. Has MCP search, web viewer UI, privacy controls. |
| **burkeholland/max** | 68 | **Literally a project called "Max"** — personal AI daemon on Copilot SDK, controlled via Telegram or terminal. Orchestrator pattern with worker sessions. Same architecture philosophy as our Max. Direct competitor/inspiration. |
| **kepano/obsidian-skills** | ~16K | Official Obsidian agent skills — teaches agents Markdown, Bases, JSON Canvas, CLI. The canonical way to make agents work with Obsidian. Max should consume these skills directly. |
| **agenticnotetaking/arscontexta** | 2.8K | Generates individualized knowledge systems from conversation. Three-space architecture (self/notes/ops). 6R processing pipeline (Record/Reduce/Reflect/Reweave/Verify/Rethink). Research-backed with 249 claims. Closest thing to what Max's knowledge layer should become. |
| **Doist/todoist-ai** | 398 | Official Todoist MCP SDK. Tools for AI agents to use Todoist on user's behalf. Max already uses Todoist — this is the official integration path. |
| **jimprosser/obsidian-web-mcp** | 84 | Remote MCP server for Obsidian vaults with OAuth 2.0, Cloudflare Tunnel, atomic writes. Enables accessing vault from anywhere — phone, web, any MCP client. Could enable Max to access vault remotely. |
| **RamXX/zettelvault** | 105 | Transforms messy Obsidian vault into PARA + Zettelkasten structure using DSPy/RLM. Automated vault restructuring. The "vault cleanup" feature Max could offer. |
| **readwiseio/obsidian-readwise** | 325 | Official Readwise-to-Obsidian sync. Model for how Max could sync external knowledge sources into the vault. |

### Tier 2 — Architecture & Pattern Inspiration

| Repo | Stars | Why It Matters |
|------|-------|---------------|
| **obra/superpowers** | ~108K | Agentic skills framework with subagent-driven-development. Brainstorm→plan→execute→review workflow. Shows how to compose agent skills into a complete methodology. |
| **openai/symphony** | ~14K | Turns project work into isolated, autonomous implementation runs. "Manage work instead of supervising agents." Relevant orchestration pattern. |
| **bytedance/deer-flow** | ~39K | SuperAgent harness with sandboxes, memories, tools, skills, subagents, message gateway. Full-stack agent architecture reference. |
| **paperclipai/paperclip** | ~32K | Orchestration for "zero-human companies." Extreme end of the autonomy spectrum — shows what full agentic delegation looks like. |
| **TinyAGI/tinyagi** | 3.2K | Agent teams orchestrator for "One Person Company." Directly relevant to the chief-of-staff-for-one pattern. |
| **greyhaven-ai/autocontext** | 655 | Recursive self-improving harness for agents. Context that improves itself over iterations. |
| **lfnovo/open-notebook** | ~21K | Open source NotebookLM alternative. Model for how Max could do knowledge synthesis from multiple sources. |
| **langfuse/langfuse** | ~24K | LLM observability platform. If Max needs to track its own performance, costs, and quality, this is the tooling. |
| **CopilotKit/CopilotKit** | ~30K | Frontend stack for agents with generative UI. AG-UI Protocol. Relevant if Max ever needs a web dashboard. |

### Tier 3 — Useful Utilities

| Repo | Stars | Why It Matters |
|------|-------|---------------|
| **agentsmd/agents.md** | ~19K | AGENTS.md — open format for guiding coding agents. Convention Max should follow. |
| **homeassistant-ai/ha-mcp** | 1.7K | Home Assistant MCP server. Pattern for MCP integration with home systems. |
| **eudoxia0/hashcards** | 1K | Plain-text spaced repetition. Could inform Max's relationship memory decay model. |
| **karpathy/autoresearch** | ~52K | AI agents running research autonomously. Pattern for Max's research capabilities. |
| **gnekt/My-Brain-Is-Full-Crew** | 492 | Second brain that includes nutrition and mental wellness tracking. Holistic personal management approach. |

---

## 2. GitHub Goldmine — Top 10 from Search

### The Must-Knows

| # | Repo | Stars | Category | What It Does |
|---|------|-------|----------|-------------|
| 1 | **mem0ai/mem0** | ~45K | Memory | The memory layer for AI. Multi-level memory (user/session/agent). +26% accuracy over OpenAI Memory, 91% faster, 90% fewer tokens. Vector store + graph approach. Python + JS SDKs. The gold standard for agent memory. |
| 2 | **khoj-ai/khoj** | ~34K | Second Brain | Self-hosted AI second brain. Chat with local/online LLMs, answers from web + docs, custom agents, scheduled automations, deep research. Obsidian/Emacs/WhatsApp access. The most complete "AI second brain" product. |
| 3 | **monicahq/monica** | ~24K | Personal CRM | The OG open-source personal CRM. Contacts, relationships, reminders, activities, diary, documents. "Not a social network, not smart — just organized." Laravel/PHP. Data model is the reference for relationship tracking. |
| 4 | **brianpetro/obsidian-smart-connections** | 4.7K | Obsidian AI | Semantic search across vault using local embeddings. Surfaces related notes while you work. Zero-setup, private, offline-first. The most popular AI plugin for Obsidian. |
| 5 | **harperreed/crm (Pagen)** | 19 | Personal CRM | Personal CRM with MCP server, TUI, web UI, Google sync. Follow-up tracking, relationship mapping, deal pipeline, GraphViz visualization. Built in Go. Small but feature-complete and MCP-native. The closest thing to what Max's CRM layer should look like. |
| 6 | **unigraph-dev/unigraph-dev** | 762 | Knowledge Graph | "Local-first universal knowledge graph, personal search engine, and workspace." Unified data model across apps. The ambitious vision of what a personal knowledge graph could be. |
| 7 | **coleam00/second-brain-skills** | 496 | Second Brain | Claude skills that turn Claude Code into a second brain. Direct pattern for how Max could package its own knowledge management as skills. |
| 8 | **Telegram-Mini-Apps/tma.js** | 1.2K | Telegram | TypeScript SDK for Telegram Mini Apps. Official packages, examples, docs. The foundation if Max ever builds a Telegram Mini App interface. |
| 9 | **telegram-mini-apps-dev/TelegramUI** | 776 | Telegram | React component library styled like native Telegram. For building Mini Apps that feel native. |
| 10 | **puncsky/touchbase.ai** | 16 | CRM | E2E-encrypted personal CRM focused on "meaningful relationships." Interesting privacy-first approach to relationship tracking. |

---

## 3. Architecture Patterns Discovered

### Memory Architectures

| Pattern | Used By | How It Works |
|---------|---------|-------------|
| **Vector Store + Semantic Search** | Mem0, Smart Connections, Khoj | Embed everything, retrieve by similarity. Fast, scalable, but loses structure. |
| **Compressed Session Summaries** | claude-mem | Capture tool observations, compress with AI, inject into future sessions. Layered progressive disclosure. |
| **Multi-Level Memory** | Mem0 | Separate user memory (persistent preferences), session memory (conversation context), and agent memory (learned behaviors). |
| **Knowledge Graph + Vector Hybrid** | Mem0 (graph mode), Unigraph | Graph for relationships and structure, vectors for semantic similarity. Best of both worlds. |
| **Markdown-First / Plain Text** | Ars Contexta, ZettelVault, Obsidian ecosystem | Everything is markdown files connected by wiki links. No database lock-in. Git-friendly. Human-readable. |
| **Three-Space Separation** | Ars Contexta | self/ (identity), notes/ (knowledge), ops/ (operations). Clean architectural boundary between what the agent is, what it knows, and what it's doing. |

### Orchestration Patterns

| Pattern | Used By | How It Works |
|---------|---------|-------------|
| **Orchestrator + Workers** | burkeholland/max, Symphony, TinyAGI | Central brain dispatches tasks to specialized worker agents. Workers are stateless and disposable. |
| **Subagent-Driven Development** | Superpowers | Fresh context window per task. Two-stage review (spec compliance, then quality). Prevents context degradation. |
| **Skills-Based Composition** | Obsidian Skills, Superpowers, Ars Contexta | Capabilities packaged as discoverable, composable skill files. Agent picks the right skill for the task. |
| **MCP-First Integration** | Doist/todoist-ai, harperreed/crm, obsidian-web-mcp | Every tool exposes an MCP interface. Agents discover and use tools through the protocol. |

### CRM / Relationship Data Models

| Pattern | Used By | How It Works |
|---------|---------|-------------|
| **Contact + Interaction Log** | Monica, Pagen | People are entities; every touchpoint logged with timestamp and notes. History builds naturally. |
| **Follow-Up Cadence** | Pagen | Each contact has a target cadence (e.g., every 14 days). System tracks overdue contacts. Visual indicators (red/yellow/green). |
| **Relationship Strength Decay** | Pagen, HashCards concept | Relationships weaken without interaction. Spaced-repetition-like model for when to reach out. |
| **Relationship Graph** | Monica, Pagen | Contacts linked to each other with typed edges (colleague, friend, reports-to). GraphViz visualization. |

---

## 4. Stealable Ideas

### From claude-mem — Steal the Memory Compression Pattern
- Auto-capture every tool observation during sessions
- Compress into semantic summaries with AI
- Progressive disclosure: inject only what's relevant to current context
- Web viewer UI for inspecting memory stream
- `<private>` tags to exclude sensitive content
- **Max application:** Build this for Max's own session history. Every squad run, every decision, every Obsidian interaction gets captured and compressed.

### From Ars Contexta — Steal the Three-Space Architecture
- self/ = agent identity, methodology, goals (Max's `.squad/identity/`)
- notes/ = knowledge graph (Max's Obsidian vault)
- ops/ = operational state, queues, sessions (Max's `.squad/sessions/`)
- **Max application:** Already partially doing this. Formalize the boundary. The vault is the knowledge layer; .squad is the operations layer; agent identity files are the self layer.

### From Pagen (harperreed/crm) — Steal the Follow-Up System
- Contact cadence tracking (days since last interaction)
- Overdue indicators (red/yellow/green)
- Daily digest of who needs attention
- GraphViz relationship visualization
- Google Sync for contacts/calendar/email
- **Max application:** This is exactly what Max's stakeholder memory needs. Add cadence tracking to the People notes in Obsidian. Generate daily "who haven't you talked to?" alerts.

### From Mem0 — Steal the Multi-Level Memory Model
- User memory: persistent preferences and context (across all sessions)
- Session memory: conversation-specific context (within one task)
- Agent memory: learned behaviors and patterns (what works)
- **Max application:** Max currently has session memory (via Copilot) and some agent memory (.squad files). Missing: persistent user memory layer that survives across all interactions. Consider Mem0's actual SDK as an integration.

### From Obsidian Skills — Steal the Canonical Vault Interaction Pattern
- Structured skill definitions for Markdown, Bases, JSON Canvas, CLI
- Teaches agents the "right way" to work with Obsidian
- **Max application:** Max should consume kepano/obsidian-skills directly rather than reinventing vault interaction patterns.

### From ZettelVault — Steal the Vault Restructuring Pipeline
- Read → Classify (PARA) → Decompose (atomic Zettelkasten) → Write → Resolve links
- DSPy for structured LLM interaction
- Maps of Content (MOC) generation
- **Max application:** Offer "vault cleanup" as a Max capability. Periodically restructure messy inbox notes into proper PARA locations with atomic notes and cross-links.

### From burkeholland/max — Steal the Daemon Architecture
- Persistent orchestrator session (always-on AI brain)
- Telegram + TUI dual interface
- Worker sessions spawned for specific tasks
- `/memory`, `/skills`, `/workers` commands
- **Max application:** This IS our architecture. Validate that we're on the right track. Borrow the `/memory` and `/workers` TUI commands concept.

---

## 5. Integration Opportunities

### Direct Integration Candidates

| Repo | Integration Type | Effort | Impact |
|------|-----------------|--------|--------|
| **Doist/todoist-ai** | Replace custom Todoist MCP with official SDK | Low | High — maintained by Doist, better API coverage |
| **kepano/obsidian-skills** | Consume as skills for vault operations | Low | High — canonical Obsidian patterns |
| **jimprosser/obsidian-web-mcp** | Enable remote vault access | Medium | Medium — allows Max to access vault from anywhere |
| **mem0ai/mem0** | Add as memory layer via npm SDK | Medium | Very High — production-grade memory with vector + graph |
| **thedotmack/claude-mem** | Study and adapt compression pattern | Study only | High — learn the session memory compression approach |

### Architecture Adoption Candidates

| Repo | What to Adopt | Effort | Impact |
|------|--------------|--------|--------|
| **Ars Contexta** | Three-space architecture, 6R pipeline | Medium | High — formalizes Max's knowledge management |
| **harperreed/crm (Pagen)** | Follow-up cadence model, relationship graph | Medium | Very High — fills the CRM gap |
| **RamXX/zettelvault** | Vault restructuring pipeline | High | Medium — nice-to-have vault maintenance |
| **burkeholland/max** | Daemon + worker architecture validation | Study only | Medium — confirms our approach |

### Future Exploration

| Repo | When to Explore | Why |
|------|----------------|-----|
| **Telegram-Mini-Apps/tma.js** | When building Telegram dashboard | Official SDK for Mini Apps |
| **CopilotKit/CopilotKit** | When building web dashboard | Generative UI framework |
| **langfuse/langfuse** | When Max needs observability | LLM cost/quality tracking |
| **obra/superpowers** | When refining agent methodology | Skills composition patterns |

---

## Key Takeaways

1. **Memory is solved (sort of).** Mem0 and claude-mem prove that persistent agent memory works at scale. Max should adopt one of these rather than building from scratch. Mem0's npm SDK is the pragmatic choice.

2. **The CRM gap is real and open.** Monica (24K stars) proves demand for personal relationship management. But no one has built a *good* AI-native personal CRM that lives in a note-taking system. Pagen (harperreed/crm) comes closest but is standalone. Max could be the first to do CRM-in-Obsidian well.

3. **burkeholland/max validates our architecture.** A Microsoft colleague built essentially the same thing — Copilot SDK daemon with Telegram control. This confirms the approach. Key difference: our Max has deeper knowledge management ambitions.

4. **Obsidian Skills are canon.** kepano's official skills repo should be consumed directly. Don't reinvent how agents interact with vaults.

5. **The "second brain" space is exploding.** Ars Contexta, Khoj, claude-mem, second-brain-skills — everyone wants AI-augmented knowledge management. Max's differentiator is that it's not just a brain, it's a *chief of staff* — it manages relationships, tracks decisions, and drives follow-ups, not just stores knowledge.

---

# Comprehensive AI Chief of Staff Research: GitHub Stars, Open-Source Landscape & Product UX

**Author:** Trinity (Product Strategist)
**Date:** 2026-07-24
**Scope:** Full landscape analysis — 241 user stars mined, 14 GitHub search categories, 20+ repo deep-dives, 6 product UX studies

---

## Part 1: The User's Stars Tell a Story

### What 241 Stars Reveal

Analyzed all 241 of jnscnn's GitHub stars (sorted by recency). The interest pattern is unmistakable — this is someone building an **AI-native personal operating system** with a strong bias toward terminal-first tools, Obsidian integration, and multi-agent orchestration.

### Category Breakdown

#### 🤖 AI Agents / Orchestration / Memory (dominant theme — 45+ repos)
| Repo | Stars | Why It Matters |
|------|-------|----------------|
| **openclaw/openclaw** | 332K | The 800-lb gorilla — personal AI assistant, multi-platform |
| **anomalyco/opencode** | 129K | Open source coding agent — Max lives in this ecosystem |
| **obra/superpowers** | 108K | Agentic skills framework — methodology, not just code |
| **anthropics/skills** | 101K | Public agent skills registry — canonical skill format |
| **affaan-m/everything-claude-code** | 102K | Performance optimization for agent harnesses |
| **bytedance/deer-flow** | 39K | SuperAgent harness: sandboxes, memories, tools, subagents, message gateway |
| **thedotmack/claude-mem** | 40K | Session memory compression with AI — captures everything Claude does |
| **gsd-build/get-shit-done** | 40K | Meta-prompting and spec-driven development system |
| **paperclipai/paperclip** | 32K | Zero-human company orchestration |
| **qwibitai/nanoclaw** | 25K | Lightweight agent in containers, WhatsApp/Telegram/Slack/Discord, memory, scheduled jobs |
| **badlogic/pi-mono** | 27K | Agent toolkit: coding CLI, unified LLM API, TUI + web UI, Slack bot |
| **tobi/qmd** | 16.7K | Mini CLI search engine for docs/notes — BM25 + vector + rerank, all local |
| **openai/symphony** | 14K | Autonomous implementation runs — project → isolated execution |
| **NousResearch/hermes-agent** | 11K | "The agent that grows with you" |
| **rowboatlabs/rowboat** | 9.3K | AI coworker that turns work into a knowledge graph |
| **accomplish-ai/accomplish** | 9.9K | Open-source AI coworker on desktop |
| **builderz-labs/mission-control** | 3.1K | Dashboard for AI agent orchestration — 32 panels, SQLite-powered |
| **agenticnotetaking/arscontexta** | 2.8K | Knowledge system from conversation — three-space architecture |
| **ComposioHQ/agent-orchestrator** | 5.1K | Parallel coding agent orchestration |

#### 📝 Knowledge Management / Obsidian / Second Brain (strong secondary theme — 20+ repos)
| Repo | Stars | Why It Matters |
|------|-------|----------------|
| **kepano/obsidian-skills** | 16.3K | Agent skills FOR Obsidian — canonical vault interaction |
| **YishenTu/claudian** | 4.9K | Claude Code embedded as AI collaborator in Obsidian |
| **heyitsnoah/claudesidian** | 2.0K | Claude inside Obsidian |
| **Roasbeef/obsidian-claude-code** | 193 | Claude as native Obsidian plugin |
| **readwiseio/obsidian-readwise** | 325 | Readwise → Obsidian pipeline |
| **readwiseio/readwise-skills** | 86 | Agent skills for Readwise data |
| **Epistates/turbovault** | 88 | Obsidian vault as MCP server via Rust |
| **jimprosser/obsidian-web-mcp** | 84 | Secure remote MCP for Obsidian |
| **RamXX/zettelvault** | 105 | Transform vault to PARA + Zettelkasten with DSPy |
| **lfnovo/open-notebook** | 21.3K | Open-source NotebookLM — more flexible |
| **ArctykDev/obsidian-project-planner** | 99 | Microsoft Planner-style plugin for Obsidian |

#### 🏠 Self-Hosting / Infrastructure
| Repo | Stars | Why It Matters |
|------|-------|----------------|
| **awesome-selfhosted** | 282K | Self-hosting as a lifestyle — Max should be self-hosted-friendly |
| **dani-garcia/vaultwarden** | 57K | Self-hosted Bitwarden — security-conscious user |
| **syncthing/syncthing** | 81K | Open-source file sync — local-first philosophy |
| **paperless-ngx/paperless-ngx** | 38K | Document management system — OCR + indexing |
| **n8n-io/self-hosted-ai-starter-kit** | 14.4K | Self-hosted AI workflow template |

#### 💬 Telegram / Chat Interfaces
| Repo | Stars | Why It Matters |
|------|-------|----------------|
| **burkeholland/max** | 68 | **THIS IS US** — Personal AI daemon via Copilot SDK, Telegram + terminal |
| **ChrisRomp/copilot-bridge** | 14 | Bridge Copilot CLI to messaging platforms |
| **Enriquefft/openclaw-kapso-whatsapp** | 164 | OpenClaw + WhatsApp via official Meta API |
| **qwibitai/nanoclaw** | 25K | Multi-channel messaging (Telegram, WhatsApp, Discord, Slack, Gmail) |

#### 📊 Dashboard / Intelligence / Monitoring
| Repo | Stars | Why It Matters |
|------|-------|----------------|
| **koala73/worldmonitor** | 43K | Real-time global intelligence dashboard — 435+ news feeds, 3D globe, AI synthesis |
| **calesthio/Crucix** | 6.4K | Personal intelligence agent — 27 OSINT sources, Jarvis-style dashboard, Telegram alerts |
| **builderz-labs/mission-control** | 3.1K | Agent fleet dashboard — tasks, costs, memory, security panels |
| **madrzak/vidclaw** | 153 | OpenClaw dashboard |

#### 💰 Finance / Trading / Accounting
| Repo | Stars | Why It Matters |
|------|-------|----------------|
| **TauricResearch/TradingAgents** | 39K | Multi-agent trading framework |
| **vas3k/TaxHacker** | 2.3K | Self-hosted AI accounting — receipt/invoice analysis |
| **financial-datasets/mcp-server** | 1.7K | Financial data MCP server |
| **nautechsystems/nautilus_trader** | 21K | Production-grade trading engine |

#### 🏗️ Developer Tools / Productivity
| Repo | Stars | Why It Matters |
|------|-------|----------------|
| **github/copilot-sdk** | 8.0K | Multi-platform SDK for Copilot Agent — **Max's foundation** |
| **github/spec-kit** | 81K | Spec-driven development toolkit |
| **langfuse/langfuse** | 23.6K | LLM observability and engineering |
| **firecrawl/firecrawl** | 97K | Web → LLM-ready markdown |
| **CopilotKit/CopilotKit** | 29.7K | Frontend stack for AI agents |
| **Doist/todoist-ai** | 398 | Official Todoist MCP tools for AI agents |
| **sbroenne/mcp-server-excel** | 91 | Excel automation via MCP |
| **hewliyang/office-agents** | 416 | Agent plugins for Microsoft Office |

### The Story the Stars Tell

**Five signals emerge from this collection:**

1. **Terminal-first, agent-native**: The user gravitates heavily toward CLI tools, agent harnesses (openclaw, opencode, superpowers, deer-flow), and skill-based architectures. Max should always be terminal-controllable.

2. **Obsidian as the knowledge layer**: Stars include 10+ Obsidian-related projects. The vault isn't just storage — it's the knowledge operating system. Every relevant Obsidian plugin has been evaluated.

3. **Self-hosted and local-first**: Stars skew heavily toward self-hosted solutions (vaultwarden, syncthing, paperless-ngx, n8n). Max must never require a cloud backend. Local data sovereignty is a core value.

4. **Intelligence dashboards fascinate**: WorldMonitor (43K★) and Crucix (6.4K★) are both starred — real-time data fusion from multiple sources into one interface. Max's future dashboard should aspire to this "intelligence terminal" aesthetic.

5. **Multi-channel communication is expected**: Telegram, WhatsApp, Slack, Discord integrations appear across many starred repos. Max via Telegram is table stakes — the question is how rich the experience can get.

---

## Part 2: The 10 Best GitHub Projects That Relate to Max

### 1. **burkeholland/max** — 68★
[github.com/burkeholland/max](https://github.com/burkeholland/max)
- **What it is:** Personal AI daemon built on the GitHub Copilot SDK — control via Telegram or terminal
- **Architecture:** Persistent orchestrator Copilot session → spawns worker sessions for coding tasks. Daemon + TUI architecture.
- **Why it matters:** **This IS Max's architecture.** Same Copilot SDK, same Telegram integration, same daemon model. The user starred their own spiritual twin.
- **Steal:** The orchestrator/worker session pattern, the `/model`, `/memory`, `/workers`, `/skills` TUI commands, the self-edit flag.

### 2. **mem0ai/mem0** — 50.8K★
[github.com/mem0ai/mem0](https://github.com/mem0ai/mem0)
- **What it is:** Universal memory layer for AI agents. +26% accuracy over OpenAI Memory, 91% faster, 90% fewer tokens.
- **Architecture:** Multi-level memory (User, Session, Agent state). Vector store + LLM extraction. npm SDK available.
- **Why it matters:** The production-grade answer to "how should Max remember things." User/Session/Agent tiers map perfectly to Max's needs.
- **Steal:** The `memory.search()` → `memory.add()` conversation loop. The three-tier memory model. The memory search relevance scoring.

### 3. **mimurchison/claude-chief-of-staff** — 353★
[github.com/mimurchison/claude-chief-of-staff](https://github.com/mimurchison/claude-chief-of-staff)
- **What it is:** AI Chief of Staff for CEOs — built by Ada's CEO. Connects to email, Slack, calendar, WhatsApp. Runs on Claude Code.
- **Architecture:** CLAUDE.md as the brain. YAML configs for goals, tasks, schedules. MCP servers for Gmail, Calendar, Slack. Slash commands (`/gm`, `/triage`, `/enrich`).
- **Why it matters:** The most direct competitor to Max's vision. Four pillars (Communicate, Learn, Deepen Relationships, Achieve Goals) map perfectly to what Max aspires to be.
- **Steal:** The `goals.yaml` as source of truth for all prioritization. The tiered triage system (Tier 1 = respond NOW, Tier 2 = handle today, Tier 3 = FYI). Contact enrichment running every 15 minutes. The `/gm` morning briefing command.

### 4. **kbanc85/claudia** — 188★
[github.com/kbanc85/claudia](https://github.com/kbanc85/claudia)
- **What it is:** Terminal-based AI chief of staff. Tracks relationships, catches commitments, learns judgment over time.
- **Architecture:** Embedding-based memory with access-frequency reinforcement. Obsidian vault with PARA structure. Two-tier agent team (fast workers + research scout). Overnight consolidation jobs.
- **Why it matters:** The closest thing to Max's exact feature set — commitments, relationships, judgment learning, Obsidian sync, morning briefs. Uses PARA in Obsidian just like Max.
- **Steal:** `/meditate` session reflections for extracting patterns. Overnight memory consolidation (fade old memories, merge duplicates, surface patterns). Relationship health scoring with staleness alerts. Judgment learning ("revenue work beats internal cleanup" — remembered and applied forever).

### 5. **qwibitai/nanoclaw** — 25K★
[github.com/qwibitai/nanoclaw](https://github.com/qwibitai/nanoclaw)
- **What it is:** Lightweight OpenClaw alternative that runs agents in isolated containers. Multi-channel (WhatsApp, Telegram, Discord, Slack, Gmail).
- **Architecture:** Single Node.js process. SQLite → Polling loop → Container (Claude Agent SDK) → Response. Per-group message queues. IPC via filesystem.
- **Philosophy:** "Skills over features" — instead of bloating the codebase, contributors submit skills that transform your fork. "Small enough to understand."
- **Why it matters:** The "skills over features" philosophy is exactly right for Max. Also validates the multi-channel messaging approach.
- **Steal:** The skills-as-code-transforms pattern (instead of feature flags or plugins). Per-group isolated context with its own CLAUDE.md memory. The @trigger word pattern for natural-language control.

### 6. **NeoVertex1/nuggets** — 317★
[github.com/NeoVertex1/nuggets](https://github.com/NeoVertex1/nuggets)
- **What it is:** AI assistant with Holographic Reduced Representations (HRR) for memory. Multi-channel gateway (Telegram, WhatsApp).
- **Architecture:** HRR math for sub-millisecond memory recall — facts stored as superposed complex-valued vectors. Auto-promotion: facts recalled 3+ times become permanent context in MEMORY.md. Proactive heartbeat system.
- **Why it matters:** The memory architecture is fascinating — no vector DB needed, pure math. The auto-promotion pattern (recall frequency → permanent memory) is brilliant.
- **Steal:** The recall-frequency-based memory promotion to permanent context. The heartbeat system (check in every 30 min, only message if there's something useful to say). Quiet hours enforcement (no messages 10PM-8AM).

### 7. **rowboatlabs/rowboat** — 9.3K★
[github.com/rowboatlabs/rowboat](https://github.com/rowboatlabs/rowboat)
- **What it is:** Open-source AI coworker that turns work into a knowledge graph. Connects to email and meeting notes.
- **Architecture:** Local-first knowledge graph stored as Obsidian-compatible Markdown with backlinks. Background agents for recurring work. MCP integration. Desktop app (Mac/Windows/Linux).
- **Why it matters:** The knowledge graph approach is exactly what Max needs — context that accumulates, not retrieval that starts cold. "Memory that compounds" is a better framing than "memory that stores."
- **Steal:** The "memory that compounds, not retrieval that starts cold" philosophy. Knowledge graph as editable Markdown. Background agents for automated recurring tasks. Voice memo → knowledge graph capture.

### 8. **calesthio/Crucix** — 6.4K★
[github.com/calesthio/Crucix](https://github.com/calesthio/Crucix)
- **What it is:** Personal intelligence terminal — 27 OSINT sources, Jarvis-style dashboard, Telegram/Discord alerts.
- **Architecture:** Single Express server. 27 data feeds polled every 15 minutes in parallel. SSE for real-time updates. 3D WebGL globe. LLM integration for two-way intelligence assistant. Multi-tier alert system.
- **Why it matters:** The dashboard aesthetic Max should aspire to. The multi-source data fusion with AI-synthesized briefings is the right model for a personal intelligence dashboard.
- **Steal:** The multi-tier alert system (push meaningful changes, not everything). The `/brief` and `/sweep` Telegram commands. The "analyst that watches while you sleep" concept.

### 9. **koala73/worldmonitor** — 43K★
[github.com/koala73/worldmonitor](https://github.com/koala73/worldmonitor)
- **What it is:** Real-time global intelligence dashboard — 435+ curated news feeds, AI-synthesized briefs, 3D globe + flat map, country risk scoring.
- **Architecture:** TypeScript/Vite frontend. 45 data layers. Cross-stream correlation engine. Country Intelligence Index across 12 signal categories. 21 languages. Tauri desktop app.
- **Why it matters:** The ultimate expression of "intelligence dashboard." Shows what's possible when you fuse many data streams into one interface with AI synthesis.
- **Steal:** Cross-stream correlation (military + economic + disaster = escalation signal). Composite risk/health scoring. The 5-variant-from-one-codebase approach for different use cases.

### 10. **davekilleen/Dex** — 246★
[github.com/davekilleen/Dex](https://github.com/davekilleen/Dex)
- **What it is:** "Your AI Chief of Staff" — personal operating system powered by Claude. Strategic work management, meeting intelligence, relationship tracking.
- **Architecture:** CLAUDE.md + MCP servers (Work MCP for task sync). `/daily-plan`, `/meeting-prep`, `/career-snapshot` commands. Python MCP server for cross-file task synchronization. Self-learning hooks.
- **Why it matters:** The "no coding required" positioning and role-adaptive configuration are smart. The MCP-based task sync (check off a task in a meeting note → updates everywhere) is a killer feature.
- **Steal:** The role-based configuration (you describe your role, it adapts). The cross-file task sync via MCP. The career tracking as a built-in feature. Self-learning hooks that improve over time.

### Honorable Mentions
| Repo | Stars | Key Insight |
|------|-------|-------------|
| **agenticnotetaking/arscontexta** | 2.8K | Three-space architecture (self/notes/ops) and research-backed knowledge system generation |
| **Thinklanceai/agentkeeper** | 115 | Cognitive persistence across provider switches — memory survives crashes |
| **supermemoryai/openclaw-supermemory** | 657 | Long-term memory and recall for agents |
| **gnekt/My-Brain-Is-Full-Crew** | 492 | "Second brain" that includes body + mental health tracking alongside knowledge |
| **Dicklesworthstone/mcp_agent_mail** | 1.8K | Async coordination between AI agents via identities, inboxes, and threads |
| **liliMozi/openhanako** | 509 | Personal AI agent with personality, multi-agent collaboration, scheduled tasks, Electron desktop app |
| **builderz-labs/mission-control** | 3.1K | 32-panel agent dashboard — the visual reference for what Max's dashboard could become |

---

## Part 3: Patterns the Best Projects Share

### Architecture Patterns

1. **Single daemon process + worker spawning**: Max (burkeholland), NanoClaw, Nuggets all use one persistent process that spawns isolated workers. This is the correct architecture.

2. **SQLite as the universal data store**: Rowboat, NanoClaw, Mission Control, AgentKeeper, QMD all use SQLite. No Postgres, no Redis, no external deps. Max already uses SQLite — this is validated.

3. **Markdown as the knowledge interface**: Rowboat stores knowledge as Obsidian-compatible Markdown. Claudia syncs to Obsidian with PARA. Ars Contexta generates entire knowledge systems as plain Markdown. The insight: **Markdown IS the API for human-AI knowledge systems.**

4. **MCP as the integration layer**: Every serious project uses MCP servers for external integrations (Gmail, Calendar, Slack, Todoist). MCP is now the standard — not custom API clients.

5. **Skills as the extension model**: NanoClaw's "skills over features" philosophy, OpenClaw's skills registry (41K+ curated skills), Anthropic's official skills repo (101K★). The pattern: modular capability units that can be added/removed without touching core code.

### Memory Patterns

1. **Multi-level memory** (Mem0): User-level (who you are), Session-level (what we're discussing), Agent-level (what the agent has learned). All three are needed.

2. **Recall-frequency promotion** (Nuggets): Facts recalled 3+ times become permanent context. Brilliant — the system learns what matters by observing what gets used.

3. **Sleep-time consolidation** (Claudia): Overnight background jobs fade old memories, merge near-duplicates, and surface patterns. The system gets smarter while you sleep.

4. **Cognitive persistence across providers** (AgentKeeper): Memory survives model switches, crashes, restarts. Critical for reliability.

### UX Patterns

1. **Slash commands as primary interaction** (`/gm`, `/triage`, `/enrich`, `/daily-plan`, `/meditate`). Every COS project uses this pattern.

2. **Proactive outreach with quiet hours**: Nuggets' heartbeat (check every 30 min, only message if useful), Crucix's multi-tier alerts, Claudia's staleness alerts. Proactive but not annoying.

3. **Morning briefing as the anchor ritual**: Every COS project has a morning briefing command. This is the single most important interaction.

4. **Tiered triage**: Mimurchison's 3-tier system (Respond NOW / Handle today / FYI) appears across multiple projects. Structured triage beats raw notification dumps.

---

## Part 4: What's Missing from the Market

After reviewing 50+ projects, here's what would make Max **genuinely unique**:

### 1. Microsoft 365 Integration as First-Class
Every COS project targets Google Workspace (Gmail, Google Calendar). **Not a single one targets Microsoft 365 natively** (Outlook, Teams, SharePoint, OneDrive, Planner). Max is already built for Microsoft — this is a massive differentiator.

### 2. Obsidian-Native Knowledge Graph with PARA
Claudia uses PARA in Obsidian but treats it as storage. Ars Contexta generates knowledge systems. **Nobody combines PARA-structured Obsidian + entity graph + relationship intelligence + sleep-time consolidation** in one system. Max already has the vault structure — it needs the intelligence layer on top.

### 3. Copilot SDK as the Agent Runtime
burkeholland/max uses Copilot SDK but is a demo. **Nobody has built a production-grade chief of staff on the Copilot SDK + Copilot CLI ecosystem.** Max would be the first.

### 4. GitHub Copilot CLI as the Control Plane
Every COS project runs as a standalone daemon. Max lives **inside** the Copilot CLI — it IS the customization layer for the tool the user already runs all day. No separate app to install, no new process to manage.

### 5. Todoist as the Task Execution Layer
Doist/todoist-ai exists but nobody has built the bidirectional sync between AI chief of staff → Todoist → Obsidian. Max already has Todoist integration — completing this triangle (vault ↔ Todoist ↔ Max) would be unique.

### 6. Decision Intelligence, Not Just Task Management
No project does decision tracking (what was decided, why, what alternatives were considered, who needs to know). Max's decision journal concept is genuinely novel.

---

## Part 5: 10 Concrete Feature Ideas Stolen from GitHub

| # | Feature | Stolen From | Implementation Idea |
|---|---------|-------------|---------------------|
| 1 | **Memory promotion by recall frequency** | nuggets (317★) | Track how often each entity/fact is referenced. After 3+ references across sessions, promote to permanent context in CLAUDE.md or entity catalog. |
| 2 | **Sleep-time consolidation** | claudia (188★) | Nightly scheduled job: fade old memories, merge near-duplicates, update relationship health scores, generate "what changed" summary for morning brief. |
| 3 | **Tiered inbox triage** | claude-chief-of-staff (353★) | Classify incoming items as Tier 1 (respond NOW), Tier 2 (handle today), Tier 3 (FYI/archive). Apply across email, Slack, Teams, Telegram. |
| 4 | **Goals.yaml as prioritization source of truth** | claude-chief-of-staff (353★) | Max reads goals.yaml before every triage/scheduling/task decision. Pushes back when calendar doesn't match stated priorities. |
| 5 | **Cross-file task sync via MCP** | Dex (246★) | Check off a task in a meeting note → auto-updates person page, project file, and Todoist task. One write, propagated everywhere. |
| 6 | **Heartbeat with quiet hours** | nuggets (317★) | Max checks in proactively every 30 min during waking hours. Only messages if there's something actionable. Configurable quiet hours (10PM-8AM). |
| 7 | **Multi-source intelligence briefing** | Crucix (6.4K★) | `/brief` command that pulls data from calendar, email, Todoist, Obsidian vault, and external signals into one synthesized intelligence report. |
| 8 | **Knowledge graph as editable Markdown** | rowboat (9.3K★) | Entity catalog stored as plain Markdown with wiki-links. User can edit, inspect, and version-control their knowledge graph. AI writes it, human owns it. |
| 9 | **Session reflections** | claudia (188★) | At end of each work session, extract: what was learned, what preferences were revealed, what patterns emerged. Store as structured learnings that improve future sessions. |
| 10 | **Agent orchestrator/worker pattern** | burkeholland/max (68★) | Persistent orchestrator session handles routing + memory. Spawns specialized worker sessions for domain-specific tasks (coding, research, scheduling). Workers are disposable; orchestrator is permanent. |

---

## Part 6: Telegram Innovation from Real Projects

### What the Best Telegram Projects Are Doing

1. **NanoClaw** (25K★): Full multi-channel messaging with Telegram as primary. Per-group isolated context. Trigger word (`@Andy`) for natural interaction. Scheduled tasks via natural language ("every weekday morning at 9am").

2. **Nuggets** (317★): Telegram + WhatsApp gateway with process pool. One subprocess per user. Heartbeat system. Cron scheduler for recurring messages. Quiet hours.

3. **Crucix** (6.4K★): Telegram as intelligence push channel. Multi-tier alerts. `/brief` and `/sweep` commands from phone. "Analyst that watches while you sleep" — notifications when something meaningful changes.

4. **burkeholland/max** (68★): Telegram as remote control for the daemon. Simple text → orchestrator → worker pipeline. Auth by Telegram user ID.

### Telegram Mini Apps Capabilities (from API docs)
- **Full-screen mode** (portrait + landscape) — can host full web apps
- **Home screen shortcuts** — Mini App accessible from phone home screen
- **Device Storage** — persistent local storage on user's device
- **Secure Storage** — encrypted local storage for sensitive data
- **Geolocation access** — location-based services
- **Device motion tracking** — accelerometer/gyroscope
- **Media sharing** — share content to any Telegram chat
- **File downloads** — native download prompts
- **Payments** — Google Pay and Apple Pay built in
- **Seamless authorization** — no login needed

### What Max Should Build for Telegram
1. **Phase 1 (now):** Text commands (`/gm`, `/triage`, `/status`) via bot
2. **Phase 2:** Rich inline keyboards for approving/rejecting triage items
3. **Phase 3:** Telegram Mini App as a full dashboard — calendar view, relationship graph, task board. Uses home screen shortcut for instant access. Device Storage for offline access to briefings.

---

## Part 7: Dashboard Patterns from Products

### Linear — Density with Restraint
- **Key insight:** AI agents appear as first-class participants in the workflow (not a sidebar chatbot). Agents create issues, push PRs, respond to requests.
- **Steal for Max:** Agent activity should appear in the timeline alongside human actions. No "AI zone" — everything is unified.
- **UX pattern:** Dense information display that still feels spacious. Careful use of whitespace. Keyboard-first navigation.

### Superhuman — Speed Obsession + Proactive AI
- **Key insight:** "Go" — an AI assistant that knows what you know and offers help without asking. Proactive, not reactive.
- **Steal for Max:** The proactive assist pattern — "Looks like you're chatting with Antonio and Laura and need to book a meeting. Want me to find a time?" Max should detect intent from context, not wait for explicit commands.
- **UX pattern:** Inbox triage by importance buckets (Important / Calendar / Docs / Other). Split second keyboard shortcuts for every action.

### Raycast — Command Palette as OS
- **Key insight:** "It's not about saving time. It's about feeling like you're never wasting it." The launcher IS the interface.
- **Steal for Max:** The command palette should be Max's primary interaction mode in the terminal. Type what you want, get instant results. Extensions ecosystem for tools.
- **UX pattern:** Fast → Ergonomic → Native → Reliable. Millisecond response times. Keyboard-first always.

### Clay CRM — Data Enrichment at Scale
- **Key insight:** Multi-provider data enrichment. 100+ data sources to build complete profiles. "AI GTM hackathon" culture.
- **Steal for Max:** Automatic relationship enrichment from multiple sources (LinkedIn, email, calendar, meeting notes, vault). Don't wait for manual entry — build profiles automatically.
- **UX pattern:** Waterfall enrichment (try source A, if missing try source B, etc.) for maximum data coverage.

### Palantir — Operational Intelligence Fusion
- **Key insight:** Not a dashboard — an "operational intelligence" platform. Data integration + decisions + operations in one system.
- **Steal for Max:** Max should frame itself as "operational intelligence for your work life," not "an AI assistant." The output isn't chat responses — it's better decisions.
- **UX pattern:** Cross-stream correlation. Multiple data types (temporal, relational, geospatial) fused into unified analytical views.

### Telegram Mini Apps — Mobile-First Intelligence
- **Key insight:** Full web apps can run inside Telegram with native performance. Home screen shortcuts, device storage, secure storage, payments, geolocation all available.
- **Steal for Max:** A Telegram Mini App can serve as Max's mobile dashboard — no separate app needed. Use device storage for offline briefing access.

---

## Part 8: Architecture Insights

### What Tech Stacks the Best Projects Use

| Project | Language | Runtime | Data Store | Agent Framework | Key Dep |
|---------|----------|---------|------------|-----------------|---------|
| burkeholland/max | TypeScript | Node.js | In-memory | Copilot SDK | Telegram bot |
| claude-chief-of-staff | Markdown/YAML | Claude Code CLI | YAML files | Claude Code | MCP servers |
| claudia | TypeScript | Node.js | SQLite + embeddings | Claude Code | grammY (Telegram) |
| nanoclaw | TypeScript | Node.js | SQLite | Claude Agent SDK | Docker containers |
| nuggets | TypeScript | Node.js | JSON files (HRR vectors) | Pi agent | grammY + Baileys |
| rowboat | TypeScript | Electron | Markdown files | Multi-provider | Obsidian-compatible |
| Crucix | JavaScript (ESM) | Node.js (Express) | JSON files | OpenAI/Anthropic | Globe.gl, SSE |
| worldmonitor | TypeScript | Vite + Tauri | In-memory + API | Ollama (local) | deck.gl, globe.gl |
| mission-control | TypeScript | Next.js 16 | SQLite | Multi-framework | WebSocket + SSE |
| mem0 | Python + JS | Multi | Vector store | Provider-agnostic | OpenAI embeddings |

### Dominant Stack Pattern
- **TypeScript** is overwhelmingly dominant (8/10 projects)
- **Node.js** is the runtime of choice
- **SQLite** is the preferred data store (simple, embedded, no ops)
- **MCP** is the integration standard
- **Telegram (grammY)** is the most common chat framework
- **Markdown** is the knowledge format

### Max's Architecture Validation
Max's tech stack (TypeScript, Node.js, SQLite, Copilot SDK, Telegram) is **exactly aligned with what the market is using**. The architecture is validated. The differentiation is in:
1. Microsoft 365 integration (unique)
2. Obsidian PARA vault as knowledge layer (partially shared with Claudia)
3. Copilot CLI as the runtime environment (unique)
4. Decision intelligence (unique)

---

## Part 9: Competitive Positioning Matrix

| Capability | Max | claude-chief-of-staff | claudia | nanoclaw | rowboat |
|-----------|-----|----------------------|---------|----------|---------|
| Microsoft 365 | ✅ | ❌ (Google) | ❌ | ❌ | ❌ (Google) |
| Obsidian PARA vault | ✅ | ❌ | ✅ | ❌ | ✅ (compatible) |
| Telegram interface | ✅ | ❌ | ❌ | ✅ | ❌ |
| Todoist integration | ✅ | ❌ | ❌ | ❌ | ❌ |
| Decision tracking | ✅ | ❌ | ❌ | ❌ | ❌ |
| Relationship CRM | 🔨 | ✅ | ✅ | ❌ | ✅ |
| Morning briefing | ✅ | ✅ | ✅ | ❌ | ❌ |
| Sleep-time consolidation | 🔨 | ❌ | ✅ | ❌ | ✅ |
| Multi-channel | Telegram + CLI | Email/Slack/WhatsApp | Terminal | 5 channels | Desktop app |
| Knowledge graph | 🔨 | ❌ | Obsidian graph | ❌ | ✅ (Markdown) |
| Self-hosted | ✅ | ✅ | ✅ | ✅ | ✅ |
| Agent framework | Copilot SDK | Claude Code | Claude Code | Claude Agent SDK | Multi-provider |

**Legend:** ✅ = Has it | 🔨 = Building it | ❌ = Missing

### Max's Unique Position
Max occupies a unique niche: **the only AI chief of staff built for the Microsoft + Obsidian + Copilot CLI ecosystem**. Every competitor targets Google Workspace. Max targets the enterprise Microsoft user who keeps their knowledge in Obsidian and their tasks in Todoist — a very specific, very underserved persona.

---

## Part 10: Recommendations for Max

### Immediate Priorities (Steal Now)
1. **Morning briefing command** — every competitor has this. Max needs `/gm` ASAP.
2. **Goals.yaml** — make stated priorities the filter for all decisions.
3. **Tiered triage** — classify incoming items into urgency tiers.
4. **Heartbeat with quiet hours** — proactive but not annoying.

### Medium-Term (Next 2-4 Weeks)
5. **Sleep-time consolidation** — nightly memory processing, relationship scoring, pattern surfacing.
6. **Recall-frequency memory promotion** — facts that keep getting used become permanent context.
7. **Cross-file task sync** — one task update propagates to vault, Todoist, and entity pages.
8. **Session reflections** — extract learnings and preferences at end of each session.

### Long-Term (Dashboard Phase)
9. **Telegram Mini App** — full dashboard inside Telegram using Mini Apps API.
10. **Intelligence briefing** — multi-source synthesis (calendar + email + vault + Todoist + external signals).
11. **Decision tracking** — record what was decided, why, alternatives considered.
12. **Knowledge graph visualization** — entity relationships rendered as interactive graph.

---

*This research was conducted by analyzing 241 user GitHub stars, performing 14 GitHub search queries across the AI agent landscape, deep-diving 20+ repositories via README analysis, and studying 6 product UX patterns. All star counts are as of 2026-07-24.*

---

# The Max Roadmap: What Comes Next

**Author:** Trinity (Product Strategist)
**Date:** 2026-07-24
**Status:** Active — the definitive "what Max becomes" document
**Grounded in:** 4 research documents, 241 GitHub stars, 50+ repo analyses, 20+ product studies, everything shipped to date

---

## The Vision

When Max is done, using it should feel like having a chief of staff who has been with you for five years. You walk into a meeting and the prep is already there — not because you asked, but because Max saw the calendar, pulled the attendee history, flagged the overdue commitment from three weeks ago, and drafted a graceful way to re-raise it. You glance at your phone and one Telegram message replaces twenty minutes of scanning email, calendar, and tasks. You never forget a follow-up because Max already drafted it. You never lose track of a relationship because Max noticed the silence before you did. The system gets smarter every night while you sleep — consolidating what it learned, strengthening connections in the knowledge graph, surfacing patterns you would have missed. It is not a chatbot you prompt. It is not a dashboard you check. It is an ambient layer of operational intelligence that makes you measurably better at your job without ever getting in the way.

---

## Max's Competitive Moat

Five things no competitor combines. Each is validated by the research.

### 1. Microsoft 365 Native
Every AI chief of staff on GitHub targets Google Workspace (claude-chief-of-staff, claudia, rowboat, Dex). **Not a single one targets Microsoft 365.** Max has Graph API for Outlook calendar and mail, SharePoint/OneDrive access, and Teams-aware meeting prep. This is a massive gap in the market that Max already fills.

### 2. Obsidian + PARA + Entity Graph
Claudia uses PARA in Obsidian but treats it as storage. Ars Contexta generates knowledge systems but is standalone. **Nobody combines PARA-structured Obsidian vault + SQLite entity catalog + wikilink graph + relationship intelligence + sleep-time consolidation** in one system. Max's vault is not a backup destination — it is the shared brain that both human and agent write to, query, and maintain.

### 3. Copilot SDK + Copilot CLI
burkeholland/max uses the Copilot SDK but is a demo project. **Max is the only production-grade chief of staff built on the Copilot SDK and deployed as a Copilot CLI customization layer.** No separate app to install. No new process to manage. It lives inside the tool the user already runs all day. The squad agent system (6 specialists, decision tracking, coordinated execution) extends this further than anything in the landscape.

### 4. Decision Intelligence
No open-source COS project tracks decisions — what was decided, why, what alternatives were considered, who was involved, what happened after. Max's stakeholder_decisions table, commitment tracking, and proposal audit trail already form the foundation. Extending this to decision replay, provenance chains, and stakeholder simulation would be genuinely novel.

### 5. Three-System Triangle (Todoist ↔ Obsidian ↔ Max)
Doist/todoist-ai provides the official MCP SDK but nobody has built the bidirectional sync between AI chief of staff → Todoist → Obsidian vault. Max already has both integrations. Completing this closed loop — where a task created from a meeting note links back to the person, the decision, and the workstream — is unique in the landscape.

---

## Milestone 1: The Remembering Machine

**Theme:** Give Max memory that compounds instead of retrieval that starts cold.
**Duration:** 2 weeks
**Why first:** Every subsequent milestone depends on Max being able to remember, recall, and promote knowledge across sessions. Without tiered memory, every interaction starts from scratch. Mem0 (51K★), Letta/MemGPT, LangMem, and claude-mem all prove that memory architecture is the foundation, not a feature.

### 1.1 — Tiered Memory Architecture

**What to build:** Three-tier memory system. **Tier 1 (Core Context):** ~2,000-token structured block injected into every system prompt — user profile, current priorities, active workstreams, critical contacts, today's calendar. Self-updating via daily refresh. **Tier 2 (Working Memory):** Session-scoped conversation context with compaction when exceeding limits. **Tier 3 (Long-Term):** Full interaction history in SQLite entity catalog + Obsidian vault via QMD semantic search. Unbounded, searchable, persistent.

**Stolen from:** Letta/MemGPT's core/recall/archival tiers + Mem0's user/session/agent model + LangMem's profiles-vs-collections distinction.

**What exists already:** SQLite entity catalog (Tier 3 storage), QMD vault search (Tier 3 retrieval), work context store with accounts/contacts/workstreams (Tier 1 data sources), morning brief workflow (already assembles daily context). The gap: no persistent Tier 1 block that survives across sessions, no compaction for Tier 2.

**Acceptance criteria:** Core context block is generated daily and injected into every orchestrator prompt. Working memory compacts gracefully when context window fills. Long-term memory is searchable via a unified `memory.search()` tool that queries both SQLite and QMD. A test session demonstrates recall of a fact from 3 sessions ago.

### 1.2 — Recall-Frequency Memory Promotion

**What to build:** Track how often each entity/fact is referenced across sessions. After 3+ references, automatically promote to permanent context in the Tier 1 core block. Implement access-frequency scoring on entity catalog entries.

**Stolen from:** Nuggets (317★) — HRR-based memory with auto-promotion of facts recalled 3+ times to permanent MEMORY.md context.

**What exists already:** Entity catalog with relationship tracking. The gap: no access-frequency counter, no promotion pipeline.

**Acceptance criteria:** Entity catalog entries have a `recall_count` field that increments on every retrieval. Entities exceeding the promotion threshold appear in the next Tier 1 core context refresh. A weekly log shows what got promoted and why.

### 1.3 — Session Reflections

**What to build:** At the end of each significant interaction (morning brief, meeting prep, weekly review, squad session), extract: what was learned, what preferences were revealed, what patterns emerged. Store as structured episodic memories in the entity catalog.

**Stolen from:** Claudia (188★) — `/meditate` command for session reflection + judgment learning ("revenue work beats internal cleanup" — remembered forever).

**What exists already:** Squad session history files (.squad/agents/*/history.md). The gap: no structured extraction of learnings from regular orchestrator sessions, no preference learning loop.

**Acceptance criteria:** After every morning brief and weekly review workflow, a reflection step extracts 1-3 structured learnings and upserts them to the entity catalog. Learnings surface in relevant future contexts via Tier 3 search.

### 1.4 — Goals as Priority Source of Truth

**What to build:** A `goals.yaml` (or equivalent frontmatter in an Obsidian note) that states the user's current strategic priorities. Max reads this before every triage, scheduling, and task-prioritization decision. When calendar or tasks drift from stated priorities, Max flags the misalignment.

**Stolen from:** claude-chief-of-staff (353★) — `goals.yaml` as the filter for all decisions. Pushes back when calendar doesn't match stated priorities.

**What exists already:** Workstream health tracking, morning brief priorities. The gap: no explicit, user-editable priority declaration that governs Max's judgment.

**Acceptance criteria:** A priority file exists and is read by the orchestrator before triage workflows. Morning brief includes a "priority alignment" section showing time spent on strategic vs. reactive work. User can edit priorities and Max adjusts recommendations immediately.

---

## Milestone 2: Relationship Intelligence

**Theme:** Max knows who matters, who's going cold, and who you should reach out to — before you realize it yourself.
**Duration:** 2 weeks
**Depends on:** M1 (needs memory architecture for storing and recalling relationship data)
**Why second:** Relationship decay is invisible and high-cost. No tool the user has today tells them "you haven't had a real conversation with David in 3 weeks and he has an open commitment." This is the feature that makes Max irreplaceable. Dex, Monica (24K★), Clay, and Pagen all prove demand — but none are AI-native or Obsidian-integrated.

### 2.1 — Relationship Health Scoring

**What to build:** Multi-signal health score for every contact: `health_score = recency(0.30) + frequency(0.20) + reciprocity(0.15) + depth(0.15) + commitments(0.10) + sentiment(0.10)`. Pull meeting and email data from Graph API cache. Exponential decay with configurable half-lives (14 days for critical contacts, 30 days for normal). Store on contact records with history.

**Stolen from:** Dex's keep-in-touch reminders + Gainsight's health scoring + Salesforce Einstein's relationship insights. Formula derived from CRM research synthesis.

**What exists already:** Contacts table with `last_interaction`, Graph API calendar and mail caches (M1 shipped), workstream health scoring pattern. The gap: no multi-signal score computation, no decay model, no history tracking.

**Acceptance criteria:** Every contact has a `health_score` (0-100) recomputed daily. Score accurately reflects interaction patterns from calendar + email data. Health score history is stored for trend analysis.

### 2.2 — Staleness Alerts & People Radar

**What to build:** When a contact's health score drops below a threshold based on their priority tier (critical: 7 days, high: 14 days, normal: 30 days, low: 60 days), push a Telegram alert with action suggestions: "You haven't had a non-transactional conversation with David in 18 days. His team just shipped a major release — consider a congratulatory note." Include a "People Radar" section in the morning brief showing the top 5 at-risk relationships with color-coded staleness (green/amber/red).

**Stolen from:** Pagen/harperreed CRM — follow-up cadence tracking with overdue indicators (red/yellow/green) + Claudia — staleness alerts.

**What exists already:** Telegram push infrastructure, morning brief workflow, push_events dedup table. The gap: no staleness computation, no People Radar section in briefs.

**Acceptance criteria:** Morning brief includes a "People Radar" section with the 5 contacts most at risk of going cold. Telegram push fires when a critical contact crosses the staleness threshold. Alerts include specific, contextual action suggestions (not generic "reach out").

### 2.3 — Standardized People Note Frontmatter

**What to build:** Every `50 People/` note gets standardized frontmatter: `account`, `role`, `priority` (critical/high/normal/low), `health_score`, `last_interaction`, `cadence` (expected contact frequency in days), `met_via`, `topics`. Max's people.ts writer enforces this schema on create and update. Backfill existing notes.

**Stolen from:** Dataview's vault-as-database pattern + Monica CRM's structured contact records + existing METADATA_SCHEMA.md conventions.

**What exists already:** People notes with partial frontmatter, people.ts writer module (M4 architecture shipped). The gap: inconsistent frontmatter, no cadence field, no health_score field.

**Acceptance criteria:** All People notes have the full frontmatter schema. `people.ts` writer validates and enforces schema on every write. Dataview queries can produce "going cold" lists: `TABLE name, role, health_score FROM "50 People" WHERE health_score < 40 SORT health_score ASC`.

### 2.4 — Relationship Delta in Weekly Review

**What to build:** Extend the weekly review module with a relationship section: new contacts met this week, relationships strengthened (score increased), relationships weakening (score decreased), commitments fulfilled, commitments overdue. Compare this week's health scores to last week's.

**Stolen from:** Dex's weekly relationship summary + Monica CRM's activity dashboard.

**What exists already:** Weekly review module (`src/obsidian/weekly-review.ts`), commitment tracking in stakeholder memory. The gap: no relationship delta computation, no relationship section in the weekly review note.

**Acceptance criteria:** Weekly review Obsidian note includes a "Relationships" section with quantified changes. At least shows: top 3 strengthened, top 3 weakened, overdue commitments count.

### 2.5 — Commitment Watchdog

**What to build:** Monitor all open commitments (made by or to the user) against deadlines. When a commitment is overdue, auto-draft a follow-up message and stage it as a gated proposal. Proactive Telegram nudge: "Reminder: You committed to send David the proposal by today. Want me to draft it? [Draft it] [Snooze 2h] [I'll handle it]."

**Stolen from:** Monica CRM's debt tracking + Salesforce's activity tracking + COS research "Max Whisper" pattern.

**What exists already:** Commitments table in stakeholder memory, proposal queue infrastructure, Telegram inline keyboards. The gap: no proactive deadline monitoring, no auto-draft on overdue.

**Acceptance criteria:** Overdue commitments trigger a Telegram push within 2 hours of the deadline. Push includes a three-button action/defer/dismiss pattern. "Draft it" creates a gated email proposal that the user reviews before sending.

---

## Milestone 3: Sleep-Time Learning

**Theme:** Max gets smarter every night while you sleep. The system that learns from today to serve you better tomorrow.
**Duration:** 2 weeks
**Depends on:** M1 (memory architecture), M2 (relationship data)
**Why third:** This is the single most important architectural piece for long-term value. Every great COS project (Claudia, Letta, rowboat) has some form of background consolidation. Without it, Max is reactive — with it, Max compounds knowledge. This is what separates "useful tool" from "indispensable partner."

### 3.1 — Post-Meeting Entity Extraction

**What to build:** After `meeting-notes.ts` writes a meeting note, trigger an LLM pass that extracts: people mentioned (link to People notes), topics discussed (upsert as Topic entities), decisions made (link to stakeholder_decisions), commitments given (link to commitments table), action items (link to Todoist tasks). All extracted entities get wikilinked in the meeting note and upserted to the entity catalog with relationships.

**Stolen from:** Microsoft GraphRAG's LLM entity extraction + Ars Contexta's 6R processing pipeline (Record → Reduce → Reflect) + Roam Research's block-level referencing.

**What exists already:** Meeting notes writer, entity catalog with relationship types, entity linking infrastructure. The gap: no automated post-write extraction pipeline, no Topic entities, no systematic entity-to-meeting linking.

**Acceptance criteria:** Every meeting note triggers entity extraction within 5 minutes of creation. Extracted entities appear in the entity catalog with typed relationships. Meeting notes contain auto-generated wikilinks to all mentioned people and topics.

### 3.2 — Nightly Memory Consolidation Job

**What to build:** A scheduled job (02:00 AM) that reviews the day's interactions and performs: (1) Extract new facts from all conversations → upsert to entity catalog. (2) Update relationship health scores using the day's interaction data. (3) Detect new connections (co-citation analysis — people who share topics but haven't met). (4) Fade old memories — reduce recall scores for stale entities. (5) Merge near-duplicate entities. (6) Generate a "what I learned today" internal log. (7) Produce a "what changed" summary for the morning brief.

**Stolen from:** Claudia (188★) — overnight memory consolidation (fade, merge, surface patterns) + Letta/MemGPT's sleep-time background learning + Nuggets heartbeat model.

**What exists already:** Scheduler infrastructure with cron jobs, entity catalog CRUD, relationship health scoring (from M2). The gap: no nightly consolidation job, no memory fade/merge, no "what changed" computation.

**Acceptance criteria:** Nightly job runs reliably at 02:00 AM. Morning brief's "what changed overnight" section is produced by the consolidation job, not computed fresh. Entity catalog shows evidence of memory fade (stale entries have lower scores) and merges (duplicate entities resolved).

### 3.3 — Connection Discovery

**What to build:** Run co-citation analysis on the entity graph: find person-pairs that share 3+ topics or workstreams but have no direct meeting edge. Surface as proactive insights: "Did you know [Person A] and [Person B] are both working on Azure migration but have never been in a meeting together? Want me to suggest a connect?"

**Stolen from:** Graph Analysis plugin's Adamic-Adar link prediction + LinkedIn's "People You May Know" algorithm applied to a personal work graph.

**What exists already:** Entity catalog with person-topic and person-workstream relationships. The gap: no co-citation algorithm, no link prediction, no proactive surfacing.

**Acceptance criteria:** Connection discovery runs as part of the nightly consolidation. Discoveries with high confidence (3+ shared edges, 0 direct edges) surface in the morning brief. User can dismiss or act on each discovery.

### 3.4 — Topic Knowledge Graph

**What to build:** Auto-extract 3-5 key topics from every meeting note and email thread. Upsert as Topic entities in the entity catalog with relationships to meetings, people, and workstreams. Over time, build a topic evolution timeline: "Azure Migration was first discussed on [date], involved [N] meetings with [people], and resulted in [decisions]."

**Stolen from:** Microsoft GraphRAG's entity extraction + Smart Connections' semantic clustering + rowboat's "memory that compounds."

**What exists already:** Meeting notes, email cache, entity catalog. The gap: no Topic entity type, no topic extraction pipeline, no topic evolution tracking.

**Acceptance criteria:** Topic entities exist in the entity catalog with typed relationships. A `graph-query` tool can answer: "Who is connected to [topic]?", "What decisions relate to [topic]?", "When did [topic] first appear?" Topic extraction runs on every new meeting note.

---

## Milestone 4: Telegram Control Center

**Theme:** Telegram stops being a text dump and becomes an interactive command surface you can operate with one thumb.
**Duration:** 2 weeks
**Depends on:** M1-M3 (needs rich data to display and act on)
**Why here:** The research is unambiguous — NNGroup (March 2026) found that structured UI elements in chat (buttons, checkboxes) massively reduce friction. Telegram Mini Apps support full web apps with home screen shortcuts and device storage. Every competitor COS project uses Telegram as primary channel. The data foundation from M1-M3 makes Telegram interactions genuinely intelligent rather than superficial.

### 4.1 — Inline Approval Cards

**What to build:** Replace text-based proposal descriptions with Telegram inline keyboard buttons. Pattern: `📧 Email draft ready: Follow-up to Sarah Chen re: Contoso review → [👀 Preview] [✅ Send] [✏️ Edit] [❌ Dismiss]`. Each button triggers an immediate action. The approval flow feels like swiping through notifications.

**Stolen from:** NNGroup's genUI research ("Buttons and Checkboxes" — March 2026) + Telegram Bot API inline keyboards + COS research "Max Whisper" three-button pattern (action/defer/dismiss).

**What exists already:** Telegram bot with basic inline keyboards, proposal queue with approve/reject. The gap: proposals are still text-heavy, no preview capability, no edit flow from within Telegram.

**Acceptance criteria:** Every gated proposal renders as a compact card with action buttons. Preview button shows the full draft without leaving Telegram. Approve/reject completes in a single tap. User can process 10 proposals in under 2 minutes.

### 4.2 — Interactive Morning Brief

**What to build:** Morning brief delivered as a series of tappable cards (story-style), not a wall of text. Card 1: "☀️ Good morning. 4 meetings today." [See schedule →]. Card 2: "⚠️ Contoso needs attention." [Show details →]. Card 3: "📬 3 emails need replies. I've drafted 2." [Review drafts →]. Card 4: "👥 David going cold (18 days)." [Suggest touchpoint →]. Each card expands on tap.

**Stolen from:** Telegram Mini Apps story format + Superhuman's split inbox (Important/Calendar/Docs/Other) + Crucix's `/brief` command with multi-tier alerts.

**What exists already:** Morning brief workflow, Telegram delivery. The gap: brief is a single long message, no interactivity, no drill-down.

**Acceptance criteria:** Morning brief arrives as 4-6 tappable cards. Each card has a clear action. Total read time under 60 seconds. Users can act on items directly from the brief without switching apps.

### 4.3 — Voice Memo Capture

**What to build:** Max receives a Telegram voice message, transcribes it, extracts action items, and replies with structured tasks for confirmation. On confirmation, creates Todoist tasks and updates relevant Obsidian notes.

**Stolen from:** Telegram native voice message support + rowboat's voice memo → knowledge graph capture.

**What exists already:** Telegram bot infrastructure, Todoist task creation, Obsidian note updates. The gap: no voice message handling, no transcription pipeline, no action item extraction from voice.

**Acceptance criteria:** User sends a voice memo in Telegram. Within 30 seconds, Max replies with extracted action items. User confirms with one tap. Tasks appear in Todoist with links back to the Obsidian context.

### 4.4 — Heartbeat with Quiet Hours

**What to build:** Max checks in proactively every 30 minutes during waking hours. Only sends a message if there's something actionable — never a "just checking in." Configurable quiet hours (default: 10PM-8AM, weekends). The heartbeat feeds the interruption framework: Tier 1 (always push), Tier 2 (bundle into briefs), Tier 3 (available on request).

**Stolen from:** Nuggets (317★) — heartbeat with quiet hours + Crucix — multi-tier alert system + COS research interruption framework.

**What exists already:** Scheduler infrastructure, Telegram push, push_events dedup. The gap: no heartbeat loop, no quiet hours configuration, no tiered interruption logic.

**Acceptance criteria:** Max sends 0-3 proactive messages per day during waking hours. Messages only fire when genuinely actionable (meeting in 15 min with no prep, commitment due today, critical email unanswered 4+ hours). Zero messages during quiet hours. User can configure quiet hours via Telegram command.

---

## Milestone 5: Calm Command Center

**Theme:** A dashboard that answers one question every morning: "What should I focus on right now?" Not Datadog-dense. Not Notion-unstructured. Linear meets Bloomberg Terminal for your work life.
**Duration:** 3 weeks
**Depends on:** M1-M3 (needs rich data to display), M4 (mobile companion)
**Why here (not earlier):** Dashboards get used daily when they show something you didn't know and let you act immediately (Datadog lesson). Without the memory, relationship, and knowledge graph layers producing novel insights, a dashboard is just another status page. Build the intelligence first, then build the surface.

### 5.1 — Three-Column Layout

**What to build:** Column 1 (narrow): Activity feed — real-time stream of Max's actions and world events ("Max drafted reply to Sarah," "Meeting in 30 min," "Contoso health: declining ↓"). Column 2 (wide): Focus area — whatever the user clicked, or default "Today" view with meeting prep, email drafts, task priorities. Column 3 (medium): Context sidebar — person cards, related Obsidian notes, linked tasks, interaction history for whatever's in focus.

**Stolen from:** Linear's three-panel layout + Figma's Dev Mode (translating artifacts into actionable specs) + Datadog's cross-source correlation (click anomaly → see related logs, traces, events).

**What exists already:** CopilotKit (30K★) as potential frontend framework, existing API endpoints for proposals/tasks/workstreams. The gap: no web frontend, no activity feed, no cross-source correlation UI. Niobe (Frontend Dev) on the squad team.

**Acceptance criteria:** Dashboard loads in under 2 seconds. Activity feed updates in real-time via SSE. Clicking any feed item populates the focus area with full context and the sidebar with related data. Keyboard shortcut for every action (Cmd+K command palette).

### 5.2 — Workstream Spaces

**What to build:** Arc Browser-style Spaces for workstreams. Click "Contoso" and see everything related — meetings, emails, tasks, people, decisions, documents — fused across all data sources into one view. Each workstream gets a health indicator (on track / at risk / off track) with 2-3 bullet explanation.

**Stolen from:** Arc Browser's Spaces + Palantir Gotham's "single pane of glass" operational intelligence + Linear's status updates as structured micro-reports.

**What exists already:** Workstream health scoring in SQLite, entity relationships linking workstreams to people/tasks/meetings. The gap: no workstream-scoped view, no cross-source fusion UI.

**Acceptance criteria:** Each active workstream has its own Space view. Space shows fused data from calendar, email, Todoist, and Obsidian. Health status is visible at a glance. User can drill from summary → specific email/meeting/task without leaving the dashboard.

### 5.3 — Decision Mode

**What to build:** A dedicated view that translates raw signals (emails, calendar, tasks, workstream health) into decision-ready packages. Instead of showing data, show: "Here's a decision you need to make. Here's the context. Here are the options. Here's what Max recommends and why." Inline approve/reject/modify.

**Stolen from:** Figma's Dev Mode concept (a view that translates artifacts for a specific audience) + Copilot Workspace's steerable checkpoints (spec → plan → implementation with user editing at each step) + COS research "steerability beats autonomy."

**What exists already:** Proposal queue, gated action infrastructure. The gap: proposals are individual items, not grouped into decision contexts with full supporting evidence.

**Acceptance criteria:** Decision Mode groups related proposals into decision contexts (e.g., "Contoso follow-up" bundles email draft + task update + meeting prep). Each decision shows Max's reasoning trail. User can edit Max's understanding, not just approve/reject.

### 5.4 — Cmd+K Command Palette

**What to build:** Raycast-style command palette. Keyboard-activated universal launcher: type what you want, get instant results. Commands: `/approve all`, `/brief tomorrow`, `/status contoso`, `/people cold`, `/decisions this week`. Millisecond response times via precomputed caches.

**Stolen from:** Raycast — "It's not about saving time. It's about feeling like you're never wasting it." + Superhuman's split-second keyboard shortcuts.

**What exists already:** Telegram slash commands (`/gm`, `/triage`). The gap: no web-based command palette, no precomputed result caches.

**Acceptance criteria:** Cmd+K opens palette from anywhere in the dashboard. Results appear as you type (no submit button). Top 10 commands cover 90% of daily usage. Response time under 200ms for all commands.

---

## Milestone 6: Decision Intelligence

**Theme:** Max doesn't just track tasks — it tracks decisions. Why was that choice made? Who was involved? What happened after? Like git blame for your work life.
**Duration:** 2 weeks
**Depends on:** M1-M3 (needs knowledge graph and memory), M5 (needs dashboard for visualization)
**Why last:** Decision intelligence is the highest-value, most differentiated capability — but it requires rich data to be useful. Without months of accumulated meeting notes, relationship history, and topic graphs, decision replay is just a database query. The previous milestones build the data foundation that makes this transformative.

### 6.1 — Decision Replay

**What to build:** Structured log of every decision: who was involved, what alternatives were considered, what was chosen, what the stated rationale was, and what happened after. Query: "Why did we go with vendor X?" → Max surfaces the decision, the meeting where it was made, the people present, and any outcomes since.

**Stolen from:** Palantir Gotham's entity-relationship graphs (decision provenance) + the COS research "Wild Idea 1: Decision Replay."

**What exists already:** stakeholder_decisions table, entity catalog relationships. The gap: no alternatives tracking, no outcome tracking, no full provenance chain, no queryable decision timeline.

**Acceptance criteria:** Decisions have structured fields: date, participants, alternatives_considered, chosen_option, rationale, outcomes. A `decision-replay` tool answers natural language queries about past decisions with full context. Decision threads are rendered as Obsidian notes with backlinks to meetings, people, and related decisions.

### 6.2 — Stakeholder Simulation

**What to build:** Before a meeting, Max can role-play attendees based on their accumulated context — communication patterns, known priorities, recent interactions, past decisions. "If you propose extending the timeline, Sarah will likely push back — she mentioned Q3 deadline pressure in her last 3 emails. David will probably support it — he flagged resource constraints twice this month."

**Stolen from:** COS research "Wild Idea 2: Stakeholder Simulation." Not seen in any open-source project. Genuine novel capability.

**What exists already:** People notes with interaction history, meeting notes, commitment tracking, email cache. The gap: no simulation prompt engineering, no aggregation of person-context for role-play.

**Acceptance criteria:** User can request "How would [person] react to [proposal]?" and get a grounded prediction citing specific past interactions. Simulation explicitly states its confidence level and the evidence it's drawing from. Never hallucinates — only uses data Max actually has.

### 6.3 — Anti-Meeting Detection

**What to build:** When someone sends a meeting invite, Max analyzes: could this decision be made asynchronously? If yes, propose an alternative: "This looks like a decision meeting. Want me to prepare a decision packet instead? I can draft the options, gather input via email, and bring you a recommendation — saving everyone 30 minutes." Stage as a gated proposal.

**Stolen from:** COS research "Wild Idea 4: The Anti-Meeting." Alignment with time-sovereignty philosophy.

**What exists already:** Calendar event pipeline, proposal queue, email draft capability. The gap: no meeting-purpose classification, no async decision packet generation.

**Acceptance criteria:** Max correctly classifies meetings as "decision," "status update," "brainstorm," or "other." For decision meetings, proposes an async alternative with a structured decision packet. User acceptance rate tracked over time to improve classification.

### 6.4 — Work Pulse Score

**What to build:** A single composite number (0-100) reflecting: Are you on track with commitments? Are key relationships maintained? Are workstreams healthy? Is your calendar sustainable? Are you making progress on strategic priorities vs. reactive work? Display prominently on dashboard and in morning brief.

**Stolen from:** COS research "Wild Idea 5: Work Pulse" + WorldMonitor's Country Intelligence Index (composite score across 12 signal categories) + Crucix's multi-source intelligence scoring.

**What exists already:** Workstream health scores, relationship health scores (M2), commitment tracking, calendar data, goals alignment (M1). The gap: no composite scoring, no strategic-vs-reactive classification.

**Acceptance criteria:** Work Pulse is computed daily. Score accurately reflects reality — when the user has a bad week, the score drops. Breakdown shows which components are dragging the score down. Trend line visible on dashboard.

---

## What's Deferred (and Why)

### Full OS Layer (M6 from original roadmap)
**What:** Max as a complete ambient operating system wrapping the user's entire work life.
**Why deferred:** The original M6 was aspirational vision, not a milestone. The specific capabilities it described (calendar management, email delegation, team coordination) are now distributed across M1-M6 above with concrete acceptance criteria. There is no "M6" gap remaining — the OS layer vision is the sum of the milestones above.

### ACP (Agent Communication Protocol) Refactor
**What:** Migrating inter-agent communication from the current squad system to formal ACP.
**Why deferred:** The current squad system works. ACP is an evolving spec. Refactoring for protocol compliance before the protocol stabilizes is premature optimization. Revisit when ACP reaches 1.0 and there's a concrete integration benefit.

### Slack / Teams Channel Integration
**What:** Max operating in Slack or Microsoft Teams as a bot.
**Why deferred:** Telegram is the primary channel and is working well. Adding Slack/Teams adds significant complexity (enterprise auth, threading models, rate limits, approval workflows) with marginal benefit since the user already lives in Telegram. Revisit if/when Max is used by multiple people in a team context.

### ML Model Training / Fine-Tuning
**What:** Training a custom model on the user's data for better personalization.
**Why deferred:** The tiered memory architecture (M1) + sleep-time consolidation (M3) + recall-frequency promotion achieve personalization without custom training. The maintenance burden of a fine-tuned model (retraining, evaluation, drift) is not justified for a single-user system.

### Full GraphRAG Pipeline
**What:** Microsoft's full GraphRAG implementation with community detection and hierarchical summarization.
**Why deferred:** Overkill for a personal knowledge graph. The entity catalog + QMD semantic search + topic knowledge graph (M3.4) provides 80% of the value without the indexing infrastructure cost. Revisit if the vault exceeds 10,000 notes.

### Real-Time Graph Visualization
**What:** Custom interactive graph visualization beyond Obsidian's native graph view.
**Why deferred:** Obsidian's native graph view is good enough for visual exploration. The entity catalog serves programmatic graph queries. Building a custom graph UI is a large frontend effort with limited marginal value over Obsidian's built-in capability.

### LinkedIn / Social Media Signal Ingestion
**What:** Pulling job changes, posts, and activity from LinkedIn and other social platforms.
**Why deferred:** High value but complex — API access requires LinkedIn partnership, rate limits are strict, ToS concerns are real. Can be added later as an enrichment signal source alongside Graph API data. The relationship health scoring (M2) works well on calendar + email signals alone.

### Sentiment Analysis on Communications
**What:** NLP-based sentiment scoring of emails and meeting transcripts.
**Why deferred:** Useful but not critical. The simpler signals (frequency, recency, reciprocity, commitment fulfillment) are more reliable indicators of relationship health than sentiment analysis, which remains noisy. Add as a scoring component when the foundational signals are proven in production.

---

## Design Principles

Seven principles governing every feature Max ships. Refined from COS research with memory, CRM, and GitHub landscape insights.

### 1. Show, Don't Tell
Max proves value through action, not description. Never say "I can help with meeting prep" — auto-prepare the brief and present it. Discovery happens through receiving capability, not reading about it. This is why the morning brief is the anchor ritual: it demonstrates value before the user even asks.
*Research grounding: NNGroup (March 2026) — "Users will not experiment to discover a chatbot's value. If its benefit is not obvious immediately, they will move on."*

### 2. Density Without Clutter
Every pixel earns its place. Show the minimum viable context for a decision with progressive disclosure for depth. No charts for the sake of charts. No dashboards that require scrolling. Linear's one-line status updates ("At risk" + 2 bullets) convey more than a page of metrics.
*Research grounding: Linear's design philosophy — enormous information, never cluttered. Superhuman's split inbox — categorize, don't stack.*

### 3. Speed Is a Feature
Every Max response should feel instant. Precompute briefings. Cache context. Pre-stage proposals. If the user asks "what's happening with Contoso?" the answer is already assembled. Measure response time as a product metric. Target: sub-200ms for all cached queries, sub-2s for synthesized responses.
*Research grounding: Raycast — "Millisecond response times." Superhuman — sub-100ms interaction obsession.*

### 4. Conversation + Structure, Not Either/Or
Chat for exploration and ambiguous tasks. Structured UI for decisions and approvals. Telegram inline keyboards for quick actions. Dashboard for deep dives. Voice memos for capture. The interface adapts to the moment — not the other way around.
*Research grounding: NNGroup genUI research — "It was never realistic to expect consumers to become perfect prompt engineers." Claude's structured clarification widgets. Google AI Mode checkboxes.*

### 5. Ambient, Not Interruptive
Intelligence enriches the context you're already in — it doesn't force you to switch contexts. When you're looking at a meeting, the prep is already there. When you're reading an email, related tasks are visible. The heartbeat checks in only when actionable. Quiet hours are sacred. The best chief of staff is one you don't have to summon.
*Research grounding: Superhuman Go — "proactive without prompting." Apple's Focus modes. Nuggets' heartbeat with quiet hours.*

### 6. Steer, Don't Just Approve
Show Max's reasoning, not just conclusions. Let users edit Max's understanding of a situation, not just approve/reject proposals. Surface the chain: "I think this is urgent because [reasons]." User corrections feed back into the memory system (M1) to improve future judgment.
*Research grounding: Copilot Workspace — "steerability beats autonomy." LangMem's profiles that users can edit. Claudia's judgment learning.*

### 7. Perfect Memory, Graceful Forgetting
Max remembers every decision, commitment, and relationship touchpoint — forever. But it presents memory with restraint. Surface the right context at the right moment. Let stale facts fade (recall-frequency decay). Let duplicates merge (consolidation). The art is not in what Max knows, but in what Max chooses to surface when.
*Research grounding: Letta/MemGPT's tiered memory with self-editing. Nuggets' recall-frequency promotion. Claudia's overnight fade-and-merge. Zettelkasten's principle of emergent structure.*

---

*This roadmap synthesizes research from 241 GitHub stars, 50+ repository deep-dives, 20+ product studies, and all prior Max roadmaps (OS layer M1-M6, R1-R4). Every recommendation maps to real production evidence. The sequencing follows strict dependency chains: memory enables relationship intelligence enables sleep-time learning enables rich surfaces. Build the brain before building the face.*
