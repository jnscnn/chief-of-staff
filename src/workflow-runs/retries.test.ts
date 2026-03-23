import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SCHEDULED_WORKFLOW_RETRY_MAX_MS,
  formatWorkflowRetryLine,
  getScheduledWorkflowRetryDelayMs,
  getWorkflowRetryDecision,
  isWorkflowRetryableError,
  summarizeWorkflowRetryLines,
  WORKFLOW_MAX_ATTEMPTS,
} from "./retries.js";

test("workflow retry decisions stay bounded by the configured attempt count", () => {
  assert.deepEqual(getWorkflowRetryDecision(1), { retry: true, delayMs: 5_000 });
  assert.deepEqual(getWorkflowRetryDecision(2), { retry: true, delayMs: 15_000 });
  assert.deepEqual(getWorkflowRetryDecision(WORKFLOW_MAX_ATTEMPTS), { retry: false });
});

test("workflow retry helpers distinguish recoverable transport errors", () => {
  assert.equal(isWorkflowRetryableError(new Error("socket closed by peer")), true);
  assert.equal(isWorkflowRetryableError(new Error("timeout waiting for tool")), true);
  assert.equal(isWorkflowRetryableError(new Error("worker timed out after 60s")), true);
  assert.equal(isWorkflowRetryableError(new Error("invalid request payload")), false);
});

test("workflow retry lines stay readable for retries, failures, and recovery", () => {
  assert.equal(
    formatWorkflowRetryLine({
      attempt: 1,
      reason: "Recoverable execution error: socket closed by peer.",
      delayMs: 5_000,
    }),
    "Attempt 1/3 failed. Recoverable execution error: socket closed by peer. Retrying in 5s.",
  );
  assert.equal(
    formatWorkflowRetryLine({
      attempt: 3,
      reason: "Recoverable execution error: timeout waiting for tool.",
    }),
    "Attempt 3/3 failed. Recoverable execution error: timeout waiting for tool.",
  );
  assert.equal(
    formatWorkflowRetryLine({
      attempt: 2,
      reason: "The workflow completed after a retry.",
      recovered: true,
    }),
    "Attempt 2/3 recovered. The workflow completed after a retry.",
  );
  assert.equal(
    summarizeWorkflowRetryLines([
      "Attempt 1/3 failed. Recoverable execution error: socket closed by peer. Retrying in 5s.",
      "Attempt 2/3 recovered. The workflow completed after a retry.",
    ]),
    [
      "Attempt 1/3 failed. Recoverable execution error: socket closed by peer. Retrying in 5s.",
      "Attempt 2/3 recovered. The workflow completed after a retry.",
    ].join("\n"),
  );
});

test("scheduled workflow backoff uses exponential growth with bounded jitter", () => {
  assert.equal(getScheduledWorkflowRetryDelayMs(1, () => 0.5), 30_000);
  assert.equal(getScheduledWorkflowRetryDelayMs(2, () => 0.5), 60_000);
  assert.equal(getScheduledWorkflowRetryDelayMs(3, () => 0.5), 120_000);
  assert.equal(getScheduledWorkflowRetryDelayMs(8, () => 1), SCHEDULED_WORKFLOW_RETRY_MAX_MS);
});
