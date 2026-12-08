# Install Web Pilot

[한국어](INSTALL.ko.md)

## Requirements

- Windows 10 or 11 (other systems are untested)
- Google Chrome 120 or later
- Node.js 22 or later (`node --version`)
- An MCP client: Antigravity, OpenCode, Claude Code, Codex, Cursor, ...

## 1. Get the code

Put the folder somewhere permanent: its full path is written into your settings.

```powershell
git clone https://github.com/Bonnate/web-pilot.git
cd web-pilot
npm ci
```

## 2. Register with your agent

```powershell
npm run install:clients
```

This:

1. creates `chrome-extension/config.json`, the local key shared by the
   extension and the server;
2. adds `web-pilot` to `~/.gemini/config/mcp_config.json` (Antigravity) and
   `~/.config/opencode/opencode.json` (OpenCode);
3. adds a short marked rule to `~/.gemini/GEMINI.md` and
   `~/.config/opencode/AGENTS.md` so the model does not open another browser;
4. remembers your main Chrome profile, to reopen it if Chrome is closed.

Other settings are kept and changed files are backed up as `.bak`.

## Other MCP clients

Run step 2 first (it creates the key), then add a stdio server:

```json
{
  "mcpServers": {
    "web-pilot": { "command": "node", "args": ["C:/path/to/web-pilot/src/chrome-server.mjs"] }
  }
}
```

## 3. Load the extension (once)

1. Open `chrome://extensions` in the profile you want the agent to use.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `chrome-extension` folder.
4. Pin **Web Pilot** to the toolbar.

Install it in one profile only.

## 4. Check

Restart your agent. The popup should say it is connected. Ask:

```text
Open example.com in Chrome and tell me what it says.
```

A tab group named `AI` appears.

## Using it

- Share a page you are signed in to: right-click the tab > **Add tab to group** >
  `AI` (the name must be exactly `AI`). Drag it out to take it back.
- Stop: popup > **Allow AI control** off, or **Cancel** on the debugging bar.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `extension_not_connected` | Open Chrome and check the extension is installed and on |
| `no_ai_tab` | Ask the agent to open a URL, or add a tab to the `AI` group |
| `stale_ref` | The page changed; the agent should take a new snapshot |
| `password_field` | Expected: type passwords yourself |
| `bridge_off` | Turn the toggle on in the popup |
| The agent opens another browser | Say "use web-pilot", rerun step 2, restart the agent |
| Wrong profile opens | Remove `profile` from `config.json`, open your main profile, rerun step 2 |
| Port 38917 is taken | Change `port` in `config.json`, reload the extension, restart the agent |
| `chrome://` pages or the Web Store fail | Chrome blocks extensions there |
| Old behaviour after an update | Change `version` in `manifest.json`, then reload the extension |

## Uninstall

1. Remove the extension in `chrome://extensions`.
2. Delete the `web-pilot` entry from the settings files and the
   `web-pilot:start` to `web-pilot:end` block from the two rule files.
3. Delete the folder.
