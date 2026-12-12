// Plasticity pacing and pages: the reader sets the pace. One page per stage, the before/after weights
// of the whole stage, autoplay holds a page for its reading time (never less than 6 s).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLP_PACE, plpPages, plpHoldSeconds, plpWords, plpFill, plpDir, plpPageSeconds } from '../src/learn/plasticity-pace.js';
import { plmSimulate } from '../src/learn/plasticity-model.js';
import { pllValidateScenario } from '../src/llm/plasticity-llm.js';
import { PLX_ARCHETYPES } from '../src/data/plasticity-examples.js';

const arche = (id) => pllValidateScenario(PLX_ARCHETYPES.find((a) => a.id === id));

test('a page animation is slow enough to watch (about 4 s) and autoplay waits for reading time', () => {
  const s = plpPageSeconds(false);
  assert.ok(s >= 3.5 && s <= 5, `page animation ${s}s`);
  assert.ok(PLP_PACE.grow >= 1.5, 'a change takes at least 1.5 s to happen');
  assert.ok(plpPageSeconds(true) <= 1, 'reduced motion is a short cross-fade');
  assert.equal(plpHoldSeconds(0), 6);
  assert.equal(plpHoldSeconds(10), 6);
  assert.equal(plpHoldSeconds(30), 12, '30 words at 2.5 words/s');
  assert.equal(plpHoldSeconds(NaN), 6);
  assert.equal(plpWords('  The face  and the name. '), 5);
  assert.equal(plpWords(null), 0);
});

test('pages: one per stage, weights before/after the whole stage, chained, with the actual direction', () => {
  for (const id of ['name', 'bike', 'bell']) {
    const scen = arche(id);
    const sim = plmSimulate(scen, {});
    const pages = plpPages(scen, sim);
    assert.equal(pages.length, scen.stages.length, id);
    assert.deepEqual(pages[0].before, scen.links.map((l) => l.w0));
    for (let i = 1; i < pages.length; i++) assert.deepEqual(pages[i].before, pages[i - 1].after, `${id}: page ${i} starts where ${i - 1} ended`);
    assert.deepEqual(pages[pages.length - 1].after, sim.final);
    assert.equal(pages.reduce((n, p) => n + p.rounds, 0), sim.rounds.length);
    for (const p of pages) for (const c of p.changes) {
      assert.equal(c.delta, c.after - c.before);
      assert.equal(c.dir, plpDir(c.delta));
      if (!c.blocked) assert.equal(c.dir, c.want, `${id}: a change went the wrong way`);
    }
  }
});

test('pages: a lesion or no dopamine marks the change blocked and it does not move', () => {
  const name = arche('name');
  const p = plpPages(name, plmSimulate(name, { lesions: ['hippocampus'] }));
  assert.ok(p[0].changes.every((c) => c.blocked && c.dir === 'none'));
  const bike = arche('bike');
  const q = plpPages(bike, plmSimulate(bike, { modulators: { dopamine: 0 } }));
  const da = q[1].changes.find((c) => c.mech === 'dopamine_gated');
  assert.ok(da.blocked && da.dir === 'none');
  assert.deepEqual(plpPages(null, null), []);
  assert.deepEqual(plpPages(name, { rounds: 'x' }), []);
});

test('bar fill and direction helpers', () => {
  assert.equal(plpFill(0), 3);
  assert.equal(plpFill(0.456), 46);
  assert.equal(plpFill(2), 100);
  assert.equal(plpFill('x'), 3);
  assert.equal(plpDir(0.01), 'up');
  assert.equal(plpDir(-0.01), 'down');
  assert.equal(plpDir(0.001), 'none');
  assert.equal(plpDir(NaN), 'none');
});
