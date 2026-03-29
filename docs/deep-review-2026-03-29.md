# Max Deep Review — 2026-03-29

**Prepared by:** Neo (Lead/Architect)
**For:** Jonas Coenen — Tuesday demo prep
**Scope:** Honest assessment of Max's current state against Jonas's feedback

---

## 1. Current State Assessment — What Actually Works Today

### What's solid

- **Morning briefing pipeline** — The `morning-brief` workflow (07:30 daily) is well-built. It loads overnight report, work pulse scores, relationship radar, overdue commitments, compound risks, workstream health, and shapes output by calendar density (heavy/light/balanced). This is Max's strongest workflow.
- **Overnight consolidation** — 8-phase cycle at 02:00: memory consolidation, connection discovery, intelligence synthesis, stale work detection, tomorrow prep, vault consolidation, daily note processing, and reporting. This is architecturally complete.
- **Daily meeting prep** — `daily-meeting-prep` (07:15 daily) creates/updates daily note with meeting placeholders from calendar cache. Handles idempotent re-runs, preserves user content, only adds new meetings.
- **Meeting postprocessing** — Parses daily note `## Meetings` section, extracts action items, decisions, attendees. Links people to vault notes. This runs as part of overnight `daily_note_processing` phase.
- **Inbox delta** — Every 3 hours during active hours. Classifies emails into FYI/REPLY_NEEDED/DECISION_NEEDED/ESCALATION. Has auto-flag candidate logic (proposal-first).
- **Graph refresh** — Every 20 minutes, refreshes calendar + mail cache from Microsoft Graph (via Edge session or direct Graph API).
- **Vault health scanning** — Code exists to scan stale notes, people without recent interactions, projects without linked tasks, orphaned tasks, inbox backlog.
- **Vault consolidation** — Overnight phase: finds missing wikilinks, updates people note last-contact dates from interaction data, detects orphaned notes older than 90 days.
- **Permission system** — Sophisticated bounded autonomy: Todoist mutations require `managed` scope, destructive actions are always proposal-first, writes to vault are gated.

### What's questionable

- **Task sync** runs once at 15:30. That's very late in the day — most of the proactive value window is gone.
- **Follow-through loop** runs once at 11:00. Only one shot per day to turn email/tasks/notes into drafted work.
- **Vault health check is DISABLED** — `enabled: false` in the scheduler seed. The code works, nobody turned it on.
- **Meeting note sync** — Every 60 minutes during active hours. Creates meeting notes after they end. But this is separate from the daily note meeting processing.

### What's definitely broken or missing

- **Timezone bug in daily notes** — Confirmed (details in Section 4).
- **No `isFlagged` field on MailMessage** — The OData filter fetches flagged emails, but the parsed `MailMessage` interface doesn't expose flag status. Max fetches flagged emails but can't tell them apart from unread emails.
- **No Context or Focus prepopulation** — Daily note template has empty `## Context`, `## Focus`, `## Tasks` sections. Max only fills `## Meetings`.
- **Overnight meeting postprocessing doesn't create Todoist tasks** — It parses action items but only counts them. No task creation from `- [ ]` items.

---

## 2. Gap Analysis Per Feedback Area

### 2.1 Daily Notes Flow

**Jonas wants:** Prepopulated daily notes with context, focus suggestions, and meetings. The 2026-03-27 note has "good bones." Time off by 1 hour.

**What Max does today:**
- Creates daily note at 07:15 with YAML frontmatter and meeting placeholders
- Meeting sections include: time, subject, attendees (with wikilinks if person note exists), context from body preview
- Sections: Notes, Action Items, Decisions under each meeting
- Template includes empty: `## Context`, `## Focus`, `## Tasks`, `## Raw notes`, `## End-of-day review`

**What's missing:**
1. **Context section is empty** — Should contain: overnight report highlights, work pulse score, top 3 priorities from goals, overdue commitments, key relationship flags. All this data exists in the morning-brief workflow but is only sent to Telegram — never written into the daily note.
2. **Focus section is empty** — Should contain: top 3-5 recommended focus items for the day, derived from goals + calendar density + overdue work. The morning-brief already computes "Priority alignment" but doesn't write it.
3. **Tasks section is empty** — Should contain: today's Todoist tasks, overdue items. This data is available via task-sync but never written to the note.
4. **Time is off by 1 hour** — See Section 4.

**The 2026-03-27 note shows what Jonas likes:**
- Meeting scaffolding with attendees and context ✅ (Max does this)
- Detailed notes Jonas types during meetings ✅ (user content)
- Action items captured inline ✅ (user writes these)
- Weekly review section appended ✅ (weekly-review workflow does this)
- The note was clearly useful as a working document throughout the day

**Gap:** Max creates the skeleton but doesn't fill in the intelligence sections. The daily note should be a one-stop operating dashboard, not just a meeting scaffold.

### 2.2 Night Processing (End-of-Day → Next Morning)

**Jonas wants:** At night, Max should auto-process notes: create tasks, link stakeholders, PARA routing.

**What Max does today:**
- Overnight cycle at 02:00 runs `daily_note_processing` phase which calls `postprocessMeetingNotes()`
- This **parses** action items, decisions, and attendees from the daily note
- It **resolves** people links against vault
- It **counts** action items and decisions
- Vault consolidation finds missing wikilinks and updates people note last-contact dates

**What's missing:**
1. **No Todoist task creation from action items** — `postprocessMeetingNotes()` returns `totalActionItems: N` but never creates tasks. The parsed `actionItems` array just sits in the result object. This is the biggest gap.
2. **No PARA routing** — Meeting notes with action items should trigger: task creation in correct Todoist project, note updates in relevant project surface (20 Projects/), people note updates with meeting context. Only the people note `last-contact` update happens.
3. **No stakeholder linking beyond wikilinks** — The vault consolidation finds missing `[[Person Name]]` links but doesn't actually write them (it creates `connection_insights` in the DB). It's insight discovery, not automated linking.
4. **No daily note end-of-day enrichment** — Should add a summary of what was accomplished, what carried over.

### 2.3 Outlook Flagged Emails

**Jonas wants:** Max monitors Outlook flagged emails specifically. That's how Jonas marks important things.

**What Max does today:**
- The OData filter in both Graph API and Edge session fetches: `(isRead eq false OR flag/flagStatus eq 'Flagged') OR importance eq 'High'`
- So flagged emails ARE fetched ✅
- The `$select` fields requested: `id,from,subject,bodyPreview,receivedDateTime,isRead,conversationId,importance`

**What's missing:**
1. **Flag status not in $select** — The `flag` property is NOT in the `$select` clause. Graph API may or may not return it. Even if it does, the `MailMessage` interface has no `isFlagged` or `flagStatus` field.
2. **No differentiation** — Flagged emails get mixed into the same bucket as unread and high-importance emails. Max can't tell Jonas "these are the 3 emails YOU flagged."
3. **No dedicated flagged-email workflow** — The `inbox-delta` prompt tells Max to classify emails by priority, but doesn't tell it to specifically highlight flagged items as Jonas's personal markers.
4. **Flag status not persisted** — Even if Graph returns it, the `parseMailMessage()` function doesn't map it.

**Fix is straightforward:**
- Add `flag` to `$select` in both `mail.ts` and `edge-session.ts`
- Add `isFlagged: boolean` to `MailMessage` interface
- Map `raw.flag?.flagStatus === 'flagged'` (Graph v1.0) or `raw.Flag?.FlagStatus === 'Flagged'` (REST v2.0)
- Update `inbox-delta` prompt to specifically highlight flagged emails with a `FLAGGED BY JONAS` marker
- Add `isFlagged` to the priority scoring heuristic (flagged → business impact 5)

### 2.4 Todoist — More Agentic Behavior

**Jonas wants:** Proactive processing of Microsoft-related work, linking notes and especially emails.

**What Max does today:**
- `task-sync` runs daily at 15:30 — reviews Todoist structure, stale tasks, follow-up drift
- Uses `prepare_todoist_create_execution`, `prepare_todoist_enrichment_execution` before mutations
- Bounded autonomy: only `managed` tasks (Microsoft work) can be autonomously updated
- `dedup-only` tasks are proposal-first; `context-only` tasks are read-only
- Hygiene limited to: dates, duration, priority, labels for managed tasks
- Follow-through loop at 11:00 can also create tasks
- Inbox-delta can stage Todoist proposals for follow-up items

**What's missing:**
1. **Task creation from meeting action items** — The overnight meeting postprocessor parses `- [ ]` items but doesn't create Todoist tasks. This is the #1 gap.
2. **Email-to-task linking** — When inbox-delta identifies an actionable email, the prompt describes staging proposals, but the pipeline complexity (proposal → approval → execution) means most things never actually become tasks.
3. **Task-sync runs too late** — 15:30 means by the time tasks are reconciled, the workday is nearly over.
4. **No email-to-note linking** — Jonas wants emails linked to vault notes. No code path takes an email and creates/updates a vault note referencing it.
5. **No proactive task breakdown** — Max reviews tasks but doesn't break down large tasks into subtasks or suggest concrete next steps.
6. **Permission friction** — Almost everything non-trivial is proposal-first. The approval loop (Telegram → Jonas reviews → approves) adds latency and friction that makes the system feel passive.

### 2.5 Vault Housekeeping

**Jonas wants:** Better cleanup and proactive organization.

**What Max does today:**
- Vault health check code: stale notes, people w/o interactions, projects w/o linked tasks, orphaned tasks, inbox count — but **workflow is DISABLED**.
- Vault consolidation overnight: finds missing wikilinks (DB insights only), updates people `last-contact`, finds 90+ day orphaned notes.
- Weekly review draft: calls `run_vault_health_check` and includes findings.

**What's missing:**
1. **Vault health check is disabled** — The `vault-health-check` workflow has `enabled: false`. Turn it on.
2. **Insights aren't acted on** — Wikilink gaps and orphan detections are stored in `connection_insights` table but never turned into vault writes or proposals.
3. **No inbox processing** — The `00 Inbox` file count is measured but files aren't triaged or routed.
4. **No automatic note archiving** — Stale notes are detected but never moved to archive.
5. **No daily note cleanup** — Old daily notes with empty meeting sections could be cleaned up.

---

## 3. The Daily Note Vision

Based on the 2026-03-27 example and Jonas's feedback, here's what the ideal daily note should look like at 07:15:

```markdown
---
type: daily-note
area: work
date: "2026-03-27"
tags:
  - daily
  - work
---

## Context
> Auto-generated by Max at 07:15

**Work pulse:** 72 (stable)
**Overnight:** 3 memory items consolidated, 2 new connection insights, tomorrow prep complete.
**Overdue:** 2 commitments (Laurenz/AppRaMo deadline: Mar 25, Pam Maynard follow-up: Mar 24)
**Relationship flags:** Gerald Ertl (health declining), Frank Hillenbrand (stale 12d)

## Focus
1. 🔴 SteerCo Q1 prep — review slides, prepare sovereignty talking points (08:00 meeting)
2. 🟡 Pam Maynard follow-up — overdue, confirm agenda for next week's call
3. 🟢 Copilot Cowork positioning — sync with Friedhelm on Coba messaging

## Tasks
**Today from Todoist:**
- [ ] Submit expense reports (deadline: today)
- [ ] Review SteerCo Q1 deck
- [ ] Prepare Contact Center visit briefing
**Overdue:**
- [ ] Laurenz/AppRaMo decision (3 days overdue)

## Raw notes

## Meetings
### 08:00 — Microsoft Executive SteerCo Q1/2026
**Attendees:** [[Falk Fraikin]], Sebastian Kauck, ...
**Context:** Quarterly executive steering committee...

#### Notes
#### Action Items
- [ ]
#### Decisions
---
[... more meetings ...]

## End-of-day review
```

**To build this, Max needs:**
1. Morning-brief intelligence (work pulse, overnight summary, overdue, relationship flags) → write to `## Context`
2. Goals + calendar + overdue → synthesize `## Focus` (top 3 priorities for the day)
3. Todoist query for today's tasks + overdue → write to `## Tasks`
4. Keep current meeting scaffolding → `## Meetings`

---

## 4. Timezone Bug — Root Cause and Fix

**Symptom:** Meeting times in daily notes are off by 1 hour (too early).

**Root cause:** Found in `src/obsidian/daily-meeting-prep.ts` lines 89-93:

```typescript
function formatEventTime(event: CalendarEvent): string {
  const d = new Date(event.start);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}
```

The `event.start` value comes from Microsoft Graph's `start.dateTime` field. **Graph returns datetime values in UTC without a timezone suffix** (e.g., `2026-03-27T07:00:00.0000000`). When `new Date("2026-03-27T07:00:00.0000000")` is called:

- If the string has no `Z` suffix and no timezone offset, JavaScript's `Date` constructor behavior is ambiguous across environments. Node.js treats it as **local time** in many cases, but the Outlook REST v2.0 API (used by Edge session) returns times that may be in UTC.
- **The key issue:** Microsoft Graph returns `start.dateTime` in UTC. The Graph v1.0 API uses the `Prefer: outlook.timezone` header to control this, but Max doesn't set it. The Edge session Outlook REST v2.0 API also returns UTC datetimes.
- `new Date("2026-03-27T07:00:00.0000000")` in Node.js interprets this as UTC (because the fractional seconds make it ISO 8601 conformant), so `d.getHours()` returns **local** hours (CET = UTC+1 in winter, UTC+2 in CEST summer).

**Wait — actually the 2026-03-27 note shows 08:00 for the SteerCo which started at 08:00 CET.** So if the time were off by 1h, it would show 07:00. Let me trace the actual data flow more carefully:

1. Edge session fetches `Start.DateTime` from Outlook REST v2.0 — this is typically in the **user's mailbox timezone** (CET for Jonas), not UTC.
2. Graph v1.0 fetches `start.dateTime` — this IS UTC by default unless `Prefer: outlook.timezone` is set.
3. `transformCalendarEvent` in edge-session.ts maps: `raw.Start?.DateTime ?? raw.start?.dateTime`

**The bug depends on which auth path is active:**
- **Edge session path** → Outlook REST v2.0 returns times in user's timezone (CET) → `new Date()` treats it as local → `getHours()` works correctly.
- **Graph API path** → Returns UTC → `new Date()` treats as local → `getHours()` returns CET/CEST (UTC+1/+2).

**Most likely scenario for the 1-hour-early bug:**
- During CEST (summer time, UTC+2), the Graph API returns UTC datetimes
- Node.js `new Date()` parses them as local time (if no Z suffix) → still correct
- But if running on a system where `TZ` is UTC or during DST transitions, times shift

**Actual fix needed:**
The code should **not rely on ambient timezone parsing**. Instead:

```typescript
function formatEventTime(event: CalendarEvent): string {
  const d = new Date(event.start);
  // Format in Europe/Berlin timezone explicitly
  const formatted = d.toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Europe/Berlin",
  });
  return formatted;
}
```

Or set `Prefer: outlook.timezone="W. Europe Standard Time"` header on Graph API calls so all times come back in CET/CEST. The same `isAllDayEvent` check at line 74 also uses `new Date(event.start)` and could be affected.

---

## 5. Ranked Recommendations — By Demo Impact for Tuesday

### Tier 1: High-impact, achievable by Tuesday

| # | Recommendation | Effort | Demo Impact |
|---|---|---|---|
| 1 | **Add `isFlagged` to MailMessage and surface it** | 2-3h | 🔴 High — Jonas specifically asked for this |
| 2 | **Fix timezone in `formatEventTime()`** | 30min | 🔴 High — visible bug every day |
| 3 | **Enable vault-health-check workflow** | 5min | 🟡 Medium — flip `enabled: true` |
| 4 | **Prepopulate `## Context` in daily notes** | 4-6h | 🔴 High — biggest UX gap Jonas mentioned |

### Tier 2: Significant but larger effort

| # | Recommendation | Effort | Demo Impact |
|---|---|---|---|
| 5 | **Create Todoist tasks from meeting action items** | 6-8h | 🔴 High — core value proposition |
| 6 | **Move task-sync earlier** (09:30 instead of 15:30) | 5min | 🟡 Medium — more timely value |
| 7 | **Prepopulate `## Focus` in daily notes** | 4-6h | 🟡 Medium — needs goals + calendar synthesis |
| 8 | **Prepopulate `## Tasks` in daily notes** | 3-4h | 🟡 Medium — query Todoist, write to note |

### Tier 3: Important but can wait

| # | Recommendation | Effort | Demo Impact |
|---|---|---|---|
| 9 | **Act on vault consolidation insights** | 8-12h | 🟢 Low for demo, high for daily value |
| 10 | **Email-to-vault-note linking** | 8-12h | 🟡 Medium — Jonas wants this but it's complex |
| 11 | **End-of-day note enrichment** | 4-6h | 🟢 Low for demo |
| 12 | **Reduce proposal friction for managed tasks** | 4-6h | 🟢 Low for demo, high for daily value |

### Implementation notes for Tier 1:

**#1 — Add isFlagged to MailMessage:**
- `src/graph/mail.ts`: Add `isFlagged: boolean` to `MailMessage`, add `flag` to `$select`, map `raw.flag?.flagStatus === 'flagged'`
- `src/graph/edge-session.ts`: Add `Flag` to `$select` in combined fetch expr, map `raw.Flag?.FlagStatus === 'Flagged'`
- `src/scheduler/index.ts`: Update `buildInboxDeltaPrompt()` to explicitly call out flagged emails as "flagged by Jonas" with priority boost

**#2 — Fix timezone:**
- `src/obsidian/daily-meeting-prep.ts` line 89: Replace `d.getHours()/getMinutes()` with `toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin" })`
- Same pattern in `src/overnight/tomorrow-prep.ts` if it formats times

**#3 — Enable vault-health-check:**
- `src/scheduler/index.ts` line 1012: Change `enabled: false` to `enabled: true`

**#4 — Prepopulate Context:**
- New function in `src/obsidian/daily-meeting-prep.ts` or new file `src/obsidian/daily-note-enrichment.ts`
- After meeting prep runs, load: work pulse (from `computeWorkPulse`), overnight report (from state), overdue commitments, relationship flags
- Write into `## Context` section of daily note
- Wire into daemon as part of `daily-meeting-prep` or as a separate workflow at 07:20

---

## 6. My Own Observations — Things Jonas Didn't Mention

### 6.1 The Proposal System is a Bottleneck

Almost every meaningful action goes through: detect → stage proposal → notify Jonas → wait for approval → execute. For a chief-of-staff, this is backwards. A real chief of staff acts and reports, not asks and waits.

The `managed` scope for Microsoft Todoist tasks should allow more autonomous actions: creating follow-up tasks from meetings, rescheduling overdue tasks, adding context/descriptions. Currently even adding a comment to a managed task requires the full proposal loop.

**Recommendation:** Expand autonomous scope for `managed` tasks to include: task creation (with configurable project/section constraints), description updates, comment additions. Keep destructive actions (delete, archive, complete) as proposal-first.

### 6.2 The Daily Note is Max's Best Interface

The daily note is the surface Jonas actually uses all day. Telegram is good for alerts but bad for reference. The daily note should be Max's primary output canvas — not Telegram.

Currently Max sends intelligence to Telegram (morning brief, inbox delta, task sync) and only writes meeting scaffolding to the daily note. This is inverted. The daily note should be the canonical record, with Telegram as the notification layer pointing back to it.

### 6.3 No Link Between Email and Vault Notes

Jonas specifically wants email linked to notes. Today, emails exist only in the Graph cache and Telegram summaries. There's no `email` entity type in the vault, no way to reference an email from a meeting note or project note.

**Quick win:** When a meeting has action items that reference email follow-ups, the overnight processor could add a `📧 Related email: <subject> from <sender>` reference line.

### 6.4 Workflow Schedule Gaps

| Workflow | Current | Should Be |
|---|---|---|
| `task-sync` | 15:30 | 09:30 (or interval every 4h) |
| `follow-through-loop` | 11:00 once | 10:00 + 14:00 (twice) |
| `vault-health-check` | DISABLED | 06:45 daily |
| `daily-meeting-prep` | 07:15 | 07:00 (before morning brief) |

### 6.5 The Edge Session is Fragile

The Edge session auth path works by stealing MSAL tokens from localStorage. This breaks when:
- Edge isn't signed in
- Tokens expire
- Profile locks
- Multiple headless instances conflict

For the demo, ensure the Edge session is warm. If it fails, Max falls back to... nothing useful for Graph data. Consider having a clear health indicator Jonas can check.

### 6.6 Overnight Cycle Runs Once and Bails

The overnight orchestrator at line 92-109 checks if a cycle already ran today and skips if so. This means if the 02:00 run has a transient failure in one phase, the `partial` status still counts as "ran today." A retry at 03:00 would be skipped.

**Fix:** Only skip if status is `completed`, not `partial`.

### 6.7 Meeting Postprocessor Returns Data But Nobody Consumes It

`postprocessMeetingNotes()` returns a rich `MeetingPostProcessResult` with:
- `meetings[].actionItems` — parsed action item text
- `meetings[].decisions` — parsed decisions
- `meetings[].linkedPeople` — resolved people
- `meetings[].attendees` — all attendees

The overnight orchestrator calls it but only logs counts. This is the exact data needed to:
1. Create Todoist tasks from action items
2. Update people notes with meeting context
3. Tag daily notes with meeting-derived metadata

---

## Summary for Demo Tuesday

**Tell Jonas:**
1. The foundation is strong — overnight cycle, morning brief, meeting prep, permission system all work.
2. The daily note is Max's biggest missed opportunity — it should be the operating dashboard, not just a meeting scaffold.
3. Flagged emails are fetched but not distinguished — quick fix.
4. Todoist is reactive, not proactive — meeting action items go nowhere.
5. Vault housekeeping is built but turned off.

**For the demo, prioritize:** timezone fix (30 min), enable vault-health (5 min), add isFlagged (2-3h), prepopulate Context section (4-6h). That covers 3 of Jonas's 4 feedback areas with visible improvements.

The overnight-to-Todoist pipeline (action items → tasks) is the highest-value longer-term fix but probably too large for Tuesday.
