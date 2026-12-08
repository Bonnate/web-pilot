// Licensed under the Apache License, Version 2.0.
// Drives a real browser through MCP against a local page. Headless unless --headed.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const headless = !process.argv.includes("--headed");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bc-e2e-"));
const page = `<!doctype html><title>Test page</title>
<h1>Hello browser</h1>
<input aria-label="Name" id="name">
<select aria-label="Fruit" id="fruit"><option value="a">Apple</option><option value="b">Banana</option></select>
<button onclick="out.textContent='Hi ' + document.getElementById('name').value + ' ' + fruit.value; console.log('greeted')">Greet</button>
<p id="out"></p>
<a href="/second">Next page</a>
<iframe srcdoc="<button onclick='this.textContent=&quot;Frame done&quot;'>In frame</button>"></iframe>
<div style="height:3000px"></div>`;
const web = http.createServer((request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(request.url === "/second" ? "<title>Second</title><h1>Second page</h1>" : page);
});
await new Promise((resolve) => web.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${web.address().port}/`;

const client = new Client({ name: "browser-control-e2e", version: "0.3.0" });
await client.connect(new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL("../src/server.mjs", import.meta.url))],
  env: { ...process.env, BROWSER_CONTROL_PROFILE_DIR: path.join(temp, "profile"), BROWSER_CONTROL_OUTPUT_DIR: path.join(temp, "output") },
}));

async function call(name, args = {}) {
  const reply = await client.callTool({ name, arguments: args });
  assert.ok(!reply.isError, `${name}: ${reply.content?.[0]?.text}`);
  return { ...JSON.parse(reply.content[0].text), content: reply.content };
}
let checks = 0;
const ok = (label) => { checks += 1; console.log(`ok - ${label}`); };

try {
  await call("browser_open", { url: base, headless });
  const { snapshot } = await call("browser_snapshot");
  const ref = (pattern) => {
    const match = new RegExp(`${pattern}[^\\n]*?\\[ref=(\\w+)\\]`).exec(snapshot);
    assert.ok(match, `no ref for ${pattern}\n${snapshot}`);
    return match[1];
  };
  ok("snapshot has refs");
  await call("browser_fill", { ref: ref('textbox "Name"'), text: "Kim" });
  await call("browser_select", { ref: ref('combobox "Fruit"'), values: ["Banana"] });
  await call("browser_click", { ref: ref('button "Greet"') });
  assert.match((await call("browser_get_text")).text, /Hi Kim b/);
  ok("fill, select, click by ref");
  await call("browser_click", { ref: ref('button "In frame"') });
  assert.match((await call("browser_snapshot")).snapshot, /Frame done/);
  ok("click inside a frame");
  assert.ok((await call("browser_console")).messages.some((m) => m.text === "greeted"));
  ok("console messages");
  assert.ok((await call("browser_scroll", { direction: "down", amount: 500 })).scrollY > 0);
  ok("scroll");
  const shot = await call("browser_screenshot");
  assert.ok(shot.content.some((c) => c.type === "image" && c.data.length > 1000));
  ok("screenshot returns an image");
  await call("browser_click", { selector: "text=Next page" });
  await call("browser_wait", { text: "Second page" });
  assert.equal((await call("browser_history", { direction: "back" })).title, "Test page");
  ok("selector click, wait, back");
  assert.equal((await call("browser_tabs", { action: "new", url: `${base}second` })).tabs.length, 2);
  assert.ok((await call("browser_tabs", { action: "select", index: 0 })).tabs[0].active);
  assert.equal((await call("browser_tabs", { action: "close", index: 1 })).tabs.length, 1);
  ok("tabs");
  const bad = await client.callTool({ name: "browser_click", arguments: {} });
  assert.ok(bad.isError && /missing_target/.test(bad.content[0].text));
  ok("clear error without a target");
  await call("browser_close");
  console.log(`e2e OK: ${checks} checks (${headless ? "headless" : "headed"})`);
} finally {
  await client.close();
  web.close();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}
