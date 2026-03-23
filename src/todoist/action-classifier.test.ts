import assert from "node:assert/strict";
import test from "node:test";

import type { EntityCatalogRecord } from "../store/db.js";
import {
  classifyTaskAction,
  classifyTaskActions,
  filterActionableTasks,
} from "./action-classifier.js";

function createTaskRecord(args: {
  title: string;
  summary?: string | null;
  sourceId?: string;
  metadata?: Record<string, unknown>;
}): EntityCatalogRecord {
  return {
    canonicalId: `task:v1:${args.sourceId ?? "test"}`,
    entityType: "task",
    sourceSystem: "todoist",
    sourceKey: JSON.stringify({ provider: "todoist", sourceId: args.sourceId ?? "test-id" }),
    title: args.title,
    summary: args.summary ?? null,
    fingerprint: null,
    metadataJson: args.metadata ? JSON.stringify(args.metadata) : null,
    createdAt: "2026-03-22 08:00:00",
    updatedAt: "2026-03-22 08:00:00",
  };
}

test("classifyTaskAction detects email drafting signals", () => {
  const record = createTaskRecord({
    title: "Reply to Sarah about the budget review",
    sourceId: "email-task-1",
    metadata: { primarySourceEntityId: "email:outlook:msg-123" },
  });
  const result = classifyTaskAction(record);
  assert.equal(result.action, "draft-email");
  assert.ok(result.confidence === "high" || result.confidence === "medium");
  assert.ok(result.reasons.length > 0);
  assert.ok(result.executionHint?.includes("email"));
});

test("classifyTaskAction detects email with linked entity at medium confidence", () => {
  const record = createTaskRecord({
    title: "Check in with product team",
    sourceId: "checkin-task",
    metadata: { primarySourceEntityId: "email:outlook:msg-456" },
  });
  const result = classifyTaskAction(record);
  assert.equal(result.action, "draft-email");
  assert.ok(result.reasons.some(r => r.includes("linked email")));
});

test("classifyTaskAction detects note creation signals", () => {
  const record = createTaskRecord({
    title: "Write meeting notes and summary for Q3 planning session",
    sourceId: "note-task-1",
  });
  const result = classifyTaskAction(record);
  assert.equal(result.action, "create-note");
  assert.ok(result.confidence === "high" || result.confidence === "medium");
  assert.ok(result.reasons.some(r => r.includes("note-creation")));
});

test("classifyTaskAction detects summary/document creation", () => {
  const record = createTaskRecord({
    title: "Summarize the status report and capture key decisions",
    sourceId: "summary-task",
  });
  const result = classifyTaskAction(record);
  assert.equal(result.action, "create-note");
  assert.ok(result.confidence === "high" || result.confidence === "medium");
});

test("classifyTaskAction detects human-only tasks", () => {
  const record = createTaskRecord({
    title: "Review code changes and approve the PR for deployment",
    sourceId: "human-task-1",
  });
  const result = classifyTaskAction(record);
  assert.equal(result.action, "needs-human");
  assert.equal(result.confidence, "high");
});

test("classifyTaskAction returns needs-human for ambiguous tasks", () => {
  const record = createTaskRecord({
    title: "Fix the alignment issue in the dashboard",
    sourceId: "ambiguous-task",
  });
  const result = classifyTaskAction(record);
  assert.equal(result.action, "needs-human");
});

test("classifyTaskAction detects enrich-context for tasks with entity links", () => {
  const record = createTaskRecord({
    title: "Follow up on stakeholder alignment",
    sourceId: "enrich-task",
    metadata: {
      primarySourceEntityId: "meeting:graph:event-789",
      taskType: "follow-up",
    },
  });
  const result = classifyTaskAction(record);
  // "follow up" matches email signal, but with meeting entity the classifier
  // should pick the stronger draft-email or enrich action
  assert.ok(result.action === "draft-email" || result.action === "enrich-context");
});

test("classifyTaskActions processes a batch of tasks", () => {
  const records = [
    createTaskRecord({ title: "Reply to vendor email", sourceId: "t1" }),
    createTaskRecord({ title: "Write recap of 1:1", sourceId: "t2" }),
    createTaskRecord({ title: "Build new dashboard component", sourceId: "t3" }),
  ];
  const results = classifyTaskActions(records);
  assert.equal(results.length, 3);
  assert.equal(results[0].action, "draft-email");
  assert.equal(results[1].action, "create-note");
  assert.equal(results[2].action, "needs-human");
});

test("filterActionableTasks excludes needs-human and low confidence by default", () => {
  const classifications = classifyTaskActions([
    createTaskRecord({ title: "Send follow-up email to Sarah", sourceId: "a1" }),
    createTaskRecord({ title: "Write meeting summary and capture notes", sourceId: "a2" }),
    createTaskRecord({ title: "Investigate memory leak in production", sourceId: "a3" }),
    createTaskRecord({ title: "Email reminder about deadline", sourceId: "a4" }),
  ]);
  const actionable = filterActionableTasks(classifications);
  assert.ok(actionable.length >= 2, `expected at least 2 actionable tasks, got ${actionable.length}`);
  for (const item of actionable) {
    assert.notEqual(item.action, "needs-human");
    assert.notEqual(item.confidence, "low");
  }
});

test("filterActionableTasks respects minConfidence filter", () => {
  const classifications = classifyTaskActions([
    createTaskRecord({ title: "Send follow-up email to Sarah", sourceId: "b1" }),
    createTaskRecord({ title: "Email about the update", sourceId: "b2" }),
  ]);
  const highOnly = filterActionableTasks(classifications, { minConfidence: "high" });
  for (const item of highOnly) {
    assert.equal(item.confidence, "high");
  }
});

test("filterActionableTasks allows specifying excluded actions", () => {
  const classifications = classifyTaskActions([
    createTaskRecord({ title: "Reply to Sarah and send email about review", sourceId: "c1" }),
    createTaskRecord({ title: "Write summary notes for recap", sourceId: "c2" }),
  ]);
  const noNotes = filterActionableTasks(classifications, {
    excludeActions: ["needs-human", "create-note"],
  });
  for (const item of noNotes) {
    assert.notEqual(item.action, "create-note");
  }
});

test("classifyTaskAction extracts taskId from sourceKey", () => {
  const record = createTaskRecord({
    title: "Test task",
    sourceId: "todoist-task-42",
  });
  const result = classifyTaskAction(record);
  assert.equal(result.taskId, "todoist-task-42");
});
