import assert from "node:assert/strict";
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-obsidian-vault-health-"));
const testVault = join(testHome, "vault");

let storeDb: typeof import("../store/db.js");
let obsidianIndex: typeof import("./index.js");
let vaultHealth: typeof import("./vault-health.js");

function writeProjectRegistry(): void {
  writeFileSync(
    join(testVault, "20 Projects", "_Project Registry.md"),
    [
      "## Active registry",
      "",
      "| ID | Project |",
      "| --- | --- |",
      "| P001 | Active Project |",
      "| P002 | Quiet Project |",
      "",
    ].join("\n"),
    "utf-8",
  );
}

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.OBSIDIAN_VAULT_PATH = testVault;

  mkdirSync(join(testVault, "00 Inbox"), { recursive: true });
  mkdirSync(join(testVault, "20 Projects", "Active Project"), { recursive: true });
  mkdirSync(join(testVault, "20 Projects", "Quiet Project"), { recursive: true });
  mkdirSync(join(testVault, "30 Areas"), { recursive: true });
  mkdirSync(join(testVault, "40 Resources"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Client"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Microsoft"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Partners"), { recursive: true });

  writeProjectRegistry();

  storeDb = await import("../store/db.js");
  obsidianIndex = await import("./index.js");
  vaultHealth = await import("./vault-health.js");
  storeDb.getDb();
  await obsidianIndex.initObsidian();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`DELETE FROM obsidian_project_cache`);
  writeProjectRegistry();

  writeFileSync(
    join(testVault, "20 Projects", "Active Project", "_index.md"),
    "---\ntype: project\n---\n- [ ] Prepare QBR pack\n",
    "utf-8",
  );
  writeFileSync(
    join(testVault, "20 Projects", "Quiet Project", "_index.md"),
    "---\ntype: project\n---\nNo linked tasks yet.\n",
    "utf-8",
  );
  writeFileSync(
    join(testVault, "50 People", "Client", "Jane Doe.md"),
    "---\ntype: person\nlast-contact: \"2026-01-01\"\n---\n## Interactions\n",
    "utf-8",
  );
  writeFileSync(
    join(testVault, "40 Resources", "Old Note.md"),
    "---\ntype: reference\n---\nA stale note.\n",
    "utf-8",
  );

  const staleDate = new Date(Date.now() - 35 * 86400000);
  utimesSync(join(testVault, "40 Resources", "Old Note.md"), staleDate, staleDate);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

describe("scanVaultHealth", () => {
  test("flags stale notes, people without recent interactions, and projects without linked tasks", async () => {
    const report = await vaultHealth.scanVaultHealth();

    assert.ok(report.staleNotes.some((note) => note.path.endsWith("40 Resources\\Old Note.md")), "should flag stale notes");
    assert.ok(
      report.peopleWithoutRecentInteractions.some((person) => person.name === "Jane Doe" && person.daysSinceInteraction !== null),
      "should flag people notes with no recent interactions",
    );
    assert.ok(
      report.projectsWithoutLinkedTasks.some((project) => project.project === "Quiet Project"),
      "should flag active projects without linked tasks",
    );
    assert.equal(
      report.projectsWithoutLinkedTasks.some((project) => project.project === "Active Project"),
      false,
      "should skip projects that already have tasks",
    );
  });

  test("runVaultHealthCheck delegates to the new scan", async () => {
    const report = await vaultHealth.runVaultHealthCheck();
    assert.ok(Array.isArray(report.peopleWithoutRecentInteractions));
    assert.ok(Array.isArray(report.projectsWithoutLinkedTasks));
  });
});
