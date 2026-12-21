/* ==========================================================================
   后台域：真实 HTTP 状态码四级死链体检引擎（6 并发，HEAD 必要时 GET 回退）
   ========================================================================== */

import { isPrivateOrLocalUrl } from '../shared/url-utils.js';

export async function probeLinkStatus(url, parentSignal) {
  if (!url || isPrivateOrLocalUrl(url)) {
    return { level: 'skipped', status: 0, reason: '内网跳过', ms: 0 };
  }

  const doProbe = async (method, timeoutMs) => {
    const tCtrl = new AbortController();
    const timer = setTimeout(() => tCtrl.abort(), timeoutMs);
    const onAbort = () => tCtrl.abort();
    parentSignal?.addEventListener('abort', onAbort, { once: true });
    const startMs = Date.now();
    try {
      const res = await fetch(url, {
        method,
        redirect: 'follow',
        cache: 'no-store',
        signal: tCtrl.signal
      });
      const elapsed = Date.now() - startMs;
      if (method === 'GET') {
        try { await res.body?.cancel(); } catch {}
      }
      return { ok: true, status: res.status, ms: elapsed };
    } catch (err) {
      return { ok: false, error: err?.name === 'AbortError' ? '请求超时' : '连接失败', ms: Date.now() - startMs };
    } finally {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
    }
  };

  let res = await doProbe('HEAD', 6000);
  if (parentSignal?.aborted) return { level: 'aborted', status: 0, reason: '已停止', ms: res.ms };

  if (res.ok && [400, 403, 405, 501].includes(res.status)) {
    const getRes = await doProbe('GET', 6500);
    if (parentSignal?.aborted) return { level: 'aborted', status: 0, reason: '已停止', ms: getRes.ms };
    res = getRes;
  } else if (!res.ok && res.error !== '请求超时') {
    const getRes = await doProbe('GET', 6000);
    if (parentSignal?.aborted) return { level: 'aborted', status: 0, reason: '已停止', ms: getRes.ms };
    if (getRes.ok) res = getRes;
  }

  if (!res.ok) {
    return { level: 'dead', status: 0, reason: res.error || '无法连通', ms: res.ms };
  }

  const st = res.status;
  if (st >= 200 && st < 400) {
    if (res.ms >= 3000) return { level: 'slow', status: st, reason: `HTTP ${st}`, ms: res.ms };
    return { level: 'ok', status: st, reason: `HTTP ${st}`, ms: res.ms };
  }
  if ([401, 403, 429, 503].includes(st)) {
    return { level: 'verify', status: st, reason: `HTTP ${st} 拦截`, ms: res.ms };
  }
  return { level: 'dead', status: st, reason: `HTTP ${st}`, ms: res.ms };
}

export function bindLinkCheckPort() {
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'ws-link-check') return;
    let controller = null;
    let disconnected = false;

    const safePost = msg => {
      if (disconnected) return;
      try { port.postMessage(msg); } catch { disconnected = true; }
    };

    port.onDisconnect.addListener(() => {
      disconnected = true;
      controller?.abort();
    });

    port.onMessage.addListener(async msg => {
      if (msg?.type === 'ABORT') {
        controller?.abort();
        return;
      }
      if (msg?.type !== 'START' || !Array.isArray(msg.bookmarks)) return;

      controller?.abort();
      controller = new AbortController();
      const myCtrl = controller;
      const queue = [...msg.bookmarks];
      const total = queue.length;
      let checked = 0;

      const runWorker = async () => {
        while (queue.length > 0 && !myCtrl.signal.aborted && !disconnected) {
          const bm = queue.shift();
          if (!bm) continue;
          const result = await probeLinkStatus(bm.url, myCtrl.signal);
          if (myCtrl.signal.aborted || disconnected) break;
          checked++;
          safePost({ type: 'ITEM', bm, result, checked, total });
        }
      };

      await Promise.all(Array.from({ length: 6 }, runWorker));
      if (!myCtrl.signal.aborted && !disconnected) {
        safePost({ type: 'DONE', checked, total });
      }
    });
  });
}
