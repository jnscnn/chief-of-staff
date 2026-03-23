export interface MeetingNoteTemplateVars {
  date: string;
  areaWikilink: string;
  areaTags: string[];
  title: string;
  participantWikilinks: string[];
  bodyPreview: string;
  actionItems: string[];
}

export interface WeeklyReviewTemplateVars {
  week: string;
  taskControlRows: Array<{ item: string; decision: string; location: string }>;
  projectScanRows: Array<{ project: string; signal: string; nextMove: string; archiveFlag: string }>;
  peopleScanRows: Array<{ person: string; whyNow: string; nextTouch: string; done: string }>;
  vaultHealthFindings?: string[];
}

function tagSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function pad(rows: Array<Record<string, string>>, cols: string[]): string[] {
  if (rows.length === 0) return [];
  const header = `| ${cols.join(" | ")} |`;
  const sep = `| ${cols.map((c) => "-".repeat(Math.max(c.length, 3))).join(" | ")} |`;
  const body = rows.map((r) => `| ${cols.map((c) => r[c] ?? "").join(" | ")} |`);
  return [header, sep, ...body];
}

export function renderMeetingNote(vars: MeetingNoteTemplateVars): string {
  const tagList = vars.areaTags.map((t) => `  - ${tagSlug(t)}`).join("\n");
  const participants = vars.participantWikilinks.length > 0
    ? vars.participantWikilinks.join(", ")
    : "_None recorded_";
  const tasks = vars.actionItems.length > 0
    ? vars.actionItems.map((a) => `  - [ ] ${a}`).join("\n")
    : "  -";
  const preview = vars.bodyPreview ? `  - ${vars.bodyPreview}` : "  -";

  return `---
type: meeting-note
date: "${vars.date}"
area: "${vars.areaWikilink}"
tags:
  - meeting
${tagList}
---
# ${vars.title} | ${vars.areaWikilink}

- Participants: ${participants}
- Topics:
  -
- Notes:
${preview}
- Tasks:
${tasks}
- Decisions:
  -
`;
}

export function renderWeeklyReview(vars: WeeklyReviewTemplateVars): string {
  const taskRows = pad(
    vars.taskControlRows.map((r) => ({ Item: r.item, Decision: r.decision || "(draft — confirm)", Location: r.location })),
    ["Item", "Decision", "Location"],
  );
  const projectRows = pad(
    vars.projectScanRows.map((r) => ({ Project: r.project, Signal: r.signal, "Next move": r.nextMove, "Archive?": r.archiveFlag || "no" })),
    ["Project", "Signal", "Next move", "Archive?"],
  );
  const peopleRows = pad(
    vars.peopleScanRows.map((r) => ({ Person: r.person, "Why now": r.whyNow, "Next touch": r.nextTouch, Done: r.done || "[ ]" })),
    ["Person", "Why now", "Next touch", "Done"],
  );
  const vaultHealthLines = (vars.vaultHealthFindings ?? []).map((finding) => `- ${finding}`);

  return `---
type: weekly-review
date: "${new Date().toISOString().slice(0, 10)}"
week: "${vars.week}"
tags:
  - weekly-review
---
# Weekly Review — ${vars.week}

## Task control

${taskRows.join("\n") || "_No tasks to review_"}

## Project scan

${projectRows.join("\n") || "_No project signals_"}

## People scan

${peopleRows.join("\n") || "_No stale contacts_"}

## Vault health

${vaultHealthLines.join("\n") || "_No vault health findings_"}

## Lifecycle review

_Review inbox, archive, and project status._

## Archive decisions

| Item | Keep / Archive / Downgrade | Notes |
|------|---------------------------|-------|
|      | (draft — confirm)          |       |

## Next week commitments

1.
2.
3.
`;
}
