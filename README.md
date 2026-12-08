# Web Pilot

**Let your AI coding agent use your own Chrome, with your logins.**
An MCP server plus a small Chrome extension for Antigravity, OpenCode, Claude
Code, Codex, Cursor and any other MCP client. Similar in spirit to "Claude in
Chrome", for the agent you already use.

[한국어 설치 안내](INSTALL.ko.md) · [Install guide](INSTALL.md)

## Why

Most browser tools for agents open a clean, separate browser where you are not
signed in. Web Pilot works in the Chrome you already use.

- **Your profile, your logins.** No second browser, no cookie export.
- **You choose what it sees.** Only tabs in the tab group titled `AI`.
- **Works while Chrome is in the background.**
- **Local only.** The server listens on `127.0.0.1`, accepts only this
  extension, and requires a key generated on your machine.
- **Easy to stop.** Toggle it off in the popup, or press "Cancel" on Chrome's
  debugging bar.

## Quick start (Windows)

```powershell
git clone https://github.com/Bonnate/web-pilot.git
cd web-pilot
npm ci
npm run install:clients
```

Then once in Chrome: `chrome://extensions` > Developer mode > **Load unpacked** >
select the `chrome-extension` folder. Restart your agent and ask:

```text
Open example.com in Chrome and tell me what it says.
```

`install:clients` registers the server for Antigravity and OpenCode. For other
clients see [INSTALL.md](INSTALL.md#other-mcp-clients).

## Tools

| Tool | Purpose |
|---|---|
| `chrome_status`, `chrome_tabs` | Connection and AI tabs |
| `chrome_navigate`, `chrome_history` | Open a URL, back, forward, reload |
| `chrome_snapshot`, `chrome_get_text` | Read the page; every control gets a `ref` |
| `chrome_click`, `chrome_fill`, `chrome_select`, `chrome_press` | Act on the page |
| `chrome_scroll`, `chrome_wait`, `chrome_screenshot` | Scroll, wait, see |

## Safety

Read this before use.

- There is **no per-action approval**. While it is on, the agent can act in the
  `AI` tabs, and any program running as you that reads the key can too.
- Typing into password and one-time-code fields is refused.
- The model is told to ask before sending, buying or deleting, and to treat page
  content as data. These are instructions, **not an enforced sandbox**.
- Keep banking and other sensitive tabs out of the `AI` group.
- Never share `chrome-extension/config.json`.

## Also included

`src/server.mjs` is a second MCP server (`browser_*` tools) that drives its own
window or runs headless, for servers and CI. Register it with
`npm run install:clients -- --separate-window`.

## Development

```powershell
npm run test:chrome
npm run test:browser
```

Both run without opening a window. The extension keeps its worker script cached:
bump `version` in `chrome-extension/manifest.json` and press reload.

Tested on Windows 11 with Chrome. macOS and Linux are untested.

## License

Apache-2.0. Unofficial project, not affiliated with Google, Anthropic, OpenAI or
OpenCode.

## More tools

- [Claude Account Switcher](https://github.com/Bonnate/claude-account-tray)
- [Claude Session Move](https://github.com/Bonnate/claude-session-share)
- [Antigravity Account Manager](https://github.com/Bonnate/antigravity-account-tray)
- [Instagram Downloader](https://github.com/Bonnate/instagram-downloader)
