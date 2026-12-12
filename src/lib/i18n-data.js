// Language support, content data (Phase 6). The Turkish text of the content data (regions,
// pathways, stories, …) is laid over the English objects in place, once at boot, and only on the
// display fields listed in I18N_FIELDS. Fields that code compares or parses (a region's `name`,
// `group` and `key_connections`, a glossary `term`, NEUROMOD_DEFS `confidence`, any `modulator`)
// are never overwritten: they are translated where they are shown, through the lookups below.
// The data tables are named I18N_TRD_* (keyed by id); the I18N_TR_* tables are the string
// dictionary that i18nT reads. No top-level side effects.
import { i18nLang } from './i18n.js';
import { I18N_TRD_REGIONS, I18N_TRD_REGION_NAMES, I18N_TRD_PLAIN_NAMES, I18N_TRD_GROUPS, I18N_TRD_CONNECTIONS } from './i18n-tr-regions.js';
import { I18N_TRD_PATHWAYS, I18N_TRD_MODULATION } from './i18n-tr-pathways.js';
import { I18N_TRD_GLOSSARY } from './i18n-tr-glossary.js';
import { I18N_TRD_NEUROMOD_UI, I18N_TRD_NEURO_CONFIDENCE, I18N_TRD_PRESETS, I18N_TRD_PITFALLS, I18N_TRD_MODEL_NOTE } from './i18n-tr-how.js';
import { I18N_TRD_ARCHETYPES } from './i18n-tr-plasticity.js';

/**
 * The overlay whitelist: for each data table, the only fields a Turkish table may replace.
 * Arrays are replaced only whole and only by an array of the same length.
 */
export const I18N_FIELDS = Object.freeze({
  REGIONS: ['one_liner', 'plain', 'lesion_plain', 'functions', 'lesion_effects', 'approx_location', 'famous_case_or_evidence'],
  PATHWAYS: ['title', 'scenario_sentence', 'caveat_plain', 'accuracy_caveats'],
  PATHWAY_STEPS: ['what_happens', 'plain', 'why_it_matters', 'evidence_or_method', 'tier_reason'],
  MODULATION: ['why'],
  NEUROMOD_UI: ['caution', 'short', 'real', 'sim'],
  ARCHETYPES: ['chip', 'sub', 'title', 'hook', 'sure_plain', 'tier_reason', 'caveat', 'takeaway', 'takeaway_detail', 'rationale'],
  ARCHETYPE_LINKS: ['role'],
  ARCHETYPE_STAGES: ['label', 'plain', 'text'],
});

/** Fields that must never be overlaid in any table (code reads them as identifiers or parses them). */
export const I18N_NEVER = Object.freeze(['id', 'name', 'group', 'key_connections', 'term', 'confidence', 'modulator', 'key', 'param']);

/**
 * Copy the whitelisted display fields of `tr` (keyed by id) onto the objects of `list` (each with an
 * `id`, or the field named by `idOf`). A value is copied only when it is a non-empty string, or an
 * array of non-empty strings as long as the one it replaces. Pure apart from writing into `list`;
 * returns how many fields changed.
 */
export function i18nOverlayList(list, tr, fields, idOf) {
  let n = 0;
  if (!Array.isArray(list) || !tr || !Array.isArray(fields)) return 0;
  const idFn = typeof idOf === 'function' ? idOf : (item) => item.id;
  for (const item of list) {
    const t = item && tr[idFn(item)];
    if (!t) continue;
    n += i18nOverlayOne(item, t, fields);
  }
  return n;
}

/** One object: the whitelisted fields of `t` onto `item`. */
function i18nOverlayOne(item, t, fields) {
  let n = 0;
  for (const f of fields) {
    if (I18N_NEVER.includes(f)) continue;
    const v = t[f];
    if (typeof v === 'string' && v && typeof item[f] === 'string') { item[f] = v; n++; }
    else if (Array.isArray(v) && Array.isArray(item[f]) && v.length === item[f].length
      && v.every((x) => typeof x === 'string' && x)) { item[f] = v.slice(); n++; }
  }
  return n;
}

/**
 * PATHWAYS: the pathway's own display fields, then each step's, by position. The step list is
 * overlaid only when the Turkish has exactly as many steps (a pathway never gains or loses one).
 */
export function i18nOverlayPathways(list, tr) {
  let n = 0;
  if (!Array.isArray(list) || !tr) return 0;
  for (const p of list) {
    const t = p && tr[p.id];
    if (!t) continue;
    n += i18nOverlayOne(p, t, I18N_FIELDS.PATHWAYS);
    if (Array.isArray(t.steps) && Array.isArray(p.steps) && t.steps.length === p.steps.length) {
      p.steps.forEach((s, i) => { if (t.steps[i]) n += i18nOverlayOne(s, t.steps[i], I18N_FIELDS.PATHWAY_STEPS); });
    }
  }
  return n;
}

/**
 * PLX_ARCHETYPES (the built-in Plasticity stories): the story's own display fields, then each link's
 * `role` and each stage's words, by position, only when the Turkish has exactly as many of each.
 */
export function i18nOverlayArchetypes(list, tr) {
  let n = 0;
  if (!Array.isArray(list) || !tr) return 0;
  for (const a of list) {
    const t = a && tr[a.id];
    if (!t) continue;
    n += i18nOverlayOne(a, t, I18N_FIELDS.ARCHETYPES);
    for (const [key, fields] of [['links', I18N_FIELDS.ARCHETYPE_LINKS], ['stages', I18N_FIELDS.ARCHETYPE_STAGES]]) {
      if (Array.isArray(t[key]) && Array.isArray(a[key]) && t[key].length === a[key].length) {
        a[key].forEach((x, i) => { if (t[key][i]) n += i18nOverlayOne(x, t[key][i], fields); });
      }
    }
  }
  return n;
}

/** The key of one MODULATION rule in I18N_TRD_MODULATION: "pathway#step#modulator". */
export function i18nModKey(rule) { return `${rule.pathway_id}#${rule.step_index}#${rule.modulator}`; }

/** An array of strings replaced item by item, only when the Turkish one is as long and all filled. */
export function i18nOverlayStrings(arr, tr) {
  if (!Array.isArray(arr) || !Array.isArray(tr) || tr.length !== arr.length) return 0;
  if (!tr.every((x) => typeof x === 'string' && x)) return 0;
  for (let i = 0; i < arr.length; i++) arr[i] = tr[i];
  return arr.length;
}

/**
 * Lay every Turkish data table over its English data, once, at boot (i18nInit, Turkish only).
 * In the bundle every data table is a top-level name; a table that is absent is skipped.
 */
export function i18nApplyData() {
  if (i18nLang() !== 'tr') return 0;          // English data is the source: never touched
  let n = 0;
  if (typeof REGIONS !== 'undefined') n += i18nOverlayList(REGIONS, I18N_TRD_REGIONS, I18N_FIELDS.REGIONS);
  if (typeof PATHWAYS !== 'undefined') n += i18nOverlayPathways(PATHWAYS, I18N_TRD_PATHWAYS);
  if (typeof MODULATION !== 'undefined') n += i18nOverlayList(MODULATION, I18N_TRD_MODULATION, I18N_FIELDS.MODULATION, i18nModKey);
  if (typeof NEUROMOD_UI !== 'undefined') n += i18nOverlayList(NEUROMOD_UI, I18N_TRD_NEUROMOD_UI, I18N_FIELDS.NEUROMOD_UI, (m) => m.key);
  if (typeof ACCURACY_PITFALLS !== 'undefined') n += i18nOverlayStrings(ACCURACY_PITFALLS, I18N_TRD_PITFALLS);
  if (typeof PLX_ARCHETYPES !== 'undefined') n += i18nOverlayArchetypes(PLX_ARCHETYPES, I18N_TRD_ARCHETYPES);
  return n;
}

/* ---------------- display lookups (English in English, the Turkish entry when there is one) ---------------- */

function i18nPick(table, key, en) {
  if (i18nLang() !== 'tr' || !table) return en;
  const t = table[key];
  return typeof t === 'string' && t ? t : en;
}

/** A region's science name ("Primary Visual Cortex (V1)" / "Birincil görme korteksi (V1)"). */
export function i18nRegionName(r) { return r ? i18nPick(I18N_TRD_REGION_NAMES, r.id, r.name) : ''; }

/** A region's everyday name; `en` is the English one (PLX_PLAIN_NAMES), returned in English. */
export function i18nPlainName(id, en) { return i18nPick(I18N_TRD_PLAIN_NAMES, id, en); }

/** A region's `group` text ("frontal lobe (language-dominant hemisphere)"), for display only. */
export function i18nGroup(group) { return i18nPick(I18N_TRD_GROUPS, group, group); }

/** One `key_connections` label ("Thalamus (LGN)"), for display only. */
export function i18nConn(label) { return i18nPick(I18N_TRD_CONNECTIONS, label, label); }

/** Extra Turkish search words for a region ('' in English). */
export function i18nRegionKeywords(id) {
  if (i18nLang() !== 'tr') return '';
  const t = I18N_TRD_REGIONS[id];
  return (t && typeof t.keywords === 'string') ? t.keywords : '';
}

/**
 * The glossary as the reader sees it: records {key, term, plain_definition, aliases}. `key` is the
 * English term (what data-term, the stored "seen" log and the Leitner ids use); `term` and the
 * definition are in the reader's language. In English this is GLOSSARY itself, unchanged.
 */
export function i18nGlossary(list) {
  const src = list || (typeof GLOSSARY !== 'undefined' ? GLOSSARY : []);
  if (i18nLang() !== 'tr') return src;
  return src.map((g) => {
    const t = I18N_TRD_GLOSSARY[g.term] || {};
    return {
      key: g.term,
      term: (typeof t.term === 'string' && t.term) || g.term,
      plain_definition: (typeof t.plain_definition === 'string' && t.plain_definition) || g.plain_definition,
      aliases: Array.isArray(t.aliases) ? t.aliases.slice() : [],
    };
  });
}

/** NEUROMOD_DEFS `confidence` for display (the English is parsed for the badge, so it is never overlaid). */
export function i18nNeuroConfidence(def) {
  if (!def) return '';
  return i18nPick(I18N_TRD_NEURO_CONFIDENCE, def.modulator, def.confidence || '');
}

/** A NEUROMOD_UI entry's short name ("Dopamine" / "Dopamin"). */
export function i18nModName(m) {
  if (!m) return '';
  const t = i18nLang() === 'tr' && I18N_TRD_NEUROMOD_UI[m.key];
  return (t && typeof t.name === 'string' && t.name) || m.name;
}

/** A NEURON_PRESETS entry for display: {name, note} in the reader's language. */
export function i18nPreset(key, p) {
  const t = i18nLang() === 'tr' && I18N_TRD_PRESETS[key];
  return {
    name: (t && t.name) || (p ? p.name : key),
    note: (t && t.note) || (p ? p.note : ''),
  };
}

/** The shown part of NEURON_MODEL.default_params.description (the English is split on "Population:"). */
export function i18nModelNote(en) { return i18nLang() === 'tr' && I18N_TRD_MODEL_NOTE ? I18N_TRD_MODEL_NOTE : en; }
