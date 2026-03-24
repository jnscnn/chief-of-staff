import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { getDb } from "../store/db.js";
import { upsertContact } from "../store/work-context.js";
import { classifyIntent } from "./intent-router.js";

beforeEach(() => {
  const db = getDb();
  db.prepare(`DELETE FROM relationship_health_history`).run();
  db.prepare(`DELETE FROM contact_interactions`).run();
  db.prepare(`DELETE FROM commitments`).run();
  db.prepare(`DELETE FROM contacts`).run();
});

test("classifyIntent resolves relationship health for fuzzy contact names", () => {
  const contactId = upsertContact({
    name: "Alice Johnson",
    email: "alice@example.com",
    account_id: null,
    role: "stakeholder",
    relationship: "Executive sponsor",
    priority: "high",
    last_interaction: null,
    notes: null,
    metadata_json: null,
    health_score: 88,
    health_updated_at: null,
    cadence_days: null,
    staleness_threshold_days: null,
  });

  const routed = classifyIntent("How's Alic?", "");
  assert.ok(routed);
  assert.equal(routed?.intent, "relationship_health");
  assert.equal(routed?.entities.contactId, String(contactId));
  assert.equal(routed?.fastPath, true);
});

test("classifyIntent identifies today summary and follow-up intents", () => {
  const today = classifyIntent("what's today", "");
  assert.equal(today?.intent, "today_summary");
  assert.equal(today?.fastPath, true);

  const followUp = classifyIntent("tell me more", "<recent_conversation>\nUser: test\nMax: result\n</recent_conversation>");
  assert.equal(followUp?.intent, "follow_up");
  assert.equal(followUp?.fastPath, false);
  assert.ok((followUp?.confidence ?? 0) >= 0.7);
});
