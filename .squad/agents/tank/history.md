# Tank — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Automation Engineer
- **Joined:** 2026-03-20T23:15:25.040Z

## Learnings

<!-- Append learnings below -->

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

### M2.1a — Health scoring foundation (2026-07-26)

- Added the M2 relationship-health schema in `src/store/db.ts`: `contact_interactions`, `relationship_health_history`, and the four contact health/cadence columns, with contact-column ALTERs executed immediately after `contacts` table creation so same-session reads can rely on them.
- Added `src/relationships/types.ts` and `src/relationships/health-scorer.ts` implementing Neo's six-signal scoring model, daily refresh/history persistence, interaction logging helpers, and weekly relationship delta reporting.
- `getContacts()` now surfaces contact health metadata, and the people-note audit treats `name:` as an explicit required frontmatter field instead of counting inferred headings as compliant.

### M2.3 — People note frontmatter module (2026-07-25)

- Added `src/relationships/people-notes.ts` as a standalone library for Obsidian people-note frontmatter parsing, merging, contact-driven updates, and vault scans under `50 People`.
- The module preserves unknown frontmatter fields when writing, unions array fields like `aliases` and `topics`, and only touches standardized fields that changed.
- Contact linkage during scans prefers exact email matches, then exact name matches against `getContacts()`, so downstream workflows can audit note coverage without adding a new orchestrator tool.

### M2.2 / M2.5 — Staleness alerts + commitment watchdog (2026-03-23)

- Added `src/relationships/staleness-detector.ts` and `src/relationships/commitment-watchdog.ts` for hourly relationship nudges, People Radar formatting, Telegram inline actions, and `push_events`-backed suppression.
- Relationship alert dedup keys are `staleness_alert` + `contact:{id}` and commitment nudges use `commitment_nudge` + `commitment:{id}`; Telegram callback handlers log custom channel markers so future scans can distinguish 3-day defer, 7-day action, and post-deadline re-escalation.
- `src/telegram/bot.ts` now routes `rel:stale:*` and `rel:commit:*` callbacks directly, while `src/relationships/health-scorer.ts` keeps the database-backed scorer and also exports pure compatibility helpers that existing TDD spec files compile against.

### Workflow Healing & Cleanup (2026-03-23)

- Scheduled workflow self-healing now lives at the daemon boundary so every scheduler-triggered workflow, including `graph-refresh` and `vault-health-check`, gets the same exponential backoff, degraded-state alerting, and recovery reset path.
- `runScheduledWorkflow()` now supports retry-aware callers via `finalizeFailure: false`, which lets a workflow run stay open during self-healing retries instead of being marked failed on the first miss.
- Pending automation proposals can now expire cleanly with terminal status `expired`; stale proposal review is also injected into the morning brief prompt so long-lived queue items surface automatically.
- The daemon maintenance loop now combines stuck proposal recovery, stale proposal expiry, zombie worker reaping, and orchestrator self-checks on a 5-minute cadence.

### Condensed earlier learnings (2026-03-22 → 2026-03-23)
- OS-layer vision and architecture were established, along with the work-context store and autonomy model that keep agent routing and work-vault behavior aligned.
- Task-sync closed loop reached Phases 1-4: enrichment metadata, proposal-to-entity relationships, managed-task auto-approval, and batch pickup staging.
- Telegram operator loop reached Batches 1-5: rerun/trigger buttons, compact cards, task surface, decision surface, `/next` quick-actions, and richer proposal previews.
- Orchestrator tool-budget overflow was fixed by splitting orchestrator vs worker MCP server sets, keeping the orchestrator under the 128-tool limit.
- Core implementation pattern: keep capture/sync work autonomous, reserve external-facing actions for the proposal queue, and prefer cached/local reads for fast surfaces.

### Decision Tracking Batch 2 — Meeting Packet Generation (2026-07-24)

**2a. `src/proactive/meeting-packet.ts` (new file):**
- `MeetingPacket` interface: meeting header (subject, date, attendees, teamsLink, location), `attendeeBriefings` (array of `StakeholderBriefing`), `commitments` (open/overdue aggregated), `recentDecisions` (last 30 days), `riskFlags` (tagged with stakeholder name).
- `buildMeetingPacket(event)` — synchronous. Resolves attendees to contacts via `getContacts({ query: email })` with exact email match. Calls `generateStakeholderBriefing()` per contact. Deduplicates commitments/decisions/risk flags with Maps/Sets.
- `formatMeetingPacket(packet)` — renders meeting header, risk flags, per-attendee briefings (indented), open commitments, recent decisions, workstream health, with graceful fallback when no stakeholder records are found.

**2b. `src/proactive/meeting-prep.ts` — 1h nudge packet:**
- Added `packet?: MeetingPacket` field to `MeetingPrepNudge` interface.
- 1h nudge now calls `buildMeetingPacket(e)` and attaches result; 24h nudge remains lightweight.

**2c. `src/copilot/tools.ts` — `get_meeting_packet` tool:**
- Added `buildMeetingPacket` / `formatMeetingPacket` import from `../proactive/meeting-packet.js`.
- New `get_meeting_packet` tool: accepts `meeting_subject` (partial match) or `event_id`; looks up from `getCachedCalendarEvents()`; builds and formats packet. Null-guard on calendar cache added (TS strict requirement).
- Tool budget: was ~67 native tools, now ~68.

**Key patterns:** `getCachedCalendarEvents()` can return null — always null-guard before array operations. Contact lookup by email uses `getContacts({ query: email })` with a client-side exact-match filter (LIKE search doesn't guarantee uniqueness).

### Decision Tracking Batches 1 & 4 (2026-07-24)

**Batch 1 — Decision Capture from Workflows:**
- **1a. Post-meeting extraction:** Extended `buildPostMeetingPrompt()` in `src/proactive/post-meeting.ts` with a new step 4 instructing the AI to call `record_decision` and `record_commitment` for substantive decisions and clear commitments found during meeting processing. Attendee lookup via `get_contacts`.
- **1b. Proposal approval recording:** In `src/automation/completion-feedback.ts`, after `checkAndFulfillCommitments()`, added decision recording for applied proposals with kind `email` or `todoist`. Attempts contact_id extraction from linked proposal entities (role=target, sourceSystem=contacts). Falls back to null if unavailable.

**Batch 4 — Commitment Lifecycle Hardening:**
- **4a. Proactive overdue marking:** Added `markOverdueCommitments()` to `src/store/stakeholder-memory.ts`. Updates open commitments with past deadlines to status='overdue', returns count changed. Uses same SQL pattern as the inline check in `getCommitments()`.
- **4b. Decisions in morning brief:** In `src/scheduler/index.ts`, `buildMorningBriefPrompt()` now calls `markOverdueCommitments()` at function entry to ensure data correctness before LLM queries. Added prompt instruction for a '📋 Recent decisions' section (top 5, with stakeholder context).

**Key insight:** `EntityCatalogType` does not include `"contact"` — entity types are email, task, meeting, note, document. Contact lookup in proposal entities must use `sourceSystem` / `entityRole` fields, not `entityType`.

**Files touched:** `src/proactive/post-meeting.ts`, `src/automation/completion-feedback.ts`, `src/store/stakeholder-memory.ts`, `src/scheduler/index.ts`.

### R1.2 — WorkIQ-to-Graph failover for inbox delta (2026-07-24)

- `src/copilot/workiq.ts` now exports `isWorkIqHealthy()`, which is a non-priming readiness check: consent marker + MCP config + fresh successful prime within the existing cooldown window.
- `src/scheduler/index.ts` owns the deterministic failover switch for scheduled `inbox-delta` runs by regenerating the prompt at trigger time with `graphFallback: !isWorkIqHealthy()`.
- The Graph fallback prompt must explicitly route the LLM to `get_recent_mail`, forbid WorkIQ and `delegate_followup_email_review`, and preserve the existing reporting/dedup contract so user-visible triage shape stays consistent.

### R1.4 / R1.5 — Silent refresh and workflow health (2026-07-24)

- `src/graph/auth.ts` now supports non-interactive token acquisition, so background Graph refresh can fail closed on refresh/auth issues instead of launching PKCE and stalling unrelated automation.
- `src/graph/index.ts` treats Graph auth loss as a scoped outage: it logs the failure, sends one Telegram alert per outage window, skips Graph refresh work, and clears the alert latch after auth succeeds again.
- `src/copilot/tools.ts` now retries managed worker MCP sessions with reconnect backoff on recoverable disconnect/connection errors, so a dropped MCP server is retried in-session instead of taking down the whole runtime.
- `src/store/db.ts` owns the 24h workflow health scorecard, and the same scorecard is now surfaced in Telegram `/status` plus the morning brief prompt via `get_workflow_health_scorecard`.

### M2 Batches 1–3 shipped (2026-07-26)

- Health scoring, staleness alerts, commitment watchdog behavior, interaction hooks, the relationship-health tool, and scheduler wiring are in place.
- Batch 1 migration ordering and neutral defaults are documented for same-session safety.
- Build and tests passed, so the M2 foundation is ready for the next wave.
