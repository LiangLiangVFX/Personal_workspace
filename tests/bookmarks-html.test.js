import test from 'node:test';
import assert from 'node:assert/strict';

import {
  decodeHtmlEntities,
  filterNewBookmarks,
  parseBookmarksHtml
} from '../js/app/data/bookmarks-html.js';

const SAMPLE = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000" PERSONAL_TOOLBAR_FOLDER="true">书签栏</H3>
    <DL><p>
        <DT><A HREF="https://github.com/" ADD_DATE="1700000001">GitHub &amp; 开源</A>
        <DT><H3 ADD_DATE="1700000002">CG &amp; 3D</H3>
        <DL><p>
            <DT><A HREF="https://www.unrealengine.com/zh-CN?utm_source=x">Unreal Engine 官网</A>
            <DT><A HREF="javascript:alert(1)">恶意脚本</A>
            <DT><A HREF="https://example.com/a?b=1&c=2">带参数 &lt;站点&gt;</A>
        </DL><p>
        <DT><A HREF='https://quoted.example.com/path'>单引号链接</A>
    </DL><p>
    <DT><H3>其他书签</H3>
    <DL><p>
        <DT><A HREF="https://www.bilibili.com/">哔哩哔哩</A>
    </DL><p>
</DL><p>`;

test('parseBookmarksHtml 解析文件夹嵌套、书签与实体', () => {
  const items = parseBookmarksHtml(SAMPLE);
  assert.equal(items.length, 5);
  assert.deepEqual(items.map(i => i.url), [
    'https://github.com/',
    'https://www.unrealengine.com/zh-CN?utm_source=x',
    'https://example.com/a?b=1&c=2',
    'https://quoted.example.com/path',
    'https://www.bilibili.com/'
  ]);
  assert.equal(items[0].title, 'GitHub & 开源');
  assert.equal(items[0].folder, '书签栏');
  assert.deepEqual(items[0].folderPath, ['书签栏']);

  assert.equal(items[1].folder, 'CG & 3D');
  assert.deepEqual(items[1].folderPath, ['书签栏', 'CG & 3D']);
  assert.equal(items[2].title, '带参数 <站点>');
  assert.equal(items[3].folder, '书签栏');

  assert.equal(items[4].folder, '其他书签');
  assert.equal(items[4].title, '哔哩哔哩');
});

test('parseBookmarksHtml 忽略非法协议与空输入', () => {
  assert.deepEqual(parseBookmarksHtml(''), []);
  assert.deepEqual(parseBookmarksHtml(null), []);
  const onlyBad = '<DL><p><DT><A HREF="javascript:alert(1)">x</A><DT><A HREF="data:text/html,x">y</A></DL>';
  assert.deepEqual(parseBookmarksHtml(onlyBad), []);
});

test('filterNewBookmarks 按规范化 URL 去重（含追踪参数清洗）', () => {
  const existing = [
    { url: 'https://github.com' },
    { url: 'https://www.unrealengine.com/zh-CN' }
  ];
  const parsed = [
    { title: 'dup-github', url: 'https://github.com/' },
    { title: 'dup-ue', url: 'https://www.unrealengine.com/zh-CN?utm_source=foo' },
    { title: 'new', url: 'https://example.com/x' },
    { title: 'dup-in-file', url: 'https://example.com/x/' },
    { title: 'new2', url: 'https://example.com/y' }
  ];
  const res = filterNewBookmarks(parsed, existing);
  assert.equal(res.skippedExisting, 2);
  assert.equal(res.skippedDuplicate, 1);
  assert.deepEqual(res.fresh.map(i => i.title), ['new', 'new2']);
});

test('decodeHtmlEntities 支持命名与数字实体', () => {
  assert.equal(decodeHtmlEntities('a &amp; b &lt;c&gt; &#39;d&#x27; &nbsp;'), "a & b <c> 'd'  ");
  assert.equal(decodeHtmlEntities('&unknown;'), '&unknown;');
});
