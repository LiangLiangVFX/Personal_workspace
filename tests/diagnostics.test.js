import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIAG_LOG_LIMIT,
  clearDiagnostics,
  formatDiagnosticReport,
  getDiagnosticCount,
  getDiagnostics,
  logEvent,
  mergeDiagnostics,
  sanitizeText,
  setDiagnosticContext,
  sanitizeValue
} from '../js/shared/diagnostics.js';

test('环形缓冲区只保留最近 50 条日志', () => {
  clearDiagnostics();
  for (let i = 0; i < 60; i++) logEvent('sync', `event-${i}`);
  assert.equal(getDiagnosticCount(), DIAG_LOG_LIMIT);
  const logs = getDiagnostics();
  assert.equal(logs.length, 50);
  assert.equal(logs[0].message, 'event-10');
  assert.equal(logs[49].message, 'event-59');
  assert.equal(logs[49].seq > logs[0].seq, true);
  clearDiagnostics();
});

test('sanitizeText 抹除 GitHub Token、Gist ID 与 URL 查询参数', () => {
  const raw = 'token ghp_abcdefghijklmnopqrstuvwxyz1234567890 and github_pat_11ABCDEFG0123456789_xyz failed';
  const clean = sanitizeText(raw);
  assert.ok(!clean.includes('ghp_'));
  assert.ok(!clean.includes('github_pat_'));
  assert.equal((clean.match(/\[REDACTED_TOKEN\]/g) || []).length, 2);

  const apiUrl = 'PATCH https://api.github.com/gists/1234567890abcdef1234567890abcdef failed';
  const cleanUrl = sanitizeText(apiUrl);
  assert.ok(!cleanUrl.includes('1234567890abcdef1234567890abcdef'));
  assert.ok(cleanUrl.includes('[REDACTED_GIST_ID]'));

  const privateUrl = 'https://example.com/private/doc?token=secret123&user=alice#frag';
  const cleanPrivate = sanitizeText(privateUrl);
  assert.ok(!cleanPrivate.includes('secret123'));
  assert.ok(!cleanPrivate.includes('alice'));
  assert.ok(!cleanPrivate.includes('#frag'));
  assert.ok(cleanPrivate.includes('token=***'));
});

test('sanitizeValue 递归脱敏敏感字段并截断深层结构', () => {
  const out = sanitizeValue({
    token: 'ghp_abcdefghijklmnopqrstuvwxyz1234567890',
    gistId: 'abcdefabcdefabcdefabcdefabcdefab',
    nested: { authorization: 'Bearer abcdefghijklmnop', url: 'https://api.github.com/gists/abcdefabcdefabcdefabcdefabcdefab?x=1' },
    list: ['ghp_abcdefghijklmnopqrstuvwxyz1234567890']
  });
  assert.equal(out.token, '[REDACTED]');
  assert.equal(out.gistId, '[REDACTED]');
  assert.equal(out.nested.authorization, '[REDACTED]');
  assert.ok(!out.nested.url.includes('abcdefabcdefabcdefabcdefabcdefab'));
  assert.ok(out.list[0].includes('[REDACTED_TOKEN]'));
});

test('formatDiagnosticReport 输出脱敏 JSON 报告', () => {
  clearDiagnostics();
  logEvent('sync', '上传失败', { level: 'error', meta: { token: 'ghp_abcdefghijklmnopqrstuvwxyz1234567890', url: 'https://api.github.com/gists/abcdefabcdefabcdefabcdefabcdefab?foo=bar' } });
  const raw = formatDiagnosticReport({
    appVersion: '13.0.0',
    schemaVersion: 3,
    counts: { bookmarks: 168 },
    settings: { token: 'ghp_abcdefghijklmnopqrstuvwxyz1234567890', autoSync: true }
  });
  assert.ok(!raw.includes('ghp_'));
  assert.ok(!raw.includes('abcdefabcdefabcdefabcdefabcdefab'));
  const parsed = JSON.parse(raw);
  assert.equal(parsed.report, 'personal-workspace-diagnostics');
  assert.equal(parsed.appVersion, '13.0.0');
  assert.equal(parsed.schemaVersion, 3);
  assert.equal(parsed.settings.token, '[REDACTED]');
  assert.equal(parsed.settings.autoSync, true);
  assert.equal(parsed.logs.length, 1);
  assert.equal(parsed.logs[0].meta.token, '[REDACTED]');
  assert.equal(parsed.logs[0].context, 'page');
  clearDiagnostics();
});

test('mergeDiagnostics 合并页面与后台日志：标记来源、按时间排序并保留最新 100 条', () => {
  const pageLogs = [
    { seq: 1, ts: 100, level: 'info', category: 'page', message: 'p1', meta: { token: 'ghp_abcdefghijklmnopqrstuvwxyz1234567890' } },
    { seq: 2, ts: 300, level: 'info', category: 'page', message: 'p2' }
  ];
  const bgLogs = [
    { seq: 1, ts: 200, level: 'warn', category: 'sync', message: 'b1', meta: { url: 'https://api.github.com/gists/abcdefabcdefabcdefabcdefabcdefab?x=1' } },
    { seq: 2, ts: 400, level: 'error', category: 'sync', message: 'b2' }
  ];
  const merged = mergeDiagnostics(pageLogs, bgLogs, { limit: 100 });
  assert.deepEqual(merged.map(l => l.message), ['p1', 'b1', 'p2', 'b2']);
  assert.deepEqual(merged.map(l => l.context), ['page', 'background', 'page', 'background']);
  assert.equal(merged[0].meta.token, '[REDACTED]');
  assert.ok(!merged[1].meta.url.includes('abcdefabcdefabcdefabcdefabcdefab'));
  assert.equal(merged[1].meta.url.includes('x=***'), true);
  // 超出上限时仅保留最新 100 条
  const manyPage = Array.from({ length: 70 }, (_, i) => ({ seq: i + 1, ts: i + 1, level: 'info', category: 'p', message: `p${i}` }));
  const manyBg = Array.from({ length: 70 }, (_, i) => ({ seq: i + 1, ts: i + 1000, level: 'info', category: 'b', message: `b${i}` }));
  const limited = mergeDiagnostics(manyPage, manyBg, { limit: 100 });
  assert.equal(limited.length, 100);
  assert.equal(limited[0].message, 'p40');
  assert.equal(limited[99].message, 'b69');
  assert.ok(limited.every(l => l.context === 'page' || l.context === 'background'));
});

test('formatDiagnosticReport 合并后台日志并保留 context 与脱敏兜底', () => {
  clearDiagnostics();
  setDiagnosticContext('page');
  logEvent('sync', '页面上传完成', { level: 'info', meta: { token: 'ghp_abcdefghijklmnopqrstuvwxyz1234567890' } });
  const raw = formatDiagnosticReport({
    appVersion: '13.0.0',
    schemaVersion: 3,
    backgroundLogs: [
      { seq: 1, ts: Date.now(), level: 'info', category: 'sync', message: '后台推送完成', meta: { gistId: 'abcdefabcdefabcdefabcdefabcdefab', token: 'ghp_abcdefghijklmnopqrstuvwxyz1234567890' } }
    ]
  });
  assert.ok(!raw.includes('ghp_'));
  assert.ok(!raw.includes('abcdefabcdefabcdefabcdefabcdefab'));
  const parsed = JSON.parse(raw);
  assert.equal(parsed.logs.length, 2);
  assert.ok(parsed.logs.some(l => l.context === 'background' && l.message === '后台推送完成'));
  assert.ok(parsed.logs.some(l => l.context === 'page'));
  assert.equal(parsed.logs.find(l => l.context === 'background').meta.gistId, '[REDACTED]');
  clearDiagnostics();
});
