import assert from "node:assert/strict";
import test from "node:test";
import {
  HUMANIZE_BANNED_TERMS,
  humanizeReadableText,
  sanitizeUserFacingText,
} from "./humanize.js";

test("sanitizeUserFacingText removes banned technical terms from user copy", () => {
  const text = sanitizeUserFacingText(
    "The workflow run failed because the daemon lost its MCP link to WorkIQ and SQLite while the orchestrator checked the entity catalog fingerprint for the canonical ID in Playwright.",
  );

  for (const term of HUMANIZE_BANNED_TERMS) {
    assert.equal(text.toLowerCase().includes(term.toLowerCase()), false, `expected ${term} to be removed`);
  }

  assert.match(text, /background task/i);
  assert.match(text, /Max/i);
  assert.match(text, /tool connection/i);
  assert.match(text, /database/i);
});

test("humanizeReadableText keeps proposal copy plain and non-technical", () => {
  const text = humanizeReadableText(
    "Additionally, the workflow run will use the entity catalog to align the canonical ID before the daemon reports back.",
    { variant: "message" },
  );

  assert.equal(text.includes("Additionally"), false);
  assert.equal(text.toLowerCase().includes("workflow run"), false);
  assert.equal(text.toLowerCase().includes("entity catalog"), false);
  assert.equal(text.toLowerCase().includes("canonical id"), false);
  assert.equal(text.toLowerCase().includes("daemon"), false);
  assert.match(text, /background task/i);
});
