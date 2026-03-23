import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type StoreEntitiesModule = typeof import("../store/entities.js");
type TaskSurfaceModule = typeof import("./task-surface.js");

let storeDb: StoreDbModule;
let storeEntities: StoreEntitiesModule;
let taskSurface: TaskSurfaceModule;
const testHome = mkdtempSync(join(tmpdir(), "max-task-surface-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  storeEntities = await import("../store/entities.js");
  taskSurface = await import("./task-surface.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM entity_relationships;
    DELETE FROM automation_proposal_entities;
    DELETE FROM entity_catalog;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

test("task detail screen shows related entity references", () => {
  const task = storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "todoist-task-1",
    title: "Follow up with Alex",
    summary: "Send the architecture update.",
    metadata: {
      priority: 4,
      dueDate: "2026-03-24",
      projectName: "Max",
    },
  });
  const email = storeEntities.upsertCanonicalEntity({
    type: "email",
    provider: "outlook",
    sourceId: "mail-1",
    title: "Re: Azure question",
  });
  const meeting = storeEntities.upsertCanonicalEntity({
    type: "meeting",
    provider: "outlook-calendar",
    sourceId: "meeting-1",
    title: "1:1 with Alex",
    startAt: "2026-03-23T10:00:00.000Z",
  });
  const note = storeEntities.upsertCanonicalEntity({
    type: "note",
    provider: "obsidian",
    path: "Meeting notes 03-23.md",
    title: "Meeting notes 03/23",
  });

  storeEntities.recordTaskTargetEntityRelationships(
    task.canonicalId,
    [
      { canonicalId: email.canonicalId, entityRole: "source" },
      { canonicalId: meeting.canonicalId, entityRole: "related" },
      { canonicalId: note.canonicalId, entityRole: "related" },
    ],
    { createdBy: "manual" },
  );

  const screen = taskSurface.buildTaskDetailScreen(task.sourceKey, { filter: "today", page: 0 });
  assert.match(screen.fallback, /📎 Related/);
  assert.match(screen.fallback, /📧 Re: Azure question/);
  assert.match(screen.fallback, /📅 1:1 with Alex/);
  assert.match(screen.fallback, /📝 Meeting notes 03\/23/);
});
