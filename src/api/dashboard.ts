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
    <link href="https://fonts.googleapis.com/css2?family=Syne:wght@600;700;800&family=Outfit:wght@300;400;500;600&family=Azeret+Mono:wght@400;500;600&display=swap" rel="stylesheet">
    <style>
      :root {
        color-scheme: dark;
        --bg: #0a0e1a;
        --bg-subtle: #0f1424;
        --surface: #141926;
        --surface-raised: #1a2033;
        --surface-overlay: rgba(20, 25, 38, 0.95);
        --border: rgba(148, 163, 184, 0.10);
        --border-subtle: rgba(148, 163, 184, 0.06);
        --border-focus: rgba(245, 158, 11, 0.40);
        --text: #e8ecf4;
        --text-secondary: #8b97b0;
        --text-tertiary: #5b6580;
        --accent: #f59e0b;
        --accent-muted: rgba(245, 158, 11, 0.18);
        --accent-strong: #d97706;
        --accent-glow: rgba(245, 158, 11, 0.08);
        --good: #14b8a6;
        --good-muted: rgba(20, 184, 166, 0.15);
        --warn: #f59e0b;
        --warn-muted: rgba(245, 158, 11, 0.15);
        --bad: #ef4444;
        --bad-muted: rgba(239, 68, 68, 0.12);
        --info: #6366f1;
        --info-muted: rgba(99, 102, 241, 0.12);
        --radius-sm: 8px;
        --radius: 12px;
        --radius-lg: 16px;
        --shadow: 0 4px 24px rgba(0, 0, 0, 0.40);
        --shadow-lg: 0 12px 48px rgba(0, 0, 0, 0.50);
        --font-display: 'Syne', sans-serif;
        --font-body: 'Outfit', sans-serif;
        --font-mono: 'Azeret Mono', monospace;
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
          radial-gradient(ellipse at 0% 0%, rgba(245, 158, 11, 0.04), transparent 50%);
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
        border-color: var(--border);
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
        transition: border-color var(--duration) ease;
      }
      .panel:hover { border-color: rgba(148, 163, 184, 0.18); }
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

      .cos-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 14px;
      }
      .cos-card {
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 16px;
        background: var(--surface-raised);
        transition: border-color var(--duration-fast) ease;
        cursor: pointer;
      }
      .cos-card:hover { border-color: var(--accent); }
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
        font-family: var(--font-mono);
        font-size: 32px;
        font-weight: 600;
        margin-bottom: 6px;
        line-height: 1;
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
        gap: 6px;
        max-height: calc(100vh - var(--rail-height) - 120px);
        overflow-y: auto;
        padding-right: 4px;
      }
      .activity-item {
        display: grid;
        grid-template-columns: 10px 1fr auto;
        gap: 10px;
        align-items: center;
        padding: 8px 10px;
        border-radius: var(--radius-sm);
        background: var(--bg-subtle);
        border: 1px solid var(--border-subtle);
        cursor: pointer;
        font-size: 13px;
        line-height: 1.4;
        transition: background var(--duration-fast) ease;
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
      }
      .activity-dot.accent { background: var(--accent); }
      .activity-dot.good { background: var(--good); }
      .activity-dot.warn { background: var(--warn); }
      .activity-dot.bad { background: var(--bad); }
      .activity-body {
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .activity-time {
        color: var(--text-tertiary);
        font-size: 11px;
        font-family: var(--font-mono);
        white-space: nowrap;
      }

      /* ── Decisions view ── */
      .decisions-layout {
        display: grid;
        grid-template-columns: 300px 1fr 320px;
        gap: 20px;
        min-height: calc(100vh - var(--rail-height) - 48px);
      }
      .decisions-list {
        overflow-y: auto;
        max-height: calc(100vh - var(--rail-height) - 48px);
      }
      .decisions-detail { overflow-y: auto; }
      .decisions-timeline {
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
        animation: pulse 2s ease-in-out infinite;
      }
      @keyframes pulse {
        0%, 100% { box-shadow: 0 0 0 3px var(--accent-muted); }
        50% { box-shadow: 0 0 0 6px rgba(245, 158, 11, 0.08); }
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
        padding: 8px 0;
      }
      .mono { font-family: var(--font-mono); }

      /* scrollbar */
      ::-webkit-scrollbar { width: 6px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: rgba(148,163,184,0.15); border-radius: 3px; }
      ::-webkit-scrollbar-thumb:hover { background: rgba(148,163,184,0.25); }
    </style>
  </head>
  <body>

    <!-- ── RAIL ── -->
    <nav class="rail">
      <div class="rail-left">
        <a class="rail-brand" data-view="pulse">\u25C6 MAX</a>
        <span class="rail-view-title" id="view-title">PULSE</span>
      </div>
      <div class="rail-center">
        <button class="rail-tab active" data-view="pulse">Pulse</button>
        <button class="rail-tab" data-view="decisions">Decisions <span class="rail-badge" id="decisions-badge"></span></button>
        <button class="rail-tab" data-view="comms">Comms</button>
        <button class="rail-tab" data-view="ops">Ops</button>
        <button class="rail-tab" data-view="stakeholders">Stakeholders <span class="rail-badge sh-stakeholder-badge" id="stakeholders-badge"></span></button>
        <button class="rail-tab" data-view="system">System</button>
      </div>
      <div class="rail-right">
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

      <!-- ═══ PULSE ═══ -->
      <section class="view" data-view="pulse">
        <div class="pulse-layout">
          <div class="pulse-main">
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h2>Chief of staff command center</h2>
                  <p>See what matters now, what needs a decision, and where follow-through may slip.</p>
                </div>
                <button id="refresh-dashboard" type="button" class="secondary">Refresh</button>
              </div>
              <div id="cos-grid" class="cos-grid" style="margin-bottom: 14px"></div>
              <div id="overview-grid" class="overview-grid"></div>
            </div>
          </div>
          <div class="pulse-sidebar">
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h3>Activity feed</h3>
                  <p>Live stream of what Max is doing right now.</p>
                </div>
              </div>
              <div id="activity-feed" class="activity-feed">
                <div class="empty">Loading activity...</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══ DECISIONS ═══ -->
      <section class="view" data-view="decisions" style="display:none">
        <div class="decisions-layout">
          <div class="decisions-list">
            <div class="panel">
              <div class="panel-header">
                <div>
                  <h3>Proposals</h3>
                </div>
              </div>
              <div class="proposal-filter" id="proposal-filter">
                <button class="secondary active" data-filter="all">All</button>
                <button class="secondary" data-filter="pending">Pending</button>
                <button class="secondary" data-filter="approved">Approved</button>
                <button class="secondary" data-filter="rejected">Rejected</button>
                <button class="secondary" data-filter="failed">Failed</button>
              </div>
              <div id="proposals-list" class="list"></div>
            </div>
          </div>
          <div class="decisions-detail">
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
          </div>
          <div class="decisions-timeline">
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
                  <p>See what the daemon just did.</p>
                </div>
              </div>
              <div id="runs-list" class="list"></div>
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

      <!-- ═══ STAKEHOLDERS ═══ -->
      <section class="view" data-view="stakeholders" style="display:none">
        <div class="stakeholders-layout">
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
                <p>Recent stakeholder decisions with linked contacts and accounts.</p>
              </div>
            </div>
            <div id="sh-decisions-list">
              <div class="empty">Loading decisions...</div>
            </div>
          </div>
          <div class="panel stakeholders-full-width">
            <div class="panel-header">
              <div>
                <h2>Contact health</h2>
                <p>Contacts with recent decisions or open commitments.</p>
              </div>
            </div>
            <div id="sh-contacts-list">
              <div class="empty">Loading contacts...</div>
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

    </div>

    <script>
      (function () {
        var TOKEN_KEY = 'max.dashboard.token';
        var state = {
          token: localStorage.getItem(TOKEN_KEY) || '',
          eventSource: null,
          connectionId: '',
          pendingAssistantElement: null,
          refreshTimer: null,
          modelOptions: [],
          lastSnapshot: null,
          selectedDetail: null,
          timelineEvents: [],
          currentView: 'pulse',
          selectedProposalId: null,
          proposalFilter: 'all'
        };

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
          var titles = { pulse: 'PULSE', decisions: 'DECISIONS', comms: 'COMMS', ops: 'OPS', stakeholders: 'STAKEHOLDERS', system: 'SYSTEM' };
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

        function setRefreshLabel() {
          $('refresh-label').textContent = new Date().toLocaleTimeString();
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

        /* ── Render: Pulse ── */
        function renderChiefOfStaffView(data) {
          var proposals = Array.isArray(data.proposals) ? data.proposals : [];
          var runs = Array.isArray(data.runs) ? data.runs : [];
          var workflows = Array.isArray(data.workflows) ? data.workflows : [];
          var workers = data.status && Array.isArray(data.status.workers) ? data.status.workers : [];
          var pendingProposals = proposals.filter(function (proposal) { return proposal.status === 'pending'; });
          var failedRuns = runs.filter(function (run) { return run.status === 'failed'; });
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
        function renderProposals(proposals) {
          if (!Array.isArray(proposals) || proposals.length === 0) {
            $('proposals-list').innerHTML = '<div class="empty">No recent automation proposals.</div>';
            return;
          }

          var filtered = proposals;
          if (state.proposalFilter !== 'all') {
            filtered = proposals.filter(function (p) { return p.status === state.proposalFilter; });
          }
          filtered.sort(function (a, b) {
            if (a.status === 'pending' && b.status !== 'pending') return -1;
            if (a.status !== 'pending' && b.status === 'pending') return 1;
            return 0;
          });

          if (filtered.length === 0) {
            $('proposals-list').innerHTML = '<div class="empty">No proposals match this filter.</div>';
            return;
          }

          $('proposals-list').innerHTML = filtered.map(function (proposal) {
            var canDecide = proposal.status === 'pending';
            var urgency = proposalUrgency(proposal);
            var urgencyBadge = urgency
              ? '<span class="urgency-badge urgency-' + urgency + '">' + urgency + '</span>'
              : '';
            var sourceTag = proposal.sourceWorkflow
              ? '<div class="source-workflow">via ' + escapeHtml(proposal.sourceWorkflow) + '</div>'
              : '';
            var outcomeLine = '';
            if (proposal.status === 'applied' && proposal.resultNote) {
              outcomeLine = '<div class="outcome-line success">' + escapeHtml(proposal.resultNote) + '</div>';
            } else if (proposal.status === 'failed' && proposal.resultNote) {
              outcomeLine = '<div class="outcome-line failure">' + escapeHtml(proposal.resultNote) + '</div>';
            }
            var isSelected = state.selectedProposalId === String(proposal.id);
            return '' +
              '<div class="list-item' + (isSelected ? ' selected' : '') + '" style="cursor:pointer" data-action="proposal-detail" data-id="' + escapeHtml(String(proposal.id)) + '">' +
                '<div class="list-item-header">' +
                  '<div><div class="list-item-title">' + escapeHtml(proposal.title || ('Proposal #' + proposal.id)) + urgencyBadge + '</div>' +
                  '<div class="list-item-meta">' + escapeHtml((proposal.kind || 'unknown') + ' / ' + (proposal.action || 'action')) + '</div></div>' +
                  '<div class="list-item-meta">#' + escapeHtml(String(proposal.id)) + ' | ' + escapeHtml(proposal.status || 'unknown') + '</div>' +
                '</div>' +
                '<div class="list-item-summary">' + escapeHtml(proposal.summary || '') + '</div>' +
                sourceTag +
                '<div class="list-item-meta" style="margin-top: 8px">Created: ' + escapeHtml(formatDate(proposal.createdAt || proposal.created_at)) + '</div>' +
                outcomeLine +
                '<div class="list-item-actions">' +
                  (canDecide
                    ? '<button type="button" class="good" data-action="proposal-decision" data-id="' + escapeHtml(String(proposal.id)) + '" data-decision="approved">Approve</button>' +
                      '<button type="button" class="bad" data-action="proposal-decision" data-id="' + escapeHtml(String(proposal.id)) + '" data-decision="rejected">Reject</button>'
                    : '<button type="button" class="secondary" disabled>Status: ' + escapeHtml(proposal.status || 'unknown') + '</button>') +
                '</div>' +
              '</div>';
          }).join('');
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
            return '' +
              '<div class="list-item">' +
                '<div class="list-item-header">' +
                  '<div><div class="list-item-title">' + escapeHtml(run.workflowSlug || 'workflow') + '</div>' +
                  '<div class="list-item-meta">' + escapeHtml(run.triggerKind || 'unknown trigger') + '</div></div>' +
                  '<div class="list-item-meta">#' + escapeHtml(String(run.id)) + ' | ' + escapeHtml(run.status || 'unknown') + '</div>' +
                '</div>' +
                '<div class="list-item-meta">Started: ' + escapeHtml(formatDate(run.startedAt || run.createdAt)) + '</div>' +
                (run.errorMessage ? '<div class="list-item-summary" style="margin-top: 8px">' + escapeHtml(run.errorMessage) + '</div>' : '') +
                '<div class="list-item-actions"><button type="button" class="ghost-button" data-action="run-detail" data-id="' + escapeHtml(String(run.id)) + '">View details</button></div>' +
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
          var entitiesBlock = detail.kind === 'proposal' && Array.isArray(detail.data.entities) && detail.data.entities.length > 0
            ? '<div class="detail-section"><h4>Linked entities</h4><pre class="detail-pre">' + escapeHtml(detail.data.entities.map(function (entity) {
                return '\\u2022 ' + (entity.entityType || 'entity') + ' / ' + (entity.sourceSystem || 'unknown') + ' / ' + (entity.canonicalId || entity.entityId || 'unknown');
              }).join('\\n')) + '</pre></div>'
            : '';
          var payloadBlock = detail.kind === 'proposal' && detail.data.payload_json
            ? '<div class="detail-section"><h4>Payload</h4><pre class="detail-pre">' + escapeHtml(detail.data.payload_json) + '</pre></div>'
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

        function renderActivityFeed(events) {
          if (!Array.isArray(events) || events.length === 0) {
            $('activity-feed').innerHTML = '<div class="empty">No recent activity.</div>';
            return;
          }

          $('activity-feed').innerHTML = events.slice(0, 15).map(function (ev) {
            var colorClass = timelineDotClass(ev);
            var verb = activityVerb(ev);
            return '' +
              '<div class="activity-item" data-action="activity-detail" data-ref-kind="' + escapeHtml(ev.refKind) + '" data-ref-id="' + escapeHtml(String(ev.refId)) + '">' +
                '<div class="activity-dot ' + colorClass + '"></div>' +
                '<div class="activity-body"><strong>' + escapeHtml(verb) + '</strong> ' + escapeHtml(ev.title) + '</div>' +
                '<div class="activity-time">' + escapeHtml(relativeTime(ev.timestamp)) + '</div>' +
              '</div>';
          }).join('');
        }

        /* ── API actions ── */
        async function loadProposalDetail(id) {
          try {
            state.selectedProposalId = String(id);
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
            el.innerHTML = '<div class="empty">No stakeholder decisions recorded yet.</div>';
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

        function renderShContacts(decisions, commitments) {
          var el = $('sh-contacts-list');
          if (!el) return;

          // Build contact map from decisions + commitments
          var contactMap = {};
          (decisions || []).forEach(function (d) {
            if (!d.contact_id || !d.contact_name) return;
            if (!contactMap[d.contact_id]) {
              contactMap[d.contact_id] = { id: d.contact_id, name: d.contact_name, account: d.account_name, decisions: [], commitments: [] };
            }
            contactMap[d.contact_id].decisions.push(d);
          });
          (commitments || []).forEach(function (c) {
            if (!c.contact_id || !c.contact_name) return;
            if (!contactMap[c.contact_id]) {
              contactMap[c.contact_id] = { id: c.contact_id, name: c.contact_name, account: c.account_name, decisions: [], commitments: [] };
            }
            contactMap[c.contact_id].commitments.push(c);
          });

          var contacts = Object.keys(contactMap).map(function (id) { return contactMap[id]; });

          // Sort: contacts with overdue commitments first, then by total activity
          contacts.sort(function (a, b) {
            var aOverdue = a.commitments.filter(function (c) { return c.status === 'overdue'; }).length;
            var bOverdue = b.commitments.filter(function (c) { return c.status === 'overdue'; }).length;
            if (aOverdue !== bOverdue) return bOverdue - aOverdue;
            return (b.decisions.length + b.commitments.length) - (a.decisions.length + a.commitments.length);
          });

          if (contacts.length === 0) {
            el.innerHTML = '<div class="empty">No contacts with stakeholder activity yet.</div>';
            return;
          }

          el.innerHTML = contacts.slice(0, 20).map(function (contact) {
            var overdueCount = contact.commitments.filter(function (c) { return c.status === 'overdue'; }).length;
            var openCount = contact.commitments.filter(function (c) { return c.status === 'open'; }).length;
            var chips = [];
            chips.push('<span class="sh-chip">' + contact.decisions.length + ' decision' + (contact.decisions.length !== 1 ? 's' : '') + '</span>');
            if (openCount > 0) chips.push('<span class="sh-chip">' + openCount + ' open</span>');
            if (overdueCount > 0) chips.push('<span class="sh-chip risk">' + overdueCount + ' overdue</span>');
            return '' +
              '<div class="sh-contact-card">' +
                '<h4>👤 ' + escapeHtml(contact.name) + '</h4>' +
                (contact.account ? '<div class="sh-card-meta">' + escapeHtml(contact.account) + '</div>' : '') +
                '<div class="sh-card-chips">' + chips.join('') + '</div>' +
              '</div>';
          }).join('');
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
            var atRiskCount = renderShAtRisk(_shCommitmentsCache);
            renderShContacts(_shDecisionsCache, _shCommitmentsCache);

            // Update badge
            var badgeEl = $('stakeholders-badge');
            var overdueTotal = _shCommitmentsCache.filter(function (c) { return c.status === 'overdue'; }).length;
            if (badgeEl) badgeEl.textContent = overdueTotal > 0 ? String(overdueTotal) : '';
          } catch (err) {
            // Silently fail; the empty states will remain
          }
        }

        /* ── Refresh ── */
        async function refreshDashboard() {
          if (!state.token) {
            $('model-label').textContent = 'Token required';
            $('router-label').textContent = 'Token required';
            $('model-select').innerHTML = '<option value="">Token required</option>';
            $('router-summary').textContent = 'Paste the API token to control routing.';
            $('toggle-router').textContent = 'Toggle auto-routing';
            $('autopilot-summary').textContent = 'Paste the API token to set Max autonomy.';
            $('autopilot-modes').innerHTML = '<div class="empty">Paste the API token to tune autopilot.</div>';
            $('overview-grid').innerHTML = '<div class="empty">Paste the API token to load the dashboard.</div>';
            $('workflows-list').innerHTML = '<div class="empty">Paste the API token to inspect workflows.</div>';
            $('proposals-list').innerHTML = '<div class="empty">Paste the API token to inspect proposals.</div>';
            $('sessions-list').innerHTML = '<div class="empty">Paste the API token to inspect workers.</div>';
            $('runs-list').innerHTML = '<div class="empty">Paste the API token to inspect recent runs.</div>';
            $('capabilities-list').innerHTML = '<div class="empty">Paste the API token to inspect capabilities.</div>';
            $('sh-decisions-list').innerHTML = '<div class="empty">Paste the API token to load stakeholder data.</div>';
            $('sh-commitments-list').innerHTML = '<div class="empty">Paste the API token to load stakeholder data.</div>';
            $('sh-atrisk-list').innerHTML = '<div class="empty">Paste the API token to load stakeholder data.</div>';
            $('sh-contacts-list').innerHTML = '<div class="empty">Paste the API token to load stakeholder data.</div>';
            return;
          }

          try {
            var timelinePromise = apiFetch('/dashboard/timeline').catch(function () { return null; });
            var results = await Promise.all([apiFetch('/dashboard/bootstrap'), apiFetch('/models'), timelinePromise]);
            var data = results[0];
            var modelData = results[1];
            var timelineData = results[2];
            $('model-label').textContent = data.model && data.model.model ? data.model.model : 'unknown';
            $('router-label').textContent = data.auto ? (data.auto.enabled ? 'Auto-routing on' : 'Auto-routing off') : 'unknown';

            /* Update decisions badge */
            var pendingCount = (Array.isArray(data.proposals) ? data.proposals : []).filter(function (p) { return p.status === 'pending'; }).length;
            $('decisions-badge').textContent = pendingCount > 0 ? String(pendingCount) : '';

            renderChiefOfStaffView(data);
            renderOverview(data);
            renderAutopilot(data.autopilot);
            renderControls(data, modelData);
            renderWorkflows(data.workflows || []);
            renderProposals(data.proposals || []);
            renderSessions(data.sessions || []);
            renderRuns(data.runs || []);
            renderCapabilities(data);
            loadStakeholderData();
            if (timelineData && Array.isArray(timelineData.events)) {
              state.timelineEvents = timelineData.events;
              renderTimeline(timelineData.events);
              renderActivityFeed(timelineData.events);
            }
            if (state.selectedDetail) {
              if (state.selectedDetail.kind === 'proposal') {
                loadProposalDetail(state.selectedDetail.id);
              } else if (state.selectedDetail.kind === 'run') {
                loadRunDetail(state.selectedDetail.id);
              }
            }
            setRefreshLabel();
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

        async function postDecision(id, decision) {
          try {
            await apiFetch('/proposals/' + encodeURIComponent(id) + '/decision', {
              method: 'POST',
              body: JSON.stringify({ decision: decision })
            });
            await refreshDashboard();
          } catch (err) {
            appendMessage('system', 'Proposal', err instanceof Error ? err.message : String(err), '');
          }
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
            switchView('pulse');
          });

          /* Proposal filter */
          $('proposal-filter').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement) || !target.dataset.filter) return;
            state.proposalFilter = target.dataset.filter;
            var btns = $('proposal-filter').querySelectorAll('button');
            for (var i = 0; i < btns.length; i++) {
              btns[i].className = btns[i].dataset.filter === state.proposalFilter ? 'secondary active' : 'secondary';
            }
            refreshDashboard();
          });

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

          $('send-prompt').addEventListener('click', sendPrompt);
          $('cancel-prompt').addEventListener('click', cancelPrompt);
          $('restart-daemon').addEventListener('click', restartDaemon);
          $('refresh-dashboard').addEventListener('click', refreshDashboard);
          $('apply-model').addEventListener('click', applyModel);
          $('reconnect-stream').addEventListener('click', connectStream);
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

          $('proposals-list').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) {
              return;
            }
            if (target.dataset.action === 'proposal-decision') {
              postDecision(target.dataset.id, target.dataset.decision);
              return;
            }
            if (target.dataset.action === 'proposal-detail') {
              loadProposalDetail(target.dataset.id);
              return;
            }
            /* Click on list-item to select */
            var item = target.closest ? target.closest('.list-item') : null;
            if (item && item.dataset.action === 'proposal-detail') {
              loadProposalDetail(item.dataset.id);
            }
          });

          $('runs-list').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) {
              return;
            }
            if (target.dataset.action === 'run-detail') {
              loadRunDetail(target.dataset.id);
            }
          });

          $('detail-panel').addEventListener('click', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLElement)) {
              return;
            }
            if (target.dataset.action === 'detail-decision') {
              postDecision(target.dataset.id, target.dataset.decision);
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
        }

        /* ── Init ── */
        $('token-input').value = state.token;
        bindEvents();
        connectStream();
        refreshDashboard();
        state.refreshTimer = window.setInterval(refreshDashboard, 15000);
      })();
    </script>
  </body>
</html>`;
}

export { DASHBOARD_QUICK_PROMPTS };
