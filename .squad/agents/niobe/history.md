# Niobe — Project History

## Core Context

- **Project:** chief-of-staff-max — an AI chief of staff for a Microsoft employee
- **Stack:** TypeScript (strict), Node.js 20, ES modules, Express 5
- **User:** jcoenen
- **Dashboard:** `src/api/dashboard.ts` — 108KB HTML template renderer with 6 tabs (Pulse, Decisions, Comms, Ops, Stakeholders, System)
- **Design tokens:** Dark theme, amber accent (#f59e0b), Syne (display), Outfit (body), Azeret Mono (code)
- **Key skill:** `.squad/skills/frontend-skill/SKILL.md` — OpenAI frontend design guide (restraint, composition, utility copy)

## Learnings

- Joined the team 2026-03-23 to own dashboard redesign (M5)
- Current dashboard uses server-rendered HTML via Express — no React, no build step for frontend
- Dashboard has rich data pipelines feeding it: proposals, runs, stakeholder briefings, commitments, decisions, health scorecard, entity timeline
- The dashboard should feel like a co-work surface, not a monitoring page

### M6 Decision Intelligence complete (2026-03-24)
- ROADMAP COMPLETE recorded after the M6 decision merge and final history sync.
- The team’s work now ends with Max as a complete OS layer.

### Wave 1 Dashboard Improvements (2025-07-30)
- Implemented three high-impact, low-risk improvements inspired by Mission Control patterns:

**1. Enhanced Activity Feed (Today tab)**
- Richer event rendering with type-specific badges (workflow/proposal/decision/execution/outcome)
- Two-line layout: headline + detail preview per event
- pushActivityEvent() enables live SSE-driven updates with amber flash animation
- Live activity injection from applyLivePayload() when workflow runs arrive via SSE
- Client-side activityBuffer (25 events) with de-duplication

**2. Workflow Run Inspector (Ops tab)**
- Expandable run-item cards with status indicator, slug, trigger, status badge, duration
- Click-to-expand: timing grid, timing bar visualization, result summary, error display, execution traces
- loadRunTraces(id) fetches /runs/:id and renders traces inline
- state.expandedRunIds preserves expansion state across renders

**3. Quick Actions Bar (Today tab)**
- Four workflow trigger buttons: Run Briefing, Triage Inbox, Sync Tasks, Graph Refresh
- Direct POST to /workflows/{slug}/run with loading/success/failure states
- Each trigger pushes live activity event and refreshes dashboard
- Styled distinctly using workflow-trigger class (indigo vs amber)

**Technical notes:**
- All changes in src/api/dashboard.ts only; no new files, no new dependencies
- All 11 existing dashboard tests pass unchanged

### Wave 1 Batch 2 — Kanban, Badges, Commitment Countdown (2025-07-30)
- Continued Wave 1 features from Neo's dashboard-evolution roadmap (W1.1, W1.3, W1.7)

**1. Proposal Kanban View (W1.1 — Decisions tab)**
- Replaced flat proposal list with 3-column CSS grid kanban: Pending → Approved → Rejected
- Compact kanban-card components with title, kind, urgency badge, approve/reject actions
- Applied/failed proposals grouped into Approved/Rejected columns with status annotations
- Column headers show item count; each column is its own `.kanban-column` container
- Decisions layout restructured from 3-column (list/detail/timeline) to 2-column (kanban+history | detail+timeline sidebar)
- Removed proposal-filter bar (spatial layout replaces the flat status filter)
- Proposal-filter event listener guarded with null check for backward compatibility

**2. Tab Badge Counts (W1.7 — rail navigation)**
- Added `#ops-badge` to Ops tab button (`.rail-badge` red pill, hidden when empty)
- Ops badge shows failed workflow run count, updated via both `renderChiefOfStaffView()` (initial) and `applyLivePayload()` (SSE)
- Decisions badge (`#decisions-badge`) and People badge (`#people-badge`) were already implemented

**3. Commitment Countdown (W1.3 — Context tab)**
- Added `atRiskCommitments` field to `DashboardContextData` interface and `buildContextPanelData()`
- Computes top-3 nearest-deadline open/overdue commitments with days-until-deadline, contact name, and email
- New "At-risk commitments" panel in Context tab right column (above Risk flags)
- Countdown pill: green for >3 days, amber for ≤3 days (`.urgent`), red for overdue (`.overdue`)
- Owner shown as mailto: link when email is available
- Data sourced from `getCommitments()` joined with contacts for name/email

**Technical notes:**
- Changes in `src/api/dashboard.ts` (CSS, HTML, JS) and `src/api/dashboard-data.ts` (interface + data computation)
- All 525 existing tests pass unchanged
- Kanban cards preserve all existing interaction patterns: click-to-detail, approve/reject with rejection reason composer, j/k keyboard navigation