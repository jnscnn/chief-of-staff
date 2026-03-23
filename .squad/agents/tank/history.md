# Tank — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Automation Engineer
- **Joined:** 2026-03-20T23:15:25.040Z

## Learnings

<!-- Append learnings below -->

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
