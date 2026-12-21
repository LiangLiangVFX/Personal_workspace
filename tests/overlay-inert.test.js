import test from 'node:test';
import assert from 'node:assert/strict';

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cs) => cs.forEach(c => set.add(c)),
    remove: (...cs) => cs.forEach(c => set.delete(c)),
    contains: c => set.has(c),
    toggle: (c, force) => {
      const next = force === undefined ? !set.has(c) : !!force;
      if (next) set.add(c);
      else set.delete(c);
      return next;
    }
  };
}

function createOverlay(hidden) {
  const attrs = {};
  return {
    classList: createClassList(hidden ? ['modal-backdrop', 'hidden'] : ['modal-backdrop']),
    inert: false,
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    contains() { return false; }
  };
}

const overlays = [createOverlay(true), createOverlay(false)];
const body = { nodeType: 1 };
const observerCalls = [];
const observerInstances = [];

class FakeMutationObserver {
  constructor(callback) {
    this.callback = callback;
    this.observations = [];
    observerInstances.push(this);
  }
  observe(target, options) {
    this.observations.push({ target, options });
    observerCalls.push({ target, options });
  }
  disconnect() {}
}

globalThis.MutationObserver = FakeMutationObserver;
globalThis.window = {
  WS_DEFAULT_DATA: {},
  matchMedia: () => ({ matches: false }),
  addEventListener() {},
  removeEventListener() {},
  open() {}
};
globalThis.document = {
  documentElement: { classList: createClassList() },
  body,
  activeElement: null,
  getElementById: () => null,
  querySelectorAll: selector => (selector.includes('.modal-backdrop') ? overlays : []),
  addEventListener() {}
};
globalThis.localStorage = { getItem: () => null, setItem() {} };

const { bindOverlayInert } = await import('../js/app/ui-utils.js');

test('bindOverlayInert 仅监听已知浮层节点 class 变化，幂等且同步 inert', () => {
  bindOverlayInert();
  assert.equal(observerInstances.length, 1);
  assert.equal(overlays[0].inert, true);
  assert.equal(overlays[0].getAttribute('inert'), '');
  assert.equal(overlays[1].inert, false);
  assert.equal(overlays[1].getAttribute('inert'), null);

  assert.equal(observerCalls.length, 2, '应为每个浮层根节点单独挂载观察');
  for (const call of observerCalls) {
    assert.notEqual(call.target, body, '不得在 document.body 上挂全局观察器');
    assert.equal(call.options.attributes, true);
    assert.deepEqual(call.options.attributeFilter, ['class']);
    assert.equal(call.options.childList, undefined, '不得监听 childList');
    assert.equal(call.options.subtree, undefined, '不得监听 subtree');
  }

  // 重复调用幂等，不重复 observe
  bindOverlayInert();
  assert.equal(observerCalls.length, 2);

  // 显示 → 移除 inert
  overlays[0].classList.remove('hidden');
  observerInstances[0].callback([{ type: 'attributes', target: overlays[0] }]);
  assert.equal(overlays[0].inert, false);
  assert.equal(overlays[0].getAttribute('inert'), null);

  // 隐藏 → 立即 inert
  overlays[0].classList.add('hidden');
  observerInstances[0].callback([{ type: 'attributes', target: overlays[0] }]);
  assert.equal(overlays[0].inert, true);
  assert.equal(overlays[0].getAttribute('inert'), '');
});
