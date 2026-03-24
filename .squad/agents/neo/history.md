# Neo — History

## Core Context

- **Project:** A comprehensive weekend review and execution plan to level up Max based on the repository status and follow-on analysis.
- **Role:** Lead
- **Joined:** 2026-03-20T23:15:25.024Z
- **Summary:** Work has moved through M1 memory, M2 relationship intelligence, M3 sleep-time learning, R1 reliability, and Telegram/operator planning. Keep the record focused on overnight consolidation, morning-brief integration, and follow-on vault work.

## Learnings

<!-- Append learnings below -->

### M3 Sleep-Time Learning — shipped (2026-03-24)

- M3 architecture is now implemented as a 02:00 daemon-driven overnight cycle with five phases, three new tables, and zero new tools.
- Tank shipped the execution work and restarted the daemon; the architecture note was merged into decisions.
- This closes the gap between the sleep-time learning spec and the running overnight pipeline.

### M3 Sleep-Time Learning architecture (2026-03-24)

- Five-phase overnight cycle: memory consolidation, connection discovery, tomorrow prep, vault consolidation, overnight report.
- Idempotent and non-destructive; phase failures are isolated and the overall cycle can complete partially.
- State surfaces through `overnight_cycle_runs`, `connection_insights`, `tomorrow_prep`, and `max_state.overnight_report`.

### M2 Relationship Intelligence architecture (2026-03-24)

- Two new tables, four relationship modules, and one new tool (`get_relationship_health`) defined the scoped M2 rollout.
- The design stays low-friction by extending existing surfaces instead of widening the tool budget.
- M2 continues to underpin the relationship-aware context used by M3 tomorrow prep and vault consolidation.

### M1 Remembering Machine architecture (2026-03-24)

- Tier 1 core context is still assembled dynamically from SQLite.
- Recall frequency, session reflections, and cached core-context refresh remain the base memory layer.
- M1 remains the foundation that M2 and M3 build on.
