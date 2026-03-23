import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { getDb } from "../store/db.js";

export function getVaultRoot(): string {
  const p = process.env.OBSIDIAN_VAULT_PATH;
  if (!p) throw new Error("OBSIDIAN_VAULT_PATH is not set. Add it to ~/.max/.env");
  return p;
}

export interface ProjectEntry {
  id: string;
  displayName: string;
  canonicalName: string;
  folderPath: string;
  status: "active" | "downgraded" | "archived";
}

export interface ResolvedNotePath {
  absolutePath: string;
  vaultRelativePath: string;
  exists: boolean;
}

const KNOWN_AREAS: string[] = [
  "Commerzbank",
  "Commerz Real",
  "Partner Ecosystem",
  "Personal Development",
];

function parseProjectRegistry(content: string, vaultRoot: string): ProjectEntry[] {
  const entries: ProjectEntry[] = [];
  const lines = content.split("\n");
  let inActive = false;
  let inDowngraded = false;

  for (const line of lines) {
    if (/##\s*Active\s+registry/i.test(line) || /##\s*Current\s+active\s+projects/i.test(line)) {
      inActive = true; inDowngraded = false; continue;
    }
    if (/##\s*Downgraded/i.test(line)) {
      inActive = false; inDowngraded = true; continue;
    }
    if (/^##/.test(line)) { inActive = false; inDowngraded = false; }

    const tableRow = line.match(/^\|\s*(P\d{3})\s*\|\s*([^|]+)\|/);
    if (!tableRow) continue;
    const id = tableRow[1].trim();
    const displayName = tableRow[2].trim().replace(/\[\[([^\]]+)\]\]/g, "$1");
    const folderPath = join(vaultRoot, "20 Projects", displayName);
    const canonicalName = displayName.replace(/^P\d{3}\s*-\s*/, "");
    const status: ProjectEntry["status"] = inActive ? "active" : inDowngraded ? "downgraded" : "archived";
    if (inActive || inDowngraded) {
      entries.push({ id, displayName, canonicalName, folderPath, status });
    }
  }
  return entries;
}

export async function loadProjectRegistry(opts?: { forceRefresh?: boolean }): Promise<ProjectEntry[]> {
  const db = getDb();
  const now = new Date().toISOString();

  if (!opts?.forceRefresh) {
    const cached = db
      .prepare(`SELECT project_id, display_name, canonical_name, folder_path, status FROM obsidian_project_cache WHERE expires_at > ?`)
      .all(now) as Array<{ project_id: string; display_name: string; canonical_name: string; folder_path: string; status: string }>;
    if (cached.length > 0) {
      return cached.map((r) => ({
        id: r.project_id,
        displayName: r.display_name,
        canonicalName: r.canonical_name,
        folderPath: r.folder_path,
        status: r.status as ProjectEntry["status"],
      }));
    }
  }

  const vaultRoot = getVaultRoot();
  const registryPath = join(vaultRoot, "20 Projects", "_Project Registry.md");
  if (!existsSync(registryPath)) {
    console.warn("[obsidian] _Project Registry.md not found:", registryPath);
    return [];
  }

  let entries: ProjectEntry[] = [];
  try {
    entries = parseProjectRegistry(readFileSync(registryPath, "utf-8"), vaultRoot);
  } catch (err) {
    console.error("[obsidian] Failed to parse project registry:", err);
    const stale = db
      .prepare(`SELECT project_id, display_name, canonical_name, folder_path, status FROM obsidian_project_cache`)
      .all() as Array<{ project_id: string; display_name: string; canonical_name: string; folder_path: string; status: string }>;
    return stale.map((r) => ({
      id: r.project_id, displayName: r.display_name, canonicalName: r.canonical_name,
      folderPath: r.folder_path, status: r.status as ProjectEntry["status"],
    }));
  }

  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const upsert = db.prepare(`
    INSERT OR REPLACE INTO obsidian_project_cache (project_id, display_name, canonical_name, folder_path, status, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const entry of entries) {
    upsert.run(entry.id, entry.displayName, entry.canonicalName, entry.folderPath, entry.status, expiresAt);
  }
  return entries;
}

export async function resolveMeetingNoteFolder(
  projectId: string | null,
  areaName: string | null,
): Promise<{ folderPath: string; source: "project" | "area" | "inbox"; label: string }> {
  let vaultRoot: string;
  try { vaultRoot = getVaultRoot(); }
  catch { return { folderPath: "", source: "inbox", label: "00 Inbox" }; }

  if (projectId) {
    const registry = await loadProjectRegistry();
    const entry = registry.find((e) => e.id === projectId && e.status === "active");
    if (entry && existsSync(entry.folderPath)) {
      return { folderPath: entry.folderPath, source: "project", label: entry.displayName };
    }
  }

  if (areaName) {
    const normalized = KNOWN_AREAS.find((a) => a.toLowerCase() === areaName.toLowerCase());
    if (normalized) {
      const meetingsPath = join(vaultRoot, "30 Areas", normalized, "Meetings");
      return { folderPath: meetingsPath, source: "area", label: normalized };
    }
  }

  console.warn(`[obsidian] Cannot resolve project/area — routing to 00 Inbox (projectId=${projectId}, areaName=${areaName})`);
  return { folderPath: join(vaultRoot, "00 Inbox"), source: "inbox", label: "00 Inbox" };
}

export function formatMeetingNoteFilename(date: Date, title: string): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const safe = title.replace(/[/\\:*?"<>|]/g, "-").trim();
  return `${day}.${month}. ${safe}.md`;
}

export async function resolvePersonNotePath(displayName: string, email?: string): Promise<ResolvedNotePath | null> {
  const db = getDb();
  const normalized = displayName.toLowerCase().trim();

  const exact = db
    .prepare(`SELECT vault_path FROM obsidian_person_index WHERE display_name = ?`)
    .get(normalized) as { vault_path: string } | undefined;
  if (exact) {
    return {
      absolutePath: exact.vault_path,
      vaultRelativePath: exact.vault_path.replace(getVaultRoot(), "").replace(/^[/\\]/, ""),
      exists: existsSync(exact.vault_path),
    };
  }

  const firstName = normalized.split(" ")[0];
  if (firstName && firstName.length > 2) {
    const partial = db
      .prepare(`SELECT vault_path FROM obsidian_person_index WHERE display_name LIKE ?`)
      .all(`${firstName}%`) as Array<{ vault_path: string }>;
    if (partial.length === 1) {
      return {
        absolutePath: partial[0].vault_path,
        vaultRelativePath: partial[0].vault_path.replace(getVaultRoot(), "").replace(/^[/\\]/, ""),
        exists: existsSync(partial[0].vault_path),
      };
    }
  }

  return null;
}

export function resolveWeeklyReviewPath(weekLabel: string): ResolvedNotePath {
  const vaultRoot = getVaultRoot();
  const filename = `${weekLabel} Weekly Review.md`;
  const absolutePath = join(vaultRoot, "40 Resources", filename);
  return {
    absolutePath,
    vaultRelativePath: join("40 Resources", filename),
    exists: existsSync(absolutePath),
  };
}
