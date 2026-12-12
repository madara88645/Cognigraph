import test from 'node:test';
import assert from 'node:assert/strict';
import { LAB_COLORS } from '../src/lab/stroop.js';
import { CUE_TEST, CUE_PRIMER, CUE_LESSONS, CUE_PAGES, cueStep, cueFit, cuePrediction, cueWordShare, cueBegin, cueAdvance } from '../src/learn/stroop-cues.js';
import { pwCuePage } from '../src/modes/pathways-cues.js';

function run(...sequence) {
  return sequence.reduce(cueAdvance, cueBegin());
}

test('the film card is held out and every training pair identifies one cue', () => {
  const cards = [CUE_TEST, ...CUE_PRIMER, ...CUE_LESSONS];
  assert.deepEqual(CUE_TEST, { word: 'red', ink: 'blue' });
  assert.equal(new Set(cards.map((c) => JSON.stringify(c))).size, cards.length);
  const allowed = new Set(LAB_COLORS.map((c) => c.id));
  for (const { word, ink } of cards) {
    assert.ok(allowed.has(word) && allowed.has(ink));
    assert.notEqual(word, ink);
  }
});

test('equal scores start at chance, the first word label moves both scores by 0.5', () => {
  const start = Object.freeze({ word: 0, ink: 0 });
  assert.equal(cueWordShare(start), 0.5);
  assert.equal(cuePrediction(start, CUE_TEST), null);
  assert.deepEqual(cueStep(start, CUE_PRIMER[0], 'green'), { word: 0.5, ink: -0.5 });
  const match = { word: 'red', ink: 'red' };
  assert.equal(cuePrediction(start, match), 'red');
  assert.equal(cueStep(start, match, 'red'), start);
  assert.equal(cueStep(start, CUE_PRIMER[0], 'blue'), start);
});

test('the same unseen red word in blue ink flips only after the second ink label', () => {
  const history = [0, 1, 2].map((n) => cueFit(n));
  assert.deepEqual(history.map((s) => Math.round(100 * cueWordShare(s))), [87, 54, 28]);
  assert.deepEqual(history.map((s) => cuePrediction(s, CUE_TEST)), ['red', 'red', 'blue']);
  assert.equal(cuePrediction(cueFit(2, 'word'), CUE_TEST), 'red');
  assert.deepEqual(cueFit(2), history.at(-1));
});

test('navigation never jumps over an answer, double taps cannot change a recorded choice', () => {
  assert.deepEqual(run('next', 'next', 'back', '?'), cueBegin());
  const a = run('green');
  assert.equal(cueAdvance(a, 'blue'), a);
  assert.deepEqual(cueAdvance(a, 'back'), cueBegin());
  const b = run('green', 'next', 'next', 'next');
  assert.equal(b.page, 'word');
  assert.deepEqual(cueAdvance(b, 'back'), a);
  assert.deepEqual(cueAdvance(cueAdvance(b, 'red'), 'back'), b);
  assert.match(pwCuePage(a).html, /GREEN.*BLUE/);
});

test('both tasks use the very same visible stimulus, and answers never affect model training', () => {
  const ink = pwCuePage(cueBegin());
  const word = pwCuePage(run('red', 'next'));
  for (const task of [ink, word]) {
    assert.match(task.html, /color:#6aa8ff[^>]*>RED</);
    assert.equal((task.html.match(/cue-answer"/g) || []).length, 4);
  }
  const correct = run('blue', 'next', 'red', ...Array(7).fill('next'));
  const wrong = run('red', 'next', 'green', ...Array(7).fill('next'));
  assert.equal(correct.page, 'retest');
  const beforeReport = (s) => pwCuePage(s).html.split('<details')[0];
  assert.equal(beforeReport(correct), beforeReport(wrong));
  assert.match(pwCuePage(correct).html, /<td>BLUE<.td><td>BLUE<.td>/);
  assert.match(pwCuePage(wrong).html, /<td>RED<.td><td>BLUE<.td>/);
  assert.match(pwCuePage(wrong).html, /<td>GREEN<.td><td>RED<.td>/);
  assert.match(pwCuePage(wrong).html, /Model picks BLUE/);
  const other = cueAdvance(wrong, 'word');
  assert.match(pwCuePage(other).html, /Model picks RED/);
  assert.deepEqual(cueAdvance(other, 'ink'), wrong);
  assert.deepEqual(cueAdvance(other, 'restart'), cueBegin());
  assert.deepEqual(cueAdvance(cueAdvance(other, 'back'), 'next'), wrong);
});

test('the three anatomy stops have no AI scores, no timing claim and keep lesions visible', () => {
  let state = run('blue', 'next', 'red', 'next');
  for (const ids of [['v1', 'v4'], ['acc'], ['dlpfc']]) {
    const page = pwCuePage(state);
    assert.deepEqual(page.regions, ids);
    assert.match(page.html, /not measured/);
    assert.doesNotMatch(page.html, /cue-scale| ms\b/);
    assert.match(pwCuePage(state, new Set(ids)).html, /switched off in Atlas/);
    state = cueAdvance(state, 'next');
  }
  for (const page of CUE_PAGES.slice(5)) {
    assert.equal(state.page, page);
    assert.equal(pwCuePage(state).regions, undefined);
    assert.match(pwCuePage(state).html, /cue-scale/);
    state = cueAdvance(state, 'next');
  }
});
