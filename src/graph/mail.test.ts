import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { MailMessage } from "./mail.js";

const testHome = mkdtempSync(join(tmpdir(), "max-graph-mail-"));

let storeDb: typeof import("../store/db.js");
let mailModule: typeof import("./mail.js");
let authModule: typeof import("./auth.js");

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.GRAPH_CLIENT_ID = "test-mail-client-id";
  storeDb = await import("../store/db.js");
  storeDb.getDb();
  authModule = await import("./auth.js");
  mailModule = await import("./mail.js");
});

beforeEach(() => {
  storeDb.getDb().prepare("DELETE FROM graph_tokens").run();
  storeDb.getDb().prepare("DELETE FROM graph_mail_cache").run();
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

const fullRawMessage = {
  id: "mail-abc-123",
  from: { emailAddress: { name: "Jane Doe", address: "jane@example.com" } },
  subject: "Project update",
  bodyPreview: "Here is the latest update on the project...",
  receivedDateTime: "2024-01-15T10:30:00Z",
  isRead: false,
  flag: { flagStatus: "flagged" },
  conversationId: "thread-xyz-456",
  importance: "high",
};

test("parseMailMessage maps all fields from a full Graph API response", () => {
  const msg: MailMessage = mailModule.parseMailMessage(fullRawMessage);
  assert.equal(msg.id, "mail-abc-123");
  assert.equal(msg.from.name, "Jane Doe");
  assert.equal(msg.from.email, "jane@example.com");
  assert.equal(msg.subject, "Project update");
  assert.equal(msg.bodyPreview, "Here is the latest update on the project...");
  assert.equal(msg.receivedAt, "2024-01-15T10:30:00Z");
  assert.equal(msg.isRead, false);
  assert.equal(msg.isFlagged, true);
  assert.equal(msg.threadId, "thread-xyz-456");
  assert.equal(msg.importance, "high");
});

test("parseMailMessage returns fallback values for absent optional fields", () => {
  const msg = mailModule.parseMailMessage({ id: "m1" });
  assert.equal(msg.subject, "(No subject)");
  assert.equal(msg.from.name, "");
  assert.equal(msg.from.email, "");
  assert.equal(msg.bodyPreview, "");
  assert.equal(msg.isRead, false);
  assert.equal(msg.isFlagged, false);
  assert.equal(msg.importance, "normal");
  assert.equal(msg.threadId, "");
});

test("parseMailMessage model shape has all required MailMessage fields", () => {
  const msg: MailMessage = mailModule.parseMailMessage(fullRawMessage);
  const keys: (keyof MailMessage)[] = ["id", "from", "subject", "bodyPreview", "receivedAt", "isRead", "isFlagged", "threadId", "importance"];
  for (const key of keys) {
    assert.ok(key in msg, `Missing field: ${key}`);
  }
});

test("createDraft builds correct request payload shape", async () => {
  const captured: Array<{ url: string; method: string; body: unknown }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    captured.push({ url: String(input), method: init?.method ?? "GET", body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ id: "draft-id-001" }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    authModule.writeToken("fake-token", null, Date.now() + 60 * 60_000);
    const result = await mailModule.createDraft("recipient@example.com", "Hello World", "Email body here");
    assert.equal(result.id, "draft-id-001");
    assert.ok(captured.length === 1);
    const call = captured[0];
    assert.ok(call.url.includes("/me/messages"));
    assert.equal(call.method, "POST");
    const payload = call.body as Record<string, unknown>;
    assert.equal(payload.subject, "Hello World");
    const bodyField = payload.body as Record<string, string>;
    assert.equal(bodyField.content, "Email body here");
    assert.equal(bodyField.contentType, "Text");
    const recipients = payload.toRecipients as Array<{ emailAddress: { address: string } }>;
    assert.equal(recipients[0].emailAddress.address, "recipient@example.com");
    assert.equal(payload.conversationId, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("createDraft includes conversationId when threadId is provided", async () => {
  const captured: Array<{ body: unknown }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_: RequestInfo | URL, init?: RequestInit) => {
    captured.push({ body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ id: "draft-reply-001" }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    authModule.writeToken("fake-token", null, Date.now() + 60 * 60_000);
    await mailModule.createDraft("to@example.com", "Re: thread", "Reply body", "thread-conv-id");
    const payload = captured[0].body as Record<string, unknown>;
    assert.equal(payload.conversationId, "thread-conv-id");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("cacheMailMessages and getCachedMailMessages round-trip", () => {
  const messages: MailMessage[] = [mailModule.parseMailMessage(fullRawMessage)];
  mailModule.cacheMailMessages(messages);
  const cached = mailModule.getCachedMailMessages();
  assert.ok(cached !== null);
  assert.equal(cached.length, 1);
  assert.equal(cached[0].id, "mail-abc-123");
});

test("fetchRecentMail keeps high-importance mail in the query filter", async () => {
  const captured: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL) => {
    captured.push(String(input));
    return new Response(JSON.stringify({ value: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    authModule.writeToken("fake-token", null, Date.now() + 60 * 60_000);
    await mailModule.fetchRecentMail(new Date("2026-07-23T08:00:00.000Z"));
    assert.equal(captured.length, 1);
    const url = decodeURIComponent(captured[0]);
    assert.match(url, /importance\+eq\+'high'/i);
    assert.match(url, /receivedDateTime\+ge\+2026-07-23T08:00:00.000Z/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
