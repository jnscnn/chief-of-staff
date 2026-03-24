# QMD + Obsidian Working Memory System Setup Guide

**Purpose:** This guide shows how to set up QMD (Query My Docs) + Obsidian as a persistent knowledge system for Max, the AI agent. This enables Max to remember context, retrieve facts, and make better decisions across sessions.

**Status:** QMD is already configured in `~/.copilot/mcp-config.json`. This guide covers setup, verification, and operational maintenance.

**Last Updated:** 2026-07-26 (refreshed with latest QMD repo and community research)

---

## 1. System Architecture Overview

### The Memory Stack

```
┌─────────────────────────────────────────────────────────────┐
│ Max (AI Agent)                                              │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       │ (1) Queries via MCP tools
                       ▼
┌─────────────────────────────────────────────────────────────┐
│ QMD MCP Server (localhost:8181)                             │
│ - BM25 keyword search                                        │
│ - Vector semantic search (embeddings)                        │
│ - LLM reranking for quality                                 │
│ - Runs as persistent HTTP daemon                            │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       │ (2) Indexes & searches
                       ▼
┌─────────────────────────────────────────────────────────────┐
│ Obsidian Vault (G:\My Drive\2 Work\Obsidian\jc-microsoft)  │
│ - Markdown files (notes, meeting notes, context)            │
│ - Organized into collections (projects, areas, reference)   │
│ - Synced to local disk + optional cloud backup              │
└─────────────────────────────────────────────────────────────┘
```

### What QMD Provides

- **Hybrid Search:** Combines BM25 (keyword) + vector embeddings (semantic) for intelligent retrieval
- **Persistent Server:** Runs as a daemon on localhost:8181, keeping embeddings warm and avoiding repeated model loads
- **Collections:** Groups documents (e.g., "projects", "daily-notes", "reference") for scoped searches
- **Fast Recall:** Once indexed, search queries respond in milliseconds
- **MCP Integration:** Exposes search results via the Model Context Protocol, making it accessible to Max as a tool

---

## 2. QMD Setup Steps

### 2.1 Install QMD

```bash
# Install globally using npm or bun
npm install -g @tobilu/qmd

# Verify installation
qmd --version
which qmd
```

### 2.2 Create QMD Collections

Collections group related documents for scoped searching. Point each to a directory in your Obsidian vault:

```bash
# Example collections for Jonas's vault
qmd collection add "G:\My Drive\2 Work\Obsidian\jc-microsoft\20 Projects" --name projects
qmd collection add "G:\My Drive\2 Work\Obsidian\jc-microsoft\30 Areas" --name areas
qmd collection add "G:\My Drive\2 Work\Obsidian\jc-microsoft\40 Resources" --name reference
qmd collection add "G:\My Drive\2 Work\Obsidian\jc-microsoft\10 Daily Notes" --name daily-notes
qmd collection add "G:\My Drive\2 Work\Obsidian\jc-microsoft\50 People" --name people

# List configured collections
qmd collection list
```

### 2.3 Add Context Descriptions (Important!)

Context descriptions are QMD's key differentiator — they provide hierarchical metadata that gets returned alongside search results, helping LLMs make better decisions:

```bash
# Add context for each collection (this is NOT optional for good results)
qmd context add qmd://projects "Active work projects with indexes, meetings, reference docs, and artefacts"
qmd context add qmd://areas "Ongoing responsibility areas (management, engineering, personal development)"
qmd context add qmd://reference "Evergreen playbooks, workflows, PARA rules, metadata schema"
qmd context add qmd://daily-notes "Daily work journal entries with tasks, reflections, and meeting notes"
qmd context add qmd://people "Stakeholder profiles, relationship context, and interaction history"

# Sub-path context for deeper relevance (optional but powerful)
qmd context add qmd://projects/20 "Year 2020+ project folders"
```

### 2.4 Generate Embeddings

After adding collections and context, generate vector embeddings:

```bash
# Embed all collections (first run may take 5-30 minutes depending on vault size)
qmd embed

# Embed a specific collection only
qmd embed --collection projects

# For updates, just re-run embed (only new/changed files are re-embedded)
qmd embed
```

**Note:** QMD uses local GGUF embedding models via `node-llama-cpp` (downloaded on first embed, ~200MB). This requires internet on first run but works offline afterward.

### 2.5 Configuration File

QMD stores its configuration in `~/.config/qmd/index.yml`:

```yaml
global_context: "If you see a [[WikiWord]], search for it to get more context."
collections:
  projects:
    path: "G:\\My Drive\\2 Work\\Obsidian\\jc-microsoft\\20 Projects"
    pattern: "**/*.md"
    context:
      "/": "Active work projects with indexes, meetings, and artefacts"
  areas:
    path: "G:\\My Drive\\2 Work\\Obsidian\\jc-microsoft\\30 Areas"
    pattern: "**/*.md"
  # ... etc
```

You can edit this file directly instead of using CLI commands. Changes take effect immediately.

### 2.6 Environment Variables (Optional)

```bash
# Override defaults in shell profile or .env
export QMD_INDEX=~/.cache/qmd          # Cache directory for embeddings (auto)
export QMD_COLLECTIONS=projects,areas,reference  # Default collections to search
```

Max's config already references:
- `QMD_INDEX`: Path to embeddings cache
- `QMD_COLLECTIONS`: List of collection names to query

---

## 3. Starting the QMD MCP Server

### Option A: Foreground (Development/Testing)

```bash
qmd mcp --http
```

Server starts on `http://localhost:8181/mcp`

Test with:
```bash
curl http://localhost:8181/health
```

Expected response:
```json
{ "uptime": 123.45, "status": "ok" }
```

### Option B: Background Daemon (Recommended for Production)

```bash
# Start as daemon (writes PID to ~/.cache/qmd/mcp.pid)
qmd mcp --http --daemon

# Check status (shows "MCP: running (PID ...)" when active)
qmd status

# Stop the daemon
qmd mcp stop
```

### Option C: Windows Task Scheduler / Startup

For persistent operation on Windows, create a scheduled task:

```powershell
# Create a scheduled task that starts QMD on login
$action = New-ScheduledTaskAction -Execute "qmd" -Argument "mcp --http --daemon"
$trigger = New-ScheduledTaskTrigger -AtLogOn
Register-ScheduledTask -TaskName "QMD MCP Server" -Action $action -Trigger $trigger -Description "QMD search server for Max"
```

### Option C: Custom Port

```bash
qmd mcp --http --port 9000
```

Then update Max's config to point to `http://localhost:9000/mcp`

---

## 4. Max Integration: Current Status

### 4.1 How Max Loads QMD

Max reads MCP server configs from two places:

1. **Installed plugins:** `~/.copilot/installed-plugins/` (auto-discovered)
2. **User config:** `~/.copilot/mcp-config.json` (highest priority)

The user config is loaded in `src/copilot/mcp-config.ts`:

```typescript
export function loadMcpConfig(): Record<string, MCPServerConfig> {
  const copilotDir = join(homedir(), ".copilot");
  const mergedServers: Record<string, MCPServerConfig> = {};

  // Load plugin configs first
  for (const configPath of listInstalledPluginConfigPaths(...)) {
    Object.assign(mergedServers, readMcpServers(configPath));
  }

  // User config overrides plugins
  return {
    ...mergedServers,
    ...readMcpServers(join(copilotDir, "mcp-config.json")),
  };
}
```

### 4.2 Current mcp-config.json (Already Configured ✅)

QMD is **already configured** in `C:\Users\jcoenen\.copilot\mcp-config.json`:

```json
{
  "qmd": {
    "command": "C:\\Program Files\\nodejs\\npx.cmd",
    "args": ["-y", "mcp-remote", "http://localhost:8181/mcp"]
  }
}
```

**How this works:**
- `mcp-remote` is a stdio-to-HTTP proxy (by [geelen/mcp-remote](https://github.com/geelen/mcp-remote))
- The Copilot CLI spawns `npx mcp-remote` as a subprocess
- `mcp-remote` bridges stdio (what the CLI expects) to HTTP (what QMD serves)
- QMD's HTTP server must be running at `localhost:8181` for this to work

### 4.3 What's Actually Needed

The config is in place. The only prerequisite is:

1. **QMD is installed globally:** `npm install -g @tobilu/qmd`
2. **Collections are configured:** `qmd collection list` shows your vault directories
3. **Embeddings are generated:** `qmd embed` has been run at least once
4. **HTTP daemon is running:** `qmd mcp --http --daemon` is active on port 8181

### 4.4 QMD in Max's System Message

The system message (`src/copilot/system-message.ts`) already references QMD config:

```typescript
const chiefOfStaffProfileBlock = `
  - QMD index: \`${chiefOfStaffProfile.qmdIndex}\`
  - QMD collections: ${chiefOfStaffProfile.qmdCollections.map((collection) => `\`${collection}\``).join(", ")}
`;
```

This is injected into Max's system prompt to tell it which collections to search.

---

## 5. Max's Existing Memory System

Max already has a three-layer memory architecture (from `src/memory/`):

### Layer 1: Core Context (`core-context.ts`)
- **What:** Daily-refreshing snapshot of user profile, priorities, workstreams, contacts, facts
- **Scope:** ~2000 tokens injected into every Max session
- **TTL:** 4 hours (then refreshes)
- **Sources:** Goals, calendar, Todoist, database promotions

### Layer 2: Session Reflections (`reflections.ts`)
- **What:** Judgments and learnings from the current session
- **Scope:** Short-term session memory
- **TTL:** Current session only (or promoted to long-term)

### Layer 3: Stakeholder Memory (`stakeholder-memory.ts`)
- **What:** Commitments, person relationships, workstream health
- **Scope:** Persistent database
- **TTL:** Until explicitly updated

### QMD's Role

QMD provides a **fourth layer: Vault Search**

- **What:** Full-text + semantic search over Obsidian vault files
- **Scope:** Reactive lookup (Max calls it when needed)
- **TTL:** Indexed on-demand (manual `qmd embed` when vault changes)
- **When:** Max should use it for:
  - Looking up project context ("Tell me about Project X")
  - Retrieving meeting notes by date/topic
  - Finding reference material or best practices
  - Answering questions with vault-backed citations

---

## 6. QMD MCP Tool Reference

Once QMD is configured and running, Max has access to these tools:

### MCP Tools (as exposed by `qmd mcp`)
- **`query`** — Hybrid search with typed sub-queries (`lex`/`vec`/`hyde`), combined via RRF + reranking. Best quality, slower.
- **`get`** — Retrieve a document by path or docid (with fuzzy matching suggestions if not found)
- **`multi_get`** — Batch retrieve by glob pattern, comma-separated list, or docids
- **`status`** — Index health, collection info, last embed time, MCP server uptime

### CLI Search Commands (for manual testing, not MCP)
- `qmd search "keyword"` — BM25 keyword search (fast)
- `qmd vsearch "concept"` — Vector semantic search (embeddings)
- `qmd query "complex question"` — Hybrid (keyword + vector + LLM reranking)

### Usage Example (From Max's perspective)

Max might call:
```
query(
  query="meeting notes from design review last week",
  collections=["daily-notes", "projects"]
)
```

Returns:
```json
[
  {
    "path": "20 Projects/ProjectX/Meetings/2026-07-30 — Design Review.md",
    "score": 0.92,
    "excerpt": "Discussed UI components, animations, performance...",
    "context": "Active work projects with indexes, meetings, and artefacts"
  }
]
```

### Output Modes for Automation
```bash
# Structured JSON for LLM consumption
qmd search "authentication" --json -n 10

# File paths only (for batch processing)
qmd query "error handling" --all --files --min-score 0.4

# Full document content
qmd get "docs/api-reference.md" --full
```

---

## 7. Reactive vs. Proactive Search

### Current Model: Reactive

Max only searches QMD when:
1. User explicitly asks ("What did we discuss about feature X?")
2. Max decides it needs vault context mid-conversation

This is **sufficient** because:
- Core context already covers most priorities and contacts
- Prompts already guide Max to use QMD ("When user asks about project context...")
- Avoids token waste on unnecessary vault searches

### Proactive Search (Optional Future Enhancement)

Max could auto-inject vault context if:
- User mentions a person, project, or date
- Max detects a topic that has a corresponding vault section

**Trade-off:** More relevant context vs. higher token usage and latency. Not recommended until core system is stable.

---

## 8. Alternative Obsidian MCP Servers

### Why Consider Alternatives?

QMD is a search-only tool — it reads and indexes markdown files but can't write, manage tags, or manipulate frontmatter. For a full vault management layer, a dedicated Obsidian MCP server may complement or replace QMD.

### Comparison Table

| Feature | QMD | MarkusPfundstein/mcp-obsidian | cyanheads/obsidian-mcp-server | MCPVault |
|---------|-----|-------------------------------|-------------------------------|----------|
| **Read notes** | ✅ | ✅ | ✅ | ✅ |
| **Write notes** | ❌ | ✅ | ✅ | ✅ |
| **Hybrid search** | ✅ (BM25+vector+rerank) | Basic text search | Regex + full-text | BM25 |
| **Semantic search** | ✅ (local embeddings) | ❌ | Via Smart Connections plugin | ❌ |
| **Frontmatter/tags** | ❌ | ✅ (via REST API) | ✅ (atomic updates) | ✅ |
| **Graph/backlinks** | ❌ | ❌ | ❌ | ❌ |
| **Transport** | HTTP daemon | stdio (Python) | stdio (Node.js) | stdio (TS) |
| **Dependencies** | None (standalone) | Obsidian + Local REST API plugin | Obsidian + REST API plugin | None |
| **Requires Obsidian running** | ❌ | ✅ | ✅ | ❌ |
| **Language** | TypeScript/Node.js | Python | TypeScript | TypeScript |

### Key Repos

- **QMD:** [github.com/tobi/qmd](https://github.com/tobi/qmd) — By Tobias Lütke. Search-only, local embeddings.
- **mcp-obsidian:** [github.com/MarkusPfundstein/mcp-obsidian](https://github.com/MarkusPfundstein/mcp-obsidian) — Python, requires Obsidian REST API plugin running. Full CRUD.
- **obsidian-mcp-server:** [github.com/cyanheads/obsidian-mcp-server](https://github.com/cyanheads/obsidian-mcp-server) — Node.js, most popular. Full CRUD + tags + frontmatter.
- **MCPVault:** [mcp-obsidian.org](https://mcp-obsidian.org/) — TypeScript, multi-vault, Git sync, BM25 search. No Obsidian dependency.
- **obsidian-mcp-pro:** Search via [dev.to](https://dev.to/rps321321) — Wiki links, graph analysis, canvas files. Most feature-complete.

### Recommendation for Max

**Use QMD for search + direct file tools for writes.** This is the current architecture and works well:
- QMD provides the best search quality (hybrid + reranking with local LLM)
- Max already writes to the vault via direct file system tools
- QMD doesn't require Obsidian to be running (important for daemon/background operation)
- Adding a full Obsidian MCP server would add complexity and require Obsidian's REST API plugin to be running

**If write-heavy workflows emerge later,** consider adding MCPVault (doesn't require Obsidian running, TypeScript-native, has frontmatter support).

---

## 9. WorkIQ + QMD Comparison

| Feature | QMD | WorkIQ |
|---------|-----|--------|
| **Source** | Local Obsidian vault | Microsoft 365 (emails, Teams, calendar, OneDrive) |
| **Search** | Keyword + vector semantic | Keyword + M365 native |
| **Privacy** | All local (no cloud) | Cloud-based (Microsoft 365 tenant) |
| **Setup** | Manual (add collections, embed) | Built-in (M365 auth) |
| **Latency** | Milliseconds (local) | Higher (network) |
| **Use Case** | Personal knowledge base | Corporate/organizational context |

**Recommendation:**
- Use **QMD** for Jonas's vault (personal projects, people, areas)
- Use **WorkIQ** for Microsoft 365 context (recent emails, Teams messages, shared documents)

Both should run concurrently. Max can query either depending on the context.

---

## 10. Verification Checklist

### After QMD Setup, Verify:

- [ ] QMD installed globally: `which qmd`
- [ ] Collections configured: `qmd collection list` shows ≥1 collections
- [ ] Embeddings generated: `qmd embed` completes without errors
- [ ] MCP server running: `curl http://localhost:8181/health` returns OK
- [ ] Max config updated: `~/.copilot/mcp-config.json` includes QMD
- [ ] Max reads config: Max startup logs show "Orchestrator MCP profile: qmd, todoist, workiq"
- [ ] Test search in Max: Ask "What projects do I have?" — Max should call qmd__query

### Test Workflow

1. **Start QMD server:**
   ```bash
   qmd mcp --http --daemon
   ```

2. **Add a test file to vault:**
   ```
   G:\My Drive\2 Work\Obsidian\jc-microsoft\40 Resources\TEST.md
   Content: "This is a test document about QMD integration."
   ```

3. **Reindex:**
   ```bash
   qmd embed
   ```

4. **Query via curl:**
   ```bash
   curl -X POST http://localhost:8181/mcp \
     -H "Content-Type: application/json" \
     -d '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"qmd__query","arguments":{"query":"test document"}}}'
   ```

5. **Verify Max sees it:**
   ```bash
   max "Search the vault for test document"
   ```

---

## 11. Troubleshooting

### QMD Embedding Fails

**Problem:** `qmd embed` hangs or fails to download models

**Solution:**
- First run requires internet (for embedding model download, ~200MB)
- Check disk space: `df -h`
- Check network: `ping 8.8.8.8`
- Manually specify model: `qmd embed --model all-MiniLM-L6-v2`

### Server Won't Start on Port 8181

**Problem:** "Address already in use" or "Permission denied"

**Solutions:**
- Find what's on 8181: `netstat -an | grep 8181` (Windows) or `lsof -i :8181` (Mac/Linux)
- Kill the process: `Stop-Process -Id <PID>` (Windows)
- Use custom port: `qmd mcp --http --port 9000` and update mcp-config.json

### Search Returns No Results

**Problem:** QMD queries return empty

**Solutions:**
- Check collections are indexed: `qmd collection list`
- Force re-embed: `qmd embed --force`
- Check Obsidian vault path is correct
- Verify .md files exist in the collection directory

### Max Can't Find QMD Server

**Problem:** Max runs but doesn't call qmd__query

**Solutions:**
- Verify server is running: `curl http://localhost:8181/health`
- Check mcp-config.json syntax (must be valid JSON)
- Check mcp-config.json path: `~/.copilot/mcp-config.json` (not project root)
- Restart Max to reload config
- Check Max's startup logs for MCP load errors

---

## 12. Nightly Reindex Automation

Embeddings go stale as vault files change. Set up automated reindexing:

### Windows Task Scheduler (Recommended)

```powershell
# Create a nightly reindex task (runs at 3 AM)
$action = New-ScheduledTaskAction -Execute "qmd" -Argument "embed"
$trigger = New-ScheduledTaskTrigger -Daily -At 3am
Register-ScheduledTask -TaskName "QMD Nightly Reindex" -Action $action -Trigger $trigger -Description "Reindex Obsidian vault embeddings for QMD"
```

### Manual Reindex After Big Changes

```bash
# After reorganizing vault, force full re-embed
qmd embed --force

# After adding a new collection
qmd collection add "/path/to/new/folder" --name newcollection
qmd context add qmd://newcollection "Description of what's here"
qmd embed --collection newcollection
```

### Monitoring Index Health

```bash
# Check index status
qmd status

# Expected output includes:
# - Collection count and document counts
# - Last index time
# - Embedding model info
# - MCP server status (if running)
```

---

## 13. Next Steps for Implementation

### Phase 1: Get QMD Running (Day 1)
1. Install QMD globally
2. Create collections pointing to vault directories
3. Generate embeddings
4. Verify MCP server starts on localhost:8181

### Phase 2: Integrate with Max (Day 2)
1. Update `~/.copilot/mcp-config.json` with QMD server config
2. Restart Max
3. Verify Max's startup logs show QMD in MCP profile
4. Test basic search query

### Phase 3: Operational (Ongoing)
1. Set up automation to refresh embeddings when vault changes
   - Option A: Manual `qmd embed` in a scheduled task
   - Option B: File watcher script that calls `qmd embed` on .md changes
2. Monitor QMD server uptime
3. Document collection organization in Max's system message
4. Train Max on when to proactively search vault

### Phase 4: Expand Context (Future)
1. Add WorkIQ for M365 integration
2. Configure automatic daily core-context refreshes that pull recent vault facts
3. Implement proactive vault search for high-value queries

---

## 14. References

- **QMD GitHub:** https://github.com/tobi/qmd (by Tobias Lütke)
- **QMD npm package:** `@tobilu/qmd`
- **QMD DeepWiki Documentation:** https://deepwiki.com/tobi/qmd
- **QMD Collections & Indexing:** https://deepwiki.com/tobi/qmd/3.1-collections-and-indexing
- **MCP Remote (stdio-to-HTTP bridge):** https://github.com/geelen/mcp-remote
- **MCP Specification:** https://modelcontextprotocol.io
- **WorkIQ GitHub:** https://github.com/microsoft/work-iq
- **WorkIQ npm package:** `@microsoft/workiq`
- **Obsidian MCP Servers:**
  - MarkusPfundstein: https://github.com/MarkusPfundstein/mcp-obsidian
  - cyanheads: https://github.com/cyanheads/obsidian-mcp-server
  - MCPVault: https://mcp-obsidian.org/
- **Obsidian as AI Infrastructure:** https://blakecrosley.com/guides/obsidian
- **Smart Connections MCP (embeddings):** https://3sztof.github.io/posts/obsidian-smart-connections-mcp/
- **QMD Obsidian Plugin:** https://github.com/quakeboy/qmd-search-obsidian
- **Nightly QMD Reindex Guide:** https://openclaw.zkf.io/foundation/qmd-reindex-cron

---

## Appendix: Example mcp-config.json

```json
{
  "mcpServers": {
    "qmd": {
      "command": "C:\\Program Files\\nodejs\\npx.cmd",
      "args": ["-y", "mcp-remote", "http://localhost:8181/mcp"]
    },
    "workiq": {
      "command": "npx",
      "args": ["-y", "@microsoft/workiq@latest", "mcp"]
    },
    "todoist": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://ai.todoist.net/mcp"]
    }
  }
}
```

This config:
- Starts QMD via `mcp-remote` bridging stdio↔HTTP to the local QMD daemon
- Starts WorkIQ for M365 integration (emails, Teams, calendar, OneDrive)
- Starts Todoist for task management via remote MCP
- All three run concurrently and are available to Max

**Note:** On Windows, use the full path to `npx.cmd` if PATH issues occur:
`"command": "C:\\Program Files\\nodejs\\npx.cmd"`

---

**Last Updated:** 2026-07-26 (Research refreshed with latest QMD repo, community patterns, and alternative MCP servers)
**Status:** QMD is configured in mcp-config.json. Verify QMD daemon is running and collections are indexed.
