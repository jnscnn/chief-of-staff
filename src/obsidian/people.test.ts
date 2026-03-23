import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-obsidian-people-"));
const testVault = join(testHome, "vault");

let storeDb: typeof import("../store/db.js");
let people: typeof import("./people.js");
let obsidianIndex: typeof import("./index.js");

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.OBSIDIAN_VAULT_PATH = testVault;

  mkdirSync(join(testVault, "00 Inbox"), { recursive: true });
  mkdirSync(join(testVault, "20 Projects"), { recursive: true });
  mkdirSync(join(testVault, "30 Areas"), { recursive: true });
  mkdirSync(join(testVault, "40 Resources"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Client"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Microsoft"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Partners"), { recursive: true });

  storeDb = await import("../store/db.js");
  obsidianIndex = await import("./index.js");
  people = await import("./people.js");
  storeDb.getDb();
  await obsidianIndex.initObsidian();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`DELETE FROM obsidian_person_index`);
  db.exec(`DELETE FROM obsidian_write_log`);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ─── Helper: create a person note file ───────────────────────────────────────

function createPersonFile(name: string, dir: "Client" | "Microsoft" | "Partners", overrides?: Partial<Record<string, string>>): string {
  const defaults: Record<string, string> = {
    type: "person",
    relationship: dir.toLowerCase() === "client" ? "client" : dir.toLowerCase() === "microsoft" ? "microsoft" : "partner",
    entity: "Contoso",
    role: "Account Manager",
    team: "Sales",
    seniority: "senior",
    confidence: "high",
    "full-name-needed": "false",
    created: "2026-01-01",
    "last-contact": "2026-06-01",
  };
  const merged = { ...defaults, ...overrides };
  const frontmatter = Object.entries(merged).map(([k, v]) => `${k}: ${v}`).join("\n");
  const content = `---\n${frontmatter}\n---\n# ${name}\n\nNotes about ${name}.`;
  const filePath = join(testVault, "50 People", dir, `${name}.md`);
  writeFileSync(filePath, content);
  return filePath;
}

// ─── rebuildPersonIndex ──────────────────────────────────────────────────────

describe("rebuildPersonIndex", () => {
  test("indexes person notes from all PERSON_DIRS", async () => {
    createPersonFile("Jane Doe", "Client");
    createPersonFile("Internal Mike", "Microsoft");
    createPersonFile("Partner Pat", "Partners");

    await people.rebuildPersonIndex({ forceRefresh: true });

    const db = storeDb.getDb();
    const rows = db.prepare(`SELECT display_name, relationship FROM obsidian_person_index ORDER BY display_name`).all() as Array<{ display_name: string; relationship: string }>;
    assert.equal(rows.length, 3);
    assert.equal(rows[1].display_name, "jane doe"); // lowercased
    assert.equal(rows[1].relationship, "client");
  });
});

// ─── findPersonNote ──────────────────────────────────────────────────────────

describe("findPersonNote", () => {
  test("returns frontmatter for existing person", async () => {
    const filePath = createPersonFile("Sandra Mueller", "Client", { role: "VP Sales", seniority: "c-level" });

    const db = storeDb.getDb();
    db.prepare(`INSERT INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed) VALUES (?, ?, ?, ?)`)
      .run("sandra mueller", filePath, "client", new Date().toISOString());

    const result = await people.findPersonNote("Sandra Mueller");
    assert.ok(result);
    assert.equal(result!.currentFrontmatter.role, "VP Sales");
    assert.equal(result!.currentFrontmatter.seniority, "c-level");
    assert.equal(result!.currentFrontmatter.relationship, "client");
    assert.equal(result!.vaultPath, filePath);
  });

  test("returns null for person not in index", async () => {
    const result = await people.findPersonNote("Nobody");
    assert.equal(result, null);
  });
});

// ─── updateLastContact ──────────────────────────────────────────────────────

describe("updateLastContact", () => {
  test("updates last-contact date when newer", async () => {
    const filePath = createPersonFile("Update Test", "Client", { "last-contact": '"2026-06-01"' });

    // Need to register the file path in write log so safeWriteNote doesn't see it as "user-edited"
    const result = await people.updateLastContact(filePath, new Date("2026-07-15"));
    assert.equal(result.status, "written");

    const updatedContent = readFileSync(filePath, "utf-8");
    assert.ok(updatedContent.includes('last-contact: "2026-07-15"'), "should update last-contact date");
  });

  test("skips update when existing date is more recent", async () => {
    const filePath = createPersonFile("No Regress", "Client", { "last-contact": '"2026-08-01"' });

    const result = await people.updateLastContact(filePath, new Date("2026-06-01"));
    // Should return "written" with wasNew=false (no regression needed)
    assert.equal(result.status, "written");

    const content = readFileSync(filePath, "utf-8");
    assert.ok(content.includes("2026-08-01"), "should keep the more recent date");
    assert.ok(!content.includes("2026-06-01"), "should not regress to older date");
  });

  test("returns failed when file does not exist", async () => {
    const result = await people.updateLastContact(join(testVault, "50 People", "Client", "Ghost.md"), new Date());
    assert.equal(result.status, "failed");
    assert.ok((result as { error: string }).error.includes("not found"));
  });

  test("returns failed when frontmatter is invalid", async () => {
    const filePath = join(testVault, "50 People", "Client", "BadFrontmatter.md");
    writeFileSync(filePath, "# No frontmatter at all\n\nJust content.");

    const result = await people.updateLastContact(filePath, new Date());
    assert.equal(result.status, "failed");
    assert.ok((result as { error: string }).error.includes("Could not parse"));
  });
});

// ─── enrichPersonNotes ─────────────────────────────────────────────────────────

describe("enrichPersonNotes", () => {
  test("creates an Interactions section and updates last-contact for indexed notes", async () => {
    const filePath = createPersonFile("Interaction Test", "Client", { "last-contact": '"2026-06-01"' });
    storeDb.getDb().prepare(`
      INSERT INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed)
      VALUES (?, ?, ?, ?)
    `).run("interaction test", filePath, "client", new Date().toISOString());

    const result = await people.enrichPersonNotes(
      [{ displayName: "Interaction Test", email: "interaction@contoso.com" }],
      {
        eventId: "meeting-123",
        title: "Weekly Sync",
        occurredAt: new Date("2026-07-15T10:00:00Z"),
        contextSnippet: "Discussed Q3 roadmap and next steps.",
      },
    );

    assert.equal(result.updated, 1);

    const updated = readFileSync(filePath, "utf-8");
    assert.ok(updated.includes('last-contact: "2026-07-15"'));
    assert.ok(updated.includes("## Interactions"));
    assert.ok(updated.includes("Weekly Sync"));
    assert.ok(updated.includes("Discussed Q3 roadmap and next steps."));
    assert.ok(updated.includes("max-interaction:2026-07-15:meeting-123"));
  });

  test("appends to an existing Interactions section without duplicating the same event", async () => {
    const filePath = join(testVault, "50 People", "Client", "Append Test.md");
    writeFileSync(filePath, `---
type: person
relationship: client
entity: Contoso
role: Account Manager
team: Sales
seniority: senior
confidence: high
full-name-needed: false
created: 2026-01-01
last-contact: "2026-06-01"
---
# Append Test

## Interactions
- 2026-06-01T09:00:00Z — Prior Sync — Existing context. <!-- max-interaction:2026-06-01:prior -->

## Notes
Original notes stay here.`);
    storeDb.getDb().prepare(`
      INSERT INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed)
      VALUES (?, ?, ?, ?)
    `).run("append test", filePath, "client", new Date().toISOString());

    const context = {
      eventId: "meeting-456",
      title: "Roadmap Review",
      occurredAt: new Date("2026-07-16T11:30:00Z"),
      contextSnippet: "Aligned on launch milestones.",
    };

    await people.enrichPersonNotes([{ displayName: "Append Test", email: "append@contoso.com" }], context);
    await people.enrichPersonNotes([{ displayName: "Append Test", email: "append@contoso.com" }], context);

    const updated = readFileSync(filePath, "utf-8");
    assert.ok(updated.includes("Existing context."));
    assert.ok(updated.includes("Roadmap Review"));
    assert.ok(updated.includes("Aligned on launch milestones."));
    assert.equal((updated.match(/max-interaction:2026-07-16:meeting-456/g) ?? []).length, 1);
    assert.ok(updated.includes("## Notes\nOriginal notes stay here."));
  });

  test("skips missing notes without auto-creating them", async () => {
    const result = await people.enrichPersonNotes(
      [{ displayName: "Ghost Person", email: "ghost@example.com" }],
      {
        eventId: "meeting-789",
        title: "Missing Note Meeting",
        occurredAt: new Date("2026-07-17T08:00:00Z"),
        contextSnippet: "Nothing should be created.",
      },
    );

    assert.equal(result.updated, 0);
    assert.equal(result.skippedMissing, 1);
    assert.equal(existsSync(join(testVault, "50 People", "Client", "Ghost Person.md")), false);
  });
});

// ─── scanStaleContacts ───────────────────────────────────────────────────────

describe("scanStaleContacts", () => {
  test("finds contacts older than threshold", async () => {
    // Create a contact with last-contact 90 days ago
    const oldDate = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    createPersonFile("Stale Contact", "Client", { "last-contact": `"${oldDate}"` });

    // Create a recent contact
    const recentDate = new Date().toISOString().slice(0, 10);
    createPersonFile("Fresh Contact", "Client", { "last-contact": `"${recentDate}"` });

    const stale = await people.scanStaleContacts(45);
    const staleNames = stale.map((s) => s.name);
    assert.ok(staleNames.includes("Stale Contact"), "should include stale contact");
    assert.ok(!staleNames.includes("Fresh Contact"), "should not include fresh contact");
  });

  test("sorts by most stale first", async () => {
    const date60 = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    const date120 = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
    createPersonFile("Stale60", "Microsoft", { "last-contact": `"${date60}"` });
    createPersonFile("Stale120", "Microsoft", { "last-contact": `"${date120}"` });

    const stale = await people.scanStaleContacts(30);
    const msft = stale.filter((s) => s.name === "Stale60" || s.name === "Stale120");
    assert.ok(msft.length === 2);
    assert.ok(msft[0].daysSince > msft[1].daysSince, "most stale should be first");
    assert.equal(msft[0].name, "Stale120");
  });

  test("returns empty array when no stale contacts", async () => {
    const today = new Date().toISOString().slice(0, 10);
    createPersonFile("Active Person", "Partners", { "last-contact": `"${today}"` });

    const stale = await people.scanStaleContacts(45);
    const partnerStale = stale.filter((s) => s.name === "Active Person");
    assert.equal(partnerStale.length, 0);
  });
});
