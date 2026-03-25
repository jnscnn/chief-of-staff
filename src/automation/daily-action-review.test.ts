import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDailyActionReviewMessage,
  parseDailyActionReviewResponse,
} from "./daily-action-review.js";

test("buildDailyActionReviewMessage renders numbered emoji list", () => {
  const message = buildDailyActionReviewMessage([
    {
      id: 1,
      type: "email_flag",
      description: "Flagged email from Sarah Chen re: Q2 budget review",
      entityId: "email:1",
      sourceContext: "inbox-delta",
      createdAt: new Date().toISOString(),
    },
    {
      id: 2,
      type: "task_create",
      description: "Created task: Follow up with Hanno Meier on Commerzbank proposal",
      entityId: "task:2",
      sourceContext: "follow-through-loop",
      createdAt: new Date().toISOString(),
    },
  ]);

  assert.match(message, /🔍 Daily Review — /);
  assert.match(message, /Max took 2 actions today/);
  assert.match(message, /1\. 📧 Flagged email from Sarah Chen re: Q2 budget review/);
  assert.match(message, /↳ inbox-delta/);
  assert.match(message, /2\. ✅ Created task: Follow up with Hanno Meier on Commerzbank proposal/);
  assert.match(message, /↳ follow-through-loop/);
});

test("parseDailyActionReviewResponse extracts verdicts and correction text", () => {
  const parsed = parseDailyActionReviewResponse("1👍 2👎 wrong priority 3👍");
  assert.deepEqual(parsed, [
    { index: 1, verdict: "correct" },
    { index: 2, verdict: "wrong", feedbackText: "wrong priority" },
    { index: 3, verdict: "correct" },
  ]);
});
