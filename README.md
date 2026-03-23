# Max

Chief-of-staff orchestrator powered by [Copilot SDK](https://github.com/github/copilot-sdk) — run an always-on assistant for Microsoft work from Telegram or a local terminal.

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/burkeholland/max/main/install.sh | bash
```

Or install directly with npm:

```bash
npm install -g heymax
```

## Quick Start

### 1. Run setup

```bash
max setup
```

This creates `~/.max/` and walks you through configuration (Telegram bot token, etc.). Telegram is optional — you can use Max with just the terminal UI.

### 2. Make sure Copilot CLI is authenticated

```bash
copilot login
```

### 3. Start Max

```bash
max start
```

### 4. Connect via terminal

In a separate terminal:

```bash
max tui
```

### 5. Or open the dashboard

In a browser:

```text
http://127.0.0.1:7777/dashboard
```

Paste the token from `~/.max/api-token` when prompted.

Or run:

```bash
max dashboard
```

### 6. Talk to Max

From Telegram or the TUI, just send natural language:

- "Draft my morning briefing from mail, meetings, tasks, and notes."
- "Triage today's inbox into follow-ups and Todoist tasks."
- "Run the follow-through loop across email, tasks, notes, and assets."
- "Prep me for my next customer meeting."
- "What scheduled workflows are active?"
- "Show recent permission decisions."

If you're using Telegram, `/ops` runs the follow-through loop directly.

The dashboard gives you a live chief-of-staff control tower for Max: executive pulse, decision queue, follow-through pressure, operating rhythm, chat, autopilot mode presets, one-click workflow runs, workflow toggles, proposal review, proposal/run drill-downs, worker visibility, MCP status, and recent run history.

### Optional: set strategic priorities

Create `~/.max/goals.yaml` (or point `CHIEF_OF_STAFF_GOALS_PATH` at an Obsidian note with equivalent YAML frontmatter) so Max can align morning briefs, inbox triage, and task sync with your current priorities:

```yaml
priorities:
  - name: "Contoso EBC"
    rank: 1
    description: "Close the Contoso deal by Q3"
    time_target: "30%"
  - name: "Team development"
    rank: 2
    description: "Upskill team on Azure AI"
    time_target: "20%"
```

## Commands

| Command | Description |
|---------|-------------|
| `max start` | Start the Max daemon |
| `max dashboard` | Print the dashboard URL and token path (`--open` opens it in a browser) |
| `max tui` | Connect to the daemon via terminal |
| `max setup` | Interactive first-run configuration |
| `max update` | Check for and install updates |
| `max help` | Show available commands |

### Flags

| Flag | Description |
|------|-------------|
| `--self-edit` | Allow Max to modify his own source code (use with `max start`) |

### TUI commands

| Command | Description |
|---------|-------------|
| `/model [name]` | Show or switch the current model |
| `/memory` | Show stored memories |
| `/proposals [status]` | List staged automation proposals (`pending` by default) |
| `/proposals show <id>` | Show full details for a staged automation proposal |
| `/proposals approve\|reject <id> [note]` | Approve or reject a staged proposal from the TUI; supported approved proposals auto-execute in the background |
| `/skills` | List installed skills |
| `/workers` | List active worker sessions |
| `/copy` | Copy last response to clipboard |
| `/status` | Daemon health check |
| `/restart` | Restart the daemon |
| `/cancel` | Cancel the current in-flight message |
| `/clear` | Clear the screen |
| `/help` | Show help |
| `/quit` | Exit the TUI |
| `Escape` | Cancel a running response |

## How it Works

Max runs a persistent **orchestrator Copilot session** — an always-on AI brain that receives your messages and decides how to handle them. For multi-step work, it spawns **worker Copilot sessions** in specific directories. It can also run recurring workflows like daily briefings, inbox triage, task sync, and a manual/optional follow-through loop while keeping side effects behind permission controls.

You can talk to Max from:
- **Telegram** — remote access from your phone (authenticated by user ID)
- **TUI** — local terminal client (no auth needed)
- **Dashboard** — browser-based control tower on the local API port (authenticated with `~/.max/api-token`)

## Architecture

```
Telegram ──→ Max Daemon ←── TUI
                │
          Orchestrator Session (Copilot SDK)
                │
      ┌─────────┼─────────┐
   Worker 1  Worker 2  Worker N
```

- **Daemon** (`max start`) — persistent service running Copilot SDK + Telegram bot + HTTP API
- **TUI** (`max tui`) — lightweight terminal client connecting to the daemon
- **Orchestrator** — long-running Copilot session with custom tools for workflow and session management
- **Workers** — child Copilot sessions for specific multi-step tasks

## Development

```bash
# Clone and install
git clone https://github.com/burkeholland/max.git
cd max
npm install

# Watch mode
npm run dev

# Build TypeScript
npm run build

# Run the node:test suite
npm test

# Run the full local CI check
npm run ci
```

Use Node.js 20 or newer for local development and CI.
