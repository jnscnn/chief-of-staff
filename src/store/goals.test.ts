/**
 * Proactive tests for M1.4 Goals.
 *
 * ⚠️  These tests are written against the *spec* (trinity-unified-roadmap M1.4)
 *     before the implementation module `goals.ts` exists.
 *     Expect minor API adjustments once implementation lands.
 *
 * Assumed API surface:
 *   loadGoals(goalsPath?)    → Goal[]       (reads ~/.max/goals.yaml by default)
 *   getGoalPriorities(goals) → GoalPriorities  (buckets goals by priority)
 *
 * Assumed types:
 *   Goal {
 *     id: string;
 *     title: string;
 *     priority: 'critical' | 'high' | 'normal' | 'low';
 *     deadline?: string;
 *     description?: string;
 *   }
 *   GoalPriorities { critical: Goal[]; high: Goal[]; normal: Goal[]; low: Goal[] }
 *
 * Goals file path: ~/.max/goals.yaml  (respects USERPROFILE/HOME env var)
 */

import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-goals-"));
const maxDir = join(testHome, ".max");

// Dynamic import because goals.ts reads from paths based on HOME/USERPROFILE
type GoalsModule = typeof import("./goals.js");
let goals: GoalsModule;

before(async () => {
  mkdirSync(maxDir, { recursive: true });
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  goals = await import("./goals.js");
});

after(() => {
  rmSync(testHome, { recursive: true, force: true });
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function writeGoalsFile(content: string): void {
  writeFileSync(join(maxDir, "goals.yaml"), content, "utf-8");
}

function removeGoalsFile(): void {
  try {
    rmSync(join(maxDir, "goals.yaml"));
  } catch {
    // already absent — that's fine
  }
}

const VALID_GOALS_YAML = `
- id: win-contoso-renewal
  title: Close Contoso renewal by Q3
  priority: critical
  deadline: "2026-09-30"
  description: Secure 3-year renewal with expanded seats.

- id: launch-dashboard-v2
  title: Ship co-work dashboard v2
  priority: high
  deadline: "2026-08-15"

- id: weekly-review-habit
  title: Complete weekly review every Friday
  priority: normal

- id: read-industry-reports
  title: Read two industry reports per quarter
  priority: low
`.trim();

// ─── M1.4: YAML Parsing ───────────────────────────────────────────────────────

describe("M1.4 loadGoals — YAML parsing", () => {
  test("parses a valid goals.yaml and returns a Goal array", () => {
    writeGoalsFile(VALID_GOALS_YAML);

    const loaded = goals.loadGoals();
    assert.ok(Array.isArray(loaded), "should return an array");
    assert.equal(loaded.length, 4, "should parse all 4 goals");
  });

  test("each goal has required fields: id, title, priority", () => {
    writeGoalsFile(VALID_GOALS_YAML);

    const loaded = goals.loadGoals();
    for (const goal of loaded) {
      assert.ok(typeof goal.id === "string" && goal.id.length > 0, `goal.id must be a non-empty string, got: ${JSON.stringify(goal.id)}`);
      assert.ok(typeof goal.title === "string" && goal.title.length > 0, `goal.title must be a non-empty string`);
      const validPriorities = new Set(["critical", "high", "normal", "low"]);
      assert.ok(validPriorities.has(goal.priority), `goal.priority '${goal.priority}' must be one of: critical, high, normal, low`);
    }
  });

  test("optional fields (deadline, description) are parsed when present", () => {
    writeGoalsFile(VALID_GOALS_YAML);

    const loaded = goals.loadGoals();
    const critical = loaded.find(g => g.id === "win-contoso-renewal");
    assert.ok(critical, "should find critical goal");
    assert.equal(critical.deadline, "2026-09-30", "deadline should be parsed");
    assert.ok(critical.description?.includes("renewal"), "description should be parsed");
  });

  test("optional fields are absent (undefined/null) when not in YAML", () => {
    writeGoalsFile(VALID_GOALS_YAML);

    const loaded = goals.loadGoals();
    const normalGoal = loaded.find(g => g.id === "weekly-review-habit");
    assert.ok(normalGoal, "should find normal goal");
    assert.ok(!normalGoal.deadline, "deadline should be absent when not defined");
    assert.ok(!normalGoal.description, "description should be absent when not defined");
  });

  test("accepts an explicit goalsPath argument instead of default path", () => {
    const customPath = join(testHome, "custom-goals.yaml");
    writeFileSync(customPath, `
- id: custom-goal
  title: A custom-path goal
  priority: high
    `.trim(), "utf-8");

    const loaded = goals.loadGoals(customPath);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, "custom-goal");
  });
});

// ─── M1.4: Missing File Graceful Handling ────────────────────────────────────

describe("M1.4 loadGoals — missing file", () => {
  test("returns empty array when goals.yaml does not exist", () => {
    removeGoalsFile();

    const loaded = goals.loadGoals();
    assert.deepEqual(loaded, [], "should return [] when goals.yaml is absent");
  });

  test("does not throw when goals.yaml is missing", () => {
    removeGoalsFile();

    assert.doesNotThrow(() => {
      goals.loadGoals();
    }, "should not throw for missing file");
  });
});

// ─── M1.4: Invalid YAML Resilience ───────────────────────────────────────────

describe("M1.4 loadGoals — invalid YAML", () => {
  test("does not throw on malformed YAML", () => {
    writeGoalsFile("{{{{invalid yaml: [[[");

    assert.doesNotThrow(() => {
      goals.loadGoals();
    }, "should not crash on invalid YAML");
  });

  test("returns empty array when YAML is malformed", () => {
    writeGoalsFile("{{{{invalid yaml: [[[");

    const loaded = goals.loadGoals();
    assert.deepEqual(loaded, [], "should return [] for unparseable YAML");
  });

  test("returns empty array when goals.yaml is empty", () => {
    writeGoalsFile("");

    const loaded = goals.loadGoals();
    assert.deepEqual(loaded, []);
  });

  test("returns empty array when YAML parses to a non-array value", () => {
    writeGoalsFile("just_a_string: true");

    const loaded = goals.loadGoals();
    assert.deepEqual(loaded, [], "should return [] when root value is not an array");
  });
});

// ─── M1.4: getGoalPriorities ─────────────────────────────────────────────────

describe("M1.4 getGoalPriorities", () => {
  test("returns goals bucketed by priority level", () => {
    writeGoalsFile(VALID_GOALS_YAML);
    const loaded = goals.loadGoals();
    const priorities = goals.getGoalPriorities(loaded);

    assert.ok(Array.isArray(priorities.critical), "critical bucket should be an array");
    assert.ok(Array.isArray(priorities.high), "high bucket should be an array");
    assert.ok(Array.isArray(priorities.normal), "normal bucket should be an array");
    assert.ok(Array.isArray(priorities.low), "low bucket should be an array");
  });

  test("each goal appears exactly once across all buckets", () => {
    writeGoalsFile(VALID_GOALS_YAML);
    const loaded = goals.loadGoals();
    const priorities = goals.getGoalPriorities(loaded);

    const allIds = [
      ...priorities.critical,
      ...priorities.high,
      ...priorities.normal,
      ...priorities.low,
    ].map(g => g.id);

    const uniqueIds = new Set(allIds);
    assert.equal(uniqueIds.size, loaded.length, "each goal should appear in exactly one priority bucket");
  });

  test("critical goals are in the critical bucket", () => {
    writeGoalsFile(VALID_GOALS_YAML);
    const loaded = goals.loadGoals();
    const priorities = goals.getGoalPriorities(loaded);

    assert.ok(
      priorities.critical.some(g => g.id === "win-contoso-renewal"),
      "critical goal should be in critical bucket",
    );
    assert.ok(
      !priorities.high.some(g => g.id === "win-contoso-renewal"),
      "critical goal should not be in high bucket",
    );
  });

  test("returns all-empty buckets for empty goals array", () => {
    const priorities = goals.getGoalPriorities([]);

    assert.deepEqual(priorities.critical, []);
    assert.deepEqual(priorities.high, []);
    assert.deepEqual(priorities.normal, []);
    assert.deepEqual(priorities.low, []);
  });

  test("getGoalPriorities uses loadGoals() when called with no argument", () => {
    writeGoalsFile(VALID_GOALS_YAML);

    // Call without explicit goals array — should load from disk automatically
    const priorities = goals.getGoalPriorities();
    const totalGoals = priorities.critical.length + priorities.high.length + priorities.normal.length + priorities.low.length;
    assert.equal(totalGoals, 4, "calling without argument should load goals from disk");
  });
});
