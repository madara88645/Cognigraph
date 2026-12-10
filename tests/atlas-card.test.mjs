// The Atlas region card, simple first (spec "One name, one sentence"): the first look carries only the
// everyday name, the plain sentence, the view line when the brain is cut or see-through, "Tell me more"
// and the reader's own state line. Runs the production-shaped bundle against small fake globals.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { bundleSource, fakeDocument, fakeStorage } from './helpers/full-bundle.mjs';

/** One bundle scope with a fake DOM; returns a runner and a helper that renders a card and reads it back. */
function scope() {
  const document = fakeDocument();
  const sandbox = {
    THREE: new Proxy({}, { get(t, k) { throw new Error(`THREE.${String(k)} touched at module load time`); } }),
    mergeVertices() {}, OrbitControls: null, EffectComposer: null, RenderPass: null, UnrealBloomPass: null, OutputPass: null,
    window: { innerWidth: 1440, innerHeight: 900, matchMedia: () => ({ matches: false }) },
    document, localStorage: fakeStorage(), fetch: undefined, location: undefined, performance: { now: () => 0 }, console,
    setTimeout: () => 0, clearTimeout: () => {},
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bundleSource(), ctx, { filename: 'full-bundle.js' });
  const run = (code) => vm.runInContext(code, ctx);
  run('var __app = { lesions: new Set(), selection: null, scene: { glass: 0, anatomy: "atlas" }, mode: AtlasMode };');
  const card = (id, setup = '') => {
    run(`${setup}; __app.selection = ${JSON.stringify(id)}; atlasRefreshCard(__app);`);
    return {
      title: document.getElementById('explain-title').textContent,
      body: document.getElementById('explain-body').innerHTML,
    };
  };
  return { run, card, document };
}

/** The visible text of an HTML string (tags out, entities back). */
function text(html) {
  return html.replace(/<\/?(span|strong|em)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}

test('the view line comes from what the scene does, not from region data', () => {
  const s = scope();
  assert.equal(s.run('atlasViewLine({ cut: false, glass: 0 })'), '');
  assert.equal(s.run('atlasViewLine({})'), '');
  assert.equal(s.run('atlasViewLine({ cut: "left", glass: 1 })'), 'Cut down the middle to show the inner wall.');
  assert.equal(s.run('atlasViewLine({ cut: null, glass: 0.9 })'), 'The outer layer is see-through so you can look inside.');
  assert.equal(s.run('atlasViewLine({ glass: 0.2 })'), '', 'a hint of glass is not "see-through"');
});

test('first look: everyday name, the plain sentence and "Tell me more"; nothing else', () => {
  const s = scope();
  const regions = s.run('REGIONS');
  for (const r of regions) {
    const c = s.card(r.id);
    const t = text(c.body);
    assert.equal(c.title, s.run(`atlasPlain(REGIONS.find((x) => x.id === ${JSON.stringify(r.id)}))`), r.id);
    assert.ok(t.startsWith(r.plain), `${r.id}: the sentence leads`);
    assert.equal(t, `${r.plain} Tell me more`, `${r.id}: nothing else on the first look`);
    assert.match(c.body, /aria-expanded="false"/);
    assert.doesNotMatch(c.body, /atlas-swatch|Simplified|Whole brain|details class="more"/, r.id);
    assert.ok(!t.includes(r.name), `${r.id}: no science name on the first look`);
  }
});

test('the view line shows on the first look when the brain is see-through or cut', () => {
  const s = scope();
  assert.match(text(s.card('hippocampus', '__app.scene.glass = 1').body), /The outer layer is see-through so you can look inside\./);
  assert.match(text(s.card('acc', '__app.scene.glass = 1; __app.scene.cut = "left"').body), /Cut down the middle to show the inner wall\./);
});

test('the state line stays on the card while it applies', () => {
  const s = scope();
  s.run('__app.lesions.add("v1")');
  assert.match(text(s.card('broca').body), /1 switched off · Switch all back on/);
  s.run('__app.lesions.clear(); atlasLesionMode = true');
  assert.match(text(s.card('broca').body), /Switching off is on: tap a part to see what breaks · Turn it off/);
});
