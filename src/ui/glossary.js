// Glossary auto-linker + popover (Worker B).
//   linkTerms(html)  -> same html with glossary terms wrapped in <span class="term" data-term="...">
//   initGlossary(app) -> delegated .term clicks open #glossary-popover; #gp-more opens the drawer tab.
// Rules: longest match first, word boundaries, case-insensitive, never inside a tag/attribute or an
// existing .term span (or anything marked data-nolink), idempotent, at most 2 links per term per call.
import { GLOSSARY } from '../data/glossary.js';
import { openDrawer } from './panels.js';
import { askMount } from './ask.js';
import { i18nT, i18nLang } from '../lib/i18n.js';
import { i18nGlossary } from '../lib/i18n-data.js';

const GL_MAX_PER_TERM = 2;
/** Terms opened in the popover, so Learn can put them at the front of the queue. Local, per browser. */
export const GL_SEEN_STORAGE = 'cg.glossary.seen';
const GL_SEEN_MAX = 200;
const GL_SKIP_TAGS = { script: 1, style: 1, textarea: 1 };
const GL_VOID_TAGS = { br: 1, hr: 1, img: 1, input: 1, meta: 1, link: 1, source: 1, wbr: 1, col: 1, area: 1 };
let glIndex = null;
let glInited = false;

/* ---------- index ---------- */

function glKey(s) { return glFold(s).toLowerCase().replace(/\s+/g, ' ').trim(); }
/** In Turkish, dotted and dotless i are one letter for matching (İnsula / insula, Işık / ışık). */
function glFold(s) { return i18nLang() === 'tr' ? String(s).replace(/[İIı]/g, 'i') : String(s); }
function glEscapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function glEscapeAttr(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
function glUnescapeAttr(s) { return String(s).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&'); }

/** Derive the matchable surface forms of one glossary term ("ERP (event-related potential)" -> both). */
function glAliases(term) {
  const out = [];
  const push = (s) => {
    const t = String(s).replace(/[\s,;.]+$/, '').trim();
    if (t.length >= 3 && !out.some((x) => glKey(x) === glKey(t))) out.push(t);
  };
  const split = (s) => {
    const paren = s.match(/^(.+?)\s*\(([^()]+)\)$/);
    if (paren) { split(paren[1]); split(paren[2]); return; }
    if (/\s(?:vs\.?|&|\/)\s/.test(s)) { s.split(/\s(?:vs\.?|&|\/)\s/).forEach(split); return; }
    push(s);
  };
  push(term);
  split(term.trim());
  return out;
}

function glBuildIndex(entries) {
  const map = new Map();       // alias key -> {term, definition, key}
  const byTerm = new Map();    // term key  -> {term, definition, key}
  const aliases = [];
  const tr = i18nLang() === 'tr';
  for (const e of entries) {
    if (!e || !e.term) continue;
    // key: the English term (data-term, the "seen" log, the Leitner ids); term: the one shown
    const key = e.key || e.term;
    const rec = { term: e.term, definition: e.plain_definition || '', key };
    byTerm.set(glKey(e.term), rec);
    if (key !== e.term) byTerm.set(glKey(key), rec);
    const forms = glAliases(key);
    if (tr) for (const a of [e.term, ...(e.aliases || [])]) if (!forms.some((x) => glKey(x) === glKey(a))) forms.push(a);
    for (const a of forms) {
      const k = glKey(a);
      if (map.has(k)) continue;            // first term wins a shared alias
      map.set(k, rec);
      aliases.push(a);
    }
  }
  // longest first so "working memory" beats "memory" at the same position
  aliases.sort((a, b) => b.length - a.length || a.localeCompare(b));
  if (tr) return { map, byTerm, aliases, re: glTurkishRe(aliases), tr: true };
  const body = aliases.map(glEscapeRe).join('|');
  const re = body
    ? new RegExp('(^|[^A-Za-z0-9_])((?:' + body + ')s?)(?![A-Za-z0-9_])', 'gi')
    : null;
  return { map, byTerm, aliases, re };
}

/**
 * Turkish adds suffixes to the word itself (nöronların, sinapsta, Broca’nın), so a term matches at a
 * left word boundary plus up to eight lower-case letters, an apostrophe allowed before them. The four
 * i's are one letter, because case-insensitive matching keeps İ/i and I/ı apart. An abbreviation
 * written in capitals (MEG, GABA, EEG) takes a suffix only after an apostrophe (EEG’si), as Turkish
 * writes it, so ordinary words that begin with those letters ("Megafonla", "gabardin") stay plain.
 */
function glTurkishRe(aliases) {
  if (!aliases.length) return null;
  const esc = (a) => glEscapeRe(a).replace(/[iİıI]/g, '[iİıI]');
  const caps = aliases.filter((a) => /^[A-Z0-9]+$/.test(a));
  const words = aliases.filter((a) => !/^[A-Z0-9]+$/.test(a));
  const alts = [];
  if (words.length) alts.push('(?:' + words.map(esc).join('|') + ')(?:[\'’]?\\p{Ll}{0,8})');
  if (caps.length) alts.push('(?:' + caps.map(esc).join('|') + ')(?:[\'’]\\p{Ll}{1,8})?');
  return new RegExp('(^|[^\\p{L}\\p{N}_])(' + alts.join('|') + ')(?![\\p{L}\\p{N}_])', 'giu');
}

function glGetIndex() {
  if (!glIndex) glIndex = glBuildIndex(i18nGlossary(GLOSSARY));
  return glIndex;
}

function glLookupAlias(idx, hit) {
  const k = glKey(hit);
  const rec = idx.map.get(k) || (k.endsWith('s') ? idx.map.get(k.slice(0, -1)) : null) || null;
  if (rec || !idx.tr) return rec;
  // Turkish: the longest alias the hit starts with ("nöronların" -> "nöron")
  for (const a of idx.aliases) { const ak = glKey(a); if (k.startsWith(ak)) return idx.map.get(ak) || null; }
  return null;
}

/* ---------- linker ---------- */

function glLinkText(text, idx, counts) {
  if (!idx.re || !text) return text;
  idx.re.lastIndex = 0;
  return text.replace(idx.re, (full, pre, hit) => {
    const rec = glLookupAlias(idx, hit);
    if (!rec) return full;
    const k = glKey(rec.key || rec.term);
    const c = counts.get(k) || 0;
    if (c >= GL_MAX_PER_TERM) return full;
    counts.set(k, c + 1);
    return pre + '<span class="term" data-term="' + glEscapeAttr(rec.key || rec.term) + '">' + hit + '</span>';
  });
}

/**
 * Wrap glossary terms in clickable spans. Safe to call on already-linked html.
 * @param {string} html trusted app-authored markup
 * @param {object} [index] test hook: a prebuilt index (see glBuildIndex)
 */
export function linkTerms(html, index) {
  if (typeof html !== 'string' || html === '') return typeof html === 'string' ? html : '';
  const idx = index && index.re !== undefined ? index : (Array.isArray(index) ? glBuildIndex(index) : glGetIndex());
  if (!idx.re) return html;

  // Count links that already exist so a second pass cannot add more of the same term.
  const counts = new Map();
  const seed = /data-term="([^"]*)"/g;
  let s;
  while ((s = seed.exec(html))) {
    const k = glKey(glUnescapeAttr(s[1]));
    counts.set(k, (counts.get(k) || 0) + 1);
  }

  const tagRe = /<[^>]*>/g;
  let out = '', pos = 0, skipDepth = 0, skipTag = '', m;
  while ((m = tagRe.exec(html))) {
    const chunk = html.slice(pos, m.index);
    out += skipDepth > 0 ? chunk : glLinkText(chunk, idx, counts);
    out += m[0];
    pos = m.index + m[0].length;

    const tag = m[0];
    const named = tag.match(/^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/);
    if (!named) continue;                                  // comment / doctype / stray
    const closing = named[1] === '/';
    const name = named[2].toLowerCase();
    const selfClosing = /\/>$/.test(tag) || GL_VOID_TAGS[name];
    if (skipDepth > 0) {
      if (name === skipTag && !selfClosing) skipDepth += closing ? -1 : 1;
      if (skipDepth <= 0) { skipDepth = 0; skipTag = ''; }
    } else if (!closing && !selfClosing) {
      const isTerm = /\sclass\s*=\s*("[^"]*\bterm\b[^"]*"|'[^']*\bterm\b[^']*')/.test(tag);
      if (isTerm || /\sdata-nolink\b/.test(tag) || GL_SKIP_TAGS[name]) { skipDepth = 1; skipTag = name; }
    }
  }
  const tail = html.slice(pos);
  out += skipDepth > 0 ? tail : glLinkText(tail, idx, counts);
  return out;
}

/** Definition for a term (case-insensitive); null when unknown. Used by the popover and the drawer tab. */
export function glossaryLookup(term) {
  const idx = glGetIndex();
  return idx.byTerm.get(glKey(term)) || glLookupAlias(idx, term) || null;
}

/* ---------- "terms you looked up" log ---------- */

function glStore() {
  try { return (typeof localStorage !== 'undefined') ? localStorage : null; } catch (err) { return null; }
}

/**
 * Note that this browser opened a term. It is a count and a timestamp per term, nothing else — no
 * page, no session, no order of reading — and it never leaves the machine. Learn mode reads it to
 * offer the terms you actually looked up before the ones you never did.
 * @returns {boolean} whether it was written
 */
export function glLogSeen(term) {
  const s = glStore();
  const key = String(term == null ? '' : term).trim();
  if (!s || !key) return false;
  try {
    let obj = {};
    const raw = s.getItem(GL_SEEN_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed;
    }
    const prev = (obj[key] && typeof obj[key] === 'object') ? obj[key] : {};
    obj[key] = { n: (Number(prev.n) || 0) + 1, at: Date.now() };
    const keys = Object.keys(obj);
    if (keys.length > GL_SEEN_MAX) {
      keys.sort((a, b) => (Number(obj[a].at) || 0) - (Number(obj[b].at) || 0));
      for (const k of keys.slice(0, keys.length - GL_SEEN_MAX)) delete obj[k];
    }
    s.setItem(GL_SEEN_STORAGE, JSON.stringify(obj));
    return true;
  } catch (err) { return false; }
}

/* ---------- popover ---------- */

function glHide() {
  const pop = document.getElementById('glossary-popover');
  if (pop) pop.hidden = true;
}

function glShow(el) {
  const pop = document.getElementById('glossary-popover');
  if (!pop) return;
  const term = el.getAttribute('data-term') || el.textContent || '';
  const rec = glossaryLookup(term);
  document.getElementById('gp-term').textContent = rec ? rec.term : term;
  document.getElementById('gp-def').textContent = rec ? rec.definition : i18nT('No definition recorded for this term yet.');
  if (rec) glLogSeen(rec.key || rec.term);
  pop.hidden = false;
  pop.style.left = '0px'; pop.style.top = '0px';

  const r = el.getBoundingClientRect();
  const w = pop.offsetWidth || 300, h = pop.offsetHeight || 120, pad = 12;
  let left = r.left, top = r.bottom + 8;
  if (left + w > window.innerWidth - pad) left = window.innerWidth - w - pad;   // flip/clamp right edge
  if (left < pad) left = pad;
  if (top + h > window.innerHeight - pad) top = Math.max(pad, r.top - h - 8);   // flip above
  pop.style.left = Math.round(left) + 'px';
  pop.style.top = Math.round(top) + 'px';
}

export function initGlossary(app) {
  if (glInited) return;
  glInited = true;
  glGetIndex();

  // Boot hook for the Ask panel, which has to exist in Atlas and Pathways too — neither of which is
  // this worker's file. main.js has a registration loop for exactly this, but it looks its functions up
  // on globalThis, and a bundled `<script type="module">` puts nothing there, so it never fires.
  // initGlossary is imported and called directly, so it does. (Reported to the orchestrator.)
  try { if (typeof askMount === 'function') askMount(app); } catch (err) { /* optional chrome */ }

  document.addEventListener('click', (e) => {
    const pop = document.getElementById('glossary-popover');
    const target = e.target;
    const more = target && target.closest ? target.closest('#gp-more') : null;
    if (more) { glHide(); if (typeof openDrawer === 'function') openDrawer('glossary'); return; }
    const term = target && target.closest ? target.closest('.term') : null;
    if (term) { e.preventDefault(); glShow(term); return; }
    if (pop && !pop.hidden && !(target && target.closest && target.closest('#glossary-popover'))) glHide();
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') glHide(); });
  window.addEventListener('resize', glHide);
}
