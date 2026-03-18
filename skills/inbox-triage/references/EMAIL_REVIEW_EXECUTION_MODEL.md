# Email Review Execution Model

Reference for the reusable execution architecture behind [SKILL.md § Workflow: urgent email review](../SKILL.md#workflow-urgent-email-review).

## Why split the workflow

Email review at scale has two different jobs:

1. **Decide what should happen** — mode selection, conservative scoring, safety rules, and the final report.
2. **Do the mailbox work safely** — folder traversal, flag-state checks, deterministic flagging, verification, and audit output.

Keep those as separate layers so the skill remains reusable even when the execution engine evolves.

## Layer split

| Layer | Lives in | Responsibility |
|-------|----------|----------------|
| Orchestration / policy | `SKILL.md`, prompt files, [EMAIL_REVIEW_RUBRIC.md](EMAIL_REVIEW_RUBRIC.md) | Choose mode and scope, decide whether the run is recent triage or folder-complete, score candidates conservatively, and present the outcome |
| Execution engine | `tools/email-review-runner/` | Inventory folders, persist progress, open Outlook Web items, read flag state, apply only explicit flag plans deterministically, verify the result, and emit audit artifacts |

The skill should never contain fragile UI selectors or browser-control details. The execution engine should never invent scoring policy.

## Current repo implementation

The reusable Outlook Web runner currently ships as local code in `tools/email-review-runner/`.

### Entry points

- `folder-exhaustive-runner.mjs`
  - inventories every visible conversation in the requested folders
  - emits a machine-readable artifact under `output/email-review/`
  - only performs flag mutations when given an explicit candidate file
- `inspect-folders.mjs`
  - records folder-locator details plus the service calls Outlook emits when folders are clicked
- `probe-owa-api.mjs`
  - captures Outlook Web network behavior and mail-folder endpoint responses
- `test-service-call.mjs`
  - replays a `FindConversation` call against a discovered folder id to validate the hidden service path

### Runtime contract

The runner defaults to inventory-only behavior. To mutate anything, the orchestration layer must provide an explicit action plan instead of asking the runner to infer policy on its own.

Example action-plan file:

```json
{
  "actions": [
    {
      "conversationId": "AAMkAG...",
      "action": "flag",
      "reason": "clear owner ask + strong importance + real urgency"
    }
  ]
}
```

This keeps the conservative scoring and auto-flag gate in the skill layer while letting the execution engine stay deterministic and repairable.

## Execution shapes

| Shape | Use when | Discovery source |
|-------|----------|------------------|
| `semantic_triage` | Recent inbox review, daily briefing, weekly review, or a fast conservative sweep | Multi-pass WorkIQ queries |
| `folder_exhaustive` | User names specific folders, backlog buckets, or wants proof that everything in scope was visited | Folder-complete execution engine inventory, with optional WorkIQ enrichment |

## End-to-end contract

Every email-review implementation should preserve the same five-step contract:

1. **Discover**
   - Produce a candidate set from the selected execution shape.
   - `semantic_triage`: WorkIQ discovery passes.
   - `folder_exhaustive`: folder inventory with persisted run state.

2. **Classify**
   - Apply [EMAIL_REVIEW_RUBRIC.md](EMAIL_REVIEW_RUBRIC.md).
   - Produce one of: `auto_flag_candidate`, `review_needed`, `ignored`, `already_flagged`.

3. **Act**
   - Only in `auto_flag_strict`.
   - Only for candidates that pass the strict gate.
   - Use deterministic Outlook Web interaction; never exploratory UI clicking.

4. **Verify**
   - Re-check the flag state after any mutation.
   - Downgrade failures to `review_needed`; never report success without verification.

5. **Report**
   - Return grouped results plus audit metadata.
   - In folder-complete runs, include scope coverage and per-folder counts.

## Artifact contract

The execution engine should emit stable machine-readable artifacts so the skill can stay thin.

### Candidate record

Each discovered item should include at least:

- `runId`
- `sourceShape` (`semantic_triage` or `folder_exhaustive`)
- `folderLabel` when known
- `conversationId` or equivalent stable identity when known
- `sender`
- `subject`
- `receivedTime`
- `deeplink` when available
- `deliveryContext` (`To`, `Cc`, Older/backlog, unknown)
- `discoveryReasons`

### Classification record

The skill layer should add:

- `ownerAskScore`
- `importanceScore`
- `urgencyScore`
- `totalScore`
- `disqualifiers`
- `classification`
- `classificationReasons`

### Action result

For any attempted flag mutation, record:

- `precheckState`
- `actionAttempted`
- `actionSucceeded`
- `verificationState`
- `finalOutcome`
- `failureReason` when applicable

### Run summary

Each run should produce:

- scope (`recent`, named folders, date window)
- mode (`review_only`, `auto_flag_strict`)
- execution shape
- per-folder counts
- totals by outcome
- start / end timestamps
- resumable run metadata

## Execution engine requirements

The reusable engine should provide these capabilities:

1. **Background-safe session bootstrap**
   - Use an isolated authenticated browser profile or equivalent session bootstrap.
   - Must not steal the user's active desktop session.

2. **Folder-complete traversal**
   - Enumerate every visible conversation in the requested folders.
   - Persist folder cursors / resume state so long runs can restart safely.

3. **Deterministic flag-state checks**
   - Detect whether the item is already flagged before clicking.
   - Use a consistent post-action verification step.

4. **Externalized selectors and config**
   - Keep selectors, folder labels, and UI heuristics in config files rather than hardcoding them in the skill.
   - This makes Outlook Web UI drift easier to repair.

5. **Dry-run support**
   - `review_only` must be first-class.
   - The engine should support inventory + verification without mutation.

6. **Audit-first output**
   - Always emit machine-readable JSON for the full run.
   - Human-readable summaries are derived from that artifact, not the other way around.

## Productization direction

When moving from a working prototype to a reusable tool, extract the execution engine into clear modules:

1. **Session bootstrap**
   - auth/profile bootstrap
   - browser launch

2. **Folder walker**
   - folder selection
   - row discovery
   - pagination / scrolling
   - resume state

3. **Message inspector**
   - deeplink / metadata extraction
   - folder and delivery context capture

4. **Flag operator**
   - precheck
   - deterministic click sequence
   - verification

5. **Reporter**
   - candidate artifact
   - action artifact
   - run summary

This can start as a local module inside the skill repository and later graduate into a standalone tool package if reuse broadens.

## Safety defaults

- Default to `review_only`.
- Require explicit user opt-in for `auto_flag_strict`.
- Treat Older / backlog and CC contexts more conservatively.
- Never treat unread state, folder placement, or meeting timing alone as auto-flag evidence.
- If the execution engine cannot prove state confidently, return `review_needed`.
