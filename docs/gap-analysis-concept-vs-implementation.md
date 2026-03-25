# Gap Analysis: Concept Paper vs. Max Implementation

_Prepared by Neo (Lead/Architect) — 2026-07-31_
_For: Jonas Coenen — Friday boss meeting prep_

---

## Executive Summary

**Max is a real system, not theater.** It has a daemon, a scheduler, 79 tools, 15+ workflows, a three-tier trust model, memory, relationship health, overnight consolidation, Telegram, and a dashboard. The concept paper describes 25 sections of what an AI Chief of Staff should be. Max covers roughly 60% of the surface area at a functional level. But the concept paper's hardest demands — disciplined SOPs, structured escalation, eval-driven development, and memory hygiene that actually decays and revalidates — are mostly absent or ad-hoc. The biggest gap isn't capability. It's the soft operating system: the rules, rubrics, and judgment that turn a capable tool into a trusted operator.

**Bottom line for the Friday meeting:** Max is between Phase 1 (Structured Memory) and Phase 2 (Workflow Automation) of the concept paper's rollout plan. It has not entered Phase 3 (Bounded Autonomy) in a disciplined way, even though some autonomous behaviors exist. The autonomy that exists was added feature-by-feature, not through the trust-building progression the paper prescribes.

---

## Section-by-Section Analysis

### Section 1: Purpose

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Convert fragmented information into prioritized action | Morning brief pulls calendar, mail, tasks, relationships, risks, and workstreams into one briefing | Briefing exists and is rich | 🟢 |
| Reduce cognitive overhead | 15+ scheduled workflows run autonomously | Workflows run but reliability is uneven — failures still surface as operator-level noise | 🟡 |
| Improve follow-through | Post-meeting extraction, commitment tracking, task sync exist | Follow-through loop exists but is LLM-dependent — extraction quality varies per run | 🟡 |
| Maintain continuity across systems | Graph, Todoist, Obsidian, QMD, WorkIQ connected | Connected but not deeply integrated — cross-system linking (email→task→note) is still fragile | 🟡 |

### Section 2: Core Vision

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Human-agent operating layer | Daemon runs 24/7 with scheduler, Telegram, dashboard | Real. Not a chatbot. | 🟢 |
| Continuously monitors relevant work context | Graph delta sync every 20 min, inbox delta every 3h | Monitoring exists but coverage is not continuous — 3-hour inbox gaps can miss urgent items | 🟡 |
| Prepares briefings before important moments | Meeting prep scan runs every 2 hours | Exists but is coarse — no "T-minus 15 min" trigger for imminent meetings | 🟡 |
| Captures and structures outputs afterward | Post-meeting extraction, meeting note sync | Meeting note sync runs hourly. But it depends on transcript availability and LLM quality | 🟡 |
| Agent owns prep, synthesis, reminders, drafting, tracking | All of these exist in some form | Partial. Drafting is weak (no Writing SOP). Reminders are passive (briefing mentions, not push nudges) | 🟡 |

### Section 3: Outcomes

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Fewer dropped follow-ups | Commitment tracking with overdue alerts | Exists. Commitment extraction is LLM-driven and misses some implicit promises | 🟡 |
| Faster meeting preparation | Meeting prep scan + meeting packets | Exists but quality is inconsistent — sometimes generic, sometimes useful | 🟡 |
| Better meeting follow-through | Post-meeting extraction → tasks + notes | Exists. Action item extraction varies. Follow-up email drafting is proposal-gated | 🟡 |
| Better prioritization | Goals.yaml + priority alignment in briefings | Exists but is advisory only — no scoring model, no systematic priority stack-ranking | 🟡 |
| Cleaner task hygiene | Task sync, dedup, backfill, enrichment | Real and improving. Dedup still has edge cases | 🟡 |
| Better exec communication | No writing SOP, no audience adaptation, no version variants | **Not implemented** | 🔴 |
| Lower context-switching overhead | Single briefing, cross-system view in dashboard | Real value but dashboard adoption is unclear | 🟡 |
| Higher consistency in account planning | Work context store (accounts, contacts, workstreams) | Store exists but is manually populated — no auto-enrichment from CRM/Graph signals beyond basic contact tracking | 🟡 |

### Section 4: Non-Goals

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Don't pretend to be the user | Never sends email autonomously. Always-human tier enforced | Correctly implemented | 🟢 |
| Don't send high-stakes messages autonomously | Email sends are always proposal-gated | Correctly implemented | 🟢 |
| Don't invent commitments or facts | No explicit anti-hallucination guardrail beyond LLM behavior | No eval measuring hallucination rate. Relies on model quality | 🟡 |
| Don't become a second inbox of noise | Dedup engine, shown-item tracking | **Actively fighting this failure mode.** Dedup helps but briefings can still be verbose | 🟡 |
| Don't act as broad life OS | Work-only scope enforced in decisions.md and vault curation rules | Correctly scoped | 🟢 |

### Section 5: Design Principles

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Start narrow, then expand | Started with briefings, inbox, tasks — expanded to 15+ workflows | Broadly followed but expansion happened fast without Phase gates | 🟡 |
| Source-grounded by default | Entity linking, shown-item tracking, meeting IDs | Partial. Briefing items don't always cite source evidence | 🟡 |
| Memory must be structured | SQLite with memories, entities, relationships, proposals, reflections | Structured. But no decay/revalidation logic for stale facts | 🟡 |
| Actions require tiers of trust | Three-tier model (autonomous / gated / always-human) | **Simpler than concept paper's 5-tier model.** See Section 9 analysis | 🟡 |
| Observability is mandatory | Workflow run logs, permission events, proposal audit trail | Good. But no unified trace viewer — scattered across Telegram, dashboard, and SQLite | 🟡 |
| Evals drive development | **No eval framework exists** | **Critical gap.** Zero scenario-based evals, zero regression tests on output quality | 🔴 |
| Open tool interfaces | 79 native tools + MCP servers | Tool interfaces are proprietary to Copilot SDK, not MCP-portable for external consumption | 🟡 |

### Section 6: User and Context

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Primary user: senior knowledge worker with meeting-heavy role | Configured for Jonas at Microsoft — correct profile | Matches | 🟢 |
| Typical work objects: meetings, emails, tasks, accounts, stakeholders | All present in the data model | Covered | 🟢 |
| Pain points: too many loose ends, follow-ups not systemized | Addressed by task sync, commitment tracking | Addressed but not fully solved | 🟡 |

### Section 7: First-Version Scope (CRITICAL)

This is the heart of the concept paper. Six core jobs.

#### 7.1 Daily Briefing

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Today's meetings | ✅ Timeline section with attendees, Teams links | Implemented | 🟢 |
| Top priorities | ✅ Priority alignment section using goals.yaml | Implemented | 🟢 |
| Unresolved commitments | ✅ Open items with aging and overdue commitments | Implemented | 🟢 |
| Critical emails requiring attention | ✅ Email highlights section | Implemented | 🟢 |
| Deadlines and preparation gaps | ✅ Risk flags including "meetings with no prep" | Implemented | 🟢 |
| Recommended focus plan | 🟡 Day shape adaptation (heavy/light/normal) but no explicit "here's your focus plan" block | Partial — adaptive shape but not a concrete focus plan | 🟡 |

**Verdict: Daily briefing is Max's strongest feature. 5/6 items implemented well.**

#### 7.2 Meeting Prep

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Objective of the meeting | Attempted via meeting packet builder | LLM-inferred, not structured | 🟡 |
| Who is attending and why they matter | ✅ Attendee scoping with account/contact cross-reference | Good | 🟢 |
| Recent context | QMD vault search for prior notes | Exists but hit-or-miss depending on vault coverage | 🟡 |
| Open issues | Pulled from commitments and tasks | Partial | 🟡 |
| Recommended talking points | LLM-generated, not template-driven | Quality varies | 🟡 |
| Likely objections or questions | **Not systematically generated** | Missing | 🔴 |
| Desired next step | Sometimes included, not mandatory | Not enforced | 🟡 |
| Materials to review beforehand | **Not implemented** — no document/slide linkage | Missing | 🔴 |

**Verdict: Meeting prep exists but is LLM-improvised, not SOP-driven. The paper asks for 8 specific elements; Max reliably delivers ~3.**

#### 7.3 Meeting Follow-Through

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Extract decisions | ✅ Post-meeting decision extraction to stakeholder memory | Implemented | 🟢 |
| Extract action items | ✅ Post-meeting task extraction | Implemented | 🟢 |
| Assign owners and due dates | Attempted but depends on transcript quality | Partial — often generic | 🟡 |
| Identify missing information | **Not implemented** | Missing | 🔴 |
| Draft follow-up email | Follow-through loop can draft, but proposal-gated | Exists as capability but not automatic | 🟡 |
| Update project/account memory | Meeting notes sync to Obsidian vault | Exists for vault; work context store updates are manual | 🟡 |
| Flag contradictions against prior plans | **Not implemented** | Missing | 🔴 |

**Verdict: The extraction pipeline exists. The quality layer (contradiction detection, completeness checking, owner resolution) does not.**

#### 7.4 Inbox Triage

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Classify emails | ✅ Inbox triage with urgency/action classification | Implemented | 🟢 |
| Identify reply/delegation/archive | ✅ Flagged / Needs review / Follow-up buckets | Implemented | 🟢 |
| Draft suggested replies | Follow-through loop can draft but only as proposals | Exists but not inline with triage | 🟡 |
| Detect hidden commitments | Commitment extraction exists | Runs post-meeting, not systematically on email threads | 🟡 |
| Link emails to projects/stakeholders | Entity linking with accounts and contacts | Exists but coverage is incomplete | 🟡 |
| Escalate urgent/sensitive items | **No formal escalation SOP** — relies on LLM judgment | Missing as a structured process | 🔴 |

**Verdict: Inbox triage is functional and improving. The hard parts (hidden commitment detection in threads, escalation logic) are absent.**

#### 7.5 Work Memory Maintenance

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Maintain projects/accounts | ✅ Work context store with accounts, workstreams | Implemented | 🟢 |
| Maintain stakeholders | ✅ Contacts table + relationship health | Implemented | 🟢 |
| Maintain commitments | ✅ Commitment tracking with overdue alerts | Implemented | 🟢 |
| Maintain decisions | ✅ Decision recording from meetings and proposals | Implemented | 🟢 |
| Maintain next steps | Todoist tasks | Indirect — no explicit "next steps" entity | 🟡 |
| Maintain recurring risks | Cross-signal risk detection | Exists via overnight cycle | 🟢 |
| Facts that remain current | **No staleness/decay/revalidation** | Facts don't expire or get challenged | 🔴 |

**Verdict: The data store is rich. The maintenance discipline (decay, revalidation, contradiction resolution) is missing.**

#### 7.6 Weekly Review

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| What moved forward | ✅ Weekly review draft workflow (Friday 16:30) | Implemented | 🟢 |
| What stalled | Attempted via task sync aging detection | Partial | 🟡 |
| What slipped | Overdue commitment tracking | Partial | 🟡 |
| What requires escalation | **No escalation SOP** | Missing | 🔴 |
| What changed externally | **No external news/signal monitoring** | Missing | 🔴 |
| What next week should emphasize | LLM-generated recommendations | Not grounded in a scoring model | 🟡 |

**Verdict: Weekly review exists as a workflow but lacks the sharp "what needs escalation" and "what changed externally" elements that make it operationally useful.**

---

### Section 8: Agent Role Definition

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| Not passive — proactive operator | ✅ Scheduled workflows, meeting prep nudges, proactive notifications | Real | 🟢 |
| Should actively challenge weak prioritization | **Does not challenge.** Briefings are informational, not confrontational | Missing — Max reports, doesn't push back | 🔴 |
| Should challenge inconsistent commitments | **Does not challenge** | Missing | 🔴 |
| Should operate like a sharp staff operator | Tone is helpful assistant, not sharp operator | System message says "be conversational and human" — not "be sharp and direct" | 🟡 |

---

### Section 9: Decision Rights (CRITICAL)

The concept paper defines 5 tiers (0–4). Max implements 3 tiers.

| Concept Paper Tier | Max Equivalent | Status | Gap |
|---|---|---|---|
| **Tier 0: Observe** (read, classify, extract, summarize) | Autonomous | ✅ Covered by the autonomous tier | 🟢 |
| **Tier 1: Draft** (prepare outputs for review) | Gated (proposal queue) | ✅ Proposals for email drafts, note proposals | 🟢 |
| **Tier 2: Queue Low-Risk Actions** (one-click approval) | Gated (proposal queue) | Proposals exist but no distinction between "queue for review" and "draft for review" — everything goes through the same proposal queue | 🟡 |
| **Tier 3: Autonomous Low-Risk Execution** (filing, memory, routine briefings) | Autonomous | ✅ Todoist managed tasks, Obsidian writes, memory updates | 🟢 |
| **Tier 4: Never Autonomous** (email send, calendar changes, CRM, sharing, deletion) | Always human + Gated | ✅ Email sends never autonomous. Calendar changes proposal-gated | 🟢 |

**Jonas's complaint: "things that should be autonomous aren't, and things that shouldn't be autonomous are."**

This is real. The three-tier model collapses Tiers 1-2 into one proposal queue, which means:
- Low-risk task creation that should be one-click is the same friction as a sensitive email draft
- Obsidian writes to approved collections are autonomous, but equivalent-risk Todoist task enrichment on dedup-only tasks requires a proposal
- The proposal queue has no priority or urgency signal — stale proposals sit alongside fresh ones

The concept paper's Tier 2 (queue low-risk for one-click) vs Tier 1 (draft for careful review) distinction is **not implemented**. Everything is the same queue.

**Severity: 🔴**

---

### Section 10: Functional Architecture

| Concept Paper Says | Max Currently Does | Gap | Severity |
|---|---|---|---|
| One orchestrator + specialized workers | ✅ Orchestrator + worker sessions via Copilot SDK | Implemented | 🟢 |
| Briefing Worker | LLM-driven, not a specialized worker | Part of orchestrator prompt, not a worker module | 🟡 |
| Meeting Worker | Meeting packet builder + post-meeting extraction | Exists as functions, not isolated workers | 🟡 |
| Email Worker | Inbox triage skill + followup-email-review specialist | Closest to the paper's model | 🟢 |
| Research Worker | workspace-research specialist | Exists | 🟢 |
| Writing Worker | **Does not exist** | No dedicated writing quality layer | 🔴 |
| Memory Worker | Memory functions exist but inline | Not a separate worker | 🟡 |
| Risk & Escalation Worker | Cross-signal risk detection exists | Inline in overnight cycle, not a worker | 🟡 |

---

### Section 11: Memory Model (CRITICAL)

| Concept Paper Layer | Max Implementation | Status | Gap |
|---|---|---|---|
| **A. Session Memory** (current task context) | Copilot SDK session with infinite compaction | ✅ Exists but is opaque — no structured session state beyond chat history | 🟡 |
| **B. Episodic Memory** (event-based records) | Meeting notes in Obsidian, workflow run logs, decision records | ✅ Partial. Meetings and decisions are stored. Day-to-day episodes (calls, ad-hoc conversations) are not systematically captured | 🟡 |
| **C. Semantic/Durable Memory** (stable facts) | Memories table + core context + work context store (accounts, contacts, workstreams) | ✅ Rich. But no decay, no revalidation, no contradiction detection | 🟡 |
| **D. Task Memory** (explicit commitments) | Todoist + commitments table in SQLite | ✅ Exists. But confidence field and source reference are inconsistent | 🟡 |

**Memory Rules from the concept paper:**

| Rule | Implemented? | Status |
|---|---|---|
| Every entry needs a source | Sources are tracked for memories (auto/user) but not all entities | 🟡 |
| Memory needs timestamps | ✅ Created_at, updated_at on all tables | 🟢 |
| Facts and interpretations must be separate | **Not enforced** — memories mix facts and inferences | 🔴 |
| Stale memory must decay or be revalidated | **Not implemented** — recall frequency promotes but nothing decays | 🔴 |
| Contradictory memory triggers review | **Not implemented** — new facts silently overwrite or coexist | 🔴 |
| Commitments live in task system, not just notes | ✅ Commitments table + Todoist | 🟢 |

**Severity: 🔴 for the missing hygiene rules (decay, contradiction, fact/inference separation)**

---

### Section 12: Canonical Data Objects

| Object | Exists in Max? | Completeness vs. Paper Schema |
|---|---|---|
| Project/Account | ✅ `accounts` + `workstreams` tables | Missing: objectives, top risks, linked documents as structured fields | 🟡 |
| Stakeholder | ✅ `contacts` table + relationship health | Missing: influence level, communication preferences, concerns | 🟡 |
| Meeting | ✅ Graph calendar cache + meeting notes | No standalone meeting entity in SQLite — relies on Graph cache + Obsidian notes | 🟡 |
| Task | ✅ Todoist (external) + entity_catalog | Missing: confidence, source evidence as first-class fields | 🟡 |
| Decision | ✅ `stakeholder_memory` decisions | Missing: options considered, rationale, reversal criteria | 🟡 |

**Verdict: All five canonical objects exist in some form. None match the full schema the paper specifies. Most are 50-70% complete.**

---

### Section 13: SOPs (CRITICAL)

This is the section the concept paper says "most teams under-specify." Max under-specifies it too.

| SOP | Exists in Max? | Where? | Quality |
|---|---|---|---|
| **13.1 Communication SOP** (classify into FYI/Reply/Decision/Escalation, answer 5 questions per message) | **Partially.** Inbox triage classifies into Flagged/Review/Follow-up. Does not answer the 5 questions per message. | Embedded in inbox-delta prompt as LLM instructions, not a formal SOP | 🟡 |
| **13.2 Meeting SOP** (7-step prep→capture→follow-up sequence) | **Partially.** Steps 1-3 exist in meeting prep. Steps 4-7 exist in post-meeting extraction. But they're not a single enforced sequence. | Spread across `meeting-prep-scan`, `meeting-note-sync`, `follow-through-loop` as separate workflows | 🟡 |
| **13.3 Task SOP** (every task needs verb, owner, due date, linked context, priority, confidence) | **Not enforced.** Tasks are created with content and sometimes a due date. Confidence and linked context are inconsistent. | `prepare_todoist_create_execution` does some enrichment but doesn't enforce all fields | 🔴 |
| **13.4 Escalation SOP** (6 trigger conditions for escalation) | **Does not exist.** No formal escalation logic. Risk flags are informational, not escalation triggers. | Nothing in the system message or scheduler defines when to escalate vs. when to inform | 🔴 |
| **13.5 Writing SOP** (clarity, brevity, specificity + multiple draft versions for sensitive items) | **Does not exist.** No writing quality layer. No audience adaptation. No "recommended/shorter/harder-edged" variants. | Nothing | 🔴 |
| **13.6 Prioritization SOP** (impact × urgency × sensitivity × reversibility) | **Does not exist** as a formula. Goals.yaml provides strategic priorities but there's no scoring model. | Briefing does "priority alignment" but it's LLM-vibes, not a consistent formula | 🔴 |
| **13.7 Weekly Review SOP** (7 specific elements) | **Partially.** Weekly review draft workflow exists. But it's LLM-improvised, not template-enforced. | `weekly-review-draft` prompt exists but doesn't mandate all 7 elements | 🟡 |

**Verdict: 0 of 7 SOPs are fully implemented. 3 are partially present as LLM prompt instructions. 4 are completely absent.**

**Severity: 🔴🔴 — This is the single biggest gap in the system.**

---

### Section 14: Behavioral Contract

| Rule | Implemented? | How? |
|---|---|---|
| Speak with precision | System message says "be conversational and human" — this is the opposite of precision-first | 🟡 |
| Surface uncertainty explicitly | Not enforced. LLM sometimes hedges, sometimes asserts | 🟡 |
| Distinguish facts, inferences, recommendations | **Not enforced** | 🔴 |
| Challenge sloppy thinking | **Not implemented** — Max is helpful, not challenging | 🔴 |
| Do not overstate confidence | Not enforced | 🟡 |
| Never hide missing context | Partially — briefings note "no prep found" | 🟡 |
| Prefer fewer, better recommendations | Not enforced — briefings can be verbose | 🟡 |
| Default to actionable output | Mostly yes — briefings end with recommendations | 🟢 |

---

### Section 15: Interfaces and Tools

| Interface | Connected? | Quality |
|---|---|---|
| Calendar | ✅ Microsoft Graph with delta sync | Good | 🟢 |
| Email | ✅ Microsoft Graph + WorkIQ + followup-agent fallback | Functional but WorkIQ unreliable | 🟡 |
| Notes/documents | ✅ Obsidian via QMD (read) + vault writer (write) | Good | 🟢 |
| Task system | ✅ Todoist via MCP | Good | 🟢 |
| CRM or equivalent | 🟡 Work context store (accounts, contacts, workstreams) | Exists but is not a real CRM — no pipeline, no forecast | 🟡 |
| File storage | 🟡 OneDrive/SharePoint via MCP | Available but not deeply integrated | 🟡 |
| Web/news search | ❌ **Not connected** | Missing | 🔴 |
| Meeting transcripts | ❌ **Not connected** — relies on Obsidian notes from manual capture | Missing | 🔴 |
| Messaging/chat | ✅ Telegram as control surface | Good | 🟢 |

---

### Section 16: Trigger Model

| Trigger Type | Implemented? |
|---|---|
| **Pull: user asks** | ✅ Telegram commands, TUI, dashboard | 🟢 |
| **Push: morning start** | ✅ morning-brief at 07:30 | 🟢 |
| **Push: new high-priority email** | ❌ Inbox delta is every 3 hours, not real-time push on high-priority email | 🟡 |
| **Push: meeting starting soon** | ✅ meeting-prep-scan every 2 hours + Telegram nudges | Coarse timing | 🟡 |
| **Push: meeting ended** | ✅ meeting-note-sync every 60 min | Delay exists | 🟡 |
| **Push: deadline approaching** | 🟡 Overdue commitment alerts in briefing | Not a standalone push trigger | 🟡 |
| **Push: stale task** | 🟡 Detected in task-sync | Not a standalone push | 🟡 |
| **Push: external news** | ❌ **Not implemented** | Missing | 🔴 |

---

### Section 17: Security, Governance, and Trust

| Requirement | Status |
|---|---|
| Role-based access control | Single user — not applicable. Telegram locked to authorized user ID | 🟢 |
| Least-privilege tool permissions | Permission policy with allow/deny/heuristic per kind | 🟢 |
| Environment separation | No staging/test environment. Single production instance | 🟡 |
| Full logging of actions and tool calls | Workflow run logs, permission events, proposal audit trail | 🟢 |
| Memory write audit trail | `push_events` table, Obsidian fingerprint tracking | 🟢 |
| Approval checkpoints | ✅ Proposal queue for sensitive actions | 🟢 |
| Configurable retention/deletion | **Not implemented** — no data retention policy, no memory purge | 🔴 |
| Kill switch / disablement | `/restart` command, workflow enable/disable | 🟢 |

---

### Section 18: Evaluation Framework

| Requirement | Status | Severity |
|---|---|---|
| Factual accuracy eval | ❌ Does not exist | 🔴 |
| Completeness eval | ❌ Does not exist | 🔴 |
| Action extraction quality eval | ❌ Does not exist | 🔴 |
| Prioritization quality eval | ❌ Does not exist | 🔴 |
| Draft usefulness eval | ❌ Does not exist | 🔴 |
| Meeting prep quality eval | ❌ Does not exist | 🔴 |
| Hallucination rate eval | ❌ Does not exist | 🔴 |
| Tool-call correctness eval | ❌ Does not exist | 🔴 |
| Memory update correctness eval | ❌ Does not exist | 🔴 |
| Core eval set (benchmark scenarios) | ❌ Does not exist | 🔴 |
| Regression tests after prompt changes | ❌ Does not exist | 🔴 |

**Max has 58 unit test files covering infrastructure (serialization, dedup, formatting, health scoring, etc). It has ZERO quality evals on the actual outputs Max produces.** The tests verify that the plumbing works, not that the water is clean.

**Severity: 🔴🔴 — The concept paper says "eval-first." Max has zero evals on output quality.**

---

### Section 19: Rollout Plan

| Phase | Concept Paper | Max Status |
|---|---|---|
| Phase 0: Instrumented Copilot (daily brief, meeting prep, recap, inbox) | ✅ All four exist | Completed | 🟢 |
| Phase 1: Structured Memory (durable objects, stakeholder memory, task extraction, weekly review) | ✅ All exist | Mostly complete | 🟢 |
| Phase 2: Workflow Automation (auto-linked notes, draft generation, task creation queue, CRM proposals) | 🟡 Partially. Auto-linked notes exist. Draft generation exists as proposals. Task creation proposals exist. CRM update proposals don't exist (no real CRM). | In progress | 🟡 |
| Phase 3: Bounded Autonomy (autonomous filing, routine briefing, stale-item nudging, memory hygiene) | 🟡 Some autonomous actions exist (Todoist managed tasks, Obsidian writes, memory) but without the trust-building evaluation loop the paper describes | Jumped ahead without discipline | 🟡 |

---

### Section 20: Acceptance Criteria for V1

| Criterion | Met? |
|---|---|
| Daily brief is actually useful, not generic | 🟡 Useful but can be verbose. Day-shape adaptation helps. Still sometimes generic. |
| Meeting prep saves real time | 🟡 Sometimes. Quality is inconsistent. |
| Post-meeting extraction catches most real actions | 🟡 Catches obvious ones. Misses implicit commitments. |
| System can explain why it recommended something | 🟡 LLM can explain when asked, but recommendations don't come with inline rationale by default. |
| Memory remains coherent over weeks | 🟡 No known memory corruption. But no decay/revalidation means stale facts persist. |
| False urgency is low | 🟡 Dedup helps. But "noisy" is still a reported complaint. |
| Politically sensitive items escalated | 🔴 No escalation SOP. |
| User trusts system enough to use daily | 🟡 Jonas uses it daily but with frustration. Trust is conditional. |

---

### Section 21-22: Implementation Components & Deliverables

| Component | Exists? |
|---|---|
| Orchestrator | ✅ |
| Worker library | ✅ Specialist registry |
| Tool adapters | ✅ 79 tools + MCP |
| Memory store | ✅ SQLite |
| Event triggers | ✅ Scheduler + Graph change detection |
| Approval layer | ✅ Proposal queue |
| Observability layer | 🟡 Workflow run logs, permission events. No unified trace view. |
| **Eval harness** | ❌ **Does not exist** |
| User-facing surfaces | ✅ Telegram, Dashboard, TUI |
| Admin/configuration layer | ✅ .env, goals.yaml, permission policy |

| Deliverable | Exists? |
|---|---|
| A. Architecture Spec | ✅ ARCHITECTURE_ANALYSIS.md + milestone decision docs |
| B. Memory Schema | 🟡 SQLite schema exists but not documented as a spec |
| C. Workflow Specs | 🟡 Scheduler prompts exist but not as formal specs with trigger/input/output/failure handling |
| D. Prompt Pack | ✅ System message + workflow prompts + skill SKILL.md files |
| E. **Eval Suite** | ❌ **Does not exist** |
| F. Governance Spec | 🟡 Trust model documented in README. No formal governance spec. |
| G. V1 User Interface | 🟡 Dashboard has Today/Context/People views. No standalone meeting page, inbox triage page, or memory inspector page. |

---

### Section 23: Example Daily Operating Loop

| Time Block | Concept Paper | Max Status |
|---|---|---|
| **Morning:** build brief, identify top 3, prep first meeting, flag risky emails | ✅ morning-brief does this | 🟢 |
| **During day:** update context, nudge on commitments, prepare next meeting | 🟡 Graph delta sync updates context. Meeting prep scan runs every 2h. No active nudging on commitments during the day | 🟡 |
| **After meetings:** summarize, extract tasks, draft follow-up, update memory | 🟡 Meeting note sync + post-meeting extraction exist. Follow-up drafting is proposal-gated with delay | 🟡 |
| **End of day:** list unfinished, propose tomorrow's priorities, mark unresolved risks | ✅ daily-summary at 17:00 + overnight tomorrow_prep | 🟢 |

---

### Section 24: Failure Modes (CRITICAL)

**Which failure modes is Max CURRENTLY exhibiting?**

| Failure Mode | Currently Happening? | Evidence |
|---|---|---|
| **Becomes noisy** | ✅ YES | Jonas has complained about repetition and clutter. Dedup engine helps but briefings can still be verbose. Telegram output sometimes dumps too much text. | 🔴 |
| **Writes too much and says too little** | ✅ YES | Briefings can run long without proportionate signal density. No enforced brevity rubric. | 🔴 |
| **Loses source grounding** | 🟡 SOMETIMES | Briefing items don't always cite the specific email, meeting, or task they reference. LLM sometimes generates generic recommendations. | 🟡 |
| **Conflates inference with fact** | 🟡 LIKELY | No enforcement mechanism. Memory stores facts and inferences in the same table with no type distinction. | 🟡 |
| **Creates duplicate tasks** | 🟡 REDUCED BUT NOT ELIMINATED | Dedup engine and `prepare_todoist_create_execution` check for duplicates. But edge cases persist. Task sync still sometimes creates near-duplicates. | 🟡 |
| **Stores messy memory** | 🟡 YES | No memory decay. No contradiction detection. Stale facts persist. Memory grows but never shrinks. | 🟡 |
| **Drafts politically tone-deaf messages** | ❌ UNLIKELY | Email sends are always gated. But no Writing SOP means draft quality is uncontrolled. | 🟡 |
| **Misses hidden commitments** | ✅ YES | Commitment extraction is LLM-dependent and runs only post-meeting and in follow-through. Email threads with buried commitments are not systematically scanned. | 🔴 |
| **Becomes slow/expensive due to uncontrolled orchestration** | 🟡 MANAGED | System message enforces "one tool call, one brief response" for delegation. But complex briefings with 10+ tool calls still exist. | 🟡 |
| **Escalates too little or too often** | ✅ TOO LITTLE | No escalation SOP. Risk flags are informational only. Nothing forces escalation. | 🔴 |

---

### Section 25: Final Instruction

| Instruction | Followed? |
|---|---|
| Build as disciplined work operating layer, not general-purpose agent | ✅ Work-only scope, Microsoft-focused | 🟢 |
| Start with narrow workflows, explicit schemas | ✅ Started narrow | 🟢 |
| Strong memory hygiene | ❌ No decay, no revalidation, no fact/inference separation | 🔴 |
| Clear approval boundaries | ✅ Three-tier trust model | 🟢 |
| Optimize for trust, consistency, leverage | 🟡 Trust model exists. Consistency is lacking (no SOPs, no evals). | 🟡 |
| Add autonomy only where repetitive, low-risk, measurable | 🟡 Autonomy exists for Todoist/Obsidian. But "measurable" requires evals that don't exist. | 🟡 |

---

## Top 10 Gaps Ranked by Severity

| Rank | Gap | Impact |
|---|---|---|
| 1 | **Zero output quality evals** (Section 18) | Cannot measure if Max is getting better or worse. Flying blind. |
| 2 | **Zero SOPs** (Section 13) — no Communication, Task, Escalation, Writing, or Prioritization SOPs | Max improvises everything the concept paper says should be systematic. |
| 3 | **No escalation logic** (Sections 9, 13.4) | Max informs but never escalates. Politically sensitive items get the same treatment as routine items. |
| 4 | **No memory decay/revalidation** (Section 11) | Memory grows forever. Stale facts persist. No contradiction detection. |
| 5 | **No Writing SOP or quality layer** (Sections 10, 13.5) | Drafts are LLM-improvised with no audience adaptation, no variant versions, no quality rubric. |
| 6 | **Decision rights collapse Tiers 1-2** (Section 9) | Low-risk one-click actions and high-stakes drafts use the same queue. Creates friction where it shouldn't exist and false safety where it should be tighter. |
| 7 | **Meeting prep is incomplete** (Section 7.2) | Delivers ~3 of 8 required elements. Missing: likely objections, materials to review, desired next step. |
| 8 | **Noisy + verbose** (Section 24) | Active failure mode. Briefings can be walls of text. Telegram output still cluttered. |
| 9 | **No meeting transcript integration** (Section 15) | The richest source of meeting content is inaccessible to Max. |
| 10 | **No external news/signal monitoring** (Sections 7.6, 16) | Max is blind to external context changes that affect accounts and projects. |

---

## What's Real and What's Theater

### Real (Jonas can demo with confidence):
- The daemon runs 24/7 with 15+ scheduled workflows
- Morning briefing is rich and adapts to day shape
- Three-tier trust model with proposal queue
- Relationship health scoring and staleness detection
- Overnight consolidation with connection discovery
- Cross-signal risk detection and work pulse
- Telegram as interactive control surface with 18 commands
- Dashboard with Today/Context/People views and live SSE
- 58 unit test files covering infrastructure quality

### Theater (looks impressive but lacks substance):
- "SOPs" are really just long LLM prompts — they're not enforced, measured, or consistent
- "Escalation" is just risk flags in a briefing — nothing forces or tracks escalation
- "Memory system" stores but doesn't maintain — no decay, no revalidation, no hygiene
- "Meeting prep" is LLM-improvised — doesn't reliably hit the 8 elements a real prep should
- "Quality" is assumed, not measured — zero evals on any output Max produces
- "Autonomy tiers" are implemented but the granularity is wrong — the proposal queue is one-size-fits-all

---

_This analysis is intentionally blunt. The foundation is strong. The gap is in operating discipline, not capability. The concept paper's hardest demand — "the winning version will have crisp SOPs, strong escalation logic, and ruthless control of noise" — is exactly what Max is missing._
