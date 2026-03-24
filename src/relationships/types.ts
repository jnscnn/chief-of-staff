/** Signal weights — must sum to 1.0 */
export const SIGNAL_WEIGHTS = {
  recency: 0.30,
  frequency: 0.20,
  reciprocity: 0.15,
  depth: 0.15,
  commitments: 0.10,
  sentiment: 0.10,
} as const;

export type InteractionType =
  | "meeting_1on1"
  | "meeting_group"
  | "email_sent"
  | "email_received"
  | "commitment_made"
  | "commitment_fulfilled"
  | "decision_recorded"
  | "mention"
  | "meeting_prep";

export type InteractionSource =
  | "graph_calendar"
  | "graph_mail"
  | "manual"
  | "workflow"
  | "recall";

export type InteractionDirection = "inbound" | "outbound" | "bilateral";
export type Priority = "critical" | "high" | "normal" | "low";

/** Depth weights per interaction type */
export const DEPTH_WEIGHTS: Record<InteractionType, number> = {
  meeting_1on1: 3.0,
  meeting_group: 1.5,
  email_sent: 1.0,
  email_received: 1.0,
  commitment_made: 2.0,
  commitment_fulfilled: 2.5,
  decision_recorded: 2.0,
  mention: 0.5,
  meeting_prep: 0.3,
};

export interface TierConfig {
  cadenceDays: number;
  stalenessThresholdDays: number;
  decayHalfLifeDays: number;
}

/** Priority tier configuration */
export const TIER_CONFIG: Record<Priority, TierConfig> = {
  critical: { cadenceDays: 5, stalenessThresholdDays: 7, decayHalfLifeDays: 7 },
  high: { cadenceDays: 10, stalenessThresholdDays: 14, decayHalfLifeDays: 14 },
  normal: { cadenceDays: 21, stalenessThresholdDays: 30, decayHalfLifeDays: 30 },
  low: { cadenceDays: 45, stalenessThresholdDays: 60, decayHalfLifeDays: 60 },
};

export interface HealthSignals {
  recency: number;
  frequency: number;
  reciprocity: number;
  depth: number;
  commitments: number;
  sentiment: number;
}

export interface HealthScore {
  contactId: number;
  contactName: string;
  score: number;
  signals: HealthSignals;
  trend: "rising" | "stable" | "declining";
  daysSinceLastInteraction: number;
  isStale: boolean;
  staleDays: number;
  priority: Priority;
  tierConfig: TierConfig;
}

export interface StalenessAlert {
  contactId: number;
  contactName: string;
  priority: Priority;
  daysSinceLastInteraction: number;
  stalenessThreshold: number;
  daysOverdue: number;
  healthScore: number;
  suggestedAction: string;
}

export interface CommitmentNudge {
  commitmentId: number;
  contactId: number | null;
  contactName: string | null;
  commitment: string;
  deadline: string;
  hoursUntilDeadline: number;
  isOverdue: boolean;
  accountName: string | null;
}
