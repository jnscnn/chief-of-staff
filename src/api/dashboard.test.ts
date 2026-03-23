import assert from "node:assert/strict";
import test from "node:test";

import { DASHBOARD_QUICK_PROMPTS, renderDashboardPage } from "./dashboard.js";

test("dashboard quick prompts cover the core operating loops", () => {
  assert.deepEqual(
    DASHBOARD_QUICK_PROMPTS.map((prompt) => prompt.label),
    ["Morning brief", "Inbox triage", "Task sync", "Follow-through", "Meeting prep"],
  );
});

test("dashboard page renders the core control tower surfaces", () => {
  const page = renderDashboardPage();
  assert.match(page, /<title>Max Dashboard<\/title>/);
  assert.match(page, /Chief of staff command center/);
  assert.match(page, /<h2>Autopilot<\/h2>/);
  assert.match(page, /id="autopilot-summary"/);
  assert.match(page, /id="autopilot-modes"/);
  assert.match(page, /id="cos-grid"/);
  assert.match(page, /id="overview-grid"/);
  assert.match(page, /id="detail-panel"/);
  assert.match(page, /id="clear-detail"/);
  assert.match(page, /id="model-select"/);
  assert.match(page, /id="toggle-router"/);
  assert.match(page, /id="prompt-input"/);
  assert.match(page, /id="workflows-list"/);
  assert.match(page, /Run now/);
  assert.match(page, /id="proposals-list"/);
  assert.match(page, /id="sessions-list"/);
  assert.match(page, /id="runs-list"/);
  assert.match(page, /\/dashboard\/bootstrap/);
  assert.match(page, /\/models/);
  assert.match(page, /\/autopilot/);
  assert.match(page, /\/workflows\/' \+ encodeURIComponent\(slug\) \+ '\/run/);
  assert.match(page, /\/stream\?token=/);
});
