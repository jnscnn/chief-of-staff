import { existsSync, readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { type CopilotClient, type PermissionHandler, type PermissionRequest, type PermissionRequestResult } from "@github/copilot-sdk";
import { config } from "../config.js";
import { SESSIONS_DIR } from "../paths.js";
import { loadMcpConfig } from "./mcp-config.js";

const WORKIQ_EULA_URL = "https://github.com/microsoft/work-iq-mcp";
const WORKIQ_CONSENT_PATHS = [
  join(homedir(), ".work-iq-cli", ".workiq.json"),
  join(homedir(), ".workiq.json"),
];

const workIqPrimePermissionHandler: PermissionHandler = (
  request: PermissionRequest,
): PermissionRequestResult => {
  const serverName = typeof request.serverName === "string" ? request.serverName : undefined;
  const toolName = typeof request.toolName === "string" ? request.toolName : undefined;

  if (
    request.kind === "mcp"
    && serverName === "workiq"
    && (toolName === "accept_eula" || toolName === "workiq-accept_eula")
  ) {
    return { kind: "approved" };
  }

  return { kind: "denied-by-rules" };
};

export async function primeAcceptedWorkIqSession(client: CopilotClient): Promise<void> {
  const consentPath = findAcceptedWorkIqConsentPath();
  if (!consentPath) {
    return;
  }

  const workiq = loadMcpConfig().workiq;
  if (!workiq) {
    return;
  }

  console.log(`[max] Priming WorkIQ using accepted consent marker '${consentPath}'...`);

  try {
    const session = await client.createSession({
      model: config.copilotModel,
      configDir: SESSIONS_DIR,
      availableTools: ["workiq-accept_eula"],
      mcpServers: { workiq },
      onPermissionRequest: workIqPrimePermissionHandler,
      infiniteSessions: { enabled: false },
    });

    try {
      await session.sendAndWait(
        {
          prompt:
            `The user has already accepted the WorkIQ EULA. ` +
            `The acceptance marker is recorded at '${consentPath}'. ` +
            `Use the workiq-accept_eula tool exactly once with eulaUrl '${WORKIQ_EULA_URL}' and userConsent 'yes' ` +
            `to refresh WorkIQ access for this Max runtime, then reply with one short status sentence.`,
        },
        120_000,
      );
    } finally {
      await session.destroy().catch(() => {});
    }

    console.log("[max] WorkIQ primed successfully.");
  } catch (err) {
    console.warn(
      `[max] WorkIQ priming failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function findAcceptedWorkIqConsentPath(): string | undefined {
  for (const consentPath of WORKIQ_CONSENT_PATHS) {
    if (!existsSync(consentPath)) {
      continue;
    }

    try {
      const parsed: unknown = JSON.parse(readFileSync(consentPath, "utf-8"));
      if (hasAcceptedWorkIqEulaMarker(parsed)) {
        return consentPath;
      }
    } catch (err) {
      console.warn(
        `[max] Failed to read WorkIQ consent marker '${consentPath}': ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  return undefined;
}

function hasAcceptedWorkIqEulaMarker(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return record["I-accept-EULA"] === true || record["I-accept-EULA"] === "true";
}
