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
