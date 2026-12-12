// Plasticity mode's 3D layer: glowing links between regions whose width, colour and signal traffic
// follow the model's weights, slow travelling pulses, a potentiation sweep, plain-word tags pinned to
// the story's regions and to each changing link ("Memory hub", "▲ stronger"), and an opt-in,
// reader-paced magnifier close-up of ONE synapse that visibly gains or loses receivers. The close-up's
// clock stops at each step (PLV_CU.hold) until the reader presses Next; it never closes by itself.
//
// Everything is created inside functions, parented to one root group added with scene.addOverlay(),
// tracked in plv.bag and disposed in plvDispose(). Animation is driven only from plvUpdate(dt): no
// timers, intervals or extra animation frames. No per-frame allocation in the hot loops.
import { i18nT } from '../lib/i18n.js';

const PLV_COL = {
  low: 0x6a7bb8, high: 0xeeb9a4, hot: 0xffd27a, down: 0x56607e, blocked: 0x3b4254,
  tx: 0x9fe8ff, ampa: 0x5ee1d6, nmda: 0xa98ef2, da: 0xb48cff,
  pre: 0x2b3a5e, preRim: 0x7fd8ff, spine: 0x3a2f55, pulse: 0xf6e6ff,
};
const PLV_BRAIN_CENTRE = [0, -0.17, -0.06];
const PLV_TRAILS = 3;
const PLV_BUBBLE_R = 0.62;
const PLV_PSD_Y = -0.02;          // top of the spine head (receiving side of the cleft)
const PLV_PRE_Y = 0.05;           // bottom of the bouton (sending side); cleft = 0.07 units
const PLV_HEAD_R = 0.11;
const PLV_SHAFT_Y = -0.36;
const PLV_MAX_AMPA = 24;
const PLV_NMDA = 6;

export const plv = {
  scene: null, T: null, root: null, bag: new Set(), tier: 'high', reduced: false,
  links: [], pulse: null, rings: [], kit: null, cu: null, time: 0, rng: null, tmp: null,
  labelsOn: false, lastLabelAt: 0,
  tags: [], tagBox: null, tagsOn: true, lastTagAt: -1,
  veil: null,   // {value: 0..1}: one uniform every overlay material shares; 1 = the overlay is gone (plvSetVeil)
};

/**
 * Close-up timeline in seconds. The clock stops at hold[step] until plvCloseupNext(); plvCloseupBack()
 * jumps to `back` and flies home. Step 0: what you are looking at (sending / receiving cell). Step 1: a
 * signal crosses the gap. Step 2: receivers are added or removed, then two more signals show the effect.
 */
export const PLV_CU = Object.freeze({
  fly: 0.5, flyDur: 1.8, labelsAt: 2.3,
  hold: [2.6, 5.4, 9.0],
  spikes: [2.9, 3.8, 4.7, 7.6, 8.3],
  haze: 5.5, change: 5.9,
  back: 9.1, backDur: 1.4, done: 10.6,
});

/* ---------------------------------------------------------------- easing */

const plvE = {
  lin: (t) => t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inCubic: (t) => t * t * t,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t, s = 1.25) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
  outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outSine: (t) => Math.sin((t * Math.PI) / 2),
  inSine: (t) => 1 - Math.cos((t * Math.PI) / 2),
};
function plvC01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }
/** Progress of a window [a, a+d] at time t, eased; 0 before, 1 after. */
function plvWin(t, a, d, ease) { const u = plvC01((t - a) / d); return ease ? ease(u) : u; }

/** Seeded LCG so spawn jitter and vesicle orbits are reproducible. */
function plvRng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function plvTrack(x) { if (x) plv.bag.add(x); return x; }
function plvTier() { return plv.scene && plv.scene.bloomEnabled ? 'high' : 'low'; }

/* ---------------------------------------------------------------- shaders */

const PLV_TONE = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

const PLV_LINK_VS = `
  attribute vec3 aCenter;
  attribute float aU;
  uniform float uWidth;
  varying float vU;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vU = aU;
    float taper = 0.55 + 0.45 * pow(sin(3.14159265 * aU), 0.6);
    vec3 p = aCenter + normal * uWidth * taper;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vNormal = normalMatrix * normal;
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;

const PLV_LINK_FS = `
  uniform float uWeight, uTime, uSweep, uSweepAmp, uFade, uBlocked, uReveal, uGain, uActive, uVeil;
  uniform vec3 uColLow, uColHigh, uColHot;
  varying float vU;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    if (vU > uReveal) discard;
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    vec3 col = mix(uColLow, uColHigh, smoothstep(0.15, 0.7, uWeight));
    col = mix(col, vec3(1.0, 0.93, 0.85), smoothstep(0.8, 1.0, uWeight) * 0.35);
    float flow = 0.5 + 0.5 * sin(40.0 * vU - uTime * (2.0 + 4.0 * uWeight));
    float bright = (0.28 + 1.05 * uWeight) * (0.85 + 0.15 * flow) * (0.3 + 0.7 * uActive) * uGain;
    float sweep = uSweep < 0.0 ? 0.0 : exp(-pow((vU - uSweep) * 9.0, 2.0)) * uSweepAmp;
    col = mix(col, uColHot, clamp(sweep, 0.0, 1.0));
    bright += 1.2 * sweep;
    float head = (uReveal < 1.0) ? exp(-pow((vU - uReveal) * 30.0, 2.0)) : 0.0;
    bright += 1.5 * head;
    if (uBlocked > 0.5) { col = vec3(0.23, 0.26, 0.33); bright = 0.30 * step(0.5, fract(vU * 24.0)) + 0.05; }
    gl_FragColor = vec4(col * bright, (0.35 + 0.65 * pow(facing, 0.8)) * (1.0 - uFade * 0.7) * (1.0 - uVeil));
    ${PLV_TONE}
  }`;

const PLV_HALO_FS = `
  uniform float uWeight, uFade, uBlocked, uReveal, uActive, uVeil;
  uniform vec3 uColHigh;
  varying float vU;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    if (vU > uReveal || uBlocked > 0.5) discard;
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float a = 0.16 * pow(facing, 2.0) * (0.25 + uWeight) * (1.0 - uFade * 0.8) * (0.25 + 0.75 * uActive);
    gl_FragColor = vec4(uColHigh * (0.6 + 0.8 * uWeight), a * (1.0 - uVeil));
    ${PLV_TONE}
  }`;

const PLV_POINTS_VS = `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aTint;
  uniform float uPx;
  varying float vAlpha;
  varying float vTint;
  void main() {
    vAlpha = aAlpha;
    vTint = aTint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uPx / max(0.05, -mv.z), 0.0, 96.0);
    gl_Position = projectionMatrix * mv;
  }`;

const PLV_POINTS_FS = `
  uniform vec3 uCol, uCol2, uCol3;
  uniform float uVeil;
  varying float vAlpha;
  varying float vTint;
  void main() {
    if (vAlpha <= 0.002) discard;
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float core = exp(-d * d * 7.0);
    float soft = pow(1.0 - d, 1.6);
    vec3 col = vTint < 0.5 ? uCol : (vTint < 1.5 ? uCol2 : uCol3);
    gl_FragColor = vec4(col * (0.55 + 1.6 * core), vAlpha * (0.45 * soft + 0.55 * core) * (1.0 - uVeil));
    ${PLV_TONE}
  }`;

const PLV_RING_VS = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const PLV_RING_FS = `
  uniform vec3 uColor;
  uniform float uT, uVeil;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float ring = exp(-pow((r - 0.78) / 0.13, 2.0)) + 0.25 * exp(-r * r * 6.0) * (1.0 - uT);
    float a = ring * 0.8 * (1.0 - uT) * (1.0 - uVeil);
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor * 1.4, a);
    ${PLV_TONE}
  }`;

/** Lit membrane: fixed key light in view space, fresnel rim, a travelling bright band (spike), Ca glow. */
const PLV_MEM_VS = `
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vLy;
  void main() {
    vLy = position.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalMatrix * normal;
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const PLV_MEM_FS = `
  uniform vec3 uColor, uRim, uBandCol, uCaCol;
  uniform float uRimK, uBandY, uBandW, uCa, uOpacity, uEmis, uFlash, uAlphaCore;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vLy;
  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vView);
    vec3 L = normalize(vec3(0.45, 0.75, 0.55));
    float diff = max(dot(N, L), 0.0);
    float wrap = max(dot(N, L) * 0.5 + 0.5, 0.0);
    vec3 col = uColor * (0.28 + 0.55 * diff + 0.35 * wrap + uEmis);
    float fres = pow(1.0 - abs(dot(N, V)), 2.2);
    col += uRim * fres * uRimK;
    col += vec3(0.9, 0.95, 1.0) * pow(max(dot(reflect(-L, N), V), 0.0), 28.0) * 0.35;
    float b = exp(-pow((vLy - uBandY) / uBandW, 2.0));
    col += uBandCol * b * 1.8;
    col += uCaCol * uCa * (0.55 + 0.9 * (1.0 - fres));
    col += uRim * uFlash;
    gl_FragColor = vec4(col, uOpacity * mix(uAlphaCore, 1.0, clamp(fres * 1.6, 0.0, 1.0)));
    ${PLV_TONE}
  }`;

const PLV_BUBBLE_FS = `
  uniform vec3 uCore, uRim;
  uniform float uOpen, uFront;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vLy;
  void main() {
    float fres = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
    if (uFront > 0.5) {
      float a = (pow(fres, 3.5) * 0.4 + 0.05 * pow(max(dot(normalize(vNormal), normalize(vec3(-0.4, 0.6, 0.7))), 0.0), 18.0) * 6.0) * uOpen;
      gl_FragColor = vec4(uRim * (0.8 + fres), a);
    } else {
      vec3 col = mix(uCore, uRim * 0.32, pow(fres, 4.0));
      gl_FragColor = vec4(col, (0.86 + 0.1 * fres) * uOpen);
    }
    ${PLV_TONE}
  }`;

const PLV_LEADER_FS = `
  uniform vec3 uColor;
  uniform float uReveal, uTime;
  varying float vU;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    if (vU > uReveal) discard;
    float dash = step(0.45, fract(vU * 30.0 - uTime * 0.8));
    gl_FragColor = vec4(uColor * 1.1, 0.55 * dash + 0.1);
    ${PLV_TONE}
  }`;

/* ---------------------------------------------------------------- init / dispose */

export function plvInit(scene, opts = {}) {
  plvDispose();
  plv.scene = scene;
  plv.T = scene.THREE;
  const T = plv.T;
  plv.tier = plvTier();
  plv.reduced = !!opts.reduced;
  plv.time = 0;
  plv.rng = plvRng(20261209);
  plv.tmp = {
    a: new T.Vector3(), b: new T.Vector3(), c: new T.Vector3(), d: new T.Vector3(),
    v2: new T.Vector2(), q: new T.Quaternion(), col: new T.Color(),
    m: new T.Matrix4(), s: new T.Vector3(), p: new T.Vector3(),
  };
  plv.veil = { value: 0 };
  plv.root = new T.Group();
  plv.root.name = 'plasticity';
  scene.addOverlay(plv.root);
  plvBuildPulses();
  plvBuildRings();
}

// The prediction exercise has no moving fibres. Detach their otherwise empty
// group so the scene can finish its high-resolution frame and rest while reading.
// Keep the geometry and buffers for the next story.
export function plvSetStoryActive(active) {
  if (!plv.root || !plv.scene || !!plv.root.parent === active) return;
  if (active) plv.scene.addOverlay(plv.root);
  else plv.scene.removeOverlay(plv.root);
}

export function plvDispose() {
  if (plv.cu) plvCloseupAbort();
  if (plv.root && plv.scene) plv.scene.removeOverlay(plv.root);
  for (const x of plv.bag) { try { x.dispose(); } catch (err) { /* already gone */ } }
  plv.bag.clear();
  plv.root = null;
  plv.links = [];
  plv.pulse = null;
  plv.rings = [];
  plv.kit = null;
  plv.cu = null;
  plv.tags = [];
  plv.tagBox = null;
  plv.tagsOn = true;
  plvRemoveDom();
}

function plvRemoveDom() {
  for (const id of ['plas-labels', 'plas-fade', 'plas-tags']) {
    const el = (typeof document !== 'undefined') ? document.getElementById(id) : null;
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }
}

/* ---------------------------------------------------------------- links */

function plvLinkMaterialUniforms(w0) {
  const T = plv.T;
  return {
    uWidth: { value: plvWidth(w0) }, uWeight: { value: w0 }, uTime: { value: 0 },
    uSweep: { value: -1 }, uSweepAmp: { value: 1 }, uFade: { value: 0 }, uBlocked: { value: 0 },
    uReveal: { value: 1 }, uGain: { value: plv.tier === 'high' ? 1 : 1.15 }, uActive: { value: 0 },
    uColLow: { value: new T.Color(PLV_COL.low) }, uColHigh: { value: new T.Color(PLV_COL.high) },
    uColHot: { value: new T.Color(PLV_COL.hot) }, uVeil: plv.veil,
  };
}

/** Tube radius for a weight: thin when weak, clearly thicker when strong. */
function plvWidth(w) { return 0.005 + 0.05 * w; }

/** Build the tube geometry with per-ring centre and arc-position attributes (radius set in the shader). */
function plvTubeGeometry(curve, segs, radial) {
  const T = plv.T;
  const g = new T.TubeGeometry(curve, segs, 1, radial, false);
  const n = g.attributes.position.count;
  const centre = new Float32Array(n * 3);
  const u = new Float32Array(n);
  const p = new T.Vector3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, p);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      if (idx >= n) continue;
      centre[idx * 3] = p.x; centre[idx * 3 + 1] = p.y; centre[idx * 3 + 2] = p.z;
      u[idx] = i / segs;
    }
  }
  g.setAttribute('aCenter', new T.BufferAttribute(centre, 3));
  g.setAttribute('aU', new T.BufferAttribute(u, 1));
  g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius += 0.2;
  return g;
}

/** Add one link (streamed or loaded). Returns its index. `reveal` draws it on over 700 ms. */
export function plvAddLink(link, opts = {}) {
  if (!plv.root) return -1;
  const T = plv.T, sc = plv.scene;
  const a = sc.centroid(link.from), b = sc.centroid(link.to);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  mid.y += 0.18 + 0.30 * a.distanceTo(b);
  const curve = new T.CatmullRomCurve3([a, mid, b]);
  const lut = new Float32Array(65 * 3);
  const p = new T.Vector3();
  for (let i = 0; i <= 64; i++) { curve.getPointAt(i / 64, p); lut[i * 3] = p.x; lut[i * 3 + 1] = p.y; lut[i * 3 + 2] = p.z; }
  const high = plv.tier === 'high';
  const geo = plvTrack(plvTubeGeometry(curve, high ? 64 : 32, high ? 10 : 6));
  const uniforms = plvLinkMaterialUniforms(link.w0);
  uniforms.uBlocked.value = link.blocked ? 1 : 0;
  uniforms.uReveal.value = opts.reveal && !plv.reduced ? 0 : 1;
  const mat = plvTrack(new T.ShaderMaterial({
    uniforms, vertexShader: PLV_LINK_VS, fragmentShader: PLV_LINK_FS,
    // X-ray style: a route stays readable where it dives into an opaque deep structure
    transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending,
  }));
  const mesh = new T.Mesh(geo, mat);
  mesh.renderOrder = 3;
  plv.root.add(mesh);
  let halo = null, haloMat = null;
  if (high && !link.blocked) {
    const hu = {
      uWidth: { value: uniforms.uWidth.value * 3.2 }, uWeight: uniforms.uWeight, uFade: uniforms.uFade,
      uBlocked: uniforms.uBlocked, uReveal: uniforms.uReveal, uActive: uniforms.uActive, uColHigh: uniforms.uColHigh, uVeil: plv.veil,
    };
    haloMat = plvTrack(new T.ShaderMaterial({
      uniforms: hu, vertexShader: PLV_LINK_VS, fragmentShader: PLV_HALO_FS,
      transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending,
    }));
    halo = new T.Mesh(geo, haloMat);
    halo.renderOrder = 2;
    plv.root.add(halo);
  }
  const L = {
    id: link.id, from: link.from, to: link.to, blocked: !!link.blocked,
    curve, lut, mesh, halo, mat, haloMat,
    w: link.w0, wFrom: link.w0, wTo: link.w0, wT: 1, wDur: 0.7, wDelay: 0, wEase: plvE.outCubic,
    sweep: null, fade: 0, fadeTo: 0, reveal: uniforms.uReveal.value, revealT: uniforms.uReveal.value >= 1 ? 1 : 0,
    activity: 0, acc: 0,
  };
  plv.links.push(L);
  return plv.links.length - 1;
}

/** Remove every link mesh (new scenario). Pulses on them are recycled. */
export function plvClearLinks() {
  for (const L of plv.links) {
    if (L.mesh && plv.root) plv.root.remove(L.mesh);
    if (L.halo && plv.root) plv.root.remove(L.halo);
    for (const x of [L.mesh && L.mesh.geometry, L.mat, L.haloMat]) {
      if (x && plv.bag.has(x)) { try { x.dispose(); } catch (err) { /* ignore */ } plv.bag.delete(x); }
    }
  }
  plv.links = [];
  const P = plv.pulse;
  if (P) { P.link.fill(-1); P.dirty = true; }
}

/** Animate a link's displayed weight. style: 'instant' | 'up' | 'down'; dur in seconds (default 2.2). */
export function plvSetWeight(k, w, style = 'instant', dur) {
  const L = plv.links[k];
  if (!L) return;
  if (style === 'instant') { L.w = L.wFrom = L.wTo = w; L.wT = 1; L.fade = L.fadeTo = 0; return; }
  L.wFrom = L.w; L.wTo = w; L.wT = 0;
  if (plv.reduced) { L.wDur = 0.4; L.wDelay = 0; L.wEase = plvE.lin; return; }
  const d = typeof dur === 'number' && dur > 0 ? dur : 2.2;
  if (style === 'up') { L.wDur = d; L.wDelay = 0.1; L.wEase = plvE.inOutSine; }
  else { L.wDur = d; L.wDelay = 0; L.wEase = plvE.inOutSine; L.fade = 0.0; L.fadeTo = 0.45; }
}

/** The gold potentiation front. stall: the change does not stick (gate ~0) — it stops and dissolves. */
export function plvSweep(k, stall, dur) {
  const L = plv.links[k];
  if (!L || plv.reduced) return;
  L.sweep = { t: 0, stall: !!stall, dur: typeof dur === 'number' && dur > 0 ? dur : 1.4 };
}

export function plvSetActivity(k, a) { const L = plv.links[k]; if (L) L.activity = a; }
export function plvSetAllActivity(a) { for (const L of plv.links) L.activity = a; }

/**
 * Fade the whole overlay (the arcs, their glow, the travelling sparks and the rings) without touching
 * its state: 0 = as it is, 1 = gone. The Diagram view's extraction film uses it, so the brain view's
 * own links step back as soon as the areas start to come out (and come back when the film runs home).
 */
export function plvSetVeil(f) {
  if (!plv.veil || !plv.root) return;
  const v = f < 0 ? 0 : (f > 1 ? 1 : f);
  plv.veil.value = v;
  plv.root.visible = v < 0.999;
}

/** A few pulses detach and sink, for LTD. */
export function plvShed(k) {
  const L = plv.links[k], P = plv.pulse;
  if (!L || !P || plv.reduced) return;
  const n = 3 + Math.floor(plv.rng() * 3);
  for (let i = 0; i < n; i++) {
    const s = plvFreeSlot();
    if (s < 0) return;
    const u = 0.2 + 0.6 * plv.rng();
    const j = Math.min(63, Math.floor(u * 64)) * 3;
    P.link[s] = k; P.kind[s] = 2; P.u[s] = u; P.life[s] = 0; P.speed[s] = 0;
    P.px[s] = L.lut[j]; P.py[s] = L.lut[j + 1]; P.pz[s] = L.lut[j + 2];
    P.vx[s] = (plv.rng() - 0.5) * 0.06; P.vy[s] = -0.08 - 0.08 * plv.rng(); P.vz[s] = (plv.rng() - 0.5) * 0.06;
  }
}

/* ---------------------------------------------------------------- pulses */

function plvBuildPulses() {
  const T = plv.T;
  const N = plv.tier === 'high' ? 256 : 96;
  const S = plv.tier === 'high' ? 1 + PLV_TRAILS : 1;
  const geo = plvTrack(new T.BufferGeometry());
  const pos = new Float32Array(N * S * 3);
  const size = new Float32Array(N * S);
  const alpha = new Float32Array(N * S);
  const tint = new Float32Array(N * S);
  geo.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('aSize', new T.BufferAttribute(size, 1).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('aAlpha', new T.BufferAttribute(alpha, 1).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('aTint', new T.BufferAttribute(tint, 1).setUsage(T.DynamicDrawUsage));
  const mat = plvTrack(new T.ShaderMaterial({
    uniforms: { uPx: { value: 600 }, uCol: { value: new T.Color(PLV_COL.pulse) }, uCol2: { value: new T.Color(0x5d6478) }, uCol3: { value: new T.Color(PLV_COL.down) }, uVeil: plv.veil },
    vertexShader: PLV_POINTS_VS, fragmentShader: PLV_POINTS_FS,
    transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending,
  }));
  const points = new T.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  plv.root.add(points);
  plv.pulse = {
    N, S, geo, mat, points, pos, size, alpha, tint, dirty: true,
    link: new Int16Array(N).fill(-1), u: new Float32Array(N), speed: new Float32Array(N),
    life: new Float32Array(N), kind: new Uint8Array(N),
    px: new Float32Array(N), py: new Float32Array(N), pz: new Float32Array(N),
    vx: new Float32Array(N), vy: new Float32Array(N), vz: new Float32Array(N),
  };
}

function plvFreeSlot() {
  const P = plv.pulse;
  if (!P) return -1;
  for (let i = 0; i < P.N; i++) if (P.link[i] < 0) return i;
  return -1;
}

function plvSpawn(k) {
  const P = plv.pulse, L = plv.links[k];
  const s = plvFreeSlot();
  if (s < 0 || !L) return;
  P.link[s] = k; P.u[s] = 0; P.life[s] = 0;
  P.kind[s] = L.blocked ? 1 : 0;
  P.speed[s] = (0.22 + 0.45 * L.w) * (0.85 + 0.3 * plv.rng());   // a signal takes 1.5-3 s to cross: watchable
}

/** Sample a link's LUT at u (0..1) into out. */
function plvLut(L, u, out) {
  const f = plvC01(u) * 64;
  const i = Math.min(63, Math.floor(f));
  const t = f - i, j = i * 3;
  out.set(L.lut[j] + (L.lut[j + 3] - L.lut[j]) * t, L.lut[j + 1] + (L.lut[j + 4] - L.lut[j + 1]) * t, L.lut[j + 2] + (L.lut[j + 5] - L.lut[j + 2]) * t);
  return out;
}

function plvSmooth(u) { u = plvC01(u); return u * u * (3 - 2 * u); }

function plvUpdatePulses(dt) {
  const P = plv.pulse;
  if (!P) return;
  // spawn
  if (!plv.reduced) {
    for (let k = 0; k < plv.links.length; k++) {
      const L = plv.links[k];
      if (L.activity <= 0 || L.reveal < 0.95) continue;
      L.acc += (0.6 + 2.6 * L.w) * L.activity * dt;
      while (L.acc >= 1) { L.acc -= 1 + (plv.rng() - 0.5) * 0.4; plvSpawn(k); }
    }
  }
  const tmp = plv.tmp.p;
  const sizeBase = plv.tier === 'high' ? 0.055 : 0.065;
  const trailSizes = [0.7, 0.45, 0.25];
  for (let i = 0; i < P.N; i++) {
    const k = P.link[i];
    const base = i * P.S;
    if (k < 0) {
      if (P.alpha[base] !== 0) { for (let s = 0; s < P.S; s++) { P.alpha[base + s] = 0; P.size[base + s] = 0; } P.dirty = true; }
      continue;
    }
    const L = plv.links[k];
    if (!L) { P.link[i] = -1; continue; }
    P.dirty = true;
    P.life[i] += dt;
    if (P.kind[i] === 2) {           // shed flake: drifts down and fades (LTD)
      const t = P.life[i] / 1.1;
      P.px[i] += P.vx[i] * dt; P.py[i] += P.vy[i] * dt; P.pz[i] += P.vz[i] * dt;
      const j = base * 3;
      P.pos[j] = P.px[i]; P.pos[j + 1] = P.py[i]; P.pos[j + 2] = P.pz[i];
      P.size[base] = sizeBase * 0.9; P.alpha[base] = 0.7 * (1 - t); P.tint[base] = 2;
      for (let s = 1; s < P.S; s++) P.alpha[base + s] = 0;
      if (t >= 1) P.link[i] = -1;
      continue;
    }
    if (P.kind[i] === 1 && P.u[i] >= 0.45) {   // blocked: stalls mid-way and fizzles out
      const t = (P.life[i] - P.u[i] / P.speed[i]) / 0.2;
      plvLut(L, plvSmooth(0.45), tmp);
      const j = base * 3;
      P.pos[j] = tmp.x; P.pos[j + 1] = tmp.y; P.pos[j + 2] = tmp.z;
      P.size[base] = sizeBase * (1 + 1.2 * plvC01(t)) * (1 - plvC01(t)); P.alpha[base] = 0.6 * (1 - plvC01(t)); P.tint[base] = 1;
      for (let s = 1; s < P.S; s++) P.alpha[base + s] = 0;
      if (t >= 1) P.link[i] = -1;
      continue;
    }
    P.u[i] += P.speed[i] * dt;
    if (P.kind[i] === 1 && P.u[i] > 0.45) P.u[i] = 0.45;
    const u = P.u[i];
    if (u >= 1 + 0.08) { P.link[i] = -1; continue; }
    for (let s = 0; s < P.S; s++) {
      const uu = u - s * 0.025;
      const j = (base + s) * 3;
      if (uu < 0 || uu > 1) { P.alpha[base + s] = 0; continue; }
      plvLut(L, plvSmooth(uu), tmp);
      P.pos[j] = tmp.x; P.pos[j + 1] = tmp.y; P.pos[j + 2] = tmp.z;
      const edge = Math.min(1, uu * 6, (1 - uu) * 6);
      P.size[base + s] = sizeBase * (s === 0 ? 1 : trailSizes[s - 1]) * (0.8 + 0.5 * L.w);
      P.alpha[base + s] = edge * (s === 0 ? 0.95 : 0.55 * trailSizes[s - 1]) * (L.blocked ? 0.6 : 1);
      P.tint[base + s] = L.blocked ? 1 : 0;
    }
  }
  if (P.dirty) {
    P.geo.attributes.position.needsUpdate = true;
    P.geo.attributes.aSize.needsUpdate = true;
    P.geo.attributes.aAlpha.needsUpdate = true;
    P.geo.attributes.aTint.needsUpdate = true;
    P.dirty = false;
  }
}

/* ---------------------------------------------------------------- rings */

function plvBuildRings() {
  const T = plv.T;
  const geo = plvTrack(new T.PlaneGeometry(1, 1));
  for (let i = 0; i < 6; i++) {
    const mat = plvTrack(new T.ShaderMaterial({
      uniforms: { uColor: { value: new T.Color(PLV_COL.hot) }, uT: { value: 1 }, uVeil: plv.veil },
      vertexShader: PLV_RING_VS, fragmentShader: PLV_RING_FS,
      transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending,
    }));
    const mesh = new T.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 6;
    plv.root.add(mesh);
    plv.rings.push({ mesh, mat, t: 1 });
  }
}

/** Expanding sparkle at a region: gold for strengthening, slate for weakening. */
export function plvRing(regionId, dir) {
  if (!plv.root) return;
  const r = plv.rings.find((x) => x.t >= 1) || plv.rings[0];
  if (!r) return;
  r.t = 0;
  r.mesh.position.copy(plv.scene.centroid(regionId));
  r.mat.uniforms.uColor.value.setHex(dir === 'down' ? PLV_COL.down : PLV_COL.hot);
  r.mesh.visible = true;
}

function plvUpdateRings(dt) {
  const cam = plv.scene.camera;
  for (const r of plv.rings) {
    if (r.t >= 1) { r.mesh.visible = false; continue; }
    r.t = Math.min(1, r.t + dt / 1.0);
    const e = plvE.outExpo(r.t);
    const rad = 0.05 + 0.30 * e;
    r.mesh.scale.setScalar(rad * 2);
    r.mesh.quaternion.copy(cam.quaternion);
    r.mat.uniforms.uT.value = r.t;
  }
}

/* ---------------------------------------------------------------- per-frame */

export function plvUpdate(dt) {
  if (!plv.root) return;
  plv.time += dt;
  const sc = plv.scene;
  // world size → pixels for the point sprites
  try {
    sc.renderer.getDrawingBufferSize(plv.tmp.v2);
    const fov = (sc.camera.fov || 45) * Math.PI / 180;
    const px = plv.tmp.v2.y / (2 * Math.tan(fov / 2));
    if (plv.pulse) plv.pulse.mat.uniforms.uPx.value = px;
    if (plv.kit) { plv.kit.txMat.uniforms.uPx.value = px; plv.kit.hazeMat.uniforms.uPx.value = px; }
  } catch (err) { /* renderer not ready */ }

  for (const L of plv.links) {
    const u = L.mat.uniforms;
    u.uTime.value = plv.time;
    if (L.wT < 1) {
      if (L.wDelay > 0) L.wDelay -= dt;
      else {
        L.wT = Math.min(1, L.wT + dt / L.wDur);
        L.w = L.wFrom + (L.wTo - L.wFrom) * L.wEase(L.wT);
        if (L.wT >= 1) { L.w = L.wTo; L.fadeTo = 0; }
      }
    }
    L.fade += (L.fadeTo - L.fade) * Math.min(1, dt * 6);
    if (L.revealT < 1) {
      L.revealT = Math.min(1, L.revealT + dt / 0.7);
      L.reveal = plvE.inOutCubic(L.revealT);
    }
    const wd = Math.max(0, L.w);
    u.uWeight.value = wd;
    u.uWidth.value = plvWidth(wd);
    if (L.haloMat) L.haloMat.uniforms.uWidth.value = u.uWidth.value * 3.2;
    u.uFade.value = L.fade;
    u.uReveal.value = L.revealT >= 1 ? 1.01 : L.reveal;
    u.uActive.value += (Math.min(1, L.activity) - u.uActive.value) * Math.min(1, dt * 4);
    if (L.sweep) {
      L.sweep.t += dt;
      if (!L.sweep.stall) {
        const t = L.sweep.t / L.sweep.dur;
        u.uSweep.value = plvE.inOutCubic(plvC01(t)) * 1.1 - 0.05;
        u.uSweepAmp.value = t < 1 ? 1 : Math.max(0, 1 - (t - 1) * 4);
        if (t >= 1.25) { L.sweep = null; u.uSweep.value = -1; }
      } else {
        const t = L.sweep.t / (L.sweep.dur * 0.75);
        u.uSweep.value = 0.3 * plvE.outCubic(plvC01(t));
        u.uSweepAmp.value = t < 1 ? 0.9 : Math.max(0, 0.9 - (t - 1) * 1.0);
        if (t >= 1.9) { L.sweep = null; u.uSweep.value = -1; }
      }
    }
  }
  plvUpdatePulses(dt);
  plvUpdateRings(dt);
  if (plv.cu) plvUpdateCloseup(dt);
  plvUpdateTags();
}

/* ---------------------------------------------------------------- tags (plain words on the brain) */

/**
 * Pin plain-word tags to the story: [{key, text, cls, region?: id, link?: index}]. A region tag sits on
 * the region's centre, a link tag on the middle of its arc. Replaces the previous set (reusing nodes).
 */
export function plvSetTags(list) {
  if (typeof document === 'undefined' || !plv.root || !plv.T) return;
  let box = plv.tagBox;
  if (!box) {
    box = document.createElement('div');
    box.id = 'plas-tags';
    box.setAttribute('aria-hidden', 'true');
    (document.getElementById('app') || document.body).appendChild(box);
    plv.tagBox = box;
  }
  const old = new Map();
  for (const t of plv.tags) old.set(t.key, t);
  const next = [];
  for (const d of (Array.isArray(list) ? list : [])) {
    let t = old.get(d.key);
    if (t) old.delete(d.key);
    else {
      const el = document.createElement('span');
      // hidden until plvUpdateTags has placed it: unplaced, it would flash in the top-left corner
      el.style.visibility = 'hidden';
      box.appendChild(el);
      t = { key: d.key, el, pos: new plv.T.Vector3(), w: 0, h: 0, x: 0, y: 0, vis: true };
    }
    if (t.el.textContent !== d.text) { t.el.textContent = d.text; t.w = 0; t.h = 0; }
    t.el.className = 'plas-tag ' + (d.cls || '');
    t.region = d.region || null;
    t.link = typeof d.link === 'number' ? d.link : -1;
    if (t.region && plv.scene) t.pos.copy(plv.scene.centroid(t.region));
    next.push(t);
  }
  for (const t of old.values()) if (t.el && t.el.parentNode) t.el.parentNode.removeChild(t.el);
  plv.tags = next;
  plv.lastTagAt = -1;
}

/** Hide or show all tags (hidden while the close-up is open). */
export function plvShowTags(on) {
  plv.tagsOn = !!on;
  if (plv.tagBox) plv.tagBox.classList.toggle('off', !on);
}

function plvUpdateTags() {
  if (!plv.tags.length || !plv.tagsOn || typeof window === 'undefined') return;
  if (plv.lastTagAt >= 0 && plv.time - plv.lastTagAt < 1 / 30) return;
  plv.lastTagAt = plv.time;
  const cam = plv.scene.camera, d = plv.tmp.d;
  const W = window.innerWidth, H = window.innerHeight;
  const shown = [];
  for (const t of plv.tags) {
    if (t.link >= 0) { const L = plv.links[t.link]; if (!L) { t.vis = false; continue; } L.curve.getPointAt(0.5, t.pos); }
    d.copy(t.pos).project(cam);
    t.vis = d.z < 1 && Math.abs(d.x) < 1.2 && Math.abs(d.y) < 1.2;
    if (!t.vis) continue;
    if (!t.w) t.w = t.el.offsetWidth || 90;
    // keep the whole tag on screen (a region near the edge would otherwise cut its name in half)
    t.x = Math.min(W - t.w / 2 - 6, Math.max(t.w / 2 + 6, (d.x * 0.5 + 0.5) * W));
    t.y = (-d.y * 0.5 + 0.5) * H;
    shown.push(t);
  }
  // keep tags out of the top bar and the credit line under it
  let topY = 0;
  if (typeof document !== 'undefined') {
    for (const el of [document.getElementById('topbar'), plv.scene.creditElement]) {
      const b = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (b && b.height > 0 && b.height < H * 0.3) topY = Math.max(topY, b.bottom);
    }
  }
  for (const t of shown) {
    if (!t.h) t.h = t.el.offsetHeight || 24;
    t.y = Math.max(t.y, topY + t.h / 2 + 4);
  }
  // keep tags from sitting on top of each other: push later ones down a row (until nothing overlaps)
  shown.sort((a, b) => a.y - b.y);
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let i = 0; i < shown.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = shown[i], b = shown[j];
        const row = (a.h + b.h) / 2 + 4;
        if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 6 && Math.abs(a.y - b.y) < row) { a.y = b.y + row; moved = true; }
      }
    }
    if (!moved) break;
    shown.sort((a, b) => a.y - b.y);
  }
  for (const t of plv.tags) {
    t.el.style.visibility = t.vis ? '' : 'hidden';
    if (t.vis) t.el.style.transform = 'translate(' + Math.round(t.x - t.w / 2) + 'px,' + Math.round(t.y - (t.h || 24) / 2) + 'px)';
  }
}

/* ---------------------------------------------------------------- synapse kit (close-up) */

function plvMemMat(color, rim, extra = {}) {
  const T = plv.T;
  return plvTrack(new T.ShaderMaterial({
    uniforms: {
      uColor: { value: new T.Color(color) }, uRim: { value: new T.Color(rim) }, uRimK: { value: extra.rimK || 0.6 },
      uBandCol: { value: new T.Color(PLV_COL.preRim) }, uBandY: { value: -9 }, uBandW: { value: 0.05 },
      uCaCol: { value: new T.Color(PLV_COL.hot) }, uCa: { value: 0 }, uOpacity: { value: 1 },
      uEmis: { value: extra.emis || 0.05 }, uFlash: { value: 0 }, uAlphaCore: { value: extra.alphaCore != null ? extra.alphaCore : 1 },
    },
    vertexShader: PLV_MEM_VS, fragmentShader: PLV_MEM_FS, transparent: true, fog: false,
    depthWrite: extra.alphaCore == null || extra.alphaCore >= 1,
  }));
}

function plvLathe(profile, segs) {
  const T = plv.T;
  return plvTrack(new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), segs));
}

function plvBuildKit() {
  const T = plv.T;
  const high = plvTier() === 'high';
  const segs = high ? 48 : 24;
  const kit = { high };
  kit.group = new T.Group();
  kit.group.visible = false;
  kit.inner = new T.Group();
  kit.group.add(kit.inner);
  plv.root.add(kit.group);

  // lens bubble: a dark backdrop with an orchid rim, and a faint glass front
  const sph = plvTrack(new T.SphereGeometry(PLV_BUBBLE_R, high ? 48 : 24, high ? 32 : 16));
  const bubbleU = (front) => ({ uCore: { value: new T.Color(0x0d1020) }, uRim: { value: new T.Color(PLV_COL.high) }, uOpen: { value: 0 }, uFront: { value: front } });
  kit.backMat = plvTrack(new T.ShaderMaterial({ uniforms: bubbleU(0), vertexShader: PLV_MEM_VS, fragmentShader: PLV_BUBBLE_FS, side: T.BackSide, transparent: true, depthWrite: false, fog: false }));
  kit.frontMat = plvTrack(new T.ShaderMaterial({ uniforms: bubbleU(1), vertexShader: PLV_MEM_VS, fragmentShader: PLV_BUBBLE_FS, side: T.FrontSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }));
  kit.back = new T.Mesh(sph, kit.backMat); kit.back.renderOrder = 10;
  kit.front = new T.Mesh(sph, kit.frontMat); kit.front.renderOrder = 30;
  kit.group.add(kit.back, kit.front);

  // presynaptic axon + bouton (one lathe; local y = 0 is the release face)
  kit.preMat = plvMemMat(PLV_COL.pre, PLV_COL.preRim, { rimK: 0.85, emis: 0.08, alphaCore: 0.32 });
  const bouton = plvLathe([[0.0, 0], [0.09, 0.004], [0.14, 0.025], [0.165, 0.07], [0.165, 0.13], [0.14, 0.2], [0.1, 0.26], [0.06, 0.31], [0.045, 0.36], [0.04, 0.46], [0.03, 0.52], [0.0, 0.53]], segs);
  kit.pre = new T.Mesh(bouton, kit.preMat);
  kit.pre.position.y = PLV_PRE_Y;
  kit.pre.renderOrder = 12;
  kit.inner.add(kit.pre);

  // vesicles
  const nV = high ? 34 : 16;
  kit.vesGeo = plvTrack(new T.IcosahedronGeometry(0.019, high ? 1 : 0));
  kit.vesMat = plvTrack(new T.MeshStandardMaterial({ color: 0xffcf7a, emissive: 0xffcf7a, emissiveIntensity: 0.5, roughness: 0.3, metalness: 0 }));
  kit.ves = new T.InstancedMesh(kit.vesGeo, kit.vesMat, nV);
  kit.ves.renderOrder = 13;
  kit.ves.frustumCulled = false;
  kit.inner.add(kit.ves);
  const R = plvRng(42);
  kit.vData = [];
  for (let i = 0; i < nV; i++) {
    const docked = i < 6;
    let x, y, z;
    if (docked) { const a = (i / 6) * Math.PI * 2; x = Math.cos(a) * 0.06; z = Math.sin(a) * 0.06; y = PLV_PRE_Y + 0.028; }
    else {
      for (;;) { x = (R() - 0.5) * 0.24; y = PLV_PRE_Y + 0.07 + R() * 0.17; z = (R() - 0.5) * 0.24; if (x * x + z * z < 0.012 + (y - PLV_PRE_Y) * 0.02) break; }
    }
    kit.vData.push({ docked, bx: x, by: y, bz: z, ph: R() * 6.283, sp: 0.6 + R() * 0.8, rel: -1, scale: 1 });
  }

  // transmitter particles (local coordinates of the synapse)
  const nT = high ? 160 : 60;
  kit.txGeo = plvTrack(new T.BufferGeometry());
  kit.tx = { N: nT, pos: new Float32Array(nT * 3), size: new Float32Array(nT), alpha: new Float32Array(nT), tint: new Float32Array(nT),
    life: new Float32Array(nT).fill(-1), dur: new Float32Array(nT), x0: new Float32Array(nT), z0: new Float32Array(nT), x1: new Float32Array(nT), z1: new Float32Array(nT), ph: new Float32Array(nT), bound: new Uint8Array(nT) };
  kit.txGeo.setAttribute('position', new T.BufferAttribute(kit.tx.pos, 3).setUsage(T.DynamicDrawUsage));
  kit.txGeo.setAttribute('aSize', new T.BufferAttribute(kit.tx.size, 1).setUsage(T.DynamicDrawUsage));
  kit.txGeo.setAttribute('aAlpha', new T.BufferAttribute(kit.tx.alpha, 1).setUsage(T.DynamicDrawUsage));
  kit.txGeo.setAttribute('aTint', new T.BufferAttribute(kit.tx.tint, 1).setUsage(T.DynamicDrawUsage));
  kit.txMat = plvTrack(new T.ShaderMaterial({
    uniforms: { uPx: { value: 600 }, uCol: { value: new T.Color(PLV_COL.tx) }, uCol2: { value: new T.Color(0xffffff) }, uCol3: { value: new T.Color(PLV_COL.hot) } },
    vertexShader: PLV_POINTS_VS, fragmentShader: PLV_POINTS_FS, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
  }));
  kit.txPts = new T.Points(kit.txGeo, kit.txMat);
  kit.txPts.frustumCulled = false;
  kit.txPts.renderOrder = 16;
  kit.inner.add(kit.txPts);

  // dendrite shaft, spine neck and head
  kit.spineMat = plvMemMat(PLV_COL.spine, PLV_COL.high, { rimK: 0.7, emis: 0.1 });
  const shaftCurve = new T.CatmullRomCurve3([new T.Vector3(-0.52, PLV_SHAFT_Y + 0.04, 0.06), new T.Vector3(0, PLV_SHAFT_Y, 0), new T.Vector3(0.52, PLV_SHAFT_Y + 0.03, -0.06)]);
  kit.shaft = new T.Mesh(plvTrack(new T.TubeGeometry(shaftCurve, high ? 32 : 16, 0.075, high ? 16 : 8, false)), kit.spineMat);
  kit.neck = new T.Mesh(plvLathe([[0.05, 0], [0.032, 0.03], [0.025, 0.07], [0.028, 0.12], [0.04, 0.16]], segs), kit.spineMat);
  kit.neck.position.y = PLV_SHAFT_Y + 0.05;
  kit.headMat = plvMemMat(PLV_COL.spine, PLV_COL.high, { rimK: 0.85, emis: 0.12 });
  kit.head = new T.Mesh(plvTrack(new T.SphereGeometry(PLV_HEAD_R, high ? 40 : 20, high ? 24 : 12)), kit.headMat);
  for (const m of [kit.shaft, kit.neck, kit.head]) { m.renderOrder = 12; kit.inner.add(m); }

  // postsynaptic density + receptors
  kit.psdMat = plvTrack(new T.MeshBasicMaterial({ color: PLV_COL.high, transparent: true, opacity: 0.35, depthWrite: false, side: T.DoubleSide, fog: false }));
  kit.psd = new T.Mesh(plvTrack(new T.CircleGeometry(1, 40)), kit.psdMat);
  kit.psd.rotation.x = -Math.PI / 2;
  kit.psd.renderOrder = 14;
  kit.inner.add(kit.psd);
  kit.recGeo = plvTrack(new T.CylinderGeometry(0.011, 0.011, 0.035, high ? 8 : 6));
  kit.ampaMat = plvTrack(new T.MeshStandardMaterial({ color: PLV_COL.ampa, emissive: PLV_COL.ampa, emissiveIntensity: 0.55, roughness: 0.35 }));
  kit.ampa = new T.InstancedMesh(kit.recGeo, kit.ampaMat, PLV_MAX_AMPA);
  kit.ampa.frustumCulled = false;
  kit.nmdaGeo = plvTrack(new T.CylinderGeometry(0.012, 0.012, 0.045, high ? 8 : 6));
  kit.nmdaMat = plvTrack(new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.35 }));
  kit.nmda = new T.InstancedMesh(kit.nmdaGeo, kit.nmdaMat, PLV_NMDA);
  kit.nmda.frustumCulled = false;
  for (let i = 0; i < PLV_NMDA; i++) kit.nmda.setColorAt(i, plv.tmp.col.setHex(PLV_COL.nmda));
  kit.ampa.renderOrder = 15; kit.nmda.renderOrder = 15;
  kit.inner.add(kit.ampa, kit.nmda);
  kit.rec = Array.from({ length: PLV_MAX_AMPA }, () => ({ lvl: 0, from: 0, to: 0, t: 1, delay: 0, dur: 0.5 }));

  // dopamine varicosity + haze (only shown for dopamine-gated changes)
  kit.daMat = plvMemMat(0x3d2c5e, PLV_COL.da, { rimK: 0.9, emis: 0.15 });
  kit.da = new T.Mesh(plvTrack(new T.SphereGeometry(0.06, 20, 14)), kit.daMat);
  kit.da.position.set(0.24, -0.16, 0.05);
  kit.da.renderOrder = 12;
  kit.inner.add(kit.da);
  const nH = 40;
  kit.hazeGeo = plvTrack(new T.BufferGeometry());
  kit.haze = { N: nH, pos: new Float32Array(nH * 3), size: new Float32Array(nH), alpha: new Float32Array(nH), tint: new Float32Array(nH), dir: new Float32Array(nH * 3), t: -1 };
  for (let i = 0; i < nH; i++) {
    const a = R() * 6.283, b = (R() - 0.5) * 2.4;
    kit.haze.dir[i * 3] = Math.cos(a) * Math.cos(b) * (0.5 + R()); kit.haze.dir[i * 3 + 1] = Math.sin(b) * (0.5 + R()); kit.haze.dir[i * 3 + 2] = Math.sin(a) * Math.cos(b) * (0.5 + R());
  }
  kit.hazeGeo.setAttribute('position', new T.BufferAttribute(kit.haze.pos, 3).setUsage(T.DynamicDrawUsage));
  kit.hazeGeo.setAttribute('aSize', new T.BufferAttribute(kit.haze.size, 1).setUsage(T.DynamicDrawUsage));
  kit.hazeGeo.setAttribute('aAlpha', new T.BufferAttribute(kit.haze.alpha, 1).setUsage(T.DynamicDrawUsage));
  kit.hazeGeo.setAttribute('aTint', new T.BufferAttribute(kit.haze.tint, 1));
  kit.hazeMat = plvTrack(new T.ShaderMaterial({
    uniforms: { uPx: { value: 600 }, uCol: { value: new T.Color(PLV_COL.da) }, uCol2: { value: new T.Color(PLV_COL.da) }, uCol3: { value: new T.Color(PLV_COL.da) } },
    vertexShader: PLV_POINTS_VS, fragmentShader: PLV_POINTS_FS, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
  }));
  kit.hazePts = new T.Points(kit.hazeGeo, kit.hazeMat);
  kit.hazePts.frustumCulled = false;
  kit.hazePts.renderOrder = 17;
  kit.inner.add(kit.hazePts);

  // leader line material (geometry is rebuilt per opening)
  kit.leaderMat = plvTrack(new T.ShaderMaterial({
    uniforms: { uWidth: { value: 0.004 }, uColor: { value: new T.Color(PLV_COL.high) }, uReveal: { value: 0 }, uTime: { value: 0 } },
    vertexShader: PLV_LINK_VS, fragmentShader: PLV_LEADER_FS, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
  }));
  kit.leader = null;

  // DOM labels
  kit.labels = [];
  if (typeof document !== 'undefined') {
    const host = document.getElementById('app') || document.body;
    const box = document.createElement('div');
    box.id = 'plas-labels';
    box.setAttribute('aria-hidden', 'true');
    host.appendChild(box);
    // plain words, introduced a step at a time (science names live in the card's "More")
    const defs = [
      [i18nT('Sending cell'), new T.Vector3(-0.15, PLV_PRE_Y + 0.24, 0), 'l', 0],
      [i18nT('Receiving cell'), new T.Vector3(0.11, PLV_SHAFT_Y + 0.12, 0), 'r', 0],
      [i18nT('Gap'), new T.Vector3(0.15, (PLV_PRE_Y + PLV_PSD_Y) / 2, 0), 'r', 1],
      [i18nT('Receivers'), new T.Vector3(-0.08, PLV_PSD_Y + 0.005, 0.0), 'l', 2],
    ];
    for (const [text, local, side, step] of defs) {
      const el = document.createElement('span');
      el.className = 'plas-label plas-label-' + side;
      el.textContent = text;
      box.appendChild(el);
      kit.labels.push({ el, local, step });
    }
    kit.labelBox = box;
  }
  plv.kit = kit;
  plvKitSetWeight(0.2, true);
  return kit;
}

/** Receptor count, spine head and PSD size follow the weight. Instant or animated (staggered insertion). */
function plvKitSetWeight(w, instant) {
  const kit = plv.kit;
  if (!kit) return;
  const n = Math.max(0, Math.min(PLV_MAX_AMPA, Math.round(4 + 20 * w)));
  kit.wTarget = w;
  let order = 0;
  for (let i = 0; i < PLV_MAX_AMPA; i++) {
    const r = kit.rec[i];
    const want = i < n ? 1 : 0;
    if (instant || plv.reduced) { r.lvl = r.from = r.to = want; r.t = 1; continue; }
    if (r.to !== want) {
      r.from = r.lvl; r.to = want; r.t = 0;
      r.delay = want ? 0.22 * order++ : 0.15 * order++;
      r.dur = want ? 0.7 : 0.9;
    }
  }
  if (instant || plv.reduced) { kit.headS = kit.headFrom = kit.headTo = 0.7 + 0.7 * w; kit.headT = 1; }
  else { kit.headFrom = kit.headS; kit.headTo = 0.7 + 0.7 * w; kit.headT = 0; }
  plvKitLayout();
}

/** Place head, PSD and receptors for the current head scale and receptor levels. */
function plvKitLayout() {
  const kit = plv.kit, tmp = plv.tmp;
  const hs = kit.headS;
  const hr = PLV_HEAD_R * hs;
  kit.head.scale.set(hs, hs * 0.82, hs);
  kit.head.position.y = PLV_PSD_Y - hr * 0.82;
  kit.neck.scale.y = Math.max(0.2, (kit.head.position.y - hr * 0.6 - (PLV_SHAFT_Y + 0.05)) / 0.16);
  let present = 0;
  for (const r of kit.rec) present += r.lvl > 0.02 ? 1 : 0;
  const rp = 0.03 + 0.013 * Math.sqrt(Math.max(4, present));
  kit.psd.scale.setScalar(Math.min(hr * 0.95, rp + 0.012));
  kit.psd.position.y = PLV_PSD_Y + 0.001;
  const golden = 2.399963;
  const nAll = PLV_MAX_AMPA + PLV_NMDA;
  let ai = 0, ni = 0;
  for (let i = 0; i < nAll; i++) {
    const isN = (i % 5 === 2) && ni < PLV_NMDA;
    const rr = rp * Math.sqrt((i + 0.5) / nAll);
    const a = i * golden;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const ySurf = PLV_PSD_Y - (x * x + z * z) / (2 * Math.max(0.05, hr));
    if (isN) {
      tmp.p.set(x, ySurf + 0.02, z); tmp.s.set(1, 1, 1);
      tmp.m.compose(tmp.p, tmp.q.identity(), tmp.s);
      kit.nmda.setMatrixAt(ni++, tmp.m);
    } else if (ai < PLV_MAX_AMPA) {
      const r = kit.rec[ai];
      const lv = Math.max(0, r.lvl);
      tmp.p.set(x, ySurf - 0.02 + 0.035 * lv, z); tmp.s.set(lv > 0.001 ? 1 : 0, Math.max(0.001, lv), lv > 0.001 ? 1 : 0);
      tmp.m.compose(tmp.p, tmp.q.identity(), tmp.s);
      kit.ampa.setMatrixAt(ai++, tmp.m);
    }
  }
  kit.ampa.instanceMatrix.needsUpdate = true;
  kit.nmda.instanceMatrix.needsUpdate = true;
}

/* ---------------------------------------------------------------- close-up choreography */

/**
 * Open the magnifier on one change. opts: {regionId, wBefore, wAfter, dir, mech, gate, onDone, distance}
 * Returns false if it cannot run (no root).
 */
export function plvCloseupStart(opts) {
  if (!plv.root) return false;
  if (plv.cu) plvCloseupAbort();
  const T = plv.T, sc = plv.scene, cam = sc.camera;
  if (!plv.kit || plv.kit.high !== (plvTier() === 'high')) {
    if (plv.kit) plvKitDispose();
    plvBuildKit();
  }
  const kit = plv.kit;
  const post = sc.centroid(opts.regionId);
  const centre = plv.tmp.a.set(PLV_BRAIN_CENTRE[0], PLV_BRAIN_CENTRE[1], PLV_BRAIN_CENTRE[2]);
  const dir = post.clone().sub(centre);
  const camRight = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
  camRight.y = 0;
  if (dir.lengthSq() < 1e-6 || Math.abs(dir.clone().normalize().y) > 0.8 || post.length() < 0.55) {
    dir.copy(camRight.lengthSq() > 1e-6 ? camRight : new T.Vector3(1, 0, 0));
  }
  dir.normalize();
  const anchor = post.clone().addScaledVector(dir, 1.75);
  const toCam = cam.position.clone().sub(anchor).normalize();
  const view = dir.clone().multiplyScalar(0.55).addScaledVector(toCam, 0.45).normalize();
  const tanH = Math.tan(((cam.fov || 40) * Math.PI / 180) / 2);
  const aspect = cam.aspect || 1;
  const dist = opts.distance || (aspect < 0.8 ? PLV_BUBBLE_R / (tanH * aspect * 0.86) : PLV_BUBBLE_R / (tanH * 0.62));
  const camPos = anchor.clone().addScaledVector(view, dist);
  // lift the bubble above the story card (a bottom sheet on phones): move camera and target down together
  const narrow = typeof window !== 'undefined' && window.innerWidth < 760;
  const lift = (narrow ? 0.36 : 0.14) * dist * tanH;
  const fwd = anchor.clone().sub(camPos).normalize();
  const upv = new T.Vector3(0, 1, 0).addScaledVector(fwd, -fwd.y);
  if (upv.lengthSq() < 1e-6) upv.set(0, 0, 1);
  upv.normalize();
  const camTo = camPos.clone().addScaledVector(upv, -lift);
  const aimTo = anchor.clone().addScaledVector(upv, -lift);

  kit.group.position.copy(anchor);
  kit.group.scale.setScalar(0.001);
  kit.group.visible = true;
  kit.inner.up.set(0, 1, 0);
  kit.inner.lookAt(camPos);

  // leader: region centroid → bubble edge
  if (kit.leader) { plv.root.remove(kit.leader); if (plv.bag.has(kit.leader.geometry)) { kit.leader.geometry.dispose(); plv.bag.delete(kit.leader.geometry); } }
  const edge = anchor.clone().addScaledVector(dir, -PLV_BUBBLE_R);
  const lc = new T.LineCurve3(post.clone(), edge);
  kit.leader = new T.Mesh(plvTrack(plvTubeGeometry(lc, 24, 5)), kit.leaderMat);
  kit.leader.renderOrder = 8;
  plv.root.add(kit.leader);

  plvKitSetWeight(opts.wBefore, true);
  kit.da.visible = opts.mech === 'dopamine_gated';
  kit.haze.t = -1;
  kit.tx.life.fill(-1);
  for (const v of kit.vData) { v.rel = -1; v.scale = 1; }
  const cortexEl = typeof document !== 'undefined' ? document.getElementById('cortex-opacity') : null;
  plv.cu = {
    t: 0, step: 0, reach: 0, opts, anchor, camPos, camTo, aimTo, dir,
    pose: { pos: cam.position.clone(), target: sc.controls ? sc.controls.target.clone() : new T.Vector3() },
    cortex0: cortexEl && Number.isFinite(parseFloat(cortexEl.value)) ? parseFloat(cortexEl.value) : 1,
    flown: false, back: false, spikes: PLV_CU.spikes.map(() => false), post: false, done: false, open: 0,
    reduced: plv.reduced, faded: false,
  };
  if (sc.setIdleRotate) sc.setIdleRotate(false);
  if (plv.reduced) plvFade(true);
  return true;
}

/** Leave immediately (mode exit, new scenario). Restores the camera pose and cortex opacity. */
export function plvCloseupAbort() {
  const cu = plv.cu, sc = plv.scene;
  if (!cu) return;
  plv.cu = null;
  if (cu.flown && !cu.back && sc && sc.flyToPose) sc.flyToPose(cu.pose.pos, cu.pose.target, { duration: 0.6, ease: 'inOutCubic' });
  if (sc && sc.setCortexOpacity) sc.setCortexOpacity(cu.cortex0);
  if (plv.kit) { plv.kit.group.visible = false; if (plv.kit.leader) plv.kit.leader.visible = false; plvKitLabels(false); }
  plvFade(false, true);
}

export function plvCloseupActive() { return !!plv.cu; }

/** The step the close-up is on (0..2), or -1 when closed or already leaving. */
export function plvCloseupStep() { return plv.cu && !plv.cu.back ? plv.cu.step : -1; }

/** Release the current hold: go to the next step. Returns the new step (stays at 2 on the last). */
export function plvCloseupNext() {
  const cu = plv.cu;
  if (!cu || cu.back) return -1;
  if (cu.step < cu.reach) { cu.step++; return cu.step; }   // re-reading: only the words and labels move
  if (cu.step < PLV_CU.hold.length - 1) {
    // a step the reader skipped through before its animation finished jumps to that animation's end
    if (cu.t < PLV_CU.hold[cu.step]) cu.t = PLV_CU.hold[cu.step];
    cu.step++;
    cu.reach = cu.step;
  }
  return cu.step;
}

/**
 * Previous step: the words and labels go back one step; the picture keeps what already happened
 * (the change is not undone), so re-reading never replays or reverses the animation. Returns the step.
 */
export function plvCloseupPrev() {
  const cu = plv.cu;
  if (!cu || cu.back) return -1;
  if (cu.step > 0) cu.step--;
  return cu.step;
}

/** "Back to the brain": finish the change instantly if it has not happened yet, then fly home. */
export function plvCloseupBack() {
  const cu = plv.cu;
  if (!cu || cu.back) return;
  for (let i = 0; i < cu.spikes.length; i++) cu.spikes[i] = true;
  if (!cu.post) {
    cu.post = true;
    const o = cu.opts;
    if (o.dir !== 'none' && (typeof o.gate !== 'number' || o.gate > 0.02)) plvKitSetWeight(o.wAfter, true);
  }
  cu.t = PLV_CU.back;
  cu.step = PLV_CU.hold.length;
}

function plvFade(on, instant) {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('plas-fade');
  if (!el) {
    if (!on) return;
    el = document.createElement('div');
    el.id = 'plas-fade';
    (document.getElementById('app') || document.body).appendChild(el);
  }
  if (instant) el.style.transition = 'none'; else el.style.transition = '';
  el.classList.toggle('on', !!on);
}

function plvKitDispose() {
  const kit = plv.kit;
  if (!kit) return;
  if (plv.root) plv.root.remove(kit.group);
  if (kit.leader && plv.root) plv.root.remove(kit.leader);
  // geometries/materials are in plv.bag; dispose the kit's own now so a rebuilt kit does not leak
  const own = [kit.backMat, kit.frontMat, kit.preMat, kit.vesGeo, kit.vesMat, kit.txGeo, kit.txMat, kit.spineMat, kit.headMat,
    kit.psdMat, kit.recGeo, kit.ampaMat, kit.nmdaGeo, kit.nmdaMat, kit.daMat, kit.hazeGeo, kit.hazeMat, kit.leaderMat,
    kit.back && kit.back.geometry, kit.pre && kit.pre.geometry, kit.shaft && kit.shaft.geometry, kit.neck && kit.neck.geometry,
    kit.head && kit.head.geometry, kit.psd && kit.psd.geometry, kit.da && kit.da.geometry, kit.leader && kit.leader.geometry];
  for (const x of own) if (x && plv.bag.has(x)) { try { x.dispose(); } catch (err) { /* ignore */ } plv.bag.delete(x); }
  if (kit.ves) kit.ves.dispose();
  if (kit.ampa) kit.ampa.dispose();
  if (kit.nmda) kit.nmda.dispose();
  if (kit.labelBox && kit.labelBox.parentNode) kit.labelBox.parentNode.removeChild(kit.labelBox);
  plv.kit = null;
}

function plvKitLabels(show) {
  const kit = plv.kit;
  if (!kit || !kit.labelBox) return;
  kit.labelBox.classList.toggle('on', !!show);
}

function plvEmitTransmitter(x, z, n) {
  const tx = plv.kit.tx, R = plv.rng;
  let made = 0;
  for (let i = 0; i < tx.N && made < n; i++) {
    if (tx.life[i] >= 0) continue;
    tx.life[i] = 0;
    tx.dur[i] = 0.25 + 0.2 * R();
    tx.x0[i] = x + (R() - 0.5) * 0.03; tx.z0[i] = z + (R() - 0.5) * 0.03;
    tx.x1[i] = (R() - 0.5) * 0.13; tx.z1[i] = (R() - 0.5) * 0.13;
    tx.ph[i] = R() * 6.283;
    tx.bound[i] = 0;
    made++;
  }
}

function plvSpike(cu) {
  const kit = plv.kit;
  kit.spikeT = 0;
  // two docked vesicles move to the membrane, fuse and release
  let picked = 0;
  for (const v of kit.vData) {
    if (!v.docked || v.rel >= 0) continue;
    v.rel = 0;
    picked++;
    if (picked >= 2) break;
  }
  kit.bound = 0;
}

function plvUpdateCloseup(dt) {
  const cu = plv.cu, kit = plv.kit, sc = plv.scene;
  if (!cu || !kit) return;
  const C = PLV_CU;
  // the clock waits at the current step's hold until the reader moves on
  if (!cu.back && cu.step >= C.hold.length) cu.back = true;
  cu.t = cu.back ? cu.t + dt : Math.min(cu.t + dt, C.hold[Math.max(cu.step, cu.reach || 0)]);
  const t = cu.t;
  const R = plv.reduced;
  const o = cu.opts;
  const leaving = cu.back;

  // open / close
  let open;
  if (R) open = leaving && t >= C.back + 0.25 ? 0 : 1;
  else open = !leaving ? plvWin(t, 0, 0.9, (u) => plvE.outBack(u, 1.4)) : 1 - plvWin(t, C.back + 0.2, 1.0, plvE.inOutCubic);
  cu.open = open;
  kit.group.scale.setScalar(Math.max(0.001, open));
  kit.backMat.uniforms.uOpen.value = plvC01(open);
  kit.frontMat.uniforms.uOpen.value = plvC01(open);
  kit.leaderMat.uniforms.uReveal.value = R ? (leaving ? 0 : 1.01) : (!leaving ? plvWin(t, 0, 1.0, plvE.inOutCubic) : 1 - plvWin(t, C.back, 1.1, plvE.inOutCubic));
  kit.leaderMat.uniforms.uTime.value = plv.time;
  if (kit.leader) kit.leader.visible = true;

  // camera
  if (!cu.flown && t >= (R ? 0.25 : C.fly)) {
    cu.flown = true;
    if (sc.flyToPose) sc.flyToPose(cu.camTo, cu.aimTo, { duration: R ? 0.05 : C.flyDur, ease: 'inOutCubic' });
    if (R) plvFade(false);
  }
  if (!R) {
    const c = !leaving ? plvWin(t, C.fly, C.flyDur, plvE.inOutSine) : 1 - plvWin(t, C.back, 1.2, plvE.inOutSine);
    if (sc.setCortexOpacity) sc.setCortexOpacity(cu.cortex0 + (0.25 - cu.cortex0) * c);
  } else if (sc.setCortexOpacity) sc.setCortexOpacity(leaving ? cu.cortex0 : 0.25);
  if (leaving && !cu.flewBack) {
    cu.flewBack = true;
    if (R) plvFade(true);
    if (sc.flyToPose) sc.flyToPose(cu.pose.pos, cu.pose.target, { duration: R ? 0.05 : C.backDur, ease: 'inOutCubic' });
  }
  if (R && leaving && !cu.faded && t >= C.back + 0.3) { cu.faded = true; plvFade(false); }

  // presynaptic spikes: three while the reader watches step 1, two more after the change
  for (let i = 0; i < C.spikes.length; i++) if (!cu.spikes[i] && t >= C.spikes[i]) { cu.spikes[i] = true; plvSpike(cu); }
  if (kit.spikeT != null) {
    kit.spikeT += dt;
    const bt = kit.spikeT / 0.4;
    kit.preMat.uniforms.uBandY.value = bt <= 1.2 ? 0.55 - 0.6 * plvC01(bt) : -9;
    if (bt > 1.4) kit.spikeT = null;
  }
  // vesicles
  const tm = plv.time;
  const tmp = plv.tmp;
  for (let i = 0; i < kit.vData.length; i++) {
    const v = kit.vData[i];
    let x = v.bx, y = v.by, z = v.bz, s = 1;
    if (!v.docked) { x += 0.012 * Math.sin(tm * v.sp + v.ph); y += 0.01 * Math.sin(tm * v.sp * 0.8 + v.ph * 1.7); z += 0.012 * Math.cos(tm * v.sp * 1.1 + v.ph); }
    if (v.rel >= 0) {
      v.rel += dt;
      const r = v.rel;
      if (r < 0.12) y = v.by - (v.by - (PLV_PRE_Y + 0.012)) * plvE.inCubic(r / 0.12);
      else if (r < 0.24) { y = PLV_PRE_Y + 0.012; s = 1 - (r - 0.12) / 0.12; if (!v.fused) { v.fused = true; plvEmitTransmitter(v.bx, v.bz, 12 + Math.floor(plv.rng() * 9)); } }
      else if (r < 0.54) s = 0;
      else if (r < 0.84) s = plvE.outCubic((r - 0.54) / 0.3);
      else { v.rel = -1; v.fused = false; }
    }
    tmp.p.set(x, y, z); tmp.s.setScalar(Math.max(0.0001, s));
    tmp.m.compose(tmp.p, tmp.q.identity(), tmp.s);
    kit.ves.setMatrixAt(i, tmp.m);
  }
  kit.ves.instanceMatrix.needsUpdate = true;

  // transmitter: cross the cleft with a deterministic wobble, bind at the PSD
  const tx = kit.tx;
  let flash = 0;
  const psdR = kit.psd.scale.x;
  for (let i = 0; i < tx.N; i++) {
    if (tx.life[i] < 0) { if (tx.alpha[i] !== 0) { tx.alpha[i] = 0; tx.size[i] = 0; } continue; }
    tx.life[i] += dt;
    const u = tx.life[i] / tx.dur[i];
    const j = i * 3;
    if (u < 1) {
      const e = plvE.outSine(u);
      tx.pos[j] = tx.x0[i] + (tx.x1[i] - tx.x0[i]) * e + 0.01 * Math.sin(u * 9 + tx.ph[i]);
      tx.pos[j + 1] = (PLV_PRE_Y - 0.005) + (PLV_PSD_Y + 0.012 - PLV_PRE_Y + 0.005) * e;
      tx.pos[j + 2] = tx.z0[i] + (tx.z1[i] - tx.z0[i]) * e + 0.01 * Math.cos(u * 7 + tx.ph[i]);
      tx.size[i] = 0.018; tx.alpha[i] = 0.9; tx.tint[i] = 0;
    } else {
      if (!tx.bound[i]) { tx.bound[i] = 1; if (Math.hypot(tx.x1[i], tx.z1[i]) < psdR) kit.bound = (kit.bound || 0) + 1; }
      const f = (u - 1) * tx.dur[i] / 0.18;
      tx.size[i] = 0.018 * (1 + 0.8 * plvC01(f)); tx.alpha[i] = 0.9 * (1 - plvC01(f)); tx.tint[i] = 1;
      if (f >= 1) tx.life[i] = -1;
      flash = Math.max(flash, 1 - plvC01(f));
    }
  }
  kit.txGeo.attributes.position.needsUpdate = true;
  kit.txGeo.attributes.aSize.needsUpdate = true;
  kit.txGeo.attributes.aAlpha.needsUpdate = true;
  kit.txGeo.attributes.aTint.needsUpdate = true;
  const nA = Math.round(4 + 20 * (kit.wTarget || 0));
  kit.ampaMat.emissiveIntensity = 0.55 + flash * Math.min(1.6, 0.04 * (kit.bound || 0) * nA / 6);
  kit.psdMat.opacity = 0.35 + 0.35 * flash;

  // the plasticity event (step 2)
  const gate = typeof o.gate === 'number' ? o.gate : 1;
  if (o.mech === 'dopamine_gated' && !cu.hazeFired && !leaving && t >= C.haze && gate > 0.02) { cu.hazeFired = true; kit.haze.t = 0; }
  if (!cu.post && t >= C.change) {
    cu.post = true;
    if (o.dir !== 'none' && gate > 0.02 && Math.abs(o.wAfter - o.wBefore) > 1e-4) plvKitSetWeight(o.wAfter, false);
    cu.caT = 0;
  }
  if (cu.caT != null) {
    cu.caT += dt;
    let ca;
    if (o.dir === 'none') ca = 0;
    else if (o.dir === 'down') ca = 0.35 * (1 - plvC01(cu.caT / 0.7));
    else if (gate <= 0.02) ca = plvC01(cu.caT / 0.25) * (1 - plvE.inSine(plvC01((cu.caT - 0.25) / 0.9)));
    else ca = cu.caT < 0.25 ? cu.caT / 0.25 : 1 - 0.8 * plvC01((cu.caT - 0.25) / 0.35);
    kit.headMat.uniforms.uCa.value = ca;
    const nmdaOn = o.dir === 'up' && cu.caT < 0.6;
    for (let i = 0; i < PLV_NMDA; i++) kit.nmda.setColorAt(i, tmp.col.setHex(nmdaOn ? PLV_COL.hot : PLV_COL.nmda));
    if (kit.nmda.instanceColor) kit.nmda.instanceColor.needsUpdate = true;
  } else kit.headMat.uniforms.uCa.value = 0;

  // dopamine haze
  if (kit.haze.t >= 0) {
    kit.haze.t += dt;
    const h = kit.haze, ht = plvC01(h.t / 1.4);
    for (let i = 0; i < h.N; i++) {
      const j = i * 3, e = plvE.outCubic(ht) * 0.22;
      h.pos[j] = kit.da.position.x + h.dir[j] * e; h.pos[j + 1] = kit.da.position.y + h.dir[j + 1] * e; h.pos[j + 2] = kit.da.position.z + h.dir[j + 2] * e;
      h.size[i] = 0.03 + 0.03 * ht; h.alpha[i] = 0.45 * Math.sin(Math.PI * ht);
    }
    h.geoDirty = true;
    if (h.t > 1.5) { h.t = -2; for (let i = 0; i < h.N; i++) h.alpha[i] = 0; }
    kit.hazeGeo.attributes.position.needsUpdate = true;
    kit.hazeGeo.attributes.aSize.needsUpdate = true;
    kit.hazeGeo.attributes.aAlpha.needsUpdate = true;
  }

  // receptors and spine head growth
  let moving = false;
  for (const r of kit.rec) {
    if (r.t >= 1) continue;
    if (r.delay > 0) { r.delay -= dt; moving = true; continue; }
    r.t = Math.min(1, r.t + dt / r.dur);
    const e = r.to > r.from ? plvE.outBack(r.t, 1.6) : plvE.inOutSine(r.t);
    r.lvl = r.from + (r.to - r.from) * e;
    moving = true;
  }
  if (kit.headT < 1) {
    kit.headT = Math.min(1, kit.headT + dt / 1.6);
    kit.headS = kit.headFrom + (kit.headTo - kit.headFrom) * plvE.outBack(kit.headT, 1.2);
    moving = true;
  }
  if (moving) plvKitLayout();

  // labels at 30 Hz, only while the lens is open; each appears with its step, on phones too
  const showLabels = open > 0.85 && !leaving && t >= C.labelsAt;
  plvKitLabels(showLabels);
  for (const lb of kit.labels) if (lb.el) lb.el.classList.toggle('on', showLabels && cu.step >= lb.step);
  if (showLabels && plv.time - plv.lastLabelAt > 1 / 30 && kit.labels.length) {
    plv.lastLabelAt = plv.time;
    kit.inner.updateMatrixWorld(true);
    const w = typeof window !== 'undefined' ? window.innerWidth : 1, hgt = typeof window !== 'undefined' ? window.innerHeight : 1;
    for (const lb of kit.labels) {
      tmp.d.copy(lb.local).applyMatrix4(kit.inner.matrixWorld).project(sc.camera);
      lb.el.style.transform = 'translate(' + Math.round((tmp.d.x * 0.5 + 0.5) * w) + 'px,' + Math.round((-tmp.d.y * 0.5 + 0.5) * hgt) + 'px)';
    }
  }

  if (leaving && t >= (R ? C.back + 0.6 : C.done) && !cu.done) {
    cu.done = true;
    kit.group.visible = false;
    if (kit.leader) kit.leader.visible = false;
    plvKitLabels(false);
    if (sc.setCortexOpacity) sc.setCortexOpacity(cu.cortex0);
    plv.cu = null;
    if (typeof o.onDone === 'function') { try { o.onDone(); } catch (err) { /* the mode's callback must not break the frame */ } }
  }
}
