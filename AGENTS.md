# AGENTS

Client-neutral MCP server for browser control (OpenCode / Claude Code / Codex /
Cursor). Text-capable AI models use this to drive headed windows and headless
fallback: navigate, snapshot, click, type, coordinate mouse, screenshot.
The user's own Chrome is driven by `src/chrome-server.mjs` through the extension
in `chrome-extension/` (check with `npm run test:chrome`).

## Sync rule

Changing behavior, tool args, env vars, or client setup in one place means
updating all of these in the same change:

| Target | File |
|---|---|
| Behavior | `src/server.mjs`, `src/browser.mjs`, `src/chrome-server.mjs`, `src/bridge.mjs`, `chrome-extension/` |
| OpenCode | `opencode.jsonc` |
| Claude Code | `.mcp.json`, `.claude/skills/browser-control/SKILL.md` |
| Codex | `.codex/config.toml`, `.agents/skills/browser-control/SKILL.md` |
| Cursor | `.cursor/mcp.json`, `.cursor/skills/browser-control/SKILL.md` |
| Human docs | `README.md` |

Skill files share the same content. The origin is
`.agents/skills/browser-control/SKILL.md`; copy it to the Claude and Cursor
paths after edits.

## Constraints

- No committed secrets, profiles, storage states, or screenshots.
- No bundled Chromium download in this repo; use the user's installed Chrome /
  Firefox via `executablePath` or channel, falling back to Playwright's
  Chromium only for headless server use.
- AI presence overlay (sky-blue frame + cursor) is mandatory in headed mode.
  Never add `--headless` unless the caller passes `headless: true`.
