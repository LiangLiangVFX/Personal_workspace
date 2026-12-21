import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canonicalUrlKey,
  escapeHtml,
  isPrivateHostOrUrl,
  isPrivateOrLocalUrl,
  sanitizeBookmarksList,
  sanitizeImageSrc,
  sanitizeUrl,
  stripTrackingParams
} from '../js/shared/url-utils.js';

test('canonicalUrlKey 规范化 www、末尾斜杠与大小写', () => {
  assert.equal(canonicalUrlKey('https://WWW.Example.com/Path/'), 'example.com/path');
  assert.equal(canonicalUrlKey('https://example.com'), 'example.com');
  assert.equal(canonicalUrlKey('https://example.com/?a=1&B=2'), 'example.com?a=1&b=2');
  assert.equal(canonicalUrlKey('not a url'), 'not a url');
});

test('canonicalUrlKey 剔除常见追踪参数后再比较', () => {
  assert.equal(
    canonicalUrlKey('https://example.com/page?utm_source=weibo&utm_medium=social&id=7&fbclid=xyz'),
    canonicalUrlKey('https://example.com/page?id=7')
  );
  assert.equal(canonicalUrlKey('https://example.com/page?utm_source=x'), 'example.com/page');
  assert.equal(canonicalUrlKey('https://example.com/page?spm=a1.b2&gclid=1&vd_source=abc'), 'example.com/page');
  // ref / igshid 等可能承载业务语义的参数保留，避免误判重复
  assert.equal(canonicalUrlKey('https://example.com/page?ref=abc'), 'example.com/page?ref=abc');
  assert.equal(canonicalUrlKey('https://example.com/page?ref_id=5'), 'example.com/page?ref_id=5');
});

test('stripTrackingParams 边界情况', () => {
  assert.equal(stripTrackingParams(''), '');
  assert.equal(stripTrackingParams('?'), '');
  assert.equal(stripTrackingParams('?a=1'), '?a=1');
  assert.equal(stripTrackingParams('?UTM_Campaign=Spring&a=1'), '?a=1');
});

test('isPrivateHostOrUrl 识别内网与本地地址', () => {
  assert.equal(isPrivateHostOrUrl('localhost'), true);
  assert.equal(isPrivateHostOrUrl('http://127.0.0.1:8080/x'), true);
  assert.equal(isPrivateHostOrUrl('10.1.2.3'), true);
  assert.equal(isPrivateHostOrUrl('192.168.1.1'), true);
  assert.equal(isPrivateHostOrUrl('172.16.0.1'), true);
  assert.equal(isPrivateHostOrUrl('172.31.255.1'), true);
  assert.equal(isPrivateHostOrUrl('172.32.0.1'), false);
  assert.equal(isPrivateHostOrUrl('printer.local'), true);
  assert.equal(isPrivateHostOrUrl('https://example.com'), false);
  assert.equal(isPrivateHostOrUrl(''), true);
});

test('sanitizeUrl 仅放行 http/https', () => {
  assert.equal(sanitizeUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(sanitizeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeUrl('data:text/html,<script>'), '');
  assert.equal(sanitizeUrl('ftp://example.com'), '');
  assert.equal(sanitizeUrl(''), '');
});

test('sanitizeImageSrc 仅放行 http(s) 与白名单图片 data URI', () => {
  assert.equal(sanitizeImageSrc('https://cdn.example.com/a.png'), 'https://cdn.example.com/a.png');
  assert.ok(sanitizeImageSrc('data:image/png;base64,AAAA'));
  assert.ok(sanitizeImageSrc('data:image/svg+xml;utf8,<svg></svg>'));
  assert.equal(sanitizeImageSrc('data:text/html;base64,AAAA'), '');
  assert.equal(sanitizeImageSrc('javascript:alert(1)'), '');
  assert.equal(sanitizeImageSrc(''), '');
});

test('escapeHtml 转义全部 HTML 特殊字符', () => {
  assert.equal(escapeHtml(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  assert.equal(escapeHtml(''), '');
});

test('sanitizeBookmarksList 过滤非法条目并清洗图标', () => {
  const list = sanitizeBookmarksList([
    null,
    { id: 'ok', url: 'https://example.com/', customIcon: 'data:image/png;base64,AAA' },
    { id: 'bad', url: 'javascript:alert(1)' },
    { id: 'bad-icon', url: 'https://a.com/', customIcon: 'data:text/html,xx' }
  ]);
  assert.equal(list.length, 2);
  assert.ok(list[0].customIcon);
  assert.equal(list[1].customIcon, undefined);
});

test('isPrivateOrLocalUrl 统一拦截单标签主机名、内网后缀与 IPv6 本地地址', () => {
  for (const input of [
    'http://nas:8080',
    'http://gitlab',
    'http://localhost',
    'http://localhost:3000/path',
    'https://app.internal',
    'https://box.local',
    'http://router.lan',
    'http://server.home',
    'http://intranet.corp',
    'http://dev.localhost',
    'http://pc.localdomain',
    'printer.local',
    'nas:8080',
    '[::1]',
    '::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:192.168.1.5',
    'http://[fd00::1]:8080/'
  ]) {
    assert.equal(isPrivateOrLocalUrl(input), true, `${input} 应判定为内网/本地地址`);
  }
  for (const input of [
    'https://example.com',
    'https://www.example.com/path',
    '8.8.8.8',
    '172.32.0.1',
    '2001:4860:4860::8888'
  ]) {
    assert.equal(isPrivateOrLocalUrl(input), false, `${input} 不应判定为内网地址`);
  }
  // 旧导出名保持兼容
  assert.equal(isPrivateHostOrUrl, isPrivateOrLocalUrl);
});
