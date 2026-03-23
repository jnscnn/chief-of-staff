import { InlineKeyboard } from "grammy";

export interface CommandAction {
  label: string;
  callbackData: string;
}

export interface CommandPalette {
  keyboard: InlineKeyboard;
}

const PALETTE_DEFS: Record<string, CommandAction[][]> = {
  briefing: [
    [
      { label: "📬 Inbox", callbackData: "cmd:inbox" },
      { label: "📋 Tasks", callbackData: "cmd:tasks" },
      { label: "📝 Proposals", callbackData: "cmd:proposals" },
    ],
  ],
  inbox: [
    [
      { label: "📝 Proposals", callbackData: "cmd:proposals" },
      { label: "📋 Tasks", callbackData: "cmd:tasks" },
      { label: "📊 Runs", callbackData: "cmd:runs" },
    ],
  ],
  tasks: [
    [
      { label: "⏳ Pending", callbackData: "proposal:list:pending:0" },
      { label: "📊 Runs", callbackData: "cmd:runs" },
      { label: "📬 Inbox", callbackData: "cmd:inbox" },
    ],
  ],
  prep: [
    [
      { label: "📋 Tasks", callbackData: "cmd:tasks" },
      { label: "📝 Proposals", callbackData: "cmd:proposals" },
    ],
  ],
  ops: [
    [
      { label: "📝 Proposals", callbackData: "cmd:proposals" },
      { label: "📊 Runs", callbackData: "cmd:runs" },
      { label: "📋 Tasks", callbackData: "cmd:tasks" },
    ],
  ],
  status: [
    [
      { label: "📊 Runs", callbackData: "cmd:runs" },
      { label: "📝 Proposals", callbackData: "cmd:proposals" },
      { label: "👷 Workers", callbackData: "cmd:workers" },
    ],
  ],
};

export type CommandCallbackAction =
  | { kind: "cmd"; command: string };

export function buildCommandPalette(command: string): CommandPalette | undefined {
  const rows = PALETTE_DEFS[command];
  if (!rows) {
    return undefined;
  }

  const keyboard = new InlineKeyboard();
  for (const row of rows) {
    for (const action of row) {
      keyboard.text(action.label, action.callbackData);
    }
    keyboard.row();
  }

  return { keyboard };
}

export function parseCommandCallbackData(data: string): CommandCallbackAction | null {
  const parts = data.split(":");
  if (parts[0] !== "cmd" || parts.length !== 2) {
    return null;
  }
  const command = parts[1];
  if (!command || command.length === 0) {
    return null;
  }
  return { kind: "cmd", command };
}

export function buildStatusCard(
  daemon: { uptime?: string; model?: string } = {},
  workers: { total: number; running: number },
  runs: { recent: number; failed: number },
  proposals: { pending: number },
): string {
  const lines = [
    "# Max Status",
    "",
  ];

  if (daemon.model) {
    lines.push(`**Model:** ${daemon.model}`);
  }
  if (daemon.uptime) {
    lines.push(`**Uptime:** ${daemon.uptime}`);
  }

  lines.push("");
  lines.push(`👷 **Workers:** ${workers.running} active / ${workers.total} total`);
  lines.push(`📊 **Runs:** ${runs.recent} recent, ${runs.failed} failed`);
  lines.push(`📝 **Proposals:** ${proposals.pending} pending`);

  return lines.join("\n");
}
