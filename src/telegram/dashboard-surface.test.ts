import assert from "node:assert/strict";
import test from "node:test";
import { parseDashboardCallbackData } from "./dashboard-surface.js";

test("parseDashboardCallbackData parses tab callbacks", () => {
  assert.deepEqual(parseDashboardCallbackData("dash:tab:tasks:2"), {
    kind: "tab",
    tab: "tasks",
    page: 2,
  });
});

test("parseDashboardCallbackData parses people filter callbacks", () => {
  assert.deepEqual(parseDashboardCallbackData("dash:people:filter:all:1"), {
    kind: "people_filter",
    filter: "all",
    page: 1,
  });
});

test("parseDashboardCallbackData rejects malformed callbacks", () => {
  assert.equal(parseDashboardCallbackData("dash:tab:unknown:0"), null);
  assert.equal(parseDashboardCallbackData("dash:people:filter:all:-1"), null);
});
