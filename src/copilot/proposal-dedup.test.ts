import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAutomationProposalDedupState } from "./proposal-dedup.js";

test("proposal dedup prefers source entities and stays stable across entity order", () => {
  const first = buildAutomationProposalDedupState({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with Sandra",
    summary: "Create a Todoist follow-up from the customer email.",
    payload: {
      task: {
        content: "Sandra -> Send agentic development info package",
        projectId: "6g4X2V2rJgHHXWQv",
        sectionName: "Backlog",
        priority: 2,
      },
    },
    resolvedEntities: [
      { canonicalId: "task:v1:bbb", entityRole: "target" },
      { canonicalId: "email:v1:aaa", entityRole: "source" },
    ],
  });

  const second = buildAutomationProposalDedupState({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with Sandra",
    summary: "Create a Todoist follow-up from the customer email.",
    payload: {
      task: {
        content: "Sandra -> Send agentic development info package",
        projectId: "6g4X2V2rJgHHXWQv",
        sectionName: "Backlog",
        priority: 2,
      },
    },
    resolvedEntities: [
      { canonicalId: "email:v1:aaa", entityRole: "source" },
      { canonicalId: "task:v1:bbb", entityRole: "target" },
    ],
  });

  assert.equal(first.primaryEntityId, "email:v1:aaa");
  assert.equal(first.linkedEntityIdsJson, JSON.stringify(["email:v1:aaa", "task:v1:bbb"]));
  assert.equal(first.dedupKey, second.dedupKey);
});

test("proposal dedup keys change when the intended target or action changes", () => {
  const baseline = buildAutomationProposalDedupState({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with Sandra",
    summary: "Create a Todoist follow-up from the customer email.",
    payload: {
      task: {
        content: "Sandra -> Send agentic development info package",
        projectId: "6g4X2V2rJgHHXWQv",
      },
    },
    resolvedEntities: [
      { canonicalId: "email:v1:aaa", entityRole: "source" },
    ],
  });

  const differentTask = buildAutomationProposalDedupState({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with Sandra",
    summary: "Create a Todoist follow-up from the customer email.",
    payload: {
      task: {
        content: "Sandra -> Draft the customer reply",
        projectId: "6g4X2V2rJgHHXWQv",
      },
    },
    resolvedEntities: [
      { canonicalId: "email:v1:aaa", entityRole: "source" },
    ],
  });

  const differentAction = buildAutomationProposalDedupState({
    kind: "todoist",
    action: "update_task",
    title: "Follow up with Sandra",
    summary: "Create a Todoist follow-up from the customer email.",
    payload: {
      task: {
        content: "Sandra -> Send agentic development info package",
        projectId: "6g4X2V2rJgHHXWQv",
      },
    },
    resolvedEntities: [
      { canonicalId: "email:v1:aaa", entityRole: "source" },
    ],
  });

  assert.notEqual(baseline.dedupKey, differentTask.dedupKey);
  assert.notEqual(baseline.dedupKey, differentAction.dedupKey);
});

test("todoist proposal dedup ignores volatile workgraph origin fields", () => {
  const first = buildAutomationProposalDedupState({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with Sandra",
    summary: "Create a Todoist follow-up from the customer email.",
    payload: {
      task: {
        content: "Sandra -> Send agentic development info package",
        projectId: "6g4X2V2rJgHHXWQv",
      },
      workgraph: {
        primarySourceEntityId: "email:v1:aaa",
        supportingEntityIds: ["note:v1:ccc"],
        familyKey: "microsoft|jonas|follow-up-check|sandra|agentic-development-info-package",
        sourceDedupKey: "microsoft|email:v1:aaa|follow-up-check",
        fingerprint: "backlog|p2|follow-up-check|needs-reply",
        taskType: "follow-up-check",
        originWorkflowSlug: "inbox-delta",
        originWorkflowRunId: 42,
        originProposalId: 101,
        explanation: "First wording of the operator note.",
      },
    },
    resolvedEntities: [
      { canonicalId: "email:v1:aaa", entityRole: "source" },
    ],
  });

  const second = buildAutomationProposalDedupState({
    kind: "todoist",
    action: "create_task",
    title: "Follow up with Sandra",
    summary: "Create a Todoist follow-up from the customer email.",
    payload: {
      task: {
        content: "Sandra -> Send agentic development info package",
        projectId: "6g4X2V2rJgHHXWQv",
      },
      workgraph: {
        primarySourceEntityId: "email:v1:aaa",
        supportingEntityIds: ["note:v1:ccc"],
        familyKey: "microsoft|jonas|follow-up-check|sandra|agentic-development-info-package",
        sourceDedupKey: "microsoft|email:v1:aaa|follow-up-check",
        fingerprint: "backlog|p2|follow-up-check|needs-reply",
        taskType: "follow-up-check",
        originWorkflowSlug: "task-sync",
        originWorkflowRunId: 77,
        originProposalId: 202,
        explanation: "Second wording that should not affect dedup.",
      },
    },
    resolvedEntities: [
      { canonicalId: "email:v1:aaa", entityRole: "source" },
    ],
  });

  assert.equal(first.dedupKey, second.dedupKey);
});
