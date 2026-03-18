---
name: followup-ops
description: Extract follow-ups from notes, process pasted action items, break down Todoist tasks, and draft follow-up deliverables using Todoist, QMD, and WorkIQ.
---

# Follow-up Ops

Use this skill when Jonas asks to:

- extract action items from notes
- process pasted meeting notes or follow-up lists
- break down follow-up tasks into concrete subtasks
- draft an email, agenda, info package, or follow-up artifact
- keep Todoist structured around follow-up work

## Operating defaults

- Use the chief-of-staff profile defaults from Max's system context for Todoist, QMD, languages, and vault conventions.
- Use QMD first for Obsidian reads and search.
- Use Todoist for task lookup, deduplication, structure, and progress updates.
- Use WorkIQ for workplace context when recent email, meetings, or shared files matter.

## Workflow routing

| Intent | Workflow |
|---|---|
| "extract follow-ups", "check my notes", "action items from today's note" | Extract from notes |
| User pastes raw notes or a follow-up list | Process pasted notes |
| "break down my tasks", "plan my follow-ups" | Break down tasks |
| "draft email for", "work on this task", "prepare agenda" | Execute task |

## Extract from notes

1. Read the relevant daily note, inbox note, or project note via QMD.
2. Parse for action items, unchecked boxes, explicit commitments, and person-plus-verb patterns.
3. Normalize each item into:
   - person
   - action
   - context
   - urgency
   - language
4. Deduplicate against existing Todoist tasks before proposing anything new.
5. Present the extracted set for confirmation.
6. Create only the approved tasks. If Jonas has not explicitly approved execution yet, stage an automation proposal with the exact Todoist plan instead of mutating immediately.

Use:

- [OBSIDIAN_SCHEMA.md](./references/OBSIDIAN_SCHEMA.md) for vault structure and parsing cues
- [PROJECT_KEYWORDS.md](./references/PROJECT_KEYWORDS.md) for project inference
- [TASK_PATTERNS.md](./references/TASK_PATTERNS.md) for task typing and labels

## Process pasted notes

1. Parse the pasted text for action items, commitments, deadlines, and owners.
2. Reuse the same extraction, deduplication, and confirmation flow as note extraction.
3. Keep only actionable items. Do not turn background discussion into tasks unless it clearly implies work.

## Break down tasks

1. Fetch the selected Todoist tasks.
2. Pull supporting context from QMD and WorkIQ.
3. Classify the task type using [TASK_PATTERNS.md](./references/TASK_PATTERNS.md):
   - email/share
   - meeting
   - document
   - follow-up check
   - outreach
   - research
4. Generate concrete subtasks in execution order.
5. Present the breakdown before creating subtasks or mutating Todoist.

## Execute task

1. Identify the target task from Todoist.
2. Gather deep context from:
   - Todoist task details and comments
   - QMD-backed notes across people, projects, areas, daily notes, and inbox
   - WorkIQ emails, meetings, documents, and open commitments
3. Draft the deliverable in the correct language:
   - email
   - meeting agenda
   - info package or document
   - follow-up summary
4. Present the draft inline first.
5. Update Todoist only after the draft is accepted or the next step is explicitly approved.
6. If the next step is accepted but still pending approval for execution, stage the Todoist or file mutation as an automation proposal first.

## Guardrails

- Always confirm before creating or modifying Todoist tasks.
- Keep the `Person -> Action` naming convention for task titles unless Jonas overrides it.
- Prefer draft-first behavior over direct mutation.
- Route file output to the right project location when project context is known; otherwise stage it in the inbox or another safe draft location.
- If WorkIQ is unavailable, continue with Todoist plus QMD context instead of failing.
