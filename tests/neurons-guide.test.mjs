// Neurons guide (simple-first step 11): the pure parts of src/modes/neurons-guide.js, plus a few
// source checks on how neurons-ui.js uses them (it needs a DOM and three.js, so it is read, not run).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  nsgParseLevel, nsgLoadLevel, nsgSaveLevel, nsgStepBy, nsgDim, nsgRowAt, nsgCard,
  NSG_LEVEL_KEY, NSG_COUNT, NSG_DIM, NSG_TOY,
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
    assert.equal(html.includes('id="nsg-next"'), n < NSG_COUNT, `Next on step ${n}`);
    assert.equal(html.includes('id="nsg-again"'), n === NSG_COUNT, 'the last step offers Start over');
    assert.ok(html.includes('‹ Back') || n === 1);
    assert.ok(html.includes('Next ›') || n === NSG_COUNT);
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
  assert.ok(c4.includes('Point at a row') && nsgCard(4, S({ touch: true })).html.includes('Tap a row'), 'a phone is told to tap');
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
