# Project Keywords

Mapping of keywords found in daily note meeting sections to project/area [[links]].
Used by the follow-up agent to auto-link meeting sections to the correct project or area.

## How it works

When the agent scans a meeting section in a daily note, it checks the section text against these keywords.
If a match is found and the section header doesn't already contain the target link, the agent adds it.

## Keyword mappings

### Projects

| Keywords (case-insensitive) | Links to | Type |
|-----------------------------|----------|------|
| SDLC, Zielbild, SteerCo, PI Planning, target architecture | `[[SDLC]]` | project |
| EBC, executive briefing, CIO CC | `[[EBC - CIO CC Leadership]]` | project |
| Supervisory Board, board briefing, Vorstandsbriefing | `[[EBC - Supervisory Board]]` | project |
| Q1 Exec Steer Co, Exec SteerCo, executive steerco | `[[Q1 Exec Steer Co]]` | project |
| Copilot Testphase, Copilot Pilot, Copilot rollout, Agent 365, E7, AI Academy, Tooling decision, vendor lock-in | `[[Copilot Wall to Wall]]` | project |
| Threat Intelligence, Ausschreibung, TI, SIEM | `[[RFP - Threat Intelligence]]` | project |
| Contact Center, contact center demo | `[[Contact Center Transformation]]` | project |
| Pam Maynard, AI transformation office, Work Trend Index, continuous improvement team, ideation workshop | `[[Pam Maynard Engagement]]` | project |
| Dynamics migration, Dynamics rollout | `[[Dynamics Migration]]` | project |
| SOP, SOP list, template block, meeting notes format | `[[Standard Operating Procedures]]` | project |
| SkillNet, workflow improvement, AI improvements | `[[AI Improvements (Internal)]]` | project |

### Areas

| Keywords (case-insensitive) | Links to | Type |
|-----------------------------|----------|------|
| Commerzbank, Coba, DWP, Digital Workplace, AppRaMo, Copilot rollout, sovereignty | `[[Commerzbank]]` | area |
| Gerald Ertl, Philip Di Salvo, Tomas Klenke, Task Force, agentic bank, AI transformation, KI Strategie, use cases | `[[Commerzbank]]` | area |
| Commerz Real, CoRe, SAP Rise, Celonis, Nils Krugmann | `[[Commerz Real]]` | area |
| Accenture, Capco, Adesso, EY, partner sync, joint motion, partner strategy | `[[Partner Ecosystem]]` | area |
| feedback, 100-day plan, development plan, skilling, learning goals, growth plan | `[[Personal Development]]` | area |
| OpenClaw, ClawdBot, VPS, n8n | `[[OpenClaw]]` | area |

### People

| Name / Alias | Profile | Company |
|-------------|---------|---------|
| Bettina, Bettina Orlopp | `[[Bettina Orlopp]]` | Commerzbank (CEO) |
| Christiane, Christiane Vorspel, CV | `[[Christiane Vorspel]]` | Commerzbank (CIO/COO) |
| Gerd, Gerd Brauner | `[[Gerd Brauner]]` | Commerzbank |
| Gerald, Gerald Ertl, GE | `[[Gerald Ertl]]` | Commerzbank |
| Ralf, Ralf Klein, Ralf K | `[[Ralf Klein]]` | Commerzbank |
| Oliver Dörler, Oli Dörler, OD | `[[Oliver Dörler]]` | Commerzbank |
| Philip, Philip Di Salvo, PdS, PS | `[[Philip Di Salvo]]` | Commerzbank |
| Niko | `[[Niko]]` | Commerzbank |
| Nikolaus Schmidt, NS | `[[Nikolaus Schmidt]]` | Commerzbank (separate from Niko) |
| Seenu | `[[Seenu]]` | Commerzbank |
| Yildiz, Yildiz Atik, YA | `[[Yildiz Atik]]` | Commerzbank |
| Sandra | `[[Sandra]]` | Commerzbank |
| Sebastian, Sebastian Kauck, Kauck | `[[Sebastian Kauck]]` | Commerzbank |
| Markus Zahn | `[[Markus Zahn]]` | Commerzbank |
| Gerrit | `[[Gerrit]]` | Commerzbank |
| Stefan Kroll | `[[Stefan Kroll]]` | Commerzbank |
| Carsten, Carsten Böse | `[[Carsten Böse]]` | Commerzbank |
| Maik, Maik Heidisch | `[[Maik Heidisch]]` | Commerzbank |
| Falk | `[[Falk]]` | Commerzbank |
| Varona | `[[Varona]]` | Commerzbank |
| Laurenz | `[[Laurenz]]` | Commerzbank |
| Vanessa, Vanessa Roth | `[[Vanessa Roth]]` | Commerzbank |
| Nils, Nils Krugmann, NK | `[[Nils Krugmann]]` | Commerzbank (CoRe) |
| Agnes | `[[Agnes]]` | Microsoft |
| Edith | `[[Edith]]` | Microsoft |
| Frank Budenz | `[[Frank Budenz]]` | Microsoft |
| Pam Maynard | `[[Pam Maynard]]` | Microsoft |
| Holger, Holger Winkelmann | `[[Holger Winkelmann]]` | Adesso |

## Maintenance

When a new project is created in `20 Projects/{ProjectName}/`, add its keywords here.
When a new person is referenced in tasks, add them to the People table.
The agent's Vault Tidy workflow (§11) will flag people mentioned in notes who are missing from this list.
