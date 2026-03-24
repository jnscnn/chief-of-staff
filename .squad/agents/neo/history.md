# Neo — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Lead
- **Joined:** 2026-03-20T23:15:25.024Z
- **Summary:** Work has moved through M1 memory, M2 relationship intelligence, M3 sleep-time learning, R1 reliability, and Telegram/operator planning. Keep the record focused on overnight consolidation, morning-brief integration, and follow-on vault work.

## Learnings

<!-- Append learnings below -->

📌 Dashboard Evolution architecture produced (2025-07-30): Synthesized Mission Control (builderz-labs, 32-panel Next.js 16 dashboard), P001 Todoist backlog, and current M5 dashboard state into a three-wave roadmap. Key architectural decision: **Hybrid island architecture** — keep server-rendered HTML shell (nav, tabs, keyboard handlers, SSE) but mount interactive components (charts, graphs) into `<div>` containers as self-contained JS modules using lightweight standalone libraries (Chart.js/uPlot for charts, vis-network/cytoscape.js for graphs). No React, no build step, no framework. Rejected pure server-rendered (monolith scaling problem — `dashboard.ts` at 4066 lines/184KB can't absorb interactive features) and full React/Next.js (rewrite adds ~300MB node_modules and build pipeline for a single-user tool). Three waves: W1 Quick Wins (~18h, code split + Kanban proposals + badge counts + skill inventory), W2 Core Upgrades (~29h, work pulse chart + token usage + relationship radar + NL scheduler), W3 Advanced (~42h, knowledge graph + drift detection + vault browser + mail triage). Mapped 6 of 9 P001 backlog items to specific dashboard features. Explicitly excluded 12 Mission Control features (RBAC, multi-tenant, fleet management, quality gates, etc.) as irrelevant to single-user chief-of-staff model. Decision written to `.squad/decisions/inbox/neo-dashboard-evolution.md`, full spec at `docs/dashboard-evolution.md`.

📌 M6 Decision Intelligence architecture produced (2026-07-29): Capstone milestone completing the OS layer. Key architectural decisions: (1) Zero new tools — all M6 computation runs inside a new overnight phase (`intelligence_synthesis`, 6-min budget, slotted after `tomorrow_prep`), morning brief prompt construction, and dashboard data endpoints. Tool count stays at 79. (2) Two new tables only: `health_snapshots` (unified time-series for workstream health + work pulse, mirrors `relationship_health_history` pattern) and `feedback_log` (learning loop capture for proposal decisions and briefing section engagement). All other data reuses existing tables — compound risks go into `connection_insights` type='risk', pulse cached in `max_state`. (3) Cross-signal risk detection uses 6 declarative pattern rules correlating calendar + commitments + contacts + workstreams. Each pattern requires 2+ weak signals to fire. Time proximity multiplier amplifies near-term risks. Stored as `connection_insights` with explainable `source_entities_json`. (4) Workstream health is a 5-signal weighted average (cadence 0.20, open items 0.25, last touch 0.15, stakeholder health 0.25, commitments 0.15) computed on 0–100 scale, mapped to 1–10 for `workstreams.health_score` backward compatibility. (5) Work Pulse is a daily 0–100 composite from 6 dimensions (commitments 0.25, relationships 0.20, workstreams 0.20, calendar 0.15, inbox 0.10, momentum 0.10) with 3-day decline detection and plain-English explanations. (6) Adaptive briefing extends `getDayShape()` to `getDayProfile()` (adds back-to-back detection, deep work blocks, risk count, pulse), then applies section weight profiles per day shape with modifier overrides. (7) Learning loop is statistics-only — approval rates per proposal kind, briefing section engagement rates. Confidence hints after ≥10 data points. No ML. Three implementation phases: Phase 1 Health Engine (6–8h), Phase 2 Intelligence Layer (6–8h), Phase 3 Learning Loop + Polish (4–5h). Total ~16–21h. Decision written to `.squad/decisions/inbox/neo-m6-architecture.md`.

📌 M5 Calm Command Center architecture produced (2026-07-28): Comprehensive implementation spec for the co-work dashboard. Key architectural decisions: (1) Extend, don't rebuild — existing `renderDashboardPage()` in `dashboard.ts` (2556 lines, ~108KB) stays as the single server-rendered HTML document with embedded CSS/JS. M5 adds ~780 lines across 4 existing files, no new files. (2) Rail nav evolves from `Pulse|Decisions|Comms|Ops|Stakeholders|System` to `Today|Context|Decisions|Comms|Ops|People|System`. Today replaces Pulse as the default landing view (calendar timeline, next meeting countdown, briefing replay, quick actions). Context is the new real-time co-work surface (workstreams, tasks, emails, risks, People Radar, Obsidian quick-link). (3) Second SSE channel at `/stream/dashboard` pushes structured data events (proposals, calendar, workstreams, contacts, commitments, mail, overnight). Push full state snapshots not deltas — eliminates client-side merge logic. Existing `/stream` for chat remains unchanged. `pushDashboardUpdate()` calls added to existing store functions (1-2 lines each). (4) Four new API endpoints: `/dashboard/today`, `/dashboard/context`, `/dashboard/briefing`, `/stream/dashboard`. All existing endpoints untouched. (5) Keyboard-first: view switching via single keys (t/c/d/m/o/p/s), proposal actions via a/r/e, list nav via j/k, command palette via Ctrl+K with fuzzy search. (6) Obsidian quick-link matches next calendar event attendees → contacts → accounts → workstreams → entity_catalog notes → builds `obsidian://open` URI. (7) Zero new tools, zero new npm dependencies. Three implementation phases: Phase 1 Foundation+Today (4-5h), Phase 2 Context+SSE+Decisions (5-6h), Phase 3 Polish+People (2-3h). Total ~12h. Decision written to `.squad/decisions/inbox/neo-m5-architecture.md`.

### M5 Calm Command Center shipped (2026-03-24)
- Neo's architecture was merged into `decisions.md`, the inbox was cleared, and Tank's implementation landed as commit `79e6874`.
- The calm command center now has Today, Context, People, proposal navigation, and dashboard SSE as the shipped baseline.

### M6 Decision Intelligence complete (2026-03-24)
- Neo's M6 architecture was merged into `decisions.md`, Tank shipped the intelligence engine core plus overnight/surfaces/adaptive briefing, and the roadmap is now complete.
- Max now has the final OS-layer judgment pass: workstream health, work pulse, cross-signal risk detection, adaptive briefing, and a feedback loop.
- ROADMAP COMPLETE recorded.

📌 M4 Telegram Control Center architecture produced (2026-07-27): Comprehensive implementation spec for five sub-milestones — M4.1 (Smart Command Routing), M4.2 (Rich Message Formatting), M4.3 (Interactive Dashboards), M4.4 (Proactive Notification Intelligence), M4.5 (Conversation Context). Key architectural decisions: (1) Zero new tools — all M4 features are bot/daemon infrastructure (intent routing, card rendering, notification queue, session context), not orchestrator-callable. Tool count stays at 78. (2) Intent router is pattern-based (regex + fuzzy contact name matching via Levenshtein), not LLM-driven — fast, deterministic, and cheap. Confidence threshold 0.7; below that, falls through to full orchestrator dispatch. (3) Card template system extends existing `formatter.ts` with typed sections (header, kv, bullets, progress, divider, footer), collapsible sections via inline keyboard expand/collapse buttons, and standardized emoji vocabulary. All rendering respects 3200-char screen budget. (4) Dashboard is a single-message tabbed surface (`dashboard-surface.ts`) following exact `proposal-surface.ts` pattern. Four tabs: Today, People, Tasks, Health. Tab switching edits message in-place. Callback format: `dash:tab:{tabName}:{page}`. (5) Notification queue replaces direct `sendProactiveMessage()` calls with priority-based batching: urgent=immediate, normal=15min batch, info=60min batch. In-memory queue (not SQLite — notifications are transient). Quiet hours via `TELEGRAM_QUIET_HOURS` env var; morning digest flushes held notifications. Dedup by key within batch window. (6) Conversation context uses single SQLite table `telegram_sessions` (one row per chat). Sliding window of 10 turns, 500 chars each, 5000-char prompt budget. 30-min inactivity gap creates new session. Context injected into orchestrator system prompt only when ≥2 turns exist. Undo support for reversible actions (task_done, task_snooze, proposal_reject) within 5-minute window. (7) Five implementation phases: Phase 1 Formatting + Phase 2 Context + Phase 5 Notifications are parallelizable (3-4h each). Phase 3 Routing depends on Phase 2. Phase 4 Dashboard depends on Phase 1. With full parallelization: 8-10 hours total. Four new modules (~830 lines), six modified files (~345 lines). Decision written to `.squad/decisions/inbox/neo-m4-architecture.md`.

### M3 Sleep-Time Learning — shipped (2026-03-24)

- M3 architecture is now implemented as a 02:00 daemon-driven overnight cycle with five phases, three new tables, and zero new tools.
- Tank shipped the execution work and restarted the daemon; the architecture note was merged into decisions.
- This closes the gap between the sleep-time learning spec and the running overnight pipeline.

### M3 Sleep-Time Learning architecture (2026-03-24)

- Five-phase overnight cycle: memory consolidation, connection discovery, tomorrow prep, vault consolidation, overnight report.
- Idempotent and non-destructive; phase failures are isolated and the overall cycle can complete partially.
- State surfaces through `overnight_cycle_runs`, `connection_insights`, `tomorrow_prep`, and `max_state.overnight_report`.

### M2 Relationship Intelligence architecture (2026-03-24)

- Two new tables, four relationship modules, and one new tool (`get_relationship_health`) defined the scoped M2 rollout.
- The design stays low-friction by extending existing surfaces instead of widening the tool budget.
- M2 continues to underpin the relationship-aware context used by M3 tomorrow prep and vault consolidation.

### M1 Remembering Machine architecture (2026-03-24)

- Tier 1 core context is still assembled dynamically from SQLite.
- Recall frequency, session reflections, and cached core-context refresh remain the base memory layer.
- M1 remains the foundation that M2 and M3 build on.

### M4 Telegram Control Center — shipped (2026-03-24)

- M4 architecture was merged into decisions, and Tank shipped the implementation as commit `15483d3` with the daemon restarted.
- Telegram now has the control-center path for command routing, formatted cards, dashboards, notification batching, and session context.

### Comprehensive README rewrite (2026-03-25)

- Replaced the bare-bones install-only README with a 340-line comprehensive document covering: hero pitch, 11 key capabilities, architecture diagram, install/quick start, configuration reference, Telegram commands table (20 commands), CLI/TUI commands, full workflow schedule table (15 workflows), autopilot modes, trust model, skills system, development guide with source layout, and project status with M1-M6 milestones.
- Research-first approach: read ARCHITECTURE_ANALYSIS.md, status.md, BOOT_SEQUENCE.md, package.json, daemon.ts, system-message.ts, scheduler/index.ts, telegram/bot.ts, and browsed all src/ subdirectories before writing.
- Style: concrete and scannable, not promotional. Written for a developer evaluating or onboarding.

### ACP & Session Flooding Analysis (2025-07-30)

- Investigated whether Max is flooding Copilot SDK sessions. Conclusion: no. The orchestrator uses a single persistent session with `infiniteSessions` compaction. Workers are ephemeral and correctly destroyed. WorkIQ priming has a 10-minute cooldown.
- Mapped the full session topology: 1 persistent orchestrator, 1 persistent classifier, ephemeral WorkIQ prime sessions (~6/hour max), ephemeral worker sessions on demand.
- Counted ~25-40 orchestrator turns/day from 10 LLM-dispatched workflows + worker completions + user messages. 5 native workflows bypass the LLM entirely.
- Tool count at 78 native + 30 MCP = ~108 per orchestrator session, 20 tools under the 128 API cap.
- System message is ~29KB static + dynamic core context and memory — roughly 8-12K tokens per session creation.
- Identified quick wins: short-circuit empty workflows before LLM dispatch, trim the Tool Usage section out of the system prompt, lengthen health check interval.
- Researched both ACPs: Agent Client Protocol (Copilot CLI already implements this) and Agent Communication Protocol (IBM/Linux Foundation agent-to-agent standard). Neither is suitable as an immediate replacement for Max's internal session multiplexing.
- Confirmed the specialist registry (`SpecialistTransport = "copilot-session"`) is correctly shaped for future ACP transport extension without registry rewrites.
- Recommended against ACP adoption for specialist coordination — premature until the protocol adds agent-to-agent delegation primitives. The transport abstraction is already in place.
- Full analysis written to `docs/acp-session-analysis.md`, decision to `.squad/decisions/inbox/neo-acp-analysis.md`.

📌 Meeting Notes Workflow design produced (2026-03-25): Analyzed 7 days of user daily notes and the full meeting note pipeline. Key finding: the user writes all meeting notes under `## Meetings` in the daily note — never uses the standalone `.md` files Max creates via `meeting-notes.ts`. Designed a two-phase integration: (1) Morning daily note prep at 07:15 — a new native function `src/obsidian/daily-note-prep.ts` that reads calendar events, resolves attendees to wikilinks, builds context/prep lines from `buildMeetingPacket()` data, and populates `### HH:MM — Subject` placeholder sections with empty `#### Notes`, `#### Action Items`, `#### Decisions` sub-sections. (2) Overnight post-processing — a new phase `daily_note_processing` in the overnight cycle that parses user-written meeting notes, extracts action items (→ Todoist proposals via proposal queue), records decisions, adds people wikilinks, links projects, and updates relationship health. Zero new tools, zero new tables, zero new npm deps. Both run as native TypeScript (LLM bypass). Parser handles the user's varied formatting (bold, wikilink, or plain meeting headers; mixed German/English; inconsistent sub-section labels). Standalone meeting notes (`meeting-note-sync`) gradually deprecated. Six files modified/created, estimated 20-26h. Decision written to `.squad/decisions/inbox/neo-meeting-notes.md`, full design at `docs/meeting-notes-workflow.md`.
