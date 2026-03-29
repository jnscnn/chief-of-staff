import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { exec, spawn } from "child_process";
import { promisify } from "util";
import { chiefOfStaffProfile } from "../config.js";

const SOP_FILENAMES = [
  "SOP - Meetings.md",
  "SOP - Tasks.md",
  "SOP - Escalation.md",
  "SOP - Writing.md",
  "SOP - Communication.md",
  "SOP - Obsidian.md",
  "SOP - Prioritization.md",
] as const;

const CACHE_TTL_MS = 30 * 60 * 1_000;
const QMD_TIMEOUT_MS = 15_000;
const execAsync = promisify(exec);

let cachedValue: string | undefined;
let cacheExpiresAt = 0;
let pendingLoad: Promise<string> | undefined;
let hasLoggedInitialLoad = false;

function getVaultRoot(): string {
  return process.env.OBSIDIAN_VAULT_PATH || chiefOfStaffProfile.vaultHint;
}

function stripFrontmatter(content: string): string {
  return content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, "").trim();
}

function extractBasename(fileId: string): string {
  const normalized = fileId.trim().replace(/\\/g, "/");
  const lastSegment = normalized.split("/").at(-1) ?? normalized;
  try {
    return decodeURIComponent(lastSegment);
  } catch {
    return lastSegment;
  }
}

function runCommand(command: string, args: readonly string[], timeoutMs: number): Promise<string> {
  if (process.platform === "win32") {
    const quote = (value: string): string => `"${value.replace(/"/g, "\"\"")}"`;
    const commandLine = [command, ...args].map(quote).join(" ");
    return execAsync(commandLine, { timeout: timeoutMs }).then(({ stdout }) => stdout);
  }

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`Command timed out after ${timeoutMs}ms`));
        return;
      }
      if (code !== 0) {
        reject(new Error(stderr.trim() || `Command exited with code ${code ?? "unknown"}`));
        return;
      }
      resolve(stdout);
    });
  });
}

async function loadSopsFromQmd(): Promise<string[]> {
  const searchOutput = await runCommand(
    "qmd",
    [
      "search",
      "max-operating-model sop",
      "--files",
      "--index",
      chiefOfStaffProfile.qmdIndex,
      "-c",
      "reference",
      "-n",
      "20",
    ],
    QMD_TIMEOUT_MS,
  );

  const fileIds = searchOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line) => extractBasename(line).endsWith(".md"));

  const matchedIds = SOP_FILENAMES
    .map((filename) => fileIds.find((fileId) => extractBasename(fileId) === filename))
    .filter((fileId): fileId is string => !!fileId);

  const contents = await Promise.all(
    matchedIds.map(async (fileId) => {
      const raw = await runCommand(
        "qmd",
        ["get", fileId, "--index", chiefOfStaffProfile.qmdIndex],
        QMD_TIMEOUT_MS,
      );
      return stripFrontmatter(raw);
    }),
  );

  return contents.filter((content) => content.length > 0);
}

async function loadSopsFromVault(): Promise<string[]> {
  const resourcesRoot = join(getVaultRoot(), "40 Resources");
  return SOP_FILENAMES.map((filename) => join(resourcesRoot, filename))
    .filter((filePath) => existsSync(filePath))
    .map((filePath) => stripFrontmatter(readFileSync(filePath, "utf-8")))
    .filter((content) => content.length > 0);
}

async function loadFreshSOPs(): Promise<string> {
  let sopParts: string[] = [];

  try {
    sopParts = await loadSopsFromQmd();
  } catch {
    sopParts = [];
  }

  if (sopParts.length === 0) {
    try {
      sopParts = await loadSopsFromVault();
    } catch {
      sopParts = [];
    }
  }

  const combined = sopParts.join("\n\n").trim();
  cachedValue = combined;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;

  if (combined && !hasLoggedInitialLoad) {
    console.log(`[max] Loaded ${sopParts.length} SOP(s) from Obsidian vault`);
    hasLoggedInitialLoad = true;
  }

  return combined;
}

export async function loadSOPs(): Promise<string> {
  if (cachedValue !== undefined && Date.now() < cacheExpiresAt) {
    return cachedValue;
  }

  if (!pendingLoad) {
    pendingLoad = loadFreshSOPs().finally(() => {
      pendingLoad = undefined;
    });
  }

  return pendingLoad;
}
