// High-resolution material for the Colin27 edition. The branching paths
// are illustrative pigmentation on the reconstructed surface, never pick targets.
// Build a sparse 3D grid once; a fragment needs only its own short list of edges.
import * as THREE from 'three';
import { bmcFromBase64 } from './meshcodec.js';

function tissueTable(data, columns) {
  const width = 1024, height = Math.ceil(data.length / (width * columns));
  const values = new Float32Array(width * height * columns);
  values.set(data);
  const texture = new THREE.DataTexture(values, width, height, columns === 2 ? THREE.RGFormat : THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

function tissueGrid(bytes) {
  const dim = [36, 68, 84], offset = [.018, 1.014, 1.22];
  const scale = 34;
  const count = dim[0] * dim[1] * dim[2];
  const buckets = new Array(count);
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let index = 0;
  function vertex() {
    const p = [input.getInt16(index, true) / 20000, input.getInt16(index + 2, true) / 20000,
      input.getInt16(index + 4, true) / 20000, input.getInt16(index + 6, true) / 1000000];
    index += 8;
    return p;
  }
  while (index < input.byteLength) {
    let n = input.getUint16(index, true); index += 2;
    if (n < 2 || index + 8 * n > input.byteLength) throw new RangeError('Incomplete surface path');
    let a = vertex();
    while (--n > 0) {
      const b = vertex();
      if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > .02) throw new RangeError('Discontinuous surface path');
      const pad = Math.max(Math.abs(a[3]), Math.abs(b[3])) * 2.2 + .004;
      const lo = [], hi = [];
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.max(0, Math.floor((Math.min(a[k], b[k]) + offset[k] - pad) * scale));
        hi[k] = Math.min(dim[k] - 1, Math.floor((Math.max(a[k], b[k]) + offset[k] + pad) * scale));
      }
      const segment = [...a, ...b];
      for (let z = lo[2]; z <= hi[2]; z++) {
        for (let y = lo[1]; y <= hi[1]; y++) {
          const row = (z * dim[1] + y) * dim[0];
          for (let x = lo[0]; x <= hi[0]; x++) (buckets[row + x] ||= []).push(segment);
        }
      }
      a = b;
    }
  }
  const table = new Float32Array(count * 2);
  let size = 0;
  for (let i = 0; i < count; i++) {
    if (!buckets[i]) continue;
    table[2 * i] = size * 2;
    table[2 * i + 1] = buckets[i].length;
    size += buckets[i].length;
  }
  const data = new Float32Array(size * 8);
  let start = 0;
  for (const segments of buckets) {
    if (!segments) continue;
    for (const segment of segments) { data.set(segment, start); start += 8; }
  }
  return {
    uGrid: { value: tissueTable(table, 2) }, uPaths: { value: tissueTable(data, 4) },
    uCell: { value: new THREE.Vector4(dim[0], dim[1], dim[2], scale) },
    uCorner: { value: new THREE.Vector3(...offset) },
  };
}

function tissueNoise() {
  let state = 116722;
  const n = 64, values = new Uint8Array(n * n * n * 4);
  for (let i = 0; i < values.length; i++) {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    values[i] = state & 255;
  }
  const map = new THREE.Data3DTexture(values, n, n, n);
  map.format = THREE.RGBAFormat;
  map.type = THREE.UnsignedByteType;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.wrapS = map.wrapT = map.wrapR = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return map;
}

export function studioTextures(paths) {
  const result = { uGrain: { value: tissueNoise() } };
  // Pigmentation is independent of the tissue, picking and atlas labels.
  // A damaged path stream must leave the anatomical model usable.
  if (paths) {
    try { Object.assign(result, tissueGrid(bmcFromBase64(paths))); }
    catch { /* Keep the grain alone. */ }
  }
  return result;
}
