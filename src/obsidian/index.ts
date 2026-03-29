import { existsSync } from "fs";
import { getDb } from "../store/db.js";
import { getVaultRoot, loadProjectRegistry, resolvePersonNotePath } from "./paths.js";
import { rebuildPersonIndex } from "./people.js";
import { safeWriteNote, rollbackNote, type WriteOptions, type WriteResult } from "./writer.js";
import { createOrUpdateMeetingNote, syncMeetingNotesForWindow, type MeetingNoteInput } from "./meeting-notes.js";
import { updateLastContact, findPersonNote } from "./people.js";
import {
  createWeeklyReviewDraft,
  createCurrentWeekReviewDraft,
  writeWeeklyReviewToCurrentDailyNote,
  type WeeklyReviewInput,
} from "./weekly-review.js";
import { runVaultHealthCheck, type VaultHealthReport } from "./vault-health.js";
import { prepareDailyMeetingSections, type DailyMeetingPrepResult } from "./daily-meeting-prep.js";
import { enrichDailyNote, type DailyNoteEnrichmentResult } from "./daily-note-enrichment.js";
import { postprocessMeetingNotes, type MeetingPostProcessResult } from "./meeting-postprocess.js";

export type { WriteResult, WriteOptions } from "./writer.js";
export type { MeetingNoteInput } from "./meeting-notes.js";
export type { WeeklyReviewInput } from "./weekly-review.js";
export type { VaultHealthReport } from "./vault-health.js";
export type { DailyMeetingPrepResult } from "./daily-meeting-prep.js";
export type { DailyNoteEnrichmentResult } from "./daily-note-enrichment.js";
export type { MeetingPostProcessResult } from "./meeting-postprocess.js";
export { rollbackNote } from "./writer.js";
export { prepareDailyMeetingSections } from "./daily-meeting-prep.js";
export { enrichDailyNote } from "./daily-note-enrichment.js";
export { postprocessMeetingNotes } from "./meeting-postprocess.js";
export { writeWeeklyReviewToCurrentDailyNote } from "./weekly-review.js";

export async function initObsidian(): Promise<void> {
  const vaultPath = process.env.OBSIDIAN_VAULT_PATH;
  if (!vaultPath) {
    console.warn("[obsidian] OBSIDIAN_VAULT_PATH not set — Obsidian auto-upkeep disabled. Add it to ~/.max/.env");
    return;
  }
  if (!existsSync(vaultPath)) {
    console.warn(`[obsidian] Vault path not found: ${vaultPath} — Obsidian auto-upkeep disabled.`);
    return;
  }

  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS obsidian_write_log (
      path           TEXT PRIMARY KEY,
      fingerprint    TEXT NOT NULL,
      written_at     TEXT NOT NULL,
      note_type      TEXT,
      entity_id      TEXT
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS obsidian_project_cache (
      project_id     TEXT PRIMARY KEY,
      display_name   TEXT NOT NULL,
      canonical_name TEXT NOT NULL,
      folder_path    TEXT NOT NULL,
      status         TEXT NOT NULL,
      expires_at     TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS obsidian_person_index (
      display_name   TEXT PRIMARY KEY,
      vault_path     TEXT NOT NULL,
      relationship   TEXT,
      last_indexed   TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_obsidian_write_log_entity_id
    ON obsidian_write_log (entity_id)
    WHERE entity_id IS NOT NULL
  `);

  // Warm person index in background
  rebuildPersonIndex().catch((err) => console.warn("[obsidian] Person index rebuild failed:", err));

  console.log("[obsidian] Initialized. Vault:", vaultPath);
}

export function isObsidianEnabled(): boolean {
  return !!process.env.OBSIDIAN_VAULT_PATH && existsSync(process.env.OBSIDIAN_VAULT_PATH);
}

// Orchestrator-facing tool handlers — registered in copilot/tools.ts

export async function toolCreateMeetingNote(
  input: MeetingNoteInput,
  opts?: WriteOptions,
): Promise<WriteResult> {
  if (!isObsidianEnabled()) {
    return { status: "failed", path: "", error: "Obsidian not configured (OBSIDIAN_VAULT_PATH missing)" };
  }
  return createOrUpdateMeetingNote(input, opts);
}

export async function toolUpdatePersonLastContact(
  vaultPath: string,
  newDate: Date,
  opts?: WriteOptions,
): Promise<WriteResult> {
  if (!isObsidianEnabled()) {
    return { status: "failed", path: "", error: "Obsidian not configured" };
  }
  return updateLastContact(vaultPath, newDate, opts);
}

export async function toolCreateWeeklyReviewDraft(
  input: WeeklyReviewInput,
  opts?: WriteOptions,
): Promise<WriteResult> {
  if (!isObsidianEnabled()) {
    return { status: "failed", path: "", error: "Obsidian not configured" };
  }
  return createWeeklyReviewDraft(input, opts);
}

export async function toolRunVaultHealthCheck(): Promise<VaultHealthReport | { error: string }> {
  if (!isObsidianEnabled()) {
    return { error: "Obsidian not configured" };
  }
  return runVaultHealthCheck();
}

export async function toolResolveProjectFolder(
  projectId?: string,
): Promise<Array<{ id: string; displayName: string; folderPath: string; status: string }>> {
  if (!isObsidianEnabled()) return [];
  const registry = await loadProjectRegistry();
  if (projectId) {
    return registry.filter((e) => e.id === projectId);
  }
  return registry.map((e) => ({ id: e.id, displayName: e.displayName, folderPath: e.folderPath, status: e.status }));
}

export async function toolFindPersonNote(
  displayName: string,
  email?: string,
): Promise<{ vaultPath: string; relationship: string; role: string } | null> {
  if (!isObsidianEnabled()) return null;
  const result = await findPersonNote(displayName, email);
  if (!result) return null;
  return {
    vaultPath: result.vaultPath,
    relationship: result.currentFrontmatter.relationship,
    role: result.currentFrontmatter.role,
  };
}

export async function toolSyncMeetingNotes(
  events: MeetingNoteInput[],
  opts?: WriteOptions,
): Promise<{ written: number; skipped: number; failed: number; skippedUserEdits: string[] }> {
  if (!isObsidianEnabled()) {
    return { written: 0, skipped: 0, failed: 0, skippedUserEdits: [] };
  }
  return syncMeetingNotesForWindow(events, opts);
}
