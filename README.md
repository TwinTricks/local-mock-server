# Local API Mock Server

> Spin up a local mock HTTP server from a single JSON file. No backend? No problem.

[![Open VSX](https://img.shields.io/open-vsx/v/twinntechies/local-mock-server?label=Open%20VSX&color=c160ef)](https://open-vsx.org/extension/twinntechies/local-mock-server)
[![Downloads](https://img.shields.io/open-vsx/dt/twinntechies/local-mock-server?label=installs)](https://open-vsx.org/extension/twinntechies/local-mock-server)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Built for frontend devs who are tired of waiting on backends, hardcoding fake data, or fighting Postman every time they want to test an error state.

---

## Install

### From a VS Code fork (Cursor, VSCodium, Windsurf, Gitpod, Theia)

Open the Extensions panel, search **"Local API Mock Server"**, click Install.
Or [open the listing directly →](https://open-vsx.org/extension/twinntechies/local-mock-server)

### From stock VS Code (manual install)

Stock VS Code searches Microsoft's marketplace, where this is **not yet listed**. Two options:

**Option A — Download the .vsix:**

1. Grab the latest `.vsix` from the [Releases page](https://github.com/twinntricks/local-mock-server/releases)
2. Drag the file directly onto the **Extensions panel** in VS Code
3. Done — reload if prompted

**Option B — Install from command line:**

```bash
code --install-extension local-mock-server-0.1.1.vsix
```

**Option C — Make VS Code use Open VSX (advanced):**

Add to your `settings.json`:
```jsonc
{
  "extensions.gallery.serviceUrl": "https://open-vsx.org/vscode/gallery",
  "extensions.gallery.itemUrl":    "https://open-vsx.org/vscode/item"
}
```
Restart VS Code — search now finds Open VSX extensions natively.

---

## Quick start

1. Open any workspace folder in your editor
2. Click the **📡 broadcast icon** in the activity bar (left sidebar)
3. Click **▶ Start server** — if you don't have a `mocks.json` yet, it'll offer to create one with samples
4. Hit `http://localhost:3001/api/users` (or whatever you defined)

---

## Features

- **Zero config** — define endpoints in a `mocks.json` file, hit "Start"
- **Hot reload** — save the file, routes update instantly
- **Route browser** — sidebar view with method filters and one-click testing
- **Live request log** — pretty-printed JSON, syntax highlighting, latency stats
- **JSON Schema built-in** — autocomplete, hover docs, and validation as you type
- **Path params** — `GET /api/users/:id` with `:id` interpolated into the body
- **Per-route delay** — simulate slow networks
- **CORS by default** — works straight from the browser

---

## The `mocks.json` format

```json
{
  "GET /api/health": {
    "status": 200,
    "body": { "ok": true }
  },
  "GET /api/users": {
    "status": 200,
    "body": [
      { "id": 1, "name": "Ada" },
      { "id": 2, "name": "Alan" }
    ]
  },
  "GET /api/users/:id": {
    "status": 200,
    "body": { "id": ":id", "name": "Dynamic" }
  },
  "POST /api/users": {
    "status": 201,
    "delay": 300,
    "body": { "id": 99, "created": true }
  },
  "DELETE /api/users/:id": {
    "status": 204
  }
}
```

Each key is `METHOD /path`. The value supports:

| Field     | Type     | Default                         | Notes                                            |
|-----------|----------|---------------------------------|--------------------------------------------------|
| `status`  | integer  | `200`                           | HTTP status code                                 |
| `body`    | any      | (empty)                         | JSON-serialized; strings are sent as-is          |
| `headers` | object   | `Content-Type: application/json`| Merged onto the response                         |
| `delay`   | integer  | `mockServer.defaultDelayMs`     | Per-route delay in milliseconds                  |

Use `:name` in paths to capture params. Inside `body`, the string `":id"` is replaced with the matched value.

You don't have to remember any of this — the extension ships with a JSON Schema, so VS Code gives you autocomplete and inline docs while you type.

---

## Commands

| Command                                    | What it does                                     |
|--------------------------------------------|--------------------------------------------------|
| Mock Server: Start / Stop / Toggle         | Server lifecycle                                 |
| Mock Server: Add Route                     | Guided wizard — no JSON typing required          |
| Mock Server: Send Custom Request           | Fire any method+URL+body for ad-hoc testing      |
| Mock Server: Open mocks.json               | Open (or create) the routes file                 |
| Mock Server: Open Request Log              | Open the live request panel                      |

---

## Settings

| Setting                       | Default       | Notes                                  |
|-------------------------------|---------------|----------------------------------------|
| `mockServer.port`             | `3001`        | Port the server listens on             |
| `mockServer.mocksFile`        | `mocks.json`  | Path (relative to workspace) of routes |
| `mockServer.cors`             | `true`        | Permissive CORS headers on every reply |
| `mockServer.defaultDelayMs`   | `0`           | Default delay applied when route has none |

---

## How it compares

- **vs MSW** — runs as a real HTTP server you can hit from anywhere (Postman, mobile, curl), not inside a service worker
- **vs json-server** — no setup, no install, lives next to your code in the editor
- **vs Postman mocks** — works offline, free, no account needed, file lives in your repo

---

## Tech stack

- **TypeScript 5.3** + **Node.js** (VS Code extension host)
- **VS Code Extension API** ^1.85 — status bar, tree view, webview, commands, file watcher
- **Node `http` module** — zero npm runtime dependencies; route matching with hand-rolled regex
- **Plain HTML/CSS/JS** webview with VS Code theme tokens
- **JSON Schema Draft-07** for autocomplete and validation
- Packaged with **`@vscode/vsce`**, published with **`ovsx`**

Zero runtime dependencies. Whole extension is ~41 KB.

---

## Development

```bash
git clone https://github.com/twinntricks/local-mock-server.git
cd local-mock-server
npm install
npm run compile

# Press F5 in VS Code to launch the Extension Development Host
```

---

## Roadmap

- [ ] Scenario switching (`mocks.json` / `mocks.errors.json` / `mocks.slow.json`)
- [ ] Faker tokens in `body` (`{{uuid}}`, `{{faker.name}}`, `{{now}}`)
- [ ] Record mode — proxy a real API and save responses as mocks
- [ ] OpenAPI/Swagger import
- [ ] Conditional responses (variants per route based on query/body)
- [ ] CodeLens "▶ Test" above each route in `mocks.json`

---

## Contributing

Issues and PRs welcome at **https://github.com/twinntricks/local-mock-server**.

---

## License

[MIT](./LICENSE) © 2026 TwinnTechies
