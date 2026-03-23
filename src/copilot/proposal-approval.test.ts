import assert from "node:assert/strict";
import test from "node:test";

import {
  guardAutomationProposalDecision,
  hasExplicitAutomationProposalDecision,
  recordStagedAutomationProposalId,
} from "./proposal-approval.js";

test("recordStagedAutomationProposalId tracks unique proposal ids per turn", () => {
  const context: { stagedProposalIds?: number[] } = {};

  recordStagedAutomationProposalId(context, 42);
  recordStagedAutomationProposalId(context, 42);
  recordStagedAutomationProposalId(context, 84);

  assert.deepEqual(context.stagedProposalIds, [42, 84]);
});

test("hasExplicitAutomationProposalDecision strips source tags and detects approvals", () => {
  assert.equal(
    hasExplicitAutomationProposalDecision("[via telegram] approve proposal #42", "approved"),
    true,
  );
  assert.equal(
    hasExplicitAutomationProposalDecision("[via tui] bitte genehmigen", "approved"),
    true,
  );
});

test("guardAutomationProposalDecision blocks background decisions", () => {
  const blocked = guardAutomationProposalDecision({
    proposalId: 42,
    decision: "approved",
    context: {
      prompt: "approve proposal #42",
      sourceType: "background",
    },
  });

  assert.match(blocked ?? "", /Background runs may stage proposals/i);
});

test("guardAutomationProposalDecision blocks same-turn staged approvals", () => {
  const blocked = guardAutomationProposalDecision({
    proposalId: 42,
    decision: "approved",
    context: {
      prompt: "approve proposal #42",
      sourceType: "telegram",
      stagedProposalIds: [42],
    },
  });

  assert.match(blocked ?? "", /staged in this same turn/i);
});

test("guardAutomationProposalDecision blocks approvals without explicit confirmation", () => {
  const blocked = guardAutomationProposalDecision({
    proposalId: 42,
    decision: "approved",
    context: {
      prompt: "please review proposal #42",
      sourceType: "telegram",
    },
  });

  assert.match(blocked ?? "", /requires an explicit approval/i);
});

test("guardAutomationProposalDecision allows later explicit approvals", () => {
  const blocked = guardAutomationProposalDecision({
    proposalId: 42,
    decision: "approved",
    context: {
      prompt: "sounds good, approve proposal #42",
      sourceType: "telegram",
    },
  });

  assert.equal(blocked, undefined);
});

test("guardAutomationProposalDecision allows later explicit rejections", () => {
  const blocked = guardAutomationProposalDecision({
    proposalId: 42,
    decision: "rejected",
    context: {
      prompt: "reject proposal #42",
      sourceType: "tui",
    },
  });

  assert.equal(blocked, undefined);
});
