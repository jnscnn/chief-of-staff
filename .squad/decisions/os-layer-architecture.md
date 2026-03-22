# Max OS Layer — Architectural Design

**Author:** Neo — Lead Architect  
**Date:** 2026-07-22  
**Status:** Draft — pending coordinator review  
**Supersedes:** Extends `trinity-os-layer-roadmap.md` with concrete technical design

---

## Design Philosophy

Max is not a chatbot. It is a persistent operating layer that maintains a real-time model of the user's work life and operates on it continuously. The architecture must support three modes simultaneously:

1. **Autonomous operations** — Max acts without being asked (triage, note upkeep, task hygiene)
2. **Gated proposals** — Max drafts actions that require human approval (email drafts, calendar invites)
3. **Interactive co-work** — User and Max collaborate in real time via dashboard or Telegram

Every component below is designed to serve at least one of these modes. Nothing ships that only works when the user prompts.

---

## Architecture Overview

### Current State
```
Telegram ──→ ┌──────────────────────────┐ ←── TUI
              │ Max Daemon (port 7777)   │ ←── Dashboard
              │ ┌──────────────────────┐ │
              │ │ Orchestrator Session  │ │
              │ │  (Copilot SDK)       │ │
              │ └───────┬──────────────┘ │
              │    ┌────┼────────┐       │
              │  W1   W2   WN            │
              │                          │
              │  SQLite (max.db)         │
              │  Scheduler               │
              │  Permission/Proposals    │
              └──────────────────────────┘
                       │
              ┌────────┼─────────┐
           Todoist   QMD/      MCP
           (MCP)    Obsidian   Servers
```

### Target State
```
Telegram ──→ ┌───────────────────────────────────────────┐ ←── TUI
              │ Max Daemon (port 7777)                    │
              │ ┌──────────────────────────────────────┐  │ ←── Co-work
              │ │ Orchestrator Session (Copilot SDK)   │  │     Dashboard
              │ └──────────┬───────────────────────────┘  │
              │       ┌────┼────────┐                     │
              │     W1   W2   WN                          │
              │                                           │
              │  ┌─────────────────────────────────┐      │
              │  │ Data Layer                       │      │
              │  │  SQLite (max.db)                 │      │
              │  │  Work Context Store (new)        │      │
              │  │  Graph Data Cache (new)          │      │
              │  │  Entity Catalog (exists)         │      │
              │  └──────────┬──────────────────────┘      │
              │             │                             │
              │  ┌──────────┼──────────────────────┐      │
              │  │ Integration Layer                │      │
              │  │  Graph Gateway (new)             │      │
              │  │  Obsidian Writer (new)           │      │
              │  │  Todoist Executor (exists)       │      │
              │  └──────────┬──────────────────────┘      │
              │             │                             │
              │  ┌──────────┼──────────────────────┐      │
              │  │ Scheduler + Push Engine          │      │
              │  │  Workflow scheduler (exists)     │      │
              │  │  Data refresh scheduler (new)    │      │
              │  │  Event-triggered push (new)      │      │
              │  └─────────────────────────────────┘      │
              └───────────────────────────────────────────┘
                            │
          ┌─────────┬───────┼───────┬──────────┬──────────┐
       Microsoft  Todoist  QMD/   MCP       Obsidian
       Graph API  (MCP)   Obsidian Servers   Vault (FS)
       (new)              (read)             (write)
```

---

## New Components

### 1. Graph Gateway (`src/graph/`)

A thin, credential-managing wrapper around Microsoft Graph REST API. Not an MCP server — a native TypeScript module inside the daemon.

**Decision: Native module, not MCP server.**  
MCP adds latency and a process boundary for every call. Graph is a primary data source that Max needs on every scheduled workflow. It must be fast, cached, and directly accessible from the orchestrator's tool handlers. The existing pattern in `src/todoist/` (native module exposed as orchestrator tools) is the right one.

#### Files
```
src/graph/
├── auth.ts          # OAuth2 PKCE flow, token storage, refresh
├── client.ts        # HTTP client for Graph REST API
├── calendar.ts      # Calendar event fetching + normalization
├── mail.ts          # Mail fetching + draft creation
├── cache.ts         # SQLite-backed data cache with TTL
├── types.ts         # Shared types (GraphEvent, GraphMessage, etc.)
└── index.ts         # Public API surface
```

#### Auth Strategy

**OAuth2 Authorization Code Flow with PKCE** — Device code flow as fallback.

```
┌──────────┐     ┌─────────┐     ┌──────────────┐
│ max setup│────→│ Browser  │────→│ Entra ID     │
│ (one-time)│    │ (consent)│     │ /authorize   │
└──────────┘     └────┬─────┘     └──────┬───────┘
                      │ auth code         │
                      ▼                   │
               ┌─────────────┐            │
               │ Max Daemon  │◄───────────┘
               │ /token      │  access + refresh token
               └──────┬──────┘
                      │ store encrypted
                      ▼
               ~/.max/graph-tokens.json (mode 0o600)
```

**Scopes requested:**
- `Calendars.Read` — read calendar events
- `Mail.Read` — read mail
- `Mail.ReadWrite` — create drafts in Drafts folder
- `Mail.Send` — send mail (gated behind proposal system; never called autonomously)
- `User.Read` — basic profile info
- `offline_access` — refresh token

**Token storage:** `~/.max/graph-tokens.json`, file mode 0o600. Contains `access_token`, `refresh_token`, `expires_at`. Refresh is attempted 5 minutes before expiry. On refresh failure, Max logs a warning to the user via Telegram and stops Graph-dependent workflows until re-auth.

**Config additions to `src/config.ts`:**
```typescript
MICROSOFT_GRAPH_CLIENT_ID: z.string().optional(),
MICROSOFT_GRAPH_TENANT_ID: z.string().default("common"),
MICROSOFT_GRAPH_REDIRECT_URI: z.string().default("http://localhost:7777/auth/callback"),
```

**Setup integration:** `max setup` gains a "Microsoft Graph" step that opens the browser for OAuth consent and stores the resulting tokens. Device code flow is the fallback for headless environments.

#### Calendar Pipeline

```typescript
interface GraphCalendarEvent {
  id: string;
  subject: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  organizer: { emailAddress: { name: string; address: string } };
  attendees: Array<{ emailAddress: { name: string; address: string }; type: string }>;
  location: { displayName: string } | null;
  onlineMeeting: { joinUrl: string } | null;
  isAllDay: boolean;
  isCancelled: boolean;
  bodyPreview: string;
  categories: string[];
  importance: "low" | "normal" | "high";
  sensitivity: "normal" | "personal" | "private" | "confidential";
}
```

**Fetch window:** Today + 7 days forward. Cached in SQLite with 15-minute TTL.

**Normalization:** Events are upserted into `entity_catalog` with `entityType: "meeting"`, `sourceSystem: "outlook-calendar"`, `sourceKey: event.id`. Metadata includes attendee list, Teams link, organizer.

#### Mail Pipeline

```typescript
interface GraphMailMessage {
  id: string;
  conversationId: string;
  subject: string;
  from: { emailAddress: { name: string; address: string } };
  toRecipients: Array<{ emailAddress: { name: string; address: string } }>;
  receivedDateTime: string;
  bodyPreview: string;
  importance: "low" | "normal" | "high";
  isRead: boolean;
  flag: { flagStatus: "notFlagged" | "flagged" | "complete" };
  hasAttachments: boolean;
  categories: string[];
  parentFolderId: string;
}
```

**Fetch window:** Last 24 hours of inbox, focused inbox, and sent items. Cached in SQLite with 15-minute TTL.

**Draft creation:** `POST /me/messages` creates a draft in the Drafts folder. Max never calls `POST /me/sendMail` autonomously — that action is only triggered via the proposal execution path after explicit user approval.

#### Cache Design

New SQLite table in `max.db`:

```sql
CREATE TABLE graph_cache (
  cache_key   TEXT PRIMARY KEY,  -- e.g. "calendar:2026-07-22" or "mail:inbox:24h"
  data_json   TEXT NOT NULL,
  fetched_at  TEXT NOT NULL,     -- ISO 8601
  expires_at  TEXT NOT NULL,     -- fetched_at + TTL
  etag        TEXT               -- Graph API ETag for conditional requests
);
CREATE INDEX idx_graph_cache_expires ON graph_cache(expires_at);
```

**TTL strategy:**
- Calendar events: 15 minutes (changes are rare intraday)
- Mail inbox: 15 minutes (balanced between freshness and rate limits)
- Sent items: 30 minutes
- User profile: 24 hours

**Conditional requests:** Use `If-None-Match` with stored ETag to minimize payload when data hasn't changed.

---

### 2. Work Context Store

Max needs persistent context that's richer than memories and more structured than entity catalog entries. This is the "relationship layer" — who the user works with, what they're working on, and what matters.

**Decision: Extend `entity_catalog` + `memories` rather than creating a new store.**

The existing entity catalog handles identity (emails, tasks, meetings, notes, documents) and the memory system handles user knowledge. What's missing is *structured relationship context*. We add two new tables and a few new entity types.

#### New Tables

```sql
-- Work context: active workstreams, accounts, priorities
CREATE TABLE work_context (
  id            TEXT PRIMARY KEY,    -- kebab-case slug, e.g. "customer-contoso"
  context_type  TEXT NOT NULL,       -- "customer" | "workstream" | "project" | "account"
  title         TEXT NOT NULL,
  summary       TEXT,
  priority      TEXT DEFAULT 'normal', -- "critical" | "high" | "normal" | "low"
  status        TEXT DEFAULT 'active', -- "active" | "paused" | "closed"
  metadata_json TEXT,                -- flexible: key contacts, last touch, health score
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_work_context_status ON work_context(status);

-- Contact context: key people Max should know about
CREATE TABLE contacts (
  id              TEXT PRIMARY KEY,    -- derived from email or name
  display_name    TEXT NOT NULL,
  email           TEXT,
  organization    TEXT,
  role            TEXT,                -- "customer" | "partner" | "internal" | "stakeholder"
  relationship    TEXT,                -- "direct-report" | "manager" | "peer" | "external"
  priority        TEXT DEFAULT 'normal',
  notes           TEXT,
  last_interaction TEXT,               -- ISO 8601
  metadata_json   TEXT,                -- LinkedIn, phone, etc.
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_contacts_email ON contacts(email);

-- Link contacts to work contexts
CREATE TABLE work_context_contacts (
  work_context_id TEXT NOT NULL,
  contact_id      TEXT NOT NULL,
  role            TEXT,                -- "sponsor" | "technical" | "decision-maker"
  PRIMARY KEY (work_context_id, contact_id)
);
```

#### How Max Maintains It

Work context is **not manually curated**. Max builds and updates it from signals:

1. **From calendar:** When Max sees recurring meetings with the same attendees around a topic, it creates/updates a workstream entry. Attendees become contacts.
2. **From email:** Frequent correspondents are promoted to contacts. Email threads linked to known workstreams update `last_interaction`.
3. **From Todoist:** Tasks in the Microsoft project are linked to workstreams by project/section matching.
4. **From Obsidian:** Project notes in `20 Projects/` are cross-referenced. Person notes in `50 People/` are synced bidirectionally with the contacts table.
5. **From user corrections:** When the user tells Max "Contoso is my key account" or "Sarah is the decision-maker," Max updates via the `memorize` tool and the work context store.

**New workflow: `context-refresh`** — Runs daily at 7:30 AM (before morning briefing). Refreshes work context from all signals. Updates `last_interaction`, detects stale workstreams, flags contacts going cold.

#### Orchestrator Tools

```typescript
defineTool("get_work_context", {
  args: { context_type?: string, status?: string, limit?: number }
  // Returns active workstreams, customers, projects
})

defineTool("update_work_context", {
  args: { id: string, updates: Record<string, unknown> }
  // Autonomous — internal data, no external side effects
})

defineTool("get_contacts", {
  args: { query?: string, role?: string, work_context_id?: string }
  // Search contacts by name, email, or linked workstream
})

defineTool("update_contact", {
  args: { id: string, updates: Record<string, unknown> }
  // Autonomous — internal data
})
```

---

### 3. Proactive Push Engine

Max currently responds to messages and runs scheduled workflows. The proactive push engine adds **event-triggered notifications** that fire based on data changes, not cron schedules.

**Decision: Implement as a lightweight event bus inside the scheduler module, not a separate service.**

The existing scheduler in `src/scheduler/index.ts` uses `setInterval`. We extend it with an event-driven layer.

#### Event Sources

| Event | Trigger | Push Channel |
|-------|---------|-------------|
| Meeting starting in 1h | Calendar cache refresh detects upcoming meeting | Telegram |
| Meeting starting in 24h (prep nudge) | Calendar cache refresh | Telegram |
| Meeting just ended | Calendar cache detects past end time | Background workflow |
| Important email received | Mail cache refresh detects flagged sender or keyword | Telegram |
| Calendar change detected | Diff between cached and fresh calendar data | Telegram |
| Task overdue | Todoist sync detects overdue task | Telegram |
| Proposal awaiting review >2h | Proposal table scan | Telegram |

#### Implementation

```
src/scheduler/
├── index.ts           # Existing cron-based scheduler
├── push-engine.ts     # NEW: Event detection + notification dispatch
└── push-rules.ts      # NEW: Configurable push rule definitions
```

**Push engine lifecycle:**
1. After each data refresh (calendar, mail), the push engine runs a diff against the previous cache state.
2. If a push rule matches (e.g., "meeting in <1h with no prep"), it generates a notification payload.
3. The notification is sent to Telegram via `sendProactiveMessage()` (already exists in `src/telegram/bot.ts`).
4. A `push_events` table tracks what was pushed to prevent duplicate notifications.

```sql
CREATE TABLE push_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_slug   TEXT NOT NULL,           -- "meeting-prep-1h", "important-email", etc.
  entity_id   TEXT,                    -- linked entity from catalog
  pushed_at   TEXT NOT NULL,
  channel     TEXT DEFAULT 'telegram', -- where it was sent
  suppressed  INTEGER DEFAULT 0       -- 1 if user muted this type
);
CREATE INDEX idx_push_events_rule ON push_events(rule_slug, entity_id);
```

**Dedup:** Before pushing, check `push_events` for same `(rule_slug, entity_id)` in the last N hours. Don't re-push.

#### New Scheduled Workflows

| Workflow | Schedule | Mode | Purpose |
|----------|----------|------|---------|
| `context-refresh` | Daily @ 7:30 AM | Autonomous | Refresh work context from all signals |
| `post-meeting-capture` | Every 30 min | Autonomous | Detect ended meetings, trigger note creation |
| `obsidian-upkeep` | Daily @ 6:00 PM | Autonomous | Vault health check, stale note detection |

These are registered in `buildDefaultWorkflows()` in `src/scheduler/index.ts`, following the existing pattern.

---

### 4. Obsidian Shared Brain Writer (`src/obsidian/`)

Max already reads from Obsidian via QMD. The shared brain requires reliable, schema-aware **writes**.

**Decision: Direct filesystem writes to the vault, not QMD.** QMD is a read/search tool. Writes go through the filesystem because the vault is on Google Drive (`G:\My Drive\2 Work\Obsidian\jc-microsoft`), and direct file writes sync automatically.

#### Files
```
src/obsidian/
├── writer.ts          # Write/update vault notes with locking
├── templates.ts       # Note templates (meeting, person, weekly review)
├── routing.ts         # PARA routing logic (which folder gets the note)
├── health.ts          # Vault health checks (stale notes, broken links)
└── types.ts           # Shared types
```

#### Write Operations

All writes go through `prepareNoteWriteProposal()` or `prepareMeetingNoteWriteProposal()` in `src/automation/execution.ts` (already exists). The Obsidian writer provides the content generation and path resolution.

**Autonomous writes** (no proposal needed):
- Meeting notes after meetings (to `approved_collections` or project-scoped folders)
- Daily note updates (to `10 Daily Notes/`)
- Person note `last_interaction` timestamp updates (to `50 People/`)

**Gated writes** (proposal required):
- Creating new project scaffolding
- Writing to collections outside `approvedWriteCollections`
- Weekly review drafts (user should review before committing)

**Config update:** Expand `CHIEF_OF_STAFF_OBSIDIAN_APPROVED_COLLECTIONS` to include:
```
inbox, daily-notes, projects (meeting sub-notes), people (interaction updates)
```

#### PARA Routing Logic

```typescript
function resolveVaultPath(context: NoteContext): string {
  // Meeting note for a known project → 20 Projects/<Project>/Meetings/
  // Meeting note for unknown context → 00 Inbox/
  // Person interaction update → 50 People/<Person>.md
  // Daily note → 10 Daily Notes/YYYY-MM-DD.md
  // Weekly review → 10 Daily Notes/ (or 30 Areas/Reviews/)
  // Reference material → 40 Resources/
}
```

This logic reads `_Project Registry.md` and `PARA Rules.md` from the vault (via QMD) to make routing decisions. No hardcoded paths except the top-level PARA folders.

#### Meeting Note Template

```markdown
---
type: meeting
date: {{date}}
project: {{project}}
attendees: {{attendees}}
organizer: {{organizer}}
---

# {{subject}}

## Summary
{{ai-generated summary from calendar body + email thread context}}

## Notes
{{populated after meeting from any captured context}}

## Decisions
- 

## Action Items
- [ ] 

## Follow-ups
- 

## Linked
- Calendar: {{outlook event link}}
- Project: [[{{project index}}]]
- People: {{attendee wiki-links}}
```

#### Vault Health Checks

Run daily at 6:00 PM via `obsidian-upkeep` workflow:
- **Stale notes:** Notes in `20 Projects/` not updated in 30 days → surface in morning briefing
- **Orphan tasks:** Action items in meeting notes not linked to Todoist tasks
- **Missing person notes:** Contacts in `contacts` table with no corresponding `50 People/` note
- **Broken links:** Wiki-links pointing to non-existent notes

Results are surfaced in the morning briefing, not as separate notifications.

---

### 5. Autonomy Tier Model

**Three tiers. No ambiguity. Enforced in code, not by convention.**

#### Tier 1: Autonomous (Max acts without asking)

| Action | Module | Rationale |
|--------|--------|-----------|
| Read calendar events | `src/graph/calendar.ts` | Read-only, no side effects |
| Read email inbox | `src/graph/mail.ts` | Read-only |
| Refresh data cache | `src/graph/cache.ts` | Internal state |
| Update work context | `src/store/` | Internal state |
| Update contact records | `src/store/` | Internal state |
| Todoist hygiene (reschedule, update) | `src/todoist/` | Already autonomous |
| Obsidian meeting note creation | `src/obsidian/writer.ts` | Approved collections |
| Obsidian daily note updates | `src/obsidian/writer.ts` | Approved collections |
| Obsidian person note timestamps | `src/obsidian/writer.ts` | Approved collections |
| Triage + flag emails (mark as read) | `src/graph/mail.ts` | Low-risk, reversible |
| Push notifications to Telegram | `src/scheduler/push-engine.ts` | User's own channel |
| Memory storage | `src/copilot/tools.ts` | Internal state |
| Shown-item dedup | `src/copilot/tools.ts` | Internal state |

#### Tier 2: Gated (Max drafts, user approves via proposal queue)

| Action | Module | Approval Surface |
|--------|--------|-----------------|
| Email draft (create in Drafts folder) | `src/graph/mail.ts` | Dashboard / Telegram |
| Email reply draft | `src/graph/mail.ts` | Dashboard / Telegram |
| Calendar invite to others | `src/graph/calendar.ts` | Dashboard / Telegram |
| Calendar reschedule | `src/graph/calendar.ts` | Dashboard / Telegram |
| Todoist major changes (delete, move) | `src/todoist/` | Already gated |
| Obsidian writes outside approved collections | `src/obsidian/writer.ts` | Dashboard / Telegram |
| File writes outside approved folders | `src/automation/execution.ts` | Already gated |
| Weekly review draft | `src/obsidian/writer.ts` | Dashboard |

#### Tier 3: Always Human (Max never does this)

| Action | Enforcement |
|--------|-------------|
| Send an email | `Mail.Send` permission is checked at proposal execution time. Code-level block in `autoExecuteApprovedProposal()` prevents autonomous send. User must click "Send" in Outlook after reviewing the draft. |
| Direct message a person (any channel) | Not implemented. No code path exists. |
| Delete a person's data | Blocked by destructive action scopes |
| Share credentials or secrets | Blocked by permission policy |

#### Enforcement in Code

Extend `src/permissions/policy.ts`:

```typescript
// New permission kind
PermissionKind = "shell" | "write" | "mcp" | "read" | "url" | "custom-tool" | "graph-write"

// New default rule
DEFAULT_RULES["graph-write"] = "deny"  // All Graph writes go through proposal queue

// Proposal-required actions for Graph
const GRAPH_PROPOSAL_REQUIRED_ACTIONS = [
  "create-draft",
  "send-mail",      // Always blocked at execution, never auto-sent
  "create-event",
  "update-event",
  "cancel-event",
]
```

The key enforcement point: `autoExecuteApprovedProposal()` in `src/automation/execution.ts` gains a new `graph-mail` handler:

```typescript
if (proposal.kind === "email" && proposal.action === "create-draft") {
  // Create draft in Outlook Drafts folder via Graph API
  // Return link to draft for user to review in Outlook
  // Status: "applied" (draft exists, user reviews separately)
}

if (proposal.kind === "email" && proposal.action === "send-mail") {
  // HARD BLOCK — never auto-send
  // Mark proposal as "requires-manual-action"
  // Notify user: "Draft is ready in Outlook. Please review and send manually."
}
```

---

### 6. Dashboard Evolution

**Decision: Evolve the existing single-page HTML dashboard in `src/api/dashboard.ts`, not rebuild with a framework.**

The current dashboard is ~59KB of inline HTML/CSS/JS. It works. A React/Vue rebuild would add build complexity, dependencies, and delay. The extension is additive — new panels alongside existing ones.

#### New Layout

```
┌──────────────────────────────────────────────────────────────────┐
│ Status Bar: connection · daemon · model · Graph status · clock  │
├────────────────────┬─────────────────────┬──────────────────────┤
│  TODAY (left rail)  │  WORKSPACE (center) │ ACTIONS (right rail) │
│                    │                     │                      │
│  Calendar Timeline │  Morning Briefing   │  Proposal Queue      │
│  ├─ 09:00 Standup  │  (replay/current)   │  ├─ Email draft #1  │
│  ├─ 10:30 Customer │                     │  ├─ Task create #2  │
│  ├─ 14:00 1:1      │  Active Workstreams │  └─ Note write #3   │
│  └─ 16:00 Review   │  ├─ Contoso (3 open)│                     │
│                    │  ├─ Project X (ok)  │  Quick Actions       │
│  Next Meeting      │  └─ Hiring (1 risk) │  ├─ Morning brief   │
│  "Customer call"   │                     │  ├─ Inbox triage     │
│  in 47 min         │  Flagged Emails     │  ├─ Task sync        │
│  [Prep me]         │  ├─ Sarah RE: QBR   │  └─ Follow-through   │
│                    │  └─ Mike RE: Budget  │                      │
│  Today's Tasks     │                     │  Workers             │
│  ├─ Follow up CFO  │  Obsidian Quick     │  ├─ worker-1 (idle)  │
│  ├─ Review draft   │  [[Current project]]│  └─ worker-2 (busy)  │
│  └─ Prep QBR deck  │  [[Meeting notes]]  │                      │
│                    │                     │  System               │
│  Risks             │  Chat with Max      │  ├─ Workflows         │
│  ├─ QBR in 3d,     │  ┌──────────────┐   │  ├─ MCP Servers      │
│  │  no prep        │  │ > Ask Max... │   │  ├─ Skills            │
│  └─ Overdue:       │  └──────────────┘   │  └─ Settings          │
│    2 follow-ups    │                     │                      │
└────────────────────┴─────────────────────┴──────────────────────┘
```

#### New API Endpoints

```typescript
// Calendar data for dashboard
GET /calendar/today
  → { events: GraphCalendarEvent[], nextMeeting: {...}, risks: [...] }

// Mail summary for dashboard
GET /mail/flagged
  → { messages: GraphMailMessage[], unreadCount: number }

// Work context for dashboard
GET /work-context
  → { workstreams: WorkContext[], contacts: Contact[] }

// Briefing replay
GET /briefing/latest
  → { content: string, generatedAt: string, risks: [...] }

// Graph connection status
GET /graph/status
  → { connected: boolean, lastRefresh: string, tokenExpiresAt: string }
```

#### SSE Event Extensions

The existing `/events` SSE stream gets new event types:

```typescript
// New SSE event types
"calendar-update"     // Calendar data changed
"mail-update"         // New mail arrived
"context-update"      // Work context changed
"push-notification"   // Proactive push was sent
```

Dashboard subscribes to these and updates panels without polling.

#### Implementation Approach

The dashboard HTML is generated by `buildDashboardHtml()` in `src/api/dashboard.ts`. New panels are added as additional HTML sections. The JavaScript `bootstrap()` function is extended to fetch from new endpoints.

**Phased delivery:**
1. **M2:** Add calendar timeline to left rail, Graph status to status bar
2. **M3:** Add flagged email panel, proposal queue shows email drafts
3. **M5:** Full 3-column layout with workstreams, quick-links, risk panel

---

## Data Flow Diagrams

### Morning Briefing (Enhanced)

```
07:30  context-refresh workflow
         │
         ├─→ Graph API: fetch calendar (today + 7d)
         ├─→ Graph API: fetch mail (last 24h)
         ├─→ Todoist MCP: fetch open tasks
         ├─→ QMD: fetch relevant vault notes
         │
         ▼
       Update work_context, contacts, entity_catalog
         │
08:00  morning-brief workflow
         │
         ├─ Read: graph_cache (calendar, mail)
         ├─ Read: work_context (active workstreams)
         ├─ Read: contacts (key people)
         ├─ Read: entity_catalog (shown items dedup)
         ├─ Read: Todoist (open tasks)
         ├─ Read: QMD (project notes)
         │
         ▼
       Generate briefing (Copilot SDK)
         │
         ├─→ Telegram: send briefing
         ├─→ Dashboard: cache as "latest briefing"
         └─→ mark_items_shown (dedup)
```

### Email Draft Lifecycle

```
Inbox triage / follow-through workflow
         │
         ▼
  Detect email needing response
         │
         ▼
  stage_automation_proposal(kind: "email", action: "create-draft")
    payload: { to, subject, body, inReplyTo, conversationId }
         │
         ▼
  Proposal appears in queue (status: "pending")
    → Dashboard: right rail, proposal queue
    → Telegram: /proposals shows it
         │
    User reviews ──→ "approve" or "reject"
         │
         ▼ (if approved)
  autoExecuteApprovedProposal()
    → graph/mail.ts: POST /me/messages (creates draft in Outlook)
    → proposal.status = "applied"
    → proposal.resultNote = "Draft created. Review in Outlook and send manually."
    → Telegram: "✅ Draft created in Outlook Drafts"
         │
         ▼
  User opens Outlook → reviews draft → clicks Send (or discards)
```

### Meeting Note Auto-Creation

```
Every 30 min: post-meeting-capture workflow
         │
         ▼
  Read graph_cache (calendar events)
  Filter: events where end_time < now AND no meeting note exists
         │
         ▼ (for each ended meeting)
  Read: entity_catalog (meeting entity)
  Read: contacts (attendee context)
  Read: QMD (related project notes)
  Read: graph/mail (recent email threads with attendees)
         │
         ▼
  obsidian/routing.ts: resolve vault path
    → Known project? → 20 Projects/<Project>/Meetings/
    → Known person? → cross-link to 50 People/
    → Unknown? → 00 Inbox/
         │
         ▼
  obsidian/writer.ts: write meeting note from template
    → Autonomous if in approved collection
    → Proposal if outside approved scope
         │
         ▼
  Update entity_catalog: link meeting entity to note entity
  Update contacts: set last_interaction for attendees
```

---

## Integration Points with Existing Code

### Files to Modify

| File | Change |
|------|--------|
| `src/config.ts` | Add `MICROSOFT_GRAPH_CLIENT_ID`, `MICROSOFT_GRAPH_TENANT_ID`, `MICROSOFT_GRAPH_REDIRECT_URI`. Expand `chiefOfStaffProfile` with graph config. Expand `approvedWriteCollections`. |
| `src/store/db.ts` | Add `graph_cache`, `work_context`, `contacts`, `work_context_contacts`, `push_events` tables. Add new entity types if needed. |
| `src/store/entities.ts` | No changes needed — `"meeting"` and `"email"` entity types already exist. |
| `src/scheduler/index.ts` | Register new workflows (`context-refresh`, `post-meeting-capture`, `obsidian-upkeep`). Add push engine startup. |
| `src/copilot/tools.ts` | Add tools: `get_calendar_events`, `get_recent_mail`, `create_email_draft_proposal`, `get_work_context`, `update_work_context`, `get_contacts`, `update_contact`, `get_vault_health`. |
| `src/copilot/system-message.ts` | Extend system prompt with Graph capabilities, work context instructions, and Obsidian auto-upkeep rules. |
| `src/automation/execution.ts` | Add email draft execution handler. Extend `autoExecuteApprovedProposal()` with `kind === "email"` branch. |
| `src/permissions/policy.ts` | Add `"graph-write"` permission kind. Add Graph-specific scope checks. |
| `src/api/server.ts` | Add `/calendar/today`, `/mail/flagged`, `/work-context`, `/briefing/latest`, `/graph/status`, `/auth/callback` endpoints. |
| `src/api/dashboard.ts` | Extend dashboard HTML with calendar timeline, workstream panel, email panel, risk panel. Add SSE event handlers. |
| `src/telegram/bot.ts` | Add `/prep` command (meeting prep on demand). Push engine uses existing `sendProactiveMessage()`. |
| `src/setup.ts` | Add Microsoft Graph OAuth setup step. |
| `src/daemon.ts` | Initialize Graph auth on startup. Start data refresh scheduler. |

### Files to Create

| File | Purpose |
|------|---------|
| `src/graph/auth.ts` | OAuth2 PKCE + device code flow, token storage, refresh |
| `src/graph/client.ts` | HTTP client wrapping `fetch` for Graph REST API |
| `src/graph/calendar.ts` | Calendar event fetching, normalization, caching |
| `src/graph/mail.ts` | Mail fetching, draft creation, normalization |
| `src/graph/cache.ts` | SQLite-backed cache with TTL and conditional requests |
| `src/graph/types.ts` | TypeScript interfaces for Graph API responses |
| `src/graph/index.ts` | Public API surface |
| `src/scheduler/push-engine.ts` | Event-triggered notification dispatch |
| `src/scheduler/push-rules.ts` | Push rule definitions and matching |
| `src/obsidian/writer.ts` | Vault note creation/update with file locking |
| `src/obsidian/templates.ts` | Meeting note, person note, weekly review templates |
| `src/obsidian/routing.ts` | PARA-aware vault path resolution |
| `src/obsidian/health.ts` | Vault health checks |
| `src/obsidian/types.ts` | Shared types |

### Dependencies to Add

```json
{
  "dependencies": {
    "@azure/identity": "^4.x",     // OPTIONAL — only if we want Azure SDK auth
  }
}
```

**Decision: No new dependencies for Graph auth.** OAuth2 PKCE is straightforward HTTP. We implement it with `fetch` (native in Node 20+) and avoid the Azure SDK's heavy dependency tree. The existing pattern in the codebase (minimal deps, no unnecessary abstractions) should continue.

---

## Key Risks and Tradeoffs

### 1. Graph API Rate Limits
**Risk:** Microsoft Graph has per-user throttling (~10,000 requests per 10 minutes for most endpoints). With 15-minute refresh intervals, we're well within limits.  
**Mitigation:** Conditional requests (ETag), cache TTL, and a rate-limit-aware client that backs off on 429 responses.

### 2. Token Refresh Reliability
**Risk:** Refresh tokens can be revoked by admin policy, conditional access, or user action. If the token dies, Max goes blind to calendar/mail.  
**Mitigation:** Proactive refresh (5 min before expiry). On failure, immediately notify user via Telegram with re-auth instructions. Graceful degradation: workflows still run but skip Graph-dependent sections.

### 3. Obsidian Vault Corruption
**Risk:** Writing to a Google Drive-synced vault from a background process while the user edits in Obsidian could cause conflicts.  
**Mitigation:** Never overwrite existing notes — always append or create new. For updates (e.g., person note timestamps), use a deterministic format that merges cleanly. File-level locking with `O_EXCL` for creates. Write to a `.tmp` file first, then rename.

### 4. Dashboard Complexity
**Risk:** The inline HTML/CSS/JS approach in `dashboard.ts` is already ~59KB. Adding three new panels could push it past maintainability limits.  
**Mitigation:** Extract panel renderers into separate functions. Consider splitting the HTML template into template literals imported from separate files. If the file exceeds ~100KB, migrate to a lightweight build step (esbuild, single HTML output). Not yet — premature optimization.

### 5. Proactive Push Noise
**Risk:** Too many Telegram notifications become annoying. User stops reading them.  
**Mitigation:** Dedup via `push_events` table. Configurable quiet hours (respect existing `activeHoursStart/End`). Daily push budget (max 10 proactive messages per day). User can mute specific push rule types via `/mute prep-nudges`.

### 6. Email Draft Quality
**Risk:** AI-generated email drafts may not match the user's voice, tone, or the specific context of a conversation.  
**Mitigation:** Email drafts are always gated. The user reviews every draft in Outlook before sending. Max should err on the side of shorter, more neutral drafts. The learning loop (M6) will track approval/rejection rates to improve over time.

### 7. Scope Creep in Work Context
**Risk:** The work context store could become a maintenance burden if Max creates too many low-value entries.  
**Mitigation:** Context entries require a minimum signal threshold (e.g., ≥3 interactions with a contact before creating an entry). Stale entries are auto-archived after 30 days of no activity. The `context-refresh` workflow prunes as well as builds.

### 8. No Native Graph MCP Server
**Tradeoff:** We chose a native TypeScript module over an MCP server for Graph integration. This means Graph data isn't available to other Copilot CLI users or MCP clients outside Max.  
**Justification:** Max is a single-user daemon. The performance and simplicity benefits of native integration outweigh the reusability of MCP. If a community Graph MCP server emerges later, we can consume it alongside or instead of the native module — the entity catalog abstraction makes the data source pluggable.

---

## Milestone Mapping

This architecture supports all six milestones from `trinity-os-layer-roadmap.md`:

| Milestone | Components from this design |
|-----------|---------------------------|
| M1: Foundation | `src/graph/*` (auth, client, calendar, mail, cache) |
| M2: Daily Rhythm | Work context store, enhanced briefing prompts, context-refresh workflow |
| M3: Proactive Push | Push engine, email draft proposals, meeting prep workflow, Telegram push |
| M4: Shared Brain | `src/obsidian/*` (writer, templates, routing, health), post-meeting-capture workflow |
| M5: Dashboard | Dashboard 3-column layout, new API endpoints, SSE event extensions |
| M6: Full OS Layer | Cross-signal intelligence (built on work context + entity graph), learning loop |

Each milestone adds components additively. No milestone requires rearchitecting what came before.

---

*Written by Neo. This is an opinionated architecture — challenge it on specifics, not on the approach. If implementation reveals a better pattern, we update this document, not the code to match the document.*
