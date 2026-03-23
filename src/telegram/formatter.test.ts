import assert from "node:assert/strict";
import { test } from "node:test";
import { toTelegramHtml, toTelegramText } from "./formatter.js";

test("telegram HTML renders markdown links as inline anchors", () => {
  const html = toTelegramHtml("See the [design doc](https://example.com/path/to/doc) before rollout.");

  assert.match(
    html,
    /See the <a href="https:\/\/example\.com\/path\/to\/doc">design doc<\/a> before rollout\./,
  );
});

test("telegram HTML renders bare URLs as compact inline anchors", () => {
  const html = toTelegramHtml("Reference: https://example.com/path/to/doc?query=yes.");

  assert.match(
    html,
    /Reference: <a href="https:\/\/example\.com\/path\/to\/doc\?query=yes">example\.com\/path\/to\/\.\.\.<\/a>\./,
  );
});

test("telegram text fallback drops raw markdown-link URLs and compacts bare URLs", () => {
  const text = toTelegramText("Review [spec](https://example.com/spec) and https://example.com/path/to/doc.");

  assert.equal(text, "Review spec and example.com/path/to/....");
});
