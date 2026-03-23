import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type WorkflowSurfaceModule = typeof import("./workflow-surface.js");
type CommandPaletteModule = typeof import("./command-palette.js");

let storeDb: StoreDbModule;
let workflowSurface: WorkflowSurfaceModule;
let commandPalette: CommandPaletteModule;
const testHome = mkdtempSync(join(tmpdir(), "max-workflow-surface-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  workflowSurface = await import("./workflow-surface.js");
  commandPalette = await import("./command-palette.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM execution_traces;
    DELETE FROM workflow_runs;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// --- Workflow run list screen ---

test("run list screen shows empty state for recent filter", () => {
  const screen = workflowSurface.buildRunListScreen("recent", 0);
  assert.match(screen.fallback, /Recent background task/i);
  assert.match(screen.fallback, /No runs yet/);
});

test("run list screen shows workflow runs with status icons", () => {
  storeDb.createWorkflowRun({
    workflowSlug: "morning-brief",
    triggerKind: "scheduled",
  });
  storeDb.createWorkflowRun({
    workflowSlug: "task-sync",
    triggerKind: "manual",
  });

  const screen = workflowSurface.buildRunListScreen("recent", 0);
  assert.match(screen.fallback, /morning-brief/);
  assert.match(screen.fallback, /task-sync/);
  assert.match(screen.fallback, /Showing 1/);
});

test("run list screen respects status filter", () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "inbox-delta",
    triggerKind: "scheduled",
  });
  storeDb.completeWorkflowRun(runId, { resultSummary: "Done" });

  const completedScreen = workflowSurface.buildRunListScreen("completed", 0);
  assert.match(completedScreen.fallback, /inbox-delta/);

  const failedScreen = workflowSurface.buildRunListScreen("failed", 0);
  assert.match(failedScreen.fallback, /No failed runs/);
});

// --- Workflow run detail screen ---

test("run detail screen shows run metadata", () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "morning-brief",
    triggerKind: "manual",
  });
  const run = storeDb.getWorkflowRun(runId);
  assert.ok(run);

  const screen = workflowSurface.buildRunDetailScreen(
    run!,
    { filter: "recent", page: 0 },
  );
  assert.match(screen.fallback, /morning-brief/);
  assert.match(screen.fallback, /manual/);
  assert.match(screen.fallback, new RegExp(`Run #${runId}`));
});

test("run detail screen shows result for completed runs", () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "task-sync",
    triggerKind: "scheduled",
  });
  storeDb.completeWorkflowRun(runId, { resultSummary: "Synced 5 tasks, found 2 duplicates." });
  const run = storeDb.getWorkflowRun(runId);
  assert.ok(run);

  const screen = workflowSurface.buildRunDetailScreen(
    run!,
    { filter: "completed", page: 0 },
  );
  assert.match(screen.fallback, /Result/);
});

test("run detail screen shows error for failed runs", () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "inbox-delta",
    triggerKind: "scheduled",
  });
  storeDb.failWorkflowRun(runId, { errorMessage: "Connection timeout after 30s" });
  const run = storeDb.getWorkflowRun(runId);
  assert.ok(run);

  const screen = workflowSurface.buildRunDetailScreen(
    run!,
    { filter: "failed", page: 0 },
  );
  assert.match(screen.fallback, /Error/);
  assert.match(screen.fallback, /Connection timeout/);
});

// --- Run not found screen ---

test("run not found screen shows fallback message", () => {
  const screen = workflowSurface.buildRunNotFoundScreen(
    999,
    { filter: "recent", page: 0 },
  );
  assert.match(screen.fallback, /Run #999/);
  assert.match(screen.fallback, /not found/);
});

// --- Callback data parsing ---

test("parseRunCallbackData parses list action", () => {
  const result = workflowSurface.parseRunCallbackData("run:list:recent:0");
  assert.deepEqual(result, {
    kind: "run_list",
    navigation: { filter: "recent", page: 0 },
  });
});

test("parseRunCallbackData parses detail action", () => {
  const result = workflowSurface.parseRunCallbackData("run:detail:42:failed:1");
  assert.deepEqual(result, {
    kind: "run_detail",
    runId: 42,
    navigation: { filter: "failed", page: 1 },
  });
});

test("parseRunCallbackData returns null for invalid data", () => {
  assert.equal(workflowSurface.parseRunCallbackData("proposal:list:pending:0"), null);
  assert.equal(workflowSurface.parseRunCallbackData("run:unknown:0:0"), null);
  assert.equal(workflowSurface.parseRunCallbackData("run:list:badfilter:0"), null);
});

test("parseRunCallbackData handles status filters", () => {
  for (const filter of ["recent", "running", "completed", "failed", "pending"] as const) {
    const result = workflowSurface.parseRunCallbackData(`run:list:${filter}:0`);
    assert.ok(result, `Should parse filter: ${filter}`);
    assert.equal(result!.kind, "run_list");
  }
});

// --- Quick action keyboard ---

test("buildRunQuickActionKeyboard extracts workflow run IDs from text", () => {
  const keyboard = workflowSurface.buildRunQuickActionKeyboard(
    "Completed workflow run #42 and workflow run #17."
  );
  assert.ok(keyboard, "Should build a keyboard from text mentioning workflow runs");
});

test("buildRunQuickActionKeyboard returns undefined for text without run mentions", () => {
  const keyboard = workflowSurface.buildRunQuickActionKeyboard(
    "No workflow runs mentioned here."
  );
  assert.equal(keyboard, undefined);
});

// --- Command palette ---

test("buildCommandPalette returns palette for known commands", () => {
  const palette = commandPalette.buildCommandPalette("briefing");
  assert.ok(palette, "Should build a palette for briefing command");
  assert.ok(palette!.keyboard, "Palette should have a keyboard");
});

test("buildCommandPalette returns undefined for unknown commands", () => {
  const palette = commandPalette.buildCommandPalette("nonexistent");
  assert.equal(palette, undefined);
});

test("parseCommandCallbackData parses valid command callback", () => {
  const result = commandPalette.parseCommandCallbackData("cmd:inbox");
  assert.deepEqual(result, { kind: "cmd", command: "inbox" });
});

test("parseCommandCallbackData returns null for invalid data", () => {
  assert.equal(commandPalette.parseCommandCallbackData("proposal:list:pending:0"), null);
  assert.equal(commandPalette.parseCommandCallbackData("cmd:"), null);
  assert.equal(commandPalette.parseCommandCallbackData("cmd:a:b"), null);
});

// --- Batch 1: Workflow rerun callback parsing ---

test("parseRunCallbackData parses rerun action", () => {
  const result = workflowSurface.parseRunCallbackData("run:rerun:42:recent:0");
  assert.deepEqual(result, {
    kind: "run_rerun",
    runId: 42,
    navigation: { filter: "recent", page: 0 },
  });
});

test("parseRunCallbackData parses rerun with non-zero page", () => {
  const result = workflowSurface.parseRunCallbackData("run:rerun:7:failed:2");
  assert.deepEqual(result, {
    kind: "run_rerun",
    runId: 7,
    navigation: { filter: "failed", page: 2 },
  });
});

test("parseRunCallbackData rejects rerun with invalid runId", () => {
  assert.equal(workflowSurface.parseRunCallbackData("run:rerun:abc:recent:0"), null);
  assert.equal(workflowSurface.parseRunCallbackData("run:rerun:0:recent:0"), null);
  assert.equal(workflowSurface.parseRunCallbackData("run:rerun:-1:recent:0"), null);
});

test("parseRunCallbackData rejects rerun with missing parts", () => {
  assert.equal(workflowSurface.parseRunCallbackData("run:rerun:42:recent"), null);
  assert.equal(workflowSurface.parseRunCallbackData("run:rerun:42"), null);
});

test("run detail screen shows rerun button for completed runs", () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "morning-brief",
    triggerKind: "scheduled",
  });
  storeDb.completeWorkflowRun(runId, { resultSummary: "Done" });
  const run = storeDb.getWorkflowRun(runId);
  assert.ok(run);

  const screen = workflowSurface.buildRunDetailScreen(
    run!,
    { filter: "completed", page: 0 },
  );
  const buttons = screen.replyMarkup.inline_keyboard.flat();
  const rerunButton = buttons.find(
    (b: { text: string }) => b.text.includes("Rerun"),
  );
  assert.ok(rerunButton, "Completed run should have a Rerun button");
  assert.match((rerunButton as { callback_data?: string }).callback_data!, /^run:rerun:/);
});

test("run detail screen shows rerun button for failed runs", () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "inbox-delta",
    triggerKind: "scheduled",
  });
  storeDb.failWorkflowRun(runId, { errorMessage: "Timeout" });
  const run = storeDb.getWorkflowRun(runId);
  assert.ok(run);

  const screen = workflowSurface.buildRunDetailScreen(
    run!,
    { filter: "failed", page: 0 },
  );
  const buttons = screen.replyMarkup.inline_keyboard.flat();
  const rerunButton = buttons.find(
    (b: { text: string }) => b.text.includes("Rerun"),
  );
  assert.ok(rerunButton, "Failed run should have a Rerun button");
});

test("run detail screen does NOT show rerun button for pending runs", () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "task-sync",
    triggerKind: "manual",
  });
  const run = storeDb.getWorkflowRun(runId);
  assert.ok(run);

  const screen = workflowSurface.buildRunDetailScreen(
    run!,
    { filter: "recent", page: 0 },
  );
  const buttons = screen.replyMarkup.inline_keyboard.flat();
  const rerunButton = buttons.find(
    (b: { text: string }) => b.text.includes("Rerun"),
  );
  assert.equal(rerunButton, undefined, "Pending run should NOT have a Rerun button");
});

test("run detail screen does NOT show rerun button for running runs", () => {
  const runId = storeDb.createWorkflowRun({
    workflowSlug: "task-sync",
    triggerKind: "manual",
  });
  storeDb.startWorkflowRun(runId);
  const run = storeDb.getWorkflowRun(runId);
  assert.ok(run);
  assert.equal(run!.status, "running");

  const screen = workflowSurface.buildRunDetailScreen(
    run!,
    { filter: "running", page: 0 },
  );
  const buttons = screen.replyMarkup.inline_keyboard.flat();
  const rerunButton = buttons.find(
    (b: { text: string }) => b.text.includes("Rerun"),
  );
  assert.equal(rerunButton, undefined, "Running run should NOT have a Rerun button");
});

// --- Batch 1: Trigger callback parsing ---

test("parseCommandCallbackData parses trigger callback", () => {
  const result = commandPalette.parseCommandCallbackData("trigger:morning-brief");
  assert.deepEqual(result, { kind: "trigger", slug: "morning-brief" });
});

test("parseCommandCallbackData parses trigger with simple slug", () => {
  const result = commandPalette.parseCommandCallbackData("trigger:briefing");
  assert.deepEqual(result, { kind: "trigger", slug: "briefing" });
});

test("parseCommandCallbackData returns null for empty trigger slug", () => {
  assert.equal(commandPalette.parseCommandCallbackData("trigger:"), null);
});

test("parseCommandCallbackData returns null for trigger with extra parts", () => {
  assert.equal(commandPalette.parseCommandCallbackData("trigger:a:b"), null);
});

// --- Batch 2: Status card with action buttons ---

test("buildStatusCard produces compact dashboard text", () => {
  const card = commandPalette.buildStatusCard(
    { model: "gpt-4o" },
    { total: 3, running: 1 },
    { recent: 12, failed: 2 },
    { pending: 5 },
  );
  assert.match(card.text, /Max Status/);
  assert.match(card.text, /gpt-4o/);
  assert.match(card.text, /1 active \/ 3 total/);
  assert.match(card.text, /12 recent, 2 failed/);
  assert.match(card.text, /5 pending/);
  assert.ok(card.keyboard, "should include keyboard");
});

test("buildStatusCard returns keyboard with pending proposals button", () => {
  const result = commandPalette.buildStatusCard(
    { model: "gpt-4o" },
    { total: 2, running: 1 },
    { recent: 5, failed: 0 },
    { pending: 3 },
  );
  const buttons = result.keyboard.inline_keyboard.flat();
  const proposalButton = buttons.find(
    (b) => "callback_data" in b && b.callback_data === "proposal:list:pending:0",
  );
  assert.ok(proposalButton, "Should have a button linking to pending proposals");
  assert.match((proposalButton as { text: string }).text, /3/);
});

test("buildStatusCard omits pending button when count is zero", () => {
  const result = commandPalette.buildStatusCard(
    {},
    { total: 1, running: 0 },
    { recent: 0, failed: 0 },
    { pending: 0 },
  );
  const buttons = result.keyboard.inline_keyboard.flat();
  const proposalButton = buttons.find(
    (b) => "callback_data" in b && b.callback_data === "proposal:list:pending:0",
  );
  assert.equal(proposalButton, undefined, "No pending proposals = no button");
});

test("buildStatusCard includes failed runs button when failures exist", () => {
  const result = commandPalette.buildStatusCard(
    {},
    { total: 2, running: 0 },
    { recent: 10, failed: 4 },
    { pending: 0 },
  );
  const buttons = result.keyboard.inline_keyboard.flat();
  const failedButton = buttons.find(
    (b: { text: string }) => b.text.includes("failed"),
  );
  assert.ok(failedButton, "Should have a button for failed runs");
  assert.match(failedButton!.text, /4/);
});

test("buildStatusCard includes workflow health scorecard rows when provided", () => {
  const result = commandPalette.buildStatusCard(
    {},
    { total: 2, running: 0 },
    { recent: 10, failed: 4 },
    { pending: 0 },
    [
      {
        workflowSlug: "morning-brief",
        icon: "⚠️",
        successRate: 0.8,
        successfulRuns: 4,
        totalRuns: 5,
      },
      {
        workflowSlug: "task-sync",
        icon: "❌",
        successRate: 0.25,
        successfulRuns: 1,
        totalRuns: 4,
      },
    ],
  );
  assert.match(result.text, /Workflow health \(24h\):/);
  assert.match(result.text, /⚠️ morning-brief — 80% \(4\/5\)/);
  assert.match(result.text, /❌ task-sync — 25% \(1\/4\)/);
});
