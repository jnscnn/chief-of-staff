# Memory Architecture Research: Obsidian + AI Integration for Max

_Prepared by Neo (Lead/Architect) — 2026-08-01_
_Requested by: Jonas Coenen_

---

## Executive Summary

Max has a working memory system — SQLite-backed tiered memory, recall tracking, promotion cycles, core context injection, session reflections, and QMD-powered vault search. It covers roughly 40% of what the concept paper's Section 11 envisions. The critical missing pieces are: **proactive context injection** (Max only searches QMD when the LLM decides to), **episodic memory** (no structured "what happened when" records), **memory hygiene** (nothing decays, nothing detects contradictions), and **knowledge graph traversal** (relationships between entities exist in separate tables but can't be walked as a graph).

This document maps what others are doing, identifies specific gaps in Max's code, proposes an architecture to close them, and prioritizes what to build first.

---

## Part 1: What Others Are Doing

### 1.1 AI Memory Frameworks

| System | Architecture | Key Pattern | Relevance to Max |
|--------|-------------|-------------|-----------------|
| **Mem0** | Flat vector store + optional Neo4j graph. Two-phase pipeline: LLM extracts facts from messages, then compares to existing memory via vector similarity to add/update/remove. | Passive memory layer — the system decides salience, not the agent. Graph mode (Mem0g) supports multi-hop relationship queries. | Max's `memory_promotions` table is a simpler version of Mem0's fact extraction. Max lacks the comparison/dedup step and graph traversal. |
| **Letta (MemGPT)** | Three-tier OS model: Core (always in prompt), Recall (recently used, injected on demand), Archival (full KB, queried). Agent self-edits memory blocks. | Agent-centric memory management — the LLM decides what to keep, move, or discard across tiers. | Max's core context + memories + entity_catalog maps to Core/Recall/Archival, but Max's agent can't self-edit memory tiers. Promotion is batch-driven, not agentic. |
| **Zep** | Entity-typed memory with customizable ontology (User, Preference, Procedure + custom types). Temporal awareness built in. | Structured entity types with flexible schema evolution. | Max's `contacts`, `workstreams`, `accounts` are hard-coded entity types. Zep's approach would let Max define new entity types without schema migrations. |
| **A-Mem** (research, arXiv 2502.12110) | LLM-centric: agents evolve note structures and connections over time, mimicking human knowledge consolidation. | Notes are living documents that the agent restructures as understanding deepens. | Closest to the concept paper's vision. Max's notes are write-once (meeting notes, person enrichment) — no restructuring. |

**Sources:**
- [Mem0 vs Letta comparison](https://vectorize.io/articles/mem0-vs-letta)
- [Mem0 benchmark paper](https://arxiv.org/abs/2504.19413)
- [5 AI Agent Memory Systems Compared](https://dev.to/varun_pratapbhardwaj_b13/5-ai-agent-memory-systems-compared-mem0-zep-letta-supermemory-superlocalmemory-2026-benchmark-59p3)
- [A-Mem: Agentic Memory for LLM Agents](https://arxiv.org/pdf/2502.12110)

### 1.2 Obsidian as AI Knowledge Base

| Approach | How It Works | Relevance |
|----------|-------------|-----------|
| **OpenClaw + Obsidian + CouchDB** | Three-layer memory: Knowledge Graph (structured domain), Daily Notes (timestamped context), Tacit Knowledge (long-term facts in MEMORY.md). Ingestion pipelines pull from chat, meetings, email, calendar. | Max already has the Daily Notes pattern (meeting notes) and fact storage (memories table). Missing the Knowledge Graph layer and ingestion pipelines for ad-hoc conversations. |
| **Plain Markdown Context** (agentmemory.site) | Structure context as markdown with frontmatter metadata. AI reads only what's relevant. Works across Claude, Copilot, ChatGPT. | Max's QMD integration already does this. The gap is Max doesn't proactively load context — it waits for the LLM to call QMD tools. |
| **Hybrid Retrieval** (blakecrosley.com) | SQLite FTS5 + vector embeddings. MCP bridges for tight integration. Emphasis on "context engineering." | Max's QMD already provides hybrid search. The insight is the emphasis on *proactive* context loading, not just reactive search. |

**Notable Obsidian Plugins:**
- **Obsidian Copilot** — #1 AI plugin. Semantic + lexical vault search. Chat with notes. Multiple LLM backends.
- **Smart Connections** — Semantic linking, block-level connections. Fully local-first.
- **Khoj** — Self-hosted AI assistant with incremental search and multi-mode chat.
- **Fabric** — Extract wisdom patterns from content. `extract_wisdom`, `extract_insights` patterns for distilling meeting transcripts into actionable knowledge.

**Sources:**
- [OpenClaw + Obsidian architecture](https://gist.github.com/jimmytherobot-ai/e905e5e2667868ca47d11309d193b648)
- [Obsidian Memory for AI guide](https://agentmemory.site/guide.md)
- [Obsidian as AI Infrastructure](https://blakecrosley.com/guides/obsidian)
- [Obsidian Copilot](https://www.obsidiancopilot.com/)
- [Fabric Obsidian Integration](https://deepwiki.com/danielmiessler/fabric/7.5-obsidian-integration)

### 1.3 Knowledge Graph Patterns

| Pattern | Implementation | Relevance |
|---------|---------------|-----------|
| **Neo4j Agent Memory** | Graph-native storage for entities + relationships + reasoning traces. Unified traversal across short/long-term memory. | Full graph DB is overkill for Max's single-user model. But the *relationship traversal* pattern (person → account → workstream → commitment) is exactly what Max needs. |
| **Zettelkasten MCP** | Machine-readable notes with typed links (`extends`, `refines`, `contrasts`). API-driven access for agents. | Max's Obsidian notes use wikilinks but they're not typed. Adding relationship types to links would enable smarter traversal. |
| **PARA + AI Agents** | AI recommends categorization, automates archiving, surfaces relevant knowledge by current project context. | Max already follows PARA. The gap is Max doesn't use PARA structure *proactively* — e.g., when discussing Project X, Max doesn't auto-load `20 Projects/Project X/_index.md`. |

**Sources:**
- [Neo4j Agent Memory](https://neo4j.com/labs/agent-memory/)
- [Knowledge Graph Construction for AI Agents](https://getathenic.com/blog/knowledge-graph-construction-ai-agents)
- [Zettelkasten MCP server](https://pypi.org/project/iflow-mcp_zettelkasten-mcp/)
- [Team Knowledge Management with PARA](https://fortelabs.com/blog/team-knowledge-management-how-to-use-para-in-your-organization/)

---

## Part 2: Current Max Memory Gaps

### 2.1 Layer-by-Layer Assessment

#### A. Session Memory — 🟡 Partial

**What exists:**
- Copilot SDK session with `infiniteSessions` compaction (`src/store/tiered-memory.ts:48-76`)
- Core context block cached for 4 hours, refreshed on session start (`src/memory/core-context.ts:14,419-436`)
- 8-section core context snapshot: user profile, workstreams, contacts, promoted facts, judgments, action feedback, today's shape, pending work (`src/memory/core-context.ts:27-37`)

**What's missing:**
- **No structured session state.** The session is an opaque chat history managed by the Copilot SDK. Max can't inspect or manipulate what's in the working context beyond the core context block.
- **No entity-aware context loading.** When a user message mentions "Project Apollo" or "Sarah Chen," Max doesn't automatically load relevant vault notes or entity records into the session.
- **No session summarization.** When a session ends, learnings are captured via `session_reflections` but there's no structured summary of "what was discussed" as a retrievable record.

#### B. Episodic Memory — 🔴 Mostly Missing

**What exists:**
- Meeting notes in Obsidian (`src/obsidian/meeting-notes.ts`) — structured records of calendar events
- Workflow run logs in SQLite (`workflow_runs` table)
- Decision records in `stakeholder_decisions` table (`src/store/stakeholder-memory.ts:18-30`)
- Person interaction markers appended to person notes (`src/obsidian/people.ts:48-49`)

**What's missing:**
- **No general episode records.** Ad-hoc conversations, phone calls, Telegram exchanges, email threads that produce decisions — none become structured episodes. Only calendar-linked meetings get notes.
- **No episode schema.** The concept paper says episodes need: date, type, participants, context, decisions, actions, sentiment. Meeting notes have some of these; nothing else does.
- **No temporal query.** You can't ask Max "What happened with Account X last week?" and get a timeline of episodes. The data exists in fragments across tables but there's no unified episode index.
- **No sentiment/reaction tracking.** The concept paper mentions "stakeholder reaction in a specific moment" — Max tracks relationship health scores but not per-interaction sentiment.

#### C. Semantic/Durable Memory — 🟡 Rich but Unhygienic

**What exists:**
- `memories` table — flat fact store with categories (preference, fact, project, person, routine)
- `memory_promotions` table — frequently-recalled facts promoted to core context (`src/memory/recall-tracker.ts:126-172`)
- Work context store: `accounts`, `contacts`, `workstreams` tables (`src/store/work-context.ts`)
- Entity catalog — cross-system entity index (`src/store/entities.ts`, too large to fully read)
- Session reflections — learnings from workflow runs (`src/store/session-reflections.ts:95-167`)
- QMD index over Obsidian vault — hybrid search (BM25 + vector) via MCP

**What's missing (the concept paper's memory rules):**

| Rule | Status | Code Reference |
|------|--------|---------------|
| Every entry needs a source | 🟡 Memories track `source` (auto/user) but entity_catalog sources are inconsistent | `memories.source` column exists |
| Facts and interpretations must be separate | 🔴 **Not enforced.** A memory like "Sarah prefers email" (fact) and "Sarah seems disengaged" (interpretation) are stored identically | `memories.category` has no fact/inference distinction |
| Stale memory must decay or be revalidated | 🔴 **Nothing decays.** Recall tracking promotes but never demotes based on age. `memory_promotions.demoted_at` exists but only via manual `demoteFromCore()` | `src/memory/recall-tracker.ts:174-180` — demote is manual only |
| Contradictory memory triggers review | 🔴 **New facts silently coexist.** No similarity check on insert. `findSimilarReflections` does prefix-based dedup for reflections but not for memories | `src/store/session-reflections.ts:240-268` — similarity is crude (48-char prefix LIKE match) |

#### D. Task Memory — 🟡 Functional but Incomplete

**What exists:**
- Todoist integration via MCP — tasks with owner, due date, status
- `stakeholder_memory` commitments table with deadline and status (`src/store/stakeholder-memory.ts:32-44`)
- Commitment tracking with overdue detection (`src/memory/core-context.ts:269-280`)

**What's missing:**
- **No confidence field** on tasks. The concept paper says every task needs a confidence score.
- **No source reference** linking a task back to the meeting, email, or conversation that created it. `CommitmentRecord.evidence` exists but is a free-text field, not a structured link.
- **No dependency tracking** between tasks/commitments.

### 2.2 The QMD Integration Gap

Max's QMD integration is **reactive, not proactive.** Here's the flow:

```
Current:
  User message → LLM reads message → LLM decides whether to call qmd-query → Maybe gets vault context

Ideal:
  User message → Entity extraction → Auto QMD search → Inject top results into context → LLM reads enriched context
```

**Specific gap:** `src/copilot/system-message.ts` builds the system message with core context and long-term memory. Neither includes any QMD-sourced vault content. Vault notes are only available when the LLM explicitly calls `qmd-query` or `qmd-get` tools during a conversation turn.

---

## Part 3: Recommended Architecture

### 3.0 Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────────────┐
│                        Max Memory Architecture                          │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│  ┌─────────────┐    ┌──────────────┐    ┌──────────────┐               │
│  │  SESSION     │    │   EPISODIC   │    │   SEMANTIC   │               │
│  │  MEMORY      │    │   MEMORY     │    │   MEMORY     │               │
│  │             │    │              │    │              │               │
│  │ • Core ctx  │    │ • Episodes   │    │ • Memories   │               │
│  │ • QMD auto  │◄──►│ • Meetings   │◄──►│ • Promotions │               │
│  │ • Entity    │    │ • Decisions   │    │ • Contacts   │               │
│  │   mentions  │    │ • Calls      │    │ • Workstreams│               │
│  │ • Working   │    │ • Email acts  │    │ • Accounts   │               │
│  │   memory    │    │              │    │ • QMD vault  │               │
│  └──────┬──────┘    └──────┬───────┘    └──────┬───────┘               │
│         │                  │                    │                       │
│         ▼                  ▼                    ▼                       │
│  ┌──────────────────────────────────────────────────────┐              │
│  │              MEMORY HYGIENE LAYER                     │              │
│  │                                                      │              │
│  │  • TTL decay (facts older than 90d w/o recall → stale)│              │
│  │  • Contradiction detection (new fact vs existing)     │              │
│  │  • Confidence scoring (fact vs interpretation)        │              │
│  │  • Periodic revalidation (weekly hygiene cycle)       │              │
│  └──────────────────────────────────────────────────────┘              │
│         │                                                              │
│         ▼                                                              │
│  ┌──────────────────────────────────────────────────────┐              │
│  │              KNOWLEDGE GRAPH (SQLite)                  │              │
│  │                                                      │              │
│  │  entity_relationships table:                          │              │
│  │  person ──works_on──► workstream                      │              │
│  │  person ──owns──────► account                         │              │
│  │  meeting ──produced──► decision                       │              │
│  │  decision ──created──► commitment                     │              │
│  │  commitment ──blocks──► commitment                    │              │
│  └──────────────────────────────────────────────────────┘              │
│         │                                                              │
│         ▼                                                              │
│  ┌──────────────┐    ┌──────────────┐                                 │
│  │  TASK MEMORY  │    │  OBSIDIAN    │                                 │
│  │              │    │  VAULT       │                                 │
│  │ • Todoist    │    │              │                                 │
│  │ • Commitments│    │ • QMD index  │                                 │
│  │ • Confidence │    │ • PARA struct│                                 │
│  │ • Source ref │    │ • Wikilinks  │                                 │
│  └──────────────┘    └──────────────┘                                 │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

### 3.A Proactive QMD Context Injection

**Problem:** Max only uses vault knowledge when the LLM decides to call QMD tools. For most interactions, the LLM doesn't think to search the vault, so Max operates without Obsidian context.

**Design:**

```typescript
// New module: src/memory/context-injector.ts

interface EntityMention {
  type: "person" | "project" | "account" | "workstream" | "meeting";
  name: string;
  confidence: number;
}

// Step 1: Extract entity mentions from user message
function extractEntityMentions(message: string): EntityMention[] {
  // Match against known contacts, workstreams, accounts from SQLite
  // Also match project folder names from vault
  // Use fuzzy matching (Levenshtein) for name variants
}

// Step 2: Build QMD search queries for each mention
function buildContextQueries(mentions: EntityMention[]): QmdSearch[] {
  // For persons: search people collection
  // For projects: search projects collection
  // For meetings: search daily-notes collection with date context
}

// Step 3: Inject top results into core context
function injectVaultContext(
  coreContext: string,
  qmdResults: QmdResult[],
  tokenBudget: number
): string {
  // Append a "## Relevant Vault Context" section
  // Truncate to fit within token budget (200-400 tokens)
  // Deduplicate against what's already in core context
}
```

**Integration point:** Hook into `getOrchestratorSystemMessage()` in `src/copilot/system-message.ts`. Before building the system message, run entity extraction on the user's message and inject vault context.

**Trigger rules:**
- Only fire for user-initiated messages (not scheduled workflows)
- Skip if message is a simple command ("/status", "run morning brief")
- Cache QMD results for 5 minutes to avoid redundant searches
- Maximum 3 QMD queries per user message, 400-token budget for injected context

### 3.B Episodic Memory Layer

**Problem:** Max has no unified record of "what happened." Meetings produce notes, but calls, decisions, email actions, and ad-hoc conversations don't.

**Design:**

New SQLite table:

```sql
CREATE TABLE episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_type TEXT NOT NULL,  -- 'meeting', 'decision', 'email_action', 'call', 'conversation', 'escalation'
  title TEXT NOT NULL,
  occurred_at TEXT NOT NULL,   -- ISO 8601
  duration_minutes INTEGER,
  
  -- Participants (JSON array of {name, email, role})
  participants_json TEXT,
  
  -- Content
  context TEXT,               -- What was this about?
  summary TEXT,               -- What happened?
  decisions_json TEXT,         -- JSON array of decisions made
  actions_json TEXT,           -- JSON array of action items created
  
  -- Sentiment/temperature
  sentiment TEXT,              -- 'positive', 'neutral', 'tense', 'escalated'
  confidence REAL DEFAULT 0.8, -- How confident is this record?
  
  -- Provenance
  source_type TEXT,            -- 'graph_calendar', 'email', 'telegram', 'manual', 'workflow'
  source_id TEXT,              -- Graph event ID, email ID, etc.
  
  -- Links
  account_id INTEGER REFERENCES accounts(id),
  workstream_id INTEGER REFERENCES workstreams(id),
  vault_note_path TEXT,        -- Path to Obsidian note if one was created
  
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX idx_episodes_type ON episodes(episode_type);
CREATE INDEX idx_episodes_occurred ON episodes(occurred_at);
CREATE INDEX idx_episodes_account ON episodes(account_id);
```

**Episode creation triggers:**
1. **Meeting note sync** (`meeting-note-sync` workflow) → Creates a `meeting` episode after writing the Obsidian note
2. **Post-meeting extraction** (`follow-through-loop`) → Updates the episode with decisions and actions
3. **Email triage** (`inbox-delta`) → Creates `email_action` episodes for flagged/replied items
4. **Decision recording** (`recordDecision` in stakeholder-memory.ts) → Creates `decision` episode
5. **Telegram conversations** → Creates `conversation` episode after 3+ turns on a topic

**Temporal query API:**

```typescript
function getEpisodeTimeline(opts: {
  accountId?: number;
  workstreamId?: number;
  contactName?: string;
  startDate?: string;
  endDate?: string;
  types?: string[];
  limit?: number;
}): Episode[]
```

This enables queries like "What happened with Account X last week?" without the LLM having to search across separate tables.

### 3.C Memory Hygiene

**Problem:** Nothing in Max's memory decays. Facts from 6 months ago with zero recalls sit alongside fresh, actively-used knowledge. New facts that contradict old ones silently coexist.

**Design: Three hygiene mechanisms.**

#### C.1 TTL Decay

Add a `memory-hygiene` phase to the overnight consolidation cycle (`overnight-consolidation` workflow):

```typescript
function runMemoryDecay(): DecayResult {
  // 1. Find memories not recalled in 90 days
  //    SELECT * FROM memories WHERE last_accessed < datetime('now', '-90 days')
  
  // 2. Find promoted facts not used in 60 days
  //    SELECT * FROM memory_promotions WHERE last_used_at < datetime('now', '-60 days')
  //    AND demoted_at IS NULL
  
  // 3. For stale memories: mark as "stale" (new column) — don't delete
  // 4. For stale promotions: auto-demote via demoteFromCore()
  // 5. Generate a decay report for the overnight summary
}
```

New column on `memories`: `staleness` TEXT DEFAULT 'fresh' — values: 'fresh', 'stale', 'revalidated'

#### C.2 Contradiction Detection

When storing a new memory or reflection, check for semantic conflicts:

```typescript
function checkContradictions(newContent: string, category: string): Contradiction[] {
  // 1. Search existing memories in same category
  //    Use LIKE matching (as Max does now) + cosine similarity if embeddings are available
  
  // 2. For each match above 0.7 similarity:
  //    - Extract the factual claim from both old and new
  //    - If claims conflict → flag as contradiction
  
  // 3. Contradictions don't block the write — they create a review item
  //    INSERT INTO memory_contradictions (old_id, new_id, explanation, resolved)
  
  // 4. Surface unresolved contradictions in the overnight report
}
```

New table:

```sql
CREATE TABLE memory_contradictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  old_memory_id INTEGER,
  new_memory_id INTEGER,
  old_content TEXT,
  new_content TEXT,
  explanation TEXT,
  resolved INTEGER DEFAULT 0,
  resolution TEXT,         -- 'old_wins', 'new_wins', 'both_valid', 'merged'
  created_at TEXT DEFAULT (datetime('now'))
);
```

#### C.3 Fact/Inference Separation

Add a `fact_type` column to the `memories` table:

```sql
ALTER TABLE memories ADD COLUMN fact_type TEXT DEFAULT 'fact';
-- Values: 'fact' (observed/confirmed), 'inference' (derived/interpreted), 'preference' (user stated)
```

When storing memories, classify the content:
- Direct statements from the user → `fact`
- Observations extracted by the LLM from emails/meetings → `inference`
- User preferences stated explicitly → `preference`

In the core context, prefix inferences with a marker: `[inference]` to help the LLM distinguish confidence levels.

### 3.D Knowledge Graph (SQLite-based)

**Problem:** Max stores entities in separate tables (contacts, workstreams, accounts, commitments, decisions) but can't traverse relationships. "Show me everything connected to Account X" requires manual JOINs across 5+ tables.

**Design: Relationship table, not a graph DB.**

A separate graph database (Neo4j) is overkill for Max's single-user, ~500 entity model. Instead, add an explicit relationship table in SQLite:

```sql
CREATE TABLE entity_relationships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_type TEXT NOT NULL,   -- 'contact', 'account', 'workstream', 'commitment', 'decision', 'episode'
  from_id INTEGER NOT NULL,
  to_type TEXT NOT NULL,
  to_id INTEGER NOT NULL,
  relationship TEXT NOT NULL, -- 'works_on', 'owns', 'produced', 'created', 'blocks', 'stakeholder_of', 'related_to'
  strength REAL DEFAULT 1.0, -- 0.0-1.0, decays over time
  evidence TEXT,             -- Where this relationship was observed
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  
  UNIQUE(from_type, from_id, to_type, to_id, relationship)
);

CREATE INDEX idx_er_from ON entity_relationships(from_type, from_id);
CREATE INDEX idx_er_to ON entity_relationships(to_type, to_id);
```

**Traversal API:**

```typescript
function getEntityGraph(
  entityType: string,
  entityId: number,
  depth?: number,  // Default 1, max 3
): EntityNode[] {
  // BFS traversal from starting entity
  // Returns all connected entities within depth
  // Each node includes: type, id, name, relationship path
}
```

**Relationship population:**
- `contacts.account_id` → auto-creates `contact --stakeholder_of--> account`
- `workstreams.account_id` → auto-creates `workstream --belongs_to--> account`
- `stakeholder_decisions.contact_id` → auto-creates `contact --decided--> decision`
- `commitments.contact_id` → auto-creates `contact --committed--> commitment`
- Episode participants → auto-creates `contact --participated_in--> episode`

This can be populated retroactively from existing data and maintained incrementally on each write.

**Obsidian wikilinks as graph edges:**
Max's vault notes already use `[[Person Name]]` wikilinks. QMD can resolve these, but they're not in Max's SQLite. A periodic sync (in the overnight cycle) could parse vault notes for wikilinks and create corresponding `entity_relationships` entries with `evidence: 'obsidian_wikilink'`.

---

## Part 4: Implementation Priority

### Priority Matrix

| # | Component | Impact | Effort | Dependencies | Priority |
|---|-----------|--------|--------|-------------|----------|
| **1** | Proactive QMD Context Injection | 🔴 High — transforms every interaction | 6-8h | None | **P0 — Build first** |
| **2** | Episodic Memory (episodes table + triggers) | 🔴 High — fills biggest structural gap | 10-14h | None | **P1 — Build second** |
| **3** | Memory Decay (TTL in overnight cycle) | 🟡 Medium — prevents memory bloat | 4-6h | None | **P1 — Build alongside #2** |
| **4** | Knowledge Graph (entity_relationships) | 🟡 Medium — enables context traversal | 8-12h | #2 (episodes as nodes) | **P2 — Build third** |
| **5** | Contradiction Detection | 🟡 Medium — prevents stale facts | 6-8h | None | **P2 — Build alongside #4** |
| **6** | Fact/Inference Separation | 🟢 Low — improves precision | 3-4h | None | **P3 — Polish** |
| **7** | Session Summarization (end-of-session episodes) | 🟢 Low — useful for continuity | 4-6h | #2 (episodes table) | **P3 — Polish** |

### Recommended Build Sequence

```
Week 1:  P0 — Proactive QMD Injection (6-8h)
         ├─ Entity mention extractor
         ├─ QMD query builder
         ├─ Context injector in system-message.ts
         └─ Integration tests

Week 2:  P1 — Episodic Memory + Decay (14-20h)
         ├─ episodes table + CRUD
         ├─ Episode creation hooks in 4 workflows
         ├─ Temporal query API + tool
         ├─ Memory decay in overnight cycle
         └─ Staleness column + decay logic

Week 3:  P2 — Knowledge Graph + Contradictions (14-20h)
         ├─ entity_relationships table
         ├─ Retroactive population from existing data
         ├─ Traversal API + tool
         ├─ Contradiction detection on memory writes
         └─ Contradiction review in overnight report

Week 4:  P3 — Polish (7-10h)
         ├─ Fact/inference separation
         ├─ Session summarization
         └─ Wikilink-to-graph sync
```

**Total estimated effort: 41-58 hours across 4 weeks.**

### What NOT to Build

- **Neo4j or separate graph DB** — overkill for ~500 entities. SQLite relationship table is sufficient.
- **Vector embeddings in SQLite** — QMD already provides semantic search. Don't duplicate.
- **Custom Obsidian plugins** — Max doesn't run inside Obsidian. QMD + direct file ops are the right integration layer.
- **Real-time memory streaming** — Batch operations (overnight, post-workflow) are sufficient for a single-user system.

---

## Part 5: Key Insights from Research

1. **The biggest bang for buck is proactive context injection.** Every other memory system surveyed (Mem0, Letta, Zep, Smart Connections) pre-loads relevant context before the LLM processes a message. Max is the outlier — it waits for the LLM to decide to search. Fixing this one thing will make Max feel dramatically smarter.

2. **Episodes are the missing connective tissue.** Without them, Max has fragments: a meeting note here, a commitment there, a decision in a third table. Episodes create a unified timeline that makes temporal queries possible and gives the knowledge graph something to connect.

3. **Memory hygiene is a trust issue, not a performance issue.** Users lose trust when the system confidently states something that was true 3 months ago but isn't anymore. Decay and contradiction detection are about maintaining credibility.

4. **SQLite is enough for the graph layer.** Max has ~500 entities across contacts, workstreams, and accounts. A self-join on a relationship table handles BFS traversal at this scale. Graph databases solve problems at 10K+ entities with complex traversal patterns.

5. **Obsidian's wikilinks are an untapped graph.** The vault already contains relationship information through `[[Person Name]]` links in meeting notes and project pages. Parsing these into `entity_relationships` creates a knowledge graph for free.

6. **Max's memory promotion cycle is Mem0-lite without the comparison step.** The `runPromotionCycle` in `recall-tracker.ts` promotes frequently-recalled entities but never checks if the promoted content contradicts or duplicates existing promotions. Adding a similarity check before promotion would close this gap.
