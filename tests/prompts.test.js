import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { WS_DEFAULT_DATA: {}, addEventListener(){}, removeEventListener(){}, location: { search: '' } };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener(){} };
globalThis.localStorage = { getItem: () => null, setItem(){} };

const { extractTemplateVars, fillTemplate } = await import('../js/app/tools/prompt-library.js');
const { mergePrompts, prunePrompts, buildGistFilesPayload, PROMPT_TOMBSTONE_MAX_AGE_MS } = await import('../js/shared/net.js');

test('extractTemplateVars 识别 {{变量}} 占位符并去重', () => {
  assert.deepEqual(extractTemplateVars('a {{subject}} b {{ style }} c {{subject}}'), ['subject', 'style']);
  assert.deepEqual(extractTemplateVars('无变量文本'), []);
  assert.deepEqual(extractTemplateVars(''), []);
  assert.deepEqual(extractTemplateVars(null), []);
});

test('fillTemplate 替换已填写变量，未填写保留原占位符', () => {
  assert.equal(fillTemplate('masterpiece, {{subject}}, {{ style }}', { subject: 'cat', style: 'anime' }), 'masterpiece, cat, anime');
  assert.equal(fillTemplate('{{subject}} - {{style}}', { subject: 'cat', style: '  ' }), 'cat - {{style}}');
  assert.equal(fillTemplate('{{Subject}}', { subject: 'dog' }), 'dog');
});

test('mergePrompts 按 updatedAt 合并并传播删除', () => {
  const now = 10_000_000;
  const local = [
    { id: 'p1', title: '旧标题', category: 'AI 绘画', content: 'old', updatedAt: 100, deleted: false },
    { id: 'p2', title: '仅本地', category: '其他', content: 'x', updatedAt: 100, deleted: false }
  ];
  const remote = [
    { id: 'p1', title: '新标题', category: 'LLM 提示词', content: 'new', updatedAt: 200, deleted: false },
    { id: 'p3', title: '仅远端', category: 'UE5 控制台命令', content: 'y', updatedAt: 100, deleted: false },
    { id: 'p2', title: '仅本地', category: '其他', content: 'x', updatedAt: 300, deleted: true }
  ];
  const merged = mergePrompts(local, remote, now);
  const byId = Object.fromEntries(merged.map(p => [p.id, p]));
  assert.equal(byId.p1.title, '新标题');
  assert.equal(byId.p1.category, 'LLM 提示词');
  assert.equal(byId.p2.deleted, true);
  assert.ok(byId.p3);
});

test('prunePrompts 清理超过 30 天的删除墓碑', () => {
  const now = 100_000_000_000;
  const out = prunePrompts([
    { id: 'old', title: 'x', content: '', updatedAt: now - PROMPT_TOMBSTONE_MAX_AGE_MS - 1, deleted: true },
    { id: 'fresh', title: 'y', content: '', updatedAt: now - 1000, deleted: true },
    { id: 'act', title: 'z', content: '', updatedAt: now - PROMPT_TOMBSTONE_MAX_AGE_MS - 1, deleted: false }
  ], now);
  assert.deepEqual(out.map(p => p.id).sort(), ['act', 'fresh']);
});

test('buildGistFilesPayload 包含 prompts 字段', () => {
  const files = buildGistFilesPayload({
    rawBms: [], spaceGroups: {}, todos: [], prompts: [{ id: 'p1', title: 'T', category: '其他', content: 'C', updatedAt: 1, deleted: false }],
    memo: '', tombstones: {}, nowTs: 5000, settings: { customLogo: '' }
  });
  const main = JSON.parse(files['personal_workspace_sync.json'].content);
  assert.equal(main.prompts.length, 1);
  assert.equal(main.prompts[0].title, 'T');
});
