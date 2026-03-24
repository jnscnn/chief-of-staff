# ACP & Session Flooding Analysis

**Date:** 2025-07-30  
**Author:** Neo (Lead)  
**Status:** Analysis complete

---

## Executive Summary

Max is **not flooding sessions** in the traditional sense. The architecture already consolidates LLM traffic onto a single persistent orchestrator session with SDK-managed compaction. However, there are real concerns about **context accumulation**, **system message weight**, **tool count pressure**, and **WorkIQ priming overhead** that reduce headroom and could degrade model performance over a full workday. ACP (Agent Client Protocol) is relevant as a future transport layer for specialist coordination but is not an immediate fix for any current bottleneck.

---

## 1. Current Session Architecture

### Sessions in play

| Session | Type | Lifecycle | Model |
|---------|------|-----------|-------|
| Orchestrator | Persistent | Created once, resumed across daemon restarts via stored session ID | Auto-routed (gpt-4.1 / claude-sonnet-4.6 / claude-opus-4.6) |
| Classifier | Persistent | Created lazily, reused | gpt-4.1 (fixed) |
| WorkIQ prime | Ephemeral | Created at startup + every ~10 min (cooldown-gated) | Current model |
| Worker sessions | Ephemeral | Created on-demand per specialist/task, destroyed after completion | Current model |

### How the orchestrator works

The orchestrator (`src/copilot/orchestrator.ts`) maintains **one long-lived CopilotSession** with `infiniteSessions` enabled:

```typescript
const infiniteSessions = {
  enabled: true,
  backgroundCompactionThreshold: 0.80,  // Compact at 80% context usage
  bufferExhaustionThreshold: 0.95,       // Hard limit at 95%
};
```

Messages are serialized through a queue — one message processes at a time. Background workflows, user messages (Telegram/TUI), and worker completions all flow through the same session. The session ID is persisted to SQLite and resumed across daemon restarts.

**Verdict: Session creation is well-controlled.** The orchestrator creates at most 1 session per daemon lifecycle (or on model switch, which invalidates the session).

### Workers

Workers are created via `create_worker_session` tool calls and are **correctly ephemeral** — they `destroy()` after task completion for non-attached workers. Each worker gets its own system message (the full orchestrator system message + a specialist addendum), its own MCP server selection, and its own permission handler. Workers run in the background and feed results back as a new orchestrator turn.

### WorkIQ priming

The WorkIQ EULA acceptance flow creates an ephemeral session each time it fires. It has sensible guards:
- 10-minute cooldown between successful primes
- Exponential backoff on failures (30s base, 10min max)
- Concurrent call coalescing
- Creates a session, sends one message, destroys it

At worst this adds ~6 ephemeral sessions/hour during active operation. The sessions are very short-lived.

---

## 2. Session Flooding Signals

### Message volume on the orchestrator session

On a typical workday with "delegate" autopilot mode, the orchestrator processes:

| Source | Volume | Notes |
|--------|--------|-------|
| LLM-dispatched workflows | ~8/day | morning-brief, context-refresh, memory-promotion, task-sync, daily-summary, follow-through-loop, weekly-review-draft, meeting-note-sync |
| Interval workflows (LLM) | ~9/day | inbox-delta (3h interval, ~4/day), meeting-prep-scan (2h, ~5/day) |
| Worker completions | ~5-15/day | Background results fed back as orchestrator turns |
| User messages | Variable | Telegram + TUI interactions |
| **Total orchestrator turns** | **~25-40/day** | Plus user messages |

Five native workflows bypass the LLM entirely: `graph-refresh` (every 20 min), `health-refresh`, `people-notes-sync`, `vault-health-check`, `overnight-consolidation`. These run as direct TypeScript function calls.

**Assessment:** This is not excessive for a persistent session with compaction. The SDK's `infiniteSessions` feature handles context window management. However, each workflow turn adds substantial prompt content (dedup instructions, reflection prompts, context sections) that accumulates before compaction kicks in.

### System message weight

The system message (`src/copilot/system-message.ts`) renders to **~29KB of static text**, plus dynamic sections:
- Chief-of-staff profile block (~1.5KB)
- Autonomy profile block (~2KB)
- Obsidian operating model block (~1.5KB)
- Core context block (variable, could be several KB)
- Memory summary block (variable)

Estimated total: **~35-45KB per session creation**, which is roughly **8,000-12,000 tokens**. This is sent on every session creation and every session resume. For the persistent orchestrator, this is fine (sent once). For ephemeral workers, each worker pays this cost.

### Tool count pressure

- **78 native tools** defined via `defineTool()`
- **Hard API limit: 128 tools** per session
- **Orchestrator MCP budget: 30 tools** (QMD 8 + Todoist 10 + WorkIQ 12)
- **Effective orchestrator total: ~108 tools** — under the limit but with only 20 tools of headroom
- Workers get different MCP subsets based on the specialist profile

The `MAX_COPILOT_SESSION_TOOLS = 125` cap exists as a soft limit, and tool selection is already role-aware (orchestrator gets only workflow-essential MCP servers; reference/browser servers go to workers). This is a well-designed split, but native tool growth is approaching the ceiling.

### Dedup between workflows

The `shown_items` / `get_shown_items` / `mark_items_shown` system provides dedup across recurring background workflows. Workflows check recently surfaced items before reporting them again. User-triggered runs deliberately bypass this dedup (they should always show fresh data).

**Gap:** There is no dedup between a user asking "check my inbox" and the next scheduled `inbox-delta` run. The `inbox-delta` will run its own dedup against `shown_items`, which would include anything the user-triggered run surfaced via `mark_items_shown`. This is correct behavior — the dedup works in one direction (background suppresses if already shown) but doesn't suppress the scheduled run itself.

### Workflows that may produce low-value output

- `meeting-note-sync` (hourly): If no meetings ended recently, this runs the LLM to discover there's nothing to do. Could be short-circuited with a calendar check before dispatch.
- `meeting-prep-scan` (every 2h): Similar — if there are no upcoming meetings in the next 2-3 hours, the scan may be wasted.
- `memory-promotion` (daily): Always runs through the LLM even when there are no memories to promote.

These aren't flooding the system, but they add unnecessary turns that accumulate context on the persistent session.

---

## 3. ACP Analysis

### Two different "ACP"s

There are two protocols both abbreviated ACP, and they serve different purposes:

1. **Agent Client Protocol** (agentclientprotocol.com) — Standardizes how editors/IDEs communicate with coding agents. Think LSP for AI. Copilot CLI already implements this as an ACP server. GitHub announced public preview in January 2026. JetBrains, Zed, and others support it.

2. **Agent Communication Protocol** (agentcommunicationprotocol.dev, IBM/Linux Foundation) — Standardizes agent-to-agent communication for multi-agent systems. RESTful/JSON-RPC, supports discovery, delegation, and shared state.

When `status.md` says "keep ACP in mind," it refers to the **Agent Client Protocol** — the protocol layer that Copilot CLI already uses for editor integration, and which could theoretically be used for agent-to-agent coordination if Max's specialists become standalone ACP agents.

### What "ACP-aware in shape" means concretely

The specialist registry (`src/copilot/specialist-registry.ts`) already abstracts the transport layer:

```typescript
export type SpecialistTransport = "copilot-session";
```

This is a type union with exactly one member today. The registry stores structured metadata per specialist (MCP profiles, trigger hints, preferred skills, system message addenda) that could map directly to ACP agent capability descriptors. If ACP matures with proper agent-to-agent messaging, the transport could be extended to `"copilot-session" | "acp"` without rewriting the registry.

The specialist session plan resolver (`resolveSpecialistSessionPlan`) already returns a structured plan with working directory, initial prompt, and skip flags — this is effectively an ACP "task request" shape.

### Would ACP help with Max's current architecture?

| Concern | ACP relevance | Assessment |
|---------|--------------|------------|
| Session isolation | ✅ Could help | ACP agents would run in their own process with their own session, not as workers sharing the orchestrator's CopilotClient |
| Worker coordination | ⚠️ Partial | ACP defines message exchange but not orchestration logic. Max would still need its own coordination layer |
| Tool routing | ❌ Not relevant | Tool routing is already handled by MCP server selection per role. ACP doesn't change this |
| Message dedup | ❌ Not relevant | Dedup is application-level logic. ACP is a transport protocol |
| Session count reduction | ❌ Not relevant | ACP would likely increase session/process count (each specialist becomes a standalone agent) |
| Context pressure | ✅ Could help | Specialist agents with their own context windows wouldn't pollute the orchestrator's context |

### Is the Copilot SDK already ACP-aware?

Yes. The Copilot CLI can run as an ACP server (`copilot --acp --stdio` or `--port`). However, this is for **external clients** (editors, IDEs) connecting to Copilot CLI — not for agent-to-agent orchestration within a single application.

Max's current model (spawning `CopilotSession` workers via the SDK) is a different pattern — it's internal multiplexing of sessions on a single CopilotClient process, not inter-process ACP communication.

---

## 4. Recommendations

### Quick wins (no architectural changes)

1. **Short-circuit empty workflows.** Before dispatching `meeting-note-sync`, `meeting-prep-scan`, and `memory-promotion` to the LLM, check if there's actual work to do (calendar events that ended recently, upcoming meetings, memories with high recall counts). Skip the LLM turn entirely if not. This could save 5-10 orchestrator turns/day.

2. **Trim the system message.** The 29KB system message repeats information the model already has from tools. The "Tool Usage" section (~5KB) largely duplicates tool descriptions. Consider moving it to a `recall`-able reference or a skill file instead of baking it into every session's system prompt.

3. **Monitor context compaction.** Add lightweight observability to track when `infiniteSessions` compaction fires and what percentage of context is being used. This will tell you whether the ~30-40 daily turns are actually causing pressure or if the compaction threshold is rarely hit.

4. **Reduce WorkIQ prime frequency.** The 30-second health check calls `primeAcceptedWorkIqSession` on every tick. The 10-minute cooldown prevents actual session creation, but the check itself adds noise. Consider lengthening the health check interval to 60-120 seconds — the orchestrator session has its own reconnection logic.

### Medium-term (specialist model improvements)

5. **Evaluate specialist session pooling.** Frequently-used specialists (workspace-research, knowledge-base-curation) could maintain a warm session that's reused across invocations instead of creating and destroying a session each time. The `attached` worker pattern already supports this but isn't used for specialist sessions.

6. **Decouple specialist system messages.** Workers currently receive the full orchestrator system message plus a specialist addendum. Specialist workers don't need the full orchestrator prompt — they don't handle Telegram routing, auto-mode, or session management. A leaner specialist system message would reduce token overhead per worker session.

### Longer-term (ACP integration)

7. **Don't adopt ACP for specialist coordination yet.** The Agent Client Protocol is designed for editor-to-agent communication, not orchestrator-to-worker coordination within a single daemon. Max's current pattern (SDK session multiplexing) is more efficient than spawning separate ACP agent processes. Wait until ACP matures with explicit multi-agent coordination primitives.

8. **Keep the transport abstraction.** The `SpecialistTransport` type and structured session plans are the right shape. When ACP or a similar protocol adds agent-to-agent delegation, Max can add a new transport without rewriting the specialist registry.

9. **Consider ACP for external specialist agents.** If Max ever needs to delegate to agents running on different machines or in different processes (e.g., a dedicated document-prep agent running in a separate environment with Office COM access), ACP would be the right transport. The current `"copilot-session"` transport only works for in-process SDK sessions.

### What NOT to do

- **Don't reduce session count.** Max already uses 1 persistent session + ephemeral workers. There's nothing to consolidate.
- **Don't batch messages.** The queue already serializes processing. Batching multiple workflow prompts into a single turn would make error handling and observability worse.
- **Don't consolidate tools.** 78 native tools is high but under the limit, and the orchestrator/worker split already keeps each session within bounds. Reducing tools would remove capabilities.

---

## 5. Summary

Max's session architecture is fundamentally sound. The persistent orchestrator session with `infiniteSessions` compaction is the right model for a 24/7 daemon. The real optimization opportunities are in reducing unnecessary LLM turns (short-circuit empty workflows), trimming the system message weight, and keeping specialist sessions lean. ACP is worth tracking but premature to adopt — Max's internal session multiplexing is more efficient than inter-process agent communication for the current scale.
