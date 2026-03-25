import type { InlineKeyboard } from "grammy";
import { shouldQueueProactiveMessage } from "./proactive-policy.js";

export interface QueueOptions {
  text: string;
  priority: "urgent" | "normal" | "info";
  replyMarkup?: InlineKeyboard;
  category: string;
  dedupKey?: string;
}

interface QueuedItem extends QueueOptions {
  queuedAt: number;
}

const _queue = new Map<string, QueuedItem>();
let _keyCounter = 0;
let _sender: ((text: string, replyMarkup?: InlineKeyboard) => Promise<void>) | undefined;
let _quietHours = { start: "23:00", end: "07:00" };
let _normalTimer: ReturnType<typeof setInterval> | undefined;
let _infoTimer: ReturnType<typeof setInterval> | undefined;
let _morningDigestTimer: ReturnType<typeof setTimeout> | undefined;

const NORMAL_BATCH_INTERVAL_MS = 15 * 60_000;
const INFO_BATCH_INTERVAL_MS = 60 * 60_000;

function parseHHMM(timeStr: string): { hours: number; minutes: number } {
  const parts = timeStr.split(":");
  return {
    hours: parseInt(parts[0] ?? "0", 10) || 0,
    minutes: parseInt(parts[1] ?? "0", 10) || 0,
  };
}

function isQuietHoursNow(): boolean {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const start = parseHHMM(_quietHours.start);
  const end = parseHHMM(_quietHours.end);
  const startMinutes = start.hours * 60 + start.minutes;
  const endMinutes = end.hours * 60 + end.minutes;

  if (startMinutes < endMinutes) {
    // Non-overnight window, e.g. 09:00–17:00
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }
  // Overnight window, e.g. 23:00–07:00
  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

function getNextQuietHoursEndMs(): number {
  const now = new Date();
  const end = parseHHMM(_quietHours.end);
  const candidate = new Date(now);
  candidate.setHours(end.hours, end.minutes, 0, 0);
  if (candidate.getTime() <= now.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.getTime();
}

function generateKey(): string {
  return `__auto_${_keyCounter++}`;
}

async function sendBatch(items: QueuedItem[]): Promise<void> {
  if (!_sender || items.length === 0) return;

  if (items.length === 1) {
    const [item] = items;
    try {
      await _sender(item.text, item.replyMarkup);
    } catch {
      // Best effort — drop the item on failure
    }
    return;
  }

  // Group by category
  const byCategory = new Map<string, QueuedItem[]>();
  for (const item of items) {
    const list = byCategory.get(item.category) ?? [];
    list.push(item);
    byCategory.set(item.category, list);
  }

  const sections: string[] = [];
  for (const [category, categoryItems] of byCategory) {
    const header = `📌 <b>${category}</b> (${categoryItems.length})`;
    const bodies = categoryItems.map((item) => `• ${item.text.replace(/\n{2,}/g, "\n").trim()}`);
    sections.push([header, ...bodies].join("\n"));
  }

  const text = sections.join("\n\n");
  try {
    await _sender(text);
  } catch {
    // Best effort — drop the batch on failure
  }
}

export function setQuietHours(start: string, end: string): void {
  _quietHours = { start, end };
  scheduleMorningDigest();
}

export function queueNotification(opts: QueueOptions): void {
  const queueDecision = shouldQueueProactiveMessage(opts.text, { category: opts.category });
  if (!queueDecision.allowed) {
    console.log(`[max] Suppressed queued Telegram notification (${opts.category}): ${queueDecision.reason ?? "policy block"}.`);
    return;
  }

  if (opts.priority === "urgent") {
    // Send immediately, bypass quiet hours
    if (_sender) {
      void _sender(opts.text, opts.replyMarkup).catch(() => {});
    }
    return;
  }

  const key = opts.dedupKey ?? generateKey();
  const item: QueuedItem = { ...opts, queuedAt: Date.now() };
  // Replaces any existing item with the same key (dedup)
  _queue.set(key, item);
}

export async function flushNotifications(): Promise<void> {
  if (_queue.size === 0) return;
  if (isQuietHoursNow()) return;
  const items = Array.from(_queue.values());
  _queue.clear();
  await sendBatch(items);
}

function scheduleMorningDigest(): void {
  if (_morningDigestTimer) {
    clearTimeout(_morningDigestTimer);
    _morningDigestTimer = undefined;
  }

  const delayMs = getNextQuietHoursEndMs() - Date.now();
  if (delayMs <= 0) return;

  _morningDigestTimer = setTimeout(() => {
    void flushNotifications().catch(() => {});
    // Reschedule for tomorrow
    scheduleMorningDigest();
  }, delayMs);
  _morningDigestTimer.unref?.();
}

export function initNotificationQueue(
  sender: (text: string, replyMarkup?: InlineKeyboard) => Promise<void>,
  quietHoursConfig?: { start: string; end: string },
): void {
  _sender = sender;

  if (quietHoursConfig) {
    _quietHours = quietHoursConfig;
  }

  // Normal tier: flush every 15 minutes (respects quiet hours)
  if (!_normalTimer) {
    _normalTimer = setInterval(() => {
      if (isQuietHoursNow()) return;
      const normalItems = Array.from(_queue.entries())
        .filter(([, item]) => item.priority === "normal")
        .map(([key, item]) => ({ key, item }));
      if (normalItems.length === 0) return;
      for (const { key } of normalItems) _queue.delete(key);
      void sendBatch(normalItems.map(({ item }) => item)).catch(() => {});
    }, NORMAL_BATCH_INTERVAL_MS);
    _normalTimer.unref?.();
  }

  // Info tier: flush every hour (respects quiet hours)
  if (!_infoTimer) {
    _infoTimer = setInterval(() => {
      if (isQuietHoursNow()) return;
      const infoItems = Array.from(_queue.entries())
        .filter(([, item]) => item.priority === "info")
        .map(([key, item]) => ({ key, item }));
      if (infoItems.length === 0) return;
      for (const { key } of infoItems) _queue.delete(key);
      void sendBatch(infoItems.map(({ item }) => item)).catch(() => {});
    }, INFO_BATCH_INTERVAL_MS);
    _infoTimer.unref?.();
  }

  // Schedule morning digest at quiet-hours-end
  scheduleMorningDigest();
}

export function stopNotificationQueue(): void {
  if (_normalTimer) {
    clearInterval(_normalTimer);
    _normalTimer = undefined;
  }
  if (_infoTimer) {
    clearInterval(_infoTimer);
    _infoTimer = undefined;
  }
  if (_morningDigestTimer) {
    clearTimeout(_morningDigestTimer);
    _morningDigestTimer = undefined;
  }
  _queue.clear();
  _sender = undefined;
}
