# Orchestration Log: Tank Telegram Batches 1 & 2

**Timestamp:** 2026-03-23T19:30:00Z  
**Agent:** Tank (general-purpose, background)  
**Mode:** Implementation → Batches 1 & 2 complete

## Session Summary

Tank implemented Telegram operator loop Batches 1 & 2 in parallel with Switch tests. Rerun buttons on workflow detail screens, `trigger:<slug>` callbacks for one-tap workflow execution, compact card formatter with 1200-char soft cap, `TELEGRAM_COMPACT_STYLE_HINT` LLM guidance, and rich `/status` keyboard with tappable proposal/run counts.

## Deliverables

- **Batch 1 (Rerun/Trigger):** 🔄 Rerun button on completed/failed runs, `trigger:` prefix for command palette triggers (Briefing, Tasks, Ops)
- **Batch 2 (Compact Cards):** `formatCompactCard()` formatter, `/status` now returns rich keyboard with linked list views, LLM style hint prepended to Telegram prompts
- **Decision:** `.squad/decisions/inbox/tank-telegram-b1b2.md`
- **Status:** Build clean, all tests passing

## Key Decisions

1. **Rerun creates fresh `manual` trigger run**, not replay. Dispatches matching command prompt.
2. **`TRIGGER_SLUG_TO_COMMAND` is static map.** Deterministic slug → prompt routing (handles both short names and scheduler slugs).
3. **`buildStatusCard` breaking change.** Returns `{ text, keyboard }` instead of plain string. Single consumer (bot.ts) updated.
4. **Compact style hint is prompt-level.** Prepend LLM instruction rather than post-process output.

## Integration Points

- Feeds upstream to Batch 3 (task surface) — card formatter reused
- Enables Batch 4 (quick-action `/next`) — trigger buttons + compact card pattern
- Backward-compatible with existing proposal/run surfaces

## Next Steps

Batch 3 (Task Surface) ready to start. Batch 4–5 defer.
