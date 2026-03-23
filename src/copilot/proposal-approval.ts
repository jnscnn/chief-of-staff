export type AutomationProposalDecisionMode = "approved" | "rejected";

export interface AutomationProposalDecisionContext {
  prompt: string;
  sourceType: "telegram" | "tui" | "background";
  stagedProposalIds?: number[];
}

const NEGATED_APPROVAL_PATTERNS = [
  /\bdon'?t\s+approve\b/iu,
  /\bdo\s+not\s+approve\b/iu,
  /\bdon'?t\s+accept\b/iu,
  /\bdo\s+not\s+accept\b/iu,
  /\bnicht\s+genehmig/iu,
  /\bnicht\s+freig/iu,
] as const;

const APPROVAL_CONFIRMATION_PATTERNS = [
  /\bapprove(?:d|s|ing)?\b/iu,
  /\baccept(?:ed|s|ing)?\b/iu,
  /\bgo\s+ahead\b/iu,
  /\bproceed\b/iu,
  /\bdo\s+it\b/iu,
  /\bship\s+it\b/iu,
  /\bsounds\s+good\b/iu,
  /\blooks\s+good\b/iu,
  /\bexecute(?:\s+it)?\b/iu,
  /\bapply(?:\s+it)?\b/iu,
  /\bgenehmig(?:e|en|t)?\b/iu,
  /\bfreig(?:eben|ib)\b/iu,
  /\bmach(?:en)?\s+es\b/iu,
  /\bdurchf(?:uhren|uehren)\b/iu,
] as const;

const NEGATED_REJECTION_PATTERNS = [
  /\bdon'?t\s+reject\b/iu,
  /\bdo\s+not\s+reject\b/iu,
  /\bdon'?t\s+decline\b/iu,
  /\bdo\s+not\s+decline\b/iu,
  /\bnicht\s+ablehn/iu,
] as const;

const REJECTION_CONFIRMATION_PATTERNS = [
  /\breject(?:ed|s|ing)?\b/iu,
  /\bdecline(?:d|s|ing)?\b/iu,
  /\bcancel\b/iu,
  /\bskip\b/iu,
  /\bnot\s+now\b/iu,
  /\bhold\s+off\b/iu,
  /\bdon'?t\s+do\s+(?:it|that)\b/iu,
  /\bdo\s+not\s+do\s+(?:it|that)\b/iu,
  /\bdon'?t\s+(?:apply|execute)\b/iu,
  /\bdo\s+not\s+(?:apply|execute)\b/iu,
  /\bablehn(?:e|en|t)?\b/iu,
  /\bnicht\s+(?:ausfuhren|ausfuehren|machen|tun)\b/iu,
  /\blass\s+das\b/iu,
  /\bstopp\b/iu,
] as const;

function stripSourceTag(prompt: string): string {
  return prompt.replace(/^\[via [^\]]+\]\s*/iu, "").trim();
}

export function hasExplicitAutomationProposalDecision(
  prompt: string,
  decision: AutomationProposalDecisionMode,
): boolean {
  const normalized = stripSourceTag(prompt);
  if (!normalized) {
    return false;
  }

  if (decision === "approved") {
    if (NEGATED_APPROVAL_PATTERNS.some((pattern) => pattern.test(normalized))) {
      return false;
    }
    return APPROVAL_CONFIRMATION_PATTERNS.some((pattern) => pattern.test(normalized));
  }

  if (NEGATED_REJECTION_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return false;
  }
  return REJECTION_CONFIRMATION_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function recordStagedAutomationProposalId(
  context: Pick<AutomationProposalDecisionContext, "stagedProposalIds"> | undefined,
  proposalId: number,
): void {
  if (!context || !Number.isInteger(proposalId) || proposalId <= 0) {
    return;
  }

  if (!context.stagedProposalIds) {
    context.stagedProposalIds = [proposalId];
    return;
  }

  if (!context.stagedProposalIds.includes(proposalId)) {
    context.stagedProposalIds.push(proposalId);
  }
}

export function guardAutomationProposalDecision(args: {
  proposalId: number;
  decision: AutomationProposalDecisionMode;
  context: AutomationProposalDecisionContext | undefined;
}): string | undefined {
  const actionLabel = args.decision === "approved" ? "approving" : "rejecting";
  const decisionLabel = args.decision === "approved" ? "approval" : "rejection";
  const replyHint = args.decision === "approved"
    ? `approve proposal #${args.proposalId}`
    : `reject proposal #${args.proposalId}`;

  if (!args.context || args.context.sourceType === "background") {
    return "Blocked: automation proposals can only be approved or rejected while responding to an explicit user message. Background runs may stage proposals, but they must not decide them.";
  }

  if (args.context.stagedProposalIds?.includes(args.proposalId)) {
    return `Blocked: automation proposal #${args.proposalId} was staged in this same turn. Show it to Jonas first and wait for a fresh user reply or an explicit Telegram/TUI approval before ${actionLabel} it.`;
  }

  if (!hasExplicitAutomationProposalDecision(args.context.prompt, args.decision)) {
    return `Blocked: ${actionLabel} automation proposal #${args.proposalId} requires an explicit ${decisionLabel} in the current user message. Ask Jonas to reply with \`${replyHint}\`, or use the Telegram/TUI proposal controls.`;
  }

  return undefined;
}
