// Pure geometry of the Plasticity diagram view (src/learn/plasticity-graph.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  plgStrands, plgGlow, plgSlot, PLG_STRANDS, plgPlace, plgBoxCost, plgBoxOverlap, plgEase, plgWin, plgPiece, plgLayers,
  plgLayout, plgEdge, plgBends, plgWrap, plgStoryIds, plgControl, plgDistToQuad, plgQuadAt, PLG_PAIR_BEND, plgSettle,
} from '../src/learn/plasticity-graph.js';
import { PLX_ARCHETYPES, PLX_PLAIN_NAMES } from '../src/data/plasticity-examples.js';
import { plmSimulate } from '../src/learn/plasticity-model.js';
import { plpPages } from '../src/learn/plasticity-pace.js';

// a made-up AI-style story: 6 links, a 3-cycle (a→b→c→a) and an opposite pair (d⇄e)
const SIX = {
  links: [
    { id: 'L1', from: 'thalamus', to: 'v1', w0: 0.3 },
    { id: 'L2', from: 'v1', to: 'ppc', w0: 0.2 },
    { id: 'L3', from: 'ppc', to: 'thalamus', w0: 0.2 },
    { id: 'L4', from: 'ppc', to: 'm1', w0: 0.3 },
    { id: 'L5', from: 'm1', to: 'cerebellum', w0: 0.2 },
    { id: 'L6', from: 'cerebellum', to: 'm1', w0: 0.25 },
  ],
  stages: [],
};
const BOXES = [{ x: 16, y: 140, w: 358, h: 320 }, { x: 120, y: 120, w: 1200, h: 520 }];
const R = 22;

function check(ids, links, box, narrow, label) {
  const L = plgLayout(ids, links, box, { r: R, pad: narrow ? 63 : R + 70, labelRoom: 44, labelW: 110, narrow });
  for (const id of ids) {
    const p = L.pos[id];
    assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.y), `${label}: ${id} has a position`);
    assert.ok(p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h, `${label}: ${id} inside the box (${p.x}, ${p.y})`);
  }
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = L.pos[ids[i]], b = L.pos[ids[j]];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 2 * R + 24, `${label}: ${ids[i]} and ${ids[j]} are at least 2r+24 apart`);
  }
  return L;
}

test('plgStrands: 24·w threads on an absolute scale from 0, monotonic, junk is 0', () => {
  assert.equal(PLG_STRANDS, 24);
  assert.equal(plgStrands(0), 0);
  assert.equal(plgStrands(1), 24);
  assert.ok(Math.abs(plgStrands(0.5) - 12) < 1e-9);
  assert.equal(plgStrands(2), 24);
  assert.equal(plgStrands(-1), 0);
  assert.equal(plgStrands(NaN), 0);
  assert.equal(plgStrands(undefined), 0);
  // a small step is a visible difference (about one thread), never rounded away
  assert.ok(plgStrands(0.51) - plgStrands(0.47) > 0.9);
  let prev = -1;
  for (let i = 0; i <= 100; i++) { const n = plgStrands(i / 100); assert.ok(n > prev); prev = n; }
  // brightness: the second channel, also monotonic
  assert.equal(plgGlow(0), 0.5); assert.equal(plgGlow(1), 1);
  assert.ok(plgGlow(0.47) < plgGlow(0.51));
});

test('plgSlot fills a flat bundle from the middle out, evenly on both sides', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(plgSlot), [0, 1, -1, 2, -2, 3, -3]);
  // n threads span n slots: width proportional to the count
  for (let n = 1; n <= 24; n++) {
    const s = Array.from({ length: n }, (_, i) => plgSlot(i));
    assert.equal(Math.max(...s) - Math.min(...s) + 1, n);
    assert.equal(new Set(s).size, n);
  }
  assert.equal(plgSlot(-3), 0); assert.equal(plgSlot(NaN), 0);
});

test('easing stays in 0..1', () => {
  assert.equal(plgEase(0), 0); assert.equal(plgEase(1), 1); assert.equal(plgEase(0.5), 0.5);
  assert.equal(plgWin(0.2, 0.5, 1), 0); assert.equal(plgWin(2, 0.5, 1), 1);
});

test('plgBoxCost: zero when clear, grows with every kind of clash', () => {
  const box = { x: 100, y: 100, w: 60, h: 20 };
  assert.equal(plgBoxOverlap(box, { x: 0, y: 0, w: 10, h: 10 }), 0);
  assert.equal(plgBoxOverlap(box, { x: 90, y: 90, w: 20, h: 20 }), 100);
  const bounds = { x: 0, y: 0, w: 400, h: 300 };
  assert.equal(plgBoxCost(box, { bounds, pad: 0 }), 0);
  assert.ok(plgBoxCost(box, { rects: [{ x: 150, y: 110, w: 40, h: 40 }], pad: 0 }) > 0, 'a rect');
  assert.ok(plgBoxCost(box, { circles: [{ x: 130, y: 140, r: 30 }], pad: 0 }) > 0, 'a circle');
  assert.equal(plgBoxCost(box, { circles: [{ x: 130, y: 160, r: 30 }], pad: 0 }), 0, 'a circle just clear');
  assert.ok(plgBoxCost(box, { segs: [{ ax: 0, ay: 110, bx: 400, by: 110, hw: 2 }], pad: 0 }) > 0, 'a bundle');
  assert.ok(plgBoxCost({ x: 380, y: 10, w: 60, h: 20 }, { bounds, pad: 0 }) > 0, 'out of bounds');
});

test('plgPlace: each label takes its best clear spot, later ones avoid earlier ones', () => {
  const bounds = { x: 0, y: 0, w: 600, h: 400 };
  const shape = { x: 300, y: 200, r: 50 };
  const under = { x: 270, y: 256, cost: 0 }, right = { x: 356, y: 190, cost: 200 }, left = { x: 184, y: 190, cost: 200 };
  // a bundle runs right under the shape: the name goes beside it instead
  const segs = [{ ax: 200, ay: 265, bx: 400, by: 265, hw: 6 }];
  const a = plgPlace([{ key: 'n', w: 60, h: 18, cands: [under, right, left] }], { circles: [shape], segs, bounds });
  assert.equal(a.n.i, 1);
  // with nothing in the way the first choice wins
  const b = plgPlace([{ key: 'n', w: 60, h: 18, cands: [under, right, left] }], { circles: [shape], bounds });
  assert.equal(b.n.i, 0);
  assert.equal(b.n.score, 0);
  // two labels that want the same spot: the second moves
  const c = plgPlace([{ key: 'a', w: 60, h: 18, cands: [under] }, { key: 'b', w: 60, h: 18, cands: [under, left] }], { bounds });
  assert.equal(c.a.i, 0); assert.equal(c.b.i, 1);
  assert.equal(plgBoxOverlap(c.a, c.b), 0);
  // the card (a rect) is never covered when there is any other choice
  const card = { x: 0, y: 250, w: 600, h: 150 };
  const d = plgPlace([{ key: 'n', w: 60, h: 18, cands: [under, { x: 270, y: 120, cost: 500 }] }], { rects: [card], bounds });
  assert.equal(d.n.i, 1);
  // deterministic, and empty input is fine
  assert.deepEqual(plgPlace([{ key: 'n', w: 60, h: 18, cands: [under, right, left] }], { circles: [shape], segs, bounds }), a);
  assert.deepEqual(plgPlace([], {}), {});
  assert.deepEqual(plgPlace([{ key: 'x', w: 10, h: 10, cands: [] }]), {});
});

test('built-in stories: whole-story and every piece lay out inside phone and desktop boxes', () => {
  for (const a of PLX_ARCHETYPES) {
    const g = plgLayers(a);
    assert.deepEqual(g.ids, plgStoryIds(a));
    const sim = plmSimulate(a, {});
    const pages = plpPages(a, sim);
    for (const box of BOXES) {
      const narrow = box.w < 400;
      check(g.ids, a.links, box, narrow, `${a.id} whole @${box.w}`);
      for (const pg of pages) {
        const pc = plgPiece(a, pg);
        check(pc.nodes, pc.links.map((k) => a.links[k]), box, narrow, `${a.id} p${pg.stage} @${box.w}`);
      }
    }
  }
});

test('a 6-link story with a loop and an opposite pair lays out, deterministically', () => {
  const g = plgLayers(SIX);
  assert.equal(g.ids.length, 5);
  assert.ok(g.back.length >= 1, 'the loop has a back edge');
  assert.ok(g.back.includes(2), 'ppc → thalamus closes the loop');
  for (const box of BOXES) {
    const narrow = box.w < 400;
    const L1 = check(g.ids, SIX.links, box, narrow, `six @${box.w}`);
    const L2 = plgLayout(g.ids, SIX.links, box, { r: R, pad: narrow ? 63 : R + 70, labelRoom: 44, labelW: 110, narrow });
    assert.deepEqual(L1, L2, 'same input, same picture');
    if (narrow) assert.equal(L1.orient, 'g', 'many columns on a phone fold into a two-wide grid');
    else assert.equal(L1.orient, 'h');
  }
  // one link alone: two circles side by side
  const one = check(['a', 'b'], [{ from: 'a', to: 'b' }], BOXES[0], true, 'one link');
  assert.ok(one.pos.a.x < one.pos.b.x);
  assert.equal(one.pos.a.y, one.pos.b.y);
});

test('the left-to-right order follows the links', () => {
  const name = PLX_ARCHETYPES.find((a) => a.id === 'name');
  const L = plgLayout(plgStoryIds(name), name.links, BOXES[1], { r: R });
  assert.ok(L.pos.ffa.x < L.pos.wernicke.x && L.pos.wernicke.x < L.pos.hippocampus.x);
});

test('plgPiece: only the page’s changed links, at most 3, and their ends', () => {
  for (const a of PLX_ARCHETYPES) {
    const pages = plpPages(a, plmSimulate(a, {}));
    for (const pg of pages) {
      const pc = plgPiece(a, pg);
      const ks = pg.changes.map((c) => c.k);
      assert.ok(pc.links.length <= 3);
      for (const k of pc.links) assert.ok(ks.includes(k), 'no link outside the page');
      assert.deepEqual(pc.links, ks.slice(0, 3), 'card order');
      for (const k of pc.links) for (const id of [a.links[k].from, a.links[k].to]) assert.ok(pc.nodes.includes(id));
      assert.equal(pc.nodes.length, new Set(pc.nodes).size);
    }
  }
  const many = { links: SIX.links, stages: [] };
  const pc = plgPiece(many, { changes: [0, 1, 2, 3, 4].map((k) => ({ k })) });
  assert.equal(pc.links.length, 3);
  assert.deepEqual(plgPiece(null, null), { nodes: [], links: [] });
});

test('opposite pairs bow apart, loops bow above the row', () => {
  const pos = { m1: { x: 100, y: 200 }, cerebellum: { x: 400, y: 200 }, ppc: { x: 250, y: 200 } };
  const links = [SIX.links[4], SIX.links[5]];
  const b = plgBends(pos, links, { r: R, layer: { m1: 0, cerebellum: 1 } });
  // the same signed bow (opposite sides), at least PLG_PAIR_BEND, more if a circle sits in the way
  assert.equal(b[0], b[1]); assert.ok(b[0] >= PLG_PAIR_BEND);
  const free = plgBends({ m1: pos.m1, cerebellum: pos.cerebellum }, links, { r: R, layer: { m1: 0, cerebellum: 1 } });
  assert.equal(free[0], PLG_PAIR_BEND); assert.equal(free[1], PLG_PAIR_BEND);
  const a = { ...pos.m1, r: R }, c = { ...pos.cerebellum, r: R };
  const e1 = plgEdge(a, c, b[0]), e2 = plgEdge(c, a, b[1]);
  assert.ok(Math.abs(e1.c.y - e2.c.y) > 10, 'distinct control points on opposite sides');
  // a back edge (layer 1 → layer 0) bows above (smaller y)
  const back = plgBends({ x: { x: 100, y: 300 }, y: { x: 500, y: 300 } }, [{ from: 'y', to: 'x' }], { r: R, layer: { x: 0, y: 1 } });
  const cp = plgControl({ x: 500, y: 300 }, { x: 100, y: 300 }, back[0]);
  assert.ok(cp.y < 300, 'loop bows above the row');
  assert.ok(Math.abs(back[0]) <= 90);
  // a straight line through a third circle dodges it
  const dodge = plgBends({ a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, m: { x: 200, y: 0 } }, [{ from: 'a', to: 'b' }], { r: R, layer: { a: 0, m: 1, b: 2 } });
  assert.notEqual(dodge[0], 0);
  const cc = plgControl({ x: 0, y: 0 }, { x: 400, y: 0 }, dodge[0]);
  assert.ok(plgDistToQuad({ x: 200, y: 0 }, { x: 0, y: 0 }, cc, { x: 400, y: 0 }) >= R + 6);
});

test('plgEdge runs rim to rim with a fixed-size head', () => {
  const a = { x: 0, y: 0, r: 22 }, b = { x: 300, y: 0, r: 22 };
  const e = plgEdge(a, b, 0);
  assert.ok(Math.abs(e.s.x - 26) < 1e-9);
  assert.ok(e.tip.x < 300 - 22 && e.tip.x > 300 - 30);
  assert.ok(e.e.x < e.tip.x - 7);
  assert.match(e.d, /^M[\d.\- ]+Q/);
  const e2 = plgEdge({ x: 0, y: 0, r: 22 }, { x: 600, y: 0, r: 22 }, 0);
  assert.equal(e2.tip.x - e2.e.x, e.tip.x - e.e.x, 'the head does not grow with the line');
});

test('every plain region name wraps to at most 2 lines at 110 px (7.4 px per character)', () => {
  const m = (t) => t.length * 7.4;
  for (const [id, name] of Object.entries(PLX_PLAIN_NAMES)) {
    const w = plgWrap(name, 110, m);
    assert.ok(w.lines.length <= 2, `${id}: ${w.lines.join(' / ')}`);
    assert.ok(w.fits, `${id} fits: ${w.lines.join(' / ')}`);
    assert.equal(w.lines.join(' ').replace(/- /g, '-'), name);
  }
  assert.deepEqual(plgWrap('Memory hub', 150, m).lines, ['Memory hub']);
  const long = plgWrap('one two three four five six seven eight', 40, m);
  assert.equal(long.lines.length, 2);
  assert.equal(long.fits, false);
});

test('a short box shrinks the circles instead of stacking them on top of each other', () => {
  const chain = { links: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd' }] };
  const ids = plgStoryIds(chain);
  const box = { x: 16, y: 140, w: 358, h: 190 };
  const L = plgLayout(ids, chain.links, box, { r: 22, labelW: 110, labelRoom: 44, narrow: true });
  assert.equal(L.orient, 'g');
  assert.ok(L.r < 22 && L.r >= 10, 'radius ' + L.r);
  for (let i = 1; i < ids.length; i++) {
    const a = L.pos[ids[i - 1]], b = L.pos[ids[i]];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 2 * L.r + 24 - 1e-9, 'circles keep a gap');
  }
  const roomy = plgLayout(ids, chain.links, { ...box, h: 600 }, { r: 22, labelW: 110, labelRoom: 44, narrow: true });
  assert.equal(roomy.r, 22);
  // the older top-to-bottom column is still there on request
  const v = plgLayout(ids, chain.links, box, { r: 22, labelW: 110, narrow: true, vertical: true });
  assert.equal(v.orient, 'v');
});

// The renderer's name boxes (names under the circles, wrapped at 110 px, 7.4 px per character).
function nameBoxes(ids, L, plain) {
  const out = {};
  for (const id of ids) {
    const wr = plgWrap(plain(id), 110, (t) => t.length * 7.4);
    const w = Math.max(...wr.lines.map((t) => t.length * 7.4)) + 4, h = wr.lines.length * 17;
    const p = L.pos[id];
    out[id] = L.orient !== 'v' ? { x: p.x - w / 2, y: p.y + L.r + 6, w, h } : { x: p.x + L.r + 8, y: p.y - h / 2, w, h };
  }
  return out;
}

test('phone end card of a 6-link story: long enough lines, no line through a name, words beside their line', () => {
  const plain = (id) => PLX_PLAIN_NAMES[id] || id;
  const g = plgLayers(SIX);
  const box = { x: 16, y: 131, w: 358, h: 300 };
  const L = plgLayout(g.ids, SIX.links, box, { r: 22, pad: 63, labelRoom: 8 + 2 * 17, labelW: 110, narrow: true });
  assert.equal(L.orient, 'g');
  const names = nameBoxes(g.ids, L, plain);
  const bends = plgBends(L.pos, SIX.links, { r: L.r, orient: L.orient, layer: L.layer, names, bounds: box });
  const edges = SIX.links.map((l, k) => plgEdge({ ...L.pos[l.from], r: L.r }, { ...L.pos[l.to], r: L.r }, bends[k], { headW: 7 }));
  const circles = g.ids.map((id) => ({ ...L.pos[id], r: L.r }));
  for (let i = 0; i < g.ids.length; i++) for (let j = i + 1; j < g.ids.length; j++) {
    assert.ok(Math.hypot(circles[i].x - circles[j].x, circles[i].y - circles[j].y) >= 2 * L.r + 24, 'circles keep a gap');
  }
  edges.forEach((e, k) => {
    // the drawn line (rim to arrow) is long enough to see its thickness
    assert.ok(e.len >= 2 * 7 + 10 + 20, `link ${k} is ${e.len.toFixed(1)} px`);
    for (let i = 0; i <= 40; i++) {
      const q = plgQuadAt(e.s, e.c, e.e, i / 40);
      assert.ok(q.x >= box.x && q.x <= box.x + box.w, `link ${k} stays on screen (x ${q.x.toFixed(1)})`);
      for (const id of g.ids) {
        const b = names[id];
        assert.ok(!(q.x > b.x && q.x < b.x + b.w && q.y > b.y && q.y < b.y + b.h), `link ${k} crosses the name of ${id}`);
      }
    }
  });
});

test('a link that skips a column bows clearly away from the straight links at its ends', () => {
  const pos = { a: { x: 0, y: 0 }, m: { x: 340, y: 0 }, b: { x: 680, y: 0 } };
  const bends = plgBends(pos, [{ from: 'a', to: 'b' }], { r: 22, layer: { a: 0, m: 1, b: 2 } });
  // the start tangent leaves at least about 15 degrees off the straight a → m line
  const ang = Math.atan2(Math.abs(bends[0]), 340) * 180 / Math.PI;
  assert.ok(ang >= 15, `departs at ${ang.toFixed(1)} degrees`);
});

test('plgBoxCost / plgPlace: a readout keeps off other bundles and a name off other shapes', () => {
  const bounds = { x: 0, y: 0, w: 400, h: 300 };
  const own = { ax: 0, ay: 100, bx: 400, by: 100, hw: 3, own: 'l:0' };
  const other = { ax: 0, ay: 160, bx: 400, by: 160, hw: 3, own: 'l:1' };
  const box = { x: 100, y: 150, w: 60, h: 20 };   // on the other bundle
  const plain = plgBoxCost(box, { segs: [own, other], pad: 0 });
  const strict = plgBoxCost(box, { segs: [own, other], pad: 0 }, { own: 'l:0', segK: 40 });
  assert.ok(strict > plain * 10, 'covering another bundle costs far more');
  // the own bundle is not "another" one, whatever type its key has
  assert.equal(plgBoxCost({ x: 100, y: 95, w: 60, h: 20 }, { segs: [own], pad: 0 }, { own: 'l:0', segK: 40, near: 22, nearK: 60 }),
    plgBoxCost({ x: 100, y: 95, w: 60, h: 20 }, { segs: [own], pad: 0 }));
  // sitting within `near` px of another bundle costs something; well clear of it costs nothing
  assert.ok(plgBoxCost({ x: 100, y: 125, w: 60, h: 20 }, { segs: [other], pad: 0 }, { own: 'l:0', near: 22, nearK: 60 }) > 0);
  assert.equal(plgBoxCost({ x: 100, y: 60, w: 60, h: 20 }, { segs: [other], pad: 0 }, { own: 'l:0', near: 22, nearK: 60 }), 0);
  // two pill spots, the cheaper one on another bundle: the strict label takes the other
  const pills = plgPlace([{ key: 'l:0', w: 60, h: 20, own: 'l:0', segK: 40, near: 22, nearK: 60,
    cands: [{ x: 100, y: 150, cost: 0 }, { x: 100, y: 60, cost: 2000 }] }], { segs: [own, other], bounds, pad: 2 });
  assert.equal(pills['l:0'].i, 1);
  // a name nearer another shape than its own is refused
  const A = { x: 100, y: 100, r: 30 }, B = { x: 220, y: 100, r: 30 };
  const nm = plgPlace([{ key: 'n:a', w: 50, h: 16, anchor: A, cands: [{ x: 165, y: 92, cost: 0 }, { x: 75, y: 140, cost: 500 }] }], { circles: [A, B], bounds, pad: 2 });
  assert.equal(nm['n:a'].i, 1);
  // a spot cut by the screen edge loses to one a little further away
  const edge = plgPlace([{ key: 'x', w: 60, h: 20, cands: [{ x: -30, y: 10, cost: 0 }, { x: 10, y: 10, cost: 3000 }] }], { bounds, pad: 0 });
  assert.equal(edge.x.i, 1);
});

test('plgSettle keeps the spots of areas that stay and slides the group as one', () => {
  const box = { x: 0, y: 0, w: 1000, h: 500 };
  const opt = { r: 40, labelRoom: 30, labelW: 120 };
  const prev = { a: { x: 300, y: 150 }, b: { x: 300, y: 330 }, c: { x: 700, y: 240 } };
  const next = { a: { x: 300, y: 235 }, b: { x: 700, y: 150 }, c: { x: 700, y: 330 } };
  const out = plgSettle(prev, next, ['a', 'b', 'c'], box, opt);
  // nothing moves relative to the others (a uniform slide at most)
  const dx = out.a.x - prev.a.x, dy = out.a.y - prev.a.y;
  for (const id of ['b', 'c']) { assert.equal(out[id].x - prev[id].x, dx); assert.equal(out[id].y - prev[id].y, dy); }
  // with no previous picture, or nothing kept, it is the fresh layout
  assert.deepEqual(plgSettle(null, next, ['a', 'b', 'c'], box, opt), next);
  assert.deepEqual(plgSettle({ z: { x: 1, y: 1 } }, next, ['a', 'b', 'c'], box, opt), next);
});

test('plgSettle places an arriving area from the fresh layout, and falls back when it would overlap', () => {
  const box = { x: 0, y: 0, w: 1000, h: 500 };
  const opt = { r: 40, labelRoom: 30, labelW: 120 };
  // b arrives on a free spot: a keeps its place relative to b's fresh spot after the slide
  const out = plgSettle({ a: { x: 500, y: 200 } }, { a: { x: 300, y: 200 }, b: { x: 700, y: 200 } }, ['a', 'b'], box, opt);
  assert.ok(Math.abs((out.b.x - out.a.x) - 200) < 1e-9);
  // b's fresh spot lands on a's kept spot: the fresh layout is used instead (no overlap)
  const next = { a: { x: 300, y: 200 }, b: { x: 700, y: 200 } };
  const out2 = plgSettle({ a: { x: 700, y: 200 } }, next, ['a', 'b'], box, opt);
  assert.ok(Math.abs(out2.a.x - out2.b.x) >= 2 * 60 || Math.abs(out2.a.y - out2.b.y) >= 2 * 40 + 30);
  for (const id of ['a', 'b']) { assert.ok(out2[id].x >= 40 && out2[id].x <= 960); }
});
