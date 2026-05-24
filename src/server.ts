import * as http from 'http';
import * as fs from 'fs';
import { URL } from 'url';

export interface RouteDef {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  delay?: number;
}

interface CompiledRoute {
  method: string;
  pathPattern: string;
  regex: RegExp;
  paramNames: string[];
  def: RouteDef;
}

export interface ServerOptions {
  port: number;
  cors: boolean;
  defaultDelayMs: number;
  onRequest: (entry: RequestLogEntry) => void;
}

export interface RequestLogEntry {
  timestamp: number;
  method: string;
  path: string;
  status: number;
  matchedRoute: string | null;
  durationMs: number;
}

export class MockServer {
  private server: http.Server | null = null;
  private routes: CompiledRoute[] = [];

  constructor(private readonly opts: ServerOptions) {}

  loadRoutes(mocksFilePath: string): { count: number; errors: string[] } {
    const errors: string[] = [];
    let raw: string;
    try {
      raw = fs.readFileSync(mocksFilePath, 'utf-8');
    } catch (e) {
      return { count: 0, errors: [`Could not read ${mocksFilePath}: ${(e as Error).message}`] };
    }

    let parsed: Record<string, RouteDef>;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { count: 0, errors: [`Invalid JSON in mocks file: ${(e as Error).message}`] };
    }

    const compiled: CompiledRoute[] = [];
    for (const key of Object.keys(parsed)) {
      const trimmed = key.trim();
      const spaceIdx = trimmed.indexOf(' ');
      if (spaceIdx === -1) {
        errors.push(`Skipping "${key}" — expected format "METHOD /path".`);
        continue;
      }
      const method = trimmed.slice(0, spaceIdx).toUpperCase();
      const pathPattern = trimmed.slice(spaceIdx + 1).trim();
      const { regex, paramNames } = compilePath(pathPattern);
      compiled.push({ method, pathPattern, regex, paramNames, def: parsed[key] });
    }
    this.routes = compiled;
    return { count: compiled.length, errors };
  }

  start(): Promise<void> {
    if (this.server) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => this.handle(req, res));
      srv.on('error', reject);
      srv.listen(this.opts.port, () => {
        this.server = srv;
        resolve();
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close(() => {
        this.server = null;
        resolve();
      });
    });
  }

  isRunning(): boolean {
    return this.server !== null;
  }

  getRouteSummaries(): string[] {
    return this.routes.map((r) => `${r.method} ${r.pathPattern}`);
  }

  getRoutes(): Array<{ method: string; pathPattern: string; def: RouteDef }> {
    return this.routes.map((r) => ({ method: r.method, pathPattern: r.pathPattern, def: r.def }));
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const start = Date.now();
    const method = (req.method ?? 'GET').toUpperCase();
    const url = new URL(req.url ?? '/', `http://localhost:${this.opts.port}`);
    const path = url.pathname;

    if (this.opts.cors) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');
    }
    if (method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      this.opts.onRequest({
        timestamp: start,
        method,
        path,
        status: 204,
        matchedRoute: null,
        durationMs: Date.now() - start,
      });
      return;
    }

    const match = this.findMatch(method, path);
    if (!match) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'No mock route matched', method, path }));
      this.opts.onRequest({
        timestamp: start,
        method,
        path,
        status: 404,
        matchedRoute: null,
        durationMs: Date.now() - start,
      });
      return;
    }

    const { route, params } = match;
    const def = route.def;
    const delay = def.delay ?? this.opts.defaultDelayMs;
    if (delay > 0) {
      await sleep(delay);
    }

    const status = def.status ?? 200;
    const headers = def.headers ?? {};
    if (!headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }
    for (const [k, v] of Object.entries(headers)) {
      res.setHeader(k, v);
    }
    res.statusCode = status;

    const body = interpolateBody(def.body, params);
    if (body === undefined) {
      res.end();
    } else if (typeof body === 'string') {
      res.end(body);
    } else {
      res.end(JSON.stringify(body));
    }

    this.opts.onRequest({
      timestamp: start,
      method,
      path,
      status,
      matchedRoute: `${route.method} ${route.pathPattern}`,
      durationMs: Date.now() - start,
    });
  }

  private findMatch(method: string, path: string): { route: CompiledRoute; params: Record<string, string> } | null {
    for (const route of this.routes) {
      if (route.method !== method) {
        continue;
      }
      const m = route.regex.exec(path);
      if (!m) {
        continue;
      }
      const params: Record<string, string> = {};
      route.paramNames.forEach((name, i) => {
        params[name] = decodeURIComponent(m[i + 1]);
      });
      return { route, params };
    }
    return null;
  }
}

function compilePath(pattern: string): { regex: RegExp; paramNames: string[] } {
  const paramNames: string[] = [];
  const escaped = pattern
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        paramNames.push(seg.slice(1));
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp('^' + escaped + '/?$'), paramNames };
}

function interpolateBody(body: unknown, params: Record<string, string>): unknown {
  if (body === null || body === undefined) {
    return body;
  }
  if (typeof body === 'string') {
    return body.replace(/:(\w+)/g, (_, name) => params[name] ?? `:${name}`);
  }
  if (Array.isArray(body)) {
    return body.map((item) => interpolateBody(item, params));
  }
  if (typeof body === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      out[k] = interpolateBody(v, params);
    }
    return out;
  }
  return body;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
