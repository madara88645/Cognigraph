// Language support (Phase 6): English or Turkish. English is the source language and the lookup key:
// code keeps its English in place and wraps it, i18nT('Next step ›'), so with English chosen every
// string is exactly what it was. Turkish comes from the I18N_TR_* tables (src/lib/i18n-tr-*.js); a
// missing or empty Turkish entry falls back to the English text, never to '' or to a key name.
//
// The language is fixed for the whole page visit: only i18nInit() (called first in main.js boot())
// reads the stored choice and the browser language. Choosing another language in Settings stores it
// and reloads the page (see CONTRACTS.md, "Phase 6"). No top-level side effects here.
import { I18N_TR_SHELL } from './i18n-tr-shell.js';
import { I18N_TR_PATHWAYS } from './i18n-tr-pathways.js';
import { I18N_TR_ATLAS } from './i18n-tr-atlas.js';
import { I18N_TR_GLOSSARY } from './i18n-tr-glossary.js';
import { I18N_TR_HOW } from './i18n-tr-how.js';
import { I18N_TR_NEURONS } from './i18n-tr-neurons.js';
import { I18N_TR_SCENARIO } from './i18n-tr-scenario.js';
import { I18N_TR_PLASTICITY } from './i18n-tr-plasticity.js';
import { I18N_TR_LEARN } from './i18n-tr-learn.js';
import { i18nApplyData } from './i18n-data.js';

/** The reader's own choice, 'en' | 'tr'. Written only by the Settings picker. */
export const I18N_KEY = 'cg.lang';
/** One-shot: where to come back to after the reload that switches language. Removed on read. */
export const I18N_RESUME_KEY = 'cg.lang.resume';
export const I18N_LANGS = ['en', 'tr'];
/** Attributes the boot walker translates in the static skeleton (src/body.html). */
export const I18N_ATTRS = ['title', 'aria-label', 'placeholder'];

let i18nCur = 'en';
let i18nDictCache = null;
let i18nWired = false;

/** The language of this page: 'en' or 'tr'. */
export function i18nLang() { return i18nCur; }

/** Set the language for this page. Boot (i18nInit) and tests only; a mode never calls it. */
export function i18nUse(lang) { i18nCur = lang === 'tr' ? 'tr' : 'en'; }

/** The lookup key: whitespace collapsed, so a multi-line template literal can be wrapped verbatim. */
export function i18nNorm(s) { return String(s).replace(/\s+/g, ' ').trim(); }

/** Every Turkish table merged into one dictionary, keyed by the normalised English. Built on first use. */
function i18nDict() {
  if (!i18nDictCache) {
    const d = Object.create(null);
    for (const table of [I18N_TR_SHELL, I18N_TR_PATHWAYS, I18N_TR_ATLAS, I18N_TR_GLOSSARY, I18N_TR_HOW, I18N_TR_NEURONS, I18N_TR_SCENARIO, I18N_TR_PLASTICITY, I18N_TR_LEARN]) {
      for (const k of Object.keys(table || {})) d[i18nNorm(k)] = table[k];
    }
    i18nDictCache = d;
  }
  return i18nDictCache;
}

/** The Turkish entry for a normalised key, or null (English, or no usable entry). */
function i18nLookup(key) {
  if (i18nCur === 'en') return null;
  const t = i18nDict()[key];
  return typeof t === 'string' && t ? t : null;
}

/** Fill {name} placeholders that params provides; anything else is left exactly as written. */
function i18nFill(s, params) {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : m));
}

/**
 * The text in the reader's language. The first argument is always a string literal (a test lints
 * this); values go in {camelName} placeholders, escaped by the caller when they go into HTML.
 * English in, English out (byte-identical); a missing Turkish entry falls back to the English.
 */
export function i18nT(en, params) {
  const t = i18nLookup(i18nNorm(en));
  return i18nFill(t === null ? String(en) : t, params);
}

/** Same, for a short word whose Turkish depends on where it sits: looks up 'ctx|English' first. */
export function i18nTC(ctx, en, params) {
  const key = i18nNorm(en);
  const t = i18nLookup(i18nNorm(ctx) + '|' + key);
  const plain = t === null ? i18nLookup(key) : t;
  return i18nFill(plain === null ? String(en) : plain, params);
}

/** Marks a literal in a top-level table as a key for the scanner; returns it unchanged. */
export function i18nK(en) { return en; }

/** Translate a value that was marked with i18nK() where it was written (a table entry read at use). */
export function i18nTK(en, params) {
  if (typeof en !== 'string') return en;
  const t = i18nLookup(i18nNorm(en));
  return i18nFill(t === null ? en : t, params);
}

/** A number with a fixed count of decimals: decimal comma in Turkish. */
export function i18nN(x, digits = 0) {
  const s = Number(x).toFixed(digits);
  return i18nCur === 'tr' ? s.replace('.', ',') : s;
}

/** A number already written the English way ("0.17"): the decimal comma in Turkish ("0,17"). */
export function i18nDec(s) { return i18nCur === 'tr' ? String(s).replace('.', ',') : String(s); }

/** Case changes that know Turkish dotted and dotless i (İ ↔ i, I ↔ ı). */
export function i18nLower(s) { return String(s).toLocaleLowerCase(i18nCur === 'tr' ? 'tr' : 'en'); }
export function i18nUpper(s) { return String(s).toLocaleUpperCase(i18nCur === 'tr' ? 'tr' : 'en'); }

/** "a, b and c" / "a, b ve c". */
export function i18nList(items) {
  const a = (items || []).map(String);
  if (a.length < 2) return a.join('');
  return a.slice(0, -1).join(', ') + (i18nCur === 'tr' ? ' ve ' : ' and ') + a[a.length - 1];
}

/**
 * The first-visit rule, pure. A stored choice wins. An automated browser (navigator.webdriver) with
 * no stored choice gets English, so browser tests read the same on any machine. Otherwise a browser
 * language starting with "tr" gets Turkish and everyone else English.
 */
export function i18nPickLang(stored, navLang, automated) {
  if (stored === 'en' || stored === 'tr') return stored;
  if (automated) return 'en';
  return /^tr\b/i.test(String(navLang || '')) ? 'tr' : 'en';
}

/**
 * The text of the static skeleton (src/body.html) the boot walker would translate: text between
 * tags and the title / aria-label / placeholder values, outside script, style and svg. Pure, so
 * the coverage test reads exactly what the browser walker reads. Only keys with a letter count.
 */
export function i18nStaticKeys(html) {
  const s = String(html).replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, '');
  const keys = new Set();
  const add = (v) => { const k = i18nNorm(i18nDecode(v)); if (/\p{L}/u.test(k)) keys.add(k); };
  for (const m of s.matchAll(/>([^<]+)</g)) add(m[1]);
  for (const m of s.matchAll(/\s(?:title|aria-label|placeholder)="([^"]*)"/g)) add(m[1]);
  return [...keys];
}

function i18nDecode(s) {
  return String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/**
 * Translate the untouched skeleton in place: text nodes (keeping their surrounding whitespace) and
 * the title / aria-label / placeholder attributes. Never runs in English.
 */
export function i18nApplyStatic(root) {
  if (!root || i18nCur === 'en' || typeof document === 'undefined') return;
  const walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
  for (const n of nodes) {
    const p = n.parentElement;
    if (p && p.closest('script, style, svg')) continue;
    const raw = n.nodeValue;
    const t = i18nLookup(i18nNorm(raw));
    if (t === null) continue;
    n.nodeValue = raw.match(/^\s*/)[0] + t + raw.match(/\s*$/)[0];
  }
  root.querySelectorAll('[title], [aria-label], [placeholder]').forEach((el) => {
    for (const a of I18N_ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const t = i18nLookup(i18nNorm(v));
      if (t !== null) el.setAttribute(a, t);
    }
  });
}

/**
 * Boot: choose the language, mark the document, translate the skeleton and the data (Turkish only),
 * and wire the Settings picker. Returns the one-shot resume record ({mode, settings}) or null.
 * Called once, first thing in main.js boot(), before the scene and the UI exist.
 */
export function i18nInit() {
  let stored = null;
  let nav = '';
  let automated = false;
  try { stored = localStorage.getItem(I18N_KEY); } catch (err) { stored = null; }
  try {
    if (typeof navigator !== 'undefined' && navigator) {
      nav = (navigator.languages && navigator.languages[0]) || navigator.language || '';
      automated = navigator.webdriver === true;
    }
  } catch (err) { /* no navigator: English */ }
  i18nUse(i18nPickLang(stored, nav, automated));
  // the host page may wrap this body-only file, so the language goes on the root element and on #app
  try { document.documentElement.lang = i18nCur; } catch (err) { /* sandboxed host */ }
  const app = document.getElementById('app');
  if (app) app.setAttribute('lang', i18nCur);
  if (i18nCur !== 'en') {
    i18nApplyStatic(app);
    i18nApplyData();
  }
  if (!i18nWired) {
    i18nWired = true;
    document.addEventListener('change', (e) => {
      const t = e.target;
      if (t && t.name === 'cg-lang' && t.checked) i18nSetLang(t.value);
    });
  }
  let resume = null;
  try {
    const raw = localStorage.getItem(I18N_RESUME_KEY);
    if (raw !== null) {
      localStorage.removeItem(I18N_RESUME_KEY);
      const r = JSON.parse(raw);
      if (r && typeof r === 'object') resume = { mode: typeof r.mode === 'string' ? r.mode : '', settings: !!r.settings };
    }
  } catch (err) { resume = null; }
  return resume;
}

/**
 * The picker's action: store the choice and where the reader is, then reload in that language.
 * If the browser blocks storage nothing changes and a toast says so.
 */
export function i18nSetLang(lang) {
  const next = lang === 'tr' ? 'tr' : 'en';
  try {
    localStorage.setItem(I18N_KEY, next);
    const app = document.getElementById('app');
    const mode = (app && app.dataset && app.dataset.mode) || 'pathways';
    localStorage.setItem(I18N_RESUME_KEY, JSON.stringify({ mode, settings: true }));
  } catch (err) {
    document.querySelectorAll('input[name="cg-lang"]').forEach((r) => { r.checked = r.value === i18nCur; });
    // toast() is panels.js's; in the bundle every file shares one scope (no import: panels.js imports this file)
    if (typeof toast === 'function') toast(i18nT('Your browser blocked saving the choice.'));
    return false;
  }
  location.reload();
  return true;
}

/**
 * The first section of the Settings view. The heading is always in both languages and each option
 * is written in its own language, so a reader who cannot read the current one still finds theirs.
 */
export function i18nSettingsHtml() {
  const head = i18nCur === 'tr' ? 'Dil · Language' : 'Language · Dil';
  const opt = (v, name) => `<label class="i18n-lang" lang="${v}"><input type="radio" name="cg-lang" value="${v}"${i18nCur === v ? ' checked' : ''}><span>${name}</span></label>`;
  return `
    <h3 id="i18n-head">${head}</h3>
    <div class="i18n-langs" role="radiogroup" aria-labelledby="i18n-head">${opt('en', 'English')}${opt('tr', 'Türkçe')}</div>
    <p class="muted">${i18nT('The page reloads in the language you choose.')}</p>
`;
}
