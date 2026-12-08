// Licensed under the Apache License, Version 2.0.
// Registers Web Pilot (your everyday Chrome) in Antigravity and OpenCode, user-wide.
// Existing entries and settings are kept; a changed file is backed up first.
// --separate-window also registers browser-control, which opens its own window.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromeProfiles } from "../src/wake-chrome.mjs";

const slash = (value) => value.replace(/\\/g, "/");
const node = slash(process.execPath);
const server = slash(fileURLToPath(new URL("../src/server.mjs", import.meta.url)));
const chrome = slash(fileURLToPath(new URL("../src/chrome-server.mjs", import.meta.url)));
const extensionDir = fileURLToPath(new URL("../chrome-extension", import.meta.url));

// Shared secret between the extension and the local server; created once, never committed.
const configFile = path.join(extensionDir, "config.json");
if (!fs.existsSync(configFile)) {
  fs.writeFileSync(configFile, `${JSON.stringify({ port: 38917, token: crypto.randomBytes(32).toString("hex") })}
`, { mode: 0o600 });
  console.log("created the extension's local connection key");
}
// Remember the main Chrome profile, so a closed Chrome is reopened in that one.
const { last_used: lastUsed, info_cache: profiles = {} } = chromeProfiles();
const bridgeConfig = JSON.parse(fs.readFileSync(configFile, "utf8"));
if (!bridgeConfig.profile && lastUsed) {
  bridgeConfig.profile = lastUsed;
  fs.writeFileSync(configFile, `${JSON.stringify(bridgeConfig)}
`);
}
if (bridgeConfig.profile) console.log(`Chrome profile: ${profiles[bridgeConfig.profile]?.name ?? bridgeConfig.profile}`);
const home = os.homedir();
const separate = process.argv.includes("--separate-window");

const clients = [
  {
    name: "Antigravity",
    file: path.join(home, ".gemini", "config", "mcp_config.json"),
    key: "mcpServers",
    rules: path.join(home, ".gemini", "GEMINI.md"),
    entries: {
      ...(separate ? { "browser-control": { command: node, args: [server] } } : {}),
      "web-pilot": { command: node, args: [chrome] },
    },
  },
  {
    name: "OpenCode",
    file: path.join(home, ".config", "opencode", "opencode.json"),
    key: "mcp",
    rules: path.join(home, ".config", "opencode", "AGENTS.md"),
    defaults: { $schema: "https://opencode.ai/config.json" },
    entries: {
      ...(separate ? { "browser-control": { type: "local", command: [node, server], enabled: true } } : {}),
      "web-pilot": { type: "local", command: [node, chrome], enabled: true },
    },
  },
];

// Tells the model to use the everyday Chrome instead of any other browser it has.
const RULE = `<!-- web-pilot:start -->
## Web tasks
- Use the \`web-pilot\` tools (chrome_*) to open or operate web pages. They work in the user's own everyday Chrome.
- Do not open a built-in, separate or private browser instead. If the tools cannot connect, tell the user.
<!-- web-pilot:end -->`;

function writeRule(file) {
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const block = /<!-- web-pilot:start -->[\s\S]*?<!-- web-pilot:end -->/;
  const after = block.test(before) ? before.replace(block, () => RULE)
    : `${before}${before && !before.endsWith("\n") ? "\n" : ""}${before ? "\n" : ""}${RULE}\n`;
  if (after === before) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (before.trim()) fs.copyFileSync(file, `${file}.${Date.now()}.bak`);
  fs.writeFileSync(file, after);
  console.log(`rule written to ${file}`);
}

let failed = false;
for (const client of clients) {
  writeRule(client.rules);
  const jsonc = client.file.replace(/\.json$/, ".jsonc");
  const file = client.key === "mcp" && fs.existsSync(jsonc) ? jsonc : client.file;
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/^﻿/, "") : "";
  let config;
  try {
    config = before.trim() ? JSON.parse(before) : { ...client.defaults };
  } catch {
    // Comments or broken JSON: do not rewrite a file we cannot read completely.
    console.error(`${client.name}: ${file} is not plain JSON. Add these under "${client.key}" yourself:\n${JSON.stringify(client.entries, null, 2)}`);
    failed = true;
    continue;
  }
  config[client.key] = { ...config[client.key], ...client.entries };
  for (const retired of ["chrome-tabs", "my-chrome", "pilot-note", ...(separate ? [] : ["browser-control"])]) delete config[client.key][retired];
  const after = `${JSON.stringify(config, null, 2)}\n`;
  if (after === before) { console.log(`${client.name}: already registered`); continue; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (before.trim()) fs.copyFileSync(file, `${file}.${Date.now()}.bak`);
  fs.writeFileSync(file, after);
  console.log(`${client.name}: registered in ${file}`);
}
console.log(`Chrome (once): chrome://extensions > Developer mode > Load unpacked > ${extensionDir}`);
process.exitCode = failed ? 1 : 0;
