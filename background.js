// Clicking the toolbar icon opens the cleaner on top of a youtube.com tab.
// The dashboard runs in the page's own context (world: MAIN) so its requests
// to YouTube look exactly like the ones YouTube's own UI makes.

const YT = 'https://www.youtube.com/';

async function inject(tabId) {
  await chrome.scripting.insertCSS({ target: { tabId }, files: ['app.css'] });
  await chrome.scripting.executeScript({ target: { tabId }, files: ['app.js'], world: 'MAIN' });
}

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.url && tab.url.startsWith(YT)) {
    await inject(tab.id);
    return;
  }
  // Not on YouTube: open it, then inject once it has loaded.
  const created = await chrome.tabs.create({ url: YT + 'feed/channels' });
  const listener = async (tabId, info) => {
    if (tabId === created.id && info.status === 'complete') {
      chrome.tabs.onUpdated.removeListener(listener);
      try { await inject(tabId); } catch (e) { console.error(e); }
    }
  };
  chrome.tabs.onUpdated.addListener(listener);
});
