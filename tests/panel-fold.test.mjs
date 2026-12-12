// The folded, remembered side panel (panels.js): a mode in the fold map opens folded, the reader's own
// open/fold is stored per mode on desktop only, every setSidePanel() re-reads it, and programmatic
// opens never write it. Runs the production-shaped bundle against small fake globals.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { bundleSource, fakeDocument, fakeStorage } from './helpers/full-bundle.mjs';

function scope(width = 1440) {
  const document = fakeDocument();
  const sandbox = {
    THREE: new Proxy({}, { get(t, k) { throw new Error(`THREE.${String(k)} touched at module load time`); } }),
    mergeVertices() {}, OrbitControls: null, EffectComposer: null, RenderPass: null, UnrealBloomPass: null, OutputPass: null,
    window: { innerWidth: width, innerHeight: 900, matchMedia: () => ({ matches: false }) },
    document, localStorage: fakeStorage(), fetch: undefined, location: undefined, performance: { now: () => 0 }, console,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bundleSource(), ctx, { filename: 'full-bundle.js' });
  const run = (code) => vm.runInContext(code, ctx);
  // record what the panel was asked to do instead of touching classes on the stub elements
  run('var __panel = []; var __realCollapse = setPanelCollapsed; setPanelCollapsed = function (on) { __panel.push(on ? "fold" : "open"); };');
  const enter = (id) => run(`appRef = { mode: { id: ${JSON.stringify(id)} }, scene: null }; setModeChrome(${JSON.stringify(id)}, appRef.mode); setSidePanel("x");`);
  const last = () => { const a = run('__panel'); return a[a.length - 1]; };
  return { ctx, run, enter, last };
}

test('a mode outside the fold map opens the panel on desktop, as before', () => {
  const s = scope();
  for (const id of ['plasticity', 'learn']) {
    s.enter(id);
    assert.equal(s.last(), 'open', id);
    s.run('setSidePanel("again")');
    assert.equal(s.last(), 'open', id + ' re-render');
    assert.equal(s.run('uiPanelHintHtml(' + JSON.stringify(id) + ')'), '', 'no hint for ' + id);
  }
  assert.equal(s.ctx.localStorage.getItem('cg.panel.plasticity'), null);
});

test('a folded mode opens folded, and the reader\'s choice is remembered and re-read', () => {
  const s = scope();
  s.run('UI_PANEL_FOLD.atlas = true;');
  s.enter('atlas');
  assert.equal(s.last(), 'fold', 'first visit: folded');
  assert.match(s.run('uiPanelHintHtml("atlas")'), /Your lists and controls are here\./);

  // a programmatic open (a hand-off) never writes the key, and a re-render keeps it open
  s.run('setPanelCollapsed(false);');
  assert.equal(s.ctx.localStorage.getItem('cg.panel.atlas'), null);
  s.run('__panel.length = 0; setSidePanel("re-render");');
  assert.equal(s.run('__panel.length'), 0, 'a re-render leaves the current state alone');

  // the reader opens it (☰ / card link): stored, and the hint is done
  s.run('uiPanelRemember(true);');
  assert.equal(s.ctx.localStorage.getItem('cg.panel.atlas'), 'open');
  assert.equal(s.run('uiPanelHintHtml("atlas")'), '');
  // a re-render (pick a part) and a fresh visit (reload / come back) both open it
  s.run('setSidePanel("re-render");');
  assert.equal(s.last(), 'open');
  s.enter('pathways'); s.enter('atlas');
  assert.equal(s.last(), 'open', 'coming back keeps it open');

  // the reader folds it with ‹: stored, and the next visit starts folded
  s.run('uiPanelRemember(false);');
  assert.equal(s.ctx.localStorage.getItem('cg.panel.atlas'), 'closed');
  s.enter('pathways'); s.enter('atlas');
  assert.equal(s.last(), 'fold');
});

test('on phones the choice is not stored, but the one-time hint still ends', () => {
  const s = scope(390);
  s.run('UI_PANEL_FOLD.atlas = true;');
  s.enter('atlas');
  assert.equal(s.run('__panel.length'), 0, 'narrow: setSidePanel never opens or folds the overlay');
  s.run('uiPanelRemember(true);');
  assert.equal(s.ctx.localStorage.getItem('cg.panel.atlas'), null);
  assert.equal(s.run('uiPanelHintHtml("atlas")'), '');
});

test('switching modes on a phone dismisses the old overlay without changing a desktop choice', () => {
  const s = scope(390);
  s.ctx.localStorage.setItem('cg.panel.atlas', 'open');
  s.enter('atlas');
  s.run('setPanelCollapsed(false)');
  s.enter('pathways');
  assert.equal(s.last(), 'fold');
  assert.equal(s.ctx.localStorage.getItem('cg.panel.atlas'), 'open');
});

test('remembering is a no-op for modes outside the fold map (Plasticity, Quiz)', () => {
  const s = scope();
  s.enter('plasticity');
  s.run('uiPanelRemember(true); uiPanelRemember(false);');
  s.enter('learn');
  s.run('uiPanelRemember(true);');
  assert.equal(s.ctx.localStorage.getItem('cg.panel.plasticity'), null);
  assert.equal(s.ctx.localStorage.getItem('cg.panel.learn'), null);
});

test('the fold map lists only modes whose card has a visible panel link, never Plasticity or Quiz', () => {
  const s = scope();
  const folded = JSON.parse(s.run('JSON.stringify(Object.keys(UI_PANEL_FOLD).sort())'));
  assert.deepEqual(folded, ['atlas', 'neurons', 'pathways', 'scenario']);
  assert.ok(!folded.includes('plasticity') && !folded.includes('learn'));
});

test('a folded panel leaves the Tab order (inert), and an open one comes back', () => {
  const s = scope();
  s.run('appRef = { mode: { id: "atlas" }, scene: null };');
  const side = s.ctx.document.getElementById('side-panel');
  s.run('__realCollapse(true);');
  assert.equal(side.inert, true, 'folded: inert');
  s.run('__realCollapse(false);');
  assert.equal(side.inert, false, 'open: back in the Tab order');
});

test('the panel hint is shown for one visit only, even if the panel is never opened', () => {
  const s = scope();
  s.enter('atlas');
  assert.match(s.run('uiPanelHintHtml("atlas")'), /Your lists and controls are here\./, 'first showing');
  assert.equal(s.ctx.localStorage.getItem('cg.panel.hint.atlas'), 'seen', 'stored as seen when first shown');
  assert.match(s.run('uiPanelHintHtml("atlas")'), /Your lists/, 'a re-render in the same visit keeps it');
  // a reload: same storage, fresh page
  s.run('uiPanelHintNow.clear();');
  assert.equal(s.run('uiPanelHintHtml("atlas")'), '', 'never repeated on a later visit');
});
