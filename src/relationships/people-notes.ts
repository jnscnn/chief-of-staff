import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative } from "node:path";
import { chiefOfStaffProfile } from "../config.js";
import type { ContactRecord } from "../store/work-context.js";
import { getContacts } from "../store/work-context.js";

export interface PeopleNoteFrontmatter {
  type: "people";
  name: string;
  aliases?: string[];
  email?: string;
  account?: string;
  role?: string;
  priority?: "critical" | "high" | "normal" | "low";
  health_score?: number;
  last_interaction?: string;
  cadence?: "weekly" | "biweekly" | "monthly" | "quarterly" | "as-needed";
  met_via?: string;
  topics?: string[];
  linkedin?: string;
  created?: string;
  updated?: string;
}

export interface PeopleNoteScanResult {
  filename: string;
  hasStandardFrontmatter: boolean;
  missingFields: string[];
  contactMatch: number | null;
}

const FRONTMATTER_ORDER = [
  "type",
  "name",
  "aliases",
  "email",
  "account",
  "role",
  "priority",
  "health_score",
  "last_interaction",
  "cadence",
  "met_via",
  "topics",
  "linkedin",
  "created",
  "updated",
] as const satisfies ReadonlyArray<keyof PeopleNoteFrontmatter>;

type FrontmatterKey = (typeof FRONTMATTER_ORDER)[number];

interface FrontmatterBlock {
  frontmatter: string;
  contentStart: number;
  content: string;
}

interface FrontmatterFieldBlock {
  key: string;
  lines: string[];
}

interface ParsedPeopleNoteFields extends Partial<PeopleNoteFrontmatter> {
  rawType?: string;
}

function normalizeNewlines(content: string): string {
  return content.replace(/\r\n/g, "\n");
}

function stripQuotes(value: string): string {
  return value.trim().replace(/^["']|["']$/g, "").trim();
}

function isYamlListItem(line: string): boolean {
  return /^\s*-\s+/.test(line);
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function inferNameFromContent(content: string): string {
  const headingMatch = normalizeNewlines(content).match(/^(?:---\n[\s\S]*?\n---\n+)?#\s+(.+?)\s*$/m);
  return headingMatch ? headingMatch[1].trim() : "";
}

function extractFrontmatterBlock(content: string): FrontmatterBlock | null {
  const normalized = normalizeNewlines(content);
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match || match.index == null) {
    return null;
  }

  const fullMatch = match[0];
  return {
    frontmatter: match[1],
    contentStart: fullMatch.length,
    content: normalized,
  };
}

function parseYamlScalar(rawValue: string): string | number | undefined {
  const value = rawValue.trim();
  if (!value) {
    return undefined;
  }
  if (/^-?\d+(?:\.\d+)?$/.test(value)) {
    return Number(value);
  }
  return stripQuotes(value);
}

function parseYamlStringArray(lines: string[], startIndex: number): { values: string[]; nextIndex: number } {
  const values: string[] = [];
  let index = startIndex;

  while (index < lines.length && isYamlListItem(lines[index])) {
    values.push(stripQuotes(lines[index].replace(/^\s*-\s+/, "")));
    index += 1;
  }

  return { values, nextIndex: index };
}

function splitFrontmatterFields(frontmatter: string): FrontmatterFieldBlock[] {
  const blocks: FrontmatterFieldBlock[] = [];
  const lines = normalizeNewlines(frontmatter).split("\n");
  let current: FrontmatterFieldBlock | null = null;

  for (const line of lines) {
    if (/^[A-Za-z0-9_-]+:/.test(line)) {
      if (current) {
        blocks.push(current);
      }
      current = {
        key: line.slice(0, line.indexOf(":")).trim(),
        lines: [line],
      };
      continue;
    }

    if (current) {
      current.lines.push(line);
      continue;
    }

    blocks.push({ key: "", lines: [line] });
  }

  if (current) {
    blocks.push(current);
  }

  return blocks;
}

function formatYamlString(value: string): string {
  if (!value) {
    return "\"\"";
  }

  const needsQuotes =
    isIsoDate(value) ||
    /[:#[\]{}]|^\s|\s$/.test(value) ||
    /^(true|false|null|undefined|-?\d+(?:\.\d+)?)$/i.test(value) ||
    value.includes("\"");

  if (!needsQuotes) {
    return value;
  }

  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
}

function serializeField(key: FrontmatterKey, value: PeopleNoteFrontmatter[FrontmatterKey]): string[] {
  if (value == null) {
    return [];
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return [];
    }
    return [
      `${key}:`,
      ...value.map((entry) => `  - ${formatYamlString(entry)}`),
    ];
  }

  if (typeof value === "number") {
    return [`${key}: ${value}`];
  }

  return [`${key}: ${formatYamlString(value)}`];
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => value === right[index]);
  }
  return left === right;
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const value of values) {
    const normalized = value.trim();
    if (!normalized) {
      continue;
    }
    const key = normalized.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(normalized);
  }

  return merged;
}

function pickDefined<T>(value: T | null | undefined): T | undefined {
  return value == null ? undefined : value;
}

function normalizeDate(value: string | null | undefined): string | undefined {
  const normalized = pickDefined(value)?.trim();
  if (!normalized) {
    return undefined;
  }
  return normalized.length >= 10 ? normalized.slice(0, 10) : normalized;
}

function getDesiredFrontmatterValue(
  frontmatter: PeopleNoteFrontmatter,
  key: FrontmatterKey,
): PeopleNoteFrontmatter[FrontmatterKey] {
  return frontmatter[key];
}

function parseContactMatch(frontmatter: PeopleNoteFrontmatter): number | null {
  if (frontmatter.email) {
    const exactEmailMatch = getContacts({ query: frontmatter.email, limit: 10 })
      .find((contact) => contact.email?.toLowerCase() === frontmatter.email?.toLowerCase());
    if (exactEmailMatch) {
      return exactEmailMatch.id;
    }
  }

  if (!frontmatter.name) {
    return null;
  }

  const exactNameMatch = getContacts({ query: frontmatter.name, limit: 10 })
    .find((contact) => contact.name.trim().toLowerCase() === frontmatter.name.trim().toLowerCase());

  return exactNameMatch?.id ?? null;
}

function buildNotePath(vaultPath: string, notePath: string): string {
  return isAbsolute(notePath) ? notePath : join(vaultPath, notePath);
}

async function collectMarkdownFiles(directory: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const files = await Promise.all(entries.map(async (entry) => {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      return collectMarkdownFiles(fullPath);
    }
    return entry.isFile() && entry.name.endsWith(".md") ? [fullPath] : [];
  }));

  return files.flat().sort((left, right) => left.localeCompare(right));
}

function parseKnownFrontmatterValues(frontmatter: string, fullContent: string): ParsedPeopleNoteFields {
  const result: ParsedPeopleNoteFields = {};
  const lines = normalizeNewlines(frontmatter).split("\n");

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fieldMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!fieldMatch) {
      continue;
    }

    const key = fieldMatch[1] as FrontmatterKey;
    if (!FRONTMATTER_ORDER.includes(key)) {
      continue;
    }

    const inlineValue = fieldMatch[2];
    if (!inlineValue) {
      const { values, nextIndex } = parseYamlStringArray(lines, index + 1);
      if (values.length > 0) {
        if (key === "aliases") {
          result.aliases = values;
        } else if (key === "topics") {
          result.topics = values;
        }
        index = nextIndex - 1;
      }
      continue;
    }

    const scalar = parseYamlScalar(inlineValue);
    if (scalar == null) {
      continue;
    }

    if (key === "health_score") {
      if (typeof scalar === "number") {
        result.health_score = scalar;
      }
      continue;
    }

    if (typeof scalar === "string") {
      switch (key) {
        case "type":
          result.rawType = scalar;
          if (scalar === "people") {
            result.type = "people";
          }
          break;
        case "name":
          result.name = scalar;
          break;
        case "email":
          result.email = scalar;
          break;
        case "account":
          result.account = scalar;
          break;
        case "role":
          result.role = scalar;
          break;
        case "priority":
          result.priority = scalar as PeopleNoteFrontmatter["priority"];
          break;
        case "last_interaction":
          result.last_interaction = scalar;
          break;
        case "cadence":
          result.cadence = scalar as PeopleNoteFrontmatter["cadence"];
          break;
        case "met_via":
          result.met_via = scalar;
          break;
        case "linkedin":
          result.linkedin = scalar;
          break;
        case "created":
          result.created = scalar;
          break;
        case "updated":
          result.updated = scalar;
          break;
      }
    }
  }

  if (!result.name) {
    const inferredName = inferNameFromContent(fullContent);
    if (inferredName) {
      result.name = inferredName;
    }
  }

  return result;
}

function applyStandardFrontmatter(content: string, desired: PeopleNoteFrontmatter): string {
  const block = extractFrontmatterBlock(content);
  const desiredKeys = new Set<FrontmatterKey>(FRONTMATTER_ORDER.filter((key) => getDesiredFrontmatterValue(desired, key) != null));

  if (!block) {
    const serialized = serializePeopleNoteFrontmatter(desired);
    const trimmedContent = normalizeNewlines(content).replace(/^\n+/, "");
    return `${serialized}${trimmedContent ? `${trimmedContent}\n` : ""}`;
  }

  const existingValues = parseKnownFrontmatterValues(block.frontmatter, block.content);
  const updatedBlocks: string[] = [];
  const fields = splitFrontmatterFields(block.frontmatter);

  for (const field of fields) {
    if (!field.key || !FRONTMATTER_ORDER.includes(field.key as FrontmatterKey)) {
      updatedBlocks.push(field.lines.join("\n"));
      continue;
    }

    const key = field.key as FrontmatterKey;
    const desiredValue = getDesiredFrontmatterValue(desired, key);
    if (desiredValue == null) {
      updatedBlocks.push(field.lines.join("\n"));
      continue;
    }

    const existingValue = key === "type" ? (existingValues.rawType ?? existingValues.type) : existingValues[key];
    if (valuesEqual(existingValue, desiredValue)) {
      updatedBlocks.push(field.lines.join("\n"));
    } else {
      updatedBlocks.push(serializeField(key, desiredValue).join("\n"));
    }
    desiredKeys.delete(key);
  }

  for (const key of FRONTMATTER_ORDER) {
    if (!desiredKeys.has(key)) {
      continue;
    }
    const desiredValue = getDesiredFrontmatterValue(desired, key);
    if (desiredValue == null) {
      continue;
    }
    updatedBlocks.push(serializeField(key, desiredValue).join("\n"));
  }

  const rebuiltFrontmatter = updatedBlocks.join("\n");
  const rest = block.content.slice(block.contentStart);
  return `---\n${rebuiltFrontmatter}\n---\n${rest}`;
}

export function parsePeopleNoteFrontmatter(content: string): PeopleNoteFrontmatter | null {
  const block = extractFrontmatterBlock(content);
  if (!block) {
    return null;
  }

  const parsed = parseKnownFrontmatterValues(block.frontmatter, block.content);
  return {
    type: "people",
    name: parsed.name ?? "",
    aliases: parsed.aliases,
    email: parsed.email,
    account: parsed.account,
    role: parsed.role,
    priority: parsed.priority,
    health_score: parsed.health_score,
    last_interaction: parsed.last_interaction,
    cadence: parsed.cadence,
    met_via: parsed.met_via,
    topics: parsed.topics,
    linkedin: parsed.linkedin,
    created: parsed.created,
    updated: parsed.updated,
  };
}

export function serializePeopleNoteFrontmatter(fm: PeopleNoteFrontmatter): string {
  const lines = FRONTMATTER_ORDER.flatMap((key) => serializeField(key, fm[key]));
  return `---\n${lines.join("\n")}\n---\n`;
}

export function mergePeopleNoteFrontmatter(
  existing: Partial<PeopleNoteFrontmatter>,
  updates: Partial<PeopleNoteFrontmatter>,
): PeopleNoteFrontmatter {
  const aliases = uniqueStrings([...(existing.aliases ?? []), ...(updates.aliases ?? [])]);
  const topics = uniqueStrings([...(existing.topics ?? []), ...(updates.topics ?? [])]);

  return {
    type: "people",
    name: updates.name ?? existing.name ?? "",
    aliases: aliases.length > 0 ? aliases : undefined,
    email: updates.email ?? existing.email,
    account: updates.account ?? existing.account,
    role: updates.role ?? existing.role,
    priority: updates.priority ?? existing.priority,
    health_score: updates.health_score ?? existing.health_score,
    last_interaction: updates.last_interaction ?? existing.last_interaction,
    cadence: updates.cadence ?? existing.cadence,
    met_via: updates.met_via ?? existing.met_via,
    topics: topics.length > 0 ? topics : undefined,
    linkedin: updates.linkedin ?? existing.linkedin,
    created: updates.created ?? existing.created,
    updated: updates.updated ?? existing.updated,
  };
}

export async function updatePeopleNoteFromContact(
  vaultPath: string,
  notePath: string,
  contact: ContactRecord,
): Promise<boolean> {
  const absolutePath = buildNotePath(vaultPath, notePath);
  const originalContent = await readFile(absolutePath, "utf-8");
  const existing = parsePeopleNoteFrontmatter(originalContent);
  const filenameName = basename(notePath, ".md");
  const today = new Date().toISOString().slice(0, 10);

  const merged = mergePeopleNoteFrontmatter(existing ?? {}, {
    name: contact.name || existing?.name || filenameName,
    email: pickDefined(contact.email),
    role: pickDefined(contact.role) ?? pickDefined(contact.relationship),
    priority: contact.priority,
    health_score: pickDefined(contact.health_score),
    last_interaction: normalizeDate(contact.last_interaction),
    created: existing?.created ?? today,
  });

  const normalizedOriginal = normalizeNewlines(originalContent);
  const contentWithoutTimestamp = applyStandardFrontmatter(originalContent, merged);
  if (contentWithoutTimestamp === normalizedOriginal) {
    return false;
  }

  const finalContent = applyStandardFrontmatter(contentWithoutTimestamp, {
    ...merged,
    updated: today,
  });
  await writeFile(absolutePath, finalContent, "utf-8");
  return true;
}

export async function scanPeopleNotes(vaultPath: string): Promise<PeopleNoteScanResult[]> {
  const peopleDirectory = join(vaultPath, "50 People");
  const files = await collectMarkdownFiles(peopleDirectory);
  const results: PeopleNoteScanResult[] = [];

  for (const file of files) {
    const content = await readFile(file, "utf-8");
    const frontmatterBlock = extractFrontmatterBlock(content);
    const parsedFields = frontmatterBlock ? parseKnownFrontmatterValues(frontmatterBlock.frontmatter, content) : null;
    const frontmatter = parsePeopleNoteFrontmatter(content);
    const hasExplicitNameField = frontmatterBlock
      ? /^\s*name\s*:/m.test(frontmatterBlock.frontmatter)
      : false;
    const missingFields: string[] = [];

    if (!frontmatter) {
      missingFields.push("type", "name");
    } else {
      if (parsedFields?.rawType !== "people") {
        missingFields.push("type");
      }
      if (!hasExplicitNameField) {
        missingFields.push("name");
      }
    }

    const hasStandardFrontmatter = frontmatter != null
      && parsedFields?.rawType === "people"
      && hasExplicitNameField;

    results.push({
      filename: relative(vaultPath, file),
      hasStandardFrontmatter,
      missingFields,
      contactMatch: frontmatter ? parseContactMatch(frontmatter) : null,
    });
  }

  return results;
}

export async function syncHealthToVault(): Promise<number> {
  const vaultPath = process.env.OBSIDIAN_VAULT_PATH || chiefOfStaffProfile.vaultHint;
  const scanResults = await scanPeopleNotes(vaultPath);
  const contacts = getContacts({ limit: 1000 });
  const contactsById = new Map(contacts.map((contact) => [contact.id, contact] as const));

  let updatedCount = 0;
  for (const result of scanResults) {
    if (result.contactMatch == null) {
      continue;
    }
    const contact = contactsById.get(result.contactMatch);
    if (!contact) {
      continue;
    }
    const changed = await updatePeopleNoteFromContact(vaultPath, result.filename, contact);
    if (changed) {
      updatedCount += 1;
    }
  }

  return updatedCount;
}
