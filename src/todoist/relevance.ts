import { getCachedCalendarEvents, type CalendarEvent } from "../graph/calendar.js";
import { getCachedMailMessages, type MailMessage } from "../graph/mail.js";
import {
  getEntityCatalogRecord,
  listEntityCatalogRecords,
  type EntityCatalogRecord,
} from "../store/db.js";
import { updateEntityCatalogMetadata } from "../store/entities.js";

export interface TodoistTaskLifecycleMetadata {
  managedBy?: string;
  scopeClass?: string;
  taskType?: string;
  primarySourceEntityId?: string;
  supportingSourceEntityIdsJson?: string;
  dueDate?: string;
  deadlineDate?: string;
  priority?: number;
  isCompleted?: boolean;
  isArchived?: boolean;
  autoResolvedAt?: string;
  autoResolvedReason?: string;
}

interface EntityMetadataShape {
  sourceId?: string;
  threadId?: string;
  conversationId?: string;
  startAt?: string;
  endAt?: string;
}

export interface TodoistTaskResolution {
  isCompleted: boolean;
  reason?: string;
}

export interface TodoistTaskResolutionContext {
  calendarEvents: CalendarEvent[];
  mailMessages: MailMessage[];
  now: Date;
  getEntityRecord?: (canonicalId: string) => EntityCatalogRecord | undefined;
}

const MEETING_EXECUTION_PATTERN = /\b(call|meeting|1:1|one on one|sync|join|attend|prep|prepare|brief|agenda)\b/i;
const EMAIL_FOLLOWUP_PATTERN = /\b(follow up|follow-up|reply|respond|check in|send email|email back)\b/i;

export function parseTodoistTaskLifecycleMetadata(metadataJson: string | null): TodoistTaskLifecycleMetadata {
  if (!metadataJson) {
    return {};
  }
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as TodoistTaskLifecycleMetadata;
  } catch {
    return {};
  }
}

function parseEntityMetadata(metadataJson: string | null): EntityMetadataShape {
  if (!metadataJson) {
    return {};
  }
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as EntityMetadataShape;
  } catch {
    return {};
  }
}

function parseLinkedEntityIds(metadata: TodoistTaskLifecycleMetadata): string[] {
  const ids = new Set<string>();
  if (metadata.primarySourceEntityId?.trim()) {
    ids.add(metadata.primarySourceEntityId.trim());
  }
  if (metadata.supportingSourceEntityIdsJson?.trim()) {
    try {
      const parsed = JSON.parse(metadata.supportingSourceEntityIdsJson) as unknown;
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (typeof entry === "string" && entry.trim().length > 0) {
            ids.add(entry.trim());
          }
        }
      }
    } catch {
      // Ignore malformed supporting entity ids.
    }
  }
  return Array.from(ids);
}

function normalizeTaskType(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized && normalized.length > 0 ? normalized : undefined;
}

function looksLikeEmailFollowUpTask(title: string | null, taskType: string | undefined): boolean {
  const normalizedTaskType = normalizeTaskType(taskType);
  if (normalizedTaskType === "follow-up") {
    return true;
  }
  return title != null && EMAIL_FOLLOWUP_PATTERN.test(title);
}

function looksLikeMeetingExecutionTask(title: string | null, taskType: string | undefined): boolean {
  const normalizedTaskType = normalizeTaskType(taskType);
  if (normalizedTaskType === "meeting-prep") {
    return true;
  }
  return title != null && MEETING_EXECUTION_PATTERN.test(title);
}

function getContext(
  context?: Partial<TodoistTaskResolutionContext>,
): TodoistTaskResolutionContext {
  return {
    calendarEvents: context?.calendarEvents ?? getCachedCalendarEvents() ?? [],
    mailMessages: context?.mailMessages ?? getCachedMailMessages() ?? [],
    now: context?.now ?? new Date(),
  };
}

function resolveMeetingLinkedTask(
  record: EntityCatalogRecord,
  sourceRecords: EntityCatalogRecord[],
  context: TodoistTaskResolutionContext,
  metadata: TodoistTaskLifecycleMetadata,
): TodoistTaskResolution | undefined {
  if (looksLikeEmailFollowUpTask(record.title, metadata.taskType)) {
    return undefined;
  }
  if (!looksLikeMeetingExecutionTask(record.title, metadata.taskType)) {
    return undefined;
  }

  const meetingSources = sourceRecords.filter((source) => source.entityType === "meeting");
  if (meetingSources.length === 0) {
    return undefined;
  }

  const calendarById = new Map(context.calendarEvents.map((event) => [event.id, event]));
  for (const source of meetingSources) {
    const sourceMetadata = parseEntityMetadata(source.metadataJson);
    const cachedEvent = sourceMetadata.sourceId ? calendarById.get(sourceMetadata.sourceId) : undefined;
    const endAt = cachedEvent?.end ?? sourceMetadata.endAt;
    const endMs = endAt ? Date.parse(endAt) : Number.NaN;
    if (Number.isNaN(endMs)) {
      continue;
    }
    if (endMs <= context.now.getTime()) {
      return {
        isCompleted: true,
        reason: `Auto-resolved after linked calendar event '${source.title ?? record.title ?? "meeting"}' ended.`,
      };
    }
  }

  return undefined;
}

function resolveEmailLinkedTask(
  record: EntityCatalogRecord,
  sourceRecords: EntityCatalogRecord[],
  context: TodoistTaskResolutionContext,
  metadata: TodoistTaskLifecycleMetadata,
): TodoistTaskResolution | undefined {
  if (!looksLikeEmailFollowUpTask(record.title, metadata.taskType)) {
    return undefined;
  }

  const emailSources = sourceRecords.filter((source) => source.entityType === "email");
  if (emailSources.length === 0) {
    return undefined;
  }

  for (const source of emailSources) {
    const sourceMetadata = parseEntityMetadata(source.metadataJson);
    const threadId = sourceMetadata.threadId ?? sourceMetadata.conversationId;
    const sourceId = sourceMetadata.sourceId;
    const matchingMessages = context.mailMessages.filter((message) =>
      (threadId && message.threadId === threadId) || (sourceId && message.id === sourceId)
    );

    if (matchingMessages.length === 0) {
      continue;
    }

    if (matchingMessages.every((message) => message.isRead)) {
      return {
        isCompleted: true,
        reason: `Auto-resolved because linked email thread '${source.title ?? record.title ?? "email"}' no longer has unread messages.`,
      };
    }
  }

  return undefined;
}

export function resolveTodoistTaskLifecycle(
  record: EntityCatalogRecord,
  context?: Partial<TodoistTaskResolutionContext>,
): TodoistTaskResolution {
  const metadata = parseTodoistTaskLifecycleMetadata(record.metadataJson);
  if (metadata.isCompleted || metadata.isArchived) {
    return {
      isCompleted: true,
      reason: metadata.autoResolvedReason,
    };
  }

  const linkedSourceIds = parseLinkedEntityIds(metadata);
  if (linkedSourceIds.length === 0) {
    return { isCompleted: false };
  }

  const sourceRecords = linkedSourceIds
    .map((canonicalId) => (context?.getEntityRecord ?? getEntityCatalogRecord)(canonicalId))
    .filter((source): source is EntityCatalogRecord => !!source);
  if (sourceRecords.length === 0) {
    return { isCompleted: false };
  }

  const resolvedContext = getContext(context);
  const emailResolution = resolveEmailLinkedTask(record, sourceRecords, resolvedContext, metadata);
  if (emailResolution) {
    return emailResolution;
  }

  const meetingResolution = resolveMeetingLinkedTask(record, sourceRecords, resolvedContext, metadata);
  if (meetingResolution) {
    return meetingResolution;
  }

  return { isCompleted: false };
}

export function reconcileManagedTodoistTasks(
  context?: Partial<TodoistTaskResolutionContext>,
): { scanned: number; autoCompleted: number } {
  const records = listEntityCatalogRecords({
    entityType: "task",
    sourceSystem: "todoist",
    limit: 1000,
  });
  const resolvedContext = getContext(context);
  let scanned = 0;
  let autoCompleted = 0;

  for (const record of records) {
    const metadata = parseTodoistTaskLifecycleMetadata(record.metadataJson);
    if (metadata.managedBy !== "max" || metadata.scopeClass !== "managed") {
      continue;
    }

    scanned += 1;
    if (metadata.isCompleted || metadata.isArchived) {
      continue;
    }

    const lifecycle = resolveTodoistTaskLifecycle(record, resolvedContext);
    if (!lifecycle.isCompleted || !lifecycle.reason) {
      continue;
    }

    updateEntityCatalogMetadata(record.canonicalId, {
      isCompleted: true,
      autoResolvedAt: resolvedContext.now.toISOString(),
      autoResolvedReason: lifecycle.reason,
    });
    autoCompleted += 1;
  }

  return { scanned, autoCompleted };
}
