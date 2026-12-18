/* ==========================================================================
   后台域：工具栏图标单实例启动 / 聚焦工作台
   ========================================================================== */

export async function openOrFocusWorkspace(query = '') {
  const baseUrl = chrome.runtime.getURL('index.html');
  const targetUrl = query ? `${baseUrl}?q=${encodeURIComponent(query)}` : baseUrl;
  const existingTabs = await chrome.tabs.query({ url: `${baseUrl}*` });

  if (existingTabs.length > 0) {
    const tab = existingTabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    if (typeof tab.windowId === 'number') {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    if (query) {
      // 工作台页面自身注册了 chrome.runtime.onMessage 监听器，直接广播即可免刷新应用搜索词；
      // 若无页面响应（例如页面尚未初始化完成），再回退为带 ?q= 参数刷新。
      let applied = false;
      try {
        const res = await chrome.runtime.sendMessage({ type: 'APPLY_SEARCH_QUERY', query });
        applied = !!(res && res.ok);
      } catch {}
      if (!applied) {
        await chrome.tabs.update(tab.id, { url: targetUrl, active: true });
      }
    }
  } else {
    await chrome.tabs.create({ url: targetUrl });
  }
}
