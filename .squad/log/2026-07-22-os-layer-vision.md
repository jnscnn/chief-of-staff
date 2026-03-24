# Session Log — 2026-07-22 — OS Layer Vision

**Logged by:** Scribe  
**Session topic:** Max as a true operating layer

---

## Who worked

- User — vision and decisions
- Trinity — product strategy, roadmap
- Neo — architecture design

---

## What was done

User articulated a shift in vision: Max is not a chatbot but a **persistent operating layer** around the user's work life. Two major documents were produced:

- **OS Layer Roadmap** (`decisions/os-layer-roadmap.md`) — Trinity wrote a 6-milestone product roadmap covering Graph API foundation through full cross-signal intelligence. ~10–13 weeks estimated.
- **OS Layer Architecture** (`decisions/os-layer-architecture.md`) — Neo wrote the full architectural design: data layer, Graph module, proposal queue API, dashboard evolution, real-time update strategy.

---

## Decisions made

1. **Scope is work-only** — personal life explicitly excluded, permanently.
2. **Three-tier autonomy model confirmed** — autonomous / gated-proposal / always-human. Non-negotiable across all milestones.
3. **Graph API via native TypeScript module** — OAuth2 PKCE, Node 20 fetch, no MCP, no new framework deps.
4. **Obsidian auto-upkeep is first-class** — Max writes to the vault (meeting notes, person notes, weekly review drafts) following existing PARA rules.
5. **Mobile = Telegram** (already live) + email draft review in native Outlook.
6. **Dashboard evolves to co-work surface** — 3-column layout (today panel / live context / proposal queue).

---

## Key outcomes

- `decisions.md` updated with 6 new decision records.
- Inbox files processed: roadmap and architecture docs moved to `.squad/decisions/`.
- All agents can now read the OS layer direction and autonomy model from `decisions.md`.
