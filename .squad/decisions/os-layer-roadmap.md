# Max OS Layer Roadmap

**Author:** Trinity — Product Strategist  
**Date:** 2026-03-22  
**Status:** Draft — pending coordinator review

---

## The North Star

Max operates as a continuous layer around the user's work life — not a chatbot you prompt, but a system that already knows what's happening, surfaces what matters, and handles the menial so the user can focus on high-value work. Mobile via Telegram. Desktop via an evolved dashboard. Shared brain via Obsidian.

---

## Autonomy Model (non-negotiable across all milestones)

| Action type | Who acts |
|---|---|
| Internal tasks, Todoist, Obsidian upkeep, triage, analysis | Max, autonomously |
| Email drafts, calendar invites/changes | Max drafts → user reviews in Outlook |
| Direct messages to people | Always human — Max never sends |

This governs every feature. Do not ship anything that blurs these lines.

---

## Milestone 1: Foundation
**Theme: Get eyes on the data**

### What gets built
1. **Microsoft Graph API integration** — OAuth2 authentication, token refresh, scoped to: Calendar (read), Mail (read + draft), OneDrive (read)
2. **Calendar data pipeline** — Fetch today + next 7 days of events into a structured internal model (title, attendees, time, location, Teams link)
3. **Email data pipeline** — Fetch unread/recent mail (last 24h) into a structured model (sender, subject, body snippet, thread ID); no sending
4. **Credential/secret store** — Secure storage for Graph tokens, separate from existing env vars
5. **Data freshness layer** — Lightweight scheduler that refreshes calendar + email on interval (every 15–30 min), not on every request

### What the user can do that they couldn't before
- Nothing visible yet. This milestone is infrastructure only.

### Dependencies
- Microsoft Entra app registration (user must create, hand over client ID + secret)
- Existing scheduler/workflow runner (already present)

### What NOT to build here
- No UI changes
- No email drafting
- No Obsidian auto-upkeep
- No Telegram push notifications
- No AI analysis of mail/calendar — raw data ingestion only

### Success criteria
- `graph-calendar` and `graph-mail` modules exist and return structured data
- Token refresh works silently without user intervention
- Calendar + mail data is accessible to other workflow modules via internal API
- No credentials in source code or logs

---

## Milestone 2: Daily Operating Rhythm
**Theme: Morning briefing becomes genuinely intelligent**

### What gets built
1. **Calendar-aware briefing** — Morning briefing includes today's meetings: who, what, prep needed, Teams links
2. **Email triage summary** — Overnight/morning email digest surfaced in briefing: flagged senders, action items, threads needing response
3. **Risk flagging** — Detect: meeting with no prep material, back-to-back blocks with no buffer, open follow-ups due today, emails from key contacts unanswered >24h
4. **Workstream context injection** — Briefing pulls open Todoist tasks and relevant Obsidian project notes to give Max full daily context before generating output
5. **"What moved overnight" section** — Diff: what changed vs. yesterday (new emails, calendar changes, task updates)

### What the user can do that they couldn't before
- Wake up and read one Telegram message that replaces scanning email + calendar + tasks separately
- Immediately see what's at risk today without context-switching
- Trust that Max knows about the meeting at 9am AND the open customer follow-up due today

### Dependencies
- Milestone 1 complete (Graph calendar + mail data available)
- Existing morning briefing workflow (extend, don't rebuild)
- Existing Obsidian read access
- Existing Todoist integration

### What NOT to build here
- No email drafting (that's M3)
- No proactive push notifications beyond the morning briefing
- No Obsidian writes (read-only at this stage)
- No dashboard changes

### Success criteria
- Morning briefing mentions today's meetings by name, with attendees
- At least one risk flag is surfaced on a day when a risk exists (test this manually)
- Briefing includes "what moved overnight" with actual delta content
- Briefing generation time stays under 60 seconds

---

## Milestone 3: Proactive Push
**Theme: Max initiates without being asked**

### What gets built
1. **Meeting prep nudges** — 24h and 1h before meetings with external attendees or key accounts: Max sends Telegram message with context (agenda, last interaction, open items)
2. **Email draft generation** — For flagged emails needing response, Max drafts a reply and queues it in the proposal/permission system; user reviews in Outlook (or via dashboard) before any send
3. **Follow-up draft automation** — After meetings end (detected via calendar), Max drafts follow-up email + creates Todoist tasks; both go to proposal queue
4. **Inbox triage enhancement** — Existing triage workflow gets email signal: incoming mail from known contacts creates Todoist tasks or flags via Telegram automatically
5. **Telegram push for breaking context** — Max messages user when: a calendar change happens, a flagged sender emails, a task becomes overdue

### What the user can do that they couldn't before
- Walk into a meeting already briefed without doing any prep manually
- Get draft follow-ups ready to send without writing them from scratch
- Never miss an important email from a key contact during the workday
- Review and send email drafts natively in Outlook (Max writes, user approves)

### Dependencies
- Milestone 2 complete
- Email draft API (Graph Mail send — scoped to drafts folder, NOT send)
- Proposal/permission system already exists — wire email drafts through it
- Telegram bot already exists — add push capability (outbound messages)

### What NOT to build here
- No autonomous email sending — ever
- No calendar event creation or modification yet
- No Obsidian writes yet
- No dashboard redesign

### Success criteria
- User receives meeting prep nudge on Telegram ≥1h before a real meeting
- At least one email draft appears in Outlook Drafts folder, authored by Max, before user touches it
- Follow-up Todoist task is created automatically after a meeting without user prompting
- Zero emails sent without explicit user approval

---

## Milestone 4: Shared Brain
**Theme: Obsidian auto-upkeep is live and trustworthy**

### What gets built
1. **Meeting note auto-creation** — After every meeting on calendar, Max creates/updates an Obsidian note in the correct project or area folder: attendees, date, context from email thread, action items as tasks
2. **Follow-up sync** — Completed/updated Todoist tasks sync back into linked Obsidian notes (close the loop)
3. **Person context updates** — When a key contact emails or appears in a meeting, Max updates their `50 People` note with latest interaction timestamp and any relevant context
4. **Weekly review draft** — End of week: Max drafts a weekly review note in Obsidian (open items, wins, what moved) for user to edit and ratify
5. **Vault health checks** — Detect stale notes (no update in 30d), broken links, orphaned tasks — surface in weekly review or morning briefing

### What the user can do that they couldn't before
- Open Obsidian and find meeting notes already there after every meeting
- Trust that the people notes reflect recent interactions without manual upkeep
- Weekly review takes 10 minutes instead of 30 because the draft is already written
- Shared brain is real: Max's context matches what's in the vault

### Dependencies
- Milestone 3 complete (post-meeting trigger exists from follow-up automation)
- Existing Obsidian write access
- Vault structure must follow existing PARA rules (read `40 Resources/PARA Rules.md` before any write)
- Person note schema from `40 Resources/METADATA_SCHEMA.md`

### What NOT to build here
- No personal life notes — work vault only
- No restructuring of existing vault organization
- No AI-generated content that gets written without structured schema (free-form AI dumps are noise)
- No calendar actions

### Success criteria
- After 5 consecutive meetings, each has a corresponding Obsidian note created without user action
- People notes for at least 3 key contacts are updated automatically within 24h of interaction
- Weekly review draft exists in vault every Friday before EOD
- Zero vault corruption or broken PARA routing (spot-check 10 notes)

---

## Milestone 5: Co-work Dashboard
**Theme: Desktop becomes a true co-work surface**

### What gets built
1. **Today panel** — Left rail: today's calendar timeline, next meeting countdown, current focus block
2. **Live context panel** — Center: active workstream, open tasks for today, flagged emails, key risks — updated in real time (not on page refresh)
3. **Proposal queue UI** — Right rail: email drafts and proposals from Max ready for review; one-click approve/edit/reject; approved emails push to Outlook Drafts
4. **Obsidian quick-link** — Surface the most relevant vault note for current context (current meeting's project note, active task's linked note)
5. **Briefing replay** — Access today's morning briefing at any time from dashboard, with drill-down into each flagged item

### What the user can do that they couldn't before
- Sit at desktop and co-work with Max rather than bouncing between Outlook, Todoist, Obsidian, and Telegram
- Review and action Max's proposals without leaving the dashboard
- See the full picture of today without switching tools

### Dependencies
- Milestones 1–4 complete (all data sources live)
- Existing dashboard (port 7777) — extend, don't rebuild
- Real-time data layer (SSE or WebSocket) for live panel updates
- Proposal/permission system API must be queryable from dashboard

### What NOT to build here
- No new integrations at this stage — dashboard consumes existing data
- No mobile-specific features (Telegram covers mobile)
- No drag-and-drop calendar editing or complex scheduling UI

### Success criteria
- Dashboard opens and shows today's calendar, open tasks, and proposal queue within 3 seconds
- User can approve an email draft from the dashboard and verify it appears in Outlook Drafts
- Live context panel updates when a new email arrives without page refresh
- User reports reduced need to open Outlook, Todoist, Obsidian separately during a workday

---

## Milestone 6: Full OS Layer
**Theme: Context switching minimized, loop closed**

### What gets built
1. **Cross-signal intelligence** — Max correlates calendar + email + tasks + vault to surface non-obvious risks (e.g., "You have a QBR in 3 days, no prep started, and 4 open action items from the last meeting")
2. **Workstream health scoring** — Each active project/account gets a weekly health score: cadence, open items, last touch, risk level — visible in dashboard and briefing
3. **Calendar draft actions** — Max proposes new meetings or reschedules (queued as proposals, user approves) — gated, never autonomous
4. **Adaptive briefing** — Briefing structure adjusts based on day type (heavy meeting day vs. deep work day), flagging what type of day it is and what the user should protect
5. **Continuous learning loop** — Max tracks which proposals the user approves/rejects/edits to refine future drafts (simple feedback log, not ML)

### What the user can do that they couldn't before
- Get proactive warnings about strategic risks, not just tactical ones
- See at a glance which workstreams are healthy vs. drifting
- Have Max propose calendar actions (block time, schedule follow-up) with one-tap approval
- Briefing feels personalized to the actual shape of the day

### Dependencies
- All previous milestones complete
- Sufficient historical data (≥4 weeks of usage) to make health scores meaningful
- User feedback loop from proposal queue (approve/reject/edit events must be logged)

### What NOT to build here
- No personal life integration (still out of scope)
- No fully autonomous calendar management
- No third-party integrations beyond the current stack (no Slack, no Teams integration beyond existing)

### Success criteria
- User reports ≥50% reduction in time spent on context-switching and menial upkeep (qualitative)
- Workstream health scores are visible and accurate for all active projects
- At least one cross-signal risk flag is surfaced per week that the user would not have caught manually
- Proposal approval rate >60% (Max's drafts are good enough to use with minor edits)

---

## Sequencing Summary

```
M1: Foundation          [Graph auth + data pipelines]          ~1–2 weeks
M2: Daily Rhythm        [Intelligent briefing]                 ~1–2 weeks  (depends on M1)
M3: Proactive Push      [Nudges + draft queue]                 ~2 weeks    (depends on M2)
M4: Shared Brain        [Obsidian auto-upkeep]                 ~2 weeks    (depends on M3)
M5: Co-work Dashboard   [Desktop surface]                      ~2 weeks    (depends on M4)
M6: Full OS Layer       [Cross-signal intelligence]            ~2–3 weeks  (depends on M5 + data history)
```

Total to full OS layer: **~10–13 weeks** if milestones are executed cleanly, one at a time.

---

## What We Are Not Building (anywhere in this roadmap)

- Personal life integration (family, health, personal finance) — explicitly out of scope
- Slack, Teams chat, or any messaging platform beyond Telegram
- Autonomous email sending — the gating principle is permanent, not phased
- New vault structures or PARA overrides — we follow the existing schema
- A new mobile app — Telegram is sufficient for mobile
- ML/AI model training — we use existing LLM capabilities, no custom training

---

*Written by Trinity. Ping the coordinator if scope decisions here conflict with implementation constraints.*
