// Tab Notes — the "all notes" page: browse, search, delete, export, import.

const EDGE = {
  yellow: "#f5e17a",
  green: "#c3e6ae",
  blue: "#bbd8f5",
  pink: "#f5c0d0",
  gray: "#dcdcd7",
};

const $ = (id) => document.getElementById(id);
const list = $("list");
const search = $("search");
const count = $("count");
const empty = $("empty");
const status = $("status");

const isNoteKey = (key) => key.startsWith("page:") || key.startsWith("site:");
const isNote = (value) => Boolean(value) && typeof value.text === "string";

let notes = {};

async function refresh() {
  const all = await chrome.storage.local.get(null);
  notes = Object.fromEntries(
    Object.entries(all).filter(([key, value]) => isNoteKey(key) && isNote(value))
  );
  draw();
}

function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...kids);
  return node;
}

function card({ key, note, url, site }) {
  const linkable = /^(https?|file|ftp):/.test(url);
  const label = note.title || url;
  const title = linkable
    ? el("a", { className: "title", href: url, target: "_blank", rel: "noopener" }, label)
    : el("span", { className: "title" }, label);

  const del = el("button", { type: "button", className: "delete" }, "Delete");
  let armTimer = null;
  del.addEventListener("click", () => {
    if (!del.classList.contains("armed")) {
      del.classList.add("armed");
      del.textContent = "Delete this note?";
      armTimer = setTimeout(() => {
        del.classList.remove("armed");
        del.textContent = "Delete";
      }, 3000);
      return;
    }
    clearTimeout(armTimer);
    chrome.storage.local.remove(key);
  });

  const when = note.updated
    ? new Date(note.updated).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "";

  const item = el(
    "li",
    { className: "card" },
    el("div", { className: "top" }, title, del),
    el(
      "div",
      { className: "meta" },
      el("span", { className: "tag" }, site ? "Whole site" : "This page"),
      linkable
        ? el("a", { className: "url", href: url, target: "_blank", rel: "noopener" }, url)
        : el("span", { className: "url" }, url),
      el("span", {}, when)
    ),
    el("p", { className: "text" }, note.text)
  );
  item.style.setProperty("--edge", EDGE[note.color] || EDGE.yellow);
  return item;
}

function draw() {
  const term = search.value.trim().toLowerCase();
  const total = Object.keys(notes).length;
  const rows = Object.entries(notes)
    .map(([key, note]) => ({
      key,
      note,
      url: key.slice(5),
      site: key.startsWith("site:"),
    }))
    .filter(
      (row) =>
        !term ||
        `${row.note.text}\n${row.url}\n${row.note.title || ""}`.toLowerCase().includes(term)
    )
    .sort((a, b) => (b.note.updated || 0) - (a.note.updated || 0));

  list.replaceChildren(...rows.map(card));
  count.textContent = total === 1 ? "1 note" : `${total} notes`;
  empty.hidden = rows.length > 0;
  empty.textContent = total
    ? "No notes match your search."
    : "No notes yet. Click the Tab Notes icon on any page to attach one.";
}

function exportNotes() {
  const blob = new Blob([JSON.stringify({ tabNotes: 1, notes }, null, 2)], {
    type: "application/json",
  });
  const link = el("a", {
    href: URL.createObjectURL(blob),
    download: `tab-notes-${new Date().toISOString().slice(0, 10)}.json`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function importNotes(file) {
  try {
    const data = JSON.parse(await file.text());
    const incoming = Object.fromEntries(
      Object.entries(data?.notes ?? {}).filter(
        ([key, value]) => isNoteKey(key) && isNote(value) && value.text.trim()
      )
    );
    const n = Object.keys(incoming).length;
    if (!n) throw new Error("no notes in file");
    await chrome.storage.local.set(incoming);
    status.textContent = `Imported ${n} ${n === 1 ? "note" : "notes"}.`;
  } catch {
    status.textContent = "That file isn't a Tab Notes export, so nothing was imported.";
  }
}

search.addEventListener("input", draw);
$("export").addEventListener("click", exportNotes);
$("import").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) importNotes(file);
});

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "local") refresh();
});

refresh();
