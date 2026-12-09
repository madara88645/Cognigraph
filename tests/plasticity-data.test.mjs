// Plasticity built-ins: every archetype is already valid in the LLM schema (nothing dropped or
// changed by the validator), carries its honesty fields, and the no-key picker is small and safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLX_ARCHETYPES, plxLocalPick } from '../src/data/plasticity-examples.js';
import { pllValidateScenario } from '../src/llm/plasticity-llm.js';

test('each archetype passes the validator unchanged: nothing dropped, coerced or capped', () => {
  for (const a of PLX_ARCHETYPES) {
    const v = pllValidateScenario(a);
    assert.equal(v.ok, true, a.id);
    for (const [k, n] of Object.entries(v.dropped)) assert.equal(n, 0, `${a.id}: dropped.${k}=${n}`);
    assert.deepEqual(v.links, a.links.map((l) => ({ ...l, blocked: false })), a.id);
    assert.deepEqual(v.stages, a.stages, a.id);
    assert.equal(v.kind, a.kind);
    assert.equal(v.title, a.title);
    assert.equal(v.takeaway, a.takeaway);
    assert.equal(v.screened.flagged, false);
  }
});

test('honesty fields: evidence tier, reason and caveat', () => {
  for (const a of PLX_ARCHETYPES) {
    assert.ok(['human_direct', 'animal_inferred', 'estimated'].includes(a.evidence_tier), a.id);
    assert.ok(a.tier_reason && a.tier_reason.length > 20);
    assert.ok(a.caveat && a.caveat.length > 20);
  }
  assert.equal(PLX_ARCHETYPES.filter((a) => a.chip).length, 2, 'exactly two example chips');
});

test('plxLocalPick: deterministic keyword routing, safe on any input, returns a clone', () => {
  assert.equal(plxLocalPick('riding a bike').matchedTo, 'bike');
  assert.equal(plxLocalPick('my dog and the bell').matchedTo, 'bell');
  assert.equal(plxLocalPick('').matchedTo, 'name');
  assert.equal(plxLocalPick('phone number').matchedTo, 'name');
  assert.deepEqual(plxLocalPick('Piano scales'), plxLocalPick('Piano scales'));
  for (const t of ['Bisiklete binmeyi öğreniyorum', 'İSTANBUL ışık', 'Ünïcödé façade', null, undefined, 42, '🙂'.repeat(30)]) {
    assert.doesNotThrow(() => plxLocalPick(t));
  }
  const c = plxLocalPick('bike');
  assert.equal(c.source, 'local');
  assert.match(c.title, /^Template: /);
  c.links[0].w0 = 0.99; c.stages.length = 0;
  assert.notEqual(PLX_ARCHETYPES[1].links[0].w0, 0.99);
  assert.ok(PLX_ARCHETYPES[1].stages.length > 0);
});
