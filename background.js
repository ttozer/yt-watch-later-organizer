// Opens the full-tab organizer dashboard when the extension icon is clicked.
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('dashboard.html');
  const existing = await chrome.tabs.query({ url });
  if (existing.length > 0) {
    await chrome.tabs.update(existing[0].id, { active: true });
    await chrome.windows.update(existing[0].windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url });
});

let pendingYouTubeTabPromise = null;

// Relay requests from dashboard.html to an active youtube.com tab's content script bridge.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'EXEC_INNERTUBE') return false;

  (async () => {
    try {
      const tabId = await findOrOpenYouTubeTab();
      try {
        const result = await chrome.tabs.sendMessage(tabId, message);
        sendResponse(result);
      } catch {
        // Reload the single existing tab once instead of spawning new tabs.
        await chrome.tabs.reload(tabId);
        await waitForTabComplete(tabId);
        const result = await chrome.tabs.sendMessage(tabId, message);
        sendResponse(result);
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();

  return true;
});

async function findOrOpenYouTubeTab() {
  const tabs = await chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://youtube.com/*'] });
  const readyTab = tabs.find((t) => t.id && t.url && /^https:\/\/(www\.)?youtube\.com\//.test(t.url));
  if (readyTab) {
    return readyTab.id;
  }
  if (!pendingYouTubeTabPromise) {
    pendingYouTubeTabPromise = openFreshYouTubeTab().finally(() => {
      pendingYouTubeTabPromise = null;
    });
  }
  return pendingYouTubeTabPromise;
}

async function openFreshYouTubeTab() {
  const created = await chrome.tabs.create({
    url: 'https://www.youtube.com/playlist?list=WL',
    active: false
  });
  const finalTab = await waitForTabComplete(created.id);
  if (!finalTab?.url || !/^https:\/\/(www\.)?youtube\.com\//.test(finalTab.url)) {
    throw new Error(
      `YouTube tab navigated to "${finalTab?.url || 'unknown'}" instead of youtube.com. Please open https://www.youtube.com in a tab, make sure you are signed in, and retry.`
    );
  }
  return created.id;
}

function waitForTabComplete(tabId) {
  return new Promise((resolve) => {
    const timeout = setTimeout(async () => {
      chrome.tabs.onUpdated.removeListener(listener);
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      resolve(tab);
    }, 15000);

    const listener = async (id, info, tab) => {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        setTimeout(() => resolve(tab), 1000);
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}
