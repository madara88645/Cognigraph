// Turkish content tables (Phase 6, pass 2): regions, pathways, timing reasons, the glossary, the
// neuromodulator copy, presets and pitfalls. Every id is covered, only whitelisted fields are laid over
// the English data, arrays keep their length, the plain layer stays short and free of abbreviations, the
// typography is Turkish, hedges stay hedges, and the overlay leaves every field code reads untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REGIONS } from '../src/data/regions.js';
import { PATHWAYS } from '../src/data/pathways.js';
import { MODULATION } from '../src/data/modulation.js';
import { GLOSSARY } from '../src/data/glossary.js';
import { NEUROMOD_UI } from '../src/data/howitworks.js';
import { NEURON_PRESETS, NEUROMOD_DEFS, ACCURACY_PITFALLS } from '../src/data/neuro.js';
import { plgWrap } from '../src/learn/plasticity-graph.js';
import { I18N_FIELDS, I18N_NEVER, i18nModKey } from '../src/lib/i18n-data.js';
import { I18N_TRD_REGIONS, I18N_TRD_REGION_NAMES, I18N_TRD_PLAIN_NAMES, I18N_TRD_GROUPS, I18N_TRD_CONNECTIONS } from '../src/lib/i18n-tr-regions.js';
import { I18N_TRD_PATHWAYS, I18N_TRD_MODULATION } from '../src/lib/i18n-tr-pathways.js';
import { I18N_TRD_GLOSSARY } from '../src/lib/i18n-tr-glossary.js';
import { I18N_TRD_NEUROMOD_UI, I18N_TRD_NEURO_CONFIDENCE, I18N_TRD_PRESETS, I18N_TRD_PITFALLS, I18N_TRD_MODEL_NOTE } from '../src/lib/i18n-tr-how.js';
import { loadFullScope } from './helpers/full-bundle.mjs';

/** The same abbreviation list the English plain layer is held to (plain-words.test.mjs). */
const JARGON = /\b(V1|V4|MT|FFA|A1|S1|M1|PPC|dlPFC|vmPFC|OFC|ACC|STN|VTA|GPi|GPe|LGN|DBS|SSRI|ms)\b/;
/** De-accented spellings that betray a missing ç ğ ı ö ş ü. */
const DEACCENTED = /\b(icin|cok|degil|gore|guclu|ogren\w*|zayif|hucre\w*|ozel|onemli|olcul\w*|simdi|boyle|soyle|baslat\w*|goster\w*|degis\w*)\b/i;
const HEDGE_EN = /\b(estimated|probably|likely|thought|believed|inferred|debated|contested|approximate|roughly|suggest\w*|may|might|can|not established|open question|uncertain)\b/i;
const HEDGE_TR = /(tahmin|muhtemelen|olasılıkla|düşünülüyor|düşünülen|inanılıyor|çıkarsan|tartışma|yaklaşık|kabaca|olabilir|edebilir|abilir|ebilir|bilinmiyor|belirlenmemiş|açık bir soru|örnek|yalnızca|varsay)/i;

function strings(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
  return out;
}

function typo(where, s) {
  assert.ok(s.trim().length > 0, `${where}: empty`);
  assert.equal(s, s.trim(), `${where}: leading or trailing space`);
  assert.ok(!/ {2}/.test(s), `${where}: double space`);
  assert.ok(!/'\p{L}/u.test(s), `${where}: straight apostrophe before a suffix: ${s}`);
  assert.ok(!/"/.test(s), `${where}: straight double quote: ${s}`);
  const bad = s.match(DEACCENTED);
  assert.ok(!bad, `${where}: de-accented word: ${bad && bad[0]}`);
}

const ALL_TRD = { I18N_TRD_REGIONS, I18N_TRD_REGION_NAMES, I18N_TRD_PLAIN_NAMES, I18N_TRD_GROUPS, I18N_TRD_CONNECTIONS,
  I18N_TRD_PATHWAYS, I18N_TRD_MODULATION, I18N_TRD_GLOSSARY, I18N_TRD_NEUROMOD_UI, I18N_TRD_NEURO_CONFIDENCE,
  I18N_TRD_PRESETS, I18N_TRD_PITFALLS, I18N_TRD_MODEL_NOTE };

test('the Turkish data tables use Turkish typography throughout', () => {
  for (const [name, table] of Object.entries(ALL_TRD)) {
    strings(table).forEach((s, i) => typo(`${name}[${i}]`, s));
  }
});

test('regions: all 28 have a science name, a plain name, every whitelisted field and search words', () => {
  assert.equal(REGIONS.length, 28);
  for (const r of REGIONS) {
    const t = I18N_TRD_REGIONS[r.id];
    assert.ok(t, `${r.id}: no Turkish entry`);
    assert.ok(I18N_TRD_REGION_NAMES[r.id], `${r.id}: no Turkish science name`);
    assert.ok(I18N_TRD_PLAIN_NAMES[r.id], `${r.id}: no Turkish plain name`);
    assert.ok(typeof t.keywords === 'string' && t.keywords.length > 3, `${r.id}: no search words`);
    for (const f of I18N_FIELDS.REGIONS) {
      if (r[f] === undefined) continue;
      assert.ok(t[f] !== undefined, `${r.id}.${f}: missing`);
      if (Array.isArray(r[f])) assert.equal(t[f].length, r[f].length, `${r.id}.${f}: array length`);
      else assert.equal(typeof t[f], 'string', `${r.id}.${f}`);
    }
    for (const k of Object.keys(t)) assert.ok(I18N_FIELDS.REGIONS.includes(k) || k === 'keywords', `${r.id}: ${k} is not an overlay field`);
    assert.ok(t.plain.length >= 20 && t.plain.length <= 120, `${r.id}: plain is ${t.plain.length} chars`);
    assert.ok(t.lesion_plain.length >= 40 && t.lesion_plain.length <= 260, `${r.id}: lesion_plain is ${t.lesion_plain.length} chars`);
    assert.ok(!JARGON.test(t.plain), `${r.id}: plain uses an abbreviation: ${t.plain}`);
  }
  for (const g of new Set(REGIONS.map((r) => r.group))) assert.ok(I18N_TRD_GROUPS[g], `group "${g}" has no Turkish`);
  // abbreviations and Latin names read the same in Turkish
  const same = new Set(['V1', 'V4', 'MT/V5', 'A1', 'ACC', 'vmPFC/OFC', 'Striatum']);
  for (const c of new Set(REGIONS.flatMap((r) => r.key_connections || []))) assert.ok(I18N_TRD_CONNECTIONS[c] || same.has(c), `connection "${c}" has no Turkish`);
});

test('plain names fit the Plasticity diagram label (two lines at 110 px) and the Atlas list', () => {
  for (const [id, name] of Object.entries(I18N_TRD_PLAIN_NAMES)) {
    assert.ok(name.length >= 4 && name.length <= 28, `${id}: "${name}" is ${name.length} chars`);
    const w = plgWrap(name, 110, (s) => s.length * 7.4);
    assert.ok(w.fits && w.lines.length <= 2, `${id}: "${name}" wraps to ${w.lines.join(' | ')}`);
  }
  for (const [id, name] of Object.entries(I18N_TRD_REGION_NAMES)) {
    const short = name.replace(/\s*\(([^)]*)\)\s*$/, (m, inner) => (/[A-Z0-9]/.test(inner) ? m : ''));
    assert.ok(short.length <= 90, `${id}: science name too long`);
  }
});

test('pathways: all 8 moments, every step, same step count, plain layer short and plain', () => {
  assert.equal(PATHWAYS.length, 8);
  for (const p of PATHWAYS) {
    const t = I18N_TRD_PATHWAYS[p.id];
    assert.ok(t, `${p.id}: no Turkish entry`);
    for (const k of Object.keys(t)) assert.ok(I18N_FIELDS.PATHWAYS.includes(k) || k === 'steps', `${p.id}: ${k} is not an overlay field`);
    for (const f of I18N_FIELDS.PATHWAYS) if (p[f] !== undefined) assert.equal(typeof t[f], 'string', `${p.id}.${f}`);
    assert.equal(t.steps.length, p.steps.length, `${p.id}: step count`);
    assert.ok(t.caveat_plain.length >= 40 && t.caveat_plain.length <= 160, `${p.id}: caveat_plain is ${t.caveat_plain.length} chars`);
    assert.ok(t.accuracy_caveats.length > t.caveat_plain.length, `${p.id}: the full caveat must stay longer`);
    assert.ok(HEDGE_TR.test(t.caveat_plain) || !HEDGE_EN.test(p.caveat_plain), `${p.id}: caveat lost its hedge`);
    p.steps.forEach((s, i) => {
      const ts = t.steps[i];
      const where = `${p.id} step ${i + 1}`;
      for (const k of Object.keys(ts)) assert.ok(I18N_FIELDS.PATHWAY_STEPS.includes(k), `${where}: ${k} is not an overlay field`);
      for (const f of I18N_FIELDS.PATHWAY_STEPS) if (s[f] !== undefined) assert.equal(typeof ts[f], 'string', `${where}.${f}`);
      assert.ok(ts.plain.length >= 20 && ts.plain.length <= 150, `${where}: plain is ${ts.plain.length} chars`);
      assert.ok(!JARGON.test(ts.plain), `${where}: plain uses an abbreviation: ${ts.plain}`);
      if (HEDGE_EN.test(s.evidence_or_method || '')) assert.ok(HEDGE_TR.test(ts.evidence_or_method), `${where}: evidence lost its hedge`);
    });
  }
});

test('timing reasons: one Turkish sentence per MODULATION rule, and no stray keys', () => {
  const keys = new Set(MODULATION.map(i18nModKey));
  for (const k of keys) assert.ok(I18N_TRD_MODULATION[k], `${k}: no Turkish reason`);
  for (const k of Object.keys(I18N_TRD_MODULATION)) assert.ok(keys.has(k), `${k}: no such rule`);
});

test('glossary: all 51 terms, aliases long enough not to fire inside ordinary words', () => {
  assert.equal(GLOSSARY.length, 51);
  for (const g of GLOSSARY) {
    const t = I18N_TRD_GLOSSARY[g.term];
    assert.ok(t && t.term && t.plain_definition && t.plain_definition.length > 20, `${g.term}: missing or thin`);
    assert.ok(Array.isArray(t.aliases), `${g.term}: aliases must be a list`);
    for (const a of t.aliases) assert.ok(a.replace(/[^\p{L}]/gu, '').length >= 4, `${g.term}: alias "${a}" too short`);
  }
  assert.equal(Object.keys(I18N_TRD_GLOSSARY).length, GLOSSARY.length, 'no stray glossary entries');
});

test('neuromodulators, presets, pitfalls and the model note are all covered', () => {
  for (const m of NEUROMOD_UI) {
    const t = I18N_TRD_NEUROMOD_UI[m.key];
    assert.ok(t && t.name, `${m.key}: no Turkish`);
    for (const f of I18N_FIELDS.NEUROMOD_UI) assert.equal(typeof t[f], 'string', `${m.key}.${f}`);
    for (const k of Object.keys(t)) assert.ok(I18N_FIELDS.NEUROMOD_UI.includes(k) || k === 'name', `${m.key}: ${k} is not an overlay field`);
  }
  for (const d of NEUROMOD_DEFS) assert.ok(I18N_TRD_NEURO_CONFIDENCE[d.modulator], `${d.modulator}: no Turkish confidence`);
  for (const k of Object.keys(NEURON_PRESETS)) assert.ok(I18N_TRD_PRESETS[k] && I18N_TRD_PRESETS[k].name && I18N_TRD_PRESETS[k].note, `${k}: preset`);
  assert.equal(I18N_TRD_PITFALLS.length, ACCURACY_PITFALLS.length);
  assert.ok(I18N_TRD_MODEL_NOTE.length > 100 && !/Population/.test(I18N_TRD_MODEL_NOTE));
});

test('Turkish overlay in the bundle: display text changes, every field code reads stays English', () => {
  const s = loadFullScope(['i18nUse', 'i18nApplyData', 'REGIONS', 'PATHWAYS', 'MODULATION', 'NEUROMOD_UI', 'NEUROMOD_DEFS',
    'ACCURACY_PITFALLS', 'atlasGroupOf', 'neuroConfidenceBadge', 'i18nRegionName', 'i18nPlainName', 'i18nGlossary', 'GLOSSARY',
    'atlasMatchRegion', 'linkTerms']);
  const before = JSON.stringify(s.REGIONS.map((r) => I18N_NEVER.map((f) => r[f])));
  const groups = s.REGIONS.map((r) => s.atlasGroupOf(r));
  const badges = s.NEUROMOD_DEFS.map((d) => s.neuroConfidenceBadge(d.confidence).cls);
  const steps = s.PATHWAYS.map((p) => p.steps.map((st) => JSON.stringify(st.region_ids || st.regions || st.region || null)));
  s.i18nUse('tr');
  assert.ok(s.i18nApplyData() > 0);
  assert.equal(JSON.stringify(s.REGIONS.map((r) => I18N_NEVER.map((f) => r[f]))), before, 'a never-overlay field changed');
  assert.deepEqual(s.REGIONS.map((r) => s.atlasGroupOf(r)), groups);
  assert.deepEqual(s.NEUROMOD_DEFS.map((d) => s.neuroConfidenceBadge(d.confidence).cls), badges);
  assert.deepEqual(s.PATHWAYS.map((p) => p.steps.map((st) => JSON.stringify(st.region_ids || st.regions || st.region || null))), steps);
  const v1 = s.REGIONS.find((r) => r.id === 'v1');
  assert.equal(v1.plain, I18N_TRD_REGIONS.v1.plain);
  assert.equal(s.i18nRegionName(v1), 'Birincil görme korteksi (V1)');
  assert.equal(s.PATHWAYS.find((p) => p.id === 'recognize_face').steps[2].plain, I18N_TRD_PATHWAYS.recognize_face.steps[2].plain);
  assert.equal(s.ACCURACY_PITFALLS[0], I18N_TRD_PITFALLS[0]);
  assert.equal(s.NEUROMOD_UI[0].sim, I18N_TRD_NEUROMOD_UI.da.sim);
  assert.equal(s.NEUROMOD_UI[0].name, 'Dopamine', 'the name is shown through i18nModName, never overlaid');
  // the glossary keeps the English key, links Turkish forms with suffixes and the four i's as one letter
  const nr = s.i18nGlossary(s.GLOSSARY).find((g) => g.key === 'Neuron');
  assert.equal(nr.term, 'Nöron');
  const html = s.linkTerms('<p>Nöronların çoğu sinapslarla konuşur; İnsula değil.</p>');
  assert.match(html, /<span class="term" data-term="Neuron">Nöronların<\/span>/);
  assert.match(html, /<span class="term" data-term="Synapse">sinapslarla<\/span>/);
  // an abbreviation in capitals takes a suffix only after an apostrophe; plain words that start like it stay plain
  const caps = s.linkTerms('<p>Megafonla bağırdı. Remzi gabardin giydi. EEG’si düzdü.</p>');
  assert.ok(!/data-term="[^"]*">Megafonla/.test(caps), caps);
  assert.ok(!/data-term="[^"]*">gabardin/.test(caps), caps);
  assert.match(caps, />EEG’si<\/span>/);
});

test('Turkish overlay leaves English untouched when English is chosen', () => {
  const s = loadFullScope(['i18nApplyData', 'REGIONS', 'i18nGlossary', 'GLOSSARY', 'i18nRegionName']);
  const before = JSON.stringify(s.REGIONS);
  assert.equal(s.i18nApplyData(), 0);
  assert.equal(JSON.stringify(s.REGIONS), before);
  assert.equal(s.i18nGlossary(s.GLOSSARY), s.GLOSSARY);
  assert.equal(s.i18nRegionName(s.REGIONS[0]), s.REGIONS[0].name);
});
