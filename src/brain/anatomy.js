// brain/anatomy.js — the ANATOMICAL brain: meshes baked from the Allen Human Reference Atlas 3D
// 2020 and MASSP 2.0 (both CC BY 4.0, see ASSETS-LICENSE.md) by tools/bake_brain.py, shipped as
// dist/brain-mesh.js (a plain script that sets window.CG_BRAIN_MESH to base64; a script element
// works from file:// where fetch() does not). brainLoadAnatomy() returns the same descriptor as
// geometry.js buildBrain(), or null when the asset is missing / broken / switched off, and the
// scene then uses the procedural brain. No top-level side effects.

import * as THREE from 'three';
import { regionColor, brainStructureMaterial } from './geometry.js';
import { CORTICAL_IDS, CORTICAL_PATCHES } from './parcellation.js';
import { bmcFromBase64, bmcDecode, bmcWantAnatomy, bmcSideRegionIndex, bmcPatches, bmcMedialWeight } from './meshcodec.js';

const BANA_ASSET_FILE = 'brain-mesh.js';
const BANA_GLOBAL = 'CG_BRAIN_MESH';
// The UI waits for this (with a loading note), so give up sooner than a stalled network would.
const BANA_TIMEOUT_MS = 12000;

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
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Two hemisphere geometries sharing position/normal/index/shading, each with its own labels and state. */
function banaHemispheres(m, header, material) {
  const base = banaGeometry(m);
  const pos = base.attributes.position, nrm = base.attributes.normal, index = base.index;
  const n = m.nv;
  const f01 = (a) => { const o = new Float32Array(n); if (a) for (let i = 0; i < n; i++) o[i] = a[i] / 255; return o; };
  const depth = new THREE.BufferAttribute(f01(m.attrs.depth), 1);
  const curv = new THREE.BufferAttribute(f01(m.attrs.curv), 1);
  const border = f01(m.attrs.border);
  const medial = new THREE.BufferAttribute(bmcMedialWeight(pos.array, nrm.array), 1);
  const label = m.attrs.label || new Uint8Array(n);
  const col = new THREE.Color();
  const out = [];
  for (const side of ['right', 'left']) {
    const geo = new THREE.BufferGeometry();
    geo.setIndex(index);
    geo.setAttribute('position', pos);
    geo.setAttribute('normal', nrm);
    geo.setAttribute('depth', depth);
    geo.setAttribute('curv', curv);
    geo.setAttribute('medial', medial);
    const ridx = bmcSideRegionIndex(label, header.cortical || [], header.leftOnly || [], side, CORTICAL_IDS);
    const regionId = new Float32Array(n);
    const tint = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const r = ridx[i];
      regionId[i] = r;
      if (r >= 0) {
        col.setHex(regionColor(CORTICAL_IDS[r]));
        tint[i * 4] = col.r; tint[i * 4 + 1] = col.g; tint[i * 4 + 2] = col.b;
        // distance to the region border (baked, 1 = 3 mm in); the shader cuts the edge at 0.10
        tint[i * 4 + 3] = border[i];
      }
    }
    geo.setAttribute('regionId', new THREE.BufferAttribute(regionId, 1));
    geo.setAttribute('tint', new THREE.BufferAttribute(tint, 4));
    geo.setAttribute('highlight', new THREE.BufferAttribute(new Float32Array(n), 1));
    geo.setAttribute('lesion', new THREE.BufferAttribute(new Float32Array(n), 1));
    geo.setAttribute('hlColor', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.boundingSphere = base.boundingSphere.clone();
    const patches = bmcPatches(ridx, pos.array, CORTICAL_IDS, m.attrs.depth, m.attrs.border);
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
    // right one is the same surface mirrored — exact, because the Allen template is symmetric.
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
