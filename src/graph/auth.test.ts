import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

const testHome = mkdtempSync(join(tmpdir(), "max-graph-auth-"));

let authModule: typeof import("./auth.js");
let storeDb: typeof import("../store/db.js");

before(async () => {
  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.GRAPH_CLIENT_ID = "test-client-id";
  process.env.GRAPH_TENANT_ID = "common";
  storeDb = await import("../store/db.js");
  storeDb.getDb();
  authModule = await import("./auth.js");
});

beforeEach(() => {
  storeDb.getDb().prepare("DELETE FROM graph_tokens").run();
});

after(() => {
  storeDb.closeDb();
  rmSync(testHome, { recursive: true, force: true });
});

test("isTokenExpired returns true for already-expired token", () => {
  assert.equal(authModule.isTokenExpired(Date.now() - 1000), true);
});

test("isTokenExpired returns true for token expiring within the 5-minute buffer", () => {
  const soonExpire = Date.now() + 2 * 60_000; // 2 minutes: within buffer
  assert.equal(authModule.isTokenExpired(soonExpire), true);
});

test("isTokenExpired returns false for a fresh token", () => {
  const fresh = Date.now() + 60 * 60_000; // 1 hour ahead
  assert.equal(authModule.isTokenExpired(fresh), false);
});

test("isTokenExpired uses nowMs override for deterministic tests", () => {
  const fixedNow = 1_000_000_000_000;
  const buffer = 5 * 60_000;
  assert.equal(authModule.isTokenExpired(fixedNow + buffer - 1, fixedNow), true); // within buffer
  assert.equal(authModule.isTokenExpired(fixedNow + buffer + 1, fixedNow), false); // outside buffer
});

test("generateCodeVerifier produces a non-empty base64url string", () => {
  const verifier = authModule.generateCodeVerifier();
  assert.ok(verifier.length > 0);
  assert.doesNotMatch(verifier, /[+/=]/); // base64url has no +, /, or = padding
});

test("generateCodeChallenge is deterministic for a given verifier", () => {
  const verifier = "test-verifier-string";
  const c1 = authModule.generateCodeChallenge(verifier);
  const c2 = authModule.generateCodeChallenge(verifier);
  assert.equal(c1, c2);
  assert.ok(c1.length > 0);
  assert.doesNotMatch(c1, /[+/=]/);
});

test("writeToken and readStoredToken round-trip correctly", () => {
  authModule.writeToken("access-abc", "refresh-xyz", 9999999);
  const stored = authModule.readStoredToken();
  assert.ok(stored !== undefined);
  assert.equal(stored.access_token, "access-abc");
  assert.equal(stored.refresh_token, "refresh-xyz");
  assert.equal(stored.expires_at, 9999999);
});

test("readStoredToken returns undefined when no token is stored", () => {
  const stored = authModule.readStoredToken();
  assert.equal(stored, undefined);
});

test("refreshAccessToken sends correct grant_type and client_id in body", async () => {
  const captured: { url: string; body: string }[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    captured.push({ url: String(input), body: String(init?.body ?? "") });
    return new Response(
      JSON.stringify({ access_token: "new-tok", refresh_token: "new-ref", expires_in: 3600, token_type: "Bearer" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    const result = await authModule.refreshAccessToken("old-refresh-token");
    assert.equal(result.access_token, "new-tok");
    assert.equal(result.refresh_token, "new-ref");
    assert.ok(captured.length === 1);
    assert.ok(captured[0].url.includes("/oauth2/v2.0/token"));
    const params = new URLSearchParams(captured[0].body);
    assert.equal(params.get("grant_type"), "refresh_token");
    assert.equal(params.get("client_id"), "test-client-id");
    assert.equal(params.get("refresh_token"), "old-refresh-token");
    assert.equal(params.get("scope"), authModule.GRAPH_SCOPES.join(" "));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("getAccessToken returns stored token when it is still fresh", async () => {
  const futureExpiry = Date.now() + 60 * 60_000;
  authModule.writeToken("valid-token", "refresh-token", futureExpiry);
  let fetchCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalled = true;
    return new Response("{}", { status: 200 });
  };
  try {
    const token = await authModule.getAccessToken();
    assert.equal(token, "valid-token");
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("getAccessToken refreshes a token that is inside the five-minute expiry buffer", async () => {
  authModule.writeToken("stale-token", "refresh-token", Date.now() + 2 * 60_000);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ access_token: "refreshed-token", refresh_token: "next-refresh", expires_in: 3600, token_type: "Bearer" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  try {
    const token = await authModule.getAccessToken({ interactive: false });
    assert.equal(token, "refreshed-token");
    const stored = authModule.readStoredToken();
    assert.equal(stored?.access_token, "refreshed-token");
    assert.equal(stored?.refresh_token, "next-refresh");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("getAccessToken in non-interactive mode throws when refresh fails", async () => {
  authModule.writeToken("stale-token", "refresh-token", Date.now() + 2 * 60_000);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("refresh failed", { status: 401 });
  try {
    await assert.rejects(
      () => authModule.getAccessToken({ interactive: false }),
      /Graph token refresh failed/i,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
