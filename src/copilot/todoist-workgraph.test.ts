import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeTodoistProposalPayload } from "./todoist-workgraph.js";

test("todoist workgraph normalization injects workflow defaults and extracts canonical refs", () => {
  const normalized = normalizeTodoistProposalPayload({
    task: {
      content: "Sandra -> Send the info package",
      projectId: "6g4X2V2rJgHHXWQv",
      sectionName: "📋 Backlog",
    },
    workgraph: {
      workspaceScope: " Microsoft ",
      primarySourceEntityId: " email:v1:aaa ",
      supportingEntityIds: [
        "note:v1:ccc",
        " document:v1:bbb ",
        "note:v1:ccc",
        "email:v1:aaa",
      ],
      familyKey: " Microsoft|Jonas|Follow-Up-Check|Sandra|Info Package ",
      sourceDedupKey: " Microsoft|Email:v1:aaa|Follow-Up-Check ",
      fingerprint: " Backlog|P2|Needs Reply ",
      taskType: " Follow-Up-Check ",
      explanation: "  Sandra asked for the info package.  ",
    },
  }, {
    sourceWorkflow: "inbox-delta",
    workflowRunId: 42,
    defaultManagedBy: "max",
  });

  assert.deepEqual(normalized.workgraph, {
    workspaceScope: "microsoft",
    managedBy: "max",
    scopeClass: "managed",
    primarySourceEntityId: "email:v1:aaa",
    supportingEntityIds: ["document:v1:bbb", "note:v1:ccc"],
    originWorkflowSlug: "inbox-delta",
    originWorkflowRunId: 42,
    sourceDedupKey: "microsoft|email:v1:aaa|follow-up-check",
    familyKey: "microsoft|jonas|follow-up-check|sandra|info package",
    fingerprint: "backlog|p2|needs reply",
    taskType: "follow-up-check",
    explanation: "Sandra asked for the info package.",
  });
  assert.deepEqual(normalized.entityRefs, [
    {
      canonicalId: "email:v1:aaa",
      entityType: "email",
      role: "source",
    },
    {
      canonicalId: "document:v1:bbb",
      entityType: "document",
      role: "supporting",
    },
    {
      canonicalId: "note:v1:ccc",
      entityType: "note",
      role: "supporting",
    },
  ]);
});

test("todoist workgraph normalization rejects unknown canonical entity ids", () => {
  assert.throws(
    () => normalizeTodoistProposalPayload({
      task: {
        content: "Broken workgraph payload",
      },
      workgraph: {
        primarySourceEntityId: "mystery:v1:abc",
      },
    }),
    /known canonical entity id/i,
  );
});
