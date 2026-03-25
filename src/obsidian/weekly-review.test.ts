import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-obsidian-weekly-"));
const testVault = join(testHome, "vault");

let storeDb: typeof import("../store/db.js");
let weeklyReview: typeof import("./weekly-review.js");
let obsidianIndex: typeof import("./index.js");

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.OBSIDIAN_VAULT_PATH = testVault;

  mkdirSync(join(testVault, "00 Inbox"), { recursive: true });
  mkdirSync(join(testVault, "10 Daily Notes"), { recursive: true });
  mkdirSync(join(testVault, "20 Projects"), { recursive: true });
  mkdirSync(join(testVault, "30 Areas"), { recursive: true });
  mkdirSync(join(testVault, "40 Resources"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Client"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Microsoft"), { recursive: true });
  mkdirSync(join(testVault, "50 People", "Partners"), { recursive: true });

  storeDb = await import("../store/db.js");
  obsidianIndex = await import("./index.js");
  weeklyReview = await import("./weekly-review.js");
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

// ─── getCurrentWeekLabel ─────────────────────────────────────────────────────

describe("getCurrentWeekLabel", () => {
  test("returns ISO week label in YYYY-Www format", () => {
    const label = weeklyReview.getCurrentWeekLabel();
    assert.match(label, /^\d{4}-W\d{2}$/, "should match YYYY-Wnn pattern");
  });
});

// ─── createWeeklyReviewDraft ─────────────────────────────────────────────────

describe("createWeeklyReviewDraft", () => {
  test("creates weekly review file in 40 Resources", async () => {
    const input: import("./weekly-review.js").WeeklyReviewInput = {
      weekLabel: "2026-W30",
      weekStartDate: new Date(2026, 6, 20),
      weekEndDate: new Date(2026, 6, 26),
      meetingNotesSummary: ["3 meeting notes synced"],
      completedTasks: ["Reply to Sandra", "Update deck"],
      projectHealthSummary: ["CoBank Migration: green"],
      projectScanRows: [
        { project: "CoBank Migration", signal: "health 7/10", nextMove: "Close open prep items", archiveFlag: "no" },
      ],
      staleContacts: [{ name: "Old Contact", daysSince: 60 }],
      inboxTaskSummary: ["Review PR #42"],
      vaultHealthFindings: ["50 People\\Client\\Old Contact.md — 60 days since last interaction"],
    };

    const result = await weeklyReview.createWeeklyReviewDraft(input);
    assert.equal(result.status, "written");

    const expectedPath = join(testVault, "40 Resources", "2026-W30 Weekly Review.md");
    assert.equal(result.path, expectedPath);
    assert.ok(existsSync(expectedPath), "file should exist");

    const content = readFileSync(expectedPath, "utf-8");
    assert.ok(content.includes("type: weekly-review"), "should have weekly-review type");
    assert.ok(content.includes('week: "2026-W30"'), "should have week label");
    assert.ok(content.includes("# Weekly Review — 2026-W30"), "should have heading");
    assert.ok(content.includes("Reply to Sandra"), "should include completed tasks");
    assert.ok(content.includes("Review PR #42"), "should include inbox tasks");
    assert.ok(content.includes("CoBank Migration"), "should include project health");
    assert.ok(content.includes("health 7/10"), "should include structured project signal");
    assert.ok(content.includes("Old Contact"), "should include stale contacts");
    assert.ok(content.includes("60 days since last contact"), "should include stale contact detail");
    assert.ok(content.includes("## Vault health"), "should include vault health section");
    assert.ok(content.includes("60 days since last interaction"), "should include vault health findings");
    assert.ok(!content.includes("## Reflection"), "should not include reflections");
  });

  test("dry run does not create file", async () => {
    const input: import("./weekly-review.js").WeeklyReviewInput = {
      weekLabel: "2026-W99",
      weekStartDate: new Date(2026, 11, 20),
      weekEndDate: new Date(2026, 11, 26),
      meetingNotesSummary: [],
      completedTasks: [],
      projectHealthSummary: [],
      inboxTaskSummary: [],
    };

    const result = await weeklyReview.createWeeklyReviewDraft(input, { dryRun: true });
    assert.equal(result.status, "dry_run");
    assert.ok(!existsSync(join(testVault, "40 Resources", "2026-W99 Weekly Review.md")));
  });

  test("handles empty input gracefully", async () => {
    const input: import("./weekly-review.js").WeeklyReviewInput = {
      weekLabel: "2026-W31",
      weekStartDate: new Date(2026, 6, 27),
      weekEndDate: new Date(2026, 7, 2),
      meetingNotesSummary: [],
      completedTasks: [],
      projectHealthSummary: [],
      staleContacts: [],
      inboxTaskSummary: [],
    };

    const result = await weeklyReview.createWeeklyReviewDraft(input);
    assert.equal(result.status, "written");

    const content = readFileSync(result.path, "utf-8");
    assert.ok(content.includes("_No tasks to review_"), "should show empty task placeholder");
    assert.ok(content.includes("_No project signals_"), "should show empty project placeholder");
    assert.ok(content.includes("_No stale contacts_"), "should show empty people placeholder");
    assert.ok(content.includes("_No vault health findings_"), "should show empty vault health placeholder");
  });
});

// ─── createCurrentWeekReviewDraft ────────────────────────────────────────────

describe("createCurrentWeekReviewDraft", () => {
  test("generates review for current week with correct label", async () => {
    const result = await weeklyReview.createCurrentWeekReviewDraft({
      meetingNotesSummary: ["test"],
      completedTasks: [],
      projectHealthSummary: [],
      staleContacts: [],
      inboxTaskSummary: [],
    });

    assert.equal(result.status, "written");
    const expectedLabel = weeklyReview.getCurrentWeekLabel();
    assert.ok(result.path.includes(expectedLabel), "filename should contain current week label");

    const content = readFileSync(result.path, "utf-8");
    assert.ok(content.includes(`week: "${expectedLabel}"`), "content should contain current week label");
  });
});

describe("writeWeeklyReviewToCurrentDailyNote", () => {
  test("creates a daily note shell and writes the weekly review section when today's note is missing", async () => {
    const result = await weeklyReview.writeWeeklyReviewToCurrentDailyNote("## Weekly Review Snapshot\n\n- Escalate the Commerzbank blocker.");
    assert.equal(result.status, "written");

    const dailyPath = join(testVault, "10 Daily Notes", `${new Date().toISOString().slice(0, 10)}.md`);
    assert.equal(result.path, dailyPath);
    const content = readFileSync(dailyPath, "utf-8");
    assert.ok(content.includes("type: daily-note"), "should create a daily-note shell");
    assert.ok(content.includes("## Weekly Review"), "should include weekly review heading");
    assert.ok(content.includes("Escalate the Commerzbank blocker."), "should write the review body");
  });

  test("replaces the weekly review section without clobbering other daily-note sections", async () => {
    const dailyPath = join(testVault, "10 Daily Notes", `${new Date().toISOString().slice(0, 10)}.md`);
    mkdirSync(join(testVault, "10 Daily Notes"), { recursive: true });
    const existing = `---
type: daily-note
area: work
date: "${new Date().toISOString().slice(0, 10)}"
---

## Context

Keep this line.

## Weekly Review

Old text

## End-of-day review
`;
    writeFileSync(dailyPath, existing, "utf-8");

    const result = await weeklyReview.writeWeeklyReviewToCurrentDailyNote("Fresh weekly review body");
    assert.equal(result.status, "written");

    const content = readFileSync(dailyPath, "utf-8");
    assert.ok(content.includes("Keep this line."), "should preserve unrelated sections");
    assert.ok(!content.includes("Old text"), "should replace the old weekly review content");
    assert.ok(content.includes("Fresh weekly review body"), "should write the new weekly review content");
  });
});
