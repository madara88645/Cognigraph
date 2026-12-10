// Neurons guide (simple-first step 11): the pure parts of src/modes/neurons-guide.js, plus a few
// source checks on how neurons-ui.js uses them (it needs a DOM and three.js, so it is read, not run).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  nsgParseLevel, nsgLoadLevel, nsgSaveLevel, nsgStepBy, nsgDim, nsgRowAt, nsgCard, nsgBand, nsgChanged,
  NSG_LEVEL_KEY, NSG_COUNT, NSG_DIM, NSG_TOY, NSG_OWN_KEYS,
} from '../src/modes/neurons-guide.js';
import { NSIM_RANGES, NSIM_DEFAULTS } from '../src/modes/neurons-core.js';

const S = (over = {}) => ({
  pushR: NSIM_RANGES.I_bg, push: NSIM_DEFAULTS.I_bg,
  noiseR: NSIM_RANGES.noise, noise: NSIM_DEFAULTS.noise,
  pushHint: '', panelHint: '', show: '', lit: null, touch: false, ...over,
});
const words = (t) => t.trim().split(/\s+/).filter(Boolean).length;
const firstP = (html) => (html.match(/<p>([^<]*)<\/p>/) || [])[1] || '';

test('guide place: four steps or "all", stored under cg.neurons.level, anything odd starts at step 1', () => {
  assert.equal(NSG_COUNT, 4);
  assert.equal(NSG_LEVEL_KEY, 'cg.neurons.level');
  for (const n of [1, 2, 3, 4]) assert.equal(nsgParseLevel(String(n)), n);
  assert.equal(nsgParseLevel('all'), 'all');
  for (const bad of [null, undefined, '', '0', '5', '2.5', ' 2', 'All', 'x', '-1']) assert.equal(nsgParseLevel(bad), 1, String(bad));
  assert.equal(nsgStepBy(1, -1), 1, 'Back on step 1 stays');
  assert.equal(nsgStepBy(1, 1), 2);
  assert.equal(nsgStepBy(3, 1), 4);
  assert.equal(nsgStepBy(4, 1), 4, 'nothing past the last step');
  assert.equal(nsgStepBy('all', 1), 'all', 'All controls is not a step');
});

test('guide place survives a reload, and a storage error never throws', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  try {
    assert.equal(nsgLoadLevel(), 1, 'first visit: step 1');
    nsgSaveLevel(3);
    assert.equal(store.get('cg.neurons.level'), '3');
    assert.equal(nsgLoadLevel(), 3);
    nsgSaveLevel('all');
    assert.equal(nsgLoadLevel(), 'all');
    nsgSaveLevel(9);
    assert.equal(nsgLoadLevel(), 1, 'an impossible step is stored as step 1');
    globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    assert.equal(nsgLoadLevel(), 1);
    assert.doesNotThrow(() => nsgSaveLevel(2));
  } finally { delete globalThis.localStorage; }
});

test('step 2 dims only the other group; the record maps a row to its cell', () => {
  assert.deepEqual(nsgDim(''), { e: 1, i: 1 });
  assert.deepEqual(nsgDim('e'), { e: 1, i: NSG_DIM });
  assert.deepEqual(nsgDim('i'), { e: NSG_DIM, i: 1 });
  assert.ok(NSG_DIM > 0 && NSG_DIM < 0.5, 'dimmed, not gone');
  assert.equal(nsgRowAt(0, 150, 150), 0);
  assert.equal(nsgRowAt(149.9, 150, 150), 149);
  assert.equal(nsgRowAt(75, 150, 150), 75);
  assert.equal(nsgRowAt(-5, 150, 150), 0);
  assert.equal(nsgRowAt(999, 150, 150), 149);
  assert.equal(nsgRowAt(10, 0, 150), 0, 'a zero-height record does not divide by zero');
  assert.equal(nsgRowAt(NaN, 64, 150), 0);
});

test('every guide card: Step n of 4, Back/Next by hand, one sentence, the toy line, one named More', () => {
  for (let n = 1; n <= NSG_COUNT; n++) {
    const { title, html } = nsgCard(n, S());
    assert.ok(words(title) <= 8, `step ${n} title has 8 words or fewer: ${title}`);
    const sentence = firstP(html);
    assert.ok(sentence && words(sentence) <= 25, `step ${n} opens with one short sentence: ${sentence}`);
    assert.ok(html.includes(`Step ${n} of 4`), `step ${n} says where it is`);
    assert.equal(html.includes('id="nsg-back"'), n > 1, `Back on step ${n}`);
    assert.ok(html.includes('id="nsg-next"'), `Next keeps its place on step ${n}`);
    assert.equal(/id="nsg-next" aria-disabled="true"/.test(html), n === NSG_COUNT, 'Next is switched off only on the last step');
    assert.equal(html.includes('id="nsg-again"'), n === NSG_COUNT, 'the last step offers Start over');
    if (n === NSG_COUNT) {
      // a double click or a held Enter on Next at step 3 must not land on Start over at step 4
      const nav = html.slice(html.indexOf('id="nsg-nav"'), html.indexOf('</div>', html.indexOf('id="nsg-nav"')));
      assert.ok(!nav.includes('nsg-again'), 'Start over is not drawn in the Back / Next row');
    }
    assert.ok(html.includes('‹ Back') || n === 1);
    assert.ok(html.includes('Next ›'));
    assert.equal(html.split(NSG_TOY).length - 1, 1, `the toy-network line is visible on step ${n}`);
    assert.equal((html.match(/<details class="more">/g) || []).length, 1, `one fold on step ${n}`);
    assert.ok(/<summary>More: [^<]+<\/summary>/.test(html), 'the fold is named, never a bare More');
    assert.ok(html.includes('data-open-panel>All controls<'), 'All controls is one click away on every step');
    assert.ok(!/class="text-btn primary/.test(html), 'the thing to try is the one thing that stands out, not Next');
    assert.ok(!/autoplay|setTimeout/.test(html), 'nothing advances by itself');
  }
});

test('the steps carry the plan wording, and the explain texts moved into their More', () => {
  const c1 = nsgCard(1, S()).html, c2 = nsgCard(2, S()).html, c3 = nsgCard(3, S()).html, c4 = nsgCard(4, S()).html;
  assert.equal(nsgCard(1, S()).title, 'Each dot is a model brain cell');
  assert.ok(c1.includes('When a dot flashes, that cell just sent a signal.') && c1.includes('Push on the cells'));
  assert.ok(/id="ns-push"/.test(c1) && !/nsg-chatter/.test(c1), 'step 1: one slider');
  assert.ok(c1.includes('experimenter') && c1.includes('60%'), 'the Background drive explanation lives in step 1\'s More');
  assert.ok(c2.includes('Show:') && c2.includes('excite cells') && c2.includes('calm cells'));
  assert.ok(/Dale's law/.test(c2) && /80\/20/.test(c2) && /varies/.test(c2) && /excitatory/.test(c2) && /inhibitory/.test(c2) && /when<\/em> cells fire/.test(c2));
  assert.ok(c3.includes('Chatter from the rest of the brain') && /id="nsg-chatter" min="0" max="10" step="0.1" value="5"/.test(c3), 'step 3: the chatter slider is Noise');
  assert.ok(/id="ns-push"/.test(c3), 'step 3 keeps the push slider (turn both down)');
  assert.ok(c3.includes('stands in for') && c3.includes('leaves out'), 'noise stands in for inputs the model leaves out');
  assert.ok(!/firing out of step|running away|silent</.test(c3), 'no status word until the synchrony-aware helper exists');
  assert.ok(c4.includes('1 dot = 1 spike, last 3 s') && /stripe/.test(c4) && /fired together/.test(c4));
  assert.ok(c4.includes('Point at a row') && nsgCard(4, S({ touch: true })).html.includes('Tap the strip'), 'a phone is told to tap (the strip: a fingertip covers many rows)');
});

test('state the guide turned on is shown with its undo', () => {
  const none = nsgCard(2, S()).html;
  assert.ok(!none.includes('nsg-show-all') && /aria-pressed="false"/.test(none));
  const calm = nsgCard(2, S({ show: 'i' })).html;
  assert.ok(calm.includes('Only the calm cells are lit.') && calm.includes('id="nsg-show-all"'), 'dimmed: says so, with Show all cells');
  assert.ok(/id="nsg-show-i"\s+aria-pressed="true"/.test(calm));
  const pinned = nsgCard(4, S({ lit: { i: 4, exc: true, pinned: true } })).html;
  assert.ok(pinned.includes('Lit: cell 5, an excite cell.') && pinned.includes('id="nsg-unlit"'), 'a tapped cell can be cleared');
  const hover = nsgCard(4, S({ lit: { i: 140, exc: false, pinned: false } })).html;
  assert.ok(hover.includes('a calm cell') && !hover.includes('nsg-unlit'), 'hovering clears itself');
});

test('All controls card: no steps, and the way back into the guide', () => {
  const { title, html } = nsgCard('all', S());
  assert.equal(title, 'Each dot is a model brain cell');
  assert.ok(html.includes('id="nsg-restart"') && html.includes('Start the guide again'));
  assert.ok(!/Step \d of 4|nsg-next|nsg-back/.test(html));
  assert.ok(html.includes(NSG_TOY) && /id="ns-push"/.test(html));
});

test('neurons-ui.js wires the guide: remembered place, keys, undo on leave, hand-off skips the guide', () => {
  const ui = readFileSync(new URL('../src/modes/neurons-ui.js', import.meta.url), 'utf8');
  const exit = ui.slice(ui.indexOf('  exit(app) {'), ui.indexOf('  lateUpdate(dt, app)'));
  assert.ok(/nsClearStep\(\)/.test(exit), 'leaving the mode clears a dimmed group, a lit cell and the record');
  const clear = ui.slice(ui.indexOf('function nsClearStep'), ui.indexOf('function nsApplyStep'));
  assert.ok(/ns\.show = ''/.test(clear) && /nsSetLit\(-1/.test(clear) && /showNeuronPlots\(false\)/.test(clear));
  const go = ui.slice(ui.indexOf('function nsGo'), ui.indexOf('function nsChooseAll'));
  assert.ok(/nsgSaveLevel\(view\)/.test(go) && /nsApplyStep\(\)/.test(go), 'every step change is remembered and undoes the last step');
  const apply = ui.slice(ui.indexOf('export function nsApplyModulators'), ui.indexOf('/* ---------- mode ---------- */'));
  assert.ok(/nsChooseAll\(false, false\)/.test(apply), 'the Scenario hand-off lands in All controls without storing a choice');
  const key = ui.slice(ui.indexOf('  onKey(e) {'));
  assert.ok(/e\.key === ' '/.test(key) && /nsSetRunning\(!ns\.running\)/.test(key), 'Space still pauses');
  assert.ok(/ArrowRight/.test(key) && /ns\.view !== 'all'/.test(key), 'arrows step the guide, only while it is on the card');
  assert.ok(!/setTimeout|setInterval/.test(ui.slice(ui.indexOf('/* ---------- the guide'), ui.indexOf('function nsExplainMod'))), 'the guide never advances by itself');
});

test('the guide layout is undone on leave: taller card class, the record placed under the disc', () => {
  const ui = readFileSync(new URL('../src/modes/neurons-ui.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/30-neurons.css', import.meta.url), 'utf8');
  const clear = ui.slice(ui.indexOf('function nsClearStep'), ui.indexOf('function nsApplyStep'));
  assert.ok(/nsPlaceRecord\(null\)/.test(clear), 'leaving step 4 gives the plots their own place back');
  assert.ok(/toggle\('nsg-guide', ns\.view !== 'all'\)/.test(clear), 'the guide class follows the reader place');
  const exit = ui.slice(ui.indexOf('  exit(app) {'), ui.indexOf('  lateUpdate(dt, app)'));
  assert.ok(/classList\.remove\('nsg-guide'\)/.test(exit), 'no guide class outlives the mode');
  const place = ui.slice(ui.indexOf('function nsPlaceRecord'), ui.indexOf('function nsGo'));
  assert.ok(/box\.style\.left = ''; box\.style\.width = ''/.test(place), 'null clears the inline placement');
  assert.ok(/#app\.nsg-guide\[data-mode="neurons"\] #explain-panel/.test(css) && /#app\.nsg-record\[data-mode="neurons"\] #neuron-plots/.test(css));
});

test('review fixes: settings changed elsewhere are shown with their undo, sliders read out a word', () => {
  assert.deepEqual(nsgChanged({ ...NSIM_DEFAULTS }, NSIM_DEFAULTS), [], 'defaults: nothing to report');
  assert.deepEqual(nsgChanged({ ...NSIM_DEFAULTS, I_bg: 9, noise: 0, speed: 4 }, NSIM_DEFAULTS), [], 'the guide\'s own sliders and the speed do not count');
  assert.deepEqual(nsgChanged({ ...NSIM_DEFAULTS, gaba: 0.92, cortisol: 0.55 }, NSIM_DEFAULTS), ['gaba', 'cortisol']);
  assert.deepEqual(nsgChanged({ ...NSIM_DEFAULTS, presetE: 'IB', advanced: { a: 0.02, b: 0.2, c: -65, d: 8 } }, NSIM_DEFAULTS), ['presetE', 'advanced']);
  assert.deepEqual(NSG_OWN_KEYS, ['I_bg', 'noise', 'speed']);
  for (let n = 1; n <= NSG_COUNT; n++) {
    assert.ok(!nsgCard(n, S()).html.includes('nsg-reset-rest'), `step ${n}: no line while nothing is changed`);
    const html = nsgCard(n, S({ changed: true })).html;
    assert.ok(html.includes('Some settings in All controls are changed.') && html.includes('id="nsg-reset-rest"'), `step ${n}: changed settings are named, with Put them back`);
  }
  const R = NSIM_RANGES.I_bg;
  assert.equal(nsgBand(0, R), 'low'); assert.equal(nsgBand(NSIM_DEFAULTS.I_bg, R), 'low');
  assert.equal(nsgBand(5, R), 'medium'); assert.equal(nsgBand(10, R), 'high'); assert.equal(nsgBand(NaN, R), 'medium');
  assert.ok(/id="ns-push"[^>]*aria-valuetext="low"/.test(nsgCard(1, S()).html), 'the push slider reads out a word, not the hidden number');
  const all = nsgCard('all', S()).html;
  assert.ok(/rows are cells/.test(all) && /<em>v<\/em>/.test(all) && /<em>u<\/em>/.test(all), 'All controls keeps how to read the plots');
  assert.ok(!/from step 3/.test(all + nsgCard(1, S()).html), 'step 1 and All controls do not point at a step not seen yet');
  assert.ok(nsgCard(4, S()).html.includes('model time'), 'the 3 s are model time');
});

test('review fixes in neurons-ui.js: focus, keys, Pause, the record name, the toy line on explain cards', () => {
  const ui = readFileSync(new URL('../src/modes/neurons-ui.js', import.meta.url), 'utf8');
  const click = ui.slice(ui.indexOf('function nsCardClick'), ui.indexOf('function nsCardInput'));
  assert.ok(/'nsg-next': if \(t\.getAttribute\('aria-disabled'\) !== 'true'\)/.test(click), 'a switched-off Next does nothing');
  assert.ok(/'nsg-home': nsRenderCard\(\); nsFocus\(nsEl\('ns-push'\)\)/.test(click), 'Back to the cells focuses the push slider');
  const render = ui.slice(ui.indexOf('function nsRenderCard'), ui.indexOf('function nsPanelHint'));
  assert.ok(!/nsEl\('nsg-again'\)/.test(render), 'focus never falls onto Start over');
  const key = ui.slice(ui.indexOf('  onKey(e) {'));
  assert.ok(/!nsOverGuide\(\)/.test(key), 'arrows leave the guide alone while the drawer or the panel has them');
  assert.ok(/insertBefore\(el, card\)/.test(ui), 'Pause comes before the card in the Tab order');
  assert.ok(!/setAttribute\('aria-pressed'/.test(ui.slice(ui.indexOf('function nsSetRunning'), ui.indexOf('function nsPushInput'))), 'Pause says its state once (its label)');
  const back = ui.slice(ui.indexOf('function nsBackRow'), ui.indexOf('function nsExplainMod'));
  assert.ok(/NSG_TOY/.test(back), 'every All controls explanation card keeps the toy-network line');
  assert.ok(/label: 'Flash record'/.test(ui) && /nsRecordWords\(true\)/.test(ui.slice(ui.indexOf('function nsApplyStep'), ui.indexOf('function nsPlaceRecord'))), 'step 4 names the record in plain words');
  assert.ok(/nsRecordWords\(false\)/.test(ui.slice(ui.indexOf('function nsClearStep'), ui.indexOf('function nsApplyStep'))), 'leaving step 4 gives the record its science name back');
});
