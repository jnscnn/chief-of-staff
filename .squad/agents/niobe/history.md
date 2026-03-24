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

### Demo Day Visual Overhaul (2025-07-31)
- Critical demo prep: maximum visual impact, minimum breakage risk
- All changes in `src/api/dashboard.ts` only — no new files, no new dependencies

**1. Hero Banner (Today tab — first impression)**
- Full-width glassmorphism-lite hero at top of Today view, above all panels
- "Good morning/afternoon/evening, Jonas" in 38px Syne 800 with time-of-day logic
- Date display with animated green pulse dot ("Max is running")
- Three live stat cards: **proposals pending** (amber), **meetings today**, **next meeting countdown**
- Next meeting card turns amber when < 30min, red when < 15min or overdue
- `initHeroGreeting()` called at init; `updateHeroFromToday()` wired to `renderTodayData()`; `updateHeroProposals()` wired to `applyLivePayload()` proposals branch
- Hero uses CSS radial gradients + pseudo-element ambient glows for depth

**2. Dynamic page title**
- Title updates to `Max · 3 proposals pending` when proposals > 0, else `Max · Chief of Staff`
- Driven by `updateHeroProposals()` on every payload

**3. Inline SVG favicon**
- Dark background (#0a0e1a) with amber "M" (`rel="icon"` data URI)

**4. Panel depth and polish**
- `.panel` now has layered box-shadow (`0 1px 4px / 0 0 0 1px inset`) plus stronger hover shadow
- COS cards get amber left-border accent + hover lift (`translateY(-1px)`)
- Metric values upgraded to Syne 36px/800 weight for display impact

**5. Body background**
- Triple radial gradient: amber top-left, indigo bottom-right, amber top-center (subtle)

**6. Empty states**
- Centered text with dashed border — more intentional, less dev-tool feel

**7. Status dots**
- Connected (ok) dot now pulses with a gentle teal glow animation (`statusOkPulse`)
- Active dot pulses with amber glow (`statusActivePulse`)

**8. Activity feed**
- Left border accent line gives visual timeline depth

**9. Rail tab hover**
- Amber border tint + 1px lift on hover

**10. Skeleton/shimmer animation class**
- `.skeleton` class added for future loading states (shimmer sweep effect)

**Technical notes:**
- Favicon uses `rel="icon"` with URL-encoded SVG data URI — no external asset needed
- Hero section inserts as first grid item in `.today-layout` — zero risk to existing grid
- All JS functions added before `renderTodayData` using existing `$(id)` DOM helper pattern
- Build passed, daemon restarted, dashboard verified at 200 OK / 214KB