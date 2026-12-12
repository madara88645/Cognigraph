// Plasticity mode: watch connections in the brain get stronger (or weaker) as someone practises.
// Two hand-written stories are built in; with the reader's own OpenRouter key a language model writes a
// story for their own words, streamed line by line, validated, and animated the same way.
//
// Built for a curious beginner. One story card, one line to read, one obvious control:
//   * the reader sets the pace: each step plays its change once (about 4 s), then waits for Next;
//     autoplay is opt-in and holds each step for its reading time, pausing while the pointer is on it;
//   * two levels of words: a plain line by default, the proper terms one tap away under "More";
//   * the synapse close-up opens only when the reader asks, and moves on only when they press Next;
//   * the numbers, sliders and chart live behind "Details for the curious" (the side panel).
//
// Honesty rules kept here: the model chooses regions, routes, mechanisms and words; the app computes the
// numbers. LLM text is escaped before it reaches the DOM. The key is read only after the sensitive-input
// gate and is only ever passed to pllStreamPlasticity (one POST to openrouter.ai).
import { REGIONS } from '../data/regions.js';
import { PLX_ARCHETYPES, PLX_PLAIN_NAMES, plxLocalPick, plxTemplate } from '../data/plasticity-examples.js';
import { llmDetectSensitive } from '../llm/classify-local.js';
import { llmStoredKey, llmStoredModel } from '../llm/openrouter.js';
import { pllStreamPlasticity, pllValidateScenario, pllMechPlain, pllPlainLine, pllMechSentence, PLL_MECHS } from '../llm/plasticity-llm.js';
import { plmSimulate } from '../learn/plasticity-model.js';
import { predictStart, predictAdvance } from '../learn/prediction.js';
import { plcHtml } from './plasticity-compare.js';
import { rtagRemove, rtagUpdate } from '../ui/region-tag.js';
import { PLP_PACE, plpPages, plpFill, plpDir, plpHoldSeconds, plpWords, plpPageSeconds } from '../learn/plasticity-pace.js';
import { scOpenSettings, scSandboxed, SC_REFUSALS } from './scenario.js';
import { plvInit, plvDispose, plvSetStoryActive, plvUpdate, plvAddLink, plvClearLinks, plvSetWeight, plvSweep, plvSetAllActivity, plvSetVeil, plvSetActivity, plvShed, plvRing, plvCloseupStart, plvCloseupAbort, plvCloseupActive, plvCloseupNext, plvCloseupPrev, plvCloseupBack, plvCloseupStep, plvSetTags, plvShowTags, plv } from './plasticity-3d.js';
import { pldOpen, pldShow, pldHide, pldClose, pldFrame, pldIsOn, pldSceneHidden, pldDropping, pldLate } from './plasticity-diagram.js';
import { explain, setSidePanel, setPanelCollapsed, registerDrawerTab, openDrawer, toast, hoverLabel, uiFrameSync } from '../ui/panels.js';
import { i18nT, i18nK, i18nTK, i18nN, i18nLang } from '../lib/i18n.js';
import { i18nPlainName, i18nRegionName } from '../lib/i18n-data.js';

const PLAS_ACCENT = 0xf2a93b;
const PLAS_ARC_IN = 0.3;          // s: the brain's links fading back in once a Diagram → Brain film has landed
const PLAS_HOLE = [44, 54, 88];   // rgb: the quiet glass-slate place an area leaves in the brain when it lifts out (not a dark bruise)
const PLAS_MAX_INPUT = 600;
const PLAS_BASE_MODS = { dopamine: 0.25, cortisol: 0.2 };
// story level: even the best-supported story mixes findings in people with animal work, hence "Partly"
const PLAS_TIER_PLAIN = { human_direct: i18nK('Partly shown in people'), animal_inferred: i18nK('Mostly from animal studies'), estimated: i18nK('Educated guess') };
const PLAS_TIER_SCIENCE = { human_direct: i18nK('human-direct'), animal_inferred: i18nK('animal-inferred'), estimated: i18nK('estimated') };
const PLAS_AI_BADGE = i18nK('Written by an AI, not checked');
const PLAS_VIEW_KEY = 'cg.plas.view';
const PLAS_DGM_MORE = i18nK('In this picture each shape is one whole brain area, not one nerve cell, and each bundle of threads is one link: more threads means a stronger link in the model. Once the step’s change happens, slightly warmer threads are the ones it added and dotted threads the ones it took away.');

const plas = {
  app: null,
  listeners: [],
  docListeners: [],
  text: '',
  ctl: null,             // AbortController of the in-flight generation
  arcIn: null,           // s since the Diagram → Brain film landed (the brain's links fading back in), or null
  scen: null,            // the scenario being shown (validated; may still be growing while streaming)
  meta: null,            // {source:'llm'|'local', model, partial, template}
  sim: null,
  ghost: null,
  pages: [],
  linkK: new Map(),      // link id -> plv index
  view: 'start',         // 'start' | 'writing' | 'page' | 'end'
  comparison: null,      // optional exercise on the start screen, local to this visit
  page: 0, pt: 0, begun: false, learned: false, ringed: false, animDone: false, idle: 0, nudged: false,
  auto: false, hold: 0, hover: false,
  streaming: false, zoomUsed: false, zoom: null, ownOpen: false, notice: null, whatIf: null,
  mq: null, mqFn: null, reduced: false,
  card: null, home: null, frameBottom: null,
  dview: 'brain',        // 'brain' | 'diagram': how the story is shown (saved as cg.plas.view)
  dwhole: false,         // diagram only: show the whole story's wiring instead of this step's piece
  row: null, sw: null,
  hlIds: [],             // the regions in focus on the brain now (plasHighlight / plasHighlightStory)
};

/* ---------- helpers ---------- */

function plasEl(id) { return typeof document !== 'undefined' ? document.getElementById(id) : null; }

/** Escape for text and attribute positions: & < > " (LLM text is hostile). */
export function plasEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function plasOn(el, type, fn, list) {
  if (!el) return;
  el.addEventListener(type, fn);
  (list || plas.listeners).push({ el, type, fn });
}
function plasOffAll() {
  for (const l of plas.listeners) l.el.removeEventListener(l.type, l.fn);
  plas.listeners.length = 0;
}
function plasOffDoc() {
  for (const l of plas.docListeners) l.el.removeEventListener(l.type, l.fn);
  plas.docListeners.length = 0;
}

function plasRegionName(id) { const r = REGIONS.find((x) => x.id === id); return r ? i18nRegionName(r) : id; }
/** The everyday name the reader sees ("Memory hub"); the app owns this map, not the model. */
export function plasPlain(id) { return (PLX_PLAIN_NAMES[id] && i18nPlainName(id, PLX_PLAIN_NAMES[id])) || plasRegionName(id); }
/** A plain name inside a sentence: lower case in English ("the memory hub"), as written in Turkish (it leads the sentence). */
function plasPlainIn(id) { return i18nLang() === 'tr' ? plasPlain(id) : plasPlain(id).toLowerCase(); }
/** The AI badge in the reader's language. */
function plasAiBadge() { return i18nTK(PLAS_AI_BADGE); }

function plasReducedMotion() {
  try { return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (err) { return false; }
}

function plasLesions() { return Array.from((plas.app && plas.app.lesions) || []); }
function plasLesioned(id) { return !!(plas.app && plas.app.lesions && plas.app.lesions.has(id)); }

function plasTemplateInfo() {
  const t = plas.meta && plas.meta.template;
  if (!t) return null;
  return PLX_ARCHETYPES.find((a) => a.id === (t.matchedTo || t.id)) || null;
}

/** The short story name in the card header. */
function plasStoryName() {
  const a = plasTemplateInfo();
  if (a) return a.chip || a.title;
  return (plas.scen && plas.scen.title) || i18nT('Your story');
}

/** The always-visible honesty badge on the card. */
function plasCardBadge() {
  const m = plas.meta || {};
  if (m.source === 'llm') return { text: m.partial ? i18nT('{badge} · cut short', { badge: plasAiBadge() }) : plasAiBadge(), cls: 'low' };
  return { text: i18nT('Simplified model'), cls: 'mid' };
}

function plasStageWords(st, pg) {
  return plpWords((st && st.label) || '') + plpWords((st && st.plain) || '') + 4 * (pg ? pg.changes.length : 0);
}

/* ---------- card HTML (every string from a story goes through plasEsc) ---------- */

function plasBtn(act, label, cls, extra) {
  return `<button class="text-btn plas-btn${cls ? ' ' + cls : ''}" type="button" data-act="${act}"${extra || ''}>${label}</button>`;
}

/** Why a change did not happen, in plain words (empty when it did). */
function plasBlockedWhy(scen, c, lesioned) {
  if (!c || !c.blocked) return '';
  const l = scen.links[c.k];
  const off = l ? [l.from, l.to].filter((id) => lesioned(id)) : [];
  if (off.length) return i18nT('The {name} is switched off in Atlas, so this link can’t change.', { name: plasPlainIn(off[0]) });
  if (c.mech === 'dopamine_gated') return c.want === 'down' ? i18nT('Without the surprise signal, this weakening can’t happen either.') : i18nT('Marked, but no good surprise came, so the change fades.');
  if (c.mech === 'replay_consolidation') return i18nT('Sleep replay needs the memory hub, which is switched off in Atlas.');
  return i18nT('This change was blocked.');
}

/**
 * One "what changed" row: plain link name, plain mechanism words, a before→after bar (no numbers).
 * @param {object} scen validated scenario
 * @param {object} c one entry of a plpPages() page's `changes`, or {k, before, after, dir} for the end card
 * @param {object} [opt] {pill: text to show instead of the mechanism words, words: the three direction words,
 *   compact: no bar (the diagram view, where the lines carry the strengths)}
 */
export function plasChangeRowHtml(scen, c, opt = {}) {
  const l = scen && scen.links ? scen.links[c.k] : null;
  if (!l) return '';
  const dir = c.blocked ? 'none' : (c.dir || plpDir((c.after || 0) - (c.before || 0)));
  const pill = opt.pill != null ? opt.pill : (c.blocked ? i18nT('no change') : pllMechPlain(c.mech, c.want || c.dir));
  const words = opt.words || [i18nT('▲ stronger'), i18nT('▼ weaker'), i18nT('no change')];
  const word = dir === 'up' ? words[0] : (dir === 'down' ? words[1] : words[2]);
  const b = plpFill(c.before), a = plpFill(c.after);
  const meter = opt.compact ? '' : `<span class="plas-meter" role="img" aria-label="${word}"><span class="plas-meter-was" style="width:${b}%"></span><span class="plas-meter-now" style="width:${b}%" data-to="${a}"></span></span>`;
  return `<div class="plas-chg plas-chg-${dir}${pill ? '' : ' plas-chg-compact'}${opt.compact ? ' plas-chg-nobar' : ''}">
    <div class="plas-chg-top"><span class="plas-chg-name">${plasEsc(plasPlain(l.from))} → ${plasEsc(plasPlain(l.to))}</span>${pill ? `<span class="plas-pill plas-pill-${dir}">${plasEsc(pill)}</span>` : ''}</div>
    <div class="plas-chg-row">${meter}<span class="plas-chg-dir">${word}</span></div>
  </div>`;
}

/** The "Science words" list for a page: plain → proper name, once each. */
function plasScienceWords(scen, pg) {
  const items = [];
  const seen = new Set();
  for (const c of pg.changes) {
    const l = scen.links[c.k];
    if (!l) continue;
    for (const id of [l.from, l.to]) if (!seen.has(id)) { seen.add(id); items.push(`<li>${plasEsc(plasPlain(id))}: ${plasEsc(plasRegionName(id))}</li>`); }
  }
  for (const c of pg.changes) {
    const m = PLL_MECHS[c.mech];
    if (!m || seen.has('m:' + c.mech)) continue;
    seen.add('m:' + c.mech);
    items.push(`<li>“${plasEsc(pllMechPlain(c.mech, c.want))}”: ${plasEsc(i18nTK(m.name))}</li>`);
  }
  return items.length ? `<p class="plas-more-h">${i18nT('Science words')}</p><ul class="plas-words">${items.join('')}</ul>` : '';
}

function plasEvidenceLine() {
  const m = plas.meta || {};
  if (m.source === 'llm') return `<p class="plas-more-h">${i18nT('How sure')}</p><p>${i18nT('{badge}. The app only checks that the brain areas exist, and works out the strengths itself.', { badge: plasAiBadge() })}</p>`;
  const a = plasTemplateInfo();
  if (!a) return '';
  return `<p class="plas-more-h">${i18nT('How sure')}</p><p><span class="badge mid">${plasEsc(i18nTK(PLAS_TIER_PLAIN[a.evidence_tier] || PLAS_TIER_PLAIN.estimated))}</span> ${plasEsc(a.sure_plain || '')}</p>`;
}

/**
 * The story card for one page. opts: {index, total, streaming, zoomHere, zoomInMore, auto, notice, hook,
 * lesioned(id), name, badge, diagram}. Pure apart from reading opts; every story string is escaped. diagram: the
 * Diagram view (rows without bars, one more sentence under "More", no zoom).
 */
export function plasPageHtml(scen, pg, opts = {}) {
  const st = scen && scen.stages ? scen.stages[pg.stage] : null;
  if (!st) return '';
  const lesioned = typeof opts.lesioned === 'function' ? opts.lesioned : () => false;
  const i = opts.index || 0, total = opts.total || 1;
  const last = i >= total - 1;
  const c0 = st.changes && st.changes[0];
  const plain = st.plain || pllPlainLine('', st.text, c0 ? pllMechSentence(c0.mech, c0.dir) : '');
  const rows = pg.changes.map((c) => plasChangeRowHtml(scen, c, opts.diagram ? { pill: '', compact: true } : {})).join('');
  const why = [];
  for (const c of pg.changes) { const w = plasBlockedWhy(scen, c, lesioned); if (w && why.indexOf(w) < 0) why.push(w); }
  const badge = opts.badge || { text: i18nT('Simplified model'), cls: 'mid' };
  const zoomBtn = plasBtn('zoom', `<span class="plas-long">${i18nT('Zoom into one connection')}</span><span class="plas-short">${i18nT('Zoom in')}</span>`, 'plas-zoom', ` title="${i18nT('Zoom into one connection')}"`);
  let next;
  if (last && opts.streaming) next = `<button class="text-btn primary plas-btn plas-next" type="button" disabled>${i18nT('Writing the next part…')}</button>`;
  else next = plasBtn('next', last ? i18nT('Finish') : i18nT('Next'), 'primary plas-next', ' aria-keyshortcuts="ArrowRight"');
  return `
    <div class="plas-head"><span class="plas-step">${i18nT('{name} · {n} of {total}', { name: plasEsc(opts.name || ''), n: i + 1, total: total + (opts.streaming ? '+' : '') })}</span><span class="badge ${badge.cls} plas-fixed">${plasEsc(badge.text)}</span></div>
    <div class="plas-body">
      ${opts.notice ? `<p class="plas-note">${plasEsc(opts.notice)}</p>` : ''}
      ${i === 0 && opts.hook ? `<p class="plas-hook">${plasEsc(opts.hook)}</p>` : ''}
      <h2 class="plas-title">${plasEsc(st.label)}</h2>
      <p class="plas-plain">${plasEsc(plain)}</p>
      <div class="plas-changes">${rows}</div>
      ${why.map((w) => `<p class="plas-why">${plasEsc(w)}</p>`).join('')}
      <details class="plas-more"><summary>${i18nT('More')}</summary>
        ${st.text && st.text !== plain ? `<p>${plasEsc(st.text)}</p>` : ''}
        ${plasScienceWords(scen, pg)}
        ${opts.evidence || ''}
        ${opts.zoomInMore ? `<div class="plas-zoomrow">${zoomBtn}</div>` : ''}
        <label class="plas-auto"><input type="checkbox" data-act="auto"${opts.auto ? ' checked' : ''}> ${i18nT('Play the next steps by themselves')}</label>
        <p>${plasBtn('details', i18nT('Details for the curious'), 'plas-quiet')}</p>
        ${opts.diagram ? `<p class="plas-dgm-more">${i18nTK(PLAS_DGM_MORE)}</p>` : ''}
      </details>
    </div>
    <div class="plas-foot">
      ${plasBtn('back', i18nT('Back'), 'plas-back', i === 0 ? ' disabled' : ' aria-keyshortcuts="ArrowLeft"')}
      ${opts.zoomHere ? zoomBtn : ''}
      ${opts.auto ? plasBtn('auto-off', i18nT('Stop autoplay'), 'plas-quiet') : ''}
      ${next}
    </div>`;
}

/* ---------- the card ---------- */

function plasEnsureChrome() {
  if (typeof document === 'undefined') return;
  const host = document.getElementById('app') || document.body;
  if (!plas.card) {
    const el = document.createElement('section');
    el.id = 'plas-card';
    el.className = 'glass plas-card';
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-label', i18nT('Story'));
    host.appendChild(el);
    plas.card = el;
    plasOn(el, 'click', plasOnCardClick);
    // an opened fold may sit below the card's scroll edge: bring what it revealed into view
    el.addEventListener('toggle', (e) => {
      const d = e.target;
      if (plas.view === 'start') uiFrameSync();
      if (d && d.tagName === 'DETAILS' && d.open && d.scrollIntoView) d.scrollIntoView({ block: 'nearest', behavior: plasReducedMotion() ? 'auto' : 'smooth' });
    }, true);
    plasOn(el, 'change', (e) => {
      const t = e.target;
      if (t && t.dataset && t.dataset.act === 'auto') { plas.auto = !!t.checked; plas.hold = 0; plasRenderCard(); }
    });
    plasOn(el, 'keydown', (e) => {
      if (e.target && e.target.tagName === 'TEXTAREA' && (e.metaKey || e.ctrlKey) && (e.key === 'Enter' || e.key === 'NumpadEnter')) { e.preventDefault(); plasWriteOwn(); }
    });
    const hoverOn = () => { plas.hover = true; };
    const hoverOff = () => { plas.hover = false; };
    plasOn(el, 'mouseenter', hoverOn); plasOn(el, 'mouseleave', hoverOff);
    plasOn(el, 'focusin', hoverOn); plasOn(el, 'focusout', hoverOff);
  }
  if (!plas.row) {
    // one row under the top bar: "← Stories", then the Brain | Diagram switch
    const row = document.createElement('div');
    row.id = 'plas-row';
    row.className = 'plas-row';
    // before the card in the DOM, so Tab reaches the row (shown at the top) before the card's buttons
    if (plas.card && plas.card.parentNode === host) host.insertBefore(row, plas.card); else host.appendChild(row);
    plas.row = row;
  }
  if (!plas.home) {
    const b = document.createElement('button');
    b.id = 'plas-home';
    b.type = 'button';
    b.className = 'text-btn plas-home';
    b.textContent = i18nT('← Stories');
    b.hidden = true;
    plas.row.appendChild(b);
    plas.home = b;
    plasOn(b, 'click', () => plasGoHome());
  }
  if (!plas.sw) {
    const sw = document.createElement('div');
    sw.id = 'plas-viewswitch';
    sw.className = 'pld-switch';
    sw.setAttribute('role', 'group');
    sw.setAttribute('aria-label', i18nT('How to show the story'));
    sw.hidden = true;
    sw.innerHTML = `<button type="button" data-dview="brain" aria-pressed="true">${i18nT('Brain')}</button>`
      + `<button type="button" data-dview="diagram" aria-pressed="false" title="${i18nT('A plain picture of just this step')}">${i18nT('Diagram')}</button>`
      + '<span class="pld-sr" aria-live="polite"></span>';
    plas.row.appendChild(sw);
    plas.sw = sw;
    plasOn(sw, 'click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-dview]') : null;
      if (b) plasSetView(b.dataset.dview, true);
    });
  }
}

/* ---------- Brain | Diagram ---------- */

function plasLoadView() {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(PLAS_VIEW_KEY) === 'diagram' ? 'diagram' : 'brain'; } catch (err) { return 'brain'; }
}
function plasSaveView(v) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(PLAS_VIEW_KEY, v); } catch (err) { /* private mode */ }
}

/** The diagram is shown on story pages and the end card, never on the start, writing or refusal views. */
function plasDiagramWanted() {
  return plas.dview === 'diagram' && (plas.view === 'page' || plas.view === 'end') && !!plas.scen && !!plas.sim && !plvCloseupActive();
}

function plasSyncSwitch() {
  const sw = plas.sw;
  if (!sw) return;
  const show = (plas.view === 'page' || plas.view === 'end') && !plvCloseupActive();
  if (sw.hidden === show) sw.hidden = !show;
  if (!sw.querySelectorAll) return;
  sw.querySelectorAll('[data-dview]').forEach((b) => {
    const v = b.dataset.dview === plas.dview ? 'true' : 'false';
    if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v);
  });
}

/** After the diagram has gone: the brain's own state comes back (tags via CSS, idle drift on the end card). */
function plasBrainBack() {
  plvShowTags(true);
  const sc = plas.app && plas.app.scene;
  if (sc && plas.view === 'end' && !plas.reduced) sc.setIdleRotate(true);
}

/**
 * The reader pressed Brain or Diagram (animate), or the mode restores the saved choice. Only a press
 * lifts the regions out of the brain; a page that had not changed yet replays in the diagram.
 */
function plasSetView(v, animate) {
  const next = v === 'diagram' ? 'diagram' : 'brain';
  if (next === plas.dview) return;
  plas.dview = next;
  plasSaveView(next);
  const live = plas.sw && plas.sw.querySelector ? plas.sw.querySelector('.pld-sr') : null;
  if (live) live.textContent = next === 'diagram' ? i18nT('Diagram: showing only the part of the story this step is about.') : i18nT('Brain view.');
  if (next === 'diagram') {
    if (plvCloseupActive()) { plvCloseupAbort(); plas.zoom = null; }
    plasRenderCard();
    if (plasDiagramWanted()) {
      const replay = plas.view === 'page' && !plas.learned;
      const page = plas.page;
      pldShow(animate, () => { if (replay && plas.dview === 'diagram' && plas.view === 'page' && plas.page === page) plasGoPage(page); });
    }
  } else {
    plasRenderCard();
    pldHide(animate, plasBrainBack);
  }
  plasSyncSwitch();
}

/** Every frame: keep the diagram in step with the view (it draws from plas, it has no clock). */
function plasDiagramFrame(dt) {
  const want = plasDiagramWanted();
  if (want && !pldIsOn()) pldShow(false);
  else if (!want && pldIsOn() && !pldDropping()) { pldClose(); plasBrainBack(); }
  plasSyncSwitch();
  // after the areas have dropped back into the brain, its own links fade in over 0.3 s (no pop)
  if (plas.arcIn != null) {
    if (pldIsOn()) plas.arcIn = null;
    else {
      plas.arcIn += dt;
      const x = Math.min(1, plas.arcIn / PLAS_ARC_IN);
      plvSetVeil(1 - x * x * (3 - 2 * x));
      if (x >= 1) plas.arcIn = null;
    }
  }
  if (pldIsOn()) pldFrame(dt);
}

function plasDiagramCtx() {
  return {
    plas, app: plas.app, plain: plasPlain, lesioned: plasLesioned, brainVeil: plasBrainVeil,
    brainLand: () => { plas.arcIn = 0; },
    toggleWhole: () => { plas.dwhole = !plas.dwhole; },
    cardHtmls: () => plas.pages.map((pg, i) => plasPageHtml(plas.scen, pg, plasPageOpts(i))),
  };
}

function plasSetChromeClass() {
  const appEl = plasEl('app');
  if (!appEl || !appEl.classList) return;
  appEl.classList.add('plas-on');
  appEl.classList.toggle('plas-comparing', !!plas.comparison);
  appEl.classList.toggle('plas-story', plas.view !== 'start');
  if (plas.home) plas.home.hidden = plas.view === 'start';
  plasSyncSwitch();
  // A story's links run inside the brain, so the outer layer stays see-through for the whole story
  // instead of switching when the first page begins.
  const sc = plas.app && plas.app.scene;
  if (sc && sc.setCortexStyle) sc.setCortexStyle(plas.comparison
    ? (plasCompareRegion() === 'nucleus_accumbens' ? 'glass' : 'surface') : plas.view !== 'start' ? 'glass' : 'auto');
}

function plasCompareRegion() {
  const phase = plas.comparison.phase;
  if (phase === 'review') return null;
  return phase === 'feedback' ? 'nucleus_accumbens' : 'a1';
}

function plasEndCompare() {
  if (!plas.comparison) return;
  plas.comparison = null;
  plvSetStoryActive(true);
  rtagRemove();
  const sc = plas.app.scene;
  sc.clearHighlights();
  sc.setFocusStyle('context');
  sc.setCortexStyle('auto');
  sc.setIdleRotate(!plas.reduced);
}

function plasCompare(action) {
  if (action === 'home' || action === 'story') {
    plasEndCompare();
    if (action === 'story') plasPlayExample('bell');
    else plasRenderCard();
    const target = action === 'story' ? '.plas-next' : '[data-act="pred-start"]';
    plas.card.querySelector(target)?.focus({ preventScroll: true });
    return;
  }
  const sc = plas.app.scene;
  if (action === 'start') {
    if (plas.view !== 'start') plasGoHome();
    plas.comparison = predictStart();
    plvSetStoryActive(false);
    plas.ownOpen = false;
    setPanelCollapsed(true);
    sc.resetView();
    sc.setIdleRotate(false);
    sc.setFocusStyle('only');
  } else {
    if (!plas.comparison) return;
    plas.comparison = predictAdvance(plas.comparison, action);
  }
  const id = plasCompareRegion();
  sc.clearHighlights();
  if (id && !plasLesioned(id)) sc.highlight(id, 1, PLAS_ACCENT);
  const replay = ['slow', 'normal', 'fast', 'once', 'repeat'].includes(action);
  const body = plas.card.querySelector('.plc-body');
  const scroll = replay ? body.scrollTop : 0;
  const expanded = replay ? [...body.querySelectorAll('details[open]')].map(d => d.className) : [];
  plasRenderCard();
  const updated = plas.card.querySelector('.plc-body');
  for (const d of updated.querySelectorAll('details')) if (expanded.includes(d.className)) d.open = true;
  updated.scrollTop = scroll;
  const next = replay ? `[data-act="pred-${action}"]` : '.plc-title';
  const el = plas.card.querySelector(next);
  if (!replay) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

function plasOnCardClick(e) {
  const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
  if (!b || b.disabled) return;
  const act = b.dataset.act;
  if (act.startsWith('pred-')) { plasCompare(act.slice(5)); return; }
  if (act === 'auto') return;              // the checkbox: handled on 'change'
  if (act === 'story') { plasPlayExample(b.dataset.arche); return; }
  if (act === 'own') { plas.ownOpen = !plas.ownOpen; plasRenderCard(); const i = plasEl('plas-input'); if (i && plas.ownOpen) i.focus(); return; }
  if (act === 'write') { plasWriteOwn(); return; }
  if (act === 'key') { scOpenSettings(); return; }
  if (act === 'stop') { if (plas.ctl) { try { plas.ctl.abort(); } catch (err) { /* ignore */ } } return; }
  if (act === 'next') { plasNext(); return; }
  if (act === 'back') { plasBack(); return; }
  if (act === 'zoom') { plasZoom(); return; }
  if (act === 'cu-next') { plvCloseupNext(); plasRenderCard(); return; }
  if (act === 'cu-prev') { plvCloseupPrev(); plasRenderCard(); return; }
  if (act === 'cu-home') { plasZoomHome(); return; }
  if (act === 'replay') { plasWhatIfUndo(true); plasStartStory(); return; }
  if (act === 'other') { const a = plasTemplateInfo(); plasPlayExample(a && a.id === 'name' ? 'bike' : 'name'); return; }
  if (act === 'whatif') { plasWhatIf(); return; }
  if (act === 'whatif-undo') { plasWhatIfUndo(); return; }
  if (act === 'details') { plasOpenDetails(); return; }
  if (act === 'auto-off') { plas.auto = false; plasRenderCard(); return; }
  if (act === 'home') { plasGoHome(); return; }
}

function plasRenderCard() {
  plasEnsureChrome();
  const el = plas.card;
  if (!el) return;
  plasSetChromeClass();
  let html = '';
  el.classList.remove('plas-learned');
  if (plas.comparison) html = plcHtml(plas.comparison);
  else if (plvCloseupActive() && plas.zoom) html = plasZoomHtml();
  else if (plas.view === 'start') html = plasStartHtml();
  else if (plas.view === 'writing') html = plasWritingHtml();
  else if (plas.view === 'end') html = plasEndHtml();
  else {
    const pg = plas.pages[plas.page];
    if (!pg) html = plasWritingHtml();
    else html = plasPageHtml(plas.scen, pg, plasPageOpts(plas.page));
  }
  el.innerHTML = html;
  el.classList.toggle('plas-card-end', plas.view === 'end');
  if (typeof uiFrameSync === 'function') uiFrameSync();
  if (plas.view === 'page' && plas.learned) plasCardLearned();
  if (plas.view === 'page' && plas.nudged) { const n = el.querySelector && el.querySelector('.plas-next'); if (n && n.classList) n.classList.add('plas-nudge'); }
}

/** The card options for page i (also used to measure the tallest page for the diagram's layout). */
function plasPageOpts(i) {
  const pg = plas.pages[i];
  const dgm = plas.dview === 'diagram';
  // the close-up is a brain-view feature: in the diagram it is not offered (and zoomUsed is untouched)
  const eligible = !dgm && plasZoomEligible(pg);
  const firstEligible = plas.pages.findIndex((p) => plasZoomEligible(p));
  const zoomHere = eligible && !plas.zoomUsed && firstEligible === i;
  return {
    index: i, total: plas.pages.length, streaming: plas.streaming, name: plasStoryName(), badge: plasCardBadge(),
    hook: plas.scen.hook || '', notice: i === 0 && plas.notice ? plas.notice.text : '',
    zoomHere, zoomInMore: eligible && !zoomHere, auto: plas.auto, evidence: plasEvidenceLine(),
    lesioned: plasLesioned, diagram: dgm,
  };
}

/** Show the change on the card: bars move to their new length while the 3D link grows. */
function plasCardLearned() {
  const el = plas.card;
  if (!el || !el.classList) return;
  el.classList.add('plas-learned');
  if (!el.querySelectorAll) return;
  el.querySelectorAll('.plas-meter-now').forEach((m) => { if (m.dataset && m.dataset.to) m.style.width = m.dataset.to + '%'; });
}

function plasStartHtml() {
  const key = llmStoredKey();
  const n = plas.notice;
  const cards = PLX_ARCHETYPES.filter((a) => a.chip).map((a) =>
    `<button class="plas-choice" type="button" data-act="story" data-arche="${plasEsc(a.id)}"><span class="plas-choice-t">${plasEsc(a.chip)}</span><span class="plas-choice-s">${plasEsc(a.sub || '')}</span></button>`).join('');
  let own = '';
  if (plas.ownOpen) {
    const sandbox = scSandboxed();
    own = `<div class="plas-own">
      <textarea id="plas-input" class="search sc-input" rows="2" maxlength="${PLAS_MAX_INPUT}" placeholder="${i18nT('What are you learning? For example: a new language, juggling, chess openings')}">${plasEsc(plas.text)}</textarea>
      <div class="plas-own-row">${key && !sandbox ? plasBtn('write', i18nT('Write my story'), 'primary') : plasBtn('write', i18nT('Show the closest example'), '')}</div>
      <p class="plas-small">${key && !sandbox
        ? i18nT('An AI (<span class="mono">{model}</span>) writes the story with your own OpenRouter key, which stays in this browser. AI stories are not checked.', { model: plasEsc(llmStoredModel()) })
        : (sandbox ? i18nT('Writing your own story can’t run inside this preview. Open the hosted version to use a key.')
          : `${i18nT('To get a story written for your words, add your own OpenRouter key.')} ${plasBtn('key', i18nT('Add a key'), 'plas-quiet')}`)}</p>
    </div>`;
  }
  return `
    <div class="plas-body">
      ${n ? `<div class="plas-note${n.kind === 'refusal' ? ' plas-refusal' : ''}">${n.title ? `<strong>${plasEsc(n.title)}</strong> ` : ''}${plasEsc(n.text)}</div>` : ''}
      <h2 class="plas-title plas-hero">${i18nT('When you practise something, some connections in your brain get stronger and others weaker. Watch it happen.')}</h2>
      <div class="plas-choices">${cards}</div>
      <button class="plc-start" type="button" data-act="pred-start">
        <span>${i18nT('You and AI')}</span><small>${i18nT('Compare your predictions in eight rounds')}</small>
      </button>
      <button class="plas-quiet plas-own-toggle" type="button" data-act="own" aria-expanded="${plas.ownOpen ? 'true' : 'false'}">${i18nT('Write your own…')} <span class="plas-small">${i18nT('(needs your own AI key)')}</span></button>
      ${own}
    </div>`;
}

function plasWritingHtml() {
  const arrived = plas.scen ? plas.scen.links.length : 0;
  return `
    <div class="plas-head"><span class="plas-step">${plasEsc((plas.scen && plas.scen.title) || i18nT('Your story'))}</span><span class="badge low plas-fixed">${plasAiBadge()}</span></div>
    <div class="plas-body">
      <h2 class="plas-title"><span class="sc-spinner" aria-hidden="true"></span> ${i18nT('Writing your story…')}</h2>
      <p class="plas-plain">${i18nT('An AI is choosing the brain areas and what changes at each step. The app checks it, works out the strengths and draws it.')}</p>
      ${arrived ? `<p class="plas-small">${arrived === 1 ? i18nT('{n} connection so far.', { n: arrived }) : i18nT('{n} connections so far.', { n: arrived })}</p>` : ''}
    </div>
    <div class="plas-foot">${plasBtn('stop', i18nT('Stop'), '')}</div>`;
}

function plasEndHtml() {
  const scen = plas.scen;
  if (!scen || !plas.sim) return '';
  const a = plasTemplateInfo();
  const m = plas.meta || {};
  const badge = plasCardBadge();
  const hasDa = scen.stages.some((s) => s.changes.some((c) => c.mech === 'dopamine_gated'));
  const dgm = plas.dview === 'diagram';
  let rows, lead = '';
  if (plas.whatIf && plas.ghost) {
    lead = dgm
      ? `<p class="plas-plain">${i18nT('Without the good-surprise signal, the changes that need it don’t stick. Dotted threads show what a connection had with the signal and lacks without it. “Same” means the signal made no difference there.')}</p>`
      : `<p class="plas-plain">${i18nT('Without the good-surprise signal, the changes that need it don’t stick. Each small line shows where a connection ended up with the signal, and the bar shows where it ends up without it. “Same” means the signal made no difference there.')}</p>`;
    // the links the experiment changed come first, so the result is the first thing under the words
    rows = scen.links.map((l, k) => {
      const before = plas.ghost.final[k], after = plas.sim.final[k];
      return { k, before, after, dir: plpDir(after - before) };
    }).sort((x, y) => (x.dir === 'none') - (y.dir === 'none') || x.k - y.k)
      .map((c) => plasChangeRowHtml(scen, c, { pill: '', words: [i18nT('▲ stronger'), i18nT('▼ weaker'), i18nT('same')], compact: dgm })).join('');
  } else {
    rows = scen.links.map((l, k) => {
      const before = l.w0, after = plas.sim.final[k];
      const blocked = plas.sim.blocked.indexOf(k) >= 0;
      // "overall": a link can weaken on one page and still end the story stronger than it started
      return plasChangeRowHtml(scen, { k, before, after, dir: plpDir(after - before), blocked, mech: '' },
        { pill: blocked ? i18nT('switched off') : '', words: [i18nT('▲ stronger overall'), i18nT('▼ weaker overall'), i18nT('no change')], compact: dgm });
    }).join('');
  }
  const ev = m.source === 'llm'
    ? `<span class="badge low">${plasAiBadge()}</span>`
    : `<span class="badge mid">${plasEsc(a ? i18nTK(PLAS_TIER_PLAIN[a.evidence_tier] || PLAS_TIER_PLAIN.estimated) : i18nT('Simplified model'))}</span>`;
  let sure;
  if (m.source === 'llm') {
    sure = `<p>${i18nT('An AI wrote this story and nothing checks its science. The app only checks that the brain areas exist, works out every strength itself and draws it.')}</p>
      ${scen.takeaway_detail ? `<p class="plas-more-h">${i18nT('In science words')}</p><p>${plasEsc(scen.takeaway_detail)}</p>` : ''}
      ${scen.rationale ? `<p class="plas-more-h">${i18nT('Why the AI chose these areas')}</p><p>${plasEsc(scen.rationale)}</p>` : ''}
      ${m.partial ? `<p>${i18nT('The answer stopped early, so this is the part that arrived.')}</p>` : ''}`;
  } else if (a) {
    sure = `<p>${plasEsc(a.sure_plain || '')}</p>
      <p class="plas-more-h">${i18nT('In science words')}</p>
      <p>${plasEsc(scen.takeaway_detail || a.takeaway_detail || '')}</p>
      <p>${i18nT('Evidence: {tier}.', { tier: plasEsc(PLAS_TIER_SCIENCE[a.evidence_tier] ? i18nTK(PLAS_TIER_SCIENCE[a.evidence_tier]) : a.evidence_tier) })} ${plasEsc(a.tier_reason)} ${plasEsc(a.caveat)}</p>
      <p>${i18nT('The story is a hand-written example; the app’s simple model worked out every strength.')}</p>`;
  } else sure = `<p>${i18nT('The app’s simple model worked out every strength.')}</p>`;
  const other = m.source === 'llm' ? plasBtn('home', i18nT('Try a built-in story'), 'plas-quiet') : plasBtn('other', a && a.id === 'name' ? i18nT('Try: riding a bike') : i18nT('Try: learning a name'), 'plas-quiet');
  const whatIf = hasDa ? (plas.whatIf ? plasBtn('whatif-undo', i18nT('Bring the good surprise back'), '') : plasBtn('whatif', i18nT('What if there’s no good surprise?'), '')) : '';
  return `
    <div class="plas-head"><span class="plas-step">${i18nT('{name} · the end', { name: plasEsc(plasStoryName()) })}</span><span class="badge ${badge.cls} plas-fixed">${plasEsc(badge.text)}</span></div>
    <div class="plas-body">
      ${lead ? `<p class="plas-kicker">${i18nT('An experiment')}</p><h2 class="plas-title plas-takeaway">${i18nT('What if there’s no good surprise?')}</h2>${lead}`
    : `<p class="plas-kicker">${i18nT('What to remember')}</p>
      <h2 class="plas-title plas-takeaway">${plasEsc(scen.takeaway || i18nT('Practice changed which connections are strong.'))}</h2>
      <p class="plas-small">${dgm ? i18nT('Each shape is one whole brain area; more threads means a stronger link. Dotted threads are the ones a connection lost over the whole story.') : i18nT('The small line marks where each connection started; the bar shows where it ended, over the whole story.')}</p>`}
      <div class="plas-changes">${rows}</div>
      <p class="plas-ev">${ev}</p>
      <details class="plas-more"><summary>${i18nT('How sure is science about this?')}</summary>${sure}</details>
    </div>
    <div class="plas-foot plas-foot-end">
      ${plasBtn('replay', i18nT('Replay'), 'primary')}
      ${whatIf}
      <span class="plas-foot-links">${other}${plasBtn('details', i18nT('Details for the curious'), 'plas-quiet')}</span>
    </div>`;
}

/* ---------- close-up (opt-in, reader-paced, three steps) ---------- */

/** A page can be zoomed when it has a change that is not blocked and actually moves. */
function plasZoomEligible(pg) { return !!(pg && pg.changes.some((c) => !c.blocked && c.dir !== 'none')); }

/** The three close-up lines. Plain, at most about 20 words each; the direction follows the picture. */
export function plasZoomLines(z) {
  const dir = z ? z.dir : 'up';
  const mech = z ? z.mech : '';
  let third;
  if (z && z.blocked && mech === 'dopamine_gated') third = i18nT('The change was marked, but no good surprise followed, so it fades and nothing is added.');
  else if (z && z.blocked) third = i18nT('This connection can’t change right now: one end is switched off in Atlas.');
  else if (dir === 'down') third = i18nT('This time some receivers are taken away, so the same signal has a smaller effect. Weakening is part of learning too.');
  else if (dir === 'up' && mech === 'dopamine_gated') third = i18nT('A good-surprise signal (the purple blob) arrives too, so the change sticks: more receivers are added. The same signal now has a bigger effect.');
  else if (dir === 'up') third = i18nT('They land on receivers. After practice there are more receivers here, so the same signal has a bigger effect.');
  else third = i18nT('Nothing changes here on this step.');
  return [
    i18nT('You are zoomed in on one connection. One nerve cell sends signals here; the next one receives them.'),
    i18nT('A signal arrives, and the sending cell releases tiny chemical packets across a narrow gap.'),
    third,
  ];
}

function plasZoomHtml() {
  const z = plas.zoom;
  const step = Math.max(0, plvCloseupStep());
  const lines = plasZoomLines(z);
  const l = plas.scen && plas.scen.links[z.k];
  const last = step >= lines.length - 1;
  return `
    <div class="plas-head"><span class="plas-step">${i18nT('Zoomed in · {n} of 3', { n: step + 1 })}</span><span class="badge mid plas-fixed">${i18nT('Simplified model')}</span></div>
    <div class="plas-body">
      ${l && step === 0 ? `<p class="plas-hook">${i18nT('One connection on {from} → {to}', { from: plasEsc(plasPlain(l.from)), to: plasEsc(plasPlain(l.to)) })}</p>` : ''}
      <p class="plas-plain">${plasEsc(lines[step])}</p>
      <p class="plas-small">${i18nT('Drawn far bigger than real: the gap is about 20 millionths of a millimetre. One drawn connection stands for many.')}</p>
      <details class="plas-more"><summary>${i18nT('More')}</summary>
        <p class="plas-more-h">${i18nT('Science words')}</p>
        <ul class="plas-words">
          <li>${i18nT('Connection: a synapse')}</li>
          <li>${i18nT('Sending cell: the axon terminal, with its packets (vesicles) of glutamate')}</li>
          <li>${i18nT('Gap: the synaptic cleft, about 20 nanometres wide')}</li>
          <li>${i18nT('Receivers: AMPA receptors on a dendritic spine, which also grows when the link strengthens')}</li>
          ${z && z.mech === 'dopamine_gated' ? `<li>${i18nT('Purple blob: a dopamine fibre; its signal decides whether the change sticks (a three-factor rule)')}</li>` : ''}
        </ul>
      </details>
    </div>
    <div class="plas-foot">
      ${plasBtn('cu-prev', i18nT('Back'), '', step === 0 ? ' disabled' : '')}
      ${last ? '' : plasBtn('cu-next', i18nT('Next'), 'primary plas-next')}
      ${plasBtn('cu-home', i18nT('Back to the brain'), last ? 'primary' : 'plas-quiet')}
    </div>`;
}

function plasZoom() {
  if (plvCloseupActive() || plas.view !== 'page' || plas.dview === 'diagram') return;
  const pg = plas.pages[plas.page];
  if (!pg || !pg.changes.length) return;
  const c = pg.changes.find((x) => !x.blocked && x.dir === 'up') || pg.changes.find((x) => !x.blocked && x.dir !== 'none') || pg.changes[0];
  const link = plas.scen.links[c.k];
  if (!link) return;
  const ok = plvCloseupStart({
    regionId: link.to, wBefore: c.before, wAfter: c.after, dir: c.blocked ? 'none' : c.dir, mech: c.mech, gate: c.blocked ? 0 : c.gate,
    onDone: () => {
      plas.zoom = null;
      plvShowTags(true);
      if (plas.view === 'page') { const p = plas.pages[plas.page]; if (p) plasActivate(p); }
      plasRenderCard();
    },
  });
  if (!ok) return;
  plas.zoomUsed = true;
  plas.zoom = { k: c.k, dir: c.blocked ? 'none' : c.dir, mech: c.mech, blocked: c.blocked };
  plvShowTags(false);
  plvSetAllActivity(0);           // pause the link signals while the bubble is open
  plasRenderCard();
}

function plasZoomHome() {
  plvCloseupBack();
  plas.zoom = null;
  plasRenderCard();
}

/* ---------- side panel: "Details for the curious" ---------- */

function plasPanelOpen() {
  const p = plasEl('side-panel');
  return !!(p && p.classList && !p.classList.contains('collapsed'));
}

function plasRenderPanel(keepOpen) {
  const open = keepOpen === undefined ? plasPanelOpen() : keepOpen;
  const key = llmStoredKey();
  const keyLine = key
    ? i18nT('Writing your own stories uses <span class="mono">{model}</span> with your OpenRouter key, which stays in this browser.', { model: plasEsc(llmStoredModel()) })
    : i18nT('No AI key connected: you can watch the built-in stories.');
  const body = setSidePanel(`
    <div class="panel-title">${i18nT('Plasticity')}</div>
    <div class="panel-sub">${i18nT('Details for the curious: the numbers behind the story.')}</div>
    <div id="plas-details-body">${plas.scen && plas.sim ? '' : `<p class="muted">${i18nT('Pick a story first. Its numbers, “what if” sliders and connection table appear here.')}</p>`}</div>
    <p class="muted plas-panel-foot">${keyLine} <a href="#" id="plas-key">${i18nT('AI key settings')}</a> · <a href="#" id="plas-how">${i18nT('How this model works')}</a></p>`);
  plasOn(plasEl('plas-key'), 'click', (e) => { e.preventDefault(); scOpenSettings(); });
  plasOn(plasEl('plas-how'), 'click', (e) => { e.preventDefault(); openDrawer('plasticity'); });
  if (body) plasRenderDetails();
  setPanelCollapsed(!open);
}

function plasOpenDetails() {
  plasRenderPanel(true);
  setPanelCollapsed(false);
}

/** The learning curve: P per round, a dot at the current step, stage ticks, moons on sleep stages, ghost line. */
function plasDrawChart() {
  const cv = plasEl('plas-chart');
  if (!cv || !cv.getContext || !plas.sim) return;
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const w = Math.max(120, cv.clientWidth || 280), h = 96;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const rounds = plas.sim.rounds;
  const n = Math.max(rounds.length, 2);
  const padL = 8, padR = 10, padT = 12, padB = 10;
  const X = (i) => padL + (w - padL - padR) * ((i + 1) / n);
  const Y = (p) => padT + (h - padT - padB) * (1 - p);
  g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1;
  for (const p of [0, 0.5, 1]) { g.beginPath(); g.moveTo(padL, Y(p)); g.lineTo(w - padR, Y(p)); g.stroke(); }
  let prevStage = -1;
  rounds.forEach((r, i) => {
    if (r.stage !== prevStage) {
      prevStage = r.stage;
      const x = X(i) - (w - padL - padR) / n / 2;
      g.strokeStyle = 'rgba(255,255,255,0.10)'; g.beginPath(); g.moveTo(x, padT - 6); g.lineTo(x, h - padB); g.stroke();
      if (plas.scen && plas.scen.stages[r.stage] && plas.scen.stages[r.stage].sleep) {
        g.fillStyle = 'rgba(200,190,255,0.75)'; g.font = '10px sans-serif'; g.fillText('☾', x + 3, padT + 1);
      }
    }
  });
  const line = (pts, color, width, dash) => {
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash || []);
    g.beginPath(); g.moveTo(padL, Y(0));
    pts.forEach((p, i) => g.lineTo(X(i), Y(p)));
    g.stroke(); g.setLineDash([]);
  };
  if (plas.ghost && plas.ghost.rounds.length) line(plas.ghost.rounds.map((r) => r.P), 'rgba(185,192,212,0.45)', 1.2, [4, 3]);
  line(rounds.map((r) => r.P), '#eeb9a4', 2);
  const pg = plas.view === 'page' ? plas.pages[plas.page] : null;
  const cur = pg ? pg.r1 : rounds.length - 1;
  if (rounds[cur]) { g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(X(cur), Y(rounds[cur].P), 3.6, 0, Math.PI * 2); g.fill(); }
}

function plasRenderDetails() {
  const body = plasEl('plas-details-body');
  if (!body || !plas.scen || !plas.sim) return;
  const app = plas.app || {};
  const mods = app.modulators || {};
  const da = typeof mods.dopamine === 'number' ? mods.dopamine : 0.25;
  const co = typeof mods.cortisol === 'number' ? mods.cortisol : 0.2;
  const les = plasLesions();
  const fin = plas.sim.final;
  const pg = plas.view === 'page' ? plas.pages[plas.page] : null;
  const rows = plas.scen.links.map((l, k) => {
    const mechs = [];
    for (const s of plas.scen.stages) for (const c of s.changes) if (c.link === l.id && mechs.indexOf(c.mech) < 0) mechs.push(c.mech);
    const now = pg ? (plas.learned ? pg.after[k] : pg.before[k]) : fin[k];
    return `<tr><td>${plasEsc(plasPlain(l.from))} → ${plasEsc(plasPlain(l.to))}${l.blocked ? ` <span class="badge danger">${i18nT('switched off')}</span>` : ''}
      <div class="muted">${plasEsc(plasRegionName(l.from))} → ${plasEsc(plasRegionName(l.to))}</div></td>
      <td class="mono">${i18nN(l.w0, 2)} → ${i18nN(typeof now === 'number' ? now : l.w0, 2)}<div class="muted">${i18nT('end {w}', { w: i18nN(typeof fin[k] === 'number' ? fin[k] : l.w0, 2) })}</div></td>
      <td>${mechs.map((m) => `<span class="plas-pill">${plasEsc(PLL_MECHS[m] ? i18nTK(PLL_MECHS[m].short) : m)}</span>`).join(' ')}</td></tr>`;
  }).join('');
  const d = plas.scen.dropped || {};
  const ign = [];
  const n1 = (n, one, many) => (n === 1 ? one : many);
  if (d.region_ids) ign.push(n1(d.region_ids, i18nT('{n} unknown region', { n: d.region_ids }), i18nT('{n} unknown regions', { n: d.region_ids })));
  if (d.lines) ign.push(n1(d.lines, i18nT('{n} unusable line', { n: d.lines }), i18nT('{n} unusable lines', { n: d.lines })));
  if (d.links) ign.push(n1(d.links, i18nT('{n} unusable link', { n: d.links }), i18nT('{n} unusable links', { n: d.links })));
  if (d.changes) ign.push(n1(d.changes, i18nT('{n} unusable change', { n: d.changes }), i18nT('{n} unusable changes', { n: d.changes })));
  if (d.stages) ign.push(n1(d.stages, i18nT('{n} empty step', { n: d.stages }), i18nT('{n} empty steps', { n: d.stages })));
  if (d.capped) ign.push(i18nT('{n} over the size limit', { n: d.capped }));
  if (d.coerced) ign.push(n1(d.coerced, i18nT('{n} direction corrected to match the mechanism', { n: d.coerced }), i18nT('{n} directions corrected to match the mechanism', { n: d.coerced })));
  if (d.trimmed) ign.push(n1(d.trimmed, i18nT('{n} over-long text shortened', { n: d.trimmed }), i18nT('{n} over-long texts shortened', { n: d.trimmed })));
  const meta = plas.meta || {};
  body.innerHTML = `
    <h3>${i18nT('What if')}</h3>
    <div class="slider-row"><span class="label">${i18nT('Good-surprise signal (dopamine)')} <span class="badge low">${i18nT('direction only')}</span></span><span class="value" id="plas-da-v">${i18nN(da, 2)}</span>
      <input type="range" id="plas-da" min="0" max="1" step="0.01" value="${da}"></div>
    <div class="slider-row"><span class="label">${i18nT('Stress (cortisol)')} <span class="badge low">${i18nT('direction only')}</span></span><span class="value" id="plas-co-v">${i18nN(co, 2)}</span>
      <input type="range" id="plas-co" min="0" max="1" step="0.01" value="${co}"></div>
    <p class="muted">${i18nT('Re-runs the app’s simple model instantly; nothing is sent to the AI.')}</p>
    <p class="muted">${les.length ? i18nT('Switched off in Atlas: {names}.', { names: plasEsc(les.map(plasPlain).join(', ')) }) : i18nT('Nothing switched off in Atlas.')} <a href="#" id="plas-to-atlas">${i18nT('Switch areas off in Atlas')}</a></p>
    <h3>${i18nT('Connection strengths')}</h3>
    <table class="plas-table"><thead><tr><th>${i18nT('Link')}</th><th>${i18nT('Strength (0–1)')}</th><th>${i18nT('Rule')}</th></tr></thead><tbody>${rows}</tbody></table>
    <h3>${i18nT('How much changed, step by step')}</h3>
    <canvas id="plas-chart" class="plas-chart" aria-label="${i18nT('How much the connections changed, step by step')}"></canvas>
    <p class="muted plas-chart-note">${i18nT('Left to right: practice. Up: how far the connections have moved toward where the story takes them. The app’s simple model, not measured.')}${plas.ghost ? ' ' + i18nT('Dashed: without your “what if” changes.') : ''}</p>
    ${plas.scen.rationale ? `<h3>${i18nT('Why these areas')}</h3><p class="sc-rationale">${plasEsc(plas.scen.rationale)}</p>` : ''}
    <p class="muted">${meta.source === 'llm' ? (typeof plas.scen.confidence === 'number'
      ? i18nT('Written by <span class="mono">{model}</span> · its own confidence {c}', { model: plasEsc(meta.model || ''), c: i18nN(plas.scen.confidence, 2) })
      : i18nT('Written by <span class="mono">{model}</span> · no confidence given', { model: plasEsc(meta.model || '') })) : i18nT('Hand-written example')}${ign.length ? ' · ' + i18nT('Ignored: {list}', { list: plasEsc(ign.join(', ')) }) : ''}</p>
    ${plas.scen.screened && plas.scen.screened.flagged ? `<div class="note">${i18nT('Some wording reads like medical advice. It isn’t; this is a teaching sketch.')}</div>` : ''}`;
  const onSlider = (id, key, vid) => plasOn(plasEl(id), 'input', (e) => {
    const v = parseFloat(e.target.value);
    if (!plas.app.modulators) plas.app.modulators = {};
    plas.app.modulators[key] = v;
    plas.whatIf = null;
    const ve = plasEl(vid); if (ve) ve.textContent = i18nN(v, 2);
    plasResim(true);
  });
  onSlider('plas-da', 'dopamine', 'plas-da-v');
  onSlider('plas-co', 'cortisol', 'plas-co-v');
  plasOn(plasEl('plas-to-atlas'), 'click', (e) => { e.preventDefault(); if (window.switchMode) window.switchMode('atlas'); });
  plasDrawChart();
}

/** Refresh the numbers in the open panel (never while a slider is being dragged). */
function plasRefreshDetails() {
  if (!plasPanelOpen()) return;
  const da = plasEl('plas-da'), co = plasEl('plas-co');
  if (da && typeof document !== 'undefined' && (document.activeElement === da || document.activeElement === co)) { plasDrawChart(); return; }
  plasRenderDetails();
}

/* ---------- simulation ---------- */

function plasModsDiffer() {
  const m = (plas.app && plas.app.modulators) || {};
  return Math.abs((m.dopamine == null ? 0.25 : m.dopamine) - PLAS_BASE_MODS.dopamine) > 1e-6
    || Math.abs((m.cortisol == null ? 0.2 : m.cortisol) - PLAS_BASE_MODS.cortisol) > 1e-6;
}

function plasResim(keepPose) {
  if (!plas.scen) { plas.sim = plas.ghost = null; plas.pages = []; return; }
  const ctx = { lesions: plasLesions(), modulators: (plas.app && plas.app.modulators) || {} };
  plas.sim = plmSimulate(plas.scen, ctx);
  plas.ghost = (ctx.lesions.length || plasModsDiffer()) ? plmSimulate(plas.scen, { lesions: [], modulators: PLAS_BASE_MODS }) : null;
  plas.pages = plpPages(plas.scen, plas.sim);
  if (keepPose) {
    plasPoseNow('instant');
    if (plas.view === 'page' || plas.view === 'end') plasRenderCard();
  }
  plasRefreshDetails();
}

/** Put every link at the weight the current view shows. */
function plasPoseNow(style) {
  if (!plas.sim) return;
  let w;
  if (plas.view === 'end') w = plas.sim.final;
  else { const pg = plas.pages[plas.page]; w = pg ? (plas.learned ? pg.after : pg.before) : plas.scen.links.map((l) => l.w0); }
  w.forEach((x, k) => { const pk = plas.linkK.get(plas.scen.links[k].id); if (pk !== undefined) plvSetWeight(pk, x, style); });
}

/* ---------- pages ---------- */

function plasStoryRegions() {
  const ids = [];
  if (plas.scen) for (const l of plas.scen.links) for (const id of [l.from, l.to]) if (ids.indexOf(id) < 0) ids.push(id);
  return ids;
}

/** Plain tags on the brain: every story region, and a "▲ stronger" badge on each link that changed. */
function plasTags(pg, showChange) {
  const cur = new Set();
  if (pg) for (const c of pg.changes) { const l = plas.scen.links[c.k]; if (l) { cur.add(l.from); cur.add(l.to); } }
  const list = plasStoryRegions().map((id) => ({
    key: 'r:' + id, region: id, text: plasLesioned(id) ? i18nT('{name} (off)', { name: plasPlain(id) }) : plasPlain(id),
    cls: 'plas-tag-region' + (pg && !cur.has(id) ? ' plas-tag-dim' : ''),
  }));
  if (showChange) {
    const changes = pg ? pg.changes : plas.scen.links.map((l, k) => ({ k, dir: plpDir(plas.sim.final[k] - l.w0) }));
    for (const c of changes) {
      const l = plas.scen.links[c.k];
      const pk = l ? plas.linkK.get(l.id) : undefined;
      if (pk === undefined || pk < 0) continue;
      const dir = c.blocked ? 'none' : c.dir;
      list.push({ key: 'l:' + l.id, link: pk, text: dir === 'up' ? i18nT('▲ stronger') : (dir === 'down' ? i18nT('▼ weaker') : i18nT('no change')), cls: 'plas-tag-link plas-tag-' + dir });
    }
  }
  plvSetTags(list);
}

function plasActivate(pg) {
  plvSetAllActivity(0);
  if (!pg) return;
  for (const c of pg.changes) { const l = plas.scen.links[c.k]; const pk = l ? plas.linkK.get(l.id) : undefined; if (pk !== undefined) plvSetActivity(pk, 1); }
}

function plasHighlight(pg) {
  const sc = plas.app && plas.app.scene;
  if (!sc) return;
  sc.clearHighlights();
  plas.hlIds = [];
  if (!pg) return;
  const ids = new Set();
  for (const c of pg.changes) { const l = plas.scen.links[c.k]; if (l) { ids.add(l.from); ids.add(l.to); } }
  // Full weight puts the page's regions in focus: the scene greys every other part, so the
  // see-through brain shows only what this page is about.
  plas.hlIds = [...ids].filter((id) => !plasLesioned(id));
  for (const id of plas.hlIds) sc.highlight(id, 1, PLAS_ACCENT);
}

/**
 * The end card shows every link of the story, so every region the story touches stays in focus.
 * (Clearing the highlights here would leave the see-through brain showing ALL deep structures in
 * their own colours, a rainbow that has nothing to do with the story.)
 */
function plasHighlightStory() {
  const sc = plas.app && plas.app.scene;
  if (!sc) return;
  sc.clearHighlights();
  const ids = new Set();
  for (const l of (plas.scen && plas.scen.links) || []) { ids.add(l.from); ids.add(l.to); }
  plas.hlIds = [...ids].filter((id) => !plasLesioned(id));
  for (const id of plas.hlIds) sc.highlight(id, 1, PLAS_ACCENT);
}

/**
 * The Diagram view's extraction film, on the brain it leaves behind. arcs 0..1: the brain view's own
 * links and sparks fade out (1 = gone). hole 0..1: the regions in focus give up their amber fill for a
 * dark empty place (still in focus, so the rest of the brain stays as it was), because their real
 * shapes are now lifting out of them: an area is never shown twice. Both 0 puts everything back.
 */
function plasBrainVeil(arcs, hole) {
  plvSetVeil(arcs);
  const sc = plas.app && plas.app.scene;
  if (!sc) return;
  const h = hole < 0 ? 0 : (hole > 1 ? 1 : hole);
  const ar = (PLAS_ACCENT >> 16) & 255, ag = (PLAS_ACCENT >> 8) & 255, ab = PLAS_ACCENT & 255;
  const col = (Math.round(ar + (PLAS_HOLE[0] - ar) * h) << 16) | (Math.round(ag + (PLAS_HOLE[1] - ag) * h) << 8) | Math.round(ab + (PLAS_HOLE[2] - ab) * h);
  for (const id of plas.hlIds) sc.highlight(id, 1, col);
}

/** The strip of the view the story card leaves free: {top, bottom, h} in px (bottom = the card's top). */
function plasFreeBand() {
  const H = (typeof window !== 'undefined' && window.innerHeight) || 900;
  const r = (el) => (el && el.getBoundingClientRect ? el.getBoundingClientRect() : null);
  const W = (typeof window !== 'undefined' && window.innerWidth) || 1440;
  const tb = r(plasEl('topbar'));
  const cr = r(plas.card);
  let top = tb && tb.height > 0 ? tb.bottom : 56;
  // the data credit and the "← Stories" button sit just under the top bar: keep labels clear of them too
  const sc = plas.app && plas.app.scene;
  for (const el of [sc && sc.creditElement, plas.home]) {
    const b = r(el);
    if (b && b.height > 0 && b.height < H * 0.3) top = Math.max(top, b.bottom);
  }
  const bottom = cr && cr.height > 0 ? cr.top : H * 0.62;
  return { top, bottom, h: H, w: W };
}

/**
 * The card has grown taller than the one the camera was framed for, so it may cover a region.
 * A card that got shorter leaves the regions where they are (no camera move for nothing).
 */
function plasFrameStale() {
  if (plas.frameBottom == null) return false;
  return plasFreeBand().bottom < plas.frameBottom - 24;
}

/**
 * Ease the camera so the story's regions (and their tags) sit in the free strip above the story card,
 * measured from the card itself: a page with more rows, or the end card, is taller. The pose is
 * fitted by projecting the regions through a copy of the camera, so it holds for any viewing angle.
 * initial: the story start, which also turns the view toward the regions (as flyTo does); later
 * calls keep the reader's viewing direction and only re-aim and, if needed, step back a little.
 */
function plasFrame(initial) {
  const sc = plas.app && plas.app.scene;
  const cam = sc && sc.camera, ctl = sc && sc.controls;
  if (!sc || !plv.T || !cam || !ctl || !sc.flyToPose) return;
  const ids = plasStoryRegions();
  if (!ids.length) return;
  const T = plv.T;
  const pts = ids.map((id) => sc.centroid(id));
  const mid = pts[0].clone();
  for (let i = 1; i < pts.length; i++) mid.add(pts[i]);
  mid.multiplyScalar(1 / pts.length);
  let spread = 0;
  for (const p of pts) spread = Math.max(spread, p.distanceTo(mid));
  const narrow = typeof window !== 'undefined' && window.innerWidth < 760;
  const band = plasFreeBand();
  const pad = 18;                                     // half a tag, plus a little air
  const lo = band.top + pad, hi = Math.max(lo + 60, band.bottom - pad);
  const dir = cam.position.clone().sub(ctl.target);
  if (dir.lengthSq() < 1e-6) dir.set(0, 0.4, 1);
  dir.normalize();
  if (initial && mid.length() > 0.55) { dir.lerp(mid.clone().normalize(), 0.55); if (dir.lengthSq() < 1e-6) dir.set(0, 0.4, 1); dir.normalize(); }
  let dist = Math.min(4.4, Math.max(3.1, 2.2 + 1.6 * spread)) * (narrow ? 1.5 : 1);
  const target = mid.clone();
  // the "▲ stronger" tags sit on the middle of each arc, which can bulge above the regions
  // whole regions, not just their centres (a long strip like the movement area reaches far above its centre)
  const fit = [];
  for (let i = 0; i < ids.length; i++) {
    const more = sc.regionPoints ? sc.regionPoints(ids[i]) : null;
    if (more && more.length) for (const p of more) fit.push(p); else fit.push(pts[i]);
  }
  if (plas.scen) for (const l of plas.scen.links) {
    const L = plv.links && plv.links[plas.linkK.get(l.id)];
    if (L && L.curve && L.curve.getPointAt) fit.push(L.curve.getPointAt(0.5, new T.Vector3()));
  }
  // Fit the visible shell, including the cerebellum. Six poles alone miss
  // the silhouette of an oblique view on a portrait screen.
  const across = sc.shellPoints ? sc.shellPoints() : [];
  if (!across.length && sc.brainBox) {
    const bb = sc.brainBox(), c = bb.getCenter(new T.Vector3()), hs = bb.getSize(new T.Vector3()).multiplyScalar(0.5);
    for (const k of ['x', 'y', 'z']) for (const sg of [-1, 1]) { const q = c.clone(); q[k] += sg * hs[k] * 0.92; across.push(q); }
  }
  const probe = cam.clone();
  // The picker may still be sliding out of its column on this first frame.
  // Measure the story's final full-canvas projection, not the old offset.
  probe.zoom = 1;
  probe.clearViewOffset?.();
  probe.updateProjectionMatrix?.();
  const v = new T.Vector3();
  for (let it = 0; it < 6; it++) {
    probe.position.copy(target).addScaledVector(dir, dist);
    probe.up.copy(cam.up);
    probe.lookAt(target);
    probe.updateMatrixWorld(true);
    let top = Infinity, bot = -Infinity, left = Infinity, right = -Infinity;
    for (const p of fit) {
      v.copy(p).project(probe);
      const y = (1 - v.y) / 2 * band.h, x = (v.x + 1) / 2 * band.w;
      top = Math.min(top, y); bot = Math.max(bot, y);
      left = Math.min(left, x); right = Math.max(right, x);
    }
    for (const p of across) {
      v.copy(p).project(probe);
      const x = (v.x + 1) / 2 * band.w;
      left = Math.min(left, x); right = Math.max(right, x);
      const y = (1 - v.y) / 2 * band.h;
      top = Math.min(top, y); bot = Math.max(bot, y);
    }
    const span = bot - top, room = hi - lo;
    const spanX = right - left, roomX = Math.max(120, band.w - 2 * pad - (narrow ? 0 : 160));
    const err = (top + bot) / 2 - (lo + hi) / 2;     // px the regions sit below the middle of the strip
    const errX = (left + right) / 2 - band.w / 2;    // px right of the middle of the screen
    const over = Math.max(span / room, spanX / roomX);
    const tooBig = over > 1 && dist < 8;
    if (!tooBig && Math.abs(err) < 2 && Math.abs(errX) < 4) break;
    const tanH = Math.tan(((probe.fov) || 40) * Math.PI / 360);
    const upW = new T.Vector3().setFromMatrixColumn(probe.matrixWorld, 1).normalize();
    const rightW = new T.Vector3().setFromMatrixColumn(probe.matrixWorld, 0).normalize();
    target.addScaledVector(upW, -(err / band.h) * 2 * dist * tanH);   // aim lower to lift them
    target.addScaledVector(rightW, (errX / band.h) * 2 * dist * tanH); // and centre them across
    if (tooBig) dist = Math.min(8, dist * Math.min(1.5, over));        // step back so they fit
  }
  plas.frameBottom = band.bottom;
  sc.flyToPose(target.clone().addScaledVector(dir, dist), target, { duration: plas.reduced ? 0.05 : PLP_PACE.frame, ease: 'inOutCubic' });
}

/** Go to page i. frame: ease the camera first (story start). */
function plasGoPage(i, frame) {
  if (!plas.pages.length) return;
  if (plvCloseupActive()) { plvCloseupAbort(); plas.zoom = null; plvShowTags(true); }
  const target = Math.max(0, Math.min(i, plas.pages.length - 1));
  if (target !== 0 && plas.notice && plas.notice.kind !== 'refusal') plas.notice = null;
  plas.view = 'page';
  plas.page = target;
  plas.pt = frame && !plas.reduced ? -PLP_PACE.frame : 0;
  plas.begun = false; plas.learned = false; plas.ringed = false; plas.animDone = false;
  plas.idle = 0; plas.hold = 0; plas.nudged = false;
  plas.dwhole = false;
  const pg = plas.pages[target];
  pg.before.forEach((x, k) => { const pk = plas.linkK.get(plas.scen.links[k].id); if (pk !== undefined) plvSetWeight(pk, x, 'instant'); });
  plvSetAllActivity(0);
  plasTags(pg, false);
  if (plas.app && plas.app.scene) plas.app.scene.setIdleRotate(false);
  plasRenderCard();
  // frame after the card is drawn: the framing is measured against the card's height
  if (frame) plasFrame(true);
  else if (plasFrameStale()) plasFrame(false);
  plasRefreshDetails();
}

function plasStartStory() {
  plas.zoomUsed = false;
  plasGoPage(0, true);
}

function plasBeginPage(pg) {
  plas.begun = true;
  plasActivate(pg);
  plasHighlight(pg);
}

function plasLearn(pg, grow) {
  plas.learned = true;
  for (const c of pg.changes) {
    const l = plas.scen.links[c.k];
    const pk = l ? plas.linkK.get(l.id) : undefined;
    if (pk === undefined) continue;
    if (c.blocked || c.dir === 'none') { plvSweep(pk, true, grow); continue; }
    if (c.dir === 'up') { plvSweep(pk, false, grow * 0.8); plvSetWeight(pk, c.after, 'up', grow); }
    else { plvSetWeight(pk, c.after, 'down', grow); plvShed(pk); }
  }
  plasTags(pg, true);
  plasCardLearned();
  plasRefreshDetails();
}

function plasRingMoment(pg) {
  plas.ringed = true;
  const seen = new Set();
  for (const c of pg.changes) {
    const l = plas.scen.links[c.k];
    if (!l || seen.has(l.to) || c.blocked) continue;
    seen.add(l.to);
    plvRing(l.to, c.dir);
  }
}

function plasUpdate(dt) {
  plvUpdate(dt);
  if (plas.view !== 'page' || !plas.sim || plvCloseupActive()) return;
  const pg = plas.pages[plas.page];
  if (!pg) return;
  const R = plas.reduced;
  const sig = R ? PLP_PACE.reducedSignal : PLP_PACE.signal;
  const grow = R ? PLP_PACE.reducedGrow : PLP_PACE.grow;
  plas.pt += dt;
  if (plas.pt < 0) return;                       // the camera is still framing the story
  if (!plas.begun) plasBeginPage(pg);
  if (!plas.learned && plas.pt >= sig) plasLearn(pg, grow);
  if (!plas.ringed && plas.pt >= sig + grow * 0.7) plasRingMoment(pg);
  if (!plas.animDone && plas.pt >= plpPageSeconds(R)) { plas.animDone = true; plas.idle = 0; plas.hold = 0; }
  if (!plas.animDone) return;
  plas.idle += dt;
  if (!plas.nudged && plas.idle >= PLP_PACE.nudge && !R) {
    plas.nudged = true;
    const n = plas.card && plas.card.querySelector ? plas.card.querySelector('.plas-next') : null;
    if (n && n.classList) n.classList.add('plas-nudge');
  }
  if (plas.auto && !plas.hover) {
    plas.hold += dt;
    if (plas.hold >= plpHoldSeconds(plasStageWords(plas.scen.stages[pg.stage], pg))) plasNext();
  }
}

function plasNext() {
  if (plas.view !== 'page') return;
  if (plas.page < plas.pages.length - 1) { plasGoPage(plas.page + 1); return; }
  if (!plas.streaming) plasFinish();
}

function plasBack() {
  if (plas.view === 'end') { plasGoPage(plas.pages.length - 1); return; }
  if (plas.view === 'page' && plas.page > 0) plasGoPage(plas.page - 1);
}

function plasFinish() {
  if (!plas.sim) return;
  if (plvCloseupActive()) { plvCloseupAbort(); plas.zoom = null; plvShowTags(true); }
  plas.view = 'end';
  plas.auto = false;
  plas.sim.final.forEach((x, k) => { const pk = plas.linkK.get(plas.scen.links[k].id); if (pk !== undefined) plvSetWeight(pk, x, 'instant'); });
  plvSetAllActivity(0.35);
  plasTags(null, true);
  // (no idle drift behind the diagram: the brain is hidden there)
  if (plas.app && plas.app.scene) { plasHighlightStory(); if (!plas.reduced && !pldIsOn()) plas.app.scene.setIdleRotate(true); }
  plasRenderCard();
  if (plasFrameStale()) plasFrame(false);   // the end card is taller: keep the regions above it
  plasRefreshDetails();
}

/** End card experiment: rerun the model with no dopamine and compare (writes app.modulators like the slider). */
function plasWhatIf() {
  if (!plas.app || !plas.scen) return;
  if (!plas.app.modulators) plas.app.modulators = {};
  plas.whatIf = { dopamine: typeof plas.app.modulators.dopamine === 'number' ? plas.app.modulators.dopamine : PLAS_BASE_MODS.dopamine };
  plas.app.modulators.dopamine = 0;
  plasResim(false);
  plas.sim.final.forEach((x, k) => { const pk = plas.linkK.get(plas.scen.links[k].id); if (pk !== undefined) plvSetWeight(pk, x, 'down', 1.6); });
  plasTags(null, true);
  plasRenderCard();
  if (plasFrameStale()) plasFrame(false);
}

/** Put the shared dopamine level back after the experiment, without re-simulating (used on exit). */
function plasWhatIfRestore() {
  if (!plas.whatIf) return;
  if (plas.app) {
    if (!plas.app.modulators) plas.app.modulators = {};
    plas.app.modulators.dopamine = plas.whatIf.dopamine;
  }
  plas.whatIf = null;
}

function plasWhatIfUndo(silent) {
  if (!plas.whatIf || !plas.app) { plas.whatIf = null; return; }
  if (!plas.app.modulators) plas.app.modulators = {};
  plas.app.modulators.dopamine = plas.whatIf.dopamine;
  plas.whatIf = null;
  plasResim(false);
  if (silent) return;
  plas.sim.final.forEach((x, k) => { const pk = plas.linkK.get(plas.scen.links[k].id); if (pk !== undefined) plvSetWeight(pk, x, 'up', 1.6); });
  plasTags(null, true);
  plasRenderCard();
}

/* ---------- loading a story ---------- */

function plasReset() {
  if (plvCloseupActive()) plvCloseupAbort();
  plvClearLinks();
  plvSetTags([]);
  plvShowTags(true);
  plas.linkK.clear();
  plas.page = 0; plas.pt = 0; plas.begun = false; plas.learned = false; plas.ringed = false; plas.animDone = false;
  plas.zoom = null; plas.zoomUsed = false; plas.whatIf = null;
  plas.sim = plas.ghost = null;
  plas.pages = [];
  plas.hlIds = [];
  if (plas.app && plas.app.scene) plas.app.scene.clearHighlights();
}

/** Show a complete validated story (template or LLM result), starting at page 1. */
function plasLoad(scenario, meta, notice) {
  plasAbort();
  plasReset();
  const v = scenario && scenario.links && !('dropped' in scenario) ? plasValidateTemplate(scenario) : scenario;
  plas.scen = v;
  plas.meta = meta || { source: 'local' };
  plas.streaming = false;
  plas.notice = notice ? { kind: 'note', text: notice } : null;
  for (const l of v.links) plas.linkK.set(l.id, plvAddLink(l, { reveal: true }));
  plasResim(false);
  plasStartStory();
}

/** Templates are already valid, but they go through the same validator as model output. */
function plasValidateTemplate(a) {
  const v = pllValidateScenario(a, { lesions: plasLesions(), source: 'local' });
  v.title = a.title;
  return v;
}

/**
 * Open the start card with "Write your own" filled in (Scenario's "Try Plasticity →" hands its text over).
 * Call after switching to Plasticity. A story in progress is left for the start screen.
 */
export function plasPrefill(text) {
  const t = String(text == null ? '' : text).trim().slice(0, PLAS_MAX_INPUT);
  if (!t || !plas.app || plas.streaming) return false;
  plasEndCompare();
  if (plas.view !== 'start') plasGoHome();
  plas.text = t;
  plas.ownOpen = true;
  plasRenderCard();
  const i = plasEl('plas-input');
  if (i && i.focus) { try { i.focus({ preventScroll: true }); } catch (err) { /* old browser */ } }
  return true;
}

function plasPlayExample(id) {
  const a = plxTemplate(id);
  plas.text = '';
  plasLoad(a, { source: 'local', template: a });
}

function plasLocal(text, note) {
  const a = plxLocalPick(text);
  plasLoad(a, { source: 'local', template: a }, note);
}

function plasAbort() {
  if (plas.ctl) { const c = plas.ctl; plas.ctl = null; try { c.abort(); } catch (err) { /* ignore */ } }
}

function plasGoHome() {
  if (pldIsOn()) { pldClose(); plvShowTags(true); }
  plasAbort();
  plas.streaming = false;
  plasWhatIfUndo(true);
  plasReset();
  plas.scen = null;
  plas.meta = null;
  plas.view = 'start';
  plas.notice = null;
  const sc = plas.app && plas.app.scene;
  if (sc) { sc.resetView(); if (!plas.reduced) sc.setIdleRotate(true); }
  plasRenderCard();
  plasRenderPanel();
}

/** The sensitive gate runs first and returns before the key is read. */
function plasRefuse(kind) {
  plasAbort();
  plasReset();
  plas.scen = null;
  plas.streaming = false;
  plas.view = 'start';
  const copy = SC_REFUSALS[kind] || SC_REFUSALS.medical;
  plas.notice = { kind: 'refusal', title: i18nTK(copy.title), text: i18nT('{body} Nothing was sent anywhere.', { body: i18nTK(copy.body) }) };
  explain({ title: i18nTK(copy.title), html: `<p class="sc-refusal">${plasEsc(i18nTK(copy.body))}</p>` });
  plasRenderCard();
}

/** Plain words for why a story could not be written. Always ends by saying what is shown instead. */
export function plasFailNote(res) {
  const tail = ' ' + i18nT('Here is the closest built-in example instead.');
  if (res && res.timedOut === 'first') return i18nT('The AI didn’t answer within 12 seconds.') + tail;
  if (res && res.blocked) return i18nT('This page can’t reach the AI right now (blocked here, or no network).') + tail;
  if (res && res.status) return (res.reason || i18nT('The AI service returned an error.')) + tail;
  if (res && (res.code === 'unusable' || (res.reason && /could not be used/.test(res.reason)))) return i18nT('The AI’s answer couldn’t be used.') + tail;
  return (res && res.reason ? res.reason + ' ' : '') + tail.trim();
}

function plasWriteOwn() {
  const input = plasEl('plas-input');
  if (input) plas.text = input.value;
  plasRun(plas.text);
}

export async function plasRun(text) {
  const t = String(text == null ? '' : text).trim().slice(0, PLAS_MAX_INPUT);
  if (!t) { toast(i18nT('Type something you are learning first.')); return; }
  plas.text = t;

  const sensitive = llmDetectSensitive(t);
  if (sensitive.crisis) { plasRefuse('crisis'); return; }
  if (sensitive.medical) { plasRefuse('medical'); return; }

  const key = llmStoredKey();
  if (!key) { plasLocal(t, i18nT('This is the closest built-in example. It wasn’t written for your words.')); return; }
  if (scSandboxed()) { plasLocal(t, i18nT('This preview can’t reach the AI. Open the hosted version to write your own story. Here is the closest built-in example.')); return; }

  const model = llmStoredModel();
  const lesions = plasLesions();
  plasAbort();
  plasReset();
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  plas.ctl = ctl;
  plas.scen = { ok: false, title: i18nT('Your learning story'), hook: '', kind: 'other', confidence: null, links: [], stages: [], takeaway: '', takeaway_detail: '', rationale: '', dropped: {}, screened: { flagged: false, fields: [] } };
  plas.meta = { source: 'llm', model, partial: false };
  plas.streaming = true;
  plas.notice = null;
  plas.view = 'writing';
  if (plas.app && plas.app.scene) plas.app.scene.setIdleRotate(false);
  plasRenderCard();

  const onEvent = (ev) => {
    if (plas.ctl !== ctl || !plas.scen) return;
    if (ev.type === 'meta') { plas.scen.title = ev.item.title; plas.scen.hook = ev.item.hook || ''; plas.scen.kind = ev.item.kind; plas.scen.confidence = ev.item.confidence; if (plas.view === 'writing') plasRenderCard(); }
    else if (ev.type === 'link') {
      plas.scen.links.push(ev.item);
      plas.linkK.set(ev.item.id, plvAddLink(ev.item, { reveal: true }));
      plasResim(false);
      if (plas.view === 'writing') { plasTags(null, false); plasRenderCard(); }
    } else if (ev.type === 'stage') {
      plas.scen.stages.push(ev.item);
      plasResim(false);
      if (plas.view === 'writing') plasStartStory();
      else plasRefreshPageCard();
    } else if (ev.type === 'end') { plas.scen.takeaway = ev.item.takeaway; plas.scen.takeaway_detail = ev.item.takeaway_detail || ''; plas.scen.rationale = ev.item.rationale; }
  };

  let res;
  try {
    res = await pllStreamPlasticity(t, { key, model, lesions, signal: ctl ? ctl.signal : undefined, onEvent });
  } catch (err) {
    res = { ok: false, reason: i18nT('Unexpected error while calling OpenRouter.') };
  }
  if (plas.ctl !== ctl) return;       // superseded by a new request, or the mode was left (Stop keeps ctl)
  plas.ctl = null;
  plas.streaming = false;

  if (res && res.ok) {
    // the final result is the authority (same validator, same order); keep the already-drawn links
    plas.scen = res;
    plas.meta = { source: 'llm', model: res.model || model, partial: !!res.partial };
    if (res.partial) plas.notice = { kind: 'note', text: res.aborted ? i18nT('Stopped. Showing what arrived.') : i18nT('The answer stopped early; showing what arrived.') };
    plasResim(false);
    if (plas.view === 'writing') plasStartStory(); else plasRefreshPageCard();
    return;
  }
  if (res && res.aborted && plas.scen && !plas.scen.stages.length) {
    plasReset(); plas.scen = null; plas.view = 'start';
    plas.notice = { kind: 'note', text: i18nT('Stopped before anything arrived.') };
    plasRenderCard();
    return;
  }
  plasLocal(t, plasFailNote(res));
}

/** Re-render the page card without restarting the page's animation (new pages arrived, or the stream ended). */
function plasRefreshPageCard() {
  if (plas.view !== 'page' || plvCloseupActive()) return;
  plasRenderCard();
}

/* ---------- drawer tab ---------- */

export function plasRegisterHowTab() {
  if (typeof registerDrawerTab !== 'function') return;
  registerDrawerTab('plasticity', i18nT('Plasticity'), `
    <p>${i18nT('<strong>Plasticity</strong> shows how practice changes the connections between brain regions. A language model (with your own key) or a hand-written example chooses the story; this app computes every number.')}</p>
    <h3>${i18nT('Real physiology')}</h3>
    <ul>
      <li>${i18nT('Long-term potentiation and depression exist and are well studied, first in hippocampal slices (Bliss &amp; Lømo 1973).')}</li>
      <li>${i18nT('With LTP, dendritic spines enlarge and gain AMPA receptors (Matsuzaki et al. 2004). The close-up shows this receiving-side change.')}</li>
      <li>${i18nT('Dopamine neurons signal reward prediction error (Schultz et al. 1997) and gate corticostriatal plasticity: a three-factor learning rule.')}</li>
      <li>${i18nT('Cerebellar learning uses climbing-fibre error signals (Ito).')}</li>
      <li>${i18nT('The hippocampus replays recent experience during sleep (Wilson &amp; McNaughton 1994).')}</li>
      <li>${i18nT('The hippocampus is needed for new facts but not new motor skills (H.M.: Scoville &amp; Milner 1957; Milner 1962).')}</li>
    </ul>
    <h3>${i18nT('Metaphor')}</h3>
    <ul>
      <li>${i18nT('One glowing link stands for millions of synapses along a route.')}</li>
      <li>${i18nT('"Strength" is a single number; real connections change in many ways.')}</li>
      <li>${i18nT('A step of the story has no real duration.')}</li>
      <li>${i18nT('The synaptic cleft is drawn about 3 million times too wide (the real gap is about 20 nm).')}</li>
      <li>${i18nT('Release probability is fixed in the drawing.')}</li>
      <li>${i18nT('On screen, regions have everyday names ("memory hub"); the science names are one tap away under "More".')}</li>
    </ul>
    <h3>${i18nT('The rule (a textbook soft-bounded update, not fitted to data)')}</h3>
    <div class="eq">${i18nT('up:   Δw = +η · a · g · (1 − w)')}
${i18nT('down: Δw = −η · a · g · (w − 0.02)')}
${i18nT("η = 0.30 per round · a = the story's amount (0.1–1)")}</div>
    <p>${i18nT('The gate <code>g</code>: 0 if either end of the link is lesioned. LTP: 1, or 0.6 for hippocampal links when stress (cortisol) is above 0.5. LTD: 1. Dopamine-gated: dopamine ÷ 0.25, capped at 1.6 (halved if the VTA or substantia nigra is lesioned, 0 if both). Error-driven: 1 − performance (at least 0.15), so errors teach less as you improve. Sleep replay: 1 only in a sleep stage with the hippocampus intact.')}</p>
    <p>${i18nT('Each step of the story is one stage, which may hold several practice rounds; the bars on the card show the strength before and after the whole step. The learning curve (under "Details for the curious") is the mean progress of every changed link toward its target. It is a readout of this toy model, not a measured learning curve.')}</p>
    <h3>${i18nT('Not modelled')}</h3>
    <ul>
      <li>${i18nT('Spike timing (no STDP window), individual synapses or neurons.')}</li>
      <li>${i18nT('Forgetting between sessions (except LTD the story asks for), metaplasticity, homeostatic scaling, interference between memories.')}</li>
      <li>${i18nT('Real time constants, and noradrenaline, serotonin or acetylcholine effects.')}</li>
      <li>${i18nT('Whether a route really exists: the app only checks that the region ids are real.')}</li>
    </ul>
    <h3>${i18nT('Written by the language model vs computed by the app')}</h3>
    <p>${i18nT('The model chooses the regions, the routes, the mechanism per stage, the relative amounts and all the words. It can be wrong, and nothing checks the science. The app validates the structure, maps every region to its everyday name itself, computes every weight, the curve and the lesion and dopamine effects, and draws everything.')}</p>`);
}

/* ---------- mode ---------- */

function plasOnKeyChange() { plasRenderPanel(); if (plas.view === 'start') plasRenderCard(); }

export const PlasticityMode = {
  compare() { plasCompare('start'); },
  id: 'plasticity',
  label: 'Plasticity',
  accent: PLAS_ACCENT,

  enter(app) {
    plas.app = app;
    plas.reduced = plasReducedMotion();
    plas.dview = plasLoadView();
    plas.dwhole = false;
    pldOpen(plasDiagramCtx());
    plvInit(app.scene, { reduced: plas.reduced });
    plasRegisterHowTab();
    if (typeof scRegisterSettings === 'function') scRegisterSettings();
    if (typeof scWireSettingsOnce === 'function') scWireSettingsOnce();
    for (const id of app.lesions || []) app.scene.setLesion(id, true);
    try {
      if (typeof window !== 'undefined' && window.matchMedia) {
        plas.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        plas.mqFn = () => { plas.reduced = plas.mq.matches; plv.reduced = plas.reduced; };
        if (plas.mq.addEventListener) plas.mq.addEventListener('change', plas.mqFn);
      }
    } catch (err) { plas.mq = null; }
    if (typeof document !== 'undefined') plasOn(document, 'cg-llm-key', plasOnKeyChange, plas.docListeners);
    plasOn(plasEl('panel-open'), 'click', () => plasRenderDetails());
    plas.auto = false;
    plas.ownOpen = false;
    if (plas.scen && plas.scen.stages && plas.scen.stages.length && !plas.streaming) {
      // coming back: rebuild the links against the (possibly changed) lesions and show the end card
      const prev = plas.scen, meta = plas.meta;
      plas.scen = null;
      if (meta && meta.source === 'local' && meta.template) plasLoad(meta.template, meta);
      else {
        const lesions = new Set(plasLesions());
        prev.links.forEach((l) => { l.blocked = lesions.has(l.from) || lesions.has(l.to); });
        plasLoad(prev, meta);
      }
      plasFinish();
    } else {
      plas.scen = null; plas.streaming = false; plas.view = 'start'; plas.notice = null;
      plasRenderCard();
    }
    plasRenderPanel(false);
    if (plas.reduced) app.scene.setIdleRotate(false);
  },

  exit(app) {
    plasEndCompare();
    plasAbort();
    // the "no good surprise" experiment wrote the shared dopamine level: give it back before leaving
    plasWhatIfRestore();
    plas.streaming = false;
    plas.auto = false;
    if (plas.mq && plas.mqFn && plas.mq.removeEventListener) plas.mq.removeEventListener('change', plas.mqFn);
    plas.mq = plas.mqFn = null;
    plasOffDoc();
    plasOffAll();
    pldClose();
    plvDispose();
    plas.linkK.clear();
    plas.zoom = null;
    for (const k of ['card', 'home', 'sw', 'row']) { const el = plas[k]; if (el && el.parentNode) el.parentNode.removeChild(el); plas[k] = null; }
    const appEl = plasEl('app');
    if (appEl && appEl.classList) { appEl.classList.remove('plas-on'); appEl.classList.remove('plas-story'); appEl.classList.remove('plas-comparing'); }
    hoverLabel(null);
    const sc = app && app.scene;
    if (sc) {
      const v = plasEl('cortex-opacity');
      sc.setCortexOpacity(v && Number.isFinite(parseFloat(v.value)) ? parseFloat(v.value) : 1);
      if (sc.setCortexStyle) sc.setCortexStyle('auto');
      sc.setIdleRotate(true);
      sc.clearHighlights();
      sc.clearLesions();
    }
  },

  update(dt) {
    if (plas.comparison) return;
    plasUpdate(dt);
    plasDiagramFrame(dt);
  },

  /** After the camera moved: the diagram's 3D stage renders here and pins its words. */
  lateUpdate(dt) {
    if (pldIsOn()) pldLate(dt);
    if (plas.comparison) {
      const id = plasCompareRegion();
      rtagUpdate(dt, plas.app, id && !plasLesioned(id) ? id : null, id ? plasPlain(id) : '');
    }
  },

  /** main.js skips the 3D render while the diagram fully covers the brain (the scene still updates). */
  sceneHidden() { return pldSceneHidden(); },

  onPick(id) {
    if (!id || pldIsOn()) return;   // the brain under the diagram's stage is not what the reader sees
    const sci = plasRegionName(id);
    const ids = plasStoryRegions();
    if (!ids.length) { toast(i18nT('{name} · science name: {sci}', { name: plasPlain(id), sci })); return; }
    toast(ids.indexOf(id) >= 0 ? i18nT('{name} · science name: {sci}', { name: plasPlain(id), sci }) : i18nT('{name} is not part of this story.', { name: plasPlain(id) }));
  },

  onHover(id, app, pos) { hoverLabel(id && !pldIsOn() ? plasPlain(id) + ' · ' + plasRegionName(id) : null, pos); },

  onKey(e) {
    if (plas.comparison && e.key === 'Escape') {
      plasCompare(plas.comparison.phase === 'music' ? 'back' : 'home');
      return true;
    }
    // (a focused button keeps its own Space / Enter: panels.js does not ask the mode for those)
    const fwd = e.key === 'ArrowRight' || e.key === ' ' || e.code === 'Space';
    if (plvCloseupActive() && plas.zoom) {
      if (fwd) { if (plvCloseupStep() >= 2) plasZoomHome(); else { plvCloseupNext(); plasRenderCard(); } return true; }
      if (e.key === 'ArrowLeft') { plvCloseupPrev(); plasRenderCard(); return true; }
      return false;
    }
    if (plas.view === 'page') {
      if (fwd) { if (!(plas.streaming && plas.page >= plas.pages.length - 1)) plasNext(); return true; }
      if (e.key === 'ArrowLeft') { plasBack(); return true; }
    }
    if (plas.view === 'end' && e.key === 'ArrowLeft') { plasBack(); return true; }
    return false;
  },
};
