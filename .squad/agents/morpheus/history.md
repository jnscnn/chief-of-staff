# Morpheus — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Code Reviewer
- **Joined:** 2026-03-20T23:15:25.036Z

## Learnings

<!-- Append learnings below -->

📌 Team update (2026-07-22): OS layer vision locked. Autonomy model (3-tier gating), Graph API via native TS module, Obsidian auto-upkeep as first-class feature, work-only scope. See decisions.md + .squad/decisions/os-layer-roadmap.md + os-layer-architecture.md for full detail.

### M6 Decision Intelligence complete (2026-03-24)
- ROADMAP COMPLETE recorded after the M6 decision merge and final history sync.
- The team’s work now ends with Max as a complete OS layer.

### Graph refresh / meeting-note review (2026-03-24)
- Primary failure mode: Graph is effectively disabled when `GRAPH_CLIENT_ID` is missing. `graphConfig.isConfigured` is just `!!GRAPH_CLIENT_ID`, `initGraph()` logs a warning and returns, and `runGraphRefresh()` bails out with `[]` instead of failing.
- Calendar and mail cache are persisted in SQLite (`graph_calendar_cache`, `graph_mail_cache`), but an unconfigured Graph path never writes anything. An empty cache is therefore expected, not a database corruption signal.
- Scheduler timing is a secondary design gap, not the main incident: interval workflows do not run immediately on cold start when `lastRunAt` is absent, so first population can lag by one interval. But in this incident the stronger cause was missing Graph config, because scheduled `graph-refresh` runs were completing repeatedly with zero changes and the cache remained empty.
