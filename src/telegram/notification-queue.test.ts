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
    text: "urgent ping",
    priority: "urgent",
    category: "Alert",
  });

  await new Promise((resolve) => setTimeout(resolve, 0));
  stopNotificationQueue();
  assert.deepEqual(sent, ["urgent ping"]);
});

test("flushNotifications batches deduped queued items", async () => {
  const sent: string[] = [];
  initNotificationQueue(async (text) => {
    sent.push(text);
  }, quietWindowOutsideNow());

  queueNotification({
    text: "older",
    priority: "normal",
    category: "Updates",
    dedupKey: "same",
  });
  queueNotification({
    text: "newer",
    priority: "normal",
    category: "Updates",
    dedupKey: "same",
  });

  await flushNotifications();
  stopNotificationQueue();

  assert.equal(sent.length, 1);
  assert.match(sent[0] ?? "", /newer/);
  assert.doesNotMatch(sent[0] ?? "", /older/);
});

test("flushNotifications holds queued items during quiet hours", async () => {
  const sent: string[] = [];
  initNotificationQueue(async (text) => {
    sent.push(text);
  }, quietWindowOutsideNow());

  const quietNow = quietWindowAroundNow();
  setQuietHours(quietNow.start, quietNow.end);
  queueNotification({
    text: "quiet item",
    priority: "info",
    category: "Digest",
  });

  await flushNotifications();
  stopNotificationQueue();

  assert.equal(sent.length, 0);
});
