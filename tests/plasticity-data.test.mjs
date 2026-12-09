// Plasticity built-ins: every archetype is already valid in the LLM schema (nothing dropped or
// changed by the validator), carries its honesty fields, and the no-key picker is small and safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLX_ARCHETYPES, PLX_PLAIN_NAMES, plxLocalPick } from '../src/data/plasticity-examples.js';
import { pllValidateScenario, PLL_MAX_PLAIN } from '../src/llm/plasticity-llm.js';
import { REGIONS } from '../src/data/regions.js';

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
  for (const a of PLX_ARCHETYPES) assert.ok(a.sure_plain && a.sure_plain.length > 20, a.id + ' needs a plain "how sure" text');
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
  assert.match(c.title, /^Example: /);
  c.links[0].w0 = 0.99; c.stages.length = 0;
  assert.notEqual(PLX_ARCHETYPES[1].links[0].w0, 0.99);
  assert.ok(PLX_ARCHETYPES[1].stages.length > 0);
});

// The default (plain) level must be readable by someone who knows only "brain cells connect, and
// connections get stronger with use": no abbreviations, no science region names, short.
const PLX_JARGON = /\b(LTP|LTD|FFA|M1|S1|V1|A1|PFC|dlPFC|potentiation|depression|consolidation|synap\w*|cortical|cortex|hippocamp\w*|cerebell\w*|striat\w*|dopamine|Wernicke\w*|three-factor|climbing|vesicle\w*|receptor\w*|neurotransmitter\w*)\b/i;

test('plain level of every built-in story: no jargon, short sentences; the detail level keeps the terms', () => {
  for (const a of PLX_ARCHETYPES) {
    const plain = [a.hook, a.takeaway, a.sure_plain, ...a.links.map((l) => l.role), ...a.stages.flatMap((s) => [s.label, s.plain])];
    for (const t of plain) {
      assert.ok(typeof t === 'string' && t.length > 0, `${a.id}: empty plain text`);
      assert.ok(!PLX_JARGON.test(t), `${a.id}: jargon in plain text: ${t}`);
      assert.ok(!/[()]/.test(t) || t === a.sure_plain, `${a.id}: brackets in plain text: ${t}`);
    }
    for (const s of a.stages) {
      assert.ok(s.plain.length <= PLL_MAX_PLAIN, `${a.id}/${s.label}: plain is ${s.plain.length} chars`);
      assert.ok(s.plain.split(/\s+/).length <= 30, `${a.id}/${s.label}: plain over 30 words`);
      assert.ok(s.label.split(/\s+/).length <= 5, `${a.id}/${s.label}: label over 5 words`);
      assert.ok(s.text && s.text !== s.plain, `${a.id}/${s.label}: needs a separate detail text`);
    }
    assert.ok(a.hook.length <= 90 && a.takeaway.split(/\s+/).length <= 22, a.id);
    assert.ok(a.takeaway_detail && a.takeaway_detail.length > 20, a.id);
  }
  // the detail level still names the science (honesty, and for the curious)
  const detail = PLX_ARCHETYPES.flatMap((a) => a.stages.map((s) => s.text)).join(' ');
  for (const term of ['hippocampus', 'LTP', 'LTD', 'dopamine', 'cerebellum', 'consolidation']) assert.ok(detail.includes(term), 'detail lost ' + term);
});

test('the bike story teaches one idea per step: its first step has a single change', () => {
  const bike = PLX_ARCHETYPES.find((a) => a.id === 'bike');
  assert.equal(bike.stages[0].changes.length, 1);
  assert.equal(bike.stages[0].changes[0].dir, 'down', 'weakening is learning too');
  for (const a of PLX_ARCHETYPES) assert.ok(a.stages.every((s) => s.changes.length <= 2), a.id);
});

test('every region has a short plain name, and none is an abbreviation', () => {
  for (const r of REGIONS) {
    const n = PLX_PLAIN_NAMES[r.id];
    assert.ok(typeof n === 'string' && n.length >= 4 && n.length <= 28, `${r.id}: ${n}`);
    assert.ok(!PLX_JARGON.test(n), `${r.id}: jargon in plain name ${n}`);
  }
  assert.equal(Object.keys(PLX_PLAIN_NAMES).length, REGIONS.length);
});
