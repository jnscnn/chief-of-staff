import { getDb } from "../store/db.js";
import type { OvernightCycleResult, OvernightReport } from "./types.js";

interface InsightRow {
  title: string;
  description: string;
}

interface TomorrowPrepRow {
  risks_json: string | null;
}

interface RiskEntry {
  message?: string;
}

export function buildOvernightReport(cycleResult: OvernightCycleResult): OvernightReport {
  const db = getDb();
  const memoryStats = cycleResult.phases.memory_consolidation.stats;
  const tomorrowStats = cycleResult.phases.tomorrow_prep.stats;
  const vaultStats = cycleResult.phases.vault_consolidation.stats;

  const insights = db.prepare(`
    SELECT title, description
    FROM connection_insights
    WHERE cycle_run_id = ?
    ORDER BY confidence DESC, created_at DESC, id DESC
  `).all(cycleResult.runId) as InsightRow[];
  const riskDescriptions = loadRiskDescriptions(db, cycleResult.runId);

  const promoted = toCount(memoryStats.promoted);
  const demoted = toCount(memoryStats.demoted);
  const merged = toCount(memoryStats.merged);
  const reflectionsConsolidated = toCount(memoryStats.reflectionsConsolidated);
  const meetingsPrepped = toCount(tomorrowStats.meetingsPrepped);
  const risksFound = riskDescriptions.length;
  const notesUpdated = toCount(vaultStats.notesUpdated);
  const linksSuggested = toCount(vaultStats.linksSuggested);
  const orphansFound = toCount(vaultStats.orphansFound);
  const memoryChanges = promoted + demoted + merged + reflectionsConsolidated;

  const lines = [
    "## Overnight Activity",
    "",
    `**Memory:** ${promoted} facts promoted, ${demoted} demoted, ${merged} duplicates merged, ${reflectionsConsolidated} reflections consolidated.`,
    `**Connections:** ${insights.length} new insights discovered:`,
    ...insights.map((insight) => `  - ${insight.title}: ${insight.description}`),
    `**Tomorrow:** ${meetingsPrepped} meetings pre-briefed, ${risksFound} risks flagged:`,
    ...riskDescriptions.map((risk) => `  - ${risk}`),
    `**Vault:** ${notesUpdated} people notes updated, ${linksSuggested} wikilink suggestions, ${orphansFound} orphaned notes found.`,
  ];

  return {
    text: lines.join("\n"),
    hasInsights: memoryChanges > 0 || insights.length > 0 || risksFound > 0 || notesUpdated > 0 || linksSuggested > 0 || orphansFound > 0,
    insightCount: insights.length,
    meetingsPrepped,
    memoryChanges,
    risksFound,
  };
}

function loadRiskDescriptions(db: ReturnType<typeof getDb>, cycleRunId: number): string[] {
  const rows = db.prepare(`
    SELECT risks_json
    FROM tomorrow_prep
    WHERE cycle_run_id = ?
    ORDER BY meeting_time ASC, id ASC
  `).all(cycleRunId) as TomorrowPrepRow[];
  const seen = new Set<string>();
  const risks: string[] = [];

  for (const row of rows) {
    if (!row.risks_json) {
      continue;
    }

    try {
      const parsed = JSON.parse(row.risks_json) as unknown;
      if (!Array.isArray(parsed)) {
        continue;
      }

      for (const entry of parsed) {
        if (!entry || typeof entry !== "object") {
          continue;
        }
        const risk = entry as RiskEntry;
        const message = typeof risk.message === "string" ? risk.message.trim() : "";
        if (!message || seen.has(message)) {
          continue;
        }
        seen.add(message);
        risks.push(message);
      }
    } catch {
      // Ignore malformed risk payloads and keep the report flowing.
    }
  }

  return risks;
}

function toCount(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
