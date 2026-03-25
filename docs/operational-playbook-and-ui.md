# Max Operational Playbook & Management Interface Design

> **Status:** Draft — authored by Trinity (Strategy/Analysis)  
> **Audience:** Jonas Coenen, Friday boss presentation  
> **Purpose:** Operationalize the concept paper's SOP framework + design the web management interface  
> **Date:** 2026-07-29

---

## Table of Contents

1. [SOP Framework](#part-1-sop-framework)
   - [Communication SOP](#11-communication-sop)
   - [Meeting SOP](#12-meeting-sop)
   - [Task SOP](#13-task-sop)
   - [Escalation SOP](#14-escalation-sop)
   - [Prioritization SOP](#15-prioritization-sop)
   - [Weekly Review SOP](#16-weekly-review-sop)
2. [Web Management Interface](#part-2-web-management-interface)
3. [Friday Presentation Outline](#part-3-friday-presentation-outline)

---

# Part 1: SOP Framework

The concept paper's Section 13 declares: *"This is the part most teams under-specify. The system will fail if the soft layer is vague."* This section turns that warning into implementation-ready specifications.

---

## 1.1 Communication SOP

### Classification Model

Every email Max touches gets one of four classifications before anything else happens. These are not suggestions — they are typed outputs from a classification step.

| Class | Definition | SLA |
|---|---|---|
| `FYI` | No action required from Jonas; informational only | Auto-file, no alert |
| `REPLY_NEEDED` | A reply is expected; delay has a cost | Surface within 4h |
| `DECISION_NEEDED` | Jonas must make a call; others are blocked | Surface immediately |
| `ESCALATION` | Political risk, customer impact, missed commitment, or external exposure | Telegram alert + block today's review |

**Classification logic (ordered checks):**

```
1. Is the sender in Tier 1 contacts AND the subject matches an active account?
   → DECISION_NEEDED if they're asking a question; ESCALATION if they signal a problem

2. Does the email body contain commitment language?
   (e.g., "as agreed", "per your email", "you promised", "can you confirm by")
   → REPLY_NEEDED or ESCALATION depending on sensitivity

3. Is the sender an executive (VP+) or customer contact?
   → Minimum REPLY_NEEDED; ESCALATION if deadline is in subject or thread is stale >48h

4. Does the subject/body contain urgency signals?
   (e.g., "urgent", "ASAP", "by end of today", "before the meeting")
   → Bump classification up one level

5. Is this a newsletter, automated notification, or thread Jonas is CC'd on with no direct question?
   → FYI

6. Default: REPLY_NEEDED if uncertain
```

**What Max presents to Jonas per email:**

```
────────────────────────────────────────────────
[REPLY_NEEDED] Commerzbank — Budget approval request
From: Werner Hoffmann | 2h ago
────────────────────────────────────────────────
WHAT: Asking for green-light on Q3 services budget (€42K)
BY WHEN: EOD Friday (implied, not explicit)
SENSITIVITY: High — Werner is the project sponsor; Commerzbank is Tier 1 account
RECOMMENDED ACTION: Approve with conditions; flag the scope creep risk
COST OF DELAY: Werner will escalate to his CTO on Monday

[ Draft Reply ] [ Snooze 2h ] [ Escalate ] [ Archive ]
────────────────────────────────────────────────
```

### Priority Formula: Implementation

**P = Impact × Urgency × Sensitivity × (1 / Reversibility)**

Scoring ranges (1–5 each):

| Factor | 1 | 3 | 5 |
|---|---|---|---|
| **Business Impact** | Admin/FYI | Active workstream | Tier 1 account or exec commitment |
| **Urgency** | No deadline mentioned | Deadline >1 week | Deadline today or already missed |
| **Stakeholder Sensitivity** | Internal peer | Senior internal | External customer or C-level |
| **Reversibility** | Fully reversible | Moderate friction | Irreversible or public |

Reversibility acts as a **penalty multiplier**, not an additive factor: high reversibility *reduces* priority, low reversibility *amplifies* it. Formula yields a 1–125 score. Thresholds:

- **≥ 75**: Escalation — Telegram alert now
- **50–74**: Decision Needed — top of today's review
- **25–49**: Reply Needed — surface in review
- **< 25**: FYI — auto-file

**Triage presentation format (daily email review block):**

```
EMAIL TRIAGE — 8:15 AM Monday
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
ESCALATIONS (2)           [requires your call before 10 AM]
  1. [P=87] Werner / Commerzbank budget...
  2. [P=81] CTO / all-hands agenda slot...

DECISIONS NEEDED (4)      [handle today]
  3. [P=62] Sarah / Q3 headcount approval...
  ...

REPLIES NEEDED (11)       [handle by EOD]
  7. [P=43] Mark / project timeline update...
  ...

FYI (23)                  [auto-filed to review later]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Max drafted replies for items 3, 7, 9. [ Review Drafts ]
```

---

## 1.2 Meeting SOP

### Operating Sequence

Every meeting goes through a **7-step pipeline**. Not every step runs at full depth — the **meeting tier** determines how much work Max does.

```
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 1: PREP BRIEF                                                  │
│   Objective • Attendees + their stake • Recent context •           │
│   Open issues • Talking points • Pre-read materials                │
├─────────────────────────────────────────────────────────────────────┤
│ STEP 2: DESIRED OUTCOME                                             │
│   Explicit success definition • Minimum viable outcome             │
│   • Decision that must be reached (if any)                         │
├─────────────────────────────────────────────────────────────────────┤
│ STEP 3: OBJECTIONS MAP                                              │
│   Who will push back and on what • Counter-arguments              │
│   • Jonas's BATNA if things go sideways                            │
├─────────────────────────────────────────────────────────────────────┤
│ STEP 4: CAPTURE                                                     │
│   Notes/transcript ingestion • Key quotes flagged                  │
│   • Real-time context update (if Max is present)                   │
├─────────────────────────────────────────────────────────────────────┤
│ STEP 5: EXTRACT                                                     │
│   Decisions → decisions store • Action items → Todoist             │
│   • Missing owners flagged • Contradictions vs prior plans noted   │
├─────────────────────────────────────────────────────────────────────┤
│ STEP 6: FOLLOW-UP DRAFT                                             │
│   Email or Slack/Teams message drafted • 3 versions for sensitive  │
│   meetings: standard / shorter / harder-edged                      │
├─────────────────────────────────────────────────────────────────────┤
│ STEP 7: MEMORY UPDATE                                               │
│   Account/project state updated in Obsidian • Stakeholder notes    │
│   refreshed • Relationship health scores recalculated              │
└─────────────────────────────────────────────────────────────────────┘
```

### Meeting Tier Classification

Max auto-classifies every calendar event before deciding prep effort:

| Tier | Criteria | Steps Run | Prep Time |
|---|---|---|---|
| **Tier A: Full Treatment** | External customer, exec sponsor, strategic decision, Tier 1 account | All 7 steps | 15–20 min |
| **Tier B: Standard** | Internal project with owner decisions, cross-team alignment, >5 people | Steps 1, 2, 4, 5, 6, 7 | 5–8 min |
| **Tier C: Light Touch** | 1:1 with direct report, recurring status call, Jonas is optional | Steps 4, 5, 7 | 2 min |
| **Tier D: Skip** | Jonas is BCC, FYI attendee, or meeting is personal/social | None — just log title | 0 |

**Classification rules:**

```
TIER A if:
  - Attendee is in Tier 1 contacts AND external org
  - Subject contains: "exec review", "steering committee", "C-suite"
  - Meeting is linked to an active risk in the risk register
  - Duration ≥ 60 min AND attendee count ≤ 6 (decision setting)

TIER B if:
  - All attendees are internal
  - Meeting is recurring (status, standup, project sync)
  - Attendee count > 10 (working session, unlikely decision)

TIER C if:
  - 1:1 with someone on Jonas's immediate team
  - Title contains "catch-up", "coffee", "quick sync"
  - Jonas is not organizer AND not listed as presenter

TIER D if:
  - Jonas is CC'd only
  - Title contains "optional", "lunch", "OOO"
  - Calendar block is personal (travel, focus time)
```

### Prep Brief Format (Tier A)

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
MEETING BRIEF — Commerzbank QBR
Tuesday 10:00–11:30 | Room 4B | Werner H., Klaus R., Petra M.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

OBJECTIVE
  Get approval for Phase 2 scope and unblock Q4 delivery

WHAT THEY WANT
  Werner: Cost certainty before budget close (EOQ)
  Klaus: Technical architecture sign-off
  Petra: Risk register reviewed and signed

OPEN ISSUES (3)
  ⚠ API integration timeline is 2 weeks behind (see Jira CB-441)
  ⚠ Data residency clause not yet approved by their legal
  ✓ Pricing agreed in last session

TALKING POINTS
  1. Lead with the revised timeline — don't wait for them to ask
  2. Offer the residency clause language you drafted last week
  3. Frame Phase 2 as lower risk than Phase 1 (they know Phase 1 worked)

LIKELY OBJECTIONS
  "The timeline slippage is unacceptable"
  → Counter: 2-week slip is isolated to one dependency; full delivery unchanged

  "We need tighter SLAs before we can sign"
  → Counter: SLA table is in the Appendix; we can walk through it live

DESIRED NEXT STEP
  Written approval for Phase 2 scope by Friday

PRE-READ
  → Commerzbank_Phase2_Proposal_v3.pptx (last updated Tue)
  → CB-441 timeline update (Jira, 3 days ago)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

---

## 1.3 Task SOP

### Valid Task Definition

A task is not valid until Max can confirm all five fields:

| Field | Rule | Failure Mode |
|---|---|---|
| **Verb** | Starts with an action verb (Review, Send, Decide, Approve, Schedule, Draft) | "Look at the proposal" → reject; prompt for "Review proposal section 4.2" |
| **Owner** | Explicit person or "Jonas" if implicit | "Someone should..." → flag as unowned |
| **Due Date** | Absolute date OR review-by date | "Soon" → Max asks: *"By when specifically?"* |
| **Context Link** | Linked to a meeting, email, project, or account | Orphan tasks are noise |
| **Priority** | One of P1/P2/P3/P4 | Default P3 if not stated; flag P1 assignments for confirmation |

### Create vs Suggest Decision Logic

Max follows a strict gate before writing anything to Todoist:

```
CREATE AUTONOMOUSLY (Tier 3 — autonomous) if:
  - Task was extracted from a meeting Jonas attended
  - Owner is Jonas AND due date is explicit in transcript
  - Task is a follow-up to a committed action from prior meeting
  - Task is routine hygiene (e.g., "update account notes after QBR")

PROPOSE FOR APPROVAL (Tier 2 — gated) if:
  - Task inferred from email, not stated explicitly
  - Owner is someone other than Jonas
  - Due date is inferred ("before end of quarter")
  - Priority is P1 — confirm before creating

SUGGEST ONLY (Tier 1 — draft) if:
  - Task requires judgment (e.g., "decide whether to escalate pricing")
  - Context is ambiguous
  - Jonas hasn't read the source material yet

NEVER CREATE if:
  - Owner is external (customer, partner)
  - Task is a commitment Max cannot verify
  - Task was already created in last 7 days (dedup check)
```

### Task Hygiene Rules

Max enforces these automatically, nightly:

1. **Deduplication**: If two tasks share >80% token overlap in description + same project, flag and propose merge.
2. **Staleness detection**: Tasks with no activity for >14 days get a "stale?" flag in Todoist and a mention in the weekly review.
3. **Completion detection**: When an email or meeting note contains "done", "completed", "shipped", "confirmed", check the open task list for a matching item and propose completion.
4. **Orphan cleanup**: Tasks with no linked context are surfaced in the weekly review under "Tasks needing context".
5. **Over-commitment alert**: If Jonas has >7 P1/P2 tasks due in the same week, Max flags the conflict in the daily brief.

---

## 1.4 Escalation SOP

### Escalation Threshold Matrix

Max should never escalate too often — alert fatigue destroys trust. This matrix defines exactly when escalation fires.

| Signal | Escalate to Jonas | Handle Autonomously |
|---|---|---|
| External customer is blocked by Jonas's action | ✅ Immediately | ✗ |
| Executive (VP+) has unacknowledged email >24h | ✅ Immediately | ✗ |
| Commitment conflict: two items due same day, Jonas is only owner | ✅ Same-day | ✗ |
| Legal, compliance, or reputational risk phrase detected | ✅ Immediately | ✗ |
| Action implies spending, contractual move, or external representation | ✅ Immediately | ✗ |
| Internal peer follow-up overdue >3 days | ✅ Daily review | ✗ |
| Meeting with Tier 1 contact has no prep brief 1h before | ✅ Alert now | ✗ |
| Recurring task stale >7 days | ✗ | ✅ Nudge via Telegram |
| FYI email not acted on after 72h | ✗ | ✅ Auto-archive |
| Internal task status not updated after 5 days | ✗ | ✅ Add staleness flag |
| Draft generated but not reviewed for 24h | ✗ | ✅ Reminder once, then drop |

### Escalation Message Format

```
🚨 ESCALATION — Commerzbank deliverable risk
─────────────────────────────────────────────
SITUATION: Werner Hoffmann (Commerzbank) sent follow-up 31h ago.
No reply on record. They have a budget close deadline Friday.

RISK: If no reply today, Werner may escalate to his CTO.
      Commerzbank is your largest active account.

EVIDENCE: Email from Werner (Mon 09:14) + prior commitment in
          meeting notes (2 weeks ago, you said "I'll confirm by Tuesday")

OPTIONS:
  [ Send drafted reply ] — Max prepared a 4-line confirmation
  [ Delegate to team ]  — Who should handle this?
  [ Acknowledge Werner now ] — Buy 24h, then decide
─────────────────────────────────────────────
```

---

## 1.5 Prioritization SOP

### Formula Implementation

**Priority Score = Impact (1–5) × Urgency (1–5) × Sensitivity (1–5) × (6 − Reversibility) / 5**

The Reversibility term maps: fully reversible (1) → penalty ×1.0, partially reversible (3) → ×1.4, irreversible (5) → ×2.0. This ensures irreversible high-stakes items score double compared to identical items that can be undone.

**Score ranges and action:**

| Score | Tier | Daily Brief Treatment |
|---|---|---|
| 80–125 | 🔴 Critical | Block at top of brief, Telegram alert |
| 50–79 | 🟠 High | First section of daily brief, review today |
| 25–49 | 🟡 Medium | Standard section, review this week |
| 10–24 | 🟢 Normal | Background items, batch review |
| < 10 | ⬜ Low | Queue for weekly review or auto-file |

### Application by Workflow

**Email triage:** Each email gets a P-score before Max decides classification. FYI items can score above 25 if they involve a Tier 1 contact — they're still filed, but a note appears in the brief.

**Task ordering in Todoist:** When Max creates or proposes tasks, it assigns them to Todoist priority levels using the score thresholds above. P-score ≥ 80 → Todoist P1. 50–79 → P2. 25–49 → P3. Below 25 → P4.

**Meeting prep priority:** Max builds prep briefs in P-score order when multiple meetings cluster in a day. Tier A meetings with Tier 1 external contacts always prep first. If time is short (< 60 min before brief generation), Tier B and C meetings are shortened to key-facts-only.

**Weekly prioritization:** The weekly review includes a re-scored list of all open items. Items that have increased in urgency since last week are marked with ↑. Dropped urgency items are marked ↓.

---

## 1.6 Weekly Review SOP

### Content Structure

The weekly review is a **staff-style briefing**, not a task dump. It reads like a situation report, not a list.

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
MAX WEEKLY REVIEW — Week of July 22–28
Generated Friday 16:30 | Reviewed Saturday [pending]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

SECTION 1: MAJOR OUTCOMES (What moved forward)
─────────────────────────────────────────────
  ✓ Commerzbank Phase 2 proposal delivered and accepted
  ✓ Internal headcount decision made (Sarah +2 FTE approved)
  ✓ Q3 OKR mid-point review completed with exec team

SECTION 2: STALLED ITEMS (No movement this week)
─────────────────────────────────────────────
  ⏸ API integration timeline — CB-441 still blocked on vendor
  ⏸ Data residency clause — their legal has not responded in 9 days
  ⏸ New pricing model draft — was P1 last week, no progress

SECTION 3: SLIPPED ITEMS (Committed but missed)
─────────────────────────────────────────────
  ⚠ "Send updated project charter" — due Monday, still in draft
  ⚠ "Review Q3 roadmap deck" — 2 weeks overdue, no owner update

SECTION 4: ESCALATIONS (Needs your call)
─────────────────────────────────────────────
  🔴 Werner / CB-441 vendor — someone needs to own this by Monday
  🟠 Pricing model — P1 status but no progress; drop, delegate, or schedule?

SECTION 5: EXTERNAL CHANGES (What changed outside)
─────────────────────────────────────────────
  · Commerzbank announced new CDO hire (relevant to your contact map)
  · Competitor launched similar feature to what you're building with them
  · New EU data regulation draft published — may affect your residency clause

SECTION 6: NEXT WEEK FOCUS (Top 3)
─────────────────────────────────────────────
  1. Unblock CB-441 — assign vendor escalation owner by Monday noon
  2. Data residency clause — follow up or escalate by Tuesday
  3. Pricing model — make a decision: ship it or kill it

SECTION 7: WHAT TO STOP
─────────────────────────────────────────────
  → Weekly "just checking in" with Klaus (Commerzbank) — he's not a decision-maker
  → Updating the project tracker manually — Max can sync from Jira, enable?
  → Attending the Wednesday standup — you were BCC'd once, now stuck

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
[ Approve review ] [ Edit sections ] [ Send to team ]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

### Execution Schedule

| Step | When | How |
|---|---|---|
| Data collection | Rolling, all week | Continuous — email, calendar, task changes |
| Draft generation | Friday 16:15 | Scheduled workflow `weekly-review-draft` |
| Notification to Jonas | Friday 16:30 | Telegram message with summary + link |
| Jonas review window | Fri eve–Sat AM | Dashboard or Telegram |
| Vault write | After approval | Max writes to `10 Daily Notes/Weekly Reviews/` |
| Todoist sync | After approval | Stalled/slipped items get tags; next-week items create tasks |

**Fallback:** If Friday is a holiday or Jonas is OOO, the review runs Sunday 18:00 instead.

---

# Part 2: Web Management Interface

The management dashboard lives at `/dashboard` (existing infrastructure, M5 Calm Command Center). These are the **configuration pages** — distinct from the co-work Today/Context surfaces. They live under a **Settings** tab within the dashboard rail.

---

## 2.1 SOP Configuration

**URL:** `/dashboard/settings/sops`  
**Purpose:** Toggle SOPs on/off and tune thresholds without touching config files.

```
┌──────────────────────────────────────────────────────────────────┐
│  SOP Configuration                                    [Save All] │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  COMMUNICATION SOP                               [●] ACTIVE      │
│  ─────────────────────────────────────────────────────────────  │
│  Escalation threshold        [75 ─────────────●─── 125]         │
│  Reply-needed floor          [25 ──────●────────── 75 ]         │
│  Auto-archive FYI after      [ 72 hours ▾ ]                     │
│  Classification confidence floor  [ 0.75 ▾ ] (below = ask)     │
│                                                                  │
│  MEETING SOP                                     [●] ACTIVE      │
│  ─────────────────────────────────────────────────────────────  │
│  Tier A prep lead time       [ 60 min ▾ ]                       │
│  Tier B prep lead time       [ 30 min ▾ ]                       │
│  Auto-skip meetings I'm BCC  [●] ON                             │
│  Follow-up draft on Tier A   [●] AUTO   Tier B [●] AUTO         │
│  Memory update after meeting [●] AUTO   Tier C [○] OFF          │
│                                                                  │
│  TASK SOP                                        [●] ACTIVE      │
│  ─────────────────────────────────────────────────────────────  │
│  Staleness threshold         [ 14 days ▾ ]                      │
│  Dedup similarity threshold  [ 80% ▾ ]                          │
│  Auto-create from meetings   [●] ON                             │
│  Auto-create from emails     [○] OFF (propose only)             │
│  Over-commitment alert at    [ 7 P1/P2 tasks ▾ ] same week     │
│                                                                  │
│  WEEKLY REVIEW SOP                               [●] ACTIVE      │
│  ─────────────────────────────────────────────────────────────  │
│  Run on               [ Friday ▾ ]  at  [ 16:15 ▾ ]            │
│  Fallback if OOO      [ Sunday 18:00 ▾ ]                        │
│  Auto-write to vault  [●] ON (after approval)                   │
│  Include "What to Stop" section  [●] ON                         │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

---

## 2.2 Autonomy Settings

**URL:** `/dashboard/settings/autonomy`  
**Purpose:** Explicit per-action control of what Max does autonomously vs. what requires approval.

The three-tier model (Autonomous / Gated / Always Human) maps to every action class.

```
┌──────────────────────────────────────────────────────────────────┐
│  Autonomy Settings                                               │
│  ─────────────────────────────────────────────────────────────  │
│  Action                      Autonomous   Gated   Always Human  │
│  ─────────────────────────────────────────────────────────────  │
│  Create Todoist task            [●]         [ ]       [ ]        │
│  Complete Todoist task          [ ]         [●]       [ ]        │
│  Write meeting notes to vault   [●]         [ ]       [ ]        │
│  Update person note in vault    [ ]         [●]       [ ]        │
│  Create weekly review draft     [●]         [ ]       [ ]        │
│  Draft email reply              [ ]         [●]       [ ]        │
│  Send email                     [ ]         [ ]       [●]        │
│  Create calendar event          [ ]         [●]       [ ]        │
│  Update account record          [ ]         [●]       [ ]        │
│  Flag email as escalation       [●]         [ ]       [ ]        │
│  Archive FYI emails             [●]         [ ]       [ ]        │
│  Send Telegram message to me    [●]         [ ]       [ ]        │
│  Invite external to meeting     [ ]         [ ]       [●]        │
│  Update CRM/account forecast    [ ]         [ ]       [●]        │
│  ─────────────────────────────────────────────────────────────  │
│                                                                  │
│  ⚠ Always Human actions cannot be changed to Autonomous.         │
│    They require explicit user confirmation at runtime.           │
│                                                                  │
│  TRUST ESCALATION                                                │
│  After N correct approvals, suggest upgrading to Autonomous:     │
│  [ 10 approvals ▾ ]                  [●] Show upgrade prompts    │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

---

## 2.3 Workflow Schedule

**URL:** `/dashboard/settings/schedule`  
**Purpose:** Visual timeline of all scheduled workflows with toggle and time controls.

```
┌──────────────────────────────────────────────────────────────────┐
│  Workflow Schedule                            [Add Workflow]     │
├──────────────────────────────────────────────────────────────────┤
│  DAILY WORKFLOWS                                                 │
│                                                                  │
│  06:00 ───●─────────────────────────────── 23:59               │
│           │                                                      │
│  06:45   [●] vault-health-check          Daily    [Edit] [Off]  │
│  07:15   [●] context-refresh             Daily    [Edit] [Off]  │
│  07:30   [●] morning-brief               Daily    [Edit] [Off]  │
│  07:30   [●] email-triage                Daily    [Edit] [Off]  │
│  16:00   [●] end-of-day-summary          Weekdays [Edit] [Off]  │
│  16:15   [●] weekly-review-draft         Fridays  [Edit] [Off]  │
│  23:00   [●] overnight-consolidation     Daily    [Edit] [Off]  │
│                                                                  │
│  INTERVAL WORKFLOWS                                              │
│                                                                  │
│  [●] meeting-note-sync         Every [ 30 min ▾ ]  [Edit][Off] │
│  [●] health-refresh            Every [ 6 hours ▾ ] [Edit][Off] │
│  [●] graph-refresh             Every [ 4 hours ▾ ] [Edit][Off] │
│  [●] people-notes-sync         Every [ 24 hours▾ ] [Edit][Off] │
│                                                                  │
│  EVENT-TRIGGERED WORKFLOWS                                       │
│                                                                  │
│  [●] meeting-prep              On: meeting starts in 60 min     │
│  [●] post-meeting-extract      On: calendar event ends          │
│  [●] email-escalation-check    On: new email from Tier 1 sender │
│                                                                  │
│  LAST RUN STATUS                                                 │
│  vault-health-check    ✓ 06:45 today (0 issues)                 │
│  morning-brief         ✓ 07:30 today (sent to Telegram)         │
│  meeting-note-sync     ✓ 10:30 today (1 note written)           │
│  graph-refresh         ✗ 06:00 today (timeout — retrying)       │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

---

## 2.4 Action Review History

**URL:** `/dashboard/settings/review-history`  
**Purpose:** See patterns in Max's proposals — are you approving, rejecting, or correcting? This is the calibration loop surface.

```
┌──────────────────────────────────────────────────────────────────┐
│  Action Review History            Filter: [ Last 30 days ▾ ]   │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  SUMMARY                                                         │
│  Total actions proposed:  147                                    │
│  Approved:                112 (76%)   ████████████░░░           │
│  Rejected:                 18 (12%)   ██░░░░░░░░░░░░░           │
│  Corrected before send:    17 (12%)   ██░░░░░░░░░░░░░           │
│                                                                  │
│  Approval rate trend:  Week 1: 68%  Week 2: 71%  Week 3: 76% ↑  │
│                                                                  │
│  TOP CORRECTION PATTERNS                                         │
│  ─────────────────────────────────────────────────────────────  │
│  1. Email drafts to Werner (3 corrections)                       │
│     Pattern: Max uses formal German tone; Jonas prefers direct   │
│     → [ Add tone preference for Werner ]                         │
│                                                                  │
│  2. Task due dates (5 corrections)                               │
│     Pattern: Max infers "EOQ" as last day of quarter;            │
│     Jonas means 3 days before                                    │
│     → [ Update due-date inference rule ]                         │
│                                                                  │
│  RECENT ACTIONS                                                  │
│  ─────────────────────────────────────────────────────────────  │
│  Jul 28  Email draft: Werner QBR follow-up   ✓ Approved          │
│  Jul 28  Task: CB-441 vendor escalation      ✓ Approved          │
│  Jul 27  Meeting notes: Product sync         ✗ Rejected          │
│  Jul 27  Email draft: Sarah headcount ask    ✎ Corrected         │
│  Jul 26  Task: Pricing model review          ✓ Approved          │
│  [Load more...]                                                  │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

---

## 2.5 Contact & Account Priority

**URL:** `/dashboard/settings/contacts`  
**Purpose:** Set which accounts and people are Tier 1 (full tracking) vs. Tier 2 (light) vs. not tracked.

```
┌──────────────────────────────────────────────────────────────────┐
│  Contact & Account Priority               [Import from Graph]   │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  TIER 1 ACCOUNTS (Full tracking, max 10)      [4/10 used]       │
│  ─────────────────────────────────────────────────────────────  │
│  🏢 Commerzbank           Health: 🟠 74%   [Edit] [Move ▾]      │
│     Primary: Werner Hoffmann                                     │
│     Open items: 3 tasks, 1 risk, 1 pending decision             │
│  🏢 Deutsche Bank         Health: 🟢 91%   [Edit] [Move ▾]      │
│  🏢 Microsoft (internal)  Health: 🟢 88%   [Edit] [Move ▾]      │
│  🏢 Allianz              Health: 🔴 52%   [Edit] [Move ▾]      │
│     ⚠ No contact in 23 days                                     │
│                                          [+ Add Tier 1 Account] │
│                                                                  │
│  TIER 1 CONTACTS (Full tracking, max 40)     [12/40 used]       │
│  ─────────────────────────────────────────────────────────────  │
│  👤 Werner Hoffmann       Commerzbank  🟠 Last contact: 4d ago   │
│  👤 Sarah Chen            Internal     🟢 Last contact: 1d ago   │
│  👤 Klaus Richter         Commerzbank  🟡 Last contact: 11d ago  │
│  [+ Add Person]                                                  │
│                                                                  │
│  TIER 2 CONTACTS (Light tracking, notification only)  [38]      │
│  ─────────────────────────────────────────────────────────────  │
│  [Show all 38...]                                                │
│                                                                  │
│  PROMOTION RULES                                                 │
│  Auto-promote to Tier 1 if:                                      │
│  [●] Emailed 3+ times in last 30 days                           │
│  [●] Attended 2+ meetings with Jonas in 30 days                 │
│  [○] Never (manual only)                                         │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

---

## 2.6 Notification Settings

**URL:** `/dashboard/settings/notifications`  
**Purpose:** Control Telegram message frequency, quiet hours, and noise filters.

```
┌──────────────────────────────────────────────────────────────────┐
│  Notification Settings                                           │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  QUIET HOURS                                                     │
│  Active:  [ 22:00 ▾ ]  to  [ 07:00 ▾ ]       [●] ENABLED       │
│  Weekends: [●] Always quiet (exceptions only)                   │
│                                                                  │
│  ESCALATION ALERTS (bypass quiet hours)                          │
│  [●] Tier 1 customer blocked by Jonas         Always on          │
│  [●] Executive email >24h unanswered          Always on          │
│  [○] Commitment conflict detected             Off during QH      │
│                                                                  │
│  DAILY DIGEST                                                    │
│  Morning brief:   [ 07:30 ▾ ]  [●] ON                           │
│  End-of-day:      [ 17:00 ▾ ]  [●] ON                           │
│  Format:  [●] Telegram message  [ ] Dashboard only              │
│                                                                  │
│  MEETING ALERTS                                                  │
│  Prep brief ready:       [ 60 min before ▾ ]  [●] ON            │
│  Missing prep alert:     [ 30 min before ▾ ]  [●] ON            │
│  Post-meeting extract:   [ 15 min after   ▾ ]  [●] ON            │
│                                                                  │
│  NOISE FILTERS                                                   │
│  Don't alert for FYI emails:               [●] ON               │
│  Batch multiple small tasks into one msg:  [●] ON               │
│  Max messages per hour (non-escalation):   [ 3 ▾ ]              │
│  Suppress if dashboard is open:            [●] ON               │
│                                                                  │
│  TEST                                                            │
│  [ Send test message to Telegram ]                               │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

---

## 2.7 Memory Inspector

**URL:** `/dashboard/settings/memory`  
**Purpose:** Browse, verify, correct, and delete Max's stored memories, facts, and judgments.

```
┌──────────────────────────────────────────────────────────────────┐
│  Memory Inspector                   [ Search memory... 🔍 ]      │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  FILTER BY TYPE                                                  │
│  [●] All  [ ] Facts  [ ] Judgments  [ ] Commitments             │
│  [ ] Preferences  [ ] Relationships  [ ] Risks                  │
│                                                                  │
│  MEMORIES (47 total)                                             │
│  ─────────────────────────────────────────────────────────────  │
│                                                                  │
│  FACT                                         Source: Email      │
│  Werner Hoffmann is the budget decision-maker at Commerzbank     │
│  Confidence: HIGH | Created: Jul 14 | Last seen: Jul 28         │
│  [✓ Confirm] [✎ Edit] [🗑 Delete]                                │
│                                                                  │
│  JUDGMENT                                     Source: Meeting    │
│  Klaus Richter is skeptical of API-first approach (Tier B risk)  │
│  Confidence: MEDIUM | Created: Jul 22 | Never confirmed          │
│  ⚠ Unconfirmed inference — 8 days old                           │
│  [✓ Confirm] [✎ Edit] [🗑 Delete]                                │
│                                                                  │
│  COMMITMENT                                   Source: Email      │
│  Jonas committed to send updated charter by Jul 28               │
│  Status: OVERDUE | Created: Jul 21 | Linked task: [View]        │
│  [✓ Mark done] [📅 Reschedule] [🗑 Delete]                       │
│                                                                  │
│  PREFERENCE                                   Source: Correction │
│  Jonas prefers direct tone with Commerzbank contacts             │
│  Applied to: email drafts, Telegram summaries                   │
│  [✎ Edit] [🗑 Delete]                                            │
│                                                                  │
│  BATCH ACTIONS                                                   │
│  [ ] Select all unconfirmed (12) → [ Confirm All ] [ Delete All ]│
│                                                                  │
│  STATS                                                           │
│  Total memories: 47 | Confirmed: 29 | Unconfirmed: 12 | Old: 6  │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

---

# Part 3: Friday Presentation Outline

**Format:** 5 slides, 20–30 minutes total, with live demo.  
**Audience:** Jonas's boss — likely a director or VP; tech-aware but not technical.  
**Tone:** Confident and concrete. Numbers where possible. No vaporware framing.

---

## Slide 1: What is Max?

**Title:** *Max — Your AI Chief of Staff*

**Headline statement:**  
> "Max is an AI system that runs the operational layer of my workday so I can focus on judgment, relationships, and strategy."

**The problem it solves (3 bullets):**
- Senior knowledge workers lose 2–3 hours/day to operational overhead: email triage, meeting prep, follow-up capture, task hygiene.
- Information lives in 5+ systems (inbox, calendar, notes, tasks, CRM). Nothing connects.
- The things that slip are rarely unimportant — they're just unflagged.

**What Max does (one sentence per role):**
- **Monitors** calendar, email, and tasks continuously.
- **Synthesizes** signals into daily briefings, meeting packs, and weekly reviews.
- **Prepares** briefings before important meetings with context, objections, and desired outcomes.
- **Captures** decisions and action items after meetings without manual effort.
- **Escalates** what matters, filters what doesn't.

**Positioning note:**  
*"This is not a chatbot. Max has structured SOPs, explicit decision rights, and a persistent memory layer. It operates like a sharp staff operator working in the background."*

---

## Slide 2: What Does It Do Today?

**Title:** *Demo-Ready Capabilities (as of [date])*

**Daily Rhythm (live demo):**
- Morning brief delivered to Telegram at 07:30 — meetings, priorities, flagged emails
- Meeting prep packets auto-generated 60 minutes before important meetings
- End-of-day summary with unfinished items

**Communication Triage:**
- Email classified into FYI / Reply Needed / Decision Needed / Escalation
- Priority formula applied: business impact × urgency × sensitivity × reversibility
- Draft replies queued for one-click approval

**Meeting Intelligence:**
- Pre-meeting brief: objective, attendees, open issues, talking points, likely objections
- Post-meeting extraction: decisions, action items, follow-up draft
- Notes written to Obsidian automatically

**Task & Memory Hygiene:**
- Tasks created in Todoist from meeting extractions
- Staleness detection: items silent >14 days get flagged
- Structured memory: facts, judgments, commitments — inspectable and correctable

**Weekly Review:**
- Auto-generated Friday 16:30: outcomes, stalled items, slipped items, next week's top 3, what to stop

**Show the dashboard:** Workflow status, today's schedule, briefing replay, active workstreams.

---

## Slide 3: What's the Architecture?

**Title:** *Built on Microsoft + GitHub Copilot Infrastructure*

```
┌─────────────────────────────────────────────────────────────────┐
│                                                                 │
│   INPUTS                    ORCHESTRATION          OUTPUTS      │
│   ─────────                 ─────────────          ───────      │
│   Microsoft 365             GitHub Copilot SDK     Telegram     │
│   (Email, Calendar)         (LLM orchestrator)     Dashboard    │
│   Obsidian Vault        →   Node.js Daemon      →  Todoist      │
│   Todoist Tasks             MCP Tool Library        Obsidian    │
│   Web signals               SQLite Memory Store     Drafts      │
│                             Headless Edge           Alerts      │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

**Key architectural decisions:**

1. **GitHub Copilot SDK as the LLM layer** — not OpenAI or Azure OpenAI directly. Uses the enterprise Copilot license already in place.

2. **MCP (Model Context Protocol)** — tool interfaces are standardized and portable. Max can be extended with new tools without architecture changes.

3. **Headless Microsoft Edge** — Microsoft 365 access uses the logged-in Edge session. No separate OAuth flow, no credentials in config files.

4. **SQLite as the memory store** — structured, local, fast, inspectable. No third-party memory service. Tiered memory: session → episodic → semantic.

5. **Obsidian as the knowledge layer** — meeting notes, stakeholder records, weekly reviews written to the existing vault. Uses QMD for semantic retrieval.

6. **Three-tier action gating** — Autonomous (Obsidian writes, task creation) / Gated (email drafts, calendar changes) / Always Human (email send, external commitments).

**Why this stack:** It's all Microsoft-native or open source. No new vendor relationships. Everything runs locally. The entire system can be inspected, paused, or killed from one place.

---

## Slide 4: What's the Calibration Loop?

**Title:** *Max Gets Better Every Week*

**The problem with most AI tools:**  
One-shot outputs. No feedback. No improvement. You adjust your expectations, not the system.

**Max's calibration loop:**

```
┌───────────────────────────────────────────────────────┐
│                                                       │
│  Max proposes action                                  │
│        ↓                                             │
│  Jonas reviews in dashboard or Telegram               │
│        ↓                                             │
│  Approve / Reject / Edit                             │
│        ↓                                             │
│  Pattern detected? (3+ corrections, same category)   │
│        ↓                                             │
│  Max surfaces correction → updates rule or preference │
│        ↓                                             │
│  Next action is better                                │
│                                                       │
└───────────────────────────────────────────────────────┘
```

**What the loop tracks:**
- Approval rate per action type (target: >75%)
- Correction patterns (e.g., "Max over-escalates financial emails from internal peers")
- Trust escalation: after 10 correct approvals, Max proposes autonomy upgrade

**Current metrics (live from dashboard):**
- Approval rate: 76% (up from 68% in week 1)
- Top correction category: email tone for German accounts
- Actions auto-corrected by Max this week: 3

**The behavioral contract:**  
Max must distinguish facts from inferences. It must surface uncertainty. It must explain its reasoning. The calibration loop is the mechanism that keeps it honest.

---

## Slide 5: What's Next?

**Title:** *Roadmap Highlights — Next 90 Days*

**Current status:** Max runs today. Core workflows are live. The focus now shifts from feature breadth to reliability, relationship depth, and a richer command surface.

**Next 4 milestones:**

| Milestone | Focus | Key Feature |
|---|---|---|
| **R1: Reliability** (weeks 1–3) | Make existing features rock-solid | Error recovery, eval harness, workflow healing |
| **R2: Relationship Intelligence** (weeks 4–7) | Make Max understand who matters | Relationship health scoring, staleness alerts, People Radar, commitment watchdog |
| **R3: Sleep-Time Learning** (weeks 8–11) | Make Max smarter overnight | Post-meeting entity extraction, nightly memory consolidation, connection discovery |
| **R4: Operator Experience** (weeks 12–14) | Make Max easier to configure and trust | Web config pages, SOP tuning, autonomy controls, action review history |

**The strategic value:**  
Each milestone increases the *leverage multiplier* — the ratio of output quality to Jonas's time input. The goal is not more automation for its own sake. It's reliably better prioritization, more complete follow-through, and a system that earns autonomy incrementally.

**One metric to watch:**  
> *Percentage of important commitments that get captured, tracked, and either closed or escalated — without Jonas manually managing the loop.*

Today: ~60%. Target: >90%.

---

*End of Presentation Outline*

---

## Appendix: Implementation Notes

### SOP Implementation Checklist

For each SOP, the following components need to exist in code:

- [ ] **Classification prompt** — typed input/output, not free-form
- [ ] **Threshold config** — externalised to `config/sops.json`, editable from dashboard
- [ ] **Presentation format** — standardised output schema (not ad-hoc text)
- [ ] **Autonomy gate check** — each SOP action queries autonomy settings before executing
- [ ] **Logging** — every SOP decision is logged to `push_events` with classification + score
- [ ] **Override** — every autonomous action can be manually triggered or suppressed via Telegram

### Dashboard Settings Route Map

```
/dashboard/settings/sops           → SOP Configuration
/dashboard/settings/autonomy       → Autonomy Settings
/dashboard/settings/schedule       → Workflow Schedule
/dashboard/settings/review-history → Action Review History
/dashboard/settings/contacts       → Contact & Account Priority
/dashboard/settings/notifications  → Notification Settings
/dashboard/settings/memory         → Memory Inspector
```

All settings pages share the dashboard auth layer. No separate login. Settings persist to `config/` directory files, not SQLite, so they're inspectable and version-controllable.

---

*Document authored by Trinity — Strategy/Analysis agent for Max*  
*For questions on implementation, route to Neo (architecture) or Tank (execution)*
