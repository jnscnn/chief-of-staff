const DASHBOARD_QUICK_PROMPTS = [
  {
    label: "Morning brief",
    prompt: "Draft my morning briefing from mail, meetings, tasks, and notes.",
  },
  {
    label: "Inbox triage",
    prompt: "Triage today's inbox into follow-ups and Todoist tasks.",
  },
  {
    label: "Task sync",
    prompt: "Run task sync and tell me what needs attention.",
  },
  {
    label: "Follow-through",
    prompt: "Run the follow-through loop across email, tasks, notes, and assets.",
  },
  {
    label: "Meeting prep",
    prompt: "Prep me for my next customer meeting.",
  },
] as const;

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderQuickActionButtons(): string {
  return DASHBOARD_QUICK_PROMPTS.map((action) => (
    `<button class="quick-action" type="button" data-prompt="${escapeAttribute(action.prompt)}">${action.label}</button>`
  )).join("");
}

export function renderDashboardPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Max Dashboard</title>
    <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='6' fill='%2308111f'/><text x='50%25' y='22' text-anchor='middle' font-size='18' font-weight='bold' fill='%2360a5fa' font-family='monospace'>M</text></svg>" />
    <style>
      :root {
        color-scheme: dark;
        --bg: #08111f;
        --bg-subtle: #0d1728;
        --surface: #111c31;
        --surface-raised: #17243a;
        --surface-overlay: rgba(20, 25, 38, 0.95);
        --border: rgba(148, 163, 184, 0.10);
        --border-subtle: rgba(148, 163, 184, 0.06);
        --border-focus: rgba(96, 165, 250, 0.40);
        --text: #e8ecf4;
        --text-secondary: #8b97b0;
        --text-tertiary: #5b6580;
        --accent: #60a5fa;
        --accent-muted: rgba(96, 165, 250, 0.18);
        --accent-strong: #2563eb;
        --accent-glow: rgba(96, 165, 250, 0.10);
        --good: #34d399;
        --good-muted: rgba(52, 211, 153, 0.15);
        --warn: #fbbf24;
        --warn-muted: rgba(251, 191, 36, 0.15);
        --bad: #fb7185;
        --bad-muted: rgba(251, 113, 133, 0.14);
        --info: #a78bfa;
        --info-muted: rgba(167, 139, 250, 0.12);
        --radius-sm: 8px;
        --radius: 12px;
        --radius-lg: 16px;
        --shadow: 0 4px 24px rgba(0, 0, 0, 0.40);
        --shadow-lg: 0 12px 48px rgba(0, 0, 0, 0.50);
        --font-display: 'Syne', 'Segoe UI Variable Display', 'Segoe UI', Inter, system-ui, sans-serif;
        --font-body: 'Outfit', Inter, 'Segoe UI', system-ui, sans-serif;
        --font-mono: 'Azeret Mono', 'Cascadia Code', 'SFMono-Regular', Consolas, monospace;
        --rail-height: 56px;
        --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
        --duration-fast: 120ms;
        --duration: 200ms;
        --duration-slow: 350ms;
      }

      * { box-sizing: border-box; }

      body {
        margin: 0;
        min-height: 100vh;
        font-family: var(--font-body);
        font-weight: 400;
        font-size: 14px;
        color: var(--text);
        background: var(--bg);
        background-image:
          radial-gradient(ellipse at 0% 0%, rgba(245, 158, 11, 0.07), transparent 45%),
          radial-gradient(ellipse at 100% 100%, rgba(99, 102, 241, 0.05), transparent 45%),
          radial-gradient(ellipse at 50% -10%, rgba(245, 158, 11, 0.03), transparent 50%);
      }

      /* ── Rail ── */
      .rail {
        position: fixed;
        top: 0; left: 0; right: 0;
        height: var(--rail-height);
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 24px;
        background: var(--surface);
        border-bottom: 1px solid var(--border);
        z-index: 100;
        font-family: var(--font-body);
      }
      .rail-left {
        display: flex;
        align-items: center;
        gap: 16px;
      }
      .rail-brand {
        font-family: var(--font-mono);
        font-size: 14px;
        font-weight: 600;
        color: var(--accent);
        text-decoration: none;
        cursor: pointer;
        letter-spacing: 0.04em;
      }
      .rail-view-title {
        font-family: var(--font-display);
        font-size: 28px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--text);
        line-height: 1;
      }
      .rail-center {
        display: flex;
        gap: 4px;
      }
      .rail-tab {
        font-family: var(--font-body);
        font-size: 13px;
        font-weight: 500;
        color: var(--text-secondary);
        background: transparent;
        border: 1px solid transparent;
        border-radius: var(--radius-sm);
        padding: 6px 14px;
        cursor: pointer;
        transition: all var(--duration-fast) ease;
      }
      .rail-tab:hover {
        color: var(--text);
        background: var(--accent-glow);
        border-color: rgba(245, 158, 11, 0.20);
        transform: translateY(-1px);
        transition: all var(--duration-fast) ease;
      }
      .rail-tab.active {
        color: var(--accent);
        background: var(--accent-muted);
        border-color: rgba(245, 158, 11, 0.25);
      }
      .rail-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--bad);
        color: white;
        font-size: 10px;
        font-weight: 700;
        font-family: var(--font-mono);
        margin-left: 4px;
      }
      .rail-badge:empty { display: none; }
      .rail-right {
        display: flex;
        align-items: center;
        gap: 16px;
      }
      .work-pulse-badge {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 6px 10px;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: var(--bg-subtle);
        font-family: var(--font-mono);
        font-size: 11px;
        color: var(--text-secondary);
      }
      .work-pulse-badge.green {
        color: var(--good);
        border-color: rgba(20, 184, 166, 0.28);
        background: var(--good-muted);
      }
      .work-pulse-badge.yellow {
        color: var(--warn);
        border-color: rgba(245, 158, 11, 0.28);
        background: var(--warn-muted);
      }
      .work-pulse-badge.red {
        color: var(--bad);
        border-color: rgba(239, 68, 68, 0.28);
        background: var(--bad-muted);
      }
      .work-pulse-badge:empty { display: none; }
      .rail-status {
        display: flex;
        align-items: center;
        gap: 6px;
        font-family: var(--font-mono);
        font-size: 11px;
        color: var(--text-secondary);
      }
      .rail-status-label {
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        font-size: 10px;
      }
      .rail-icon {
        background: transparent;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        padding: 6px 8px;
        font-size: 14px;
        cursor: pointer;
        color: var(--text-secondary);
        transition: border-color var(--duration-fast) ease, color var(--duration-fast) ease;
      }
      .rail-icon:hover {
        border-color: var(--accent);
        color: var(--accent);
      }

      /* ── Token drawer ── */
      .token-drawer {
        position: fixed;
        top: var(--rail-height);
        left: 0; right: 0;
        padding: 12px 24px;
        background: var(--surface-raised);
        border-bottom: 1px solid var(--border);
        display: flex;
        align-items: center;
        gap: 10px;
        z-index: 99;
        animation: drawerSlide var(--duration) var(--ease-out) both;
      }
      @keyframes drawerSlide {
        from { transform: translateY(-100%); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
      }

      /* ── View container ── */
      .view-container {
        max-width: 1440px;
        margin: 0 auto;
        padding: calc(var(--rail-height) + 24px) 24px 24px;
      }

      /* ── View transitions ── */
      .view {
        animation: viewEnter var(--duration-slow) var(--ease-out) both;
      }
      @keyframes viewEnter {
        from { opacity: 0; transform: translateX(20px); }
        to { opacity: 1; transform: translateX(0); }
      }

      /* ── Shared components ── */
      input, textarea, select, button { font: inherit; }
      input, textarea {
        color: var(--text);
        background: var(--bg-subtle);
        border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: var(--radius-sm);
        padding: 10px 14px;
        font-family: var(--font-body);
      }
      input:focus, textarea:focus {
        outline: 2px solid var(--border-focus);
        border-color: var(--accent-strong);
      }
      select {
        color: var(--text);
        background: var(--bg-subtle);
        border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: var(--radius-sm);
        padding: 10px 14px;
      }
      button {
        border: 0;
        border-radius: var(--radius-sm);
        padding: 8px 14px;
        cursor: pointer;
        color: white;
        background: var(--accent-strong);
        font-family: var(--font-body);
        font-weight: 500;
        font-size: 13px;
        transition: transform var(--duration-fast) ease, background var(--duration-fast) ease;
      }
      button:hover { transform: translateY(-1px); }
      button:active { transform: scale(0.97); }
      button.secondary {
        color: var(--text);
        background: rgba(148, 163, 184, 0.12);
      }
      button.good { background: rgba(20, 184, 166, 0.85); }
      button.warn { background: rgba(245, 158, 11, 0.9); }
      button.bad { background: rgba(239, 68, 68, 0.9); }
      button.ghost {
        color: var(--text-secondary);
        background: transparent;
        border: 1px solid var(--border);
      }
      button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
        transform: none;
      }

      .panel {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 20px;
        transition: border-color var(--duration) ease, box-shadow var(--duration) ease;
        box-shadow: 0 1px 4px rgba(0,0,0,0.25), 0 0 0 1px rgba(255,255,255,0.02) inset;
      }
      .panel:hover {
        border-color: rgba(148, 163, 184, 0.20);
        box-shadow: 0 4px 20px rgba(0,0,0,0.30), 0 0 0 1px rgba(255,255,255,0.03) inset;
      }
      .panel h2, .panel h3 { margin: 0 0 12px; }
      .panel h2 {
        font-family: var(--font-display);
        font-size: 18px;
        font-weight: 700;
      }
      .panel h3 {
        font-family: var(--font-display);
        font-size: 16px;
        font-weight: 700;
      }
      .panel-header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        align-items: center;
        margin-bottom: 14px;
      }
      .panel-header p {
        margin: 0;
        color: var(--text-secondary);
        font-size: 13px;
      }

      /* Staggered card reveal */
      .view .panel:nth-child(1) { animation-delay: 0ms; }
      .view .panel:nth-child(2) { animation-delay: 40ms; }
      .view .panel:nth-child(3) { animation-delay: 80ms; }
      .view .panel:nth-child(4) { animation-delay: 120ms; }
      .view .panel:nth-child(5) { animation-delay: 160ms; }
      .view .panel:nth-child(6) { animation-delay: 200ms; }
      .view .panel {
        animation: viewEnter var(--duration-slow) var(--ease-out) both;
      }

      /* ── Pulse view ── */
      .pulse-layout {
        display: grid;
        grid-template-columns: 2fr 1fr;
        gap: 20px;
      }
      .pulse-main {
        display: grid;
        gap: 20px;
        align-content: start;
      }
      .pulse-sidebar {
        display: grid;
        gap: 20px;
        align-content: start;
        position: sticky;
        top: calc(var(--rail-height) + 24px);
        max-height: calc(100vh - var(--rail-height) - 48px);
        overflow-y: auto;
      }
      @media (max-width: 1100px) {
        .pulse-layout { grid-template-columns: 1fr; }
        .pulse-sidebar { position: static; max-height: none; }
      }

      .today-layout,
      .context-layout {
        display: grid;
        gap: 20px;
      }
      .today-grid,
      .context-grid {
        display: grid;
        grid-template-columns: minmax(0, 1.35fr) minmax(320px, 0.95fr);
        gap: 20px;
      }
      .today-stack,
      .context-stack {
        display: grid;
        gap: 20px;
        align-content: start;
      }
      .today-subgrid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 20px;
      }
      @media (max-width: 1100px) {
        .today-grid,
        .context-grid,
        .today-subgrid {
          grid-template-columns: 1fr;
        }
      }
      .today-date {
        color: var(--text-secondary);
        font-size: 13px;
        font-family: var(--font-mono);
      }
      .timeline-blocks,
      .context-list,
      .people-radar-list,
      .briefing-sections,
      .task-list {
        display: grid;
        gap: 10px;
      }
      .timeline-block {
        display: grid;
        grid-template-columns: 72px minmax(0, 1fr);
        gap: 12px;
        align-items: start;
      }
      .timeline-time {
        font-family: var(--font-mono);
        font-size: 12px;
        color: var(--text-tertiary);
        padding-top: 8px;
      }
      .timeline-card {
        border: 1px solid var(--border);
        border-left: 4px solid rgba(148, 163, 184, 0.25);
        border-radius: var(--radius);
        padding: 14px;
        background: var(--bg-subtle);
      }
      .timeline-card.external {
        border-left-color: var(--accent);
        background: rgba(245, 158, 11, 0.08);
      }
      .timeline-card.risk {
        border-left-color: var(--bad);
      }
      .timeline-card-header,
      .context-item-header,
      .people-radar-item,
      .note-link-header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        align-items: center;
      }
      .timeline-card-title,
      .context-item-title,
      .people-name,
      .note-link-title {
        font-weight: 600;
        font-size: 14px;
      }
      .timeline-meta,
      .context-item-meta,
      .people-meta,
      .note-link-meta {
        color: var(--text-secondary);
        font-size: 12px;
      }
      .timeline-chip-row,
      .attendee-chip-row,
      .overnight-chip-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 8px;
      }
      .tiny-chip,
      .score-pill,
      .severity-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 10px;
        font-family: var(--font-mono);
        border: 1px solid var(--border);
        color: var(--text-secondary);
        background: rgba(148, 163, 184, 0.10);
      }
      .score-pill.good,
      .severity-pill.good {
        color: var(--good);
        border-color: rgba(20, 184, 166, 0.25);
        background: var(--good-muted);
      }
      .score-pill.warn,
      .severity-pill.warn {
        color: var(--warn);
        border-color: rgba(245, 158, 11, 0.25);
        background: var(--warn-muted);
      }
      .score-pill.bad,
      .severity-pill.bad {
        color: var(--bad);
        border-color: rgba(239, 68, 68, 0.25);
        background: var(--bad-muted);
      }
      .score-pill.info,
      .severity-pill.info {
        color: var(--info);
        border-color: rgba(99, 102, 241, 0.25);
        background: var(--info-muted);
      }
      .briefing-summary,
      .overnight-summary,
      .next-up-summary,
      .note-link-reason {
        color: var(--text-secondary);
        font-size: 13px;
        line-height: 1.5;
      }
      details.expandable {
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-subtle);
        padding: 10px 12px;
      }
      details.expandable summary {
        cursor: pointer;
        font-weight: 600;
        color: var(--text);
      }
      details.expandable[open] summary {
        margin-bottom: 10px;
      }
      .next-up-actions,
      .today-actions-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 12px;
      }
      .attendee-health-card,
      .context-item,
      .people-radar-card,
      .risk-card,
      .task-item,
      .note-link-card {
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-subtle);
        padding: 12px 14px;
      }
      .attendee-health-grid {
        display: grid;
        gap: 10px;
        margin-top: 12px;
      }
      .task-item.overdue {
        border-color: var(--bad);
        background: var(--bad-muted);
      }
      .task-item.today {
        border-color: var(--warn);
        background: var(--warn-muted);
      }
      .risk-card {
        border-left: 4px solid var(--bad);
        background: rgba(239, 68, 68, 0.08);
      }
      .risk-card p {
        margin: 10px 0 0;
        color: var(--text-secondary);
        line-height: 1.5;
      }
      .trend-sparkline {
        font-family: var(--font-mono);
        letter-spacing: 0.08em;
      }
      .people-radar-list a,
      .note-link-card a,
      .timeline-card a {
        color: var(--accent);
        text-decoration: none;
      }
      .people-radar-list a:hover,
      .note-link-card a:hover,
      .timeline-card a:hover {
        text-decoration: underline;
      }
      .today-pulse-grid {
        display: grid;
        gap: 20px;
      }

      .cos-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 14px;
      }
      .cos-card {
        border: 1px solid var(--border);
        border-left: 3px solid rgba(245, 158, 11, 0.30);
        border-radius: var(--radius);
        padding: 16px;
        background: var(--surface-raised);
        transition: border-color var(--duration-fast) ease, box-shadow var(--duration-fast) ease, transform var(--duration-fast) ease;
        cursor: pointer;
      }
      .cos-card:hover {
        border-color: rgba(245, 158, 11, 0.25);
        border-left-color: var(--accent);
        box-shadow: 0 4px 16px rgba(0,0,0,0.20);
        transform: translateY(-1px);
      }
      .cos-card h3 {
        margin: 0 0 8px;
        font-family: var(--font-display);
        font-size: 14px;
        font-weight: 700;
        color: var(--accent);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .cos-card p {
        margin: 0;
        color: var(--text-secondary);
        font-size: 13px;
        line-height: 1.5;
        white-space: pre-wrap;
        font-family: var(--font-body);
      }
      .cos-card strong { color: var(--text); }

      .overview-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        gap: 12px;
      }
      .metric-card {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 16px;
        cursor: pointer;
        transition: border-color var(--duration-fast) ease;
      }
      .metric-card:hover { border-color: var(--accent); }
      .card {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 16px;
      }
      .metric {
        font-family: var(--font-display);
        font-size: 36px;
        font-weight: 800;
        margin-bottom: 6px;
        line-height: 1;
        color: var(--text);
        letter-spacing: -0.02em;
      }
      .metric-label {
        font-size: 12px;
        font-weight: 500;
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }

      /* ── Activity feed ── */
      .activity-feed {
        display: grid;
        gap: 4px;
        max-height: calc(100vh - var(--rail-height) - 120px);
        overflow-y: auto;
        padding-right: 4px;
        padding-left: 2px;
        border-left: 2px solid var(--border-subtle);
        margin-left: 4px;
      }
      .activity-item {
        display: grid;
        grid-template-columns: 10px 1fr auto;
        gap: 10px;
        align-items: start;
        padding: 10px 12px;
        border-radius: var(--radius-sm);
        background: var(--bg-subtle);
        border: 1px solid var(--border-subtle);
        cursor: pointer;
        font-size: 13px;
        line-height: 1.4;
        transition: background var(--duration-fast) ease, border-color var(--duration-fast) ease;
      }
      .activity-item.fresh {
        animation: activityFlash 1.2s ease-out;
      }
      @keyframes activityFlash {
        0% { background: var(--accent-muted); border-color: var(--accent); }
        100% { background: var(--bg-subtle); border-color: var(--border-subtle); }
      }
      .activity-item:hover {
        background: var(--accent-glow);
        border-color: var(--border);
      }
      .activity-dot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        background: var(--text-tertiary);
        margin-top: 4px;
      }
      .activity-dot.accent { background: var(--accent); }
      .activity-dot.good { background: var(--good); }
      .activity-dot.warn { background: var(--warn); }
      .activity-dot.bad { background: var(--bad); }
      .activity-body {
        min-width: 0;
        display: grid;
        gap: 3px;
      }
      .activity-headline {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .activity-detail {
        color: var(--text-secondary);
        font-size: 12px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .activity-kind-badge {
        display: inline-flex;
        font-size: 9px;
        font-family: var(--font-mono);
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        padding: 1px 5px;
        border-radius: 3px;
        background: var(--accent-glow);
        color: var(--text-secondary);
        border: 1px solid var(--border);
        margin-right: 6px;
        vertical-align: 1px;
      }
      .activity-kind-badge.workflow { color: var(--info); border-color: var(--info-muted); background: var(--info-muted); }
      .activity-kind-badge.proposal { color: var(--accent); border-color: var(--accent-muted); background: var(--accent-glow); }
      .activity-kind-badge.decision { color: var(--good); border-color: var(--good-muted); background: var(--good-muted); }
      .activity-kind-badge.execution { color: var(--warn); border-color: var(--warn-muted); background: var(--warn-muted); }
      .activity-kind-badge.outcome { color: var(--text-secondary); }
      .activity-time {
        color: var(--text-tertiary);
        font-size: 11px;
        font-family: var(--font-mono);
        white-space: nowrap;
        margin-top: 3px;
      }

      /* ── Decisions view ── */
      .decisions-layout {
        display: grid;
        grid-template-columns: 1fr 380px;
        gap: 20px;
        min-height: calc(100vh - var(--rail-height) - 48px);
      }
      .decisions-main {
        overflow-y: auto;
        max-height: calc(100vh - var(--rail-height) - 48px);
      }
      .decisions-sidebar {
        display: flex;
        flex-direction: column;
        gap: 20px;
        overflow-y: auto;
        max-height: calc(100vh - var(--rail-height) - 48px);
      }
      @media (max-width: 1100px) {
        .decisions-layout { grid-template-columns: 1fr; }
      }

      .proposal-filter {
        display: flex;
        gap: 4px;
        margin-bottom: 12px;
        flex-wrap: wrap;
      }
      .proposal-filter button {
        font-size: 11px;
        padding: 4px 10px;
        font-family: var(--font-mono);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .proposal-filter button.active {
        background: var(--accent-muted);
        color: var(--accent);
      }

      /* ── Proposal board ── */
      .kanban-board {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
        gap: 12px;
      }
      .proposal-stack {
        display: grid;
        gap: 12px;
      }
      .proposal-stack-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding-bottom: 4px;
      }
      .proposal-stack-header h4 {
        margin: 0;
      }
      .proposal-stack-meta {
        font-family: var(--font-mono);
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-secondary);
      }
      .proposal-stack-count {
        background: var(--surface);
        border-radius: 999px;
        padding: 3px 8px;
        font-size: 10px;
        font-family: var(--font-mono);
        color: var(--text-secondary);
      }
      .proposal-card {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 10px;
        padding: 14px;
        cursor: pointer;
        transition: border-color 0.15s, background 0.15s, opacity 0.2s ease, transform 0.2s ease;
      }
      .proposal-card:hover { border-color: var(--accent); }
      .proposal-card.selected {
        border-color: var(--accent);
        background: var(--accent-muted);
      }
      .proposal-card.is-resolving {
        opacity: 0.35;
        transform: translateY(4px);
      }
      .proposal-card.decision-approved {
        border-color: rgba(34, 197, 94, 0.45);
        background: rgba(34, 197, 94, 0.08);
      }
      .proposal-card.decision-rejected {
        border-color: rgba(239, 68, 68, 0.45);
        background: rgba(239, 68, 68, 0.08);
      }
      .proposal-card-topline {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 10px;
      }
      .proposal-card-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--text);
        margin-bottom: 6px;
      }
      .proposal-card-summary {
        font-size: 13px;
        color: var(--text-secondary);
        line-height: 1.5;
      }
      .proposal-status-pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 4px 8px;
        border-radius: 999px;
        font-size: 10px;
        font-family: var(--font-mono);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        border: 1px solid var(--border);
        background: rgba(148, 163, 184, 0.10);
        color: var(--text-secondary);
      }
      .proposal-status-pill.pending {
        color: var(--accent);
        background: var(--accent-muted);
        border-color: rgba(45, 212, 191, 0.22);
      }
      .proposal-status-pill.approved,
      .proposal-status-pill.applied {
        color: var(--good);
        background: var(--good-muted);
        border-color: rgba(34, 197, 94, 0.25);
      }
      .proposal-status-pill.rejected,
      .proposal-status-pill.failed {
        color: var(--bad);
        background: var(--bad-muted);
        border-color: rgba(239, 68, 68, 0.25);
      }
      .proposal-detail-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        gap: 10px;
        margin-bottom: 12px;
      }
      .proposal-field {
        border: 1px solid var(--border-subtle);
        border-radius: 8px;
        padding: 8px 10px;
        background: rgba(15, 23, 42, 0.22);
      }
      .proposal-field-label {
        display: block;
        margin-bottom: 4px;
        font-size: 10px;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        font-family: var(--font-mono);
        color: var(--text-secondary);
      }
      .proposal-field-value {
        display: block;
        font-size: 12px;
        line-height: 1.5;
        color: var(--text);
      }
      .proposal-field-value.muted {
        color: var(--text-secondary);
      }
      .proposal-confidence.good { color: var(--good); }
      .proposal-confidence.warn { color: #fbbf24; }
      .proposal-confidence.bad { color: var(--bad); }
      .proposal-entity-row {
        grid-template-columns: repeat(auto-fit, minmax(120px, max-content));
      }
      .proposal-payload {
        margin-top: 12px;
        border: 1px solid var(--border-subtle);
        border-radius: 8px;
        background: rgba(15, 23, 42, 0.18);
        overflow: hidden;
      }
      .proposal-payload summary {
        display: grid;
        gap: 6px;
        padding: 10px 12px;
        cursor: pointer;
        list-style: none;
      }
      .proposal-payload summary::-webkit-details-marker {
        display: none;
      }
      .proposal-payload-label {
        font-size: 10px;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        font-family: var(--font-mono);
        color: var(--text-secondary);
      }
      .proposal-payload-preview {
        font-size: 12px;
        color: var(--text);
        line-height: 1.5;
        word-break: break-word;
      }
      .proposal-payload pre {
        margin: 0;
        border-top: 1px solid var(--border-subtle);
        border-radius: 0;
      }
      .proposal-card-actions {
        margin-top: 12px;
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .proposal-outcome-line {
        margin-top: 10px;
        font-size: 12px;
        color: var(--text-secondary);
        line-height: 1.5;
      }
      .proposal-outcome-line.success { color: var(--good); }
      .proposal-outcome-line.failure { color: var(--bad); }
      .decision-history-card {
        padding: 12px 14px;
        border: 1px solid var(--border);
        border-radius: 10px;
        background: var(--surface);
        cursor: pointer;
        transition: border-color 0.15s ease, transform 0.15s ease;
      }
      .decision-history-card:hover {
        border-color: var(--accent);
        transform: translateY(-1px);
      }
      .decision-history-topline {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 8px;
      }
      .decision-history-summary {
        font-size: 12px;
        color: var(--text-secondary);
        line-height: 1.5;
        margin-bottom: 8px;
      }
      .decision-history-meta {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 8px;
      }
      .decision-history-execution {
        font-size: 12px;
        line-height: 1.5;
      }
      .decision-history-execution.good { color: var(--good); }
      .decision-history-execution.bad { color: var(--bad); }
      .decision-history-execution.warn { color: #fbbf24; }
      .decision-history-execution.info { color: var(--text-secondary); }
      @media (max-width: 800px) {
        .kanban-board { grid-template-columns: 1fr; }
      }

      /* ── Commitment countdown ── */
      .commitment-card {
        padding: 12px;
        border: 1px solid var(--border);
        border-radius: 8px;
        margin-bottom: 8px;
        background: var(--surface);
      }
      .commitment-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 6px;
      }
      .countdown-days {
        font-family: var(--font-mono);
        font-size: 12px;
        font-weight: 700;
        color: var(--accent);
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--accent-muted);
      }
      .countdown-days.urgent {
        color: #fbbf24;
        background: rgba(251, 191, 36, 0.12);
      }
      .countdown-days.overdue {
        color: var(--bad);
        background: rgba(239, 68, 68, 0.12);
      }
      .commitment-deadline {
        font-family: var(--font-mono);
        font-size: 11px;
        color: var(--text-secondary);
      }
      .commitment-text {
        font-size: 13px;
        color: var(--text);
        line-height: 1.4;
      }
      .commitment-owner {
        margin-top: 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .commitment-owner a {
        color: var(--accent);
        text-decoration: none;
      }
      .commitment-owner a:hover { text-decoration: underline; }
      .proposal-entity-row,
      .decision-history-list,
      .people-radar-grid,
      .people-contact-list,
      .people-contact-signals,
      .people-detail-timeline,
      .people-detail-commitments,
      .people-history-points {
        display: grid;
        gap: 10px;
      }
      .proposal-entity-row {
        grid-template-columns: repeat(auto-fit, minmax(96px, max-content));
        margin-top: 10px;
      }
      .entity-chip,
      .hint-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 8px;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: rgba(148, 163, 184, 0.10);
        color: var(--text-secondary);
        font-size: 10px;
        font-family: var(--font-mono);
      }
      .proposal-reject-row {
        display: grid;
        gap: 8px;
        margin-top: 10px;
      }
      .proposal-reject-row input,
      .cmd-input,
      .people-account-filter {
        width: 100%;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-elevated);
        color: var(--text);
        padding: 10px 12px;
        font-family: var(--font-body);
      }
      .proposal-reject-actions,
      .people-contact-toolbar,
      .people-filter-buttons,
      .keyboard-hint-bar {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .decision-history-list .list-item {
        padding: 10px 12px;
      }
      .decision-history-outcome {
        color: var(--text-secondary);
        font-size: 12px;
        line-height: 1.5;
      }

      .proposal-item {
        display: flex;
        gap: 12px;
        align-items: flex-start;
        padding: 12px 14px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        cursor: pointer;
        transition: all var(--duration-fast) ease;
        margin-bottom: 6px;
      }
      .proposal-item:hover {
        background: var(--accent-glow);
        border-color: var(--border);
      }
      .proposal-item.selected {
        background: var(--accent-muted);
        border-color: rgba(245, 158, 11, 0.30);
        border-left: 3px solid var(--accent);
        padding-left: 11px;
      }
      .proposal-item-title {
        font-weight: 600;
        font-size: 14px;
        margin-bottom: 2px;
      }
      .proposal-item-meta {
        font-family: var(--font-mono);
        font-size: 11px;
        color: var(--text-tertiary);
      }
      .proposal-item-status { flex-shrink: 0; }

      /* ── Timeline ── */
      .timeline-list {
        display: grid;
        gap: 0;
        max-height: calc(100vh - var(--rail-height) - 120px);
        overflow-y: auto;
        padding-right: 4px;
      }
      .timeline-item {
        display: grid;
        grid-template-columns: 20px 1fr;
        gap: 10px;
        cursor: pointer;
        padding: 2px 0;
      }
      .timeline-item:hover .timeline-content {
        background: var(--accent-glow);
        border-radius: var(--radius-sm);
      }
      .timeline-track {
        display: flex;
        flex-direction: column;
        align-items: center;
      }
      .timeline-dot {
        width: 12px;
        height: 12px;
        border-radius: 999px;
        flex-shrink: 0;
        background: var(--text-tertiary);
        border: 2px solid var(--surface);
        box-shadow: 0 0 0 1px rgba(148, 163, 184, 0.2);
      }
      .timeline-dot.accent {
        background: var(--accent);
        box-shadow: 0 0 0 1px rgba(245, 158, 11, 0.3);
      }
      .timeline-dot.good {
        background: var(--good);
        box-shadow: 0 0 0 1px var(--good-muted);
      }
      .timeline-dot.warn {
        background: var(--warn);
        box-shadow: 0 0 0 1px var(--warn-muted);
      }
      .timeline-dot.bad {
        background: var(--bad);
        box-shadow: 0 0 0 1px var(--bad-muted);
      }
      .timeline-line {
        width: 2px;
        flex: 1;
        min-height: 12px;
        background: rgba(148, 163, 184, 0.10);
      }
      .timeline-content {
        padding: 4px 8px 12px;
        min-width: 0;
      }
      .timeline-header {
        display: flex;
        gap: 8px;
        align-items: center;
        margin-bottom: 2px;
      }
      .timeline-kind {
        font-size: 10px;
        font-weight: 600;
        font-family: var(--font-mono);
        color: var(--accent);
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }
      .timeline-event {
        font-size: 11px;
        color: var(--text-tertiary);
        font-family: var(--font-mono);
      }
      .timeline-title {
        font-weight: 600;
        font-size: 13px;
        margin-bottom: 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .timeline-detail {
        font-size: 12px;
        color: var(--text-secondary);
        line-height: 1.4;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .timeline-time {
        font-size: 11px;
        color: var(--text-tertiary);
        font-family: var(--font-mono);
        margin-top: 2px;
      }

      /* ── Comms view ── */
      .comms-layout {
        max-width: 860px;
        margin: 0 auto;
        display: grid;
        gap: 20px;
      }
      .comms-feed {
        max-height: calc(100vh - var(--rail-height) - 340px);
        overflow-y: auto;
      }
      .quick-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 14px;
      }
      .quick-action {
        background: var(--accent-glow);
        color: var(--text);
        border: 1px solid var(--accent-muted);
        font-size: 13px;
      }
      .quick-action:hover {
        background: var(--accent-muted);
        border-color: var(--accent);
      }
      .compose { display: grid; gap: 12px; }
      .compose textarea {
        width: 100%;
        min-height: 100px;
        resize: vertical;
        font-family: var(--font-body);
      }
      .compose-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        justify-content: space-between;
      }
      .compose-actions .left,
      .compose-actions .right {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }
      .feed {
        display: grid;
        gap: 10px;
        padding-right: 4px;
      }
      .message {
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 14px;
        background: var(--surface);
      }
      .message.user {
        border-color: var(--accent-muted);
        background: var(--surface-raised);
      }
      .message.system {
        border-color: var(--warn-muted);
      }
      .message-header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 8px;
        font-size: 12px;
        color: var(--text-secondary);
        font-family: var(--font-mono);
      }
      .message-body {
        white-space: pre-wrap;
        line-height: 1.5;
        word-break: break-word;
      }
      .message-meta {
        margin-top: 10px;
        color: var(--text-tertiary);
        font-size: 11px;
        font-family: var(--font-mono);
      }

      /* ── Ops view ── */
      .ops-layout {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 20px;
      }
      .ops-column {
        display: grid;
        gap: 20px;
        align-content: start;
      }
      @media (max-width: 900px) {
        .ops-layout { grid-template-columns: 1fr; }
      }

      /* ── Run inspector ── */
      .run-item {
        border: 1px solid var(--border);
        border-radius: var(--radius);
        background: var(--bg-subtle);
        overflow: hidden;
        transition: border-color var(--duration-fast) ease;
      }
      .run-item:hover { border-color: rgba(148, 163, 184, 0.18); }
      .run-item-header {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 12px;
        align-items: center;
        padding: 12px 14px;
        cursor: pointer;
      }
      .run-item-left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .run-status-indicator {
        width: 10px;
        height: 10px;
        border-radius: 999px;
        flex-shrink: 0;
      }
      .run-status-indicator.completed { background: var(--good); }
      .run-status-indicator.running { background: var(--warn); animation: pulse 1.5s infinite; }
      .run-status-indicator.failed { background: var(--bad); }
      .run-status-indicator.pending { background: var(--text-tertiary); }
      @keyframes pulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.4; }
      }
      .run-item-title {
        font-weight: 600;
        font-size: 14px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .run-item-right {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-shrink: 0;
      }
      .run-status-badge {
        display: inline-flex;
        font-size: 10px;
        font-family: var(--font-mono);
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 2px 8px;
        border-radius: 4px;
      }
      .run-status-badge.completed { background: var(--good-muted); color: var(--good); }
      .run-status-badge.running { background: var(--warn-muted); color: var(--warn); }
      .run-status-badge.failed { background: var(--bad-muted); color: var(--bad); }
      .run-status-badge.pending { background: rgba(148, 163, 184, 0.10); color: var(--text-secondary); }
      .run-item-meta {
        color: var(--text-secondary);
        font-size: 12px;
        font-family: var(--font-mono);
      }
      .run-expand-icon {
        color: var(--text-tertiary);
        font-size: 12px;
        transition: transform var(--duration-fast) ease;
      }
      .run-item.expanded .run-expand-icon { transform: rotate(90deg); }
      .run-detail-body {
        display: none;
        border-top: 1px solid var(--border);
        padding: 14px;
        background: var(--surface);
      }
      .run-item.expanded .run-detail-body { display: block; }
      .run-detail-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin-bottom: 14px;
      }
      .run-detail-stat {
        display: grid;
        gap: 2px;
      }
      .run-detail-stat-label {
        font-size: 10px;
        font-family: var(--font-mono);
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }
      .run-detail-stat-value {
        font-size: 13px;
        font-weight: 500;
      }
      .run-timing-bar {
        height: 4px;
        border-radius: 2px;
        background: var(--border);
        margin: 10px 0;
        overflow: hidden;
      }
      .run-timing-fill {
        height: 100%;
        border-radius: 2px;
        transition: width var(--duration-slow) var(--ease-out);
      }
      .run-timing-fill.good { background: var(--good); }
      .run-timing-fill.warn { background: var(--warn); }
      .run-timing-fill.bad { background: var(--bad); }
      .run-traces {
        display: grid;
        gap: 6px;
        margin-top: 12px;
      }
      .run-traces-header {
        font-size: 10px;
        font-family: var(--font-mono);
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.06em;
        margin-bottom: 4px;
      }
      .run-trace-item {
        display: grid;
        grid-template-columns: auto 1fr auto;
        gap: 8px;
        align-items: start;
        font-size: 12px;
        line-height: 1.4;
        padding: 6px 8px;
        border-radius: 4px;
        background: var(--bg-subtle);
        border: 1px solid var(--border-subtle);
      }
      .run-trace-kind {
        font-family: var(--font-mono);
        font-size: 10px;
        font-weight: 600;
        color: var(--text-secondary);
        text-transform: uppercase;
        padding: 1px 4px;
        border-radius: 3px;
        background: var(--accent-glow);
        border: 1px solid var(--border);
        white-space: nowrap;
        margin-top: 1px;
      }
      .run-trace-message {
        color: var(--text);
        word-break: break-word;
      }
      .run-trace-time {
        color: var(--text-tertiary);
        font-family: var(--font-mono);
        font-size: 10px;
        white-space: nowrap;
        margin-top: 1px;
      }

      /* ── Workflow trigger buttons ── */
      .workflow-triggers {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 8px;
      }
      .workflow-trigger {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: var(--info-muted);
        color: var(--text);
        border: 1px solid rgba(99, 102, 241, 0.25);
        font-size: 12px;
        font-weight: 500;
        padding: 6px 12px;
        border-radius: var(--radius-sm);
        cursor: pointer;
        transition: background var(--duration-fast) ease, border-color var(--duration-fast) ease, transform var(--duration-fast) ease;
      }
      .workflow-trigger:hover {
        background: rgba(99, 102, 241, 0.22);
        border-color: var(--info);
        transform: translateY(-1px);
      }
      .workflow-trigger:active { transform: scale(0.97); }
      .workflow-trigger:disabled {
        opacity: 0.5;
        cursor: not-allowed;
        transform: none;
      }
      .workflow-trigger .trigger-icon {
        font-size: 13px;
      }
      .workflow-trigger.running {
        border-color: var(--warn);
        background: var(--warn-muted);
      }

      .autopilot-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 12px;
      }
      .autopilot-card {
        padding: 14px;
        border-radius: var(--radius);
        border: 1px solid var(--border);
        background: var(--bg-subtle);
      }
      .autopilot-card.active {
        border-color: var(--accent);
        box-shadow: inset 0 0 0 1px var(--accent-muted);
      }
      .autopilot-card h4, .autopilot-card p { margin: 0; }
      .autopilot-card h4 { font-family: var(--font-display); font-size: 14px; font-weight: 700; }
      .autopilot-card p {
        margin-top: 8px;
        color: var(--text-secondary);
        line-height: 1.5;
        font-size: 13px;
      }

      /* ── System view ── */
      .system-layout {
        max-width: 960px;
        display: grid;
        gap: 20px;
      }
      .system-controls-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
      }
      @media (max-width: 700px) {
        .system-controls-grid { grid-template-columns: 1fr; }
      }

      .controls-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 14px;
      }

      /* ── Stakeholders view ── */
      .stakeholders-layout {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 20px;
      }
      @media (max-width: 1100px) {
        .stakeholders-layout { grid-template-columns: 1fr; }
      }
      .stakeholders-full-width {
        grid-column: 1 / -1;
      }
      .sh-decision-item {
        padding: 12px 14px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-subtle);
        cursor: default;
      }
      .sh-decision-item + .sh-decision-item { margin-top: 8px; }
      .sh-decision-status {
        display: inline-block;
        font-size: 10px;
        font-family: var(--font-mono);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 2px 8px;
        border-radius: 4px;
        font-weight: 600;
      }
      .sh-decision-status.active { background: var(--good-muted); color: var(--good); }
      .sh-decision-status.superseded { background: var(--warn-muted); color: var(--warn); }
      .sh-decision-status.reversed { background: var(--bad-muted); color: var(--bad); }
      .sh-commitment-item {
        padding: 12px 14px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-subtle);
      }
      .sh-commitment-item + .sh-commitment-item { margin-top: 8px; }
      .sh-commitment-item.overdue {
        border-color: var(--bad);
        background: var(--bad-muted);
      }
      .sh-commitment-item.at-risk {
        border-color: var(--warn);
        background: var(--warn-muted);
      }
      .sh-commitment-status {
        display: inline-block;
        font-size: 10px;
        font-family: var(--font-mono);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 2px 8px;
        border-radius: 4px;
        font-weight: 600;
      }
      .sh-commitment-status.open { background: var(--info-muted); color: var(--info); }
      .sh-commitment-status.overdue { background: var(--bad-muted); color: var(--bad); }
      .sh-commitment-status.fulfilled { background: var(--good-muted); color: var(--good); }
      .sh-commitment-status.cancelled { background: var(--border); color: var(--text-tertiary); }
      .sh-contact-card {
        padding: 14px;
        border-radius: var(--radius);
        border: 1px solid var(--border);
        background: var(--bg-subtle);
      }
      .sh-contact-card + .sh-contact-card { margin-top: 10px; }
      .sh-contact-card h4 {
        margin: 0 0 6px 0;
        font-family: var(--font-display);
        font-size: 14px;
        font-weight: 700;
      }
      .sh-contact-card .sh-card-meta {
        color: var(--text-secondary);
        font-size: 12px;
        margin-bottom: 8px;
      }
      .sh-contact-card .sh-card-chips {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }
      .sh-chip {
        font-size: 10px;
        padding: 2px 8px;
        border-radius: 4px;
        font-family: var(--font-mono);
        background: var(--accent-glow);
        border: 1px solid var(--border);
        color: var(--text-secondary);
      }
      .sh-chip.risk {
        background: var(--bad-muted);
        border-color: var(--bad);
        color: var(--bad);
      }
      .sh-deadline {
        font-size: 11px;
        color: var(--text-tertiary);
        font-family: var(--font-mono);
      }
      .sh-deadline.overdue { color: var(--bad); font-weight: 600; }
      .sh-deadline.soon { color: var(--warn); font-weight: 500; }
      .sh-filter-bar {
        display: flex;
        gap: 4px;
        margin-bottom: 12px;
        flex-wrap: wrap;
      }
      .sh-filter-bar button {
        font-size: 11px;
        padding: 4px 10px;
        font-family: var(--font-mono);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .sh-filter-bar button.active {
        background: var(--accent-muted);
        color: var(--accent);
      }
      .sh-stakeholder-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--bad);
        color: white;
        font-size: 10px;
        font-weight: 700;
      }
      .people-radar-grid {
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      }
      .people-radar-card {
        cursor: pointer;
      }
      .people-radar-card.red {
        border-color: var(--bad);
        background: var(--bad-muted);
      }
      .people-radar-card.yellow {
        border-color: var(--warn);
        background: var(--warn-muted);
      }
      .people-radar-card.green {
        border-color: rgba(20, 184, 166, 0.35);
      }
      .people-contact-layout {
        display: grid;
        grid-template-columns: minmax(320px, 1.1fr) minmax(340px, 0.9fr);
        gap: 20px;
      }
      @media (max-width: 1100px) {
        .people-contact-layout {
          grid-template-columns: 1fr;
        }
      }
      .people-contact-card {
        cursor: pointer;
      }
      .people-contact-card.selected {
        border-color: rgba(245, 158, 11, 0.35);
        box-shadow: 0 0 0 1px rgba(245, 158, 11, 0.22);
      }
      .people-contact-topline,
      .people-detail-topline,
      .people-detail-point {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        align-items: flex-start;
      }
      .people-status-dot {
        width: 10px;
        height: 10px;
        border-radius: 999px;
        display: inline-block;
        margin-right: 8px;
      }
      .people-status-dot.red { background: var(--bad); }
      .people-status-dot.yellow { background: var(--warn); }
      .people-status-dot.green { background: var(--good); }
      .people-trend {
        font-family: var(--font-mono);
        font-size: 11px;
        color: var(--text-secondary);
      }
      .people-detail-panel {
        min-height: 420px;
      }
      .people-detail-stat {
        color: var(--text-secondary);
        font-size: 12px;
      }
      .signal-meter {
        display: grid;
        gap: 6px;
      }
      .signal-meter-bar {
        height: 8px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.14);
        overflow: hidden;
      }
      .signal-meter-bar span {
        display: block;
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, var(--accent), var(--good));
      }
      .trend-chart {
        font-family: var(--font-mono);
        font-size: 24px;
        letter-spacing: 2px;
      }
      .keyboard-shell-spacer {
        height: 64px;
      }
      .keyboard-hint-bar {
        position: fixed;
        left: 24px;
        right: 24px;
        bottom: 16px;
        padding: 10px 14px;
        border-radius: var(--radius);
        border: 1px solid var(--border);
        background: rgba(15, 23, 42, 0.94);
        box-shadow: var(--shadow);
        z-index: 40;
      }
      .keyboard-hint-title {
        color: var(--text-secondary);
        font-size: 11px;
        font-family: var(--font-mono);
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }
      .command-palette-overlay {
        position: fixed;
        inset: 0;
        background: rgba(2, 6, 23, 0.72);
        display: none;
        align-items: flex-start;
        justify-content: center;
        padding: 10vh 24px 24px;
        z-index: 60;
      }
      .command-palette-overlay.open {
        display: flex;
      }
      .command-palette {
        width: min(720px, 100%);
        border-radius: 18px;
        border: 1px solid rgba(245, 158, 11, 0.2);
        background: rgba(15, 23, 42, 0.98);
        box-shadow: 0 18px 60px rgba(2, 6, 23, 0.5);
        padding: 16px;
      }
      .cmd-list {
        margin-top: 12px;
        display: grid;
        gap: 8px;
        max-height: 360px;
        overflow-y: auto;
      }
      .cmd-item {
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-subtle);
        padding: 10px 12px;
        cursor: pointer;
      }
      .cmd-item.selected {
        border-color: rgba(245, 158, 11, 0.34);
        background: var(--accent-glow);
      }
      .cmd-item-label {
        font-weight: 600;
      }
      .cmd-item-meta {
        color: var(--text-secondary);
        font-size: 12px;
        margin-top: 4px;
      }

      /* ── Shared list/detail styles ── */
      .list { display: grid; gap: 10px; }
      .list-item {
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 12px 14px;
        background: var(--bg-subtle);
      }
      .list-item-header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 6px;
      }
      .list-item-title {
        font-weight: 600;
        font-size: 14px;
      }
      .list-item-meta {
        color: var(--text-secondary);
        font-size: 12px;
        font-family: var(--font-mono);
      }
      .list-item-summary {
        color: var(--text-secondary);
        font-size: 13px;
        line-height: 1.45;
        white-space: pre-wrap;
      }
      .list-item-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }

      .section-stack { display: grid; gap: 12px; }
      .detail-panel { min-height: 280px; }
      .detail-block { display: grid; gap: 12px; }
      .detail-section {
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 12px 14px;
        background: var(--bg-subtle);
      }
      .detail-section h4 {
        margin: 0 0 8px;
        font-size: 11px;
        font-family: var(--font-mono);
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }
      .detail-pre {
        margin: 0;
        white-space: pre-wrap;
        word-break: break-word;
        font-size: 13px;
        line-height: 1.5;
        color: var(--text);
        font-family: var(--font-mono);
      }
      .ghost-button {
        color: var(--text);
        background: transparent;
        border: 1px solid var(--border);
      }

      .field { display: grid; gap: 8px; }
      .field span {
        color: var(--text-secondary);
        font-size: 12px;
        font-family: var(--font-mono);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }

      /* ── Status dot ── */
      .status-dot {
        width: 10px;
        height: 10px;
        border-radius: 999px;
        display: inline-block;
        background: var(--text-tertiary);
      }
      .status-dot.ok {
        background: var(--good);
        box-shadow: 0 0 0 3px var(--good-muted);
        animation: statusOkPulse 3s ease-in-out infinite;
      }
      @keyframes statusOkPulse {
        0%, 100% { box-shadow: 0 0 0 2px var(--good-muted); }
        50% { box-shadow: 0 0 0 5px rgba(20, 184, 166, 0.06); }
      }
      .status-dot.warn {
        background: var(--warn);
        box-shadow: 0 0 0 3px var(--warn-muted);
      }
      .status-dot.bad {
        background: var(--bad);
        box-shadow: 0 0 0 3px var(--bad-muted);
      }
      .status-dot.active {
        animation: statusActivePulse 2s ease-in-out infinite;
      }
      @keyframes statusActivePulse {
        0%, 100% { box-shadow: 0 0 0 2px var(--accent-muted), 0 0 8px rgba(245, 158, 11, 0.15); }
        50% { box-shadow: 0 0 0 5px rgba(245, 158, 11, 0.06), 0 0 20px rgba(245, 158, 11, 0.10); }
      }

      /* ── Urgency badges ── */
      .urgency-badge {
        font-family: var(--font-mono);
        font-size: 9px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        padding: 2px 6px;
        border-radius: 4px;
        vertical-align: middle;
        margin-left: 6px;
        display: inline-flex;
        align-items: center;
      }
      .urgency-high {
        background: var(--bad-muted);
        color: var(--bad);
        border: 1px solid rgba(239, 68, 68, 0.20);
      }
      .urgency-medium {
        background: var(--warn-muted);
        color: var(--warn);
        border: 1px solid rgba(245, 158, 11, 0.20);
      }
      .urgency-low {
        background: var(--good-muted);
        color: var(--good);
        border: 1px solid rgba(20, 184, 166, 0.15);
      }
      .outcome-line {
        margin-top: 6px;
        padding: 5px 9px;
        border-radius: var(--radius-sm);
        font-size: 12px;
        line-height: 1.35;
        font-family: var(--font-mono);
      }
      .outcome-line.success { background: var(--good-muted); color: var(--good); }
      .outcome-line.failure { background: var(--bad-muted); color: var(--bad); }
      .source-workflow {
        font-size: 11px;
        color: var(--text-tertiary);
        font-family: var(--font-mono);
        margin-top: 4px;
      }

      .empty {
        color: var(--text-tertiary);
        font-size: 13px;
        padding: 20px 16px;
        text-align: center;
        border: 1px dashed rgba(148, 163, 184, 0.10);
        border-radius: var(--radius-sm);
        line-height: 1.5;
      }
      .mono { font-family: var(--font-mono); }

      /* scrollbar */
      ::-webkit-scrollbar { width: 6px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: rgba(148,163,184,0.15); border-radius: 3px; }
      ::-webkit-scrollbar-thumb:hover { background: rgba(148,163,184,0.25); }

      /* ── Hero banner ── */
      .today-hero {
        position: relative;
        border-radius: var(--radius-lg);
        padding: 28px 32px;
        background: linear-gradient(135deg,
          rgba(96, 165, 250, 0.14) 0%,
          rgba(20, 25, 38, 0.80) 55%,
          rgba(167, 139, 250, 0.08) 100%);
        border: 1px solid rgba(96, 165, 250, 0.18);
        overflow: hidden;
        box-shadow: 0 4px 32px rgba(0,0,0,0.30), 0 0 0 1px rgba(96,165,250,0.06) inset;
      }
      .today-hero::before {
        content: '';
        position: absolute;
        top: -80px; right: -80px;
        width: 260px; height: 260px;
        background: radial-gradient(circle, rgba(96, 165, 250, 0.12), transparent 70%);
        pointer-events: none;
      }
      .today-hero::after {
        content: '';
        position: absolute;
        bottom: -40px; left: 30%;
        width: 200px; height: 100px;
        background: radial-gradient(ellipse, rgba(167, 139, 250, 0.10), transparent 70%);
        pointer-events: none;
      }
      .hero-inner {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 24px;
        flex-wrap: wrap;
        position: relative;
        z-index: 1;
      }
      .hero-text {
        flex: 1 1 420px;
        min-width: 0;
      }
      .hero-brand-row {
        display: flex;
        align-items: center;
        gap: 16px;
        margin-bottom: 10px;
      }
      .hero-logo {
        width: 56px;
        height: 56px;
        border-radius: 18px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(160deg, rgba(96, 165, 250, 0.28), rgba(59, 130, 246, 0.08));
        border: 1px solid rgba(96, 165, 250, 0.28);
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 16px 30px rgba(15, 23, 42, 0.34);
        font-family: var(--font-display);
        font-size: 24px;
        font-weight: 800;
        color: var(--text);
        letter-spacing: 0.04em;
      }
      .hero-kicker {
        margin-bottom: 6px;
        font-family: var(--font-mono);
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--accent);
      }
      .hero-greeting {
        font-family: var(--font-display);
        font-size: 38px;
        font-weight: 800;
        color: var(--text);
        line-height: 1;
        margin-bottom: 10px;
        letter-spacing: -0.01em;
      }
      .hero-meta {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
        font-family: var(--font-mono);
        font-size: 12px;
        color: var(--text-secondary);
        letter-spacing: 0.04em;
      }
      .hero-meta-dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: var(--good);
        animation: statusOkPulse 3s ease-in-out infinite;
        flex-shrink: 0;
      }
      .hero-chip-row {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 16px;
      }
      .hero-chip {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 34px;
        padding: 8px 12px;
        border-radius: 999px;
        background: rgba(8, 17, 31, 0.72);
        border: 1px solid rgba(148, 163, 184, 0.14);
        color: var(--text-secondary);
        font-family: var(--font-mono);
        font-size: 11px;
        line-height: 1;
        letter-spacing: 0.04em;
      }
      .hero-chip::before {
        content: "";
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: var(--text-tertiary);
        flex-shrink: 0;
      }
      .hero-chip.good::before { background: var(--good); }
      .hero-chip.warn::before { background: var(--warn); }
      .hero-chip.bad::before { background: var(--bad); }
      .hero-chip.info::before { background: var(--accent); }
      .hero-stats {
        display: flex;
        gap: 14px;
        flex-wrap: wrap;
      }
      .hero-stat-card {
        background: rgba(10, 14, 26, 0.65);
        border: 1px solid rgba(148, 163, 184, 0.12);
        border-radius: var(--radius);
        padding: 18px 22px;
        min-width: 110px;
        text-align: center;
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        transition: border-color var(--duration) ease, transform var(--duration-fast) ease, box-shadow var(--duration) ease;
        cursor: default;
      }
      .hero-stat-card:hover {
        border-color: rgba(245, 158, 11, 0.28);
        transform: translateY(-2px);
        box-shadow: 0 8px 24px rgba(0,0,0,0.25);
      }
      .hero-stat-card.accent-card {
        border-color: rgba(245, 158, 11, 0.22);
        background: rgba(245, 158, 11, 0.07);
      }
      .hero-stat-card.accent-card:hover {
        border-color: rgba(245, 158, 11, 0.40);
        background: rgba(245, 158, 11, 0.10);
      }
      .hero-stat-value {
        font-family: var(--font-display);
        font-size: 42px;
        font-weight: 800;
        line-height: 1;
        color: var(--text);
        margin-bottom: 7px;
        letter-spacing: -0.02em;
      }
      .hero-stat-value.val-accent { color: var(--accent); }
      .hero-stat-value.val-good { color: var(--good); }
      .hero-stat-value.val-warn { color: var(--warn); }
      .hero-stat-value.val-bad { color: var(--bad); }
      .hero-stat-label {
        font-family: var(--font-mono);
        font-size: 10px;
        font-weight: 600;
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.08em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 120px;
      }
      .dashboard-card {
        padding: 18px;
        border-radius: var(--radius-lg);
        background: linear-gradient(180deg, rgba(17, 28, 49, 0.94), rgba(12, 20, 35, 0.96));
        border: 1px solid rgba(148, 163, 184, 0.12);
        box-shadow: 0 22px 42px rgba(3, 7, 18, 0.28);
      }
      .section-kpis {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(118px, 1fr));
        gap: 12px;
        margin-bottom: 16px;
      }
      .section-kpi {
        padding: 14px;
        border-radius: var(--radius);
        background: rgba(8, 17, 31, 0.72);
        border: 1px solid rgba(148, 163, 184, 0.12);
      }
      .section-kpi-value {
        font-family: var(--font-display);
        font-size: 28px;
        font-weight: 800;
        line-height: 1;
        color: var(--text);
      }
      .section-kpi-label {
        margin-top: 6px;
        font-family: var(--font-mono);
        font-size: 10px;
        color: var(--text-tertiary);
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      .dashboard-list {
        display: grid;
        gap: 12px;
      }
      .dashboard-list-item {
        padding: 14px 15px;
        border-radius: var(--radius);
        background: rgba(8, 17, 31, 0.68);
        border: 1px solid rgba(148, 163, 184, 0.10);
        transition: transform var(--duration-fast) ease, border-color var(--duration) ease, box-shadow var(--duration) ease;
      }
      .dashboard-list-item:hover {
        transform: translateY(-2px);
        border-color: rgba(96, 165, 250, 0.26);
        box-shadow: 0 14px 24px rgba(2, 6, 23, 0.22);
      }
      .dashboard-list-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .dashboard-list-title {
        font-size: 15px;
        font-weight: 600;
        color: var(--text);
      }
      .dashboard-list-meta {
        margin-top: 6px;
        color: var(--text-secondary);
        font-size: 12px;
      }
      .dashboard-list-detail {
        margin-top: 8px;
        color: var(--text-secondary);
        font-size: 12px;
        line-height: 1.5;
      }
      .badge-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }
      .inline-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 26px;
        padding: 0 10px;
        border-radius: 999px;
        border: 1px solid rgba(148, 163, 184, 0.14);
        background: rgba(15, 23, 42, 0.62);
        color: var(--text-secondary);
        font-family: var(--font-mono);
        font-size: 10px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }
      .inline-badge.good { color: var(--good); border-color: rgba(52, 211, 153, 0.22); background: var(--good-muted); }
      .inline-badge.warn { color: var(--warn); border-color: rgba(251, 191, 36, 0.22); background: var(--warn-muted); }
      .inline-badge.bad { color: var(--bad); border-color: rgba(251, 113, 133, 0.22); background: var(--bad-muted); }
      .inline-badge.info { color: var(--accent); border-color: rgba(96, 165, 250, 0.22); background: var(--accent-muted); }
      .tier-badge {
        min-width: 28px;
        justify-content: center;
        color: var(--text);
        border-color: transparent;
      }
      .tier-badge.tier-a { background: rgba(251, 113, 133, 0.18); color: #fecdd3; }
      .tier-badge.tier-b { background: rgba(96, 165, 250, 0.18); color: #bfdbfe; }
      .tier-badge.tier-c { background: rgba(148, 163, 184, 0.18); color: #cbd5e1; }
      .mail-preview {
        display: -webkit-box;
        margin-top: 8px;
        color: var(--text-secondary);
        font-size: 12px;
        line-height: 1.5;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .contact-health {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .contact-health-score {
        width: 52px;
        height: 52px;
        border-radius: 16px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(148, 163, 184, 0.12);
        font-family: var(--font-display);
        font-size: 20px;
        font-weight: 800;
      }
      .contact-health-score.good { color: var(--good); }
      .contact-health-score.warn { color: var(--warn); }
      .contact-health-score.bad { color: var(--bad); }
      .dashboard-actions {
        display: grid;
        gap: 10px;
      }
      .dashboard-action-item {
        padding: 12px 14px;
        border-radius: var(--radius);
        border: 1px solid rgba(148, 163, 184, 0.10);
        background: rgba(8, 17, 31, 0.72);
      }
      .dashboard-action-item strong {
        color: var(--text);
      }
      .dashboard-action-type {
        display: inline-flex;
        align-items: center;
        margin-bottom: 8px;
        font-family: var(--font-mono);
        font-size: 10px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--accent);
      }

      /* ── Skeleton loading ── */
      @keyframes shimmer {
        0% { background-position: -400px 0; }
        100% { background-position: 400px 0; }
      }
      .skeleton {
        background: linear-gradient(90deg,
          rgba(148,163,184,0.05) 25%,
          rgba(148,163,184,0.10) 50%,
          rgba(148,163,184,0.05) 75%);
        background-size: 800px 100%;
        animation: shimmer 1.8s infinite;
        border-radius: var(--radius-sm);
        color: transparent !important;
      }

      /* ── Tab switching animation ── */
      @keyframes viewFadeIn {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .view.entering {
        animation: viewFadeIn var(--duration-slow) var(--ease-out) both;
      }
    </style>
  </head>
  <body>

    <!-- ── RAIL ── -->
    <nav class="rail">
      <div class="rail-left">
        <a class="rail-brand" data-view="today">\u25C6 MAX</a>
        <span class="rail-view-title" id="view-title">TODAY</span>
      </div>
      <div class="rail-center">
        <button class="rail-tab active" data-view="today">Today</button>
        <button class="rail-tab" data-view="context">Context</button>
        <button class="rail-tab" data-view="decisions">Decisions <span class="rail-badge" id="decisions-badge"></span></button>
        <button class="rail-tab" data-view="comms">Comms</button>
        <button class="rail-tab" data-view="ops">Ops <span class="rail-badge" id="ops-badge"></span></button>
        <button class="rail-tab" data-view="people">People <span class="rail-badge sh-stakeholder-badge" id="people-badge"></span></button>
        <button class="rail-tab" data-view="system">System</button>
      </div>
      <div class="rail-right">
        <span class="work-pulse-badge" id="work-pulse-badge"></span>
        <span class="rail-status">
          <span class="status-dot" id="connection-dot"></span>
          <span id="connection-label">Ready</span>
        </span>
        <span class="rail-status">
          <span class="rail-status-label">model</span>
          <span id="model-label">gpt-4.1</span>
        </span>
        <span class="rail-status">
          <span class="rail-status-label">router</span>
          <span id="router-label">auto</span>
        </span>
        <button class="rail-icon" id="token-toggle" title="API token">\uD83D\uDD11</button>
      </div>
    </nav>

    <!-- ── TOKEN DRAWER ── -->
    <div class="token-drawer" id="token-drawer" style="display:none">
      <input id="token-input" type="password" placeholder="Paste ~/.max/api-token" style="flex:1" />
      <button id="save-token">Save</button>
      <button id="clear-token" class="ghost">Clear</button>
    </div>

    <!-- ── VIEW CONTAINER ── -->
    <div class="view-container">

      <!-- ═══ TODAY ═══ -->
      <section class="view" data-view="today">
        <div class="today-layout">
          <!-- ── Hero banner ── -->
          <div class="today-hero">
            <div class="hero-inner">
              <div class="hero-text">
                <div class="hero-brand-row">
                  <div class="hero-logo">M</div>
                  <div>
                    <div class="hero-kicker">Max · Chief of Staff</div>
                    <div class="hero-greeting" id="hero-greeting">Good morning, Jonas</div>
                  </div>
                </div>
                <div class="hero-meta">
                  <span class="hero-meta-dot"></span>
                  <span id="hero-date-label">Loading...</span>
                  <span>·</span>
                  <span id="hero-status-label">Max is running</span>
                </div>
                <div class="hero-chip-row">
                  <span class="hero-chip info" id="hero-max-status">Status · booting</span>
                  <span class="hero-chip info" id="hero-uptime-chip">Uptime · —</span>
                  <span class="hero-chip info" id="hero-model-chip">Model · —</span>
                  <span class="hero-chip info" id="hero-edge-chip">Edge · —</span>
                  <span class="hero-chip info" id="hero-refresh-chip">Last refreshed · —</span>
                </div>
              </div>
              <div class="hero-stats">
                <div class="hero-stat-card accent-card">
                  <div class="hero-stat-value val-accent" id="hero-proposals-val">—</div>
                  <div class="hero-stat-label">decisions waiting</div>
                </div>
                <div class="hero-stat-card">
                  <div class="hero-stat-value" id="hero-meetings-val">—</div>
                  <div class="hero-stat-label">meetings today</div>
                </div>
                <div class="hero-stat-card" id="hero-next-card">
                  <div class="hero-stat-value" id="hero-next-val">—</div>
                  <div class="hero-stat-label" id="hero-next-label">next meeting</div>
                </div>
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-header">
              <div>
                <h2>Executive dashboard</h2>
                <p>One polished view of meetings, mail, tasks, workflows, relationships, and actions.</p>
              </div>
              <div class="today-date" id="today-date-label">Loading today...</div>
            </div>
            <div class="today-grid">
              <div class="today-stack">
                <div class="panel dashboard-card">
                  <div class="panel-header">
                    <div>
                      <h3>Today&apos;s Calendar</h3>
                      <p>Priority-tiered meetings in Europe/Berlin with live risk context.</p>
                    </div>
                  </div>
                  <div id="today-timeline" class="timeline-blocks">
                    <div class="empty">Loading timeline...</div>
                  </div>
                </div>
                <div class="today-subgrid">
                  <div class="panel dashboard-card">
                    <div class="panel-header">
                      <div>
                        <h3>Email Highlights</h3>
                        <p>Flagged and high-importance mail that deserves boss-level attention.</p>
                      </div>
                    </div>
                    <div id="today-next-up">
                      <div class="empty">Looking for the next meeting...</div>
                    </div>
                  </div>
                  <div class="panel dashboard-card">
                    <div class="panel-header">
                      <div>
                        <h3>Workflow Status</h3>
                        <p>Scheduled workflow health, last execution, and the next automation window.</p>
                      </div>
                    </div>
                    <div id="today-overnight-activity">
                      <div class="empty">Loading overnight activity...</div>
                    </div>
                  </div>
                  <div class="panel dashboard-card">
                  <div class="panel-header">
                    <div>
                        <h3>Relationship Health</h3>
                        <p>Top contacts ranked by health score, staleness, and Compound risks.</p>
                    </div>
                  </div>
                    <div id="today-compound-risks" class="today-pulse-grid">
                      <div class="empty">Loading compound risks...</div>
                    </div>
                  </div>
                </div>
              </div>
              <div class="today-stack">
                <div class="panel dashboard-card">
                  <div class="panel-header">
                    <div>
                      <h3>Task Overview</h3>
                      <p>Today&apos;s Todoist priorities, overdue pressure, and recently completed work.</p>
                    </div>
                  </div>
                  <div id="today-briefing-replay">
                    <div class="empty">Loading briefing...</div>
                  </div>
                </div>
                <div class="panel dashboard-card">
                  <div class="panel-header">
                    <div>
                      <h3>Recent Actions</h3>
                      <p>Autonomous actions Max took recently, with fast controls to re-run core loops.</p>
                    </div>
                  </div>
                  <div id="today-workflow-triggers" class="workflow-triggers">
                    <button type="button" class="workflow-trigger" data-action="run-workflow" data-slug="morning-briefing" title="Run morning briefing workflow">
                      <span class="trigger-icon">📋</span> Run Briefing
                    </button>
                    <button type="button" class="workflow-trigger" data-action="run-workflow" data-slug="inbox-triage" title="Triage today's inbox">
                      <span class="trigger-icon">📬</span> Triage Inbox
                    </button>
                    <button type="button" class="workflow-trigger" data-action="run-workflow" data-slug="task-sync" title="Sync tasks from Todoist">
                      <span class="trigger-icon">🔄</span> Sync Tasks
                    </button>
                    <button type="button" class="workflow-trigger" data-action="run-workflow" data-slug="graph-refresh" title="Refresh Microsoft Graph data">
                      <span class="trigger-icon">📊</span> Graph Refresh
                    </button>
                  </div>
                  <div id="today-quick-actions" class="today-actions-row">
                    <div class="empty">Loading actions...</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div class="today-pulse-grid">
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h3>System pulse</h3>
                  <p>Operational summary for decisions, runtime posture, and platform readiness.</p>
                </div>
                <button id="refresh-dashboard" type="button" class="secondary">Refresh</button>
              </div>
              <div id="cos-grid" class="cos-grid" style="margin-bottom: 14px"></div>
              <div id="overview-grid" class="overview-grid"></div>
            </div>
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h3>Activity feed</h3>
                  <p>Recent movement across automation, actions, decisions, and workflow execution.</p>
                </div>
              </div>
              <div id="activity-feed" class="activity-feed">
                <div class="empty">Loading activity...</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══ CONTEXT ═══ -->
      <section class="view" data-view="context" style="display:none">
        <div class="context-layout">
          <div class="context-grid">
            <div class="context-stack">
              <div class="panel">
                <div class="panel-header">
                  <div>
                    <h2>Active workstreams</h2>
                    <p>Status and health for the work already in motion.</p>
                  </div>
                </div>
                <div id="context-workstreams" class="context-list">
                  <div class="empty">Loading workstreams...</div>
                </div>
              </div>
              <div class="panel">
                <div class="panel-header">
                  <div>
                    <h2>Tasks due today</h2>
                    <p>Todoist-linked tasks due now or already slipping.</p>
                  </div>
                </div>
                <div id="context-tasks" class="task-list">
                  <div class="empty">Loading tasks...</div>
                </div>
              </div>
              <div class="panel">
                <div class="panel-header">
                  <div>
                    <h2>Obsidian quick-link</h2>
                    <p>Open the most relevant vault note for the live context.</p>
                  </div>
                </div>
                <div id="context-note-link">
                  <div class="empty">Searching the vault index...</div>
                </div>
              </div>
            </div>
            <div class="context-stack">
              <div class="panel">
                <div class="panel-header">
                  <div>
                    <h2>At-risk commitments</h2>
                    <p>Closest deadlines. Days until due, owner contact.</p>
                  </div>
                </div>
                <div id="context-commitments" class="context-list">
                  <div class="empty">Loading commitments...</div>
                </div>
              </div>
              <div class="panel">
                <div class="panel-header">
                  <div>
                    <h2>Risk flags</h2>
                    <p>Staleness, overdue commitments, and weak signals that need attention.</p>
                  </div>
                </div>
                <div id="context-risks" class="context-list">
                  <div class="empty">Loading risk flags...</div>
                </div>
              </div>
              <div class="panel">
                <div class="panel-header">
                  <div>
                    <h2>People radar</h2>
                    <p>Top at-risk relationships from the relationship health model.</p>
                  </div>
                </div>
                <div id="context-people-radar" class="people-radar-list">
                  <div class="empty">Loading people radar...</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══ DECISIONS ═══ -->
      <section class="view" data-view="decisions" style="display:none">
        <div class="decisions-layout">
          <div class="decisions-main">
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h3>Proposals</h3>
                  <p>Pending actions Max is asking Jonas to approve or reject.</p>
                </div>
              </div>
              <div id="proposals-list" class="kanban-board"></div>
              <div style="margin-top: 18px">
                <div class="panel-header" style="padding: 0 0 8px 0">
                  <div>
                    <h3>Recent decisions</h3>
                    <p>Last 10 approvals and rejections, including execution outcomes.</p>
                  </div>
                </div>
                <div id="decision-history-list" class="decision-history-list">
                  <div class="empty">Loading recent decisions...</div>
                </div>
              </div>
            </div>
          </div>
          <div class="decisions-sidebar">
            <div class="panel detail-panel">
              <div class="panel-header">
                <div>
                  <h3>Detail</h3>
                  <p>Inspect a proposal or workflow run before deciding or debugging.</p>
                </div>
                <button id="clear-detail" type="button" class="secondary">Clear</button>
              </div>
              <div id="detail-panel" class="section-stack">
                <div class="empty">Select a proposal or workflow run to inspect the full context.</div>
              </div>
            </div>
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h3>Decision timeline</h3>
                  <p>Causal chain: event \u2192 proposal \u2192 decision \u2192 outcome.</p>
                </div>
              </div>
              <div id="timeline-list" class="timeline-list">
                <div class="empty">Loading timeline...</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══ COMMS ═══ -->
      <section class="view" data-view="comms" style="display:none">
        <div class="comms-layout">
          <div class="panel">
            <div class="panel-header">
              <div>
                <h2>Talk to Max</h2>
                <p>Use the same daemon session the TUI and Telegram talk to.</p>
              </div>
            </div>
            <div class="quick-actions">${renderQuickActionButtons()}</div>
            <div class="compose">
              <textarea id="prompt-input" placeholder="Ask Max to draft, triage, plan, or review."></textarea>
              <div class="compose-actions">
                <div class="left">
                  <button id="send-prompt" type="button">Send</button>
                  <button id="cancel-prompt" type="button" class="secondary">Cancel run</button>
                </div>
                <div class="right">
                  <button id="restart-daemon" type="button" class="warn">Restart daemon</button>
                </div>
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-header">
              <div><h3>Conversation</h3></div>
            </div>
            <div id="chat-feed" class="feed comms-feed"></div>
          </div>
        </div>
      </section>

      <!-- ═══ OPS ═══ -->
      <section class="view" data-view="ops" style="display:none">
        <div class="ops-layout">
          <div class="ops-column">
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h2>Scheduled workflows</h2>
                  <p>Enable, disable, and inspect recurring routines.</p>
                </div>
              </div>
              <div id="workflows-list" class="list"></div>
            </div>
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h2>Autopilot</h2>
                  <p>Choose how much of the chief-of-staff operating rhythm Max should carry for you.</p>
                </div>
              </div>
              <div id="autopilot-summary" class="list-item-meta" style="margin-bottom: 14px">Loading autopilot posture...</div>
              <div id="autopilot-modes" class="autopilot-grid"></div>
            </div>
          </div>
          <div class="ops-column">
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h2>Recent runs</h2>
                  <p>Workflow execution history. Click a run to inspect traces and timing.</p>
                </div>
              </div>
              <div id="runs-list" class="list" style="display:grid;gap:8px"></div>
            </div>
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h2>Active workers</h2>
                  <p>Running daemon sessions.</p>
                </div>
              </div>
              <div id="sessions-list" class="list"></div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══ PEOPLE ═══ -->
      <section class="view" data-view="people" style="display:none">
        <div class="stakeholders-layout">
          <div class="panel stakeholders-full-width">
            <div class="panel-header">
              <div>
                <h2>People radar</h2>
                <p>Top 5 relationships drifting stale or trending down.</p>
              </div>
            </div>
            <div id="people-radar-list" class="people-radar-grid">
              <div class="empty">Loading people radar...</div>
            </div>
          </div>
          <div class="panel stakeholders-full-width">
            <div class="panel-header">
              <div>
                <h2>Contacts</h2>
                <p>Health score, staleness, and account context in one list.</p>
              </div>
            </div>
            <div class="people-contact-toolbar" style="margin-bottom: 12px">
              <div id="people-filter" class="people-filter-buttons">
                <button class="secondary active" data-filter="all">All</button>
                <button class="secondary" data-filter="stale">Stale</button>
              </div>
              <select id="people-account-filter" class="people-account-filter">
                <option value="all">All accounts</option>
              </select>
            </div>
            <div class="people-contact-layout">
              <div id="sh-contacts-list" class="people-contact-list">
                <div class="empty">Loading contacts...</div>
              </div>
              <div id="people-contact-detail" class="detail-panel people-detail-panel">
                <div class="empty">Select a person to inspect the relationship signals.</div>
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-header">
              <div>
                <h2>Open commitments</h2>
                <p>Active commitments sorted by deadline. Overdue items highlighted.</p>
              </div>
            </div>
            <div class="sh-filter-bar" id="sh-commitment-filter">
              <button class="secondary active" data-filter="active">Open &amp; Overdue</button>
              <button class="secondary" data-filter="overdue">Overdue only</button>
              <button class="secondary" data-filter="all">All</button>
            </div>
            <div id="sh-commitments-list">
              <div class="empty">Loading commitments...</div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-header">
              <div>
                <h2>At-risk commitments</h2>
                <p>Past deadline or due within 48 hours.</p>
              </div>
            </div>
            <div id="sh-atrisk-list">
              <div class="empty">Loading at-risk items...</div>
            </div>
          </div>
          <div class="panel stakeholders-full-width">
            <div class="panel-header">
              <div>
                  <h2>Decisions timeline</h2>
                  <p>Recent people-facing decisions with linked contacts and accounts.</p>
                </div>
              </div>
            <div id="sh-decisions-list">
              <div class="empty">Loading decisions...</div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══ SYSTEM ═══ -->
      <section class="view" data-view="system" style="display:none">
        <div class="system-layout">
          <div class="panel">
            <div class="panel-header">
              <div>
                <h2>System controls</h2>
                <p>Steer the daemon without leaving the browser.</p>
              </div>
              <button id="reconnect-stream" type="button" class="secondary">Reconnect stream</button>
            </div>
            <div class="system-controls-grid">
              <label class="field">
                <span>Copilot model</span>
                <select id="model-select">
                  <option value="">Loading models...</option>
                </select>
                <button id="apply-model" type="button">Apply model</button>
              </label>
              <div class="field">
                <span>Auto-routing</span>
                <div id="router-summary" class="list-item-meta">Loading router status...</div>
                <div class="list-item-actions">
                  <button id="toggle-router" type="button" class="secondary">Toggle auto-routing</button>
                </div>
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-header">
              <div>
                <h2>Capabilities</h2>
                <p>Loaded tools, MCP servers, and skills.</p>
              </div>
            </div>
            <div id="capabilities-list" class="list"></div>
          </div>
          <div class="panel">
            <div class="panel-header">
              <div>
                <h3>Connection</h3>
              </div>
            </div>
            <div class="list-item-meta" style="margin-bottom:8px">
              Stream: <span id="system-stream-status">unknown</span> &nbsp;|&nbsp; Last refresh: <span id="refresh-label">Never</span>
            </div>
          </div>
        </div>
      </section>

      <div class="keyboard-shell-spacer"></div>
    </div>

    <div id="command-palette-overlay" class="command-palette-overlay" aria-hidden="true">
      <div class="command-palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div class="panel-header" style="padding: 0 0 8px 0">
          <div>
            <h3>Command palette</h3>
            <p>Search contacts, workstreams, proposals, and quick actions.</p>
          </div>
        </div>
        <input id="command-palette-input" class="cmd-input" type="text" placeholder="Type to filter…" autocomplete="off" />
        <div id="command-palette-list" class="cmd-list">
          <div class="empty">Start typing to search the dashboard.</div>
        </div>
      </div>
    </div>

    <div class="keyboard-hint-bar">
      <span class="keyboard-hint-title">Keys</span>
      <span class="hint-chip">Ctrl+K /</span>
      <span class="hint-chip">1-7 tabs</span>
      <span class="hint-chip">r refresh</span>
      <span class="hint-chip">n next prep</span>
      <span class="hint-chip">j/k proposals</span>
      <span class="hint-chip">a approve</span>
      <span class="hint-chip">Esc close</span>
    </div>

    <script>
      (function () {
        var TOKEN_KEY = 'max.dashboard.token';
        var state = {
          token: localStorage.getItem(TOKEN_KEY) || '',
          eventSource: null,
          dashboardEventSource: null,
          connectionId: '',
          pendingAssistantElement: null,
          refreshTimer: null,
          modelOptions: [],
          lastSnapshot: null,
          lastDashboardData: null,
          selectedDetail: null,
          timelineEvents: [],
          currentView: 'today',
          selectedProposalId: null,
          proposalFilter: 'all',
          proposalRejectId: null,
          peopleFilter: 'all',
          peopleAccountFilter: 'all',
          peopleData: null,
          selectedPersonId: null,
          peopleDetail: null,
          commandPaletteOpen: false,
          commandPaletteQuery: '',
          commandPaletteItems: [],
          commandPaletteIndex: 0,
          todayData: null,
          contextData: null,
          activityBuffer: [],
          expandedRunIds: {}
        };
        var VIEW_ORDER = ['today', 'context', 'decisions', 'comms', 'ops', 'people', 'system'];

        function $(id) {
          return document.getElementById(id);
        }

        function escapeHtml(value) {
          return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
        }

        function formatDate(value) {
          if (!value) {
            return 'Unknown';
          }
          var parsed = new Date(value);
          if (Number.isNaN(parsed.getTime())) {
            return String(value);
          }
          return parsed.toLocaleString();
        }

        function truncateText(value, maxLength) {
          var text = value == null ? '' : String(value);
          if (!maxLength || text.length <= maxLength) {
            return text;
          }
          return text.slice(0, Math.max(0, maxLength - 1)) + '\u2026';
        }

        function safeParseJson(value) {
          if (!value || typeof value !== 'string') {
            return null;
          }
          try {
            return JSON.parse(value);
          } catch (_err) {
            return null;
          }
        }

        function formatJsonForDisplay(value) {
          if (value === null || value === undefined) {
            return '';
          }
          if (typeof value === 'string') {
            return value;
          }
          try {
            return JSON.stringify(value, null, 2);
          } catch (_err) {
            return String(value);
          }
        }

        function getProposalPayloadRaw(proposal) {
          return proposal && (proposal.payloadJson || proposal.payload_json) ? (proposal.payloadJson || proposal.payload_json) : '';
        }

        function getProposalPayloadInfo(proposal) {
          var raw = getProposalPayloadRaw(proposal);
          if (!raw) {
            return null;
          }
          var parsed = safeParseJson(raw);
          var pretty = parsed ? formatJsonForDisplay(parsed) : raw;
          var preview = truncateText(pretty.replace(/\s+/g, ' ').trim(), 180);
          return {
            parsed: parsed,
            pretty: pretty,
            preview: preview,
            truncated: preview.length < pretty.replace(/\s+/g, ' ').trim().length
          };
        }

        function normalizeConfidenceValue(value) {
          if (typeof value === 'number' && isFinite(value)) {
            var clamped = Math.max(0, Math.min(1, value));
            return {
              label: Math.round(clamped * 100) + '%',
              tone: clamped >= 0.8 ? 'good' : clamped >= 0.6 ? 'warn' : 'bad'
            };
          }
          if (typeof value === 'string') {
            var normalized = value.trim().toLowerCase();
            if (!normalized) {
              return null;
            }
            if (normalized === 'high') {
              return { label: 'High', tone: 'good' };
            }
            if (normalized === 'medium') {
              return { label: 'Medium', tone: 'warn' };
            }
            if (normalized === 'low') {
              return { label: 'Low', tone: 'bad' };
            }
            var numeric = Number(normalized);
            if (!Number.isNaN(numeric)) {
              return normalizeConfidenceValue(numeric);
            }
          }
          return null;
        }

        function getProposalConfidenceInfo(proposal, payloadInfo) {
          var direct = proposal ? (proposal.confidence != null ? proposal.confidence : proposal.confidenceScore) : null;
          var parsed = payloadInfo && payloadInfo.parsed && typeof payloadInfo.parsed === 'object' ? payloadInfo.parsed : null;
          var nested = parsed && (
            parsed.confidence
            || parsed.confidenceScore
            || parsed.confidence_score
            || (parsed.metadata && parsed.metadata.confidence)
            || (parsed.candidate && parsed.candidate.confidence)
            || (parsed.classification && parsed.classification.confidence)
          );
          return normalizeConfidenceValue(direct != null ? direct : nested) || { label: 'Not provided', tone: 'info' };
        }

        function formatProposalEntityLabel(entity) {
          if (!entity) {
            return '';
          }
          var role = entity.entityRole ? entity.entityRole + ' \u00b7 ' : '';
          var label = entity.title || entity.summary || entity.sourceKey || entity.canonicalId || 'entity';
          return role + (entity.entityType || 'entity') + ' \u00b7 ' + label;
        }

        function getProposalEntitySummary(proposal) {
          if (!proposal || !Array.isArray(proposal.entities) || proposal.entities.length === 0) {
            if (proposal && proposal.primaryEntityId) {
              return proposal.primaryEntityId;
            }
            return 'No linked entity';
          }
          return proposal.entities.slice(0, 3).map(function (entity) {
            return formatProposalEntityLabel(entity);
          }).join(' | ');
        }

        function getProposalEntityChips(proposal) {
          if (!proposal || !Array.isArray(proposal.entities) || proposal.entities.length === 0) {
            return '';
          }
          return '<div class="proposal-entity-row">' + proposal.entities.slice(0, 4).map(function (entity) {
            return '<span class="entity-chip">' + escapeHtml(formatProposalEntityLabel(entity)) + '</span>';
          }).join('') + '</div>';
        }

        function formatProposalExecutionLabel(item) {
          if (!item) {
            return '';
          }
          if (item.decision === 'rejected') {
            return 'Not executed (rejected).';
          }
          if (item.executionStatus === 'succeeded') {
            return 'Execution succeeded.';
          }
          if (item.executionStatus === 'failed') {
            return 'Execution failed.';
          }
          return 'Execution queued or still running.';
        }

        function formatRelativeDays(days) {
          if (days === null || days === undefined) return 'No contact yet';
          if (days <= 0) return 'today';
          if (days === 1) return '1 day ago';
          return days + ' days ago';
        }

        function trendArrow(trend) {
          if (trend === 'rising') return '↑';
          if (trend === 'declining') return '↓';
          return '→';
        }

        function scoreClassForPeople(color) {
          if (color === 'red') return 'bad';
          if (color === 'yellow') return 'warn';
          return 'good';
        }

        function prettySignalLabel(key) {
          return {
            recency: 'Recency',
            frequency: 'Frequency',
            reciprocity: 'Reciprocity',
            depth: 'Depth',
            commitments: 'Commitments',
            sentiment: 'Sentiment'
          }[key] || key;
        }

        function updateConnectionState(kind, label) {
          $('connection-dot').className = 'status-dot ' + kind;
          $('connection-label').textContent = label;
          var ss = $('system-stream-status');
          if (ss) ss.textContent = label;
        }

        function authHeaders() {
          return state.token ? { Authorization: 'Bearer ' + state.token } : {};
        }

        async function apiFetch(path, options) {
          var response = await fetch(path, Object.assign({
            headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders())
          }, options || {}));

          if (response.status === 401) {
            updateConnectionState('bad', 'Unauthorized');
            throw new Error('Unauthorized. Paste the token from ~/.max/api-token.');
          }

          if (!response.ok) {
            var message = response.status + ' ' + response.statusText;
            try {
              var body = await response.json();
              if (body && body.error) {
                message = body.error;
              }
            } catch (_err) {
            }
            throw new Error(message);
          }

          return response.json();
        }

        /* ── View switching ── */
        function switchView(viewName) {
          if (viewName === state.currentView) return;
          var views = document.querySelectorAll('.view');
          for (var i = 0; i < views.length; i++) {
            views[i].style.display = 'none';
            views[i].style.animation = 'none';
          }
          var target = document.querySelector('.view[data-view="' + viewName + '"]');
          if (target) {
            target.style.display = '';
            target.style.animation = 'viewEnter var(--duration-slow) var(--ease-out) both';
          }
          var tabs = document.querySelectorAll('.rail-tab');
          for (var j = 0; j < tabs.length; j++) {
            tabs[j].className = tabs[j].getAttribute('data-view') === viewName
              ? 'rail-tab active'
              : 'rail-tab';
          }
          var titles = { today: 'TODAY', context: 'CONTEXT', decisions: 'DECISIONS', comms: 'COMMS', ops: 'OPS', people: 'PEOPLE', system: 'SYSTEM' };
          $('view-title').textContent = titles[viewName] || viewName.toUpperCase();
          state.currentView = viewName;
        }

        /* ── Chat ── */
        function appendMessage(role, title, body, meta) {
          var item = document.createElement('div');
          item.className = 'message ' + role;
          item.innerHTML =
            '<div class="message-header">' +
              '<strong>' + escapeHtml(title) + '</strong>' +
              '<span>' + escapeHtml(new Date().toLocaleTimeString()) + '</span>' +
            '</div>' +
            '<div class="message-body">' + escapeHtml(body || '') + '</div>' +
            '<div class="message-meta">' + escapeHtml(meta || '') + '</div>';
          $('chat-feed').prepend(item);
          return item;
        }

        function updatePendingAssistantMessage(text, route) {
          if (!state.pendingAssistantElement) {
            state.pendingAssistantElement = appendMessage('assistant', 'Max', '', '');
          }
          var body = state.pendingAssistantElement.querySelector('.message-body');
          body.textContent = text || '';
          var meta = state.pendingAssistantElement.querySelector('.message-meta');
          if (route) {
            meta.textContent = 'model: ' + (route.model || 'unknown')
              + (route.tier ? ' | tier: ' + route.tier : '')
              + (route.routerMode ? ' | mode: ' + route.routerMode : '');
          }
        }

        function finalizePendingAssistantMessage(text, route) {
          updatePendingAssistantMessage(text, route);
          state.pendingAssistantElement = null;
        }

        function setRefreshLabel(value) {
          var stamp = value ? new Date(value) : new Date();
          $('refresh-label').textContent = stamp.toLocaleTimeString();
        }

        function formatBerlinTime(value) {
          if (!value) return 'Unknown';
          var parsed = new Date(value);
          if (Number.isNaN(parsed.getTime())) return String(value);
          return new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Europe/Berlin',
            hour: '2-digit',
            minute: '2-digit'
          }).format(parsed);
        }

        function formatUptime(seconds) {
          if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
            return '—';
          }
          var totalMinutes = Math.floor(seconds / 60);
          var days = Math.floor(totalMinutes / 1440);
          var hours = Math.floor((totalMinutes % 1440) / 60);
          var minutes = totalMinutes % 60;
          if (days > 0) return days + 'd ' + hours + 'h';
          if (hours > 0) return hours + 'h ' + minutes + 'm';
          return Math.max(1, minutes) + 'm';
        }

        function setHeroChip(id, label, tone) {
          var chip = $(id);
          if (!chip) return;
          chip.className = 'hero-chip ' + (tone || 'info');
          chip.textContent = label;
        }

        function meetingTier(item, nextUp) {
          if (!item) return 'C';
          var score = 0;
          if (item.hasRisk) score += 2;
          if (item.externalAttendeeCount > 0) score += 1;
          if (item.attendeeCount >= 5) score += 1;
          if (typeof item.averageHealthScore === 'number' && item.averageHealthScore < 70) score += 1;
          if (nextUp && nextUp.subject === item.subject && nextUp.start === item.start) score += 2;
          if (score >= 3) return 'A';
          if (score >= 1) return 'B';
          return 'C';
        }

        function toneFromState(value) {
          if (value === 'good' || value === 'healthy' || value === 'ok') return 'good';
          if (value === 'warn' || value === 'warning') return 'warn';
          if (value === 'bad' || value === 'error' || value === 'failed') return 'bad';
          return 'info';
        }

        function updateHeroExecutiveSummary(data) {
          var workers = data && data.status && Array.isArray(data.status.workers) ? data.status.workers : [];
          var runningWorkers = workers.filter(function (worker) { return worker.status === 'running'; }).length;
          var unreadCount = data && data.today && data.today.emailSummary ? data.today.emailSummary.unreadCount : 0;
          var overdueCount = data && data.today && data.today.taskOverview ? data.today.taskOverview.overdueCount : 0;
          var edgeSession = data && data.status ? data.status.edgeSession : null;
          var statusText = runningWorkers > 0
            ? 'Max is actively running ' + runningWorkers + ' worker' + (runningWorkers === 1 ? '' : 's')
            : 'Max is live and standing by';
          if (unreadCount > 0 || overdueCount > 0) {
            statusText += ' · ' + unreadCount + ' unread / ' + overdueCount + ' overdue';
          }
          $('hero-status-label').textContent = statusText;
          setHeroChip('hero-max-status', 'Status · ' + (data && data.autopilot && data.autopilot.currentMode ? data.autopilot.currentMode : 'Live'), runningWorkers > 0 ? 'good' : 'info');
          setHeroChip('hero-uptime-chip', 'Uptime · ' + formatUptime(data && data.status ? data.status.uptimeSeconds : null), 'info');
          setHeroChip('hero-model-chip', 'Model · ' + (data && data.model && data.model.model ? data.model.model : 'unknown'), 'info');
          setHeroChip('hero-edge-chip', 'Edge · ' + (edgeSession && edgeSession.label ? edgeSession.label : 'unknown'), toneFromState(edgeSession && edgeSession.state ? edgeSession.state : 'warning'));
          setHeroChip('hero-refresh-chip', 'Last refreshed · ' + relativeTime(data && data.generatedAt ? data.generatedAt : new Date().toISOString()), 'info');
        }

        /* ── Snapshot & helpers ── */
        function createSnapshot(data) {
          var proposals = Array.isArray(data.proposals) ? data.proposals : [];
          var runs = Array.isArray(data.runs) ? data.runs : [];
          var workers = data.status && Array.isArray(data.status.workers) ? data.status.workers : [];
          return {
            pendingProposals: proposals.filter(function (proposal) { return proposal.status === 'pending'; }).length,
            activeRuns: runs.filter(function (run) { return run.status === 'running'; }).length,
            runningWorkers: workers.filter(function (worker) { return worker.status === 'running'; }).length
          };
        }

        function formatDelta(current, previous, noun) {
          if (previous === null || previous === undefined) {
            return current + ' ' + noun;
          }
          var delta = current - previous;
          if (delta === 0) {
            return current + ' ' + noun;
          }
          return current + ' ' + noun + ' (' + (delta > 0 ? '+' : '') + delta + ')';
        }

        function proposalLane(proposal) {
          var haystack = [proposal.kind || '', proposal.action || '', proposal.title || '', proposal.summary || ''].join(' ').toLowerCase();
          if (proposal.status === 'pending') {
            return 'decision';
          }
          if (haystack.includes('email') || proposal.kind === 'email') {
            return 'communication';
          }
          if (haystack.includes('task') || proposal.kind === 'todoist') {
            return 'follow-through';
          }
          return 'asset';
        }

        function summarizeProposal(proposal) {
          var title = proposal.title || ('Proposal #' + proposal.id);
          var summary = proposal.summary || '';
          return title + (summary ? ' \\u2014 ' + summary : '');
        }

        function formatTimeOnly(value) {
          if (!value) return 'Unknown';
          var parsed = new Date(value);
          if (Number.isNaN(parsed.getTime())) return String(value);
          return parsed.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        }

        function formatCountdown(minutesUntil) {
          if (typeof minutesUntil !== 'number' || Number.isNaN(minutesUntil)) return 'Unknown';
          if (minutesUntil <= 0) return 'Now';
          if (minutesUntil < 60) return 'in ' + minutesUntil + 'm';
          var hours = Math.floor(minutesUntil / 60);
          var minutes = minutesUntil % 60;
          return minutes > 0 ? ('in ' + hours + 'h ' + minutes + 'm') : ('in ' + hours + 'h');
        }

        function scoreClass(score) {
          if (typeof score !== 'number') return 'info';
          if (score >= 80) return 'good';
          if (score >= 60) return 'warn';
          return 'bad';
        }

        function severityClass(severity) {
          if (severity === 'bad') return 'bad';
          if (severity === 'warn') return 'warn';
          if (severity === 'good') return 'good';
          return 'info';
        }

        function renderWorkPulseBadge(workPulse) {
          var badge = $('work-pulse-badge');
          if (!badge) {
            return;
          }
          if (!workPulse || typeof workPulse.score !== 'number') {
            badge.className = 'work-pulse-badge';
            badge.textContent = '';
            return;
          }
          var color = workPulse.color || 'yellow';
          var arrow = workPulse.trendArrow || '→';
          badge.className = 'work-pulse-badge ' + color;
          badge.textContent = 'Pulse ' + Math.round(workPulse.score) + ' ' + arrow;
        }

        /* ── Hero banner helpers ── */
        function initHeroGreeting() {
          var hour = new Date().getHours();
          var greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
          var el = $('hero-greeting');
          if (el) el.textContent = greeting + ', Jonas';
          var dateEl = $('hero-date-label');
          if (dateEl) {
            var now = new Date();
            var day = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
            dateEl.textContent = day;
          }
        }

        function updateHeroFromToday(today) {
          var timeline = today && Array.isArray(today.timeline) ? today.timeline : null;
          var nextUp = today && today.nextUp ? today.nextUp : null;

          var meetingsEl = $('hero-meetings-val');
          if (meetingsEl && timeline !== null) {
            meetingsEl.textContent = String(timeline.length);
          }

          var nextValEl = $('hero-next-val');
          var nextLabelEl = $('hero-next-label');
          var nextCard = $('hero-next-card');
          if (nextValEl && nextUp) {
            var mins = typeof nextUp.minutesUntil === 'number' ? nextUp.minutesUntil : null;
            if (mins !== null) {
              if (mins <= 0) {
                nextValEl.textContent = 'now';
                nextValEl.className = 'hero-stat-value val-bad';
              } else if (mins < 60) {
                nextValEl.textContent = mins + 'm';
                nextValEl.className = 'hero-stat-value' + (mins <= 15 ? ' val-bad' : mins <= 30 ? ' val-warn' : ' val-accent');
              } else {
                var hrs = Math.floor(mins / 60);
                var rem = mins % 60;
                nextValEl.textContent = hrs + 'h' + (rem > 0 ? rem + 'm' : '');
                nextValEl.className = 'hero-stat-value';
              }
              if (nextLabelEl) nextLabelEl.textContent = nextUp.subject ? nextUp.subject.slice(0, 22) : 'next meeting';
              if (nextCard) nextCard.classList.add('accent-card');
            }
          } else if (nextValEl) {
            nextValEl.textContent = '\u2014';
            nextValEl.className = 'hero-stat-value';
            if (nextLabelEl) nextLabelEl.textContent = 'no meetings';
            if (nextCard) nextCard.classList.remove('accent-card');
          }
        }

        function updateHeroProposals(proposals) {
          var proposalsEl = $('hero-proposals-val');
          if (!proposalsEl) return;
          var pending = Array.isArray(proposals)
            ? proposals.filter(function(p) { return p.status === 'pending'; }).length
            : (typeof proposals === 'number' ? proposals : 0);
          proposalsEl.textContent = String(pending);
          proposalsEl.className = 'hero-stat-value' + (pending > 0 ? ' val-accent' : '');
          document.title = pending > 0
            ? 'Max Dashboard \u00b7 ' + pending + ' proposal' + (pending === 1 ? '' : 's') + ' pending'
            : 'Max Dashboard';
        }

        function renderTodayData(today) {
          state.todayData = today || null;
          $('today-date-label').textContent = today && today.dateLabel ? today.dateLabel : 'Today';
          updateHeroFromToday(today);
          renderWorkPulseBadge(today && today.workPulse ? today.workPulse : null);
          var data = state.lastDashboardData || {};
          var nextUp = today && today.nextUp ? today.nextUp : null;
          var timeline = today && Array.isArray(today.timeline) ? today.timeline : [];
          $('today-timeline').innerHTML = timeline.length > 0
            ? '<div class="dashboard-list">' + timeline.map(function (item) {
                var tier = meetingTier(item, nextUp).toLowerCase();
                var healthClass = scoreClass(item.averageHealthScore);
                var attendeeSummary = String(item.attendeeCount || 0) + ' attendees'
                  + (item.externalAttendeeCount > 0 ? ' · ' + item.externalAttendeeCount + ' external' : '')
                  + (item.location ? ' · ' + item.location : '');
                var riskBadges = Array.isArray(item.riskMessages) && item.riskMessages.length > 0
                  ? '<div class="badge-row">' + item.riskMessages.slice(0, 2).map(function (message) {
                      return '<span class="inline-badge bad">' + escapeHtml(message) + '</span>';
                    }).join('') + '</div>'
                  : '';
                var attendeeBadges = Array.isArray(item.attendees) && item.attendees.length > 0
                  ? '<div class="badge-row">' + item.attendees.slice(0, 4).map(function (attendee) {
                      var label = attendee.name + (typeof attendee.healthScore === 'number' ? ' · ' + Math.round(attendee.healthScore) : '');
                      return '<span class="inline-badge ' + scoreClass(attendee.healthScore) + '">' + escapeHtml(label) + '</span>';
                    }).join('') + '</div>'
                  : '';
                return '' +
                  '<div class="dashboard-list-item">' +
                    '<div class="dashboard-list-head">' +
                      '<div>' +
                        '<div class="dashboard-list-title">' + escapeHtml(item.subject || '(No subject)') + '</div>' +
                        '<div class="dashboard-list-meta">' + escapeHtml(formatBerlinTime(item.start) + ' Berlin · ' + attendeeSummary) + '</div>' +
                      '</div>' +
                      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end">' +
                        '<span class="inline-badge tier-badge tier-' + tier + '">Tier ' + tier.toUpperCase() + '</span>' +
                        '<span class="inline-badge ' + healthClass + '">Health ' + escapeHtml(typeof item.averageHealthScore === 'number' ? String(Math.round(item.averageHealthScore)) : '—') + '</span>' +
                      '</div>' +
                    '</div>' +
                    attendeeBadges +
                    riskBadges +
                    (item.teamsLink ? '<div class="dashboard-list-detail"><a href="' + escapeHtml(item.teamsLink) + '" target="_blank" rel="noreferrer">Open Teams meeting</a></div>' : '') +
                  '</div>';
              }).join('') + '</div>'
            : '<div class="empty">No meetings found in today&apos;s cache.</div>';

          var emailSummary = today && today.emailSummary ? today.emailSummary : null;
          var emailHighlights = emailSummary && Array.isArray(emailSummary.highlights) ? emailSummary.highlights : [];
          $('today-next-up').innerHTML = emailSummary
            ? '<div class="section-kpis">' +
                '<div class="section-kpi"><div class="section-kpi-value">' + escapeHtml(String(emailSummary.flaggedCount || 0)) + '</div><div class="section-kpi-label">flagged</div></div>' +
                '<div class="section-kpi"><div class="section-kpi-value">' + escapeHtml(String(emailSummary.unreadCount || 0)) + '</div><div class="section-kpi-label">unread</div></div>' +
                '<div class="section-kpi"><div class="section-kpi-value">' + escapeHtml(String(emailSummary.highImportanceCount || 0)) + '</div><div class="section-kpi-label">high importance</div></div>' +
              '</div>' +
              (emailHighlights.length > 0
                ? '<div class="dashboard-list">' + emailHighlights.map(function (mail) {
                    var badges = [];
                    if (mail.isFlagged) badges.push('<span class="inline-badge bad">🚩 flagged</span>');
                    if (mail.isUnread) badges.push('<span class="inline-badge warn">unread</span>');
                    if (mail.isHighImportance) badges.push('<span class="inline-badge info">high importance</span>');
                    return '' +
                      '<div class="dashboard-list-item">' +
                        '<div class="dashboard-list-head">' +
                          '<div>' +
                            '<div class="dashboard-list-title">' + escapeHtml(mail.subject) + '</div>' +
                            '<div class="dashboard-list-meta">' + escapeHtml(mail.sender) + ' · ' + escapeHtml(relativeTime(mail.receivedAt)) + '</div>' +
                          '</div>' +
                        '</div>' +
                        (badges.length > 0 ? '<div class="badge-row">' + badges.join('') + '</div>' : '') +
                        (mail.preview ? '<div class="mail-preview">' + escapeHtml(mail.preview) + '</div>' : '') +
                      '</div>';
                  }).join('') + '</div>'
                : '<div class="empty">No priority email is cached right now.</div>')
            : '<div class="empty">Email cache is empty. Run Graph Refresh to load Outlook highlights.</div>';

          var workflows = Array.isArray(data.workflows) ? data.workflows : [];
          var runs = Array.isArray(data.runs) ? data.runs : [];
          var runByWorkflow = {};
          runs.forEach(function (run) {
            if (!runByWorkflow[run.workflowSlug]) {
              runByWorkflow[run.workflowSlug] = run;
            }
          });
          var enabledWorkflows = workflows.filter(function (workflow) { return workflow.enabled; });
          $('today-overnight-activity').innerHTML = enabledWorkflows.length > 0
            ? '<div class="dashboard-list">' + enabledWorkflows.slice(0, 5).map(function (workflow) {
                var latestRun = runByWorkflow[workflow.slug];
                var latestStatus = latestRun ? latestRun.status : 'scheduled';
                var tone = latestStatus === 'completed' ? 'good'
                  : latestStatus === 'failed' ? 'bad'
                  : latestStatus === 'running' ? 'warn'
                  : 'info';
                return '' +
                  '<div class="dashboard-list-item">' +
                    '<div class="dashboard-list-head">' +
                      '<div>' +
                        '<div class="dashboard-list-title">' + escapeHtml(workflow.slug) + '</div>' +
                        '<div class="dashboard-list-meta">' + escapeHtml(workflow.description || 'Scheduled workflow') + '</div>' +
                      '</div>' +
                      '<span class="inline-badge ' + tone + '">' + escapeHtml(latestStatus) + '</span>' +
                    '</div>' +
                    '<div class="dashboard-list-detail">Last run · ' + escapeHtml(latestRun ? relativeTime(latestRun.completedAt || latestRun.startedAt || latestRun.createdAt) : 'not yet') + '</div>' +
                    '<div class="dashboard-list-detail">Next run · ' + escapeHtml(workflow.nextRunAt ? formatDate(workflow.nextRunAt) : 'not scheduled') + '</div>' +
                  '</div>';
              }).join('') + '</div>'
            : '<div class="empty">No scheduled workflows are enabled.</div>';

          var people = data && data.people && Array.isArray(data.people.radar) && data.people.radar.length > 0
            ? data.people.radar
            : data && data.context && Array.isArray(data.context.peopleRadar)
              ? data.context.peopleRadar
              : [];
          $('today-compound-risks').innerHTML = people.length > 0
            ? '<div class="dashboard-list">' + people.slice(0, 5).map(function (person) {
                var score = typeof person.healthScore === 'number' ? Math.round(person.healthScore) : null;
                var scoreTone = scoreClass(score);
                var staleLabel = typeof person.daysSinceLastInteraction === 'number'
                  ? person.daysSinceLastInteraction + 'd since last touch'
                  : 'No recent interaction';
                return '' +
                  '<div class="dashboard-list-item">' +
                    '<div class="contact-health">' +
                      '<div class="contact-health-score ' + scoreTone + '">' + escapeHtml(score !== null ? String(score) : '—') + '</div>' +
                      '<div style="flex:1">' +
                        '<div class="dashboard-list-head">' +
                          '<div>' +
                            '<div class="dashboard-list-title">' + escapeHtml(person.name) + '</div>' +
                            '<div class="dashboard-list-meta">' + escapeHtml(person.accountName || person.email || 'Relationship') + '</div>' +
                          '</div>' +
                          '<span class="inline-badge ' + toneFromState(person.statusColor) + '">' + escapeHtml(person.status || 'watch') + '</span>' +
                        '</div>' +
                        '<div class="dashboard-list-detail">' + escapeHtml(staleLabel) + ' · ' + escapeHtml(String(person.openCommitments || 0)) + ' open commitments</div>' +
                      '</div>' +
                    '</div>' +
                  '</div>';
              }).join('') + '</div>'
            : '<div class="empty">Relationship signals will appear once contact health is synced.</div>';

          var taskOverview = today && today.taskOverview ? today.taskOverview : null;
          var topTasks = taskOverview && Array.isArray(taskOverview.topTasks) ? taskOverview.topTasks : [];
          var recentDone = taskOverview && Array.isArray(taskOverview.recentlyCompleted) ? taskOverview.recentlyCompleted : [];
          $('today-briefing-replay').innerHTML = taskOverview
            ? '<div class="section-kpis">' +
                '<div class="section-kpi"><div class="section-kpi-value">' + escapeHtml(String(taskOverview.todayCount || 0)) + '</div><div class="section-kpi-label">due today</div></div>' +
                '<div class="section-kpi"><div class="section-kpi-value">' + escapeHtml(String(taskOverview.overdueCount || 0)) + '</div><div class="section-kpi-label">overdue</div></div>' +
                '<div class="section-kpi"><div class="section-kpi-value">' + escapeHtml(String(recentDone.length || 0)) + '</div><div class="section-kpi-label">recently done</div></div>' +
              '</div>' +
              '<div class="dashboard-list">' +
                (topTasks.length > 0
                  ? topTasks.map(function (task) {
                      var tone = task.group === 'overdue' ? 'bad' : task.group === 'today' ? 'warn' : 'info';
                      return '' +
                        '<div class="dashboard-list-item">' +
                          '<div class="dashboard-list-head">' +
                            '<div>' +
                              '<div class="dashboard-list-title">' + escapeHtml(task.title) + '</div>' +
                              '<div class="dashboard-list-meta">' + escapeHtml(task.dueDate || 'No due date') + '</div>' +
                            '</div>' +
                            '<span class="inline-badge ' + tone + '">' + escapeHtml(task.group) + '</span>' +
                          '</div>' +
                          '<div class="badge-row"><span class="inline-badge info">priority ' + escapeHtml(String(task.priorityScore || task.priority || 1)) + '</span><span class="inline-badge ' + tone + '">' + escapeHtml(String(task.priorityBand || 'normal')) + '</span></div>' +
                        '</div>';
                    }).join('')
                  : '<div class="empty">No active tasks are currently due.</div>') +
              '</div>' +
              (recentDone.length > 0
                ? '<div class="badge-row" style="margin-top:14px">' + recentDone.map(function (task) {
                    var label = task.title + (task.completedAt ? ' · ' + relativeTime(task.completedAt) : '');
                    return '<span class="inline-badge good">' + escapeHtml(label) + '</span>';
                  }).join('') + '</div>'
                : '')
            : '<div class="empty">No task overview is available yet.</div>';

          var recentActions = Array.isArray(data.recentActions) ? data.recentActions : [];
          $('today-quick-actions').innerHTML = recentActions.length > 0
            ? '<div class="dashboard-actions">' + recentActions.map(function (action) {
                return '' +
                  '<div class="dashboard-action-item">' +
                    '<div class="dashboard-action-type">' + escapeHtml(String(action.event || 'action').replace(/_/g, ' ')) + '</div>' +
                    '<strong>' + escapeHtml(action.title || 'Autonomous action') + '</strong>' +
                    (action.detail ? '<div class="dashboard-list-detail">' + escapeHtml(action.detail) + '</div>' : '') +
                    '<div class="dashboard-list-meta">' + escapeHtml(relativeTime(action.timestamp)) + '</div>' +
                  '</div>';
              }).join('') + '</div>'
            : '<div class="empty">No autonomous actions have been logged yet.</div>';
        }

        function renderContextData(context) {
          state.contextData = context || null;
          var workstreams = context && Array.isArray(context.workstreams) ? context.workstreams : [];
          $('context-workstreams').innerHTML = workstreams.length > 0
            ? workstreams.map(function (workstream) {
                return '' +
                  '<div class="context-item">' +
                    '<div class="context-item-header">' +
                      '<div class="context-item-title">' + escapeHtml(workstream.name || 'Workstream') + '</div>' +
                      '<span class="score-pill ' + scoreClass((workstream.healthScore || 0) * 10) + '">' + escapeHtml(String(workstream.healthScore)) + '</span>' +
                    '</div>' +
                    '<div class="context-item-meta">' + escapeHtml(workstream.status || 'unknown') +
                      (workstream.accountName ? ' \\u00b7 ' + escapeHtml(workstream.accountName) : '') +
                      (workstream.deadline ? ' \\u00b7 due ' + escapeHtml(workstream.deadline) : '') +
                      (workstream.trend ? ' \\u00b7 ' + escapeHtml(workstream.trend) : '') +
                    '</div>' +
                    '<div class="context-item-meta trend-sparkline" style="margin-top:8px">' + escapeHtml(workstream.trendSparkline || '▁') +
                      ' \\u00b7 30d trend' +
                    '</div>' +
                  '</div>';
              }).join('')
            : '<div class="empty">No active workstreams tracked yet.</div>';

          var tasks = context && Array.isArray(context.tasksDueToday) ? context.tasksDueToday : [];
          $('context-tasks').innerHTML = tasks.length > 0
            ? tasks.map(function (task) {
                return '' +
                  '<div class="task-item ' + escapeHtml(task.group || 'upcoming') + '">' +
                    '<div class="context-item-header">' +
                      '<div class="context-item-title">' + escapeHtml(task.title || 'Task') + '</div>' +
                      '<span class="tiny-chip">' + escapeHtml(String(task.priorityBand || 'normal').toUpperCase()) + ' · P=' + escapeHtml(String(task.priorityScore || task.priority || 1)) + '</span>' +
                    '</div>' +
                    '<div class="context-item-meta">' + escapeHtml(task.group || 'upcoming') + (task.dueDate ? ' \\u00b7 ' + escapeHtml(task.dueDate) : '') + '</div>' +
                  '</div>';
              }).join('')
            : '<div class="empty">Nothing due today.</div>';

          var risks = context && Array.isArray(context.riskFlags) ? context.riskFlags : [];
          $('context-risks').innerHTML = risks.length > 0
            ? risks.map(function (risk) {
                return '<div class="context-item"><span class="severity-pill ' + severityClass(risk.severity) + '">' + escapeHtml(risk.label) + '</span></div>';
              }).join('')
            : '<div class="empty">No elevated risks right now.</div>';

          var commitments = context && Array.isArray(context.atRiskCommitments) ? context.atRiskCommitments : [];
          $('context-commitments').innerHTML = commitments.length > 0
            ? commitments.map(function (c) {
                var daysLabel = c.daysUntil <= 0
                  ? '<span class="countdown-days overdue">' + Math.abs(c.daysUntil) + 'd overdue</span>'
                  : c.daysUntil <= 3
                    ? '<span class="countdown-days urgent">' + c.daysUntil + 'd left</span>'
                    : '<span class="countdown-days">' + c.daysUntil + 'd left</span>';
                var contactLink = c.contactEmail
                  ? '<a href="mailto:' + escapeHtml(c.contactEmail) + '">' + escapeHtml(c.contactName || 'Contact') + '</a>'
                  : (c.contactName ? escapeHtml(c.contactName) : '');
                return '' +
                  '<div class="commitment-card">' +
                    '<div class="commitment-header">' +
                      daysLabel +
                      '<div class="commitment-deadline">' + escapeHtml(c.deadline) + '</div>' +
                    '</div>' +
                    '<div class="commitment-text">' + escapeHtml(c.commitment) + '</div>' +
                    (contactLink ? '<div class="commitment-owner">' + contactLink + '</div>' : '') +
                  '</div>';
              }).join('')
            : '<div class="empty">No at-risk commitments right now.</div>';

          var people = context && Array.isArray(context.peopleRadar) ? context.peopleRadar : [];
          $('context-people-radar').innerHTML = people.length > 0
            ? people.map(function (person) {
                var daysLabel = typeof person.daysSinceLastInteraction === 'number'
                  ? (person.daysSinceLastInteraction + 'd since contact')
                  : 'No recent interaction';
                var noteLink = person.noteUri
                  ? '<a href="' + escapeHtml(person.noteUri) + '" target="_blank" rel="noreferrer">Open note</a>'
                  : '';
                return '' +
                  '<div class="people-radar-card">' +
                    '<div class="people-radar-item">' +
                      '<div class="people-name">' + escapeHtml(person.name || 'Contact') + '</div>' +
                      '<span class="score-pill ' + severityClass(person.status === 'at-risk' ? 'bad' : person.status === 'watch' ? 'warn' : 'good') + '">' + escapeHtml(person.status) + '</span>' +
                    '</div>' +
                    '<div class="people-meta">' + escapeHtml(daysLabel) + (typeof person.healthScore === 'number' ? (' \\u00b7 health ' + escapeHtml(String(Math.round(person.healthScore)))) : '') + '</div>' +
                    (noteLink ? '<div class="timeline-meta" style="margin-top:8px">' + noteLink + '</div>' : '') +
                  '</div>';
              }).join('')
            : '<div class="empty">People radar is clear.</div>';

          var note = context ? context.obsidianQuickLink : null;
          $('context-note-link').innerHTML = note
            ? '<div class="note-link-card">' +
                '<div class="note-link-header">' +
                  '<div class="note-link-title">' + escapeHtml(note.title || 'Vault note') + '</div>' +
                  (note.uri ? '<a href="' + escapeHtml(note.uri) + '" target="_blank" rel="noreferrer">Open in Obsidian</a>' : '') +
                '</div>' +
                '<div class="note-link-reason">' + escapeHtml(note.reason || 'Most relevant note.') + '</div>' +
                (Array.isArray(note.recent) && note.recent.length > 0
                  ? '<div class="briefing-sections" style="margin-top:12px">' + note.recent.map(function (recent) {
                      return '<div class="context-item"><div class="note-link-title">' + escapeHtml(recent.title) + '</div>' +
                        (recent.uri ? '<div class="timeline-meta"><a href="' + escapeHtml(recent.uri) + '" target="_blank" rel="noreferrer">Open</a></div>' : '') +
                      '</div>';
                    }).join('') + '</div>'
                  : '') +
              '</div>'
            : '<div class="empty">No relevant Obsidian note found yet.</div>';
        }

        function applyLivePayload(payload) {
          if (!payload || typeof payload !== 'object') {
            return;
          }
          var pulseData = Object.assign({}, state.lastDashboardData || {}, payload);
          updateHeroExecutiveSummary(pulseData);
          if (pulseData.proposals || pulseData.runs || pulseData.workflows) {
            renderChiefOfStaffView(pulseData);
            renderOverview(pulseData);
            state.lastDashboardData = pulseData;
          }
          if (payload.today) {
            renderTodayData(payload.today);
          }
          if (payload.context) {
            renderContextData(payload.context);
          }
          if (payload.people) {
            renderPeoplePanel(payload.people);
          }
          if (Array.isArray(payload.proposals)) {
            renderProposals(payload.proposals);
            var pendingCount = payload.proposals.filter(function (proposal) { return proposal.status === 'pending'; }).length;
            $('decisions-badge').textContent = pendingCount > 0 ? String(pendingCount) : '';
            updateHeroProposals(payload.proposals);
          }
          if (Array.isArray(payload.decisionHistory)) {
            renderDecisionHistory(payload.decisionHistory);
          }
          if (Array.isArray(payload.runs)) {
            renderRuns(payload.runs);
            var opsEl = $('ops-badge');
            if (opsEl) {
              var failedCount = payload.runs.filter(function (run) { return run.status === 'failed'; }).length;
              opsEl.textContent = failedCount > 0 ? String(failedCount) : '';
            }
            // Push the most recent run as a live activity event
            var latestRun = payload.runs[0];
            if (latestRun) {
              pushActivityEvent({
                timestamp: latestRun.completedAt || latestRun.startedAt || latestRun.createdAt || new Date().toISOString(),
                kind: 'workflow',
                event: latestRun.status === 'failed' ? 'failed' : latestRun.status === 'completed' ? 'completed' : 'started',
                title: latestRun.workflowSlug || 'workflow',
                detail: latestRun.errorMessage || latestRun.resultSummary || latestRun.triggerKind + ' run',
                refKind: 'run',
                refId: latestRun.id
              });
            }
          }
          if (Array.isArray(pulseData.recentActions) && pulseData.recentActions.length > 0) {
            renderActivityFeed(pulseData.recentActions);
          }
          if (Array.isArray(payload.workflows)) {
            renderWorkflows(payload.workflows);
          }
          if (state.selectedPersonId && payload.people) {
            loadPersonDetail(state.selectedPersonId);
          }
        }

        /* ── Render: Pulse ── */
        function renderChiefOfStaffView(data) {
          var proposals = Array.isArray(data.proposals) ? data.proposals : [];
          var runs = Array.isArray(data.runs) ? data.runs : [];
          var workflows = Array.isArray(data.workflows) ? data.workflows : [];
          var workers = data.status && Array.isArray(data.status.workers) ? data.status.workers : [];
          var pendingProposals = proposals.filter(function (proposal) { return proposal.status === 'pending'; });
          var failedRuns = runs.filter(function (run) { return run.status === 'failed'; });
          var opsEl = $('ops-badge');
          if (opsEl) { opsEl.textContent = failedRuns.length > 0 ? String(failedRuns.length) : ''; }
          var enabledWorkflows = workflows.filter(function (workflow) { return workflow.enabled; });
          var nextWorkflow = enabledWorkflows
            .filter(function (workflow) { return !!workflow.nextRunAt; })
            .sort(function (a, b) { return new Date(a.nextRunAt).getTime() - new Date(b.nextRunAt).getTime(); })[0];
          var decisionQueue = pendingProposals.slice(0, 3);
          var followThrough = proposals
            .filter(function (proposal) { return proposalLane(proposal) === 'follow-through'; })
            .slice(0, 3);
          var communication = proposals
            .filter(function (proposal) { return proposalLane(proposal) === 'communication'; })
            .slice(0, 3);
          var snapshot = createSnapshot(data);
          var previous = state.lastSnapshot;

          var pulseLines = [
            formatDelta(snapshot.pendingProposals, previous ? previous.pendingProposals : null, 'decisions waiting'),
            formatDelta(snapshot.activeRuns, previous ? previous.activeRuns : null, 'runs active'),
            formatDelta(snapshot.runningWorkers, previous ? previous.runningWorkers : null, 'workers running')
          ];
          if (failedRuns.length > 0) {
            pulseLines.push(failedRuns.length + ' recent run' + (failedRuns.length === 1 ? '' : 's') + ' failed');
          } else {
            pulseLines.push('No failed workflow runs in the current window');
          }

          var nextMoment = nextWorkflow
            ? (nextWorkflow.slug + ' at ' + formatDate(nextWorkflow.nextRunAt))
            : (decisionQueue[0] ? summarizeProposal(decisionQueue[0]) : 'No imminent scheduled workflow or pending decision');

          $('cos-grid').innerHTML = [
            {
              title: 'Executive pulse',
              body: pulseLines.join('\\n')
            },
            {
              title: 'Next executive moment',
              body: nextMoment
            },
            {
              title: 'Decision queue',
              body: decisionQueue.length > 0
                ? decisionQueue.map(function (proposal) { return '\\u2022 ' + summarizeProposal(proposal); }).join('\\n')
                : 'No pending decisions are waiting in the proposal queue.'
            },
            {
              title: 'Follow-through at risk',
              body: followThrough.length > 0
                ? followThrough.map(function (proposal) { return '\\u2022 ' + summarizeProposal(proposal); }).join('\\n')
                : 'No task-shaped follow-through items are currently stacked up.'
            },
            {
              title: 'Communication pressure',
              body: communication.length > 0
                ? communication.map(function (proposal) { return '\\u2022 ' + summarizeProposal(proposal); }).join('\\n')
                : 'No explicit communication proposals are waiting right now.'
            },
            {
              title: 'Operating rhythm',
              body: enabledWorkflows.length > 0
                ? enabledWorkflows.slice(0, 4).map(function (workflow) {
                    return '\\u2022 ' + workflow.slug + (workflow.nextRunAt ? ' \\u2192 ' + formatDate(workflow.nextRunAt) : '');
                  }).join('\\n')
                : 'No recurring workflows are enabled.'
            }
          ].map(function (card) {
            return '<div class="cos-card"><h3>' + escapeHtml(card.title) + '</h3><p>' + escapeHtml(card.body) + '</p></div>';
          }).join('');

          state.lastSnapshot = snapshot;
        }

        function renderOverview(data) {
          var workflows = Array.isArray(data.workflows) ? data.workflows : [];
          var proposals = Array.isArray(data.proposals) ? data.proposals : [];
          var runs = Array.isArray(data.runs) ? data.runs : [];
          var workers = data.status && Array.isArray(data.status.workers) ? data.status.workers : [];
          var enabledWorkflows = workflows.filter(function (workflow) { return workflow.enabled; }).length;
          var pendingProposals = proposals.filter(function (proposal) { return proposal.status === 'pending'; }).length;
          var runningWorkers = workers.filter(function (worker) { return worker.status === 'running'; }).length;
          var runningRuns = runs.filter(function (run) { return run.status === 'running'; }).length;

          $('overview-grid').innerHTML = [
            { label: 'Pending proposals', value: pendingProposals },
            { label: 'Enabled workflows', value: enabledWorkflows },
            { label: 'Workers running', value: runningWorkers },
            { label: 'Recent runs active', value: runningRuns },
            { label: 'Skills loaded', value: (data.skills || []).length },
            { label: 'MCP servers', value: data.mcp ? data.mcp.count : 0 }
          ].map(function (metric) {
            return '<div class="card"><div class="metric">' + escapeHtml(metric.value) + '</div><div class="metric-label">' + escapeHtml(metric.label) + '</div></div>';
          }).join('');
        }

        /* ── Render: Ops ── */
        function renderWorkflows(workflows) {
          if (!Array.isArray(workflows) || workflows.length === 0) {
            $('workflows-list').innerHTML = '<div class="empty">No scheduled workflows found.</div>';
            return;
          }

          $('workflows-list').innerHTML = workflows.map(function (workflow) {
            var schedule = workflow.scheduleKind === 'daily'
              ? 'Daily at ' + String(workflow.hour || 0).padStart(2, '0') + ':' + String(workflow.minute || 0).padStart(2, '0')
              : 'Every ' + (workflow.intervalMinutes || 0) + ' min';
            var activeWindow = workflow.activeStartHour !== null && workflow.activeEndHour !== null
              ? ' | active ' + String(workflow.activeStartHour).padStart(2, '0') + ':00-' + String(workflow.activeEndHour).padStart(2, '0') + ':00'
              : '';
            return '' +
              '<div class="list-item">' +
                '<div class="list-item-header">' +
                  '<div><div class="list-item-title">' + escapeHtml(workflow.slug) + '</div>' +
                  '<div class="list-item-meta">' + escapeHtml(schedule + activeWindow) + '</div></div>' +
                  '<div class="list-item-meta">' + escapeHtml(workflow.enabled ? 'Enabled' : 'Disabled') + '</div>' +
                '</div>' +
                '<div class="list-item-summary">' + escapeHtml(workflow.description || '') + '</div>' +
                '<div class="list-item-meta" style="margin-top: 8px">Next run: ' + escapeHtml(formatDate(workflow.nextRunAt)) + '</div>' +
                '<div class="list-item-actions">' +
                  '<button type="button" class="good" data-action="run-workflow" data-slug="' + escapeHtml(workflow.slug) + '">Run now</button>' +
                  '<button type="button" class="' + (workflow.enabled ? 'secondary' : 'good') + '" data-action="toggle-workflow" data-slug="' + escapeHtml(workflow.slug) + '" data-enabled="' + escapeHtml(String(!workflow.enabled)) + '">' + (workflow.enabled ? 'Disable' : 'Enable') + '</button>' +
                '</div>' +
              '</div>';
          }).join('');
        }

        /* ── Render: Decisions ── */
        function getFilteredProposals(proposals) {
          var filtered = Array.isArray(proposals)
            ? proposals.filter(function (proposal) { return proposal.status === 'pending'; })
            : [];
          filtered.sort(function (a, b) {
            return new Date(b.createdAt || b.created_at || 0).getTime() - new Date(a.createdAt || a.created_at || 0).getTime();
          });
          return filtered;
        }

        function renderDecisionHistory(items) {
          var el = $('decision-history-list');
          if (!Array.isArray(items) || items.length === 0) {
            el.innerHTML = '<div class="empty">No recent decisions yet.</div>';
            return;
          }
          el.innerHTML = items.map(function (item) {
            var decisionTone = item.decision === 'approved' ? 'good' : 'bad';
            var executionTone = item.executionStatus === 'succeeded'
              ? 'good'
              : item.executionStatus === 'failed'
                ? 'bad'
                : item.executionStatus === 'queued'
                  ? 'warn'
                  : 'info';
            var metaChips = [
              item.kind ? '<span class="entity-chip">' + escapeHtml(item.kind) + '</span>' : '',
              item.sourceWorkflow ? '<span class="entity-chip">via ' + escapeHtml(item.sourceWorkflow) + '</span>' : ''
            ].filter(Boolean).join('');
            var entityChips = Array.isArray(item.entityContext) && item.entityContext.length > 0
              ? '<div class="decision-history-meta">' + item.entityContext.slice(0, 3).map(function (label) {
                  return '<span class="entity-chip">' + escapeHtml(label) + '</span>';
                }).join('') + '</div>'
              : '';
            return '' +
              '<div class="decision-history-card" data-action="proposal-detail" data-id="' + escapeHtml(String(item.id)) + '">' +
                '<div class="decision-history-topline">' +
                  '<div>' +
                    '<div class="list-item-title">' + escapeHtml(item.title || ('Proposal #' + item.id)) + '</div>' +
                    '<div class="list-item-meta">' + escapeHtml(formatDate(item.timestamp)) + '</div>' +
                  '</div>' +
                  '<span class="proposal-status-pill ' + escapeHtml(item.status || 'unknown') + ' ' + escapeHtml(decisionTone) + '">' + escapeHtml(item.decision || item.status || 'unknown') + '</span>' +
                '</div>' +
                '<div class="decision-history-summary">' + escapeHtml(item.summary || 'No summary recorded.') + '</div>' +
                (metaChips ? '<div class="decision-history-meta">' + metaChips + '</div>' : '') +
                entityChips +
                '<div class="decision-history-outcome">' + escapeHtml(item.outcome || item.status || '') + '</div>' +
                '<div class="decision-history-execution ' + executionTone + '">' + escapeHtml(formatProposalExecutionLabel(item)) + '</div>' +
              '</div>';
          }).join('');
        }

        function renderProposals(proposals) {
          var pending = Array.isArray(proposals)
            ? proposals.filter(function (proposal) { return proposal.status === 'pending'; })
            : [];
          pending.sort(function (a, b) {
            return new Date(b.createdAt || b.created_at || 0).getTime() - new Date(a.createdAt || a.created_at || 0).getTime();
          });
          if (pending.length === 0) {
            $('proposals-list').innerHTML = '' +
              '<div class="proposal-stack">' +
                '<div class="proposal-stack-header">' +
                  '<div><h4>Pending review</h4><div class="proposal-stack-meta">Approve or reject new actions here.</div></div>' +
                  '<span class="proposal-stack-count">0 waiting</span>' +
                '</div>' +
                '<div class="empty">No pending automation proposals.</div>' +
              '</div>';
            return;
          }

          function renderProposalCard(proposal) {
            var canDecide = proposal.status === 'pending';
            var isSelected = state.selectedProposalId === String(proposal.id);
            var payloadInfo = getProposalPayloadInfo(proposal);
            var confidence = getProposalConfidenceInfo(proposal, payloadInfo);
            var entitySummary = getProposalEntitySummary(proposal);
            var summary = proposal.summary || proposal.details || 'No description recorded.';
            var detailsLine = proposal.details && proposal.details !== proposal.summary
              ? '<div class="proposal-card-summary" style="margin-top:8px">' + escapeHtml(proposal.details) + '</div>'
              : '';
            var rejectComposer = state.proposalRejectId === String(proposal.id)
              ? '<div class="proposal-reject-row" style="margin-top:8px">' +
                  '<input type="text" id="proposal-reject-input-' + escapeHtml(String(proposal.id)) + '" placeholder="Reason" value="' + escapeHtml(proposal.decisionNote || '') + '" style="width:100%;margin-bottom:4px" />' +
                  '<div class="proposal-reject-actions">' +
                    '<button type="button" class="bad" data-action="proposal-reject-submit" data-id="' + escapeHtml(String(proposal.id)) + '">Confirm</button>' +
                    '<button type="button" class="secondary" data-action="proposal-reject-cancel">Cancel</button>' +
                  '</div>' +
                '</div>'
              : '';
            var payloadBlock = payloadInfo
              ? '<details class="proposal-payload">' +
                  '<summary>' +
                    '<span class="proposal-payload-label">Proposed payload</span>' +
                    '<span class="proposal-payload-preview">' + escapeHtml(payloadInfo.preview) + '</span>' +
                  '</summary>' +
                  '<pre class="detail-pre proposal-payload-pre">' + escapeHtml(payloadInfo.pretty) + '</pre>' +
                '</details>'
              : '<div class="proposal-field"><span class="proposal-field-label">Proposed payload</span><span class="proposal-field-value muted">No structured payload captured.</span></div>';
            return '' +
              '<div class="proposal-card' + (isSelected ? ' selected' : '') + '" data-action="proposal-detail" data-id="' + escapeHtml(String(proposal.id)) + '">' +
                '<div class="proposal-card-topline">' +
                  '<div>' +
                    '<div class="proposal-card-title">' + escapeHtml(proposal.title || ('Proposal #' + proposal.id)) + '</div>' +
                    '<div class="proposal-card-summary">' + escapeHtml(summary) + '</div>' +
                  '</div>' +
                  '<span class="proposal-status-pill ' + escapeHtml(proposal.status || 'pending') + '">' + escapeHtml(proposal.status || 'pending') + '</span>' +
                '</div>' +
                detailsLine +
                '<div class="proposal-detail-grid">' +
                  '<div class="proposal-field"><span class="proposal-field-label">Kind</span><span class="proposal-field-value">' + escapeHtml((proposal.kind || 'unknown') + ' \u00b7 ' + (proposal.action || 'action')) + '</span></div>' +
                  '<div class="proposal-field"><span class="proposal-field-label">Confidence</span><span class="proposal-field-value proposal-confidence ' + escapeHtml(confidence.tone || 'info') + '">' + escapeHtml(confidence.label) + '</span></div>' +
                  '<div class="proposal-field"><span class="proposal-field-label">Created</span><span class="proposal-field-value">' + escapeHtml(formatDate(proposal.createdAt || proposal.created_at)) + '</span></div>' +
                  '<div class="proposal-field"><span class="proposal-field-label">Source workflow</span><span class="proposal-field-value">' + escapeHtml(proposal.sourceWorkflow || 'Manual / unknown') + '</span></div>' +
                  '<div class="proposal-field" style="grid-column:1/-1"><span class="proposal-field-label">Entity context</span><span class="proposal-field-value">' + escapeHtml(entitySummary) + '</span></div>' +
                '</div>' +
                getProposalEntityChips(proposal) +
                payloadBlock +
                (canDecide
                  ? '<div class="proposal-card-actions">' +
                      '<button type="button" class="good" data-action="proposal-decision" data-id="' + escapeHtml(String(proposal.id)) + '" data-decision="approved">Approve</button>' +
                      '<button type="button" class="bad" data-action="proposal-reject-open" data-id="' + escapeHtml(String(proposal.id)) + '">Reject</button>' +
                    '</div>'
                  : '') +
                rejectComposer +
              '</div>';
          }

          $('proposals-list').innerHTML =
            '<div class="proposal-stack">' +
              '<div class="proposal-stack-header">' +
                '<div><h4>Pending review</h4><div class="proposal-stack-meta">Approve or reject proposals directly from the queue.</div></div>' +
                '<span class="proposal-stack-count">' + escapeHtml(String(pending.length)) + ' waiting</span>' +
              '</div>' +
              pending.map(renderProposalCard).join('') +
            '</div>';
        }

        function renderSessions(sessions) {
          if (!Array.isArray(sessions) || sessions.length === 0) {
            $('sessions-list').innerHTML = '<div class="empty">No active worker sessions.</div>';
            return;
          }

          $('sessions-list').innerHTML = sessions.map(function (session) {
            return '' +
              '<div class="list-item">' +
                '<div class="list-item-header">' +
                  '<div class="list-item-title">' + escapeHtml(session.name || 'worker') + '</div>' +
                  '<div class="list-item-meta">' + escapeHtml(session.status || 'unknown') + '</div>' +
                '</div>' +
                '<div class="list-item-meta">' + escapeHtml(session.workingDir || '') + '</div>' +
                (session.lastOutput ? '<div class="list-item-summary" style="margin-top: 8px">' + escapeHtml(session.lastOutput) + '</div>' : '') +
              '</div>';
          }).join('');
        }

        function renderRuns(runs) {
          if (!Array.isArray(runs) || runs.length === 0) {
            $('runs-list').innerHTML = '<div class="empty">No recent workflow runs.</div>';
            return;
          }

          $('runs-list').innerHTML = runs.map(function (run) {
            var statusClass = run.status === 'completed' ? 'completed'
              : run.status === 'failed' ? 'failed'
              : run.status === 'running' ? 'running'
              : 'pending';
            var isExpanded = state.expandedRunIds[run.id] ? ' expanded' : '';
            var duration = '';
            var durationSec = 0;
            if (run.startedAt && run.completedAt) {
              durationSec = Math.max(0, Math.floor((new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime()) / 1000));
              if (durationSec < 60) duration = durationSec + 's';
              else if (durationSec < 3600) duration = Math.floor(durationSec / 60) + 'm ' + (durationSec % 60) + 's';
              else duration = Math.floor(durationSec / 3600) + 'h ' + Math.floor((durationSec % 3600) / 60) + 'm';
            } else if (run.startedAt && run.status === 'running') {
              duration = 'running\u2026';
            }
            var timingBarClass = durationSec < 30 ? 'good' : durationSec < 120 ? 'warn' : 'bad';
            var timingWidth = Math.min(100, Math.max(5, (durationSec / 300) * 100));

            return '' +
              '<div class="run-item' + isExpanded + '" data-run-id="' + escapeHtml(String(run.id)) + '">' +
                '<div class="run-item-header" data-action="toggle-run" data-id="' + escapeHtml(String(run.id)) + '">' +
                  '<div class="run-item-left">' +
                    '<div class="run-status-indicator ' + statusClass + '"></div>' +
                    '<div>' +
                      '<div class="run-item-title">' + escapeHtml(run.workflowSlug || 'workflow') + '</div>' +
                      '<div class="run-item-meta">' + escapeHtml(run.triggerKind || 'trigger') + ' \u00b7 #' + escapeHtml(String(run.id)) + '</div>' +
                    '</div>' +
                  '</div>' +
                  '<div class="run-item-right">' +
                    (duration ? '<div class="run-item-meta">' + escapeHtml(duration) + '</div>' : '') +
                    '<div class="run-status-badge ' + statusClass + '">' + escapeHtml(run.status || 'unknown') + '</div>' +
                    '<div class="run-expand-icon">\u25B6</div>' +
                  '</div>' +
                '</div>' +
                '<div class="run-detail-body">' +
                  '<div class="run-detail-grid">' +
                    '<div class="run-detail-stat"><div class="run-detail-stat-label">Started</div><div class="run-detail-stat-value">' + escapeHtml(formatDate(run.startedAt || run.createdAt)) + '</div></div>' +
                    '<div class="run-detail-stat"><div class="run-detail-stat-label">Completed</div><div class="run-detail-stat-value">' + escapeHtml(run.completedAt ? formatDate(run.completedAt) : '\u2014') + '</div></div>' +
                    '<div class="run-detail-stat"><div class="run-detail-stat-label">Duration</div><div class="run-detail-stat-value">' + escapeHtml(duration || '\u2014') + '</div></div>' +
                    '<div class="run-detail-stat"><div class="run-detail-stat-label">Trigger</div><div class="run-detail-stat-value">' + escapeHtml(run.triggerKind || 'unknown') + '</div></div>' +
                  '</div>' +
                  (duration && run.completedAt ? '<div class="run-timing-bar"><div class="run-timing-fill ' + timingBarClass + '" style="width: ' + timingWidth + '%"></div></div>' : '') +
                  (run.resultSummary ? '<div style="margin-bottom:10px;font-size:13px;color:var(--text-secondary)">' + escapeHtml(run.resultSummary) + '</div>' : '') +
                  (run.errorMessage ? '<div style="margin-bottom:10px;padding:8px 10px;border-radius:var(--radius-sm);background:var(--bad-muted);border:1px solid rgba(239,68,68,0.25);font-size:13px;color:var(--bad)">' + escapeHtml(run.errorMessage) + '</div>' : '') +
                  '<div class="run-traces" id="run-traces-' + escapeHtml(String(run.id)) + '">' +
                    '<div class="run-traces-header">Execution traces</div>' +
                    '<div class="empty" style="font-size:12px">Click to load traces\u2026</div>' +
                  '</div>' +
                  '<div class="list-item-actions" style="margin-top: 12px"><button type="button" class="ghost-button" data-action="run-detail" data-id="' + escapeHtml(String(run.id)) + '">Full detail view</button></div>' +
                '</div>' +
              '</div>';
          }).join('');
        }

        function renderCapabilities(data) {
          var mcpServers = data.mcp && Array.isArray(data.mcp.servers) ? data.mcp.servers : [];
          var skills = Array.isArray(data.skills) ? data.skills : [];
          $('capabilities-list').innerHTML =
            '<div class="list-item">' +
              '<div class="list-item-header"><div class="list-item-title">MCP servers</div><div class="list-item-meta">' + escapeHtml(String(mcpServers.length)) + '</div></div>' +
              '<div class="list-item-summary">' + escapeHtml(mcpServers.map(function (server) { return server.name || server.id || 'server'; }).join(', ') || 'None loaded') + '</div>' +
            '</div>' +
            '<div class="list-item">' +
              '<div class="list-item-header"><div class="list-item-title">Skills</div><div class="list-item-meta">' + escapeHtml(String(skills.length)) + '</div></div>' +
              '<div class="list-item-summary">' + escapeHtml(skills.map(function (skill) { return skill.slug || skill.name || 'skill'; }).join(', ') || 'No skills found') + '</div>' +
            '</div>';
        }

        function renderDetailPlaceholder(message) {
          $('detail-panel').innerHTML = '<div class="empty">' + escapeHtml(message) + '</div>';
        }

        function renderDetail(detail) {
          state.selectedDetail = detail;
          var title = detail.kind === 'proposal'
            ? (detail.data.title || ('Proposal #' + detail.data.id))
            : ((detail.data.workflowSlug || 'workflow run') + ' #' + detail.data.id);
          var statusLine = detail.kind === 'proposal'
            ? ((detail.data.kind || 'unknown') + ' / ' + (detail.data.action || 'action') + ' | ' + (detail.data.status || 'unknown'))
            : ((detail.data.triggerKind || 'unknown trigger') + ' | ' + (detail.data.status || 'unknown'));
          var summary = detail.kind === 'proposal'
            ? (detail.data.summary || 'No summary recorded.')
            : (detail.data.errorMessage || 'No run error recorded.');
          var createdLine = detail.kind === 'proposal'
            ? 'Created: ' + formatDate(detail.data.createdAt || detail.data.created_at)
            : 'Started: ' + formatDate(detail.data.startedAt || detail.data.createdAt);
          var proposalPayloadInfo = detail.kind === 'proposal' ? getProposalPayloadInfo(detail.data) : null;
          var proposalConfidence = detail.kind === 'proposal' ? getProposalConfidenceInfo(detail.data, proposalPayloadInfo) : null;
          var proposalEntitySummary = detail.kind === 'proposal' ? getProposalEntitySummary(detail.data) : '';
          var entitiesBlock = detail.kind === 'proposal' && Array.isArray(detail.data.entities) && detail.data.entities.length > 0
            ? '<div class="detail-section"><h4>Linked entities</h4><pre class="detail-pre">' + escapeHtml(detail.data.entities.map(function (entity) {
                return '\\u2022 ' + formatProposalEntityLabel(entity);
              }).join('\\n')) + '</pre></div>'
            : '';
          var payloadBlock = detail.kind === 'proposal' && proposalPayloadInfo
            ? '<div class="detail-section"><h4>Payload</h4><pre class="detail-pre">' + escapeHtml(proposalPayloadInfo.pretty) + '</pre></div>'
            : '';
          var traceList = Array.isArray(detail.data.traces) && detail.data.traces.length > 0
            ? detail.data.traces.map(function (trace) {
                return '\\u2022 [' + formatDate(trace.created_at || trace.createdAt) + '] ' + (trace.eventKind || 'event') + ' \\u2014 ' + (trace.message || '');
              }).join('\\n')
            : 'No execution traces recorded.';
          var actionButtons = detail.kind === 'proposal' && detail.data.status === 'pending'
            ? '<button type="button" class="good" data-action="detail-decision" data-id="' + escapeHtml(String(detail.data.id)) + '" data-decision="approved">Approve from detail</button>' +
              '<button type="button" class="bad" data-action="detail-decision" data-id="' + escapeHtml(String(detail.data.id)) + '" data-decision="rejected">Reject from detail</button>'
            : '';

          $('detail-panel').innerHTML =
            '<div class="detail-block">' +
              '<div class="detail-section">' +
                '<div class="list-item-header">' +
                  '<div><div class="list-item-title">' + escapeHtml(title) + '</div><div class="list-item-meta">' + escapeHtml(statusLine) + '</div></div>' +
                  '<div class="list-item-meta">' + escapeHtml(createdLine) + '</div>' +
                '</div>' +
                '<pre class="detail-pre">' + escapeHtml(summary) + '</pre>' +
                (detail.kind === 'proposal'
                  ? '<div class="proposal-detail-grid" style="margin-top:12px">' +
                      '<div class="proposal-field"><span class="proposal-field-label">Kind</span><span class="proposal-field-value">' + escapeHtml(detail.data.kind || 'unknown') + '</span></div>' +
                      '<div class="proposal-field"><span class="proposal-field-label">Action</span><span class="proposal-field-value">' + escapeHtml(detail.data.action || 'action') + '</span></div>' +
                      '<div class="proposal-field"><span class="proposal-field-label">Confidence</span><span class="proposal-field-value proposal-confidence ' + escapeHtml(proposalConfidence ? proposalConfidence.tone : 'info') + '">' + escapeHtml(proposalConfidence ? proposalConfidence.label : 'Not provided') + '</span></div>' +
                      '<div class="proposal-field"><span class="proposal-field-label">Source workflow</span><span class="proposal-field-value">' + escapeHtml(detail.data.sourceWorkflow || 'Manual / unknown') + '</span></div>' +
                      '<div class="proposal-field" style="grid-column:1/-1"><span class="proposal-field-label">Entity context</span><span class="proposal-field-value">' + escapeHtml(proposalEntitySummary) + '</span></div>' +
                    '</div>'
                  : '') +
                (actionButtons ? '<div class="list-item-actions" style="margin-top: 12px">' + actionButtons + '</div>' : '') +
              '</div>' +
              entitiesBlock +
              payloadBlock +
              '<div class="detail-section"><h4>Execution traces</h4><pre class="detail-pre">' + escapeHtml(traceList) + '</pre></div>' +
            '</div>';
        }

        /* ── Timeline helpers ── */
        function relativeTime(value) {
          if (!value) return '';
          var date = new Date(value);
          if (Number.isNaN(date.getTime())) return String(value);
          var diff = Math.floor((Date.now() - date.getTime()) / 1000);
          if (diff < 0) return 'just now';
          if (diff < 60) return diff + 's ago';
          if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
          if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
          return Math.floor(diff / 86400) + 'd ago';
        }

        function proposalUrgency(proposal) {
          if (proposal.status !== 'pending') return null;
          var created = new Date(proposal.createdAt);
          if (Number.isNaN(created.getTime())) return null;
          var hours = (Date.now() - created.getTime()) / 3600000;
          if (hours > 24) return 'high';
          if (hours > 8) return 'medium';
          return 'low';
        }

        function timelineDotClass(ev) {
          if (ev.event === 'approved' || ev.event === 'applied' || ev.event === 'completed') return 'good';
          if (ev.event === 'rejected' || ev.event === 'failed') return 'bad';
          if (ev.event === 'started') return 'warn';
          return 'accent';
        }

        function timelineKindLabel(kind) {
          var labels = { proposal: 'Proposal', decision: 'Decision', execution: 'Execution', outcome: 'Outcome', workflow: 'Workflow' };
          return labels[kind] || kind;
        }

        function activityVerb(ev) {
          if (ev.kind === 'action') return 'Autonomous action';
          if (ev.kind === 'workflow') return 'Workflow ' + ev.event;
          if (ev.kind === 'proposal') return 'Proposal created';
          if (ev.kind === 'decision') return 'Decision: ' + ev.event;
          if (ev.kind === 'execution') return 'Execution ' + ev.event;
          if (ev.kind === 'outcome') return 'Outcome: ' + ev.event;
          return ev.event;
        }

        function renderTimeline(events) {
          if (!Array.isArray(events) || events.length === 0) {
            $('timeline-list').innerHTML = '<div class="empty">No decision activity recorded yet.</div>';
            return;
          }

          var items = events.slice(0, 25);
          $('timeline-list').innerHTML = items.map(function (ev, i) {
            var colorClass = timelineDotClass(ev);
            var isLast = i === items.length - 1;
            var entityChips = '';
            if (Array.isArray(ev.entities) && ev.entities.length > 0) {
              entityChips = '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px">' +
                ev.entities.map(function (ent) {
                  return '<span style="font-size:10px;padding:1px 6px;border-radius:4px;background:var(--accent-glow);border:1px solid var(--border);color:var(--text-secondary);font-family:var(--font-mono)">' +
                    escapeHtml((ent.entityType || '').toUpperCase()) + ' ' + escapeHtml(ent.title || ent.sourceSystem || '') +
                  '</span>';
                }).join('') +
              '</div>';
            }
            return '' +
              '<div class="timeline-item" data-action="timeline-detail" data-ref-kind="' + escapeHtml(ev.refKind) + '" data-ref-id="' + escapeHtml(String(ev.refId)) + '">' +
                '<div class="timeline-track">' +
                  '<div class="timeline-dot ' + colorClass + '"></div>' +
                  (!isLast ? '<div class="timeline-line"></div>' : '') +
                '</div>' +
                '<div class="timeline-content">' +
                  '<div class="timeline-header">' +
                    '<span class="timeline-kind">' + escapeHtml(timelineKindLabel(ev.kind)) + '</span>' +
                    '<span class="timeline-event">' + escapeHtml(ev.event) + '</span>' +
                  '</div>' +
                  '<div class="timeline-title">' + escapeHtml(ev.title) + '</div>' +
                  (ev.detail ? '<div class="timeline-detail">' + escapeHtml(String(ev.detail).substring(0, 140)) + '</div>' : '') +
                  entityChips +
                  '<div class="timeline-time">' + escapeHtml(relativeTime(ev.timestamp)) + '</div>' +
                '</div>' +
              '</div>';
          }).join('');
        }

        function renderActivityFeed(events, isFresh) {
          if (!Array.isArray(events) || events.length === 0) {
            $('activity-feed').innerHTML = '<div class="empty">No recent activity.</div>';
            return;
          }

          state.activityBuffer = events.slice(0, 25);
          $('activity-feed').innerHTML = state.activityBuffer.map(function (ev, i) {
            var colorClass = timelineDotClass(ev);
            var verb = activityVerb(ev);
            var kindClass = ev.kind || '';
            var detailText = ev.detail ? String(ev.detail).substring(0, 100) : '';
            var freshClass = isFresh && i === 0 ? ' fresh' : '';
            return '' +
              '<div class="activity-item' + freshClass + '" data-action="activity-detail" data-ref-kind="' + escapeHtml(ev.refKind) + '" data-ref-id="' + escapeHtml(String(ev.refId)) + '">' +
                '<div class="activity-dot ' + colorClass + '"></div>' +
                '<div class="activity-body">' +
                  '<div class="activity-headline">' +
                    '<span class="activity-kind-badge ' + escapeHtml(kindClass) + '">' + escapeHtml(ev.kind || 'event') + '</span>' +
                    '<strong>' + escapeHtml(verb) + '</strong> ' + escapeHtml(ev.title) +
                  '</div>' +
                  (detailText ? '<div class="activity-detail">' + escapeHtml(detailText) + '</div>' : '') +
                '</div>' +
                '<div class="activity-time">' + escapeHtml(relativeTime(ev.timestamp)) + '</div>' +
              '</div>';
          }).join('');
        }

        function pushActivityEvent(ev) {
          if (!ev || !ev.timestamp) return;
          var existing = state.activityBuffer || [];
          var isDupe = existing.some(function (e) {
            return e.refKind === ev.refKind && e.refId === ev.refId && e.event === ev.event;
          });
          if (isDupe) return;
          existing.unshift(ev);
          if (existing.length > 25) existing.length = 25;
          renderActivityFeed(existing, true);
        }

        /* ── API actions ── */
        async function loadProposalDetail(id) {
          try {
            state.selectedProposalId = String(id);
            if (state.lastDashboardData && Array.isArray(state.lastDashboardData.proposals)) {
              renderProposals(state.lastDashboardData.proposals);
            }
            var data = await apiFetch('/proposals/' + encodeURIComponent(id));
            renderDetail({ kind: 'proposal', id: String(id), data: data });
          } catch (err) {
            appendMessage('system', 'Proposal detail', err instanceof Error ? err.message : String(err), '');
          }
        }

        async function loadRunDetail(id) {
          try {
            var data = await apiFetch('/runs/' + encodeURIComponent(id));
            renderDetail({ kind: 'run', id: String(id), data: data });
          } catch (err) {
            appendMessage('system', 'Run detail', err instanceof Error ? err.message : String(err), '');
          }
        }

        async function loadRunTraces(id) {
          var container = $('run-traces-' + id);
          if (!container) return;
          container.innerHTML = '<div class="run-traces-header">Execution traces</div><div class="empty" style="font-size:12px">Loading\u2026</div>';
          try {
            var data = await apiFetch('/runs/' + encodeURIComponent(id));
            var traces = Array.isArray(data.traces) ? data.traces : [];
            if (traces.length === 0) {
              container.innerHTML = '<div class="run-traces-header">Execution traces</div><div class="empty" style="font-size:12px">No traces recorded for this run.</div>';
              return;
            }
            container.innerHTML = '<div class="run-traces-header">Execution traces (' + traces.length + ')</div>' +
              traces.map(function (trace) {
                return '<div class="run-trace-item">' +
                  '<div class="run-trace-kind">' + escapeHtml(trace.eventKind || 'event') + '</div>' +
                  '<div class="run-trace-message">' + escapeHtml(trace.message || '') + '</div>' +
                  '<div class="run-trace-time">' + escapeHtml(relativeTime(trace.createdAt || trace.created_at)) + '</div>' +
                '</div>';
              }).join('');
          } catch (err) {
            container.innerHTML = '<div class="run-traces-header">Execution traces</div><div class="empty" style="font-size:12px">Failed to load traces.</div>';
          }
        }

        function renderControls(data, modelData) {
          var models = modelData && Array.isArray(modelData.models) ? modelData.models : [];
          var currentModel = data.model && data.model.model ? data.model.model : '';
          state.modelOptions = models;
          $('model-select').innerHTML = models.length > 0
            ? models.map(function (model) {
                var id = model.id || '';
                var selected = id === currentModel ? ' selected' : '';
                return '<option value="' + escapeHtml(id) + '"' + selected + '>' + escapeHtml(id) + '</option>';
              }).join('')
            : '<option value="' + escapeHtml(currentModel || '') + '">' + escapeHtml(currentModel || 'Current model unavailable') + '</option>';
          $('router-summary').textContent = data.auto && data.auto.enabled
            ? 'Auto-routing is enabled.'
            : 'Auto-routing is disabled.';
          $('toggle-router').textContent = data.auto && data.auto.enabled ? 'Disable auto-routing' : 'Enable auto-routing';
        }

        function renderAutopilot(autopilot) {
          if (!autopilot || !Array.isArray(autopilot.modes)) {
            $('autopilot-summary').textContent = 'No autopilot modes available.';
            $('autopilot-modes').innerHTML = '<div class="empty">Autopilot is unavailable.</div>';
            return;
          }

          var currentMode = autopilot.currentMode || 'custom';
          $('autopilot-summary').textContent = currentMode === 'custom'
            ? 'Autopilot is in a custom posture. Workflows or routing have been tuned manually.'
            : ('Current mode: ' + currentMode + '. Auto-routing is ' + (autopilot.autoRoutingEnabled ? 'on.' : 'off.'));
          $('autopilot-modes').innerHTML = autopilot.modes.map(function (mode) {
            var isActive = mode.slug === currentMode;
            return '' +
              '<div class="autopilot-card' + (isActive ? ' active' : '') + '">' +
                '<div class="list-item-header">' +
                  '<div><h4>' + escapeHtml(mode.label || mode.slug) + '</h4><div class="list-item-meta">' + escapeHtml((mode.workflowSlugs || []).join(', ')) + '</div></div>' +
                  '<div class="list-item-meta">' + escapeHtml(mode.autoRoutingEnabled ? 'router on' : 'router off') + '</div>' +
                '</div>' +
                '<p>' + escapeHtml(mode.description || '') + '</p>' +
                '<div class="list-item-actions" style="margin-top: 12px">' +
                  '<button type="button" class="' + (isActive ? 'secondary' : 'good') + '" data-action="apply-autopilot" data-mode="' + escapeHtml(mode.slug) + '">' + (isActive ? 'Active now' : 'Apply mode') + '</button>' +
                '</div>' +
              '</div>';
          }).join('');
        }

        /* ── Stakeholder rendering ── */
        var shCommitmentFilter = 'active';

        function shDeadlineClass(deadline, status) {
          if (!deadline) return '';
          if (status === 'overdue') return 'overdue';
          var ms = new Date(deadline).getTime();
          var now = Date.now();
          var in48h = now + 48 * 60 * 60 * 1000;
          if (ms < now) return 'overdue';
          if (ms <= in48h) return 'soon';
          return '';
        }

        function renderShDecisions(decisions) {
          var el = $('sh-decisions-list');
          if (!el) return;
          if (!Array.isArray(decisions) || decisions.length === 0) {
            el.innerHTML = '<div class="empty">No people decisions recorded yet.</div>';
            return;
          }
          el.innerHTML = decisions.map(function (d) {
            var stakeholder = '';
            if (d.contact_name) stakeholder += escapeHtml(d.contact_name);
            if (d.account_name) stakeholder += (stakeholder ? ' · ' : '') + escapeHtml(d.account_name);
            return '' +
              '<div class="sh-decision-item">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">' +
                  '<span class="sh-decision-status ' + escapeHtml(d.status) + '">' + escapeHtml(d.status) + '</span>' +
                  '<span class="sh-deadline">' + escapeHtml(formatDate(d.created_at)) + '</span>' +
                '</div>' +
                '<div style="font-weight:500;margin-bottom:4px">' + escapeHtml(d.decision) + '</div>' +
                (stakeholder ? '<div style="font-size:12px;color:var(--text-secondary);margin-bottom:4px">👤 ' + stakeholder + '</div>' : '') +
                (d.rationale ? '<div style="font-size:12px;color:var(--text-tertiary);margin-bottom:2px">Rationale: ' + escapeHtml(d.rationale) + '</div>' : '') +
                (d.outcome ? '<div style="font-size:12px;color:var(--good)">Outcome: ' + escapeHtml(d.outcome) + '</div>' : '') +
                (d.proposal_id ? '<div style="font-size:11px;color:var(--text-tertiary);margin-top:4px;font-family:var(--font-mono)">proposal #' + d.proposal_id + '</div>' : '') +
              '</div>';
          }).join('');
        }

        function renderShCommitments(commitments) {
          var el = $('sh-commitments-list');
          if (!el) return;

          var filtered = commitments;
          if (shCommitmentFilter === 'active') {
            filtered = commitments.filter(function (c) { return c.status === 'open' || c.status === 'overdue'; });
          } else if (shCommitmentFilter === 'overdue') {
            filtered = commitments.filter(function (c) { return c.status === 'overdue'; });
          }

          if (filtered.length === 0) {
            el.innerHTML = '<div class="empty">No commitments match this filter.</div>';
            return;
          }

          el.innerHTML = filtered.map(function (c) {
            var itemClass = 'sh-commitment-item';
            if (c.status === 'overdue') itemClass += ' overdue';
            var stakeholder = '';
            if (c.contact_name) stakeholder += escapeHtml(c.contact_name);
            if (c.account_name) stakeholder += (stakeholder ? ' · ' : '') + escapeHtml(c.account_name);
            var dlClass = shDeadlineClass(c.deadline, c.status);
            return '' +
              '<div class="' + itemClass + '">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">' +
                  '<span class="sh-commitment-status ' + escapeHtml(c.status) + '">' + escapeHtml(c.status) + '</span>' +
                  (c.deadline ? '<span class="sh-deadline ' + dlClass + '">' + (c.status === 'overdue' ? '🔴 ' : '') + escapeHtml(formatDate(c.deadline)) + '</span>' : '') +
                '</div>' +
                '<div style="font-weight:500;margin-bottom:4px">' + escapeHtml(c.commitment) + '</div>' +
                (stakeholder ? '<div style="font-size:12px;color:var(--text-secondary)">👤 ' + stakeholder + '</div>' : '') +
                (c.evidence ? '<div style="font-size:12px;color:var(--text-tertiary);margin-top:4px">Evidence: ' + escapeHtml(c.evidence) + '</div>' : '') +
              '</div>';
          }).join('');
        }

        function renderShAtRisk(commitments) {
          var el = $('sh-atrisk-list');
          if (!el) return;
          var now = Date.now();
          var in48h = now + 48 * 60 * 60 * 1000;
          var atRisk = (commitments || []).filter(function (c) {
            if (c.status === 'overdue') return true;
            if (c.status !== 'open' || !c.deadline) return false;
            var ms = new Date(c.deadline).getTime();
            return ms <= in48h;
          });

          if (atRisk.length === 0) {
            el.innerHTML = '<div class="empty">No at-risk commitments. All clear.</div>';
            return;
          }

          el.innerHTML = atRisk.map(function (c) {
            var isOverdue = c.status === 'overdue' || (c.deadline && new Date(c.deadline).getTime() < now);
            var itemClass = 'sh-commitment-item' + (isOverdue ? ' overdue' : ' at-risk');
            var stakeholder = '';
            if (c.contact_name) stakeholder += escapeHtml(c.contact_name);
            if (c.account_name) stakeholder += (stakeholder ? ' · ' : '') + escapeHtml(c.account_name);
            return '' +
              '<div class="' + itemClass + '">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">' +
                  '<span class="sh-commitment-status ' + escapeHtml(c.status) + '">' + (isOverdue ? '🔴 OVERDUE' : '⏰ DUE SOON') + '</span>' +
                  (c.deadline ? '<span class="sh-deadline ' + (isOverdue ? 'overdue' : 'soon') + '">' + escapeHtml(formatDate(c.deadline)) + '</span>' : '') +
                '</div>' +
                '<div style="font-weight:500;margin-bottom:4px">' + escapeHtml(c.commitment) + '</div>' +
                (stakeholder ? '<div style="font-size:12px;color:var(--text-secondary)">👤 ' + stakeholder + '</div>' : '') +
              '</div>';
          }).join('');

          return atRisk.length;
        }

        function renderPeopleRadar(people) {
          var el = $('people-radar-list');
          if (!el) return;
          var radar = people && Array.isArray(people.radar) ? people.radar : [];
          if (radar.length === 0) {
            el.innerHTML = '<div class="empty">No at-risk relationships right now.</div>';
            return;
          }
          el.innerHTML = radar.map(function (person) {
            var scoreLabel = person.healthScore === null || person.healthScore === undefined ? '—' : Math.round(person.healthScore);
            return '' +
              '<div class="people-radar-card people-radar-card ' + escapeHtml(person.statusColor || 'green') + '" data-action="person-select" data-id="' + escapeHtml(String(person.id)) + '">' +
                '<div class="people-contact-topline">' +
                  '<div>' +
                    '<div class="people-name"><span class="people-status-dot ' + escapeHtml(person.statusColor || 'green') + '"></span>' + escapeHtml(person.name) + '</div>' +
                    '<div class="people-meta">' + escapeHtml(person.accountName || person.email || 'Relationship radar') + '</div>' +
                  '</div>' +
                  '<div class="people-trend">' + escapeHtml(trendArrow(person.trend)) + ' ' + escapeHtml(person.trend || 'stable') + '</div>' +
                '</div>' +
                '<div class="sh-card-chips" style="margin-top: 10px">' +
                  '<span class="sh-chip">Score ' + escapeHtml(String(scoreLabel)) + '</span>' +
                  '<span class="sh-chip' + (person.statusColor === 'red' ? ' risk' : '') + '">' + escapeHtml(formatRelativeDays(person.daysSinceLastInteraction)) + '</span>' +
                  (person.overdueCommitments > 0 ? '<span class="sh-chip risk">' + escapeHtml(String(person.overdueCommitments)) + ' overdue</span>' : '') +
                '</div>' +
              '</div>';
          }).join('');
        }

        function filteredPeopleContacts() {
          var contacts = state.peopleData && Array.isArray(state.peopleData.contacts) ? state.peopleData.contacts.slice() : [];
          if (state.peopleFilter === 'stale') {
            contacts = contacts.filter(function (contact) {
              return contact.stalenessStatus === 'warning' || contact.stalenessStatus === 'stale' || contact.stalenessStatus === 'critical';
            });
          }
          if (state.peopleAccountFilter !== 'all') {
            contacts = contacts.filter(function (contact) {
              return String(contact.accountId || '') === state.peopleAccountFilter;
            });
          }
          return contacts;
        }

        function renderPeopleAccountFilter(people) {
          var select = $('people-account-filter');
          if (!select) return;
          var accounts = people && Array.isArray(people.accounts) ? people.accounts : [];
          var current = state.peopleAccountFilter || 'all';
          select.innerHTML = '<option value="all">All accounts</option>' + accounts.map(function (account) {
            var selected = String(account.id) === current ? ' selected' : '';
            return '<option value="' + escapeHtml(String(account.id)) + '"' + selected + '>' + escapeHtml(account.name) + '</option>';
          }).join('');
        }

        function renderShContacts() {
          var el = $('sh-contacts-list');
          if (!el) return;

          var contacts = filteredPeopleContacts();
          if (contacts.length === 0) {
            el.innerHTML = '<div class="empty">No contacts match this filter.</div>';
            return;
          }

          el.innerHTML = contacts.slice(0, 40).map(function (contact) {
            var scoreLabel = contact.healthScore === null || contact.healthScore === undefined ? '—' : Math.round(contact.healthScore);
            var chips = [];
            chips.push('<span class="sh-chip">Score ' + escapeHtml(String(scoreLabel)) + '</span>');
            chips.push('<span class="sh-chip' + (contact.statusColor === 'red' ? ' risk' : '') + '">' + escapeHtml(formatRelativeDays(contact.daysSinceLastInteraction)) + '</span>');
            if (contact.openCommitments > 0) chips.push('<span class="sh-chip">' + escapeHtml(String(contact.openCommitments)) + ' open</span>');
            if (contact.overdueCommitments > 0) chips.push('<span class="sh-chip risk">' + escapeHtml(String(contact.overdueCommitments)) + ' overdue</span>');
            var isSelected = state.selectedPersonId === String(contact.id);
            return '' +
              '<div class="sh-contact-card people-contact-card' + (isSelected ? ' selected' : '') + '" data-action="person-select" data-id="' + escapeHtml(String(contact.id)) + '">' +
                '<div class="people-contact-topline">' +
                  '<div><h4><span class="people-status-dot ' + escapeHtml(contact.statusColor || 'green') + '"></span>' + escapeHtml(contact.name) + '</h4>' +
                  (contact.accountName ? '<div class="sh-card-meta">' + escapeHtml(contact.accountName) + '</div>' : '') + '</div>' +
                  '<div class="people-trend">' + escapeHtml(trendArrow(contact.trend)) + ' ' + escapeHtml(contact.trend || 'stable') + '</div>' +
                '</div>' +
                '<div class="sh-card-chips">' + chips.join('') + '</div>' +
                (contact.noteUri ? '<div class="list-item-meta" style="margin-top: 10px"><a href="' + escapeHtml(contact.noteUri) + '">Open person note</a></div>' : '') +
              '</div>';
          }).join('');
        }

        function renderPeopleDetail(detail) {
          var el = $('people-contact-detail');
          if (!el) return;
          if (!detail) {
            el.innerHTML = '<div class="empty">Select a person to inspect the relationship signals.</div>';
            return;
          }

          var signals = detail.healthSignals || {};
          var signalRows = Object.keys(signals).map(function (key) {
            var raw = signals[key];
            var percent = raw === null || raw === undefined ? null : Math.round(raw * 100);
            return '' +
              '<div class="signal-meter">' +
                '<div class="people-detail-point"><strong>' + escapeHtml(prettySignalLabel(key)) + '</strong><span class="people-detail-stat">' + escapeHtml(percent === null ? '—' : (percent + '%')) + '</span></div>' +
                '<div class="signal-meter-bar"><span style="width:' + escapeHtml(String(percent === null ? 0 : percent)) + '%"></span></div>' +
              '</div>';
          }).join('');

          var interactions = Array.isArray(detail.recentInteractions) ? detail.recentInteractions : [];
          var commitments = Array.isArray(detail.openCommitments) ? detail.openCommitments : [];
          var history = Array.isArray(detail.history) ? detail.history : [];
          var scoreLabel = detail.healthScore === null || detail.healthScore === undefined ? '—' : Math.round(detail.healthScore);

          el.innerHTML = '' +
            '<div class="detail-block">' +
              '<div class="detail-section">' +
                '<div class="people-detail-topline">' +
                  '<div>' +
                    '<div class="list-item-title">' + escapeHtml(detail.name) + '</div>' +
                    '<div class="list-item-meta">' + escapeHtml(detail.accountName || detail.email || 'Relationship detail') + '</div>' +
                  '</div>' +
                  '<div class="people-trend">' + escapeHtml(trendArrow(detail.trend)) + ' ' + escapeHtml(detail.trend || 'stable') + '</div>' +
                '</div>' +
                '<div class="sh-card-chips" style="margin-top: 10px">' +
                  '<span class="sh-chip">Score ' + escapeHtml(String(scoreLabel)) + '</span>' +
                  '<span class="sh-chip">' + escapeHtml(formatRelativeDays(detail.daysSinceLastInteraction)) + '</span>' +
                  '<span class="sh-chip">Threshold ' + escapeHtml(String(detail.stalenessThreshold)) + 'd</span>' +
                '</div>' +
                (detail.noteUri ? '<div class="list-item-meta" style="margin-top: 10px"><a href="' + escapeHtml(detail.noteUri) + '">Open person note in Obsidian</a></div>' : '') +
              '</div>' +
              '<div class="detail-section"><h4>Health signal breakdown</h4><div class="people-contact-signals">' + signalRows + '</div></div>' +
              '<div class="detail-section"><h4>Relationship trend</h4><div class="trend-chart">' + escapeHtml(detail.trendChart || 'No history yet') + '</div><div class="people-history-points">' + (history.length > 0 ? history.map(function (point) {
                return '<div class="people-detail-point"><span>' + escapeHtml(point.snapshotDate) + '</span><span class="people-detail-stat">' + escapeHtml(String(Math.round(point.score))) + '</span></div>';
              }).join('') : '<div class="empty">No relationship history yet.</div>') + '</div></div>' +
              '<div class="detail-section"><h4>Recent interactions</h4><div class="people-detail-timeline">' + (interactions.length > 0 ? interactions.map(function (interaction) {
                return '<div class="list-item"><div class="people-detail-point"><strong>' + escapeHtml(interaction.type) + '</strong><span class="people-detail-stat">' + escapeHtml(relativeTime(interaction.occurredAt)) + '</span></div><div class="list-item-meta">' + escapeHtml(interaction.source + (interaction.direction ? ' · ' + interaction.direction : '')) + '</div><div class="list-item-summary">' + escapeHtml(interaction.detail || 'Recorded interaction.') + '</div></div>';
              }).join('') : '<div class="empty">No interactions recorded yet.</div>') + '</div></div>' +
              '<div class="detail-section"><h4>Open commitments</h4><div class="people-detail-commitments">' + (commitments.length > 0 ? commitments.map(function (commitment) {
                return '<div class="list-item"><div class="people-detail-point"><strong>' + escapeHtml(commitment.commitment) + '</strong><span class="people-detail-stat">' + escapeHtml(commitment.status) + '</span></div>' +
                  (commitment.deadline ? '<div class="list-item-meta">Due ' + escapeHtml(formatDate(commitment.deadline)) + '</div>' : '') +
                  (commitment.evidence ? '<div class="list-item-summary">' + escapeHtml(commitment.evidence) + '</div>' : '') +
                '</div>';
              }).join('') : '<div class="empty">No open commitments.</div>') + '</div></div>' +
            '</div>';
        }

        async function loadPersonDetail(id) {
          if (!id) return;
          state.selectedPersonId = String(id);
          renderShContacts();
          try {
            var detail = await apiFetch('/dashboard/people/' + encodeURIComponent(id));
            state.peopleDetail = detail;
            renderPeopleDetail(detail);
          } catch (err) {
            $('people-contact-detail').innerHTML = '<div class="empty">' + escapeHtml(err instanceof Error ? err.message : String(err)) + '</div>';
          }
        }

        function renderPeoplePanel(people) {
          state.peopleData = people || null;
          renderPeopleRadar(people);
          renderPeopleAccountFilter(people);
          renderShContacts();
          var badgeEl = $('people-badge');
          if (badgeEl) {
            var staleCount = filteredPeopleContacts().filter(function (contact) {
              return contact.stalenessStatus === 'warning' || contact.stalenessStatus === 'stale' || contact.stalenessStatus === 'critical';
            }).length;
            badgeEl.textContent = staleCount > 0 ? String(staleCount) : '';
          }
        }

        var _shDecisionsCache = [];
        var _shCommitmentsCache = [];

        async function loadStakeholderData() {
          try {
            var results = await Promise.all([
              apiFetch('/api/stakeholders/decisions?limit=30').catch(function () { return { decisions: [] }; }),
              apiFetch('/api/stakeholders/commitments?limit=50').catch(function () { return { commitments: [] }; })
            ]);
            _shDecisionsCache = results[0].decisions || [];
            _shCommitmentsCache = results[1].commitments || [];
            renderShDecisions(_shDecisionsCache);
            renderShCommitments(_shCommitmentsCache);
            renderShAtRisk(_shCommitmentsCache);
          } catch (err) {
            // Silently fail; the empty states will remain
          }
        }

        /* ── Refresh ── */
        async function refreshDashboard() {
          if (!state.token) {
            state.lastDashboardData = null;
            $('model-label').textContent = 'Token required';
            $('router-label').textContent = 'Token required';
            $('model-select').innerHTML = '<option value="">Token required</option>';
            $('router-summary').textContent = 'Paste the API token to control routing.';
            $('toggle-router').textContent = 'Toggle auto-routing';
            $('autopilot-summary').textContent = 'Paste the API token to set Max autonomy.';
            $('autopilot-modes').innerHTML = '<div class="empty">Paste the API token to tune autopilot.</div>';
            $('today-timeline').innerHTML = '<div class="empty">Paste the API token to load today&apos;s timeline.</div>';
            $('today-next-up').innerHTML = '<div class="empty">Paste the API token to load next-up context.</div>';
            $('today-briefing-replay').innerHTML = '<div class="empty">Paste the API token to load the briefing replay.</div>';
            $('today-overnight-activity').innerHTML = '<div class="empty">Paste the API token to load overnight activity.</div>';
            $('today-compound-risks').innerHTML = '<div class="empty">Paste the API token to load compound risks.</div>';
            $('today-quick-actions').innerHTML = '<div class="empty">Paste the API token to enable quick actions.</div>';
            $('context-workstreams').innerHTML = '<div class="empty">Paste the API token to load context.</div>';
            $('context-tasks').innerHTML = '<div class="empty">Paste the API token to load context.</div>';
            $('context-risks').innerHTML = '<div class="empty">Paste the API token to load context.</div>';
            $('context-people-radar').innerHTML = '<div class="empty">Paste the API token to load context.</div>';
            $('context-note-link').innerHTML = '<div class="empty">Paste the API token to load context.</div>';
            $('overview-grid').innerHTML = '<div class="empty">Paste the API token to load the dashboard.</div>';
            $('workflows-list').innerHTML = '<div class="empty">Paste the API token to inspect workflows.</div>';
            $('proposals-list').innerHTML = '<div class="empty">Paste the API token to inspect proposals.</div>';
            $('decision-history-list').innerHTML = '<div class="empty">Paste the API token to inspect decisions.</div>';
            $('sessions-list').innerHTML = '<div class="empty">Paste the API token to inspect workers.</div>';
            $('runs-list').innerHTML = '<div class="empty">Paste the API token to inspect recent runs.</div>';
            $('capabilities-list').innerHTML = '<div class="empty">Paste the API token to inspect capabilities.</div>';
            $('people-radar-list').innerHTML = '<div class="empty">Paste the API token to load people radar.</div>';
            $('sh-decisions-list').innerHTML = '<div class="empty">Paste the API token to load people data.</div>';
            $('sh-commitments-list').innerHTML = '<div class="empty">Paste the API token to load people data.</div>';
            $('sh-atrisk-list').innerHTML = '<div class="empty">Paste the API token to load people data.</div>';
            $('sh-contacts-list').innerHTML = '<div class="empty">Paste the API token to load people data.</div>';
            $('people-contact-detail').innerHTML = '<div class="empty">Paste the API token to inspect a relationship.</div>';
            renderWorkPulseBadge(null);
            setHeroChip('hero-max-status', 'Status · token required', 'warn');
            setHeroChip('hero-uptime-chip', 'Uptime · —', 'info');
            setHeroChip('hero-model-chip', 'Model · —', 'info');
            setHeroChip('hero-edge-chip', 'Edge · —', 'info');
            setHeroChip('hero-refresh-chip', 'Last refreshed · —', 'info');
            $('hero-status-label').textContent = 'Paste the API token to activate the live dashboard.';
            return;
          }

          try {
            var timelinePromise = apiFetch('/dashboard/timeline').catch(function () { return null; });
            var results = await Promise.all([apiFetch('/dashboard/bootstrap'), apiFetch('/models'), timelinePromise]);
            var data = results[0];
            var modelData = results[1];
            var timelineData = results[2];
            state.lastDashboardData = data;
            $('model-label').textContent = data.model && data.model.model ? data.model.model : 'unknown';
            $('router-label').textContent = data.auto ? (data.auto.enabled ? 'Auto-routing on' : 'Auto-routing off') : 'unknown';

            /* Update decisions badge */
            var pendingCount = (Array.isArray(data.proposals) ? data.proposals : []).filter(function (p) { return p.status === 'pending'; }).length;
            $('decisions-badge').textContent = pendingCount > 0 ? String(pendingCount) : '';

            renderAutopilot(data.autopilot);
            renderControls(data, modelData);
            applyLivePayload(data);
            renderSessions(data.sessions || []);
            renderCapabilities(data);
            loadStakeholderData();
            if (timelineData && Array.isArray(timelineData.events)) {
              state.timelineEvents = timelineData.events;
              renderTimeline(timelineData.events);
              if (!Array.isArray(data.recentActions) || data.recentActions.length === 0) {
                renderActivityFeed(timelineData.events);
              }
            }
            if (state.selectedDetail) {
              if (state.selectedDetail.kind === 'proposal') {
                loadProposalDetail(state.selectedDetail.id);
              } else if (state.selectedDetail.kind === 'run') {
                loadRunDetail(state.selectedDetail.id);
              }
            }
            setRefreshLabel(data.generatedAt);
          } catch (err) {
            appendMessage('system', 'Dashboard', err instanceof Error ? err.message : String(err), '');
          }
        }

        /* ── Stream ── */
        function connectStream() {
          if (!state.token) {
            updateConnectionState('warn', 'Token required');
            return;
          }

          if (state.eventSource) {
            state.eventSource.close();
          }

          updateConnectionState('warn', 'Connecting');
          state.connectionId = '';
          state.eventSource = new EventSource('/stream?token=' + encodeURIComponent(state.token));

          state.eventSource.onopen = function () {
            updateConnectionState('ok', 'Connected');
          };

          state.eventSource.onerror = function () {
            updateConnectionState('bad', 'Stream error');
          };

          state.eventSource.onmessage = function (event) {
            var payload;
            try {
              payload = JSON.parse(event.data);
            } catch (_err) {
              return;
            }

            if (payload.type === 'connected') {
              state.connectionId = payload.connectionId || '';
              updateConnectionState('ok', state.connectionId ? 'Ready' : 'Connected');
              return;
            }

            if (payload.type === 'delta') {
              updatePendingAssistantMessage(payload.content || '', payload.route || null);
              return;
            }

            if (payload.type === 'message') {
              if (state.pendingAssistantElement) {
                finalizePendingAssistantMessage(payload.content || '', payload.route || null);
              } else {
                appendMessage('assistant', 'Max', payload.content || '', payload.route && payload.route.model ? 'model: ' + payload.route.model : '');
              }
              refreshDashboard();
              return;
            }

            if (payload.type === 'cancelled') {
              appendMessage('system', 'System', 'Current run cancelled.', '');
              state.pendingAssistantElement = null;
            }
          };
        }

        function connectDashboardStream() {
          if (!state.token) {
            return;
          }

          if (state.dashboardEventSource) {
            state.dashboardEventSource.close();
          }

          state.dashboardEventSource = new EventSource('/stream/dashboard?token=' + encodeURIComponent(state.token));
          ['calendar_update', 'proposal_update', 'task_update', 'health_update', 'workflow_update'].forEach(function (eventType) {
            state.dashboardEventSource.addEventListener(eventType, function (event) {
              var payload;
              try {
                payload = JSON.parse(event.data);
              } catch (_err) {
                return;
              }
              applyLivePayload(payload);
            });
          });
          state.dashboardEventSource.addEventListener('connected', function () {
          });
        }

        /* ── User actions ── */
        async function sendPrompt() {
          var prompt = $('prompt-input').value.trim();
          if (!prompt) {
            return;
          }
          if (!state.token) {
            appendMessage('system', 'Dashboard', 'Paste the API token first.', '');
            return;
          }
          if (!state.connectionId) {
            connectStream();
            appendMessage('system', 'Dashboard', 'Stream is connecting. Try again in a moment.', '');
            return;
          }

          appendMessage('user', 'You', prompt, '');
          $('prompt-input').value = '';
          state.pendingAssistantElement = appendMessage('assistant', 'Max', '', 'Waiting for response...');

          try {
            await apiFetch('/message', {
              method: 'POST',
              body: JSON.stringify({ prompt: prompt, connectionId: state.connectionId })
            });
          } catch (err) {
            state.pendingAssistantElement = null;
            appendMessage('system', 'Dashboard', err instanceof Error ? err.message : String(err), '');
          }
        }

        async function postDecision(id, decision, note, sourceEl) {
          try {
            await apiFetch('/proposals/' + encodeURIComponent(id) + '/decision', {
              method: 'POST',
              body: JSON.stringify({ decision: decision, note: note || undefined })
            });
            var proposalCard = sourceEl && sourceEl.closest ? sourceEl.closest('.proposal-card') : null;
            if (proposalCard) {
              proposalCard.classList.add('is-resolving');
              proposalCard.classList.add(decision === 'approved' ? 'decision-approved' : 'decision-rejected');
            }
            if (state.lastDashboardData && Array.isArray(state.lastDashboardData.proposals)) {
              state.lastDashboardData.proposals = state.lastDashboardData.proposals.map(function (proposal) {
                if (String(proposal.id) !== String(id)) {
                  return proposal;
                }
                return Object.assign({}, proposal, {
                  status: decision,
                  decisionNote: note || proposal.decisionNote || null,
                  updatedAt: new Date().toISOString()
                });
              });
            }
            state.proposalRejectId = null;
            await new Promise(function (resolve) { window.setTimeout(resolve, proposalCard ? 220 : 0); });
            await refreshDashboard();
          } catch (err) {
            appendMessage('system', 'Proposal', err instanceof Error ? err.message : String(err), '');
          }
        }

        function openRejectComposer(id) {
          state.proposalRejectId = String(id);
          renderProposals(state.lastDashboardData && state.lastDashboardData.proposals ? state.lastDashboardData.proposals : []);
          window.setTimeout(function () {
            var input = $('proposal-reject-input-' + id);
            if (input) {
              input.focus();
            }
          }, 0);
        }

        async function toggleWorkflow(slug, enabled) {
          try {
            await apiFetch('/workflows/' + encodeURIComponent(slug), {
              method: 'POST',
              body: JSON.stringify({ enabled: enabled })
            });
            await refreshDashboard();
          } catch (err) {
            appendMessage('system', 'Workflow', err instanceof Error ? err.message : String(err), '');
          }
        }

        async function runWorkflowNow(slug) {
          try {
            var result = await apiFetch('/workflows/' + encodeURIComponent(slug) + '/run', {
              method: 'POST'
            });
            appendMessage('system', 'Workflow', 'Triggered ' + slug + ' (run #' + result.runId + ').', '');
            await refreshDashboard();
          } catch (err) {
            appendMessage('system', 'Workflow', err instanceof Error ? err.message : String(err), '');
          }
        }

        async function applyAutopilot(mode) {
          try {
            await apiFetch('/autopilot', {
              method: 'POST',
              body: JSON.stringify({ mode: mode })
            });
            appendMessage('system', 'Autopilot', 'Applied ' + mode + ' mode.', '');
            await refreshDashboard();
          } catch (err) {
            appendMessage('system', 'Autopilot', err instanceof Error ? err.message : String(err), '');
          }
        }

        async function applyModel() {
          var model = $('model-select').value;
          if (!model) {
            appendMessage('system', 'Model', 'Choose a model first.', '');
            return;
          }
          try {
            await apiFetch('/model', {
              method: 'POST',
              body: JSON.stringify({ model: model })
            });
            appendMessage('system', 'Model', 'Switched Max to ' + model + '.', '');
            await refreshDashboard();
          } catch (err) {
            appendMessage('system', 'Model', err instanceof Error ? err.message : String(err), '');
          }
        }

        async function setAutoRouting(enabled) {
          try {
            await apiFetch('/auto', {
              method: 'POST',
              body: JSON.stringify({ enabled: enabled })
            });
            appendMessage('system', 'Router', enabled ? 'Auto-routing enabled.' : 'Auto-routing disabled.', '');
            await refreshDashboard();
          } catch (err) {
            appendMessage('system', 'Router', err instanceof Error ? err.message : String(err), '');
          }
        }

        async function cancelPrompt() {
          try {
            await apiFetch('/cancel', { method: 'POST' });
          } catch (err) {
            appendMessage('system', 'Dashboard', err instanceof Error ? err.message : String(err), '');
          }
        }

        async function restartDaemon() {
          if (!confirm('Restart Max daemon? Active workers will be destroyed.')) {
            return;
          }
          try {
            await apiFetch('/restart', { method: 'POST' });
            appendMessage('system', 'Dashboard', 'Restart requested. Reconnect in a few seconds if the stream drops.', '');
          } catch (err) {
            appendMessage('system', 'Dashboard', err instanceof Error ? err.message : String(err), '');
          }
        }

        function prepNextMeeting() {
          var nextUp = state.todayData && state.todayData.nextUp ? state.todayData.nextUp : null;
          if (!nextUp || !nextUp.prepPrompt) {
            appendMessage('system', 'Today', 'No upcoming meeting is available for prep.', '');
            return;
          }
          $('prompt-input').value = nextUp.prepPrompt;
          $('prompt-input').focus();
          switchView('comms');
        }

        function setProposalSelection(id) {
          state.selectedProposalId = id ? String(id) : null;
          if (state.lastDashboardData && Array.isArray(state.lastDashboardData.proposals)) {
            renderProposals(state.lastDashboardData.proposals);
          }
        }

        function moveProposalSelection(direction) {
          var proposals = getFilteredProposals(state.lastDashboardData && state.lastDashboardData.proposals ? state.lastDashboardData.proposals : []);
          if (proposals.length === 0) return;
          var currentIndex = proposals.findIndex(function (proposal) { return String(proposal.id) === state.selectedProposalId; });
          if (currentIndex === -1) {
            currentIndex = 0;
          } else {
            currentIndex = (currentIndex + direction + proposals.length) % proposals.length;
          }
          var next = proposals[currentIndex];
          setProposalSelection(next.id);
          loadProposalDetail(next.id);
        }

        function buildCommandPaletteItems() {
          var items = [
            { id: 'refresh', label: 'Refresh dashboard', meta: 'Reload live dashboard data', run: function () { refreshDashboard(); } },
            { id: 'prep', label: 'Prep next meeting', meta: 'Open the next meeting prep prompt', run: function () { prepNextMeeting(); } }
          ];

          VIEW_ORDER.forEach(function (viewName, index) {
            items.push({
              id: 'view:' + viewName,
              label: (index + 1) + '. ' + viewName.charAt(0).toUpperCase() + viewName.slice(1),
              meta: 'Switch tab',
              run: function () { switchView(viewName); }
            });
          });

          var people = state.peopleData && Array.isArray(state.peopleData.contacts) ? state.peopleData.contacts : [];
          people.slice(0, 25).forEach(function (person) {
            items.push({
              id: 'person:' + person.id,
              label: person.name,
              meta: 'Contact · ' + (person.accountName || person.email || 'People'),
              run: function () { switchView('people'); loadPersonDetail(person.id); }
            });
          });

          var workstreams = state.contextData && Array.isArray(state.contextData.workstreams) ? state.contextData.workstreams : [];
          workstreams.slice(0, 15).forEach(function (workstream) {
            items.push({
              id: 'workstream:' + workstream.id,
              label: workstream.name,
              meta: 'Workstream · ' + (workstream.accountName || workstream.status || 'Context'),
              run: function () { switchView('context'); }
            });
          });

          var proposals = state.lastDashboardData && Array.isArray(state.lastDashboardData.proposals) ? state.lastDashboardData.proposals : [];
          proposals.slice(0, 20).forEach(function (proposal) {
            items.push({
              id: 'proposal:' + proposal.id,
              label: proposal.title || ('Proposal #' + proposal.id),
              meta: 'Proposal · ' + (proposal.status || 'unknown'),
              run: function () { switchView('decisions'); loadProposalDetail(proposal.id); }
            });
          });

          return items;
        }

        function renderCommandPalette() {
          var list = $('command-palette-list');
          var query = (state.commandPaletteQuery || '').trim().toLowerCase();
          var items = buildCommandPaletteItems().filter(function (item) {
            if (!query) return true;
            return item.label.toLowerCase().includes(query) || item.meta.toLowerCase().includes(query);
          }).slice(0, 30);
          state.commandPaletteItems = items;
          if (state.commandPaletteIndex >= items.length) {
            state.commandPaletteIndex = 0;
          }
          if (items.length === 0) {
            list.innerHTML = '<div class="empty">No matches.</div>';
            return;
          }
          list.innerHTML = items.map(function (item, index) {
            return '<div class="cmd-item' + (index === state.commandPaletteIndex ? ' selected' : '') + '" data-action="command-item" data-index="' + escapeHtml(String(index)) + '">' +
              '<div class="cmd-item-label">' + escapeHtml(item.label) + '</div>' +
              '<div class="cmd-item-meta">' + escapeHtml(item.meta) + '</div>' +
            '</div>';
          }).join('');
        }

        function openCommandPalette() {
          state.commandPaletteOpen = true;
          state.commandPaletteQuery = '';
          state.commandPaletteIndex = 0;
          $('command-palette-overlay').classList.add('open');
          $('command-palette-overlay').setAttribute('aria-hidden', 'false');
          $('command-palette-input').value = '';
          renderCommandPalette();
          $('command-palette-input').focus();
        }

        function closeCommandPalette() {
          state.commandPaletteOpen = false;
          $('command-palette-overlay').classList.remove('open');
          $('command-palette-overlay').setAttribute('aria-hidden', 'true');
        }

        function activateCommandPaletteSelection(index) {
          var item = state.commandPaletteItems[index];
          if (!item) return;
          closeCommandPalette();
          item.run();
        }

        /* ── Event binding ── */
        function bindEvents() {
          /* Token drawer toggle */
          $('token-toggle').addEventListener('click', function () {
            var drawer = $('token-drawer');
            if (drawer.style.display === 'none') {
              drawer.style.display = '';
              drawer.style.animation = 'drawerSlide var(--duration) var(--ease-out) both';
            } else {
              drawer.style.display = 'none';
            }
          });

          $('save-token').addEventListener('click', function () {
            state.token = $('token-input').value.trim();
            if (state.token) {
              localStorage.setItem(TOKEN_KEY, state.token);
              $('save-token').textContent = 'Saved \\u2713';
              setTimeout(function () { $('save-token').textContent = 'Save'; }, 2000);
            } else {
              $('save-token').textContent = 'Empty!';
              setTimeout(function () { $('save-token').textContent = 'Save'; }, 2000);
              return;
            }
            connectStream();
            connectDashboardStream();
            refreshDashboard();
          });

          $('clear-token').addEventListener('click', function () {
            state.token = '';
            state.connectionId = '';
            $('token-input').value = '';
            localStorage.removeItem(TOKEN_KEY);
            if (state.eventSource) {
              state.eventSource.close();
              state.eventSource = null;
            }
            if (state.dashboardEventSource) {
              state.dashboardEventSource.close();
              state.dashboardEventSource = null;
            }
            updateConnectionState('warn', 'Token required');
            refreshDashboard();
          });

          /* Rail navigation */
          document.querySelector('.rail-center').addEventListener('click', function (e) {
            var tab = e.target.closest ? e.target.closest('.rail-tab') : null;
            if (!tab && e.target.classList && e.target.classList.contains('rail-tab')) tab = e.target;
            if (tab) switchView(tab.getAttribute('data-view'));
          });

          document.querySelector('.rail-brand').addEventListener('click', function () {
            switchView('today');
          });

          /* Proposal filter (kanban replaces flat filter; guard for backward compat) */
          var proposalFilterEl = $('proposal-filter');
          if (proposalFilterEl) {
            proposalFilterEl.addEventListener('click', function (event) {
              var target = event.target;
              if (!(target instanceof HTMLElement) || !target.dataset.filter) return;
              state.proposalFilter = target.dataset.filter;
              var btns = proposalFilterEl.querySelectorAll('button');
              for (var i = 0; i < btns.length; i++) {
                btns[i].className = btns[i].dataset.filter === state.proposalFilter ? 'secondary active' : 'secondary';
              }
              refreshDashboard();
            });
          }

          /* Stakeholder commitment filter */
          $('sh-commitment-filter').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement) || !target.dataset.filter) return;
            shCommitmentFilter = target.dataset.filter;
            var btns = $('sh-commitment-filter').querySelectorAll('button');
            for (var i = 0; i < btns.length; i++) {
              btns[i].className = btns[i].dataset.filter === shCommitmentFilter ? 'secondary active' : 'secondary';
            }
            renderShCommitments(_shCommitmentsCache);
          });

          $('people-filter').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement) || !target.dataset.filter) return;
            state.peopleFilter = target.dataset.filter;
            var btns = $('people-filter').querySelectorAll('button');
            for (var i = 0; i < btns.length; i++) {
              btns[i].className = btns[i].dataset.filter === state.peopleFilter ? 'secondary active' : 'secondary';
            }
            renderShContacts();
          });

          $('people-account-filter').addEventListener('change', function (event) {
            state.peopleAccountFilter = event.target.value || 'all';
            renderShContacts();
          });

          $('send-prompt').addEventListener('click', sendPrompt);
          $('cancel-prompt').addEventListener('click', cancelPrompt);
          $('restart-daemon').addEventListener('click', restartDaemon);
          $('refresh-dashboard').addEventListener('click', refreshDashboard);
          $('apply-model').addEventListener('click', applyModel);
          $('reconnect-stream').addEventListener('click', function () {
            connectStream();
            connectDashboardStream();
          });
          $('toggle-router').addEventListener('click', function () {
            var enabled = $('router-label').textContent !== 'Auto-routing on';
            setAutoRouting(enabled);
          });

          $('autopilot-modes').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) {
              return;
            }
            if (target.dataset.action === 'apply-autopilot') {
              applyAutopilot(target.dataset.mode);
            }
          });

          $('prompt-input').addEventListener('keydown', function (event) {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              sendPrompt();
            }
          });

          document.querySelectorAll('.quick-action').forEach(function (button) {
            button.addEventListener('click', function () {
              $('prompt-input').value = button.getAttribute('data-prompt') || '';
              $('prompt-input').focus();
              switchView('comms');
            });
          });

          $('today-quick-actions').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) {
              return;
            }
            if (target.dataset.action === 'today-prompt') {
              $('prompt-input').value = target.dataset.prompt || '';
              $('prompt-input').focus();
              switchView('comms');
              return;
            }
            if (target.dataset.action === 'today-view') {
              switchView(target.dataset.view || 'today');
            }
          });

          $('today-workflow-triggers').addEventListener('click', async function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) return;
            var btn = target.closest ? target.closest('[data-action="run-workflow"]') : null;
            if (!btn) return;
            var slug = btn.dataset.slug;
            if (!slug || btn.disabled) return;
            btn.disabled = true;
            btn.classList.add('running');
            var origText = btn.textContent;
            btn.textContent = '\u23F3 Running\u2026';
            try {
              var result = await apiFetch('/workflows/' + encodeURIComponent(slug) + '/run', { method: 'POST' });
              btn.textContent = '\u2705 Triggered';
              pushActivityEvent({
                timestamp: new Date().toISOString(),
                kind: 'workflow',
                event: 'started',
                title: slug,
                detail: 'Manual run triggered from Today quick actions (run #' + (result.runId || '?') + ')',
                refKind: 'run',
                refId: result.runId || 0
              });
              setTimeout(function () {
                btn.disabled = false;
                btn.classList.remove('running');
                btn.textContent = origText;
              }, 3000);
              await refreshDashboard();
            } catch (err) {
              btn.textContent = '\u274C Failed';
              setTimeout(function () {
                btn.disabled = false;
                btn.classList.remove('running');
                btn.textContent = origText;
              }, 3000);
              appendMessage('system', 'Workflow', err instanceof Error ? err.message : String(err), '');
            }
          });

          $('proposals-list').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) {
              return;
            }
            var actionEl = target.closest ? target.closest('[data-action]') : target;
            if (actionEl && actionEl.dataset.action === 'proposal-decision') {
              event.preventDefault();
              event.stopPropagation();
              postDecision(actionEl.dataset.id, actionEl.dataset.decision, '', actionEl);
              return;
            }
            if (actionEl && actionEl.dataset.action === 'proposal-reject-open') {
              event.preventDefault();
              event.stopPropagation();
              openRejectComposer(actionEl.dataset.id);
              return;
            }
            if (actionEl && actionEl.dataset.action === 'proposal-reject-submit') {
              event.preventDefault();
              event.stopPropagation();
              var input = $('proposal-reject-input-' + actionEl.dataset.id);
              postDecision(actionEl.dataset.id, 'rejected', input ? input.value.trim() : '', actionEl);
              return;
            }
            if (actionEl && actionEl.dataset.action === 'proposal-reject-cancel') {
              event.preventDefault();
              event.stopPropagation();
              state.proposalRejectId = null;
              renderProposals(state.lastDashboardData && state.lastDashboardData.proposals ? state.lastDashboardData.proposals : []);
              return;
            }
            if (target.closest && target.closest('.proposal-payload')) {
              event.stopPropagation();
              return;
            }
            var item = actionEl && actionEl.dataset.action === 'proposal-detail'
              ? actionEl
              : (target.closest ? target.closest('[data-action="proposal-detail"]') : null);
            if (item) {
              loadProposalDetail(item.dataset.id);
            }
          });

          $('decision-history-list').addEventListener('click', function (event) {
            var target = event.target;
            var item = target.closest ? target.closest('[data-action="proposal-detail"]') : null;
            if (item) {
              switchView('decisions');
              loadProposalDetail(item.dataset.id);
            }
          });

          $('runs-list').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) {
              return;
            }
            var actionEl = target.closest ? target.closest('[data-action]') : target;
            if (!actionEl) return;
            var action = actionEl.dataset.action;
            var id = actionEl.dataset.id;

            if (action === 'toggle-run' && id) {
              var runItem = actionEl.closest('.run-item');
              if (runItem) {
                var wasExpanded = runItem.classList.contains('expanded');
                runItem.classList.toggle('expanded');
                state.expandedRunIds[id] = !wasExpanded;
                if (!wasExpanded) {
                  loadRunTraces(id);
                }
              }
              return;
            }
            if (action === 'run-detail' && id) {
              loadRunDetail(id);
            }
          });

          $('detail-panel').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) {
              return;
            }
            if (target.dataset.action === 'detail-decision') {
              if (target.dataset.decision === 'rejected') {
                openRejectComposer(target.dataset.id);
              } else {
                postDecision(target.dataset.id, target.dataset.decision, '', target);
              }
            }
          });

          $('people-radar-list').addEventListener('click', function (event) {
            var target = event.target;
            var item = target.closest ? target.closest('[data-action="person-select"]') : null;
            if (item) {
              loadPersonDetail(item.dataset.id);
            }
          });

          $('sh-contacts-list').addEventListener('click', function (event) {
            var target = event.target;
            var item = target.closest ? target.closest('[data-action="person-select"]') : null;
            if (item) {
              loadPersonDetail(item.dataset.id);
            }
          });

          $('workflows-list').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) {
              return;
            }
            if (target.dataset.action === 'run-workflow') {
              runWorkflowNow(target.dataset.slug);
              return;
            }
            if (target.dataset.action === 'toggle-workflow') {
              toggleWorkflow(target.dataset.slug, target.dataset.enabled === 'true');
            }
          });

          $('clear-detail').addEventListener('click', function () {
            state.selectedDetail = null;
            state.selectedProposalId = null;
            renderDetailPlaceholder('Select a proposal or workflow run to inspect the full context.');
          });

          $('timeline-list').addEventListener('click', function (event) {
            var target = event.target;
            while (target && target !== event.currentTarget) {
              if (target instanceof HTMLElement && target.dataset.action === 'timeline-detail') {
                if (target.dataset.refKind === 'proposal') loadProposalDetail(target.dataset.refId);
                else if (target.dataset.refKind === 'run') loadRunDetail(target.dataset.refId);
                return;
              }
              target = target.parentElement;
            }
          });

          $('activity-feed').addEventListener('click', function (event) {
            var target = event.target;
            while (target && target !== event.currentTarget) {
              if (target instanceof HTMLElement && target.dataset.action === 'activity-detail') {
                if (target.dataset.refKind === 'proposal') loadProposalDetail(target.dataset.refId);
                else if (target.dataset.refKind === 'run') loadRunDetail(target.dataset.refId);
                return;
              }
              target = target.parentElement;
            }
          });

          $('command-palette-overlay').addEventListener('click', function (event) {
            if (event.target === event.currentTarget) {
              closeCommandPalette();
            }
          });

          $('command-palette-input').addEventListener('input', function (event) {
            state.commandPaletteQuery = event.target.value || '';
            state.commandPaletteIndex = 0;
            renderCommandPalette();
          });

          $('command-palette-input').addEventListener('keydown', function (event) {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              state.commandPaletteIndex = Math.min(state.commandPaletteIndex + 1, Math.max(state.commandPaletteItems.length - 1, 0));
              renderCommandPalette();
              return;
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              state.commandPaletteIndex = Math.max(state.commandPaletteIndex - 1, 0);
              renderCommandPalette();
              return;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              activateCommandPaletteSelection(state.commandPaletteIndex);
            }
          });

          $('command-palette-list').addEventListener('click', function (event) {
            var target = event.target;
            var item = target.closest ? target.closest('[data-action="command-item"]') : null;
            if (item) {
              activateCommandPaletteSelection(Number(item.dataset.index));
            }
          });

          document.addEventListener('keydown', function (event) {
            var tagName = event.target && event.target.tagName ? event.target.tagName.toUpperCase() : '';
            var isTyping = tagName === 'INPUT' || tagName === 'TEXTAREA' || (event.target && event.target.isContentEditable);

            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
              event.preventDefault();
              if (state.commandPaletteOpen) closeCommandPalette();
              else openCommandPalette();
              return;
            }

            if (!isTyping && event.key === '/') {
              event.preventDefault();
              openCommandPalette();
              return;
            }

            if (event.key === 'Escape') {
              if (state.commandPaletteOpen) {
                event.preventDefault();
                closeCommandPalette();
                return;
              }
              if (state.proposalRejectId) {
                state.proposalRejectId = null;
                renderProposals(state.lastDashboardData && state.lastDashboardData.proposals ? state.lastDashboardData.proposals : []);
                return;
              }
            }

            if (isTyping) {
              return;
            }

            if (/^[1-7]$/.test(event.key)) {
              switchView(VIEW_ORDER[Number(event.key) - 1]);
              return;
            }

            if (state.currentView === 'decisions') {
              if (event.key === 'j') {
                event.preventDefault();
                moveProposalSelection(1);
                return;
              }
              if (event.key === 'k') {
                event.preventDefault();
                moveProposalSelection(-1);
                return;
              }
              if (event.key === 'a' && state.selectedProposalId) {
                event.preventDefault();
                postDecision(state.selectedProposalId, 'approved', '', document.querySelector('[data-action="proposal-detail"][data-id="' + state.selectedProposalId + '"]'));
                return;
              }
              if (event.key === 'r' && state.selectedProposalId) {
                event.preventDefault();
                openRejectComposer(state.selectedProposalId);
                return;
              }
              if (event.key === 'e' && state.selectedProposalId) {
                event.preventDefault();
                loadProposalDetail(state.selectedProposalId);
                return;
              }
            }

            if (event.key === 'r') {
              event.preventDefault();
              refreshDashboard();
              return;
            }

            if (event.key === 'n') {
              event.preventDefault();
              prepNextMeeting();
              return;
            }
          });
        }

        /* ── Init ── */
        initHeroGreeting();
        $('token-input').value = state.token;
        bindEvents();
        connectStream();
        connectDashboardStream();
        refreshDashboard();
        state.refreshTimer = window.setInterval(refreshDashboard, 30000);
      })();
    </script>
  </body>
</html>`;
}

export { DASHBOARD_QUICK_PROMPTS };
