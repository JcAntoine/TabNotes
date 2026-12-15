// Tab Notes — page script.
// Shows the note attached to the current page (or to the whole site) and
// saves it as you type. Notes are keyed by URL, so reopening a page brings
// its note back.

(() => {
  "use strict";

  if (window.top !== window) return;

  const alive = () => {
    try {
      return Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  };

  // Guard against double injection, but let a fresh copy take over from one
  // orphaned by an extension reload.
  if (typeof window.__tabNotes === "function" && window.__tabNotes()) return;
  window.__tabNotes = alive;

  // name: [paper, edge]
  const COLORS = {
    yellow: ["#fff6c2", "#f5e17a"],
    green: ["#e0f4d4", "#c3e6ae"],
    blue: ["#dcecfb", "#bbd8f5"],
    pink: ["#fce0e8", "#f5c0d0"],
    gray: ["#f1f1ee", "#dcdcd7"],
  };
  const COLOR_NAMES = Object.keys(COLORS);

  const DEFAULT_W = 260;
  const DEFAULT_H = 200;
  const MIN_W = 190;
  const MIN_H = 110;
  const MARGIN = 24;
  const CHIP = 36;

  const ICONS = {
    list: "M3 4h10M3 8h10M3 12h10",
    minimize: "M4 8h8",
    trash: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5",
    note: "M4 2.5h8v8l-3 3H4zM9 13.5v-3h3M6 6h4M6 8.5h2.5",
  };

  const CSS = `
    * { box-sizing: border-box; }
    .note, .chip {
      position: fixed;
      font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif;
      color: #2b2a26;
      color-scheme: light;
    }
    .note {
      display: flex;
      flex-direction: column;
      min-width: ${MIN_W}px;
      min-height: ${MIN_H}px;
      background: var(--paper);
      border-radius: 10px;
      box-shadow: 0 1px 2px rgba(0, 0, 0, .18), 0 10px 28px rgba(0, 0, 0, .22);
      resize: both;
      overflow: hidden;
    }
    .note[hidden], .chip[hidden] { display: none; }
    .bar {
      display: flex;
      align-items: center;
      gap: 2px;
      flex: none;
      height: 32px;
      padding: 0 4px;
      background: var(--edge);
      cursor: grab;
      user-select: none;
      touch-action: none;
    }
    .bar.dragging { cursor: grabbing; }
    .grow { flex: 1; align-self: stretch; }
    button {
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    button:hover { background: rgba(0, 0, 0, .1); }
    button:focus-visible { outline: 2px solid #2b2a26; outline-offset: 1px; }
    .scope {
      height: 24px;
      padding: 0 8px;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
    }
    .icon, .swatch {
      flex: none;
      width: 26px;
      height: 26px;
      display: grid;
      place-items: center;
    }
    svg {
      width: 16px;
      height: 16px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .swatch::before {
      content: "";
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--next);
      box-shadow: 0 0 0 1.5px rgba(0, 0, 0, .4);
    }
    .del.armed {
      width: auto;
      padding: 0 8px;
      background: #b3261e;
      color: #fff;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
    }
    textarea {
      flex: 1;
      min-height: 0;
      width: 100%;
      margin: 0;
      padding: 10px 12px 14px;
      border: 0;
      outline: 0;
      resize: none;
      background: transparent;
      color: inherit;
      font: inherit;
    }
    textarea::placeholder { color: rgba(43, 42, 38, .55); }
    .chip {
      width: ${CHIP}px;
      height: ${CHIP}px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: var(--edge);
      box-shadow: 0 1px 2px rgba(0, 0, 0, .2), 0 4px 12px rgba(0, 0, 0, .22);
      touch-action: none;
    }
    .chip:hover { background: var(--edge); filter: brightness(.95); }
    @media print { .note, .chip { display: none; } }
  `;

  const me = Math.random().toString(36).slice(2);
  const selfRemoved = new Set();

  let cur = null; // { key, stored, note } for the note on screen
  let ui = null; // DOM, built on first use
  let shown = { x: 0, y: 0, w: DEFAULT_W, h: DEFAULT_H };
  let saveTimer = null;
  let lastReported = null;

  // ---------------------------------------------------------------- keys

  function keys() {
    const { origin, pathname, search, hash } = location;
    // In hash-routed apps ("#/runs/42") the part after # is the page address,
    // so it belongs in the key. Its own "?…" tail is usually view state
    // (filters, sorting) and is left out. A plain "#section" is only a scroll
    // position and is ignored.
    const route = /^#!?\//.test(hash) ? hash.split("?")[0] : "";
    return {
      page: "page:" + origin + pathname + search + route,
      site: "site:" + origin,
    };
  }

  function blank() {
    return {
      text: "",
      color: "yellow",
      x: null, // null = keep the default spot in the top-right corner
      y: null,
      w: DEFAULT_W,
      h: DEFAULT_H,
      collapsed: false,
      title: document.title,
      updated: Date.now(),
    };
  }

  const hasText = () => Boolean(cur && cur.note.text.trim());

  // ------------------------------------------------------------- storage

  async function load() {
    if (!alive()) return;
    const k = keys();
    let got;
    try {
      got = await chrome.storage.local.get([k.page, k.site]);
    } catch {
      return;
    }
    const key = got[k.page] ? k.page : got[k.site] ? k.site : null;
    cur = key ? { key, stored: true, note: { ...blank(), ...got[key] } } : null;
    render();
    report();
  }

  function drop(key) {
    selfRemoved.add(key);
    chrome.storage.local.remove(key).catch(() => {});
  }

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!cur || !alive()) return;
    if (hasText()) {
      cur.note.by = me;
      cur.stored = true;
      chrome.storage.local.set({ [cur.key]: cur.note }).catch(() => {});
    } else if (cur.stored) {
      // An empty note is not worth keeping.
      cur.stored = false;
      drop(cur.key);
    }
    report();
  }

  function schedule() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 300);
  }

  function report() {
    const has = hasText();
    if (has === lastReported || !alive()) return;
    lastReported = has;
    chrome.runtime.sendMessage({ type: "state", has }).catch(() => {});
  }

  // ------------------------------------------------------------------ ui

  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...kids);
    return node;
  }

  function icon(d) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
    return svg;
  }

  function build() {
    document.getElementById("tab-notes-host")?.remove();

    const host = el("div", { id: "tab-notes-host" });
    host.style.cssText =
      "all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];

    const scope = el("button", { type: "button", className: "scope" });
    const swatch = el("button", {
      type: "button",
      className: "swatch",
      title: "Change colour",
      ariaLabel: "Change colour",
    });
    const all = el(
      "button",
      { type: "button", className: "icon", title: "All notes", ariaLabel: "All notes" },
      icon(ICONS.list)
    );
    const min = el(
      "button",
      { type: "button", className: "icon", title: "Minimise", ariaLabel: "Minimise note" },
      icon(ICONS.minimize)
    );
    const del = el(
      "button",
      { type: "button", className: "icon del", title: "Delete note", ariaLabel: "Delete note" },
      icon(ICONS.trash)
    );
    const bar = el(
      "div",
      { className: "bar" },
      scope,
      el("div", { className: "grow" }),
      swatch,
      all,
      min,
      del
    );
    const text = el("textarea", {
      placeholder: "Write a note for this page…",
      spellcheck: true,
      ariaLabel: "Note for this page",
    });
    const note = el("div", { className: "note", hidden: true }, bar, text);
    const chip = el(
      "button",
      { type: "button", className: "chip", hidden: true, title: "Show note", ariaLabel: "Show note" },
      icon(ICONS.note)
    );
    root.append(note, chip);

    // Keep typing in the note from triggering the page's keyboard shortcuts.
    for (const type of ["keydown", "keyup", "keypress"]) {
      note.addEventListener(type, (e) => e.stopPropagation());
    }

    text.addEventListener("input", () => {
      if (!cur) return;
      cur.note.text = text.value;
      cur.note.title = document.title;
      cur.note.updated = Date.now();
      schedule();
    });

    scope.addEventListener("click", switchScope);

    swatch.addEventListener("click", () => {
      if (!cur) return;
      const i = COLOR_NAMES.indexOf(cur.note.color);
      cur.note.color = COLOR_NAMES[(i + 1) % COLOR_NAMES.length];
      render();
      persist();
    });

    all.addEventListener("click", () => {
      if (saveTimer) persist();
      if (alive()) chrome.runtime.sendMessage({ type: "open-all" }).catch(() => {});
    });

    min.addEventListener("click", collapse);

    let armTimer = null;
    const disarm = () => {
      clearTimeout(armTimer);
      del.classList.remove("armed");
      del.replaceChildren(icon(ICONS.trash));
    };
    del.addEventListener("click", () => {
      if (hasText() && !del.classList.contains("armed")) {
        del.classList.add("armed");
        del.textContent = "Delete?";
        armTimer = setTimeout(disarm, 3000);
        return;
      }
      disarm();
      discard();
    });

    let suppressClick = false;
    draggable(bar, "button", () => {});
    draggable(chip, null, () => {
      suppressClick = true;
    });
    chip.addEventListener("click", () => {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      expand();
    });

    // The note's own resize handle changes its size; remember the new size.
    new ResizeObserver(() => {
      if (!cur || cur.note.collapsed) return;
      const w = note.offsetWidth;
      const h = note.offsetHeight;
      if (!w || !h) return;
      if (Math.abs(w - shown.w) < 1 && Math.abs(h - shown.h) < 1) return;
      cur.note.w = shown.w = w;
      cur.note.h = shown.h = h;
      cur.note.x = shown.x;
      cur.note.y = shown.y;
      placeChip();
      schedule();
    }).observe(note);

    document.documentElement.append(host);
    return { host, note, chip, bar, text, scope, swatch, del, disarm };
  }

  function draggable(handle, ignore, onDragged) {
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !cur) return;
      if (ignore && e.target.closest(ignore)) return;
      const start = { px: e.clientX, py: e.clientY, x: shown.x, y: shown.y };
      let moved = false;
      // Capture straight away so a fast drag that leaves the handle before
      // the first move event is still followed.
      handle.setPointerCapture(e.pointerId);

      const move = (ev) => {
        const dx = ev.clientX - start.px;
        const dy = ev.clientY - start.py;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        if (!moved) {
          moved = true;
          handle.classList.add("dragging");
        }
        cur.note.x = start.x + dx;
        cur.note.y = start.y + dy;
        layout();
      };
      const end = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", end);
        handle.removeEventListener("pointercancel", end);
        handle.classList.remove("dragging");
        if (!moved || !cur) return;
        // Store the clamped position, not the raw pointer position.
        cur.note.x = shown.x;
        cur.note.y = shown.y;
        onDragged();
        persist();
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
    });
  }

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

  function placeChip() {
    ui.chip.style.left = shown.x + shown.w - CHIP + "px";
    ui.chip.style.top = shown.y + "px";
  }

  function layout() {
    if (!cur || !ui) return;
    const n = cur.note;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = clamp(n.w, MIN_W, vw - 8);
    const h = clamp(n.h, MIN_H, vh - 8);
    const x = clamp(n.x ?? vw - w - MARGIN, 4, vw - w - 4);
    const y = clamp(n.y ?? MARGIN, 4, vh - h - 4);
    shown = { x, y, w, h };
    Object.assign(ui.note.style, {
      left: x + "px",
      top: y + "px",
      width: w + "px",
      height: h + "px",
    });
    placeChip();
  }

  function render() {
    if (!cur) {
      if (ui) {
        ui.note.hidden = true;
        ui.chip.hidden = true;
      }
      return;
    }
    if (!ui) ui = build();
    if (!ui.host.isConnected) document.documentElement.append(ui.host);

    const n = cur.note;
    const name = COLORS[n.color] ? n.color : "yellow";
    const [paper, edge] = COLORS[name];
    const next = COLOR_NAMES[(COLOR_NAMES.indexOf(name) + 1) % COLOR_NAMES.length];
    for (const node of [ui.note, ui.chip]) {
      node.style.setProperty("--paper", paper);
      node.style.setProperty("--edge", edge);
    }
    ui.swatch.style.setProperty("--next", COLORS[next][1]);

    const site = cur.key.startsWith("site:");
    ui.scope.textContent = site ? "Whole site" : "This page";
    ui.scope.title = site
      ? `Shown on every page of ${location.host} — click to keep it to this page only`
      : `Shown on this page only — click to show it on every page of ${location.host}`;

    if (ui.text.value !== n.text) ui.text.value = n.text;
    // Lay out before un-hiding so the resize observer never sees a stale size.
    layout();
    ui.note.hidden = n.collapsed;
    ui.chip.hidden = !n.collapsed;
  }

  // ------------------------------------------------------------- actions

  function expand() {
    if (!cur) return;
    cur.note.collapsed = false;
    render();
    ui.text.focus({ preventScroll: true });
    persist();
  }

  function collapse() {
    if (!cur) return;
    if (!hasText()) {
      discard();
      return;
    }
    cur.note.collapsed = true;
    render();
    persist();
  }

  function discard() {
    if (!cur) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    if (cur.stored) drop(cur.key);
    cur = null;
    ui?.disarm();
    render();
    report();
  }

  async function toggle() {
    await ready;
    if (!cur) {
      cur = { key: keys().page, stored: false, note: blank() };
      render();
      ui.text.focus({ preventScroll: true });
    } else if (cur.note.collapsed) {
      expand();
    } else {
      collapse();
    }
  }

  // Move the note between "this page" and "whole site".
  async function switchScope() {
    if (!cur) return;
    const k = keys();
    const from = cur.key;
    const to = from === k.site ? k.page : k.site;
    let text = cur.note.text;
    if (to === k.site) {
      // The site may already have its own note (hidden here behind this
      // page's note). Keep both texts rather than overwrite one.
      try {
        const other = (await chrome.storage.local.get(to))[to];
        if (other?.text?.trim() && other.text !== text) {
          text = text.trim() ? other.text + "\n\n" + text : other.text;
        }
      } catch {
        return;
      }
    }
    if (!cur || cur.key !== from) return;
    if (cur.stored) drop(from);
    cur.key = to;
    cur.stored = false;
    cur.note.text = text;
    render();
    persist();
  }

  // -------------------------------------------------------------- wiring

  chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (msg?.type !== "toggle") return;
    toggle().then(() => respond({ ok: true }));
    return true;
  });

  // Follow edits made elsewhere: another tab on the same page, or the
  // all-notes page.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const k = keys();
    let foreign = false;
    for (const key of [k.page, k.site]) {
      const change = changes[key];
      if (!change) continue;
      const mine = change.newValue ? change.newValue.by === me : selfRemoved.delete(key);
      if (!mine) foreign = true;
    }
    if (foreign) ready = load();
  });

  window.addEventListener("resize", layout);
  window.addEventListener("pagehide", () => {
    if (saveTimer) persist();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && saveTimer) persist();
  });
  // A page restored from the back/forward cache does not re-run this script.
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    lastReported = null;
    ready = load();
  });

  // Single-page apps change the URL without loading a new page.
  let lastPageKey = keys().page;
  const tick = setInterval(() => {
    if (!alive()) {
      clearInterval(tick);
      ui?.host.remove();
      return;
    }
    const pageKey = keys().page;
    if (pageKey !== lastPageKey) {
      lastPageKey = pageKey;
      if (saveTimer) persist();
      lastReported = null; // the toolbar icon may have been reset by the navigation
      ready = load();
    }
    if (cur && ui && !ui.host.isConnected) document.documentElement.append(ui.host);
  }, 700);

  let ready = load();
})();
