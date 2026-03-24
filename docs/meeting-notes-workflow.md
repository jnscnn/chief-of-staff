# Meeting Notes Workflow — Daily Note Integration

**Author:** Neo (Lead)  
**Date:** 2026-03-25  
**Status:** Proposed  
**Depends on:** M4 Obsidian write layer, Graph calendar integration, overnight cycle

---

## Problem Statement

The user does **not** create standalone meeting note files. Instead, all meeting notes live under the `## Meetings` section of the daily note in `10 Daily Notes/`. Max currently creates standalone `.md` files per meeting (via `src/obsidian/meeting-notes.ts`) that the user doesn't interact with. This creates a divergence between Max's generated artifacts and the user's actual workflow.

The user wants:
1. **Pre-populated meeting sections** in the daily note each morning, with placeholder structure for each upcoming meeting.
2. **Overnight post-processing** of the user's hand-written meeting notes: tagging, linking, cross-referencing, action item extraction, and relationship health updates.

---

## Current State Analysis

### User's Daily Note Template

Every daily note follows this template (from `METADATA_SCHEMA.md` type `daily-note`):

```yaml
---
type: daily-note
area: work
date: "YYYY-MM-DD"
tags:
  - daily
  - work
---
```

Sections in order: `Context`, `Focus`, `Tasks`, `Raw notes`, `Meetings`, `End-of-day review`.

### How the User Captures Meeting Notes

Observed patterns from 7 days of daily notes (2026-03-15 through 2026-03-24):

| Pattern | Example | Frequency |
|---------|---------|-----------|
| Bold meeting name | `- **ServiceNow Austausch**` | Common |
| Wikilink to standalone note | `- [[2026-03-24 Supervisory Board EBC Scoping - Prep]]` | Rare |
| Plain meeting name | `- Fortinet Sync` | Occasional |

Sub-structure under each meeting entry varies but includes:
- **Notes:** / **Teilnehmer:** / **Participants:** — indented bullet points
- **Tasks:** — indented bullet points, sometimes with `- [ ]` checkboxes
- **Idee:** / **Eckdaten:** / **Strategische Fragestellungen:** — domain-specific headers
- Content is a mix of **German and English**

Key observations:
1. The `## Meetings` section is often left empty on days without meetings or when the user doesn't take notes.
2. Some notes leak into `## Raw notes` when captured ad-hoc (e.g., the Edith sync on 2026-03-19 was under Raw notes, not Meetings).
3. Attendee names are sometimes listed but in inconsistent formats (bold, plain, inline).
4. Action items are captured but not in a machine-parseable format.
5. The user does NOT use the standalone meeting note files that Max creates.

### Max's Current Meeting System

| Component | What it does | Gap |
|-----------|-------------|-----|
| `src/obsidian/meeting-notes.ts` | Creates standalone `.md` files per meeting in project/area/inbox folders | User doesn't use these files |
| `src/obsidian/templates.ts::renderMeetingNote()` | Renders standalone meeting note with frontmatter | Template targets standalone files, not daily note sections |
| `src/proactive/meeting-prep.ts` | Sends Telegram nudges at 24h and 1h before meetings with stakeholder context | Good — but context never reaches the daily note |
| `src/proactive/post-meeting.ts` | After meetings: creates standalone notes, extracts tasks to Todoist, drafts follow-up emails | Post-meeting pipeline doesn't read from or write to the daily note |
| `src/proactive/meeting-packet.ts` | Builds comprehensive pre-meeting briefing packets (stakeholder briefings, commitments, decisions, risks) | Data is generated but only formatted for Telegram |
| `src/scheduler/index.ts` → `meeting-note-sync` | Creates Obsidian meeting notes for ended meetings, runs every 60 min | Creates standalone files, ignores daily note |
| `src/overnight/vault-consolidator.ts` | Scans `10 Daily Notes` for wikilink gaps during overnight cycle | Scans but doesn't parse meeting sections |

---

## Proposed Design

### Architecture: Two New Phases, No New Tools

The design adds two capabilities to existing infrastructure:

1. **Morning daily note prep** — a new native function in `src/obsidian/` that populates `## Meetings` with structured placeholders from calendar data.
2. **Overnight meeting note post-processing** — a new phase in the overnight cycle that parses filled-in meeting sections and extracts structured data.

No new orchestrator tools. No new tables. No new npm dependencies. Both operations run as native TypeScript functions (bypass the LLM) via existing scheduler/overnight infrastructure.

### Proposed Daily Note Template — `## Meetings` Section

When Max prepares the daily note (morning workflow, ~07:15), the `## Meetings` section is populated:

```markdown
## Meetings

### 10:00 — ServiceNow Austausch
**Attendees:** [[Thomas Neubauer]], [[Sascha Götsch]], [[Lars Schmoldt]], [[Alan Mattapour]]
**Context:** ServiceNow renewal; last meeting 2026-03-10; 2 open commitments
**Prep:** Annual invoice deadline 15.05; $50M/60mo contract scope

#### Notes

#### Action Items
- [ ] 

#### Decisions

---

### 14:00 — Fortinet Sync
**Attendees:** [[Chris Howell]]
**Context:** Fortinet renewal in progress; tender deadline end of May
**Prep:** Pure renewal, no competition; Google approached but customer chose Microsoft

#### Notes

#### Action Items
- [ ] 

#### Decisions

---
```

Design decisions for the placeholder format:
- `### HH:MM — Meeting Subject` — H3 under the existing H2, includes time for easy scanning
- **Attendees** as wikilinks where person notes exist, plain names otherwise
- **Context** line: a short sentence from relationship/commitment data (reuses `buildMeetingPacket()` data)
- **Prep** line: the meeting prep nudge content (reuses `meeting-prep.ts` logic)
- `#### Notes`, `#### Action Items`, `#### Decisions` — empty sub-sections for the user to fill in
- `---` horizontal rule between meetings for visual separation
- All-day events and cancelled meetings are excluded

### Phase 1: Morning Daily Note Prep

**New module:** `src/obsidian/daily-note-prep.ts`

**Trigger:** New native workflow `daily-note-prep`, runs at 07:15 daily (before `morning-brief` at 07:30). Registered as a native bypass workflow in both `daemon.ts` and `server.ts`.

**Logic:**

```
1. Read today's calendar events via getCachedCalendarEvents()
2. Filter: exclude all-day events, cancelled events, user-created/blocked time
3. For each meeting:
   a. Resolve attendees to known contacts (reuse getContacts())
   b. Resolve attendee wikilinks (reuse resolvePersonNotePath())
   c. Build context line from MeetingPacket data (reuse buildMeetingPacket())
   d. Build prep line from meeting prep nudge (reuse scanForMeetingPrepNudges() data)
4. Render meeting placeholder sections
5. Read today's daily note file (if it exists)
6. Parse: find the `## Meetings` section boundaries
7. If section is empty (only contains `- ` or whitespace after `## Meetings`):
   → Replace with rendered meeting sections
8. If section already has user content:
   → Merge carefully: add placeholders only for meetings not already mentioned
   → NEVER overwrite user-written content
9. If daily note doesn't exist:
   → Create it with the full template (frontmatter + all sections) with meetings pre-populated
10. Write via safeWriteNote() with fingerprint tracking
```

**Key constraints:**
- **Never overwrite user content.** If the user has already written under `## Meetings`, Max only appends placeholders for meetings not yet mentioned.
- **Idempotent.** Running the prep twice produces the same result (deduplicate by meeting subject/time).
- **Respects existing daily note structure.** Max parses the existing sections and only modifies `## Meetings`. All other sections remain untouched.
- **Handles incremental calendar changes.** If new meetings appear mid-day, the `meeting-note-sync` workflow (which runs every 60 min) can add new placeholder sections.

**Files to modify/create:**

| File | Change |
|------|--------|
| `src/obsidian/daily-note-prep.ts` | **NEW** — core logic for parsing daily notes and inserting meeting placeholders |
| `src/obsidian/templates.ts` | Add `renderDailyNoteMeetingSection()` template function |
| `src/obsidian/index.ts` | Export the new daily-note-prep function |
| `src/scheduler/index.ts` | Add `daily-note-prep` workflow seed (daily, 07:15) |
| `src/daemon.ts` | Add native bypass for `daily-note-prep` |
| `src/server.ts` | Add native bypass for `daily-note-prep` API path |

### Phase 2: Overnight Post-Processing

**New module:** `src/overnight/daily-note-processor.ts`

**Trigger:** New phase in the overnight cycle (`src/overnight/orchestrator.ts`), slotted after `vault_consolidation` and before `overnight_report`. Budget: 3 minutes.

**Logic:**

```
1. Read today's daily note from `10 Daily Notes/YYYY-MM-DD.md`
2. Parse the `## Meetings` section into structured meeting blocks
3. For each meeting block that has user-written content:
   a. EXTRACT ACTION ITEMS
      - Scan `#### Action Items` for `- [ ]` items
      - Create Todoist tasks via the proposal queue (gated)
      - Add backlinks from the task to the daily note
   b. EXTRACT DECISIONS
      - Scan `#### Decisions` for non-empty entries
      - Call record_decision() with meeting context and resolved contact IDs
   c. TAG PEOPLE
      - Scan the meeting notes body for person names
      - Match against known contacts (getContacts())
      - Add [[wikilinks]] for recognized names that aren't already linked
   d. LINK TO PROJECTS/AREAS
      - Match meeting content against active workstreams and projects
      - Add wikilinks where relevant
   e. UPDATE RELATIONSHIP DATA
      - For each recognized attendee: update last_interaction date
      - Record the meeting as a contact_interaction
      - Feed data into relationship health scoring
4. Write the enriched daily note back (only if changes were made)
5. Report results to the overnight report
```

**Key constraints:**
- **Read-heavy, write-light.** The processor reads the user's notes and extracts data. It only writes back to add wikilinks and formatting — never modifies the user's prose.
- **Idempotent.** Already-linked names, already-extracted tasks, and already-recorded decisions are skipped.
- **Respects the fingerprint system.** Uses `safeWriteNote()` with the existing SHA-256 fingerprint tracking. If the user edits the daily note after Max's morning prep, the overnight processor still reads and extracts — but marks any write-back as requiring careful merge.
- **Action items go through the proposal queue.** Todoist task creation is gated, matching existing `post-meeting.ts` patterns.

**Files to modify/create:**

| File | Change |
|------|--------|
| `src/overnight/daily-note-processor.ts` | **NEW** — parse daily note meetings, extract action items/decisions/people |
| `src/overnight/orchestrator.ts` | Add `daily_note_processing` phase after `vault_consolidation` |
| `src/overnight/types.ts` | Add `DailyNoteProcessingResult` type |

### Phase 3: Deprecate Standalone Meeting Notes (Gradual)

Once daily note integration is working:

1. **Disable `meeting-note-sync`** workflow (set `enabled: false`).
2. **Redirect `post-meeting.ts`** pipeline to write meeting sections into the daily note instead of creating standalone files.
3. **Keep `src/obsidian/meeting-notes.ts`** code intact for backward compatibility — some existing meeting notes already reference it in `obsidian_write_log`.

This is a gradual transition, not a big-bang removal.

---

## Data Flow Diagram

```
Calendar Events (Graph API)
        │
        ├── 07:15 daily-note-prep (native)
        │       │
        │       ▼
        │   Daily Note: ## Meetings
        │   ┌─────────────────────────────┐
        │   │ ### 10:00 — Meeting Subject │
        │   │ **Attendees:** [[Person A]] │
        │   │ **Context:** ...            │
        │   │ **Prep:** ...               │
        │   │ #### Notes                  │
        │   │ #### Action Items           │
        │   │ #### Decisions              │
        │   └─────────────────────────────┘
        │
        ├── 07:30 morning-brief (existing)
        │       └── References daily note prep data
        │
        ├── Meeting happens → User fills in sections
        │
        ├── 30min post-meeting (existing, redirected)
        │       └── Telegram follow-up nudge
        │
        └── 02:00 overnight cycle
                └── daily_note_processing (new phase)
                        ├── Extract action items → Todoist proposals
                        ├── Extract decisions → stakeholder_decisions
                        ├── Tag people → wikilinks + contact_interactions
                        ├── Link projects → wikilinks
                        └── Update relationship health
```

---

## Daily Note Section Parser — Specification

The parser must handle the user's varied formatting:

```typescript
interface ParsedMeetingSection {
  headerLine: number;          // Line number of the ### header
  time: string | null;         // "10:00" or null if not in header
  subject: string;             // Meeting subject from header
  attendees: string[];         // Extracted from **Attendees:** or **Teilnehmer:**
  rawContent: string;          // Everything between this header and the next
  actionItems: string[];       // Lines matching `- [ ] ...`
  decisions: string[];         // Lines under #### Decisions
  mentionedNames: string[];    // Names found in the notes body
  hasUserContent: boolean;     // True if user has written anything beyond the placeholder
}
```

Parser rules:
1. `## Meetings` is the section boundary (H2). Parse everything between `## Meetings` and the next H2 (`## End-of-day review`).
2. Within the Meetings section, each `### ...` or `- **...**` or `- [[...]]` starts a new meeting block.
3. A meeting block with user content is one where any line beyond the placeholder template is non-empty.
4. Action items are lines matching `/^\s*- \[ \]\s+(.+)$/`.
5. Decisions are non-empty lines under `#### Decisions` (or `### Decisions`).
6. Attendee extraction handles both `**Attendees:**` and `**Teilnehmer:**` prefixes.

---

## Risk Assessment

| Risk | Mitigation |
|------|-----------|
| Overwriting user content | Fingerprint tracking + section-level parsing. Never replace non-empty user prose. |
| German/English mixed content | Parser is language-agnostic. Name matching uses contact database, not NLP. |
| Calendar changes after morning prep | `meeting-note-sync` runs every 60 min and can add new sections. |
| User changes daily note format | Parser is resilient: falls back to no-op if sections can't be found. |
| Large daily notes | Parser operates on string sections, no full-file AST. Performance is trivial. |

---

## Implementation Estimate

| Phase | Work | Estimate |
|-------|------|----------|
| Phase 1: Morning daily note prep | `daily-note-prep.ts`, template, scheduler, daemon bypass | 6-8 hours |
| Phase 2: Overnight post-processing | `daily-note-processor.ts`, parser, overnight phase | 8-10 hours |
| Phase 3: Deprecate standalone notes | Redirect post-meeting pipeline, disable meeting-note-sync | 2-3 hours |
| Tests | Unit tests for parser, prep, and processing | 4-5 hours |
| **Total** | | **20-26 hours** |

---

## Open Questions

1. **Should Max also pre-populate the `## Focus` section?** The user's Focus section is consistently empty. It could be populated from Todoist top-3 priorities.
2. **Should the overnight processor also handle `## Raw notes`?** Some meeting notes leak into Raw notes. The processor could check both sections.
3. **Should Max create the daily note file if it doesn't exist?** Currently daily notes seem to be created by a template — Max creating them would need to match the template exactly.
4. **Meeting-note-sync interval timing.** Should the 60-min interval workflow also update daily note placeholders for new meetings that appear mid-day, or only the morning prep?
