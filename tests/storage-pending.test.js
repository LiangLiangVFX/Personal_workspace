import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { WS_DEFAULT_DATA: {}, open(){}, addEventListener(){}, removeEventListener(){} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener(){} };
const localStore = {};
globalThis.localStorage = {
  getItem: k => (k in localStore ? localStore[k] : null),
  setItem: (k, v) => { localStore[k] = v; }
};

const storage = await import('../js/app/storage.js');
const { KEYS } = await import('../js/shared/constants.js');

test('内部写入按写入键登记 pending，并在 storage.set 回调后经短宽限窗口释放', async () => {
  assert.equal(storage.isInternalWritePending(KEYS.bookmarks), false);
  const p = storage.writeStoreInternal({ [KEYS.bookmarks]: [{ id: 'b1' }], [KEYS.updatedAt]: 123 });
  await Promise.resolve();
  assert.equal(storage.isInternalWritePending(KEYS.bookmarks), true);
  assert.equal(storage.isInternalWritePending(KEYS.updatedAt), true);
  assert.equal(storage.isInternalWritePending(KEYS.memo), false, '未写入键不受影响');

  await p;
  assert.equal(storage.isInternalWritePending(KEYS.bookmarks), true, '宽限窗口内仍应视为内部写入');
  await new Promise(resolve => setTimeout(resolve, 90));
  assert.equal(storage.isInternalWritePending(KEYS.bookmarks), false);
  assert.equal(storage.isInternalWritePending(KEYS.updatedAt), false);
});
