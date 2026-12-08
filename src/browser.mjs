// Licensed under the Apache License, Version 2.0.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, "..");
export const CODE_VERSION = "0.3.0-refs-tabs";

// Refs come from the snapshot ("e12", or "f1e2" inside frames).
export function toLocatorString({ ref, selector }) {
  if (ref) {
    if (!/^(f\d+)?e\d+$/.test(ref)) throw new Error(`bad_ref: "${ref}" is not a ref from browser_snapshot`);
    return `aria-ref=${ref}`;
  }
  if (selector) return selector;
  throw new Error("missing_target: pass ref (from browser_snapshot) or selector");
}

function parseViewport(value, fallback = { width: 1280, height: 720 }) {
  const raw = String(value ?? `${fallback.width}x${fallback.height}`);
  const match = raw.match(/(\d+)\s*x\s*(\d+)/i);
  if (!match) return fallback;
  return { width: Number(match[1]), height: Number(match[2]) };
}

function defaultProfileDir() {
  if (process.env.BROWSER_CONTROL_PROFILE_DIR) return process.env.BROWSER_CONTROL_PROFILE_DIR;
  return path.join(repoRoot, "profile");
}

function defaultOutputDir() {
  if (process.env.BROWSER_CONTROL_OUTPUT_DIR) return process.env.BROWSER_CONTROL_OUTPUT_DIR;
  return path.join(repoRoot, "output");
}

function defaultBrowser() {
  const raw = String(process.env.BROWSER_CONTROL_BROWSER ?? "chrome").toLowerCase();
  if (["chrome", "firefox", "chromium", "msedge"].includes(raw)) return raw;
  return "chrome";
}

function headlessRequested(override) {
  if (typeof override === "boolean") return override;
  return process.env.BROWSER_CONTROL_HEADLESS === "1";
}

function chromeExeCandidates() {
  return [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    process.env.CHROME_PATH,
  ].filter(Boolean);
}

function firefoxExeCandidates() {
  return [
    "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
    "C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe",
    process.env.FIREFOX_PATH,
  ].filter(Boolean);
}

function edgeExeCandidates() {
  return [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
}

function firstExisting(candidates) {
  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) return candidate;
    } catch { /* ignore */ }
  }
  return null;
}

export function probeEnvironment() {
  return {
    node: process.version,
    browserDefault: defaultBrowser(),
    profileDir: defaultProfileDir(),
    outputDir: defaultOutputDir(),
    chromeExe: firstExisting(chromeExeCandidates()),
    firefoxExe: firstExisting(firefoxExeCandidates()),
    edgeExe: firstExisting(edgeExeCandidates()),
  };
}

export class BrowserController {
  constructor() {
    this.context = null;
    this.page = null;
    this.cursor = { x: 640, y: 360 };
    this.consoleLog = [];
    this.meta = { browser: null, headless: false, viewport: parseViewport(process.env.BROWSER_CONTROL_VIEWPORT) };
  }

  isOpen() {
    return Boolean(this.page && !this.page.isClosed());
  }

  // Any frame navigation (click-through, OAuth popup redirect, SPA route)
  // re-injects the sky-blue frame + cursor. Best-effort: never breaks navigation.
  // Also wires popups/new tabs opened by the page (OAuth often opens one).
  wireOverlayReloader() {
    if (this.context && this._contextWired !== this.context) {
      this._contextWired = this.context;
      this.context.pages().forEach((p) => this.watchConsole(p));
      this.context.on("page", (p) => {
        this.watchConsole(p);
        p.on("framenavigated", () => {
          if (this.page === p) void this.ensureOverlay().catch(() => {});
        });
        // New popup/tab: overlay it too, but keep driving the original page.
        // The tab can close before the delay ends; an unhandled rejection would kill the server.
        void p.waitForTimeout(600)
          .then(() => p.evaluate(BrowserController.overlayScript(this.cursor)))
          .catch(() => {});
      });
    }
    if (!this.page || this._overlayWired === this.page) return;
    this._overlayWired = this.page;
    this.page.on("framenavigated", () => {
      void this.ensureOverlay().catch(() => {});
    });
  }

  // After an action that may navigate, wait briefly then re-inject.
  // Google OAuth pages (accounts.google.com) block evaluate via CSP — overlay
  // cannot land there. Poll a few times: when the user returns to our pages,
  // the frame + cursor come back automatically.
  async settleOverlay(tries = 4, ms = 800) {
    for (let i = 0; i < tries; i++) {
      try {
        await this.page.waitForTimeout(ms);
      } catch { /* ignore */ }
      await this.ensureOverlay();
      try {
        const ok = await this.page.evaluate(() => Boolean(window.__bcOverlay));
        if (ok) return;
      } catch { /* CSP-blocked page (Google OAuth): retry until back on our pages */ }
    }
  }

  watchConsole(page) {
    const push = (type, text) => {
      this.consoleLog.push({ type, text: String(text).slice(0, 500) });
      if (this.consoleLog.length > 200) this.consoleLog.shift();
    };
    page.on("console", (message) => push(message.type(), message.text()));
    page.on("pageerror", (error) => push("pageerror", error.message));
  }

  async open(options = {}) {
    if (this.isOpen()) {
      return { reused: true, ...this.describe() };
    }
    const browser = String(options.browser ?? defaultBrowser()).toLowerCase();
    const headless = headlessRequested(options.headless);
    const viewport = options.viewport ? parseViewport(options.viewport) : parseViewport(process.env.BROWSER_CONTROL_VIEWPORT);
    const userDataDir = options.userDataDir ?? defaultProfileDir();
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.mkdirSync(defaultOutputDir(), { recursive: true });

    if (browser === "firefox") {
      const exe = firstExisting(firefoxExeCandidates());
      this.context = await firefox.launchPersistentContext(userDataDir, {
        headless,
        viewport,
        ...(exe ? { executablePath: exe } : {}),
        timeout: 30000,
      });
    } else if (browser === "chromium") {
      this.context = await chromium.launchPersistentContext(userDataDir, {
        headless,
        viewport,
        timeout: 30000,
        chromiumSandbox: true,
      });
    } else if (browser === "msedge") {
      const exe = firstExisting(edgeExeCandidates());
      this.context = await chromium.launchPersistentContext(userDataDir, {
        headless,
        viewport,
        ...(exe ? { executablePath: exe } : { channel: "msedge" }),
        timeout: 30000,
        chromiumSandbox: true,
      });
    } else {
      // chrome (default): prefer installed Chrome so the user sees their own window/profile path.
      const exe = firstExisting(chromeExeCandidates());
      try {
        this.context = await chromium.launchPersistentContext(userDataDir, {
          headless,
          viewport,
          ...(exe ? { executablePath: exe } : { channel: "chrome" }),
          timeout: 30000,
          chromiumSandbox: true,
        });
      } catch (error) {
        // Fallback to Playwright channel when executablePath fails (e.g. version skew).
        if (!exe) throw error;
        this.context = await chromium.launchPersistentContext(userDataDir, {
          headless,
          viewport,
          channel: "chrome",
          timeout: 30000,
          chromiumSandbox: true,
        });
      }
    }

    const pages = this.context.pages();
    this.page = pages.length ? pages[0] : await this.context.newPage();
    this.meta = { browser, headless, viewport, userDataDir };
    this.wireOverlayReloader();
    await this.ensureOverlay();
    if (options.url) {
      await this.page.goto(options.url, { waitUntil: "domcontentloaded", timeout: 30000 });
      await this.ensureOverlay();
    }
    return { reused: false, ...this.describe() };
  }

  // Sky-blue glow frame + always-visible AI cursor, injected into the page so
  // onlookers can tell the AI is driving. Overlay uses pointer-events:none,
  // position:fixed, z-index max — never blocks real clicks.
  // Frame is sized in JS on inject + resize/orientationchange (inset:0 falls
  // behind on transformed/cross-origin-resized roots), and stale AI CONTROL
  // badges from older versions are removed.
  static overlayScript(cursor) {
    return `(() => {
      if (window.__bcOverlay && window.__bcMoveCursor) { window.__bcMoveCursor(${cursor.x}, ${cursor.y}, false); return; }
      try {
        document.querySelectorAll("div").forEach((d) => {
          if (d.textContent === "AI CONTROL" && d.style.position === "fixed") d.remove();
        });
      } catch (e) {}
      function bcFitFrame(el) {
        try {
          el.style.left = "0px"; el.style.top = "0px";
          el.style.width = window.innerWidth + "px";
          el.style.height = window.innerHeight + "px";
        } catch (e) {}
      }
      const frame = document.createElement("div");
      frame.id = "browser-control-frame";
      Object.assign(frame.style, {
        position: "fixed", pointerEvents: "none", zIndex: "2147483646",
        left: "0px", top: "0px", border: "4px solid #38bdf8", boxSizing: "border-box",
        boxShadow: "0 0 18px 4px rgba(56,189,248,0.85), inset 0 0 18px 2px rgba(56,189,248,0.45)",
      });
      bcFitFrame(frame);
      const dot = document.createElement("div");
      dot.id = "browser-control-cursor";
      Object.assign(dot.style, {
        position: "fixed", zIndex: "2147483647", pointerEvents: "none",
        width: "22px", height: "22px", marginLeft: "-2px", marginTop: "-2px",
        transition: "left 0.12s linear, top 0.12s linear",
        filter: "drop-shadow(0 0 6px rgba(56,189,248,0.9))",
      });
      const svgNS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("width", "22");
      svg.setAttribute("height", "22");
      svg.setAttribute("viewBox", "0 0 22 22");
      const p = document.createElementNS(svgNS, "path");
      p.setAttribute("d", "M5 2 L5 17 L9.2 13.4 L11.5 19 L14 17.8 L11.7 12.6 L16.5 12.2 Z");
      p.setAttribute("fill", "#38bdf8");
      p.setAttribute("stroke", "#04121f");
      p.setAttribute("stroke-width", "1.5");
      svg.appendChild(p);
      dot.appendChild(svg);
      const label = document.createElement("div");
      Object.assign(label.style, {
        position: "fixed", zIndex: "2147483647", pointerEvents: "none",
        background: "rgba(4,18,31,0.85)", color: "#7dd3fc",
        font: "600 10px/1.2 system-ui,sans-serif", padding: "2px 6px", borderRadius: "4px",
        border: "1px solid rgba(56,189,248,0.6)", whiteSpace: "nowrap",
      });
      label.textContent = "AI";
      document.documentElement.appendChild(frame);
      document.documentElement.appendChild(dot);
      document.documentElement.appendChild(label);
      window.__bcOverlay = true;
      try {
        window.__bcFitFrame = () => bcFitFrame(frame);
        window.addEventListener("resize", window.__bcFitFrame);
        if (window.visualViewport) window.visualViewport.addEventListener("resize", window.__bcFitFrame);
        window.addEventListener("orientationchange", window.__bcFitFrame);
      } catch (e) {}
      window.__bcMoveCursor = (x, y, pulse) => {
        dot.style.left = x + "px"; dot.style.top = y + "px";
        label.style.left = (x + 20) + "px"; label.style.top = (y + 18) + "px";
        if (pulse) {
          dot.animate(
            [{ transform: "scale(1.6)" }, { transform: "scale(1)" }],
            { duration: 220, easing: "ease-out" },
          );
        }
      };
      window.__bcMoveCursor(${cursor.x}, ${cursor.y}, false);
    })();`;
  }

  async ensureOverlay() {
    try {
      await this.page.evaluate(BrowserController.overlayScript(this.cursor));
    } catch { /* pages without DOM (about:blank pre-nav): overlay lands on first page with DOM */ }
  }

  async moveCursor(x, y, pulse = false) {
    this.cursor = { x, y };
    try {
      await this.page.evaluate(
        `window.__bcMoveCursor ? window.__bcMoveCursor(${x}, ${y}, ${pulse}) : null`,
      );
    } catch { /* ignore */ }
  }

  describe() {
    return {
      open: this.isOpen(),
      browser: this.meta.browser,
      headless: this.meta.headless,
      viewport: this.meta.viewport,
      url: this.page && !this.page.isClosed() ? this.page.url() : null,
    };
  }

  requirePage() {
    // The active tab may have been closed by the page or the user: use another one.
    if (this.context && (!this.page || this.page.isClosed())) {
      const rest = this.context.pages().filter((p) => !p.isClosed());
      if (rest.length) {
        this.page = rest[rest.length - 1];
        this.wireOverlayReloader();
      }
    }
    if (!this.isOpen()) throw new Error("browser_not_open: call browser_open first (headed window).");
    return this.page;
  }

  async navigate(url) {
    const page = this.requirePage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await this.ensureOverlay();
    return { url: page.url(), title: await page.title().catch(() => "") };
  }

  async snapshot(limit = 20000) {
    const page = this.requirePage();
    // "ai" mode tags every element with [ref=eN] for browser_click / browser_fill.
    let tree;
    try {
      tree = await page.ariaSnapshot({ mode: "ai", timeout: 5000 });
    } catch (error) {
      tree = `(snapshot unavailable: ${error.message.split("\n")[0]})`;
    }
    const truncated = tree.length > limit;
    return {
      url: page.url(),
      title: await page.title().catch(() => ""),
      truncated,
      bytes: tree.length,
      snapshot: truncated ? tree.slice(0, limit) : tree,
    };
  }

  async text(limit = 20000) {
    const page = this.requirePage();
    const body = await page.locator("body").innerText({ timeout: 5000 });
    return { url: page.url(), truncated: body.length > limit, text: body.slice(0, limit) };
  }

  async locate(target, timeout) {
    const page = this.requirePage();
    const locator = page.locator(toLocatorString(target)).first();
    await locator.scrollIntoViewIfNeeded({ timeout }).catch(() => {});
    const box = await locator.boundingBox({ timeout }).catch(() => null);
    if (box) await this.moveCursor(box.x + box.width / 2, box.y + box.height / 2, false);
    return { page, locator };
  }

  async click(target, { timeout = 5000 } = {}) {
    const { page, locator } = await this.locate(target, timeout);
    await locator.click({ timeout });
    await this.settleOverlay();
    return { url: page.url() };
  }

  async fill(target, text, { submit = false, timeout = 5000 } = {}) {
    const { page, locator } = await this.locate(target, timeout);
    await locator.fill(text, { timeout });
    if (submit) await locator.press("Enter", { timeout });
    await this.settleOverlay();
    return { url: page.url() };
  }

  async select(target, values, { timeout = 5000 } = {}) {
    const { page, locator } = await this.locate(target, timeout);
    const selected = await locator.selectOption(values, { timeout });
    await this.settleOverlay();
    return { url: page.url(), selected };
  }

  async scroll(direction = "down", amount = 600) {
    const page = this.requirePage();
    const delta = { up: [0, -amount], down: [0, amount], left: [-amount, 0], right: [amount, 0] }[direction];
    await page.mouse.move(this.cursor.x, this.cursor.y);
    await page.mouse.wheel(...delta);
    await page.waitForTimeout(300);
    return { url: page.url(), ...(await page.evaluate(() => ({ scrollX: window.scrollX, scrollY: window.scrollY }))) };
  }

  async history(direction) {
    const page = this.requirePage();
    const options = { waitUntil: "domcontentloaded", timeout: 30000 };
    if (direction === "back") await page.goBack(options);
    else if (direction === "forward") await page.goForward(options);
    else await page.reload(options);
    await this.ensureOverlay();
    return { url: page.url(), title: await page.title().catch(() => "") };
  }

  async waitFor({ text, ms, timeout = 10000 } = {}) {
    const page = this.requirePage();
    if (text) await page.getByText(text).first().waitFor({ state: "visible", timeout });
    else await page.waitForTimeout(ms ?? 1000);
    return { url: page.url() };
  }

  async tabs({ action = "list", index, url } = {}) {
    this.requirePage();
    if (action === "new") {
      this.page = await this.context.newPage();
      this.wireOverlayReloader();
      if (url) await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      await this.ensureOverlay();
    } else if (action === "select" || action === "close") {
      const target = this.context.pages()[index];
      if (!target) throw new Error(`no_such_tab: index ${index}`);
      if (action === "select") {
        this.page = target;
        this.wireOverlayReloader();
        await target.bringToFront();
        await this.ensureOverlay();
      } else {
        await target.close();
        if (!this.context.pages().length) return { tabs: [] };
        this.requirePage();
      }
    }
    const tabs = await Promise.all(this.context.pages().map(async (p, i) => ({
      index: i, active: p === this.page, url: p.url(), title: await p.title().catch(() => ""),
    })));
    return { tabs };
  }

  consoleMessages(limit = 50) {
    this.requirePage();
    return { messages: this.consoleLog.slice(-limit) };
  }

  async press(key) {
    const page = this.requirePage();
    await page.keyboard.press(key);
    await this.settleOverlay();
    return { url: page.url() };
  }

  async mouseClick(x, y, { button = "left", clickCount = 1 } = {}) {
    const page = this.requirePage();
    await this.moveCursor(x, y, true);
    await page.mouse.click(x, y, { button, clickCount });
    await this.settleOverlay();
    return { url: page.url(), x, y };
  }

  async mouseMove(x, y) {
    const page = this.requirePage();
    await page.mouse.move(x, y);
    await this.moveCursor(x, y, false);
    return { url: page.url(), x, y };
  }

  async mouseDown(button = "left") {
    const page = this.requirePage();
    await page.mouse.down({ button });
    return { url: page.url() };
  }

  async mouseUp(button = "left") {
    const page = this.requirePage();
    await page.mouse.up({ button });
    return { url: page.url() };
  }

  async drag(startX, startY, endX, endY) {
    const page = this.requirePage();
    await this.moveCursor(startX, startY, false);
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 12 });
    await this.moveCursor(endX, endY, true);
    await page.mouse.up();
    await this.settleOverlay();
    return { url: page.url(), startX, startY, endX, endY };
  }

  async screenshot({ filename, fullPage = false } = {}) {
    const page = this.requirePage();
    const dir = defaultOutputDir();
    fs.mkdirSync(dir, { recursive: true });
    const name = filename ?? `page-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
    const outPath = path.isAbsolute(name) ? name : path.join(dir, name);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    // scale "css": image pixels equal the coordinates the mouse tools expect.
    await page.screenshot({ path: outPath, fullPage, scale: "css" });
    const stat = fs.statSync(outPath);
    return { path: outPath, bytes: stat.size, url: page.url() };
  }

  async close() {
    const was = this.isOpen();
    try {
      await this.context?.close().catch(() => {});
    } catch { /* ignore */ }
    this.context = null;
    this.page = null;
    this._overlayWired = null;
    this._contextWired = null;
    return { closed: was };
  }
}
