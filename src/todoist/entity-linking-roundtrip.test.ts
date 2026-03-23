import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

type StoreDbModule = typeof import("../store/db.js");
type StoreEntitiesModule = typeof import("../store/entities.js");

let storeDb: StoreDbModule;
let storeEntities: StoreEntitiesModule;
const testHome = mkdtempSync(join(tmpdir(), "max-entity-linking-roundtrip-"));

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  storeDb = await import("../store/db.js");
  storeEntities = await import("../store/entities.js");
  storeDb.getDb();
});

beforeEach(() => {
  const db = storeDb.getDb();
  db.exec(`
    DELETE FROM execution_traces;
    DELETE FROM workflow_entity_events;
    DELETE FROM automation_proposal_entities;
    DELETE FROM entity_relationships;
    DELETE FROM entity_catalog;
    DELETE FROM automation_proposals;
    DELETE FROM workflow_runs;
  `);
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

// ──────────────────────────────────────────────────────────────────────
// Entity linking roundtrip: bidirectional linking
// ──────────────────────────────────────────────────────────────────────

test("entity linking: task → email draft links both source and target directions", () => {
  // Seed the source task
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "link-task-email-1",
    title: "Reply to vendor about pricing",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  });

  // Create an email draft proposal linked to the task
  const proposalId = storeDb.createAutomationProposal({
    kind: "email",
    action: "create_draft",
    title: "Draft vendor pricing reply",
    summary: "Draft reply to vendor.",
    payloadJson: JSON.stringify({ to: "vendor@example.com", subject: "Pricing", body: "Thanks" }),
    sourceWorkflow: "follow-through-loop",
  });

  // Link the source task and a target email entity
  const linkedEntities = storeEntities.linkAutomationProposalEntities(proposalId, [
    {
      type: "task",
      provider: "todoist",
      sourceId: "link-task-email-1",
      title: "Reply to vendor about pricing",
      role: "source",
      metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
    },
    {
      type: "email",
      provider: "outlook",
      sourceId: "draft-email-abc",
      title: "Re: Pricing",
      role: "target",
    },
  ]);

  assert.ok(linkedEntities.length >= 2, "should link at least 2 entities");

  // Verify source direction
  const sourceEntity = linkedEntities.find(e => e.entityRole === "source" && e.entityType === "task");
  assert.ok(sourceEntity, "should have source task entity");
  const sourceKey = JSON.parse(sourceEntity!.sourceKey) as { sourceId?: string };
  assert.equal(sourceKey.sourceId, "link-task-email-1");

  // Verify target direction
  const targetEntity = linkedEntities.find(e => e.entityRole === "target" && e.entityType === "email");
  assert.ok(targetEntity, "should have target email entity");
  const targetKey = JSON.parse(targetEntity!.sourceKey) as { sourceId?: string };
  assert.equal(targetKey.sourceId, "draft-email-abc");

  // Record entity relationships and verify bidirectionality
  const relationshipCount = storeEntities.recordAutomationProposalEntityRelationships(linkedEntities, {
    proposalId,
    createdBy: "proposal",
  });
  assert.ok(relationshipCount >= 1, "should record at least 1 relationship");

  // Verify the relationship connects the task to the email
  const relationships = storeDb.listEntityRelationships({ proposalId });
  assert.ok(relationships.length >= 1, "should have stored entity relationships");

  const originatesRelation = relationships.find(r => r.relationshipType === "originates-from");
  assert.ok(originatesRelation, "should have an originates-from relationship");
  assert.equal(originatesRelation!.fromEntityId, targetEntity!.canonicalId, "email should originate from task");
  assert.equal(originatesRelation!.toEntityId, sourceEntity!.canonicalId, "relationship should point to the source task");
});

test("entity linking: task → note links both source and target directions", () => {
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "link-task-note-1",
    title: "Write meeting recap notes",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  });

  const proposalId = storeDb.createAutomationProposal({
    kind: "notes",
    action: "create_note",
    title: "Meeting recap",
    summary: "Create meeting recap note.",
    payloadJson: JSON.stringify({ content: "# Recap", collection: "projects", title: "Recap" }),
    sourceWorkflow: "follow-through-loop",
  });

  const linkedEntities = storeEntities.linkAutomationProposalEntities(proposalId, [
    {
      type: "task",
      provider: "todoist",
      sourceId: "link-task-note-1",
      title: "Write meeting recap notes",
      role: "source",
      metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
    },
    {
      type: "note",
      provider: "obsidian",
      sourceId: "recap-note-xyz",
      title: "Meeting Recap",
      role: "target",
    },
  ]);

  assert.ok(linkedEntities.length >= 2, "should link at least 2 entities");

  const sourceEntity = linkedEntities.find(e => e.entityRole === "source" && e.entityType === "task");
  assert.ok(sourceEntity, "should have source task entity");

  const targetEntity = linkedEntities.find(e => e.entityRole === "target" && e.entityType === "note");
  assert.ok(targetEntity, "should have target note entity");

  const relationshipCount = storeEntities.recordAutomationProposalEntityRelationships(linkedEntities, {
    proposalId,
    createdBy: "proposal",
  });
  assert.ok(relationshipCount >= 1, "should record at least 1 relationship");

  const relationships = storeDb.listEntityRelationships({ proposalId });
  const originatesRelation = relationships.find(r => r.relationshipType === "originates-from");
  assert.ok(originatesRelation, "should have an originates-from relationship");
  assert.equal(originatesRelation!.fromEntityId, targetEntity!.canonicalId, "note should originate from task");
  assert.equal(originatesRelation!.toEntityId, sourceEntity!.canonicalId, "relationship should point to the source task");
});

test("entity linking: autolink events are recorded for each link direction", () => {
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "autolink-task-1",
    title: "Send follow-up email",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  });

  const runId = storeDb.createWorkflowRun({
    workflowSlug: "follow-through-loop",
    triggerKind: "scheduled",
    scheduledFor: "2026-03-21T08:00:00.000Z",
  });
  storeDb.startWorkflowRun(runId, { startedAt: "2026-03-21T08:00:05.000Z" });

  const proposalId = storeDb.createAutomationProposal({
    kind: "email",
    action: "create_draft",
    title: "Follow-up draft",
    summary: "Draft a follow-up email.",
    payloadJson: JSON.stringify({ to: "team@example.com", subject: "Follow up", body: "Hi" }),
    sourceWorkflow: "follow-through-loop",
    workflowRunId: runId,
  });

  const linkedEntities = storeEntities.linkAutomationProposalEntities(proposalId, [
    {
      type: "task",
      provider: "todoist",
      sourceId: "autolink-task-1",
      title: "Send follow-up email",
      role: "source",
      metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
    },
    {
      type: "email",
      provider: "outlook",
      sourceId: "draft-email-autolink",
      title: "Follow up",
      role: "target",
    },
  ]);

  // Record autolink events
  const autolinkCount = storeEntities.recordAutomationProposalAutolinkEvents(linkedEntities, {
    proposalId,
    workflowRunId: runId,
  });
  assert.ok(autolinkCount >= 1, "should record at least 1 autolink event");

  // Verify autolink events were recorded
  const events = storeDb.listWorkflowEntityEvents({
    workflowRunId: runId,
    eventKinds: ["proposal_autolinked"],
  });
  assert.ok(events.length >= 1, "should have at least 1 proposal_autolinked event");

  // Verify the autolink event payload contains both directions
  const autolinkEvent = events[0];
  assert.ok(autolinkEvent, "should have an autolink event");
  const payload = JSON.parse(autolinkEvent!.payloadJson ?? "{}") as Record<string, unknown>;
  assert.equal(payload.proposalId, proposalId);
  assert.ok(payload.linkedTargetEntityId, "should reference the linked target entity");
  assert.ok(payload.entityRole, "should include the entity role");
  assert.ok(payload.relationshipType, "should include the relationship type");
});

test("entity linking: multiple entities linked to a single proposal are all queryable", () => {
  storeEntities.upsertCanonicalEntity({
    type: "task",
    provider: "todoist",
    sourceId: "multi-link-task",
    title: "Multi-link task",
    metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
  });

  const proposalId = storeDb.createAutomationProposal({
    kind: "email",
    action: "create_draft",
    title: "Multi-link draft",
    summary: "Test multi-entity linking.",
    payloadJson: JSON.stringify({ to: "team@example.com", subject: "Multi", body: "Hi" }),
    sourceWorkflow: "follow-through-loop",
  });

  storeEntities.linkAutomationProposalEntities(proposalId, [
    {
      type: "task",
      provider: "todoist",
      sourceId: "multi-link-task",
      title: "Multi-link task",
      role: "source",
      metadata: { managedBy: "max", scopeClass: "managed", workspaceScope: "microsoft" },
    },
    {
      type: "email",
      provider: "outlook",
      sourceId: "multi-link-email-1",
      title: "Context email",
      role: "context",
    },
    {
      type: "email",
      provider: "outlook",
      sourceId: "multi-link-email-target",
      title: "Target draft",
      role: "target",
    },
  ]);

  const entities = storeDb.listAutomationProposalEntities(proposalId);
  assert.ok(entities.length >= 3, "should have at least 3 linked entities");

  const roles = new Set(entities.map(e => e.entityRole));
  assert.ok(roles.has("source"), "should have source role");
  assert.ok(roles.has("context"), "should have context role");
  assert.ok(roles.has("target"), "should have target role");

  // Each entity should be independently queryable from the catalog
  for (const entity of entities) {
    const catalogRecord = storeDb.getEntityCatalogRecord(entity.canonicalId);
    assert.ok(catalogRecord, `entity ${entity.canonicalId} should exist in catalog`);
    assert.equal(catalogRecord!.entityType, entity.entityType);
  }
});
