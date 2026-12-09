// Plasticity weight model: exact spot check, bounds, monotonicity, determinism, simultaneous updates,
// and the two demonstrations the mode is built around (the H.M. dissociation and the three-factor rule).
import test from 'node:test';
import assert from 'node:assert/strict';
import { plmSimulate, PLM_DEFAULTS } from '../src/learn/plasticity-model.js';
import { pllValidateScenario } from '../src/llm/plasticity-llm.js';
import { PLX_ARCHETYPES } from '../src/data/plasticity-examples.js';
import { REGIONS } from '../src/data/regions.js';

const arche = (id) => pllValidateScenario(PLX_ARCHETYPES.find((a) => a.id === id));
const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('spot check: w0 0.2, a 0.6, g 1 → 0.344, 0.46208, 0.55891 over three up rounds', () => {
  const sc = { links: [{ id: 'L1', from: 'ffa', to: 'wernicke', w0: 0.2 }],
    stages: [{ repeats: 3, sleep: false, changes: [{ link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.6 }] }] };
  const r = plmSimulate(sc, {});
  const w = r.rounds.map((x) => x.weights[0]);
  assert.ok(close(w[0], 0.344), String(w[0]));
  assert.ok(close(w[1], 0.46208), String(w[1]));
  assert.ok(close(w[2], 0.5589056, 1e-6), String(w[2]));
  assert.equal(w[2].toFixed(5), '0.55891');
});

function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 0xffffffff; }; }
const IDS = REGIONS.map((r) => r.id);
const MECHS = ['hebbian_ltp', 'ltd', 'dopamine_gated', 'error_driven', 'replay_consolidation'];

function randomScenario(R) {
  const pick = (a) => a[Math.floor(R() * a.length)];
  const lines = [];
  const nL = 1 + Math.floor(R() * 6);
  for (let i = 0; i < nL; i++) lines.push({ t: 'link', id: 'L' + (i + 1), from: pick(IDS), to: pick(IDS), w0: R() * 0.7 });
  const nS = 1 + Math.floor(R() * 6);
  for (let i = 0; i < nS; i++) {
    const ch = [];
    for (let j = 0; j < 1 + Math.floor(R() * 3); j++) ch.push({ link: 'L' + (1 + Math.floor(R() * nL)), dir: R() < 0.5 ? 'up' : 'down', mech: pick(MECHS), amount: R() });
    lines.push({ t: 'stage', repeats: 1 + Math.floor(R() * 4), sleep: R() < 0.3, changes: ch });
  }
  return pllValidateScenario(lines);
}

test('200 random scenarios × random modulators/lesions: bounds, monotone per direction, P in [0,1], determinism', () => {
  const R = rng(777);
  let ran = 0;
  for (let i = 0; i < 200; i++) {
    const sc = randomScenario(R);
    if (!sc.ok) continue;
    const ctx = { modulators: { dopamine: R(), cortisol: R() }, lesions: R() < 0.4 ? [IDS[Math.floor(R() * IDS.length)]] : [] };
    const a = plmSimulate(sc, ctx);
    const b = plmSimulate(sc, ctx);
    assert.deepEqual(a, b, 'determinism');
    // which directions touch each link
    const dirs = sc.links.map(() => new Set());
    sc.stages.forEach((s) => s.changes.forEach((c) => dirs[sc.links.findIndex((l) => l.id === c.link)].add(c.dir)));
    let prev = a.w0.slice();
    for (const r of a.rounds) {
      assert.ok(r.P >= 0 && r.P <= 1);
      r.weights.forEach((w, k) => {
        assert.ok(w >= PLM_DEFAULTS.wMin - 1e-12 && w <= 1 + 1e-12, 'bounded');
        if (dirs[k].size === 1 && dirs[k].has('up')) assert.ok(w >= prev[k] - 1e-12, 'up-only never falls');
        if (dirs[k].size === 1 && dirs[k].has('down')) assert.ok(w <= prev[k] + 1e-12, 'down-only never rises');
      });
      for (const k of a.blocked) assert.equal(r.deltas[k], 0, 'blocked link never changes');
      prev = r.weights;
    }
    ran++;
  }
  assert.ok(ran > 100, 'enough valid scenarios: ' + ran);
});

test('simultaneous update: two changes on one link in one round are both computed from the pre-round weight', () => {
  const sc = { links: [{ id: 'L1', from: 'v1', to: 'v4', w0: 0.2 }],
    stages: [{ repeats: 1, changes: [{ link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.5 }, { link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.5 }] }] };
  const r = plmSimulate(sc, {});
  const one = 0.3 * 0.5 * (1 - 0.2);
  assert.ok(close(r.rounds[0].weights[0], 0.2 + 2 * one));
});

test('H.M. dissociation: hippocampus lesion blocks the "name" story, leaves "bike" untouched', () => {
  const name = arche('name');
  const les = plmSimulate(name, { lesions: ['hippocampus'] });
  const sleepStage = name.stages.findIndex((s) => s.sleep);
  for (const r of les.rounds) {
    if (r.stage <= sleepStage) assert.equal(r.P, 0, 'no learning while the hippocampus is needed');
    for (const c of r.changes) if (c.mech === 'replay_consolidation') assert.equal(c.g, 0);
  }
  // the hippocampal links never move
  for (const k of les.blocked) assert.equal(les.final[k], les.w0[k]);
  // only the slow cortex-to-cortex strengthening of the last stage remains: far below the intact run
  const intact = plmSimulate(name, {});
  assert.ok(les.rounds.at(-1).P < intact.rounds.at(-1).P / 5);
  const bike = arche('bike');
  assert.deepEqual(plmSimulate(bike, { lesions: ['hippocampus'] }).rounds, plmSimulate(bike, {}).rounds);
});

test('three-factor rule: dopamine 0 → no dopamine-gated change; monotone in dopamine; gain capped; VTA+SN lesion → zero', () => {
  const bell = arche('bell');
  const zero = plmSimulate(bell, { modulators: { dopamine: 0 } });
  for (const r of zero.rounds) for (const c of r.changes) if (c.mech === 'dopamine_gated') assert.equal(c.g, 0);
  assert.equal(zero.rounds[2].P, 0, 'nothing sticks through the first stage');
  let prev = -1;
  for (let d = 0; d <= 1.0001; d += 0.1) {
    const f = plmSimulate(bell, { modulators: { dopamine: d } }).final[1];   // L2: dopamine-gated, up only
    assert.ok(f >= prev - 1e-12); prev = f;
  }
  const hi = plmSimulate(bell, { modulators: { dopamine: 1 } });
  for (const r of hi.rounds) for (const c of r.changes) if (c.mech === 'dopamine_gated') assert.ok(c.g <= 1.6 + 1e-12);
  const noSrc = plmSimulate(bell, { lesions: ['vta', 'substantia_nigra'], modulators: { dopamine: 1 } });
  for (const r of noSrc.rounds) for (const c of r.changes) if (c.mech === 'dopamine_gated') assert.equal(c.g, 0);
  const half = plmSimulate(bell, { lesions: ['substantia_nigra'], modulators: { dopamine: 0.5 } });
  assert.ok(close(half.rounds[0].changes[0].g, 1));
});

test('cortisol 0.8 shrinks hippocampal LTP but not other links', () => {
  const name = arche('name');
  const calm = plmSimulate(name, { modulators: { cortisol: 0.2 } });
  const stress = plmSimulate(name, { modulators: { cortisol: 0.8 } });
  assert.ok(stress.rounds[0].weights[0] < calm.rounds[0].weights[0], 'ffa→hippocampus LTP smaller');
  const bike = arche('bike');
  assert.deepEqual(plmSimulate(bike, { modulators: { cortisol: 0.8 } }).final, plmSimulate(bike, { modulators: { cortisol: 0.2 } }).final);
});

test('replay without sleep is impossible after validation; with sleep it needs an intact hippocampus', () => {
  const v = pllValidateScenario({ links: [{ id: 'L1', from: 'ffa', to: 'wernicke' }], stages: [{ sleep: false, changes: [{ link: 'L1', mech: 'replay_consolidation' }] }] });
  assert.equal(v.stages[0].sleep, true);
  assert.ok(plmSimulate(v, {}).final[0] > 0.2);
  assert.equal(plmSimulate(v, { lesions: ['hippocampus'] }).final[0], 0.2);
});

test('error-driven gate shrinks as performance improves', () => {
  // the bike story's first step ("Wobbles") is error-driven only; give it three rounds to watch the gate fall
  const bike = arche('bike');
  assert.ok(bike.stages[0].changes.every((c) => c.mech === 'error_driven'));
  bike.stages[0].repeats = 3;
  const r = plmSimulate(bike, {});
  const g = r.rounds.filter((x) => x.stage === 0).map((x) => x.changes.find((c) => c.mech === 'error_driven').g);
  assert.equal(g[0], 1);
  assert.ok(g[1] < g[0] && g[2] < g[1] && g[2] >= PLM_DEFAULTS.errFloor);
});

test('garbage input returns empty rounds and never throws', () => {
  for (const x of [null, undefined, {}, 'str', 42, [], { links: 'x', stages: [] }, { links: [{}], stages: [{ changes: [null] }] }]) {
    const r = plmSimulate(x, { lesions: 'nope', modulators: null });
    assert.ok(Array.isArray(r.rounds));
    assert.equal(r.rounds.length, 0);
  }
});
