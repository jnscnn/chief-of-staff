import { getDb } from "../store/db.js";
import { getAccessToken } from "./auth.js";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";
const MAIL_CACHE_KEY = "recent-24h";

export interface MailSender {
  name: string;
  email: string;
}

export interface MailMessage {
  id: string;
  from: MailSender;
  subject: string;
  bodyPreview: string;
  receivedAt: string;
  isRead: boolean;
  isFlagged: boolean;
  threadId: string;
  importance: string;
}

interface RawMessage {
  id?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  subject?: string;
  bodyPreview?: string;
  receivedDateTime?: string;
  isRead?: boolean;
  flag?: { flagStatus?: string };
  conversationId?: string;
  importance?: string;
}

export function parseMailMessage(raw: RawMessage): MailMessage {
  return {
    id: raw.id ?? "",
    from: {
      name: raw.from?.emailAddress?.name ?? "",
      email: raw.from?.emailAddress?.address ?? "",
    },
    subject: raw.subject ?? "(No subject)",
    bodyPreview: raw.bodyPreview ?? "",
    receivedAt: raw.receivedDateTime ?? "",
    isRead: raw.isRead ?? false,
    isFlagged: raw.flag?.flagStatus === "flagged",
    threadId: raw.conversationId ?? "",
    importance: raw.importance ?? "normal",
  };
}

export async function fetchRecentMail(since: Date): Promise<MailMessage[]> {
  const token = await getAccessToken();
  const sinceIso = since.toISOString();
  const filter = `((isRead eq false or flag/flagStatus eq 'flagged') or importance eq 'high') and receivedDateTime ge ${sinceIso}`;
  const url = new URL(`${GRAPH_BASE}/me/mailFolders/Inbox/messages`);
  url.searchParams.set("$filter", filter);
  url.searchParams.set(
    "$select",
    "id,from,subject,bodyPreview,receivedDateTime,isRead,flag,conversationId,importance",
  );
  url.searchParams.set("$top", "50");
  url.searchParams.set("$orderby", "receivedDateTime desc");

  const resp = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) {
    throw new Error(`Graph mail fetch failed: HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { value?: RawMessage[] };
  return (data.value ?? []).map(parseMailMessage);
}

export interface DraftCreated {
  id: string;
}

export async function createDraft(
  to: string,
  subject: string,
  body: string,
  threadId?: string,
): Promise<DraftCreated> {
  const token = await getAccessToken();
  const payload: Record<string, unknown> = {
    subject,
    body: { contentType: "Text", content: body },
    toRecipients: [{ emailAddress: { address: to } }],
  };
  if (threadId) {
    payload.conversationId = threadId;
  }
  const resp = await fetch(`${GRAPH_BASE}/me/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    throw new Error(`Graph create draft failed: HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { id?: string };
  return { id: data.id ?? "" };
}

export function cacheMailMessages(messages: MailMessage[]): void {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO graph_mail_cache (id, data, fetched_at) VALUES (?, ?, ?)`,
  ).run(MAIL_CACHE_KEY, JSON.stringify(messages), Date.now());
}

export function getCachedMailMessages(): MailMessage[] | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT data FROM graph_mail_cache WHERE id = ?`)
    .get(MAIL_CACHE_KEY) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as MailMessage[]) : null;
}
