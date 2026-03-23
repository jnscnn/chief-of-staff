import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type BackfillModule = typeof import("./backfill.js");
type ConfigModule = typeof import("../config.js");

let storeDb: StoreDbModule;
let backfill: BackfillModule;
let configModule: ConfigModule;
const testHome = mkdtempSync(join(tmpdir(), "max-todoist-backfill-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  backfill = await import("./backfill.js");
  configModule = await import("../config.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM execution_traces;
    DELETE FROM workflow_entity_events;
    DELETE FROM workflow_runs;
    DELETE FROM entity_catalog;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

test("backfill enriches in-scope Microsoft tasks with dedup-friendly metadata", () => {
  const task = createTodoistTask({
    sourceId: "todoist-task-1",
    title: "Follow up with customer",
    metadata: {
      projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
      projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
      sectionName: "📋 Backlog",
      priority: 2,
      dueDate: "2026-03-21",
    },
  });

  const result = backfill.backfillMicrosoftTodoistTaskWorkgraph();
  assert.deepEqual(
    {
      totalScanned: result.totalScanned,
      updated: result.updated,
      skipped: result.skipped,
      errors: result.errors,
      dryRun: result.dryRun,
    },
    {
      totalScanned: 1,
      updated: 1,
      skipped: 0,
      errors: 0,
      dryRun: false,
    },
  );

  const updated = storeDb.getEntityCatalogRecord(task.canonicalId);
  const metadata = JSON.parse(updated?.metadataJson ?? "{}") as Record<string, unknown>;
  assert.equal(metadata.workspaceScope, "microsoft");
  assert.equal(metadata.managedBy, "user");
  assert.equal(metadata.scopeClass, "dedup-only");
  assert.equal(metadata.fingerprint, updated?.fingerprint);
  assert.equal(typeof metadata.fingerprint, "string");
});

test("backfill marks proposal-applied Todoist tasks as Max-managed", () => {
  const task = createTodoistTask({
    sourceId: "todoist-task-2",
    title: "Prepare QBR notes",
    metadata: {
      projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
      projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
      sectionName: "🔥 This Week",
    },
  });
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "task-sync",
    triggerKind: "scheduled",
    scheduledFor: "2026-03-20T12:00:00.000Z",
  });
  storeDb.startWorkflowRun(runId, {
    startedAt: "2026-03-20T12:00:05.000Z",
  });
  storeDb.recordWorkflowEntityEvents([{
    workflowRunId: runId,
    canonicalEntityId: task.canonicalId,
    eventKind: "proposal_applied",
    payload: {
      proposalId: 77,
      entityRole: "target",
    },
  }]);

  const result = backfill.backfillMicrosoftTodoistTaskWorkgraph();
  assert.equal(result.updated, 1);

  const updated = storeDb.getEntityCatalogRecord(task.canonicalId);
  const metadata = JSON.parse(updated?.metadataJson ?? "{}") as Record<string, unknown>;
  assert.equal(metadata.managedBy, "max");
  assert.equal(metadata.scopeClass, "managed");
});

test("backfill skips context-only tasks outside the managed lanes", () => {
  const task = createTodoistTask({
    sourceId: "todoist-task-3",
    title: "Someday maybe",
    metadata: {
      projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
      projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
      sectionName: "Someday",
    },
  });

  const result = backfill.backfillMicrosoftTodoistTaskWorkgraph();
  assert.equal(result.updated, 0);
  assert.equal(result.skipped, 1);

  const unchanged = storeDb.getEntityCatalogRecord(task.canonicalId);
  const metadata = JSON.parse(unchanged?.metadataJson ?? "{}") as Record<string, unknown>;
  assert.equal(metadata.scopeClass, undefined);
});

test("backfill dry-run reports changes without mutating records", () => {
  const task = createTodoistTask({
    sourceId: "todoist-task-4",
    title: "Review customer follow-up",
    metadata: {
      projectId: configModule.chiefOfStaffProfile.todoistUmbrellaProjectId,
      projectName: configModule.chiefOfStaffProfile.todoistUmbrellaProject,
      sectionName: "⏸️ Waiting",
    },
  });

  const result = backfill.backfillMicrosoftTodoistTaskWorkgraph({ dryRun: true });
  assert.equal(result.updated, 1);
  assert.equal(result.dryRun, true);

  const unchanged = storeDb.getEntityCatalogRecord(task.canonicalId);
  const metadata = JSON.parse(unchanged?.metadataJson ?? "{}") as Record<string, unknown>;
  assert.equal(metadata.scopeClass, undefined);
});

function createTodoistTask(args: {
  sourceId: string;
  title: string;
  metadata: Record<string, unknown>;
}) {
  return storeDb.upsertEntityCatalogRecord({
    canonicalId: `task:v1:${args.sourceId}`,
    entityType: "task",
    sourceSystem: "todoist",
    sourceKey: JSON.stringify({ provider: "todoist", sourceId: args.sourceId }),
    title: args.title,
    metadataJson: JSON.stringify(args.metadata),
  });
}
