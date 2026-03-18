---
name: inbox-triage
description: Review inbox mail conservatively, surface likely owner-action items, and only auto-flag messages in strict opt-in mode with verification.
---

# Inbox Triage

Use this skill when Jonas asks to:

- review the inbox
- find important unresponded mail
- flag urgent emails
- identify messages that should become Todoist follow-ups

## Modes

- `review_only` is the default. It never auto-flags.
- `auto_flag_strict` is opt-in only. Use it only when Jonas explicitly asks for flagging, confirms an automatic mode, or the chief-of-staff profile says background inbox auto-flagging is enabled.

## Execution shapes

- `semantic_triage` for recent or loosely scoped review
- `folder_exhaustive` when Jonas names folders, backlog buckets, or asks for proof of complete coverage

Use:

- [EMAIL_REVIEW_RUBRIC.md](./references/EMAIL_REVIEW_RUBRIC.md) for scoring and thresholds
- [EMAIL_REVIEW_EXECUTION_MODEL.md](./references/EMAIL_REVIEW_EXECUTION_MODEL.md) for the stable `discover -> classify -> act -> verify -> report` contract

## Workflow: urgent email review

This skill defines the review-first urgent email workflow used by the reference docs.

## Procedure

1. Determine the mode first.
2. Before scoring, consult stored inbox-triage corrections with `list_inbox_triage_feedback` (and `recall` if needed) so Jonas's preferences shape the run.
3. Determine the execution shape.
4. Discover candidates using multiple WorkIQ passes. Do not rely on one vague prompt.
5. Normalize the candidate set with sender, subject, received time, why it was selected, and any Outlook deeplink.
6. Score conservatively.
7. In `review_only`, stop before any UI action and return:
   - review-needed
   - already flagged / skipped
   - ignored / disqualified when useful
8. In `auto_flag_strict`, only act on candidates that pass the strict gate and can be verified after the fact.
9. If verification is inconclusive, downgrade the item back to `review-needed`.
10. For borderline or uncertain misses, stage a `custom` automation proposal so Jonas can review likely misses later.
11. If Jonas corrects a flagged or missed email, record the lesson with `record_inbox_triage_feedback` so future runs reflect his preferences.
12. If the action should wait for Jonas's explicit approval, stage automation proposals for email flagging or Todoist follow-up creation instead of mutating immediately.

## Reporting contract

- Use a stable user-facing shape:
  - one-line summary
  - `Flagged in Outlook`
  - `Needs review`
  - `Follow-up suggestions`
- Only report something under `Flagged in Outlook` when an actual email flag mutation succeeded and was verified.
- Todoist tasks, custom review proposals, or draft-reply suggestions belong under `Follow-up suggestions`, not under `Flagged in Outlook`.
- When Jonas asks for inbox status, avoid proposal IDs, raw scores, or internal execution chatter unless he explicitly asks for queue/debug details.

## Guardrails

- Never auto-flag in the default mode.
- Never use unread state, folder placement, or meeting timing alone as justification for flagging.
- Borderline, CC-context, older-folder, or inconclusive items belong in `review-needed`.
- If Jonas asks for a broad or risky mail action, keep it in review-first mode unless permission policy and user intent are both explicit.
- Stored inbox-triage feedback should sharpen the ranking and candidate review set, but it must not bypass hard disqualifiers or the strict auto-flag gate.

## Follow-on actions

After triage, offer one of:

- draft replies for the top items
- convert review-needed items into Todoist tasks
- run a meeting-prep or briefing follow-up if the messages point there
