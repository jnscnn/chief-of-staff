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