import assert from "node:assert/strict";
import test from "node:test";
import {
  flushNotifications,
  initNotificationQueue,
  queueNotification,
  setQuietHours,
  stopNotificationQueue,
} from "./notification-queue.js";

function formatHHMM(hours: number, minutes: number): string {
  const safeHours = ((hours % 24) + 24) % 24;
  const safeMinutes = ((minutes % 60) + 60) % 60;
  return `${String(safeHours).padStart(2, "0")}:${String(safeMinutes).padStart(2, "0")}`;
}

function quietWindowOutsideNow(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getTime() + 60 * 60_000);
  const end = new Date(now.getTime() + 2 * 60 * 60_000);
  return {
    start: formatHHMM(start.getHours(), start.getMinutes()),
    end: formatHHMM(end.getHours(), end.getMinutes()),
  };
}

function quietWindowAroundNow(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getTime() - 60_000);
  const end = new Date(now.getTime() + 60_000);
  return {
    start: formatHHMM(start.getHours(), start.getMinutes()),
    end: formatHHMM(end.getHours(), end.getMinutes()),
  };
}

test("urgent notifications bypass the queue", async () => {
  const sent: string[] = [];
  initNotificationQueue(async (text) => {
    sent.push(text);
  }, quietWindowOutsideNow());

  queueNotification({
    text: "⚠️ Commitment at risk: QBR follow-up is overdue.",
    priority: "urgent",
    category: "Relationship alert",
  });

  await new Promise((resolve) => setTimeout(resolve, 0));
  stopNotificationQueue();
  assert.deepEqual(sent, ["⚠️ Commitment at risk: QBR follow-up is overdue."]);
});

test("flushNotifications batches deduped queued items", async () => {
  const sent: string[] = [];
  initNotificationQueue(async (text) => {
    sent.push(text);
  }, quietWindowOutsideNow());

  queueNotification({
    text: "Meeting prep ready for Contoso sync.",
    priority: "normal",
    category: "Meeting prep",
    dedupKey: "same",
  });
  queueNotification({
    text: "Meeting prep ready for Fabrikam review.",
    priority: "normal",
    category: "Meeting prep",
    dedupKey: "same",
  });

  await flushNotifications();
  stopNotificationQueue();

  assert.equal(sent.length, 1);
  assert.match(sent[0] ?? "", /Fabrikam/);
  assert.doesNotMatch(sent[0] ?? "", /Contoso/);
});

test("flushNotifications holds queued items during quiet hours", async () => {
  const sent: string[] = [];
  initNotificationQueue(async (text) => {
    sent.push(text);
  }, quietWindowOutsideNow());

  const quietNow = quietWindowAroundNow();
  setQuietHours(quietNow.start, quietNow.end);
  queueNotification({
    text: "High importance email needs review before quiet hours.",
    priority: "info",
    category: "Context update",
  });

  await flushNotifications();
  stopNotificationQueue();

  assert.equal(sent.length, 0);
});
