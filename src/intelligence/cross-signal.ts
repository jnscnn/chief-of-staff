import type Database from "better-sqlite3";
import type { CalendarEvent } from "../graph/calendar.js";
import { getCachedCalendarEvents } from "../graph/calendar.js";
import { getCachedMailMessages } from "../graph/mail.js";
import type { ConnectionInsight, EntityRef } from "../overnight/types.js";
import { getDb, listAutomationProposals } from "../store/db.js";
import { getCommitments, type CommitmentRecord } from "../store/stakeholder-memory.js";
import { getContacts, getWorkstreams, type ContactRecord, type WorkstreamRecord } from "../store/work-context.js";
import { listHealthSnapshots, type HealthSnapshotRecord } from "./workstream-health.js";

type RiskSeverity = 1 | 2 | 3 | 4 | 5;

interface RiskCandidate {
  description: string;
  sourceEntities: EntityRef[];
  dueAt?: string;
  signalStrength: number;
}

interface RiskPatternDefinition {
  id: string;
  name: string;
  baseSeverity: RiskSeverity;
  timeHorizonDays: number;
  evaluate: (db: Database.Database) => RiskCandidate[];
}

interface ExistingRiskRow {
  title: string;
  source_entities_json: string;
}

interface ContactHealthLike extends ContactRecord {
  health_score?: number | null;
  staleness_threshold_days?: number | null;
}

interface CompoundRisk extends ConnectionInsight {
  patternId: string;
  severity: RiskSeverity;
  urgencyScore: number;
  expiresAt: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function startOfToday(): Date {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate());
}

function daysUntil(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }

  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return null;
  }

  return Math.ceil((timestamp - Date.now()) / (24 * 60 * 60 * 1000));
}

function hoursUntil(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }

  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return null;
  }

  return (timestamp - Date.now()) / (60 * 60 * 1000);
}

function daysSince(value: string | null | undefined): number {
  if (!value) {
    return 365;
  }

  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return 365;
  }

  return Math.max(0, Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000)));
}

function toEntityKey(entity: EntityRef): string {
  return `${entity.type}:${entity.id}`;
}

function dedupeEntityRefs(entities: EntityRef[]): EntityRef[] {
  const deduped = new Map<string, EntityRef>();
  for (const entity of entities) {
    deduped.set(toEntityKey(entity), entity);
  }
  return Array.from(deduped.values());
}

function parseEntityRefs(json: string): EntityRef[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((entity): entity is EntityRef =>
      !!entity && typeof entity === "object" && typeof (entity as EntityRef).type === "string" && typeof (entity as EntityRef).id === "string"
    );
  } catch {
    return [];
  }
}

function overlapRatio(left: EntityRef[], right: EntityRef[]): number {
  const leftKeys = new Set(left.map(toEntityKey));
  const rightKeys = new Set(right.map(toEntityKey));
  const overlap = Array.from(leftKeys).filter((key) => rightKeys.has(key)).length;
  return overlap / Math.max(Math.min(leftKeys.size, rightKeys.size), 1);
}

function getTimeProximityMultiplier(target: string | undefined, horizonDays: number): number {
  if (!target) {
    return horizonDays <= 7 ? 1.0 : 0.7;
  }

  const hours = hoursUntil(target);
  if (hours == null) {
    return 1.0;
  }
  if (hours <= 24) {
    return 1.5;
  }
  if (hours <= 48) {
    return 1.3;
  }
  if (hours <= 24 * 7) {
    return 1.0;
  }
  return 0.7;
}

function getContactMapByEmail(): Map<string, ContactHealthLike> {
  const contacts = getContacts({ limit: 1000 }) as ContactHealthLike[];
  const map = new Map<string, ContactHealthLike>();
  for (const contact of contacts) {
    if (contact.email) {
      map.set(contact.email.toLowerCase(), contact);
    }
  }
  return map;
}

function isImportantMeeting(event: CalendarEvent, contactMap: Map<string, ContactHealthLike>): boolean {
  if ((event.attendees?.length ?? 0) >= 4) {
    return true;
  }

  return (event.attendees ?? []).some((attendee) => {
    const contact = contactMap.get(attendee.email.toLowerCase());
    return contact?.priority === "critical" || contact?.priority === "high";
  });
}

function hasPrepForMeeting(db: Database.Database, event: CalendarEvent): boolean {
  const row = db.prepare(`
    SELECT 1
    FROM tomorrow_prep
    WHERE meeting_id = ?
       OR (meeting_subject = ? AND prep_date = date(?))
    LIMIT 1
  `).get(event.id, event.subject, event.start) as { 1: number } | undefined;

  return Boolean(row);
}

function findOpenCommitmentsForContacts(contactIds: number[]): CommitmentRecord[] {
  const openCommitments: CommitmentRecord[] = [];
  for (const contactId of contactIds) {
    openCommitments.push(
      ...getCommitments({ contact_id: contactId, status: "open", limit: 100 }),
      ...getCommitments({ contact_id: contactId, status: "overdue", limit: 100 }),
    );
  }
  return openCommitments;
}

function evaluateUnpreppedMeetings(db: Database.Database): RiskCandidate[] {
  const events = (getCachedCalendarEvents() ?? [])
    .filter((event) => {
      const hours = hoursUntil(event.start);
      return hours != null && hours >= 0 && hours <= 48;
    })
    .sort((left, right) => new Date(left.start).getTime() - new Date(right.start).getTime());

  const contactMap = getContactMapByEmail();
  const candidates: RiskCandidate[] = [];
  for (const event of events) {
    if (!isImportantMeeting(event, contactMap) || hasPrepForMeeting(db, event)) {
      continue;
    }

    const attendeeContacts = (event.attendees ?? [])
      .map((attendee) => contactMap.get(attendee.email.toLowerCase()))
      .filter((contact): contact is ContactHealthLike => Boolean(contact));
    const openCommitments = findOpenCommitmentsForContacts(attendeeContacts.map((contact) => contact.id));
    if (openCommitments.length === 0) {
      continue;
    }

    candidates.push({
      description: `${event.subject} is coming up with no prep packet, and ${openCommitments.length} open follow-through item${openCommitments.length === 1 ? "" : "s"} still sit with the same attendees.`,
      sourceEntities: dedupeEntityRefs([
        { type: "meeting", id: event.id, name: event.subject },
        ...attendeeContacts.map((contact) => ({ type: "contact", id: String(contact.id), name: contact.name })),
        ...openCommitments.slice(0, 5).map((commitment) => ({ type: "commitment", id: String(commitment.id), name: commitment.commitment })),
      ]),
      dueAt: event.start,
      signalStrength: clamp(0.5 + (openCommitments.length * 0.1), 0.5, 1),
    });
  }

  return candidates;
}

function isDecliningAcrossTwoSnapshots(snapshots: HealthSnapshotRecord[]): boolean {
  if (snapshots.length < 3) {
    return false;
  }

  const ordered = [...snapshots].sort((left, right) => left.snapshot_date.localeCompare(right.snapshot_date));
  const lastThree = ordered.slice(-3);
  return lastThree[2].score < lastThree[1].score && lastThree[1].score < lastThree[0].score;
}

function isStakeholderAtRisk(contact: ContactHealthLike): boolean {
  const threshold = contact.staleness_threshold_days ?? (contact.priority === "critical" ? 7 : 14);
  return (contact.health_score ?? 100) < 40 || daysSince(contact.last_interaction) > threshold;
}

function evaluateWorkstreamSpiral(): RiskCandidate[] {
  const workstreams = getWorkstreams({ status: "active", limit: 1000 });
  const contacts = getContacts({ limit: 1000 }) as ContactHealthLike[];
  const candidates: RiskCandidate[] = [];

  for (const workstream of workstreams) {
    const deadlineDays = daysUntil(workstream.deadline);
    if (deadlineDays == null || deadlineDays < 0 || deadlineDays > 14) {
      continue;
    }

    const snapshots = listHealthSnapshots("workstream", String(workstream.id), 21);
    if (!isDecliningAcrossTwoSnapshots(snapshots)) {
      continue;
    }

    const keyStakeholders = contacts.filter((contact) =>
      contact.account_id === workstream.account_id
      && (contact.priority === "critical" || contact.priority === "high")
      && isStakeholderAtRisk(contact)
    );
    if (keyStakeholders.length === 0) {
      continue;
    }

    const weakestStakeholder = [...keyStakeholders].sort(
      (left, right) => (left.health_score ?? 100) - (right.health_score ?? 100),
    )[0];
    candidates.push({
      description: `${workstream.name} has been sliding for multiple snapshots, ${weakestStakeholder.name} is losing health, and the deadline lands in ${deadlineDays} day${deadlineDays === 1 ? "" : "s"}.`,
      sourceEntities: dedupeEntityRefs([
        { type: "workstream", id: String(workstream.id), name: workstream.name },
        ...keyStakeholders.map((contact) => ({ type: "contact", id: String(contact.id), name: contact.name })),
      ]),
      dueAt: workstream.deadline ?? undefined,
      signalStrength: clamp(0.6 + ((40 - Math.min(weakestStakeholder.health_score ?? 40, 40)) / 100), 0.6, 1),
    });
  }

  return candidates;
}

function evaluateCommitmentCluster(db: Database.Database): RiskCandidate[] {
  const rows = db.prepare(`
    SELECT
      a.id AS account_id,
      a.name AS account_name,
      COUNT(c.id) AS overdue_count
    FROM commitments c
    JOIN accounts a
      ON a.id = c.account_id
    WHERE c.status = 'overdue'
      AND c.account_id IS NOT NULL
    GROUP BY a.id, a.name
    HAVING COUNT(c.id) >= 3
    ORDER BY overdue_count DESC
  `).all() as Array<{
    account_id: number;
    account_name: string;
    overdue_count: number;
  }>;

  return rows.map((row) => ({
    description: `${row.account_name} now has ${row.overdue_count} overdue commitments clustered on one account, increasing escalation risk.`,
    sourceEntities: [{ type: "account", id: String(row.account_id), name: row.account_name }],
    signalStrength: clamp(0.55 + ((row.overdue_count - 3) * 0.08), 0.55, 1),
  }));
}

function evaluateCalendarBurnout(): RiskCandidate[] {
  const events = getCachedCalendarEvents() ?? [];
  if (events.length === 0) {
    return [];
  }

  const byDay = new Map<string, { count: number; hours: number }>();
  for (const event of events) {
    const start = new Date(event.start);
    const end = new Date(event.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      continue;
    }

    const key = start.toISOString().slice(0, 10);
    const entry = byDay.get(key) ?? { count: 0, hours: 0 };
    entry.count += 1;
    entry.hours += (end.getTime() - start.getTime()) / (60 * 60 * 1000);
    byDay.set(key, entry);
  }

  const sortedDays = Array.from(byDay.entries()).sort(([left], [right]) => left.localeCompare(right));
  let streak: Array<[string, { count: number; hours: number }]> = [];
  for (const day of sortedDays) {
    const isHeavy = day[1].count >= 4 || day[1].hours >= 6;
    if (!isHeavy) {
      streak = [];
      continue;
    }

    if (streak.length > 0) {
      const previousDate = new Date(streak[streak.length - 1][0]);
      const currentDate = new Date(day[0]);
      const gapDays = Math.round((currentDate.getTime() - previousDate.getTime()) / (24 * 60 * 60 * 1000));
      if (gapDays !== 1) {
        streak = [];
      }
    }

    streak.push(day);
    if (streak.length >= 3) {
      break;
    }
  }

  const unreadMessages = (getCachedMailMessages() ?? []).filter((message) => !message.isRead);
  const staleUnread = unreadMessages.filter((message) => daysSince(message.receivedAt) >= 2).length;
  if (streak.length < 3 || unreadMessages.length < 15 || staleUnread < 5) {
    return [];
  }

  return [{
    description: `The next ${streak.length} days are calendar-heavy, and the unread inbox backlog is stacking up instead of clearing.`,
    sourceEntities: [
      { type: "calendar", id: streak[0][0], name: "calendar-load" },
      { type: "inbox", id: "global", name: "inbox-backlog" },
    ],
    dueAt: `${streak[0][0]}T09:00:00.000Z`,
    signalStrength: clamp(0.55 + (unreadMessages.length / 100), 0.55, 1),
  }];
}

function hasMeetingInNextSevenDays(contact: ContactHealthLike, events: CalendarEvent[]): boolean {
  if (!contact.email) {
    return false;
  }

  return events.some((event) => {
    const days = daysUntil(event.start);
    if (days == null || days < 0 || days > 7) {
      return false;
    }
    return (event.attendees ?? []).some((attendee) => attendee.email.toLowerCase() === contact.email?.toLowerCase());
  });
}

function evaluateStakeholderDrift(): RiskCandidate[] {
  const contacts = getContacts({ limit: 1000 }) as ContactHealthLike[];
  const events = getCachedCalendarEvents() ?? [];
  const workstreams = getWorkstreams({ status: "active", limit: 1000 });
  const candidates: RiskCandidate[] = [];

  for (const contact of contacts) {
    if ((contact.priority !== "critical" && contact.priority !== "high") || (contact.health_score ?? 100) >= 40) {
      continue;
    }
    if (contact.account_id == null) {
      continue;
    }
    if (!workstreams.some((workstream) => workstream.account_id === contact.account_id)) {
      continue;
    }
    if (hasMeetingInNextSevenDays(contact, events)) {
      continue;
    }

    candidates.push({
      description: `${contact.name} is a key stakeholder with contact health under 40, active work is in flight on their account, and nothing is scheduled in the next week.`,
      sourceEntities: dedupeEntityRefs([
        { type: "contact", id: String(contact.id), name: contact.name },
        ...workstreams
          .filter((workstream) => workstream.account_id === contact.account_id)
          .map((workstream) => ({ type: "workstream", id: String(workstream.id), name: workstream.name })),
      ]),
      dueAt: new Date(Date.now() + (7 * 24 * 60 * 60 * 1000)).toISOString(),
      signalStrength: clamp(0.6 + ((40 - Math.min(contact.health_score ?? 40, 40)) / 100), 0.6, 1),
    });
  }

  return candidates;
}

function evaluateFollowThroughGap(): RiskCandidate[] {
  const proposals = listAutomationProposals("approved", 200)
    .filter((proposal) => hoursUntil(proposal.decidedAt) != null && (hoursUntil(proposal.decidedAt) ?? 0) <= -48);
  const candidates: RiskCandidate[] = [];

  for (const proposal of proposals) {
    const relatedCommitments = getCommitments({ limit: 500 })
      .filter((commitment) =>
        commitment.created_from_proposal_id === proposal.id
        && (commitment.status === "open" || commitment.status === "overdue")
        && (() => {
          const days = daysUntil(commitment.deadline);
          return days != null && days >= 0 && days <= 7;
        })()
      );

    if (relatedCommitments.length === 0) {
      continue;
    }

    const soonestDeadline = [...relatedCommitments]
      .map((commitment) => commitment.deadline)
      .filter((deadline): deadline is string => Boolean(deadline))
      .sort()[0];

    candidates.push({
      description: `Proposal #${proposal.id} was approved more than 48 hours ago, still has not been applied, and linked commitments are nearing deadline.`,
      sourceEntities: dedupeEntityRefs([
        { type: "proposal", id: String(proposal.id), name: proposal.title },
        ...relatedCommitments.map((commitment) => ({
          type: "commitment",
          id: String(commitment.id),
          name: commitment.commitment,
        })),
      ]),
      dueAt: soonestDeadline,
      signalStrength: clamp(0.6 + (relatedCommitments.length * 0.08), 0.6, 1),
    });
  }

  return candidates;
}

const RISK_PATTERNS: RiskPatternDefinition[] = [
  {
    id: "unprepped-meeting",
    name: "Unprepped meeting",
    baseSeverity: 4,
    timeHorizonDays: 7,
    evaluate: evaluateUnpreppedMeetings,
  },
  {
    id: "workstream-spiral",
    name: "Workstream spiral",
    baseSeverity: 5,
    timeHorizonDays: 14,
    evaluate: () => evaluateWorkstreamSpiral(),
  },
  {
    id: "commitment-cluster",
    name: "Commitment cluster",
    baseSeverity: 4,
    timeHorizonDays: 7,
    evaluate: evaluateCommitmentCluster,
  },
  {
    id: "calendar-burnout",
    name: "Calendar burnout",
    baseSeverity: 3,
    timeHorizonDays: 7,
    evaluate: () => evaluateCalendarBurnout(),
  },
  {
    id: "stakeholder-drift",
    name: "Stakeholder drift",
    baseSeverity: 4,
    timeHorizonDays: 7,
    evaluate: () => evaluateStakeholderDrift(),
  },
  {
    id: "follow-through-gap",
    name: "Follow-through gap",
    baseSeverity: 3,
    timeHorizonDays: 7,
    evaluate: () => evaluateFollowThroughGap(),
  },
];

function dedupeRisks(risks: CompoundRisk[]): CompoundRisk[] {
  const deduped: CompoundRisk[] = [];
  const sorted = [...risks].sort((left, right) => right.urgencyScore - left.urgencyScore);

  for (const risk of sorted) {
    if (deduped.some((existing) => overlapRatio(existing.sourceEntities, risk.sourceEntities) > 0.5)) {
      continue;
    }
    deduped.push(risk);
  }

  return deduped;
}

function persistRisks(db: Database.Database, risks: CompoundRisk[], cycleRunId?: number): void {
  if (risks.length === 0) {
    return;
  }

  const existing = db.prepare(`
    SELECT title, source_entities_json
    FROM connection_insights
    WHERE insight_type = 'risk'
      AND created_at >= datetime('now', '-14 days')
  `).all() as ExistingRiskRow[];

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
    VALUES ('risk', ?, ?, ?, ?, ?, ?)
  `);

  db.transaction((items: CompoundRisk[]) => {
    for (const risk of items) {
      const duplicate = existing.some((row) =>
        row.title === risk.title && overlapRatio(parseEntityRefs(row.source_entities_json), risk.sourceEntities) > 0.5
      );
      if (duplicate) {
        continue;
      }

      insert.run(
        risk.title,
        risk.description,
        JSON.stringify(dedupeEntityRefs(risk.sourceEntities)),
        risk.confidence,
        cycleRunId ?? null,
        risk.expiresAt,
      );
    }
  })(risks);
}

export function detectCompoundRisks(options?: {
  cycleRunId?: number;
  persist?: boolean;
}): CompoundRisk[] {
  const db = getDb();
  const risks: CompoundRisk[] = [];

  for (const pattern of RISK_PATTERNS) {
    const matches = pattern.evaluate(db);
    for (const match of matches) {
      const urgencyScore = pattern.baseSeverity * getTimeProximityMultiplier(match.dueAt, pattern.timeHorizonDays);
      const confidence = clamp(0.65 + (match.signalStrength * 0.30), 0.60, 0.99);
      risks.push({
        patternId: pattern.id,
        title: pattern.name,
        description: match.description,
        sourceEntities: dedupeEntityRefs(match.sourceEntities),
        confidence,
        severity: pattern.baseSeverity,
        urgencyScore,
        expiresAt: new Date(Date.now() + (7 * 24 * 60 * 60 * 1000)).toISOString(),
        type: "risk",
      });
    }
  }

  const deduped = dedupeRisks(risks);
  if (options?.persist !== false) {
    persistRisks(db, deduped, options?.cycleRunId);
  }
  return deduped;
}
