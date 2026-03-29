# Tank — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Automation Engineer
- **Joined:** 2026-03-20T23:15:25.040Z
- **Summary:** Recent work shipped M2 relationship intelligence, M3 overnight learning, Telegram/operator refinements, and scheduler/daemon hardening. Keep the record focused on shipped batches, daemon integration, and follow-on consolidation polish.

## Learnings

<!-- Append learnings below -->

### Remaining SOP wiring in system message (2026-03-25)
- `src/copilot/system-message.ts` keeps the operational playbook easiest to maintain as separate template blocks inserted in order within the final return string. Adding new SOPs as dedicated constants right after prioritization avoids burying policy inside one giant literal and makes future prompt diffs safer.
- The fastest low-risk way to extend Max's behavior here was prompt-layer wiring only: meeting, task, escalation, and writing guidance now sit beside prioritization and communication classification without touching runtime workflow code.

### Prioritization + weekly review wiring (2026-07-30)
- The cleanest way to make the prioritization SOP show up across dashboard tasks, stale-work nudges, and future workflow surfaces is a shared scoring utility rather than prompt-only text. A small heuristic scorer in `src/intelligence/prioritization.ts` can reuse the same banding everywhere even when the underlying artifacts are tasks, commitments, or pending proposals.
- The safest way to add a scheduled workflow that needs both LLM output and native post-processing is to let `runScheduledWorkflow()` return the finalized text while optionally suppressing automatic completion/notification. That lets a native handler in `daemon.ts` / `api/server.ts` persist the side effect first (here: write to the daily note) and only then mark the workflow complete and send Telegram.

### Telegram noise suppression hardening (2026-03-25)
- The calmest fix point for proactive Telegram spam is the send path itself, not just scheduler prompts. Adding a policy gate in `src/telegram/` lets Max suppress low-value chatter (`context refresh complete`, `graph cache updated`, restart/online pings) and enforce a repo-level daily budget even when messages arrive through different code paths.
- `max_state` is enough for durable daily message budgeting. Persisting `{ date, count }` under one key gives an automatic midnight reset without adding a new table, while still surviving daemon restarts.
- Workflow-burst dedup belongs in `src/scheduler/index.ts` alongside timer coordination. A per-slug `lastRunTimestamps` map checked before each trigger is the simplest in-process guard against the 6-run burst pattern.
- Queue-level filtering and send-level filtering should both exist. Filtering in `notification-queue.ts` keeps non-actionable summaries out of the batcher, and a second policy check in `sendProactiveMessageWithMeta()` catches direct sends like restart pings and Graph alerts.

### Daily action review RLHF-lite loop (2026-07-30)
- The cleanest place to persist operator corrections is a dedicated action-verdict table plus a mirror into `session_reflections` as `judgment`. That keeps the raw audit trail queryable while making daily corrections show up in core context immediately with no second memory pipeline.
- Telegram reply-based review flows need a lightweight message-to-item bridge. Reusing `max_state` for the pending review bundle (`messageId + actionIds`) is enough for a single daily review loop without inventing another table or callback system.

### Autonomy boundary inversion fix (2026-07-30)
- The real autonomy boundary for Outlook lives in two places, not one: `src/copilot/system-message.ts` decides what the LLM believes is autonomous, and `get_calendar_events` / other tool outputs in `src/copilot/tools.ts` decide whether it can actually see the signals needed to follow that policy. Prompt-only changes were not enough for meeting-note attendance gating because the calendar tool was hiding Jonas's RSVP status.
- Meeting-note attendance needed event-level response data, not just attendee names. Adding `responseStatus` to `CalendarEvent`/`CalendarAttendee` in `src/graph/calendar.ts` plus the Edge-session transform in `src/graph/edge-session.ts` made the signal available both to cached Graph reads and the OWA fallback path.

### Attendee scoping + Edge retry hardening (2026-07-30)
- Large meeting rosters were leaking into three places at once: Telegram meeting-prep nudges, post-meeting workflow prompts, and LLM calendar context via `get_calendar_events`. The durable fix was a shared attendee-scoping utility in `src/graph/attendee-scoping.ts`, not one-off truncation in each surface.
- The right large-meeting heuristic here is: keep organizer + known contacts + manager/direct-report chain people, drop rooms/distribution lists, and suppress unknown externals for 16+ attendee meetings. For 100+ attendee meetings, collapse to `Large meeting (N attendees)` plus only a handful of key names.
- `context-refresh` needed prompt-level guardrails too. Without updating `buildContextRefreshPrompt()` and the work-context guidance in `system-message.ts` / `upsert_contact`, the LLM would keep re-populating noisy contacts even if user-facing messages were capped.
- The safest place to absorb transient Edge CDP startup failures is `fetchGraphDataViaEdge()` in `src/graph/edge-session.ts`. Retrying there after orphan cleanup and a 5-second wait prevents `graphConsecutiveFailures` from incrementing on a first-pass timeout and keeps Telegram alarms reserved for real consecutive failures.

### Critical task staleness + missed-email fix (2026-03-25)
- The stale-task bug was a reconciliation gap, not just a dashboard bug. Max needed to feed fresh calendar/mail state back into Todoist entity metadata right after Graph refresh, otherwise the same ghost tasks kept resurfacing in every surface that reads `entity_catalog`.
- `entity_catalog` already stores enough linkage to do this deterministically: Todoist task metadata carries `primarySourceEntityId` / `supportingSourceEntityIdsJson`, while linked email and meeting entities carry `sourceId`, `threadId`, `startAt`, and `endAt` in metadata.
- Any stale-task SQL that only checks `managedBy=max` and `scopeClass=managed` is incomplete. It must also exclude `isCompleted` and `isArchived`, or locally resolved tasks will continue to show up in core context and stale-work nudges.
- A 24-hour mail cache is too short for Monday morning and weekend recovery. A 7-day lookback with explicit high-importance retention is the right default so missed priority mail can still surface without requiring the user to have opened Outlook the same day.

### E1 M365 Copilot headless feasibility spike (2026-07-30)
- M365 Copilot is fully accessible via headless Edge using the OneAuth WebView2 profile. The working URL is `https://www.microsoft365.com/chat` which redirects to `m365.cloud.microsoft/chat?fromCode=CsrToSSR`. Direct navigation to `m365.cloud.microsoft/chat` triggers an OAuth flow the headless profile can't complete. `copilot.microsoft.com` is geo-restricted.
- The chat input is a `<span id="m365-chat-editor-target-element" contenteditable="true">`. React contenteditable requires `document.execCommand("insertText", false, text)` — direct `textContent` assignment is overwritten by React reconciliation. Regular `dispatchEvent(new Event("input"))` also doesn't work.
- The Send button (`button[aria-label="Send"]`) only appears after text is entered in the input. Must poll for it after typing.
- Responses render in `<div role="article">` elements. User messages start with "You said:", Copilot responses start with "Copilot said:". Streaming completion can be detected by polling text length for stabilization (2+ consecutive stable reads at 2s intervals).
- M365 Copilot in Work mode has access to Calendar, Email, Teams Chats, Teams Channels, Files (OneDrive/SharePoint), People, and Sites — exactly the data Max can't access via Graph API due to Conditional Access policies.
- End-to-end test confirmed: typed "What meetings do I have today?", got back 13 real calendar meetings with times, titles, and organizer names. ~6 second latency from send to stable response.
- Full spike report at `docs/e1-copilot-headless-spike.md`. Recommendation: proceed to E2 (build `copilot-bridge.ts` module).

### C5 Proactive aging commitment reminders (2026-07-30)
- Added `aging-reminders` as a native scheduled workflow (no LLM call). Registered in `buildDefaultWorkflows()` with `scheduleKind: "daily"` at 15:00, since the scheduler has no day-of-week field. The Wed/Fri gate is enforced in the daemon handler via `new Date().getDay()` check (3=Wed, 5=Fri). Non-target days complete with a "Skipped" summary.
- The workflow reads `stale_work_summary` from `max_state` (persisted by C3 overnight + C4 context-refresh), parses it as `StaleWorkSummary`, and formats a coworker-tone Telegram nudge via `sendProactiveMessage()`. If nothing is stale, it skips silently (no "all clear" spam).
- Native workflow bypass added in both `daemon.ts` (scheduler path) and `api/server.ts` (manual trigger path), following the established decision that native workflows must be handled in both execution paths. The API path intentionally skips the day-of-week gate so manual triggers always run.
- Pattern: when a workflow needs day-of-week scheduling but the scheduler only supports `daily`/`interval`, register as daily and gate on day-of-week inside the native handler. This avoids extending the `ScheduledWorkflowSeed` schema for a single use case.
- The `formatAgingReminder()` helper is duplicated across daemon.ts and server.ts (as `formatAgingReminderForApi`). Both produce identical output. If more native workflows need formatting, consider extracting to a shared utility.

### C3 Overnight stale work detection phase (2026-07-30)
- Added `stale_work_detection` as the 4th phase in the overnight cycle (after `intelligence_synthesis`, before `tomorrow_prep`). This ensures stale work data is available for tomorrow prep and the overnight report.
- Created `src/overnight/stale-work-detector.ts` — a pure query-and-persist module with zero LLM calls. Queries three data sources: (1) overdue commitments via `getCommitments()`, (2) stale Todoist managed tasks via `entity_catalog` SQL with `json_extract` filtering, (3) aging proposals via `listAutomationProposals("pending")`.
- Persists results to `max_state` key `stale_work_summary` as a JSON object with `detectedAt`, counts, and a human-readable `summary` field. Uses `setState()` from `src/store/db.ts` which does `INSERT OR REPLACE INTO max_state`.
- The `OvernightPhase` union type in `types.ts` must be updated in three places when adding a new phase: the type itself, `PHASE_TIME_BUDGETS_MS`, and the `createSkippedPhases()` function in the orchestrator.
- Time budget set to 1 minute — this phase runs pure SQLite queries with no external API calls, so it should complete in seconds. All other phases have budgets of 2–8 minutes.
- The detector reuses the same query patterns already established in `core-context.ts:buildPendingWorkSection()` but with higher limits (20 vs 5 for commitments, 20 vs 5 for tasks) and richer detail in the persisted summary.

### C4 Context refresh stale Todoist tasks (2026-07-30)
- Created `src/store/stale-work.ts` with `scanAndPersistStaleWork()` — a reusable native function that queries stale managed Todoist tasks (7+ days no activity), overdue commitments, and aging proposals (48h+), then persists the result to `max_state` key `stale_work_summary` as structured JSON.
- The entity_catalog query pattern mirrors C1's `buildPendingWorkSection()` in `core-context.ts`: `json_extract(metadata_json, '$.managedBy') = 'max' AND json_extract(metadata_json, '$.scopeClass') = 'managed' AND updated_at < ?` with 7-day threshold.
- Wired as a native pre-step in `context-refresh` workflow: both `daemon.ts` (scheduler path) and `server.ts` (API path) now intercept `context-refresh`, run the native stale scan, then continue with the existing LLM workflow for contact/workstream refresh. This follows the decision that native workflows must be bypassed in both execution paths.
- The function is designed to be reusable by C3 (overnight stale_work_detection phase) — same key, same schema, so there's a single source of truth for stale work data.
- Pattern: hybrid workflows (native pre-step + LLM) add a specific `else if` branch in the daemon/server that runs the native code first, then calls `runScheduledWorkflow` for the LLM part. The native step is best-effort in server.ts (try/catch) so a scan failure doesn't block the LLM refresh.

### C2 Morning briefing "Still open from last week" (2026-07-30)
- The morning briefing prompt is built by `buildMorningBriefPrompt()` in `src/scheduler/index.ts`. It assembles precomputed data sections (overdue commitments, people radar, compound risks, work pulse) and LLM tool-call instructions into a single prompt string.
- Precomputed sections (queried at prompt-build time from SQLite) are injected as markdown blocks with instructions like "Use this block in section X". LLM tool-call instructions tell the model to call tools at runtime for dynamic data. Both patterns coexist in the same prompt.
- Added `getAgingCommitmentsSection()` in `commitment-watchdog.ts` — queries commitments open/overdue for 7+ days using the existing `created_at` column, hydrates with contact/account names, and formats as a markdown list sorted oldest-first.
- The "Still open from last week" sub-section lives inside `Open items` and combines precomputed aging commitments with a runtime `scan_actionable_tasks` call for stale Todoist tasks. This keeps commitment data fast (SQLite) while Todoist staleness uses the existing tool.
- Pattern: when adding a new data dimension to the morning briefing, add a precomputed section helper in the appropriate module, import it in `scheduler/index.ts`, compute it alongside existing sections, and inject it with an instruction line. Then add a separate prompt instruction line for LLM-side tool calls.

### Autonomy calibration A1–A6 (2026-07-30)
- Autonomy boundaries live in three files: `src/config.ts` (scope defaults), `src/copilot/system-message.ts` (prompt language), and `src/copilot/tools.ts` (tool descriptions that guide the LLM).
- The LLM decides whether to stage a proposal based on system message instructions and tool descriptions — the `prepare_*_write_proposal` tools only prepare payloads, they don't enforce gating. So changing the gating behavior is primarily a prompt-engineering task, not a code-logic task.
- Config scopes propagate into the system message via template literals, so changing defaults in `config.ts` automatically updates what the LLM sees. No separate sync step needed.
- Todoist autonomous scopes expanded: `hygiene` → `hygiene, task_creation, task_update, task_comment, task_completion_managed`. Proposal-required scopes changed from `major_changes` → `task_completion_user, task_deletion`. Task deletion is NEVER autonomous per user directive.
- Obsidian approved collections expanded: `inbox, daily-notes` → `inbox, daily-notes, projects, areas, people, resources`. This lets meeting notes, person notes, and project updates write directly without proposals.
- The "done" reporting pattern ("I did X") vs. the "approval" pattern ("Should I do X?") is enforced purely through system message language. Added explicit examples of each to make the distinction clear.
- Internal email follow-up drafts (same-org, reply context) are now instructed as auto-approve, while external emails remain gated. This is a prompt-level distinction — no code logic gates internal vs. external.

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

### C1 — Pending Work section in core context (2026-07-30)
- Added 7th section "Pending Work" to `buildCoreContextSnapshot()` in `src/memory/core-context.ts` with a 200-token budget.
- Three data sources: (1) overdue commitments via `getCommitments()` from `src/store/stakeholder-memory.ts`, (2) stale Todoist managed tasks via raw SQL on `entity_catalog` with `json_extract` to filter `managedBy=max` and `scopeClass=managed` with `updated_at < 7 days ago`, (3) aging pending proposals via `listAutomationProposals("pending")` filtered to `createdAt < 48h ago`.
- `getCommitments()` auto-marks open commitments with past deadlines as `status='overdue'` via an UPDATE before SELECT, so querying `status='overdue'` after that call catches them. Queried both `overdue` and `open` with past deadline to be safe, then deduplicated by `id`.
- The `CoreContextSnapshot["sections"]` interface now includes `pendingWork: string`. The `CoreContextBlock` in `tiered-memory.ts` uses its own separate 3-field interface and is unaffected.
- Section renders counts + top items for each category, capped at 3 overdue commitments, 2 stale tasks, 2 aging proposals. When nothing is pending, a single "all clear" line keeps the section minimal.

### Demo memory stack bring-up (2026-03-24)
- QMD 2.0.1 uses `qmd collection add` and `qmd context add qmd://<collection>/ ...` rather than the older shorthand examples. For Jonas's work vault, the required demo collections are `inbox`, `daily-notes`, `projects`, `areas`, `reference`, `people`, and `archive`.
- `qmd embed` completed successfully after indexing the vault and the HTTP daemon came up cleanly on `localhost:8181`; `qmd status` is the fastest verification because it reports both document/vector counts and `MCP: running (PID ...)`.
- `~/.max/.env` needed `OBSIDIAN_VAULT_PATH=G:\My Drive\2 Work\Obsidian\jc-microsoft` appended without disturbing existing keys. `~/.copilot/mcp-config.json` also needed an explicit `workiq` entry using `C:\Program Files\nodejs\npx.cmd -y @microsoft/workiq mcp`, even though a plugin-provided WorkIQ config already existed.
- After restarting Max, the API port was not immediately ready at the first 3-second check even though the daemon process had started. A follow-up status probe succeeded once orchestrator session creation finished, with `/status` returning `{\"status\":\"ok\",\"workers\":[]}`.

### Runtime audit findings (2026-03-25)
- Background workflow noise in Max is a two-part systems problem: the live DB showed repeated 6-run bursts for `graph-refresh`, `inbox-delta`, `task-sync`, `daily-summary`, and `aging-reminders`, and the notification pipeline forwards most scheduled workflow terminal text to Telegram unless it matches a very short no-delta allowlist. Prompt text like “internal status only” does not make a workflow silent if `runScheduledWorkflow()` still calls proactive notify.
- The clearest autonomy mismatch to remember is inbox flagging: `system-message.ts` tells the LLM Outlook flagging is autonomous, but the background `inbox-delta` prompt explicitly forbids applying Outlook flags directly and stages proposals instead. In live runtime this shows up as a large pending proposal queue dominated by `create_draft`, `create_task`, and `flag_email`.
- Meeting-note correctness is still prompt-dependent. The scheduler prompt includes attendance gating using `responseStatus`, but `createOrUpdateMeetingNote()` itself does not verify organizer/RSVP status before writing, so false-positive note creation remains possible whenever the prompt slips.

### Todoist module migration to tasks (2026-01-XX)
- Moved 15 files from `src/todoist/` to `src/tasks/` and `src/copilot/todoist-workgraph.ts` to `src/tasks/workgraph.ts`.
- Updated all import statements across 13 files: `api/dashboard-data.ts`, `automation/execution.ts`, `automation/task-sync-loop.test.ts`, `copilot/proposal-dedup.ts`, `copilot/todoist-workgraph.test.ts`, `copilot/tools.ts`, `graph/index.ts`, `memory/core-context.ts`, `obsidian/action-item-tasks.ts`, `obsidian/daily-note-enrichment.ts`, `permissions/policy.ts`, `store/stale-work.ts`, and internal references within moved files.
- Deleted original `src/todoist/` directory and `src/copilot/todoist-workgraph.ts`.
- Build passes except for Neo's in-progress provider files (`providers/todo.js`, `providers/planner.js`, `providers/ado.js`) which are expected.
- Pattern: Always use grep with broad patterns to find ALL imports, not just the documented list. Found 3 additional files beyond design doc list.
- Pattern: ES module imports require `.js` extensions; internal imports within moved files needed path adjustment from `../todoist/` to `./` or to `./workgraph.js` for the renamed file.

