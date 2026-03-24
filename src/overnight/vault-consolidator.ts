import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type Database from "better-sqlite3";
import { chiefOfStaffProfile } from "../config.js";
import {
  parsePeopleNoteFrontmatter,
  updatePeopleNoteFromContact,
} from "../relationships/people-notes.js";
import { getDb } from "../store/db.js";
import {
  getContacts,
  getWorkstreams,
  type ContactRecord,
  type WorkstreamRecord,
} from "../store/work-context.js";
import type { ConnectionInsight, EntityRef, VaultConsolidationResult } from "./types.js";

interface VaultNote {
  absolutePath: string;
  relativePath: string;
  noteType: string;
  body: string;
  wikilinks: Set<string>;
}

interface ExistingInsightRow {
  insight_type: ConnectionInsight["type"];
  source_entities_json: string;
}

interface InteractionContactRow {
  contact_id: number;
}

interface PeopleNoteIndexEntry {
  relativePath: string;
  emailKey?: string;
  nameKey?: string;
  filenameKey: string;
}

const DEFAULT_VAULT_PATH = "G:\\My Drive\\2 Work\\Obsidian\\jc-microsoft";
const RECENT_SCAN_DIRECTORIES = [
  "50 People",
  "20 Projects",
  "30 Areas",
  "10 Daily Notes",
] as const;
const ORPHAN_SCAN_DIRECTORIES = [
  "20 Projects",
  "30 Areas",
] as const;
const RECENT_NOTE_WINDOW_MS = 24 * 60 * 60 * 1000;
const ORPHAN_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_CATALOG_ITEMS = 5_000;

export async function consolidateVault(
  cycleRunId: number,
  signal: AbortSignal,
): Promise<VaultConsolidationResult> {
  const result: VaultConsolidationResult = {
    linksSuggested: 0,
    notesUpdated: 0,
    orphansFound: 0,
    interactionUpdates: 0,
  };

  const vaultPath = process.env.OBSIDIAN_VAULT_PATH || chiefOfStaffProfile.vaultHint || DEFAULT_VAULT_PATH;
  if (!vaultPath) {
    return result;
  }

  try {
    if (!existsSync(vaultPath)) {
      return result;
    }

    const db = getDb();
    const contacts = getContacts({ limit: MAX_CATALOG_ITEMS });
    const workstreams = getWorkstreams({ limit: MAX_CATALOG_ITEMS });

    throwIfAborted(signal);
    const recentNotes = RECENT_SCAN_DIRECTORIES.flatMap((directory) =>
      scanNotesModifiedSince(vaultPath, directory, Date.now() - RECENT_NOTE_WINDOW_MS, signal)
    );
    const wikilinkInsights = buildWikilinkGapInsights(recentNotes, contacts, workstreams);
    result.linksSuggested = persistPatternInsights(db, cycleRunId, wikilinkInsights, signal);

    throwIfAborted(signal);
    const peopleNoteIndex = buildPeopleNoteIndex(vaultPath, signal);
    const interactionUpdates = await updatePeopleNotesForRecentInteractions(
      db,
      vaultPath,
      contacts,
      peopleNoteIndex,
    );
    result.notesUpdated = interactionUpdates;
    result.interactionUpdates = interactionUpdates;

    throwIfAborted(signal);
    const orphanedNotes = ORPHAN_SCAN_DIRECTORIES.flatMap((directory) =>
      scanNotesModifiedBefore(vaultPath, directory, Date.now() - ORPHAN_WINDOW_MS, signal)
    );
    const orphanInsights = buildOrphanInsights(orphanedNotes, workstreams);
    result.orphansFound = persistPatternInsights(db, cycleRunId, orphanInsights, signal);

    return result;
  } catch (error) {
    console.warn(`[overnight] Vault consolidation skipped: ${getErrorMessage(error)}`);
    return result;
  }
}

function scanNotesModifiedSince(
  vaultPath: string,
  directory: string,
  cutoffMs: number,
  signal: AbortSignal,
): VaultNote[] {
  const root = join(vaultPath, directory);
  const files = collectMarkdownFiles(root, signal);
  const notes: VaultNote[] = [];

  for (const file of files) {
    throwIfAborted(signal);
    const stats = statSync(file);
    if (!stats.isFile() || stats.mtimeMs < cutoffMs) {
      continue;
    }
    notes.push(readVaultNote(vaultPath, file));
  }

  return notes;
}

function scanNotesModifiedBefore(
  vaultPath: string,
  directory: string,
  cutoffMs: number,
  signal: AbortSignal,
): VaultNote[] {
  const root = join(vaultPath, directory);
  const files = collectMarkdownFiles(root, signal);
  const notes: VaultNote[] = [];

  for (const file of files) {
    throwIfAborted(signal);
    const stats = statSync(file);
    if (!stats.isFile() || stats.mtimeMs > cutoffMs) {
      continue;
    }
    notes.push(readVaultNote(vaultPath, file));
  }

  return notes;
}

function collectMarkdownFiles(directory: string, signal: AbortSignal): string[] {
  if (!existsSync(directory)) {
    return [];
  }

  const files: string[] = [];
  const stack = [directory];

  while (stack.length > 0) {
    throwIfAborted(signal);
    const current = stack.pop();
    if (!current) {
      continue;
    }

    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        files.push(fullPath);
      }
    }
  }

  return files.sort((left, right) => left.localeCompare(right));
}

function readVaultNote(vaultPath: string, absolutePath: string): VaultNote {
  const content = readFileSync(absolutePath, "utf-8");
  const normalizedContent = normalizeNewlines(content);
  const body = stripFrontmatter(normalizedContent);

  return {
    absolutePath,
    relativePath: relative(vaultPath, absolutePath),
    noteType: parseFrontmatterType(normalizedContent),
    body,
    wikilinks: extractWikilinks(body),
  };
}

function buildWikilinkGapInsights(
  notes: VaultNote[],
  contacts: ContactRecord[],
  workstreams: WorkstreamRecord[],
): ConnectionInsight[] {
  const insights: ConnectionInsight[] = [];

  for (const note of notes) {
    const noteText = normalizeSearchText(note.body);
    if (!noteText) {
      continue;
    }

    for (const contact of contacts) {
      if (!contact.name || !isMentionCandidate(contact.name)) {
        continue;
      }
      if (note.noteType === "people" && normalizeKey(contact.name) === noteTitleKey(note.relativePath)) {
        continue;
      }
      if (!containsMention(noteText, contact.name) || note.wikilinks.has(normalizeKey(contact.name))) {
        continue;
      }

      insights.push({
        type: "pattern",
        title: `Missing people wikilink in ${note.relativePath}`,
        description: `${contact.name} appears in ${note.relativePath} but is not linked as [[${contact.name}]].`,
        sourceEntities: [
          createNoteEntity(note),
          {
            type: "contact",
            id: String(contact.id),
            name: contact.name,
            content: contact.email ?? undefined,
          },
        ],
        confidence: 0.72,
      });
    }

    for (const workstream of workstreams) {
      if (!workstream.name || !isMentionCandidate(workstream.name)) {
        continue;
      }
      if (normalizeKey(workstream.name) === noteTitleKey(note.relativePath)) {
        continue;
      }
      if (!containsMention(noteText, workstream.name) || note.wikilinks.has(normalizeKey(workstream.name))) {
        continue;
      }

      insights.push({
        type: "pattern",
        title: `Missing workstream wikilink in ${note.relativePath}`,
        description: `${workstream.name} appears in ${note.relativePath} but is not linked as [[${workstream.name}]].`,
        sourceEntities: [
          createNoteEntity(note),
          {
            type: "workstream",
            id: String(workstream.id),
            name: workstream.name,
            content: workstream.status,
          },
        ],
        confidence: 0.7,
      });
    }
  }

  return dedupeInsightsBySource(insights);
}

function buildPeopleNoteIndex(vaultPath: string, signal: AbortSignal): Map<string, PeopleNoteIndexEntry> {
  const peopleRoot = join(vaultPath, "50 People");
  const files = collectMarkdownFiles(peopleRoot, signal);
  const index = new Map<string, PeopleNoteIndexEntry>();

  for (const file of files) {
    throwIfAborted(signal);
    const content = readFileSync(file, "utf-8");
    const frontmatter = parsePeopleNoteFrontmatter(content);
    const relativePath = relative(vaultPath, file);
    const entry: PeopleNoteIndexEntry = {
      relativePath,
      emailKey: frontmatter?.email ? normalizeKey(frontmatter.email) : undefined,
      nameKey: frontmatter?.name ? normalizeKey(frontmatter.name) : undefined,
      filenameKey: noteTitleKey(relativePath),
    };

    if (entry.emailKey) {
      index.set(`email:${entry.emailKey}`, entry);
    }
    if (entry.nameKey) {
      index.set(`name:${entry.nameKey}`, entry);
    }
    index.set(`file:${entry.filenameKey}`, entry);
  }

  return index;
}

async function updatePeopleNotesForRecentInteractions(
  db: Database.Database,
  vaultPath: string,
  contacts: ContactRecord[],
  peopleNoteIndex: Map<string, PeopleNoteIndexEntry>,
): Promise<number> {
  const today = getLocalDateString(new Date());
  const interactedContacts = db.prepare(`
    SELECT DISTINCT contact_id
    FROM contact_interactions
    WHERE date(occurred_at, 'localtime') = date('now', 'localtime')
  `).all() as InteractionContactRow[];

  if (interactedContacts.length === 0) {
    return 0;
  }

  const contactsById = new Map(contacts.map((contact) => [contact.id, contact] as const));
  const updatedPaths = new Set<string>();

  for (const row of interactedContacts) {
    const contact = contactsById.get(row.contact_id);
    if (!contact) {
      continue;
    }

    const note = resolvePeopleNote(contact, peopleNoteIndex);
    if (!note || updatedPaths.has(note.relativePath)) {
      continue;
    }

    const changed = await updatePeopleNoteFromContact(vaultPath, note.relativePath, {
      ...contact,
      last_interaction: today,
    });
    if (changed) {
      updatedPaths.add(note.relativePath);
    }
  }

  return updatedPaths.size;
}

function resolvePeopleNote(
  contact: ContactRecord,
  peopleNoteIndex: Map<string, PeopleNoteIndexEntry>,
): PeopleNoteIndexEntry | undefined {
  const emailKey = contact.email ? `email:${normalizeKey(contact.email)}` : undefined;
  if (emailKey && peopleNoteIndex.has(emailKey)) {
    return peopleNoteIndex.get(emailKey);
  }

  const nameKey = contact.name ? `name:${normalizeKey(contact.name)}` : undefined;
  if (nameKey && peopleNoteIndex.has(nameKey)) {
    return peopleNoteIndex.get(nameKey);
  }

  const filenameKey = contact.name ? `file:${normalizeKey(contact.name)}` : undefined;
  return filenameKey ? peopleNoteIndex.get(filenameKey) : undefined;
}

function buildOrphanInsights(notes: VaultNote[], workstreams: WorkstreamRecord[]): ConnectionInsight[] {
  const insights: ConnectionInsight[] = [];

  for (const note of notes) {
    const matchedWorkstreams = workstreams.filter((workstream) =>
      note.wikilinks.has(normalizeKey(workstream.name))
      || containsMention(normalizeSearchText(note.body), workstream.name)
    );
    const activeMatches = matchedWorkstreams.filter((workstream) => workstream.status === "active");

    if (matchedWorkstreams.length > 0 && activeMatches.length === 0) {
      continue;
    }

    const scope = note.relativePath.startsWith("20 Projects") ? "project" : "area";
    const description = activeMatches.length > 0
      ? `${note.relativePath} has been stale for 90+ days while linked workstream${activeMatches.length === 1 ? "" : "s"} remain active: ${activeMatches.map((workstream) => workstream.name).join(", ")}.`
      : `${note.relativePath} has been stale for 90+ days and does not reference an active workstream.`;

    insights.push({
      type: "pattern",
      title: `Orphaned ${scope} note: ${note.relativePath}`,
      description,
      sourceEntities: [
        createNoteEntity(note),
        ...activeMatches.map((workstream) => ({
          type: "workstream",
          id: String(workstream.id),
          name: workstream.name,
          content: workstream.status,
        })),
      ],
      confidence: activeMatches.length > 0 ? 0.8 : 0.68,
    });
  }

  return dedupeInsightsBySource(insights);
}

function persistPatternInsights(
  db: Database.Database,
  cycleRunId: number,
  insights: ConnectionInsight[],
  signal: AbortSignal,
): number {
  if (insights.length === 0) {
    return 0;
  }

  const existing = db.prepare(`
    SELECT insight_type, source_entities_json
    FROM connection_insights
    WHERE insight_type = 'pattern'
      AND created_at >= datetime('now', '-14 days')
  `).all() as ExistingInsightRow[];
  const existingKeys = new Set(existing.map((row) => serializeInsightKey(row.insight_type, parseEntityRefs(row.source_entities_json))));

  const insert = db.prepare(`
    INSERT INTO connection_insights (
      insight_type,
      title,
      description,
      source_entities_json,
      confidence,
      cycle_run_id,
      expires_at
    )
    VALUES (?, ?, ?, ?, ?, ?, datetime('now', '+14 days'))
  `);

  let inserted = 0;
  const transaction = db.transaction((pending: ConnectionInsight[]) => {
    for (const insight of pending) {
      throwIfAborted(signal);
      const sourceEntities = dedupeEntityRefs(insight.sourceEntities);
      const key = serializeInsightKey(insight.type, sourceEntities);
      if (existingKeys.has(key)) {
        continue;
      }

      insert.run(
        insight.type,
        insight.title,
        insight.description,
        JSON.stringify(sourceEntities),
        insight.confidence,
        cycleRunId,
      );
      existingKeys.add(key);
      inserted += 1;
    }
  });

  transaction(insights);
  return inserted;
}

function dedupeInsightsBySource(insights: ConnectionInsight[]): ConnectionInsight[] {
  const unique = new Map<string, ConnectionInsight>();

  for (const insight of insights) {
    const sourceEntities = dedupeEntityRefs(insight.sourceEntities);
    const key = serializeInsightKey(insight.type, sourceEntities);
    if (!unique.has(key)) {
      unique.set(key, {
        ...insight,
        sourceEntities,
      });
    }
  }

  return Array.from(unique.values());
}

function dedupeEntityRefs(entities: EntityRef[]): EntityRef[] {
  const unique = new Map<string, EntityRef>();

  for (const entity of entities) {
    const key = `${entity.type}:${entity.id}`;
    if (!unique.has(key)) {
      unique.set(key, entity);
    }
  }

  return Array.from(unique.values()).sort((left, right) =>
    `${left.type}:${left.id}`.localeCompare(`${right.type}:${right.id}`)
  );
}

function parseEntityRefs(raw: string): EntityRef[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.flatMap((entry) => {
      if (!entry || typeof entry !== "object") {
        return [];
      }
      const candidate = entry as Partial<EntityRef>;
      if (typeof candidate.type !== "string" || typeof candidate.id !== "string") {
        return [];
      }
      return [{
        type: candidate.type,
        id: candidate.id,
        name: typeof candidate.name === "string" ? candidate.name : undefined,
        content: typeof candidate.content === "string" ? candidate.content : undefined,
      }];
    });
  } catch {
    return [];
  }
}

function serializeInsightKey(type: ConnectionInsight["type"], entities: EntityRef[]): string {
  return `${type}:${entities.map((entity) => `${entity.type}:${entity.id}`).sort().join("|")}`;
}

function createNoteEntity(note: VaultNote): EntityRef {
  return {
    type: "note",
    id: note.relativePath,
    name: note.relativePath,
    content: note.noteType,
  };
}

function extractWikilinks(content: string): Set<string> {
  const links = new Set<string>();
  const regex = /\[\[([^[\]]+?)\]\]/g;

  for (const match of content.matchAll(regex)) {
    const target = match[1]?.split("|")[0]?.split("#")[0]?.trim();
    if (target) {
      links.add(normalizeKey(target));
    }
  }

  return links;
}

function parseFrontmatterType(content: string): string {
  const match = normalizeNewlines(content).match(/^---\n[\s\S]*?\btype:\s*["']?([A-Za-z0-9_-]+)["']?\s*\n[\s\S]*?\n---/);
  return match?.[1]?.trim().toLowerCase() ?? "unknown";
}

function stripFrontmatter(content: string): string {
  return normalizeNewlines(content).replace(/^---\n[\s\S]*?\n---\n?/, "");
}

function normalizeNewlines(content: string): string {
  return content.replace(/\r\n/g, "\n");
}

function normalizeSearchText(content: string): string {
  return normalizeNewlines(content).replace(/\s+/g, " ").trim();
}

function containsMention(text: string, candidate: string): boolean {
  if (!text || !candidate) {
    return false;
  }

  const escaped = escapeRegExp(candidate.trim()).replace(/\s+/g, "\\s+");
  const regex = new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i");
  return regex.test(text);
}

function isMentionCandidate(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length < 4) {
    return false;
  }
  if (!trimmed.includes(" ") && trimmed.length < 6) {
    return false;
  }
  return true;
}

function noteTitleKey(relativePath: string): string {
  const filename = relativePath.split("\\").pop() ?? relativePath;
  return normalizeKey(filename.replace(/\.md$/i, ""));
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\.md$/i, "").replace(/\s+/g, " ");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw signal.reason instanceof Error ? signal.reason : new Error("Vault consolidation aborted.");
  }
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : "Unknown error.";
}
