# Ralph — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Work Monitor
- **Joined:** 2026-03-20T23:15:25.049Z

## Learnings

<!-- Append learnings below -->

📌 Team update (2026-07-22): OS layer vision locked. Autonomy model (3-tier gating), Graph API via native TS module, Obsidian auto-upkeep as first-class feature, work-only scope. See decisions.md + .squad/decisions/os-layer-roadmap.md + os-layer-architecture.md for full detail.

---

## Audit Entry — 2026-07-22: OS Layer Roadmap Gap Map

### Method
Inspected all 38 production `src/` files, 19 test files, scheduler prompts, skills, `.env.example`, and the `os-layer-roadmap.md` spec. Cross-referenced actual file existence and code logic against each M1–M4 requirement. No assumptions — findings based on what is demonstrably present or absent.

---

### M1: Foundation — ALL MISSING ❌

The entire M1 foundation is absent. This is the single most critical gap in the codebase.

| Requirement | Status | Evidence |
|---|---|---|
| `src/graph/` native TS module | ❌ Missing | Directory does not exist. No Graph API calls anywhere in src/. |
| OAuth2 PKCE auth + token refresh | ❌ Missing | No auth implementation. WorkIQ's managed session is used as a proxy; it is not the same as owning the Graph token. |
| Calendar data pipeline (structured model) | ❌ Missing | Calendar access is via WorkIQ MCP only — no internal structured event model, no direct Graph call. |
| Mail data pipeline (structured model + draft creation) | ❌ Missing | Mail access delegated to `followup-agent` worker via `delegate_followup_email_review`. No internal mail model. |
| Token/secret store in SQLite | ❌ Missing | SQLite exists (`src/store/db.ts`) but stores workflow state, proposals, entities. No token table, no credential store. Secrets are env vars only. |
| `graph-refresh` workflow (15–30 min cadence) | ❌ Missing | Scheduler has `morning-brief`, `inbox-delta`, `task-sync`, `follow-through-loop`, `meeting-prep-scan`. No `graph-refresh` workflow. |
| `.env.example` with Graph vars | ❌ Missing | `.env.example` exists but contains zero Graph vars (`GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET`, `GRAPH_TENANT_ID`, `GRAPH_REDIRECT_URI` are all absent). |

**Root cause:** Max currently uses WorkIQ (Microsoft's MCP-based proxy) for M365 data. WorkIQ provides indirect access to calendar/email but is an unreliable intermediary (documented in status.md as causing recurring failures). The roadmap explicitly calls for a native Graph TS module to own this layer directly. That work has not started.

---

### M2: Daily Rhythm — PARTIAL 🔶

M2 is partially implemented, but the foundations are fragile because they rest on WorkIQ instead of M1's planned Graph layer.

| Requirement | Status | Evidence |
|---|---|---|
| Calendar-aware morning briefing | 🔶 Partial | `buildMorningBriefPrompt()` in scheduler references WorkIQ for calendar context. Instruction exists; native calendar data does not. Real meeting names/attendees only appear if WorkIQ succeeds. |
| Email triage summary in briefing | 🔶 Partial | `inbox-delta` workflow + `inbox-triage` skill are implemented. Email content depends on WorkIQ or `followup-agent`, not a native mail model. |
| Risk flagging (back-to-back, unanswered, prep gaps) | 🔶 Partial | Risk language exists in briefing prompts and chief-of-staff skill. Not systematic: no structured detector, relies on LLM reasoning over incomplete data. |
| Workstream context injection (Todoist + Obsidian) | ✅ Done | `get_workstreams`, `get_accounts`, Todoist, QMD all explicitly called in briefing prompt. This works today. |
| "What moved overnight" diff section | 🔶 Partial | `get_shown_items`/`mark_items_shown` dedup exists. This suppresses repeats but is not the same as a true delta/diff showing what _changed_. No changelog model. |

---

### M3: Proactive Push — MOSTLY MISSING ❌

| Requirement | Status | Evidence |
|---|---|---|
| Meeting prep nudges (24h + 1h, Telegram push) | 🔶 Partial | `meeting-prep-scan` workflow + `buildMeetingPrepScanPrompt()` exist. Disabled by default; not time-triggered at 24h/1h intervals; no autonomous Telegram push without user `/prep`. |
| Email draft generation → proposal queue → Outlook Drafts | 🔶 Partial | Proposal queue is fully built. Email triage can flag replies needed. No Graph Mail draft write — drafts cannot actually land in Outlook Drafts without M1. |
| Follow-up draft automation post-meeting | 🔶 Partial | `follow-through-loop`, `followup-ops` skill, entity linking all present. No calendar-end trigger. No automated post-meeting detection without Graph calendar push. |
| Inbox triage enhancement with email signal | ✅ Done | `inbox-delta` running on schedule. `inbox-triage` skill creates Todoist tasks from email signal. Works today (via WorkIQ/followup-agent). |
| Telegram push for breaking context (calendar change, flagged sender, overdue task) | ❌ Missing | Bot sends messages on-demand and as workflow outputs. No event-driven push triggered by incoming calendar change, flagged sender email, or task becoming overdue. |

---

### M4: Shared Brain — MOSTLY MISSING ❌

| Requirement | Status | Evidence |
|---|---|---|
| Meeting note auto-creation (Obsidian, PARA folder) | 🔶 Partial | `prepare_meeting_note_write_proposal` tool exists — creates structured Obsidian scaffolds via proposal-first flow. Not autonomous: requires user trigger or workflow mention. No post-meeting calendar trigger. |
| Follow-up sync (Todoist → Obsidian linked notes) | 🔶 Partial | Entity linking, autolink event traces, Todoist executor all built. Status.md marks `evolve-task-sync-closed-loop` as in-progress. Not yet end-to-end. |
| Person note updates (`last-contact`, interaction context) | ❌ Missing | No dedicated person note updater. No automated write to `50 People` notes on email/meeting events. |
| Weekly review draft (Friday, auto-generated) | ❌ Missing | Weekly review is described in `skills/briefings/SKILL.md` but not scheduled as an autonomous Friday workflow. Requires manual invocation. |
| Vault health checks (stale notes, broken links, orphaned tasks) | ❌ Missing | Not implemented anywhere. |

---

### Structural Signals

- **No TODO/FIXME comments** in src/ or workflows — clean codebase, but means roadmap gaps are invisible in-code.
- **Test coverage gap**: `src/copilot/classifier.ts`, `src/copilot/client.ts`, `src/copilot/orchestrator.ts`, `src/copilot/router.ts`, `src/copilot/system-message.ts`, `src/store/work-context.ts`, `src/humanize.ts`, `src/config.ts`, `src/automation/execution.ts` have no corresponding test files.
- **No dead code**: All 38 production files are actively imported. No orphaned modules.
- **WorkIQ dependency is a structural risk**: 6 of 8 partial M2/M3 items depend on WorkIQ succeeding at runtime. Status.md documents WorkIQ as "uneven" and "not dependable enough on its own."

---

### Summary Verdict

The system has a strong operational spine (scheduler, proposal queue, Telegram, Todoist, SQLite, permission policy) but the entire OS layer roadmap is blocked at M1. Without native Graph auth + data pipelines, M2 is fragile (WorkIQ-dependent), M3 is partially wired but cannot complete (no Graph draft write, no event push), and M4 is scaffolded but not triggered. The gap between the roadmap's intent and the current codebase is roughly M1 (0%) + M2 (50%) + M3 (30%) + M4 (20%).

---

## Session: 2026-03-23 — Task-Sync Closed-Loop Planning

**Agents:** Explore, Neo, Switch  
**Outcome:** Closed-loop task-sync architecture locked. 5 gaps identified and addressed. Test suite complete (17 tests, all pass). Implementation phase ready.

**Key decisions written:**
- `neo-task-sync-closed-loop.md` → decisions.md (active)

**Responsibilities Ralph retains:**
- Ongoing backlog reconciliation (queue status vs. session history)
- Monitoring execution reliability post-reliability review

**Parallel work:** Neo owns shared entity-linking model and backlog sequencing. Tank owns reliability implementation lane. Trinity owns product/operator sequencing (task-sync and Telegram operator).

### M6 Decision Intelligence complete (2026-03-24)
- ROADMAP COMPLETE recorded after the M6 decision merge and final history sync.
- The team’s work now ends with Max as a complete OS layer.
