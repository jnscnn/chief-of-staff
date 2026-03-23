import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderMeetingNote, renderWeeklyReview } from "./templates.js";
import type { MeetingNoteTemplateVars, WeeklyReviewTemplateVars } from "./templates.js";

// ─── renderMeetingNote ───────────────────────────────────────────────────────

describe("renderMeetingNote", () => {
  const baseVars: MeetingNoteTemplateVars = {
    date: "2026-07-22",
    areaWikilink: "[[Commerzbank]]",
    areaTags: ["meeting", "commerzbank"],
    title: "22.07. Weekly Sync",
    participantWikilinks: ["[[Jane Doe]]", "[[Bob Smith]]"],
    bodyPreview: "Discussed Q3 roadmap priorities",
    actionItems: ["Send follow-up email", "Update project tracker"],
  };

  test("produces valid frontmatter with type, date, area, and tags", () => {
    const output = renderMeetingNote(baseVars);
    assert.ok(output.startsWith("---\n"), "should start with frontmatter delimiter");
    assert.ok(output.includes('type: meeting-note'), "should have type field");
    assert.ok(output.includes('date: "2026-07-22"'), "should have date field");
    assert.ok(output.includes('area: "[[Commerzbank]]"'), "should have area field");
    assert.ok(output.includes("  - meeting\n"), "should include meeting tag");
    assert.ok(output.includes("  - commerzbank\n"), "should include area tag slug");
  });

  test("renders participant wikilinks as comma-separated list", () => {
    const output = renderMeetingNote(baseVars);
    assert.ok(output.includes("[[Jane Doe]], [[Bob Smith]]"), "should list participants");
  });

  test("renders _None recorded_ when no participants", () => {
    const output = renderMeetingNote({ ...baseVars, participantWikilinks: [] });
    assert.ok(output.includes("_None recorded_"), "should show placeholder for empty participants");
  });

  test("renders action items as task checkboxes", () => {
    const output = renderMeetingNote(baseVars);
    assert.ok(output.includes("  - [ ] Send follow-up email"), "should render first action item");
    assert.ok(output.includes("  - [ ] Update project tracker"), "should render second action item");
  });

  test("renders empty dash when no action items", () => {
    const output = renderMeetingNote({ ...baseVars, actionItems: [] });
    assert.match(output, /- Tasks:\n  -\n/);
  });

  test("renders body preview in notes section", () => {
    const output = renderMeetingNote(baseVars);
    assert.ok(output.includes("  - Discussed Q3 roadmap priorities"), "should include body preview");
  });

  test("renders heading with title and area", () => {
    const output = renderMeetingNote(baseVars);
    assert.ok(output.includes("# 22.07. Weekly Sync | [[Commerzbank]]"), "should render heading");
  });

  test("tag slugs are properly formatted (lowercase, hyphens)", () => {
    const output = renderMeetingNote({
      ...baseVars,
      areaTags: ["Partner Ecosystem", "Commerz Real"],
    });
    assert.ok(output.includes("  - partner-ecosystem"), "should slug multi-word tags");
    assert.ok(output.includes("  - commerz-real"), "should slug tags with spaces");
  });
});

// ─── renderWeeklyReview ──────────────────────────────────────────────────────

describe("renderWeeklyReview", () => {
  const baseVars: WeeklyReviewTemplateVars = {
    week: "2026-W30",
    taskControlRows: [
      { item: "Reply to Sandra", decision: "done", location: "Todoist" },
    ],
    projectScanRows: [
      { project: "CoBank Migration", signal: "green", nextMove: "Continue", archiveFlag: "no" },
    ],
    peopleScanRows: [
      { person: "Jane Doe", whyNow: "60 days since last contact", nextTouch: "Schedule call", done: "[ ]" },
    ],
    vaultHealthFindings: [
      "50 People\\Client\\Jane Doe.md — no recent interactions recorded",
    ],
  };

  test("produces valid frontmatter with type and week", () => {
    const output = renderWeeklyReview(baseVars);
    assert.ok(output.includes('type: weekly-review'), "should have type field");
    assert.ok(output.includes('week: "2026-W30"'), "should have week field");
    assert.ok(output.includes("  - weekly-review"), "should have weekly-review tag");
  });

  test("renders heading with week label", () => {
    const output = renderWeeklyReview(baseVars);
    assert.ok(output.includes("# Weekly Review — 2026-W30"), "should render heading");
  });

  test("renders task control table with rows", () => {
    const output = renderWeeklyReview(baseVars);
    assert.ok(output.includes("| Item | Decision | Location |"), "should have table header");
    assert.ok(output.includes("| Reply to Sandra | done | Todoist |"), "should have data row");
  });

  test("renders project scan table", () => {
    const output = renderWeeklyReview(baseVars);
    assert.ok(output.includes("| Project | Signal | Next move | Archive? |"), "should have project table header");
    assert.ok(output.includes("| CoBank Migration | green | Continue | no |"), "should have project row");
  });

  test("renders people scan table", () => {
    const output = renderWeeklyReview(baseVars);
    assert.ok(output.includes("| Person | Why now | Next touch | Done |"), "should have people table header");
    assert.ok(output.includes("| Jane Doe |"), "should have people row");
  });

  test("renders placeholder when all rows are empty", () => {
    const output = renderWeeklyReview({
      week: "2026-W30",
      taskControlRows: [],
      projectScanRows: [],
      peopleScanRows: [],
      vaultHealthFindings: [],
    });
    assert.ok(output.includes("_No tasks to review_"), "should show task placeholder");
    assert.ok(output.includes("_No project signals_"), "should show project placeholder");
    assert.ok(output.includes("_No stale contacts_"), "should show people placeholder");
    assert.ok(output.includes("_No vault health findings_"), "should show vault health placeholder");
  });

  test("includes lifecycle, archive, commitments, and vault health sections without reflections", () => {
    const output = renderWeeklyReview(baseVars);
    assert.ok(output.includes("## Vault health"), "should have vault health section");
    assert.ok(output.includes("no recent interactions recorded"), "should include vault health findings");
    assert.ok(output.includes("## Lifecycle review"), "should have lifecycle section");
    assert.ok(output.includes("## Archive decisions"), "should have archive section");
    assert.ok(output.includes("## Next week commitments"), "should have commitments section");
    assert.ok(!output.includes("## Reflection"), "should not have reflection section");
  });
});
