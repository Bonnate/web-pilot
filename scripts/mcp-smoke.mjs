// Licensed under the Apache License, Version 2.0.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(here, "../src/server.mjs");
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath],
  env: { ...process.env },
});
const client = new Client({ name: "browser-control-smoke", version: "0.1.0" });

await client.connect(transport);
const tools = await client.listTools();
const required = [
  "browser_health",
  "browser_overlay_probe",
  "browser_open",
  "browser_navigate",
  "browser_snapshot",
  "browser_click",
  "browser_fill",
  "browser_press",
  "browser_mouse_click",
  "browser_mouse_move",
  "browser_mouse_down",
  "browser_mouse_up",
  "browser_drag",
  "browser_screenshot",
  "browser_close",
  "browser_select",
  "browser_get_text",
  "browser_scroll",
  "browser_history",
  "browser_wait",
  "browser_tabs",
  "browser_console",
];
const names = new Set(tools.tools.map((tool) => tool.name));
const missing = required.filter((name) => !names.has(name));
if (missing.length) throw new Error(`missing MCP tools: ${missing.join(", ")}`);
if (names.size !== required.length) {
  throw new Error(`unexpected tool count: ${names.size}, expected ${required.length}`);
}
for (const name of ["browser_mouse_click", "browser_drag"]) {
  const tool = tools.tools.find((t) => t.name === name);
  const props = tool?.inputSchema?.properties ?? {};
  for (const key of name === "browser_mouse_click" ? ["x", "y"] : ["startX", "startY", "endX", "endY"]) {
    if (props[key] === undefined) throw new Error(`${name} does not expose ${key}`);
  }
}
const health = await client.callTool({ name: "browser_health", arguments: {} });
const parsed = JSON.parse(health.content?.[0]?.text ?? "{}");
if (!parsed.node) throw new Error("browser_health did not report node version");
console.log(`mcp-smoke OK: ${names.size} tools, node ${parsed.node}, chrome ${parsed.chromeExe ?? "missing"}, firefox ${parsed.firefoxExe ?? "missing"}`);
await client.close();
