import { createHash } from "crypto";
import { existsSync, readFileSync, writeFileSync, unlinkSync, renameSync } from "fs";
import { mkdirSync } from "fs";
import { dirname } from "path";
import { execSync } from "child_process";
import { getDb } from "../store/db.js";
import { getVaultRoot } from "./paths.js";

export type WriteResult =
  | { status: "written"; path: string; wasNew: boolean }
  | { status: "skipped_user_edit"; path: string; reason: string }
  | { status: "dry_run"; path: string; diff: string }
  | { status: "failed"; path: string; error: string };

export interface WriteOptions {
  dryRun?: boolean;
  forceOverwrite?: boolean;
  noteType?: string;
  entityId?: string;
}

function sha256(content: string): string {
  return createHash("sha256").update(content, "utf-8").digest("hex");
}

function simpleDiff(oldContent: string, newContent: string): string {
  const oldLines = oldContent.split("\n");
  const newLines = newContent.split("\n");
  const lines: string[] = [];
  const maxLines = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < maxLines; i++) {
    if (oldLines[i] !== newLines[i]) {
      if (oldLines[i] !== undefined) lines.push(`- ${oldLines[i]}`);
      if (newLines[i] !== undefined) lines.push(`+ ${newLines[i]}`);
    }
  }
  return lines.slice(0, 50).join("\n");
}

function validateNoteContent(content: string): void {
  const yamlMatch = content.match(/^---\n([\s\S]*?)\n---/);
  if (!yamlMatch) return; // No frontmatter on simple notes is fine
  const frontmatter = yamlMatch[1];
  if (frontmatter.includes("{{") || frontmatter.includes("<%")) {
    throw new Error("Frontmatter contains unrendered template tags");
  }
  if (!/^type:\s*\S/m.test(frontmatter)) {
    throw new Error("Frontmatter missing required 'type' field");
  }
}

export async function safeWriteNote(
  absolutePath: string,
  content: string,
  opts?: WriteOptions,
): Promise<WriteResult> {
  // Guard: path must stay inside vault root when configured
  const vaultRoot = process.env.OBSIDIAN_VAULT_PATH;
  if (vaultRoot) {
    const resolved = absolutePath.replace(/\\/g, "/");
    const root = vaultRoot.replace(/\\/g, "/");
    if (!resolved.startsWith(root)) {
      return { status: "failed", path: absolutePath, error: `Path traversal rejected: ${absolutePath} is outside vault root` };
    }
  }

  const db = getDb();
  const newFingerprint = sha256(content);

  if (existsSync(absolutePath)) {
    let onDiskContent: string;
    try {
      onDiskContent = readFileSync(absolutePath, "utf-8");
    } catch (err) {
      return { status: "failed", path: absolutePath, error: `Could not read existing file: ${err}` };
    }

    const onDiskFingerprint = sha256(onDiskContent);
    const row = db
      .prepare(`SELECT fingerprint FROM obsidian_write_log WHERE path = ?`)
      .get(absolutePath) as { fingerprint: string } | undefined;

    if (row && onDiskFingerprint !== row.fingerprint && !opts?.forceOverwrite) {
      return {
        status: "skipped_user_edit",
        path: absolutePath,
        reason: `User has edited this note since Max last wrote it`,
      };
    }

    if (opts?.dryRun) {
      return { status: "dry_run", path: absolutePath, diff: simpleDiff(onDiskContent, content) };
    }
  } else {
    if (opts?.dryRun) {
      return { status: "dry_run", path: absolutePath, diff: simpleDiff("", content) };
    }
  }

  const wasNew = !existsSync(absolutePath);
  const tmpPath = `${absolutePath}.tmp`;
  try {
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(tmpPath, content, "utf-8");
    validateNoteContent(content);
    renameSync(tmpPath, absolutePath);
  } catch (err) {
    try { unlinkSync(tmpPath); } catch { /* ignore */ }
    return { status: "failed", path: absolutePath, error: String(err) };
  }

  db.prepare(`
    INSERT OR REPLACE INTO obsidian_write_log (path, fingerprint, written_at, note_type, entity_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(absolutePath, newFingerprint, new Date().toISOString(), opts?.noteType ?? null, opts?.entityId ?? null);

  return { status: "written", path: absolutePath, wasNew };
}

export async function rollbackNote(absolutePath: string): Promise<void> {
  const vaultRoot = getVaultRoot();
  const relativePath = absolutePath.replace(vaultRoot, "").replace(/^[/\\]/, "");
  execSync(`git -C "${vaultRoot}" checkout HEAD -- "${relativePath}"`, { stdio: "pipe" });
  getDb().prepare(`DELETE FROM obsidian_write_log WHERE path = ?`).run(absolutePath);
}
