// Plasticity's "Diagram" view: the same story, card and numbers as the 3D brain, with just the step's
// piece lifted out of the brain onto a 3D stage (plasticity-stage.js draws it; this file conducts it
// and writes the words). One shape = one brain area; one fibre bundle = one link; fuller = stronger. By
// default only the PIECE the current step is about is drawn (two or three circles, one or two lines);
// the whole story's wiring is opt-in (the map button) or the end card.
//
// This file only draws. It owns no clock of its own: every frame it reads the mode's state (plas.page,
// plas.pt, plas.learned, plas.view, plas.pages, plas.sim, plas.ghost, plas.whatIf, plas.dwhole,
// plas.reduced) through the context plasticity.js hands to pldOpen(). Widths come from the model
// weights through plgWidth(), never from an animation target. Nothing here runs at load time.
import { PLP_PACE, plpDir } from '../learn/plasticity-pace.js';
import { plsOpen, plsClose, plsIsOpen, plsFrameBand, plsNode, plsLink, plsSweep, plsTransition, plsRender, plsAnchor, plsLinkLabel } from './plasticity-stage.js';
import { plgWidth, plgRadius, plgEase, plgWin, plgLin, plgMix, plgClamp, plgPiece, plgLayers, plgLayout, plgEdge, plgBends, plgLabelSpot, plgWrap, plgQuadAt, plgStoryIds, plgOutline } from '../learn/plasticity-graph.js';

const PLD_ACC = [236, 143, 208];     // the plasticity accent
const PLD_SLATE = [127, 140, 192];   // the card's "weaker" colour
const PLD_GREY = [107, 115, 144];    // switched off / blocked
const PLD_WAS = '#e4e7f2';           // the dashed outline of an earlier strength
const PLD_HEX = { acc: 0xec8fd0, slate: 0x9aa9e6, muted: 0x8a8ea6, off: 0x6a6e78, warm: 0xffc37a, cool: 0x7aa7ff };
const PLD_WORD_COL = { up: '#ffd9a0', down: '#b8c0dc', none: '#9ba3b8', off: '#9ba3b8' };
// Seconds. out / back: the extraction film one way and the other (the same film, backwards at twice
// the speed; plasticity-stage.js has the beats). fade: its reduced-motion cross-fade. Between pages, an
// area that stays glides (glide); one that leaves sinks back toward its place in the brain (leave), one
// that joins comes out of it (enter, a small echo of the extraction); a new link draws itself once both
// ends have landed (lineA..lineB). sigFrom: when a page's signal starts travelling.
const PLD_T = Object.freeze({ out: 3.6, back: 1.8, fade: 0.3, glide: 0.9, leave: 0.75, enter: 1.05, enterDelay: 0.12, lineA: 0.75, lineB: 1.2, sigFrom: 0.6, reduced: 0.2, whatIf: 1.6, whatIfReduced: 0.4 });
const PLD_NARROW = 760;
const PLD_CAPTION = {
  piece: 'Simplified model: only the part this step is about. Shapes are not to scale; the real brain involves many more areas.',
  piecePhone: 'Only the part this step is about. Real brains use many more areas.',
  whole: 'The whole story. This step’s links are the bright ones. The real brain uses many more areas.',
  end: 'The whole story, start to end. The real brain uses many more areas.',
};

const pld = {
  ctx: null,
  svg: null, gLinks: null, gNodes: null, gWords: null, gDots: null, meter: null,
  legend: null, cap: null, wasKey: null, wasLabel: null, band: null, map: null, mapSvg: null, mapLabel: null, mapKey: '',
  shown: false,       // on screen (also while lifting out or dropping back)
  film: null,         // {kind:'film'|'fade', p (0 brain .. 1 stage), dir (+1 out, -1 back), done, doneBack}
  clock: 0, t0: -99,  // retarget time (the diagram's own glide only; page timing comes from plas.pt)
  nodes: new Map(), links: new Map(),
  lay: null, layKey: '', layBand: '', layScen: null, layView: '',
  reserve: { key: '', h: 0 },
  widths: new Map(),
  listeners: [],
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
function pldRgb(c, a) { return a == null ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`; }
function pldMixC(a, b, t) { return [0, 1, 2].map((i) => Math.round(plgMix(a[i], b[i], t))); }
function pldRect(el) { return el && el.getBoundingClientRect ? el.getBoundingClientRect() : null; }
function pldF(v) { return Math.round(v * 100) / 100; }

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
  pld.gDots = pldMk('g', {}, svg);
  pld.meter = pldMk('text', { class: 'pld-meter', x: -999, y: -999 }, svg);

  const lg = document.createElement('div');
  lg.className = 'pld-legend';
  lg.setAttribute('aria-hidden', 'true');
  lg.innerHTML = `<div class="pld-legend-keys">
      <span class="pld-key"><svg width="16" height="14" viewBox="0 0 16 14"><path d="M3 8.5C2 5 5 1.8 8.6 2.2 12.6 2.6 14.6 6 13.4 9.2 12.2 12.4 7.6 12.8 5 11.6 3.9 11.1 3.3 10 3 8.5Z" fill="rgba(214,204,222,.35)" stroke="#d9cfe0" stroke-width="1"/></svg>one shape = one whole brain area</span>
      <span class="pld-key"><svg width="24" height="12" viewBox="0 0 24 12"><path d="M1 6C8 3.2 16 3.2 23 6M1 6C8 8.8 16 8.8 23 6M1 6H23" stroke="#ec8fd0" stroke-width="1.1" fill="none"/></svg>more strands = stronger link</span>
      <span class="pld-key pld-key-was"><svg width="22" height="12" viewBox="0 0 22 12"><path d="M1 2.5H21M1 9.5H21" stroke="${PLD_WAS}" stroke-width="1" stroke-dasharray="3 2.5" fill="none"/></svg><span class="pld-was-l">dashed = before this step</span></span>
    </div><div class="pld-cap"></div>`;
  host.appendChild(lg);
  pld.legend = lg;
  pld.cap = lg.querySelector('.pld-cap');

  const map = document.createElement('button');
  map.type = 'button';
  map.className = 'pld-map';
  map.setAttribute('aria-pressed', 'false');
  map.setAttribute('aria-label', 'Show the whole story');
  map.innerHTML = '<svg class="pld-map-svg" width="120" height="28" viewBox="0 0 120 28" aria-hidden="true"></svg><span class="pld-map-l">Whole story</span>';
  // in the tab order right after the Brain | Diagram row it sits beside, before the card
  const row = document.getElementById('plas-row');
  if (row && row.parentNode === host) host.insertBefore(map, row.nextSibling); else host.appendChild(map);
  pld.map = map;
  pld.wasKey = lg.querySelector('.pld-key-was');
  pld.wasLabel = lg.querySelector('.pld-was-l');
  pld.mapSvg = map.querySelector('svg');
  pld.mapLabel = map.querySelector('.pld-map-l');
  pldOn(map, 'click', () => { if (pld.ctx && pld.ctx.toggleWhole) pld.ctx.toggleWhole(); });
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
  else if (fm.dir < 0 && fm.p <= 0) { pldClose(); if (fm.doneBack) fm.doneBack(); }
}

/** Remove everything the diagram made and give the brain back (mode exit, "← Stories", or the end of the drop). */
export function pldClose() {
  pld.film = null;
  pld.shown = false;
  for (const l of pld.listeners) l.el.removeEventListener(l.type, l.fn);
  pld.listeners.length = 0;
  for (const el of [pld.svg, pld.legend, pld.map]) if (el && el.parentNode) el.parentNode.removeChild(el);
  pld.svg = pld.gLinks = pld.gNodes = pld.gWords = pld.gDots = pld.meter = null;
  pld.legend = pld.cap = pld.map = pld.mapSvg = pld.mapLabel = pld.wasKey = pld.wasLabel = pld.band = null;
  pld.mapKey = '';
  pld.nodes.clear(); pld.links.clear();
  plsClose();
  pld.lay = null; pld.layKey = ''; pld.layBand = ''; pld.layScen = null; pld.layView = '';
  pld.reserve = { key: '', h: 0 };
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
  const lgH = pld.legend ? (pld.legend.offsetHeight || 36) : 36;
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

// off: an end region is switched off in Atlas (the line looks switched off). gated: the page's change
// was held back (no good surprise, no sleep): the link keeps its strength, so the word is the card
// row's own "no change".
function pldWordFor(dir, off, gated, end, whatIf) {
  if (off) return { text: 'switched off', cls: 'off' };
  if (gated) return { text: 'no change', cls: 'off' };
  if (end && whatIf) return { text: dir === 'up' ? '▲ stronger' : (dir === 'down' ? '▼ weaker' : 'same'), cls: dir };
  if (end) return { text: dir === 'up' ? '▲ stronger overall' : (dir === 'down' ? '▼ weaker overall' : 'no change'), cls: dir };
  return { text: dir === 'up' ? '▲ stronger' : (dir === 'down' ? '▼ weaker' : 'no change'), cls: dir };
}

function pldLinkOff(l) { const les = pld.ctx.lesioned; return les(l.from) || les(l.to); }

function pldBuild(band) {
  const ctx = pld.ctx, plas = ctx.plas, scen = plas.scen;
  const end = plas.view === 'end';
  const pg = end ? null : plas.pages[plas.page];
  const whole = end || !!plas.dwhole;
  const all = plgStoryIds(scen);
  const pc = pg ? plgPiece(scen, pg) : { nodes: all.slice(), links: scen.links.map((_, k) => k) };
  const ids = whole ? all : pc.nodes;
  const ks = whole ? scen.links.map((_, k) => k) : pc.links;
  const linkObjs = ks.map((k) => scen.links[k]);
  const g = plgLayers(scen);
  const rank = (id) => (g.layer[id] || 0) * 100 + g.ids.indexOf(id);
  const narrow = band.narrow;
  const box = { x: band.left, y: band.top, w: Math.max(80, band.right - band.left), h: Math.max(80, band.bottom - band.top) };
  // the specimens are bigger than the old circles: they are the picture
  // the specimens are the picture: on a desktop they and their spacing take about a quarter more room
  // than the old circles did (colMax / rowMax), so the stage uses the free band instead of a strip of it
  const r0 = narrow ? Math.round(plgClamp(0.12 * box.h, 28, 50)) : Math.round(plgClamp(0.235 * box.h, 48, 112));
  const fs = narrow ? 13 : 14, lineH = fs + 4, nameW = narrow ? 110 : 150;
  const anyOff = ids.some((id) => ctx.lesioned(id));
  const labelRoom = 8 + 2 * lineH + (anyOff ? 16 : 0);
  const lay = plgLayout(ids, linkObjs, box, { r: r0, pad: narrow ? Math.max(r0, nameW / 2) + 8 : r0 + 90, labelRoom, labelW: nameW, narrow, rank, arcRoom: 12, colMax: narrow ? undefined : 440, rowMax: narrow ? undefined : 215 });
  const r = lay.r;
  const names = {}, wraps = {};
  for (const id of ids) {
    const wr = plgWrap(ctx.plain(id), nameW, (t) => pldMeasure(t, fs));
    wraps[id] = wr.lines;
    const w = Math.max(...wr.lines.map((t) => pldMeasure(t, fs))) + 4;
    const off = ctx.lesioned(id);
    const h = wr.lines.length * lineH + (off ? 16 : 0);
    const p = lay.pos[id];
    names[id] = lay.orient !== 'v' ? { x: p.x - w / 2, y: p.y + r + 6, w, h } : { x: p.x + r + 8, y: p.y - h / 2, w, h };
  }
  const bends = plgBends(lay.pos, linkObjs, { r, orient: lay.orient, layer: lay.layer, names, bounds: box });
  const bendOf = {};
  ks.forEach((k, i) => { bendOf[k] = bends[i]; });
  // words beside the lines that change on this page (every line on the end card)
  const wordKs = end ? ks : pc.links;
  const circles = ids.map((id) => ({ x: lay.pos[id].x, y: lay.pos[id].y, r }));
  const edges = {};
  for (const k of ks) {
    const l = scen.links[k];
    edges[k] = plgEdge({ ...lay.pos[l.from], r }, { ...lay.pos[l.to], r }, bendOf[k]);
  }
  // the widest each line gets on this screen (before or after), plus its outline
  const widest = (k) => {
    if (end) return Math.max(plas.sim.final[k], plas.whatIf && plas.ghost ? plas.ghost.final[k] : scen.links[k].w0);
    return Math.max(pg.before[k] || 0, pg.after[k] || 0);
  };
  const lines = ks.map((k) => ({ s: edges[k].s, c: edges[k].c, e: edges[k].e, hw: plgWidth(widest(k)) / 2 + 1 }));
  const boxes = ids.map((id) => names[id]);
  const words = {};
  const bounds = { x: box.x - 8, y: box.y - 12, w: box.w + 16, h: box.h + 12 };
  let cx = 0, cy = 0;
  for (const c of circles) { cx += c.x; cy += c.y; }
  if (circles.length) { cx /= circles.length; cy /= circles.length; }
  for (const k of wordKs) {
    if (!edges[k]) continue;
    const l = scen.links[k];
    let wd;
    if (end) {
      const base = plas.whatIf && plas.ghost ? plas.ghost.final[k] : l.w0;
      const off = plas.sim.blocked.indexOf(k) >= 0 || pldLinkOff(l);
      wd = pldWordFor(plpDir(plas.sim.final[k] - base), off, false, true, !!(plas.whatIf && plas.ghost));
    } else {
      const c = pg.changes.find((x) => x.k === k);
      wd = pldWordFor(c ? c.dir : 'none', pldLinkOff(l), !!(c && c.blocked), false, false);
    }
    const size = { w: pldMeasure(wd.text, 13) + 2, h: 16 };
    const spot = plgLabelSpot(edges[k], size, { circles, boxes, lines, bounds, centre: { x: cx, y: cy } });
    if (spot) { boxes.push(spot); words[k] = { box: spot, text: wd.text, cls: wd.cls }; }
  }
  return {
    ids, ks, pos: lay.pos, r, fs, lineH, orient: lay.orient, wraps, names, bendOf, words,
    pieceLinks: new Set(pc.links), pieceNodes: new Set(pc.nodes), whole, end,
  };
}

/** Rebuild the target when the page, the toggle, the band or the story changed. */
function pldSync(force) {
  const ctx = pld.ctx, plas = ctx.plas;
  if (!plas.scen || !plas.sim) return;
  // while the film runs back into the brain the picture stays as it is (the card behind it is already
  // the Brain view's, a different height: re-fitting now would nudge the picture mid-flight)
  if (!force && pld.film && pld.film.dir < 0) return;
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
}

function pldNewNode(id) {
  const g = pldMk('g', { class: 'pld-node' }, pld.gNodes);
  const circle = null;   // the area itself is a 3D specimen now (plasticity-stage.js)
  const name = pldMk('text', { class: 'pld-name' }, g);
  const off = pldMk('text', { class: 'pld-offword' }, g);
  off.textContent = 'switched off';
  return { id, g, circle, name, off, x: 0, y: 0, fx: 0, fy: 0, tx: 0, ty: 0, op: 0, fop: 0, top: 1, entering: true, leaving: false, nameKey: '', away: 1, fAway: 1, nameIn: 0 };
}

function pldNewLink(k) {
  const g = pldMk('g', { class: 'pld-link' }, pld.gLinks);
  const line = pldMk('path', { fill: 'none', 'stroke-linecap': 'butt' }, g);
  const head = pldMk('path', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-width': 1.5 }, g);
  // the earlier strength: a thin dashed outline at the old width, ON TOP of the line, so it shows
  // whichever way the line changed (inside a line that grew, outside one that shrank)
  const band = pldMk('path', { fill: 'none', stroke: PLD_WAS, 'stroke-width': 1, 'stroke-dasharray': '4 3' }, g);
  const word = pldMk('text', { class: 'pld-word' }, pld.gWords);
  const dot = pldMk('circle', { r: 2, class: 'pld-dot' }, pld.gDots);
  return { k, g, band, line, head, word, dot, op: 0, fop: 0, top: 1, entering: true, leaving: false, bend: 0, ew: null, from: '', to: '' };
}

function pldRetarget(snap, resetWidths) {
  const lay = pld.lay, plas = pld.ctx.plas;
  pld.t0 = snap ? pld.clock - 10 : pld.clock;
  const want = new Set(lay.ids);
  for (const [id, n] of pld.nodes) if (!want.has(id)) { n.leaving = true; n.entering = false; n.fop = n.op; n.fAway = n.away || 0; if (snap) { n.g.remove(); pld.nodes.delete(id); } }
  for (const id of lay.ids) {
    let n = pld.nodes.get(id);
    const p = lay.pos[id];
    const top = lay.pieceNodes.has(id) || lay.end ? 1 : 0.4;
    if (!n) { n = pldNewNode(id); pld.nodes.set(id, n); n.x = p.x; n.y = p.y; n.fx = p.x; n.fy = p.y; n.op = 0; n.entering = true; n.fAway = 1; }
    else {
      // one that was still on its way in or out comes (back) from wherever it is now
      n.fx = n.x; n.fy = n.y; n.fAway = n.away || 0;
      n.entering = plas.reduced ? (n.entering && n.op < 0.5) : n.fAway > 0.001;
      n.leaving = false;
    }
    n.fop = n.op; n.tx = p.x; n.ty = p.y; n.top = top;
    if (snap) { n.x = n.tx; n.y = n.ty; n.op = top; n.entering = false; n.away = n.fAway = 0; n.nameIn = 1; }
    pldNodeText(n);
  }
  const wantL = new Set(lay.ks);
  for (const [k, L] of pld.links) if (!wantL.has(k)) { L.leaving = true; L.fop = L.op; if (snap) { pldDropLink(k); } }
  for (const k of lay.ks) {
    let L = pld.links.get(k);
    const l = plas.scen.links[k];
    const top = lay.pieceLinks.has(k) || lay.end ? 1 : 0.28;
    if (!L) { L = pldNewLink(k); pld.links.set(k, L); L.op = 0; L.entering = true; }
    else { L.leaving = false; }
    L.fop = L.op; L.top = top; L.bend = lay.bendOf[k] || 0; L.from = l.from; L.to = l.to;
    if (resetWidths) L.ew = null;
    if (snap) { L.op = top; L.entering = false; }
  }
}

function pldDropLink(k) {
  const L = pld.links.get(k);
  if (!L) return;
  L.g.remove(); L.word.remove(); L.dot.remove();
  pld.links.delete(k);
}

/** Put every element at its target (the lift starts from a settled picture). */
function pldSettle() {
  for (const [id, n] of pld.nodes) {
    if (n.leaving) { n.g.remove(); pld.nodes.delete(id); continue; }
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
  const off = pld.ctx.lesioned(n.id);
  const key = lines.join('\n') + '|' + lay.orient + '|' + lay.r + '|' + lay.fs + '|' + (off ? 1 : 0);
  if (key === n.nameKey) return;
  n.nameKey = key;
  while (n.name.firstChild) n.name.removeChild(n.name.firstChild);
  const r = lay.r, fs = lay.fs, lh = lay.lineH;
  const h = lines.length * lh + (off ? 16 : 0);
  // the group sits at the specimen's projected foot (plsAnchor), so the name starts just below it
  const x = lay.orient !== 'v' ? 0 : r + 8;
  const y0 = lay.orient !== 'v' ? 8 + fs * 0.92 : -h / 2 + fs * 0.92;
  pldSet(n.name, 'text-anchor', lay.orient !== 'v' ? 'middle' : 'start');
  pldSet(n.name, 'font-size', fs);
  lines.forEach((t, i) => { const ts = pldMk('tspan', { x, y: pldF(y0 + i * lh) }, n.name); ts.textContent = t; });
  pldSet(n.off, 'text-anchor', lay.orient !== 'v' ? 'middle' : 'start');
  pldSet(n.off, 'x', x);
  pldSet(n.off, 'y', pldF(y0 + lines.length * lh - 2));
  n.off.style.display = off ? '' : 'none';
}

/* ---------- per frame ---------- */

/** Advance the transition, follow the mode's state, and draw. Called every frame while on. */
export function pldFrame(dt) {
  if (!pld.shown || !pld.ctx) return;
  const plas = pld.ctx.plas;
  if (!plas.scen || !plas.sim) return;
  pld.clock += dt;
  if (pld.film) { pldFilmStep(dt); if (!pld.shown) return; }
  pldSync(false);
  pldDraw();
}


function pldDraw() {
  const ctx = pld.ctx, plas = ctx.plas, lay = pld.lay;
  if (!lay || !pld.svg) return;
  const W = window.innerWidth, H = window.innerHeight;
  pldSet(pld.svg, 'viewBox', `0 0 ${W} ${H}`);
  pldSet(pld.svg, 'width', W); pldSet(pld.svg, 'height', H);
  if (pld.band) plsFrameBand(pld.band, W, H);
  const R = !!plas.reduced;
  const fm = pld.film, P = fm ? fm.p : 1;
  const el = pld.clock - pld.t0;
  // the film's last beat: the words come once the bundles have drawn (the stage moves the 3D itself
  // from the same P, so the two cannot drift apart). Backwards, they are the first thing to go.
  let mName = 1, mWord = 1, mChrome = 1, svgOp = 1;
  if (fm && fm.kind === 'film') { mName = plgWin(P, 0.86, 1); mWord = plgWin(P, 0.9, 1); mChrome = plgWin(P, 0.84, 1); }
  else if (fm) svgOp = P;
  plsTransition(fm ? fm.kind : null, P);
  pld.svg.style.opacity = svgOp >= 0.999 ? '' : String(pldF(svgOp));
  pld.mName = mName; pld.mWord = mWord;

  // ---- nodes: where each specimen floats (the layout's px), how present it is
  const bw = pld.band ? Math.max(1, (pld.band.right - pld.band.left) / 2) : 1;
  const bcx = pld.band ? (pld.band.left + pld.band.right) / 2 : 0;
  for (const [id, n] of pld.nodes) {
    let op, x, y, away = 0, nameIn = 1;
    if (n.leaving) {
      if (R) {
        op = n.fop * (1 - plgLin(el, 0, PLD_T.reduced));
        if (op <= 0.001) { n.g.remove(); pld.nodes.delete(id); continue; }
      } else {
        // it sinks back toward its place in the brain, gathering speed, and goes out there
        const x0 = plgLin(el, 0, PLD_T.leave);
        away = plgMix(n.fAway, 1, x0 * x0 * (3 - 2 * x0) * (0.4 + 0.6 * x0));
        if (x0 >= 1) { n.g.remove(); pld.nodes.delete(id); continue; }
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
        nameIn = plgWin(x0, 0.7, 1);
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
      // a name rides along only on a short glide; on a long one it steps aside and comes back on arrival
      if (Math.hypot(n.tx - n.fx, n.ty - n.fy) > 40) { const q = plgLin(el, 0, PLD_T.glide); nameIn = q < 0.5 ? 1 - plgLin(q, 0, 0.15) : plgLin(q, 0.8, 1); }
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
  const wordAt = R ? sig + grow : sig + 0.7 * grow;
  pld.wordP = pg ? (plas.learned ? plgLin(plas.pt, wordAt, wordAt + (R ? 0.15 : 0.3)) : 0) : plgLin(el, 0.6, 0.9);
  pld.settle = R ? plgLin(el, 0, PLD_T.reduced) : plgLin(el, 0.5, 0.8);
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
      L.rev = R ? 1 : plgWin(el, PLD_T.lineA, PLD_T.lineB);
      if (op >= L.top - 0.001 && L.rev >= 1) L.entering = false;
    } else op = plgMix(L.fop, L.top, R ? plgLin(el, 0, PLD_T.reduced) : plgWin(el, 0, PLD_T.glide));
    L.op = op;
    const piece = lay.pieceLinks.has(k) || end;
    let off = pldLinkOff(l);
    let w, wb = null, sleeve = 0, col = PLD_HEX.acc, tint = 0, tintCol = PLD_HEX.warm, gated = false, dir = 'none';
    if (end) {
      const base = plas.whatIf && plas.ghost ? plas.ghost.final[k] : l.w0;
      if (plas.sim.blocked.indexOf(k) >= 0) off = true;
      const target = plas.sim.final[k];
      if (!L.ew) L.ew = { from: target, to: target, t0: pld.clock };
      if (Math.abs(target - L.ew.to) > 0.0005) { const cur = pldEndW(L); L.ew = { from: cur, to: target, t0: pld.clock }; }
      w = pldEndW(L);
      dir = plpDir(plas.sim.final[k] - base);
      if (dir === 'down') col = PLD_HEX.slate;
      if (dir !== 'none') { wb = base; sleeve = 1; }
      L.nums = [base, plas.sim.final[k]];
    } else {
      const c = pg.changes.find((x) => x.k === k);
      const b0 = pg.before[k];
      gated = !!(c && c.blocked);
      dir = c ? c.dir : 'none';
      if (piece && c && !gated) {
        w = plgMix(b0, pg.after[k], g);
        if (dir === 'down') { col = pldMixHex(PLD_HEX.acc, PLD_HEX.slate, g); tintCol = PLD_HEX.cool; }
        // a short warm (stronger) or cool (weaker) flush while the bundle changes: equal weight both ways
        if (dir !== 'none') tint = Math.sin(Math.PI * plgClamp(g, 0, 1)) * 0.9;
        if (plas.learned && dir !== 'none') { wb = b0; sleeve = plgClamp(g * 4, 0, 1); }
      } else w = b0;
      if (piece && gated) col = PLD_HEX.muted;
      L.nums = plas.learned && c && !gated && !off ? [b0, pg.after[k]] : [b0];
    }
    if (off) { col = PLD_HEX.off; sleeve = 0; tint = 0; w = Math.min(w, 0.25); }
    // one signal per link, once, while the page's signals run (none with reduced motion)
    let head = -1;
    const blocked = off || gated;
    if (pg && piece && !blocked && !R && !pld.film && el >= PLD_T.sigFrom && plas.begun && plas.pt >= PLD_T.sigFrom && plas.pt < sig + 0.25) {
      head = plgEase((plas.pt - PLD_T.sigFrom) / (sig - PLD_T.sigFrom)) * 1.12;
    }
    // a link that just joined the step draws itself from source to target; the others stay drawn
    const reveal = L.entering ? (L.rev == null ? 0 : L.rev) : 1;
    plsLink(k, { from: L.from, to: L.to, bend: L.bend, w, wb, sleeve, col, tint, tintCol, off, op: op * (piece ? 1 : 0.6), head, reveal });
    L.off = off; L.gated = gated; L.piece = piece;
  }
  plsSweep();

  // ---- legend, caption and the whole-story map
  pldDrawChrome(mChrome);
}

/**
 * After the camera has moved (lateUpdate): pose and render the stage, then pin the words to it.
 * Names sit under each specimen; a link's word and numbers sit over the crest of its bundle.
 */
export function pldLate(dt) {
  if (!pld.shown || !pld.lay || !pld.svg) return;
  plsRender(dt);
  const plas = pld.ctx.plas, lay = pld.lay;
  const P = pld.pt || (pld.pt = { x: 0, y: 0, z: 0 });
  for (const [id, n] of pld.nodes) {
    const a = plsAnchor(id, P);
    if (!a) continue;
    // never into the legend or the card, whichever way the reader turned the stage
    const nh = (lay.wraps[id] || ['']).length * lay.lineH + 12;
    const yMax = pld.band ? Math.round(pld.band.bottom + 14 - nh) : a.y;
    pldSet(n.g, 'transform', `translate(${a.x} ${Math.min(a.y, yMax)})`);
    const no = pldF(plgClamp(n.op / Math.max(n.top, 0.01), 0, 1) * (n.top >= 1 ? 1 : 0.55) * (pld.mName == null ? 1 : pld.mName) * (n.nameIn == null ? 1 : n.nameIn));
    pldSet(n.name, 'opacity', no);
    pldSet(n.off, 'opacity', no);
  }
  for (const [k, L] of pld.links) {
    pldSet(L.dot, 'opacity', 0);
    const wd = lay.words[k];
    const a = wd && L.piece ? plsLinkLabel(k, P) : null;
    if (!a) { pldSet(L.word, 'opacity', 0); continue; }
    const nums = L.nums || [];
    const numTxt = nums.length > 1 ? pldNum(nums[0]) + ' → ' + pldNum(nums[1]) : '';
    const key = wd.text + '|' + numTxt;
    if (L.wordKey !== key) {
      L.wordKey = key;
      while (L.word.firstChild) L.word.removeChild(L.word.firstChild);
      const t1 = pldMk('tspan', { x: 0, dy: 0, class: 'pld-word-main' }, L.word); t1.textContent = wd.text;
      if (numTxt) { const t2 = pldMk('tspan', { x: 0, dy: 16, class: 'pld-word-num' }, L.word); t2.textContent = numTxt; }
    }
    // the words sit just above the bundle's crest, in whole pixels
    pldSet(L.word, 'transform', `translate(${a.x} ${a.below ? a.y + 16 : a.y - (numTxt ? 24 : 8)})`);
    pldSet(L.word, 'fill', PLD_WORD_COL[wd.cls] || PLD_WORD_COL.none);
    pldSet(L.word, 'opacity', pldF((pld.wordP || 0) * (pld.settle == null ? 1 : pld.settle) * (pld.mWord == null ? 1 : pld.mWord) * (L.leaving ? 0 : 1)));
  }
}

function pldNum(w) { return (Math.round(w * 100) / 100).toFixed(2); }
function pldMixHex(a, b, t) {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255, br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
}

function pldEndW(L) {
  const R = !!pld.ctx.plas.reduced;
  const p = plgEase(plgLin(pld.clock - L.ew.t0, 0, R ? PLD_T.whatIfReduced : PLD_T.whatIf));
  return plgMix(L.ew.from, L.ew.to, p);
}

function pldDrawChrome(m) {
  const ctx = pld.ctx, plas = ctx.plas;
  const W = window.innerWidth, H = window.innerHeight;
  const narrow = W < PLD_NARROW;
  const end = plas.view === 'end';
  // caption
  const cap = end ? PLD_CAPTION.end : (plas.dwhole ? PLD_CAPTION.whole : (narrow ? PLD_CAPTION.piecePhone : PLD_CAPTION.piece));
  if (pld.cap.textContent !== cap) pld.cap.textContent = cap;
  // the dashed "before" key: its words follow the screen; it shows once a change has happened
  const was = end ? (plas.whatIf && plas.ghost ? 'dashed = with the signal' : 'dashed = at the start') : 'dashed = before this step';
  if (pld.wasLabel.textContent !== was) pld.wasLabel.textContent = was;
  const wasOn = end || !!plas.learned;
  pld.wasKey.style.visibility = wasOn ? '' : 'hidden';
  const cr = pldRect(plas.card);
  // (held still while the film runs back: the card behind it is already the Brain view's)
  if (cr && cr.height > 0 && !(pld.film && pld.film.dir < 0)) {
    // anchored to the TALLEST card of the story (pldBand), so it stays put from page to page
    const top = pld.band && Number.isFinite(pld.band.cardTop) ? Math.min(pld.band.cardTop, cr.top) : cr.top;
    pld.legend.style.bottom = Math.round(H - top + 8) + 'px';
    if (narrow) { pld.legend.style.left = '12px'; pld.legend.style.right = '12px'; pld.legend.style.transform = 'none'; }
    else {
      pld.legend.style.left = Math.round(cr.left + cr.width / 2) + 'px'; pld.legend.style.right = '';
      pld.legend.style.transform = 'translateX(-50%)';
      pld.legend.style.maxWidth = Math.round(Math.min(W - 32, cr.width + 200)) + 'px';
    }
  }
  pld.legend.style.opacity = m >= 0.999 ? '' : String(pldF(m));
  // the map: pages only
  const showMap = plas.view === 'page';
  pld.map.style.display = showMap ? '' : 'none';
  if (!showMap) return;
  pld.map.style.opacity = m >= 0.999 ? '' : String(pldF(m));
  pld.map.style.pointerEvents = m > 0.5 ? '' : 'none';
  if (narrow) {
    const row = pldRect(document.getElementById('plas-row'));
    pld.map.style.top = Math.round(row && row.height > 0 ? row.top : 80) + 'px';
  } else {
    const sc = ctx.app && ctx.app.scene;
    const cred = pldRect(sc && sc.creditElement);
    const cb = cred && cred.height > 0 ? Math.min(cred.bottom, cred.top + 22) : 80;
    pld.map.style.top = Math.round(cb + 12) + 'px';
  }
  const whole = !!plas.dwhole;
  pldSet(pld.map, 'aria-pressed', whole ? 'true' : 'false');
  pldSet(pld.map, 'aria-label', whole ? 'Show just this step' : 'Show the whole story');
  const lab = whole ? 'Just this step' : 'Whole story';
  if (pld.mapLabel.textContent !== lab) pld.mapLabel.textContent = lab;
  pldDrawThumb();
}

/** The whole story in 120×28: every link 1 px muted, this page's links 2 px accent, dots, no names. */
function pldDrawThumb() {
  const plas = pld.ctx.plas, scen = plas.scen;
  const pg = plas.pages[plas.page];
  const key = [scen.links.length, plas.page, plas.pages.length, plgStoryIds(scen).join(',')].join('|');
  if (key === pld.mapKey && pld.mapSvg.firstChild) return;
  pld.mapKey = key;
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
    pldMk('path', { d: E.d, fill: 'none', stroke: on ? '#ec8fd0' : '#9ba3b8', 'stroke-width': on ? 2 : 1, 'stroke-linecap': 'round', opacity: on ? 1 : 0.55 }, pld.mapSvg);
  }
  for (const id of ids) {
    const p = lay.pos[id];
    pldMk('circle', { cx: pldF(p.x), cy: pldF(p.y), r: 1.5, fill: pnodes.has(id) ? '#ec8fd0' : '#9ba3b8' }, pld.mapSvg);
  }
}
