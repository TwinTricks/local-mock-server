import * as vscode from 'vscode';
import { MockServer, RouteDef } from './server';

export type MethodFilter = 'ALL' | 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const METHOD_ICONS: Record<string, string> = {
  GET: 'symbol-method',
  POST: 'add',
  PUT: 'edit',
  PATCH: 'edit',
  DELETE: 'trash',
};

const METHOD_COLORS: Record<string, string> = {
  GET: 'charts.green',
  POST: 'charts.blue',
  PUT: 'charts.orange',
  PATCH: 'charts.orange',
  DELETE: 'charts.red',
};

export class RouteItem extends vscode.TreeItem {
  constructor(public readonly method: string, public readonly pathPattern: string, def: RouteDef) {
    super(pathPattern, vscode.TreeItemCollapsibleState.None);
    const status = def.status ?? 200;
    const delay = def.delay ?? 0;
    this.description = `${method} · ${status}${delay ? ` · ${delay}ms` : ''}`;
    this.tooltip = new vscode.MarkdownString(
      `**${method}** \`${pathPattern}\`\n\n` +
        `Status: \`${status}\`\n\n` +
        (delay ? `Delay: \`${delay}ms\`\n\n` : '') +
        'Click to test'
    );
    const iconId = METHOD_ICONS[method] ?? 'circle-outline';
    const colorId = METHOD_COLORS[method] ?? 'foreground';
    this.iconPath = new vscode.ThemeIcon(iconId, new vscode.ThemeColor(colorId));
    this.contextValue = 'mockRoute';
    this.command = {
      command: 'mockServer.testRoute',
      title: 'Test Route',
      arguments: [{ method, pathPattern }],
    };
  }
}

class StatusItem extends vscode.TreeItem {
  constructor(label: string, iconId: string, colorId?: string) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon(iconId, colorId ? new vscode.ThemeColor(colorId) : undefined);
    this.contextValue = 'mockStatus';
  }
}

export class RoutesProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
  private emitter = new vscode.EventEmitter<vscode.TreeItem | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  private filter: MethodFilter = 'ALL';

  constructor(private getServer: () => MockServer | null) {}

  setFilter(filter: MethodFilter): void {
    this.filter = filter;
    this.refresh();
  }

  getFilter(): MethodFilter {
    return this.filter;
  }

  refresh(): void {
    this.emitter.fire(undefined);
  }

  getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): vscode.TreeItem[] {
    const server = this.getServer();
    if (!server) {
      return [new StatusItem('Server stopped — click ▶ to start', 'circle-slash', 'descriptionForeground')];
    }
    const routes = server.getRoutes();
    if (routes.length === 0) {
      return [new StatusItem('No routes loaded. Check mocks.json.', 'warning', 'charts.yellow')];
    }
    const filtered = this.filter === 'ALL' ? routes : routes.filter((r) => r.method === this.filter);
    if (filtered.length === 0) {
      return [new StatusItem(`No ${this.filter} routes`, 'info', 'descriptionForeground')];
    }
    return filtered
      .slice()
      .sort((a, b) => a.method.localeCompare(b.method) || a.pathPattern.localeCompare(b.pathPattern))
      .map((r) => new RouteItem(r.method, r.pathPattern, r.def));
  }
}
