// Stateless Manifest V3 Service Worker for PGC Gagal Bayar Auto-Runner

chrome.action.onClicked.addListener(async (tab) => {
  const targetDefault = 'https://pgcreport.posindonesia.co.id:8011/change_status';
  if (tab && tab.id && tab.url && /\/change_status/i.test(tab.url)) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_PANEL' });
      return;
    } catch {
      // Content script not ready yet — fall through to open/focus
    }
  }
  await chrome.tabs.create({ url: targetDefault, active: true });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'OPEN_WORKER_TABS') {
    (async () => {
      try {
        const count = Math.max(1, Math.min(8, parseInt(message.count, 10) || 1));
        const baseOrigin =
          typeof message.origin === 'string' &&
          /^https:\/\/(pgcreport|pgc)\.posindonesia\.co\.id:8011$/i.test(message.origin)
            ? message.origin
            : 'https://pgcreport.posindonesia.co.id:8011';
        const autoRun = message.autoRun ? '1' : '0';
        const workerUrl = `${baseOrigin}/change_status?gb_worker=1&gb_autorun=${autoRun}`;

        const createdIds = [];
        for (let i = 0; i < count; i++) {
          const created = await chrome.tabs.create({
            url: workerUrl,
            active: false,
            windowId: sender?.tab?.windowId
          });
          if (created?.id) createdIds.push(created.id);
        }
        sendResponse({ ok: true, count: createdIds.length, tabIds: createdIds });
      } catch (err) {
        sendResponse({ ok: false, error: String(err?.message || err) });
      }
    })();
    return true;
  }

  return false;
});
