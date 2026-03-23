---
name: briefings
description: Build daily and weekly briefings across Todoist, Graph API, QMD, and inbox signals for Jonas's Microsoft work.
---

# Briefings

Use this skill when Jonas asks for:

- a daily briefing
- a morning scan
- what needs attention today
- a weekly review
- Monday planning or end-of-week cleanup

## Daily briefing

1. Scan Todoist using the chief-of-staff profile defaults:
   - overdue
   - due today
   - due this week
2. Call `get_calendar_events` for today's and tomorrow's meetings.
3. Call `get_recent_mail` for unread/flagged email.
4. Fall back to WorkIQ only if Graph cache is empty.
5. Check QMD / Obsidian inbox or other staging areas for notes that have gone stale.
6. Present a compact operational briefing:
   - urgent items
   - meetings needing preparation
   - blocked or overdue follow-ups
   - inbox items that need review
   - recommended next actions

## Weekly review

1. Fetch open Todoist tasks across the standard project structure.
2. Identify stale work and tasks that need reclassification.
3. Scan WorkIQ for open commitments, unreplied mail, and important meetings.
4. Summarize:
   - what must move into this week
   - what should move to waiting
   - what looks stale or archive-ready
   - which inbox or vault items still need triage

## Handoffs

- If the user explicitly asks for inbox review or flagging, hand off to `inbox-triage`.
- If a follow-up needs to be drafted or broken down, hand off to `followup-ops`.
- If the issue is mainly note cleanup or project structure, hand off to `notes-and-scaffolding`.

## Guardrails

- Briefings are summaries first, not mutation flows.
- Keep mail actions review-first unless Jonas explicitly asks for deeper inbox handling.
- End with a short ranked action list when possible.
