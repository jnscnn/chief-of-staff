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
- `auto_flag_strict` is opt-in only. Use it only when Jonas explicitly asks for flagging or confirms an automatic mode.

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
2. Determine the execution shape.
3. Discover candidates using multiple WorkIQ passes. Do not rely on one vague prompt.
4. Normalize the candidate set with sender, subject, received time, why it was selected, and any Outlook deeplink.
5. Score conservatively.
6. In `review_only`, stop before any UI action and return:
   - review-needed
   - already flagged / skipped
   - ignored / disqualified when useful
7. In `auto_flag_strict`, only act on candidates that pass the strict gate and can be verified after the fact.
8. If verification is inconclusive, downgrade the item back to `review-needed`.
9. If the action should wait for Jonas's explicit approval, stage automation proposals for email flagging or Todoist follow-up creation instead of mutating immediately.

## Guardrails

- Never auto-flag in the default mode.
- Never use unread state, folder placement, or meeting timing alone as justification for flagging.
- Borderline, CC-context, older-folder, or inconclusive items belong in `review-needed`.
- If Jonas asks for a broad or risky mail action, keep it in review-first mode unless permission policy and user intent are both explicit.

## Follow-on actions

After triage, offer one of:

- draft replies for the top items
- convert review-needed items into Todoist tasks
- run a meeting-prep or briefing follow-up if the messages point there
