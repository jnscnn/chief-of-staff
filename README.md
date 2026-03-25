# Max

Max is a 24/7 chief-of-staff daemon for Microsoft work. It connects to Outlook, Calendar, Todoist, and Obsidian through Microsoft Graph and MCP, runs scheduled workflows overnight and throughout the day, tracks relationship health and commitments, prepares meeting packets, triages your inbox, syncs tasks, and surfaces cross-signal risks in a morning briefing -- all behind a three-tier trust model where risky actions require human approval. Built on the [GitHub Copilot SDK](https://github.com/github/copilot-sdk), Max runs on your machine and talks to you through Telegram, a terminal UI, or a browser dashboard.

## Key Capabilities

**Microsoft Graph integration** -- Native OAuth2 PKCE auth against Microsoft Graph. Calendar and mail are cached locally in SQLite and refreshed every 20 minutes via delta sync. Change detection fires events when meetings move, new mail arrives, or attendees change.

**Relationship intelligence** -- Health scoring for every contact based on interaction recency, response patterns, and meeting cadence. Staleness detection flags contacts drifting out of range. Commitment tracking watches promises extracted from meetings and emails, with overdue alerts.

**Memory system** -- Three-tier memory: Tier 1 core context assembled from SQLite and injected into every session, recall-frequency promotion that surfaces important facts over time, and session reflections captured after workflows complete. Strategic goals from `goals.yaml` are woven into briefings and triage.

**Workflow engine** -- A scheduler runs 15+ workflows on daily and interval cadences: overnight consolidation at 02:00, morning brief at 07:30, inbox delta every 3 hours, task sync, meeting prep scans, follow-through loops, daily summaries, weekly review drafts, and vault health checks. Workflows run through the orchestrator or as native TypeScript functions.

**Decision intelligence** -- Cross-signal risk detection correlates calendar gaps, stale contacts, overdue commitments, and workstream health into compound risk alerts. Work Pulse scores your day on a 0-100 scale across six dimensions. Adaptive briefing adjusts section weights based on your day shape (meeting-heavy, deep-work, light).

**Telegram control surface** -- Intent routing handles `/` commands and natural language. Rich HTML card formatting, interactive proposal review, tabbed dashboards, notification batching with quiet hours, and conversation context across turns.

**Real-time dashboard** -- Browser-based command center at `localhost:7777/dashboard` with Today, Context, Decisions, Comms, Ops, People, and System views. SSE-powered live updates. Keyboard-first navigation. Proposal review, workflow triggers, and worker visibility.

**Todoist integration** -- Closed-loop task sync: enrichment state tracking, entity linking back to emails and notes, duplicate suppression, autonomous pickup of obvious work, and scope classification (managed / dedup-only / context-only).

**Obsidian vault integration** -- Safe write layer for meeting notes, person note updates, and weekly review drafts. SHA-256 fingerprint tracking prevents overwriting user-edited notes. Vault health checks scan for stale notes and orphaned tasks. Reads via QMD.

**Worker orchestration** -- The orchestrator spawns specialist Copilot sessions for multi-step tasks (debugging, document generation, research). Workers run in isolated directories with filtered MCP tool sets and report results back asynchronously.

**Proactive operations** -- Meeting prep nudges before upcoming calls, post-meeting action item extraction, commitment deadline scanning, and stale-contact alerts -- all delivered to Telegram or the dashboard without being asked.

## Architecture

```
                    +------------+
                    |  Telegram  |
                    +------+-----+
                           |
+-------+    +-------------+-------------+    +-----------+
|  TUI  |--->|         Max Daemon        |<---|  Dashboard|
+-------+    |        (port 7777)        |    +-----------+
             |                           |
             |  +---------------------+  |
             |  |    Orchestrator     |  |
             |  |  (Copilot Session)  |  |
             |  +--------+------------+  |
             |           |               |
             |  +--------+--------+      |
             |  |   Workers (N)   |      |    +------------------+
             |  +-----------------+      |    |   Data Sources   |
             |                           |    |                  |
             |  +---------------------+  +--->| Microsoft Graph  |
             |  |  Scheduler Engine   |  |    | Todoist (MCP)    |
             |  |  (15+ workflows)    |  |    | Obsidian / QMD   |
             |  +---------------------+  |    | OneDrive / SP    |
             |                           |    +------------------+
             |  +---------------------+  |
             |  |  SQLite (state,     |  |
             |  |  memory, proposals, |  |
             |  |  health, overnight) |  |
             |  +---------------------+  |
             +---------------------------+
```

- **Daemon** -- Persistent Node.js process running the Copilot SDK client, Express API server, Telegram bot (grammy), and scheduler.
- **Orchestrator** -- Long-running Copilot session with 79 custom tools for workflow management, memory, proposals, Graph queries, and worker coordination.
- **Workers** -- Short-lived Copilot sessions spawned in specific directories for multi-step tasks. Filtered tool sets prevent overload.
- **Scheduler** -- Runs workflows on daily/interval cadences with autopilot modes (monitor, delegate, fully-agentic) that control which workflows fire automatically.
- **SQLite** -- Single database storing conversation history, memories, proposals, relationship health, overnight reports, Graph cache, work context, and workflow run logs.

## Install & Quick Start

### Install

```bash
curl -fsSL https://raw.githubusercontent.com/burkeholland/max/main/install.sh | bash
```

Or directly via npm:

```bash
npm install -g heymax
```

### Setup

```bash
max setup
```

This creates `~/.max/` and walks you through configuration: Telegram bot token (optional), Copilot model selection, and Graph credentials. You can use Max with just the terminal UI if you skip Telegram.

### Authenticate Copilot

```bash
copilot login
```

### Start the daemon

```bash
max start
```

### Connect

**Terminal UI:**
```bash
max tui
```

**Dashboard** (browser):
```bash
max dashboard --open
# or navigate to http://127.0.0.1:7777/dashboard
# token is in ~/.max/api-token
```

**Telegram:** Send a message to your bot.

### Set strategic priorities (optional)

Create `~/.max/goals.yaml` so Max aligns briefings, triage, and task sync with your current focus:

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

Or point `CHIEF_OF_STAFF_GOALS_PATH` at an Obsidian note with equivalent YAML frontmatter.

## Configuration

Max stores all configuration and state under `~/.max/`:

```
~/.max/
+-- .env                 # Core config (model, tokens, ports)
+-- api-token            # Dashboard auth token (auto-generated)
+-- goals.yaml           # Strategic priorities
+-- max.db               # SQLite database (all state)
+-- skills/              # User-installed skills
+-- sessions/            # Copilot session data
```

### Key environment variables (in `~/.max/.env`)

| Variable | Description |
|----------|-------------|
| `COPILOT_MODEL` | Default LLM model (e.g. `claude-sonnet-4.6`) |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token from @BotFather |
| `AUTHORIZED_USER_ID` | Your Telegram user ID (locks the bot to you) |
| `API_PORT` | HTTP API port (default: `7777`) |
| `WORKER_TIMEOUT` | Worker session timeout in ms (default: `600000`) |

### Microsoft Graph setup

Graph integration uses OAuth2 PKCE with a native TypeScript module (no MCP server). Set these in `~/.max/.env`:

| Variable | Description |
|----------|-------------|
| `GRAPH_CLIENT_ID` | Azure AD app registration client ID |
| `GRAPH_TENANT_ID` | Azure AD tenant ID |
| `GRAPH_REDIRECT_URI` | OAuth redirect URI |

MCP servers are loaded from `~/.copilot/mcp-config.json` (the standard Copilot CLI config).

## Telegram Commands

| Command | Description |
|---------|-------------|
| `/start` | Welcome message |
| `/help` | Show available commands |
| `/briefing` | Run the morning briefing |
| `/inbox` | Triage new inbox activity |
| `/prep` | Prep for upcoming meetings |
| `/tasks` | Review Todoist tasks |
| `/ops` | Run the follow-through loop |
| `/next` | Aggregated priorities and next actions |
| `/proposals` | Review pending automation proposals |
| `/decisions` | Show recent decisions and commitments |
| `/runs` | Show recent workflow runs |
| `/memory` | Show stored memories |
| `/dashboard` | Get the dashboard URL |
| `/status` | Daemon health check |
| `/model` | Show or switch the active model |
| `/skills` | List installed skills |
| `/workers` | List active worker sessions |
| `/cancel` | Cancel in-flight message |
| `/restart` | Restart the daemon |

Natural language works too -- Max routes intent automatically.

## CLI Commands

| Command | Description |
|---------|-------------|
| `max start` | Start the daemon (add `--self-edit` to allow source modification) |
| `max tui` | Connect to the daemon via terminal |
| `max dashboard` | Print dashboard URL (`--open` to launch browser) |
| `max setup` | Interactive first-run configuration |
| `max update` | Check for and install updates |
| `max help` | Show available commands |

### TUI slash commands

| Command | Description |
|---------|-------------|
| `/model [name]` | Show or switch the current model |
| `/memory` | Show stored memories |
| `/proposals [status]` | List staged automation proposals |
| `/proposals approve\|reject <id>` | Approve or reject a proposal |
| `/skills` | List installed skills |
| `/workers` | List active worker sessions |
| `/copy` | Copy last response to clipboard |
| `/status` | Daemon health check |
| `/restart` | Restart the daemon |
| `/cancel` | Cancel the current message |
| `/clear` | Clear the screen |
| `/quit` | Exit the TUI |

## Workflows

Max runs a scheduler with 15 workflows across daily and interval cadences:

| Workflow | Schedule | What it does |
|----------|----------|-------------|
| `overnight-consolidation` | 02:00 daily | Five-phase overnight cycle: memory consolidation, connection discovery, tomorrow prep, vault consolidation, overnight report |
| `vault-health-check` | 06:45 daily | Scan Obsidian vault for stale notes, orphaned tasks, inbox backlog |
| `health-refresh` | 07:00 daily | Refresh relationship health scores for all active contacts |
| `memory-promotion` | 07:15 daily | Run recall-frequency promotion and refresh core context cache |
| `people-notes-sync` | 07:15 daily | Sync relationship health into Obsidian people notes |
| `context-refresh` | 07:30 daily | Refresh work context store from signals (contacts, accounts, workstreams) |
| `morning-brief` | 07:30 daily | Morning chief-of-staff briefing across mail, meetings, tasks, notes |
| `follow-through-loop` | 11:00 daily | Turn email, tasks, notes into follow-through drafts and assets |
| `task-sync` | 15:30 daily | Review Todoist structure, stale tasks, follow-up drift |
| `weekly-review-draft` | Fri 16:30 | Draft the weekly review note in Obsidian |
| `daily-summary` | 17:00 daily | End-of-day summary of what Max accomplished |
| `daily-action-review` | 18:00 daily | Send Jonas a reply-based review of Max's autonomous actions from the last 24 hours |
| `graph-refresh` | Every 20 min | Delta-sync calendar and mail from Microsoft Graph |
| `meeting-note-sync` | Every 60 min | Create Obsidian meeting notes for recently ended meetings |
| `inbox-delta` | Every 3 hours | Review new inbox activity, highlight follow-up candidates |
| `meeting-prep-scan` | Every 2 hours | Proactive meeting prep nudges during working hours |

### Autopilot modes

The scheduler supports three modes that control which workflows run automatically:

- **Monitor** -- Workflows run but results are informational only
- **Delegate** -- Max executes safe actions autonomously, gates risky ones
- **Fully agentic** -- Max acts on everything within the trust model

### Trust model

All side effects follow a three-tier gating model:

- **Autonomous** -- Internal tasks, Todoist updates, Obsidian upkeep, triage, analysis
- **Gated (proposal queue)** -- Email drafts, calendar changes: Max drafts, you review
- **Always human** -- Direct messages to people, final email sends

## Skills

Skills are documentation packages (not executables) that teach Max how to use external tools. Each skill is a directory containing a `SKILL.md` with instructions, examples, and error handling guidance.

Skills are loaded from three locations:

1. **Bundled** -- Ship with Max (`skills/` in the package): `chief-of-staff`, `briefings`, `inbox-triage`, `followup-ops`, `notes-and-scaffolding`, `asset-generation`, `find-skills`, `gogcli`
2. **User** -- Installed to `~/.max/skills/`
3. **Global** -- Shared across agents at `~/.agents/skills/`

Max can discover and install new skills at runtime via the `find-skills` bundled skill, which searches [skills.sh](https://skills.sh) and runs security audits before installation.

## Development

```bash
# Clone and install
git clone https://github.com/burkeholland/max.git
cd max
npm install

# Watch mode (auto-restart on changes)
npm run dev

# Build TypeScript
npm run build

# Run the node:test suite
npm test

# Full local CI check (build + test)
npm run ci
```

Requires Node.js 20+. The project uses ES modules with strict TypeScript targeting ES2022 and NodeNext module resolution.

### Source layout

```
src/
+-- cli.ts, daemon.ts, setup.ts     # Entry points
+-- config.ts, paths.ts             # Configuration
+-- copilot/                        # Copilot SDK integration
|   +-- orchestrator.ts             #   Session management, message queue
|   +-- tools.ts                    #   79 orchestrator tools
|   +-- system-message.ts           #   System prompt construction
|   +-- router.ts, classifier.ts    #   Model routing and classification
|   +-- skills.ts, mcp-config.ts    #   Skill and MCP loading
+-- graph/                          # Microsoft Graph (calendar, mail, auth, change detection)
+-- intelligence/                   # Cross-signal risks, work pulse, workstream health
+-- memory/                         # Core context, recall tracking, reflections
+-- overnight/                      # Five-phase overnight consolidation cycle
+-- relationships/                  # Health scoring, staleness, commitments, people notes
+-- proactive/                      # Meeting prep nudges, post-meeting extraction
+-- risk/                           # Daily snapshot, risk detection
+-- scheduler/                      # Workflow scheduling and autopilot modes
+-- automation/                     # Proposal execution engine
+-- todoist/                        # Task sync, executor, pickup scanner, scope
+-- obsidian/                       # Vault writer, meeting notes, people, templates
+-- telegram/                       # Bot, surfaces, intent router, notifications
+-- api/                            # Express HTTP API and dashboard
+-- store/                          # SQLite persistence layer
+-- tui/                            # Terminal UI client
+-- workflow-runs/                  # Workflow run tracking
```

## Project Status

Max has shipped six milestones building the OS layer:

- **M1** -- Remembering Machine (tiered memory, recall promotion, core context)
- **M2** -- Relationship Intelligence (health scoring, staleness, commitments)
- **M3** -- Sleep-Time Learning (overnight consolidation, connection discovery, tomorrow prep)
- **M4** -- Telegram Control Center (intent routing, rich cards, dashboards, notifications)
- **M5** -- Calm Command Center (real-time dashboard with Today/Context/People views)
- **M6** -- Decision Intelligence (cross-signal risks, work pulse, adaptive briefing, learning loop)

See [status.md](status.md) for the full history and current state.
