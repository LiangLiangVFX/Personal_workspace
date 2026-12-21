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

const root = { classList: createClassList(), animate: () => {} };
const themeBtn = {
  innerHTML: '',
  classList: createClassList(),
  offsetWidth: 0,
  getBoundingClientRect: () => ({ left: 10, top: 10, width: 20, height: 20 })
};

const transitions = [];
let activeTransition = null;
const makeAbortError = () => Object.assign(new Error('Transition was skipped'), { name: 'AbortError' });

globalThis.window = {
  WS_DEFAULT_DATA: {},
  matchMedia: () => ({ matches: false }),
  innerWidth: 1200,
  innerHeight: 800,
  addEventListener() {},
  removeEventListener() {},
  open() {}
};
globalThis.document = {
  documentElement: root,
  hidden: false,
  body: {},
  getElementById: id => (id === 'themeBtn' ? themeBtn : null),
  querySelectorAll: () => [],
  addEventListener() {},
  startViewTransition(cb) {
    if (activeTransition) activeTransition.abort();
    let resolveReady; let rejectReady; let resolveFinished; let rejectFinished;
    const ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
    const finished = new Promise((res, rej) => { resolveFinished = res; rejectFinished = rej; });
    const transition = {
      ready,
      finished,
      aborted: false,
      abort() {
        if (this.aborted) return;
        this.aborted = true;
        const err = makeAbortError();
        rejectReady(err);
        rejectFinished(err);
      },
      finish() {
        resolveReady();
        resolveFinished();
      }
    };
    activeTransition = transition;
    transitions.push(transition);
    try { cb(); } catch (err) { rejectReady(err); rejectFinished(err); }
    return transition;
  }
};
globalThis.localStorage = { getItem: () => null, setItem() {} };

const { toggleTheme } = await import('../js/app/ui-utils.js');

test('快速连点主题 5 次：旧过渡中止不提前摘除抑制类，结束后无残留且零 unhandledrejection', async () => {
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    root.classList.remove('theme-no-transition', 'theme-animating', 'dark');

    toggleTheme({ clientX: 100, clientY: 100 });
    assert.equal(transitions.length, 1);
    toggleTheme({ clientX: 100, clientY: 100 });
    assert.equal(transitions.length, 2);
    assert.equal(transitions[0].aborted, true, '第二次过渡应中止第一次');
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(root.classList.contains('theme-no-transition'), true, '被中止的旧过渡不得提前移除新过渡的抑制类');

    for (let i = 0; i < 3; i++) toggleTheme({ clientX: 100, clientY: 100 });
    assert.equal(transitions.length, 5);
    await Promise.resolve();
    assert.equal(root.classList.contains('theme-no-transition'), true);

    transitions[transitions.length - 1].finish();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(root.classList.contains('theme-no-transition'), false);
    assert.equal(root.classList.contains('theme-animating'), false);
    assert.equal(unhandled.length, 0, `不应出现未处理拒绝：${unhandled.map(String).join(' | ')}`);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});
