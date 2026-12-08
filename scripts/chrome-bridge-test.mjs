// Licensed under the Apache License, Version 2.0.
// Loads a copy of the extension into a throwaway Chrome profile and drives it
// through the MCP server. Your own Chrome profile is not touched.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright";
import { WebSocket } from "ws";
import { EXTENSION_ID, EXTENSION_ORIGIN } from "../src/bridge.mjs";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-test-"));
const extensionDir = path.join(temp, "extension");
fs.cpSync(fileURLToPath(new URL("../chrome-extension", import.meta.url)), extensionDir, { recursive: true });
const port = await new Promise((resolve) => {
  const probe = net.createServer().listen(0, "127.0.0.1", () => { const free = probe.address().port; probe.close(() => resolve(free)); });
});
const token = crypto.randomBytes(24).toString("hex");
const configFile = path.join(extensionDir, "config.json");
fs.writeFileSync(configFile, JSON.stringify({ port, token }));

const page = `<!doctype html><meta charset="utf-8"><title>Bridge test</title>
<h1>Hello bridge</h1>
<label>Name <input id="name"></label>
<label>Secret <input type="password" id="secret"></label>
<select aria-label="Fruit" id="fruit"><option value="a">Apple</option><option value="b">Banana</option></select>
<button id="go">Greet</button><p id="out"></p>
<a href="/second">Next page</a>
<iframe srcdoc="<button onclick='this.textContent=&quot;Frame done&quot;'>In frame</button>"></iframe>
<div style="height:3000px"></div>
<script>
  go.onclick = (e) => { out.textContent = "Hi " + document.getElementById("name").value + " " + fruit.value + " trusted=" + e.isTrusted; };
</script>`;
const web = http.createServer((request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(request.url === "/second" ? "<title>Second</title><h1>Second page</h1>" : page);
});
await new Promise((resolve) => web.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${web.address().port}/`;

async function connectClient() {
  const client = new Client({ name: "bridge-test", version: "1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../src/chrome-server.mjs", import.meta.url))],
    env: { ...process.env, BRIDGE_CONFIG: configFile, WEB_PILOT_NO_LAUNCH: "1" },
  }));
  return client;
}

let checks = 0;
const ok = (label) => { checks += 1; console.log(`ok - ${label}`); };
let context;
let first;
let second;
try {
  first = await connectClient();
  context = await chromium.launchPersistentContext(path.join(temp, "profile"), {
    channel: "chrome",
    headless: true, // never put a second Chrome window on the user's screen
    viewport: null,
    args: ["--enable-unsafe-extension-debugging"],
    ignoreDefaultArgs: ["--disable-extensions"],
  });
  const session = await context.browser().newBrowserCDPSession();
  const { id } = await session.send("Extensions.loadUnpacked", { path: extensionDir });
  assert.equal(id, EXTENSION_ID);
  ok("extension loads with the expected id");

  const raw = async (client, name, args = {}) => client.callTool({ name, arguments: args });
  const call = async (name, args = {}, client = first) => {
    const reply = await raw(client, name, args);
    assert.ok(!reply.isError, `${name}: ${reply.content[0].text}`);
    return { ...JSON.parse(reply.content[0].text), content: reply.content };
  };
  const refused = async (name, args, pattern) => {
    const reply = await raw(first, name, args);
    assert.ok(reply.isError && pattern.test(reply.content[0].text), `${name} should fail: ${reply.content[0].text}`);
  };

  await call("chrome_status");
  ok("extension connects by itself");
  assert.equal((await call("chrome_navigate", { url: base })).title, "Bridge test");
  const { snapshot } = await call("chrome_snapshot");
  const find = (pattern) => {
    const match = new RegExp(`\\[(\\w+)\\] ${pattern}`).exec(snapshot);
    assert.ok(match, `no ref for ${pattern}\n${snapshot}`);
    return match[1];
  };
  ok("navigate and snapshot with refs");

  await call("chrome_fill", { ref: find('textbox "Name'), text: "Kim 김" });
  await call("chrome_select", { ref: find('combobox "Fruit"'), values: ["Banana"] });
  await call("chrome_click", { ref: find('button "Greet"') });
  assert.match((await call("chrome_get_text")).text, /Hi Kim 김 b trusted=true/);
  ok("fill, select, real click");
  await refused("chrome_fill", { ref: find('textbox "Secret'), text: "x" }, /password_field/);
  ok("password field is refused");
  await call("chrome_click", { ref: find('button "In frame"') });
  assert.match((await call("chrome_snapshot")).snapshot, /Frame done/);
  ok("click inside a frame");
  const shot = await call("chrome_screenshot");
  const png = Buffer.from(shot.content.find((c) => c.type === "image").data, "base64");
  assert.ok(Math.abs(png.readUInt32BE(16) - shot.width) <= 2, `png width ${png.readUInt32BE(16)} vs ${shot.width}`);
  ok("screenshot pixels match click coordinates");
  assert.ok((await call("chrome_scroll", { direction: "down", amount: 500 })).scrollY > 0);
  ok("scroll");
  await call("chrome_click", { ref: find('link "Next page"') });
  await call("chrome_wait", { text: "Second page" });
  assert.equal((await call("chrome_history", { direction: "back" })).title, "Bridge test");
  ok("link, wait, back");

  const outside = await context.newPage();
  await outside.goto(`${base}second`);
  const listed = (await call("chrome_tabs")).tabs;
  assert.equal(listed.length, 1, "a tab outside the AI group must stay hidden");
  ok("only AI group tabs are visible to the AI");

  second = await connectClient();
  assert.equal((await call("chrome_tabs", {}, second)).tabs.length, 1);
  ok("a second AI tool shares the connection");

  const rejected = await new Promise((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: "https://example.com" });
    socket.on("open", () => resolve(false));
    socket.on("error", () => resolve(true));
  });
  assert.ok(rejected, "web origin must be rejected");
  const badToken = await new Promise((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: EXTENSION_ORIGIN });
    socket.on("open", () => socket.send(JSON.stringify({ hello: "extension", token: "0".repeat(48) })));
    socket.on("close", () => resolve(true));
    setTimeout(() => resolve(false), 3000);
  });
  assert.ok(badToken, "wrong token must be closed");
  ok("web pages and wrong tokens are rejected");

  await first.close(); // the hub goes away; the other tool must take over
  first = null;
  assert.equal((await call("chrome_tabs", {}, second)).tabs.length, 1);
  ok("takeover after the first tool closes");
  console.log(`bridge test OK: ${checks} checks`);
} finally {
  await first?.close().catch(() => {});
  await second?.close().catch(() => {});
  await context?.close().catch(() => {});
  web.close();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
