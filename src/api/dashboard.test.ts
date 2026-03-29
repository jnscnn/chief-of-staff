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
  assert.match(page, /Command palette/);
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
  assert.match(page, /id="decision-history-list"/);
  assert.match(page, /id="sessions-list"/);
  assert.match(page, /id="runs-list"/);
  assert.match(page, /\/dashboard\/bootstrap/);
  assert.match(page, /\/models/);
  assert.match(page, /\/autopilot/);
  assert.match(page, /\/workflows\/' \+ encodeURIComponent\(slug\) \+ '\/run/);
  assert.match(page, /\/stream\?token=/);
});

test("dashboard page renders the decision timeline panel", () => {
  const page = renderDashboardPage();
  assert.match(page, /id="timeline-list"/);
  assert.match(page, /Decision timeline/);
  assert.match(page, /class="timeline-list"/);
  assert.match(page, /\/dashboard\/timeline/);
});

test("dashboard page renders the activity feed panel", () => {
  const page = renderDashboardPage();
  assert.match(page, /id="activity-feed"/);
  assert.match(page, /Activity feed/);
  assert.match(page, /class="activity-feed"/);
});

test("dashboard page includes timeline and activity rendering functions", () => {
  const page = renderDashboardPage();
  assert.match(page, /function renderTimeline/);
  assert.match(page, /function renderActivityFeed/);
  assert.match(page, /function relativeTime/);
  assert.match(page, /function proposalUrgency/);
  assert.match(page, /function timelineDotClass/);
  assert.match(page, /function activityVerb/);
});

test("dashboard proposal cards expose decision controls and proposal detail fields", () => {
  const page = renderDashboardPage();
  assert.match(page, /proposal-card/);
  assert.match(page, /proposal-payload/);
  assert.match(page, /proposal-detail-grid/);
  assert.match(page, /proposal-decision/);
  assert.match(page, /proposal-reject-open/);
  assert.match(page, /\/proposals\/' \+ encodeURIComponent\(id\) \+ '\/decision/);
});

test("dashboard page renders the multi-view navigation rail", () => {
  const page = renderDashboardPage();
  assert.match(page, /class="rail"/);
  assert.match(page, /rail-brand/);
  assert.match(page, /rail-view-title/);
  assert.match(page, /id="work-pulse-badge"/);
  assert.match(page, /id="view-title"/);
  assert.match(page, /rail-tab.*data-view="today"/);
  assert.match(page, /rail-tab.*data-view="context"/);
  assert.match(page, /rail-tab.*data-view="decisions"/);
  assert.match(page, /rail-tab.*data-view="comms"/);
  assert.match(page, /rail-tab.*data-view="ops"/);
  assert.match(page, /rail-tab.*data-view="people"/);
  assert.match(page, /rail-tab.*data-view="system"/);
  assert.match(page, /id="decisions-badge"/);
});

test("dashboard page contains seven view sections", () => {
  const page = renderDashboardPage();
  assert.match(page, /class="view" data-view="today"/);
  assert.match(page, /class="view" data-view="context"/);
  assert.match(page, /class="view" data-view="decisions"/);
  assert.match(page, /class="view" data-view="comms"/);
  assert.match(page, /class="view" data-view="ops"/);
  assert.match(page, /class="view" data-view="people"/);
  assert.match(page, /class="view" data-view="system"/);
});

test("dashboard page includes view switching and token drawer logic", () => {
  const page = renderDashboardPage();
  assert.match(page, /function switchView/);
  assert.match(page, /id="token-drawer"/);
  assert.match(page, /id="token-toggle"/);
  assert.match(page, /currentView/);
  assert.match(page, /proposalFilter/);
});

test("dashboard page includes people panel and keyboard navigation affordances", () => {
  const page = renderDashboardPage();
  assert.match(page, /Compound risks/);
  assert.match(page, /id="today-compound-risks"/);
  assert.match(page, /id="people-radar-list"/);
  assert.match(page, /id="people-contact-detail"/);
  assert.match(page, /id="people-account-filter"/);
  assert.match(page, /Ctrl\+K/);
  assert.match(page, /command-palette-overlay/);
  assert.match(page, /function openCommandPalette/);
  assert.match(page, /function loadPersonDetail/);
});

test("dashboard page uses operations console typography", () => {
  const page = renderDashboardPage();
  assert.match(page, /Syne/);
  assert.match(page, /Outfit/);
  assert.match(page, /Azeret Mono/);
  assert.match(page, /--font-display/);
  assert.match(page, /--font-body/);
  assert.match(page, /--font-mono/);
});
