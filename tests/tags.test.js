import test from 'node:test';
import assert from 'node:assert/strict';

import { MAX_BOOKMARK_TAGS, normalizeTags, parseTagQuery } from '../js/shared/tags.js';

test('normalizeTags 清洗 # 前缀、trim、去重并限制数量', () => {
  assert.deepEqual(normalizeTags(' #UE5 , 材质，ue5, 免费商用 '), ['UE5', '材质', '免费商用']);
  assert.deepEqual(normalizeTags(['UE5', '', '  ', '##材质', '材质']), ['UE5', '材质']);
  const many = Array.from({ length: 12 }, (_, i) => `tag${i}`);
  assert.equal(normalizeTags(many).length, MAX_BOOKMARK_TAGS);
  assert.deepEqual(normalizeTags(''), []);
  assert.deepEqual(normalizeTags(null), []);
  // 单标签长度上限 24
  assert.equal(normalizeTags('a'.repeat(40))[0].length, 24);
});

test('parseTagQuery 分离 #tag 与普通关键词', () => {
  assert.deepEqual(parseTagQuery('#UE5 #材质 教程'), { tags: ['ue5', '材质'], rest: ['教程'] });
  assert.deepEqual(parseTagQuery('#'), { tags: [], rest: ['#'] });
  assert.deepEqual(parseTagQuery(''), { tags: [], rest: [] });
});
