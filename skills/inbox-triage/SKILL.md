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
- `folder_exhaustive` when Jonas names folders, backlog buckets, asks for proof of complete coverage, or WorkIQ is unavailable / too thin

When `folder_exhaustive` is needed inside Max, prefer `delegate_followup_email_review` so the Outlook-specific execution details stay in the local `followup-agent` backend instead of being improvised inline.

Use:

- [EMAIL_REVIEW_RUBRIC.md](./references/EMAIL_REVIEW_RUBRIC.md) for scoring and thresholds
- [EMAIL_REVIEW_EXECUTION_MODEL.md](./references/EMAIL_REVIEW_EXECUTION_MODEL.md) for the stable `discover -> classify -> act -> verify -> report` contract

## Workflow: urgent email review

This skill defines the review-first urgent email workflow used by the reference docs.

## Procedure

1. Determine the mode first.
2. Before scoring, consult stored inbox-triage corrections with `list_inbox_triage_feedback` (and `recall` if needed) so Jonas's preferences shape the run.
3. Determine the execution shape.
4. Discover candidates using multiple WorkIQ passes for `semantic_triage`. When WorkIQ is unavailable, low-confidence, or the request is folder-complete, delegate to `delegate_followup_email_review` and keep the delegated run review-first.
5. Normalize the candidate set with sender, subject, received time, why it was selected, and any Outlook deeplink.
6. Score conservatively.
7. Separate the primary inbox routing from any follow-up task suggestion before acting. Decide whether the message belongs on the inbox / flag path, the watchlist, or ignore, then add task suggestions separately when they help track real work.
8. In `review_only`, stop before any UI action and return:
   - review-needed
   - follow-up suggestions
   - already flagged / skipped
   - ignored / disqualified when useful
9. In `auto_flag_strict`, only advance candidates that pass the strict gate and can be verified after the fact.
10. Do not mutate Outlook directly from triage. Stage `email` automation proposals for any strict-gate flag candidate, then wait for Jonas to approve the proposal before any Outlook mutation happens.
11. If verification is inconclusive, downgrade the item back to `review-needed`.
12. For borderline or uncertain misses, stage a `custom` automation proposal so Jonas can review likely misses later.
13. If Jonas corrects a flagged or missed email, record the lesson with `record_inbox_triage_feedback` so future runs reflect his preferences.
14. Stage automation proposals for email flagging or Todoist follow-up creation instead of mutating immediately unless Jonas is explicitly approving an already-staged proposal in the current turn.
15. For recurring background runs, use `get_shown_items` before the final report so you can suppress items already surfaced recently unless their urgency or bucket materially changed, then `mark_items_shown` for the items you actually showed.
16. Before staging a new Todoist follow-up proposal, review existing pending or approved proposals and avoid duplicates for the same work.

## Reporting contract

- Use a stable user-facing shape:
  - one-line summary
  - `Flagged in Outlook`
  - `Needs review`
  - `Follow-up suggestions`
- Only report something under `Flagged in Outlook` when an actual email flag mutation succeeded and was verified.
- Auto-flagged items remain part of the review process. Always include them in the summary with a short reason so Jonas can validate the system's choice.
- Use `Needs review` for inbox-first or watchlist items that still need human judgment.
- Todoist tasks, custom review proposals, or draft-reply suggestions belong under `Follow-up suggestions`, not under `Flagged in Outlook`.
- `Follow-up suggestions` are additive. Do not move action-required mail out of `Needs review` or `Flagged in Outlook` merely because it should also become a task.
- Structured internal action systems with explicit action items or due dates often belong under `Follow-up suggestions` even when the sender is a system alias.
- When Jonas asks for inbox status, avoid proposal IDs, raw scores, or internal execution chatter unless he explicitly asks for queue/debug details.

## Guardrails

- Never auto-flag in the default mode.
- Never apply Outlook mutations directly from inbox triage. Even in `auto_flag_strict`, stage an `email` automation proposal first and wait for explicit approval before any flagging happens.
- Never use unread state, folder placement, or meeting timing alone as justification for flagging.
- Borderline, CC-context, older-folder, or inconclusive items belong in `review-needed`.
- Direct-delivery mail with a concrete next step should outrank otherwise similar `Cc` or FYI traffic, but direct delivery alone does not bypass the strict gate.
- Do not turn `Cc`-only commercial-risk threads into Todoist tasks unless Jonas is explicitly the next-step owner; keep them visible as watch / review items instead.
- Do not keep account- or partner-context mail on the watchlist purely because the account matters. Without an explicit ask, named owner, concrete risk, or next step, it can be ignored.
- If Jonas asks for a broad or risky mail action, keep it in review-first mode unless permission policy and user intent are both explicit.
- Stored inbox-triage feedback should sharpen the ranking and candidate review set, but it must not bypass hard disqualifiers or the strict auto-flag gate.

## Follow-on actions

After triage, offer one of:

- draft replies for the top items
- convert structured internal action requests or dated follow-ups into Todoist tasks
- keep high-value `Cc`-only commercial threads visible as watch / review items unless ownership is explicit
- run a meeting-prep or briefing follow-up if the messages point there
