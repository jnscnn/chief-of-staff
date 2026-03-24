import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testHome = join(process.cwd(), ".test-scratch", "meeting-health-enrichment");

let storeDb: typeof import("../store/db.js");
let workContext: typeof import("../store/work-context.js");
let healthScorer: typeof import("../relationships/health-scorer.js");
let meetingPrep: typeof import("./meeting-prep.js");
let meetingPacket: typeof import("./meeting-packet.js");

function priorSnapshotDate(days = 7): string {
  const today = new Date();
  const prior = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  prior.setDate(prior.getDate() - days);
  return prior.toISOString().slice(0, 10);
}

before(async () => {
  rmSync(testHome, { recursive: true, force: true });
  mkdirSync(testHome, { recursive: true });
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;

  storeDb = await import("../store/db.js");
  workContext = await import("../store/work-context.js");
  healthScorer = await import("../relationships/health-scorer.js");
  meetingPrep = await import("./meeting-prep.js");
  meetingPacket = await import("./meeting-packet.js");
  storeDb.getDb();
});

beforeEach(() => {
  meetingPrep.ensureMeetingNudgeTable();
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM meeting_prep_nudges;
    DELETE FROM relationship_health_history;
    DELETE FROM contact_interactions;
    DELETE FROM commitments;
    DELETE FROM stakeholder_decisions;
    DELETE FROM contacts;
    DELETE FROM accounts;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

describe("meeting health enrichment", () => {
  test("meeting prep context includes health score and trend emoji for matched attendees", () => {
    const contactId = workContext.upsertContact({
      name: "External Contact",
      email: "ext@contoso.com",
      account_id: null,
      role: "customer",
      relationship: null,
      priority: "high",
      last_interaction: new Date().toISOString(),
      notes: null,
      metadata_json: null,
    });
    const db = storeDb.getDb();
    const sevenDaysAgo = priorSnapshotDate();

    db.prepare(`
      INSERT INTO relationship_health_history (contact_id, health_score, signals_json, snapshot_date)
      VALUES (?, ?, ?, ?)
    `).run(contactId, 40, "{}", sevenDaysAgo);

    healthScorer.logInteraction({ contactId, type: "meeting_1on1", source: "manual", occurredAt: new Date() });
    healthScorer.runHealthRefreshCycle();

    const nudges = meetingPrep.scanForMeetingPrepNudges([{
      id: `meeting-health-${Date.now()}`,
      subject: "Customer Review",
      start: new Date(Date.now() + 22 * 60 * 60_000).toISOString(),
      end: new Date(Date.now() + 23 * 60 * 60_000).toISOString(),
      attendees: [{ name: "External Contact", email: "ext@contoso.com" }],
      teamsLink: null,
      location: null,
      bodyPreview: null,
      organizerName: null,
      organizerEmail: null,
      isOrganizer: false,
    }]);

    assert.equal(nudges.length, 1);
    assert.match(nudges[0]?.message ?? "", /Health: \d+\/100 ↗/);
  });

  test("meeting packet keeps attendee health score in the briefing output", () => {
    const contactId = workContext.upsertContact({
      name: "Packet Contact",
      email: "packet@contoso.com",
      account_id: null,
      role: "customer",
      relationship: null,
      priority: "high",
      last_interaction: new Date().toISOString(),
      notes: null,
      metadata_json: null,
    });

    healthScorer.logInteraction({ contactId, type: "meeting_1on1", source: "manual", occurredAt: new Date() });
    healthScorer.runHealthRefreshCycle();

    const packet = meetingPacket.buildMeetingPacket({
      id: `meeting-packet-${Date.now()}`,
      subject: "Packet Review",
      start: new Date(Date.now() + 60 * 60_000).toISOString(),
      end: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
      attendees: [{ name: "Packet Contact", email: "packet@contoso.com" }],
      teamsLink: null,
      location: null,
      bodyPreview: null,
      organizerName: null,
      organizerEmail: null,
      isOrganizer: false,
    });

    assert.equal(packet.attendeeBriefings.length, 1);
    assert.ok(packet.attendeeBriefings[0]?.healthScore != null);
    assert.match(meetingPacket.formatMeetingPacket(packet), /Health: \d+(?:\.\d+)?\/100/);
  });
});
