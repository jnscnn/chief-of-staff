# Tank — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Automation Engineer
- **Joined:** 2026-03-20T23:15:25.040Z
- **Summary:** Recent work shipped M2 relationship intelligence, M3 overnight learning, Telegram/operator refinements, and scheduler/daemon hardening. Keep the record focused on shipped batches, daemon integration, and follow-on consolidation polish.

## Learnings

<!-- Append learnings below -->

### Edge session reliability hardening (2026-07-30)
- Headless Edge processes spawned by the edge-headless-session skill script leak when runs fail or the script doesn't clean up. Added `cleanupOrphanedEdgeProcesses()` in `src/graph/edge-session.ts` that runs at the START of every `fetchGraphDataViaEdge()` call — kills msedge.exe processes with no MainWindowHandle (headless) using `execSync` + PowerShell. Best-effort with try/catch so it never blocks the actual fetch.
- The `notifyGraphAuthFailure()` in `src/graph/index.ts` was sending Telegram alerts on the FIRST edge-session failure, but edge-session mode has a startup race where the first attempt sometimes fails and the retry succeeds. Added `graphConsecutiveFailures` counter — Telegram notification only fires after 2+ consecutive failures. Counter resets to 0 on any successful auth path (PKCE or edge-session).
- Pattern: daemon-spawned child processes (especially browsers) need explicit orphan cleanup because Node's `execFile` doesn't guarantee child-of-child cleanup on timeout/crash. Always kill before spawning, not just after.

### Edge Session auth fallback for Graph module (2026-07-29)
- Conditional Access policies on the Microsoft tenant block ALL OAuth flows for Calendar/Mail scopes. PKCE, device code, admin consent, and Graph PowerShell all fail with "You don't have access to this" after successful authentication.
- The Playwright/headless-browser integration existed only at the **worker/specialist level** (followup-email-review specialist, system-message headless policy, mcp-config headless detection). No browser-based fallback existed at the Graph data-fetch level (`src/graph/index.ts`, `src/graph/auth.ts`).
- Added `src/graph/edge-session.ts` — a CDP-based module that launches headless Edge with the user's profile, navigates to OWA, and calls Outlook REST API v2.0 from within the authenticated page context using `fetch()`. Uses Node 24's global WebSocket for CDP communication.
- The edge-session path provides READ data (calendar + mail) only. Write operations (createDraft, etc.) still require PKCE tokens and are handled at the specialist/worker level.
- Wired three-layer auth into `runGraphRefresh()`: try PKCE first, fall back to edge-session. Controlled via `GRAPH_AUTH_MODE` env var (`pkce`, `edge-session`, `auto`). Updated `graphConfig.isConfigured` so `edge-session` mode works without GRAPH_CLIENT_ID.
- Outlook REST API v2.0 (`/api/v2.0/`) uses PascalCase properties (Id, Subject, Start.DateTime) while Graph API uses camelCase. The transform layer handles both conventions.
- Profile lock risk: if the user's Edge is already running, headless Edge may fail to start. The error message guides the user to close Edge or customize EDGE_USER_DATA_DIR.

### Graph PKCE scope / consent investigation (2026-03-24)
- `src/graph/auth.ts` already had `scope` in both the authorize URL and token-exchange body by the time of investigation, and the compiled `dist/graph/auth.js` also contained those values, so this was not a stale-build-only issue.
- The safer token POST shape for Node fetch here is to pass the `URLSearchParams` object directly as the request body rather than `body.toString()`, while keeping `Content-Type: application/x-www-form-urlencoded`; this preserves canonical form encoding for the `/oauth2/v2.0/token` call.
- Live repro against tenant app `8f915922-2813-4edc-9460-0c9ee507fda8` showed the authorize step is currently blocked by **Need admin approval** before any code callback occurs, so end-to-end interactive login cannot succeed until Entra consent is granted even though the requested Graph scopes are present in app registration.

### .env preservation fix in setup.ts (2026-07-29)
- `max setup` was silently destroying user-added .env keys (GRAPH_CLIENT_ID, GRAPH_TENANT_ID, OBSIDIAN_VAULT_PATH, CHIEF_OF_STAFF_INBOX_AUTO_FLAG, etc.) by rebuilding the file from only the four keys setup manages.
- Fixed by defining a managed-key set (TELEGRAM_BOT_TOKEN, AUTHORIZED_USER_ID, API_PORT, COPILOT_MODEL), merging updates into the existing parsed record, and writing all keys back — managed first, then preserved user keys.
- The `existing` object already contained all parsed keys from the file; the old code simply ignored them at write time.
- Graph API keys (GRAPH_CLIENT_ID, GRAPH_TENANT_ID) and graph_tokens DB rows were already empty at time of fix — user needs to re-run `max graph-login` and re-add GRAPH_CLIENT_ID/GRAPH_TENANT_ID to ~/.max/.env manually.

### Native workflow API bypass+ double-execution fix (2026-07-29)
- Fixed `src/api/server.ts` POST `/workflows/:slug/run` — added native bypass cases for `graph-refresh`, `health-refresh`, `people-notes-sync`, and `vault-health-check` so they call their native functions directly instead of falling through to the LLM orchestrator (which fails because workers lack Graph API tools). Modeled after the existing `overnight-consolidation` bypass.
- Fixed double-execution of graph-refresh by removing `startGraphRefreshLoop()` from `src/daemon.ts`. The scheduler already handles graph-refresh via `runScheduledWorkflowWithHealing`, so the standalone interval loop was redundant. Cleaned up the now-unused import; kept `stopGraphRefreshLoop` for shutdown safety and left the function definition in `graph/index.ts` intact.
- Pattern: native workflows (those that call native TypeScript functions rather than LLM-orchestrated prompts) must be bypassed in BOTH the scheduler path (`daemon.ts:runScheduledWorkflowWithHealing`) AND the API path (`server.ts:POST /workflows/:slug/run`).

### M6 Batch 1— Intelligence engine core (2026-03-24)
- Added durable intelligence storage in `src/store/db.ts` with `health_snapshots` for time-series workstream/work-pulse scoring and `feedback_log` for learning-loop feedback capture, both indexed for daily lookups.
- Created `src/intelligence/` with workstream health scoring, work pulse computation and caching, compound risk detection, and feedback aggregation so Neo can quantify drift, explain pulse trends, and persist reusable risk insights without touching Batch 2 surfaces.

### M6 Batch 2 — Overnight + surfaces + adaptive briefing (2026-03-24)
- Added an `intelligence_synthesis` overnight phase that rescrores active workstreams, refreshes the cached work pulse, persists compound risks into `connection_insights`, and carries the new phase through overnight status/reporting surfaces.
- The morning brief now derives a richer `getDayProfile()`, opens with work pulse, injects the top unsurfaced compound risks, marks surfaced risks in SQLite, and shifts emphasis for heavy vs. light days without changing the existing briefing contract.
- Browser and Telegram surfaces now expose work pulse and workstream trend signal directly: the dashboard rail carries a pulse badge plus Today risk cards and Context sparklines, while `/status` and the Telegram dashboard now show pulse/trend plus health summaries.
- Proposal approvals and rejections now write `feedback_log` entries from both Telegram and the dashboard API path, so the learning loop can aggregate real operator decisions across surfaces.

### M5 Batch 1 — Today panel, dashboard SSE, context panel (2026-03-24)
- Added a dedicated `/stream/dashboard` SSE channel plus a shared dashboard-event bus. Proposal/workflow/calendar/contact/commitment updates now fan out as structured live payloads for the browser dashboard without disturbing the existing chat stream.
- Extended the dashboard with `Today` and `Context` views. Today now renders calendar timeline, next-up prep, briefing replay, overnight activity, and embedded executive pulse; Context now surfaces workstreams, due tasks, risk flags, people radar, and Obsidian quick-linking from existing data sources.
- Renamed the rail’s Stakeholders surface to People while keeping the existing people-memory APIs in place behind the new navigation label.

### M5 Batch 2 — People panel, enhanced proposals, keyboard layer (2026-03-24)
- Expanded the browser dashboard payload with `people`, decision-history, and per-proposal linked entities. People now has a dedicated radar built from `computeAllHealthScores()`, filtered contact list metadata, and an on-demand `/dashboard/people/:id` detail endpoint that surfaces signal breakdowns, interaction history, commitments, and trend charts from SQLite.
- Upgraded the Decisions surface with inline entity context, inline reject-reason capture, and a recent decision-history rail while keeping SSE-driven queue updates intact.
- Added keyboard-first polish: `Ctrl+K` or `/` opens a command palette across contacts/workstreams/proposals, `1-7` switches views, `n` stages next-meeting prep, `r` refreshes, and `j/k/a/r/e` drive proposal triage without touching the mouse.

### M5 Calm Command Center shipped (2026-03-24)
- Neo's Calm Command Center architecture was merged and the shipped implementation landed as commit `79e6874`.
- The dashboard now ships with Today, Context, People, proposal keyboard navigation, and live SSE updates.

### M6 Decision Intelligence complete (2026-03-24)
- Tank shipped the M6 intelligence engine core plus overnight phase, surfaces, adaptive briefing, and feedback wiring as commit `1bd9e6a`.
- Validation finished with 525 tests passing and 0 failing, then the daemon was restarted.
- ROADMAP COMPLETE recorded.

### M4 Batch 2 — Dashboard Surface & Notification Queue (2026-03-24)
- Implemented `dashboard-surface.ts` with 4-tab inline keyboard UI (today/people/tasks/health). Tab callbacks use `dash:tab:{tab}:{page}` pattern; refresh uses `dash:refresh:{tab}:{page}`. Active tab wrapped in `[brackets]`.
- Notification queue (`notification-queue.ts`) with urgent/normal/info priority tiers. Urgent bypasses quiet hours; normal batches every 15 min; info batches hourly. Dedup by `dedupKey` replaces older queued item. Morning digest flushes at quiet-hours-end.
- Wired `queueNotification` into orchestrator/daemon proactive sends; restart/back-online remain immediate.
- `TELEGRAM_QUIET_HOURS=HH:MM-HH:MM` env var added to config (default 23:00–07:00).

### M4 Batch 1 — Rich cards, conversation context, intent routing (2026-03-24)

- Extended `src/telegram/formatter.ts` with typed card templates/sections, standardized Telegram emoji constants, progress-bar rendering, compact/detail toggles, collapsible section callbacks, and in-memory rendered-card tracking so callbacks can edit existing cards in place.
- Added `src/telegram/conversation-context.ts` plus `telegram_sessions` schema support in `src/store/db.ts`, giving Telegram chats a 30-minute sliding session with persisted recent turns, prompt-injection formatting, and 5-minute last-action tracking for undo-capable interactions.
- Added `src/telegram/intent-router.ts` and wired `src/telegram/bot.ts`/`src/telegram/fast-path.ts` so natural-language Telegram messages can fast-path to local relationship, today, tasks, proposals, and status surfaces before falling back to the orchestrator, while follow-ups and meeting-prep asks now carry recent conversation context forward.

### M3 Batch 2 — Tomorrow prep + connection discovery (2026-03-24)

- Added `src/overnight/connection-discoverer.ts` to derive topic bridges, recurring person clusters, shared-workstream dependency signals, and health-plus-overdue relationship risks from SQLite-only overnight reads, with 14-day duplicate suppression before insert into `connection_insights`.
- Added `src/overnight/tomorrow-prep.ts` to read the cached 7-day calendar payload, precompute attendee briefing JSON, concise context notes, and per-meeting risk flags, then UPSERT results into `tomorrow_prep` while pruning stale prep rows.
- Wired Batch 2 into `src/overnight/orchestrator.ts` and the overnight barrel so phases 2 and 3 now execute for real instead of returning `skipped`, and phase stats now surface discovery counts plus tomorrow-prep coverage.

### M3 Batch 3+4 — Vault consolidation, overnight report, scheduler wiring (2026-03-24)

- Added `src/overnight/vault-consolidator.ts` to scan recent vault notes, surface missing wikilinks/orphaned notes as `connection_insights`, and push today's interaction recency into matching `50 People` notes through the existing people-notes module.
- Added `src/overnight/overnight-report.ts` so the cycle now writes a Markdown overnight summary back into both `overnight_cycle_runs.summary` and `max_state.overnight_report`, giving the morning brief a cached summary instead of recomputing overnight findings live.
- Wired `overnight-consolidation` into the scheduler, daemon, and manual workflow path so the 02:00 cycle runs without the LLM orchestrator, still shows up in workflow observability, and falls back to the maintenance loop if the daemon comes up during the 02:00 hour.

### M3 Batch 1 — Overnight foundation (2026-03-24)

- Added overnight schema support in `src/store/db.ts` for cycle runs, connection insights, tomorrow prep, and idempotent ALTER-based consolidation columns on `session_reflections` and `memory_promotions`.
- `src/overnight/orchestrator.ts` treats not-yet-built Batch 2/3 phases as explicit `skipped` results and reports the overall cycle as `partial` unless every phase completes, preserving idempotency and per-phase observability without pretending later modules exist.
- `src/overnight/memory-consolidator.ts` extends recall-frequency promotion with a 24-hour recency boost, stale-promotion review, conservative duplicate merging via normalized Levenshtein, and reflection clustering that promotes the highest-confidence existing reflection content without LLM rewriting.

### M2 Batch 4 — Weekly review delta, meeting prep health polish, live cutover (2026-03-24)

- `buildWeeklyReviewDraftPrompt()` now injects a precomputed `## 🫂 Relationship Movement This Week` block only when there are strengthened, weakened, or newly created contacts; strengthened/weakened entries carry lightweight context from recent interaction and commitment signals.
- `getWeeklyRelationshipDelta()` now treats `newContacts` as current-workweek additions, not a rolling 7-day window, so Friday review movement matches the weekly cadence instead of drifting by time of day.
- Meeting prep now enriches attendee context with `Health: {score}/100 {trend_emoji}`, and meeting packets defensively preserve attendee `healthScore` even when the contact row has not yet been hydrated by a fresh scheduler run.

### M2 Batch 3 — Integration hooks, relationship tool, scheduler wiring (2026-03-23)

- `recordDecision()`, `recordCommitment()`, `fulfillCommitment()`, and `upsertContact()` now emit best-effort `logInteraction()` hooks; the `upsertContact()` mention hook only fires on existing-email updates when `last_interaction` actually changes.
- Relationship scheduler wiring is split between direct daily jobs (`health-refresh` at 07:00, `people-notes-sync` at 07:15) and the daemon maintenance loop, which now sends commitment/staleness Telegram pushes and records the corresponding `push_events` dedup entries on send.
- `buildMorningBriefPrompt()` now regenerates at trigger time for scheduled runs so People Radar, overdue commitment escalation, and current relationship-risk context are fresh instead of being frozen at scheduler startup.

### Condensed earlier learnings

- M2.1a added the relationship-health schema, scoring engine, and people-note frontmatter module.
- M2.2/M2.5 added staleness alerts, commitment nudges, and Telegram suppression.
- Workflow healing hardened retries, proposal expiry, zombie reaping, and workflow health reporting.
- Earlier planning covered stakeholder-memory capture, meeting packets, Telegram expansion, task-sync closure, OS-layer sequencing, and the R1 failover/health-scorecard work.

### M4 Telegram Control Center — shipped (2026-03-24)

- Delivered the two-batch M4 implementation: formatter/context/intent router first, then dashboard/notification queue.
- Shipped commit `15483d3` and restarted the daemon after cutover.

### Telegram command menu registration (2026-07-29)
- Added `bot.api.setMyCommands()` call in `startBot()` (src/telegram/bot.ts) so Telegram's `/` command menu shows all 18 commands matching the `/help` handler output.
- The call is made before `bot.start()` with a `.catch()` wrapper so a failed registration doesn't prevent the bot from starting.
- `setMyCommands` is a one-time API call that persists on Telegram's side until explicitly changed.

### Daily note meeting prep & overnight post-processing (2026-03-25)
- Implemented Neo's meeting-notes-workflow spec: two new modules in `src/obsidian/`.
- `daily-meeting-prep.ts` — reads cached calendar events, filters out all-day/cancelled events, resolves attendee wikilinks via `resolvePersonNotePath()`, and populates the daily note `## Meetings` section with structured `### HH:MM — Subject` placeholders. Never overwrites user content; only appends placeholders for new meetings. Creates the daily note from template if missing.
- `meeting-postprocess.ts` — parses the `## Meetings` section to extract `#### Action Items` (checkbox lines), `#### Decisions`, and attendee names. Returns structured `MeetingPostProcessResult` for downstream processing (Todoist, relationship scoring). Supports both `**Attendees:**` and `**Teilnehmer:**` patterns.
- Wired `daily-meeting-prep` as a native-bypass workflow in both `daemon.ts` and `server.ts` (following the established pattern for `graph-refresh`, `vault-health-check`, etc.). Added scheduler seed at 07:15 daily.
- Added `daily_note_processing` as a new overnight phase in `src/overnight/orchestrator.ts` and `types.ts`, slotted after `vault_consolidation` and before `report`. 3-minute time budget.
- Pattern: daily note section parsing uses line-based H2/H3 boundary detection — `## Meetings` to next `## ` is the section, `### ` within it starts meeting blocks. This is resilient to the user's mixed German/English content.
