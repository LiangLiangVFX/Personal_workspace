import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calcCrc32,
  createUncompressedZipBlob,
  makeUniqueZipName
} from '../js/app/zip-store.js';

test('calcCrc32 与标准测试向量一致', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(calcCrc32(bytes), 0xcbf43926);
  assert.equal(calcCrc32(new Uint8Array(0)), 0);
});

test('createUncompressedZipBlob 生成合法 ZIP 结构与中央目录', async () => {
  const enc = new TextEncoder();
  const data = enc.encode('hello workspace');
  const blob = createUncompressedZipBlob([{ name: '中文/测试.txt', data }]);
  assert.equal(blob.type, 'application/zip');
  const buf = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(buf.buffer);

  // 本地文件头 PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(14, true), calcCrc32(data));
  assert.equal(view.getUint32(18, true), data.length);
  assert.equal(view.getUint32(22, true), data.length);

  // 结束记录 PK\x05\x06 位于末尾 22 字节
  const eocdOffset = buf.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 1);
  assert.equal(view.getUint16(eocdOffset + 10, true), 1);

  // 文件名（UTF-8）在本地头之后出现
  const nameLen = view.getUint16(26, true);
  const nameBytes = buf.slice(30, 30 + nameLen);
  assert.equal(new TextDecoder().decode(nameBytes), '中文/测试.txt');
  // 中央目录偏移指向 PK\x01\x02
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  assert.equal(view.getUint32(cdOffset, true), 0x02014b50);
});

test('createUncompressedZipBlob 拒绝非法条目数', () => {
  assert.throws(() => createUncompressedZipBlob(null), TypeError);
});

test('makeUniqueZipName 清理非法字符并自动去重', () => {
  const used = new Set();
  assert.equal(makeUniqueZipName('a/b:c', '_rounded', 'png', used), 'a_b_c_rounded.png');
  assert.equal(makeUniqueZipName('a/b:c', '_rounded', 'png', used), 'a_b_c_rounded_2.png');
  assert.equal(makeUniqueZipName('', '', 'jpg', used), 'image.jpg');
});
