# Email Review Rubric

Reference for the urgent email review workflow in [SKILL.md § Workflow: urgent email review](../SKILL.md#workflow-urgent-email-review).

## Review modes

| Mode | Default? | Behavior |
|------|----------|----------|
| `review_only` | Yes | Safe reusable default. Never auto-flag. Surface likely owner-action items in `review-needed`. |
| `auto_flag_strict` | No | Use only when the user explicitly asks to flag messages or opts in. Only auto-flag candidates that pass the strict gate, context rules, and state checks. |

## Detection passes

Do not use a single catch-all mailbox prompt. Run multiple WorkIQ passes and merge the results. Prefer queries that look for explicit ownership, business impact, and urgency while excluding common false-positive categories.

| Pass | Purpose | Example WorkIQ query |
|------|---------|----------------------|
| Owner ask | Catch mail where the user is explicitly asked to do something | `List recent emails from the last 5 days where I am explicitly asked to reply, approve, decide, send, provide, or review something. Exclude newsletters, event invites, registrations, receipts, travel confirmations, auto-replies, and digests.` |
| Waiting on me | Catch items where someone is still waiting on the user | `List recent emails from the last 5 days where someone is waiting on me for a response, decision, approval, feedback, or deliverable. Exclude FYI digests and auto-generated notices.` |
| External / customer-facing | Catch high-stakes external requests even when phrased politely | `List recent external or customer-facing emails from the last 7 days that explicitly ask me for input, feedback, approval, a deliverable, or a meeting follow-up. Exclude newsletters, community/event mail, and marketing updates.` |
| Deadline / deliverable driven | Catch time-bound requests with real turnaround pressure | `List recent emails from the last 7 days that ask me for something due within the next 2 days or call out an explicit response or deliverable deadline. Ignore calendar timing alone.` |
| Operational / pipeline risk | Catch operational mail that still requires clear ownership | `List recent operational emails from the last 5 days where I am explicitly asked to fix, review, approve, or respond on pipeline hygiene, deal risk, exceptions, or account follow-up. Exclude routine FYI notifications.` |
| Structured internal action systems | Catch system-generated mail that still assigns real work | `List recent system-generated or internal workflow emails from the last 7 days that contain explicit action language, action items, confirmations I need to make, or tracked due dates for me. Exclude generic skilling, newsletters, reminders without an action, and FYI announcements.` |
| Broad fallback | Use only if the first passes are too thin | `What recent emails most likely require my direct action, not just awareness? Exclude newsletters, event/community mail, learning invites, receipts, travel, registrations, surveys, and auto-replies.` |

Results from the **Broad fallback** pass should widen the `review-needed` list only. Do not auto-flag from that pass unless another pass or the candidate facts independently confirm the strict gate.

For each result, capture:

- sender
- subject
- received time
- why WorkIQ surfaced it
- direct Outlook Web deeplink, if available
- delivery context, if available (`To`, `Cc`, Older / archive-style folder, or equivalent)

## Scoring rubric

Score each candidate to prioritize the `review-needed` list. Scoring supports ranking; it does **not** override the strict auto-flag gate.

### Owner-ask signals

| Signal | Points |
|--------|--------|
| Explicit request for the user to reply, approve, decide, send, provide, or review | +4 |
| User is explicitly named as the owner, approver, or next-step owner | +3 |
| Clear blocker or deliverable is waiting on the user's action | +2 |
| Implied follow-up with no explicit ownership | +1 |

### Importance signals

| Signal | Points |
|--------|--------|
| External customer / partner / field-facing sender with clear business impact | +3 |
| Executive, manager, or deal-critical audience / context | +3 |
| Revenue, pipeline, governance, customer delivery, or exception risk | +2 |
| Structured internal workflow with explicit action items, compliance consequence, or tracked expiry assigned to the user | +2 |
| Marked important / high-importance by sender or client | +2 |
| Directly addressed in `To` (supporting signal only) | +1 |

### Urgency signals

| Signal | Points |
|--------|--------|
| Explicit immediate language (`urgent`, `ASAP`, `today`, `by EOD`, `sofort`) | +4 |
| Explicit response or deliverable deadline within 48 hours | +3 |
| User is blocking a real business next step due within 48 hours | +3 |
| Escalation, exception, or stalled-state wording tied to a near-term action | +2 |
| Deadline 49-72 hours out **with** a clear owner ask | +1 |

### Non-signals / do not score

| Signal | Points |
|--------|--------|
| Unread state or sitting in a direct-delivery folder | 0 |
| Meeting or calendar timing alone, with no explicit ask | 0 |
| Being copied on the thread with no named ownership | 0 |
| Generic forwarding / informational language with no clear next step | 0 |

### Hard disqualifiers

These categories should **never** be auto-flagged. Normally ignore them unless the user explicitly asks to review that category.

| Category | Treatment |
|----------|-----------|
| Newsletters, digests, marketing mail, community updates | Ignore / never auto-flag |
| Community events, webinars, meetup announcements, conference blasts | Ignore / never auto-flag |
| Learning invites, trainings, skilling reminders, certification pushes | Ignore / never auto-flag |
| Transactional mail: travel, invoice, receipt, payment, shipping, booking, ticketing | Ignore / never auto-flag |
| Out-of-office notices, auto-replies, bounce notices, automated acknowledgements | Ignore / never auto-flag |
| Message recalls, transport failures, relay noise, or other mail-system artefacts | Ignore / never auto-flag |
| Generic registrations, surveys, review requests, feedback forms | Ignore / never auto-flag |
| Already handled, duplicate, or clearly informational FYI mail | Skip / never auto-flag |
| No concrete action, no meaningful business impact, and no real urgency | Skip / never auto-flag |

### Context adjustments

| Context | Adjustment |
|---------|------------|
| Older / archive-style folder | Default to `review-needed`. Only auto-flag if the strict gate passes **and** total score is at least 11. |
| CC / copied-thread context | Default to `review-needed`. Only auto-flag if the user is explicitly named as owner / approver **and** total score is at least 11. |
| CC / copied-thread with customer, deal-desk, billing, or continuity risk but no explicit ownership | Keep in `review-needed` / watchlist. Raise ranking inside `review-needed`, but do not auto-flag or create a task unless Jonas is clearly the next-step owner. |
| Directly addressed in `To` with a concrete next step | Raise ranking above otherwise similar `Cc` or FYI mail. Prefer `review-needed`, `Auto-flag`, or `Follow-up suggestions` over watchlist / ignore. Direct delivery alone still does not bypass the strict gate. |
| Account, partner, or pipeline context with no explicit ask, named owner, concrete risk, or next step | Default to ignore / FYI rather than keeping it on a watchlist just because the account matters. |
| Structured internal action systems (HR, compliance, executive prep, account-team action mail) | Treat as real work when they include explicit action language, action items, confirmations, or tracked due dates. Usually surface them under `Follow-up suggestions` as task candidates unless the message also meets urgent inbox criteria. |
| Broad fallback only | Never auto-flag without corroboration from another pass or strong candidate facts. |

### Calibration memory

Consult stored inbox-triage preferences / feedback before scoring. Use those memories to sharpen ranking and review judgment, for example:

- lowering the priority of `Cc`-only mail even further unless ownership is explicit
- boosting specific senders, stakeholders, or business contexts Jonas consistently treats as important
- treating direct-delivery mail as higher priority than otherwise similar `Cc` or FYI mail
- keeping action-required mail on the flag / review path even when it is not an immediate fire drill
- keeping high-value `Cc` deal / customer-risk threads visible as watchlist items without turning them into auto-flags or tasks unless ownership becomes explicit
- downgrading account-context mail with no explicit next step from watchlist to ignore
- treating structured internal action systems with concrete action items or expiries as task-worthy even when the sender is a system alias
- keeping auto-flagged items visible in the review summary so Jonas can validate the system's choices
- recognizing repeat false positives or false negatives from prior reviews

These adjustments should influence ranking and review attention, but they must **not** override hard disqualifiers or bypass the strict auto-flag gate.

## Thresholds and outcomes

Use total score to sort candidates, but apply the strict auto-flag gate before any automatic action.

### Strict auto-flag gate

A message is eligible for `auto_flag_strict` only when **all** of the following are true:

- owner-ask subtotal is **4+** (`clear owner ask`)
- importance subtotal is **3+** (`strong importance`)
- urgency subtotal is **3+** (`real urgency`)
- no hard disqualifier applies
- total score is **10+**

Additional stricter rules:

- **Older / archive-style folders:** require the strict auto-flag gate **and** total score **11+**.
- **CC / copied-thread contexts:** require the strict auto-flag gate, total score **11+**, and explicit named ownership.

### Outcomes

| Situation | Outcome |
|-----------|---------|
| Hard disqualifier applies | **Ignore / skipped** |
| Total score 0-5 with no clear owner ask | **Ignore / FYI** |
| Total score 6-9 | **Review-needed** |
| Total score 10+ but any strict gate is missing | **Review-needed** |
| Passes strict auto-flag gate, but mode is `review_only` | **Review-needed** |
| Passes strict auto-flag gate in `auto_flag_strict`, but deeplink or state check fails | **Review-needed** |
| Passes strict auto-flag gate in `auto_flag_strict`, with deeplink + state check success | **Auto-flag** |

When in doubt, hold the item in `review-needed`.

## Task-conversion guidance

Use `Follow-up suggestions` / Todoist candidates when the email represents real work, but the right control surface is task tracking rather than inbox urgency.

Task suggestions are additive guidance. They must not pull action-required mail out of the visible review / flag path.

- If a direct owner ask has a clear next step but not immediate urgency, keep it in `Review-needed` / flag consideration and optionally add a follow-up suggestion for task tracking.
- Create a follow-up suggestion for structured internal action systems (for example Perspectives, compliance, executive speaker workflows, or account-team action mail) when they include explicit action items, confirmations, or dated expiry, but keep them on the review / flag path when Jonas clearly needs to act.
- Create a follow-up suggestion when someone is clearly waiting on Jonas, but the work is better tracked as a task than as an email flag.
- If Jonas is directly addressed and there is a concrete next step, do not leave the item as watchlist-only. Keep it on the visible review / flag path and optionally add a follow-up suggestion for task tracking.
- Do **not** create follow-up tasks for `Cc`-only watchlist / commercial-risk threads unless Jonas is explicitly the next-step owner.
- Do **not** create follow-up tasks for newsletters, digests, system noise, or pure FYI mail.
- If an item is both urgent now and task-worthy, keep it visible in `Review-needed` / `Auto-flag` first and optionally mention the task suggestion separately rather than replacing inbox urgency with task capture.

## Deterministic flagging sequence

Use this exact sequence for `auto_flag_strict` candidates only:

1. Open the direct Outlook Web deeplink.
2. Locate the `Flag / Unflag` control and the flag-options menu.
3. Open the flag-options menu.
4. Inspect the state:
   - if `Clear flag` is disabled → the message is still unflagged
   - if `Clear flag` is enabled → the message is already flagged
5. Only when `Clear flag` is disabled, click `Flag / Unflag`.
6. Re-open the flag-options menu.
7. Verify that `Clear flag` is now enabled.

If any of those checks fail, move the message to `review-needed`.

## Output format

Present results in up to five groups:

Auto-flagged items still belong in the visible review summary. Flagging is prioritization, not silent disposal.

### Flagged in Outlook

- `Sender — Subject` — score, reasons

### Already flagged / skipped

- `Sender — Subject` — reason skipped

### Needs review

- `Sender — Subject` — score, reasons, why it was held back, and whether it is inbox-first, task-candidate, or watchlist-only

### Follow-up suggestions

- `Sender — Subject` — recommended task / follow-up action, and whether it is additive to a review / flag item

### Ignored / disqualified

- `Sender — Subject` — short reason for exclusion
