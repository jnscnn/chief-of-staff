import { join } from "path";
import { readdirSync, statSync, readFileSync, existsSync } from "fs";
import { getDb } from "../store/db.js";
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

const PERSON_DIRS = ["Client", "Microsoft", "Partners"] as const;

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
