// Regression tests for the clarity-pass review: keyboard ownership (panels.js), the Plasticity "what if"
// experiment giving the shared dopamine level back, Scenario's hand-over of typed text, and the
// close-up's step-back. They run the production-shaped bundle (every file in one scope, like
// dist/index.html) against small fake globals.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { bundleSource, fakeDocument, fakeStorage } from './helpers/full-bundle.mjs';

function scope(extra = {}) {
  const document = fakeDocument();
  const sandbox = {
    THREE: new Proxy({}, { get(t, k) { throw new Error(`THREE.${String(k)} touched at module load time`); } }),
    mergeVertices() {}, OrbitControls: null, EffectComposer: null, RenderPass: null, UnrealBloomPass: null, OutputPass: null,
    window: { innerWidth: 1440, innerHeight: 900, matchMedia: () => ({ matches: false }) },
    document, localStorage: fakeStorage(), fetch: undefined, location: undefined, performance: { now: () => 0 }, console,
    ...extra,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bundleSource(), ctx, { filename: 'full-bundle.js' });
  return { ctx, run: (code) => vm.runInContext(code, ctx), document };
}

function keyEvent(key, target, prevented = false) {
  return { key, code: key === ' ' ? 'Space' : key, target, defaultPrevented: prevented, preventDefault() { this.defaultPrevented = true; } };
}
function target(tag, matches) {
  return { tagName: tag, closest: (sel) => (matches && sel.includes('button') ? {} : null) };
}

test('Space / Enter on a focused button go to the button, not to the mode shortcut', () => {
  const s = scope();
  const calls = [];
  s.ctx.__mode = { onKey(e) { calls.push(e.key); return true; } };
  s.run('appRef = { mode: __mode, scene: { resetView() {} } };');
  const onKey = s.run('onKey');
  onKey(keyEvent(' ', target('BUTTON', true)));
  onKey(keyEvent('Enter', target('BUTTON', true)));
  assert.deepEqual(calls, [], 'a focused button keeps Space and Enter');
  // already handled by the element's own keydown (a Pathways list item): the mode is not asked again
  onKey(keyEvent(' ', target('DIV', false), true));
  assert.deepEqual(calls, []);
  // nothing focused: the mode still gets its shortcut
  const e = keyEvent(' ', target('CANVAS', false));
  onKey(e);
  assert.deepEqual(calls, [' ']);
  assert.equal(e.defaultPrevented, true);
  // arrows on a focused button still reach the mode
  onKey(keyEvent('ArrowRight', target('BUTTON', true)));
  assert.deepEqual(calls, [' ', 'ArrowRight']);
});

test('switching mode closes the first-run card', () => {
  const s = scope();
  const w = s.document.getElementById('welcome');
  w.hidden = false;
  s.run('setModeChrome("atlas", { label: "Atlas" })');
  assert.equal(w.hidden, true, 'the start card must not stay over the next mode');
  assert.equal(s.ctx.localStorage.getItem('cg.welcome.v1'), 'done', 'leaving it by switching counts as seen');
});

test('leaving Plasticity gives the shared dopamine level back after the "no good surprise" experiment', () => {
  const s = scope();
  s.run(`
    plas.app = { modulators: { dopamine: 0, cortisol: 0.2 }, scene: null };
    plas.whatIf = { dopamine: 0.4 };
    plasWhatIfRestore();`);
  assert.equal(s.run('plas.app.modulators.dopamine'), 0.4);
  assert.equal(s.run('plas.whatIf'), null);
  // and exit() is what calls it
  assert.match(s.run('PlasticityMode.exit.toString()'), /plasWhatIfRestore\(\)/);
});

test('Scenario hands its typed text to Plasticity\'s "write your own" box', () => {
  const s = scope();
  s.run(`plas.app = { modulators: {}, lesions: new Set(), scene: null }; plas.view = 'start'; plas.ownOpen = false;`);
  assert.equal(s.run('plasPrefill("learning to juggle every day")'), true);
  assert.equal(s.run('plas.ownOpen'), true);
  assert.equal(s.run('plas.text'), 'learning to juggle every day');
  assert.match(s.run('plas.card.innerHTML'), /id="plas-input"[^>]*>learning to juggle every day</);
  assert.equal(s.run('plasPrefill("   ")'), false, 'empty text changes nothing');
  assert.match(s.run('scSendToLearning.toString()'), /plasPrefill\(/);
});

test('the close-up steps back through its words without undoing the picture', () => {
  const s = scope();
  s.run('plv.cu = { t: 9, step: 2, reach: 2, back: false }');
  assert.equal(s.run('plvCloseupPrev()'), 1);
  assert.equal(s.run('plvCloseupPrev()'), 0);
  assert.equal(s.run('plvCloseupPrev()'), 0, 'stays on the first step');
  assert.equal(s.run('plv.cu.t'), 9, 'the animation clock is not rewound');
  assert.equal(s.run('plvCloseupNext()'), 1);
  assert.equal(s.run('plvCloseupNext()'), 2);
  assert.equal(s.run('plv.cu.t'), 9);
  assert.equal(s.run('plvCloseupNext()'), 2, 'no step past the last');
  s.run('plv.cu = null');
});
