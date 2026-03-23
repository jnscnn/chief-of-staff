import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyMicrosoftTodoistScope } from "./scope.js";

test("classifier returns managed for Max-owned Microsoft root tasks in allowed lanes", () => {
  const scope = classifyMicrosoftTodoistScope({
    workspaceScope: "microsoft",
    projectId: "6g4X2V2rJgHHXWQv",
    sectionName: "📋 Backlog",
    managedBy: "max",
    rootProjectId: "6g4X2V2rJgHHXWQv",
    rootProjectName: "Microsoft",
    allowedSectionNames: ["🔥 This Week", "📋 Backlog", "⏸️ Waiting"],
  });

  assert.equal(scope.scopeClass, "managed");
  assert.equal(scope.inScopeProjectBoundary, true);
  assert.equal(scope.inAllowedLane, true);
});

test("classifier returns dedup-only for user-managed Microsoft tasks in allowed lanes", () => {
  const scope = classifyMicrosoftTodoistScope({
    workspaceScope: "microsoft",
    projectName: "Microsoft",
    sectionName: "⏸️ Waiting",
    managedBy: "user",
    rootProjectId: "6g4X2V2rJgHHXWQv",
    rootProjectName: "Microsoft",
    allowedSectionNames: ["🔥 This Week", "📋 Backlog", "⏸️ Waiting"],
  });

  assert.equal(scope.scopeClass, "dedup-only");
  assert.equal(scope.inScopeProjectBoundary, true);
  assert.equal(scope.inAllowedLane, true);
});

test("classifier returns context-only outside the Microsoft lanes", () => {
  const scope = classifyMicrosoftTodoistScope({
    workspaceScope: "microsoft",
    projectId: "6g4X2V2rJgHHXWQv",
    sectionName: "Inbox",
    managedBy: "max",
    rootProjectId: "6g4X2V2rJgHHXWQv",
    rootProjectName: "Microsoft",
    allowedSectionNames: ["🔥 This Week", "📋 Backlog", "⏸️ Waiting"],
  });

  assert.equal(scope.scopeClass, "context-only");
  assert.equal(scope.inScopeProjectBoundary, true);
  assert.equal(scope.inAllowedLane, false);
});
