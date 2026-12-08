// Licensed under the Apache License, Version 2.0.
// Local link between MCP servers and the extension. Several AI tools can run at
// once: the first process to get the port is the hub, the others relay to it.
import crypto from "node:crypto";
import fs from "node:fs";
import { WebSocket, WebSocketServer } from "ws";

const manifest = JSON.parse(fs.readFileSync(new URL("../chrome-extension/manifest.json", import.meta.url), "utf8"));
// Chrome derives the extension id from the manifest key.
export const EXTENSION_ID = [...crypto.createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex").slice(0, 32)]
  .map((digit) => String.fromCharCode(97 + parseInt(digit, 16))).join("");
export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;

export function createBridge({ port, token, waitForExtension = 40000, callTimeout = 60000, wake }) {
  let server = null;
  let extension = null;
  let relay = null;
  let starting = null;
  let nextId = 1;
  const pending = new Map();

  function send(socket, method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`timeout: ${method}`)); }, callTimeout);
      pending.set(id, { socket, resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  function settle(message) {
    const call = pending.get(message.id);
    if (!call) return;
    pending.delete(message.id);
    clearTimeout(call.timer);
    if (message.error) call.reject(new Error(message.error));
    else call.resolve(message.result);
  }

  function drop(socket) {
    for (const [id, call] of pending) {
      if (call.socket !== socket) continue;
      pending.delete(id);
      clearTimeout(call.timer);
      call.reject(new Error("connection_lost"));
    }
  }

  const sameToken = (value) => typeof value === "string" && value.length === token.length &&
    crypto.timingSafeEqual(Buffer.from(value), Buffer.from(token));

  function accept(socket, request) {
    let role = null;
    socket.on("error", () => {});
    socket.on("close", () => { if (extension === socket) extension = null; drop(socket); });
    socket.on("message", async (data) => {
      let message;
      try { message = JSON.parse(data); } catch { return socket.close(); }
      if (!role) {
        const origin = request.headers.origin;
        const allowed = message.hello === "extension" ? origin === EXTENSION_ORIGIN : message.hello === "relay" && !origin;
        if (!allowed || !sameToken(message.token)) return socket.close();
        role = message.hello;
        if (role === "extension") extension = socket;
        return undefined;
      }
      if (role === "extension") return settle(message);
      try { socket.send(JSON.stringify({ id: message.id, result: await call(message.method, message.params) })); }
      catch (error) { socket.send(JSON.stringify({ id: message.id, error: error.message })); }
      return undefined;
    });
  }

  function listen() {
    return new Promise((resolve, reject) => {
      const candidate = new WebSocketServer({
        host: "127.0.0.1",
        port,
        maxPayload: 32 * 1024 * 1024,
        // Web pages always send their own Origin: turn them away at the door.
        verifyClient: ({ origin }) => !origin || origin === EXTENSION_ORIGIN,
      });
      candidate.once("listening", () => { server = candidate; candidate.on("connection", accept); resolve(); });
      candidate.once("error", reject);
    });
  }

  function join() {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}`);
      socket.once("open", () => {
        socket.send(JSON.stringify({ hello: "relay", token }));
        relay = socket;
        resolve();
      });
      socket.once("error", reject);
      socket.on("message", (data) => settle(JSON.parse(data)));
      socket.on("close", () => { if (relay === socket) relay = null; drop(socket); });
    });
  }

  function start() {
    if (server || relay) return Promise.resolve();
    starting ??= listen()
      .catch((error) => { if (error.code !== "EADDRINUSE") throw error; return join(); })
      .finally(() => { starting = null; });
    return starting;
  }

  async function call(method, params = {}) {
    await start();
    if (relay) return send(relay, method, params);
    if (!extension) await wake?.();
    const end = Date.now() + waitForExtension;
    while (!extension && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 200));
    if (!extension) {
      throw new Error('extension_not_connected: open Chrome and check that "Web Pilot" is installed and switched on');
    }
    return send(extension, method, params);
  }

  async function close() {
    relay?.close();
    relay = null;
    if (server) {
      for (const client of server.clients) client.terminate();
      await new Promise((resolve) => server.close(resolve));
      server = null;
      extension = null;
    }
  }

  return { start, call, close, isHub: () => Boolean(server) };
}

export function loadBridgeConfig() {
  const file = process.env.BRIDGE_CONFIG ?? new URL("../chrome-extension/config.json", import.meta.url);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
