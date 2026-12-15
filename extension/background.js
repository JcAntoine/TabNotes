// Tab Notes — service worker.
// Relays the toolbar click to the page and keeps the toolbar icon in step
// with whether the current page has a note.

const icons = (name) => ({
  16: `icons/${name}-16.png`,
  32: `icons/${name}-32.png`,
});

const toggle = (tabId) => chrome.tabs.sendMessage(tabId, { type: "toggle" });

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id == null) return;
  try {
    await toggle(tab.id);
  } catch {
    // No note script in this tab yet (it was open before the extension was
    // installed or reloaded). The click grants activeTab, so inject it now.
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content.js"],
      });
      await toggle(tab.id);
    } catch {
      flashUnavailable(tab.id);
    }
  }
});

// Browser pages (chrome://, the Web Store, the new tab page) do not accept
// extension scripts, so a note cannot be shown there.
function flashUnavailable(tabId) {
  const ignore = () => {};
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#b3261e" }).catch(ignore);
  chrome.action.setBadgeText({ tabId, text: "×" }).catch(ignore);
  chrome.action
    .setTitle({ tabId, title: "Notes can't be attached to this page" })
    .catch(ignore);
  setTimeout(() => {
    chrome.action.setBadgeText({ tabId, text: "" }).catch(ignore);
  }, 2500);
}

// The list of every note, with its address: reachable from the toolbar
// icon's right-click menu and from a keyboard shortcut, as well as from the
// list button on a note.
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "all-notes",
      title: "All notes",
      contexts: ["action"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "all-notes") chrome.runtime.openOptionsPage();
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "open-all-notes") chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === "state" && sender.tab?.id != null) {
    const tabId = sender.tab.id;
    const ignore = () => {};
    chrome.action
      .setIcon({ tabId, path: icons(msg.has ? "note" : "idle") })
      .catch(ignore);
    chrome.action
      .setTitle({
        tabId,
        title: msg.has ? "Show or hide this page's note" : "Add a note to this page",
      })
      .catch(ignore);
  } else if (msg?.type === "open-all") {
    chrome.runtime.openOptionsPage();
  }
});
