import type { EntityCatalogRecord } from "./db.js";
import { getEntityCatalogRecord, listEntityCatalogRecords } from "./db.js";
import {
  buildCoreContextSnapshot,
  estimateTokens,
  getPromotionCandidates,
  getRecallCount,
  recordRecall,
} from "../memory/index.js";

export interface WorkingMessage {
  role: string;
  content: string;
}

export interface CoreContextBlock {
  text: string;
  tokenEstimate: number;
  sections: {
    userProfile: string;
    activeWorkstreams: string;
    criticalContacts: string;
  };
}

function clampText(text: string, maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) {
    return text;
  }

  const maxChars = Math.max(1, maxTokens * 4);
  return `${text.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

export function buildCoreContextBlock(): CoreContextBlock {
  const snapshot = buildCoreContextSnapshot();
  return {
    text: snapshot.text,
    tokenEstimate: snapshot.tokenEstimate,
    sections: {
      userProfile: snapshot.sections.userProfileAndPriorities,
      activeWorkstreams: snapshot.sections.activeWorkstreams,
      criticalContacts: snapshot.sections.criticalContacts,
    },
  };
}

export function compactWorkingMemory(messages: WorkingMessage[], maxTokens: number): WorkingMessage[] {
  if (messages.length === 0) {
    return [];
  }

  const kept: WorkingMessage[] = [];
  let totalTokens = 0;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const messageTokens = estimateTokens(message.content);
    const mustKeep = kept.length < 2;
    if (!mustKeep && totalTokens + messageTokens > maxTokens) {
      continue;
    }
    kept.unshift(message);
    totalTokens += messageTokens;
  }

  if (totalTokens <= maxTokens) {
    return kept;
  }

  const perMessageBudget = Math.max(1, Math.floor(maxTokens / Math.max(1, kept.length)));
  return kept.map((message) => ({
    ...message,
    content: clampText(message.content, perMessageBudget),
  }));
}

export function searchLongTermMemory(query: string): EntityCatalogRecord[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [];
  }

  return listEntityCatalogRecords({ limit: 500 }).filter((record) =>
    record.title?.toLowerCase().includes(normalized) || record.summary?.toLowerCase().includes(normalized),
  );
}

export function recordEntityRecall(canonicalId: string): void {
  recordRecall("entity", canonicalId, "legacy-tiered-memory");
}

export function getEntityRecallCount(canonicalId: string): number {
  return getRecallCount("entity", canonicalId, 3650);
}

export function getEntitiesAboveRecallThreshold(threshold: number): EntityCatalogRecord[] {
  return getPromotionCandidates(threshold, 3650)
    .filter((candidate) => candidate.entityType === "entity")
    .map((candidate) => getEntityCatalogRecord(candidate.entityId))
    .filter((record): record is EntityCatalogRecord => Boolean(record));
}

export { estimateTokens };
