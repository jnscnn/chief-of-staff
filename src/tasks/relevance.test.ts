import assert from "node:assert/strict";
import test from "node:test";

import type { EntityCatalogRecord } from "../store/db.js";
import type { CalendarEvent } from "../graph/calendar.js";
import type { MailMessage } from "../graph/mail.js";
import { resolveTodoistTaskLifecycle } from "./relevance.js";

function createRecord(args: {
  canonicalId: string;
  entityType: EntityCatalogRecord["entityType"];
  sourceKey: string;
  title?: string;
  metadata?: Record<string, unknown>;
}): EntityCatalogRecord {
  return {
    canonicalId: args.canonicalId,
    entityType: args.entityType,
    sourceSystem: args.entityType === "task" ? "todoist" : args.entityType === "meeting" ? "outlook-calendar" : "outlook",
    sourceKey: args.sourceKey,
    title: args.title ?? null,
    summary: null,
    fingerprint: null,
    metadataJson: args.metadata ? JSON.stringify(args.metadata) : null,
    createdAt: "2026-07-30T08:00:00.000Z",
    updatedAt: "2026-07-30T08:00:00.000Z",
  };
}

const now = new Date("2026-07-30T16:00:00.000Z");

test("resolveTodoistTaskLifecycle auto-completes meeting execution tasks after the event ends", () => {
  const meetingSource = createRecord({
    canonicalId: "meeting:1",
    entityType: "meeting",
    sourceKey: "meeting-1",
    title: "Fortinet call",
    metadata: {
      sourceId: "meeting-1",
      endAt: "2026-07-30T15:00:00.000Z",
    },
  });
  const taskRecord = createRecord({
    canonicalId: "task:1",
    entityType: "task",
    sourceKey: "todoist-1",
    title: "Call with Fortinet",
    metadata: {
      managedBy: "max",
      scopeClass: "managed",
      taskType: "meeting-prep",
      primarySourceEntityId: meetingSource.canonicalId,
    },
  });

  const lifecycle = resolveTodoistTaskLifecycle(taskRecord, {
    now,
    getEntityRecord: (canonicalId) => canonicalId === meetingSource.canonicalId ? meetingSource : undefined,
    calendarEvents: [{
      id: "meeting-1",
      subject: "Fortinet call",
      start: "2026-07-30T14:00:00.000Z",
      end: "2026-07-30T15:00:00.000Z",
      attendees: [],
      teamsLink: null,
      location: null,
      bodyPreview: null,
    } satisfies CalendarEvent],
    mailMessages: [],
  });

  assert.equal(lifecycle.isCompleted, true);
  assert.match(lifecycle.reason ?? "", /calendar event/i);
});

test("resolveTodoistTaskLifecycle keeps email follow-up tasks active when the thread is still unread", () => {
  const emailSource = createRecord({
    canonicalId: "email:1",
    entityType: "email",
    sourceKey: "email-1",
    title: "Need follow-up",
    metadata: {
      sourceId: "email-1",
      threadId: "thread-1",
    },
  });
  const taskRecord = createRecord({
    canonicalId: "task:2",
    entityType: "task",
    sourceKey: "todoist-2",
    title: "Follow up on escalation",
    metadata: {
      managedBy: "max",
      scopeClass: "managed",
      taskType: "follow-up",
      primarySourceEntityId: emailSource.canonicalId,
    },
  });

  const lifecycle = resolveTodoistTaskLifecycle(taskRecord, {
    now,
    getEntityRecord: (canonicalId) => canonicalId === emailSource.canonicalId ? emailSource : undefined,
    calendarEvents: [],
    mailMessages: [{
      id: "email-1",
      from: { name: "Hanno Meier", email: "hanno@example.com" },
      subject: "Need follow-up",
      bodyPreview: "Please get back to me.",
      receivedAt: "2026-07-30T09:00:00.000Z",
      isRead: false,
      isFlagged: false,
      threadId: "thread-1",
      importance: "high",
    } satisfies MailMessage],
  });

  assert.equal(lifecycle.isCompleted, false);
});

test("resolveTodoistTaskLifecycle auto-completes email follow-up tasks after the thread is read", () => {
  const emailSource = createRecord({
    canonicalId: "email:2",
    entityType: "email",
    sourceKey: "email-2",
    title: "Customer escalation",
    metadata: {
      sourceId: "email-2",
      threadId: "thread-2",
    },
  });
  const taskRecord = createRecord({
    canonicalId: "task:3",
    entityType: "task",
    sourceKey: "todoist-3",
    title: "Reply to customer escalation",
    metadata: {
      managedBy: "max",
      scopeClass: "managed",
      taskType: "follow-up",
      primarySourceEntityId: emailSource.canonicalId,
    },
  });

  const lifecycle = resolveTodoistTaskLifecycle(taskRecord, {
    now,
    getEntityRecord: (canonicalId) => canonicalId === emailSource.canonicalId ? emailSource : undefined,
    calendarEvents: [],
    mailMessages: [{
      id: "email-2",
      from: { name: "Hanno Meier", email: "hanno@example.com" },
      subject: "Customer escalation",
      bodyPreview: "Checking status.",
      receivedAt: "2026-07-29T09:00:00.000Z",
      isRead: true,
      isFlagged: false,
      threadId: "thread-2",
      importance: "high",
    } satisfies MailMessage],
  });

  assert.equal(lifecycle.isCompleted, true);
  assert.match(lifecycle.reason ?? "", /email thread/i);
});
