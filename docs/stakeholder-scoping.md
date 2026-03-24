# Stakeholder Scoping Strategy

**Author:** Trinity (Product Strategist)  
**Date:** 2025-07-29  
**Status:** Proposal

## Problem Statement

When Max processes a meeting with 100+ attendees, every name potentially becomes a contact record with health scoring, staleness detection, and commitment tracking. This creates noise, not signal. The user ends up with a bloated contact list where the handful of people who actually matter are buried under dozens of names from large distribution lists.

The core question: **Who deserves Max's attention, and at what level?**

## Current State Analysis

### What exists today

The contacts system (`src/store/work-context.ts`, `src/relationships/`) has sophisticated relationship infrastructure:

- **Health scoring** with 6 weighted signals: recency (30%), frequency (20%), reciprocity (15%), depth (15%), commitments (10%), sentiment (10%)
- **Staleness detection** with priority-based thresholds (critical: 7d, high: 14d, normal: 30d, low: 60d)
- **Commitment watchdog** tracking deadlines and overdue items
- **People Radar** surfacing the contacts most in need of attention
- **Obsidian people-note sync** writing health scores and metadata to the vault

### What's missing: an admission gate

The system has no filtering for **who becomes a contact in the first place**. The `upsert_contact` tool accepts any name and email with no qualification criteria. The `context-refresh` workflow (scheduler) instructs Max to call `ask_work_iq` for all meeting attendees from the past 7 days and upsert them if "the meeting is substantive" — but "substantive" is undefined.

The meeting-packet builder (`src/proactive/meeting-packet.ts`) correctly limits itself to existing contacts only. But the upstream workflow that populates the contacts table has no filter.

### The 100-person meeting problem

Here's what happens today when Max processes a large meeting:

1. `context-refresh` calls WorkIQ for recent meetings
2. WorkIQ returns all attendees including 100-person all-hands
3. The LLM orchestrator is instructed to upsert each attendee
4. Every name gets a contact record with `priority: normal` (default)
5. `health-refresh` computes health scores for all 1,000 contacts (the `getAllActiveContacts` function fetches up to 1,000)
6. Staleness detector fires alerts for contacts the user has never meaningfully interacted with
7. People Radar shows random meeting attendees instead of the 15 people who actually matter

The result: signal drowns in noise.

## Proposed Tiering Strategy

### Tier 1 — Active Stakeholders (full tracking)

**What they get:** Health scoring, staleness alerts, commitment tracking, People Radar inclusion, Obsidian people-note sync, meeting-prep context, proactive reach-out nudges.

**Who qualifies (any of these):**
- Has active commitments or follow-ups (either direction)
- 3+ meaningful interactions in the last 30 days (emails, 1:1 meetings, decisions — not just group meeting attendance)
- Explicitly promoted by the user (manual `upsert_contact` with `priority: critical` or `priority: high`)
- Is a direct report, manager, or skip-level (role = internal, relationship includes "report" or "manager")
- Has an Obsidian people-note in `50 People/`

**Suggested cap:** 30–50 contacts. Beyond 50, People Radar and staleness alerts become noisy. The system should warn when approaching 50 Tier 1 contacts.

**Priority mapping:**
- `critical` and `high` priority contacts are always Tier 1
- `normal` priority contacts qualify for Tier 1 only if they meet the interaction or commitment criteria above

### Tier 2 — Relevant Contacts (light tracking)

**What they get:** Name/email stored, account association, last-interaction timestamp updated. Appear in meeting-prep context when relevant. No health scoring, no staleness alerts, no People Radar.

**Who qualifies:**
- Appeared in meetings with the user but below the interaction threshold
- CC'd on email threads involving the user
- Named in meeting notes or documents but no direct 1:1 interaction
- Any contact with `priority: normal` who doesn't meet Tier 1 criteria

**No cap.** These are cheap to store and don't generate noise.

### Tier 3 — Observed (no tracking)

**What happens:** Name is NOT stored as a contact record. May appear in meeting attendee lists or email headers but creates no persistent state.

**Who falls here:**
- Attendees of meetings with 20+ participants where the user has never interacted with them directly
- Names from distribution lists, org-wide emails, or broadcast channels
- Anyone the user has zero 1:1 email or meeting history with AND who appears only in large-group contexts

**Implementation:** These names simply aren't upserted. They exist only in the raw meeting/email data from WorkIQ.

## Scope Recommendations

### 1. Maximum Tier 1 contacts: 40

- 40 is the working target. Warn at 35, hard-prompt the user for review at 50.
- This aligns with Dunbar's "sympathy group" (12-15 close relationships) plus a working ring of regular professional contacts.
- The user should be able to see their Tier 1 list and demote contacts that no longer matter.

### 2. Promotion model: hybrid (inferred + explicit)

- **Auto-promotion to Tier 1** when interaction criteria are met (3+ meaningful interactions in 30 days, or active commitments). This runs during the nightly `health-refresh` cycle.
- **Explicit promotion** via `upsert_contact` with `priority: critical` or `priority: high`. These stay Tier 1 regardless of interaction volume.
- **Auto-demotion from Tier 1 to Tier 2** when a `normal`-priority contact drops below the interaction threshold for 60 consecutive days and has no active commitments. Demotion should be logged but not require user approval (it's quiet, not destructive).
- **No auto-promotion from Tier 3 to Tier 2.** A name must be explicitly upserted (by Max or the user) to become a Tier 2 contact.

### 3. Internal vs. external contacts: track both, weight differently

- Customer/partner contacts (`role: customer | partner`) should have lower staleness thresholds (these relationships decay faster without attention).
- Internal Microsoft colleagues (`role: internal`) should have higher staleness thresholds (the user sees them regularly; a 30-day gap is normal).
- The existing `TIER_CONFIG` priority system already supports this — the recommendation is to set `cadence_days` and `staleness_threshold_days` per contact based on role, not just priority.

### 4. Large meeting attendee handling

When processing a meeting with attendees, apply these rules:

1. **Meeting size filter:** If attendee count > 15, extract only:
   - The meeting organizer
   - Attendees the user has existing contact records for
   - Attendees who are in the same account as the meeting subject
   - Skip everyone else

2. **1:1 and small group (≤5 attendees):** All attendees are worth tracking at Tier 2 minimum.

3. **Medium group (6–15 attendees):** All attendees get Tier 2 records, but only those with prior interaction history get considered for Tier 1.

4. **Large group (16+ attendees):** Only organizer + known contacts. Everyone else is Tier 3 (not stored).

## Implementation Plan

### Where changes are needed

#### 1. Contact admission gate — `src/store/work-context.ts`

Add a `tier` column to the `contacts` table:

```sql
ALTER TABLE contacts ADD COLUMN tier TEXT NOT NULL DEFAULT 'tier2'
  CHECK(tier IN ('tier1', 'tier2'));
```

Modify `upsertContact()` to accept an optional `tier` parameter. Default new contacts to `tier2` unless explicitly set or they meet Tier 1 criteria.

Add a `getContactsByTier()` function for filtered queries.

#### 2. Health scorer scope — `src/relationships/health-scorer.ts`

Change `getAllActiveContacts()` to filter by `tier = 'tier1'` instead of loading all 1,000 contacts:

```typescript
function getAllActiveContacts(): ContactRecord[] {
  return getContacts({ limit: 1000, tier: 'tier1' })
    .filter((contact) => contact.priority != null);
}
```

This is the single highest-impact change. It immediately stops health scoring, staleness detection, and People Radar from running on hundreds of irrelevant contacts.

#### 3. Meeting attendee filter — `src/proactive/meeting-packet.ts` and scheduler workflows

Add attendee-count-based filtering to the `context-refresh` workflow. When the LLM orchestrator processes meeting attendees:

- Count attendees per meeting
- Apply the size-based rules from section 4 above
- Only call `upsert_contact` for attendees that pass the filter

#### 4. Nightly tier evaluation — `src/relationships/health-scorer.ts`

Add a `evaluateTierPromotions()` function to the `runHealthRefreshCycle()`:

- Query Tier 2 contacts with 3+ meaningful interactions in the last 30 days
- Auto-promote to Tier 1 if under the cap
- Query Tier 1 `normal`-priority contacts with zero meaningful interactions in the last 60 days and no active commitments
- Auto-demote to Tier 2
- Log all tier changes

#### 5. Staleness detector — `src/relationships/staleness-detector.ts`

`detectStaleContacts()` already calls `computeAllHealthScores()`, which will automatically scope to Tier 1 after the health scorer change. No additional changes needed.

#### 6. People notes sync — `src/relationships/people-notes.ts`

`syncHealthToVault()` calls `getContacts({ limit: 1000 })`. Change to `getContacts({ limit: 1000, tier: 'tier1' })` so only Tier 1 contacts get Obsidian people-note updates.

#### 7. Scheduler workflow instructions — `src/scheduler/index.ts`

Update the `context-refresh` workflow instructions to include the meeting-size filter rules and tier assignment logic.

### What doesn't change

- The `get_contacts` tool still returns contacts from both tiers (useful for meeting prep and lookups).
- The `upsert_contact` tool still works for any contact — tier assignment happens as a secondary step.
- Commitment tracking (`commitments` table) is independent of tiers and continues to work for any contact.
- The health scoring algorithm itself is unchanged — it just runs on fewer contacts.

## Migration

For existing contact databases:

1. Add the `tier` column with default `tier2`
2. Promote to `tier1` any contact that has:
   - `priority` = `critical` or `high`
   - An Obsidian people-note match
   - 3+ interactions in the last 30 days
   - Active commitments
3. Log the tier assignment for the user to review

## Success Metrics

- People Radar shows only contacts the user recognizes and cares about
- Staleness alerts fire for relationships that actually matter
- `context-refresh` runs faster (fewer upserts)
- Health-refresh cycle runs faster (scoring 40 contacts, not 400)
- The user never gets a staleness alert for someone they met once in a 100-person meeting
