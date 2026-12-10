// Language support, content data (Phase 6). The Turkish text of the content data (regions,
// pathways, stories, …) is laid over the English objects in place, once at boot, and only on the
// display fields listed in I18N_FIELDS. Fields that code compares or parses (a region's `name`,
// `group` and `key_connections`, a glossary `term`, NEUROMOD_DEFS `confidence`, any `modulator`)
// are never overwritten: they are translated where they are shown. No top-level side effects.

/**
 * The overlay whitelist: for each data table, the only fields a Turkish table may replace.
 * Arrays are replaced only whole and only by an array of the same length.
 */
export const I18N_FIELDS = Object.freeze({
  REGIONS: ['one_liner', 'plain', 'lesion_plain', 'functions', 'lesion_effects', 'approx_location', 'famous_case_or_evidence'],
});

/** Fields that must never be overlaid in any table (code reads them as identifiers or parses them). */
export const I18N_NEVER = Object.freeze(['id', 'name', 'group', 'key_connections', 'term', 'confidence', 'modulator', 'key', 'param']);

/**
 * Copy the whitelisted display fields of `tr` (keyed by id) onto the objects of `list` (each with an
 * `id`). A value is copied only when it is a non-empty string, or an array of non-empty strings as
 * long as the one it replaces. Pure apart from writing into `list`; returns how many fields changed.
 */
export function i18nOverlayList(list, tr, fields) {
  let n = 0;
  if (!Array.isArray(list) || !tr || !Array.isArray(fields)) return 0;
  for (const item of list) {
    const t = item && tr[item.id];
    if (!t) continue;
    for (const f of fields) {
      if (I18N_NEVER.includes(f)) continue;
      const v = t[f];
      if (typeof v === 'string' && v && typeof item[f] === 'string') { item[f] = v; n++; }
      else if (Array.isArray(v) && Array.isArray(item[f]) && v.length === item[f].length
        && v.every((x) => typeof x === 'string' && x)) { item[f] = v.slice(); n++; }
    }
  }
  return n;
}

/**
 * Lay every Turkish data table over its English data, once, at boot (i18nInit, Turkish only).
 * The tables arrive with the content passes; a table that does not exist yet is skipped.
 */
export function i18nApplyData() {
  let n = 0;
  if (typeof REGIONS !== 'undefined' && typeof I18N_TR_REGIONS !== 'undefined') n += i18nOverlayList(REGIONS, I18N_TR_REGIONS, I18N_FIELDS.REGIONS);
  return n;
}
