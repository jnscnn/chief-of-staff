import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-obsidian-writer-"));
const testVault = join(testHome, "vault");

let storeDb: typeof import("../store/db.js");
let writer: typeof import("./writer.js");
let obsidianIndex: typeof import("./index.js");

function sha256(content: string): string {
  return createHash("sha256").update(content, "utf-8").digest("hex");
}

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.OBSIDIAN_VAULT_PATH = testVault;

  mkdirSync(join(testVault, "00 Inbox"), { recursive: true });
  mkdirSync(join(testVault, "20 Projects"), { recursive: true });
  mkdirSync(join(testVault, "30 Areas"), { recursive: true });
  mkdirSync(join(testVault, "40 Resources"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Client"), { recursive: true });

  storeDb = await import("../store/db.js");
  obsidianIndex = await import("./index.js");
  writer = await import("./writer.js");
  storeDb.getDb();
  await obsidianIndex.initObsidian();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`DELETE FROM obsidian_write_log`);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ─── safeWriteNote — new file ────────────────────────────────────────────────

describe("safeWriteNote — new files", () => {
  test("creates a new file and returns written status", async () => {
    const notePath = join(testVault, "00 Inbox", "new-note.md");
    const content = "---\ntype: meeting-note\n---\n# Test";

    const result = await writer.safeWriteNote(notePath, content);
    assert.equal(result.status, "written");
    assert.equal((result as { wasNew: boolean }).wasNew, true);
    assert.ok(existsSync(notePath), "file should exist on disk");
    assert.equal(readFileSync(notePath, "utf-8"), content);
  });

  test("logs fingerprint in obsidian_write_log", async () => {
    const notePath = join(testVault, "00 Inbox", "logged-note.md");
    const content = "---\ntype: test\n---\n# Logged";

    await writer.safeWriteNote(notePath, content);

    const db = storeDb.getDb();
    const row = db.prepare(`SELECT fingerprint FROM obsidian_write_log WHERE path = ?`).get(notePath) as { fingerprint: string } | undefined;
    assert.ok(row, "should have write log entry");
    assert.equal(row!.fingerprint, sha256(content));
  });

  test("creates parent directories when they don't exist", async () => {
    const notePath = join(testVault, "00 Inbox", "sub", "deep", "note.md");
    const content = "---\ntype: test\n---\n# Deep";

    const result = await writer.safeWriteNote(notePath, content);
    assert.equal(result.status, "written");
    assert.ok(existsSync(notePath));
  });
});

// ─── safeWriteNote — update existing ─────────────────────────────────────────

describe("safeWriteNote — updating existing files", () => {
  test("overwrites file when fingerprint matches (Max-written, not user-edited)", async () => {
    const notePath = join(testVault, "00 Inbox", "overwrite-test.md");
    const v1 = "---\ntype: meeting-note\n---\n# V1";
    const v2 = "---\ntype: meeting-note\n---\n# V2 updated";

    await writer.safeWriteNote(notePath, v1);
    const result = await writer.safeWriteNote(notePath, v2);

    assert.equal(result.status, "written");
    assert.equal(readFileSync(notePath, "utf-8"), v2);
  });

  test("skips user-edited file (disk fingerprint differs from logged fingerprint)", async () => {
    const notePath = join(testVault, "00 Inbox", "user-edit-test.md");
    const original = "---\ntype: meeting-note\n---\n# Original";

    await writer.safeWriteNote(notePath, original);

    // Simulate user editing the file outside Max
    writeFileSync(notePath, "---\ntype: meeting-note\n---\n# User-edited version");

    const result = await writer.safeWriteNote(notePath, "---\ntype: meeting-note\n---\n# Max update attempt");
    assert.equal(result.status, "skipped_user_edit");
    assert.ok((result as { reason: string }).reason.includes("User has edited"));
  });

  test("force-overwrites user-edited file when forceOverwrite=true", async () => {
    const notePath = join(testVault, "00 Inbox", "force-overwrite-test.md");
    const original = "---\ntype: meeting-note\n---\n# Original";

    await writer.safeWriteNote(notePath, original);
    writeFileSync(notePath, "---\ntype: meeting-note\n---\n# User edit");

    const forced = "---\ntype: meeting-note\n---\n# Forced update";
    const result = await writer.safeWriteNote(notePath, forced, { forceOverwrite: true });
    assert.equal(result.status, "written");
    assert.equal(readFileSync(notePath, "utf-8"), forced);
  });
});

// ─── safeWriteNote — dry run ─────────────────────────────────────────────────

describe("safeWriteNote — dry run", () => {
  test("returns dry_run with diff for new file without writing", async () => {
    const notePath = join(testVault, "00 Inbox", "dryrun-new.md");
    const content = "---\ntype: test\n---\n# Dry run";

    const result = await writer.safeWriteNote(notePath, content, { dryRun: true });
    assert.equal(result.status, "dry_run");
    assert.ok(!existsSync(notePath), "file should not be created in dry run");
  });

  test("returns dry_run with diff for existing file without modifying", async () => {
    const notePath = join(testVault, "00 Inbox", "dryrun-existing.md");
    const original = "---\ntype: test\n---\n# Original";
    writeFileSync(notePath, original);

    const updated = "---\ntype: test\n---\n# Updated";
    const result = await writer.safeWriteNote(notePath, updated, { dryRun: true });
    assert.equal(result.status, "dry_run");
    assert.equal(readFileSync(notePath, "utf-8"), original, "original should be unchanged");
    assert.ok((result as { diff: string }).diff.includes("Original"), "diff should mention old content");
    assert.ok((result as { diff: string }).diff.includes("Updated"), "diff should mention new content");
  });
});

// ─── safeWriteNote — path traversal guard ────────────────────────────────────

describe("safeWriteNote — path traversal guard", () => {
  test("rejects paths outside vault root", async () => {
    const evilPath = join(testHome, "outside-vault", "evil.md");

    const result = await writer.safeWriteNote(evilPath, "---\ntype: test\n---\n# Evil");
    assert.equal(result.status, "failed");
    assert.ok((result as { error: string }).error.includes("Path traversal rejected"));
    assert.ok(!existsSync(evilPath), "file should not be created outside vault");
  });
});

// ─── safeWriteNote — content validation ──────────────────────────────────────

describe("safeWriteNote — content validation", () => {
  test("rejects unrendered template tags in frontmatter", async () => {
    const notePath = join(testVault, "00 Inbox", "template-tag.md");
    const content = '---\ntype: meeting-note\ndate: "{{date}}"\n---\n# Test';

    const result = await writer.safeWriteNote(notePath, content);
    assert.equal(result.status, "failed");
    assert.ok((result as { error: string }).error.includes("unrendered template tags"));
  });

  test("rejects frontmatter missing type field", async () => {
    const notePath = join(testVault, "00 Inbox", "no-type.md");
    const content = '---\ndate: "2026-07-22"\ntags:\n  - test\n---\n# Test';

    const result = await writer.safeWriteNote(notePath, content);
    assert.equal(result.status, "failed");
    assert.ok((result as { error: string }).error.includes("missing required 'type' field"));
  });

  test("accepts notes without frontmatter", async () => {
    const notePath = join(testVault, "00 Inbox", "no-frontmatter.md");
    const content = "# Simple note\n\nNo frontmatter here.";

    const result = await writer.safeWriteNote(notePath, content);
    assert.equal(result.status, "written");
  });
});

// ─── safeWriteNote — metadata tracking ───────────────────────────────────────

describe("safeWriteNote — metadata tracking", () => {
  test("stores noteType and entityId in write log", async () => {
    const notePath = join(testVault, "00 Inbox", "metadata-note.md");
    const content = "---\ntype: meeting-note\n---\n# Test";

    await writer.safeWriteNote(notePath, content, {
      noteType: "meeting-note",
      entityId: "graph-event-123",
    });

    const db = storeDb.getDb();
    const row = db.prepare(`SELECT note_type, entity_id FROM obsidian_write_log WHERE path = ?`).get(notePath) as {
      note_type: string;
      entity_id: string;
    };
    assert.equal(row.note_type, "meeting-note");
    assert.equal(row.entity_id, "graph-event-123");
  });
});
