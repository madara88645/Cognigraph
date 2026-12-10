// Plasticity diagram geometry: pure, DOM-free, deterministic. It turns a story's links (region → region)
// into a plain node-and-line picture: one circle per brain AREA (the model knows nothing finer), a line
// per link, thicker = stronger. The renderer (src/modes/plasticity-diagram.js) draws what this returns;
// small labs can reuse it later (nodes and links in, positions out).
//
// Everything here returns plain numbers. Text widths come in as a function, so node tests can pass a
// fake one (no DOM, no canvas).

export const PLG_COL_MAX = 340;   // px between columns, at most
export const PLG_ROW_MAX = 170;   // px between rows, at most
export const PLG_PAIR_BEND = 26;  // two links between the same pair: this far each side of the centre line (thick lines need the room)
export const PLG_DODGE = 30;      // a straight line that would cross a circle or a name bows this far
export const PLG_WORD_GAP = 14;   // a change word sits this far beside its line

export function plgClamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
function plgNum(v, d) { return typeof v === 'number' && Number.isFinite(v) ? v : d; }

/**
 * Line width in px for a model weight (0..1). The ONE width rule of the diagram. 18 px per unit of
 * weight, so that a step's change (often 0.05 to 0.3) is a visible difference, not a fraction of a pixel.
 */
export const PLG_WIDTH_PER_W = 18;
export function plgWidth(w) { return 1.5 + PLG_WIDTH_PER_W * plgClamp(plgNum(w, 0), 0, 1); }

/** Circle radius for a free band of height h: clamp(22, 0.06·h, 32). */
export function plgRadius(h) { return plgClamp(Math.round(0.06 * plgNum(h, 0)), 22, 32); }

/** inOutCubic on 0..1. */
export function plgEase(t) {
  const x = plgClamp(plgNum(t, 0), 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** Eased progress of t through the window [a, b] (0 before, 1 after). */
export function plgWin(t, a, b) {
  if (!(b > a)) return t >= b ? 1 : 0;
  return plgEase((t - a) / (b - a));
}

/** Linear progress of t through [a, b]. */
export function plgLin(t, a, b) {
  if (!(b > a)) return t >= b ? 1 : 0;
  return plgClamp((t - a) / (b - a), 0, 1);
}

export function plgMix(a, b, t) { return a + (b - a) * t; }

/** Region ids of a story in first-appearance order over its links. */
export function plgStoryIds(scen) {
  const ids = [];
  for (const l of (scen && Array.isArray(scen.links) ? scen.links : [])) {
    if (!l) continue;
    for (const id of [l.from, l.to]) if (typeof id === 'string' && ids.indexOf(id) < 0) ids.push(id);
  }
  return ids;
}

/**
 * The piece of one page: the links its changes touch (card order, at most 3) and their end regions.
 * @returns {{nodes: string[], links: number[]}}
 */
export function plgPiece(scen, pg) {
  const out = { nodes: [], links: [] };
  if (!scen || !Array.isArray(scen.links) || !pg || !Array.isArray(pg.changes)) return out;
  for (const c of pg.changes) {
    const k = c && c.k;
    const l = typeof k === 'number' ? scen.links[k] : null;
    if (!l || out.links.indexOf(k) >= 0) continue;
    out.links.push(k);
    for (const id of [l.from, l.to]) if (out.nodes.indexOf(id) < 0) out.nodes.push(id);
    if (out.links.length >= 3) break;
  }
  return out;
}

/**
 * Longest-path layers over links, with edges that close a loop set aside as back edges.
 * DFS starts from the ids in the given order and follows links in their order, so the result is
 * deterministic. Self-links are ignored.
 * @param {string[]} ids
 * @param {Array<{from:string,to:string}>} links
 * @returns {{layer: Object<string,number>, back: number[]}} back = indices into links
 */
export function plgRank(ids, links) {
  const layer = {}, out = {}, state = {};
  const back = [];
  for (const id of ids) { layer[id] = 0; out[id] = []; }
  links.forEach((l, i) => { if (l && l.from !== l.to && out[l.from] && out[l.to]) out[l.from].push(i); });
  const isBack = new Set();
  const dfs = (n) => {
    state[n] = 1;
    for (const i of out[n]) {
      const to = links[i].to;
      if (state[to] === 1) isBack.add(i);
      else if (!state[to]) dfs(to);
    }
    state[n] = 2;
  };
  for (const id of ids) if (!state[id]) dfs(id);
  for (let it = 0; it < ids.length; it++) {
    let moved = false;
    links.forEach((l, i) => {
      if (!l || isBack.has(i) || l.from === l.to || !(l.from in layer) || !(l.to in layer)) return;
      if (layer[l.to] < layer[l.from] + 1) { layer[l.to] = layer[l.from] + 1; moved = true; }
    });
    if (!moved) break;
  }
  isBack.forEach((i) => back.push(i));
  back.sort((a, b) => a - b);
  return { layer, back };
}

/** Layers of the WHOLE story, computed once, so the left-to-right order is the same on every page. */
export function plgLayers(scen) {
  const ids = plgStoryIds(scen);
  const links = scen && Array.isArray(scen.links) ? scen.links : [];
  const r = plgRank(ids, links);
  return { ids, layer: r.layer, back: r.back };
}

/**
 * Place ids in columns (left to right) or, on a narrow screen with more than 2 columns, in a zigzag
 * down the screen (one circle per row, alternating left and right), names under the circles, so that
 * links stay long enough to compare on a phone. opt.vertical keeps the older top-to-bottom column (names on the right).
 * @param {string[]} ids          regions to place
 * @param {Array<{from,to}>} links the links drawn between them
 * @param {{x,y,w,h}} box          where the circle CENTRES and their names must fit
 * @param {object} opt {r, pad, labelRoom, labelW, narrow, rank: id -> number (global order), arcRoom}
 * @returns {{pos: Object<string,{x,y}>, orient:'h'|'v'|'g', cols:number, rows:number, layer:Object, back:number[], r:number}}
 *   r: the circle radius used (smaller than opt.r, down to opt.rMin = 10, when the box is too short)
 */
export function plgLayout(ids, links, box, opt = {}) {
  let r = plgNum(opt.r, 22);
  const pad = plgNum(opt.pad, r + 70);
  const labelRoom = plgNum(opt.labelRoom, 0);
  const labelW = plgNum(opt.labelW, 110);
  const colMax = plgNum(opt.colMax, PLG_COL_MAX), rowMax = plgNum(opt.rowMax, PLG_ROW_MAX);
  const rank = typeof opt.rank === 'function' ? opt.rank : (id) => ids.indexOf(id);
  const order = ids.slice().sort((a, b) => rank(a) - rank(b) || ids.indexOf(a) - ids.indexOf(b));
  const use = links.filter((l) => l && order.indexOf(l.from) >= 0 && order.indexOf(l.to) >= 0);
  const rk = plgRank(order, use);
  // columns: the distinct layers, compressed to 0..n-1
  const distinct = Array.from(new Set(order.map((id) => rk.layer[id]))).sort((a, b) => a - b);
  const cols = distinct.map(() => []);
  for (const id of order) cols[distinct.indexOf(rk.layer[id])].push(id);
  // inside a column: the barycentre of neighbours in the previous column, then global order
  const slot = {};
  cols[0].forEach((id, i) => { slot[id] = i; });
  for (let c = 1; c < cols.length; c++) {
    const prev = new Set(cols[c - 1]);
    const bary = (id) => {
      const ns = [];
      for (const l of use) {
        if (l.to === id && prev.has(l.from)) ns.push(slot[l.from]);
        else if (l.from === id && prev.has(l.to)) ns.push(slot[l.to]);
      }
      return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length - (cols[c - 1].length - 1) / 2 : 0;
    };
    const b = {};
    for (const id of cols[c]) b[id] = bary(id);
    cols[c].sort((x, y) => b[x] - b[y] || order.indexOf(x) - order.indexOf(y));
    cols[c].forEach((id, i) => { slot[id] = i; });
  }
  const n = cols.length;
  const rows = Math.max(1, ...cols.map((c) => c.length));
  const orient = opt.narrow && n > (opt.vertical ? 3 : 2) ? (opt.vertical ? 'v' : 'g') : 'h';
  const pos = {};
  const bx = plgNum(box && box.x, 0), by = plgNum(box && box.y, 0);
  const bw = Math.max(0, plgNum(box && box.w, 0)), bh = Math.max(0, plgNum(box && box.h, 0));
  // loops and links that skip a column bow above the row: leave them room
  const skips = use.some((l) => Math.abs(rk.layer[l.from] - rk.layer[l.to]) > 1);
  const arcRoom = orient === 'h' && (rk.back.length || skips) ? plgNum(opt.arcRoom, 36) : 0;
  const seq = [];
  for (const col of cols) for (const id of col) seq.push(id);
  // a short box (a phone with a tall card) gets smaller circles rather than circles on top of each other
  let rFit = r;
  if (orient === 'h' && rows > 1) rFit = (bh - labelRoom - arcRoom - (rows - 1) * (labelRoom + 8)) / (2 * rows);
  if (orient === 'v' && n > 1) rFit = (bh - 24 * (n - 1)) / (2 * n);
  // zigzag: two rows down (the same lane) there must be room for a circle, its name and a gap
  if (orient === 'g' && seq.length > 2) rFit = (2 * bh - 2 * labelRoom - (seq.length - 1) * (labelRoom + 12)) / (4 + 2 * (seq.length - 1));
  r = Math.max(Math.min(r, plgNum(opt.rMin, 10)), Math.min(r, Math.floor(rFit)));
  if (orient === 'h') {
    const x0 = bx + pad, x1 = bx + bw - pad;
    const y0 = by + r + arcRoom, y1 = by + bh - r - labelRoom;
    const colStep = n > 1 ? Math.max(0, Math.min(colMax, (x1 - x0) / (n - 1))) : 0;
    const rowStep = rows > 1 ? Math.max(0, Math.min(rowMax, (y1 - y0) / (rows - 1))) : 0;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    cols.forEach((col, ci) => col.forEach((id, i) => {
      pos[id] = { x: cx + (ci - (n - 1) / 2) * colStep, y: cy + (i - (col.length - 1) / 2) * rowStep };
    }));
  } else if (orient === 'g') {
    // a zigzag down the screen: one circle per row, alternating between two lanes, so every link to the
    // next circle is a long diagonal and no line has to run through a name (names sit under circles)
    const inset = Math.max(Math.min(bw * 0.28, 150), labelW / 2 + 4, r + 4);
    const xl = bx + inset, xr = bx + bw - inset;
    const y0 = by + r, y1 = by + bh - r - labelRoom;
    const N = seq.length;
    const step = N > 1 ? Math.max(0, Math.min(PLG_ROW_MAX / 2, (y1 - y0) / (N - 1))) : 0;
    const cy = (y0 + y1) / 2;
    seq.forEach((id, i) => { pos[id] = { x: i % 2 ? xr : xl, y: cy + (i - (N - 1) / 2) * step }; });
  } else {
    // names sit to the right of the circles; loops bow to the left
    const x0 = bx + r + 40, x1 = bx + bw - r - 8 - labelW;
    const y0 = by + r, y1 = by + bh - r;
    const layStep = n > 1 ? Math.max(0, Math.min(PLG_ROW_MAX, (y1 - y0) / (n - 1))) : 0;
    const across = rows > 1 ? Math.max(0, Math.min(PLG_COL_MAX, (x1 - x0) / (rows - 1))) : 0;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    cols.forEach((col, ci) => col.forEach((id, i) => {
      pos[id] = { x: cx + (i - (col.length - 1) / 2) * across, y: cy + (ci - (n - 1) / 2) * layStep };
    }));
  }
  const layer = {};
  for (const id of order) layer[id] = distinct.indexOf(rk.layer[id]);
  return { pos, orient, cols: n, rows: orient === 'g' ? seq.length : rows, layer, back: rk.back, r };
}

/* ---------- curves ---------- */

/** Point on the quadratic curve s → (control c) → e at t. */
export function plgQuadAt(s, c, e, t) {
  const u = 1 - t;
  return { x: u * u * s.x + 2 * u * t * c.x + t * t * e.x, y: u * u * s.y + 2 * u * t * c.y + t * t * e.y };
}

/** Unit tangent of the quadratic curve at t. */
export function plgQuadTan(s, c, e, t) {
  const x = 2 * (1 - t) * (c.x - s.x) + 2 * t * (e.x - c.x);
  const y = 2 * (1 - t) * (c.y - s.y) + 2 * t * (e.y - c.y);
  const L = Math.hypot(x, y) || 1;
  return { x: x / L, y: y / L };
}

/** Control point at the middle of a→b, pushed `bend` px along the left normal (−dy, dx). */
export function plgControl(a, b, bend) {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
  return { x: (a.x + b.x) / 2 - (dy / L) * bend, y: (a.y + b.y) / 2 + (dx / L) * bend };
}

function plgUnit(x, y) { const L = Math.hypot(x, y) || 1; return { x: x / L, y: y / L }; }

/** Shortest distance from p to the curve (sampled). */
export function plgDistToQuad(p, s, c, e, steps = 24) {
  let d = Infinity;
  for (let i = 0; i <= steps; i++) {
    const q = plgQuadAt(s, c, e, i / steps);
    d = Math.min(d, Math.hypot(q.x - p.x, q.y - p.y));
  }
  return d;
}

function plgRectHitsQuad(b, s, c, e, grow = 0) {
  for (let i = 0; i <= 24; i++) {
    const q = plgQuadAt(s, c, e, i / 24);
    if (q.x > b.x - grow && q.x < b.x + b.w + grow && q.y > b.y - grow && q.y < b.y + b.h + grow) return true;
  }
  return false;
}

/**
 * Rim-to-rim geometry of one line, a {x, y, r} → b {x, y, r}. The line stops short of the receiving rim
 * so a small open chevron shows in the gap (7 px; opt.headW widens it just enough to clear a thick line).
 * @returns {{s,c,e,tip,arrow:string,d:string,mid,len:number}}
 */
export function plgEdge(a, b, bend = 0, opt = {}) {
  // the chevron is 7 px long and 9 px wide, a little wider for a thick line (opt.headW = half-width)
  const hw = Math.max(4.5, plgNum(opt.headW, 4.5));
  const gap = plgNum(opt.gap, 4), head = plgNum(opt.head, Math.max(7, hw * 1.3)), headGap = plgNum(opt.headGap, 3);
  const c0 = plgControl(a, b, bend);
  const u0 = plgUnit(c0.x - a.x, c0.y - a.y), u1 = plgUnit(b.x - c0.x, b.y - c0.y);
  const s = { x: a.x + u0.x * (a.r + gap), y: a.y + u0.y * (a.r + gap) };
  const tip = { x: b.x - u1.x * (b.r + headGap), y: b.y - u1.y * (b.r + headGap) };
  const e = { x: tip.x - u1.x * (head + 3), y: tip.y - u1.y * (head + 3) };
  const full = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const c = plgControl(s, e, bend * (Math.hypot(e.x - s.x, e.y - s.y) / full));
  const base = { x: tip.x - u1.x * head, y: tip.y - u1.y * head };
  const n1 = { x: -u1.y, y: u1.x };
  const f = (v) => (Math.round(v * 100) / 100).toString();
  const arrow = `M${f(base.x + n1.x * hw)} ${f(base.y + n1.y * hw)}L${f(tip.x)} ${f(tip.y)}L${f(base.x - n1.x * hw)} ${f(base.y - n1.y * hw)}`;
  const d = `M${f(s.x)} ${f(s.y)}Q${f(c.x)} ${f(c.y)} ${f(e.x)} ${f(e.y)}`;
  return { s, c, e, tip, arrow, d, mid: plgQuadAt(s, c, e, 0.5), len: Math.hypot(e.x - s.x, e.y - s.y) };
}

/**
 * The two edges of a stroke of width `width` along the curve s → c → e, as one SVG path (two
 * polylines). The diagram draws an earlier strength this way: a thin outline at the old width, on top
 * of the line, so a line that grew shows the old edges inside it and a line that shrank shows them
 * outside it.
 */
export function plgOutline(s, c, e, width, steps = 16) {
  const hw = Math.max(0, plgNum(width, 0)) / 2;
  const f = (v) => (Math.round(v * 100) / 100).toString();
  const side = (sg) => {
    let d = '';
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, p = plgQuadAt(s, c, e, t), tg = plgQuadTan(s, c, e, t);
      d += (i ? 'L' : 'M') + f(p.x - tg.y * hw * sg) + ' ' + f(p.y + tg.x * hw * sg);
    }
    return d;
  };
  return side(1) + side(-1);
}

/**
 * How far each link bows (signed px along its left normal; 0 = straight).
 *  - two links between the same pair in opposite directions: both +PLG_PAIR_BEND (opposite sides,
 *    because their normals point opposite ways)
 *  - a back edge (a loop): bows above the row (left of the column in the vertical layout), min(0.35·span, 90)
 *  - same column: bows away from the group's centre by 0.35·distance
 *  - a straight line that comes within r+6 of a third circle, or crosses a name box: bows PLG_DODGE to the clear side
 * @param {Object<string,{x,y}>} pos
 * @param {Array<{from,to}>} links
 * @param {object} opt {r, orient, layer: id -> column, names: Object<id,{x,y,w,h}>, bounds: {x,y,w,h} the curves
 *   should stay inside, dodge, pair, arcMax (px; for small thumbnails)}
 * @returns {number[]}
 */
export function plgBends(pos, links, opt = {}) {
  const r = plgNum(opt.r, 22);
  const dodge = plgNum(opt.dodge, PLG_DODGE), pair = plgNum(opt.pair, PLG_PAIR_BEND), arcMax = plgNum(opt.arcMax, 90);
  const orient = opt.orient === 'v' ? 'v' : (opt.orient === 'g' ? 'g' : 'h');
  const layer = opt.layer || {};
  const names = opt.names || {};
  const bounds = opt.bounds || null;
  const ids = Object.keys(pos);
  let cx = 0, cy = 0;
  for (const id of ids) { cx += pos[id].x; cy += pos[id].y; }
  if (ids.length) { cx /= ids.length; cy /= ids.length; }
  const nrm = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; return { x: -dy / L, y: dx / L }; };
  // how many circles and names the curve runs into (0 = clear)
  const hits = (l, a, b, bend) => {
    const c = plgControl(a, b, bend);
    let n = 0;
    for (const id of ids) {
      if (id === l.from || id === l.to) continue;
      if (plgDistToQuad(pos[id], a, c, b) < r + 6) n++;
    }
    // every name, the line's own ends' included: a name sits r+6 below (or beside) its circle, so the
    // part of the curve inside the circle never reaches it; a line that runs into its own name does
    for (const id of ids) {
      const nb = names[id];
      if (nb && plgRectHitsQuad(nb, a, c, b, 5)) n++;
    }
    // a curve that leaves the free area (off the screen edge, under the top bar)
    if (bounds) {
      for (let i = 0; i <= 24; i++) {
        const q = plgQuadAt(a, c, b, i / 24);
        if (q.x < bounds.x + 8 || q.x > bounds.x + bounds.w - 8 || q.y < bounds.y || q.y > bounds.y + bounds.h) { n++; break; }
      }
    }
    return n;
  };
  return links.map((l) => {
    const a = pos[l && l.from], b = pos[l && l.to];
    if (!a || !b) return 0;
    const twin = links.some((o) => o && o !== l && o.from === l.to && o.to === l.from && pos[o.from] && pos[o.to]);
    if (twin) {
      // a two-way pair: both bow with the same sign, which puts them on opposite sides (their normals
      // are opposite), together at least 2·pair apart. Either sign works and the two may bow by
      // different amounts: take the smallest choice that keeps both clear of circles and names.
      const o = links.find((x) => x && x.from === l.to && x.to === l.from);
      const first = links.indexOf(l) < links.indexOf(o);
      const [p, q] = first ? [l, o] : [o, l];
      const pa = pos[p.from], pb = pos[p.to];
      const ms = [0.4, 1, 1.6, 2.2, 3];
      const cands = [];
      for (const m1 of ms) for (const m2 of ms) if (m1 + m2 >= 2) cands.push([m1, m2]);
      cands.sort((x, y) => (x[0] + x[1]) - (y[0] + y[1]) || Math.abs(x[0] - x[1]) - Math.abs(y[0] - y[1]));
      let best = [pair, pair], bestN = Infinity;
      for (const [m1, m2] of cands) {
        for (const sg of [1, -1]) {
          const nh = hits(p, pa, pb, sg * pair * m1) + hits(q, pb, pa, sg * pair * m2);
          if (nh < bestN) { best = [sg * pair * m1, sg * pair * m2]; bestN = nh; }
        }
        if (!bestN) break;
      }
      return first ? best[0] : best[1];
    }
    const n = nrm(a, b);
    const la = layer[l.from], lb = layer[l.to];
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    if (orient !== 'g' && typeof la === 'number' && typeof lb === 'number' && la > lb) {
      const off = Math.min(0.35 * span, arcMax);
      if (orient === 'h') return (n.y > 0 ? -1 : (n.y < 0 ? 1 : (n.x > 0 ? 1 : -1))) * off;  // above
      return (n.x < 0 ? 1 : (n.x > 0 ? -1 : 1)) * off;                                          // left
    }
    if (orient !== 'g' && typeof la === 'number' && la === lb) {
      const mx = (a.x + b.x) / 2 - cx, my = (a.y + b.y) / 2 - cy;
      let sg = Math.sign(n.x * mx + n.y * my);
      if (!sg) sg = orient === 'h' ? (n.y > 0 ? -1 : 1) : (n.x > 0 ? -1 : 1);
      return sg * 0.35 * span;
    }
    if (!hits(l, a, b, 0)) return 0;
    // a long line bows in proportion, so it leaves and meets its circles clearly apart from the
    // straight links there (at least about 18 degrees), but never more than arcMax
    const base = Math.max(dodge, Math.min(0.32 * span, arcMax * 1.25));
    let best = 0, bestN = hits(l, a, b, 0);
    // try the side away from the group's centre first: an arc there crosses fewer other lines
    const out = Math.sign(n.x * ((a.x + b.x) / 2 - cx) + n.y * ((a.y + b.y) / 2 - cy)) || 1;
    for (const m of [1, 1.6, 2.2, 3, 3.5, 4, 4.5, 5, 5.5]) {
      for (const sg of [out, -out]) {
        const bend = sg * base * m;
        const nh = hits(l, a, b, bend);
        if (!nh) return bend;
        if (nh < bestN) { best = bend; bestN = nh; }
      }
    }
    return best;
  });
}

/* ---------- words beside lines, names under circles ---------- */

function plgOverlap(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }

function plgRectCircle(b, c, pad) {
  const qx = plgClamp(c.x, b.x, b.x + b.w), qy = plgClamp(c.y, b.y, b.y + b.h);
  return Math.hypot(qx - c.x, qy - c.y) < c.r + pad;
}

/**
 * Where a change word of size {w, h} can sit beside a line {s, c, e}: the middle, 14 px out on the side
 * away from the group centre, then the other side, then ±20 % along the line. A spot must be clear of
 * every circle (+6 px), every box in `boxes` (names, words already placed), every line sample in
 * `lines`, and inside `bounds`. Returns the word's box {x, y, w, h} or null (then the card carries it).
 * @param {{s,c,e}} edge
 * @param {{w:number,h:number}} size
 * @param {object} avoid {circles:[{x,y,r}], boxes:[{x,y,w,h}], lines:[{s,c,e,hw}], bounds:{x,y,w,h}, centre:{x,y}}
 */
export function plgLabelSpot(edge, size, avoid = {}) {
  if (!edge || !edge.s || !edge.e || !size) return null;
  const s = edge.s, e = edge.e, c = edge.c || { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
  const w = plgNum(size.w, 0), h = plgNum(size.h, 0);
  const ctr = avoid.centre || null;
  const circles = avoid.circles || [], boxes = avoid.boxes || [], lines = avoid.lines || [];
  const bounds = avoid.bounds || null;
  const tries = [];
  const side0 = (t) => {
    const p = plgQuadAt(s, c, e, t), tg = plgQuadTan(s, c, e, t);
    const n = { x: -tg.y, y: tg.x };
    if (!ctr) return n.y > 0 ? -1 : 1;
    const d = n.x * (p.x - ctr.x) + n.y * (p.y - ctr.y);
    return d > 0.5 ? 1 : (d < -0.5 ? -1 : (n.y > 0 ? -1 : 1));
  };
  for (const [t, flip] of [[0.5, 1], [0.5, -1], [0.3, 1], [0.7, 1], [0.3, -1], [0.7, -1]]) tries.push([t, side0(t) * flip]);
  for (const [t, sg] of tries) {
    const p = plgQuadAt(s, c, e, t), tg = plgQuadTan(s, c, e, t);
    const n = { x: -tg.y * sg, y: tg.x * sg };
    const reach = PLG_WORD_GAP + Math.abs(n.x) * w / 2 + Math.abs(n.y) * h / 2;
    const bx = { x: p.x + n.x * reach - w / 2, y: p.y + n.y * reach - h / 2, w, h };
    if (bounds && (bx.x < bounds.x || bx.y < bounds.y || bx.x + bx.w > bounds.x + bounds.w || bx.y + bx.h > bounds.y + bounds.h)) continue;
    if (circles.some((ci) => plgRectCircle(bx, ci, 6))) continue;
    if (boxes.some((o) => plgOverlap(bx, o))) continue;
    let clear = true;
    for (const L of lines) {
      for (let i = 0; i <= 20 && clear; i++) {
        const q = plgQuadAt(L.s, L.c, L.e, i / 20);
        if (plgRectCircle(bx, { x: q.x, y: q.y, r: plgNum(L.hw, 1) }, 3)) clear = false;
      }
      if (!clear) break;
    }
    if (!clear) continue;
    return bx;
  }
  return null;
}

/**
 * Wrap a name to lines no wider than maxW (measure(text) → px). Breaks at spaces, and after a hyphen
 * when one word alone is too wide. At most 2 lines: anything left over goes on the second line, and
 * `fits` says whether it really fitted.
 * @returns {{lines: string[], fits: boolean}}
 */
export function plgWrap(text, maxW, measure) {
  const str = String(text == null ? '' : text).trim();
  const m = typeof measure === 'function' ? measure : (t) => t.length * 7.4;
  if (!str) return { lines: [''], fits: true };
  // tokens carry their own trailing separator: "Where-" "things-" "are " "area"
  const tokens = str.match(/[^\s-]+-|[^\s-]+\s*|-/g) || [str];
  const lines = [];
  let cur = '';
  for (const tk of tokens) {
    const tryLine = cur + tk;
    if (!cur || m(tryLine.trim()) <= maxW) { cur = tryLine; continue; }
    lines.push(cur.trim());
    cur = tk;
  }
  if (cur.trim()) lines.push(cur.trim());
  let fits = lines.every((l) => m(l) <= maxW);
  if (lines.length > 2) { fits = false; return { lines: [lines[0], lines.slice(1).join(' ').replace(/- /g, '-')], fits }; }
  return { lines, fits };
}
