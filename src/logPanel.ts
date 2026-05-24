import * as vscode from 'vscode';
import { RequestLogEntry } from './server';

export class RequestLogPanel {
  private static instance: RequestLogPanel | null = null;

  static show(context: vscode.ExtensionContext): RequestLogPanel {
    if (RequestLogPanel.instance) {
      RequestLogPanel.instance.panel.reveal(vscode.ViewColumn.Beside, true);
      return RequestLogPanel.instance;
    }
    const panel = vscode.window.createWebviewPanel(
      'mockServer.requestLog',
      'Mock Server · Requests',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [context.extensionUri],
      }
    );
    panel.iconPath = new vscode.ThemeIcon('broadcast');
    RequestLogPanel.instance = new RequestLogPanel(panel);
    panel.onDidDispose(() => {
      RequestLogPanel.instance = null;
    });
    panel.webview.html = renderHtml();
    return RequestLogPanel.instance;
  }

  static current(): RequestLogPanel | null {
    return RequestLogPanel.instance;
  }

  private constructor(private readonly panel: vscode.WebviewPanel) {}

  appendRequest(entry: RequestLogEntry): void {
    this.panel.webview.postMessage({ type: 'request', entry });
  }

  appendInfo(message: string): void {
    this.panel.webview.postMessage({ type: 'info', message, timestamp: Date.now() });
  }

  appendTestResult(result: {
    method: string;
    url: string;
    status: number;
    body: string;
    durationMs: number;
  }): void {
    this.panel.webview.postMessage({ type: 'testResult', result, timestamp: Date.now() });
  }

  setServerState(running: boolean, port: number, routeCount: number): void {
    this.panel.webview.postMessage({ type: 'state', running, port, routeCount });
  }
}

function renderHtml(): string {
  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<style>
  :root {
    --pad: 14px;
    --radius: 4px;
    --row-h: 38px;
    --mono: var(--vscode-editor-font-family, 'Cascadia Code', 'JetBrains Mono', Consolas, monospace);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    font-family: var(--vscode-font-family);
    font-size: 13px;
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    display: flex;
    flex-direction: column;
    height: 100vh;
    overflow: hidden;
  }

  /* ─── Header ──────────────────────────────────────── */
  header {
    border-bottom: 1px solid var(--vscode-panel-border);
    background: var(--vscode-sideBar-background, var(--vscode-editorWidget-background));
    flex-shrink: 0;
  }
  .header-top {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px var(--pad);
  }
  .title-block { display: flex; align-items: center; gap: 10px; }
  .title { font-size: 14px; font-weight: 600; letter-spacing: 0.2px; }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .pill.running {
    color: var(--vscode-charts-green);
    background: color-mix(in srgb, var(--vscode-charts-green) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--vscode-charts-green) 40%, transparent);
  }
  .pill.stopped {
    color: var(--vscode-descriptionForeground);
    background: color-mix(in srgb, var(--vscode-foreground) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--vscode-foreground) 15%, transparent);
  }
  .pill .dot {
    width: 6px; height: 6px; border-radius: 50%;
    background: currentColor;
    box-shadow: 0 0 0 0 currentColor;
  }
  .pill.running .dot { animation: pulse 2s infinite; }
  @keyframes pulse {
    0%   { box-shadow: 0 0 0 0 color-mix(in srgb, var(--vscode-charts-green) 60%, transparent); }
    70%  { box-shadow: 0 0 0 6px transparent; }
    100% { box-shadow: 0 0 0 0 transparent; }
  }

  .meta {
    color: var(--vscode-descriptionForeground);
    font-size: 12px;
    font-family: var(--mono);
  }
  .spacer { flex: 1; }

  .filter-input {
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, transparent);
    padding: 5px 10px;
    border-radius: var(--radius);
    font-family: inherit;
    font-size: 12px;
    width: 220px;
    outline: none;
    transition: border-color .15s;
  }
  .filter-input:focus { border-color: var(--vscode-focusBorder); }

  button {
    background: transparent;
    color: var(--vscode-foreground);
    border: 1px solid color-mix(in srgb, var(--vscode-foreground) 18%, transparent);
    padding: 5px 12px;
    border-radius: var(--radius);
    cursor: pointer;
    font-family: inherit;
    font-size: 12px;
    transition: background .12s, border-color .12s;
  }
  button:hover {
    background: var(--vscode-toolbar-hoverBackground, color-mix(in srgb, var(--vscode-foreground) 8%, transparent));
    border-color: color-mix(in srgb, var(--vscode-foreground) 30%, transparent);
  }
  button.primary {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border-color: transparent;
  }
  button.primary:hover { background: var(--vscode-button-hoverBackground); }

  /* ─── Stats bar ──────────────────────────────────── */
  .stats {
    display: flex;
    gap: 0;
    padding: 0 var(--pad) 10px var(--pad);
    font-size: 11px;
  }
  .stat {
    display: flex;
    flex-direction: column;
    padding: 6px 16px 6px 0;
    border-right: 1px solid color-mix(in srgb, var(--vscode-foreground) 10%, transparent);
    margin-right: 16px;
  }
  .stat:last-child { border-right: none; margin-right: 0; }
  .stat-label {
    color: var(--vscode-descriptionForeground);
    text-transform: uppercase;
    letter-spacing: 0.5px;
    font-size: 10px;
  }
  .stat-value {
    font-size: 18px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    font-family: var(--mono);
    line-height: 1.2;
    margin-top: 2px;
  }
  .stat.success .stat-value { color: var(--vscode-charts-green); }
  .stat.client  .stat-value { color: var(--vscode-charts-yellow); }
  .stat.server  .stat-value { color: var(--vscode-charts-red); }

  /* ─── Column header ──────────────────────────────── */
  .col-head {
    display: grid;
    grid-template-columns: 100px 64px 1fr 60px 70px;
    gap: 14px;
    padding: 8px var(--pad);
    border-bottom: 1px solid var(--vscode-panel-border);
    background: var(--vscode-sideBar-background, var(--vscode-editorWidget-background));
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: var(--vscode-descriptionForeground);
    font-weight: 600;
    position: sticky;
    top: 0;
    z-index: 1;
  }
  .col-head .right { text-align: right; }

  /* ─── Rows ───────────────────────────────────────── */
  .list {
    flex: 1;
    overflow-y: auto;
    padding: 0;
  }
  .row {
    display: grid;
    grid-template-columns: 100px 64px 1fr 60px 70px;
    gap: 14px;
    padding: 0 var(--pad);
    height: var(--row-h);
    border-bottom: 1px solid color-mix(in srgb, var(--vscode-panel-border) 50%, transparent);
    align-items: center;
    cursor: pointer;
    font-family: var(--mono);
    font-size: 12px;
    transition: background .08s;
  }
  .row:hover { background: var(--vscode-list-hoverBackground); }
  .row.expanded {
    background: color-mix(in srgb, var(--vscode-list-activeSelectionBackground) 40%, transparent);
  }
  .row.test-row { opacity: 0.92; }

  .time {
    color: var(--vscode-descriptionForeground);
    font-variant-numeric: tabular-nums;
    font-size: 11px;
  }
  .method {
    font-weight: 700;
    text-align: center;
    padding: 3px 0;
    border-radius: 3px;
    font-size: 11px;
    letter-spacing: 0.5px;
  }
  .method.GET    { color: var(--vscode-charts-green);  background: color-mix(in srgb, var(--vscode-charts-green) 15%, transparent); }
  .method.POST   { color: var(--vscode-charts-blue);   background: color-mix(in srgb, var(--vscode-charts-blue) 15%, transparent); }
  .method.PUT,
  .method.PATCH  { color: var(--vscode-charts-orange); background: color-mix(in srgb, var(--vscode-charts-orange) 15%, transparent); }
  .method.DELETE { color: var(--vscode-charts-red);    background: color-mix(in srgb, var(--vscode-charts-red) 15%, transparent); }

  .path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .path .tag {
    margin-left: 6px;
    padding: 1px 6px;
    font-size: 9px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--vscode-foreground) 10%, transparent);
    color: var(--vscode-descriptionForeground);
    text-transform: uppercase;
    letter-spacing: 0.4px;
    vertical-align: middle;
  }

  .status-code {
    font-weight: 600;
    text-align: right;
    font-variant-numeric: tabular-nums;
    font-size: 12px;
  }
  .status-code.s2 { color: var(--vscode-charts-green); }
  .status-code.s3 { color: var(--vscode-charts-blue); }
  .status-code.s4 { color: var(--vscode-charts-yellow); }
  .status-code.s5 { color: var(--vscode-charts-red); }
  .duration {
    color: var(--vscode-descriptionForeground);
    text-align: right;
    font-variant-numeric: tabular-nums;
    font-size: 11px;
  }

  /* ─── Details ────────────────────────────────────── */
  .details {
    border-bottom: 1px solid var(--vscode-panel-border);
    background: var(--vscode-textCodeBlock-background, color-mix(in srgb, var(--vscode-foreground) 4%, transparent));
    animation: slideDown .15s ease-out;
  }
  @keyframes slideDown {
    from { opacity: 0; transform: translateY(-4px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  .details-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px var(--pad);
    border-bottom: 1px solid color-mix(in srgb, var(--vscode-panel-border) 60%, transparent);
    font-size: 11px;
    color: var(--vscode-descriptionForeground);
    text-transform: uppercase;
    letter-spacing: 0.4px;
    font-weight: 600;
  }
  .details-head .spacer { flex: 1; }
  .details-head button {
    text-transform: none;
    letter-spacing: 0;
    font-weight: 400;
    padding: 3px 10px;
    font-size: 11px;
  }
  .details pre {
    margin: 0;
    padding: 12px var(--pad);
    font-family: var(--mono);
    font-size: 12.5px;
    line-height: 1.55;
    white-space: pre;
    overflow-x: auto;
    color: var(--vscode-editor-foreground);
  }
  .details pre.empty-body {
    color: var(--vscode-descriptionForeground);
    font-style: italic;
    white-space: normal;
  }

  /* JSON syntax colors — use VS Code token colors */
  .json-key    { color: var(--vscode-symbolIcon-propertyForeground, var(--vscode-charts-blue)); }
  .json-string { color: var(--vscode-symbolIcon-stringForeground, var(--vscode-charts-orange)); }
  .json-number { color: var(--vscode-symbolIcon-numberForeground, var(--vscode-charts-green)); }
  .json-bool   { color: var(--vscode-symbolIcon-booleanForeground, var(--vscode-charts-purple)); font-weight: 600; }
  .json-null   { color: var(--vscode-descriptionForeground); font-style: italic; }
  .json-punct  { color: var(--vscode-descriptionForeground); }

  /* ─── Info row & empty state ─────────────────────── */
  .info-row {
    padding: 8px var(--pad);
    color: var(--vscode-descriptionForeground);
    border-bottom: 1px solid color-mix(in srgb, var(--vscode-panel-border) 50%, transparent);
    font-size: 11.5px;
    font-family: var(--mono);
  }
  .info-row::before {
    content: 'i';
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--vscode-foreground) 15%, transparent);
    color: var(--vscode-foreground);
    font-size: 10px;
    font-style: normal;
    font-weight: 600;
    font-family: var(--vscode-font-family);
    margin-right: 8px;
    vertical-align: 1px;
  }

  .empty {
    padding: 64px 24px;
    text-align: center;
    color: var(--vscode-descriptionForeground);
  }
  .empty-icon {
    font-size: 32px;
    opacity: 0.4;
    margin-bottom: 12px;
  }
  .empty-title { font-size: 13px; font-weight: 600; margin-bottom: 4px; color: var(--vscode-foreground); }
  .empty-sub   { font-size: 11.5px; }

  /* Scrollbar */
  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-thumb {
    background: var(--vscode-scrollbarSlider-background);
    border-radius: 5px;
  }
  ::-webkit-scrollbar-thumb:hover { background: var(--vscode-scrollbarSlider-hoverBackground); }
  ::-webkit-scrollbar-track { background: transparent; }

  /* Toast */
  .toast {
    position: fixed;
    bottom: 18px;
    left: 50%;
    transform: translateX(-50%) translateY(20px);
    background: var(--vscode-notifications-background, var(--vscode-editorWidget-background));
    color: var(--vscode-notifications-foreground, var(--vscode-foreground));
    border: 1px solid var(--vscode-notifications-border, var(--vscode-panel-border));
    padding: 8px 16px;
    border-radius: var(--radius);
    font-size: 12px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.3);
    opacity: 0;
    pointer-events: none;
    transition: opacity .2s, transform .2s;
    z-index: 10;
  }
  .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
</style>
</head>
<body>
  <header>
    <div class="header-top">
      <div class="title-block">
        <span class="title">Request Log</span>
        <span class="pill stopped" id="state-pill"><span class="dot"></span><span id="state-label">Stopped</span></span>
      </div>
      <div class="meta" id="meta"></div>
      <div class="spacer"></div>
      <input class="filter-input" id="filter" placeholder="Filter by method or path…" />
      <button id="clear" title="Clear all requests">Clear</button>
    </div>
    <div class="stats">
      <div class="stat"><span class="stat-label">Total</span><span class="stat-value" id="stat-total">0</span></div>
      <div class="stat success"><span class="stat-label">2xx</span><span class="stat-value" id="stat-2xx">0</span></div>
      <div class="stat client"><span class="stat-label">4xx</span><span class="stat-value" id="stat-4xx">0</span></div>
      <div class="stat server"><span class="stat-label">5xx</span><span class="stat-value" id="stat-5xx">0</span></div>
      <div class="stat"><span class="stat-label">Avg latency</span><span class="stat-value" id="stat-avg">—</span></div>
    </div>
    <div class="col-head">
      <div>Time</div>
      <div>Method</div>
      <div>Path</div>
      <div class="right">Status</div>
      <div class="right">Time</div>
    </div>
  </header>

  <div class="list" id="list">
    <div class="empty" id="empty">
      <div class="empty-icon">📡</div>
      <div class="empty-title">Waiting for requests</div>
      <div class="empty-sub">Send a request to your mocked endpoints to see them here.</div>
    </div>
  </div>

  <div class="toast" id="toast">Copied to clipboard</div>

<script>
  const list = document.getElementById('list');
  const empty = document.getElementById('empty');
  const statePill = document.getElementById('state-pill');
  const stateLabel = document.getElementById('state-label');
  const meta = document.getElementById('meta');
  const filterInput = document.getElementById('filter');
  const toast = document.getElementById('toast');

  let filterText = '';
  let stats = { total: 0, s2xx: 0, s4xx: 0, s5xx: 0, totalMs: 0 };

  document.getElementById('clear').onclick = () => {
    [...list.querySelectorAll('.row, .details, .info-row')].forEach(n => n.remove());
    empty.style.display = '';
    stats = { total: 0, s2xx: 0, s4xx: 0, s5xx: 0, totalMs: 0 };
    renderStats();
  };

  filterInput.oninput = () => {
    filterText = filterInput.value.trim().toLowerCase();
    let visible = 0;
    for (const row of list.querySelectorAll('.row')) {
      const text = row.dataset.search || '';
      const match = !filterText || text.includes(filterText);
      row.style.display = match ? '' : 'none';
      const next = row.nextElementSibling;
      if (next && next.classList.contains('details')) {
        next.style.display = match ? '' : 'none';
      }
      if (match) visible++;
    }
    empty.style.display = visible === 0 && stats.total > 0 ? '' : (stats.total === 0 ? '' : 'none');
  };

  function fmtTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString(undefined, { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0');
  }

  function statusClass(s) {
    if (s >= 500) return 's5';
    if (s >= 400) return 's4';
    if (s >= 300) return 's3';
    return 's2';
  }

  function renderStats() {
    document.getElementById('stat-total').textContent = stats.total;
    document.getElementById('stat-2xx').textContent = stats.s2xx;
    document.getElementById('stat-4xx').textContent = stats.s4xx;
    document.getElementById('stat-5xx').textContent = stats.s5xx;
    document.getElementById('stat-avg').textContent = stats.total > 0
      ? Math.round(stats.totalMs / stats.total) + 'ms'
      : '—';
  }

  function trackStats(status, durationMs) {
    stats.total++;
    stats.totalMs += durationMs;
    if (status >= 500) stats.s5xx++;
    else if (status >= 400) stats.s4xx++;
    else if (status < 300) stats.s2xx++;
    renderStats();
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function highlightJson(jsonText) {
    const escaped = escapeHtml(jsonText);
    return escaped.replace(
      /("(?:\\\\.|[^"\\\\])*")(\\s*:)?|\\b(true|false|null)\\b|(-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)/g,
      (match, str, colon, kw, num) => {
        if (str) {
          if (colon) return '<span class="json-key">' + str + '</span><span class="json-punct">' + colon + '</span>';
          return '<span class="json-string">' + str + '</span>';
        }
        if (kw) {
          if (kw === 'null') return '<span class="json-null">null</span>';
          return '<span class="json-bool">' + kw + '</span>';
        }
        if (num) return '<span class="json-number">' + num + '</span>';
        return match;
      }
    ).replace(/([{}\\[\\],])/g, '<span class="json-punct">$1</span>');
  }

  function formatBody(text) {
    if (!text || !text.trim()) {
      return { html: '(empty body)', empty: true };
    }
    try {
      const parsed = JSON.parse(text);
      const pretty = JSON.stringify(parsed, null, 2);
      return { html: highlightJson(pretty), empty: false };
    } catch {
      return { html: escapeHtml(text), empty: false };
    }
  }

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove('show'), 1600);
  }

  function copyText(text) {
    navigator.clipboard.writeText(text).then(
      () => showToast('Copied to clipboard'),
      () => showToast('Copy failed')
    );
  }

  function buildDetails(opts) {
    // opts: { label, bodyText, rawText, urlLabel?, statusLabel? }
    const wrap = document.createElement('div');
    wrap.className = 'details';
    const head = document.createElement('div');
    head.className = 'details-head';
    head.innerHTML =
      '<span>' + escapeHtml(opts.label) + '</span>' +
      (opts.urlLabel ? '<span style="text-transform:none;letter-spacing:0;color:var(--vscode-foreground);font-family:var(--mono);">' + escapeHtml(opts.urlLabel) + '</span>' : '') +
      '<span class="spacer"></span>';
    if (opts.copyValue !== undefined) {
      const btn = document.createElement('button');
      btn.textContent = 'Copy';
      btn.onclick = (e) => { e.stopPropagation(); copyText(opts.copyValue); };
      head.appendChild(btn);
    }
    wrap.appendChild(head);

    const pre = document.createElement('pre');
    const fmt = formatBody(opts.bodyText ?? '');
    if (fmt.empty) {
      pre.className = 'empty-body';
      pre.textContent = fmt.html;
    } else {
      pre.innerHTML = fmt.html;
    }
    wrap.appendChild(pre);
    return wrap;
  }

  function toggleDetails(row, makeDetails) {
    const next = row.nextElementSibling;
    if (next && next.classList.contains('details')) {
      next.remove();
      row.classList.remove('expanded');
      return;
    }
    // Close any other open details first (single-open behavior)
    for (const d of list.querySelectorAll('.details')) d.remove();
    for (const r of list.querySelectorAll('.row.expanded')) r.classList.remove('expanded');
    const details = makeDetails();
    row.parentNode.insertBefore(details, row.nextSibling);
    row.classList.add('expanded');
  }

  function addRequestRow(entry) {
    empty.style.display = 'none';
    trackStats(entry.status, entry.durationMs);
    const row = document.createElement('div');
    row.className = 'row';
    const search = (entry.method + ' ' + entry.path + ' ' + entry.status).toLowerCase();
    row.dataset.search = search;
    row.innerHTML =
      '<div class="time">' + fmtTime(entry.timestamp) + '</div>' +
      '<div class="method ' + entry.method + '">' + entry.method + '</div>' +
      '<div class="path">' + escapeHtml(entry.path) + '</div>' +
      '<div class="status-code ' + statusClass(entry.status) + '">' + entry.status + '</div>' +
      '<div class="duration">' + entry.durationMs + 'ms</div>';
    row.onclick = () => toggleDetails(row, () => buildDetails({
      label: entry.matchedRoute ? 'Matched route' : 'No matching route',
      bodyText: entry.matchedRoute || '404 — no route matched ' + entry.method + ' ' + entry.path,
      urlLabel: entry.method + ' ' + entry.path,
    }));
    if (filterText && !search.includes(filterText)) row.style.display = 'none';
    list.appendChild(row);
    list.scrollTop = list.scrollHeight;
  }

  function addTestResult(r, timestamp) {
    empty.style.display = 'none';
    trackStats(r.status, r.durationMs);
    const row = document.createElement('div');
    row.className = 'row test-row';
    row.dataset.search = (r.method + ' ' + r.url + ' ' + r.status).toLowerCase();
    row.innerHTML =
      '<div class="time">' + fmtTime(timestamp) + '</div>' +
      '<div class="method ' + r.method + '">' + r.method + '</div>' +
      '<div class="path">' + escapeHtml(r.url) + '<span class="tag">test</span></div>' +
      '<div class="status-code ' + statusClass(r.status) + '">' + r.status + '</div>' +
      '<div class="duration">' + r.durationMs + 'ms</div>';
    row.onclick = () => toggleDetails(row, () => buildDetails({
      label: 'Response body',
      bodyText: r.body,
      urlLabel: r.method + ' ' + r.url,
      copyValue: r.body,
    }));
    list.appendChild(row);
    list.scrollTop = list.scrollHeight;
  }

  function addInfo(message, timestamp) {
    empty.style.display = 'none';
    const div = document.createElement('div');
    div.className = 'info-row';
    div.textContent = '[' + fmtTime(timestamp) + '] ' + message;
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
  }

  function setState(running, port, routeCount) {
    statePill.className = 'pill ' + (running ? 'running' : 'stopped');
    stateLabel.textContent = running ? 'Running' : 'Stopped';
    meta.textContent = running
      ? 'localhost:' + port + '  ·  ' + routeCount + ' route' + (routeCount === 1 ? '' : 's')
      : '';
  }

  window.addEventListener('message', (e) => {
    const msg = e.data;
    if (msg.type === 'request') addRequestRow(msg.entry);
    else if (msg.type === 'info') addInfo(msg.message, msg.timestamp);
    else if (msg.type === 'testResult') addTestResult(msg.result, msg.timestamp);
    else if (msg.type === 'state') setState(msg.running, msg.port, msg.routeCount);
  });

  renderStats();
</script>
</body>
</html>`;
}
