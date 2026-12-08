// Licensed under the Apache License, Version 2.0.
// Runs in the extension's isolated world: reads the page and finds elements.
globalThis.__bridge ??= (() => {
  const refs = new Map();
  const ids = new WeakMap();
  let next = 1;
  let fade = null;
  const INTERACTIVE = [
    "a[href]", "button", "input", "textarea", "select", "summary", "[contenteditable='']", "[contenteditable='true']",
    "[role=button]", "[role=link]", "[role=tab]", "[role=menuitem]", "[role=checkbox]", "[role=radio]",
    "[role=switch]", "[role=option]", "[role=combobox]", "[role=textbox]", "[onclick]", "[tabindex]:not([tabindex='-1'])",
  ].join(",");

  const clean = (value, max = 100) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const isPassword = (el) => el instanceof HTMLInputElement && (el.type === "password" || /password|one-time-code/.test(el.autocomplete));

  function shown(el) {
    const style = getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  }

  function role(el) {
    if (el.getAttribute("role")) return el.getAttribute("role");
    if (el instanceof HTMLInputElement) {
      return { checkbox: "checkbox", radio: "radio", button: "button", submit: "button", file: "file" }[el.type] ?? "textbox";
    }
    return { A: "link", BUTTON: "button", TEXTAREA: "textbox", SELECT: "combobox" }[el.tagName] ?? el.tagName.toLowerCase();
  }

  function name(el) {
    const labels = el.labels ? [...el.labels].map((l) => l.innerText).join(" ") : "";
    const own = el.matches("input,textarea,select") ? "" : el.innerText;
    const button = el instanceof HTMLInputElement && /button|submit|reset/.test(el.type) ? el.value : "";
    return clean(el.getAttribute("aria-label") || labels || button || own || el.getAttribute("placeholder") ||
      el.title || el.getAttribute("name") || el.querySelector("img[alt]")?.alt);
  }

  function describe(el) {
    let id = ids.get(el);
    if (!id) {
      id = `e${next++}`;
      ids.set(el, id);
    }
    refs.set(id, el);
    let line = `[${id}] ${role(el)} "${name(el)}"`;
    if (isPassword(el)) line += " (password: the user types it)";
    else if (el instanceof HTMLSelectElement) {
      line += ` value="${clean(el.selectedOptions[0]?.label)}" options="${clean([...el.options].map((o) => o.label).join(" | "), 200)}"`;
    } else if (el.matches("textarea,input:not([type=checkbox],[type=radio],[type=button],[type=submit])") && el.value) {
      line += ` value="${clean(el.value)}"`;
    }
    if (el.checked) line += " (checked)";
    if (el.disabled) line += " (disabled)";
    return line;
  }

  function snapshot() {
    const lines = [];
    const walk = (node, quiet) => {
      if (lines.length > 1500) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const text = clean(node.textContent, 200);
        if (text && !quiet) lines.push(`text "${text}"`);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.matches("script,style,noscript,template,svg,[data-bridge-overlay]") || !shown(node)) return;
      const interactive = node.matches(INTERACTIVE);
      if (interactive) {
        const box = node.getBoundingClientRect();
        if (box.width && box.height) lines.push(describe(node));
      } else if (!quiet && /^H[1-6]$/.test(node.tagName)) {
        lines.push(`heading "${clean(node.innerText, 200)}"`);
        quiet = true;
      }
      if (node instanceof HTMLSelectElement) return;
      const children = node.shadowRoot ? [...node.shadowRoot.childNodes, ...node.childNodes] : node.childNodes;
      for (const child of children) walk(child, quiet || interactive);
    };
    if (document.body) walk(document.body, false);
    return lines.join("\n");
  }

  function element(id) {
    const el = refs.get(id);
    if (!el?.isConnected) throw new Error("stale_ref: the page changed, take a new chrome_snapshot");
    return el;
  }

  // Blue frame + dot so a person watching can see the AI acting.
  function mark(x, y) {
    document.querySelectorAll("[data-bridge-overlay]").forEach((old) => old.remove());
    const add = (style) => {
      const div = document.createElement("div");
      div.setAttribute("data-bridge-overlay", "");
      div.style.cssText = `position:fixed;pointer-events:none;z-index:2147483647;box-sizing:border-box;${style}`;
      document.documentElement.appendChild(div);
    };
    add("inset:0;border:3px solid #38bdf8;box-shadow:inset 0 0 14px rgba(56,189,248,.6)");
    add(`left:${x - 9}px;top:${y - 9}px;width:18px;height:18px;border-radius:50%;background:rgba(56,189,248,.55);border:2px solid #0369a1`);
    clearTimeout(fade);
    fade = setTimeout(() => document.querySelectorAll("[data-bridge-overlay]").forEach((old) => old.remove()), 2500);
  }

  function locate(id) {
    const el = element(id);
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const box = el.getBoundingClientRect();
    const point = { x: box.left + box.width / 2, y: box.top + box.height / 2, password: isPassword(el) };
    mark(point.x, point.y);
    return point;
  }

  function selectAll(id) {
    const el = element(id);
    el.focus();
    if (typeof el.select === "function") el.select();
    else getSelection().selectAllChildren(el);
  }

  function changed(el) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  return {
    snapshot,
    locate,
    selectAll,
    mark,
    text: () => document.body?.innerText ?? "",
    size: () => ({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio, scrollX, scrollY }),
    passwordFocused: () => isPassword(document.activeElement),
    click: (id) => element(id).click(),
    fill: (id, value) => {
      const el = element(id);
      if (isPassword(el)) throw new Error("password_field: ask the user to type the password themselves");
      el.focus();
      if ("value" in el) {
        const prototype = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, "value").set.call(el, value);
      } else el.textContent = value;
      changed(el);
    },
    select: (id, values) => {
      const el = element(id);
      if (!(el instanceof HTMLSelectElement)) throw new Error("not a dropdown: click it and pick the option instead");
      const picked = [...el.options].filter((o) => values.includes(o.value) || values.includes(o.label));
      if (!picked.length) throw new Error(`no such option: ${values.join(", ")}`);
      for (const option of el.options) option.selected = picked.includes(option);
      changed(el);
      return picked.map((o) => o.value);
    },
  };
})();
