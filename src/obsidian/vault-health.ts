import { join } from "path";
import { readdirSync, statSync, readFileSync, existsSync } from "fs";
import { getVaultRoot, loadProjectRegistry } from "./paths.js";

export interface VaultHealthReport {
  staleNotes: Array<{ path: string; daysSinceUpdate: number; type: string }>;
  peopleWithoutRecentInteractions: Array<{ path: string; name: string; lastInteraction: string | null; daysSinceInteraction: number | null }>;
  projectsWithoutLinkedTasks: Array<{ projectId: string | null; project: string; path: string }>;
  orphanedTasks: Array<{ path: string; taskText: string }>;
  inboxFileCount: number;
  generatedAt: Date;
}

const NOTE_TYPE_RE = /^type:\s*(.+)$/m;
const TASK_RE = /^- \[[ x]\] (.+)$/gm;
const TODOIST_TASK_LINK_RE = /todoist\.com\/(?:app|showTask)/i;
const LAST_CONTACT_RE = /^last-contact:\s*["']?(\d{4}-\d{2}-\d{2})["']?$/m;
const STALE_DAYS = 30;
const PEOPLE_STALE_DAYS = 45;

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

function toVaultRelativePath(vaultRoot: string, filePath: string): string {
  return filePath.replace(vaultRoot, "").replace(/^[/\\]/, "");
}

function parseLastInteraction(content: string): { lastInteraction: string | null; daysSinceInteraction: number | null } {
  const match = content.match(LAST_CONTACT_RE);
  if (!match) {
    return { lastInteraction: null, daysSinceInteraction: null };
  }

  const lastInteraction = match[1];
  const timestamp = new Date(lastInteraction).getTime();
  if (Number.isNaN(timestamp)) {
    return { lastInteraction, daysSinceInteraction: null };
  }

  return {
    lastInteraction,
    daysSinceInteraction: Math.floor((Date.now() - timestamp) / 86400000),
  };
}

function projectHasLinkedTasks(folderPath: string): boolean {
  const files: string[] = [];
  walkMarkdown(folderPath, files);
  for (const filePath of files) {
    try {
      const content = readFileSync(filePath, "utf-8");
      if (TASK_RE.test(content) || TODOIST_TASK_LINK_RE.test(content)) {
        TASK_RE.lastIndex = 0;
        return true;
      }
      TASK_RE.lastIndex = 0;
    } catch {
      TASK_RE.lastIndex = 0;
    }
  }
  return false;
}

export async function scanVaultHealth(): Promise<VaultHealthReport> {
  const vaultRoot = getVaultRoot();
  const staleNotes: VaultHealthReport["staleNotes"] = [];
  const peopleWithoutRecentInteractions: VaultHealthReport["peopleWithoutRecentInteractions"] = [];
  const projectsWithoutLinkedTasks: VaultHealthReport["projectsWithoutLinkedTasks"] = [];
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
            path: toVaultRelativePath(vaultRoot, filePath),
            daysSinceUpdate: days,
            type: typeMatch ? typeMatch[1].trim() : "unknown",
          });
          if (filePath.includes(`${join("50 People", "")}`)) {
            const interaction = parseLastInteraction(content);
            if (
              interaction.lastInteraction === null
              || (interaction.daysSinceInteraction !== null && interaction.daysSinceInteraction >= PEOPLE_STALE_DAYS)
            ) {
              peopleWithoutRecentInteractions.push({
                path: toVaultRelativePath(vaultRoot, filePath),
                name: filePath.split(/[/\\]/).pop()?.replace(/\.md$/, "") ?? filePath,
                lastInteraction: interaction.lastInteraction,
                daysSinceInteraction: interaction.daysSinceInteraction,
              });
            }
          }
        } else if (filePath.includes(`${join("50 People", "")}`)) {
          const content = readFileSync(filePath, "utf-8");
          const interaction = parseLastInteraction(content);
          if (
            interaction.lastInteraction === null
            || (interaction.daysSinceInteraction !== null && interaction.daysSinceInteraction >= PEOPLE_STALE_DAYS)
          ) {
            peopleWithoutRecentInteractions.push({
              path: toVaultRelativePath(vaultRoot, filePath),
              name: filePath.split(/[/\\]/).pop()?.replace(/\.md$/, "") ?? filePath,
              lastInteraction: interaction.lastInteraction,
              daysSinceInteraction: interaction.daysSinceInteraction,
            });
          }
        }
      } catch { /* skip */ }
    }
  }

  const projectEntries = await loadProjectRegistry().catch(() => []);
  const activeProjects = projectEntries.filter((entry) => entry.status === "active");
  for (const entry of activeProjects) {
    try {
      if (!projectHasLinkedTasks(entry.folderPath)) {
        projectsWithoutLinkedTasks.push({
          projectId: entry.id,
          project: entry.displayName,
          path: toVaultRelativePath(vaultRoot, entry.folderPath),
        });
      }
    } catch { /* skip */ }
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
            path: toVaultRelativePath(vaultRoot, filePath),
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
    peopleWithoutRecentInteractions: peopleWithoutRecentInteractions.sort((a, b) => {
      const left = a.daysSinceInteraction ?? Number.MAX_SAFE_INTEGER;
      const right = b.daysSinceInteraction ?? Number.MAX_SAFE_INTEGER;
      return right - left;
    }),
    projectsWithoutLinkedTasks,
    orphanedTasks,
    inboxFileCount,
    generatedAt: new Date(),
  };
}

export async function runVaultHealthCheck(): Promise<VaultHealthReport> {
  return scanVaultHealth();
}
