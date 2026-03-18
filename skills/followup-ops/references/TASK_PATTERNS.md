# Task Patterns

Reference for task type detection and subtask breakdown templates.

## Context Retrieval Default

When a template says to check Obsidian, use QMD retrieval first:

- `qmd-query` to discover relevant notes
- `qmd-get` for an exact note
- `qmd-multi_get` when you need a small batch of notes

Use direct file tools only for note creation/updates, path checks, file metadata, or when QMD is unavailable.

## Task Type Detection

Match the parent task's action verb / keyword to determine the type:

| Keywords in task | Task Type | Description |
|-----------------|-----------|-------------|
| send, email, write, share, forward, mitteilen | **email** | Send an email or share information |
| schedule, meeting, termin, call, einladen | **meeting** | Schedule or prepare for a meeting |
| prepare, create, build, draft, info package, zusammenstellen | **document** | Create a document or information package |
| check, review, follow up, prüfen, nachfassen | **follow-up-check** | Review status and follow up |
| reach out, reoutreach, introduce, vorstellen | **outreach** | Initial or re-engagement outreach |
| research, investigate, klären, herausfinden | **research** | Research a topic or answer a question |

If multiple types match, pick the primary action. If unclear, ask the user.

## Subtask Templates

### email

```
1. Research context (check recent emails/meetings with {person})
2. Draft email to {person}
   - Subject: [derived from action]
   - Language: [German/English]
   - Key points: [from context]
3. Review draft and finalize
4. Send email
```

**Duration estimate:** 15–30 min

### meeting

```
1. Check calendar availability for meeting with {person}
2. Review open topics / action items with {person}
3. Draft meeting agenda
4. Send meeting invite to {person}
   - Include agenda in invite body
   - Suggest 2-3 time slots
```

**Duration estimate:** 15–20 min

### document

```
1. Gather source materials
   - Query QMD-backed Obsidian notes for relevant content
   - Check WorkIQ for shared documents
   - Identify any external sources needed
2. Create outline / structure
3. Draft content
4. Review and polish
5. Share with {person}
```

**Duration estimate:** 30–60 min

### follow-up-check

```
1. Review history with {person}
   - Check Todoist for related completed tasks
   - Check recent emails/meetings via WorkIQ
   - Check QMD-backed Obsidian notes for commitments made
2. Identify open items and their current status
3. Draft follow-up summary / email
4. Send follow-up
```

**Duration estimate:** 20–30 min

### outreach

```
1. Research {person} — role, recent interactions, context
2. Identify the hook / reason for reaching out
3. Draft outreach message
   - Personalized reference to shared context
   - Clear value proposition / reason for meeting
   - Specific ask (meeting, call, info)
4. Review and send
```

**Duration estimate:** 15–25 min

### research

```
1. Define the question / scope clearly
2. Search available sources
   - WorkIQ for internal docs/emails
   - QMD-backed Obsidian notes for previous notes
   - Web search if applicable
3. Synthesize findings
4. Document results (add to task description or create note)
5. Share findings with requester if needed
```

**Duration estimate:** 30–60 min

## Priority Rules

When creating subtasks:
- Inherit the parent task's priority by default
- First subtask (research/context) can be p4 (low friction to start)
- Final subtask (send/share) inherits parent priority
- If parent has a deadline, spread subtask due dates:
  - Research: deadline - 3 days
  - Draft: deadline - 2 days
  - Review: deadline - 1 day
  - Send: deadline day

## Naming Convention

Subtasks follow this format:
```
[Action verb] — [brief description]
```

Examples:
- `Research — recent emails with Sandra`
- `Draft — info package on agentic development`
- `Review — email draft for Gerald`
- `Send — follow-up email to Christoph Berentzen`
