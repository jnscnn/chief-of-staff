# Autonomous Work Loop — Ralph Status Note
**Date:** 2026-03-22  
**By:** Ralph (Work Monitor)  
**PID:** 53524  

## What is running

A detached PowerShell background process (PID 53524) running:
`C:\Users\jcoenen\.copilot\session-state\6981b941-bd9a-486c-8db4-bdbca04de224\files\autonomous-loop.ps1`

It sends one work prompt to Max's orchestrator via the HTTP API every 15 minutes.
Max spawns worker sessions to actually implement the code changes.

## Work queue (5 todos)

1. **memory-schema-migration** (in_progress at ~23:37) — Add work_context/contacts/push_events tables + helper functions to db.ts
2. **memory-tools-registration** (pending) — Register get_work_context, update_work_context, get_contacts, update_contact tools in tools.ts
3. **memory-briefing-integration** (pending) — Wire work context into morning-brief workflow prompt
4. **memory-system-message** (pending) — Extend system message with work context tool descriptions
5. **memory-context-refresh** (pending) — Add context-refresh scheduled workflow (every 4h, off by default)

## Files

| File | Purpose |
|------|---------|
| `autonomous-loop.ps1` | Main 15-min loop (in session files dir) |
| `send-to-max.mjs` | Node.js SSE+HTTP helper that posts to Max API |
| `autonomous-loop.log` | Live log (same session files dir) |
| `~/.max/memory-work-state.json` | Per-todo state (pending/in_progress/done/failed) |
| `prompt-memory-*.txt` | One prompt file per todo (session files dir) |

## How to check progress in the morning

```powershell
# See current todo state
Get-Content C:\Users\jcoenen\.max\memory-work-state.json | ConvertFrom-Json | Select-Object -ExpandProperty todos | Format-Table id, status, completedAt -AutoSize

# See loop log
Get-Content 'C:\Users\jcoenen\.copilot\session-state\6981b941-bd9a-486c-8db4-bdbca04de224\files\autonomous-loop.log' | Select-Object -Last 40

# Check if process is still running (PID 53524)
Get-Process -Id 53524 -ErrorAction SilentlyContinue
```

## To stop the loop

```powershell
Stop-Process -Id 53524 -Force
```