# Changelog

All notable changes to **Local API Mock Server** will be documented in this file.

## [0.1.1]

- Added extension icon (broadcast antenna with JSON braces, cyan on slate)

## [0.1.0] — Initial release

### Features
- Spin up a local mock HTTP server from a single `mocks.json` file
- Activity-bar route browser with method filtering (GET/POST/PUT/PATCH/DELETE)
- Live request log panel with pretty-printed JSON, syntax highlighting, and filtering
- Click any route to fire a test request — prompts for `:params` and request body
- JSON Schema with inline autocomplete, hover docs, and validation
- Hot reload — edits to `mocks.json` apply instantly
- Status bar toggle with live request counter
- Configurable port, mocks file path, CORS, and default delay
- Free-form "Send Custom Request" command
- Guided "Add Route" wizard (no JSON typing required)
