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
    <style>
      :root {
        color-scheme: dark;
        --bg: #0b1020;
        --panel: rgba(15, 23, 42, 0.88);
        --panel-strong: #111827;
        --panel-soft: rgba(30, 41, 59, 0.78);
        --border: rgba(148, 163, 184, 0.18);
        --text: #e5eefb;
        --muted: #9fb0c8;
        --accent: #60a5fa;
        --accent-strong: #3b82f6;
        --good: #34d399;
        --warn: #fbbf24;
        --bad: #f87171;
        --shadow: 0 18px 60px rgba(2, 6, 23, 0.34);
        --radius: 18px;
      }

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        min-height: 100vh;
        font-family: Inter, Segoe UI, Arial, sans-serif;
        color: var(--text);
        background:
          radial-gradient(circle at top left, rgba(59, 130, 246, 0.22), transparent 35%),
          radial-gradient(circle at top right, rgba(14, 165, 233, 0.16), transparent 30%),
          linear-gradient(180deg, #0b1020 0%, #0f172a 100%);
      }

      .shell {
        max-width: 1600px;
        margin: 0 auto;
        padding: 24px;
      }

      .hero {
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
        justify-content: space-between;
        align-items: flex-start;
        margin-bottom: 20px;
      }

      .hero-copy h1 {
        margin: 0 0 10px;
        font-size: 32px;
      }

      .hero-copy p {
        margin: 0;
        max-width: 760px;
        color: var(--muted);
        line-height: 1.55;
      }

      .token-panel,
      .panel,
      .card {
        background: var(--panel);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        box-shadow: var(--shadow);
        backdrop-filter: blur(14px);
      }

      .token-panel {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: center;
        padding: 16px;
        margin-bottom: 20px;
      }

      .token-panel label {
        min-width: 130px;
        color: var(--muted);
        font-size: 14px;
      }

      .token-panel .help {
        width: 100%;
        font-size: 13px;
        color: var(--muted);
      }

      input,
      textarea,
      select,
      button {
        font: inherit;
      }

      input,
      textarea {
        color: var(--text);
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(148, 163, 184, 0.24);
        border-radius: 12px;
        padding: 12px 14px;
      }

      input:focus,
      textarea:focus {
        outline: 2px solid rgba(96, 165, 250, 0.35);
        border-color: rgba(96, 165, 250, 0.55);
      }

      button {
        border: 0;
        border-radius: 12px;
        padding: 10px 14px;
        cursor: pointer;
        color: white;
        background: var(--accent-strong);
        transition: transform 120ms ease, opacity 120ms ease, background 120ms ease;
      }

      button:hover {
        transform: translateY(-1px);
      }

      button.secondary {
        color: var(--text);
        background: rgba(148, 163, 184, 0.18);
      }

      button.good {
        background: rgba(16, 185, 129, 0.85);
      }

      button.warn {
        background: rgba(245, 158, 11, 0.9);
      }

      button.bad {
        background: rgba(239, 68, 68, 0.9);
      }

      button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
        transform: none;
      }

      .status-bar {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        align-items: center;
        margin-bottom: 20px;
      }

      .pill {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        border-radius: 999px;
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(148, 163, 184, 0.18);
        color: var(--muted);
        font-size: 13px;
      }

      .pill strong {
        color: var(--text);
      }

      .layout {
        display: grid;
        grid-template-columns: minmax(300px, 2fr) minmax(320px, 1fr);
        gap: 20px;
      }

      .column {
        display: grid;
        gap: 20px;
        align-content: start;
      }

      .panel {
        padding: 18px;
      }

      .panel h2,
      .panel h3 {
        margin: 0 0 12px;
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
        color: var(--muted);
        font-size: 13px;
      }

      .overview-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 12px;
      }

      .card {
        padding: 14px;
      }

      .metric {
        font-size: 28px;
        font-weight: 700;
        margin-bottom: 6px;
      }

      .metric-label {
        color: var(--muted);
        font-size: 13px;
      }

      .quick-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-bottom: 14px;
      }

      .quick-action {
        background: rgba(96, 165, 250, 0.15);
        color: var(--text);
        border: 1px solid rgba(96, 165, 250, 0.24);
      }

      .compose {
        display: grid;
        gap: 12px;
      }

      .compose textarea {
        width: 100%;
        min-height: 120px;
        resize: vertical;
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

      .controls-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 14px;
      }

      .autopilot-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 12px;
      }

      .autopilot-card {
        padding: 14px;
        border-radius: 16px;
        border: 1px solid var(--border);
        background: rgba(15, 23, 42, 0.72);
      }

      .autopilot-card.active {
        border-color: rgba(96, 165, 250, 0.65);
        box-shadow: inset 0 0 0 1px rgba(96, 165, 250, 0.3);
      }

      .autopilot-card h4,
      .autopilot-card p {
        margin: 0;
      }

      .autopilot-card p {
        margin-top: 8px;
        color: var(--muted);
        line-height: 1.5;
        font-size: 13px;
      }

      .cos-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 14px;
      }

      .cos-card {
        border: 1px solid rgba(96, 165, 250, 0.14);
        border-radius: 16px;
        padding: 14px;
        background: linear-gradient(180deg, rgba(30, 41, 59, 0.72), rgba(15, 23, 42, 0.86));
      }

      .cos-card h3 {
        margin: 0 0 8px;
        font-size: 15px;
      }

      .cos-card p {
        margin: 0;
        color: var(--muted);
        font-size: 13px;
        line-height: 1.5;
        white-space: pre-wrap;
      }

      .cos-card strong {
        color: var(--text);
      }

      .section-stack {
        display: grid;
        gap: 12px;
      }

      .detail-panel {
        min-height: 320px;
      }

      .detail-block {
        display: grid;
        gap: 12px;
      }

      .detail-section {
        border: 1px solid rgba(148, 163, 184, 0.14);
        border-radius: 14px;
        padding: 12px 14px;
        background: rgba(15, 23, 42, 0.52);
      }

      .detail-section h4 {
        margin: 0 0 8px;
        font-size: 13px;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }

      .detail-pre {
        margin: 0;
        white-space: pre-wrap;
        word-break: break-word;
        font-size: 13px;
        line-height: 1.5;
        color: var(--text);
      }

      .ghost-button {
        color: var(--text);
        background: transparent;
        border: 1px solid rgba(148, 163, 184, 0.2);
      }

      .field {
        display: grid;
        gap: 8px;
      }

      .field span {
        color: var(--muted);
        font-size: 13px;
      }

      .feed {
        display: grid;
        gap: 12px;
        max-height: 760px;
        overflow: auto;
        padding-right: 4px;
      }

      .message {
        border: 1px solid rgba(148, 163, 184, 0.15);
        border-radius: 16px;
        padding: 14px;
        background: rgba(15, 23, 42, 0.72);
      }

      .message.user {
        border-color: rgba(96, 165, 250, 0.26);
        background: rgba(30, 41, 59, 0.95);
      }

      .message.system {
        border-color: rgba(251, 191, 36, 0.28);
      }

      .message-header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 8px;
        font-size: 12px;
        color: var(--muted);
      }

      .message-body {
        white-space: pre-wrap;
        line-height: 1.5;
        word-break: break-word;
      }

      .message-meta {
        margin-top: 10px;
        color: var(--muted);
        font-size: 12px;
      }

      .list {
        display: grid;
        gap: 10px;
      }

      .list-item {
        border: 1px solid rgba(148, 163, 184, 0.14);
        border-radius: 14px;
        padding: 12px 14px;
        background: rgba(15, 23, 42, 0.62);
      }

      .list-item-header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 6px;
      }

      .list-item-title {
        font-weight: 600;
      }

      .list-item-meta {
        color: var(--muted);
        font-size: 12px;
      }

      .list-item-summary {
        color: var(--muted);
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

      .status-dot {
        width: 10px;
        height: 10px;
        border-radius: 999px;
        display: inline-block;
        background: var(--muted);
      }

      .status-dot.ok {
        background: var(--good);
      }

      .status-dot.warn {
        background: var(--warn);
      }

      .status-dot.bad {
        background: var(--bad);
      }

      .empty {
        color: var(--muted);
        font-size: 13px;
        padding: 8px 0;
      }

      .mono {
        font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      }

      /* Decision timeline */
      .timeline-list {
        display: grid;
        gap: 0;
        max-height: 520px;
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
        background: rgba(96, 165, 250, 0.06);
        border-radius: 10px;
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
        background: var(--muted);
        border: 2px solid var(--panel);
        box-shadow: 0 0 0 1px rgba(148, 163, 184, 0.3);
      }

      .timeline-dot.accent {
        background: var(--accent);
        box-shadow: 0 0 0 1px rgba(96, 165, 250, 0.4);
      }

      .timeline-dot.good {
        background: var(--good);
        box-shadow: 0 0 0 1px rgba(52, 211, 153, 0.4);
      }

      .timeline-dot.warn {
        background: var(--warn);
        box-shadow: 0 0 0 1px rgba(251, 191, 36, 0.4);
      }

      .timeline-dot.bad {
        background: var(--bad);
        box-shadow: 0 0 0 1px rgba(248, 113, 113, 0.4);
      }

      .timeline-line {
        width: 2px;
        flex: 1;
        min-height: 12px;
        background: rgba(148, 163, 184, 0.15);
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
        font-size: 11px;
        font-weight: 600;
        color: var(--accent);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }

      .timeline-event {
        font-size: 11px;
        color: var(--muted);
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
        color: var(--muted);
        line-height: 1.4;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      .timeline-time {
        font-size: 11px;
        color: var(--muted);
        margin-top: 2px;
      }

      /* Activity feed */
      .activity-feed {
        display: grid;
        gap: 6px;
        max-height: 380px;
        overflow-y: auto;
        padding-right: 4px;
      }

      .activity-item {
        display: grid;
        grid-template-columns: 10px 1fr auto;
        gap: 10px;
        align-items: center;
        padding: 8px 10px;
        border-radius: 10px;
        background: rgba(15, 23, 42, 0.44);
        border: 1px solid rgba(148, 163, 184, 0.08);
        cursor: pointer;
        font-size: 13px;
        line-height: 1.4;
      }

      .activity-item:hover {
        background: rgba(96, 165, 250, 0.08);
        border-color: rgba(96, 165, 250, 0.15);
      }

      .activity-dot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        background: var(--muted);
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
        color: var(--muted);
        font-size: 11px;
        white-space: nowrap;
      }

      /* Urgency badges */
      .urgency-badge {
        display: inline-flex;
        align-items: center;
        padding: 1px 7px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        vertical-align: middle;
        margin-left: 6px;
      }

      .urgency-high {
        background: rgba(239, 68, 68, 0.18);
        color: var(--bad);
      }

      .urgency-medium {
        background: rgba(251, 191, 36, 0.15);
        color: var(--warn);
      }

      .urgency-low {
        background: rgba(52, 211, 153, 0.12);
        color: var(--good);
      }

      .outcome-line {
        margin-top: 6px;
        padding: 5px 9px;
        border-radius: 8px;
        font-size: 12px;
        line-height: 1.35;
      }

      .outcome-line.success {
        background: rgba(52, 211, 153, 0.08);
        color: var(--good);
      }

      .outcome-line.failure {
        background: rgba(239, 68, 68, 0.08);
        color: var(--bad);
      }

      .source-workflow {
        font-size: 11px;
        color: var(--muted);
        margin-top: 4px;
      }

      @media (max-width: 1180px) {
        .layout {
          grid-template-columns: 1fr;
        }
      }
    </style>
  </head>
  <body>
    <div class="shell">
      <section class="hero">
        <div class="hero-copy">
          <h1>Max Dashboard</h1>
          <p>
            A live control tower for the chief-of-staff daemon. Inspect the system, steer workflows,
            review proposals, and talk to Max from the browser.
          </p>
        </div>
      </section>

      <section class="token-panel">
        <label for="token-input">API token</label>
        <input id="token-input" type="password" placeholder="Paste ~/.max/api-token" style="flex: 1 1 320px" />
        <button id="save-token" type="button">Save token</button>
        <button id="clear-token" type="button" class="secondary">Clear</button>
        <div class="help">The dashboard page is public on localhost, but data and controls use the same Max bearer token stored in <span class="mono">~/.max/api-token</span>.</div>
      </section>

      <section class="status-bar">
        <div class="pill"><span id="connection-dot" class="status-dot"></span><strong id="connection-label">Disconnected</strong></div>
        <div class="pill">Daemon <strong id="daemon-label">Unknown</strong></div>
        <div class="pill">Model <strong id="model-label">Unknown</strong></div>
        <div class="pill">Router <strong id="router-label">Unknown</strong></div>
        <div class="pill">Last refresh <strong id="refresh-label">Never</strong></div>
      </section>

      <main class="layout">
        <div class="column">
          <section class="panel">
            <div class="panel-header">
              <div>
                <h2>Chief of staff command center</h2>
                <p>See what matters now, what needs a decision, and where follow-through may slip.</p>
              </div>
              <button id="refresh-dashboard" type="button" class="secondary">Refresh</button>
            </div>
            <div id="cos-grid" class="cos-grid" style="margin-bottom: 14px"></div>
            <div id="overview-grid" class="overview-grid"></div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <div>
                <h2>Decision timeline</h2>
                <p>Causal chain: event → proposal → decision → outcome.</p>
              </div>
            </div>
            <div id="timeline-list" class="timeline-list">
              <div class="empty">Loading timeline...</div>
            </div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <div>
                <h2>Autopilot</h2>
                <p>Choose how much of the chief-of-staff operating rhythm Max should carry for you.</p>
              </div>
            </div>
            <div id="autopilot-summary" class="list-item-meta" style="margin-bottom: 14px">Loading autopilot posture...</div>
            <div id="autopilot-modes" class="autopilot-grid"></div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <div>
                <h2>System controls</h2>
                <p>Steer the daemon without leaving the browser.</p>
              </div>
              <button id="reconnect-stream" type="button" class="secondary">Reconnect stream</button>
            </div>
            <div class="controls-grid">
              <label class="field">
                <span>Copilot model</span>
                <select id="model-select">
                  <option value="">Loading models...</option>
                </select>
              </label>
              <div class="field">
                <span>Auto-routing</span>
                <div id="router-summary" class="list-item-meta">Loading router status...</div>
                <div class="list-item-actions">
                  <button id="toggle-router" type="button" class="secondary">Toggle auto-routing</button>
                </div>
              </div>
            </div>
            <div class="list-item-actions" style="margin-top: 14px">
              <button id="apply-model" type="button">Apply model</button>
            </div>
          </section>

          <section class="panel">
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
            <div id="chat-feed" class="feed" style="margin-top: 16px"></div>
          </section>
        </div>

        <div class="column">
          <section class="panel">
            <div class="panel-header">
              <div>
                <h3>Activity feed</h3>
                <p>Live stream of what Max is doing right now.</p>
              </div>
            </div>
            <div id="activity-feed" class="activity-feed">
              <div class="empty">Loading activity...</div>
            </div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <div>
                <h3>Scheduled workflows</h3>
                <p>Enable, disable, and inspect recurring routines.</p>
              </div>
            </div>
            <div id="workflows-list" class="list"></div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <div>
                <h3>Automation proposals</h3>
                <p>Approve, reject, and monitor staged actions.</p>
              </div>
            </div>
            <div id="proposals-list" class="list"></div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <div>
                <h3>Workers and runs</h3>
                <p>See what the daemon is doing and what it just did.</p>
              </div>
            </div>
            <div id="sessions-list" class="list"></div>
            <div style="height: 12px"></div>
            <div id="runs-list" class="list"></div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <div>
                <h3>Capabilities</h3>
                <p>Loaded tools, MCP servers, and skills.</p>
              </div>
            </div>
            <div id="capabilities-list" class="list"></div>
          </section>

          <section class="panel detail-panel">
            <div class="panel-header">
              <div>
                <h3>Selected detail</h3>
                <p>Inspect a proposal or workflow run before deciding or debugging.</p>
              </div>
              <button id="clear-detail" type="button" class="secondary">Clear</button>
            </div>
            <div id="detail-panel" class="section-stack">
              <div class="empty">Select a proposal or workflow run to inspect the full context.</div>
            </div>
          </section>
        </div>
      </main>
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
          timelineEvents: []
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
          return title + (summary ? ' — ' + summary : '');
        }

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
                ? decisionQueue.map(function (proposal) { return '• ' + summarizeProposal(proposal); }).join('\\n')
                : 'No pending decisions are waiting in the proposal queue.'
            },
            {
              title: 'Follow-through at risk',
              body: followThrough.length > 0
                ? followThrough.map(function (proposal) { return '• ' + summarizeProposal(proposal); }).join('\\n')
                : 'No task-shaped follow-through items are currently stacked up.'
            },
            {
              title: 'Communication pressure',
              body: communication.length > 0
                ? communication.map(function (proposal) { return '• ' + summarizeProposal(proposal); }).join('\\n')
                : 'No explicit communication proposals are waiting right now.'
            },
            {
              title: 'Operating rhythm',
              body: enabledWorkflows.length > 0
                ? enabledWorkflows.slice(0, 4).map(function (workflow) {
                    return '• ' + workflow.slug + (workflow.nextRunAt ? ' → ' + formatDate(workflow.nextRunAt) : '');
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

        function renderProposals(proposals) {
          if (!Array.isArray(proposals) || proposals.length === 0) {
            $('proposals-list').innerHTML = '<div class="empty">No recent automation proposals.</div>';
            return;
          }

          $('proposals-list').innerHTML = proposals.map(function (proposal) {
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
            return '' +
              '<div class="list-item">' +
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
                  '<button type="button" class="ghost-button" data-action="proposal-detail" data-id="' + escapeHtml(String(proposal.id)) + '">View details</button>' +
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
                return '• ' + (entity.entityType || 'entity') + ' / ' + (entity.sourceSystem || 'unknown') + ' / ' + (entity.canonicalId || entity.entityId || 'unknown');
              }).join('\\n')) + '</pre></div>'
            : '';
          var payloadBlock = detail.kind === 'proposal' && detail.data.payload_json
            ? '<div class="detail-section"><h4>Payload</h4><pre class="detail-pre">' + escapeHtml(detail.data.payload_json) + '</pre></div>'
            : '';
          var traceList = Array.isArray(detail.data.traces) && detail.data.traces.length > 0
            ? detail.data.traces.map(function (trace) {
                return '• [' + formatDate(trace.created_at || trace.createdAt) + '] ' + (trace.eventKind || 'event') + ' — ' + (trace.message || '');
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
                  return '<span style="font-size:10px;padding:1px 6px;border-radius:6px;background:rgba(96,165,250,0.1);border:1px solid rgba(96,165,250,0.18);color:var(--muted)">' +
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

        async function loadProposalDetail(id) {
          try {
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

        async function refreshDashboard() {
          if (!state.token) {
            $('daemon-label').textContent = 'Token required';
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
            return;
          }

          try {
            var timelinePromise = apiFetch('/dashboard/timeline').catch(function () { return null; });
            var results = await Promise.all([apiFetch('/dashboard/bootstrap'), apiFetch('/models'), timelinePromise]);
            var data = results[0];
            var modelData = results[1];
            var timelineData = results[2];
            $('daemon-label').textContent = data.status && data.status.status ? data.status.status : 'unknown';
            $('model-label').textContent = data.model && data.model.model ? data.model.model : 'unknown';
            $('router-label').textContent = data.auto ? (data.auto.enabled ? 'Auto-routing on' : 'Auto-routing off') : 'unknown';
            renderChiefOfStaffView(data);
            renderOverview(data);
            renderAutopilot(data.autopilot);
            renderControls(data, modelData);
            renderWorkflows(data.workflows || []);
            renderProposals(data.proposals || []);
            renderSessions(data.sessions || []);
            renderRuns(data.runs || []);
            renderCapabilities(data);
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

        function bindEvents() {
          $('save-token').addEventListener('click', function () {
            state.token = $('token-input').value.trim();
            if (state.token) {
              localStorage.setItem(TOKEN_KEY, state.token);
              $('save-token').textContent = 'Saved ✓';
              setTimeout(function () { $('save-token').textContent = 'Save token'; }, 2000);
            } else {
              $('save-token').textContent = 'Empty!';
              setTimeout(function () { $('save-token').textContent = 'Save token'; }, 2000);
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
