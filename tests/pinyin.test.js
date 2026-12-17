import test from 'node:test';
import assert from 'node:assert/strict';

import { getPinyinInitials } from '../js/shared/pinyin.js';

test('getPinyinInitials 提取中文拼音首字母', () => {
  assert.equal(getPinyinInitials('虚幻引擎'), 'xhyq');
  assert.equal(getPinyinInitials('哔哩哔哩'), 'blbl');
});

test('getPinyinInitials 保留英文数字并转小写', () => {
  assert.equal(getPinyinInitials('UE5 教程'), 'ue5jc');
  assert.equal(getPinyinInitials('ComfyUI 节点'), 'comfyuijd');
});

test('getPinyinInitials 空值与非字符串安全返回', () => {
  assert.equal(getPinyinInitials(''), '');
  assert.equal(getPinyinInitials(null), '');
  assert.equal(getPinyinInitials(undefined), '');
});
