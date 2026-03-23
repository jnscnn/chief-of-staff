import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeWorkIqPrimeFailureBackoffMs,
  shouldDeferWorkIqPrimeAfterFailure,
} from "./workiq.js";

test("WorkIQ failure backoff grows with repeated failures and stays capped", () => {
  assert.equal(computeWorkIqPrimeFailureBackoffMs(0), 0);
  assert.equal(computeWorkIqPrimeFailureBackoffMs(1), 30_000);
  assert.equal(computeWorkIqPrimeFailureBackoffMs(2), 60_000);
  assert.equal(computeWorkIqPrimeFailureBackoffMs(6), 10 * 60_000);
});

test("WorkIQ defer logic skips repeated prime attempts during backoff windows", () => {
  const nowMs = Date.parse("2026-03-20T23:30:00.000Z");
  assert.equal(
    shouldDeferWorkIqPrimeAfterFailure({
      lastFailureAt: "2026-03-20T23:29:45.000Z",
      consecutiveFailures: 1,
      nowMs,
    }),
    true,
  );
  assert.equal(
    shouldDeferWorkIqPrimeAfterFailure({
      lastFailureAt: "2026-03-20T23:28:30.000Z",
      consecutiveFailures: 1,
      nowMs,
    }),
    false,
  );
  assert.equal(
    shouldDeferWorkIqPrimeAfterFailure({
      lastFailureAt: "2026-03-20T23:28:45.000Z",
      consecutiveFailures: 2,
      nowMs,
    }),
    false,
  );
  assert.equal(
    shouldDeferWorkIqPrimeAfterFailure({
      lastFailureAt: "2026-03-20T23:29:15.000Z",
      consecutiveFailures: 2,
      nowMs,
    }),
    true,
  );
});
