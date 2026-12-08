// Licensed under the Apache License, Version 2.0.
// Connects to the local bridge (127.0.0.1) and performs actions, only in tabs
// that are inside a tab group titled "AI".
const GROUP = "AI";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const attached = new Set();
let socket = null;

const isEnabled = async () => (await chrome.storage.local.get({ enabled: true })).enabled;

function badge(connected, enabled = true) {
  chrome.action.setBadgeText({ text: enabled ? (connected ? "ON" : "") : "OFF" });
  chrome.action.setBadgeBackgroundColor({ color: enabled ? "#0284c7" : "#6b7280" });
}

async function connect() {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  if (!(await isEnabled())) return badge(false, false);
  let config;
  try { config = await (await fetch(chrome.runtime.getURL("config.json"))).json(); }
  catch { return; } // not set up yet: run `npm run install:clients`
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  const ws = new WebSocket(`ws://127.0.0.1:${config.port}`);
  socket = ws;
  let ping = null;
  ws.onopen = () => {
    ws.send(JSON.stringify({ hello: "extension", token: config.token }));
    ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('{"ping":true}'), 20000);
    badge(true);
  };
  ws.onclose = () => {
    clearInterval(ping);
    if (socket !== ws) return;
    socket = null;
    badge(false);
    void detachAll();
  };
  ws.onmessage = async (event) => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    let reply;
    try {
      if (!(await isEnabled())) throw new Error("bridge_off: the user switched the extension off");
      reply = { id: message.id, result: await commands[message.method](message.params ?? {}) };
    } catch (error) {
      reply = { id: message.id, error: String(error?.message ?? error) };
    }
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(reply));
  };
}

// --- tabs -------------------------------------------------------------------
async function aiTabs() {
  const groups = await chrome.tabGroups.query({ title: GROUP });
  const lists = await Promise.all(groups.map((group) => chrome.tabs.query({ groupId: group.id })));
  return lists.flat();
}

const setCurrent = (id) => chrome.storage.session.set({ current: id });

async function currentTab() {
  const tabs = await aiTabs();
  const { current } = await chrome.storage.session.get({ current: null });
  const tab = tabs.find((t) => t.id === current) ?? tabs.at(-1);
  if (!tab) throw new Error('no_ai_tab: use chrome_navigate or chrome_tabs "new" (or drag a tab into the "AI" tab group)');
  return tab;
}

// Chrome drops clicks and keys for a covered or minimized window. Focus
// emulation makes it treat the tab as visible without moving any window.
async function frontTab() {
  const tab = await currentTab();
  if (!tab.active) await chrome.tabs.update(tab.id, { active: true });
  await cdp(tab.id, "Emulation.setFocusEmulationEnabled", { enabled: true })
    .catch(() => {}); // pages the debugger may not attach to
  return tab;
}

function webUrl(url) {
  if (!/^https?:\/\//i.test(url ?? "")) throw new Error("only http(s) URLs can be opened");
  return url;
}

async function createTab(url) {
  const target = url ? webUrl(url) : "about:blank";
  const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  const tab = windows.some((w) => !w.incognito)
    ? await chrome.tabs.create({ url: target, active: true })
    : (await chrome.windows.create({ url: target })).tabs[0];
  await chrome.windows.update(tab.windowId, { focused: true });
  const [group] = await chrome.tabGroups.query({ title: GROUP, windowId: tab.windowId });
  const groupId = await chrome.tabs.group({ tabIds: tab.id, ...(group ? { groupId: group.id } : {}) });
  await chrome.tabGroups.update(groupId, { title: GROUP, color: "cyan" });
  await setCurrent(tab.id);
  return tab;
}

async function settle(tabId, timeout = 15000) {
  const end = Date.now() + timeout;
  await sleep(300);
  let tab = await chrome.tabs.get(tabId);
  while (tab.status !== "complete" && Date.now() < end) {
    await sleep(150);
    tab = await chrome.tabs.get(tabId);
  }
  return { tabId, url: tab.url, title: tab.title };
}

// --- debugger (real input events and screenshots) ---------------------------
async function cdp(tabId, method, params = {}) {
  if (!attached.has(tabId)) {
    try { await chrome.debugger.attach({ tabId }, "1.3"); }
    catch (error) { if (!/already attached/i.test(error.message)) throw error; }
    attached.add(tabId);
    await sleep(200); // the "debugging this browser" bar changes the page height
  }
  return chrome.debugger.sendCommand({ tabId }, method, params);
}

async function detachAll() {
  for (const tabId of [...attached]) await chrome.debugger.detach({ tabId }).catch(() => {});
  attached.clear();
}

chrome.debugger.onDetach.addListener((source, reason) => {
  attached.delete(source.tabId);
  // "Cancel" on Chrome's debugging bar means stop: switch the bridge off.
  if (reason === "canceled_by_user") void chrome.storage.local.set({ enabled: false });
});

async function mouse(tabId, x, y) {
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}

const KEYS = {
  Enter: [13, "\r"], Tab: [9], Escape: [27], Backspace: [8], Delete: [46], Space: [32, " "],
  ArrowUp: [38], ArrowDown: [40], ArrowLeft: [37], ArrowRight: [39],
  Home: [36], End: [35], PageUp: [33], PageDown: [34],
};

async function key(tabId, name) {
  const known = KEYS[name];
  if (!known && [...name].length !== 1) throw new Error(`unknown key: ${name}`);
  const [code, text] = known ?? [name.toUpperCase().charCodeAt(0), name];
  const base = { key: name === "Space" ? " " : name, windowsVirtualKeyCode: code };
  await cdp(tabId, "Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...base, ...(text ? { text } : {}) });
  await cdp(tabId, "Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

// --- page access ------------------------------------------------------------
async function inPage(tabId, frameId, method, ...args) {
  const target = { tabId, frameIds: [frameId] };
  await chrome.scripting.executeScript({ target, files: ["page.js"] });
  const [{ result }] = await chrome.scripting.executeScript({
    target,
    func: (name, values) => {
      try { return { value: globalThis.__bridge[name](...values) }; }
      catch (error) { return { error: error.message }; }
    },
    args: [method, args],
  });
  if (result.error) throw new Error(result.error);
  return result.value;
}

function parseRef(ref) {
  const match = /^(?:f(\d+))?(e\d+)$/.exec(ref ?? "");
  if (!match) throw new Error("bad_ref: take a chrome_snapshot and use one of its refs");
  return { frameId: Number(match[1] ?? 0), id: match[2] };
}

// --- commands ---------------------------------------------------------------
const commands = {
  // Used after an update of this folder; not offered to the AI as a tool.
  async reload() {
    setTimeout(() => chrome.runtime.reload(), 200);
    return { reloading: true };
  },

  async status() {
    return { connected: true, version: chrome.runtime.getManifest().version, tabs: (await commands.tabs({})).tabs };
  },

  async tabs({ action = "list", tabId, url }) {
    if (action === "new") await settle((await createTab(url)).id);
    if (action === "select" || action === "close") {
      const target = (await aiTabs()).find((t) => t.id === tabId);
      if (!target) throw new Error(`no_such_ai_tab: ${tabId}`);
      if (action === "close") await chrome.tabs.remove(tabId);
      else {
        await setCurrent(tabId);
        await chrome.tabs.update(tabId, { active: true });
      }
    }
    const { current } = await chrome.storage.session.get({ current: null });
    return { tabs: (await aiTabs()).map((t) => ({ tabId: t.id, current: t.id === current, url: t.url, title: t.title })) };
  },

  async navigate({ url }) {
    webUrl(url);
    const tab = (await aiTabs()).length ? await frontTab() : null;
    if (!tab) return settle((await createTab(url)).id);
    await chrome.tabs.update(tab.id, { url });
    return settle(tab.id);
  },

  async history({ direction }) {
    const tab = await frontTab();
    if (direction === "back") await chrome.tabs.goBack(tab.id);
    else if (direction === "forward") await chrome.tabs.goForward(tab.id);
    else await chrome.tabs.reload(tab.id);
    return settle(tab.id);
  },

  async snapshot({ limit = 20000 }) {
    const tab = await currentTab();
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["page.js"] });
    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => globalThis.__bridge.snapshot(),
    });
    const text = frames
      .sort((a, b) => a.frameId - b.frameId)
      .filter((frame) => frame.result)
      .map((frame) => frame.frameId
        ? `--- frame ${frame.frameId}\n${frame.result.replace(/^\[e/gm, `[f${frame.frameId}e`)}`
        : frame.result)
      .join("\n");
    return { url: tab.url, title: tab.title, truncated: text.length > limit, snapshot: text.slice(0, limit) };
  },

  async text({ limit = 20000 }) {
    const tab = await currentTab();
    const text = await inPage(tab.id, 0, "text");
    return { url: tab.url, truncated: text.length > limit, text: text.slice(0, limit) };
  },

  async click({ ref, x, y }) {
    const tab = await frontTab();
    if (ref === undefined) {
      if (x === undefined || y === undefined) throw new Error("pass ref, or x and y");
      await cdp(tab.id, "Page.enable");
      await inPage(tab.id, 0, "mark", x, y);
      await mouse(tab.id, x, y);
    } else {
      const { frameId, id } = parseRef(ref);
      if (frameId) await inPage(tab.id, frameId, "click", id);
      else {
        await cdp(tab.id, "Page.enable"); // attach before measuring
        const at = await inPage(tab.id, 0, "locate", id);
        await mouse(tab.id, at.x, at.y);
      }
    }
    return settle(tab.id);
  },

  async fill({ ref, text, submit = false }) {
    const tab = await frontTab();
    const { frameId, id } = parseRef(ref);
    if (frameId) await inPage(tab.id, frameId, "fill", id, text);
    else {
      await cdp(tab.id, "Page.enable");
      const at = await inPage(tab.id, 0, "locate", id);
      if (at.password) throw new Error("password_field: ask the user to type the password themselves");
      await mouse(tab.id, at.x, at.y);
      await inPage(tab.id, 0, "selectAll", id);
      if (text) await cdp(tab.id, "Input.insertText", { text });
      else await key(tab.id, "Delete");
    }
    if (submit) await key(tab.id, "Enter");
    return settle(tab.id);
  },

  async select({ ref, values }) {
    const tab = await frontTab();
    const { frameId, id } = parseRef(ref);
    const selected = await inPage(tab.id, frameId, "select", id, values);
    return { selected, ...(await settle(tab.id)) };
  },

  async press({ key: name }) {
    const tab = await frontTab();
    if ([...name].length === 1 && (await inPage(tab.id, 0, "passwordFocused"))) {
      throw new Error("password_field: ask the user to type the password themselves");
    }
    await key(tab.id, name);
    return settle(tab.id);
  },

  async scroll({ direction = "down", amount = 600 }) {
    const tab = await frontTab();
    const [deltaX, deltaY] = { up: [0, -amount], down: [0, amount], left: [-amount, 0], right: [amount, 0] }[direction];
    const size = await inPage(tab.id, 0, "size");
    await cdp(tab.id, "Input.dispatchMouseEvent", { type: "mouseWheel", x: size.width / 2, y: size.height / 2, deltaX, deltaY });
    await sleep(400);
    return inPage(tab.id, 0, "size");
  },

  async wait({ text, ms = 1000, timeout = 10000 }) {
    const tab = await currentTab();
    if (!text) await sleep(ms);
    else {
      const end = Date.now() + timeout;
      while (!(await inPage(tab.id, 0, "text").catch(() => "")).includes(text)) {
        if (Date.now() > end) throw new Error(`text did not appear: ${text}`);
        await sleep(300);
      }
    }
    return settle(tab.id);
  },

  async screenshot() {
    const tab = await frontTab();
    await cdp(tab.id, "Page.enable");
    const size = await inPage(tab.id, 0, "size");
    const { cssVisualViewport: view } = await cdp(tab.id, "Page.getLayoutMetrics");
    // Scale so that image pixels equal the x/y accepted by click.
    const { data } = await cdp(tab.id, "Page.captureScreenshot", {
      format: "png",
      clip: { x: view.pageX, y: view.pageY, width: view.clientWidth, height: view.clientHeight, scale: 1 / size.ratio },
    });
    return { url: tab.url, width: Math.round(view.clientWidth), height: Math.round(view.clientHeight), data };
  },
};

// --- lifecycle --------------------------------------------------------------
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local" || !changes.enabled) return;
  if (changes.enabled.newValue) {
    badge(false);
    await connect();
  } else {
    badge(false, false);
    socket?.close();
    socket = null;
    await detachAll();
  }
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message === "state") respond({ connected: socket?.readyState === WebSocket.OPEN });
});
// The alarm revives the worker; the interval retries quickly while it is awake.
chrome.alarms.create("reconnect", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => void connect());
chrome.runtime.onStartup.addListener(() => void connect());
chrome.runtime.onInstalled.addListener(() => void connect());
setInterval(() => void connect(), 3000);
void connect();
