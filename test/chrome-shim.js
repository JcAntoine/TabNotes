// A stand-in for the chrome.* APIs the extension uses, backed by localStorage,
// so the note and the all-notes page can run in an ordinary web page.
(() => {
  const PREFIX = "tn:";
  const messageListeners = [];
  const changeListeners = [];

  const read = (key) => {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? undefined : JSON.parse(raw);
  };
  const allKeys = () =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .map((k) => k.slice(PREFIX.length));
  const fire = (changes) => {
    if (Object.keys(changes).length) {
      queueMicrotask(() => changeListeners.forEach((fn) => fn(changes, "local")));
    }
  };

  window.__sent = [];
  window.__toggle = () =>
    new Promise((resolve) => {
      for (const fn of messageListeners) fn({ type: "toggle" }, {}, resolve);
    });

  window.chrome = {
    runtime: {
      id: "harness",
      sendMessage: async (msg) => {
        window.__sent.push(msg);
        const log = document.getElementById("log");
        if (log) log.textContent = window.__sent.map((m) => JSON.stringify(m)).join("\n");
      },
      onMessage: { addListener: (fn) => messageListeners.push(fn) },
      openOptionsPage() {},
    },
    storage: {
      local: {
        async get(keys) {
          const wanted = keys == null ? allKeys() : [].concat(keys);
          const out = {};
          for (const key of wanted) {
            const value = read(key);
            if (value !== undefined) out[key] = value;
          }
          return out;
        },
        async set(items) {
          const changes = {};
          for (const [key, value] of Object.entries(items)) {
            changes[key] = { oldValue: read(key), newValue: value };
            localStorage.setItem(PREFIX + key, JSON.stringify(value));
          }
          fire(changes);
        },
        async remove(keys) {
          const changes = {};
          for (const key of [].concat(keys)) {
            const oldValue = read(key);
            if (oldValue === undefined) continue;
            changes[key] = { oldValue };
            localStorage.removeItem(PREFIX + key);
          }
          fire(changes);
        },
      },
      onChanged: { addListener: (fn) => changeListeners.push(fn) },
    },
  };

  // Changes made in another tab of the harness arrive as storage events.
  window.addEventListener("storage", (e) => {
    if (!e.key?.startsWith(PREFIX)) return;
    const change = {};
    if (e.oldValue != null) change.oldValue = JSON.parse(e.oldValue);
    if (e.newValue != null) change.newValue = JSON.parse(e.newValue);
    changeListeners.forEach((fn) => fn({ [e.key.slice(PREFIX.length)]: change }, "local"));
  });
})();
