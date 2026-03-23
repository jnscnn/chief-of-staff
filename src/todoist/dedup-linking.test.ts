import assert from "node:assert/strict";
import test from "node:test";

import {
  buildTodoistTaskFingerprint,
  buildTodoistTaskEntityMetadata,
  findTodoistTaskEntityMatch,
  parseTodoistWorkgraph,
} from "./dedup-linking.js";
import type { EntityCatalogRecord } from "../store/db.js";

function createTaskRecord(args: {
  canonicalId: string;
  title: string;
  metadata: Record<string, unknown>;
}): EntityCatalogRecord {
  return {
    canonicalId: args.canonicalId,
    entityType: "task",
    sourceSystem: "todoist",
    sourceKey: JSON.stringify({ provider: "todoist", sourceId: args.canonicalId }),
    title: args.title,
    summary: null,
    fingerprint: null,
    metadataJson: JSON.stringify(args.metadata),
    createdAt: "2026-01-01 08:00:00",
    updatedAt: "2026-01-01 08:00:00",
  };
}

test("findTodoistTaskEntityMatch prefers exact source matches over family matches", () => {
  const workgraph = parseTodoistWorkgraph({
    workgraph: {
      workspaceScope: "microsoft",
      scopeClass: "managed",
      sourceDedupKey: "src-key-1",
      familyKey: "family-key-1",
    },
  });
  const exact = createTaskRecord({
    canonicalId: "task:v1:exact",
    title: "Exact source match",
    metadata: {
      workspaceScope: "microsoft",
      scopeClass: "managed",
      sourceDedupKey: "src-key-1",
      familyKey: "other-family",
      isCompleted: false,
      isArchived: false,
    },
  });
  const family = createTaskRecord({
    canonicalId: "task:v1:family",
    title: "Family match",
    metadata: {
      workspaceScope: "microsoft",
      scopeClass: "dedup-only",
      sourceDedupKey: "another-source",
      familyKey: "family-key-1",
      isCompleted: false,
      isArchived: false,
    },
  });

  const match = findTodoistTaskEntityMatch([family, exact], workgraph);
  assert.equal(match?.matchType, "source-dedup");
  assert.equal(match?.record.canonicalId, exact.canonicalId);
});

test("findTodoistTaskEntityMatch ignores context-only and completed records", () => {
  const workgraph = parseTodoistWorkgraph({
    workgraph: {
      workspaceScope: "microsoft",
      scopeClass: "managed",
      familyKey: "family-key-2",
    },
  });
  const ignored = createTaskRecord({
    canonicalId: "task:v1:ignored",
    title: "Ignored task",
    metadata: {
      workspaceScope: "microsoft",
      scopeClass: "context-only",
      familyKey: "family-key-2",
      isCompleted: false,
      isArchived: false,
    },
  });
  const completed = createTaskRecord({
    canonicalId: "task:v1:completed",
    title: "Completed task",
    metadata: {
      workspaceScope: "microsoft",
      scopeClass: "managed",
      familyKey: "family-key-2",
      isCompleted: true,
      isArchived: false,
    },
  });

  const match = findTodoistTaskEntityMatch([ignored, completed], workgraph);
  assert.equal(match, undefined);
});

test("findTodoistTaskEntityMatch can fall back to fingerprint dedup for backfilled tasks", () => {
  const fingerprint = buildTodoistTaskFingerprint({
    content: "Follow up with customer",
    projectId: "microsoft-root",
    sectionName: "📋 Backlog",
    dueDate: "2026-03-21",
    priority: 2,
  });
  const workgraph = parseTodoistWorkgraph({
    workgraph: {
      workspaceScope: "microsoft",
      scopeClass: "managed",
      fingerprint,
    },
  });
  const backfilled = createTaskRecord({
    canonicalId: "task:v1:fingerprint",
    title: "Follow up with customer",
    metadata: {
      workspaceScope: "microsoft",
      scopeClass: "dedup-only",
      fingerprint,
      isCompleted: false,
      isArchived: false,
    },
  });

  const match = findTodoistTaskEntityMatch([backfilled], workgraph);
  assert.equal(match?.matchType, "fingerprint-dedup");
  assert.equal(match?.record.canonicalId, backfilled.canonicalId);
});

test("buildTodoistTaskEntityMetadata preserves workgraph provenance and scope fields", () => {
  const metadata = buildTodoistTaskEntityMetadata({
    workgraph: {
      workspaceScope: "microsoft",
      managedBy: "max",
      scopeClass: "managed",
      primarySourceEntityId: "email:v1:123",
      supportingEntityIds: ["note:v1:abc", "document:v1:def"],
      originWorkflowSlug: "inbox-delta",
      originWorkflowRunId: "41",
      sourceDedupKey: "source-key",
      familyKey: "family-key",
      fingerprint: "fingerprint-1",
      taskType: "follow-up-check",
      explanation: "Customer asked for a follow-up.",
    },
    proposalId: 77,
    sourceWorkflow: "inbox-delta",
    workflowRunId: 41,
    rootProjectId: "microsoft-root",
    rootProjectName: "Microsoft",
    task: {
      projectId: "microsoft-root",
      projectName: "Microsoft",
      sectionId: "backlog-section",
      sectionName: "📋 Backlog",
      dueDate: "2026-03-21",
      deadlineDate: "2026-03-22",
      priority: 3,
      isCompleted: false,
      isArchived: false,
    },
  });

  assert.equal(metadata.workspaceScope, "microsoft");
  assert.equal(metadata.managedBy, "max");
  assert.equal(metadata.scopeClass, "managed");
  assert.equal(metadata.primarySourceEntityId, "email:v1:123");
  assert.equal(metadata.supportingSourceEntityIdsJson, JSON.stringify(["note:v1:abc", "document:v1:def"]));
  assert.equal(metadata.originWorkflowSlug, "inbox-delta");
  assert.equal(metadata.originWorkflowRunId, "41");
  assert.equal(metadata.originProposalId, 77);
  assert.equal(metadata.sourceDedupKey, "source-key");
  assert.equal(metadata.familyKey, "family-key");
  assert.equal(metadata.fingerprint, "fingerprint-1");
  assert.equal(metadata.taskType, "follow-up-check");
  assert.equal(metadata.explanation, "Customer asked for a follow-up.");
  assert.equal(metadata.projectId, "microsoft-root");
  assert.equal(metadata.sectionName, "📋 Backlog");
  assert.equal(metadata.priority, 3);
  assert.equal(metadata.isCompleted, false);
  assert.equal(metadata.isArchived, false);
});
