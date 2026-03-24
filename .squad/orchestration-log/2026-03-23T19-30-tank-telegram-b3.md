# Orchestration Log: Tank Telegram Batch 3 (Task Surface)

**Timestamp:** 2026-03-23T19:30:00Z  
**Agent:** Tank (general-purpose, background)  
**Mode:** Implementation → Batch 3 complete

## Session Summary

Tank created task-surface.ts as a new Telegram inline surface following the exact architecture of proposal-surface.ts and workflow-surface.ts. Added task list/detail screens, done/snooze actions, and integrated callbacks into bot.ts. Task data sourced from entity_catalog (SQLite cache). All mutations dispatch through orchestrator. Build clean, ready for testing.

## Deliverables

- **New File:** `src/telegram/task-surface.ts` (~300 lines)
  - Types: `TaskCallbackAction`, `TaskNavigation`, callback routing
  - Screens: Task list (today/overdue/priority/all filters), task detail with done/snooze buttons
  - Data source: Entity catalog query via `listEntityCatalogRecords`
- **Modified Files:**
  - `src/telegram/bot.ts` — task callback router, `/tasks` shortcut, done/snooze orchestrator dispatch
  - `src/telegram/command-palette.ts` — tasks palette with Today/Overdue/Pending buttons
- **Decision:** `.squad/decisions/inbox/tank-telegram-b3.md`
- **Status:** Build clean, ready for testing

## Key Decisions

1. **Data source is entity_catalog, not live MCP.** Fast, offline-safe, freshness tied to task-sync workflow.
2. **Done/Snooze dispatch through orchestrator.** Autonomous-tier per autonomy model; no direct Todoist REST client.
3. **Task ID is `sourceKey` (Todoist ID), not `canonicalId`.** Brevity and MCP tool compatibility; fits Telegram 64-byte callback_data limit.
4. **Tasks palette replaces old palette.** Links to `task:list:today:0`, `task:list:overdue:0`, `proposal:list:pending:0`.

## Integration Points

- Reuses Batch 2 `formatCompactCard()` for list formatting
- Callback router pattern identical to proposal/workflow surfaces
- Orchestrator mutations are autonomous-tier

## Watch-outs

- Stale data if task-sync workflow runs infrequently
- Callback_data 64-byte limit edge cases (unlikely with numeric Todoist IDs)
- Done/Snooze latency (full orchestrator loop)

## Next Steps

Batch 3 complete and integrated. Batch 4 (quick-action `/next`) ready to start.
