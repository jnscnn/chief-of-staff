import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type PolicyModule = typeof import("./policy.js");

let storeDb: StoreDbModule;
let policy: PolicyModule;
const testHome = mkdtempSync(join(tmpdir(), "max-permission-policy-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  policy = await import("./policy.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM permission_events;
    DELETE FROM permission_rules;
    DELETE FROM max_state;
    DELETE FROM entity_catalog;
  `);
  policy.setPermissionRule("mcp", "allow");
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

test("managed Todoist hygiene requests stay autonomous", async () => {
  createTodoistTaskRecord("task-managed", {
    scopeClass: "managed",
    managedBy: "max",
  });

  const result = await runTodoistRequest("todoist-reschedule-tasks", {
    tasks: [{ id: "task-managed", date: "2026-03-21" }],
  });

  assert.equal(result.kind, "approved");
});

test("dedup-only Todoist hygiene requests become proposal-first", async () => {
  createTodoistTaskRecord("task-dedup", {
    scopeClass: "dedup-only",
    managedBy: "user",
  });

  const result = await runTodoistRequest("todoist-update-tasks", {
    tasks: [{ id: "task-dedup", dueString: "tomorrow" }],
  });

  assert.equal(result.kind, "denied-by-rules");
  assert.match(extractReason(result), /dedup-only/i);
  assert.match(extractReason(result), /proposal-first/i);
});

test("context-only Todoist hygiene requests stay read-only", async () => {
  createTodoistTaskRecord("task-context", {
    scopeClass: "context-only",
    managedBy: "user",
  });

  const result = await runTodoistRequest("todoist-update-tasks", {
    tasks: [{ id: "task-context", dueString: "next week" }],
  });

  assert.equal(result.kind, "denied-by-rules");
  assert.match(extractReason(result), /context-only/i);
  assert.match(extractReason(result), /read-only/i);
});

test("unclassified Todoist hygiene requests fail closed until backfilled", async () => {
  const result = await runTodoistRequest("todoist-reschedule-tasks", {
    tasks: [{ id: "task-unknown", date: "2026-03-22" }],
  });

  assert.equal(result.kind, "denied-by-rules");
  assert.match(extractReason(result), /not classified yet/i);
  assert.match(extractReason(result), /backfill_todoist_tasks_workgraph/i);
});

test("mixed Todoist hygiene batches fail closed when any task is not managed", async () => {
  createTodoistTaskRecord("task-managed-2", {
    scopeClass: "managed",
    managedBy: "max",
  });
  createTodoistTaskRecord("task-dedup-2", {
    scopeClass: "dedup-only",
    managedBy: "user",
  });

  const result = await runTodoistRequest("todoist-reschedule-tasks", {
    tasks: [
      { id: "task-managed-2", date: "2026-03-23" },
      { id: "task-dedup-2", date: "2026-03-24" },
    ],
  });

  assert.equal(result.kind, "denied-by-rules");
  assert.match(extractReason(result), /task-dedup-2/i);
});

test("followup-agent email review runner shell requests stay allowed", async () => {
  const result = await runShellRequest(
    "node ./tools/email-review-runner/folder-exhaustive-runner.mjs --output output/email-review/run.json",
  );

  assert.equal(result.kind, "approved");
  assert.match(extractReason(result), /followup-agent email review runner/i);
});

test("followup-agent runner shell allowance does not allow chained commands", async () => {
  const result = await runShellRequest(
    "node ./tools/email-review-runner/folder-exhaustive-runner.mjs && Remove-Item C:\\temp\\x",
  );

  assert.equal(result.kind, "denied-by-rules");
});

async function runTodoistRequest(toolName: string, args: unknown) {
  const handler = policy.createPermissionHandler();
  type HandlerArgs = Parameters<typeof handler>;
  const request = {
    kind: "mcp",
    serverName: "todoist",
    toolName,
    toolTitle: toolName,
    args,
    readOnly: false,
  } as HandlerArgs[0];
  const invocation = {
    sessionId: "test-session",
  } as HandlerArgs[1];

  return await handler(request, invocation);
}

async function runShellRequest(commandLine: string) {
  const handler = policy.createPermissionHandler();
  type HandlerArgs = Parameters<typeof handler>;
  const request = {
    kind: "shell",
    commandLine,
  } as HandlerArgs[0];
  const invocation = {
    sessionId: "test-session",
  } as HandlerArgs[1];

  return await handler(request, invocation);
}

function extractReason(result: Awaited<ReturnType<ReturnType<typeof policy.createPermissionHandler>>>): string {
  const firstRule = Array.isArray(result.rules) ? result.rules[0] as { reason?: string } | undefined : undefined;
  return firstRule?.reason ?? "";
}

function createTodoistTaskRecord(taskId: string, metadata: Record<string, unknown>): void {
  storeDb.upsertEntityCatalogRecord({
    canonicalId: `task:v1:${taskId}`,
    entityType: "task",
    sourceSystem: "todoist",
    sourceKey: JSON.stringify({ provider: "todoist", sourceId: taskId }),
    title: `Task ${taskId}`,
    metadataJson: JSON.stringify({
      workspaceScope: "microsoft",
      ...metadata,
    }),
  });
}
