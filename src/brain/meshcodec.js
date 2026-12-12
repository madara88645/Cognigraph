// brain/meshcodec.js — decoder for the baked anatomical brain asset (tools/bake_brain.py).
// PURE: no THREE, no DOM, no top-level side effects, so node --test can run it on the real asset.
//
// Container (little endian):  'CGBM' | u32 version | u32 jsonLength | JSON (space-padded to 4) | blob
// Each mesh in JSON.meshes carries [offset, length] pairs into the blob:
//   pos   : x/y/z quantised (14 bits by default) over the mesh box, each axis a run of zigzag-delta LEB128 varints (planar)
//   idx   : per index, varint (highWater - index); vertices are numbered in first-use order
//   attrs : label raw u8 (0 = none, k = cortical[k-1]); border/depth/curv u8 delta-coded mod 256

export const BMC_VERSION = 1;
export const BMC_MAGIC = 'CGBM';

/** base64 -> Uint8Array, in the browser (atob) and in node (Buffer). */
export function bmcFromBase64(b64) {
  if (typeof atob === 'function') {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  // eslint-disable-next-line no-undef
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

/** Read `count` LEB128 varints starting at `bytes[pos]`; returns { values, pos }. */
function bmcVarints(bytes, pos, end, count, out) {
  let i = 0;
  while (i < count) {
    if (pos >= end) throw new Error('brain asset: varint stream ended early');
    let v = 0, shift = 0, b;
    do {
      b = bytes[pos++];
      v += (b & 0x7f) * Math.pow(2, shift);
      shift += 7;
    } while (b & 0x80);
    out[i++] = v;
  }
  return pos;
}

function bmcSlice(blob, pair) {
  if (!Array.isArray(pair) || pair.length !== 2) throw new Error('brain asset: bad block');
  const [off, len] = pair;
  if (off < 0 || len < 0 || off + len > blob.length) throw new Error('brain asset: block out of range');
  return blob.subarray(off, off + len);
}

/** Positions as a Float32Array (nv*3), de-quantised into the app frame. */
export function bmcDecodePositions(bytes, nv, qmin, qstep) {
  const out = new Float32Array(nv * 3);
  const tmp = new Float64Array(nv);
  let pos = 0;
  for (let k = 0; k < 3; k++) {
    pos = bmcVarints(bytes, pos, bytes.length, nv, tmp);
    let q = 0;
    for (let i = 0; i < nv; i++) {
      const z = tmp[i];
      q += (z % 2 === 0) ? z / 2 : -(z + 1) / 2;
      out[i * 3 + k] = qmin[k] + q * qstep[k];
    }
  }
  return out;
}

/** Triangle indices (Uint32Array, nt*3). */
export function bmcDecodeIndices(bytes, nt, nv) {
  const n = nt * 3;
  const codes = new Float64Array(n);
  bmcVarints(bytes, 0, bytes.length, n, codes);
  const out = new Uint32Array(n);
  let hw = 0;
  for (let i = 0; i < n; i++) {
    const v = hw - codes[i];
    if (v < 0 || v >= nv) throw new Error('brain asset: index out of range');
    out[i] = v;
    if (v === hw) hw++;
  }
  return out;
}

/** u8 attribute; every one except `label` is delta-coded mod 256. */
export function bmcDecodeAttr(bytes, name) {
  const out = new Uint8Array(bytes.length);
  if (name === 'label') { out.set(bytes); return out; }
  let acc = 0;
  for (let i = 0; i < bytes.length; i++) { acc = (acc + bytes[i]) & 255; out[i] = acc; }
  return out;
}

/** Optional, octahedrally packed direction of ambient light. Decode on the
 * uncut mesh: interpolating bytes over an octahedron seam would leave a stripe. */
export function bmcBentNormals(attrs) {
  const { bentX, bentY } = attrs;
  if (!bentX || !bentY || bentX.length !== bentY.length) return null;
  const out = new Float32Array(3 * bentX.length);
  for (let i = 0; i < bentX.length; i++) {
    let x = 2 * bentX[i] / 255 - 1, y = 2 * bentY[i] / 255 - 1;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) {
      const x0 = x;
      x = (1 - Math.abs(y)) * Math.sign(x);
      y = (1 - Math.abs(x0)) * Math.sign(y);
    }
    const length = Math.sqrt(x * x + y * y + z * z);
    out[i * 3] = x / length; out[i * 3 + 1] = y / length; out[i * 3 + 2] = z / length;
  }
  return out;
}

/**
 * Parse the whole container. Returns { header, meshes: [{ name, region, kind, mirror, nv, nt,
 * positions: Float32Array, indices: Uint32Array, attrs: { label?, border?, depth?, curv? } }] }.
 * Throws on anything malformed; the caller falls back to the procedural brain.
 */
export function bmcDecode(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) throw new Error('brain asset: too short');
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== BMC_MAGIC) throw new Error('brain asset: bad magic');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = dv.getUint32(4, true);
  if (version !== BMC_VERSION) throw new Error('brain asset: unsupported version ' + version);
  const jl = dv.getUint32(8, true);
  if (12 + jl > bytes.length) throw new Error('brain asset: header out of range');
  let json = '';
  const hb = bytes.subarray(12, 12 + jl);
  if (typeof TextDecoder === 'function') json = new TextDecoder('utf-8').decode(hb);
  else for (let i = 0; i < hb.length; i++) json += String.fromCharCode(hb[i]);
  const header = JSON.parse(json);
  const blob = bytes.subarray(12 + jl);
  const meshes = [];
  for (const m of header.meshes || []) {
    const nv = m.nv | 0, nt = m.nt | 0;
    if (nv <= 0 || nt <= 0) throw new Error('brain asset: empty mesh ' + m.name);
    const attrs = {};
    for (const k of Object.keys(m.attrs || {})) {
      const a = bmcDecodeAttr(bmcSlice(blob, m.attrs[k]), k);
      if (a.length !== nv) throw new Error('brain asset: attribute length ' + m.name + '.' + k);
      attrs[k] = a;
    }
    meshes.push({
      name: m.name, region: m.region || null, kind: m.kind, mirror: !!m.mirror, nv, nt,
      positions: bmcDecodePositions(bmcSlice(blob, m.pos), nv, m.qmin, m.qstep),
      indices: bmcDecodeIndices(bmcSlice(blob, m.idx), nt, nv),
      attrs,
    });
  }
  return { header, meshes };
}

/* ------------------------------------------------------------ pure helpers for the loader */

/**
 * Should the page try the anatomical mesh at all? `?brain=procedural` (or `?brain=proc`)
 * forces the procedural fallback — used by tests and as a manual escape hatch.
 */
export function bmcWantAnatomy(search) {
  const m = /[?&]brain=([^&#]*)/.exec(search || '');
  if (!m) return true;
  const v = decodeURIComponent(m[1]).toLowerCase();
  return !(v === 'procedural' || v === 'proc' || v === 'fallback');
}

/**
 * Per-vertex index into `corticalIds` (-1 = no region) for one hemisphere. The asset stores the
 * LEFT hemisphere's labels; on the right the left-only regions (Broca, Wernicke) are dropped.
 */
export function bmcSideRegionIndex(label, assetCortical, leftOnly, side, corticalIds) {
  const map = assetCortical.map((id) => {
    if (side !== 'left' && leftOnly.includes(id)) return -1;
    return corticalIds.indexOf(id);
  });
  const out = new Int16Array(label.length);
  for (let i = 0; i < label.length; i++) {
    const k = label[i];
    out[i] = k > 0 && k <= map.length ? map[k - 1] : -1;
  }
  return out;
}

/**
 * Vertex lists and centroids per cortical patch. The centroid is the mean of the patch's
 * vertices SNAPPED to the patch vertex nearest to it, so it sits on the surface (a plain mean of
 * a curved patch floats inside the brain). With `crown` (and `border`) (u8 sulcal depth, 255 = gyral crown) the
 * snap only considers vertices on the crowns, so the centroid is not at the bottom of a sulcus
 * where a neighbouring gyrus hides it. Returns Map id -> { verts: Uint32Array, centroid: [x,y,z] }.
 */
export function bmcPatches(regionIdx, positions, corticalIds, crown, border) {
  const lists = new Map();
  for (let i = 0; i < regionIdx.length; i++) {
    const r = regionIdx[i];
    if (r < 0) continue;
    const id = corticalIds[r];
    let l = lists.get(id); if (!l) { l = []; lists.set(id, l); }
    l.push(i);
  }
  const out = new Map();
  for (const [id, l] of lists) {
    const verts = Uint32Array.from(l);
    let cx = 0, cy = 0, cz = 0;
    for (const i of verts) { cx += positions[3 * i]; cy += positions[3 * i + 1]; cz += positions[3 * i + 2]; }
    cx /= verts.length; cy /= verts.length; cz /= verts.length;
    let cand = verts;
    if (crown) {
      // on a crown, and (with `border`, u8, 255 = 3 mm or more inside) away from the patch edge
      const top = verts.filter((i) => crown[i] >= 150 && (!border || border[i] >= 150));
      if (top.length >= Math.max(3, verts.length * 0.05)) cand = top;
    }
    let best = cand[0], bd = Infinity;
    for (const i of cand) {
      const dx = positions[3 * i] - cx, dy = positions[3 * i + 1] - cy, dz = positions[3 * i + 2] - cz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    out.set(id, { verts, centroid: [positions[3 * best], positions[3 * best + 1], positions[3 * best + 2]] });
  }
  return out;
}

/** Medial-wall weight per vertex (hemisphere-local frame, +x lateral): 1 on the flat inner face. */
export function bmcMedialWeight(positions, normals) {
  const n = positions.length / 3;
  const out = new Float32Array(n);
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < n; i++) {
    out[i] = ss(0.15, 0.65, -normals[3 * i]) * (1 - ss(0.06, 0.26, positions[3 * i]));
  }
  return out;
}

/* ------------------------------------------- crisp region borders (load time, atlas cortex) */
// The asset labels VERTICES, so a region border runs through the triangles that straddle it: any
// per-vertex colour or weight blends across them, and a threshold on the baked border distance cuts
// the fill one vertex ring short of the real edge (a jagged, stepped rim). At load the labels are
// cleaned (stray pieces folded into their neighbour), smoothed, and every straddling triangle is
// cut along the smoothed border, with the new border vertices duplicated per side. Each triangle
// then belongs to exactly one region, a selection fills right up to the true border, and
// `bmcSeamDistance` gives the shader a field that is 0 exactly on it (for a thin, even outline).

/** Vertex adjacency (CSR): the one-ring neighbours of every vertex, each listed once. */
export function bmcAdjacency(indices, nv) {
  const start = new Uint32Array(nv + 1);
  for (let t = 0; t < indices.length; t++) start[indices[t] + 1] += 2;
  for (let i = 0; i < nv; i++) start[i + 1] += start[i];
  const adj = new Uint32Array(start[nv]);
  const fill = start.slice(0, nv);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    adj[fill[a]++] = b; adj[fill[a]++] = c; adj[fill[b]++] = a;
    adj[fill[b]++] = c; adj[fill[c]++] = a; adj[fill[c]++] = b;
  }
  // each neighbour once (an interior edge is listed by both of its triangles)
  const ustart = new Uint32Array(nv + 1), uadj = new Uint32Array(adj.length);
  let w = 0;
  for (let v = 0; v < nv; v++) {
    ustart[v] = w;
    const s = start[v], e = start[v + 1];
    for (let k = s; k < e; k++) {
      const u = adj[k];
      let dup = false;
      for (let j = ustart[v]; j < w; j++) if (uadj[j] === u) { dup = true; break; }
      if (!dup) uadj[w++] = u;
    }
  }
  ustart[nv] = w;
  return { start: ustart, adj: uadj.subarray(0, w) };
}

/**
 * Fold stray label pieces into their neighbours. A region piece smaller than `minShare` of the
 * region's largest piece, and an unlabelled hole of fewer than `holeMax` vertices, takes the label
 * most of its outside neighbours carry. `labels`: Int16Array, -1 = no region. Returns a new array.
 */
export function bmcCleanLabels(labels, indices, nv, { minShare = 0.2, holeMax = 400, adjacency } = {}) {
  const { start, adj } = adjacency || bmcAdjacency(indices, nv);
  const lab = Int16Array.from(labels);
  const comp = new Int32Array(nv);
  const stack = new Int32Array(nv);
  for (let pass = 0; pass < 4; pass++) {
    comp.fill(-1);
    const sizes = [], labOf = [];
    for (let s = 0; s < nv; s++) {
      if (comp[s] >= 0) continue;
      const k = sizes.length, L = lab[s];
      let top = 0, n = 0; stack[top++] = s; comp[s] = k;
      while (top) {
        const v = stack[--top]; n++;
        for (let e = start[v]; e < start[v + 1]; e++) { const u = adj[e]; if (comp[u] < 0 && lab[u] === L) { comp[u] = k; stack[top++] = u; } }
      }
      sizes.push(n); labOf.push(L);
    }
    const biggest = new Map();
    for (let k = 0; k < sizes.length; k++) biggest.set(labOf[k], Math.max(biggest.get(labOf[k]) || 0, sizes[k]));
    const small = sizes.map((n, k) => (labOf[k] < 0 ? n < holeMax && n < biggest.get(-1) : n < minShare * biggest.get(labOf[k])));
    if (!small.some(Boolean)) break;
    const votes = new Map();   // component -> Map(label -> count)
    for (let v = 0; v < nv; v++) {
      const k = comp[v]; if (!small[k]) continue;
      for (let e = start[v]; e < start[v + 1]; e++) {
        const u = adj[e]; if (comp[u] === k) continue;
        let m = votes.get(k); if (!m) votes.set(k, m = new Map());
        m.set(lab[u], (m.get(lab[u]) || 0) + 1);
      }
    }
    const to = new Map();
    for (const [k, m] of votes) { let best = null, bn = -1; for (const [L, n] of m) if (n > bn) { bn = n; best = L; } to.set(k, best); }
    let changed = 0;
    for (let v = 0; v < nv; v++) { const k = comp[v]; if (small[k] && to.has(k)) { lab[v] = to.get(k); changed++; } }
    if (!changed) break;
  }
  return lab;
}

/**
 * Smoothed one-hot label field near the borders: `iters` Jacobi passes of a half-weighted
 * neighbour mean, run only where a pass can change anything (within iters+1 rings of a border).
 * Returns { labels: argmax (Int16Array), S: Float32Array nv*K, K } with channel = label + 1.
 */
export function bmcSmoothLabels(labels, indices, nv, { iters = 6, adjacency } = {}) {
  const { start, adj } = adjacency || bmcAdjacency(indices, nv);
  let K = 1;
  for (let i = 0; i < nv; i++) if (labels[i] + 2 > K) K = labels[i] + 2;
  let S = new Float32Array(nv * K), T = new Float32Array(nv * K);
  for (let i = 0; i < nv; i++) S[i * K + labels[i] + 1] = 1;
  // rings from the border (BFS), capped
  const ring = new Uint8Array(nv).fill(255);
  let front = [];
  for (let v = 0; v < nv; v++) for (let e = start[v]; e < start[v + 1]; e++) if (labels[adj[e]] !== labels[v]) { ring[v] = 0; front.push(v); break; }
  for (let r = 1; r <= iters + 1 && front.length; r++) {
    const next = [];
    for (const v of front) for (let e = start[v]; e < start[v + 1]; e++) { const u = adj[e]; if (ring[u] === 255) { ring[u] = r; next.push(u); } }
    front = next;
  }
  const active = [];
  for (let v = 0; v < nv; v++) if (ring[v] <= iters) active.push(v);
  // the labels within `iters` rings of each active vertex: the only channels a pass can make non-zero there
  let mask = new Uint32Array(nv), m2 = new Uint32Array(nv);
  for (let v = 0; v < nv; v++) mask[v] = 1 << ((labels[v] + 1) & 31);
  for (let it = 0; it < iters; it++) {
    m2.set(mask);
    for (const v of active) { let m = mask[v]; for (let e = start[v]; e < start[v + 1]; e++) m |= mask[adj[e]]; m2[v] = m; }
    const t = mask; mask = m2; m2 = t;
  }
  const chans = active.map((v) => { const l = []; for (let c = 0; c < K; c++) if (mask[v] & (1 << c)) l.push(c); return l; });
  T.set(S);
  for (let it = 0; it < iters; it++) {
    for (let a = 0; a < active.length; a++) {
      const v = active[a], cs = chans[a];
      const s = start[v], e1 = start[v + 1], inv = 0.5 / Math.max(1, e1 - s), o = v * K;
      for (let j = 0; j < cs.length; j++) {
        const c = cs[j];
        let x = 0.5 * S[o + c];
        for (let e = s; e < e1; e++) x += inv * S[adj[e] * K + c];
        T[o + c] = x;
      }
    }
    for (let a = 0; a < active.length; a++) { const o = active[a] * K, cs = chans[a]; for (let j = 0; j < cs.length; j++) S[o + cs[j]] = T[o + cs[j]]; }
  }
  const out = Int16Array.from(labels);
  for (let a = 0; a < active.length; a++) {
    const v = active[a], o = v * K, cs = chans[a]; let best = labels[v] + 1;
    for (let j = 0; j < cs.length; j++) if (S[o + cs[j]] > S[o + best] + 1e-6) best = cs[j];
    out[v] = best - 1;
  }
  return { labels: out, S, K };
}

/**
 * Cut every triangle whose corners carry different labels along the border, where the smoothed
 * field S (from bmcSmoothLabels) of the two labels is equal (the edge midpoint where S disagrees
 * with the labels). Border vertices are duplicated per label, so nothing blends across.
 * Returns { indices, nv, labels, parents: Uint32Array(3 per new vertex), weights: Float32Array(3
 * per new vertex), seam: Uint8Array(nv) (1 on the border) }. Vertex i < nvIn keeps its index.
 */
export function bmcSplitByLabel(indices, labels, nvIn, S, K) {
  const par = [], wts = [], labOut = Array.from(labels);
  const edgeKey = new Map();
  let nv = nvIn;
  const g = (v, A, B) => (S ? S[v * K + A + 1] - S[v * K + B + 1] : (labels[v] === A ? 1 : -1));
  /** t along u->v of the border between labels[u] and labels[v] */
  const cross = (u, v) => {
    const A = labels[u], B = labels[v];
    const gu = g(u, A, B), gv = g(v, A, B);
    let t = gu > 0 && gv < 0 ? gu / (gu - gv) : 0.5;
    return Math.min(0.92, Math.max(0.08, t));
  };
  const add = (p, w, L) => { par.push(p[0], p[1], p[2]); wts.push(w[0], w[1], w[2]); labOut.push(L); return nv++; };
  /** the border vertex on edge u-v carrying label L (shared by both triangles on that edge) */
  const edgeVert = (u, v, L) => {
    const a = Math.min(u, v), b = Math.max(u, v), key = a * 4194304 + b, k2 = key + ':' + L;
    let r = edgeKey.get(k2);
    if (r === undefined) { const t = cross(a, b); r = add([a, b, a], [1 - t, t, 0], L); edgeKey.set(k2, r); }
    return r;
  };
  const tOf = (u, v) => { const a = Math.min(u, v), b = Math.max(u, v), t = cross(a, b); return u === a ? t : 1 - t; };
  const out = [];
  for (let f = 0; f < indices.length; f += 3) {
    const a = indices[f], b = indices[f + 1], c = indices[f + 2];
    const la = labels[a], lb = labels[b], lc = labels[c];
    if (la === lb && lb === lc) { out.push(a, b, c); continue; }
    if (la !== lb && lb !== lc && la !== lc) {
      // three regions meet: each corner keeps the quad (corner, edge point, centre, edge point)
      const tab = tOf(a, b), tbc = tOf(b, c), tca = tOf(c, a);
      // centre: mean of the three edge points, in barycentric terms
      const wa = ((1 - tab) + tca) / 3, wb = (tab + (1 - tbc)) / 3, wc = (tbc + (1 - tca)) / 3;
      const m = {};
      for (const L of [la, lb, lc]) m[L] = add([a, b, c], [wa, wb, wc], L);
      const q = (p, l, e1, e2) => { out.push(p, e1, m[l], p, m[l], e2); };
      q(a, la, edgeVert(a, b, la), edgeVert(c, a, la));
      q(b, lb, edgeVert(b, c, lb), edgeVert(a, b, lb));
      q(c, lc, edgeVert(c, a, lc), edgeVert(b, c, lc));
      continue;
    }
    // two regions: rotate so `p` is the odd corner, (p, q, r) in the original winding
    let p, qv, r;
    if (lb === lc) { p = a; qv = b; r = c; } else if (la === lc) { p = b; qv = c; r = a; } else { p = c; qv = a; r = b; }
    const lp = labels[p], lq = labels[qv];
    out.push(p, edgeVert(p, qv, lp), edgeVert(r, p, lp));
    const eq = edgeVert(p, qv, lq), er = edgeVert(r, p, lq);
    out.push(eq, qv, r, eq, r, er);
  }
  const seam = new Uint8Array(nv);
  for (let i = nvIn; i < nv; i++) seam[i] = 1;
  return {
    indices: Uint32Array.from(out), nv, labels: Int16Array.from(labOut),
    parents: Uint32Array.from(par), weights: Float32Array.from(wts), seam,
  };
}

/**
 * Distance along mesh edges from each vertex to the nearest seam vertex, divided by `limit`
 * and clamped to 1 (Dijkstra, stopped at `limit`). 0 exactly on a region border.
 */
export function bmcSeamDistance(indices, positions, nv, seam, limit) {
  const { start, adj } = bmcAdjacency(indices, nv);
  const d = new Float32Array(nv).fill(limit);
  // binary heap of (dist, vertex)
  const hv = [], hd = [];
  const push = (v, x) => {
    let i = hv.length; hv.push(v); hd.push(x);
    while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= x) break; hv[i] = hv[p]; hd[i] = hd[p]; i = p; }
    hv[i] = v; hd[i] = x;
  };
  const pop = () => {
    const v = hv[0], x = hd[0], lv = hv.pop(), lx = hd.pop();
    if (hv.length) {
      let i = 0; const n = hv.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hd[c + 1] < hd[c]) c++; if (hd[c] >= lx) break; hv[i] = hv[c]; hd[i] = hd[c]; i = c; }
      hv[i] = lv; hd[i] = lx;
    }
    return [v, x];
  };
  for (let v = 0; v < nv; v++) if (seam[v]) { d[v] = 0; push(v, 0); }
  while (hv.length) {
    const [v, x] = pop();
    if (x > d[v]) continue;
    for (let e = start[v]; e < start[v + 1]; e++) {
      const u = adj[e];
      const dx = positions[3 * u] - positions[3 * v], dy = positions[3 * u + 1] - positions[3 * v + 1], dz = positions[3 * u + 2] - positions[3 * v + 2];
      const y = x + Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (y < d[u]) { d[u] = y; push(u, y); }
    }
  }
  for (let v = 0; v < nv; v++) d[v] = Math.min(1, d[v] / limit);
  return d;
}

/** Interpolate a per-vertex array (itemSize per vertex) onto the vertices bmcSplitByLabel added. */
export function bmcLerpAttr(src, itemSize, nvIn, split) {
  const out = new (src.constructor)(split.nv * itemSize);
  out.set(src.subarray ? src.subarray(0, nvIn * itemSize) : src.slice(0, nvIn * itemSize));
  const P = split.parents, W = split.weights;
  for (let k = 0, v = nvIn; v < split.nv; v++, k++) {
    for (let c = 0; c < itemSize; c++) {
      out[v * itemSize + c] = W[3 * k] * src[P[3 * k] * itemSize + c] + W[3 * k + 1] * src[P[3 * k + 1] * itemSize + c] + W[3 * k + 2] * src[P[3 * k + 2] * itemSize + c];
    }
  }
  return out;
}

/**
 * The whole load-time border pass for one cortex: clean the (left hemisphere's) labels, smooth
 * them, clean again, cut the straddling triangles and measure the seam distance (1 = `limit`).
 * Returns { split, labels, positions, border } (see bmcSplitByLabel; labels are per output vertex).
 */
export function bmcCrispBorders(labels, indices, positions, nv, { limit = 0.04, iters = 6 } = {}) {
  const adjacency = bmcAdjacency(indices, nv);
  const clean = bmcCleanLabels(labels, indices, nv, { adjacency });
  const sm = bmcSmoothLabels(clean, indices, nv, { iters, adjacency });
  const lab = bmcCleanLabels(sm.labels, indices, nv, { adjacency });
  const split = bmcSplitByLabel(indices, lab, nv, sm.S, sm.K);
  const pos = bmcLerpAttr(positions, 3, nv, split);
  const border = bmcSeamDistance(split.indices, pos, split.nv, split.seam, limit);
  return { split, labels: split.labels, positions: pos, border };
}
