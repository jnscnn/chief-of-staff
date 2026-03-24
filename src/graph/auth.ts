import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { getDb } from "../store/db.js";
import { graphConfig } from "../config.js";

const GRAPH_AUTH_BASE = "https://login.microsoftonline.com";
export const GRAPH_SCOPES = ["Calendars.Read", "Mail.Read", "Mail.ReadWrite", "offline_access"];
const GRAPH_SCOPE = GRAPH_SCOPES.join(" ");
const REDIRECT_URI = "http://localhost:9877";
const TOKEN_EXPIRY_BUFFER_MS = 5 * 60_000;
const PKCE_TIMEOUT_MS = 5 * 60_000;

export interface StoredToken {
  access_token: string;
  refresh_token: string | null;
  expires_at: number;
}

export interface GetAccessTokenOptions {
  interactive?: boolean;
}

interface TokenApiResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
}

export function isTokenExpired(expiresAt: number, nowMs = Date.now()): boolean {
  return nowMs >= expiresAt - TOKEN_EXPIRY_BUFFER_MS;
}

export function generateCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

export function generateCodeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function readStoredToken(): StoredToken | undefined {
  const db = getDb();
  return db
    .prepare(`SELECT access_token, refresh_token, expires_at FROM graph_tokens WHERE id = 'singleton'`)
    .get() as StoredToken | undefined;
}

export function writeToken(accessToken: string, refreshToken: string | null, expiresAt: number): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO graph_tokens (id, access_token, refresh_token, expires_at)
    VALUES ('singleton', ?, ?, ?)
  `).run(accessToken, refreshToken, expiresAt);
}

function parseTokenResponse(raw: unknown): TokenApiResponse {
  const r = raw as Record<string, unknown>;
  if (typeof r.access_token !== "string" || typeof r.expires_in !== "number") {
    throw new Error("Invalid token response from Microsoft");
  }
  return {
    access_token: r.access_token,
    refresh_token: typeof r.refresh_token === "string" ? r.refresh_token : undefined,
    expires_in: r.expires_in,
    token_type: typeof r.token_type === "string" ? r.token_type : "Bearer",
  };
}

function logOAuthRequestBody(body: URLSearchParams): void {
  const sanitized = new URLSearchParams(body);
  for (const key of ["code", "code_verifier", "refresh_token"]) {
    if (sanitized.has(key)) {
      sanitized.set(key, "<redacted>");
    }
  }
  console.log(`[max] Graph auth exchange body: ${sanitized.toString()}`);
}

export async function refreshAccessToken(refreshToken: string): Promise<StoredToken> {
  if (!graphConfig.clientId) {
    throw new Error("Graph API not configured: GRAPH_CLIENT_ID is required");
  }
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: graphConfig.clientId,
    refresh_token: refreshToken,
    scope: GRAPH_SCOPE,
  });
  const resp = await fetch(`${GRAPH_AUTH_BASE}/${graphConfig.tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!resp.ok) {
    throw new Error(`Token refresh failed: HTTP ${resp.status}`);
  }
  const data = parseTokenResponse(await resp.json());
  const expiresAt = Date.now() + data.expires_in * 1000;
  const newRefresh = data.refresh_token ?? refreshToken;
  writeToken(data.access_token, newRefresh, expiresAt);
  return { access_token: data.access_token, refresh_token: newRefresh, expires_at: expiresAt };
}

async function exchangeCodeForToken(code: string, codeVerifier: string): Promise<StoredToken> {
  if (!graphConfig.clientId) {
    throw new Error("Graph API not configured: GRAPH_CLIENT_ID is required");
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: graphConfig.clientId,
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: codeVerifier,
    scope: GRAPH_SCOPE,
  });
  logOAuthRequestBody(body);
  const resp = await fetch(`${GRAPH_AUTH_BASE}/${graphConfig.tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Token exchange failed (HTTP ${resp.status}): ${text}`);
  }
  const data = parseTokenResponse(await resp.json());
  const expiresAt = Date.now() + data.expires_in * 1000;
  const stored: StoredToken = {
    access_token: data.access_token,
    refresh_token: data.refresh_token ?? null,
    expires_at: expiresAt,
  };
  writeToken(stored.access_token, stored.refresh_token, expiresAt);
  return stored;
}

function openBrowser(url: string): void {
  const platform = process.platform;
  const args: [string, string[]] =
    platform === "win32" ? ["cmd", ["/c", "start", "", url]] :
    platform === "darwin" ? ["open", [url]] :
    ["xdg-open", [url]];
  spawn(args[0], args[1], { detached: true, stdio: "ignore" }).unref();
}

async function startPkceFlow(): Promise<StoredToken> {
  if (!graphConfig.clientId) {
    throw new Error("Graph API not configured: GRAPH_CLIENT_ID is required");
  }
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = generateCodeChallenge(codeVerifier);
  const authUrl = new URL(`${GRAPH_AUTH_BASE}/${graphConfig.tenantId}/oauth2/v2.0/authorize`);
  authUrl.searchParams.set("client_id", graphConfig.clientId);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authUrl.searchParams.set("scope", GRAPH_SCOPE);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("response_mode", "query");

  return new Promise((resolve, reject) => {
   const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost:9877");
      const code = url.searchParams.get("code");
      const error = url.searchParams.get("error");
      const html = (msg: string) =>
        `<html><body style="font-family:sans-serif;padding:2rem"><h2>${msg}</h2></body></html>`;
      if (error || !code) {
        res.writeHead(200, { "Content-Type": "text/html" }).end(html("Authentication failed — you can close this tab."));
        server.close();
        reject(new Error(`OAuth error: ${error ?? "no code returned"}`));
        return;
      }
      try {
        const token = await exchangeCodeForToken(code, codeVerifier);
        res.writeHead(200, { "Content-Type": "text/html" }).end(html("Authenticated — you can close this tab."));
        server.close();
        resolve(token);
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/html" }).end(html("Token exchange failed — you can close this tab."));
        server.close();
        reject(err);
      }
    });
    const timeout = setTimeout(() => {
      server.close();
      reject(new Error("OAuth PKCE flow timed out after 5 minutes"));
    }, PKCE_TIMEOUT_MS);
    timeout.unref?.();
    server.on("error", (err) => reject(new Error(`OAuth callback server error: ${err.message}`)));
    server.listen(9877, "127.0.0.1", () => {
      console.log("[max] Graph auth: opening browser for Microsoft login...");
      openBrowser(authUrl.toString());
    });
  });
}

export async function getAccessToken(options: GetAccessTokenOptions = {}): Promise<string> {
  if (!graphConfig.isConfigured) {
    throw new Error("Graph API not configured: GRAPH_CLIENT_ID is required");
  }
  const interactive = options.interactive ?? true;
  const stored = readStoredToken();
  if (stored && !isTokenExpired(stored.expires_at)) {
    return stored.access_token;
  }
  if (stored?.refresh_token) {
    try {
      const refreshed = await refreshAccessToken(stored.refresh_token);
      return refreshed.access_token;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!interactive) {
        throw new Error(`Graph token refresh failed: ${message}`);
      }
      console.warn(`[max] Graph token refresh failed — re-authenticating via PKCE: ${message}`);
    }
  }
  if (!interactive) {
    throw new Error(
      stored
        ? "Graph authentication needs interactive re-login."
        : "Graph authentication has not been completed yet.",
    );
  }
  const fresh = await startPkceFlow();
  return fresh.access_token;
}
