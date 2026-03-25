import type { CalendarEvent } from "../graph/calendar.js";
import { formatScopedAttendeeSummary, getKnownAttendeeMap, scopeMeetingAttendees } from "../graph/attendee-scoping.js";
import { computeHealthScore } from "../relationships/index.js";
import { getContacts } from "../store/work-context.js";
import {
  generateStakeholderBriefing,
  getDecisions,
  formatStakeholderBriefing,
  type StakeholderBriefing,
  type CommitmentRecord,
  type StakeholderDecisionRecord,
} from "../store/stakeholder-memory.js";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface MeetingPacket {
  meeting: {
    subject: string;
    date: string;
    attendeeCount: number;
    attendeeSummary: string;
    attendees: Array<{ name: string; email: string }>;
    teamsLink: string | null;
    location: string | null;
  };
  attendeeBriefings: StakeholderBriefing[];
  commitments: CommitmentRecord[];
  recentDecisions: StakeholderDecisionRecord[];
  riskFlags: string[];
}

// ─── Builder ─────────────────────────────────────────────────────────────────

/**
 * Build a comprehensive pre-meeting briefing packet for a calendar event.
 * Resolves each attendee to a known contact, generates per-contact stakeholder
 * briefings, and aggregates commitments, recent decisions, and risk flags.
 */
export function buildMeetingPacket(event: CalendarEvent): MeetingPacket {
  const briefings: StakeholderBriefing[] = [];
  const seenContactIds = new Set<number>();
  const commitmentMap = new Map<number, CommitmentRecord>();
  const decisionMap = new Map<number, StakeholderDecisionRecord>();
  const allRiskFlags: string[] = [];
  const knownContacts = getKnownAttendeeMap();
  const scopedAttendees = scopeMeetingAttendees(event, { knownContacts }).relevant.map((entry) => entry.attendee);

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  for (const attendee of scopedAttendees) {
    if (!attendee.email) continue;

    // Resolve attendee to a known contact by exact email match
    const matches = getContacts({ query: attendee.email, limit: 5 });
    const contact = matches.find((c) => c.email?.toLowerCase() === attendee.email.toLowerCase());
    if (!contact || seenContactIds.has(contact.id)) continue;
    seenContactIds.add(contact.id);

    const briefing = generateStakeholderBriefing({ contact_id: contact.id });
    if (!briefing) continue;
    briefings.push({
      ...briefing,
      healthScore: briefing.healthScore ?? contact.health_score ?? computeHealthScore(contact.id).score,
    });

    // Aggregate open and overdue commitments
    for (const c of [...briefing.commitments.open, ...briefing.commitments.overdue]) {
      if (!commitmentMap.has(c.id)) commitmentMap.set(c.id, c);
    }

    // Aggregate decisions from the last 30 days
    const recentDecisions = getDecisions({ contact_id: contact.id, limit: 20 }).filter(
      (d) => d.created_at.slice(0, 10) >= thirtyDaysAgo,
    );
    for (const d of recentDecisions) {
      if (!decisionMap.has(d.id)) decisionMap.set(d.id, d);
    }

    // Aggregate risk flags, tagged with stakeholder name
    for (const flag of briefing.riskFlags) {
      const tagged = `[${briefing.stakeholder.name}] ${flag}`;
      if (!allRiskFlags.includes(tagged)) allRiskFlags.push(tagged);
    }
  }

  return {
    meeting: {
      subject: event.subject,
      date: event.start,
      attendeeCount: event.attendees.length,
      attendeeSummary: formatScopedAttendeeSummary(event, { knownContacts }),
      attendees: scopedAttendees,
      teamsLink: event.teamsLink,
      location: event.location,
    },
    attendeeBriefings: briefings,
    commitments: Array.from(commitmentMap.values()),
    recentDecisions: Array.from(decisionMap.values()),
    riskFlags: allRiskFlags,
  };
}

// ─── Formatter ───────────────────────────────────────────────────────────────

/**
 * Render a MeetingPacket as readable text with clear sections.
 */
export function formatMeetingPacket(packet: MeetingPacket): string {
  const lines: string[] = [];

  // Meeting header
  const dateStr = new Date(packet.meeting.date).toLocaleString("en-GB", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  lines.push(`📅 Meeting Packet: ${packet.meeting.subject}`);
  lines.push(`   ${dateStr}`);
  if (packet.meeting.attendeeSummary) {
    lines.push(`   👥 ${packet.meeting.attendeeSummary}`);
  }
  if (packet.meeting.location) lines.push(`   📍 ${packet.meeting.location}`);
  if (packet.meeting.teamsLink) lines.push(`   🔗 Teams: ${packet.meeting.teamsLink}`);
  lines.push("");

  // Risk flags (aggregated across all attendees — highest priority)
  if (packet.riskFlags.length > 0) {
    lines.push("── ⚠️ Risk Flags ──");
    for (const flag of packet.riskFlags) {
      lines.push(`  ${flag}`);
    }
    lines.push("");
  }

  // Per-attendee briefings
  if (packet.attendeeBriefings.length > 0) {
    lines.push("── Attendee Briefings ──");
    for (const briefing of packet.attendeeBriefings) {
      const indented = formatStakeholderBriefing(briefing)
        .split("\n")
        .map((l) => "  " + l)
        .join("\n");
      lines.push(indented);
      lines.push("");
    }
  }

  // Open and overdue commitments
  if (packet.commitments.length > 0) {
    lines.push("── Open Commitments ──");
    for (const c of packet.commitments) {
      const icon = c.status === "overdue" ? "🔴" : "📌";
      lines.push(`  ${icon} [${c.id}] ${c.commitment}`);
      if (c.deadline) lines.push(`     Due: ${c.deadline}`);
    }
    lines.push("");
  }

  // Recent decisions
  if (packet.recentDecisions.length > 0) {
    lines.push("── Recent Decisions (30 days) ──");
    for (const d of packet.recentDecisions) {
      lines.push(`  • [${d.id}] ${d.decision}`);
      if (d.rationale) lines.push(`     Rationale: ${d.rationale}`);
      if (d.outcome) lines.push(`     Outcome: ${d.outcome}`);
    }
    lines.push("");
  }

  // Workstream health (aggregated, deduplicated across briefings)
  const seenWorkstreamIds = new Set<number>();
  const uniqueWorkstreams = packet.attendeeBriefings.flatMap((b) => b.workstreams).filter((w) => {
    if (seenWorkstreamIds.has(w.id)) return false;
    seenWorkstreamIds.add(w.id);
    return true;
  });
  if (uniqueWorkstreams.length > 0) {
    lines.push("── Workstream Health ──");
    for (const w of uniqueWorkstreams) {
      const icon = w.health_score <= 3 ? "⚠️" : w.health_score >= 7 ? "✅" : "🔶";
      lines.push(
        `  ${icon} ${w.name}: ${w.health_score}/10${w.deadline ? ` (deadline: ${w.deadline})` : ""}`,
      );
    }
    lines.push("");
  }

  if (
    packet.attendeeBriefings.length === 0 &&
    packet.commitments.length === 0 &&
    packet.recentDecisions.length === 0
  ) {
    lines.push("ℹ️ No stakeholder records found for meeting attendees.");
  }

  if (lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}
