// Plasticity's "Diagram" view: the same story, card and numbers as the 3D brain, with just the step's
// piece lifted out of the brain onto a 3D stage (plasticity-stage.js draws it; this file conducts it
// and writes the words). One shape = one brain area; one fibre bundle = one link; more threads =
// stronger. By default only the PIECE the current step is about is drawn (two or three areas, one or
// two links); the whole story's wiring is opt-in (the map button) or the end card.
//
// This file owns no clock of its own: every frame it reads the mode's state (plas.page, plas.pt,
// plas.learned, plas.view, plas.pages, plas.sim, plas.ghost, plas.whatIf, plas.dwhole, plas.reduced)
// through the context plasticity.js hands to pldOpen(). Thread counts come from the model weights
// (plgStrands in the stage), never from an animation target.
//
// The words are one system: each area's name under or beside its shape (a hairline leader when it has
// to sit further out), and each changing link's readout as a small pill beside the bundle's middle.
// Their spots are chosen by plgPlace() against the shapes, the bundles, each other and the chrome,
// only when the picture comes to rest (after the film, a page glide or a drag), never every frame;
// in between they ride along with their shapes. Nothing here runs at load time.
import { PLP_PACE, plpDir } from '../learn/plasticity-pace.js';
import { i18nT, i18nK, i18nTK, i18nDec } from '../lib/i18n.js';
import { plsOpen, plsClose, plsIsOpen, plsFrameBand, plsNode, plsLink, plsSweep, plsTransition, plsRender, plsSpecAt, plsLinkAt, plsLinkHalfPx, plsCamStamp, plsTurned, plsResetView, plsSetReduced, plsHomeXY } from './plasticity-stage.js';
import { plgEase, plgWin, plgLin, plgMix, plgClamp, plgPiece, plgLayers, plgLayout, plgEdge, plgBends, plgWrap, plgStoryIds, plgPlace, plgSettle } from '../learn/plasticity-graph.js';

const PLD_HEX = { acc: 0xeeb9a4, slate: 0x9aa9e6, muted: 0x8a8ea6, off: 0x6a6e78, warm: 0xffc37a, cool: 0x7aa7ff };
const PLD_WORD_COL = { up: '#ffd9a0', down: '#b9c6f0', none: '#a9b0c4', off: '#a9b0c4' };
// Seconds. out / back: the extraction film one way and the other (the same film, backwards at twice
// the speed; plasticity-stage.js has the beats). fade: its reduced-motion cross-fade. Between pages, an
// area that stays glides (glide); one that leaves sinks back toward its place in the brain (leave), one
// that joins comes out of it (enter, a small echo of the extraction); a new link draws itself once both
// ends have landed (lineA..lineB). sigFrom: when a page's signal starts travelling. rest: when the
// words may be placed after a page change. swap: how long a word takes to fade out or in.
const PLD_T = Object.freeze({ out: 3.6, back: 1.8, fade: 0.3, glide: 0.9, leave: 0.75, enter: 1.05, enterDelay: 0.12, lineA: 0.75, lineB: 1.6, sigFrom: 0.6, reduced: 0.2, whatIf: 1.6, whatIfReduced: 0.4, rest: 1.2, swap: 0.22 });
const PLD_NARROW = 760;
const PLD_FS = { name: 14, nameNarrow: 13, pill: 12.5, num: 12 };
const PLD_PILL_H = 22;
// the legend: one quiet line; each key shows only while that kind of mark is on screen
const PLD_KEYS = [
  ['area', '<svg width="15" height="13" viewBox="0 0 15 13"><path d="M2.6 8C1.7 4.8 4.4 1.8 7.8 2.1 11.5 2.5 13.4 5.6 12.3 8.6 11.2 11.5 7 11.9 4.6 10.8 3.6 10.3 3 9.4 2.6 8Z" fill="rgba(238,230,222,.35)" stroke="#eee6de" stroke-width="1"/></svg>', i18nK('one shape = one brain area')],
  ['threads', '<svg width="24" height="12" viewBox="0 0 24 12"><path d="M1 6C8 2.6 16 2.6 23 6M1 6C8 4.5 16 4.5 23 6M1 6C8 7.5 16 7.5 23 6M1 6C8 9.4 16 9.4 23 6" stroke="#eeb9a4" stroke-width="0.9" fill="none"/></svg>', i18nK('more threads = stronger')],
  ['added', '<svg width="24" height="12" viewBox="0 0 24 12"><path d="M1 6C8 2.6 16 2.6 23 6M1 6C8 7.5 16 7.5 23 6" stroke="#eeb9a4" stroke-width="0.9" fill="none"/><path d="M1 6C8 4.5 16 4.5 23 6M1 6C8 9.4 16 9.4 23 6" stroke="#ffac4b" stroke-width="1.1" fill="none"/></svg>', i18nK('warm = added this step')],
  ['lost', '<svg width="24" height="12" viewBox="0 0 24 12"><path d="M1 6C8 4.6 16 4.6 23 6" stroke="#eeb9a4" stroke-width="0.9" fill="none"/><path d="M1 6C8 8.6 16 8.6 23 6" stroke="#7aa7ff" stroke-opacity="0.7" stroke-width="1.2" stroke-dasharray="1.6 2.2" fill="none"/></svg>', i18nK('dotted = lost this step')],
  ['off', '<svg width="24" height="12" viewBox="0 0 24 12"><path d="M1 6H23" stroke="#8a8f9c" stroke-width="1.2" stroke-dasharray="3 2.4" fill="none"/></svg>', i18nK('grey dotted = switched off')],
];
const PLD_CAPTION = {
  piece: i18nK('Shapes not to scale, each from one side of the brain; the real brain uses many more areas.'),
  whole: i18nK('The whole story; this step’s links are the bright ones. Shapes not to scale, from one side of the brain.'),
  end: i18nK('The whole story, start to end. Shapes not to scale, from one side of the brain; the real brain uses many more areas.'),
};
// the same captions on a phone, where the line is narrower (written out whole, so each language has its own)
const PLD_CAPTION_NARROW = {
  piece: i18nK('Not to scale, one side of the brain; the real brain uses many more areas.'),
  whole: i18nK('The whole story; this step’s links are the bright ones. Not to scale, one side of the brain.'),
  end: i18nK('The whole story, start to end. Not to scale, one side of the brain; the real brain uses many more areas.'),
};
const PLD_KEY_WORDS = {
  page: { added: i18nK('warm = added this step'), lost: i18nK('dotted = lost this step') },
  end: { added: i18nK('warm = added along the way'), lost: i18nK('dotted = lost along the way') },
  whatIf: { added: i18nK('warm = more than with the signal'), lost: i18nK('dotted = lost without the signal') },
};

const pld = {
  ctx: null,
  svg: null, gLinks: null, gNodes: null, gWords: null, meter: null,
  legend: null, cap: null, keys: null, map: null, mapSvg: null, mapLabel: null, mapScen: null, reset: null,
  shown: false,       // on screen (also while lifting out or dropping back)
  film: null,         // {kind:'film'|'fade', p (0 brain .. 1 stage), dir (+1 out, -1 back), done, doneBack}
  clock: 0, t0: -99,  // retarget time (the diagram's own glide only; page timing comes from plas.pt)
  nodes: new Map(), links: new Map(),
  lay: null, layKey: '', layBand: '', layScen: null, layView: '',
  reserve: { key: '', h: 0 },
  widths: new Map(),
  listeners: [],
  lo: null,           // the one object handed to plsLink every frame (reused)
  pt: null,           // scratch {x, y, z, r} for projections
  place: { dirty: true, cam: 0, camT: 0, at: -1 },
  legendState: '',
};

/* ---------- small DOM helpers ---------- */

// The SVG namespace is read from an <svg> the HTML parser made (the bundle carries no host names).
let pldNs = '';
function pldSvgNs() {
  if (!pldNs) { const d = document.createElement('div'); d.innerHTML = '<svg></svg>'; pldNs = d.firstChild.namespaceURI; }
  return pldNs;
}

function pldMk(tag, attrs, parent) {
  const e = document.createElementNS(pldSvgNs(), tag);
  if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function pldSet(el, k, v) { const s = String(v); if (el.getAttribute(k) !== s) el.setAttribute(k, s); }
function pldRect(el) { return el && el.getBoundingClientRect ? el.getBoundingClientRect() : null; }
function pldF(v) { return Math.round(v * 100) / 100; }
/** A translate the SVG keeps as a number pair: moving it each frame builds no strings. */
function pldTf(el) {
  const t = pld.svg.createSVGTransform();
  el.transform.baseVal.initialize(t);
  return t;
}
/** Opacity of an SVG element, written only when it changes by a visible step (holder keeps the last). */
function pldOp(el, holder, v) {
  const q = Math.round(plgClamp(v, 0, 1) * 100) / 100;
  if (holder.o === q) return;
  holder.o = q;
  el.setAttribute('opacity', q);
}
/** The same for an HTML element (style.opacity; 1 clears it). */
function pldOpH(el, v) {
  const q = Math.round(plgClamp(v, 0, 1) * 100) / 100;
  const c = el.__pld || (el.__pld = {});
  if (c.o === q) return;
  c.o = q;
  el.style.opacity = q >= 1 ? '' : q;
}
/** A style length in whole px, written only when the number changes. */
function pldPx(el, k, v) {
  const c = el.__pld || (el.__pld = {});
  const q = Math.round(v);
  if (c[k] === q) return;
  c[k] = q;
  el.style[k] = q + 'px';
}
function pldStyle(el, k, v) { if (el.style[k] !== v) el.style[k] = v; }

/** Text width in px at a font size (the real font, measured once per string). */
function pldMeasure(str, fs) {
  const key = fs + '|' + str;
  if (pld.widths.has(key)) return pld.widths.get(key);
  let w = 0;
  try {
    if (pld.meter) { pld.meter.setAttribute('font-size', fs); pld.meter.textContent = str; w = pld.meter.getComputedTextLength(); }
  } catch (err) { w = 0; }
  if (!(w > 0)) w = str.length * fs * 0.56;
  else pld.widths.set(key, w);
  return w;
}

function pldOn(el, type, fn) { if (!el) return; el.addEventListener(type, fn); pld.listeners.push({ el, type, fn }); }

/* ---------- life cycle ---------- */

/**
 * Hand the diagram its context. ctx: {plas, app, plain(id), lesioned(id), toggleWhole(), cardHtmls()}.
 * Builds nothing yet: the DOM is made on the first show.
 */
export function pldOpen(ctx) { pld.ctx = ctx; }

function pldEnsureDom() {
  if (pld.svg || typeof document === 'undefined') return;
  const host = document.getElementById('app') || document.body;
  const svg = pldMk('svg', { class: 'pld-svg', 'aria-hidden': 'true', focusable: 'false' });
  host.appendChild(svg);
  pld.svg = svg;
  pld.gLinks = pldMk('g', {}, svg);
  pld.gNodes = pldMk('g', {}, svg);
  pld.gWords = pldMk('g', {}, svg);
  pld.meter = pldMk('text', { class: 'pld-meter', x: -999, y: -999 }, svg);

  const lg = document.createElement('div');
  lg.className = 'pld-legend';
  lg.setAttribute('aria-hidden', 'true');
  lg.innerHTML = PLD_KEYS.map(([k, icon, text]) => `<span class="pld-key" data-k="${k}">${icon}<span class="pld-key-l">${i18nTK(text)}</span></span>`).join('') + '<span class="pld-cap"></span>';
  host.appendChild(lg);
  pld.legend = lg;
  pld.cap = lg.querySelector('.pld-cap');
  pld.keys = {};
  for (const [k] of PLD_KEYS) { const el = lg.querySelector(`[data-k="${k}"]`); pld.keys[k] = { el, l: el.querySelector('.pld-key-l'), on: true }; }
  pld.legendState = '';

  const map = document.createElement('button');
  map.type = 'button';
  map.className = 'pld-map';
  map.setAttribute('aria-pressed', 'false');
  map.setAttribute('aria-label', i18nT('Show the whole story'));
  map.innerHTML = `<svg class="pld-map-svg" width="120" height="28" viewBox="0 0 120 28" aria-hidden="true"></svg><span class="pld-map-l">${i18nT('Whole story')}</span>`;
  // in the tab order right after the Brain | Diagram row it sits beside, before the card
  const row = document.getElementById('plas-row');
  if (row && row.parentNode === host) host.insertBefore(map, row.nextSibling); else host.appendChild(map);
  pld.map = map;
  pld.mapSvg = map.querySelector('svg');
  pld.mapLabel = map.querySelector('.pld-map-l');
  pldOn(map, 'click', () => { if (pld.ctx && pld.ctx.toggleWhole) pld.ctx.toggleWhole(); });

  // "Reset view": the stage also eases home by itself after a drag, and a double-click resets it
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'pld-reset';
  reset.innerHTML = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.6 7.6A4.6 4.6 0 1 0 4 3.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M1.6 1.6 4.4 3.2 2.6 5.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg><span>' + i18nT('Reset view') + '</span>';
  if (map.parentNode) map.parentNode.insertBefore(reset, map.nextSibling); else host.appendChild(reset);
  pld.reset = reset;
  pldOn(reset, 'click', () => plsResetView());
  // what can move the picture's band: sizes (card, row, top bar, panel, credit) and #app's classes
  pld.bandDirty = true;
  const dirty = () => { pld.bandDirty = true; };
  pldOn(window, 'resize', dirty);
  try {
    if (typeof ResizeObserver !== 'undefined') {
      pld.ro = new ResizeObserver(dirty);
      const sc = pld.ctx && pld.ctx.app && pld.ctx.app.scene;
      for (const el of [pld.ctx && pld.ctx.plas.card, document.getElementById('plas-row'), document.getElementById('topbar'), document.getElementById('side-panel'), sc && sc.creditElement]) if (el) pld.ro.observe(el);
    }
    if (typeof MutationObserver !== 'undefined') {
      pld.mo = new MutationObserver(dirty);
      pld.mo.observe(host, { attributes: true, attributeFilter: ['class'] });
    }
  } catch (err) { pld.ro = pld.mo = null; }
}

/** True while the diagram is on screen (including the lift and the drop). */
export function pldIsOn() { return pld.shown; }
/** True while the stage is up: it renders the frame itself (the brain too, under a lift or a drop). */
export function pldSceneHidden() { return pld.shown && plsIsOpen(); }
/** True while the reader's "Brain" press is still taking the areas back into the brain. */
export function pldDropping() { return !!(pld.film && pld.film.dir < 0); }

function pldAppEl() { return typeof document !== 'undefined' ? document.getElementById('app') : null; }

/**
 * Bring the diagram in. animate: the reader pressed Diagram (the extraction film, or a cross-fade with
 * reduced motion); otherwise it simply appears (a story opened with Diagram already chosen). Pressed
 * while the film is running back, it turns the film round from where it is: no jump.
 */
export function pldShow(animate, done) {
  if (!pld.ctx) return;
  if (pld.shown) {
    if (pld.film && pld.film.dir < 0) { pld.film.dir = 1; pld.film.done = done; pld.film.doneBack = null; }
    else if (!pld.film && done) done();
    return;
  }
  pldEnsureDom();
  if (!pld.svg) return;
  const ctx = pld.ctx;
  pld.shown = true;
  const appEl = pldAppEl();
  if (appEl && appEl.classList) appEl.classList.add('pld-on');
  const sc = ctx.app && ctx.app.scene;
  if (sc && sc.setIdleRotate) sc.setIdleRotate(false);
  if (sc && sc.renderer) plsOpen(sc, { reduced: !!ctx.plas.reduced });
  pld.svg.style.display = '';
  pld.legend.style.display = '';
  pldSync(true);
  pldSettle();
  pld.place.dirty = true;
  const reduced = !!ctx.plas.reduced;
  if (animate) pld.film = { kind: reduced ? 'fade' : 'film', p: 0, dir: 1, done, doneBack: null };
  else {
    pld.film = null;
    if (done) done();
  }
  pldDraw();
}

/**
 * Take the diagram away. animate: the reader pressed Brain (the film backwards, or a cross-fade).
 * Pressed in the middle of the extraction, the film turns round from where it is.
 */
export function pldHide(animate, done) {
  if (!pld.shown) { if (done) done(); return; }
  if (!animate) { pldClose(); if (done) done(); return; }
  if (pld.film) { pld.film.dir = -1; pld.film.done = null; pld.film.doneBack = done; return; }
  const reduced = !!(pld.ctx && pld.ctx.plas.reduced);
  pld.film = { kind: reduced ? 'fade' : 'film', p: 1, dir: -1, done: null, doneBack: done };
}

/** Move the film on by dt; at either end it stops (and at the brain end the diagram closes). */
function pldFilmStep(dt) {
  const fm = pld.film;
  if (!fm) return;
  const dur = fm.kind === 'fade' ? PLD_T.fade : (fm.dir > 0 ? PLD_T.out : PLD_T.back);
  fm.p = plgClamp(fm.p + fm.dir * dt / dur, 0, 1);
  if (fm.dir > 0 && fm.p >= 1) { pld.film = null; if (fm.done) fm.done(); }
  else if (fm.dir < 0 && fm.p <= 0) { pldClose(true); if (fm.doneBack) fm.doneBack(); }
}

/** Remove everything the diagram made and give the brain back (mode exit, "← Stories", or the end of the drop). */
/** land: the film has just put the areas back (the brain's own links then fade in instead of popping). */
export function pldClose(land) {
  pld.film = null; pld.mArc = null;
  pld.shown = false;
  for (const l of pld.listeners) l.el.removeEventListener(l.type, l.fn);
  pld.listeners.length = 0;
  if (pld.ro) { pld.ro.disconnect(); pld.ro = null; }
  if (pld.mo) { pld.mo.disconnect(); pld.mo = null; }
  pld.quick = -1; pld.bandDirty = true; pld.veiled = 0;
  pld.mName = pld.mWord = pld.mChrome = null;
  if (pld.ctx && pld.ctx.brainVeil) {
    if (land && pld.ctx.brainLand) { pld.ctx.brainVeil(1, 0); pld.ctx.brainLand(); } else pld.ctx.brainVeil(0, 0);
  }
  for (const el of [pld.svg, pld.legend, pld.map, pld.reset]) if (el && el.parentNode) el.parentNode.removeChild(el);
  pld.svg = pld.gLinks = pld.gNodes = pld.gWords = pld.meter = null;
  pld.legend = pld.cap = pld.keys = pld.map = pld.mapSvg = pld.mapLabel = pld.reset = pld.band = null;
  pld.mapScen = null; pld.legendState = ''; pld.home = null; pld.homeScen = null;
  pld.nodes.clear(); pld.links.clear();
  plsClose();
  pld.lay = null; pld.layKey = ''; pld.layBand = ''; pld.layScen = null; pld.layView = '';
  pld.reserve = { key: '', h: 0 };
  pld.place = { dirty: true, cam: 0, camT: 0, at: -1 };
  const appEl = pldAppEl();
  if (appEl && appEl.classList) appEl.classList.remove('pld-on');
}

/* ---------- where the picture may go ---------- */

/** The tallest story card over the story's pages, so the picture does not jump from page to page. */
function pldReserve(cardRect) {
  const ctx = pld.ctx, plas = ctx.plas;
  const card = plas.card;
  if (!card || !cardRect || typeof document === 'undefined') return 0;
  const key = [plas.view, plas.pages.length, Math.round(cardRect.width), plas.scen && plas.scen.links.length, plas.streaming ? 1 : 0].join('|');
  if (pld.reserve.key === key && pld.reserve.scen === plas.scen) return pld.reserve.h;
  let h = 0;
  if (plas.view === 'page' && ctx.cardHtmls) {
    const probe = document.createElement('section');
    probe.className = card.className + ' pld-probe';
    probe.style.width = cardRect.width + 'px';
    card.parentNode.appendChild(probe);
    for (const html of ctx.cardHtmls()) { probe.innerHTML = html; h = Math.max(h, probe.offsetHeight || 0); }
    probe.parentNode.removeChild(probe);
  }
  pld.reserve = { key, h, scen: plas.scen };
  return h;
}

/** The free box for the picture, between the top chrome and the legend above the card. */
function pldBand() {
  const ctx = pld.ctx, plas = ctx.plas;
  const W = window.innerWidth, H = window.innerHeight;
  const narrow = W < PLD_NARROW;
  let top = 56;
  const tb = pldRect(document.getElementById('topbar'));
  if (tb && tb.height > 0) top = tb.bottom;
  const sc = ctx.app && ctx.app.scene;
  const cred = pldRect(sc && sc.creditElement);
  // an opened credit is tall: count only its closed line
  const credBottom = cred && cred.height > 0 ? Math.min(cred.bottom, cred.top + 22) : 0;
  top = Math.max(top, credBottom);
  const row = pldRect(document.getElementById('plas-row'));
  const sw = pldRect(document.getElementById('plas-viewswitch'));
  for (const r of [row, sw]) if (r && r.height > 0 && r.height < H * 0.3) top = Math.max(top, r.bottom);
  const mapVisible = pld.map && pld.map.style.display !== 'none';
  const mr = mapVisible ? pldRect(pld.map) : null;
  if (narrow && mr && mr.height > 0) top = Math.max(top, mr.bottom);
  top += 16;
  const cr = pldRect(plas.card);
  const cardBottom = cr && cr.height > 0 ? cr.bottom : H - 44;
  const cardTopNow = cr && cr.height > 0 ? cr.top : H * 0.62;
  const resH = Math.max(pldReserve(cr), cr ? cr.height : 0);
  const cardTop = Math.min(cardTopNow, cardBottom - resH);
  // the legend line's room is fixed (its keys come and go with the marks on screen; the picture must not
  // jump when they do): two lines on a desktop, three on a phone
  const lgH = narrow ? 56 : 38;
  const bottom = Math.max(top + 80, cardTop - (lgH + 8) - 16);
  let left = 16, right = W - 16;
  const appEl = pldAppEl();
  const panelOpen = !!(appEl && appEl.classList && !appEl.classList.contains('panel-collapsed'));
  const panel = panelOpen && !narrow ? pldRect(document.getElementById('side-panel')) : null;
  if (panel && panel.width > 0) left = Math.max(left, panel.right + 16);
  if (!narrow && mr && mr.width > 0 && mr.bottom > top) {
    right = Math.min(right, mr.left - 16);
    if (!panel) left = Math.max(left, W - right);   // keep the picture centred over the card
  }
  return { left, right, top, bottom, narrow, cardTopNow, cardTop, cr };
}

/* ---------- the target picture for the current state ---------- */

// off: an end region is switched off in Atlas (the link looks switched off). gated: the page's change
// was held back (no good surprise, no sleep): the link keeps its strength, so the word is the card
// row's own "no change".
function pldWordFor(dir, off, gated, end, whatIf) {
  if (off) return { text: i18nT('switched off'), cls: 'off' };
  if (gated) return { text: i18nT('no change'), cls: 'off' };
  if (end && whatIf) return { text: dir === 'up' ? i18nT('▲ stronger') : (dir === 'down' ? i18nT('▼ weaker') : i18nT('same')), cls: dir };
  if (end) return { text: dir === 'up' ? i18nT('▲ stronger overall') : (dir === 'down' ? i18nT('▼ weaker overall') : i18nT('no change')), cls: dir };
  return { text: dir === 'up' ? i18nT('▲ stronger') : (dir === 'down' ? i18nT('▼ weaker') : i18nT('no change')), cls: dir };
}

function pldLinkOff(l) { const les = pld.ctx.lesioned; return les(l.from) || les(l.to); }
function pldNum(w) { return i18nDec((Math.round(w * 100) / 100).toFixed(2)); }

/**
 * The spots of one picture: a page's piece (or the whole story when whole), laid out in the band.
 * Columns follow the links (cause before effect); inside a column, and for the whole picture's left and
 * right, the areas keep the order they have in the brain's home view, so on the way out of the brain
 * each one moves toward the side it already sits on and no two paths cross.
 */
function pldLayFor(pg, whole, band) {
  const ctx = pld.ctx, plas = ctx.plas, scen = plas.scen;
  const all = plgStoryIds(scen);
  const pc = pg ? plgPiece(scen, pg) : { nodes: all.slice(), links: scen.links.map((_, k) => k) };
  // a change that only happens because another area drives it (replay in sleep needs the memory hub,
  // the model's gate says so) keeps that area on stage, dimmed and with no link of its own: the
  // step's cause is part of the picture its text describes
  const drivers = [];
  if (pg && !whole) {
    for (const c of pg.changes) {
      if (c.mech === 'replay_consolidation' && all.indexOf('hippocampus') >= 0 && pc.nodes.indexOf('hippocampus') < 0 && drivers.indexOf('hippocampus') < 0) drivers.push('hippocampus');
    }
  }
  const ids = whole ? all : pc.nodes.concat(drivers);
  const ks = whole ? scen.links.map((_, k) => k) : pc.links;
  const linkObjs = ks.map((k) => scen.links[k]);
  const g = plgLayers(scen);
  const home = pldHome(all, g);
  // the columns come from the piece's own links; this order only decides who sits above whom (and the
  // order the layout walks the areas in): the brain's own, top first
  const rank = (id) => home.order[id];
  const narrow = band.narrow;
  const box = { x: band.left, y: band.top, w: Math.max(80, band.right - band.left), h: Math.max(80, band.bottom - band.top) };
  // the specimens are the picture: on a desktop they and their spacing take about a quarter more room
  // than the old circles did (colMax / rowMax), so the stage uses the free band instead of a strip of it
  const r0 = narrow ? Math.round(plgClamp(0.12 * box.h, 28, 50)) : Math.round(plgClamp(0.235 * box.h, 48, 112));
  const fs = narrow ? PLD_FS.nameNarrow : PLD_FS.name, lineH = fs + 4, nameW = narrow ? 110 : 150;
  const noteOf = (id) => (ctx.lesioned(id) ? i18nT('switched off') : (drivers.indexOf(id) >= 0 ? i18nT('replaying in sleep') : ''));
  const anyOff = ids.some((id) => !!noteOf(id));
  const labelRoom = 8 + 2 * lineH + (anyOff ? 16 : 0);
  const lay = plgLayout(ids, linkObjs, box, { r: r0, pad: narrow ? Math.max(r0, nameW / 2) + 8 : r0 + 90, labelRoom, labelW: nameW, narrow, rank, arcRoom: 12, colMax: narrow ? undefined : 440, rowMax: narrow ? undefined : 215 });
  // three or more areas on one straight line read as a flowchart: on a desktop, every other one steps
  // a little up or down (7% of the band), the group staying centred in it
  if (!narrow && lay.orient === 'h' && ids.length >= 3) {
    const ys = ids.map((id) => lay.pos[id].y);
    if (Math.max(...ys) - Math.min(...ys) < 1) {
      const xs = ids.slice().sort((a, b) => lay.pos[a].x - lay.pos[b].x);
      const dy = Math.round(0.07 * box.h);
      const mid = xs.length % 2 ? dy / xs.length : 0;   // keeps the group's middle where it was
      xs.forEach((id, i) => { lay.pos[id] = { x: lay.pos[id].x, y: lay.pos[id].y + (i % 2 ? dy : -dy) + mid }; });
    }
  }
  // the brain shows the story's effects to the left of its causes: the picture is mirrored to match
  // (the chevrons still say which way each link runs)
  if (home.flip && lay.orient !== 'g') for (const id of ids) lay.pos[id] = { x: 2 * box.x + box.w - lay.pos[id].x, y: lay.pos[id].y };
  return { ids, ks, pc, drivers, lay, box, fs, lineH, nameW, noteOf, labelRoom };
}

/** The story's areas in the brain's home view: vertical order (top first) and whether to mirror. */
function pldHome(all, g) {
  const scen = pld.ctx.plas.scen;
  if (pld.homeScen === scen && pld.home) return pld.home;
  const xy = {};
  for (const id of all) xy[id] = plsHomeXY(id);
  const order = {};
  all.slice().sort((a, b) => (xy[a] && xy[b] ? xy[a].y - xy[b].y : 0) || all.indexOf(a) - all.indexOf(b)).forEach((id, i) => { order[id] = i; });
  // effects (later layers) lying left of causes in the brain: a negative covariance of layer and x
  const have = all.filter((id) => xy[id]);
  let flip = false;
  if (have.length >= 2) {
    const mL = have.reduce((s2, id) => s2 + (g.layer[id] || 0), 0) / have.length;
    const mX = have.reduce((s2, id) => s2 + xy[id].x, 0) / have.length;
    flip = have.reduce((s2, id) => s2 + ((g.layer[id] || 0) - mL) * (xy[id].x - mX), 0) < 0;
  }
  const home = { order, flip, known: have.length === all.length };
  // only kept once every area was found (the brain may still be loading on the first frame)
  if (home.known) { pld.home = home; pld.homeScen = scen; }
  return home;
}

function pldBuild(band) {
  const ctx = pld.ctx, plas = ctx.plas, scen = plas.scen;
  const end = plas.view === 'end';
  const pg = end ? null : plas.pages[plas.page];
  const whole = end || !!plas.dwhole;
  const cur = pldLayFor(pg, whole, band);
  const { ids, ks, pc, drivers, lay, box, fs, lineH, nameW, noteOf } = cur;
  // a page's piece keeps the spots its areas had on the page before (worked out from the first page,
  // so a page always looks the same however the reader got to it): only an arriving area finds a spot
  if (!whole && pg) {
    let prev = null;
    for (let i = 0; i < plas.page; i++) {
      const L = pldLayFor(plas.pages[i], false, band);
      prev = plgSettle(prev, L.lay.pos, L.ids, L.box, { r: L.lay.r, labelRoom: L.labelRoom, labelW: L.nameW });
    }
    if (prev) lay.pos = plgSettle(prev, lay.pos, ids, box, { r: lay.r, labelRoom: cur.labelRoom, labelW: nameW });
  }
  const narrow = band.narrow;
  const r = lay.r;
  const linkObjs = ks.map((k) => scen.links[k]);
  const names = {}, wraps = {}, nameBox = {};
  for (const id of ids) {
    const wr = plgWrap(ctx.plain(id), nameW, (t) => pldMeasure(t, fs));
    wraps[id] = wr.lines;
    const note = noteOf(id);
    const w = Math.ceil(Math.max(...wr.lines.map((t) => pldMeasure(t, fs)), note ? pldMeasure(note, 12) : 0) + 6);
    const off = !!note;
    const h = wr.lines.length * lineH + 4 + (off ? 16 : 0);
    nameBox[id] = { w, h, off, note };
    const p = lay.pos[id];
    names[id] = lay.orient !== 'v' ? { x: p.x - w / 2, y: p.y + r + 6, w, h } : { x: p.x + r + 8, y: p.y - h / 2, w, h };
  }
  const bends = plgBends(lay.pos, linkObjs, { r: r * 1.25, orient: lay.orient, layer: lay.layer, names, bounds: box });
  const bendOf = {};
  // on a phone the picture is narrow: a link bows at most a quarter of its length (a tract, not a spring)
  ks.forEach((k, i) => {
    let b = bends[i];
    if (narrow) {
      const pa = lay.pos[scen.links[k].from], pb = lay.pos[scen.links[k].to];
      const lim = pa && pb ? 0.5 * Math.hypot(pb.x - pa.x, pb.y - pa.y) : Math.abs(b);
      b = plgClamp(b, -lim, lim);
    }
    bendOf[k] = b;
  });
  // the readout of each link that changes on this page (every link on the end card): its words and
  // numbers are fixed for the page, so its pill keeps one size and one spot from start to end
  const wordKs = end ? ks : pc.links;
  const words = {};
  const whatIf = !!(plas.whatIf && plas.ghost);
  for (const k of wordKs) {
    const l = scen.links[k];
    let wd, nums = '';
    if (end) {
      const base = whatIf ? plas.ghost.final[k] : l.w0;
      const off = plas.sim.blocked.indexOf(k) >= 0 || pldLinkOff(l);
      const dir = plpDir(plas.sim.final[k] - base);
      wd = pldWordFor(dir, off, false, true, whatIf);
      // a phone's end picture is small: the card rows below carry the same words and numbers, so
      // its picture shows the threads alone (no pills to crowd it or cover another link)
      if (narrow) continue;
      nums = off ? '' : (dir === 'none' ? pldNum(base) : pldNum(base) + ' → ' + pldNum(plas.sim.final[k]));
    } else {
      let c = null;
      for (const x of pg.changes) if (x.k === k) { c = x; break; }
      const off = pldLinkOff(l), gated = !!(c && c.blocked);
      wd = pldWordFor(c ? c.dir : 'none', off, gated, false, false);
      nums = off ? '' : (c && !gated && c.dir !== 'none' ? pldNum(pg.before[k]) + ' → ' + pldNum(pg.after[k]) : pldNum(pg.before[k]));
    }
    const w = Math.ceil(20 + pldMeasure(wd.text, PLD_FS.pill) + (nums ? 8 + pldMeasure(nums, PLD_FS.num) : 0));
    words[k] = { text: wd.text, nums, cls: wd.cls, w, h: PLD_PILL_H };
  }
  return {
    ids, ks, pos: lay.pos, r, fs, lineH, orient: lay.orient, wraps, nameBox, bendOf, words,
    pieceLinks: new Set(pc.links), pieceNodes: new Set(pc.nodes), drivers: new Set(drivers), whole, end,
    // the legend keys this picture will need, known now, so the line keeps its shape all page long
    keys: pldKeysFor(scen, pg, ks, pc, end),
    // the page's changes by link (read every frame without searching)
    chg: pg ? new Map(pg.changes.map((c) => [c.k, c])) : null,
  };
}

/** Which legend keys a picture can show: {threads, added, lost, off}. */
function pldKeysFor(scen, pg, ks, pc, end) {
  const ctx = pld.ctx, plas = ctx.plas;
  const out = { area: true, threads: ks.length > 0, added: false, lost: false, off: false };
  for (const id of plgStoryIds(scen)) if (ctx.lesioned(id) && (end || !pg || pc.nodes.indexOf(id) >= 0 || plas.dwhole)) out.off = true;
  for (const k of ks) {
    const l = scen.links[k];
    if (pldLinkOff(l) || (end && plas.sim.blocked.indexOf(k) >= 0)) { out.off = true; continue; }
    if (end) {
      const base = plas.whatIf && plas.ghost ? plas.ghost.final[k] : l.w0;
      if (plpDir(plas.sim.final[k] - base) === 'down') out.lost = true;
    } else if (pc.links.indexOf(k) >= 0) {
      let c = null;
      for (const x of pg.changes) if (x.k === k) { c = x; break; }
      if (c && !c.blocked && c.dir === 'up') out.added = true;
      if (c && !c.blocked && c.dir === 'down') out.lost = true;
    }
  }
  return out;
}

/** Rebuild the target when the page, the toggle, the band or the story changed. */
function pldSync(force) {
  const ctx = pld.ctx, plas = ctx.plas;
  if (!plas.scen || !plas.sim) return;
  // while the film runs back into the brain the picture stays as it is (the card behind it is already
  // the Brain view's, a different height: re-fitting now would nudge the picture mid-flight)
  if (!force && pld.film && pld.film.dir < 0) return;
  // a cheap number first: the band (which reads the layout of half a dozen elements) and the layout
  // key are only worked out again when something that can move them changed (an observer sets
  // bandDirty when the card, the row, the panel or the window change size)
  const W = window.innerWidth, H = window.innerHeight;
  const quick = ((((((plas.view === 'end' ? 1 : 0) * 64 + plas.page) * 2 + (plas.dwhole ? 1 : 0)) * 2 + (plas.whatIf ? 1 : 0)) * 16 + plas.scen.links.length) * 16 + plas.pages.length) * 8192 + W * 0.001 + H;
  if (!force && !pld.bandDirty && quick === pld.quick && pld.layScen === plas.scen) return;
  pld.quick = quick; pld.bandDirty = false;
  const band = pldBand();
  const bandKey = [band.left, band.right, band.top, band.bottom].map((v) => Math.round(v / 4)).join(',');
  const les = plgStoryIds(plas.scen).filter((id) => ctx.lesioned(id)).join(',');
  const key = [plas.view, plas.page, plas.dwhole ? 1 : 0, plas.scen.links.length, plas.pages.length, les, plas.whatIf ? 1 : 0, band.narrow ? 1 : 0].join('|');
  const sameStory = pld.layScen === plas.scen;
  if (!force && key === pld.layKey && bandKey === pld.layBand && sameStory) return;
  const snap = force || (sameStory && key === pld.layKey) || !!pld.film;
  const viewChanged = pld.layView !== plas.view;
  pld.band = band;
  plsFrameBand(band, window.innerWidth, window.innerHeight);
  pld.lay = pldBuild(band);
  pld.layKey = key; pld.layBand = bandKey; pld.layScen = plas.scen; pld.layView = plas.view;
  pldRetarget(snap, viewChanged || !sameStory);
  pld.place.dirty = true;
}

function pldNewNode(id) {
  const g = pldMk('g', { class: 'pld-node' }, pld.gNodes);
  const lead = pldMk('line', { class: 'pld-lead', x1: 0, y1: 0, x2: 0, y2: 0 }, pld.gNodes);
  const name = pldMk('text', { class: 'pld-name' }, g);
  const off = pldMk('text', { class: 'pld-offword' }, g);
  off.textContent = i18nT('switched off');
  const tf = pldTf(g);
  const n = {
    id, g, lead, name, off, tf, x: 0, y: 0, fx: 0, fy: 0, tx: 0, ty: 0, op: 0, fop: 0, top: 1, entering: true, leaving: false,
    nameKey: '', away: 1, fAway: 1, nameIn: 0,
    // the label: pl = its spot now (offsets from the shape's projected centre), next = a new spot
    // waiting for the label to fade out; vis = the label's own fade; wait = hidden until placed
    pl: { dx: 0, dy: 0, lead: 0, lx: 0, ly: 0, mx: 0, my: 0, ok: 0 }, next: null, vis: 0, wait: true, o1: {}, o2: {}, o3: {},
  };
  return n;
}

function pldNewLink(k) {
  const g = pldMk('g', { class: 'pld-pill' }, pld.gWords);
  const bg = pldMk('rect', { class: 'pld-pill-bg', x: 0, y: 0, rx: PLD_PILL_H / 2, height: PLD_PILL_H }, g);
  const text = pldMk('text', { class: 'pld-pill-t', x: 10, y: 15 }, g);
  const main = pldMk('tspan', { class: 'pld-pill-w' }, text);
  const num = pldMk('tspan', { class: 'pld-pill-n', dx: 8 }, text);
  const tf = pldTf(g);
  return {
    k, g, bg, text, main, num, tf, op: 0, fop: 0, top: 1, entering: true, leaving: false, bend: 0, ew: null, from: '', to: '',
    wordKey: '', piece: false,
    pl: { t: 0.5, dx: 0, dy: 0, ok: 0 }, next: null, vis: 0, wait: true, o1: {},
  };
}

function pldRetarget(snap, resetWidths) {
  const lay = pld.lay, plas = pld.ctx.plas;
  pld.t0 = snap ? pld.clock - 10 : pld.clock;
  const want = new Set(lay.ids);
  for (const [id, n] of pld.nodes) if (!want.has(id)) { n.leaving = true; n.entering = false; n.fop = n.op; n.fAway = n.away || 0; if (snap) pldDropNode(id); }
  for (const id of lay.ids) {
    let n = pld.nodes.get(id);
    const p = lay.pos[id];
    const top = lay.pieceNodes.has(id) || lay.end ? 1 : (lay.drivers.has(id) ? 0.55 : 0.4);
    if (!n) { n = pldNewNode(id); pld.nodes.set(id, n); n.x = p.x; n.y = p.y; n.fx = p.x; n.fy = p.y; n.op = 0; n.entering = true; n.fAway = 1; }
    else {
      // one that was still on its way in or out comes (back) from wherever it is now
      n.fx = n.x; n.fy = n.y; n.fAway = n.away || 0;
      n.entering = plas.reduced ? (n.entering && n.op < 0.5) : n.fAway > 0.001;
      n.leaving = false;
    }
    n.fop = n.op; n.tx = p.x; n.ty = p.y; n.top = top;
    // a name that would have to travel far steps aside and comes back once its new spot is chosen
    if (n.entering || Math.hypot(n.tx - n.fx, n.ty - n.fy) > 40) n.wait = true;
    if (snap) { n.x = n.tx; n.y = n.ty; n.op = top; n.entering = false; n.away = n.fAway = 0; n.nameIn = 1; }
    pldNodeText(n);
  }
  const wantL = new Set(lay.ks);
  for (const [k, L] of pld.links) if (!wantL.has(k)) { L.leaving = true; L.fop = L.op; if (snap) pldDropLink(k); }
  for (const k of lay.ks) {
    let L = pld.links.get(k);
    const l = plas.scen.links[k];
    const top = lay.pieceLinks.has(k) || lay.end ? 1 : 0.28;
    if (!L) { L = pldNewLink(k); pld.links.set(k, L); L.op = 0; L.entering = true; }
    else { L.leaving = false; }
    L.fop = L.op; L.top = top; L.bend = lay.bendOf[k] || 0; L.from = l.from; L.to = l.to;
    if (resetWidths) L.ew = null;
    if (snap) { L.op = top; L.entering = false; }
    pldLinkText(L);
  }
}

function pldDropNode(id) {
  const n = pld.nodes.get(id);
  if (!n) return;
  n.g.remove(); n.lead.remove();
  pld.nodes.delete(id);
}

function pldDropLink(k) {
  const L = pld.links.get(k);
  if (!L) return;
  L.g.remove();
  pld.links.delete(k);
}

/** Put every element at its target (the lift starts from a settled picture). */
function pldSettle() {
  for (const [id, n] of pld.nodes) {
    if (n.leaving) { pldDropNode(id); continue; }
    n.x = n.tx; n.y = n.ty; n.op = n.top; n.entering = false; n.away = n.fAway = 0; n.nameIn = 1;
  }
  for (const [k, L] of pld.links) {
    if (L.leaving) { pldDropLink(k); continue; }
    L.op = L.top; L.entering = false;
  }
  pld.t0 = pld.clock - 10;
}

function pldNodeText(n) {
  const lay = pld.lay;
  const lines = lay.wraps[n.id] || [''];
  const nb = lay.nameBox[n.id];
  const off = nb.off;
  const key = lines.join('\n') + '|' + lay.fs + '|' + nb.w + '|' + (nb.note || '');
  if (key === n.nameKey) return;
  n.nameKey = key;
  while (n.name.firstChild) n.name.removeChild(n.name.firstChild);
  const fs = lay.fs, lh = lay.lineH;
  // the group's origin is the top-left of the name's box (plgPlace works in boxes)
  const x = Math.round(nb.w / 2);
  const y0 = 2 + fs * 0.92;
  pldSet(n.name, 'text-anchor', 'middle');
  pldSet(n.name, 'font-size', fs);
  lines.forEach((t, i) => { const ts = pldMk('tspan', { x, y: pldF(y0 + i * lh) }, n.name); ts.textContent = t; });
  pldSet(n.off, 'text-anchor', 'middle');
  pldSet(n.off, 'x', x);
  pldSet(n.off, 'y', pldF(y0 + lines.length * lh - 1));
  if (off && n.off.textContent !== nb.note) n.off.textContent = nb.note;
  n.off.style.display = off ? '' : 'none';
}

function pldLinkText(L) {
  const wd = pld.lay.words[L.k];
  const key = wd ? wd.text + '|' + wd.nums + '|' + wd.w : '';
  if (key === L.wordKey) return;
  L.wordKey = key;
  if (!wd) return;
  L.main.textContent = wd.text;
  L.num.textContent = wd.nums;
  pldSet(L.num, 'dx', wd.nums ? 8 : 0);
  pldSet(L.bg, 'width', wd.w);
  pldSet(L.text, 'fill', PLD_WORD_COL[wd.cls] || PLD_WORD_COL.none);
  pldSet(L.g, 'class', 'pld-pill pld-pill-' + wd.cls);
}

/* ---------- per frame ---------- */

/** Advance the transition, follow the mode's state, and draw. Called every frame while on. */
export function pldFrame(dt) {
  if (!pld.shown || !pld.ctx) return;
  const plas = pld.ctx.plas;
  if (!plas.scen || !plas.sim) return;
  pld.clock += dt;
  pld.dtLast = dt;
  if (pld.film) { pldFilmStep(dt); if (!pld.shown) return; }
  pldSync(false);
  pldDraw();
}

function pldDraw() {
  const ctx = pld.ctx, plas = ctx.plas, lay = pld.lay;
  if (!lay || !pld.svg) return;
  const W = window.innerWidth, H = window.innerHeight;
  if (pld.vw !== W || pld.vh !== H) {
    pld.vw = W; pld.vh = H;
    pld.svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    pld.svg.setAttribute('width', W); pld.svg.setAttribute('height', H);
  }
  if (pld.band) plsFrameBand(pld.band, W, H);
  const R = !!plas.reduced;
  const fm = pld.film, P = fm ? fm.p : 1;
  const el = pld.clock - pld.t0;
  // the film's last beat: the words come once the bundles have drawn (the stage moves the 3D itself
  // from the same P, so the two cannot drift apart). Backwards, they are the first thing to go.
  // Words during the film. Out: each area's name comes with it as soon as it lights up in the brain and
  // rides along to its spot (the reader can follow each one from its place to the stage); the pills and
  // the chrome come last. Back: every word goes at once (0.15 s), before the card behind changes size.
  // Rate-limited both ways, so turning the film round never makes a word jump.
  let tName = 1, tWord = 1, tChrome = 1, svgOp = 1;
  const back = !!(fm && fm.dir < 0);
  if (fm && fm.kind === 'film') {
    // names wait for the settle: nothing is written over the areas while they travel
    tName = back ? 0 : plgWin(P, 0.74, 0.86); tWord = back ? 0 : plgWin(P, 0.92, 1); tChrome = back ? 0 : plgWin(P, 0.84, 1);
  } else if (fm) { svgOp = P; if (back) tChrome = 0; }
  const dtd = pld.dtLast || 0;
  const lim = (cur, t) => (cur == null ? t : (t < cur ? Math.max(t, cur - dtd / 0.15) : Math.min(t, cur + dtd / 0.2)));
  pld.mName = lim(pld.mName, tName); pld.mWord = lim(pld.mWord, tWord);
  // the legend line sits just above the card, which grows at once on the way back: it goes at once
  pld.mChrome = back ? 0 : lim(pld.mChrome, tChrome);
  const mChrome = pld.mChrome;
  plsTransition(fm ? fm.kind : null, P);
  plsSetReduced(R);
  pldOpH(pld.svg, svgOp);
  // the brain the areas leave: its own links fade first, then the places the areas leave go dark (no
  // area is ever shown twice); with reduced motion both follow the cross-fade
  if (ctx.brainVeil) {
    if (!fm) { if (pld.veiled !== 1) { pld.veiled = 1; ctx.brainVeil(1, 1); } }
    else {
      pld.veiled = 0;
      // on the way back the brain's own links stay away until the areas have landed (they come in
      // after, see pldClose); turning the film round mid-way eases them rather than jumping
      if (fm.kind === 'film') {
        const tA = back ? 1 : plgLin(P, 0.04, 0.14);
        pld.mArc = pld.mArc == null ? tA : (tA > pld.mArc ? Math.min(tA, pld.mArc + dtd / 0.15) : Math.max(tA, pld.mArc - dtd / 0.15));
        ctx.brainVeil(pld.mArc, plgWin(P, 0.12, 0.22));
      }
      else ctx.brainVeil(P, P);
    }
  }

  // ---- nodes: where each specimen floats (the layout's px), how present it is
  const bw = pld.band ? Math.max(1, (pld.band.right - pld.band.left) / 2) : 1;
  const bcx = pld.band ? (pld.band.left + pld.band.right) / 2 : 0;
  for (const [id, n] of pld.nodes) {
    let op, x, y, away = 0, nameIn = 1;
    if (n.leaving) {
      if (R) {
        op = n.fop * (1 - plgLin(el, 0, PLD_T.reduced));
        if (op <= 0.001) { pldDropNode(id); continue; }
      } else {
        // it sinks back toward its place in the brain, gathering speed, and goes out there
        const x0 = plgLin(el, 0, PLD_T.leave);
        away = plgMix(n.fAway, 1, x0 * x0 * (3 - 2 * x0) * (0.4 + 0.6 * x0));
        if (x0 >= 1) { pldDropNode(id); continue; }
        op = n.fop;
      }
      nameIn = 1 - plgLin(el, 0, 0.18);
      x = n.x; y = n.y;
    } else if (n.entering) {
      x = n.tx; y = n.ty;
      if (R) {
        op = n.top * plgLin(el, 0, PLD_T.reduced);
        if (op >= n.top - 0.001) n.entering = false;
      } else {
        // it comes out of its place in the brain and slows into its spot (the stage adds the settle)
        const x0 = plgLin(el, PLD_T.enterDelay, PLD_T.enterDelay + PLD_T.enter);
        away = n.fAway * Math.pow(1 - x0, 3);
        op = n.top;
        if (x0 >= 1) n.entering = false;
      }
    } else if (R) {
      const moved = Math.hypot(n.tx - n.fx, n.ty - n.fy) > 1;
      const p = plgLin(el, 0, PLD_T.reduced);
      x = p >= 0.5 || !moved ? n.tx : n.fx; y = p >= 0.5 || !moved ? n.ty : n.fy;
      op = moved ? plgMix(n.fop, n.top, p) * Math.abs(1 - 2 * p) : plgMix(n.fop, n.top, p);
      if (moved && p >= 1) op = n.top;
    } else {
      const p = plgWin(el, 0, PLD_T.glide);
      x = plgMix(n.fx, n.tx, p); y = plgMix(n.fy, n.ty, p);
      op = plgMix(n.fop, n.top, p);
    }
    n.x = x; n.y = y; n.op = op; n.away = away; n.nameIn = nameIn;
    // a shallow arc in depth: the outer specimens float nearer than the middle one, so turning the
    // stage shows real parallax
    const xr = plgClamp((x - bcx) / bw, -1.2, 1.2);
    const depth = 0.9 * xr * xr - 0.35;
    plsNode(id, x, y, lay.r, plgClamp(op / Math.max(n.top, 0.01), 0, 1), n.top, ctx.lesioned(id), depth, away);
  }

  // ---- links: the weight on screen comes from the model (before → after of this page)
  const end = plas.view === 'end';
  const pg = end ? null : plas.pages[plas.page];
  const sig = R ? PLP_PACE.reducedSignal : PLP_PACE.signal;
  const grow = R ? PLP_PACE.reducedGrow : PLP_PACE.grow;
  const g = pg && plas.learned ? plgEase((plas.pt - sig) / grow) : 0;
  // the readout comes as the change starts (not after it ends): the step's key fact is on screen early
  const wordAt = R ? sig + grow : sig + 0.1;
  pld.wordP = pg ? (plas.learned ? plgLin(plas.pt, wordAt, wordAt + (R ? 0.15 : 0.4)) : 0) : plgLin(el, 0.6, 0.9);
  const o = pld.lo || (pld.lo = { from: '', to: '', bend: 0, w: 0, wb: 0, newMix: 0, col: 0, tint: 0, tintCol: 0, dotted: false, op: 0, head: -1, still: 0, reveal: 1 });
  for (const [k, L] of pld.links) {
    const l = plas.scen.links[k];
    const na = pld.nodes.get(L.from), nb = pld.nodes.get(L.to);
    if (!l || !na || !nb) { pldDropLink(k); continue; }
    let op;
    if (L.leaving) {
      op = L.fop * (1 - plgLin(el, 0, R ? PLD_T.reduced : PLD_T.leave));
      if (op <= 0.001) { pldDropLink(k); continue; }
    } else if (L.entering) {
      op = L.top * (R ? plgLin(el, 0, PLD_T.reduced) : plgLin(el, PLD_T.lineA, PLD_T.lineA + 0.15));
      L.rev = R ? 1 : plgLin(el, PLD_T.lineA, PLD_T.lineB);
      if (op >= L.top - 0.001 && L.rev >= 1) L.entering = false;
    } else op = plgMix(L.fop, L.top, R ? plgLin(el, 0, PLD_T.reduced) : plgWin(el, 0, PLD_T.glide));
    L.op = op;
    const piece = lay.pieceLinks.has(k) || end;
    let off = pldLinkOff(l);
    let w, wb, newMix = 0, col = PLD_HEX.acc, tint = 0, tintCol = PLD_HEX.warm, gated = false;
    if (end) {
      const base = plas.whatIf && plas.ghost ? plas.ghost.final[k] : l.w0;
      if (plas.sim.blocked.indexOf(k) >= 0) off = true;
      const target = plas.sim.final[k];
      if (!L.ew) L.ew = { from: target, to: target, t0: pld.clock };
      if (Math.abs(target - L.ew.to) > 0.0005) { L.ew.from = pldEndW(L); L.ew.to = target; L.ew.t0 = pld.clock; }
      w = pldEndW(L);
      // the whole story: thread count alone says how strong; lost threads stay as a quiet dotted
      // ghost, the threads that survive keep the accent (no warm tint over the whole picture)
      wb = base; newMix = 0;
    } else {
      const c = lay.chg ? lay.chg.get(k) : null;
      const b0 = pg.before[k];
      gated = !!(c && c.blocked);
      const dir = c ? c.dir : 'none';
      w = b0; wb = b0;
      if (piece && c && !gated && !off) {
        w = plgMix(b0, pg.after[k], g);
        if (dir === 'down') tintCol = PLD_HEX.cool;
        // a warm (stronger) or cool (weaker) flush while the bundle changes: equal weight both ways
        if (dir !== 'none') tint = Math.sin(Math.PI * plgClamp(g, 0, 1)) * 0.6;
        if (plas.learned) newMix = 1;
      }
      if (piece && gated) col = PLD_HEX.muted;
    }
    if (off) { col = PLD_HEX.off; tint = 0; newMix = 0; wb = w; }
    // one signal per link, once, while the page's signals run; with reduced motion a still highlight
    // at the head instead (none on a link that cannot carry it)
    let head = -1, still = 0;
    const blocked = off || gated;
    if (pg && piece && !blocked && plas.begun) {
      if (R) still = plgLin(plas.pt, 0, 0.3);
      else if (!pld.film && el >= PLD_T.sigFrom && plas.pt >= PLD_T.sigFrom && plas.pt < sig + 0.25) {
        head = plgEase((plas.pt - PLD_T.sigFrom) / (sig - PLD_T.sigFrom)) * 1.12;
      }
    }
    // a link that just joined the step draws itself from source to target; the others stay drawn
    o.from = L.from; o.to = L.to; o.bend = L.bend; o.w = w; o.wb = wb; o.newMix = newMix; o.col = col; o.tint = tint; o.tintCol = tintCol;
    o.dotted = off; o.op = op * (piece ? 1 : 0.55); o.head = head; o.still = still; o.reveal = L.entering ? (L.rev == null ? 0 : L.rev) : 1;
    plsLink(k, o);
    L.off = off; L.gated = gated; L.piece = piece;
    L.dirNow = off ? 'off' : (end ? plpDir(w - wb) : (plas.learned && piece && !gated ? plpDir(w - wb) : 'none'));
  }
  plsSweep();

  // ---- legend, caption, the whole-story map and the reset control
  pldDrawChrome(mChrome);
}

function pldEndW(L) {
  const R = !!pld.ctx.plas.reduced;
  const p = plgEase(plgLin(pld.clock - L.ew.t0, 0, R ? PLD_T.whatIfReduced : PLD_T.whatIf));
  return plgMix(L.ew.from, L.ew.to, p);
}

/* ---------- the words ---------- */

/**
 * After the camera has moved (lateUpdate): pose and render the stage, then keep the words with their
 * shapes, and once the picture is at rest choose their spots again (plgPlace).
 */
export function pldLate(dt) {
  if (!pld.shown || !pld.lay || !pld.svg) return;
  plsRender(dt);
  const plas = pld.ctx.plas;
  const P = pld.pt || (pld.pt = { x: 0, y: 0, z: 0, r: 0 });
  // at rest? (no film or only its last beat, the page's glides done, the camera still for a moment)
  const pc = pld.place;
  const cs = plsCamStamp();
  if (cs !== pc.cam) { pc.cam = cs; pc.camT = pld.clock; if (pc.at >= 0) pc.dirty = true; }
  const el = pld.clock - pld.t0;
  const fm = pld.film;
  const filmOk = !fm || (fm.dir > 0 && fm.kind === 'film' && fm.p >= 0.9);
  const rest = filmOk && (fm || el >= (plas.reduced ? PLD_T.reduced : PLD_T.rest)) && pld.clock - pc.camT > 0.18;
  if (pc.dirty && rest) pldPlace();
  const k = dt / PLD_T.swap;
  for (const [, n] of pld.nodes) {
    const a = plsSpecAt(n.id, P);
    // the label's own fade: out while it waits for a spot or moves to a new one, then in. During the
    // extraction a name rides under its area before any spot is chosen, and then slides to its spot
    const riding = !!(fm && fm.kind === 'film' && fm.dir > 0) && !n.entering;
    const want = (!n.wait || riding) && !n.next && !n.leaving ? 1 : 0;
    n.vis = plgClamp(n.vis + (want ? k : -k), 0, 1);
    if (n.next && n.vis <= 0) { n.pl = n.next; n.next = null; n.sx = null; }
    if (!a) { pldOp(n.g, n.o1, 0); pldOp(n.lead, n.o2, 0); continue; }
    const pl = n.pl;
    const nb = pld.lay.nameBox[n.id];
    const dx = pl.ok ? pl.dx : -(nb ? nb.w : 0) / 2, dy = pl.ok ? pl.dy : a.r * 0.9 + 6;
    if (n.sx == null || n.vis <= 0.001) { n.sx = dx; n.sy = dy; }
    else { const e = Math.min(1, dt * 7); n.sx += (dx - n.sx) * e; n.sy += (dy - n.sy) * e; }
    n.tf.setTranslate(Math.round(a.x + n.sx), Math.round(a.y + n.sy));
    const no = plgClamp(n.op / Math.max(n.top, 0.01), 0, 1) * (n.top >= 1 ? 1 : 0.55) * (pld.mName == null ? 1 : pld.mName) * (n.nameIn == null ? 1 : n.nameIn) * n.vis;
    pldOp(n.g, n.o1, no);
    if (pl.ok && pl.lead) {
      n.lead.x1.baseVal.value = Math.round(a.x + pl.lx) + 0.5; n.lead.y1.baseVal.value = Math.round(a.y + pl.ly) + 0.5;
      n.lead.x2.baseVal.value = Math.round(a.x + pl.mx) + 0.5; n.lead.y2.baseVal.value = Math.round(a.y + pl.my) + 0.5;
      pldOp(n.lead, n.o2, no * 0.7);
    } else pldOp(n.lead, n.o2, 0);
  }
  for (const [, L] of pld.links) {
    const wd = pld.lay.words[L.k];
    const want = wd && L.piece && !L.wait && !L.next && !L.leaving ? 1 : 0;
    L.vis = plgClamp(L.vis + (want ? k : -k), 0, 1);
    if (L.next && L.vis <= 0) { L.pl = L.next; L.next = null; }
    const pl = L.pl;
    const a = wd && pl.ok ? plsLinkAt(L.k, pl.t, P) : null;
    if (!a) { pldOp(L.g, L.o1, 0); continue; }
    L.tf.setTranslate(Math.round(a.x + pl.dx), Math.round(a.y + pl.dy));
    pldOp(L.g, L.o1, (pld.wordP || 0) * (pld.mWord == null ? 1 : pld.mWord) * L.vis);
  }
}

/**
 * Choose every word's spot for the picture as it is now: names first (piece areas before the dimmer
 * whole-story ones), then the readout pills. Obstacles: every shape, every bundle, the chrome. Runs
 * only at rest (a handful of boxes and a few dozen candidates: well under a millisecond).
 */
function pldPlace() {
  const pc = pld.place;
  pc.dirty = false; pc.at = pld.clock;
  const lay = pld.lay, W = window.innerWidth, H = window.innerHeight;
  const P = { x: 0, y: 0, z: 0, r: 0 }, Q = { x: 0, y: 0, z: 0, r: 0 };
  const circles = [], segs = [], rects = [];
  const shapes = {};
  for (const [id, n] of pld.nodes) {
    if (n.leaving) continue;
    const a = plsSpecAt(id, P);
    if (!a) continue;
    shapes[id] = { x: a.x, y: a.y, r: a.r };
    circles.push({ x: a.x, y: a.y, r: a.r * 0.86, k: 1.5 });
  }
  const linkGeo = {};
  for (const [k, L] of pld.links) {
    if (L.leaving) continue;
    const pts = [];
    for (let i = 0; i <= 14; i++) { const a = plsLinkAt(k, i / 14, P); if (a) pts.push({ x: a.x, y: a.y }); }
    if (pts.length < 2) continue;
    const hw = plsLinkHalfPx(k) + 2;
    linkGeo[k] = { pts, hw };
    for (let i = 1; i < pts.length; i++) {
      const t = i / (pts.length - 1);
      // the bundle is pinched at its ends: there it is thin
      const pin = Math.max(0.4, Math.pow(Math.sin(Math.PI * t), 0.7));
      segs.push({ ax: pts[i - 1].x, ay: pts[i - 1].y, bx: pts[i].x, by: pts[i].y, hw: Math.max(3, hw * pin), own: 'l:' + k });
    }
  }
  // the chrome: top bar, the row with the switch, the credit line, the map, the reset control, the legend and the card
  const sc = pld.ctx.app && pld.ctx.app.scene;
  for (const el of [document.getElementById('topbar'), document.getElementById('plas-row'), pld.map, pld.reset, pld.legend, pld.ctx.plas.card, sc && sc.creditElement]) {
    const r = pldRect(el);
    if (!r || !(r.width > 0) || !(r.height > 0)) continue;
    // an opened credit is tall: count only its closed line
    const h = el === (sc && sc.creditElement) ? Math.min(r.height, 22) : r.height;
    rects.push({ x: r.left, y: r.top, w: r.width, h, k: 4 });
  }
  // the card may be taller on another page of the story: keep its tallest top clear too
  if (pld.band && Number.isFinite(pld.band.cardTop)) rects.push({ x: 0, y: pld.band.cardTop, w: W, h: H - pld.band.cardTop, k: 4 });
  const bounds = { x: 6, y: 6, w: W - 12, h: H - 12 };
  const labels = [];
  const ids = lay.ids.slice().sort((a, b) => (lay.pieceNodes.has(a) || lay.end ? 0 : 1) - (lay.pieceNodes.has(b) || lay.end ? 0 : 1));
  for (const id of ids) {
    const s = shapes[id], nb = lay.nameBox[id];
    if (!s || !nb) continue;
    const { w, h } = nb, r = s.r;
    const c = [];
    const add = (x, y, cost, lead) => c.push({ x, y, cost, lead });
    add(s.x - w / 2, s.y + r * 0.9 + 6, 0, 0);                    // under it
    add(s.x + r * 0.9 + 10, s.y - h / 2, 900, 0);                 // beside it
    add(s.x - r * 0.9 - 10 - w, s.y - h / 2, 900, 0);
    add(s.x - w / 2 + r * 0.45, s.y + r * 0.82 + 6, 500, 0);      // under, a little to one side
    add(s.x - w / 2 - r * 0.45, s.y + r * 0.82 + 6, 500, 0);
    add(s.x + r * 0.7 + 8, s.y + r * 0.55, 1100, 0);              // below beside
    add(s.x - r * 0.7 - 8 - w, s.y + r * 0.55, 1100, 0);
    add(s.x - w / 2, s.y - r * 0.9 - 6 - h, 1600, 0);             // above it
    for (const [ux, uy] of [[0, 1], [1, 0], [-1, 0], [0.75, 0.75], [-0.75, 0.75], [0, -1]]) {
      const d = r + 34;                                             // further out, with a hairline leader
      const cx = s.x + ux * d, cy = s.y + uy * d;
      add(cx - (ux < -0.1 ? w : (ux > 0.1 ? 0 : w / 2)), cy - (uy < -0.1 ? h : (uy > 0.1 ? 0 : h / 2)), 3200, 1);
    }
    // a name never sits on a bundle, and never nearer another shape than its own
    labels.push({ key: 'n:' + id, w, h, cands: c, segK: 6, anchor: { x: s.x, y: s.y, r: s.r * 0.86 } });
  }
  for (const [k, L] of pld.links) {
    const wd = lay.words[k], gm = linkGeo[k];
    if (!wd || !gm || !L.piece) continue;
    const c = [];
    for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
      const a = plsLinkAt(k, t, P);
      const tx0 = a.x, ty0 = a.y;
      const b0 = plsLinkAt(k, Math.max(0, t - 0.04), Q);
      const x0 = b0.x, y0 = b0.y;
      const b1 = plsLinkAt(k, Math.min(1, t + 0.04), Q);
      let tx = b1.x - x0, ty = b1.y - y0;
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const pin = Math.max(0.4, Math.pow(Math.sin(Math.PI * t), 0.7));
      for (const sg of [-1, 1]) {
        let nx = -ty * sg, ny = tx * sg;
        const reach = gm.hw * pin + 7 + Math.abs(nx) * wd.w / 2 + Math.abs(ny) * wd.h / 2;
        // prefer above a link (or its outer side): the first try costs nothing
        const up = ny < 0 ? 0 : 120;
        // beside the bundle, and (dearer) a little further out, for when a shape sits right beside it
        for (const extra of [0, 18]) {
          const bx = tx0 + nx * (reach + extra) - wd.w / 2, by = ty0 + ny * (reach + extra) - wd.h / 2;
          c.push({ x: bx, y: by, cost: Math.abs(t - 0.5) * 2400 + up + extra * 60, t, ax: tx0, ay: ty0 });
        }
      }
    }
    // a readout never covers another bundle or a shape (hard), and pays for sitting within 22 px of
    // another bundle, where it would read as that one's
    labels.push({ key: 'l:' + k, w: wd.w, h: wd.h, cands: c, own: 'l:' + k, segK: 40, circK: 8, near: 22, nearK: 60 });
  }
  // every spot is first slid inside the screen: a word half off the edge is never a choice (the scorer
  // then weighs the slid spot against the shapes, bundles and chrome like any other)
  for (const L of labels) {
    for (const c of L.cands) {
      c.x = plgClamp(c.x, bounds.x, Math.max(bounds.x, bounds.x + bounds.w - L.w));
      c.y = plgClamp(c.y, bounds.y, Math.max(bounds.y, bounds.y + bounds.h - L.h));
    }
  }
  const res = plgPlace(labels, { circles, segs, rects, bounds, pad: 4, gap: 4 });
  // hand each label its new spot as offsets from what it follows; one already showing elsewhere fades
  // out, moves, and fades back in (no jump)
  for (const L of labels) {
    const r = res[L.key];
    if (!r) continue;
    const cand = L.cands[r.i];
    if (L.key[0] === 'n') {
      const id = L.key.slice(2), n = pld.nodes.get(id), s = shapes[id];
      if (!n) continue;
      const pl = { dx: r.x - s.x, dy: r.y - s.y, lead: cand.lead, lx: 0, ly: 0, mx: 0, my: 0, ok: 1 };
      if (cand.lead) {
        // from the shape's edge toward the box, to the nearest point of the box
        const bx = plgClamp(s.x, r.x, r.x + r.w), by = plgClamp(s.y, r.y, r.y + r.h);
        const dx = bx - s.x, dy = by - s.y, d = Math.hypot(dx, dy) || 1;
        pl.lx = dx / d * s.r * 0.78; pl.ly = dy / d * s.r * 0.78;
        pl.mx = bx - s.x - dx / d * 3; pl.my = by - s.y - dy / d * 3;
      }
      pldSetSpot(n, pl);
    } else {
      const k = +L.key.slice(2), Lk = pld.links.get(k);
      if (!Lk) continue;
      pldSetSpot(Lk, { t: cand.t, dx: r.x - cand.ax, dy: r.y - cand.ay, ok: 1 });
    }
  }
}

function pldSetSpot(o, pl) {
  const same = o.pl.ok && (o.pl.t === pl.t) && Math.abs(o.pl.dx - pl.dx) < 3 && Math.abs(o.pl.dy - pl.dy) < 3;
  o.wait = false;
  if (same) { o.pl = pl; o.next = null; return; }
  if (o.vis <= 0.001 || !o.pl.ok) { o.pl = pl; o.next = null; }
  else o.next = pl;
}

function pldDrawChrome(m) {
  const ctx = pld.ctx, plas = ctx.plas;
  const W = window.innerWidth, H = window.innerHeight;
  const narrow = W < PLD_NARROW;
  const end = plas.view === 'end';
  // the one quiet line: a key only while that kind of mark is on screen, then the caption
  let anyLink = false, added = false, lost = false, off = false;
  for (const [, L] of pld.links) {
    if (L.leaving) continue;
    anyLink = true;
    if (L.off) off = true;
    else if (L.piece && L.dirNow === 'up') added = true;
    else if (L.piece && L.dirNow === 'down') lost = true;
  }
  for (const [id] of pld.nodes) if (ctx.lesioned(id)) off = true;
  const words = end ? (plas.whatIf && plas.ghost ? PLD_KEY_WORDS.whatIf : PLD_KEY_WORDS.end) : PLD_KEY_WORDS.page;
  const capKey = end ? 'end' : (plas.dwhole ? 'whole' : 'piece');
  const cap = PLD_CAPTION[capKey];
  // every key the picture will need has its slot from the start (pld.lay.keys), so the line never
  // changes shape mid-page: a key's slot stays empty (hidden) until its mark is on screen
  const want = pld.lay ? pld.lay.keys : null;
  const lk = want ? (want.threads ? 1 : 0) + (want.added ? 2 : 0) + (want.lost ? 4 : 0) + (want.off ? 8 : 0) : 0;
  const shown = (anyLink ? 1 : 0) + (added ? 2 : 0) + (lost ? 4 : 0) + (off ? 8 : 0);
  const state = lk * 16 + (shown & lk);
  const wholeNow = !!(pld.lay && pld.lay.whole);
  if (state !== pld.legendState || pld.legendCap !== cap || pld.legendNarrow !== narrow || pld.legendWhole !== wholeNow) {
    pld.legendState = state; pld.legendCap = cap; pld.legendNarrow = narrow; pld.legendWhole = wholeNow;
    // (on a phone the names already say what each shape is: the area key would only cost a line)
    // (and in the whole story the caption already says what the shapes are: the line stays short)
    const slot = { area: !narrow && !(pld.lay && pld.lay.whole), threads: !!(want && want.threads), added: !!(want && want.added), lost: !!(want && want.lost), off: !!(want && want.off) };
    const on = { area: true, threads: anyLink, added, lost, off };
    for (const [k] of PLD_KEYS) {
      const key = pld.keys[k];
      pldStyle(key.el, 'display', slot[k] ? '' : 'none');
      pldStyle(key.el, 'visibility', on[k] ? '' : 'hidden');
    }
    pld.keys.added.l.textContent = i18nTK(words.added);
    pld.keys.lost.l.textContent = i18nTK(words.lost);
    pld.cap.textContent = i18nTK(narrow ? PLD_CAPTION_NARROW[capKey] : cap);
  }
  const cr = pldRect(plas.card);
  // (held still while the film runs back: the card behind it is already the Brain view's)
  if (cr && cr.height > 0 && !(pld.film && pld.film.dir < 0)) {
    // anchored to the TALLEST card of the story (pldBand), so it stays put from page to page
    const top = pld.band && Number.isFinite(pld.band.cardTop) ? Math.min(pld.band.cardTop, cr.top) : cr.top;
    pldPx(pld.legend, 'bottom', H - top + 8);
    if (narrow) { pldPx(pld.legend, 'left', 12); pldStyle(pld.legend, 'right', '12px'); pldStyle(pld.legend, 'transform', 'none'); pldStyle(pld.legend, 'maxWidth', 'none'); }
    else {
      pldPx(pld.legend, 'left', cr.left + cr.width / 2); pldStyle(pld.legend, 'right', 'auto');
      pldStyle(pld.legend, 'transform', 'translateX(-50%)');
      // no wider than the card: one quiet line of keys, and a balanced caption under it
      pldPx(pld.legend, 'maxWidth', Math.min(W - 32, cr.width));
      pldPx(pld.cap, 'maxWidth', cr.width);
    }
  }
  pldOpH(pld.legend, m);
  // the reset control: always on a desktop (under the map); on a phone only while the stage is turned
  const turned = plsTurned();
  const showReset = !narrow || turned;
  pldStyle(pld.reset, 'display', showReset ? '' : 'none');
  pld.reset.classList.toggle('pld-reset-on', turned);
  pldOpH(pld.reset, m);
  pldStyle(pld.reset, 'pointerEvents', m > 0.5 ? '' : 'none');
  // the map: pages only
  const showMap = plas.view === 'page';
  pldStyle(pld.map, 'display', showMap ? '' : 'none');
  const sc = ctx.app && ctx.app.scene;
  let resetTop;
  if (narrow) {
    const row = pldRect(document.getElementById('plas-row'));
    const rowTop = row && row.height > 0 ? row.top : 80;
    if (showMap) pldPx(pld.map, 'top', rowTop);
    resetTop = Math.round((row && row.height > 0 ? row.bottom : rowTop + 40) + 8);
  } else {
    const cred = pldRect(sc && sc.creditElement);
    const cb = cred && cred.height > 0 ? Math.min(cred.bottom, cred.top + 22) : 80;
    if (showMap) pldPx(pld.map, 'top', cb + 12);
    resetTop = Math.round(cb + 12 + (showMap ? 64 + 8 : 0));
  }
  pldPx(pld.reset, 'top', resetTop);
  if (!showMap) return;
  pldOpH(pld.map, m);
  pldStyle(pld.map, 'pointerEvents', m > 0.5 ? '' : 'none');
  const whole = !!plas.dwhole;
  pldSet(pld.map, 'aria-pressed', whole ? 'true' : 'false');
  pldSet(pld.map, 'aria-label', whole ? i18nT('Show just this step') : i18nT('Show the whole story'));
  const lab = whole ? i18nT('Just this step') : i18nT('Whole story');
  if (pld.mapLabel.textContent !== lab) pld.mapLabel.textContent = lab;
  pldDrawThumb();
}

/** The whole story in 120×28: every link 1 px muted, this page's links 2 px accent, dots, no names. */
function pldDrawThumb() {
  const plas = pld.ctx.plas, scen = plas.scen;
  const pg = plas.pages[plas.page];
  // checked every frame: numbers and the story object only (no strings built)
  if (pld.mapScen === scen && pld.mapPage === plas.page && pld.mapN === plas.pages.length && pld.mapL === scen.links.length && pld.mapSvg.firstChild) return;
  pld.mapScen = scen; pld.mapPage = plas.page; pld.mapN = plas.pages.length; pld.mapL = scen.links.length;
  while (pld.mapSvg.firstChild) pld.mapSvg.removeChild(pld.mapSvg.firstChild);
  const ids = plgStoryIds(scen);
  const g = plgLayers(scen);
  const rank = (id) => (g.layer[id] || 0) * 100 + g.ids.indexOf(id);
  const lay = plgLayout(ids, scen.links, { x: 0, y: 0, w: 120, h: 28 }, { r: 1.5, pad: 6, labelRoom: 0, arcRoom: 0, rank });
  const piece = new Set(pg ? plgPiece(scen, pg).links : []);
  const pnodes = new Set(pg ? plgPiece(scen, pg).nodes : []);
  const order = scen.links.map((_, k) => k).sort((a, b) => (piece.has(a) ? 1 : 0) - (piece.has(b) ? 1 : 0));
  const bends = plgBends(lay.pos, scen.links, { r: 2, orient: 'h', layer: lay.layer, dodge: 7, pair: 3, arcMax: 9 });
  for (const k of order) {
    const l = scen.links[k], a = lay.pos[l.from], b = lay.pos[l.to];
    if (!a || !b) continue;
    const on = piece.has(k);
    const E = plgEdge({ ...a, r: 2 }, { ...b, r: 2 }, bends[k], { gap: 0, head: 0, headGap: 0 });
    pldMk('path', { d: E.d, fill: 'none', stroke: on ? '#eeb9a4' : '#9ba3b8', 'stroke-width': on ? 2 : 1, 'stroke-linecap': 'round', opacity: on ? 1 : 0.55 }, pld.mapSvg);
  }
  for (const id of ids) {
    const p = lay.pos[id];
    pldMk('circle', { cx: pldF(p.x), cy: pldF(p.y), r: 1.5, fill: pnodes.has(id) ? '#eeb9a4' : '#9ba3b8' }, pld.mapSvg);
  }
}
