import assert from "node:assert/strict";
import test from "node:test";
import {
  approveProactiveMessageSend,
  isActionableProactiveMessage,
  resetProactiveMessageBudgetForTests,
  shouldQueueProactiveMessage,
} from "./proactive-policy.js";

test("proactive policy suppresses low-value status chatter", () => {
  resetProactiveMessageBudgetForTests();
  assert.equal(
    isActionableProactiveMessage("Internal status: Context refresh complete. Added 3 new contacts."),
    false,
  );
  assert.equal(
    shouldQueueProactiveMessage("I'm back online 🟢").allowed,
    false,
  );
});

test("proactive policy allows actionable alerts and respects the daily budget", () => {
  resetProactiveMessageBudgetForTests();
  const message = "⚠️ Commitment at risk: QBR follow-up is overdue and needs attention today.";
  for (let i = 0; i < 10; i++) {
    assert.equal(approveProactiveMessageSend(message).allowed, true);
  }
  assert.equal(approveProactiveMessageSend(message).allowed, false);
  resetProactiveMessageBudgetForTests();
});

test("proactive policy exempts user-initiated and graph-auth alerts from the budget", () => {
  resetProactiveMessageBudgetForTests();
  const actionable = "⚠️ Graph refresh has been failing for ~1 hour and needs attention.";
  for (let i = 0; i < 12; i++) {
    assert.equal(
      approveProactiveMessageSend(actionable, { budgetExempt: true }).allowed,
      true,
    );
  }
  for (let i = 0; i < 12; i++) {
    assert.equal(
      approveProactiveMessageSend("Daily action review: reply with thumbs-up or thumbs-down.", { userInitiated: true }).allowed,
      true,
    );
  }
  resetProactiveMessageBudgetForTests();
});

test("proactive policy resets the budget at midnight", () => {
  resetProactiveMessageBudgetForTests();
  const message = "⚠️ Commitment at risk: follow-up is overdue and needs attention today.";
  const beforeMidnight = new Date("2026-03-25T23:59:00");
  const afterMidnight = new Date("2026-03-26T00:01:00");

  for (let i = 0; i < 10; i++) {
    assert.equal(approveProactiveMessageSend(message, { now: beforeMidnight }).allowed, true);
  }
  assert.equal(approveProactiveMessageSend(message, { now: beforeMidnight }).allowed, false);
  assert.equal(approveProactiveMessageSend(message, { now: afterMidnight }).allowed, true);
  resetProactiveMessageBudgetForTests();
});
