# Dashboard Evolution — Architecture & Roadmap

**Author:** Neo (Lead)  
**Date:** 2025-07-30  
**Status:** Proposed  
**Audience:** Niobe (frontend), Tank (implementation), jcoenen (review)

---

## 1. Assessment

### What's Strong About the Current Dashboard

The M5 Calm Command Center is a solid foundation. Specific strengths:

- **Zero-dependency frontend.** No React, no build step, no node_modules for the UI. The entire dashboard is a single server-rendered HTML document (~184KB, 4066 lines in `dashboard.ts`) with embedded CSS and vanilla JS. This means zero frontend build failures, zero version conflicts, and instant page loads.
- **Information density.** Seven tabs (Today, Context, Decisions, Comms, Ops, People, System) cover the full operational surface. The Today view with calendar timeline, next-meeting countdown, overnight activity, and compound risks is genuinely useful as a morning command center.
- **Real-time updates that work.** SSE at `/stream/dashboard` pushes five event types (calendar, proposal, task, health, workflow) with 20-second heartbeat. Full state snapshots, not deltas — eliminates client-side merge bugs.
- **Keyboard-first.** Single-key view switching (t/c/d/m/o/p/s), j/k navigation, a/r/e for proposals, Ctrl+K command palette. This respects the operator workflow.
- **Design coherence.** Dark theme, amber accent, Syne/Outfit/Azeret Mono font stack, CSS custom properties. The visual language is consistent and calm — exactly right for a chief-of-staff tool.
- **Data layer is rich.** `/dashboard/bootstrap` returns a comprehensive initial snapshot. `dashboard-data.ts` (1349 lines) aggregates across 12+ data sources (calendar, proposals, workstreams, contacts, relationships, commitments, overnight cycles, work pulse).

### What's Missing

- **No interactive data visualization.** Workstream health is a number, not a trend chart. Work pulse is a badge, not a time series. Relationship health is text, not a radar or sparkline. The data exists in SQLite (health snapshots, relationship history) but the dashboard renders it as static text.
- **No workflow builder or visual pipeline view.** Ops tab shows a list of scheduled workflows. There's no visual timeline of what ran, what's queued, what depends on what.
- **No cost/token visibility.** Max uses Copilot SDK tokens but the dashboard doesn't surface usage, model costs, or budget tracking.
- **Dashboard code is a monolith.** `dashboard.ts` at 4066 lines is the single biggest file in the codebase. Adding a new panel means touching a 184KB string template. No component isolation, no testable rendering units.
- **No offline or cached state.** If the SSE connection drops, the dashboard has no local state persistence. Refresh loses everything until bootstrap loads.
- **No skill inventory or management.** Skills are listed via `/skills` but there's no browse, inspect, enable/disable, or security review surface.
- **Limited Obsidian integration.** Context tab has "Obsidian quick link" for vault note URI, but no inline vault content, no note preview, no recent-edits view.

### What Mission Control Does Well (Adopt vs. Skip)

| Mission Control Feature | Max Should Adopt? | Reasoning |
|---|---|---|
| **Kanban task board** | ✅ Adopt (simplified) | Max manages Todoist tasks, proposals, and commitments. A 3-column board (Pending → Active → Done) for proposals would replace the flat list. Don't need 6 columns — Max isn't dispatching to agent fleets. |
| **Cost/token tracking dashboard** | ✅ Adopt | Max already logs token usage via Copilot SDK. A simple per-day, per-model breakdown with running totals would surface cost awareness without needing Mission Control's multi-gateway complexity. |
| **Memory knowledge graph** | ✅ Adopt (simplified) | Max has `connection_insights`, relationship health history, and entity catalog. An interactive relationship map (contacts → accounts → workstreams) would beat the flat People list. Use a lightweight graph library, not Reagraph + React Flow + XyFlow. |
| **Skills hub with security scanning** | ⚠️ Partial | Max has a skills system. A skill inventory panel (list, inspect, enable/disable) makes sense. Security scanning of skills doesn't — Max is single-user, skills are developer-installed. |
| **Real-time via WebSocket** | ❌ Skip | SSE is sufficient for Max's single-user model. WebSocket adds complexity for bidirectional communication Max doesn't need (no multi-agent coordination, no collaborative editing). |
| **Recurring tasks via natural language** | ✅ Adopt | Max's scheduler already has cron entries. A "natural language → cron" input for adding custom scheduled workflows would be high-value. |
| **Agent eval framework** | ⚠️ Partial | The 4-layer eval (output, trace, component, drift) is overkill for a single-agent system. But drift detection on token usage and workflow success rates would be valuable as a System health panel. |
| **Drag-and-drop Kanban** | ❌ Skip | Proposals don't need drag-and-drop. They need approve/reject. The interaction model is decision-making, not project management. |
| **Multi-gateway adapters** | ❌ Skip | Max uses one model provider (Copilot SDK). No fleet orchestration. |
| **RBAC, multi-tenant, workspace isolation** | ❌ Skip | Max is explicitly single-user. See Section 5. |
| **Quality gates / Aegis review** | ❌ Skip | Max already has proposal gating (the three-tier autonomy model). Adding another review layer would slow the operator down. |
| **Webhook panel** | ❌ Skip | Max's integration points are Graph API, Todoist, Telegram, Obsidian — all native modules, not webhooks. |

---

## 2. Architecture Decision

### The Question

Should Max:
- **(a)** Continue with server-rendered HTML + SSE (current approach, zero dependencies)
- **(b)** Adopt a React/Next.js frontend (like Mission Control)
- **(c)** Hybrid: keep server-rendered core, add interactive islands where needed

### Recommendation: **(c) Hybrid — Server-rendered core with interactive islands**

### The Argument

**Why not (a) pure server-rendered:**
The monolith problem is real. `dashboard.ts` at 4066 lines cannot scale. Every new panel means editing a 184KB template string. There's no component isolation, no testable rendering units, and the inline JavaScript state management is hitting its ceiling (31 render functions, growing). Interactive features like charts, graphs, and drag interactions are impractical in vanilla DOM manipulation.

**Why not (b) full React/Next.js:**
This would be a rewrite, not an evolution. The current dashboard works. It loads instantly, has no build step, and its SSE integration is solid. Adopting Next.js 16 + React 19 + Tailwind + Zustand + Recharts for a single-user dashboard adds ~300MB of node_modules, a frontend build pipeline, hydration complexity, and a whole class of bugs Max doesn't have today. Mission Control needs this stack because it's multi-tenant, multi-agent, collaborative. Max is none of those things.

**Why (c) hybrid islands:**
Keep the server-rendered HTML shell (nav rail, tab layout, dark theme, keyboard handlers) but extract interactive components into standalone modules that mount into DOM anchor points. This gets the benefits of both worlds:

- **Core stays zero-dependency.** Tab switching, proposal lists, workflow tables, system status — these remain server-rendered HTML injected via `innerHTML`. Fast, simple, works.
- **Islands handle interactivity.** Charts (work pulse trend, workstream health over time, token usage), graphs (relationship map), and rich inputs (natural language scheduler, command palette) mount into designated `<div id="island-xxx">` containers.
- **No framework required for islands.** Use vanilla ES module classes or lightweight libraries:
  - **Charts:** [Chart.js](https://www.chartjs.org/) (63KB gzipped, no React dependency, canvas-based) or [uPlot](https://github.com/leeoniya/uPlot) (13KB, fastest time-series renderer)
  - **Graph:** [vis-network](https://visjs.github.io/vis-network/) (standalone, no React) or [cytoscape.js](https://js.cytoscape.org/) (lightweight graph theory library)
  - **Neither library requires a build step.** Both can be loaded via CDN `<script>` tags or vendored.
- **Incremental adoption.** Each island is independent. Ship one chart, validate the pattern, then add more. If an island breaks, the rest of the dashboard still works.
- **SSE integration unchanged.** Islands subscribe to the same `EventSource` and update themselves. No new transport layer.

### Implementation Pattern

```
Server renders HTML shell
  └── Tab containers with placeholder <div>s
       ├── <div id="island-pulse-chart"></div>
       ├── <div id="island-token-usage"></div>
       ├── <div id="island-relationship-graph"></div>
       └── <div id="island-workflow-timeline"></div>

Inline <script> at bottom:
  1. Bootstrap data via fetch('/dashboard/bootstrap')
  2. Initialize each island module with its container + data
  3. Subscribe to SSE events, route updates to relevant islands
```

### Tradeoffs Accepted

| Tradeoff | Mitigation |
|---|---|
| Charting library adds ~60-80KB to page load | Lazy-load islands only when their tab is active. CDN caching. |
| Two rendering approaches in one page (template strings + library-driven) | Clear boundary: static content = template, interactive content = island. Document the convention. |
| `dashboard.ts` still grows for new static panels | Extract render functions into separate modules (`dashboard-today.ts`, `dashboard-context.ts`, etc.) as a refactoring step. |
| Islands need their own state management | Each island is self-contained. Receives data via function call, emits events via CustomEvent. No shared state framework. |

### Migration Path

1. **Phase 0 (prep):** Extract render functions from `dashboard.ts` into per-tab modules. No behavior change, just file organization.
2. **Phase 1:** Add first island (work pulse trend chart on Today tab). Validate the pattern.
3. **Phase 2:** Add token usage chart, workstream health sparklines, workflow timeline.
4. **Phase 3:** Add relationship graph on People tab.

---

## 3. Feature Roadmap

### Wave 1 — Quick Wins (No Architecture Changes)

These improve the current dashboard using only the existing server-rendered approach. No new libraries, no islands.

| # | Feature | Tab | Effort | Value |
|---|---------|-----|--------|-------|
| W1.1 | **Proposal Kanban view** | Decisions | 3h | Replace flat proposal list with 3-column layout: Pending → Approved → Rejected. Pure CSS grid, same data, better spatial reasoning. |
| W1.2 | **Workflow run timeline** | Ops | 3h | Visual horizontal timeline of today's workflow runs (scheduled, running, completed, failed) with time axis. CSS-only. |
| W1.3 | **Commitment countdown** | Context | 2h | Surface top-3 at-risk commitments with days-until-deadline countdown and owner contact link. Data already in `stakeholder-memory.ts`. |
| W1.4 | **Overnight cycle detail** | Today | 2h | Expand overnight activity summary to show per-phase status (consolidation, connections, tomorrow prep, vault, report) with duration and entity counts. |
| W1.5 | **Skill inventory panel** | System | 3h | List loaded skills with description, status, last-used timestamp. Read-only, uses existing `/skills` endpoint. |
| W1.6 | **Dashboard code split** | — | 4h | Extract render functions from `dashboard.ts` into `dashboard-today.ts`, `dashboard-context.ts`, `dashboard-people.ts`, etc. Phase 0 of the island migration. No behavior change. |
| W1.7 | **Tab badge counts** | Nav | 1h | Show pending proposal count on Decisions tab, stale relationship count on People tab, failed workflow count on Ops tab. |

**Wave 1 total: ~18h**

### Wave 2 — Core Upgrades (Island Architecture)

These require the hybrid island pattern from Section 2. Introduces one charting library.

| # | Feature | Tab | Effort | Value |
|---|---------|-----|--------|-------|
| W2.1 | **Work pulse trend chart** | Today | 4h | 14-day line chart showing daily work pulse score (0-100) with dimension breakdown on hover (commitments, relationships, workstreams, calendar, inbox, momentum). First island — establishes the pattern. |
| W2.2 | **Workstream health sparklines** | Context | 3h | Inline 30-day sparkline next to each workstream health score. Data already computed and stored in `health_snapshots`. |
| W2.3 | **Token usage dashboard** | System | 5h | New sub-panel: daily token consumption by model, cumulative 30-day chart, cost estimate (if pricing available). Requires new API endpoint to aggregate from Copilot SDK usage logs. |
| W2.4 | **Relationship health radar** | People | 5h | When selecting a contact, show radar/spider chart of 6 health signals (recency, frequency, reciprocity, depth, commitments, sentiment) plus 90-day trend line. Data already in `health-scorer.ts`. |
| W2.5 | **Decision timeline visualization** | Decisions | 4h | Interactive timeline showing event chains: trigger → proposal → decision → outcome. `/dashboard/timeline` endpoint already exists. Visual upgrade from text list to connected-dot timeline. |
| W2.6 | **Natural language scheduler** | Ops | 5h | Text input that converts natural language ("every Monday at 9am", "daily at 6:30") to cron expression and adds to scheduler. Requires small NL→cron parser (or LLM call). |
| W2.7 | **Briefing replay enhancements** | Today | 3h | Structure the briefing replay with collapsible sections matching adaptive briefing sections (top priorities, risks, relationships, calendar, commitments). Track which sections the user reads (feedback loop input for M6). |

**Wave 2 total: ~29h**

### Wave 3 — Advanced Features (Mission Control-Inspired)

These are higher-effort features that bring Mission Control's best ideas to Max's single-user model.

| # | Feature | Tab | Effort | Value |
|---|---------|-----|--------|-------|
| W3.1 | **Relationship knowledge graph** | People | 8h | Interactive graph visualization: contacts as nodes, accounts as clusters, workstreams as connecting edges. Click a node to drill into relationship detail. Uses vis-network or cytoscape.js. |
| W3.2 | **Drift detection panel** | System | 6h | Weekly comparison of key metrics (token usage, workflow success rate, proposal approval rate, briefing engagement) vs. 4-week rolling baseline. Alert when drift exceeds 10%. Adapts Mission Control's 4-layer eval into single-agent health monitoring. |
| W3.3 | **Obsidian vault browser** | Context | 6h | Inline vault note preview panel. Show recent vault writes by Max, link to open in Obsidian. Surface notes relevant to today's calendar events (already computed for Obsidian quick-link, extend to show content preview). |
| W3.4 | **Workflow dependency graph** | Ops | 5h | Visual DAG of scheduled workflows showing dependencies and execution order. Highlight the critical path for the overnight cycle. |
| W3.5 | **Flagged mail triage panel** | Comms | 8h | Surface flagged/urgent emails from Graph API with one-click actions: create task, create proposal, defer, dismiss. Moves triage from Outlook to Max's dashboard. Requires Graph mail integration. |
| W3.6 | **Compound risk map** | Today | 5h | Visual representation of cross-signal risks from M6 intelligence layer. Show risk sources (calendar + commitment + contact) as connected nodes with severity. Currently rendered as text pills. |
| W3.7 | **Dashboard persistence** | — | 4h | Cache last-known dashboard state in localStorage. On page load, render cached state immediately, then update with fresh bootstrap data. Eliminates blank-page flash on reload. |

**Wave 3 total: ~42h**

---

## 4. P001 Integration — Todoist Backlog → Dashboard Features

| P001 Backlog Item | Dashboard Feature | Wave | Notes |
|---|---|---|---|
| **Build briefing workflow: daily notes → briefing note → slide/storyline** | W2.7 Briefing replay enhancements | W2 | The dashboard becomes the briefing consumption surface. Section-level engagement tracking feeds the adaptive briefing loop. The upstream workflow (daily notes → briefing) stays in the overnight cycle, not the dashboard. |
| **Create transcript intake workflow: recording → note → tasks → drafts** | Not a dashboard feature | — | This is an orchestrator workflow, not a dashboard panel. Dashboard surfaces the *outputs* (tasks created, notes written) via existing Today and Context tabs. |
| **Standardize Todoist ↔ Obsidian linking** | W1.3 Commitment countdown + W3.3 Obsidian vault browser | W1/W3 | Commitment countdown links to relevant Obsidian notes. Vault browser shows Todoist-linked notes. The standardization work is in the data layer, not the dashboard — but the dashboard *surfaces* it. |
| **Flagged-mail triage with explicit keep/create/defer** | W3.5 Flagged mail triage panel | W3 | Direct mapping. Dashboard becomes the triage surface instead of Outlook. |
| **Skill and tool inventory workflow** | W1.5 Skill inventory panel | W1 | Quick win. Show what Max has, when it was last used, what's active. |
| **Improve People section with org chart, project links** | W3.1 Relationship knowledge graph | W3 | The graph visualization replaces the flat contact list with navigable relationship topology. Org chart is implicit via account groupings. |
| **Enrich Todoist tasks with links to emails + notes** | W3.5 Flagged mail triage + existing Context tab | W3 | The triage panel creates enriched tasks. Context tab already shows tasks with metadata. |
| **Deduplication check (MECE)** | Not a dashboard feature | — | This is an intelligence-layer concern (overnight cycle). Dashboard surfaces dedup warnings as risks/insights in Context tab. |
| **Reusable prompt pack for follow-ups, briefings, slide storylines** | Comms tab enhancement (future) | — | Could surface as quick-action buttons in Comms tab. Not prioritized for W1-W3 because the prompt pack is an orchestrator concern, not a dashboard rendering concern. |

---

## 5. What NOT to Build

Features from Mission Control that don't fit Max:

| Mission Control Feature | Why Not for Max |
|---|---|
| **RBAC / role-based access** | Max is single-user. There is one operator. The three-tier autonomy model (autonomous / gated / always-human) replaces RBAC. |
| **Multi-tenant workspace isolation** | One user, one workspace. No tenant provisioning, no workspace switching. |
| **Google Sign-In with admin approval** | Single-user system accessed on localhost. Token auth in the Express session is sufficient. |
| **Multi-gateway adapters (CrewAI, LangGraph, AutoGen)** | Max uses Copilot SDK exclusively. No agent fleet to coordinate across frameworks. |
| **Quality gates / Aegis review** | Max's proposal queue already gates external actions. Adding another review layer would double the approval friction without adding value for a single operator. |
| **Agent fleet management** | Max is one agent, not a fleet. The Agents panel with lifecycle management, configuration, and monitoring is designed for multi-agent coordination. |
| **Collaborative task comments / @mentions** | No collaborators to mention. Decisions and notes are operator-only. |
| **Webhook delivery management** | Max integrates via native TypeScript modules (Graph, Todoist, Telegram), not webhooks. No outbound webhook delivery to manage. |
| **Provision jobs panel** | No tenants to provision or decommission. |
| **Claude Code bridge** | Max isn't Claude Code. No read-only session integration needed. |
| **Full 4-layer agent eval** | Overkill for single-agent. Adopt drift detection only (W3.2). |
| **Drag-and-drop Kanban** | Proposals are decided (approve/reject), not project-managed. A visual layout (W1.1) improves scanning without the interaction complexity. |

### The General Principle

Mission Control is built for **agent fleet operators** managing multiple AI agents across multiple projects with multiple human reviewers. Max is built for **one operator** with one chief-of-staff agent focused on work context management. Features that serve coordination, collaboration, or fleet governance don't apply.

---

## 6. Summary & Next Steps

| Priority | Action | Owner |
|---|---|---|
| **Now** | Review and approve this document | jcoenen |
| **Wave 1** | Start with W1.6 (code split) — prerequisite for everything else | Niobe/Tank |
| **Wave 1** | Ship W1.1 (Proposal Kanban) and W1.7 (badge counts) as quick visual wins | Niobe |
| **Wave 2** | W2.1 (Work pulse chart) establishes the island pattern — do this first | Niobe |
| **Wave 2** | W2.3 (Token usage) requires new API endpoint — Tank builds data, Niobe builds island | Tank + Niobe |
| **Decision needed** | Choose charting library: Chart.js (more features, larger) vs. uPlot (tiny, fast, time-series only) | Neo/jcoenen |
| **Decision needed** | Choose graph library for W3.1: vis-network (batteries-included) vs. cytoscape.js (more flexible) | Neo/Niobe |
