// Everyday-words layer: Pathways steps, pathway caveats and region cards lead with a short plain line,
// the science wording stays under "More". These checks keep that layer complete and readable, and
// pin the two small pure helpers the calmer shell added (first-run card, Scenario chemistry line).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PATHWAYS } from '../src/data/pathways.js';
import { REGIONS } from '../src/data/regions.js';
import { welcomeSeen, WELCOME_KEY } from '../src/ui/welcome.js';
import { scChemLine } from '../src/modes/scenario.js';
import { LLM_BASELINE } from '../src/llm/classify-local.js';

// Abbreviations a newcomer would not know. The plain lines must not lean on them.
const JARGON = /\b(V1|V4|MT|FFA|A1|S1|M1|PPC|dlPFC|vmPFC|OFC|ACC|STN|VTA|GPi|GPe|LGN|DBS|SSRI|ms)\b/;

test('every pathway step has a plain line: present, short, no abbreviations', () => {
  for (const p of PATHWAYS) {
    for (const [i, s] of p.steps.entries()) {
      const where = `${p.id} step ${i + 1}`;
      assert.equal(typeof s.plain, 'string', `${where}: missing plain`);
      assert.ok(s.plain.length >= 20 && s.plain.length <= 150, `${where}: plain is ${s.plain.length} chars`);
      assert.ok(!JARGON.test(s.plain), `${where}: plain uses an abbreviation: ${s.plain}`);
      assert.ok(s.what_happens && s.what_happens.length > 20, `${where}: the science text must still be there`);
    }
  }
});

test('every pathway has a plain caveat next to the full one', () => {
  for (const p of PATHWAYS) {
    assert.equal(typeof p.caveat_plain, 'string', `${p.id}: missing caveat_plain`);
    assert.ok(p.caveat_plain.length >= 40 && p.caveat_plain.length <= 160, `${p.id}: caveat_plain is ${p.caveat_plain.length} chars`);
    assert.ok(p.accuracy_caveats.length > p.caveat_plain.length, `${p.id}: the full caveat must stay`);
  }
});

test('every region has a plain line and a plain damage line, and keeps the science text', () => {
  assert.equal(REGIONS.length, 28);
  for (const r of REGIONS) {
    assert.ok(typeof r.plain === 'string' && r.plain.length >= 20 && r.plain.length <= 120, `${r.id}: plain`);
    assert.ok(typeof r.lesion_plain === 'string' && r.lesion_plain.length >= 40 && r.lesion_plain.length <= 260, `${r.id}: lesion_plain`);
    assert.ok(!JARGON.test(r.plain), `${r.id}: plain uses an abbreviation: ${r.plain}`);
    assert.ok(r.one_liner && r.lesion_effects, `${r.id}: the science text must stay`);
  }
});

test('the first-run card is shown until it is dismissed, and never throws', () => {
  const store = (v) => ({ getItem: (k) => (k === WELCOME_KEY ? v : null) });
  assert.equal(WELCOME_KEY, 'cg.welcome.v1');
  assert.equal(welcomeSeen(store(null)), false);
  assert.equal(welcomeSeen(store('done')), true);
  // storage that throws (private mode) counts as seen: never trap someone behind the card
  assert.equal(welcomeSeen({ getItem: () => { throw new Error('denied'); } }), true);
});

test('the Scenario chemistry line names at most the two biggest moves, in plain words', () => {
  assert.equal(scChemLine({ ...LLM_BASELINE }), 'Brain chemistry: close to its usual level.');
  const line = scChemLine({ ...LLM_BASELINE, cortisol: 0.9, dopamine: 0.05, serotonin: 0.47 });
  assert.match(line, /^Brain chemistry: /);
  assert.match(line, /stress hormone higher than usual/);
  assert.ok(line.split(',').length <= 2, line);
  assert.ok(!/serotonin|cortisol/i.test(line), `science names leaked: ${line}`);
});
