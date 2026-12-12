// The compact anatomical brain (src/assets/brain-mesh.bin -> brain-mesh.js) and the pure
// parts of its loader (src/brain/meshcodec.js). The asset is decoded here with the SAME decoder
// the browser uses, so these tests check what users actually get.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  BMC_MAGIC, BMC_VERSION, bmcFromBase64, bmcDecode, bmcDecodeIndices, bmcWantAnatomy,
  bmcSideRegionIndex, bmcPatches, bmcMedialWeight, bmcCrispBorders, bmcSplitByLabel,
} from '../src/brain/meshcodec.js';
import { CORTICAL_IDS } from '../src/brain/parcellation.js';
import { REGIONS } from '../src/data/regions.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(root, 'src/assets/brain-mesh.bin');
// Exercise the exact compact build without touching the default dist while tests run in parallel.
// studio-asset.test.mjs checks the default pair, with its own fidelity and transfer budgets.
const dir = mkdtempSync(path.join(tmpdir(), 'cg-compact-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
execFileSync('python3', [path.join(root, 'build.py'), '--compact', '--out', dir]);
const JS = path.join(dir, 'brain-mesh.js');
const LEFT_ONLY = ['broca', 'wernicke'];

let cached = null;
function asset() {
  if (!cached) cached = bmcDecode(new Uint8Array(readFileSync(BIN)));
  return cached;
}
const cortex = () => asset().meshes.find((m) => m.kind === 'cortex');

/* ------------------------------------------------------------------ the shipped file */

test('compact brain-mesh.js is exactly what build.py writes from src/assets/brain-mesh.bin', () => {
  const js = readFileSync(JS, 'utf8');
  const m = /^window\.CG_BRAIN_MESH="([A-Za-z0-9+/=]+)";\n$/m.exec(js);
  assert.ok(m, 'no window.CG_BRAIN_MESH="<base64>" line');
  assert.ok(js.endsWith(m[0]), 'the base64 line must be the last thing in the file');
  assert.ok(js.startsWith('/*') && /Allen Human Reference Atlas/.test(js) && /MASSP 2\.0/.test(js) && /CC BY 4\.0/.test(js),
    'the attribution header comment is missing');
  assert.deepEqual(Buffer.from(m[1], 'base64'), readFileSync(BIN), 'dist/brain-mesh.js is stale: run python3 build.py');
  assert.match(js, /^[\x00-\x7f]*$/, 'the asset script must be plain ASCII');
});

test('size cap: compact brain-mesh.js stays under 2.0 MB raw and 1.25 MB gzipped', () => {
  const raw = statSync(JS).size;
  const gz = gzipSync(readFileSync(JS), { level: 9 }).length;
  assert.ok(raw < 2.0 * 1024 * 1024, `brain-mesh.js is ${(raw / 1024).toFixed(0)} KB raw`);
  assert.ok(gz < 1.25 * 1024 * 1024, `brain-mesh.js is ${(gz / 1024).toFixed(0)} KB gzipped`);
});

/* ------------------------------------------------------------------ contents */

test('the asset decodes and its header names the sources and the cortical ids', () => {
  const { header } = asset();
  assert.equal(header.version, BMC_VERSION);
  assert.deepEqual([...header.cortical].sort(), [...CORTICAL_IDS].sort());
  assert.deepEqual([...header.leftOnly].sort(), [...LEFT_ONLY].sort());
  assert.match(header.source, /Allen Human Reference Atlas/);
  assert.match(header.source, /MASSP/);
  assert.ok(header.frame && header.frame.scale > 0);
});

test('all 28 REGIONS ids are in the asset: 13 cortical labels + 15 structure meshes', () => {
  const { header, meshes } = asset();
  const c = cortex();
  const present = new Set();
  for (let i = 0; i < c.nv; i++) if (c.attrs.label[i] > 0) present.add(header.cortical[c.attrs.label[i] - 1]);
  assert.deepEqual([...present].sort(), [...CORTICAL_IDS].sort(), 'a cortical label has no vertices');
  const structs = meshes.filter((m) => m.kind === 'structure').map((m) => m.region);
  assert.equal(new Set(structs).size, structs.length, 'a structure is baked twice');
  assert.equal(structs.length, 15);
  const all = [...present, ...structs].sort();
  assert.deepEqual(all, REGIONS.map((r) => r.id).sort());
});

test('mesh counts, index ranges and bounds are sane', () => {
  const { meshes } = asset();
  const c = cortex();
  assert.ok(c.nv >= 30000 && c.nv <= 120000, `cortex has ${c.nv} vertices`);
  assert.ok(c.nt >= 1.9 * c.nv && c.nt <= 2.1 * c.nv, 'cortex is not a closed-ish surface');
  assert.equal(c.mirror, true, 'the cortex is baked as one hemisphere and mirrored');
  for (const k of ['label', 'border', 'depth', 'curv']) assert.equal(c.attrs[k].length, c.nv, `cortex.${k}`);
  let total = 0;
  for (const m of meshes) {
    total += m.nv;
    assert.equal(m.indices.length, m.nt * 3);
    for (let i = 0; i < m.indices.length; i++) if (m.indices[i] >= m.nv) assert.fail(`${m.name}: index out of range`);
    for (let i = 0; i < m.positions.length; i++) {
      const v = m.positions[i];
      if (!Number.isFinite(v) || Math.abs(v) > 1.4) assert.fail(`${m.name}: vertex outside the head (${v})`);
    }
    if (m.mirror) {
      // mirrored meshes are baked on the subject's LEFT (+x); the right copy is scale.x = -1
      let mx = 0; for (let i = 0; i < m.nv; i++) mx += m.positions[3 * i];
      assert.ok(mx / m.nv > 0, `${m.name} is mirrored but not baked on the left (+x)`);
    }
  }
  assert.ok(total < 160000, `${total} vertices in total`);
  // the cortex fits the procedural brain's frame: ~2.3 long (z), top at y = 0.8
  let zmin = Infinity, zmax = -Infinity, ymax = -Infinity, xmax = -Infinity, xmin = Infinity;
  for (let i = 0; i < c.nv; i++) {
    xmin = Math.min(xmin, c.positions[3 * i]); xmax = Math.max(xmax, c.positions[3 * i]);
    ymax = Math.max(ymax, c.positions[3 * i + 1]);
    zmin = Math.min(zmin, c.positions[3 * i + 2]); zmax = Math.max(zmax, c.positions[3 * i + 2]);
  }
  assert.ok(Math.abs(zmax - zmin - 2.3) < 0.02, `cortex length ${zmax - zmin}`);
  assert.ok(Math.abs(ymax - 0.8) < 0.02, `cortex top ${ymax}`);
  assert.ok(xmin >= 0 && xmin < 0.03, 'the left hemisphere must reach (but not cross) the midline');
  assert.ok(xmax > 0.8 && xmax < 1.0, `hemisphere width ${xmax}`);
});

test('triangle budget for the compact atlas brain', () => {
  // scene-contract.test.mjs budgets the PROCEDURAL brain; this one budgets the compact brain.
  // Drawn per frame: the cortex twice (one hemisphere + its mirror) AS CUT AT LOAD (anatomy.js runs
  // bmcCrispBorders, which splits every triangle on a region border, so it draws more than the
  // asset holds), every structure (twice when mirrored) and the brainstem.
  const { meshes } = asset();
  const c = cortex();
  assert.ok(c.nt <= 125000, `one cortical hemisphere is ${c.nt} triangles in the asset (budget 125k)`);
  const cut = crisp().split.indices.length / 3;
  let total = 0;
  for (const m of meshes) total += (m.kind === 'cortex' ? cut : m.nt) * (m.mirror ? 2 : 1);
  assert.ok(total <= 345000, `the atlas brain draws ${total} triangles a frame (budget 345k)`);
  assert.ok(total - 2 * c.nt <= 110000, `the structures and brainstem draw ${total - 2 * c.nt} triangles (budget 110k)`);
});

test('label coverage: every cortical patch has a real share of the surface', () => {
  const { header } = asset();
  const c = cortex();
  const n = new Map();
  let labelled = 0;
  for (let i = 0; i < c.nv; i++) {
    const k = c.attrs.label[i];
    if (k > 0) { labelled++; const id = header.cortical[k - 1]; n.set(id, (n.get(id) || 0) + 1); }
  }
  assert.ok(labelled / c.nv > 0.3 && labelled / c.nv < 0.8, `${(100 * labelled / c.nv).toFixed(1)}% of the cortex is labelled`);
  for (const id of CORTICAL_IDS) assert.ok((n.get(id) || 0) >= 200, `${id} has only ${n.get(id) || 0} vertices`);
});

test('each cortical patch is (mostly) one connected piece of surface', () => {
  const { header } = asset();
  const c = cortex();
  const lab = c.attrs.label;
  // union-find over edges whose two ends carry the same label
  const parent = new Int32Array(c.nv); for (let i = 0; i < c.nv; i++) parent[i] = i;
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const join = (a, b) => { if (lab[a] && lab[a] === lab[b]) { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; } };
  const f = c.indices;
  for (let t = 0; t < f.length; t += 3) { join(f[t], f[t + 1]); join(f[t + 1], f[t + 2]); join(f[t + 2], f[t]); }
  const comp = new Map();
  for (let i = 0; i < c.nv; i++) {
    if (!lab[i]) continue;
    const id = header.cortical[lab[i] - 1];
    let m = comp.get(id); if (!m) { m = new Map(); comp.set(id, m); }
    const r = find(i); m.set(r, (m.get(r) || 0) + 1);
  }
  for (const id of CORTICAL_IDS) {
    const sizes = [...comp.get(id).values()].sort((a, b) => b - a);
    const tot = sizes.reduce((a, b) => a + b, 0);
    assert.ok(sizes[0] / tot >= 0.9, `${id}: largest piece is only ${(100 * sizes[0] / tot).toFixed(1)}% (${sizes.length} pieces)`);
  }
});

/* ---------------------------------------- crisp region borders (what anatomy.js builds at load) */

let crispCached = null;
function crisp() {
  if (!crispCached) {
    const { header } = asset();
    const c = cortex();
    const lab = bmcSideRegionIndex(c.attrs.label, header.cortical, header.leftOnly, 'left', CORTICAL_IDS);
    crispCached = bmcCrispBorders(lab, c.indices, c.positions, c.nv, { limit: 3 * 2.30 / 170 });
  }
  return crispCached;
}
/** Connected pieces per label over the triangles of a mesh: Map label -> sizes (largest first). */
function piecesByLabel(indices, labels, nv) {
  const parent = new Int32Array(nv); for (let i = 0; i < nv; i++) parent[i] = i;
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const join = (a, b) => { if (labels[a] === labels[b]) { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; } };
  for (let t = 0; t < indices.length; t += 3) { join(indices[t], indices[t + 1]); join(indices[t + 1], indices[t + 2]); join(indices[t + 2], indices[t]); }
  const m = new Map();
  for (let i = 0; i < nv; i++) {
    let x = m.get(labels[i]); if (!x) m.set(labels[i], x = new Map());
    const r = find(i); x.set(r, (x.get(r) || 0) + 1);
  }
  const out = new Map();
  for (const [L, x] of m) out.set(L, [...x.values()].sort((a, b) => b - a));
  return out;
}

test('load-time borders: every triangle belongs to one region, and every region is one clean piece', () => {
  const { header } = asset();
  const k = crisp();
  const I = k.split.indices, L = k.labels;
  let mixed = 0;
  for (let t = 0; t < I.length; t += 3) if (L[I[t]] !== L[I[t + 1]] || L[I[t]] !== L[I[t + 2]]) mixed++;
  assert.equal(mixed, 0, `${mixed} triangles still straddle a border`);
  for (const side of ['left', 'right']) {
    // the right hemisphere is the same cut surface with the left-only labels dropped
    const asset01 = new Uint8Array(k.split.nv);
    for (let i = 0; i < k.split.nv; i++) asset01[i] = L[i] < 0 ? 0 : header.cortical.indexOf(CORTICAL_IDS[L[i]]) + 1;
    const ridx = bmcSideRegionIndex(asset01, header.cortical, header.leftOnly, side, CORTICAL_IDS);
    const pieces = piecesByLabel(I, ridx, k.split.nv);
    for (const id of CORTICAL_IDS) {
      if (side === 'right' && LEFT_ONLY.includes(id)) { assert.ok(!pieces.has(CORTICAL_IDS.indexOf(id)), `${id} on the right`); continue; }
      const sizes = pieces.get(CORTICAL_IDS.indexOf(id));
      assert.ok(sizes, `${id} vanished (${side})`);
      assert.equal(sizes.length, 1, `${id} (${side}) is ${sizes.length} pieces: ${sizes.slice(0, 5).join(', ')}`);
    }
  }
});

test('load-time borders keep every region where the atlas put it (only stray bits change hands)', () => {
  const { header } = asset();
  const c = cortex(), k = crisp();
  const raw = bmcSideRegionIndex(c.attrs.label, header.cortical, header.leftOnly, 'left', CORTICAL_IDS);
  let moved = 0;
  for (let i = 0; i < c.nv; i++) if (raw[i] !== k.labels[i]) moved++;
  assert.ok(moved / c.nv < 0.02, `${moved} of ${c.nv} vertices changed region`);
  for (let r = 0; r < CORTICAL_IDS.length; r++) {
    let a = 0, b = 0;
    for (let i = 0; i < c.nv; i++) { if (raw[i] === r) a++; if (k.labels[i] === r) b++; }
    assert.ok(Math.abs(b - a) / a < 0.25, `${CORTICAL_IDS[r]}: ${a} -> ${b} vertices`);
  }
});

test('load-time borders: no cracks, and the border field is 0 exactly on the cut', () => {
  const c = cortex(), k = crisp();
  // weld by position: the cut adds no open edge (both sides share every border point)
  const key = (P, i) => P[3 * i].toFixed(5) + ',' + P[3 * i + 1].toFixed(5) + ',' + P[3 * i + 2].toFixed(5);
  const openEdges = (I, P, nv) => {
    const id = new Map(), w = new Int32Array(nv);
    for (let i = 0; i < nv; i++) { const q = key(P, i); if (!id.has(q)) id.set(q, id.size); w[i] = id.get(q); }
    const e = new Map();
    for (let t = 0; t < I.length; t += 3) for (let j = 0; j < 3; j++) {
      const a = w[I[t + j]], b = w[I[t + (j + 1) % 3]], q = a < b ? a + ':' + b : b + ':' + a;
      e.set(q, (e.get(q) || 0) + 1);
    }
    let open = 0; for (const n of e.values()) if (n === 1) open++;
    return open;
  };
  assert.equal(openEdges(k.split.indices, k.positions, k.split.nv), openEdges(c.indices, c.positions, c.nv));
  for (let i = 0; i < k.split.nv; i++) {
    if (k.split.seam[i]) assert.equal(k.border[i], 0);
    else assert.ok(k.border[i] > 0, `vertex ${i} off the cut has border 0`);
  }
  // the original vertices keep their numbers and places
  for (let i = 0; i < 3 * c.nv; i++) assert.equal(k.positions[i], c.positions[i]);
});

test('bmcSplitByLabel cuts a two- and a three-region triangle along the border, winding kept', () => {
  // one triangle per case; labels 0/1(/2); no smoothed field, so the cut is at the edge midpoints
  const two = bmcSplitByLabel(new Uint32Array([0, 1, 2]), new Int16Array([0, 1, 1]), 3, null, 0);
  assert.equal(two.indices.length / 3, 3);
  assert.equal(two.nv, 3 + 4);   // two border points, each once per side
  const three = bmcSplitByLabel(new Uint32Array([0, 1, 2]), new Int16Array([0, 1, 2]), 3, null, 0);
  assert.equal(three.indices.length / 3, 6);
  // every output triangle is single-label
  for (const s of [two, three]) for (let t = 0; t < s.indices.length; t += 3) {
    const a = s.labels[s.indices[t]];
    assert.ok(a === s.labels[s.indices[t + 1]] && a === s.labels[s.indices[t + 2]]);
  }
  // positions of the parents' weights: a border point on edge 0-1 sits at its midpoint
  const P = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  const at = (s, v) => { const k = v - 3; let x = 0, y = 0; for (let j = 0; j < 3; j++) { x += s.weights[3 * k + j] * P[3 * s.parents[3 * k + j]]; y += s.weights[3 * k + j] * P[3 * s.parents[3 * k + j] + 1]; } return [x, y]; };
  const pts = []; for (let v = 3; v < two.nv; v++) pts.push(at(two, v).map((q) => +q.toFixed(3)).join(','));
  assert.ok(pts.includes('0.5,0') && pts.includes('0,0.5'), pts.join(' '));
  // the corner's piece keeps the input's (counter-clockwise) winding
  const [a, b, cc] = [two.indices[0], two.indices[1], two.indices[2]];
  const pa = a < 3 ? [P[3 * a], P[3 * a + 1]] : at(two, a), pb = b < 3 ? [P[3 * b], P[3 * b + 1]] : at(two, b), pc = cc < 3 ? [P[3 * cc], P[3 * cc + 1]] : at(two, cc);
  assert.ok((pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]) > 0);
});

test('Broca and Wernicke exist on the left hemisphere only', () => {
  const { header } = asset();
  const c = cortex();
  const left = bmcPatches(bmcSideRegionIndex(c.attrs.label, header.cortical, header.leftOnly, 'left', CORTICAL_IDS), c.positions, CORTICAL_IDS);
  const right = bmcPatches(bmcSideRegionIndex(c.attrs.label, header.cortical, header.leftOnly, 'right', CORTICAL_IDS), c.positions, CORTICAL_IDS);
  assert.equal(left.size, 13);
  assert.equal(right.size, 11);
  for (const id of LEFT_ONLY) { assert.ok(left.has(id)); assert.ok(!right.has(id), `${id} on the right`); }
  for (const id of CORTICAL_IDS.filter((x) => !LEFT_ONLY.includes(x))) assert.ok(right.has(id), `${id} missing on the right`);
});

test('the patch layout is anatomically ordered (front to back, top to bottom)', () => {
  const { header } = asset();
  const c = cortex();
  const p = bmcPatches(bmcSideRegionIndex(c.attrs.label, header.cortical, header.leftOnly, 'left', CORTICAL_IDS), c.positions, CORTICAL_IDS);
  const mean = (id) => {
    const v = p.get(id).verts; let x = 0, y = 0, z = 0;
    for (const i of v) { x += c.positions[3 * i]; y += c.positions[3 * i + 1]; z += c.positions[3 * i + 2]; }
    return { x: x / v.length, y: y / v.length, z: z / v.length };
  };
  const m = Object.fromEntries(CORTICAL_IDS.map((id) => [id, mean(id)]));
  // +z is anterior
  assert.ok(m.dlpfc.z > m.m1.z && m.m1.z > m.s1.z && m.s1.z > m.ppc.z && m.ppc.z > m.v1.z);
  assert.ok(m.broca.z > m.a1.z && m.a1.z > m.wernicke.z);
  assert.ok(m.vmpfc_ofc.y < m.dlpfc.y, 'orbitofrontal is below dlPFC');
  assert.ok(m.ffa.y < m.mt_v5.y, 'the fusiform face area is on the underside');
  assert.ok(m.v1.z < -0.8, 'V1 is at the occipital pole');
  assert.ok(m.acc.x < 0.25, 'ACC is on the medial wall');
});

/* ------------------------------------------------------------------ pure loader helpers */

/** Tiny encoder mirroring tools/bake_brain.py, to round-trip the container format. */
function varints(vals) {
  const out = [];
  for (let v of vals) { do { let b = v % 128; v = Math.floor(v / 128); if (v > 0) b |= 128; out.push(b); } while (v > 0); }
  return out;
}
function encodeTiny() {
  const nv = 4, q = [[0, 0, 0], [3, 0, 0], [0, 5, 0], [0, 0, 7]];
  const zz = (d) => (d >= 0 ? 2 * d : -2 * d - 1);
  const pos = [];
  for (let k = 0; k < 3; k++) { let prev = 0; for (let i = 0; i < nv; i++) { pos.push(...varints([zz(q[i][k] - prev)])); prev = q[i][k]; } }
  const tri = [0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2];
  let hw = 0; const codes = [];
  for (const v of tri) { codes.push(hw - v); if (v === hw) hw++; }
  const idx = varints(codes);
  const label = [1, 1, 2, 0];
  const depth = [10, 20, 5, 250];
  const ddepth = depth.map((v, i) => (v - (i ? depth[i - 1] : 0) + 256) & 255);
  const blob = [];
  const put = (arr) => { const off = blob.length; blob.push(...arr); return [off, arr.length]; };
  const meta = {
    name: 'tiny', region: null, kind: 'cortex', mirror: true, nv, nt: 4,
    qmin: [-1, -2, -3], qstep: [0.5, 0.25, 0.125],
  };
  meta.pos = put(pos); meta.idx = put(idx); meta.attrs = { label: put(label), depth: put(ddepth) };
  let json = JSON.stringify({ version: 1, cortical: ['a', 'b'], leftOnly: ['b'], meshes: [meta] });
  while (json.length % 4) json += ' ';
  const head = new Uint8Array(12);
  head.set([...BMC_MAGIC].map((ch) => ch.charCodeAt(0)), 0);
  new DataView(head.buffer).setUint32(4, 1, true);
  new DataView(head.buffer).setUint32(8, json.length, true);
  return new Uint8Array([...head, ...Buffer.from(json, 'ascii'), ...blob]);
}

test('codec round-trip: positions, indices and attributes of a tiny mesh', () => {
  const bytes = encodeTiny();
  const d = bmcDecode(bytes);
  const m = d.meshes[0];
  assert.equal(m.nv, 4); assert.equal(m.nt, 4); assert.equal(m.mirror, true);
  assert.deepEqual([...m.positions], [-1, -2, -3, 0.5, -2, -3, -1, -0.75, -3, -1, -2, -2.125]);
  assert.deepEqual([...m.indices], [0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2]);
  assert.deepEqual([...m.attrs.label], [1, 1, 2, 0]);
  assert.deepEqual([...m.attrs.depth], [10, 20, 5, 250]);
  // and through base64, as the browser gets it
  const again = bmcDecode(bmcFromBase64(Buffer.from(bytes).toString('base64')));
  assert.deepEqual([...again.meshes[0].positions], [...m.positions]);
});

test('malformed assets throw (so the loader falls back) instead of producing garbage', () => {
  const good = encodeTiny();
  assert.throws(() => bmcDecode(new Uint8Array(4)), /too short/);
  const badMagic = good.slice(); badMagic[0] = 0x58;
  assert.throws(() => bmcDecode(badMagic), /bad magic/);
  const badVer = good.slice(); new DataView(badVer.buffer).setUint32(4, 99, true);
  assert.throws(() => bmcDecode(badVer), /version/);
  assert.throws(() => bmcDecode(good.slice(0, good.length - 3)), /ended early|out of range/);
  // an index stream that points past the vertex count
  assert.throws(() => bmcDecodeIndices(new Uint8Array(varints([0, 0, 0])), 1, 1), /index out of range/);
  assert.throws(() => bmcDecode('not bytes'), /too short/);
});

test('bmcWantAnatomy: ?brain=procedural (proc, fallback) forces the procedural brain', () => {
  assert.equal(bmcWantAnatomy(''), true);
  assert.equal(bmcWantAnatomy('?mode=atlas'), true);
  assert.equal(bmcWantAnatomy('?brain=atlas'), true);
  for (const v of ['procedural', 'PROCEDURAL', 'proc', 'fallback']) {
    assert.equal(bmcWantAnatomy(`?brain=${v}`), false, v);
    assert.equal(bmcWantAnatomy(`?mode=atlas&brain=${v}`), false, v);
  }
});

test('bmcSideRegionIndex maps asset labels to CORTICAL_IDS and drops left-only ids on the right', () => {
  const label = new Uint8Array([0, 1, 2, 3, 9]);
  const left = bmcSideRegionIndex(label, ['v1', 'broca', 'm1'], ['broca'], 'left', CORTICAL_IDS);
  const right = bmcSideRegionIndex(label, ['v1', 'broca', 'm1'], ['broca'], 'right', CORTICAL_IDS);
  assert.deepEqual([...left], [-1, CORTICAL_IDS.indexOf('v1'), CORTICAL_IDS.indexOf('broca'), CORTICAL_IDS.indexOf('m1'), -1]);
  assert.deepEqual([...right], [-1, CORTICAL_IDS.indexOf('v1'), -1, CORTICAL_IDS.indexOf('m1'), -1]);
});

test('bmcPatches: centroids sit on a patch vertex, preferring crowns away from the border', () => {
  // 5 vertices of one patch on a line; vertex 2 is the mean but in a sulcus, 3 is on a crown
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4, 0, 0]);
  const idx = new Int16Array([0, 0, 0, 0, 0]);
  const plain = bmcPatches(idx, pos, ['x']);
  assert.deepEqual(plain.get('x').centroid, [2, 0, 0]);
  assert.deepEqual([...plain.get('x').verts], [0, 1, 2, 3, 4]);
  const crown = new Uint8Array([200, 200, 0, 200, 200]);
  // crown candidates 0,1,3,4: 1 and 3 tie for nearest to the mean, the first wins
  assert.deepEqual(bmcPatches(idx, pos, ['x'], crown).get('x').centroid, [1, 0, 0]);
  // vertex 3 sits on the patch border, so only 0, 1, 4 qualify -> 1
  const border = new Uint8Array([200, 200, 0, 0, 200]);
  const crown2 = new Uint8Array([200, 0, 0, 200, 200]);
  assert.deepEqual(bmcPatches(idx, pos, ['x'], crown2).get('x').centroid, [3, 0, 0]);
  assert.deepEqual(bmcPatches(idx, pos, ['x'], new Uint8Array([200, 200, 0, 200, 200]), border).get('x').centroid, [1, 0, 0]);
  const border2 = new Uint8Array([0, 0, 0, 200, 0]);
  // too few candidates (needs >= 3) -> falls back to the plain nearest-to-mean vertex
  assert.deepEqual(bmcPatches(idx, pos, ['x'], crown, border2).get('x').centroid, [2, 0, 0]);
});

test('bmcMedialWeight is 1 on the flat midline face and 0 on the lateral convexity', () => {
  const pos = new Float32Array([0.01, 0, 0, 0.9, 0, 0]);
  const nrm = new Float32Array([-1, 0, 0, 1, 0, 0]);
  const w = bmcMedialWeight(pos, nrm);
  assert.ok(Math.abs(w[0] - 1) < 1e-6);
  assert.equal(w[1], 0);
});

test('the ACC (and only the ACC) counts as a medial-wall patch, so the medial cut opens for it', () => {
  // scene.js treats a patch as medial when its mean bmcMedialWeight is above BRAIN_MEDIAL_PATCH;
  // the T1 cortex once dropped the ACC below the old 0.5 and the cut silently stopped opening.
  const thr = +(readFileSync(path.join(root, 'src/brain/scene.js'), 'utf8').match(/const BRAIN_MEDIAL_PATCH = ([0-9.]+);/) || [])[1];
  assert.ok(thr > 0 && thr < 1, 'BRAIN_MEDIAL_PATCH not found');
  const { header } = asset();
  const c = cortex();
  const P = c.positions, I = c.indices, n = c.nv;
  const N = new Float32Array(3 * n);   // area-weighted vertex normals, as three's computeVertexNormals
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], e = I[t + 2];
    const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
    const vx = P[3 * e] - P[3 * a], vy = P[3 * e + 1] - P[3 * a + 1], vz = P[3 * e + 2] - P[3 * a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, e]) { N[3 * k] += nx; N[3 * k + 1] += ny; N[3 * k + 2] += nz; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(N[3 * i], N[3 * i + 1], N[3 * i + 2]) || 1;
    N[3 * i] /= l; N[3 * i + 1] /= l; N[3 * i + 2] /= l;
  }
  const w = bmcMedialWeight(P, N);
  const sum = new Map();
  for (let i = 0; i < n; i++) {
    const k = c.attrs.label[i];
    if (!k) continue;
    const id = header.cortical[k - 1];
    const s = sum.get(id) || [0, 0]; s[0] += w[i]; s[1]++; sum.set(id, s);
  }
  for (const [id, [s, k]] of sum) {
    const m = s / k;
    if (id === 'acc') assert.ok(m > thr + 0.05, `acc medial weight ${m.toFixed(2)} is not clearly above ${thr}`);
    else assert.ok(m < thr - 0.05, `${id} medial weight ${m.toFixed(2)} is not clearly below ${thr}`);
  }
});

test('V1 counts as a back patch and FFA/V4 as underside patches, so Pathways turns to them', () => {
  // scene.js (brainPatchFacing) takes the area-weighted mean -z / -y normal of each patch's own
  // triangles and compares it with BRAIN_POSTERIOR_PATCH / BRAIN_VENTRAL_PATCH_ATLAS. On the folded
  // T1 cortex the old bars were never reached and step 1 of "Recognizing a Face" stayed side-on.
  const scn = readFileSync(path.join(root, 'src/brain/scene.js'), 'utf8');
  const back = +(scn.match(/const BRAIN_POSTERIOR_PATCH = ([0-9.]+);/) || [])[1];
  const down = +(scn.match(/const BRAIN_VENTRAL_PATCH_ATLAS = ([0-9.]+);/) || [])[1];
  assert.ok(back > 0 && down > 0, 'thresholds not found');
  const { header } = asset();
  const c = cortex();
  const P = c.positions, I = c.indices, L = c.attrs.label;
  const acc = new Map();
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], e = I[t + 2];
    if (!L[a] || L[a] !== L[b] || L[a] !== L[e]) continue;
    const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
    const vx = P[3 * e] - P[3 * a], vy = P[3 * e + 1] - P[3 * a + 1], vz = P[3 * e + 2] - P[3 * a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const id = header.cortical[L[a] - 1];
    const s = acc.get(id) || [0, 0, 0];
    s[0] -= nz; s[1] -= ny; s[2] += Math.hypot(nx, ny, nz);
    acc.set(id, s);
  }
  const m = (id) => { const s = acc.get(id); return { back: s[0] / s[2], down: s[1] / s[2] }; };
  assert.ok(m('v1').back > back + 0.04, `v1 back ${m('v1').back.toFixed(2)} is not clearly above ${back}`);
  for (const id of ['ffa', 'v4']) assert.ok(m(id).down > down + 0.08, `${id} down ${m(id).down.toFixed(2)} is not clearly above ${down}`);
  // lateral patches must stay below both bars (else they would be x-rayed and flown to for nothing)
  for (const id of ['broca', 'wernicke', 'a1', 'm1', 's1', 'ppc', 'mt_v5', 'dlpfc']) {
    assert.ok(m(id).back < back - 0.05, `${id} back ${m(id).back.toFixed(2)} is not clearly below ${back}`);
    assert.ok(m(id).down < down - 0.08, `${id} down ${m(id).down.toFixed(2)} is not clearly below ${down}`);
  }
});

/* ------------------------------------------------------------------ fallback path */

const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const IMPORT_RE = /^\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]\s*;?\s*$/;
function loadAnatomyScope(sandbox) {
  const src = ['src/brain/parcellation.js', 'src/brain/meshcodec.js', 'src/brain/anatomy.js'].map((f) => read(f).split('\n')
    .map((l) => (IMPORT_RE.test(l) ? '' : l.startsWith('export ') ? l.slice(7) : l)).join('\n')).join('\n') +
    '\n;({ brainLoadAnatomy, brainBuildAnatomy })';
  const base = {
    THREE: new Proxy({}, { get() { throw new Error('THREE touched'); } }),
    regionColor: () => 0, brainStructureMaterial: () => null,
    Math, Uint8Array, Int16Array, Uint32Array, Float32Array, Float64Array, DataView, JSON, Map, Set, Promise,
    setTimeout, clearTimeout, URL, Buffer,
  };
  return vm.runInNewContext(src, vm.createContext({ ...base, ...sandbox }), { filename: 'anatomy-bundle.js' });
}
const fakeRenderer = { getContext: () => ({ getExtension: () => ({}) }), capabilities: { isWebGL2: true } };

test('scene.js falls back to the procedural brain whenever the loader returns null', () => {
  const scene = read('src/brain/scene.js');
  assert.match(scene, /\(await brainLoadAnatomy\(renderer, opts\)\)\s*\|\|\s*buildBrain\(\)/);
  assert.match(scene, /anatomy\s*=\s*brain\.anatomy === 'atlas' \? 'atlas' : 'procedural'/);
});

test('brainLoadAnatomy returns null (no throw, no THREE) when forced off, missing, or broken', async () => {
  const warns = [];
  const consoleStub = { warn: (...a) => warns.push(a.join(' ')), error: (...a) => assert.fail('console.error: ' + a.join(' ')) };
  // forced off by option and by query parameter
  let s = loadAnatomyScope({ window: {}, console: consoleStub, location: { search: '' } });
  assert.equal(await s.brainLoadAnatomy(fakeRenderer, { anatomy: 'procedural' }), null);
  s = loadAnatomyScope({ window: {}, console: consoleStub, location: { search: '?brain=procedural' } });
  assert.equal(await s.brainLoadAnatomy(fakeRenderer), null);
  // asset script missing (no document to inject into, no global)
  s = loadAnatomyScope({ window: {}, console: consoleStub, location: { search: '' } });
  assert.equal(await s.brainLoadAnatomy(fakeRenderer), null);
  // device without 32-bit indices
  const weak = { getContext: () => ({ getExtension: () => null }), capabilities: { isWebGL2: false } };
  s = loadAnatomyScope({ window: { CG_BRAIN_MESH: 'A'.repeat(100) }, console: consoleStub, location: { search: '' } });
  assert.equal(await s.brainLoadAnatomy(weak), null);
  // broken asset: decodes to garbage -> console.warn, null
  s = loadAnatomyScope({ window: { CG_BRAIN_MESH: 'A'.repeat(100) }, console: consoleStub, location: { search: '' } });
  assert.equal(await s.brainLoadAnatomy(fakeRenderer), null);
  assert.equal(warns.length, 1);
  assert.match(warns[0], /procedural brain/);
});

test('vercel.json: the SPA catch-all rewrite does not swallow /brain-mesh.js', () => {
  const v = JSON.parse(read('vercel.json'));
  for (const r of v.rewrites || []) {
    if (r.destination !== '/index.html') continue;
    const re = new RegExp('^' + r.source + '$');
    assert.ok(!re.test('/brain-mesh.js'), `rewrite ${r.source} would serve index.html for the mesh script`);
    assert.ok(re.test('/') && re.test('/atlas') && re.test('/some/deep/link'), 'the SPA fallback must still work');
  }
});
