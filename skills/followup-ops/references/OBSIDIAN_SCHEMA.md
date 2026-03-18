# Obsidian Vault Schema

Reference for the Obsidian vault structure and note parsing rules.

## Vault Location

```
G:\My Drive\2 Work\Obsidian\jc-microsoft\
```

Synced via Google Drive. Mounted as `G:` drive on Windows.

## Preferred access path for agents

Use QMD against the `jc-microsoft` index for Obsidian note retrieval. Collection mapping:

| Vault area | QMD collection |
|-----------|----------------|
| `00 Inbox/` | `inbox` |
| `10 Daily Notes/` | `daily-notes` |
| `20 Projects/` | `projects` |
| `30 Areas/` | `areas` |
| `40 Reference/` | `reference` |
| `50 People/` | `people` |
| `60 Archive/` | `archive` |

Use `qmd-query` for discovery, `qmd-get` for exact notes, and `qmd-multi_get` for batch retrieval. Use direct file tools only when creating/updating notes, checking filesystem metadata such as note age, or when QMD is unavailable.

## Directory Structure

| Path | Purpose |
|------|---------|
| `10 Daily Notes/YYYY-MM-DD.md` | Daily work notes with meeting notes, tasks, raw captures |
| `00 Inbox/*.md` | Temporary landing zone — AI drafts, unsorted captures (triage within 1 week) |
| `20 Projects/{ProjectName}/_index.md` | Active project home note / operating hub |
| `20 Projects/{ProjectName}/Meetings/*.md` | Project-specific meeting notes and prep notes |
| `20 Projects/{ProjectName}/Artefacts/*.md` | Project deliverables, decks, drafts, exports, and one-pagers |
| `20 Projects/{ProjectName}/Reference/*.md` | Supporting material, legacy project notes, and durable reference items |
| `30 Areas/{AreaName}/_index.md` | Area home note / control tower for the workspace |
| `30 Areas/{AreaName}/Meetings/*.md` | Dated meeting clusters, prep notes, summaries, and follow-up notes for area-native work |
| `30 Areas/{AreaName}/Artefacts/*.md` | Area-local working artefacts, exports, and drafts that are not standalone projects |
| `30 Areas/{AreaName}/Reference/*.md` | Durable supporting material specific to that area |
| `40 Reference/*.md` | SOPs, guides, reusable knowledge, glossary |
| `50 People/{Relationship}/{FullName}.md` | Contact profiles grouped into `Client`, `Microsoft`, and `Partners` |
| `60 Archive/` | Completed projects, sent drafts, old notes |
| `60 Archive/YYYY-QN/` | Archived by quarter (e.g., `2026-Q1/`) |
| `60 Archive/Completed Projects/` | Whole project folders moved here when done |
| `Templates/` | Note templates (Daily Note, Project Index, Area Index, People Profile, Weekly Review) |

### Current taxonomy

- **Project layout:** flat canonical folders under `20 Projects/{ProjectName}`; new projects should not be created under typed subfolders
- **People relationships:** `Client`, `Microsoft`, `Partners`
- **Core client areas:** `Commerzbank`, `Commerz Real`, `Partner Ecosystem`, `Personal Development`
- **Area workspace rule:** keep one-off meetings and operational working material under the relevant area workspace before creating a standalone project container

## Daily Note Format

```yaml
---
type: daily-note
area: work
date: "YYYY-MM-DD"
tags:
  - daily
  - work
---
## Focus (max 3)
- [focus items]

## Tasks (today)
- [ ] [task items]

## Raw notes (capture)
- [freeform notes]

## Meeting Notes
- ## Meeting Title
  - [meeting content]
  - Tasks:
    - [action items from meeting]

## End-of-day review (2 min)
- Done:
- Blocked:
- Tomorrow-first:
```

## Inbox Note Format

Inbox notes use a less structured format. Common patterns:

```markdown
- Datum & Uhrzeit: YYYY-MM-DD, HH:MM
- Teilnehmer: Name1, Name2, ...

📒Meeting-Gliederung
[discussion topics with nested bullets]

📋Übersicht
[summary bullets]

🎯Todo-Liste
- Microsoft (Person / Person):
    - [action item], [timeframe]
- Customer (Person / Person):
    - [action item], [timeframe]
- Gemeinsame Punkte:
    - [shared action items]
```

## Parsing Rules for Action Items

### Indicators of action items

| Pattern | Example | Confidence |
|---------|---------|-----------|
| `- Tasks:` header | `- Tasks:` followed by bullets | High |
| `🎯Todo-Liste` header | Section with structured action items | High |
| `Nächste Schritte` header | Next steps section | High |
| `- [ ]` checkbox | Unchecked task | High |
| `→` or `->` with person name | `Sandra → Send info package` | High |
| Action verbs after names | `Christoph: Klärung APIM 2.0...` | Medium |
| `innerhalb X Woche(n)` | Timeframe cue → implies action | Medium |
| `sofort` / `immediately` | Urgency marker | High (priority cue) |

### Identifying the responsible person

1. Look for `Person ->` or `Person →` patterns
2. Under `🎯Todo-Liste`, look for `Microsoft (Names):` headers — these are YOUR action items
3. Under `Gemeinsame Punkte`, both sides have actions
4. In meeting sub-sections (`## Meeting Title`), person names typically appear at the start of action items

### Urgency mapping

| Cue | Todoist Priority |
|-----|-----------------|
| `sofort`, `immediately`, today's date | p1 |
| `innerhalb 1 Woche`, `this week` | p2 |
| `innerhalb 2 Wochen`, `next week` | p3 |
| No timeframe mentioned | p4 |

### Language detection

- German cues: `Termin`, `Zusammenfassung`, `Nächste Schritte`, `Teilnehmer`, umlauts (ä, ö, ü, ß)
- English cues: `Meeting`, `Summary`, `Next Steps`, `Attendees`
- Mixed notes: Use the language of the action item itself, or default to German for German company contacts
