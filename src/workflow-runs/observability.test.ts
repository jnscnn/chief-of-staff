import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkflowRunRecord } from "../store/db.js";
import {
  describeWorkflowRunList,
  getWorkflowRunOutcomePreview,
  parseWorkflowRunCommand,
  summarizeWorkflowRunText,
} from "./observability.js";

function makeRun(overrides: Partial<WorkflowRunRecord> = {}): WorkflowRunRecord {
  return {
    id: 17,
    workflowSlug: "task-sync",
    triggerKind: "scheduled",
    status: "failed",
    scheduledFor: "2026-01-01T08:00:00.000Z",
    startedAt: "2026-01-01T08:00:05.000Z",
    completedAt: "2026-01-01T08:05:00.000Z",
    resultSummary: null,
    errorMessage: null,
    createdAt: "2026-01-01T08:00:00.000Z",
    updatedAt: "2026-01-01T08:05:00.000Z",
    ...overrides,
  };
}

test("parseWorkflowRunCommand supports recent, status, workflow, and detail lookups", () => {
  assert.deepEqual(parseWorkflowRunCommand(undefined, { defaultLimit: 6 }), {
    kind: "list",
    scope: "recent",
    filters: { limit: 6 },
  });
  assert.deepEqual(parseWorkflowRunCommand("failed", { defaultLimit: 6 }), {
    kind: "list",
    scope: "status",
    filters: { status: "failed", limit: 6 },
  });
  assert.deepEqual(parseWorkflowRunCommand("workflow inbox-delta", { defaultLimit: 6 }), {
    kind: "list",
    scope: "workflow",
    filters: { workflowSlug: "inbox-delta", limit: 6 },
  });
  assert.deepEqual(parseWorkflowRunCommand("inbox-delta", { defaultLimit: 6 }), {
    kind: "list",
    scope: "workflow",
    filters: { workflowSlug: "inbox-delta", limit: 6 },
  });
  assert.deepEqual(parseWorkflowRunCommand("show 42", { defaultLimit: 6 }), {
    kind: "detail",
    runId: 42,
  });
  assert.equal(parseWorkflowRunCommand("workflow", { defaultLimit: 6 }), null);
});

test("summaries are sanitized for workflow run observability views", () => {
  const failure = summarizeWorkflowRunText(
    "Scheduled workflow 'task-sync' completed: worker timeout=300000\nat runTaskSync (file:///tmp/task.js:17:5)\nat processTicksAndRejections (node:internal/process/task_queues:95:5)",
    {
      kind: "error",
      workflowSlug: "task-sync",
      maxLength: 200,
      singleLine: true,
    },
  );

  assert.ok(failure);
  assert.match(failure, /Task sync could not complete cleanly/i);
  assert.doesNotMatch(failure, /worker timeout/i);
  assert.doesNotMatch(failure, /\bat runTaskSync\b/i);

  const result = summarizeWorkflowRunText(
    "Here is a quick update: Created follow-up tasks for 3 open threads.\n\nLet me know if you'd like me to draft the customer reply too.",
    {
      kind: "result",
      maxLength: 120,
      singleLine: true,
    },
  );

  assert.equal(result, "Created follow-up tasks for 3 open threads.");
});

test("outcome previews reflect run state and list headings stay readable", () => {
  const failedPreview = getWorkflowRunOutcomePreview(makeRun({
    errorMessage: "Scheduled workflow 'task-sync' completed: worker timeout=300000",
  }), { maxLength: 180, singleLine: true });

  assert.deepEqual(failedPreview, {
    label: "Error",
    text: "Task sync could not complete cleanly in the background. I'll retry later; ask me to debug it if you want the operational details.",
  });

  const completedPreview = getWorkflowRunOutcomePreview(makeRun({
    status: "completed",
    errorMessage: null,
    resultSummary: "Created follow-up tasks for 3 open threads.\n\nAlso, I staged one draft reply.",
  }), { maxLength: 120, singleLine: true });

  assert.equal(completedPreview?.label, "Result");
  assert.equal(completedPreview?.text, "Created follow-up tasks for 3 open threads. Also, I staged one draft reply.");

  assert.equal(describeWorkflowRunList({}), "Recent workflow runs");
  assert.equal(describeWorkflowRunList({ status: "failed" }), "Failed runs");
  assert.equal(describeWorkflowRunList({ workflowSlug: "inbox-delta" }), "Workflow history · inbox-delta");
});

test("model retry failures are humanized in workflow run previews", () => {
  const failedPreview = getWorkflowRunOutcomePreview(makeRun({
    errorMessage:
      "Execution failed: Error: Failed to get response from the AI model; retried 5 times (total retry wait time: 6.181968600547764 seconds) Last error: Unknown error",
  }), { maxLength: 220, singleLine: true });

  assert.deepEqual(failedPreview, {
    label: "Error",
    text: "Task sync could not get a usable model response in the background, even after retrying. Ask me to debug it if you want the operational details.",
  });
});
