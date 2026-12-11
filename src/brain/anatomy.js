// brain/anatomy.js — Colin27 or compact ICBM surface with Allen Human Reference Atlas 3D
// 2020 and MASSP 2.0 teaching structures (see ASSETS-LICENSE.md), shipped as
// dist/brain-mesh.js (a plain script that sets window.CG_BRAIN_MESH to base64; a script element
// works from file:// where fetch() does not). brainLoadAnatomy() returns the same descriptor as
// geometry.js buildBrain(), or null when the asset is missing / broken / switched off, and the
// scene then uses the procedural brain. No top-level side effects.

import * as THREE from 'three';
import { regionColor, brainStructureMaterial } from './geometry.js';
import { CORTICAL_IDS, CORTICAL_PATCHES } from './parcellation.js';
import { bmcFromBase64, bmcDecode, bmcWantAnatomy, bmcSideRegionIndex, bmcPatches, bmcMedialWeight, bmcCrispBorders, bmcLerpAttr, bmcBentNormals } from './meshcodec.js';

const BANA_ASSET_FILE = 'brain-mesh.js';
const BANA_GLOBAL = 'CG_BRAIN_MESH';
// The UI waits for this (with a loading note), so give up sooner than a stalled network would.
const BANA_TIMEOUT_MS = 12000;
// Scene units per millimetre (the 170 mm long template spans 2.30 units) and how far in from a
// region border the border field reaches its 1 (the same 3 mm the baked field used).
const BANA_UNITS_PER_MM = 2.30 / 170;
const BANA_BORDER_MM = 3;

/** Load the asset script once; resolves to the base64 string or null (never rejects). */
function banaLoadScript(timeoutMs) {
  return new Promise((resolve) => {
    const have = () => (typeof window[BANA_GLOBAL] === 'string' && window[BANA_GLOBAL].length > 64 ? window[BANA_GLOBAL] : null);
    if (have()) { resolve(have()); return; }
    if (typeof document === 'undefined') { resolve(null); return; }
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const el = document.createElement('script');
    el.src = new URL(BANA_ASSET_FILE, document.baseURI).href;
    el.async = true;
    el.onload = () => finish(have());
    el.onerror = () => finish(null);
    const timer = setTimeout(() => finish(null), timeoutMs);
    document.head.appendChild(el);
  });
}

/** Can this device draw the anatomical mesh? (32-bit indices; any WebGL2 context has them.) */
function banaCapable(renderer) {
  try {
    const gl = renderer.getContext();
    if (renderer.capabilities.isWebGL2) return true;
    return !!gl.getExtension('OES_element_index_uint');
  } catch (e) { return false; }
}

function banaGeometry(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  if (m.attrs.ao) g.setAttribute('ao', new THREE.BufferAttribute(m.attrs.ao, 1, true));
  const bent = bmcBentNormals(m.attrs);
  if (bent) g.setAttribute('skyNormal', new THREE.BufferAttribute(bent, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * Two hemisphere geometries sharing position/normal/index/shading, each with its own labels and state.
 * The region borders are made crisp first (bmcCrispBorders): every triangle belongs to one region,
 * and `tint.a` is the distance in from the region's true border (0 on it, 1 = 3 mm in), so the
 * shader fills a selection right up to the border and draws its outline at an even pixel width.
 */
function banaHemispheres(m, header, material) {
  const n0 = m.nv;
  const base = banaGeometry(m);
  const nrm0 = base.attributes.normal.array;
  const leftLab = bmcSideRegionIndex(m.attrs.label || new Uint8Array(n0), header.cortical || [], header.leftOnly || [], 'left', CORTICAL_IDS);
  const crisp = bmcCrispBorders(leftLab, m.indices, m.positions, n0, { limit: BANA_BORDER_MM * BANA_UNITS_PER_MM });
  const sp = crisp.split, n = sp.nv;
  const nrmA = bmcLerpAttr(nrm0, 3, n0, sp);
  for (let i = n0; i < n; i++) {
    const l = Math.hypot(nrmA[3 * i], nrmA[3 * i + 1], nrmA[3 * i + 2]) || 1;
    nrmA[3 * i] /= l; nrmA[3 * i + 1] /= l; nrmA[3 * i + 2] /= l;
  }
  const pos = new THREE.BufferAttribute(crisp.positions, 3), nrm = new THREE.BufferAttribute(nrmA, 3);
  const index = new THREE.BufferAttribute(sp.indices, 1);
  const f01 = (a) => { const o = new Float32Array(n0); if (a) for (let i = 0; i < n0; i++) o[i] = a[i] / 255; return bmcLerpAttr(o, 1, n0, sp); };
  const ao = m.attrs.ao ? new THREE.BufferAttribute(f01(m.attrs.ao), 1) : null;
  const sky = base.getAttribute('skyNormal');
  const bent = sky ? new THREE.BufferAttribute(bmcLerpAttr(sky.array, 3, n0, sp), 3) : null;
  const depthA = f01(m.attrs.depth);
  const depth = new THREE.BufferAttribute(depthA, 1);
  const curv = new THREE.BufferAttribute(f01(m.attrs.curv), 1);
  const border = crisp.border;
  const medial = new THREE.BufferAttribute(bmcLerpAttr(bmcMedialWeight(m.positions, nrm0), 1, n0, sp), 1);
  // the shared, uncut surface: scene.js measures fold curvature on it (a cut seam has half a ring)
  const uncut = { positions: m.positions, normals: nrm0, indices: m.indices, nv: n0, split: sp };
  const crownU8 = Uint8Array.from(depthA, (x) => Math.round(x * 255));
  const borderU8 = Uint8Array.from(border, (x) => Math.round(x * 255));
  // the cleaned labels, back in the asset's own coding (0 = none, k = header.cortical[k-1])
  const assetLab = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const r = crisp.labels[i]; assetLab[i] = r < 0 ? 0 : (header.cortical || []).indexOf(CORTICAL_IDS[r]) + 1; }
  const col = new THREE.Color();
  const out = [];
  for (const side of ['right', 'left']) {
    const geo = new THREE.BufferGeometry();
    geo.setIndex(index);
    geo.setAttribute('position', pos);
    geo.setAttribute('normal', nrm);
    geo.setAttribute('depth', depth);
    if (ao) geo.setAttribute('ao', ao);
    if (bent) geo.setAttribute('skyNormal', bent);
    geo.setAttribute('curv', curv);
    geo.setAttribute('medial', medial);
    geo.userData.cgUncut = uncut;
    const ridx = bmcSideRegionIndex(assetLab, header.cortical || [], header.leftOnly || [], side, CORTICAL_IDS);
    const regionId = new Float32Array(n);
    const tint = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const r = ridx[i];
      regionId[i] = r;
      if (r >= 0) {
        col.setHex(regionColor(CORTICAL_IDS[r]));
        tint[i * 4] = col.r; tint[i * 4 + 1] = col.g; tint[i * 4 + 2] = col.b;
        tint[i * 4 + 3] = border[i];
      }
    }
    geo.setAttribute('regionId', new THREE.BufferAttribute(regionId, 1));
    geo.setAttribute('tint', new THREE.BufferAttribute(tint, 4));
    geo.setAttribute('highlight', new THREE.BufferAttribute(new Float32Array(n), 1));
    geo.setAttribute('lesion', new THREE.BufferAttribute(new Float32Array(n), 1));
    geo.setAttribute('hlColor', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.boundingSphere = base.boundingSphere.clone();
    const patches = bmcPatches(ridx, crisp.positions, CORTICAL_IDS, crownU8, borderU8);
    const patchVerts = new Map(), patchCentroid = new Map();
    for (const [id, p] of patches) {
      patchVerts.set(id, p.verts);
      patchCentroid.set(id, new THREE.Vector3(p.centroid[0], p.centroid[1], p.centroid[2]));
    }
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'hemisphere-' + side;
    mesh.userData.side = side;
    mesh.renderOrder = 2;
    // The asset holds the subject's LEFT hemisphere (+x lateral = world +x = subject left); the
    // right one is the same surface mirrored. This is an educational symmetry assumption.
    if (side === 'right') mesh.scale.x = -1;
    out.push({ side, mesh, geometry: geo, patchVerts, patchCentroid });
  }
  return out;
}

/** Build the brain descriptor (same shape as buildBrain()) from a decoded asset. */
export function brainBuildAnatomy(decoded) {
  const { header, meshes } = decoded;
  const group = new THREE.Group();
  group.name = 'brain';
  group.userData.anatomy = 'atlas';

  const cortexMaterial = new THREE.MeshStandardMaterial({
    color: 0xa7acbd, roughness: 0.62, metalness: 0.0,
    transparent: false, opacity: 1, depthWrite: true,
    side: THREE.FrontSide, forceSinglePass: true,
  });
  const ctx = meshes.find((m) => m.kind === 'cortex');
  if (!ctx) throw new Error('brain asset: no cortex');
  const hemispheres = banaHemispheres(ctx, header, cortexMaterial);
  for (const h of hemispheres) group.add(h.mesh);

  const structures = new Map();
  const pickables = [];
  const brainstem = new THREE.Group();
  brainstem.name = 'brainstem-group';
  group.add(brainstem);
  let stemMesh = null, cerebellum = null;

  for (const m of meshes) {
    if (m.kind === 'cortex') continue;
    const geo = banaGeometry(m);
    if (m.kind === 'context') {
      stemMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        color: 0x7f8597, emissive: 0x1e2230, emissiveIntensity: 0.10, roughness: 0.78, metalness: 0.0,
      }));
      stemMesh.name = 'brainstem';
      brainstem.add(stemMesh);
      continue;
    }
    const id = m.region;
    if (!id) continue;
    let s = structures.get(id);
    if (!s) {
      const material = brainStructureMaterial(regionColor(id));
      if (id === 'cerebellum') material.roughness = 0.74;
      s = { id, meshes: [], material, baseColor: regionColor(id) };
      structures.set(id, s);
    }
    const parts = [new THREE.Mesh(geo, s.material)];
    parts[0].name = id;
    if (m.mirror) {
      const mm = new THREE.Mesh(geo, s.material);
      mm.name = id + '-r';
      mm.scale.x = -1;
      parts.push(mm);
    }
    for (const p of parts) {
      p.userData.regionId = id;
      group.add(p);
      s.meshes.push(p);
      pickables.push(p);
    }
    if (id === 'cerebellum') cerebellum = parts[0];
  }
  if (!stemMesh) throw new Error('brain asset: no brainstem');
  group.updateMatrixWorld(true);
  return {
    group, hemispheres, cortexMaterial, structures, pickables,
    brainstem, brainstemMesh: stemMesh, cerebellum,
    corticalIds: CORTICAL_IDS.slice(),
    structureIds: Array.from(structures.keys()),
    patches: CORTICAL_PATCHES,
    anatomy: 'atlas',
    surface: header.surface || 'icbm',
    credits: header.source || '',
  };
}

/**
 * Try the anatomical brain. Resolves to a descriptor, or null for the procedural fallback:
 * `?brain=procedural`, no asset file, a broken asset, a device without 32-bit indices, or an
 * asset that does not carry every region the procedural brain has. Never throws.
 */
export async function brainLoadAnatomy(renderer, opts = {}) {
  try {
    const search = typeof location !== 'undefined' ? location.search : '';
    if (opts.anatomy === 'procedural' || !bmcWantAnatomy(search)) return null;
    if (!banaCapable(renderer)) return null;
    const b64 = await banaLoadScript(opts.timeoutMs || BANA_TIMEOUT_MS);
    if (!b64) return null;
    const brain = brainBuildAnatomy(bmcDecode(bmcFromBase64(b64)));
    const ids = new Set(CORTICAL_IDS.concat(brain.structureIds));
    for (const h of brain.hemispheres) if (!h.patchVerts.size) return null;
    if (ids.size < 28) return null;
    return brain;
  } catch (e) {
    console.warn('[brain] anatomical mesh unavailable, using the procedural brain:', e && e.message);
    return null;
  }
}
