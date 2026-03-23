# Squad Decisions

## Active Decisions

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

## Governance

- All meaningful changes require team consensus
- Document architectural decisions here
- Keep history focused on work, decisions focused on direction
