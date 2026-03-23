import { createHash } from "crypto";
import { basename, resolve } from "path";
import {
  getAutomationProposal,
  getEntityCatalogRecord,
  linkAutomationProposalEntity,
  listAutomationProposalEntities,
  listAutomationProposals,
  listEntityRelationships,
  type AutomationProposalEntityRecord,
  type AutomationProposalRecord,
  type EntityRelationshipCreatedBy,
  type EntityRelationshipRecord,
  type EntityRelationshipWrite,
  type EntityRelationshipType,
  type EntityCatalogRecord,
  type EntityCatalogType,
  type WorkflowEntityEventKind,
  recordEntityRelationships,
  recordWorkflowEntityEvents,
  updateAutomationProposalDedupFields,
  upsertEntityCatalogRecord,
} from "./db.js";
import { recordRecall } from "../memory/recall-tracker.js";

export type EntityMetadataValue = string | number | boolean | null;
export type EntityMetadata = Record<string, EntityMetadataValue>;

export interface CanonicalEntityDescriptor {
  type: EntityCatalogType;
  canonicalId?: string;
  provider?: string;
  sourceId?: string;
  conversationId?: string;
  threadId?: string;
  from?: string;
  receivedAt?: string;
  path?: string;
  url?: string;
  projectId?: string;
  dueDate?: string;
  startAt?: string;
  endAt?: string;
  organizer?: string;
  title?: string;
  summary?: string;
  content?: string;
  fingerprint?: string;
  metadata?: EntityMetadata;
  role?: string;
}

export interface LinkAutomationProposalEntitiesOptions {
  workflowRunId?: number;
  workflowEntityEventKind?: WorkflowEntityEventKind;
  workflowEntityEventPayload?: Record<string, unknown>;
}

export interface ResolvedAutomationProposalEntity {
  record: EntityCatalogRecord;
  entityRole: string;
}

export interface RelationshipEntityReference {
  canonicalId: string;
  entityRole: string;
}

export type EntityTimelineEntityType = EntityCatalogType | "proposal";

export interface EntityTimelineEntry {
  canonicalId: string;
  entityType: EntityTimelineEntityType;
  title: string;
  relationship: string;
  timestamp: string;
}

interface BuiltAutomationProposalRelationship {
  relationship: EntityRelationshipWrite;
  contextEntity: AutomationProposalEntityRecord;
  targetEntity: AutomationProposalEntityRecord;
}

interface NormalizedCanonicalEntity {
  canonicalId: string;
  entityType: EntityCatalogType;
  sourceSystem: string;
  sourceKey: string;
  title?: string;
  summary?: string;
  fingerprint?: string;
  metadataJson?: string;
}

const CANONICAL_ENTITY_VERSION = "v1";
const DEFAULT_PROVIDER_BY_TYPE: Record<EntityCatalogType, string> = {
  email: "outlook",
  task: "todoist",
  meeting: "outlook-calendar",
  note: "obsidian",
  document: "filesystem",
};

export function deriveCanonicalEntityId(entity: CanonicalEntityDescriptor): string {
  const canonicalId = normalizeDisplayText(entity.canonicalId);
  if (canonicalId) {
    return canonicalId;
  }
  return normalizeCanonicalEntity(entity).canonicalId;
}

export function createEntityFingerprint(...parts: Array<string | null | undefined>): string | undefined {
  const normalized = parts
    .map((part) => normalizeDisplayText(part))
    .filter((part): part is string => !!part);
  if (normalized.length === 0) {
    return undefined;
  }
  return hashValue(normalized.join("\n\n"));
}

export function upsertCanonicalEntity(entity: CanonicalEntityDescriptor): EntityCatalogRecord {
  const canonicalId = normalizeDisplayText(entity.canonicalId);
  if (canonicalId) {
    const existing = getEntityCatalogRecord(canonicalId);
    if (!existing) {
      throw new Error(`Unknown canonical entity id \`${canonicalId}\`.`);
    }
    if (existing.entityType !== entity.type) {
      throw new Error(
        `Canonical entity \`${canonicalId}\` is type \`${existing.entityType}\`, not \`${entity.type}\`.`,
      );
    }
    return existing;
  }

  const normalized = normalizeCanonicalEntity(entity);
  return upsertEntityCatalogRecord({
    canonicalId: normalized.canonicalId,
    entityType: normalized.entityType,
    sourceSystem: normalized.sourceSystem,
    sourceKey: normalized.sourceKey,
    title: normalized.title,
    summary: normalized.summary,
    fingerprint: normalized.fingerprint,
    metadataJson: normalized.metadataJson,
  });
}

export function updateEntityCatalogMetadata(canonicalId: string, patch: Record<string, unknown>): void {
  const existing = getEntityCatalogRecord(canonicalId);
  if (!existing) return;

  const currentMetadata: Record<string, unknown> = existing.metadataJson
    ? JSON.parse(existing.metadataJson) as Record<string, unknown>
    : {};
  const merged = { ...currentMetadata, ...patch };

  upsertEntityCatalogRecord({
    canonicalId: existing.canonicalId,
    entityType: existing.entityType,
    sourceSystem: existing.sourceSystem,
    sourceKey: existing.sourceKey,
    title: existing.title ?? undefined,
    summary: existing.summary ?? undefined,
    fingerprint: existing.fingerprint ?? undefined,
    metadataJson: JSON.stringify(merged),
  });
}

export function linkAutomationProposalEntities(
  proposalId: number,
  entities: CanonicalEntityDescriptor[],
  options: LinkAutomationProposalEntitiesOptions = {},
): AutomationProposalEntityRecord[] {
  const resolvedEntities = resolveAutomationProposalEntities(entities);
  for (const entity of resolvedEntities) {
    linkAutomationProposalEntity({
      proposalId,
      canonicalEntityId: entity.record.canonicalId,
      entityRole: entity.entityRole,
    });
  }
  const linkedEntities = listAutomationProposalEntities(proposalId);
  syncAutomationProposalEntitySummary(proposalId, linkedEntities);
  if (options.workflowEntityEventKind) {
    const eventKind = options.workflowEntityEventKind;
    recordWorkflowEntityEvents(linkedEntities.map((entity) => ({
      workflowRunId: options.workflowRunId,
      canonicalEntityId: entity.canonicalId,
      eventKind,
      payload: {
        proposalId,
        ...(options.workflowEntityEventPayload ?? {}),
        entityRole: entity.entityRole,
      },
    })));
  }
  return linkedEntities;
}

function syncAutomationProposalEntitySummary(
  proposalId: number,
  entities: AutomationProposalEntityRecord[],
): void {
  const proposal = getAutomationProposal(proposalId);
  if (!proposal) {
    return;
  }

  const linkedEntityIds = Array.from(new Set(entities.map((entity) => entity.canonicalId))).sort();
  updateAutomationProposalDedupFields({
    id: proposalId,
    primaryEntityId: selectPrimaryEntityId(entities),
    linkedEntityIdsJson: linkedEntityIds.length > 0 ? JSON.stringify(linkedEntityIds) : null,
    dedupKey: proposal.dedupKey,
  });
}

export function resolveAutomationProposalEntities(
  entities: CanonicalEntityDescriptor[],
): ResolvedAutomationProposalEntity[] {
  const resolved: ResolvedAutomationProposalEntity[] = [];
  const seen = new Set<string>();
  for (const entity of entities) {
    const record = upsertCanonicalEntity(entity);
    const entityRole = normalizeRole(entity.role);
    const dedupeKey = `${record.canonicalId}\u0000${entityRole}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    resolved.push({ record, entityRole });
  }
  return resolved;
}

export function buildEntityRelationshipKey(args: {
  fromEntityId: string;
  relationshipType: EntityRelationshipType;
  toEntityId: string;
  proposalId?: number | null;
}): string {
  const proposalScope = typeof args.proposalId === "number" && args.proposalId > 0
    ? String(args.proposalId)
    : "none";
  return `${args.fromEntityId}|${args.relationshipType}|${args.toEntityId}|${proposalScope}`;
}

export function recordAutomationProposalEntityRelationships(
  entities: AutomationProposalEntityRecord[],
  options: {
    proposalId: number;
    workflowRunId?: number;
    createdBy: EntityRelationshipCreatedBy;
  },
): number {
  return recordEntityRelationships(
    buildAutomationProposalEntityRelationships(entities, options)
      .map((relationship) => relationship.relationship),
  );
}

export function recordAutomationProposalAutolinkEvents(
  entities: AutomationProposalEntityRecord[],
  options: {
    proposalId: number;
    workflowRunId?: number;
    payload?: Record<string, unknown>;
  },
): number {
  if (typeof options.workflowRunId !== "number" || !Number.isInteger(options.workflowRunId) || options.workflowRunId <= 0) {
    return 0;
  }

  const relationships = buildAutomationProposalEntityRelationships(entities, {
    proposalId: options.proposalId,
    workflowRunId: options.workflowRunId,
    createdBy: "workflow",
  });
  if (relationships.length === 0) {
    return 0;
  }

  return recordWorkflowEntityEvents(relationships.map(({ relationship, contextEntity, targetEntity }) => ({
    workflowRunId: options.workflowRunId,
    canonicalEntityId: contextEntity.canonicalId,
    eventKind: "proposal_autolinked",
    payload: {
      proposalId: options.proposalId,
      ...(options.payload ?? {}),
      entityRole: contextEntity.entityRole,
      relationshipType: relationship.relationshipType,
      linkedTargetEntityId: targetEntity.canonicalId,
      linkedTargetEntityType: targetEntity.entityType,
      linkedTargetEntityRole: targetEntity.entityRole,
    },
  })));
}

export function recordTaskTargetAutolinkEvents(
  targetTaskCanonicalId: string,
  entities: RelationshipEntityReference[],
  options: {
    workflowRunId?: number;
    payload?: Record<string, unknown>;
  },
): number {
  if (typeof options.workflowRunId !== "number" || !Number.isInteger(options.workflowRunId) || options.workflowRunId <= 0) {
    return 0;
  }

  const normalizedTargetId = normalizeDisplayText(targetTaskCanonicalId);
  if (!normalizedTargetId) {
    return 0;
  }

  const relevantEntities = entities.filter((entity) => entity.entityRole !== "target");
  if (relevantEntities.length === 0) {
    return 0;
  }

  return recordWorkflowEntityEvents(relevantEntities.map((entity) => ({
    workflowRunId: options.workflowRunId,
    canonicalEntityId: entity.canonicalId,
    eventKind: "proposal_autolinked" as const,
    payload: {
      ...(options.payload ?? {}),
      entityRole: entity.entityRole,
      relationshipType: entity.entityRole === "source" ? "originates-from" : "supports",
      linkedTargetEntityId: normalizedTargetId,
      linkedTargetEntityType: "task",
      linkedTargetEntityRole: "target",
    },
  })));
}

export function recordCreatedFromProposalRelationships(
  createdEntityId: string,
  proposalId: number,
  sourceEntities: Array<{ canonicalId: string }>,
  options: { workflowRunId?: number | null } = {},
): number {
  if (sourceEntities.length === 0) return 0;

  const relationships: EntityRelationshipWrite[] = sourceEntities.map((source) => ({
    relationKey: buildEntityRelationshipKey({
      fromEntityId: createdEntityId,
      relationshipType: "created-from-proposal",
      toEntityId: source.canonicalId,
      proposalId,
    }),
    fromEntityId: createdEntityId,
    relationshipType: "created-from-proposal" as const,
    toEntityId: source.canonicalId,
    proposalId,
    workflowRunId: options.workflowRunId,
    createdBy: "mutation" as const,
  }));

  return recordEntityRelationships(relationships);
}

function buildAutomationProposalEntityRelationships(
  entities: AutomationProposalEntityRecord[],
  options: {
    proposalId: number;
    workflowRunId?: number;
    createdBy: EntityRelationshipCreatedBy;
  },
): BuiltAutomationProposalRelationship[] {
  const targetEntities = entities.filter((entity) => entity.entityRole === "target");
  if (targetEntities.length === 0) {
    return [];
  }

  const sourceEntities = entities.filter((entity) => entity.entityRole === "source");
  const supportingEntities = entities.filter((entity) => entity.entityRole !== "target" && entity.entityRole !== "source");
  const relationships: BuiltAutomationProposalRelationship[] = [];

  for (const target of targetEntities) {
    for (const source of sourceEntities) {
      relationships.push({
        contextEntity: source,
        targetEntity: target,
        relationship: {
          relationKey: buildEntityRelationshipKey({
            fromEntityId: target.canonicalId,
            relationshipType: "originates-from",
            toEntityId: source.canonicalId,
            proposalId: options.proposalId,
          }),
          fromEntityId: target.canonicalId,
          relationshipType: "originates-from" as const,
          toEntityId: source.canonicalId,
          workflowRunId: options.workflowRunId,
          proposalId: options.proposalId,
          createdBy: options.createdBy,
          metadata: {
            sourceRole: source.entityRole,
            targetRole: target.entityRole,
          },
        },
      });
    }

    for (const supporting of supportingEntities) {
      relationships.push({
        contextEntity: supporting,
        targetEntity: target,
        relationship: {
          relationKey: buildEntityRelationshipKey({
            fromEntityId: supporting.canonicalId,
            relationshipType: "supports",
            toEntityId: target.canonicalId,
            proposalId: options.proposalId,
          }),
          fromEntityId: supporting.canonicalId,
          relationshipType: "supports" as const,
          toEntityId: target.canonicalId,
          workflowRunId: options.workflowRunId,
          proposalId: options.proposalId,
          createdBy: options.createdBy,
          metadata: {
            sourceRole: supporting.entityRole,
            targetRole: target.entityRole,
          },
        },
      });
    }
  }

  return relationships;
}

export function recordTaskTargetEntityRelationships(
  targetTaskCanonicalId: string,
  entities: RelationshipEntityReference[],
  options: {
    proposalId?: number | null;
    workflowRunId?: number;
    createdBy: EntityRelationshipCreatedBy;
    metadata?: Record<string, unknown>;
  },
): number {
  const normalizedTargetId = normalizeDisplayText(targetTaskCanonicalId);
  if (!normalizedTargetId) {
    return 0;
  }

  const sourceEntities = entities.filter((entity) => entity.entityRole === "source");
  const supportingEntities = entities.filter(
    (entity) => entity.entityRole !== "target" && entity.entityRole !== "source",
  );
  const relationships = [];

  for (const source of sourceEntities) {
    relationships.push({
      relationKey: buildEntityRelationshipKey({
        fromEntityId: normalizedTargetId,
        relationshipType: "originates-from",
        toEntityId: source.canonicalId,
        proposalId: options.proposalId,
      }),
      fromEntityId: normalizedTargetId,
      relationshipType: "originates-from" as const,
      toEntityId: source.canonicalId,
      workflowRunId: options.workflowRunId,
      proposalId: options.proposalId,
      createdBy: options.createdBy,
      metadata: {
        sourceRole: source.entityRole,
        targetRole: "target",
        ...options.metadata,
      },
    });
  }

  for (const supporting of supportingEntities) {
    relationships.push({
      relationKey: buildEntityRelationshipKey({
        fromEntityId: supporting.canonicalId,
        relationshipType: "supports",
        toEntityId: normalizedTargetId,
        proposalId: options.proposalId,
      }),
      fromEntityId: supporting.canonicalId,
      relationshipType: "supports" as const,
      toEntityId: normalizedTargetId,
      workflowRunId: options.workflowRunId,
      proposalId: options.proposalId,
      createdBy: options.createdBy,
      metadata: {
        sourceRole: supporting.entityRole,
        targetRole: "target",
        ...options.metadata,
      },
    });
  }

  return recordEntityRelationships(relationships);
}

export function resolveShownItemKey(args: {
  itemKey: string;
  entity?: CanonicalEntityDescriptor;
}): { itemKey: string; canonicalEntityId?: string } {
  const itemKey = args.itemKey.trim();
  if (!args.entity) {
    return { itemKey };
  }
  const record = upsertCanonicalEntity(args.entity);
  return {
    itemKey: record.canonicalId,
    canonicalEntityId: record.canonicalId,
  };
}

export function getEntityTimeline(canonicalId: string): EntityTimelineEntry[] {
  const normalizedCanonicalId = normalizeDisplayText(canonicalId);
  if (!normalizedCanonicalId || !getEntityCatalogRecord(normalizedCanonicalId)) {
    return [];
  }

  recordRecall("entity", normalizedCanonicalId, "entity-timeline");

  const entries = new Map<string, EntityTimelineEntry>();
  const directRelationships = [
    ...listEntityRelationships({ fromEntityId: normalizedCanonicalId, limit: 250 }),
    ...listEntityRelationships({ toEntityId: normalizedCanonicalId, limit: 250 }),
  ];

  for (const relationship of directRelationships) {
    const relatedEntityId = relationship.fromEntityId === normalizedCanonicalId
      ? relationship.toEntityId
      : relationship.fromEntityId;
    const relatedEntity = getEntityCatalogRecord(relatedEntityId);
    if (!relatedEntity) {
      continue;
    }

    const direction = relationship.fromEntityId === normalizedCanonicalId ? "outgoing" : "incoming";
    addTimelineEntry(entries, {
      canonicalId: relatedEntity.canonicalId,
      entityType: relatedEntity.entityType,
      title: getEntityTimelineTitle(relatedEntity),
      relationship: describeTimelineRelationship(relationship.relationshipType, direction),
      timestamp: getEntityTimelineTimestamp(relatedEntity, relationship.createdAt),
    });
  }

  const proposalsById = new Map<number, AutomationProposalRecord>();
  for (const relationship of directRelationships) {
    if (typeof relationship.proposalId === "number" && relationship.proposalId > 0) {
      const proposal = getAutomationProposal(relationship.proposalId);
      if (proposal) {
        proposalsById.set(proposal.id, proposal);
      }
    }
  }

  for (const proposal of listAutomationProposals(undefined, 500)) {
    if (isProposalLinkedToEntity(proposal, normalizedCanonicalId)) {
      proposalsById.set(proposal.id, proposal);
    }
  }

  for (const proposal of proposalsById.values()) {
    addTimelineEntry(entries, {
      canonicalId: `proposal:${proposal.id}`,
      entityType: "proposal",
      title: proposal.title,
      relationship: "linked-proposal",
      timestamp: proposal.createdAt,
    });
  }

  return Array.from(entries.values()).sort(compareTimelineEntries);
}

function normalizeCanonicalEntity(entity: CanonicalEntityDescriptor): NormalizedCanonicalEntity {
  const sourceSystem = (normalizeDisplayText(entity.provider) ?? DEFAULT_PROVIDER_BY_TYPE[entity.type]).toLowerCase();
  const sourceIdentity = buildSourceIdentity(entity, sourceSystem);
  const sourceKey = stableStringify(sourceIdentity);
  const canonicalId = `${entity.type}:${CANONICAL_ENTITY_VERSION}:${hashValue(sourceKey)}`;
  const title = deriveEntityTitle(entity);
  const summary = normalizeDisplayText(entity.summary);
  const fingerprint = normalizeDisplayText(entity.fingerprint)
    ?? createEntityFingerprint(entity.content, entity.summary, entity.title);
  const metadataJson = buildMetadataJson(entity, sourceSystem);

  return {
    canonicalId,
    entityType: entity.type,
    sourceSystem,
    sourceKey,
    title: title ?? undefined,
    summary: summary ?? undefined,
    fingerprint: fingerprint ?? undefined,
    metadataJson,
  };
}

function buildSourceIdentity(
  entity: CanonicalEntityDescriptor,
  sourceSystem: string,
): Record<string, string> {
  switch (entity.type) {
    case "email":
      return buildEmailIdentity(entity, sourceSystem);
    case "task":
      return buildTaskIdentity(entity, sourceSystem);
    case "meeting":
      return buildMeetingIdentity(entity, sourceSystem);
    case "note":
      return buildPathIdentity(entity, sourceSystem, "Note");
    case "document":
      return buildPathIdentity(entity, sourceSystem, "Document");
  }
}

function buildEmailIdentity(
  entity: CanonicalEntityDescriptor,
  sourceSystem: string,
): Record<string, string> {
  const sourceId = normalizeOpaqueToken(entity.sourceId);
  if (sourceId) {
    return compactIdentity({
      provider: sourceSystem,
      sourceId,
      conversationId: normalizeOpaqueToken(entity.conversationId),
      threadId: normalizeOpaqueToken(entity.threadId),
    });
  }

  const from = normalizeEmailAddress(entity.from);
  const subject = normalizeIdentityText(entity.title);
  const receivedAt = normalizeDateTime(entity.receivedAt);
  if (from && subject && receivedAt) {
    return compactIdentity({
      provider: sourceSystem,
      from,
      subject,
      receivedAt,
    });
  }

  throw new Error("Email entities require `source_id` or `from` + `title` + `received_at`.");
}

function buildTaskIdentity(
  entity: CanonicalEntityDescriptor,
  sourceSystem: string,
): Record<string, string> {
  const sourceId = normalizeOpaqueToken(entity.sourceId);
  if (sourceId) {
    return compactIdentity({
      provider: sourceSystem,
      sourceId,
    });
  }

  const title = normalizeIdentityText(entity.title);
  if (title) {
    return compactIdentity({
      provider: sourceSystem,
      title,
      projectId: normalizeOpaqueToken(entity.projectId),
      dueDate: normalizeDate(entity.dueDate),
    });
  }

  throw new Error("Task entities require `source_id` or at least a stable `title`.");
}

function buildMeetingIdentity(
  entity: CanonicalEntityDescriptor,
  sourceSystem: string,
): Record<string, string> {
  const sourceId = normalizeOpaqueToken(entity.sourceId);
  if (sourceId) {
    return compactIdentity({
      provider: sourceSystem,
      sourceId,
    });
  }

  const title = normalizeIdentityText(entity.title);
  const startAt = normalizeDateTime(entity.startAt);
  if (title && startAt) {
    return compactIdentity({
      provider: sourceSystem,
      title,
      startAt,
      organizer: normalizeEmailAddress(entity.organizer),
      endAt: normalizeDateTime(entity.endAt),
    });
  }

  throw new Error("Meeting entities require `source_id` or at least `title` + `start_at`.");
}

function buildPathIdentity(
  entity: CanonicalEntityDescriptor,
  sourceSystem: string,
  label: "Note" | "Document",
): Record<string, string> {
  const normalizedPath = normalizePath(entity.path);
  if (normalizedPath) {
    return compactIdentity({
      provider: sourceSystem,
      path: normalizedPath,
    });
  }

  const normalizedUrl = normalizeUrl(entity.url);
  if (normalizedUrl) {
    return compactIdentity({
      provider: sourceSystem,
      url: normalizedUrl,
    });
  }

  const sourceId = normalizeOpaqueToken(entity.sourceId);
  if (sourceId) {
    return compactIdentity({
      provider: sourceSystem,
      sourceId,
    });
  }

  throw new Error(`${label} entities require \`path\`, \`url\`, or \`source_id\`.`);
}

function buildMetadataJson(
  entity: CanonicalEntityDescriptor,
  sourceSystem: string,
): string | undefined {
  const metadata = compactMetadata({
    provider: sourceSystem,
    sourceId: normalizeOpaqueToken(entity.sourceId),
    conversationId: normalizeOpaqueToken(entity.conversationId),
    threadId: normalizeOpaqueToken(entity.threadId),
    from: normalizeEmailAddress(entity.from),
    receivedAt: normalizeDateTime(entity.receivedAt),
    path: normalizePath(entity.path),
    url: normalizeUrl(entity.url),
    projectId: normalizeOpaqueToken(entity.projectId),
    dueDate: normalizeDate(entity.dueDate),
    startAt: normalizeDateTime(entity.startAt),
    endAt: normalizeDateTime(entity.endAt),
    organizer: normalizeEmailAddress(entity.organizer),
    ...entity.metadata,
  });

  return Object.keys(metadata).length > 0 ? stableStringify(metadata) : undefined;
}

function compactIdentity(values: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).filter((entry): entry is [string, string] => !!entry[1]),
  );
}

function compactMetadata(values: Record<string, EntityMetadataValue | undefined>): EntityMetadata {
  return Object.fromEntries(
    Object.entries(values).filter((entry): entry is [string, EntityMetadataValue] => entry[1] !== undefined),
  );
}

function deriveEntityTitle(entity: CanonicalEntityDescriptor): string | undefined {
  const title = normalizeDisplayText(entity.title);
  if (title) {
    return title;
  }

  const path = normalizeDisplayText(entity.path);
  if (path && (entity.type === "note" || entity.type === "document")) {
    return basename(path);
  }

  return undefined;
}

function normalizeRole(value: string | undefined): string {
  const normalized = normalizeDisplayText(value)?.toLowerCase();
  return normalized && normalized.length > 0 ? normalized : "related";
}

function addTimelineEntry(
  entries: Map<string, EntityTimelineEntry>,
  entry: EntityTimelineEntry,
): void {
  const key = `${entry.entityType}\u0000${entry.canonicalId}\u0000${entry.relationship}`;
  const existing = entries.get(key);
  if (!existing || compareTimelineEntries(entry, existing) < 0) {
    entries.set(key, entry);
  }
}

function compareTimelineEntries(left: EntityTimelineEntry, right: EntityTimelineEntry): number {
  const timeDelta = getComparableTimestamp(right.timestamp) - getComparableTimestamp(left.timestamp);
  if (timeDelta !== 0) {
    return timeDelta;
  }
  return left.title.localeCompare(right.title);
}

function getComparableTimestamp(timestamp: string): number {
  const parsed = Date.parse(timestamp);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function getEntityTimelineTitle(record: EntityCatalogRecord): string {
  return normalizeDisplayText(record.title)
    ?? normalizeDisplayText(record.summary)
    ?? record.canonicalId;
}

function getEntityTimelineTimestamp(record: EntityCatalogRecord, fallbackTimestamp: string): string {
  const metadata = parseEntityMetadata(record.metadataJson);
  switch (record.entityType) {
    case "email":
      return readMetadataString(metadata.receivedAt) ?? fallbackTimestamp;
    case "meeting":
      return readMetadataString(metadata.startAt) ?? readMetadataString(metadata.endAt) ?? fallbackTimestamp;
    default:
      return record.updatedAt || record.createdAt || fallbackTimestamp;
  }
}

function describeTimelineRelationship(
  relationshipType: EntityRelationshipType,
  direction: "incoming" | "outgoing",
): string {
  switch (relationshipType) {
    case "originates-from":
      return direction === "outgoing" ? "originates-from" : "originated";
    case "supports":
      return direction === "outgoing" ? "supports" : "supported-by";
    case "created-from-proposal":
      return direction === "outgoing" ? "created-from-proposal" : "spawned";
    case "duplicates":
      return direction === "outgoing" ? "duplicates" : "duplicated-by";
    case "supersedes":
      return direction === "outgoing" ? "supersedes" : "superseded-by";
  }
}

function isProposalLinkedToEntity(proposal: AutomationProposalRecord, canonicalId: string): boolean {
  if (proposal.primaryEntityId === canonicalId) {
    return true;
  }

  if (!proposal.linkedEntityIdsJson) {
    return false;
  }

  try {
    const linkedIds = JSON.parse(proposal.linkedEntityIdsJson) as unknown;
    return Array.isArray(linkedIds) && linkedIds.includes(canonicalId);
  } catch {
    return false;
  }
}

function parseEntityMetadata(metadataJson: string | undefined | null): Record<string, unknown> {
  if (!metadataJson) {
    return {};
  }

  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function readMetadataString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function selectPrimaryEntityId(entities: AutomationProposalEntityRecord[]): string | null {
  if (entities.length === 0) {
    return null;
  }

  const sorted = [...entities].sort((left, right) => {
    const roleDelta = getEntityRolePriority(left.entityRole) - getEntityRolePriority(right.entityRole);
    if (roleDelta !== 0) {
      return roleDelta;
    }
    return left.canonicalId.localeCompare(right.canonicalId);
  });
  return sorted[0]?.canonicalId ?? null;
}

function getEntityRolePriority(role: string): number {
  switch (normalizeRole(role)) {
    case "source":
      return 0;
    case "target":
      return 1;
    default:
      return 2;
  }
}

function normalizeDisplayText(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeIdentityText(value: string | undefined | null): string | undefined {
  const normalized = value?.trim().replace(/\s+/g, " ").toLowerCase();
  return normalized ? normalized : undefined;
}

function normalizeOpaqueToken(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeEmailAddress(value: string | undefined | null): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized ? normalized : undefined;
}

function normalizeDate(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return trimmed;
}

function normalizeDateTime(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
}

function normalizePath(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  const resolved = resolve(trimmed).replace(/[\\/]+/g, "/");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function normalizeUrl(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  try {
    const parsed = new URL(trimmed);
    parsed.protocol = parsed.protocol.toLowerCase();
    parsed.hostname = parsed.hostname.toLowerCase();
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

function hashValue(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`).join(",")}}`;
}
