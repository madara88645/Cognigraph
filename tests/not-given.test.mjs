// A number the model left out is never shown as the model's own (issue #100, the v2 half of it).
// The validator fills it in so the app has something to draw, records that it did, and the card,
// the Ask record and the Neurons hand-off all read that record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateScenarioResult } from '../src/llm/openrouter.js';
import { LLM_BASELINE, LLM_MODULATORS, classifyLocal } from '../src/llm/classify-local.js';
import { scNotGiven, scMetaParts, scChemLine, scNotGivenLine, scGivenProfile } from '../src/modes/scenario.js';
import { askScenarioRecord } from '../src/llm/ask.js';
import { pllNewState, pllAcceptObject, pllFinish } from '../src/llm/plasticity-llm.js';

const STEP = { region_ids: ['v1'], approx_ms: 55, what_happens: 'Edges are picked out.', why_it_matters: 'First stop.' };
const FULL = { dopamine: 0.6, acetylcholine: 0.3, noradrenaline: 0.7, serotonin: 0.5, gaba: 0.5, cortisol: 0.2 };

test('a complete reply has nothing marked as filled in', () => {
  const r = validateScenarioResult({ title: 't', steps: [STEP], neuromodulators: FULL, intensity: 0.5, confidence: 0.5 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.defaulted, { intensity: false, confidence: false, neuromodulators: [] },
    'a model that really said 0.5 is not confused with one that said nothing');
  assert.deepEqual(scNotGiven(r), { intensity: false, confidence: false, mods: [] });
  assert.ok(scMetaParts(r).includes('confidence 0.50'));
  assert.ok(scMetaParts(r).includes('intensity 0.50'));
});

test('missing or unreadable numbers are filled in AND recorded', () => {
  const r = validateScenarioResult({
    steps: [STEP],
    neuromodulators: { dopamine: 0.9, serotonin: 'high', gaba: null, cortisol: '0.4' },
    confidence: 'fairly sure',
  });
  assert.equal(r.ok, true);
  assert.equal(r.intensity, 0.5, 'the filler is still there for code that needs a number');
  assert.equal(r.confidence, 0.5);
  assert.equal(r.neuromodulators.serotonin, LLM_BASELINE.serotonin);
  assert.equal(r.neuromodulators.cortisol, 0.4, 'a number sent as a string was given');
  assert.deepEqual(r.defaulted, {
    intensity: true, confidence: true,
    neuromodulators: ['acetylcholine', 'noradrenaline', 'serotonin', 'gaba'],
  });
});

test('out-of-range numbers are clamped, not counted as missing', () => {
  const r = validateScenarioResult({ steps: [STEP], neuromodulators: { ...FULL, dopamine: 9 }, intensity: 42, confidence: -1 });
  assert.equal(r.neuromodulators.dopamine, 1);
  assert.deepEqual(r.defaulted, { intensity: false, confidence: false, neuromodulators: [] });
});

test('the small print says "not given" instead of printing the filler', () => {
  const r = validateScenarioResult({ steps: [STEP], neuromodulators: FULL });
  const parts = scMetaParts(r);
  assert.ok(parts.includes('confidence not given'), parts.join(' | '));
  assert.ok(parts.includes('intensity not given'), parts.join(' | '));
  assert.ok(!parts.some((p) => /0\.50/.test(p)), 'no made-up 0.50 in the line');
});

test('the chemistry line does not call an empty reply "close to usual"', () => {
  const none = validateScenarioResult({ steps: [STEP] });
  assert.deepEqual(none.defaulted.neuromodulators, LLM_MODULATORS.slice());
  assert.equal(scChemLine(none.neuromodulators, scNotGiven(none).mods), 'Brain chemistry: the AI gave no numbers.');
  // some given: the line is built from the given ones, and a filled-in level can never show as "moved"
  const some = validateScenarioResult({ steps: [STEP], neuromodulators: { cortisol: 0.9 } });
  assert.equal(scChemLine(some.neuromodulators, scNotGiven(some).mods),
    'Brain chemistry: stress hormone higher than usual. The AI left some numbers out.');
  // the one given level is at rest: "close to its usual level" would rest on five fillers
  const flat = validateScenarioResult({ steps: [STEP], neuromodulators: { cortisol: LLM_BASELINE.cortisol } });
  assert.equal(scChemLine(flat.neuromodulators, scNotGiven(flat).mods),
    'Brain chemistry: the AI gave only some numbers, and those are close to usual.');
  assert.equal(scChemLine({ ...LLM_BASELINE }), 'Brain chemistry: close to its usual level.', 'unchanged for a full, resting profile');
});

test('built-in results give every number and are never marked', () => {
  const r = classifyLocal('I saw a friend in a crowd');
  assert.deepEqual(scNotGiven(r), { intensity: false, confidence: false, mods: [] });
  assert.deepEqual(scNotGiven(null), { intensity: false, confidence: false, mods: [] });
  assert.deepEqual(scNotGiven({ defaulted: { neuromodulators: ['gaba', 'nonsense', 'dopamine'] } }).mods, ['dopamine', 'gaba'],
    'unknown names are ignored and the order is the app\'s own');
});

test('the Ask record leaves out what the model did not give', () => {
  const r = validateScenarioResult({ title: 'Exam panic', steps: [STEP], neuromodulators: { cortisol: 0.8 } });
  const rec = askScenarioRecord(r);
  assert.deepEqual(rec.neuromodulators, { cortisol: 0.8 });
  assert.equal(rec.confidence, null);
  const full = askScenarioRecord(validateScenarioResult({ steps: [STEP], neuromodulators: FULL, confidence: 0.7 }));
  assert.equal(full.confidence, 0.7);
  assert.deepEqual(Object.keys(full.neuromodulators).sort(), LLM_MODULATORS.slice().sort());
});

test('Plasticity: a story with no confidence carries none, not 0.5', () => {
  const link = { t: 'link', id: 'a', from: 'v1', to: 'hippocampus', w0: 0.2, role: 'sight to memory' };
  const stage = { t: 'stage', label: 'First try', plain: 'You see it once.', text: 'The link is weak.', changes: [{ link: 'a', dir: 'up', mech: 'ltp', amount: 0.5 }] };
  const run = (meta) => { const st = pllNewState(); for (const o of [meta, link, stage]) pllAcceptObject(o, st); return pllFinish(st); };
  assert.equal(run({ t: 'meta', title: 'x', kind: 'fact' }).confidence, null);
  assert.equal(run({ t: 'meta', title: 'x', kind: 'fact', confidence: 'high' }).confidence, null);
  assert.equal(run({ t: 'meta', title: 'x', kind: 'fact', confidence: 0.55 }).confidence, 0.55);
  assert.equal(run({ t: 'meta', title: 'x', kind: 'fact', confidence: 7 }).confidence, 1, 'out of range is clamped, not dropped');
});

test('the note under the bars says what a missing bar means', () => {
  assert.equal(scNotGivenLine([]), '');
  assert.equal(scNotGivenLine(['acetylcholine', 'serotonin', 'gaba']), 'A row without a bar means the AI gave no number for it.');
  assert.equal(scNotGivenLine(LLM_MODULATORS.slice()), 'The AI gave no brain chemistry numbers. The ticks mark the usual level.');
});

test('only the levels the AI gave are handed to Neurons', () => {
  const some = validateScenarioResult({ steps: [STEP], neuromodulators: { dopamine: 0.27, cortisol: 0.9 } });
  assert.deepEqual(scGivenProfile(some), { dopamine: 0.27, cortisol: 0.9 }, 'no resting-level filler rides along');
  assert.deepEqual(scGivenProfile(validateScenarioResult({ steps: [STEP] })), {}, 'nothing given, nothing to send');
  const local = classifyLocal('I saw a friend in a crowd');
  assert.deepEqual(Object.keys(scGivenProfile(local)).sort(), LLM_MODULATORS.slice().sort(), 'built-in results send all six');
  assert.deepEqual(scGivenProfile(null), {});
});
