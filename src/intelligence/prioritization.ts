export type PriorityBand = "critical" | "important" | "normal" | "low";

export interface PriorityFactors {
  businessImpact: number;
  urgency: number;
  stakeholderSensitivity: number;
  reversibilityPenalty: number;
}

export interface PriorityScore {
  score: number;
  band: PriorityBand;
  emoji: string;
  label: string;
  factors: PriorityFactors;
}

export interface PrioritySignalInput {
  title: string;
  dueDate?: string | null;
  ageDays?: number | null;
  kind?: "task" | "commitment" | "proposal" | "email";
  importanceHint?: number | null;
  entityTypes?: string[];
  accountName?: string | null;
  contact?: {
    name?: string | null;
    role?: string | null;
    priority?: string | null;
  } | null;
  relatedText?: string[];
}

const EXECUTIVE_PATTERN = /\b(exec|executive|vp|svp|evp|cfo|ceo|cto|coo|gm|general manager|managing director|director|sponsor|decision[- ]maker)\b/i;
const CUSTOMER_PATTERN = /\b(customer|client|partner|account|sponsor|qbr|renewal|deal|commercial|procurement)\b/i;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function buildSignalText(input: PrioritySignalInput): string[] {
  return [
    input.title,
    input.accountName ?? "",
    input.contact?.name ?? "",
    ...(input.relatedText ?? []),
  ].filter((value) => value.trim().length > 0);
}

function hasCommerzbankSignal(texts: string[]): boolean {
  return texts.some((value) => value.toLowerCase().includes("commerzbank"));
}

function hasExecutiveSignal(texts: string[], input: PrioritySignalInput): boolean {
  if ((input.contact?.priority ?? "").toLowerCase() === "critical") {
    return true;
  }
  return texts.some((value) => EXECUTIVE_PATTERN.test(value));
}

function hasCustomerSignal(texts: string[], input: PrioritySignalInput): boolean {
  const role = (input.contact?.role ?? "").toLowerCase();
  if (role === "customer" || role === "partner") {
    return true;
  }
  if ((input.accountName ?? "").trim().length > 0) {
    return true;
  }
  return texts.some((value) => CUSTOMER_PATTERN.test(value));
}

function scoreBusinessImpact(input: PrioritySignalInput, texts: string[]): number {
  if (hasCommerzbankSignal(texts)) return 5;
  if (hasExecutiveSignal(texts, input)) return 5;
  if (hasCustomerSignal(texts, input)) return 4;
  if ((input.entityTypes ?? []).some((value) => value === "email" || value === "meeting")) return 3;
  if ((input.importanceHint ?? 1) >= 4) return 3;
  if ((input.importanceHint ?? 1) >= 2) return 2;
  return 1;
}

function scoreUrgency(input: PrioritySignalInput, now = new Date()): number {
  if (input.dueDate) {
    const dueMs = Date.parse(input.dueDate);
    if (!Number.isNaN(dueMs)) {
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const endOfToday = startOfToday + (24 * 60 * 60 * 1000);
      if (dueMs < startOfToday) return 5;
      if (dueMs < endOfToday) return 3;
      const threeDaysOut = startOfToday + (3 * 24 * 60 * 60 * 1000);
      if (dueMs <= threeDaysOut) return 2;
    }
  }
  if ((input.ageDays ?? 0) >= 14) return 2;
  if ((input.ageDays ?? 0) >= 7) return 2;
  return 1;
}

function scoreStakeholderSensitivity(input: PrioritySignalInput, texts: string[]): number {
  if (hasCommerzbankSignal(texts)) return 3;
  if (hasExecutiveSignal(texts, input) || hasCustomerSignal(texts, input)) return 3;
  if ((input.contact?.name ?? "").trim().length > 0 || (input.accountName ?? "").trim().length > 0) return 2;
  if ((input.entityTypes ?? []).some((value) => value === "email" || value === "meeting")) return 2;
  return 1;
}

function scoreReversibilityPenalty(input: PrioritySignalInput): number {
  if (input.kind === "email") return 0.5;
  if (input.kind === "commitment" || input.kind === "proposal") return 0.7;
  return 1.0;
}

export function getPriorityBand(score: number): PriorityBand {
  if (score >= 50) return "critical";
  if (score >= 25) return "important";
  if (score >= 10) return "normal";
  return "low";
}

export function getPriorityBandPresentation(band: PriorityBand): { emoji: string; label: string } {
  switch (band) {
    case "critical":
      return { emoji: "🔴", label: "Critical" };
    case "important":
      return { emoji: "🟡", label: "Important" };
    case "normal":
      return { emoji: "🟢", label: "Normal" };
    default:
      return { emoji: "⚪", label: "Low" };
  }
}

export function scorePriority(input: PrioritySignalInput): PriorityScore {
  const texts = buildSignalText(input);
  const factors: PriorityFactors = {
    businessImpact: clamp(scoreBusinessImpact(input, texts), 1, 5),
    urgency: clamp(scoreUrgency(input), 1, 5),
    stakeholderSensitivity: clamp(scoreStakeholderSensitivity(input, texts), 1, 3),
    reversibilityPenalty: clamp(scoreReversibilityPenalty(input), 0.5, 1.0),
  };
  const score = Math.round(
    factors.businessImpact
      * factors.urgency
      * factors.stakeholderSensitivity
      * factors.reversibilityPenalty,
  );
  const band = getPriorityBand(score);
  const presentation = getPriorityBandPresentation(band);
  return {
    score,
    band,
    emoji: presentation.emoji,
    label: presentation.label,
    factors,
  };
}
