/* 工具：编码加解密 & 强密码生成 */
import { escapeHtml } from '../../shared/url-utils.js';
import { icon } from '../../shared/svg-icons.js';

export const title = '编码加解密 & 强密码生成器';

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  bytes.forEach(b => { binary += String.fromCharCode(b); });
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const binary = atob(b64.trim());
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function runCodec(mode, ctx) {
  const el = document.getElementById('codecInput');
  if (!el || !el.value) return;
  try {
    if (mode === 'b64enc') el.value = utf8ToBase64(el.value);
    else if (mode === 'b64dec') el.value = base64ToUtf8(el.value);
    else if (mode === 'urlenc') el.value = encodeURIComponent(el.value);
    else if (mode === 'urldec') el.value = decodeURIComponent(el.value);
    ctx.toolSessionCache.codec = el.value;
    ctx.showToast('✨ 转换完成');
  } catch { ctx.showToast('❌ 无法解码该内容'); }
}

function generateStrongPassword(ctx) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*_+-=';
  const arr = new Uint32Array(20);
  window.crypto.getRandomValues(arr);
  let pwd = '';
  for (let i = 0; i < 20; i++) pwd += chars[arr[i] % chars.length];
  ctx.toolSessionCache.pwd = pwd;
  const out = document.getElementById('pwdOutput');
  if (out) out.value = pwd;
}

export function mount(container, ctx) {
  container.innerHTML = `
    <div data-tool-root class="space-y-4 text-xs">
      <div class="space-y-2">
        <div class="font-bold">1. 标准 UTF-8 Base64 / URL 编解码</div>
        <textarea id="codecInput" rows="4" placeholder="在此输入文本或链接..." class="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs focus:outline-none focus:border-indigo-500">${escapeHtml(ctx.toolSessionCache.codec)}</textarea>
        <div class="flex flex-wrap gap-1.5">
          <button type="button" data-tool-btn="b64enc" class="px-3 py-1.5 rounded-lg theme-solid-bg text-white font-semibold">Base64 编码</button>
          <button type="button" data-tool-btn="b64dec" class="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 font-semibold">Base64 解码</button>
          <button type="button" data-tool-btn="urlenc" class="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 font-semibold">URL 编码</button>
          <button type="button" data-tool-btn="urldec" class="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 font-semibold">URL 解码</button>
          <button type="button" data-tool-btn="codec-copy" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">复制</button>
        </div>
      </div>
      <div class="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 space-y-2">
        <div class="flex items-center justify-between">
          <span class="font-bold">2. 随机安全强密码生成器</span>
          <button type="button" data-tool-btn="pwd-gen" class="px-3 py-1 rounded-lg theme-solid-bg text-white font-semibold">${icon('bolt')} 重新生成</button>
        </div>
        <div class="flex items-center gap-2">
          <input type="text" id="pwdOutput" readonly value="${escapeHtml(ctx.toolSessionCache.pwd)}" class="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold theme-text">
          <button type="button" data-tool-btn="pwd-copy" class="px-3.5 py-2 rounded-lg bg-emerald-600 text-white font-semibold">复制</button>
        </div>
      </div>
    </div>`;

  const root = container.firstElementChild;

  root.addEventListener('input', e => {
    if (e.target.id === 'codecInput') ctx.toolSessionCache.codec = e.target.value;
  });

  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-tool-btn]');
    if (!btn) return;
    const act = btn.getAttribute('data-tool-btn');
    if (['b64enc', 'b64dec', 'urlenc', 'urldec'].includes(act)) runCodec(act, ctx);
    else if (act === 'codec-copy') {
      navigator.clipboard.writeText(document.getElementById('codecInput')?.value || '');
      ctx.showToast('📋 已复制');
    } else if (act === 'pwd-gen') {
      generateStrongPassword(ctx);
    } else if (act === 'pwd-copy') {
      navigator.clipboard.writeText(document.getElementById('pwdOutput')?.value || '');
      ctx.showToast('📋 强密码已复制');
    }
  });

  if (!ctx.toolSessionCache.pwd) generateStrongPassword(ctx);
}
