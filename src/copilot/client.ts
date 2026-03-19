import { CopilotClient } from "@github/copilot-sdk";
import { primeAcceptedWorkIqSession } from "./workiq.js";

let client: CopilotClient | undefined;
let clientPromise: Promise<CopilotClient> | undefined;

export async function getClient(): Promise<CopilotClient> {
  if (client) {
    return client;
  }

  if (!clientPromise) {
    clientPromise = createClient();
  }

  try {
    return await clientPromise;
  } finally {
    clientPromise = undefined;
  }
}

/** Tear down the existing client and create a fresh one. */
export async function resetClient(): Promise<CopilotClient> {
  const activeClient = client ?? await clientPromise?.catch(() => undefined);
  clientPromise = undefined;
  client = undefined;
  if (activeClient) {
    try { await activeClient.stop(); } catch { /* best-effort */ }
  }
  return getClient();
}

export async function stopClient(): Promise<void> {
  const activeClient = client ?? await clientPromise?.catch(() => undefined);
  clientPromise = undefined;
  client = undefined;
  if (activeClient) {
    await activeClient.stop();
  }
}

async function createClient(): Promise<CopilotClient> {
  const nextClient = new CopilotClient({
    autoStart: true,
    autoRestart: true,
  });

  try {
    await nextClient.start();
    await primeAcceptedWorkIqSession(nextClient, { force: true, reason: "client-start" });
    client = nextClient;
    return nextClient;
  } catch (err) {
    try { await nextClient.stop(); } catch { /* best-effort */ }
    throw err;
  }
}
