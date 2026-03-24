import { InlineKeyboard } from "grammy";

export interface CommandAction {
  label: string;
  callbackData: string;
}

export interface CommandPalette {
  keyboard: InlineKeyboard;
}

export interface WorkflowHealthSummary {
  workflowSlug: string;
  icon: "✅" | "⚠️" | "❌";
  successRate: number;
  successfulRuns: number;
  totalRuns: number;
}

export type ContextualIntent =
  | "relationship_health"
  | "today_summary"
  | "task_query"
  | "proposal_query"
  | "system_status"
  | "follow_up"
  | "meeting_prep";

const PALETTE_DEFS: Record<string, CommandAction[][]> = {
  briefing: [
    [
      { label: "⚡ Next", callbackData: "cmd:next" },
      { label: "📬 Inbox", callbackData: "cmd:inbox" },
      { label: "📋 Tasks", callbackData: "cmd:tasks" },
      { label: "📝 Proposals", callbackData: "cmd:proposals" },
    ],
    [
      { label: "📋 Decisions", callbackData: "dec:list:active:0" },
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
      { label: "⚡ Next", callbackData: "cmd:next" },
      { label: "📋 Today", callbackData: "task:list:today:0" },
      { label: "⏰ Overdue", callbackData: "task:list:overdue:0" },
      { label: "📝 Proposals", callbackData: "proposal:list:pending:0" },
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
      { label: "⚡ Next", callbackData: "cmd:next" },
      { label: "📊 Runs", callbackData: "cmd:runs" },
      { label: "📝 Proposals", callbackData: "cmd:proposals" },
      { label: "👷 Workers", callbackData: "cmd:workers" },
    ],
    [
      { label: "▶️ Briefing", callbackData: "trigger:briefing" },
      { label: "▶️ Tasks", callbackData: "trigger:tasks" },
      { label: "▶️ Ops", callbackData: "trigger:ops" },
    ],
  ],
  decisions: [
    [
      { label: "🟢 Active", callbackData: "dec:list:active:0" },
      { label: "📋 All", callbackData: "dec:list:all:0" },
    ],
    [
      { label: "⏰ Overdue", callbackData: "dec:commit:overdue:0" },
      { label: "📌 Open", callbackData: "dec:commit:open:0" },
    ],
  ],
  next: [
    [
      { label: "📋 Decisions", callbackData: "dec:list:active:0" },
      { label: "📝 Proposals", callbackData: "proposal:list:pending:0" },
      { label: "📋 Tasks", callbackData: "task:list:today:0" },
    ],
  ],
};

export type CommandCallbackAction =
  | { kind: "cmd"; command: string }
  | { kind: "trigger"; slug: string };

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
  if (parts[0] === "cmd" && parts.length === 2) {
    const command = parts[1];
    if (!command || command.length === 0) {
      return null;
    }
    return { kind: "cmd", command };
  }
  if (parts[0] === "trigger" && parts.length === 2) {
    const slug = parts[1];
    if (!slug || slug.length === 0) {
      return null;
    }
    return { kind: "trigger", slug };
  }
  return null;
}

export function buildStatusCard(
  daemon: { uptime?: string; model?: string } = {},
  workers: { total: number; running: number },
  runs: { recent: number; failed: number },
  proposals: { pending: number },
  health: WorkflowHealthSummary[] = [],
): { text: string; keyboard: InlineKeyboard } {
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
  if (health.length > 0) {
    lines.push("");
    lines.push("**Workflow health (24h):**");
    for (const entry of health) {
      lines.push(
        `${entry.icon} ${entry.workflowSlug} — ${Math.round(entry.successRate * 100)}% (${entry.successfulRuns}/${entry.totalRuns})`,
      );
    }
  }

  const keyboard = new InlineKeyboard();

  if (proposals.pending > 0) {
    keyboard.text(`📝 ${proposals.pending} pending`, "proposal:list:pending:0");
  }
  if (runs.failed > 0) {
    keyboard.text(`⚠️ ${runs.failed} failed`, "cmd:runs");
  }
  keyboard.row();
  keyboard.text("▶️ Briefing", "trigger:briefing");
  keyboard.text("▶️ Tasks", "trigger:tasks");
  keyboard.text("▶️ Ops", "trigger:ops");

  return { text: lines.join("\n"), keyboard };
}

export function buildContextualPalette(intent: ContextualIntent): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  switch (intent) {
    case "relationship_health":
      keyboard
        .text("📅 Today", "cmd:next")
        .text("📋 Tasks", "task:list:today:0")
        .row()
        .text("📊 Status", "cmd:status");
      break;
    case "today_summary":
      keyboard
        .text("📋 Tasks", "task:list:today:0")
        .text("📝 Proposals", "proposal:list:pending:0")
        .row()
        .text("📊 Status", "cmd:status");
      break;
    case "task_query":
      keyboard
        .text("📋 Today", "task:list:today:0")
        .text("⏰ Overdue", "task:list:overdue:0")
        .row()
        .text("📝 Proposals", "proposal:list:pending:0");
      break;
    case "proposal_query":
      keyboard
        .text("📝 Pending", "proposal:list:pending:0")
        .text("✅ Approved", "proposal:list:approved:0")
        .row()
        .text("📋 Tasks", "task:list:today:0");
      break;
    case "system_status":
      keyboard
        .text("⚡ Next", "cmd:next")
        .text("📊 Runs", "cmd:runs")
        .row()
        .text("👷 Workers", "cmd:workers");
      break;
    case "follow_up":
      keyboard
        .text("📅 Today", "cmd:next")
        .text("📊 Status", "cmd:status");
      break;
    case "meeting_prep":
      keyboard
        .text("▶️ Prep", "trigger:meeting-prep-scan")
        .text("📅 Today", "cmd:next")
        .row()
        .text("📋 Tasks", "task:list:today:0");
      break;
  }

  return keyboard;
}

export function mergeInlineKeyboards(...keyboards: Array<InlineKeyboard | undefined>): InlineKeyboard | undefined {
  const rows = keyboards
    .filter((keyboard): keyboard is InlineKeyboard => Boolean(keyboard))
    .flatMap((keyboard) =>
      keyboard.inline_keyboard.filter((row) =>
        row.some((button) => "callback_data" in button && typeof button.callback_data === "string")
      )
    );

  if (rows.length === 0) {
    return undefined;
  }

  const merged = new InlineKeyboard();
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    for (const button of rows[rowIndex]) {
      if ("callback_data" in button && typeof button.callback_data === "string") {
        merged.text(button.text, button.callback_data);
      }
    }
    if (rowIndex < rows.length - 1) {
      merged.row();
    }
  }

  return merged;
}
