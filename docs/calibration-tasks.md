# Max Calibration Task Breakdown

> Goal: Make Max feel more like a coworker and less like a system asking for permission.

## Stream 1: Autonomy Calibration — "More coworker, less approval queue"

### Current State

The autonomy boundary is defined in three places:

1. **`src/config.ts` lines 150–196** — Default scopes: `autonomousScopes: ["hygiene"]`, `proposalRequiredScopes: ["major_changes"]`, Obsidian approved collections: `["inbox", "daily-notes"]`, document write folders: `[]` (empty = everything gated).
2. **`src/copilot/system-message.ts` lines 49–72** — "Bounded Autonomy Profile" block injected into every session. Six interpretation rules govern what Max can do without asking.
3. **`src/copilot/tools.ts`** — `stage_automation_proposal` tool is the gating mechanism. Proposal kinds: `todoist`, `email`, `files`, `notes`, `custom`. Every side effect that isn't in an autonomous scope routes through this queue.

The **system message rule 20** (line 252) says: "Routine Todoist hygiene can be autonomous when the active tool flow and permission policy already allow it, but major Todoist changes, note/file work outside approved zones, document work outside approved folders, and anything destructive are proposal-first or approval-only."

The **system message rule 18** (line 250): Memory saves via `remember` are already autonomous ("Don't ask for permission — just save it").

### What's Overly Gated (Should Move to Autonomous)

| Action | Current | Problem | Proposed |
|--------|---------|---------|----------|
| Todoist task creation from meetings/follow-ups | Proposal-first ("major change") | Creating a follow-up task after a meeting shouldn't need approval | **Autonomous** within managed scope |
| Todoist task completion | Proposal-first | Marking a Max-managed task done is low-risk | **Autonomous** for `managed` tasks |
| Obsidian note updates in project surfaces | Proposal-first (only `inbox`, `daily-notes` approved) | Meeting notes routed to `20 Projects/` surfaces require approval | **Autonomous** — expand approved collections |
| Meeting note creation | Always proposal (`prepare_meeting_note_write_proposal`) | Every meeting note requires user review before write | **Autonomous** for daily-note and project meeting surfaces |
| Follow-up draft staging | Autonomous (staging), gated (execution) | Staging is fine; the gate on email execution is correct | **Keep as-is** |
| Relationship health updates | Internal DB write, no gating | Already autonomous | **Keep as-is** |
| Memory updates | Autonomous (rule 18) | Already autonomous | **Keep as-is** |

### What Stays Gated (Correct)

- **Email sends** — Always gated. External communication must have human approval.
- **Calendar mutations** — Always gated. Schedule changes affect other people.
- **Destructive actions** — Always gated. Delete, archive, move, rename.
- **Todoist mutations on `dedup-only` or `context-only` tasks** — Correct. User-managed tasks shouldn't be autonomously modified.

### Tasks

| ID | Title | Effort | Priority | Dependencies |
|----|-------|--------|----------|--------------|
| A1 | **Expand Todoist autonomous scopes in config** | 1h | 🔴 High | — |
|    | Add `task_creation` and `task_completion` to `DEFAULT_TODOIST_AUTONOMOUS_SCOPES` in `src/config.ts`. Update the system message interpretation rules to clarify that Max-managed task creation from meetings/follow-ups and completion of managed tasks are autonomous. | | | |
| A2 | **Expand Obsidian approved write collections** | 1h | 🔴 High | — |
|    | Add `projects`, `areas`, `people` to `DEFAULT_OBSIDIAN_APPROVED_COLLECTIONS` in `src/config.ts` (line 152). This lets Max write meeting notes, person notes, and project updates without proposals. | | | |
| A3 | **Remove proposal gate from meeting note writes** | 3h | 🔴 High | A2 |
|    | Currently `prepare_meeting_note_write_proposal` in `tools.ts` always creates a proposal. Change the flow: if the target collection is in the approved list, write directly. Only stage a proposal if the target is outside approved zones. Update `system-message.ts` rule 20 to match. | | | |
| A4 | **Update system message autonomy rules** | 2h | 🟡 Medium | A1, A2, A3 |
|    | Rewrite the "Bounded Autonomy Profile" block and rules 20/20a/20b/20c in `system-message.ts` to reflect the new boundaries. Make the language clearer: "Act like a coworker — do routine work, ask about external communication." | | | |
| A5 | **Add autonomy scope integration tests** | 3h | 🟡 Medium | A1, A2, A3 |
|    | Write tests that verify: (a) task creation within managed scope doesn't produce a proposal, (b) note write to `projects` collection doesn't produce a proposal, (c) email send still produces a proposal, (d) destructive action still produces a proposal. | | | |
| A6 | **Audit proposal queue for false-positive volume** | 1h | 🟢 Low | A1–A5 shipped |
|    | After deploying the autonomy changes, run for 1 week and query `automation_proposals` to measure: proposals staged per day (before vs after), approval rate, rejection rate. This validates the calibration worked. | | | |

---

## Stream 2: Context Awareness — "Old work not on his radar"

### Current State

Core context (`src/memory/core-context.ts`) builds 6 sections within a ~2000 token budget:
1. User Profile & Priorities
2. Active Workstreams (health scores, deadlines)
3. Critical Contacts
4. Promoted Facts
5. Recent Judgments
6. Today's Shape (calendar meetings)

**What's missing:** No section for "pending work" — open commitments, stale Todoist tasks, unfinished items from previous days/weeks. Max has no ambient awareness of aging work.

The morning briefing (`src/scheduler/index.ts` lines 319–468) does call `get_commitments` with status=overdue, but this only surfaces during the briefing workflow — it's not in the persistent core context that Max carries across all interactions.

The overnight cycle (`src/overnight/orchestrator.ts`) runs 7 phases: memory consolidation, connection discovery, intelligence synthesis, tomorrow prep, vault consolidation, daily note processing, and report. **None of these phases identify and persist "still-open work from previous days."** Tomorrow prep focuses on meeting context, not task/commitment staleness.

Todoist task sync (`src/todoist/`) has a pickup scanner that finds actionable managed tasks, but it doesn't track or surface aging items specifically. The dashboard (`src/api/dashboard-data.ts`) does have `overdue` task groups but this is display-only.

### Tasks

| ID | Title | Effort | Priority | Dependencies |
|----|-------|--------|----------|--------------|
| C1 | **Add "Pending Work" section to core context** | 3h | 🔴 High | — |
|    | Add a 7th section to `buildCoreContextSnapshot()` in `core-context.ts`: "Pending Work". Query open commitments (especially overdue), stale Todoist tasks (open > 7 days with no activity), and pending proposals older than 48h. Budget: ~200 tokens. This gives Max ambient awareness of aging work in every interaction, not just during the morning brief. | | | |
| C2 | **Morning briefing: explicit "Still open from last week" block** | 2h | 🟡 Medium | — |
|    | In `buildMorningBriefPrompt()` (scheduler/index.ts), add instructions to call `get_commitments` filtered to items older than 7 days, and to surface stale Todoist tasks. Add a prompt line: "In `Open items`, include a 'Still open from last week' sub-section listing commitments and tasks that have been open for 7+ days." | | | |
| C3 | **Overnight phase: stale work detection** | 4h | 🟡 Medium | — |
|    | Add a new lightweight phase `stale_work_detection` to the overnight cycle in `orchestrator.ts`. It queries: (a) open commitments with deadline < today, (b) Todoist managed tasks with no update in 7+ days, (c) pending proposals older than 48h. Persists results to `max_state` key `stale_work_summary` so the morning brief and core context can reference it without re-querying. | | | |
| C4 | **Context refresh: pull stale Todoist tasks** | 2h | 🟡 Medium | — |
|    | Extend the daily `context-refresh` workflow (7:30 AM) to also scan for stale managed Todoist tasks and update a `max_state` key with a summary. This makes staleness data available even if the overnight cycle didn't run. | | | |
| C5 | **Proactive aging commitment reminders** | 3h | 🟢 Low | C3 |
|    | Add a scheduled prompt (e.g., Wednesday and Friday afternoons) that surfaces commitments aging past their deadline. Use the `stale_work_summary` from C3. Send via Telegram as a gentle nudge: "Hey, these 3 commitments are getting old — want me to follow up or close them?" This is the "coworker reminding you" pattern. | | | |
| C6 | **Core context TTL tuning** | 1h | 🟢 Low | C1 |
|    | Current TTL is 4 hours (`CORE_CONTEXT_TTL_MS` in core-context.ts line 11). Evaluate whether this should be shorter (2h) for the pending-work section, or whether a forced refresh after task-sync and context-refresh workflows would be better. | | | |

---

## Stream 3: Capability Expansion — "Give Max more tools"

### Current State

Max already has a headless Edge infrastructure (`src/graph/edge-session.ts`) that:
- Manages a headless msedge.exe process using the OneAuth WebView profile (no separate login needed)
- Uses Chrome DevTools Protocol (CDP) for page navigation and JavaScript evaluation
- Currently used for OWA mail access and Outlook operations
- Handles process lifecycle, orphan cleanup, and fallback

The `edge-headless-session` and `sharepoint-headless` skills exist as user-installed Copilot CLI skills. The system message (line 117) has a "headless browser preference" rule.

### M365 Copilot Headless Research

M365 Copilot can be accessed at `copilot.microsoft.com` or through the M365 app sidebar. The headless Edge pattern *should* work — it's the same browser session with the same auth cookies. Key questions to validate:

- Can the headless Edge navigate to `copilot.microsoft.com` and interact with the chat interface via CDP?
- Does the M365 Copilot web app expose a chat input + response DOM that can be scripted?
- Can Max ask M365 Copilot questions about email threads, meeting context, and document summaries?
- This would give Max a "colleague who can read SharePoint, Teams chats, and email context" — things Max can't access directly via Graph API without admin consent.

### Priority Order (Value vs Effort)

| Rank | Capability | Value | Effort | Rationale |
|------|-----------|-------|--------|-----------|
| 1 | M365 Copilot headless chat | 🔴 Very High | 6–10h | Unlocks SharePoint, Teams, email context without Graph API admin consent. Force multiplier. |
| 2 | SharePoint document access | 🟡 High | 3–5h | Partially built via sharepoint-headless skill. Extend for document reading. |
| 3 | Teams chat reading | 🟡 High | 5–8h | Via headless Edge to Teams web. Unlocks chat context for meeting prep. |
| 4 | OneDrive file operations | 🟡 Medium | 3–4h | Read/write OneDrive files. Useful for document staging. |
| 5 | Power Automate triggers | 🟢 Low | 8–12h | Webhook-based triggers. Less immediate value, higher integration cost. |

### Tasks

| ID | Title | Effort | Priority | Dependencies |
|----|-------|--------|----------|--------------|
| E1 | **Spike: M365 Copilot headless feasibility** | 4h | 🔴 High | — |
|    | Navigate headless Edge to `copilot.microsoft.com`. Verify: (a) page loads with auth, (b) chat input element is accessible via CDP, (c) can submit a query and read the response DOM, (d) responses include useful work context (email summaries, meeting info, document references). Document findings. This is a spike — build a standalone test script, not production code. | | | |
| E2 | **Build M365 Copilot bridge module** | 8h | 🔴 High | E1 (success) |
|    | If E1 validates, build `src/graph/copilot-bridge.ts` — a module that sends questions to M365 Copilot via headless Edge and parses responses. Functions: `askCopilot(question: string): Promise<string>`, with retry logic, response extraction, and timeout handling. Expose as a tool: `ask_m365_copilot`. | | | |
| E3 | **Extend SharePoint document reading** | 4h | 🟡 Medium | — |
|    | Extend the existing `sharepoint-headless` skill to support document content extraction (not just folder listing). Add: read document metadata, read document text content (for common formats), and search within a document library. | | | |
| E4 | **Spike: Teams web chat reading** | 3h | 🟡 Medium | — |
|    | Test headless Edge navigation to `teams.microsoft.com`. Can we: (a) navigate to a specific chat/channel, (b) extract recent messages, (c) search chat history? This is harder than OWA because Teams web has a more complex SPA. Document findings. | | | |
| E5 | **OneDrive file read/write via Edge session** | 4h | 🟢 Low | — |
|    | Build `src/graph/onedrive-bridge.ts` using the same headless Edge pattern. Functions: `listFiles(path)`, `readFile(path)`, `writeFile(path, content)`. Useful for staging documents that Max creates. | | | |
| E6 | **Power Automate webhook integration** | 6h | 🟢 Low | — |
|    | Register webhook endpoints in Max's HTTP API that Power Automate flows can call. Define a standard payload schema. Start with: trigger a workflow run from Power Automate, receive a notification from Power Automate. | | | |

---

## Recommended Sequencing

### Week 1: Quick Wins (Autonomy + Context foundations)

| Order | Task | Why First |
|-------|------|-----------|
| 1 | A1 — Expand Todoist autonomous scopes | Config change, immediate impact, 1h |
| 2 | A2 — Expand Obsidian approved collections | Config change, immediate impact, 1h |
| 3 | A3 — Remove meeting note proposal gate | Biggest friction point, 3h |
| 4 | C1 — Add "Pending Work" to core context | Gives Max ambient awareness, 3h |
| 5 | A4 — Update system message rules | Codifies the new autonomy, 2h |

**Week 1 total: ~10h. Immediate personality shift — Max starts acting instead of asking.**

### Week 2: Deeper Context + Capability Spike

| Order | Task | Why Second |
|-------|------|-----------|
| 6 | C2 — Morning briefing "still open" block | Surfaces stale work daily, 2h |
| 7 | C3 — Overnight stale work detection | Persistent staleness tracking, 4h |
| 8 | E1 — M365 Copilot headless spike | High-value research, 4h |
| 9 | A5 — Autonomy integration tests | Validates Week 1 changes, 3h |

**Week 2 total: ~13h. Max becomes context-aware and we validate the M365 Copilot path.**

### Week 3: Capability Build + Polish

| Order | Task | Why Third |
|-------|------|-----------|
| 10 | E2 — M365 Copilot bridge (if E1 succeeds) | Major capability unlock, 8h |
| 11 | C4 — Context refresh pulls stale tasks | Redundancy for staleness data, 2h |
| 12 | E3 — SharePoint document reading | Extends existing skill, 4h |

**Week 3 total: ~14h. Max gains new eyes into the Microsoft work ecosystem.**

### Backlog (Do When Bandwidth Allows)

| Task | Effort | Notes |
|------|--------|-------|
| A6 — Audit proposal queue volume | 1h | Run after 1 week of autonomy changes |
| C5 — Proactive aging reminders | 3h | Nice "coworker nudge" behavior |
| C6 — Core context TTL tuning | 1h | Minor optimization |
| E4 — Teams chat reading spike | 3h | Higher effort, uncertain feasibility |
| E5 — OneDrive file operations | 4h | Lower priority than M365 Copilot |
| E6 — Power Automate webhooks | 6h | Lowest priority, highest effort |

---

## Quick Wins vs Deeper Work

### ⚡ Quick Wins (< 2h each, ship immediately)

- **A1** — Expand Todoist autonomous scopes (config change)
- **A2** — Expand Obsidian approved collections (config change)
- **C6** — Core context TTL tuning (constant change)
- **A6** — Audit proposal queue (query + report)

### 🔨 Deeper Work (3–8h each, needs design)

- **A3** — Meeting note proposal gate removal (flow change)
- **A4** — System message rewrite (prompt engineering)
- **C1** — Pending Work core context section (new section)
- **C3** — Overnight stale work detection (new phase)
- **E1** — M365 Copilot headless spike (research)
- **E2** — M365 Copilot bridge module (new module)

### 🏗️ Infrastructure (4+ hours, needs planning)

- **A5** — Autonomy integration tests (test suite)
- **C4/C5** — Context refresh + proactive reminders (workflow changes)
- **E3/E4/E5/E6** — Capability expansion modules (new modules)
