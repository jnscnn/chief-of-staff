import { join } from "path";
import { readdirSync, statSync, readFileSync, existsSync } from "fs";
import { getDb } from "../store/db.js";
import { getContacts } from "../store/work-context.js";
import { getVaultRoot, resolvePersonNotePath } from "./paths.js";
import { safeWriteNote, type WriteOptions, type WriteResult } from "./writer.js";

export interface PersonFrontmatter {
  type: "person";
  relationship: "client" | "microsoft" | "partner" | "other";
  entity: string;
  role: string;
  team: string;
  seniority: "c-level" | "senior" | "working-level" | "unknown";
  confidence: "high" | "medium" | "low";
  "full-name-needed": boolean;
  created: string;
  "last-contact": string;
  tags: string[];
}

export interface PersonInteractionAttendee {
  displayName: string;
  email?: string;
}

export interface PersonInteractionContext {
  eventId: string;
  title: string;
  occurredAt: Date;
  contextSnippet: string;
}

export interface PersonEnrichmentResult {
  updated: number;
  skippedMissing: number;
  skippedDuplicate: number;
  skippedUserEdits: number;
  failed: number;
}

const PERSON_DIRS = ["Client", "Microsoft", "Partners"] as const;

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function buildInteractionMarker(dateKey: string, eventId: string): string {
  return `<!-- max-interaction:${dateKey}:${eventId} -->`;
}

function formatInteractionTimestamp(value: Date): string {
  return value.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function formatInteractionSnippet(snippet: string): string {
  const normalized = collapseWhitespace(snippet);
  if (!normalized) return "Meeting interaction recorded.";
  if (normalized.length <= 180) return normalized;
  return `${normalized.slice(0, 177).trimEnd()}...`;
}

function appendInteractionEntry(content: string, entryLine: string): string {
  const lines = content.split("\n");
  const headingIndex = lines.findIndex((line) => line.trim() === "## Interactions");

  if (headingIndex === -1) {
    const trimmed = content.trimEnd();
    return `${trimmed}${trimmed ? "\n\n" : ""}## Interactions\n${entryLine}\n`;
  }

  let sectionEnd = lines.length;
  for (let index = headingIndex + 1; index < lines.length; index++) {
    if (/^##\s+/.test(lines[index])) {
      sectionEnd = index;
      break;
    }
  }

  let insertAt = sectionEnd;
  while (insertAt > headingIndex + 1 && lines[insertAt - 1].trim() === "") {
    insertAt--;
  }

  const insertion = sectionEnd < lines.length ? [entryLine, ""] : [entryLine];
  lines.splice(insertAt, 0, ...insertion);
  return lines.join("\n");
}

function resolveAttendeeDisplayName(attendee: PersonInteractionAttendee): string {
  const explicitName = collapseWhitespace(attendee.displayName);
  if (explicitName) return explicitName;
  if (!attendee.email) return "";

  const matches = getContacts({ query: attendee.email, limit: 5 });
  const exact = matches.find((contact) => contact.email?.toLowerCase() === attendee.email?.toLowerCase());
  return collapseWhitespace(exact?.name ?? attendee.email);
}

function parsePersonFrontmatter(content: string): PersonFrontmatter | null {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const fm = match[1];

  function field(key: string): string {
    const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
    return m ? m[1].replace(/^["']|["']$/g, "").trim() : "";
  }

  return {
    type: "person",
    relationship: field("relationship") as PersonFrontmatter["relationship"] || "other",
    entity: field("entity"),
    role: field("role"),
    team: field("team"),
    seniority: field("seniority") as PersonFrontmatter["seniority"] || "unknown",
    confidence: field("confidence") as PersonFrontmatter["confidence"] || "low",
    "full-name-needed": field("full-name-needed") === "true",
    created: field("created"),
    "last-contact": field("last-contact"),
    tags: [],
  };
}

function rewriteFrontmatterField(content: string, key: string, value: string): string {
  const fmMatch = content.match(/^(---\n[\s\S]*?\n---)/);
  if (!fmMatch) return content;
  const existing = fmMatch[1];
  const fieldRe = new RegExp(`(^${key}:\\s*)(.+)$`, "m");
  let updated: string;
  if (fieldRe.test(existing)) {
    updated = existing.replace(fieldRe, `$1${value}`);
  } else {
    // Field doesn't exist yet — insert before closing ---
    updated = existing.replace(/\n---$/, `\n${key}: ${value}\n---`);
  }
  return content.replace(existing, updated);
}

export async function rebuildPersonIndex(opts?: { forceRefresh?: boolean }): Promise<void> {
  const db = getDb();
  const vaultRoot = getVaultRoot();

  if (!opts?.forceRefresh) {
    const recent = db
      .prepare(`SELECT COUNT(*) as cnt FROM obsidian_person_index WHERE last_indexed > datetime('now', '-4 hours')`)
      .get() as { cnt: number };
    if (recent.cnt > 0) return;
  }

  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT OR REPLACE INTO obsidian_person_index (display_name, vault_path, relationship, last_indexed)
    VALUES (?, ?, ?, ?)
  `);

  for (const dir of PERSON_DIRS) {
    const dirPath = join(vaultRoot, "50 People", dir);
    if (!existsSync(dirPath)) continue;
    let files: string[];
    try {
      files = readdirSync(dirPath).filter((f) => f.endsWith(".md"));
    } catch { continue; }

    for (const file of files) {
      const filePath = join(dirPath, file);
      try {
        const content = readFileSync(filePath, "utf-8");
        const fm = parsePersonFrontmatter(content);
        const displayName = file.replace(/\.md$/, "");
        upsert.run(
          displayName.toLowerCase(),
          filePath,
          fm?.relationship ?? "other",
          now,
        );
      } catch { /* skip */ }
    }
  }
}

export async function findPersonNote(
  displayName: string,
  email?: string,
): Promise<{ vaultPath: string; currentFrontmatter: PersonFrontmatter } | null> {
  await rebuildPersonIndex();
  const resolved = await resolvePersonNotePath(displayName, email);
  if (!resolved || !resolved.exists) return null;
  try {
    const content = readFileSync(resolved.absolutePath, "utf-8");
    const fm = parsePersonFrontmatter(content);
    if (!fm) return null;
    return { vaultPath: resolved.absolutePath, currentFrontmatter: fm };
  } catch { return null; }
}

export async function updateLastContact(
  vaultPath: string,
  newDate: Date,
  opts?: WriteOptions,
): Promise<WriteResult> {
  if (!existsSync(vaultPath)) {
    return { status: "failed", path: vaultPath, error: "Person note not found" };
  }

  let content: string;
  try {
    content = readFileSync(vaultPath, "utf-8");
  } catch (err) {
    return { status: "failed", path: vaultPath, error: String(err) };
  }

  const fm = parsePersonFrontmatter(content);
  if (!fm) return { status: "failed", path: vaultPath, error: "Could not parse person note frontmatter" };

  const currentLastContact = fm["last-contact"] ? new Date(fm["last-contact"]) : null;
  if (currentLastContact && newDate <= currentLastContact) {
    return { status: "written", path: vaultPath, wasNew: false }; // No regression needed
  }

  const newDateStr = newDate.toISOString().slice(0, 10);
  const updated = rewriteFrontmatterField(content, "last-contact", `"${newDateStr}"`);
  return safeWriteNote(vaultPath, updated, { ...opts, noteType: "person" });
}

export async function enrichPersonNotes(
  attendees: PersonInteractionAttendee[],
  meetingContext: PersonInteractionContext,
  opts?: WriteOptions,
): Promise<PersonEnrichmentResult> {
  const result: PersonEnrichmentResult = {
    updated: 0,
    skippedMissing: 0,
    skippedDuplicate: 0,
    skippedUserEdits: 0,
    failed: 0,
  };
  const seenPaths = new Set<string>();
  const dateKey = meetingContext.occurredAt.toISOString().slice(0, 10);
  const marker = buildInteractionMarker(dateKey, meetingContext.eventId);
  const snippet = formatInteractionSnippet(meetingContext.contextSnippet);
  const timestamp = formatInteractionTimestamp(meetingContext.occurredAt);
  const entryLine = `- ${timestamp} — ${meetingContext.title}${snippet ? ` — ${snippet}` : ""} ${marker}`;

  for (const attendee of attendees) {
    const displayName = resolveAttendeeDisplayName(attendee);
    if (!displayName) {
      result.skippedMissing++;
      continue;
    }

    const match = await resolvePersonNotePath(displayName, attendee.email);
    if (!match?.exists || seenPaths.has(match.absolutePath)) {
      if (!match?.exists) result.skippedMissing++;
      continue;
    }
    seenPaths.add(match.absolutePath);

    let content: string;
    try {
      content = readFileSync(match.absolutePath, "utf-8");
    } catch {
      result.failed++;
      continue;
    }

    const frontmatter = parsePersonFrontmatter(content);
    if (!frontmatter) {
      result.failed++;
      continue;
    }

    let updatedContent = content;
    const currentLastContact = frontmatter["last-contact"] ? new Date(frontmatter["last-contact"]) : null;
    if (!currentLastContact || meetingContext.occurredAt > currentLastContact) {
      updatedContent = rewriteFrontmatterField(
        updatedContent,
        "last-contact",
        `"${meetingContext.occurredAt.toISOString().slice(0, 10)}"`,
      );
    }

    if (updatedContent.includes(marker)) {
      if (updatedContent === content) {
        result.skippedDuplicate++;
        continue;
      }
    } else {
      updatedContent = appendInteractionEntry(updatedContent, entryLine);
    }

    const writeResult = await safeWriteNote(match.absolutePath, updatedContent, {
      ...opts,
      noteType: "person",
      entityId: meetingContext.eventId,
    });
    if (writeResult.status === "written") result.updated++;
    else if (writeResult.status === "skipped_user_edit") result.skippedUserEdits++;
    else if (writeResult.status === "failed") result.failed++;
  }

  return result;
}

export async function scanStaleContacts(olderThanDays = 45): Promise<Array<{ name: string; vaultPath: string; daysSince: number }>> {
  const vaultRoot = getVaultRoot();
  const results: Array<{ name: string; vaultPath: string; daysSince: number }> = [];
  const now = Date.now();

  for (const dir of PERSON_DIRS) {
    const dirPath = join(vaultRoot, "50 People", dir);
    if (!existsSync(dirPath)) continue;
    let files: string[];
    try { files = readdirSync(dirPath).filter((f) => f.endsWith(".md")); }
    catch { continue; }

    for (const file of files) {
      const filePath = join(dirPath, file);
      try {
        const content = readFileSync(filePath, "utf-8");
        const fm = parsePersonFrontmatter(content);
        if (!fm?.["last-contact"]) continue;
        const lastContact = new Date(fm["last-contact"]).getTime();
        const daysSince = Math.floor((now - lastContact) / 86400000);
        if (daysSince >= olderThanDays) {
          results.push({ name: file.replace(/\.md$/, ""), vaultPath: filePath, daysSince });
        }
      } catch { /* skip */ }
    }
  }

  return results.sort((a, b) => b.daysSince - a.daysSince);
}
