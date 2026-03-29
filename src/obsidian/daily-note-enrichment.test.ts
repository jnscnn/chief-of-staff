import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(process.cwd(), ".tmp-max-obsidian-enrichment-"));
const testVault = join(testHome, "vault");
const originalUserProfile = process.env.USERPROFILE;
const originalHome = process.env.HOME;
const originalVaultPath = process.env.OBSIDIAN_VAULT_PATH;

let storeDb: typeof import("../store/db.js");
let obsidianIndex: typeof import("./index.js");
let calendar: typeof import("../graph/calendar.js");
let stakeholderMemory: typeof import("../store/stakeholder-memory.js");
let workContext: typeof import("../store/work-context.js");

function getBerlinDateKey(value: Date): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "00";
  const day = parts.find((part) => part.type === "day")?.value ?? "00";
  return `${year}-${month}-${day}`;
}

function getHealthHistoryDateKey(daysAgo: number): string {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.OBSIDIAN_VAULT_PATH = testVault;

  mkdirSync(join(testVault, "00 Inbox"), { recursive: true });
  mkdirSync(join(testVault, "10 Daily Notes"), { recursive: true });
  mkdirSync(join(testVault, "20 Projects"), { recursive: true });
  mkdirSync(join(testVault, "30 Areas"), { recursive: true });
  mkdirSync(join(testVault, "40 Resources"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Microsoft"), { recursive: true });

  storeDb = await import("../store/db.js");
  obsidianIndex = await import("./index.js");
  calendar = await import("../graph/calendar.js");
  stakeholderMemory = await import("../store/stakeholder-memory.js");
  workContext = await import("../store/work-context.js");

  storeDb.getDb();
  await obsidianIndex.initObsidian();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM obsidian_write_log;
    DELETE FROM max_state;
    DELETE FROM commitments;
    DELETE FROM contacts;
    DELETE FROM contact_interactions;
    DELETE FROM relationship_health_history;
    DELETE FROM entity_catalog;
    DELETE FROM graph_calendar_cache;
  `);
});

after(() => {
  storeDb.closeDb();
  process.env.USERPROFILE = originalUserProfile;
  process.env.HOME = originalHome;
  process.env.OBSIDIAN_VAULT_PATH = originalVaultPath;
  rmSync(testHome, { recursive: true, force: true });
});

describe("daily note enrichment", () => {
  test("creates today's note and fills Context, Focus, and Tasks from live systems", async () => {
    const now = new Date();
    const todayKey = getBerlinDateKey(now);
    const yesterdayKey = getBerlinDateKey(new Date(now.getTime() - (24 * 60 * 60 * 1000)));

    storeDb.setState(
      "overnight_report",
      [
        "## Overnight Activity",
        "",
        "**Memory:** 1 facts promoted, 2 demoted, 1 duplicates merged, 4 reflections consolidated.",
        "**Connections:** 2 new insights discovered:",
        "  - Stakeholder drift: Gerald has gone quiet.",
      ].join("\n"),
    );

    stakeholderMemory.recordCommitment({
      commitment: "Pam follow-up",
      deadline: `${yesterdayKey}T09:00:00`,
    });

    const geraldId = workContext.upsertContact({
      name: "Gerald Ertl",
      email: "gerald.ertl@microsoft.com",
      account_id: null,
      role: "stakeholder",
      relationship: "peer",
      priority: "high",
      last_interaction: `${yesterdayKey}T09:00:00`,
      notes: null,
      metadata_json: null,
    });

    const db = storeDb.getDb();
    db.prepare(`
      INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
      VALUES (?, ?, ?, ?)
    `).run(geraldId, 95, JSON.stringify({ recency: 1 }), getHealthHistoryDateKey(7));

    calendar.cacheCalendarEvents([
      {
        id: "evt-customer",
        subject: "Customer QBR",
        start: `${todayKey}T09:00:00`,
        end: `${todayKey}T10:00:00`,
        attendees: [
          { name: "Alex", email: "alex@contoso.com" },
          { name: "Jonas", email: "jonas@microsoft.com" },
        ],
        teamsLink: null,
        location: null,
        bodyPreview: "Quarterly business review",
        responseStatus: "accepted",
      },
      {
        id: "evt-sync",
        subject: "Weekly sync",
        start: `${todayKey}T11:00:00`,
        end: `${todayKey}T11:30:00`,
        attendees: [
          { name: "A", email: "a@microsoft.com" },
          { name: "B", email: "b@microsoft.com" },
          { name: "C", email: "c@microsoft.com" },
        ],
        teamsLink: null,
        location: null,
        bodyPreview: null,
        responseStatus: "accepted",
      },
    ]);

    storeDb.upsertEntityCatalogRecord({
      canonicalId: "task:v1:todoist:finish-qbr-deck",
      entityType: "task",
      sourceSystem: "todoist",
      sourceKey: "finish-qbr-deck",
      title: "Finish QBR deck",
      metadataJson: JSON.stringify({
        dueDate: todayKey,
        priority: 4,
        isCompleted: false,
      }),
    });
    storeDb.upsertEntityCatalogRecord({
      canonicalId: "task:v1:todoist:send-pam-follow-up",
      entityType: "task",
      sourceSystem: "todoist",
      sourceKey: "send-pam-follow-up",
      title: "Send Pam follow-up",
      metadataJson: JSON.stringify({
        dueDate: yesterdayKey,
        priority: 3,
        isCompleted: false,
      }),
    });

    const result = await obsidianIndex.enrichDailyNote(testVault);
    const dailyPath = join(testVault, "10 Daily Notes", `${todayKey}.md`);

    assert.equal(result.dailyNotePath, dailyPath);
    assert.equal(result.created, true);
    assert.deepEqual(result.sectionsUpdated, ["Context", "Focus", "Tasks"]);
    assert.ok(existsSync(dailyPath), "daily note should be created");

    const content = readFileSync(dailyPath, "utf-8");
    assert.match(content, /> Auto-generated by Max at \d{2}:\d{2}/);
    assert.match(content, /\*\*Work pulse:\*\* \d+ \((stable|improving|declining)\)/);
    assert.match(content, /\*\*Overnight:\*\* 8 memory changes, 2 connection insights/);
    assert.match(content, /\*\*Overdue:\*\* Pam follow-up/);
    assert.match(content, /\*\*Relationship flags:\*\* Gerald Ertl \(health declining\)/);
    assert.match(content, /1\. 🔴 09:00 Customer QBR \(Tier A meeting\)/);
    assert.match(content, /Move Todoist task: Finish QBR deck/);
    assert.match(content, /\*\*Today from Todoist:\*\*/);
    assert.match(content, /- \[ \] Finish QBR deck \(deadline: today\)/);
    assert.match(content, /- \[ \] Send Pam follow-up \(1 day overdue\)/);
  });

  test("preserves non-empty user content while filling empty sections", async () => {
    const todayKey = getBerlinDateKey(new Date());
    const dailyPath = join(testVault, "10 Daily Notes", `${todayKey}.md`);

    writeFileSync(dailyPath, `---
type: daily-note
area: work
date: "${todayKey}"
---

## Context

Keep my manual context here.

## Focus

## Tasks

## Raw notes

## Meetings

## End-of-day review
`, "utf-8");

    storeDb.setState("overnight_report", "**Connections:** 1 new insights discovered:");
    storeDb.upsertEntityCatalogRecord({
      canonicalId: "task:v1:todoist:review-pr",
      entityType: "task",
      sourceSystem: "todoist",
      sourceKey: "review-pr",
      title: "Review PR",
      metadataJson: JSON.stringify({
        dueDate: todayKey,
        priority: 4,
        isCompleted: false,
      }),
    });

    const result = await obsidianIndex.enrichDailyNote(testVault);
    const content = readFileSync(dailyPath, "utf-8");

    assert.equal(result.created, false);
    assert.deepEqual(result.sectionsUpdated, ["Focus", "Tasks"]);
    assert.match(content, /Keep my manual context here\./);
    assert.doesNotMatch(content, /\*\*Work pulse:\*\*/);
    assert.match(content, /\*\*Today from Todoist:\*\*/);
  });
});
