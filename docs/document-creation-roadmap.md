# Document Creation Capabilities Roadmap

**Owner:** Neo  
**Date:** 2026-03-26  
**Status:** Research Complete — Implementation Planning Phase

---

## Overview

This roadmap addresses Jonas's request to expand Max's document creation capabilities beyond email draft staging. The goal is to enable Max to create and edit Office documents (PowerPoint, Word, Excel) and deliver email drafts directly to Outlook.

### Key Finding

The Copilot CLI environment **ALREADY HAS** PowerPoint and Excel MCP servers configured and available (`ppt-mcp-*` and `excel-mcp-*` tool prefixes). These use Windows COM automation to drive the live Office applications in real-time. The critical path is **not** building new MCP servers but bridging the gap between Copilot CLI's MCP tools and Max's orchestrator runtime.

---

## Current State

### Available MCP Tools (Already Configured)

**PowerPoint MCP** — 153 tools across 26 categories:
- Presentation lifecycle (create, open, save, close)
- Slide operations (add, delete, duplicate, move, layout)
- Shapes, text, tables, charts, animations, SmartArt
- Themes, media, hyperlinks, comments
- Export (PDF, images, video)
- Google Material Symbols icon library integration

Source: Yoshiki Kuwai (`ykuwai/ppt-mcp`) — Real-time COM automation, Python-based MCP server

**Excel MCP** — Full workbook manipulation:
- File operations (open, close, create)
- Range operations (get/set values, formulas, copy)
- Formatting, validation, merge cells
- Charts with series/axes configuration
- Tables (create, read, append, style, add to Data Model)
- Pivot tables with calculated fields
- Power Query M code and data loading
- DAX measures and Data Model relationships
- VBA macros

**Word MCP** — NOT currently available in this environment
- Multiple open-source Word MCP servers exist on GitHub:
  - `docx-mcp` (Rookie0x80) — python-docx-based, 4 stars
  - `docx-mcp-server` (OkamiFeng) — Python, supports rich text/tables/images
  - `word-mcp` (MokhtarLahjaily) — TypeScript, Markdown→DOCX conversion
  - `che-word-mcp` (PsychQuant) — Swift-native OOXML library
- None integrated into Max's environment yet

### Email/Outlook Options

Three approaches identified:

**Option A: Windows COM Automation (Local)**
- `windows-outlook-mcp` (cqyefeng119) — JavaScript-based MCP server using COM
- Pros: Local, fast, no OAuth, direct access to Drafts folder
- Cons: Requires Outlook to be running, desktop-only
- Status: Reference implementation exists; could be adapted

**Option B: Microsoft Graph API (Cloud)**
- API: `POST /me/messages` with `isDraft: true` to create drafts
- Pros: Works anywhere, scriptable, programmatic control
- Cons: Requires OAuth2 PKCE flow (already implemented in Max for Graph integration)
- Status: Graph SDK already integrated in Max; draft creation is one API call

**Option C: Outlook MCP Server (Abstraction Layer)**
- `oss-mcp-outlook` (omnitrex-oss) — TypeScript MCP server for M365 mail
- Pros: Unified abstraction over Outlook/Graph, follows MCP pattern
- Cons: Yet another MCP server to manage
- Status: Exists but not integrated

---

## Roadmap Items

### D1: Outlook Email Draft Delivery ⭐ HIGH PRIORITY

**Goal:** When Max stages an email proposal and it's approved via dashboard, create the draft directly in Outlook Drafts folder so Jonas can review and send from Outlook.

**Current State:**
- Max stages email drafts as proposals
- Proposals sit in the queue pending user review/approval
- User has to manually transcribe or copy-paste into Outlook

**Solution Path:**
- Option A (Recommended): Use existing Graph SDK integration + `POST /me/messages` with `isDraft: true`
  - Create draft function in `src/mail/draft-delivery.ts`
  - On proposal approval (webhook from dashboard), call Graph API to create draft
  - Set recipients, subject, body, and optionally attachments
  - No new tools needed — native TypeScript function
  
- Option B (Alternative): Wire in Outlook COM automation via `windows-outlook-mcp`
  - Lower latency, works offline
  - Requires Outlook to be running locally
  - More dependencies (Python MCP server)

**Effort:** 4–6 hours (Graph path) or 6–8 hours (COM path)  
**Dependencies:** None (Graph SDK already integrated)  
**Next Step:** Design the approval→draft workflow; determine whether drafts should auto-populate reply-to or wait for manual Outlook review

---

### D2: PowerPoint Document Creation ✅ READY

**Goal:** Max can create and edit PowerPoint presentations (meeting decks, status reports, pitch decks).

**Current State:** ✅ MCP server already available and configured
- `ppt-mcp-*` tools are live in this Copilot CLI environment
- 153 tools covering full presentation lifecycle
- Real-time COM automation means changes appear in PowerPoint instantly

**Missing Link:** Max's orchestrator cannot call MCP tools directly. The tools are available in the CLI session, but Max runs as a standalone daemon.

**Solution Paths:**

**Path A (Direct MCP Forwarding):**
- Extend Max's tool registry to expose `ppt-mcp-*` tools as native orchestrator tools
- Proxy calls from Max → MCP bridge → PowerPoint COM
- Pro: Direct tool invocation, no middleware
- Con: Requires MCP client integration in Max's runtime

**Path B (Wrapper Functions):**
- Create native TypeScript wrappers: `src/documents/powerpoint.ts`
  - `createPresentation(filename, title, template?)`
  - `addSlide(presPath, layout, content)`
  - `insertChart(presPath, slideIdx, dataRange, chartType)`
  - `exportPdf(presPath, outputPath)`
- Expose wrappers as Max tools
- Pro: Simple, self-contained, uses existing tool system
- Con: Loss of 153-tool granularity; wrapper maintenance burden

**Path C (Headless Copilot CLI as MCP Bridge):**
- Run a headless Copilot CLI instance as a sidecar daemon
- Max → REST bridge → Copilot CLI MCP client → PowerPoint
- Pro: Full 153-tool access, decouples Max from Office COM
- Con: Network/IPC overhead, complexity

**Recommended:** Path B (Wrapper Functions) for MVP
- Start with 8–10 core functions (create, add slide, insert chart, export)
- Later expand to Path A if granularity becomes a blocker

**Effort:** 6–8 hours (wrappers) or 12–16 hours (Path A/C)  
**Dependencies:** None  
**Next Step:** Confirm wrapper API design; identify first use case (meeting deck? status report?)

---

### D3: Excel Document Creation ✅ READY

**Goal:** Max can create and edit Excel workbooks (reports, data analysis, dashboards).

**Current State:** ✅ MCP server already available and configured
- `excel-mcp-*` tools are live
- Full workbook, table, pivot table, Power Query, and DAX support

**Missing Link:** Same as PowerPoint — MCP tools not exposed to Max's orchestrator

**Solution Path:** Same as D2 (wrapper functions recommended)

**Core Functions:**
- `createWorkbook(filename, sheets?)`
- `appendTableData(workbookPath, sheetName, data[][])`
- `createPivotTable(workbookPath, sourceRange, rowFields, valueFields)`
- `insertChart(workbookPath, sheetName, dataRange, chartType)`
- `createDaxMeasure(workbookPath, measureName, formula)`
- `exportPdf(workbookPath, outputPath)`

**Use Cases:**
- Weekly status reports with rolling dashboards
- Data analysis and anomaly detection (append results to Excel)
- Automated financial/budget summaries
- Workstream health scorecards

**Effort:** 6–8 hours (wrappers)  
**Dependencies:** None  
**Next Step:** Identify first Excel use case to drive wrapper API design

---

### D4: Word Document Creation 🔍 RESEARCH NEEDED

**Goal:** Max can create and edit Word documents (meeting minutes, proposals, reports).

**Current State:** ❌ No Word MCP server in Max's environment
- Multiple open-source Word MCP servers exist on GitHub
- No clear "winner" — implementation varies (python-docx, OOXML, Markdown)

**Existing Options:**

1. **docx-mcp** (Rookie0x80, Python)
   - Based on python-docx library
   - Simple read/write operations
   - 4 GitHub stars; active
   
2. **docx-mcp-server** (OkamiFeng, Python)
   - Rich text, tables, images
   - Full DOCX lifecycle
   - ~2 stars; maintained

3. **word-mcp** (MokhtarLahjaily, TypeScript)
   - Markdown or JSON → DOCX
   - Good for structured documents
   - ~0 stars; maintained

4. **che-word-mcp** (PsychQuant, Swift)
   - First Swift OOXML library
   - Native COM alternative to python-docx
   - ~3 stars; new

**Solution Paths:**

**Path A: Add Python Word MCP Server**
- Deploy one of the existing servers (recommend docx-mcp-server)
- Add to Max's MCP config
- Wrapper functions similar to D2/D3
- Effort: 3–4 hours (integration) + 2–4 hours (wrappers)

**Path B: Native Markdown→Word Conversion**
- Build lightweight converter: Markdown → DOCX XML
- Leverage existing `MarkdownIt` parser in Max
- No new MCP server needed
- Effort: 8–12 hours
- Limitation: Lower design fidelity than COM automation

**Path C: Delay Word Support**
- Document the requirement; revisit after D1/D2/D3 are live
- Rationale: D1 (Outlook) is higher priority; D2/D3 (PPT/Excel) have existing MCP servers

**Recommended:** Path C for now (Delay)
- Jonas didn't explicitly ask for Word, only for "Office documents" and PowerPoint specifically
- D1/D2/D3 have higher ROI
- Word support can land as a follow-up milestone

**Next Step:** Revisit if Jonas requests Word functionality explicitly

---

### D5: Integration Architecture — Bridging MCP to Max

**Problem Statement:**
The MCP tools (`ppt-mcp-*`, `excel-mcp-*`, future `word-mcp-*`) are available in the Copilot CLI session but not accessible to Max's orchestrator, which runs as a standalone daemon. Max needs a way to invoke these tools.

**Three Architecture Options:**

**Option A: MCP Tool Forwarding (Direct)**
- Extend Max's tool registry to forward MCP tools
- Copilot CLI's MCP client becomes a tool provider for Max
- Max tool definition: `ppt_activate_presentation(presentation_name: string)` → routes to MCP
- Pros: Full 153-tool access, no wrapper maintenance
- Cons: Complex auth flow, MCP client integration in Max daemon, transport overhead
- Feasibility: 16–20 hours (MCP client integration + routing)
- Risk: High (new architectural layer)

**Option B: Wrapper Functions (Recommended for MVP)**
- Create typed wrapper modules: `src/documents/{powerpoint,excel,word}.ts`
- Each module exports high-level functions (not 1:1 MCP mapping)
- Wrappers internally call the MCP server via REST or subprocess
- Expose wrappers as normal Max tools
- Pros: Simple, self-contained, fits existing tool system, backward compatible
- Cons: Loses MCP tool granularity; maintenance burden grows
- Feasibility: 6–8 hours per document type
- Risk: Low (iterative, uses known patterns)

**Option C: Headless Copilot CLI Sidecar**
- Launch a separate Copilot CLI daemon instance alongside Max
- Max → HTTP bridge → Copilot CLI MCP client → Office COM
- Pros: Full MCP tool access without wrapper maintenance
- Cons: Infrastructure complexity, network latency, deployment overhead
- Feasibility: 20–24 hours (daemon lifecycle management, bridge API, config)
- Risk: Medium (new deployment model)

**Recommended:** Option B for MVP; plan Option A as Phase 2
- Phase 1 (Now): 8–10 core wrappers across PPT/Excel (6–8 hours each)
- Phase 2 (Later): If wrapper maintenance becomes a blocker, implement Option A

**Architecture Diagram (Option B):**

```
Max Orchestrator
  │
  ├─ Tool Registry
  │    └─ ppt_create_presentation()     [wrapper in src/documents/powerpoint.ts]
  │    └─ excel_create_workbook()       [wrapper in src/documents/excel.ts]
  │    └─ mail_deliver_draft()          [wrapper in src/mail/draft-delivery.ts]
  │
  └─ Worker (on tool invocation)
       │
       ├─ Import wrapper module
       └─ Call Python subprocess or spawn MCP-CLI process
            │
            └─ ppt-mcp/excel-mcp MCP Server
                 │
                 └─ PowerPoint/Excel COM → Live Office Application

Mail Delivery Path (Graph API):
  └─ Graph SDK (native TypeScript, already integrated)
       └─ Microsoft Graph API POST /me/messages (isDraft=true)
            │
            └─ Outlook Drafts Folder
```

**Implementation Sequencing:**
1. **Phase 1a (D1): Outlook Email Draft Delivery** — 4–6 hours
   - Design approval→draft workflow
   - Implement Graph API draft creation
   - Test with existing email staging

2. **Phase 1b (D2): PowerPoint Wrappers** — 6–8 hours
   - Start with 8 core functions
   - Test with sample use case (e.g., weekly status deck)

3. **Phase 1c (D3): Excel Wrappers** — 6–8 hours
   - Similar scope to PPT
   - Test with first workbook use case

4. **Phase 2 (Optional): Full MCP Forwarding** — 16–20 hours
   - If wrapper maintenance becomes a blocker
   - Extends Max with direct MCP tool access

**Effort Summary:**
- Phase 1 (D1+D2+D3): 16–22 hours
- Phase 2 (Full MCP): +16–20 hours

---

## Decision Checkpoints

### Checkpoint 1: Outlook Draft Delivery — Graph vs. COM
**Question:** Should D1 use Graph API (cloud) or Outlook COM (local)?
- **Graph (Recommended):** Already integrated, no new infrastructure, cloud-first
- **COM (Alternative):** Local only, faster, offline-capable

**Recommendation:** Start with Graph API (simpler); offer COM as option if latency becomes concern

### Checkpoint 2: Word MCP Selection
**Question:** If Word support is requested, which MCP server?
- **docx-mcp-server (OkamiFeng):** Most complete, Python, maintained
- **word-mcp (MokhtarLahjaily):** Markdown native, TypeScript, experimental
- **Defer:** Wait for explicit request from Jonas

**Recommendation:** Defer until requested

### Checkpoint 3: Wrapper Maintenance vs. Full MCP
**Question:** After Phase 1, should we upgrade to full MCP tool forwarding?
- **Metrics:** If wrapper count > 15 or new use cases require >3 wrappers/quarter, upgrade
- **Trigger:** After 2–3 months of Phase 1, revisit based on usage patterns

---

## Dependencies & Blockers

| Item | Status | Impact |
|------|--------|--------|
| Graph SDK integration | ✅ Ready | D1 unblocked |
| PowerPoint MCP server | ✅ Ready | D2 unblocked |
| Excel MCP server | ✅ Ready | D3 unblocked |
| Word MCP server | ❌ Not integrated | D4 deferred |
| Python runtime (for MCP servers) | ❌ Unknown | May need for D4+ |
| Max daemon wrapper execution | ⚠️ Partial | Need subprocess/REST bridge design |

---

## Success Criteria

- D1: Email draft appears in Outlook Drafts folder within 2 seconds of approval
- D2: Max can create 5-slide PowerPoint with title, content, and chart within 10 seconds
- D3: Max can create Excel workbook with 50-row data table + pivot table within 15 seconds
- D4: (Deferred) Word documents created with formatted text, tables, and images on demand

---

## References

- ykuwai/ppt-mcp: https://github.com/ykuwai/ppt-mcp
- Outlook MCP (COM): https://github.com/cqyefeng119/windows-outlook-mcp
- Graph API Draft Creation: https://learn.microsoft.com/graph/api/user-post-messages
- Word MCP Options: docx-mcp, docx-mcp-server, word-mcp (all on GitHub)

---

## Next Steps (Immediate)

1. ✅ Research complete
2. ⏭️ **Checkpoint Review:** Present findings to Jonas; confirm priority of D1 vs. D2
3. ⏭️ **Design Session:** Whiteboard D1 approval→draft workflow and wrapper API
4. ⏭️ **Sprint Planning:** Sequence Phase 1a/1b/1c; assign effort

