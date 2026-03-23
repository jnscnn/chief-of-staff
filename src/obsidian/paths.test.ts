import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-obsidian-paths-"));
const testVault = join(testHome, "vault");

let storeDb: typeof import("../store/db.js");
let paths: typeof import("./paths.js");
let obsidianIndex: typeof import("./index.js");

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.OBSIDIAN_VAULT_PATH = testVault;

  // Create PARA vault structure
  mkdirSync(join(testVault, "00 Inbox"), { recursive: true });
  mkdirSync(join(testVault, "20 Projects"), { recursive: true });
  mkdirSync(join(testVault, "30 Areas", "Commerzbank", "Meetings"), { recursive: true });
  mkdirSync(join(testVault, "30 Areas", "Personal Development", "Meetings"), { recursive: true });
  mkdirSync(join(testVault, "40 Resources"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Client"), { recursive: true });

  storeDb = await import("../store/db.js");
  obsidianIndex = await import("./index.js");
  paths = await import("./paths.js");
  storeDb.getDb();
  await obsidianIndex.initObsidian();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`DELETE FROM obsidian_project_cache`);
  db.exec(`DELETE FROM obsidian_person_index`);
  db.exec(`DELETE FROM obsidian_write_log`);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ─── getVaultRoot ────────────────────────────────────────────────────────────

describe("getVaultRoot", () => {
  test("returns vault path from env var", () => {
    assert.equal(paths.getVaultRoot(), testVault);
  });

  test("throws when env var is not set", () => {
    const saved = process.env.OBSIDIAN_VAULT_PATH;
    try {
      delete process.env.OBSIDIAN_VAULT_PATH;
      assert.throws(() => paths.getVaultRoot(), /OBSIDIAN_VAULT_PATH is not set/);
    } finally {
      process.env.OBSIDIAN_VAULT_PATH = saved;
    }
  });
});

// ─── formatMeetingNoteFilename ───────────────────────────────────────────────

describe("formatMeetingNoteFilename", () => {
  test("formats date as DD.MM. and appends title with .md", () => {
    const result = paths.formatMeetingNoteFilename(new Date(2026, 6, 22), "Weekly Sync");
    assert.equal(result, "22.07. Weekly Sync.md");
  });

  test("zero-pads single-digit day and month", () => {
    const result = paths.formatMeetingNoteFilename(new Date(2026, 0, 5), "Kickoff");
    assert.equal(result, "05.01. Kickoff.md");
  });

  test("sanitizes characters forbidden in filenames", () => {
    const result = paths.formatMeetingNoteFilename(new Date(2026, 6, 22), 'Q3 "Plan" <Review>');
    assert.ok(!result.includes('"'), "should remove double quotes");
    assert.ok(!result.includes("<"), "should remove angle brackets");
    assert.ok(!result.includes(">"), "should remove angle brackets");
    assert.ok(result.endsWith(".md"), "should end with .md");
  });

  test("replaces path separators in title", () => {
    const result = paths.formatMeetingNoteFilename(new Date(2026, 6, 22), "A/B\\C");
    assert.ok(!result.includes("/"), "should not contain forward slash");
    assert.ok(!result.includes("\\"), "should not contain backslash");
  });
});

// ─── resolveWeeklyReviewPath ─────────────────────────────────────────────────

describe("resolveWeeklyReviewPath", () => {
  test("builds path in 40 Resources with week label", () => {
    const result = paths.resolveWeeklyReviewPath("2026-W30");
    assert.equal(result.vaultRelativePath, join("40 Resources", "2026-W30 Weekly Review.md"));
    assert.equal(result.absolutePath, join(testVault, "40 Resources", "2026-W30 Weekly Review.md"));
  });

  test("reports exists=false for non-existent file", () => {
    const result = paths.resolveWeeklyReviewPath("2099-W01");
    assert.equal(result.exists, false);
  });

  test("reports exists=true when file exists on disk", () => {
    writeFileSync(join(testVault, "40 Resources", "2026-W30 Weekly Review.md"), "test");
    const result = paths.resolveWeeklyReviewPath("2026-W30");
    assert.equal(result.exists, true);
  });
});

// ─── resolveMeetingNoteFolder ────────────────────────────────────────────────

describe("resolveMeetingNoteFolder", () => {
  test("routes to inbox when no project or area specified", async () => {
    const result = await paths.resolveMeetingNoteFolder(null, null);
    assert.equal(result.source, "inbox");
    assert.equal(result.label, "00 Inbox");
    assert.equal(result.folderPath, join(testVault, "00 Inbox"));
  });

  test("routes to area Meetings folder for known area", async () => {
    const result = await paths.resolveMeetingNoteFolder(null, "Commerzbank");
    assert.equal(result.source, "area");
    assert.equal(result.label, "Commerzbank");
    assert.equal(result.folderPath, join(testVault, "30 Areas", "Commerzbank", "Meetings"));
  });

  test("area matching is case-insensitive", async () => {
    const result = await paths.resolveMeetingNoteFolder(null, "commerzbank");
    assert.equal(result.source, "area");
    assert.equal(result.label, "Commerzbank");
  });

  test("routes to inbox for unknown area name", async () => {
    const result = await paths.resolveMeetingNoteFolder(null, "NonExistentArea");
    assert.equal(result.source, "inbox");
  });

  test("routes to project folder when project exists in cache", async () => {
    const projectFolder = join(testVault, "20 Projects", "CoBank Migration");
    mkdirSync(projectFolder, { recursive: true });

    const db = storeDb.getDb();
    db.prepare(`
      INSERT INTO obsidian_project_cache (project_id, display_name, canonical_name, folder_path, status, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run("P001", "CoBank Migration", "CoBank Migration", projectFolder, "active", new Date(Date.now() + 3600000).toISOString());

    const result = await paths.resolveMeetingNoteFolder("P001", null);
    assert.equal(result.source, "project");
    assert.equal(result.label, "CoBank Migration");
    assert.equal(result.folderPath, projectFolder);
  });

  test("falls back to inbox when project is not active", async () => {
    const db = storeDb.getDb();
    db.prepare(`
      INSERT INTO obsidian_project_cache (project_id, display_name, canonical_name, folder_path, status, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run("P002", "Old Project", "Old Project", join(testVault, "20 Projects", "Old Project"), "downgraded", new Date(Date.now() + 3600000).toISOString());

    const result = await paths.resolveMeetingNoteFolder("P002", null);
    assert.equal(result.source, "inbox");
  });

  test("routes to inbox when vault path env is missing", async () => {
    const saved = process.env.OBSIDIAN_VAULT_PATH;
    try {
      delete process.env.OBSIDIAN_VAULT_PATH;
      const result = await paths.resolveMeetingNoteFolder(null, "Commerzbank");
      assert.equal(result.source, "inbox");
      assert.equal(result.folderPath, "");
    } finally {
      process.env.OBSIDIAN_VAULT_PATH = saved;
    }
  });
});

// ─── loadProjectRegistry (via file) ──────────────────────────────────────────

describe("loadProjectRegistry", () => {
  test("parses active and downgraded projects from registry markdown", async () => {
    const registryContent = `# Project Registry

## Active registry

| ID   | Project |
|------|---------|
| P001 | [[CoBank Migration]] |
| P002 | [[Partner Portal]] |

## Downgraded

| ID   | Project |
|------|---------|
| P003 | [[Legacy Dashboard]] |

## Archived

| ID   | Project |
|------|---------|
| P004 | [[Old Initiative]] |
`;
    writeFileSync(join(testVault, "20 Projects", "_Project Registry.md"), registryContent);

    const entries = await paths.loadProjectRegistry({ forceRefresh: true });
    assert.equal(entries.length, 3, "should parse active + downgraded entries");

    const active = entries.filter((e) => e.status === "active");
    assert.equal(active.length, 2, "should have 2 active entries");
    assert.equal(active[0].id, "P001");
    assert.equal(active[0].displayName, "CoBank Migration");
    assert.equal(active[0].canonicalName, "CoBank Migration");

    const downgraded = entries.filter((e) => e.status === "downgraded");
    assert.equal(downgraded.length, 1, "should have 1 downgraded entry");
    assert.equal(downgraded[0].id, "P003");
  });

  test("returns cached entries when cache is fresh", async () => {
    const db = storeDb.getDb();
    db.prepare(`
      INSERT INTO obsidian_project_cache (project_id, display_name, canonical_name, folder_path, status, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run("P099", "Cached Project", "Cached Project", "/fake/path", "active", new Date(Date.now() + 3600000).toISOString());

    const entries = await paths.loadProjectRegistry();
    const cached = entries.find((e) => e.id === "P099");
    assert.ok(cached, "should return cached entry");
    assert.equal(cached!.displayName, "Cached Project");
  });
});

// ─── resolvePersonNotePath ───────────────────────────────────────────────────

describe("resolvePersonNotePath", () => {
  test("returns null when person is not in the index", async () => {
    const result = await paths.resolvePersonNotePath("Unknown Person");
    assert.equal(result, null);
  });

  test("finds exact match by display name", async () => {
    const personPath = join(testVault, "50 People", "Client", "Jane Doe.md");
    writeFileSync(personPath, "---\ntype: person\n---\n# Jane Doe");

    const db = storeDb.getDb();
    db.prepare(`INSERT INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed) VALUES (?, ?, ?, ?)`)
      .run("jane doe", personPath, "client", new Date().toISOString());

    const result = await paths.resolvePersonNotePath("Jane Doe");
    assert.ok(result);
    assert.equal(result!.absolutePath, personPath);
    assert.equal(result!.exists, true);
  });

  test("finds partial match by first name when single result", async () => {
    const personPath = join(testVault, "50 People", "Client", "Sandra Mueller.md");
    writeFileSync(personPath, "---\ntype: person\n---\n# Sandra Mueller");

    const db = storeDb.getDb();
    db.prepare(`INSERT INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed) VALUES (?, ?, ?, ?)`)
      .run("sandra mueller", personPath, "client", new Date().toISOString());

    const result = await paths.resolvePersonNotePath("Sandra Unknown");
    assert.ok(result, "should match by first name");
    assert.equal(result!.absolutePath, personPath);
  });

  test("returns null for partial match when multiple results exist", async () => {
    const db = storeDb.getDb();
    const path1 = join(testVault, "50 People", "Client", "Alex Smith.md");
    const path2 = join(testVault, "50 People", "Client", "Alex Jones.md");
    writeFileSync(path1, "test");
    writeFileSync(path2, "test");
    db.prepare(`INSERT INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed) VALUES (?, ?, ?, ?)`)
      .run("alex smith", path1, "client", new Date().toISOString());
    db.prepare(`INSERT INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed) VALUES (?, ?, ?, ?)`)
      .run("alex jones", path2, "client", new Date().toISOString());

    const result = await paths.resolvePersonNotePath("Alex Unknown");
    assert.equal(result, null, "should return null when multiple partial matches exist");
  });
});
