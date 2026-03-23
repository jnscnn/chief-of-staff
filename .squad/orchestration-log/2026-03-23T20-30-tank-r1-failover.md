# Orchestration Log: Tank R1 Failover

**Timestamp:** 2026-03-23T20:30:00Z  
**Agent:** tank-r1-failover (general-purpose, background)  
**Mode:** Implementation → failover wiring

## Session Summary

Tank implemented the deterministic WorkIQ-to-Graph failover path for inbox delta. The scheduler now chooses the Graph fallback prompt when WorkIQ is unhealthy, and the user sees the same triage shape without infra chatter.

## Deliverables

- **R1.2:** WorkIQ-to-Graph failover wiring in `.squad/decisions/inbox/neo-r1-specs.md`
- **Status:** ✅ Build clean

## Key Decisions

1. `isWorkIqHealthy()` is the dispatch-time gate for inbox-delta fallback.
2. Graph fallback must reuse the existing inbox-triage contract and never surface WorkIQ jargon to the user.
