# Niobe — Project History

## Core Context

- **Project:** chief-of-staff-max — an AI chief of staff for a Microsoft employee
- **Stack:** TypeScript (strict), Node.js 20, ES modules, Express 5
- **User:** jcoenen
- **Dashboard:** `src/api/dashboard.ts` — 108KB HTML template renderer with 6 tabs (Pulse, Decisions, Comms, Ops, Stakeholders, System)
- **Design tokens:** Dark theme, amber accent (#f59e0b), Syne (display), Outfit (body), Azeret Mono (code)
- **Key skill:** `.squad/skills/frontend-skill/SKILL.md` — OpenAI frontend design guide (restraint, composition, utility copy)

## Learnings

- Joined the team 2026-03-23 to own dashboard redesign (M5)
- Current dashboard uses server-rendered HTML via Express — no React, no build step for frontend
- Dashboard has rich data pipelines feeding it: proposals, runs, stakeholder briefings, commitments, decisions, health scorecard, entity timeline
- The dashboard should feel like a co-work surface, not a monitoring page

### M6 Decision Intelligence complete (2026-03-24)
- ROADMAP COMPLETE recorded after the M6 decision merge and final history sync.
- The team’s work now ends with Max as a complete OS layer.
