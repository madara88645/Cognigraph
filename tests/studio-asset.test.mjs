// Exercise the default high-detail model with the real CGBM decoder. The
// lightweight teaching model keeps its separate budgets in brain-asset.test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { bmcDecode, bmcSideRegionIndex, bmcBentNormals, bmcCrispBorders } from '../src/brain/meshcodec.js';
import { CORTICAL_IDS } from '../src/brain/parcellation.js';
import { REGIONS } from '../src/data/regions.js';

const input = name => readFileSync(new URL('../src/assets/' + name, import.meta.url));
const { header, meshes } = bmcDecode(input('colin27.bin'));
const cortex = meshes.find(m => m.kind === 'cortex');
const labels = side => bmcSideRegionIndex(cortex.attrs.label, header.cortical, header.leftOnly, side, CORTICAL_IDS);

test('the studio surface maps all 28 teaching regions with the same handedness', () => {
  assert.equal(header.surface, 'colin27');
  for (const source of ['McGill University', 'Colin27', 'Allen Human Reference Atlas', 'MASSP']) {
    assert.ok(header.source.includes(source), source);
  }
  assert.ok(cortex.mirror);
  assert.deepEqual([...header.leftOnly].sort(), ['broca', 'wernicke']);
  const left = labels('left'), right = labels('right');
  const counts = Array(CORTICAL_IDS.length).fill(0);
  for (let i = 0; i < cortex.nv; i++) {
    if (left[i] >= 0) counts[left[i]]++;
    assert.ok(cortex.positions[i * 3] >= 0);
    assert.equal(right[i], header.leftOnly.includes(CORTICAL_IDS[left[i]]) ? -1 : left[i]);
  }
  counts.forEach((n, i) => assert.ok(n > 200, CORTICAL_IDS[i]));
  const deep = meshes.filter(m => m.kind === 'structure').map(m => m.region);
  assert.deepEqual([...CORTICAL_IDS, ...deep].sort(), REGIONS.map(r => r.id).sort());
});

test('the reconstructed hemisphere is a closed, consistently wound surface after compression', () => {
  const { nv, nt, indices, positions } = cortex;
  assert.ok(nt > 200000 && nt < 235000);
  assert.equal(indices.length, 3 * nt);
  assert.ok(positions.every(x => Number.isFinite(x) && Math.abs(x) < 1.4));
  // Count the two possible edge directions independently. A simple parity
  // check would also accept four faces sharing an edge.
  const edges = new Map();
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i], b = indices[i % 3 === 2 ? i - 2 : i + 1];
    if (a === b) assert.fail('Degenerate triangle ' + Math.floor(i / 3));
    const id = Math.min(a, b) * nv + Math.max(a, b);
    const side = a < b ? 1 : 2;
    const mask = edges.get(id) || 0;
    if (mask & side) assert.fail('Reused directed edge ' + a + ' to ' + b);
    edges.set(id, mask | side);
  }
  assert.equal(edges.size * 2, nt * 3);
  for (const mask of edges.values()) if (mask !== 3) assert.fail('Open edge');
});

test('crisp teaching borders stay pickable and fit the high-detail triangle budget', () => {
  const { indices, positions, nv } = cortex;
  const crisp = bmcCrispBorders(labels('left'), indices, positions, nv, { limit: 3 * 2.30 / 170 });
  const cut = crisp.split.indices;
  for (let t = 0; t < cut.length; t += 3) {
    const r = crisp.labels[cut[t]];
    if (r !== crisp.labels[cut[t + 1]] || r !== crisp.labels[cut[t + 2]]) assert.fail('Mixed face ' + t / 3);
  }
  const total = meshes.reduce((n, m) => n + (m === cortex ? cut.length / 3 : m.nt) * (m.mirror ? 2 : 1), 0);
  assert.ok(total < 575000, total + ' triangles');
});

test('baked visibility varies and octahedral lighting directions decode to unit vectors', () => {
  assert.equal(bmcBentNormals({}), null);
  assert.equal(bmcBentNormals({ bentX: [0], bentY: [] }), null);
  for (const name of ['cortex', 'cerebellum', 'brainstem']) {
    const { attrs, nv } = meshes.find(m => m.name === name);
    assert.equal(attrs.ao.length, nv);
    assert.ok(new Set(attrs.ao).size > 50, name);
    const dirs = bmcBentNormals(attrs);
    assert.equal(dirs.length, nv * 3);
    for (let i = 0; i < dirs.length; i += 3) {
      const length = Math.hypot(dirs[i], dirs[i + 1], dirs[i + 2]);
      if (!(Math.abs(length - 1) < 1e-6)) assert.fail(name + ' has invalid lighting at ' + i / 3);
    }
  }
});

test('illustrative capillaries are continuous paths inside the subject-space grid', () => {
  const bytes = input('filaments.bin');
  let i = 0, positive = 0, negative = 0, points = 0;
  while (i < bytes.length) {
    const n = bytes.readUInt16LE(i);
    i += 2;
    assert.ok(n >= 2 && i + n * 8 <= bytes.length);
    const sign = Math.sign(bytes.readInt16LE(i + 6));
    if (sign > 0) positive++;
    else negative++;
    let prev = null;
    for (let j = 0; j < n; j++, i += 8) {
      const p = [0, 2, 4].map(k => bytes.readInt16LE(i + k) / 20000);
      const radius = sign * bytes.readInt16LE(i + 6) / 1e6;
      assert.ok(radius > 0 && radius < .01);
      assert.ok(p[0] >= 0 && p[0] < 1 && Math.abs(p[1]) < .98 && Math.abs(p[2]) < 1.2);
      if (prev) assert.ok(Math.hypot(...p.map((x, k) => x - prev[k])) < .02);
      prev = p;
      points++;
    }
  }
  assert.equal(i, bytes.length);
  assert.ok(positive > 400 && negative > 300 && points > 25000);
});

test('the deployed pair contains the credited studio mesh and paths within their separate budget', () => {
  const script = readFileSync(new URL('../dist/brain-mesh.js', import.meta.url), 'ascii');
  const capture = key => Buffer.from(script.match(new RegExp('^window\\.' + key + '="([A-Za-z0-9+/=]+)";$', 'm'))[1], 'base64');
  assert.deepEqual(capture('CG_BRAIN_MESH'), input('colin27.bin'));
  assert.deepEqual(capture('CG_CORTICAL_ART'), input('filaments.bin'));
  assert.match(script, /1993-2009 Louis Collins/);
  for (const credit of ['Colin27', 'Allen Human Reference Atlas', 'MASSP 2.0', 'CC BY 4.0']) assert.ok(script.includes(credit));
  assert.ok(script.length < 3.5 * 1024 * 1024, 'studio asset exceeds 3.5 MiB');
  assert.ok(gzipSync(script, {level: 9}).length < 2.1 * 1024 * 1024, 'studio asset exceeds 2.1 MiB gzipped');
});
