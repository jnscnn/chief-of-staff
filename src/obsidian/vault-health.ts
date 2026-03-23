import { join } from "path";
import { readdirSync, statSync, readFileSync, existsSync } from "fs";
import { getVaultRoot } from "./paths.js";

export interface VaultHealthReport {
  staleNotes: Array<{ path: string; daysSinceUpdate: number; type: string }>;
  orphanedTasks: Array<{ path: string; taskText: string }>;
  inboxFileCount: number;
  generatedAt: Date;
}

const NOTE_TYPE_RE = /^type:\s*(.+)$/m;
const TASK_RE = /^- \[[ x]\] (.+)$/gm;
const STALE_DAYS = 30;

function walkMarkdown(dir: string, results: string[]): void {
  if (!existsSync(dir)) return;
  let entries: string[];
  try { entries = readdirSync(dir); }
  catch { return; }
  for (const entry of entries) {
    if (entry.startsWith(".")) continue;
    const full = join(dir, entry);
    try {
      const stat = statSync(full);
      if (stat.isDirectory()) walkMarkdown(full, results);
      else if (entry.endsWith(".md")) results.push(full);
    } catch { /* skip */ }
  }
}

function daysSince(mtime: Date): number {
  return Math.floor((Date.now() - mtime.getTime()) / 86400000);
}

export async function runVaultHealthCheck(): Promise<VaultHealthReport> {
  const vaultRoot = getVaultRoot();
  const staleNotes: VaultHealthReport["staleNotes"] = [];
  const orphanedTasks: VaultHealthReport["orphanedTasks"] = [];

  // Scan for stale notes (skip 10 Daily Notes — they're expected to be old)
  const scanDirs = ["20 Projects", "30 Areas", "40 Resources", "50 People"];
  for (const dir of scanDirs) {
    const files: string[] = [];
    walkMarkdown(join(vaultRoot, dir), files);
    for (const filePath of files) {
      try {
        const stat = statSync(filePath);
        const days = daysSince(stat.mtime);
        if (days >= STALE_DAYS) {
          const content = readFileSync(filePath, "utf-8");
          const typeMatch = content.match(NOTE_TYPE_RE);
          staleNotes.push({
            path: filePath.replace(vaultRoot, "").replace(/^[/\\]/, ""),
            daysSinceUpdate: days,
            type: typeMatch ? typeMatch[1].trim() : "unknown",
          });
        }
      } catch { /* skip */ }
    }
  }

  // Scan meeting notes for orphaned tasks (open tasks in old notes)
  const meetingFiles: string[] = [];
  walkMarkdown(join(vaultRoot, "20 Projects"), meetingFiles);
  walkMarkdown(join(vaultRoot, "30 Areas"), meetingFiles);

  for (const filePath of meetingFiles) {
    if (!filePath.endsWith(".md")) continue;
    try {
      const content = readFileSync(filePath, "utf-8");
      if (!content.includes("type: meeting-note")) continue;
      const stat = statSync(filePath);
      if (daysSince(stat.mtime) < 14) continue; // Only flag old notes
      const matches = [...content.matchAll(TASK_RE)];
      for (const match of matches) {
        if (match[0].includes("[ ]")) { // Open task only
          orphanedTasks.push({
            path: filePath.replace(vaultRoot, "").replace(/^[/\\]/, ""),
            taskText: match[1].trim(),
          });
        }
      }
    } catch { /* skip */ }
  }

  // Count inbox files
  let inboxFileCount = 0;
  try {
    inboxFileCount = readdirSync(join(vaultRoot, "00 Inbox"))
      .filter((f) => f.endsWith(".md")).length;
  } catch { /* skip */ }

  return {
    staleNotes: staleNotes.sort((a, b) => b.daysSinceUpdate - a.daysSinceUpdate),
    orphanedTasks,
    inboxFileCount,
    generatedAt: new Date(),
  };
}
