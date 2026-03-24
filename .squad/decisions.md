# Squad Decisions

## Active Decisions

### 2026-07-29: Neo — M6 Decision Intelligence architecture

**By:** Neo  
**Date:** 2026-07-29  
**Status:** Proposed  
**Depends on:** M1 (memory), M2 (relationship health), M3 (overnight cycle), M4 (Telegram), M5 (dashboard)

**What:** M6 closes the loop. M1–M5 gave Max memory, relationship awareness, an overnight brain, a mobile control surface, and a real-time dashboard. M6 adds the judgment layer: cross-signal risk detection, workstream health computation, adaptive briefing, a work pulse score, and a feedback loop that makes the system sharpen over time.

**Why:** The OS layer needs a final intelligence pass that turns signal into judgment, keeps briefing relevance high, and learns from operator feedback without introducing new tools or ML sprawl.

**Reference:** `.squad/decisions/inbox/neo-m6-architecture.md`

---

### 2026-07-28: Neo — M5 Calm Command Center architecture

**By:** Neo  
**Date:** 2026-07-28  
**Status:** Finalized for implementation  
**What:** M5 turns the existing dashboard into a calm command center by extending `renderDashboardPage()` instead of rebuilding it. It replaces the rail with `Today | Context | Decisions | Comms | Ops | People | System`, adds a second SSE channel at `/stream/dashboard` for structured live updates, and exposes `/dashboard/today`, `/dashboard/context`, and `/dashboard/briefing` while keeping zero new tools and zero new npm dependencies. Today centers calendar, next-up, and briefing replay; Context becomes the live co-work surface with workstreams, tasks, flagged emails, risks, People Radar, and Obsidian quick-linking. Keyboard-first navigation uses `t/c/d/m/o/p/s`, `j/k`, `a/r/e`, and `Ctrl+K`.
**Why:** Keeps the dashboard dense but restrained, with real-time co-work data and no framework or tool sprawl.
**Reference:** `.squad/decisions/inbox/neo-m5-architecture.md`

---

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

### 2026-07-27: Neo — M4 Telegram Control Center architecture

**By:** Neo  
**What:** M4 turns Telegram into a control center with five sub-milestones: smart command routing, rich card formatting, interactive dashboards, proactive notification intelligence, and conversation context. It adds zero new tools, one new SQLite table (`telegram_sessions`), and four new modules (`intent-router.ts`, `dashboard-surface.ts`, `notification-queue.ts`, `conversation-context.ts`) while extending existing bot/formatter surfaces.
**Why:** Keeps Telegram fast and structured by handling routing, rendering, batching, and session follow-ups at the bot/daemon layer instead of adding orchestrator-callable tools.
**Reference:** `.squad/decisions/inbox/neo-m4-architecture.md`

---

### 2026-03-24: Tank — Native workflows must be bypassed in both scheduler and API paths

**By:** Tank  
**Date:** 2026-03-24  
**Status:** Applied  
**What:** Native workflows (`graph-refresh`, `health-refresh`, `people-notes-sync`, `vault-health-check`, `overnight-consolidation`) call native TypeScript functions directly and must bypass the LLM orchestrator. Both execution paths—daemon scheduler and API endpoint—must apply the bypass. When adding a new native workflow, bypass logic must be added in both `daemon.ts:runScheduledWorkflowWithHealing` and `server.ts:POST /workflows/:slug/run`. Standalone `setInterval` loops must not run concurrently with scheduler-managed workflows.  
**Why:** Ensures native workflows execute correctly whether triggered from scheduler or dashboard API. Eliminates double-execution bugs from redundant interval loops.
**Reference:** Orchestration log `.squad/orchestration-log/2026-03-24T07-44-tank.md`

---

### 2026-07-29: Tank — Register Telegram command menu via setMyCommands

**By:** Tank  
**Date:** 2026-07-29  
**Status:** Applied  

**What:** Added `bot.api.setMyCommands()` in `startBot()` to register all 18 bot commands with Telegram's command menu API. The call runs before `bot.start()` with a non-blocking `.catch()` so registration failure doesn't prevent the bot from starting. The command list matches the `/help` handler groupings (Workflows, Control, System).

**Why:** Without `setMyCommands`, the Telegram `/` menu shows nothing — users have to memorize commands or type `/help` first. This is a one-time API call that persists on Telegram's servers until changed, so it has no runtime cost after startup.

**Impact:** If new commands are added or descriptions change, the `setMyCommands` array in `startBot()` must be updated to keep the menu in sync with `/help`.

---
