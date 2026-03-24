import type Database from "better-sqlite3";
import { getDb } from "../store/db.js";
import type { ConnectionInsight, DiscoveryResult, EntityRef, TopicCluster } from "./types.js";

interface InteractionRow {
  id: number;
  contact_id: number;
  occurred_at: string;
  metadata_json: string | null;
  contact_name: string;
  contact_email: string | null;
  account_id: number | null;
  workstream_ids: string | null;
  workstream_names: string | null;
}

interface EntityCatalogRow {
  canonical_id: string;
  entity_type: "email" | "meeting";
  source_key: string;
  title: string | null;
  summary: string | null;
  metadata_json: string | null;
  created_at: string;
  updated_at: string;
}

interface WorkstreamRow {
  id: number;
  account_id: number | null;
  name: string;
  metadata_json: string | null;
}

interface CommitmentRiskRow {
  contact_id: number;
  contact_name: string;
  priority: "critical" | "high" | "normal" | "low";
  overdue_count: number;
}

interface HealthHistoryRow {
  contact_id: number;
  health_score: number;
  snapshot_date: string;
}

interface ExistingInsightRow {
  insight_type: ConnectionInsight["type"];
  source_entities_json: string;
}

interface EnrichedInteraction {
  id: number;
  contactId: number;
  contactName: string;
  contactEmail: string | null;
  occurredAt: string;
  occurredDate: string;
  topics: string[];
  sourceEntities: EntityRef[];
  workstreamRefs: EntityRef[];
}

interface TopicOccurrence {
  topic: string;
  contacts: Map<number, {
    contactRef: EntityRef;
    workstreams: Map<string, EntityRef>;
    support: Map<string, EntityRef>;
  }>;
  relatedEntities: Map<string, EntityRef>;
}

interface ClusterContext {
  key: string;
  contacts: Map<number, EntityRef>;
  workstreams: Map<string, EntityRef>;
  topics: string[];
  support: Map<string, EntityRef>;
}

const TOPIC_STOPWORDS = new Set([
  "about",
  "agenda",
  "align",
  "and",
  "any",
  "around",
  "backlog",
  "catchup",
  "chat",
  "checkin",
  "connect",
  "daily",
  "discussion",
  "follow",
  "followup",
  "for",
  "from",
  "group",
  "intro",
  "issue",
  "items",
  "meeting",
  "monthly",
  "next",
  "notes",
  "plan",
  "planning",
  "prep",
  "project",
  "quarterly",
  "quick",
  "recap",
  "review",
  "roadmap",
  "session",
  "shared",
  "standup",
  "status",
  "sync",
  "team",
  "the",
  "this",
  "today",
  "tomorrow",
  "touchpoint",
  "update",
  "weekly",
  "with",
  "workstream",
]);

const IDENTIFIER_KEYS = [
  "calendarEventId",
  "eventId",
  "meetingId",
  "messageId",
  "threadId",
  "conversationId",
  "sourceId",
  "sourceKey",
];

const SUBJECT_KEYS = [
  "subject",
  "title",
  "meetingSubject",
  "threadSubject",
  "conversationTopic",
  "topic",
];

export async function discoverConnections(
  cycleRunId: number,
  signal: AbortSignal,
): Promise<DiscoveryResult> {
  const db = getDb();

  throwIfAborted(signal);
  const interactions = loadInteractions(db, 7);

  throwIfAborted(signal);
  const entities = loadRecentEntities(db, 7);
  const entityIndex = buildEntitySupportIndex(entities);

  throwIfAborted(signal);
  const enrichedInteractions = interactions.map((row) => enrichInteraction(row, entityIndex));
  const todayInteractions = enrichedInteractions.filter((row) => row.occurredDate === getTodayIsoDate());
  const recentTopicDates = buildRecentTopicDateIndex(enrichedInteractions);

  throwIfAborted(signal);
  const topicBridgeResult = buildTopicBridgeInsights(todayInteractions, recentTopicDates);

  throwIfAborted(signal);
  const personClusterInsights = buildPersonClusterInsights(enrichedInteractions);

  throwIfAborted(signal);
  const workstreamLinkInsights = buildWorkstreamLinkInsights(db, interactions);

  throwIfAborted(signal);
  const riskInsights = buildRiskInsights(db);

  const insights = [
    ...topicBridgeResult.insights,
    ...personClusterInsights,
    ...workstreamLinkInsights,
    ...riskInsights,
  ];

  throwIfAborted(signal);
  persistInsights(db, cycleRunId, insights, signal);

  return {
    insights,
    topicClusters: topicBridgeResult.topicClusters,
  };
}

function loadInteractions(db: Database.Database, days: number): InteractionRow[] {
  return db.prepare(`
    SELECT
      ci.id,
      ci.contact_id,
      ci.occurred_at,
      ci.metadata_json,
      c.name AS contact_name,
      c.email AS contact_email,
      c.account_id,
      GROUP_CONCAT(DISTINCT CAST(w.id AS TEXT)) AS workstream_ids,
      GROUP_CONCAT(DISTINCT w.name) AS workstream_names
    FROM contact_interactions ci
    JOIN contacts c
      ON c.id = ci.contact_id
    LEFT JOIN workstreams w
      ON w.account_id = c.account_id
     AND w.status = 'active'
    WHERE ci.occurred_at >= datetime('now', ?)
    GROUP BY ci.id, ci.contact_id, ci.occurred_at, ci.metadata_json, c.name, c.email, c.account_id
    ORDER BY ci.occurred_at DESC, ci.id DESC
  `).all(`-${days} days`) as InteractionRow[];
}

function loadRecentEntities(db: Database.Database, days: number): EntityCatalogRow[] {
  return db.prepare(`
    SELECT canonical_id, entity_type, source_key, title, summary, metadata_json, created_at, updated_at
    FROM entity_catalog
    WHERE entity_type IN ('meeting', 'email')
      AND (
        created_at >= datetime('now', ?)
        OR updated_at >= datetime('now', ?)
      )
    ORDER BY updated_at DESC, created_at DESC
  `).all(`-${days} days`, `-${days} days`) as EntityCatalogRow[];
}

function buildEntitySupportIndex(rows: EntityCatalogRow[]): Map<string, {
  ref: EntityRef;
  topics: string[];
}> {
  const index = new Map<string, {
    ref: EntityRef;
    topics: string[];
  }>();

  for (const row of rows) {
    const metadata = parseJsonRecord(row.metadata_json);
    const texts = collectSubjectTexts(metadata, row.title, row.summary);
    const topics = extractTopicKeywords(texts);
    const ref: EntityRef = {
      type: row.entity_type,
      id: row.canonical_id,
      name: row.title ?? undefined,
      content: row.summary ?? undefined,
    };

    const keys = new Set<string>([
      row.canonical_id,
      row.source_key,
      ...collectIdentifiers(metadata),
    ]);

    for (const key of keys) {
      if (!key) {
        continue;
      }
      index.set(key.toLowerCase(), { ref, topics });
    }
  }

  return index;
}

function enrichInteraction(
  row: InteractionRow,
  entityIndex: Map<string, { ref: EntityRef; topics: string[] }>,
): EnrichedInteraction {
  const metadata = parseJsonRecord(row.metadata_json);
  const support = new Map<string, EntityRef>();
  const topicSet = new Set<string>();

  for (const identifier of collectIdentifiers(metadata)) {
    const entity = entityIndex.get(identifier.toLowerCase());
    if (!entity) {
      continue;
    }
    support.set(entity.ref.id, entity.ref);
    for (const topic of entity.topics) {
      topicSet.add(topic);
    }
  }

  for (const topic of extractTopicKeywords(collectSubjectTexts(metadata))) {
    topicSet.add(topic);
  }

  const workstreamRefs = buildWorkstreamRefs(row, metadata);
  return {
    id: row.id,
    contactId: row.contact_id,
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    occurredAt: row.occurred_at,
    occurredDate: toIsoDate(row.occurred_at),
    topics: Array.from(topicSet),
    sourceEntities: Array.from(support.values()),
    workstreamRefs,
  };
}

function buildTopicBridgeInsights(
  interactions: EnrichedInteraction[],
  recentTopicDates: Map<string, Set<string>>,
): {
  insights: ConnectionInsight[];
  topicClusters: TopicCluster[];
} {
  const topics = new Map<string, TopicOccurrence>();

  for (const interaction of interactions) {
    const contactRef: EntityRef = {
      type: "contact",
      id: String(interaction.contactId),
      name: interaction.contactName,
      content: interaction.contactEmail ?? undefined,
    };

    for (const topic of interaction.topics) {
      const occurrence = topics.get(topic) ?? {
        topic,
        contacts: new Map(),
        relatedEntities: new Map(),
      };

      const contactEntry = occurrence.contacts.get(interaction.contactId) ?? {
        contactRef,
        workstreams: new Map<string, EntityRef>(),
        support: new Map<string, EntityRef>(),
      };

      for (const workstream of interaction.workstreamRefs) {
        contactEntry.workstreams.set(`${workstream.type}:${workstream.id}`, workstream);
      }
      for (const entity of interaction.sourceEntities) {
        contactEntry.support.set(`${entity.type}:${entity.id}`, entity);
        occurrence.relatedEntities.set(`${entity.type}:${entity.id}`, entity);
      }

      occurrence.contacts.set(interaction.contactId, contactEntry);
      topics.set(topic, occurrence);
    }
  }

  const insights: ConnectionInsight[] = [];
  const topicClusters: TopicCluster[] = [];
  const emitted = new Set<string>();

  for (const occurrence of topics.values()) {
    const contactEntries = Array.from(occurrence.contacts.values())
      .filter((entry) => entry.workstreams.size > 0);
    const uniqueWorkstreams = new Set(
      contactEntries.flatMap((entry) => Array.from(entry.workstreams.keys())),
    );

    if (contactEntries.length < 2 || uniqueWorkstreams.size < 2) {
      continue;
    }

    topicClusters.push({
      topic: occurrence.topic,
      relatedEntities: Array.from(occurrence.relatedEntities.values()).slice(0, 4),
      confidence: (recentTopicDates.get(occurrence.topic)?.size ?? 0) >= 2 ? 0.8 : 0.6,
    });

    for (let index = 0; index < contactEntries.length; index += 1) {
      const left = contactEntries[index];
      if (!left) {
        continue;
      }

      for (let candidateIndex = index + 1; candidateIndex < contactEntries.length; candidateIndex += 1) {
        const right = contactEntries[candidateIndex];
        if (!right || haveSameWorkstream(left.workstreams, right.workstreams)) {
          continue;
        }

        const contactIds = [left.contactRef.id, right.contactRef.id].sort();
        const dedupeKey = `${occurrence.topic}:${contactIds.join(":")}`;
        if (emitted.has(dedupeKey)) {
          continue;
        }
        emitted.add(dedupeKey);

        const leftWorkstreams = joinNames(left.workstreams.values());
        const rightWorkstreams = joinNames(right.workstreams.values());
        const confidence = (recentTopicDates.get(occurrence.topic)?.size ?? 0) >= 2 ? 0.8 : 0.6;

        insights.push({
          type: "topic_bridge",
          title: `Shared topic bridge: ${titleCase(occurrence.topic)}`,
          description: `${left.contactRef.name ?? "Unknown contact"} and ${right.contactRef.name ?? "Unknown contact"} both engaged on ${occurrence.topic} across ${leftWorkstreams} and ${rightWorkstreams}.`,
          sourceEntities: [
            left.contactRef,
            right.contactRef,
            ...Array.from(occurrence.relatedEntities.values()).slice(0, 2),
          ],
          confidence,
        });
      }
    }
  }

  return { insights, topicClusters };
}

function buildRecentTopicDateIndex(interactions: EnrichedInteraction[]): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();

  for (const interaction of interactions) {
    for (const topic of interaction.topics) {
      const dates = index.get(topic) ?? new Set<string>();
      dates.add(interaction.occurredDate);
      index.set(topic, dates);
    }
  }

  return index;
}

function buildPersonClusterInsights(interactions: EnrichedInteraction[]): ConnectionInsight[] {
  const contexts = new Map<string, ClusterContext>();

  for (const interaction of interactions) {
    const contextKeys = collectContextKeysFromInteraction(interaction);
    const contactRef: EntityRef = {
      type: "contact",
      id: String(interaction.contactId),
      name: interaction.contactName,
      content: interaction.contactEmail ?? undefined,
    };

    for (const key of contextKeys) {
      const context = contexts.get(key) ?? {
        key,
        contacts: new Map<number, EntityRef>(),
        workstreams: new Map<string, EntityRef>(),
        topics: [],
        support: new Map<string, EntityRef>(),
      };
      context.contacts.set(interaction.contactId, contactRef);
      for (const workstream of interaction.workstreamRefs) {
        context.workstreams.set(`${workstream.type}:${workstream.id}`, workstream);
      }
      for (const topic of interaction.topics) {
        context.topics.push(topic);
      }
      for (const entity of interaction.sourceEntities) {
        context.support.set(`${entity.type}:${entity.id}`, entity);
      }
      contexts.set(key, context);
    }
  }

  const pairCounts = new Map<string, number>();
  for (const context of contexts.values()) {
    const contactIds = Array.from(context.contacts.keys()).sort((left, right) => left - right);
    if (contactIds.length < 2) {
      continue;
    }

    for (let index = 0; index < contactIds.length; index += 1) {
      const left = contactIds[index];
      if (left == null) {
        continue;
      }

      for (let candidateIndex = index + 1; candidateIndex < contactIds.length; candidateIndex += 1) {
        const right = contactIds[candidateIndex];
        if (right == null) {
          continue;
        }
        const key = `${left}:${right}`;
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const adjacency = new Map<number, Set<number>>();
  for (const [key, count] of pairCounts.entries()) {
    if (count < 2) {
      continue;
    }
    const [leftText, rightText] = key.split(":");
    const left = Number(leftText);
    const right = Number(rightText);
    if (!Number.isFinite(left) || !Number.isFinite(right)) {
      continue;
    }
    const leftEdges = adjacency.get(left) ?? new Set<number>();
    leftEdges.add(right);
    adjacency.set(left, leftEdges);
    const rightEdges = adjacency.get(right) ?? new Set<number>();
    rightEdges.add(left);
    adjacency.set(right, rightEdges);
  }

  const visited = new Set<number>();
  const insights: ConnectionInsight[] = [];

  for (const contactId of adjacency.keys()) {
    if (visited.has(contactId)) {
      continue;
    }

    const component = new Set<number>();
    const queue = [contactId];
    visited.add(contactId);

    while (queue.length > 0) {
      const current = queue.shift();
      if (current == null) {
        continue;
      }
      component.add(current);
      for (const neighbor of adjacency.get(current) ?? []) {
        if (visited.has(neighbor)) {
          continue;
        }
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }

    if (component.size < 3) {
      continue;
    }

    const relevantContexts = Array.from(contexts.values()).filter((context) => {
      const overlap = Array.from(component.values()).filter((candidate) => context.contacts.has(candidate)).length;
      return overlap >= 3;
    });
    if (relevantContexts.length < 2) {
      continue;
    }

    const workstreams = new Map<string, EntityRef>();
    const contacts = new Map<string, EntityRef>();
    const support = new Map<string, EntityRef>();
    const topicCounts = new Map<string, number>();

    for (const context of relevantContexts) {
      for (const [key, workstream] of context.workstreams.entries()) {
        workstreams.set(key, workstream);
      }
      for (const contact of context.contacts.values()) {
        if (component.has(Number(contact.id))) {
          contacts.set(`${contact.type}:${contact.id}`, contact);
        }
      }
      for (const [key, entity] of context.support.entries()) {
        support.set(key, entity);
      }
      for (const topic of context.topics) {
        topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
      }
    }

    if (workstreams.size < 2) {
      continue;
    }

    const topTopic = selectTopTopic(topicCounts) ?? "shared work";
    const contactList = Array.from(contacts.values());
    const contextCount = relevantContexts.length;
    const confidence = Math.min(0.9, 0.65 + ((contextCount - 2) * 0.05));

    insights.push({
      type: "person_cluster",
      title: `Informal cluster around ${titleCase(topTopic)}`,
      description: `${humanJoin(contactList.map((contact) => contact.name ?? `Contact ${contact.id}`))} consistently co-occurred in ${contextCount} meetings or threads over the past week across ${joinNames(workstreams.values())}.`,
      sourceEntities: [
        ...contactList.slice(0, 4),
        ...Array.from(support.values()).slice(0, 2),
      ],
      confidence,
    });
  }

  return insights;
}

function buildWorkstreamLinkInsights(
  db: Database.Database,
  interactions: InteractionRow[],
): ConnectionInsight[] {
  const workstreams = db.prepare(`
    SELECT id, account_id, name, metadata_json
    FROM workstreams
    WHERE status = 'active'
    ORDER BY id ASC
  `).all() as WorkstreamRow[];
  if (workstreams.length < 2) {
    return [];
  }

  const contactsByWorkstream = new Map<number, Map<number, EntityRef>>();
  const explicitLinksByWorkstream = new Map<number, Set<number>>();
  const contactsByAccount = db.prepare(`
    SELECT id, name, email, account_id
    FROM contacts
    WHERE account_id IS NOT NULL
  `).all() as Array<{ id: number; name: string; email: string | null; account_id: number }>;

  for (const workstream of workstreams) {
    const contacts = new Map<number, EntityRef>();
    for (const contact of contactsByAccount) {
      if (contact.account_id === workstream.account_id) {
        contacts.set(contact.id, {
          type: "contact",
          id: String(contact.id),
          name: contact.name,
          content: contact.email ?? undefined,
        });
      }
    }

    const metadata = parseJsonRecord(workstream.metadata_json);
    for (const contactId of collectNumericValues(metadata, ["contactIds", "stakeholderIds", "ownerIds"])) {
      if (!contacts.has(contactId)) {
        contacts.set(contactId, {
          type: "contact",
          id: String(contactId),
          name: `Contact ${contactId}`,
        });
      }
    }

    for (const interaction of interactions) {
      const interactionMetadata = parseJsonRecord(interaction.metadata_json);
      const namedWorkstreams = new Set(
        collectStringValues(interactionMetadata, ["workstream", "workstreamName", "workstreamNames"])
          .map((value) => value.toLowerCase()),
      );
      if (namedWorkstreams.has(workstream.name.toLowerCase())) {
        contacts.set(interaction.contact_id, {
          type: "contact",
          id: String(interaction.contact_id),
          name: interaction.contact_name,
          content: interaction.contact_email ?? undefined,
        });
      }
    }

    contactsByWorkstream.set(workstream.id, contacts);
    explicitLinksByWorkstream.set(workstream.id, collectRelatedWorkstreamIds(metadata));
  }

  const insights: ConnectionInsight[] = [];
  for (let index = 0; index < workstreams.length; index += 1) {
    const left = workstreams[index];
    if (!left) {
      continue;
    }

    for (let candidateIndex = index + 1; candidateIndex < workstreams.length; candidateIndex += 1) {
      const right = workstreams[candidateIndex];
      if (!right) {
        continue;
      }

      const explicitLeft = explicitLinksByWorkstream.get(left.id) ?? new Set<number>();
      const explicitRight = explicitLinksByWorkstream.get(right.id) ?? new Set<number>();
      if (explicitLeft.has(right.id) || explicitRight.has(left.id)) {
        continue;
      }

      const leftContacts = contactsByWorkstream.get(left.id) ?? new Map<number, EntityRef>();
      const rightContacts = contactsByWorkstream.get(right.id) ?? new Map<number, EntityRef>();
      const sharedContacts = Array.from(leftContacts.entries())
        .filter(([contactId]) => rightContacts.has(contactId))
        .map(([_, contact]) => contact);

      if (sharedContacts.length < 3) {
        continue;
      }

      const confidence = Math.min(0.9, 0.7 + ((sharedContacts.length - 3) * 0.05));
      insights.push({
        type: "workstream_link",
        title: `Potential workstream dependency: ${left.name} ↔ ${right.name}`,
        description: `${left.name} and ${right.name} share ${sharedContacts.length} stakeholders, including ${humanJoin(sharedContacts.slice(0, 3).map((contact) => contact.name ?? `Contact ${contact.id}`))}.`,
        sourceEntities: [
          { type: "workstream", id: String(left.id), name: left.name },
          { type: "workstream", id: String(right.id), name: right.name },
          ...sharedContacts.slice(0, 3),
        ],
        confidence,
      });
    }
  }

  return insights;
}

function buildRiskInsights(db: Database.Database): ConnectionInsight[] {
  db.prepare(`
    UPDATE commitments
    SET status = 'overdue',
        updated_at = CURRENT_TIMESTAMP
    WHERE status = 'open'
      AND deadline IS NOT NULL
      AND deadline < datetime('now')
  `).run();

  const overdueRows = db.prepare(`
    SELECT
      c.id AS contact_id,
      c.name AS contact_name,
      c.priority,
      COUNT(cm.id) AS overdue_count
    FROM commitments cm
    JOIN contacts c
      ON c.id = cm.contact_id
    WHERE cm.status = 'overdue'
    GROUP BY c.id, c.name, c.priority
    HAVING COUNT(cm.id) > 0
    ORDER BY overdue_count DESC, c.name ASC
  `).all() as CommitmentRiskRow[];

  if (overdueRows.length === 0) {
    return [];
  }

  const healthRows = db.prepare(`
    SELECT contact_id, health_score, snapshot_date
    FROM relationship_health_history
    WHERE snapshot_date >= date('now', '-21 days')
    ORDER BY snapshot_date DESC, id DESC
  `).all() as HealthHistoryRow[];
  const historyByContact = groupBy(healthRows, (row) => row.contact_id);

  const insights: ConnectionInsight[] = [];
  for (const row of overdueRows) {
    const history = historyByContact.get(row.contact_id) ?? [];
    if (history.length < 2) {
      continue;
    }

    const latest = history[0];
    const oldest = history[history.length - 1];
    if (!latest || !oldest) {
      continue;
    }

    const delta = latest.health_score - oldest.health_score;
    if (delta > -8) {
      continue;
    }

    const confidence = Math.min(0.92, 0.72 + (Math.abs(delta) / 40) + (row.overdue_count * 0.04));
    insights.push({
      type: "risk",
      title: `Relationship risk with ${row.contact_name}`,
      description: `${row.contact_name}'s health score fell from ${roundScore(oldest.health_score)} to ${roundScore(latest.health_score)} while ${row.overdue_count} commitment${row.overdue_count === 1 ? "" : "s"} remain overdue.`,
      sourceEntities: [
        {
          type: "contact",
          id: String(row.contact_id),
          name: row.contact_name,
        },
        {
          type: "health_history",
          id: `${row.contact_id}:${latest.snapshot_date}`,
          content: `${roundScore(latest.health_score)}`,
        },
        {
          type: "commitment",
          id: `overdue:${row.contact_id}`,
          content: `${row.overdue_count} overdue`,
        },
      ],
      confidence: Math.min(0.99, confidence),
    });
  }

  return insights;
}

function persistInsights(
  db: Database.Database,
  cycleRunId: number,
  insights: ConnectionInsight[],
  signal: AbortSignal,
): void {
  if (insights.length === 0) {
    return;
  }

  const existing = db.prepare(`
    SELECT insight_type, source_entities_json
    FROM connection_insights
    WHERE created_at >= datetime('now', '-14 days')
  `).all() as ExistingInsightRow[];
  const existingByType = new Map<ConnectionInsight["type"], EntityRef[][]>();

  for (const row of existing) {
    const parsed = parseEntityRefs(row.source_entities_json);
    const bucket = existingByType.get(row.insight_type) ?? [];
    bucket.push(parsed);
    existingByType.set(row.insight_type, bucket);
  }

  const insert = db.prepare(`
    INSERT INTO connection_insights (
      insight_type,
      title,
      description,
      source_entities_json,
      confidence,
      cycle_run_id,
      expires_at
    )
    VALUES (?, ?, ?, ?, ?, ?, datetime('now', '+14 days'))
  `);

  const transaction = db.transaction((pending: ConnectionInsight[]) => {
    for (const insight of pending) {
      throwIfAborted(signal);
      const candidateRefs = dedupeEntityRefs(insight.sourceEntities);
      const bucket = existingByType.get(insight.type) ?? [];
      if (bucket.some((existingRefs) => areInsightsSimilar(candidateRefs, existingRefs))) {
        continue;
      }

      insert.run(
        insight.type,
        insight.title,
        insight.description,
        JSON.stringify(candidateRefs),
        insight.confidence,
        cycleRunId,
      );
      bucket.push(candidateRefs);
      existingByType.set(insight.type, bucket);
    }
  });

  transaction(insights);
}

function areInsightsSimilar(candidate: EntityRef[], existing: EntityRef[]): boolean {
  const candidateIds = new Set(candidate.map(toEntityKey));
  const existingIds = new Set(existing.map(toEntityKey));
  const overlap = Array.from(candidateIds).filter((id) => existingIds.has(id)).length;
  const minSize = Math.min(candidateIds.size, existingIds.size);

  if (minSize <= 2) {
    return overlap === minSize;
  }

  return overlap >= Math.max(2, minSize - 1);
}

function collectContextKeysFromInteraction(interaction: EnrichedInteraction): string[] {
  const contextKeys = interaction.sourceEntities.map((entity) => `${entity.type}:${entity.id}`);
  if (contextKeys.length > 0) {
    return contextKeys;
  }
  return interaction.topics.map((topic) => `topic:${topic}`);
}

function buildWorkstreamRefs(row: InteractionRow, metadata: Record<string, unknown>): EntityRef[] {
  const refs = new Map<string, EntityRef>();

  for (const [index, name] of splitCsv(row.workstream_names).entries()) {
    const id = splitCsv(row.workstream_ids)[index] ?? name;
    if (!name) {
      continue;
    }
    refs.set(`workstream:${id}`, {
      type: "workstream",
      id,
      name,
    });
  }

  for (const name of collectStringValues(metadata, ["workstream", "workstreamName", "workstreamNames"])) {
    const normalized = name.trim();
    if (!normalized) {
      continue;
    }
    refs.set(`workstream:${normalized.toLowerCase()}`, {
      type: "workstream",
      id: normalized.toLowerCase(),
      name: normalized,
    });
  }

  return Array.from(refs.values());
}

function haveSameWorkstream(
  left: Map<string, EntityRef>,
  right: Map<string, EntityRef>,
): boolean {
  return Array.from(left.keys()).some((key) => right.has(key));
}

function collectSubjectTexts(
  metadata: Record<string, unknown>,
  title?: string | null,
  summary?: string | null,
): string[] {
  const texts = new Set<string>();
  if (title) {
    texts.add(title);
  }
  if (summary) {
    texts.add(summary);
  }
  for (const value of collectStringValues(metadata, SUBJECT_KEYS)) {
    texts.add(value);
  }
  return Array.from(texts);
}

function collectIdentifiers(metadata: Record<string, unknown>): string[] {
  return collectStringValues(metadata, IDENTIFIER_KEYS)
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

function extractTopicKeywords(texts: string[]): string[] {
  const phrases = new Set<string>();
  const keywords = new Set<string>();

  for (const text of texts) {
    const normalized = normalizeText(text);
    if (!normalized) {
      continue;
    }
    const tokens = normalized
      .split(/\s+/)
      .filter((token) => token.length >= 3 && !TOPIC_STOPWORDS.has(token));

    for (const token of tokens) {
      if (token.length >= 5 || token.length === 3) {
        keywords.add(token);
      }
    }
    for (let index = 0; index < tokens.length - 1; index += 1) {
      const left = tokens[index];
      const right = tokens[index + 1];
      if (!left || !right) {
        continue;
      }
      phrases.add(`${left} ${right}`);
    }
  }

  return Array.from(phrases.values()).slice(0, 5).concat(Array.from(keywords.values()).slice(0, 5));
}

function collectStringValues(metadata: Record<string, unknown>, keys: string[]): string[] {
  const values: string[] = [];
  const wanted = new Set(keys.map((key) => key.toLowerCase()));

  const visit = (value: unknown, key?: string): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item, key);
      }
      return;
    }
    if (typeof value === "string") {
      if (!key || wanted.has(key.toLowerCase())) {
        values.push(value);
      }
      return;
    }
    if (!value || typeof value !== "object") {
      return;
    }

    for (const [nestedKey, nestedValue] of Object.entries(value)) {
      if (wanted.has(nestedKey.toLowerCase())) {
        visit(nestedValue, nestedKey);
        continue;
      }
      visit(nestedValue);
    }
  };

  visit(metadata);
  return values;
}

function collectNumericValues(metadata: Record<string, unknown>, keys: string[]): number[] {
  return collectStringValues(metadata, keys)
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
}

function collectRelatedWorkstreamIds(metadata: Record<string, unknown>): Set<number> {
  return new Set(
    collectNumericValues(metadata, ["relatedWorkstreamIds", "linkedWorkstreamIds", "dependsOnWorkstreamIds"]),
  );
}

function parseEntityRefs(json: string): EntityRef[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isEntityRef);
  } catch {
    return [];
  }
}

function dedupeEntityRefs(entities: EntityRef[]): EntityRef[] {
  const deduped = new Map<string, EntityRef>();
  for (const entity of entities) {
    deduped.set(toEntityKey(entity), entity);
  }
  return Array.from(deduped.values());
}

function toEntityKey(entity: EntityRef): string {
  return `${entity.type}:${entity.id}`;
}

function isEntityRef(value: unknown): value is EntityRef {
  return Boolean(
    value
      && typeof value === "object"
      && "type" in value
      && "id" in value
      && typeof value.type === "string"
      && typeof value.id === "string",
  );
}

function parseJsonRecord(json: string | null): Record<string, unknown> {
  if (!json) {
    return {};
  }

  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function groupBy<T, TKey>(items: T[], keySelector: (item: T) => TKey): Map<TKey, T[]> {
  const grouped = new Map<TKey, T[]>();
  for (const item of items) {
    const key = keySelector(item);
    const bucket = grouped.get(key) ?? [];
    bucket.push(item);
    grouped.set(key, bucket);
  }
  return grouped;
}

function splitCsv(value: string | null): string[] {
  return value?.split(",").map((entry) => entry.trim()).filter((entry) => entry.length > 0) ?? [];
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleCase(value: string): string {
  return value
    .split(" ")
    .map((part) => part ? `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}` : "")
    .join(" ");
}

function humanJoin(values: string[]): string {
  if (values.length <= 1) {
    return values[0] ?? "";
  }
  if (values.length === 2) {
    return `${values[0]} and ${values[1]}`;
  }
  return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
}

function joinNames(values: Iterable<EntityRef>): string {
  return humanJoin(Array.from(values).map((value) => value.name ?? value.id));
}

function selectTopTopic(topicCounts: Map<string, number>): string | undefined {
  return Array.from(topicCounts.entries())
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]?.[0];
}

function roundScore(value: number): number {
  return Math.round(value * 10) / 10;
}

function toIsoDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 10);
  }
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTodayIsoDate(): string {
  const today = new Date();
  const year = today.getFullYear();
  const month = `${today.getMonth() + 1}`.padStart(2, "0");
  const day = `${today.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new Error(typeof signal.reason === "string" ? signal.reason : "Operation aborted.");
  }
}
