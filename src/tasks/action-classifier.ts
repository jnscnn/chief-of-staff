import type { EntityCatalogRecord } from "../store/db.js";

export type TaskActionKind =
  | "draft-email"
  | "create-note"
  | "enrich-context"
  | "needs-human";

export interface TaskActionClassification {
  taskId: string;
  title: string;
  action: TaskActionKind;
  confidence: "high" | "medium" | "low";
  reasons: string[];
  executionHint?: string;
}

interface TaskMetadata {
  workspaceScope?: string;
  managedBy?: string;
  scopeClass?: string;
  primarySourceEntityId?: string;
  supportingEntityIds?: string[];
  taskType?: string;
}

const EMAIL_SIGNALS = [
  /\breply\b/i,
  /\brespond\b/i,
  /\bfollow[- ]?up\b/i,
  /\bnudge\b/i,
  /\bsend\b/i,
  /\bdraft\b/i,
  /\bemail\b/i,
  /\bmail\b/i,
  /\breach out\b/i,
  /\bcheck[- ]?in\b/i,
  /\bping\b/i,
  /\bloop in\b/i,
  /\bshare.*update\b/i,
  /\bupdate.*on\b/i,
  /\bconfirm\b/i,
  /\bschedule\b/i,
];

const NOTE_SIGNALS = [
  /\bnote\b/i,
  /\bsummar/i,
  /\bdocument\b/i,
  /\bwrite[- ]?up\b/i,
  /\bbrief\b/i,
  /\brecap\b/i,
  /\breview notes?\b/i,
  /\bcapture\b/i,
  /\brecord\b/i,
  /\bmeeting notes?\b/i,
  /\bagenda\b/i,
  /\bmemo\b/i,
  /\bstatus report\b/i,
];

const HUMAN_SIGNALS = [
  /\bdecide\b/i,
  /\bapprove\b/i,
  /\breview\b.*\bcod/i,
  /\bpresent\b/i,
  /\bdiscuss\b/i,
  /\bmeet\b/i,
  /\bcall\b/i,
  /\binterview\b/i,
  /\bnegotiate\b/i,
  /\bfix bug\b/i,
  /\bimplement\b/i,
  /\bbuild\b/i,
  /\bdesign\b/i,
  /\bship\b/i,
  /\bdeploy\b/i,
  /\btest\b/i,
  /\binvestigate\b/i,
  /\bescalate\b/i,
];

function countMatches(text: string, patterns: RegExp[]): number {
  let count = 0;
  for (const p of patterns) {
    if (p.test(text)) count++;
  }
  return count;
}

function hasLinkedEmail(metadata: TaskMetadata | undefined): boolean {
  if (!metadata) return false;
  const primary = metadata.primarySourceEntityId ?? "";
  if (primary.startsWith("email:") || primary.startsWith("mail:")) return true;
  const supporting = metadata.supportingEntityIds ?? [];
  return supporting.some(id => id.startsWith("email:") || id.startsWith("mail:"));
}

export function classifyTaskAction(
  record: EntityCatalogRecord,
): TaskActionClassification {
  const taskId = extractTaskId(record);
  const title = record.title ?? "";
  const summary = record.summary ?? "";
  const combined = `${title} ${summary}`;
  const metadata = parseMetadata(record);

  const reasons: string[] = [];

  // Human-only tasks take priority
  const humanScore = countMatches(combined, HUMAN_SIGNALS);
  if (humanScore >= 2) {
    reasons.push(`matched ${humanScore} human-action signals`);
    return {
      taskId,
      title,
      action: "needs-human",
      confidence: "high",
      reasons,
    };
  }

  // Email drafting
  const emailScore = countMatches(combined, EMAIL_SIGNALS);
  const linkedEmail = hasLinkedEmail(metadata);
  if (emailScore >= 2 || (emailScore >= 1 && linkedEmail)) {
    reasons.push(`matched ${emailScore} email signal(s)`);
    if (linkedEmail) reasons.push("has linked email entity");
    return {
      taskId,
      title,
      action: "draft-email",
      confidence: emailScore >= 2 ? "high" : "medium",
      reasons,
      executionHint: linkedEmail
        ? `Draft a reply or follow-up using the linked email context (${metadata?.primarySourceEntityId}).`
        : "Draft a follow-up email based on task context.",
    };
  }

  // Note creation
  const noteScore = countMatches(combined, NOTE_SIGNALS);
  if (noteScore >= 2) {
    reasons.push(`matched ${noteScore} note-creation signals`);
    return {
      taskId,
      title,
      action: "create-note",
      confidence: "high",
      reasons,
      executionHint: "Create or update an Obsidian note to capture this work.",
    };
  }
  if (noteScore === 1) {
    reasons.push(`matched ${noteScore} note-creation signal`);
    return {
      taskId,
      title,
      action: "create-note",
      confidence: "medium",
      reasons,
      executionHint: "Create or update an Obsidian note to capture this work.",
    };
  }

  // Enrich context: task exists but needs better description, links, or metadata
  if (metadata?.taskType || (metadata?.primarySourceEntityId && !title.includes("http"))) {
    reasons.push("task has entity links that can provide richer context");
    return {
      taskId,
      title,
      action: "enrich-context",
      confidence: "medium",
      reasons,
      executionHint: "Update the task description with linked context from email, meeting, or note entities.",
    };
  }

  // Low-signal email: single match without linked email
  if (emailScore === 1) {
    reasons.push("single email signal without linked email entity");
    return {
      taskId,
      title,
      action: "draft-email",
      confidence: "low",
      reasons,
      executionHint: "Draft a follow-up email based on task context.",
    };
  }

  // Default: human judgment needed
  if (humanScore === 1) {
    reasons.push(`matched ${humanScore} human-action signal`);
  }
  if (reasons.length === 0) {
    reasons.push("no strong automated action signals detected");
  }
  return {
    taskId,
    title,
    action: "needs-human",
    confidence: humanScore >= 1 ? "medium" : "low",
    reasons,
  };
}

export function classifyTaskActions(
  records: EntityCatalogRecord[],
): TaskActionClassification[] {
  return records.map(classifyTaskAction);
}

export function filterActionableTasks(
  classifications: TaskActionClassification[],
  options?: {
    minConfidence?: "high" | "medium" | "low";
    excludeActions?: TaskActionKind[];
  },
): TaskActionClassification[] {
  const minConfidence = options?.minConfidence ?? "medium";
  const excludeActions = new Set(options?.excludeActions ?? ["needs-human"]);
  const confidenceOrder = { high: 3, medium: 2, low: 1 };
  const minLevel = confidenceOrder[minConfidence];

  return classifications.filter(c =>
    !excludeActions.has(c.action) && confidenceOrder[c.confidence] >= minLevel,
  );
}

function extractTaskId(record: EntityCatalogRecord): string {
  try {
    const key = JSON.parse(record.sourceKey) as { sourceId?: string };
    return key.sourceId ?? record.canonicalId;
  } catch {
    return record.canonicalId;
  }
}

function parseMetadata(record: EntityCatalogRecord): TaskMetadata | undefined {
  if (!record.metadataJson) return undefined;
  try {
    return JSON.parse(record.metadataJson) as TaskMetadata;
  } catch {
    return undefined;
  }
}
