import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-obsidian-meeting-"));
const testVault = join(testHome, "vault");

let storeDb: typeof import("../store/db.js");
let meetingNotes: typeof import("./meeting-notes.js");
let obsidianIndex: typeof import("./index.js");

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.OBSIDIAN_VAULT_PATH = testVault;

  mkdirSync(join(testVault, "00 Inbox"), { recursive: true });
  mkdirSync(join(testVault, "20 Projects", "CoBank Migration"), { recursive: true });
  mkdirSync(join(testVault, "30 Areas", "Commerzbank", "Meetings"), { recursive: true });
  mkdirSync(join(testVault, "40 Resources"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Client"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Microsoft"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Partners"), { recursive: true });

  storeDb = await import("../store/db.js");
  obsidianIndex = await import("./index.js");
  meetingNotes = await import("./meeting-notes.js");
  storeDb.getDb();
  await obsidianIndex.initObsidian();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`DELETE FROM obsidian_write_log`);
  db.exec(`DELETE FROM obsidian_project_cache`);
  db.exec(`DELETE FROM obsidian_person_index`);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeMeetingInput(overrides?: Partial<import("./meeting-notes.js").MeetingNoteInput>): import("./meeting-notes.js").MeetingNoteInput {
  return {
    event: {
      id: `event-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      title: "Weekly Sync",
      startAt: new Date(2026, 6, 22, 10, 0),
      endAt: new Date(2026, 6, 22, 10, 30),
      attendees: [
        { displayName: "Jane Doe", email: "jane@contoso.com" },
      ],
      organizer: { displayName: "Jonas Coenen", email: "jcoenen@microsoft.com" },
      bodyPreview: "Discuss Q3 roadmap",
    },
    projectId: null,
    areaName: "Commerzbank",
    actionItems: ["Send follow-up", "Update tracker"],
    ...overrides,
  };
}

function seedProjectCache(projectId: string, displayName: string, folderPath: string): void {
  storeDb.getDb().prepare(`
    INSERT INTO obsidian_project_cache (project_id, display_name, canonical_name, folder_path, status, expires_at)
    VALUES (?, ?, ?, ?, 'active', ?)
  `).run(projectId, displayName, displayName, folderPath, new Date(Date.now() + 3600000).toISOString());
}

// ─── createOrUpdateMeetingNote ───────────────────────────────────────────────

describe("createOrUpdateMeetingNote", () => {
  test("creates meeting note in area Meetings folder", async () => {
    const input = makeMeetingInput();
    const result = await meetingNotes.createOrUpdateMeetingNote(input);

    assert.equal(result.status, "written");
    assert.ok(result.path.includes("Commerzbank"), "should route to Commerzbank area");
    assert.ok(result.path.includes("Meetings"), "should be in Meetings subfolder");
    assert.ok(existsSync(result.path), "file should exist on disk");

    const content = readFileSync(result.path, "utf-8");
    assert.ok(content.includes("type: meeting-note"), "should have meeting-note type");
    assert.ok(content.includes("area: \"[[Commerzbank]]\""), "should link area");
    assert.ok(content.includes("Discuss Q3 roadmap"), "should include body preview");
    assert.ok(content.includes("- [ ] Send follow-up"), "should include action items");
  });

  test("creates meeting note in project folder", async () => {
    const projectFolder = join(testVault, "20 Projects", "CoBank Migration");
    seedProjectCache("P001", "CoBank Migration", projectFolder);

    const input = makeMeetingInput({ projectId: "P001", areaName: null });
    const result = await meetingNotes.createOrUpdateMeetingNote(input);

    assert.equal(result.status, "written");
    assert.ok(result.path.includes("CoBank Migration"), "should route to project folder");
  });

  test("routes to inbox when no project or area match", async () => {
    const input = makeMeetingInput({ projectId: null, areaName: null });
    const result = await meetingNotes.createOrUpdateMeetingNote(input);

    assert.equal(result.status, "written");
    assert.ok(result.path.includes("00 Inbox"), "should route to inbox");
  });

  test("deduplicates by Graph event ID — updates same file on second write", async () => {
    const eventId = "dedup-event-001";
    const input1 = makeMeetingInput({ event: { ...makeMeetingInput().event, id: eventId, bodyPreview: "V1 preview" } });
    const result1 = await meetingNotes.createOrUpdateMeetingNote(input1);
    assert.equal(result1.status, "written");

    const input2 = makeMeetingInput({ event: { ...makeMeetingInput().event, id: eventId, bodyPreview: "V2 updated preview" } });
    const result2 = await meetingNotes.createOrUpdateMeetingNote(input2);
    assert.equal(result2.status, "written");
    assert.equal(result2.path, result1.path, "should update the same file");

    const content = readFileSync(result2.path, "utf-8");
    assert.ok(content.includes("V2 updated preview"), "should contain updated content");
  });

  test("adds participant wikilinks only for indexed people", async () => {
    // Index only Jane Doe
    const janeFile = join(testVault, "50 People", "Client", "Jane Doe.md");
    writeFileSync(janeFile, "---\ntype: person\nrelationship: client\n---\n# Jane Doe");
    storeDb.getDb().prepare(`INSERT INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed) VALUES (?, ?, ?, ?)`)
      .run("jane doe", janeFile, "client", new Date().toISOString());

    const input = makeMeetingInput({
      event: {
        ...makeMeetingInput().event,
        id: `wikilink-test-${Date.now()}`,
        attendees: [
          { displayName: "Jane Doe", email: "jane@contoso.com" },
          { displayName: "Unknown Person", email: "unknown@example.com" },
        ],
      },
    });

    const result = await meetingNotes.createOrUpdateMeetingNote(input);
    assert.equal(result.status, "written");

    const content = readFileSync(result.path, "utf-8");
    assert.ok(content.includes("[[Jane Doe]]"), "should link known person");
    assert.ok(!content.includes("[[Unknown Person]]"), "should not link unknown person");
  });

  test("enriches indexed people notes after meeting note write", async () => {
    const janeFile = join(testVault, "50 People", "Client", "Jane Doe.md");
    writeFileSync(janeFile, `---
type: person
relationship: client
entity: Contoso
role: Sponsor
team: Sales
seniority: senior
confidence: high
full-name-needed: false
created: 2026-01-01
last-contact: "2026-06-01"
---
# Jane Doe

Working notes.`);
    storeDb.getDb().prepare(`
      INSERT INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed)
      VALUES (?, ?, ?, ?)
    `).run("jane doe", janeFile, "client", new Date().toISOString());

    const eventId = "people-enrichment-1";
    const input = makeMeetingInput({
      event: {
        ...makeMeetingInput().event,
        id: eventId,
        title: "Weekly Sync",
        bodyPreview: "Discuss roadmap and blockers.",
      },
    });

    await meetingNotes.createOrUpdateMeetingNote(input);
    await meetingNotes.createOrUpdateMeetingNote(input);

    const updated = readFileSync(janeFile, "utf-8");
    assert.ok(updated.includes("## Interactions"));
    assert.ok(updated.includes("Weekly Sync"));
    assert.ok(updated.includes("Discuss roadmap and blockers."));
    assert.equal((updated.match(/max-interaction:2026-07-22:people-enrichment-1/g) ?? []).length, 1);
  });

  test("returns failed when vault is not configured", async () => {
    const saved = process.env.OBSIDIAN_VAULT_PATH;
    try {
      delete process.env.OBSIDIAN_VAULT_PATH;
      const input = makeMeetingInput();
      const result = await meetingNotes.createOrUpdateMeetingNote(input);
      assert.equal(result.status, "failed");
    } finally {
      process.env.OBSIDIAN_VAULT_PATH = saved;
    }
  });
});

// ─── syncMeetingNotesForWindow ───────────────────────────────────────────────

describe("syncMeetingNotesForWindow", () => {
  test("processes multiple events and reports counts", async () => {
    const events = [
      makeMeetingInput({ event: { ...makeMeetingInput().event, id: "sync-1", title: "Meeting A" } }),
      makeMeetingInput({ event: { ...makeMeetingInput().event, id: "sync-2", title: "Meeting B" } }),
    ];

    const result = await meetingNotes.syncMeetingNotesForWindow(events);
    assert.equal(result.written, 2);
    assert.equal(result.skipped, 0);
    assert.equal(result.failed, 0);
  });

  test("reports skipped user edits", async () => {
    const eventId = "sync-skip-1";
    const input = makeMeetingInput({ event: { ...makeMeetingInput().event, id: eventId, title: "Edited Meeting" } });

    // First write
    await meetingNotes.createOrUpdateMeetingNote(input);

    // Simulate user edit on the written file
    const db = storeDb.getDb();
    const row = db.prepare(`SELECT path FROM obsidian_write_log WHERE entity_id = ?`).get(eventId) as { path: string };
    writeFileSync(row.path, "---\ntype: meeting-note\n---\n# User modified this");

    // Sync again
    const result = await meetingNotes.syncMeetingNotesForWindow([input]);
    assert.equal(result.skipped, 1);
    assert.ok(result.skippedUserEdits.includes("Edited Meeting"));
  });
});
