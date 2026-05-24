import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { MockServer, RequestLogEntry } from './server';
import { RoutesProvider, MethodFilter } from './routesView';
import { RequestLogPanel } from './logPanel';

let server: MockServer | null = null;
let statusBar: vscode.StatusBarItem;
let output: vscode.OutputChannel;
let watcher: vscode.FileSystemWatcher | null = null;
let requestCount = 0;
let routesProvider: RoutesProvider;
let extensionContext: vscode.ExtensionContext;
const lastParamValues = new Map<string, string>();
const lastBodies = new Map<string, string>();

export function activate(context: vscode.ExtensionContext): void {
  extensionContext = context;
  output = vscode.window.createOutputChannel('Mock Server');
  context.subscriptions.push(output);

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = 'mockServer.toggle';
  context.subscriptions.push(statusBar);
  renderStatusBar();
  statusBar.show();

  routesProvider = new RoutesProvider(() => server);
  const treeView = vscode.window.createTreeView('mockServer.routesView', {
    treeDataProvider: routesProvider,
    showCollapseAll: false,
  });
  context.subscriptions.push(treeView);
  updateTreeViewTitle(treeView);
  updateContextKeys();

  context.subscriptions.push(
    vscode.commands.registerCommand('mockServer.start', () => startServer()),
    vscode.commands.registerCommand('mockServer.stop', () => stopServer()),
    vscode.commands.registerCommand('mockServer.toggle', () => toggleServer()),
    vscode.commands.registerCommand('mockServer.openMocksFile', () => openMocksFile()),
    vscode.commands.registerCommand('mockServer.showLog', () => {
      RequestLogPanel.show(extensionContext);
      pushServerState();
    }),
    vscode.commands.registerCommand('mockServer.refreshRoutes', () => routesProvider.refresh()),
    vscode.commands.registerCommand('mockServer.filterRoutes', () => pickFilter()),
    vscode.commands.registerCommand('mockServer.testRoute', (arg: { method: string; pathPattern: string }) => {
      if (!arg || !arg.method || !arg.pathPattern) {
        return;
      }
      return testRoute(arg.method, arg.pathPattern);
    }),
    vscode.commands.registerCommand('mockServer.sendCustomRequest', () => sendCustomRequest()),
    vscode.commands.registerCommand('mockServer.newRoute', () => newRoute()),
    vscode.commands.registerCommand('mockServer.showSchemaHelp', () => showSchemaHelp()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mockServer')) {
        if (server?.isRunning()) {
          vscode.window.showInformationMessage('Mock Server: restarting to apply settings.');
          restartServer();
        }
      }
    })
  );
}

function updateContextKeys(): void {
  vscode.commands.executeCommand('setContext', 'mockServer.running', server?.isRunning() ?? false);
  vscode.commands.executeCommand('setContext', 'mockServer.filter', routesProvider?.getFilter() ?? 'ALL');
}

async function pickFilter(): Promise<void> {
  const choices: { label: string; value: MethodFilter }[] = [
    { label: '$(list-unordered) All methods', value: 'ALL' },
    { label: '$(arrow-down) GET', value: 'GET' },
    { label: '$(add) POST', value: 'POST' },
    { label: '$(edit) PUT', value: 'PUT' },
    { label: '$(edit) PATCH', value: 'PATCH' },
    { label: '$(trash) DELETE', value: 'DELETE' },
  ];
  const picked = await vscode.window.showQuickPick(choices, { placeHolder: 'Filter routes by method' });
  if (!picked) {
    return;
  }
  routesProvider.setFilter(picked.value);
  updateContextKeys();
}

async function testRoute(method: string, pathPattern: string): Promise<void> {
  if (!server?.isRunning()) {
    const choice = await vscode.window.showInformationMessage(
      'Mock Server is not running. Start it now?',
      'Start',
      'Cancel'
    );
    if (choice !== 'Start') {
      return;
    }
    await startServer();
    if (!server?.isRunning()) {
      return;
    }
  }

  // Prompt for each :param in the path
  const paramNames = Array.from(pathPattern.matchAll(/:(\w+)/g)).map((m) => m[1]);
  const params: Record<string, string> = {};
  for (const name of paramNames) {
    const last = lastParamValues.get(name);
    const value = await vscode.window.showInputBox({
      title: `Test ${method} ${pathPattern}`,
      prompt: `Value for :${name}`,
      value: last ?? '1',
      placeHolder: `e.g. ${name === 'id' ? '42' : 'value'}`,
    });
    if (value === undefined) {
      return; // user cancelled
    }
    params[name] = value;
    lastParamValues.set(name, value);
  }

  // Prompt for body on write methods
  let body: string | undefined;
  if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
    const key = `${method} ${pathPattern}`;
    const last = lastBodies.get(key);
    const input = await vscode.window.showInputBox({
      title: `Test ${method} ${pathPattern}`,
      prompt: 'Request body (JSON or text) — leave empty for none',
      value: last ?? '',
      placeHolder: '{"name": "Ada"}',
    });
    if (input === undefined) {
      return;
    }
    body = input;
    if (input) {
      lastBodies.set(key, input);
    }
  }

  const resolvedPath = pathPattern.replace(/:(\w+)/g, (_, n) => encodeURIComponent(params[n] ?? ''));
  await sendRequest(method, resolvedPath, body);
}

async function sendRequest(method: string, urlPath: string, body?: string): Promise<void> {
  const { port } = getConfig();
  const url = `http://localhost:${port}${urlPath}`;
  const panel = RequestLogPanel.show(extensionContext);
  pushServerState();
  const start = Date.now();
  const init: RequestInit = { method };
  if (body) {
    init.body = body;
    init.headers = { 'Content-Type': isJson(body) ? 'application/json' : 'text/plain' };
  }
  try {
    const res = await fetch(url, init);
    const text = await res.text();
    panel.appendTestResult({
      method,
      url: urlPath,
      status: res.status,
      body: text,
      durationMs: Date.now() - start,
    });
  } catch (e) {
    panel.appendInfo(`${method} ${url} failed: ${(e as Error).message}`);
  }
}

function isJson(s: string): boolean {
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
}

async function sendCustomRequest(): Promise<void> {
  if (!server?.isRunning()) {
    const choice = await vscode.window.showInformationMessage(
      'Mock Server is not running. Start it now?',
      'Start',
      'Cancel'
    );
    if (choice !== 'Start') {
      return;
    }
    await startServer();
    if (!server?.isRunning()) {
      return;
    }
  }
  const method = await vscode.window.showQuickPick(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], {
    title: 'Send Custom Request',
    placeHolder: 'HTTP method',
  });
  if (!method) {
    return;
  }
  const urlPath = await vscode.window.showInputBox({
    title: `${method} request`,
    prompt: 'Path (relative to mock server)',
    value: '/api/',
    placeHolder: '/api/users/42',
  });
  if (!urlPath) {
    return;
  }
  let body: string | undefined;
  if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
    body = await vscode.window.showInputBox({
      title: `${method} ${urlPath}`,
      prompt: 'Request body (JSON or text)',
      placeHolder: '{"name": "Ada"}',
    });
    if (body === undefined) {
      return;
    }
  }
  await sendRequest(method, urlPath, body);
}

export function deactivate(): Promise<void> | void {
  if (server?.isRunning()) {
    return server.stop();
  }
}

function getConfig(): { port: number; mocksFile: string; cors: boolean; defaultDelayMs: number } {
  const cfg = vscode.workspace.getConfiguration('mockServer');
  return {
    port: cfg.get<number>('port', 3001),
    mocksFile: cfg.get<string>('mocksFile', 'mocks.json'),
    cors: cfg.get<boolean>('cors', true),
    defaultDelayMs: cfg.get<number>('defaultDelayMs', 0),
  };
}

const WORKSPACE_FOLDER_KEY = 'mockServer.selectedWorkspaceFolder';

async function getWorkspaceRoot(askIfAmbiguous = true): Promise<string | null> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return null;
  }
  if (folders.length === 1) {
    return folders[0].uri.fsPath;
  }
  const remembered = extensionContext.workspaceState.get<string>(WORKSPACE_FOLDER_KEY);
  if (remembered && folders.some((f) => f.uri.fsPath === remembered)) {
    return remembered;
  }
  if (!askIfAmbiguous) {
    return folders[0].uri.fsPath;
  }
  const picked = await vscode.window.showQuickPick(
    folders.map((f) => ({ label: f.name, description: f.uri.fsPath, fsPath: f.uri.fsPath })),
    { title: 'Mock Server: choose workspace folder', placeHolder: 'Pick the folder containing mocks.json' }
  );
  if (!picked) {
    return null;
  }
  await extensionContext.workspaceState.update(WORKSPACE_FOLDER_KEY, picked.fsPath);
  return picked.fsPath;
}

function getWorkspaceRootSync(): string | null {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return null;
  }
  const remembered = extensionContext?.workspaceState.get<string>(WORKSPACE_FOLDER_KEY);
  if (remembered && folders.some((f) => f.uri.fsPath === remembered)) {
    return remembered;
  }
  return folders[0].uri.fsPath;
}

async function resolveMocksPath(askIfAmbiguous = true): Promise<string | null> {
  const root = await getWorkspaceRoot(askIfAmbiguous);
  if (!root) {
    return null;
  }
  return path.join(root, getConfig().mocksFile);
}

async function startServer(): Promise<void> {
  if (server?.isRunning()) {
    vscode.window.showInformationMessage('Mock Server is already running.');
    return;
  }

  const root = await getWorkspaceRoot();
  if (!root) {
    const choice = await vscode.window.showErrorMessage(
      'Mock Server needs an open workspace folder. Open a folder to continue.',
      'Open Folder…'
    );
    if (choice === 'Open Folder…') {
      await vscode.commands.executeCommand('vscode.openFolder');
    }
    return;
  }

  const mocksPath = (await resolveMocksPath())!;
  if (!fs.existsSync(mocksPath)) {
    const choice = await vscode.window.showInformationMessage(
      `${path.basename(mocksPath)} not found in this workspace. What would you like to do?`,
      'Create with samples',
      'Create empty',
      'Add a route',
      'Cancel'
    );
    if (choice === 'Cancel' || choice === undefined) {
      return;
    }
    if (choice === 'Add a route') {
      await newRoute();
      if (!fs.existsSync(mocksPath)) {
        return;
      }
    } else {
      const contents = choice === 'Create empty' ? '{\n  \n}\n' : SAMPLE_MOCKS;
      fs.writeFileSync(mocksPath, contents, 'utf-8');
      const doc = await vscode.workspace.openTextDocument(mocksPath);
      await vscode.window.showTextDocument(doc);
    }
  }

  const cfg = getConfig();
  requestCount = 0;
  server = new MockServer({
    port: cfg.port,
    cors: cfg.cors,
    defaultDelayMs: cfg.defaultDelayMs,
    onRequest: logRequest,
  });

  const load = server.loadRoutes(mocksPath);
  reportLoad(load);

  try {
    await server.start();
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === 'EADDRINUSE') {
      vscode.window.showErrorMessage(`Mock Server: port ${cfg.port} is already in use.`);
    } else {
      vscode.window.showErrorMessage(`Mock Server failed to start: ${err.message}`);
    }
    server = null;
    renderStatusBar();
    return;
  }

  attachWatcher(mocksPath);
  renderStatusBar();
  routesProvider.refresh();
  updateContextKeys();
  output.appendLine(`[${new Date().toLocaleTimeString()}] Mock Server listening on http://localhost:${cfg.port}`);
  output.appendLine(`  Loaded ${load.count} route(s) from ${cfg.mocksFile}`);
  for (const summary of server.getRouteSummaries()) {
    output.appendLine(`    • ${summary}`);
  }

  const panel = RequestLogPanel.show(extensionContext);
  panel.appendInfo(`Listening on http://localhost:${cfg.port} · ${load.count} route(s) loaded`);
  pushServerState();
}

async function stopServer(): Promise<void> {
  if (!server?.isRunning()) {
    vscode.window.showInformationMessage('Mock Server is not running.');
    return;
  }
  await server.stop();
  server = null;
  detachWatcher();
  renderStatusBar();
  routesProvider.refresh();
  updateContextKeys();
  output.appendLine(`[${new Date().toLocaleTimeString()}] Mock Server stopped.`);
  RequestLogPanel.current()?.appendInfo('Server stopped.');
  pushServerState();
}

async function toggleServer(): Promise<void> {
  if (server?.isRunning()) {
    await stopServer();
  } else {
    await startServer();
  }
}

async function restartServer(): Promise<void> {
  if (server?.isRunning()) {
    await server.stop();
    server = null;
  }
  await startServer();
}

function attachWatcher(mocksPath: string): void {
  detachWatcher();
  const root = getWorkspaceRootSync();
  if (!root) {
    return;
  }
  const rel = path.relative(root, mocksPath).replace(/\\/g, '/');
  const pattern = new vscode.RelativePattern(root, rel);
  watcher = vscode.workspace.createFileSystemWatcher(pattern);
  const reload = () => {
    if (!server) {
      return;
    }
    const result = server.loadRoutes(mocksPath);
    output.appendLine(`[${new Date().toLocaleTimeString()}] Reloaded ${result.count} route(s).`);
    reportLoad(result);
  };
  watcher.onDidChange(() => {
    reload();
    routesProvider.refresh();
  });
  watcher.onDidCreate(() => {
    reload();
    routesProvider.refresh();
  });
}

function detachWatcher(): void {
  watcher?.dispose();
  watcher = null;
}

function reportLoad(result: { count: number; errors: string[] }): void {
  for (const err of result.errors) {
    output.appendLine(`  ! ${err}`);
  }
  if (result.errors.length === 0) {
    return;
  }
  vscode.window
    .showWarningMessage(
      `Mock Server: ${result.errors.length} issue(s) loading mocks.`,
      'Open mocks.json',
      'Show details'
    )
    .then((choice) => {
      if (choice === 'Open mocks.json') {
        openMocksFile();
      } else if (choice === 'Show details') {
        output.show();
      }
    });
}

function logRequest(entry: RequestLogEntry): void {
  requestCount++;
  const time = new Date(entry.timestamp).toLocaleTimeString();
  const route = entry.matchedRoute ?? '(no match)';
  output.appendLine(`[${time}] ${entry.method} ${entry.path} → ${entry.status} (${entry.durationMs}ms) ${route}`);
  RequestLogPanel.current()?.appendRequest(entry);
  renderStatusBar();
}

function pushServerState(): void {
  const panel = RequestLogPanel.current();
  if (!panel) {
    return;
  }
  const cfg = getConfig();
  panel.setServerState(server?.isRunning() ?? false, cfg.port, server?.getRoutes().length ?? 0);
}

function renderStatusBar(): void {
  if (server?.isRunning()) {
    const cfg = getConfig();
    statusBar.text = `$(broadcast) Mock :${cfg.port} · ${requestCount}`;
    statusBar.tooltip = 'Mock Server is running — click to stop';
    statusBar.backgroundColor = undefined;
  } else {
    statusBar.text = `$(circle-slash) Mock Server`;
    statusBar.tooltip = 'Mock Server is stopped — click to start';
    statusBar.backgroundColor = undefined;
  }
}

async function openMocksFile(): Promise<void> {
  const mocksPath = await resolveMocksPath();
  if (!mocksPath) {
    const choice = await vscode.window.showErrorMessage(
      'Mock Server needs an open workspace folder.',
      'Open Folder…'
    );
    if (choice === 'Open Folder…') {
      await vscode.commands.executeCommand('vscode.openFolder');
    }
    return;
  }
  if (!fs.existsSync(mocksPath)) {
    fs.writeFileSync(mocksPath, SAMPLE_MOCKS, 'utf-8');
  }
  const doc = await vscode.workspace.openTextDocument(mocksPath);
  await vscode.window.showTextDocument(doc);
}

function updateTreeViewTitle(treeView: vscode.TreeView<vscode.TreeItem>): void {
  const cfg = getConfig();
  treeView.description = cfg.mocksFile;
  treeView.message = undefined;
}

async function newRoute(): Promise<void> {
  const mocksPath = await resolveMocksPath();
  if (!mocksPath) {
    const choice = await vscode.window.showErrorMessage(
      'Mock Server needs an open workspace folder.',
      'Open Folder…'
    );
    if (choice === 'Open Folder…') {
      await vscode.commands.executeCommand('vscode.openFolder');
    }
    return;
  }

  const method = await vscode.window.showQuickPick(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], {
    title: 'New Mock Route — 1 of 3',
    placeHolder: 'HTTP method',
  });
  if (!method) {
    return;
  }
  const routePath = await vscode.window.showInputBox({
    title: 'New Mock Route — 2 of 3',
    prompt: 'Path (use :name for params)',
    value: '/api/',
    placeHolder: '/api/users/:id',
    validateInput: (v) => (v.startsWith('/') ? undefined : 'Path must start with /'),
  });
  if (!routePath) {
    return;
  }
  const statusStr = await vscode.window.showInputBox({
    title: 'New Mock Route — 3 of 3',
    prompt: 'Response status code',
    value: method === 'POST' ? '201' : method === 'DELETE' ? '204' : '200',
    validateInput: (v) => (/^\d{3}$/.test(v) ? undefined : 'Must be a 3-digit HTTP status code'),
  });
  if (!statusStr) {
    return;
  }

  const status = parseInt(statusStr, 10);
  const key = `${method} ${routePath}`;
  const defaultBody = method === 'DELETE' || status === 204
    ? undefined
    : method === 'GET' && routePath.endsWith('s')
      ? []
      : { id: 1 };

  let mocks: Record<string, unknown> = {};
  if (fs.existsSync(mocksPath)) {
    try {
      mocks = JSON.parse(fs.readFileSync(mocksPath, 'utf-8'));
    } catch {
      const proceed = await vscode.window.showWarningMessage(
        'mocks.json has invalid JSON. Overwrite?',
        'Overwrite',
        'Cancel'
      );
      if (proceed !== 'Overwrite') {
        return;
      }
    }
  }

  if (mocks[key]) {
    const overwrite = await vscode.window.showWarningMessage(
      `Route "${key}" already exists. Overwrite?`,
      'Overwrite',
      'Cancel'
    );
    if (overwrite !== 'Overwrite') {
      return;
    }
  }

  const def: Record<string, unknown> = { status };
  if (defaultBody !== undefined) {
    def.body = defaultBody;
  }
  mocks[key] = def;

  fs.writeFileSync(mocksPath, JSON.stringify(mocks, null, 2) + '\n', 'utf-8');
  const doc = await vscode.workspace.openTextDocument(mocksPath);
  const editor = await vscode.window.showTextDocument(doc);
  const text = doc.getText();
  const idx = text.indexOf(`"${key}"`);
  if (idx >= 0) {
    const pos = doc.positionAt(idx);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
  }
}

async function showSchemaHelp(): Promise<void> {
  await openMocksFile();
  vscode.window.showInformationMessage(
    'mocks.json is open. Hover any field for docs; press Ctrl+Space for autocomplete.',
    'Got it'
  );
}

const SAMPLE_MOCKS = `{
  "GET /api/health": {
    "status": 200,
    "body": { "ok": true }
  },
  "GET /api/users": {
    "status": 200,
    "body": [
      { "id": 1, "name": "Ada Lovelace" },
      { "id": 2, "name": "Alan Turing" }
    ]
  },
  "GET /api/users/:id": {
    "status": 200,
    "body": { "id": ":id", "name": "Dynamic User" }
  },
  "POST /api/users": {
    "status": 201,
    "delay": 300,
    "body": { "id": 99, "created": true }
  }
}
`;
