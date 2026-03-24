import assert from "node:assert/strict";
import { test } from "node:test";
import { toTelegramHtml, toTelegramText, formatCompactCard, renderCard, renderProgressBar } from "./formatter.js";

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

// --- Batch 2: Compact card formatter ---

test("formatCompactCard produces output with title and bullets", () => {
  const card = formatCompactCard("Status Update", ["Item one", "Item two", "Item three"]);
  assert.ok(card.length > 0);
  assert.match(card, /Status Update/);
  assert.match(card, /Item one/);
  assert.match(card, /Item two/);
  assert.match(card, /Item three/);
});

test("formatCompactCard uses bullet point markers", () => {
  const card = formatCompactCard("Test", ["Alpha", "Beta"]);
  assert.match(card, /• Alpha/);
  assert.match(card, /• Beta/);
});

test("formatCompactCard respects ~1200 char soft cap", () => {
  const longBullets = Array.from(
    { length: 30 },
    (_, i) => `This is a fairly long bullet point number ${i + 1} with enough text to push past the soft limit`,
  );
  const card = formatCompactCard("Test Card", longBullets);
  assert.ok(card.length <= 1200, `Card should be at or under 1200 chars, got ${card.length}`);
});

test("formatCompactCard handles empty bullets array", () => {
  const card = formatCompactCard("Empty Report", []);
  assert.ok(card.length > 0);
  assert.match(card, /Empty Report/);
  assert.doesNotMatch(card, /•/);
});

test("formatCompactCard truncates when single bullet exceeds cap", () => {
  const longText = "A".repeat(1300);
  const card = formatCompactCard("Test", [longText]);
  // With a 1300-char bullet, the card should contain only the title (bullet exceeds budget)
  assert.match(card, /Test/);
  assert.ok(card.length <= 1200, `Card should stay under cap, got ${card.length}`);
});

test("formatCompactCard includes footer when provided", () => {
  const card = formatCompactCard("Title", ["Bullet"], "Tap for details");
  assert.match(card, /Title/);
  assert.match(card, /Bullet/);
  assert.match(card, /Tap for details/);
});

test("renderProgressBar clamps values into a 10-block bar", () => {
  assert.equal(renderProgressBar(72), "▓▓▓▓▓▓▓░░░ 72%");
  assert.equal(renderProgressBar(120), "▓▓▓▓▓▓▓▓▓▓ 100%");
});

test("renderCard builds a compact card with collapse and mode controls", () => {
  const screen = renderCard({
    icon: "📊",
    title: "Today at a glance",
    sections: [
      {
        type: "kv",
        content: [
          { key: "Tasks", value: "4" },
          { key: "Overdue", value: "1" },
          { key: "Proposals", value: "2" },
        ],
      },
      {
        id: "signals",
        title: "signals",
        type: "bullets",
        content: ["Recency: 82%", "Frequency: 68%", "Depth: 74%"],
        collapsible: true,
      },
    ],
  });

  assert.match(screen.formatted, /📊 <b>Today at a glance<\/b>/);
  assert.match(screen.fallback, /Today at a glance/);
  const buttons = screen.replyMarkup.inline_keyboard.flat();
  assert.ok(buttons.some((button) => "callback_data" in button && button.callback_data === "card:mode:compact"));
  assert.ok(buttons.some((button) => "callback_data" in button && button.callback_data === "card:mode:detail"));
  assert.ok(buttons.some((button) => "callback_data" in button && button.callback_data === "card:expand:signals"));
});
