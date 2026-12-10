// Plasticity's Diagram view, in 3D: the "lifted anatomy" stage.
//
// The two or three brain areas the current step is about lift out of the brain as their own real
// shapes (a cortical patch becomes a thin slab of cortex, a deep structure keeps its own mesh), and
// float apart in a dark studio as pale, softly lit specimens with a fine rim light. The links between
// them are fibre bundles: a few dozen thin strands that gain or lose strands (and so body) with the
// model weight, with a dashed "sleeve" at the earlier strength and one signal that travels when the
// page runs. The rest of the brain stays behind as a faint silhouette.
//
// One object = one brain area. The model knows nothing finer, so nothing here draws single cells.
//
// This file owns the WebGL side only: its own Scene and camera on the app's renderer, its own drag
// controls, an optional bloom chain on the high tier, and disposal of all of it. plasticity-diagram.js
// stays the conductor: every frame it says where each area sits on screen, how strong each link is
// and how far the page has got, and it draws the words (crisp SVG text pinned to plsProject()).
// Nothing here runs at load time.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CORTICAL_IDS } from '../brain/parcellation.js';

const PLS_C = Object.freeze({
  accent: 0xec8fd0,     // the plasticity accent: the fibres
  warm: 0xffc37a,       // a link that just grew
  cool: 0x7aa7ff,       // a link that just shrank
  slate: 0x9aa9e6,      // a weaker link, settled
  muted: 0x8a8ea6,      // a change that was held back ("no change")
  off: 0x5a5e66,        // switched off
  body: 0xb9afc2,       // the specimens: pale milk glass
  bodyOff: 0x5a5e66,
  rim: 0xc6d6ff,        // cool rim on the specimens
  glow: 0xffb8e2,       // their soft inner light
  signal: 0xfff1f8,
  sleeve: 0xe8ecf8,
  bgIn: 0x141622, bgOut: 0x040509, bgHaze: 0x1c1830,
  whisper: 0x7f8fd0,
});
const PLS_FOV = { wide: 30, narrow: 34 };
const PLS_DIST = 9;                 // camera distance to the composition (world units)
const PLS_ELEV = 15 * Math.PI / 180;
const PLS_STRANDS = { high: 26, reduced: 22, low: 12 };
const PLS_SEGS = { high: 72, reduced: 56, low: 36 };
const PLS_RING = { high: 7, reduced: 6, low: 5 };
const PLS_EXPOSURE = 1.0;
const PLS_TONE = 'neutral';
const PLS_BLOOM = { strength: 0.42, radius: 0.42, threshold: 0.9 };
const PLS_HOME_BACK = { wait: 2.6, dur: 1.2 };

const pls = {
  sc: null, on: false,
  scene: null, cam: null, controls: null, root: null,
  bg: null, whisper: null, lights: null,
  specs: new Map(), links: new Map(), shapes: new Map(),
  owned: [],                // geometries/materials/textures this file made
  tmpl: null, tmplKey: '',  // shared strand + sleeve templates
  glowTex: null,
  composer: null, bloom: null, bloomRamp: 0,
  frame: null,              // {C, R, U, F, Y, D, fov, s, ox, oy, W, H, band}
  bandKey: '',
  tr: null,                 // {kind, u}
  start: null,              // main camera at the start of the lift {pos, target, fov}
  stamp: 0,
  time: 0,
  reduced: false,
  drag: { active: false, idle: 99, back: null },
  listeners: [],
  lost: false,
  hatchPx: 9,
  tierKey: '',
  tmplPool: null,
  v: null,                  // scratch vectors, made once on open
};

/* ---------- small helpers ---------- */

function plsClamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
function plsWin(t, a, b) { const x = plsClamp((t - a) / (b - a), 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
function plsLin(t, a, b) { return plsClamp((t - a) / (b - a), 0, 1); }
function plsOutCubic(t) { const x = plsClamp(t, 0, 1); return 1 - Math.pow(1 - x, 3); }
function plsHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; }
function plsOwn(x) { pls.owned.push(x); return x; }
function plsOn(el, type, fn, opt) { if (!el) return; el.addEventListener(type, fn, opt); pls.listeners.push({ el, type, fn, opt }); }

/** The tier the scene runs at now (it can change mid-view). */
function plsTier() {
  const t = pls.sc && pls.sc.qualityTier;
  return t === 'low' || t === 'reduced' ? t : 'high';
}

/* ---------- shaders ---------- */

// The fibre bundle and its "before" sleeve share one vertex shader. The centre line is a cubic
// Bezier given by four uniforms, so the bundle follows the areas while they glide, with no geometry
// rebuilt and nothing allocated per frame. Each strand sits at a fixed sunflower spot of the bundle's
// cross-section, inner strands first; the weight says how many strands are lit (uN), so the visible
// radius grows like the square root of the weight (area-preserving) and strand count is monotonic.
const PLS_FIBRE_VS = `
uniform vec3 uP0; uniform vec3 uP1; uniform vec3 uP2; uniform vec3 uP3;
uniform vec3 uFwd;
uniform float uR; uniform float uSr; uniform float uN; uniform float uSleeve; uniform float uGR;
attribute vec4 aA;   // t along, strand rank, phase, brightness
attribute vec2 aRing;
attribute vec2 aOff;
varying vec3 vN; varying vec3 vT; varying vec3 vW; varying vec4 vA; varying float vVis;
#include <fog_pars_vertex>
vec3 plsBez(float t) { float u = 1.0 - t; return u*u*u*uP0 + 3.0*u*u*t*uP1 + 3.0*u*t*t*uP2 + t*t*t*uP3; }
vec3 plsBezD(float t) { float u = 1.0 - t; return 3.0*u*u*(uP1-uP0) + 6.0*u*t*(uP2-uP1) + 3.0*t*t*(uP3-uP2); }
void main() {
  float t = aA.x;
  vec3 T = normalize(plsBezD(clamp(t, 0.002, 0.998)));
  vec3 N = normalize(cross(T, uFwd));
  vec3 B = normalize(cross(N, T));
  float pinch = mix(0.22, 1.0, pow(sin(3.14159265 * t), 0.65));
  vec3 p = plsBez(t);
  vec3 ringN = N * aRing.x + B * aRing.y;
  float vis = 1.0;
  if (uSleeve > 0.5) {
    p += ringN * uGR * pinch;
  } else {
    float ang = 1.7 * t + aA.z * 0.6;
    float c = cos(ang), s = sin(ang);
    vec2 o = vec2(c * aOff.x - s * aOff.y, s * aOff.x + c * aOff.y);
    o += 0.07 * vec2(sin(t * 8.0 + aA.z * 6.2831), cos(t * 6.0 + aA.z * 4.0));
    vis = clamp(uN - aA.y, 0.0, 1.0);
    float sr = uSr * vis * mix(0.55, 1.0, pinch);
    p += (N * o.x + B * o.y) * uR * pinch + ringN * sr;
  }
  vVis = vis;
  vN = ringN; vT = T; vA = aA;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vW = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const PLS_FIBRE_FS = `
uniform vec3 uCol; uniform vec3 uTintCol; uniform vec3 uSigCol; uniform vec3 uKey; uniform vec3 uRimDir; uniform vec3 uRimCol;
uniform float uOp; uniform float uTint; uniform float uHead; uniform float uSig; uniform float uW; uniform float uDash;
uniform float uReveal; uniform float uS; uniform float uBreath;
varying vec3 vN; varying vec3 vT; varying vec3 vW; varying vec4 vA; varying float vVis;
#include <fog_pars_fragment>
void main() {
  if (vVis <= 0.001 || vA.x > uReveal) discard;
  if (uDash > 0.5 && fract(vA.x * 26.0) > 0.42) discard;
  vec3 V = normalize(cameraPosition - vW);
  vec3 N = normalize(vN);
  vec3 T = normalize(vT);
  float dif = 0.28 + 0.72 * max(dot(N, uKey), 0.0);
  vec3 H = normalize(uKey + V); float th = dot(T, H);
  float kk = pow(sqrt(max(1.0 - th * th, 0.0)), 90.0);
  vec3 H2 = normalize(uRimDir + V); float th2 = dot(T, H2);
  float kk2 = pow(sqrt(max(1.0 - th2 * th2, 0.0)), 36.0);
  float rim = pow(1.0 - abs(dot(N, V)), 2.2);
  float ao = mix(0.5, 1.0, clamp(vA.y / max(uS - 1.0, 1.0), 0.0, 1.0));
  float br = vA.w * mix(0.62, 1.0, uW) * uBreath;
  vec3 c = uCol * (dif * ao * br * 0.8) + uCol * rim * 0.5 * br + vec3(1.0, 0.95, 0.93) * kk * 0.5 * br + uRimCol * kk2 * 0.32;
  c = mix(c, uTintCol * (0.55 + 0.75 * dif), uTint * 0.6);
  float d = vA.x - (uHead - vA.z * 0.07);
  float g = smoothstep(0.085, 0.0, abs(d)) + (d < 0.0 ? exp(d * 14.0) * 0.32 : 0.0);
  c += uSigCol * g * uSig * 2.6;
  gl_FragColor = vec4(c, uOp);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// The "before this step" sleeve: a dashed, edge-lit tube at the earlier strength, drawn over the
// bundle (depthTest off) so it shows whichever way the link changed: inside a bundle that grew,
// outside one that shrank.
const PLS_SLEEVE_FS = `
uniform vec3 uCol; uniform float uOp; uniform float uReveal;
varying vec3 vN; varying vec3 vT; varying vec3 vW; varying vec4 vA; varying float vVis;
void main() {
  if (vA.x > uReveal || vA.x < 0.06 || vA.x > 0.94) discard;
  if (fract(vA.x * 30.0) > 0.5) discard;
  vec3 V = normalize(cameraPosition - vW);
  float e = 1.0 - abs(dot(normalize(vN), V));
  float a = smoothstep(0.55, 0.92, e) * uOp * 1.4;
  gl_FragColor = vec4(uCol * a, a);
  #include <colorspace_fragment>
}`;

const PLS_BG_VS = `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const PLS_BG_FS = `
uniform vec3 uIn; uniform vec3 uOut; uniform vec3 uHaze; uniform vec2 uC; uniform vec2 uAsp; uniform float uA;
varying vec2 vUv;
float plsN(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 d = (vUv - uC) * uAsp;
  float r = length(d);
  vec3 c = mix(uIn, uOut, smoothstep(0.0, 0.95, r));
  c += uHaze * smoothstep(0.75, 0.0, length((vUv - vec2(uC.x, 1.05)) * uAsp)) * 0.45;
  c += (plsN(gl_FragCoord.xy) - 0.5) / 255.0;   // dither: no banding in the dark gradient
  gl_FragColor = vec4(c, uA);
  #include <colorspace_fragment>
}`;

// the faint silhouette of the whole brain, far behind: edges only, additive
const PLS_WHISPER_VS = `
varying vec3 vN; varying vec3 vV;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const PLS_WHISPER_FS = `
uniform vec3 uCol; uniform float uA;
varying vec3 vN; varying vec3 vV;
void main() {
  float e = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 5.0);
  gl_FragColor = vec4(uCol * e * uA, 1.0);
  #include <colorspace_fragment>
}`;

// a soft pool of light under each specimen, on an imagined floor
const PLS_POOL_FS = `
uniform vec3 uCol; uniform float uA;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float a = (smoothstep(1.0, 0.0, r) * 0.55 + smoothstep(0.55, 0.0, r) * 0.45) * uA;
  gl_FragColor = vec4(uCol * a, a);
  #include <colorspace_fragment>
}`;
const PLS_POOL_VS = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/* ---------- life cycle ---------- */

/** Build the stage (once per show). sc: the app's scene API. */
export function plsOpen(sc, opts = {}) {
  if (pls.on || !sc || !sc.renderer) return;
  pls.sc = sc;
  pls.on = true;
  pls.reduced = !!opts.reduced;
  pls.v = {
    a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(),
    e: new THREE.Vector3(), f: new THREE.Vector3(), p: new THREE.Vector3(), q: new THREE.Quaternion(),
    pos: new THREE.Vector3(), tgt: new THREE.Vector3(), sph: new THREE.Spherical(), sph2: new THREE.Spherical(),
    size: new THREE.Vector2(),
  };
  const scene = new THREE.Scene();
  pls.scene = scene;
  scene.environmentIntensity = 0.55;
  scene.fog = new THREE.Fog(PLS_C.bgOut, PLS_DIST - 1.0, PLS_DIST + 5.5);
  pls.cam = new THREE.PerspectiveCamera(PLS_FOV.wide, 1, 0.1, 80);
  pls.root = new THREE.Group();
  scene.add(pls.root);

  // the backdrop: one full-screen triangle with a deep radial gradient
  const bgGeo = plsOwn(new THREE.BufferGeometry());
  bgGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const bgMat = plsOwn(new THREE.ShaderMaterial({
    vertexShader: PLS_BG_VS, fragmentShader: PLS_BG_FS, depthTest: false, depthWrite: false, transparent: true,
    uniforms: {
      uIn: { value: new THREE.Color(PLS_C.bgIn) }, uOut: { value: new THREE.Color(PLS_C.bgOut) },
      uHaze: { value: new THREE.Color(PLS_C.bgHaze) }, uC: { value: new THREE.Vector2(0.5, 0.55) },
      uAsp: { value: new THREE.Vector2(1, 1) }, uA: { value: 1 },
    },
  }));
  pls.bg = new THREE.Mesh(bgGeo, bgMat);
  pls.bg.frustumCulled = false;
  pls.bg.renderOrder = -1000;
  scene.add(pls.bg);

  // light: the environment does the fill; a warm key from upper left in front; two rims from behind
  const key = new THREE.DirectionalLight(0xfff1e0, 1.7);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 3.2);
  const rim2 = new THREE.DirectionalLight(0xffa8dc, 2.2);
  for (const l of [key, rim, rim2]) { scene.add(l); scene.add(l.target); }
  pls.lights = { key, rim, rim2, keyDir: new THREE.Vector3(), rimDir: new THREE.Vector3() };

  pls.glowTex = plsOwn(plsMakeGlowTexture());
  plsMakeWhisper();

  // drag to turn: our own controls on the same canvas; the brain's are off while we are up
  const canvas = sc.renderer.domElement;
  if (sc.controls) sc.controls.enabled = false;
  const ctl = new OrbitControls(pls.cam, canvas);
  ctl.enableZoom = false; ctl.enablePan = false; ctl.enableDamping = true; ctl.dampingFactor = 0.06; ctl.rotateSpeed = 0.5;
  ctl.enabled = false;   // on once the lift has landed
  pls.controls = ctl;
  plsOn(ctl, 'start', () => { pls.drag.active = true; pls.drag.back = null; });
  plsOn(ctl, 'end', () => { pls.drag.active = false; pls.drag.idle = 0; });
  plsOn(canvas, 'dblclick', () => plsResetView());
  plsOn(canvas, 'webglcontextlost', () => { pls.lost = true; plsDropComposer(); });
  plsOn(canvas, 'webglcontextrestored', () => { pls.lost = false; });
  pls.drag = { active: false, idle: 99, back: null };
  pls.frame = null; pls.bandKey = ''; pls.tr = null; pls.time = 0; pls.bloomRamp = 0;
}

export function plsIsOpen() { return pls.on; }

/** Free everything the stage made, and give the brain its controls back. */
export function plsClose() {
  if (!pls.on) return;
  const sc = pls.sc;
  for (const l of pls.listeners) l.el.removeEventListener(l.type, l.fn, l.opt);
  pls.listeners.length = 0;
  if (pls.controls) { pls.controls.dispose(); pls.controls = null; }
  if (sc && sc.controls) sc.controls.enabled = true;
  plsDropComposer();
  for (const [, s] of pls.specs) plsDropSpec(s);
  pls.specs.clear();
  for (const [, L] of pls.links) plsDropLink(L);
  pls.links.clear();
  for (const [, sh] of pls.shapes) if (sh.owned && sh.geo) sh.geo.dispose();
  pls.shapes.clear();
  if (pls.tmpl) { pls.tmpl.strands.dispose(); pls.tmpl.sleeve.dispose(); pls.tmpl = null; pls.tmplKey = ''; }
  for (const x of pls.owned) { try { x.dispose(); } catch (err) { /* already gone */ } }
  pls.owned.length = 0;
  if (pls.scene) pls.scene.clear();
  pls.scene = pls.cam = pls.root = pls.bg = pls.whisper = pls.lights = pls.glowTex = pls.tmplPool = null;
  pls.frame = null; pls.tr = null; pls.start = null; pls.on = false; pls.sc = null;
}

function plsDropComposer() {
  const c = pls.composer;
  if (!c) return;
  for (const p of c.passes) if (p && p.dispose) { try { p.dispose(); } catch (err) { /* dead context */ } }
  for (const rt of [c.renderTarget1, c.renderTarget2]) if (rt) { try { rt.dispose(); } catch (err) { /* dead context */ } }
  c.renderTarget1 = c.renderTarget2 = null;
  pls.composer = null; pls.bloom = null;
}

function plsMakeGlowTexture() {
  const n = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.12)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The brain's own hemispheres, shared geometry (never disposed here), drawn as a faint edge-lit ghost. */
function plsMakeWhisper() {
  const b = pls.sc.brain;
  if (!b || !b.hemispheres) return;
  const mat = plsOwn(new THREE.ShaderMaterial({
    vertexShader: PLS_WHISPER_VS, fragmentShader: PLS_WHISPER_FS,
    uniforms: { uCol: { value: new THREE.Color(PLS_C.whisper) }, uA: { value: 0 } },
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  }));
  const g = new THREE.Group();
  for (const h of b.hemispheres) {
    if (!h.mesh || !h.mesh.geometry) continue;
    h.mesh.updateWorldMatrix(true, false);
    const m = new THREE.Mesh(h.mesh.geometry, mat);
    m.matrixAutoUpdate = false;
    m.matrix.copy(h.mesh.matrixWorld);
    m.renderOrder = -900;
    m.frustumCulled = false;
    g.add(m);
  }
  pls.whisper = g;
  pls.scene.add(g);
}

/* ---------- the composition frame ---------- */

/**
 * Fit the stage to the free band above the card (CSS px). The composition is laid out in the plane
 * that faces the home camera; px map to world units at that plane.
 */
export function plsFrameBand(band, W, H) {
  if (!pls.on) return;
  const key = [band.left, band.right, band.top, band.bottom, W, H].map((v) => Math.round(v)).join(',');
  if (key === pls.bandKey && pls.frame) return;
  pls.bandKey = key;
  const sc = pls.sc;
  const narrow = W < 760;
  const fov = narrow ? PLS_FOV.narrow : PLS_FOV.wide;
  const box = sc.brainBox ? sc.brainBox() : new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  const bc = box.getCenter(new THREE.Vector3());
  const bsz = box.getSize(new THREE.Vector3());
  // the home direction of the brain view, flattened, then raised to the stage's elevation
  const Y = new THREE.Vector3(0, 1, 0);
  const Fh = new THREE.Vector3(4.03, 0, 1.63).normalize();
  const F = Fh.clone().multiplyScalar(Math.cos(PLS_ELEV)).addScaledVector(Y, Math.sin(PLS_ELEV)).normalize();
  const R = new THREE.Vector3().crossVectors(Y, F).normalize();
  const U = new THREE.Vector3().crossVectors(F, R).normalize();
  const C = bc.clone().addScaledVector(Fh, Math.max(bsz.x, bsz.z) * 1.7).addScaledVector(Y, bsz.y * 0.12);
  const D = PLS_DIST;
  const s = 2 * D * Math.tan(fov * Math.PI / 360) / H;   // world units per CSS px at the composition
  const bx = (band.left + band.right) / 2, by = (band.top + band.bottom) / 2;
  pls.frame = { C, R, U, F, Y, D, fov, s, bx, by, ox: W / 2 - bx, oy: H / 2 - by, W, H, narrow, bc };
  const home = C.clone().addScaledVector(F, D);
  pls.frame.home = home;
  // drag limits around the home pose
  const off = home.clone().sub(C);
  const sph = new THREE.Spherical().setFromVector3(off);
  pls.frame.az = sph.theta; pls.frame.pol = sph.phi;
  const ctl = pls.controls;
  if (ctl) {
    ctl.target.copy(C);
    ctl.minAzimuthAngle = sph.theta - 0.5; ctl.maxAzimuthAngle = sph.theta + 0.5;
    ctl.minPolarAngle = Math.max(0.2, sph.phi - 0.26); ctl.maxPolarAngle = Math.min(Math.PI - 0.2, sph.phi + 0.14);
  }
  if (!pls.tr && !pls.drag.active) { pls.cam.position.copy(home); pls.cam.up.set(0, 1, 0); pls.cam.lookAt(C); }
  // lights sit in the stage frame (fixed in the world), so turning the stage moves the highlights
  const L = pls.lights;
  L.key.position.copy(C).addScaledVector(R, -4).addScaledVector(Y, 5).addScaledVector(F, 4); L.key.target.position.copy(C);
  L.rim.position.copy(C).addScaledVector(R, 3.5).addScaledVector(Y, 2.5).addScaledVector(F, -5); L.rim.target.position.copy(C);
  L.rim2.position.copy(C).addScaledVector(R, -4).addScaledVector(Y, -1.5).addScaledVector(F, -3.5); L.rim2.target.position.copy(C);
  L.keyDir.copy(L.key.position).sub(C).normalize();
  L.rimDir.copy(L.rim.position).sub(C).normalize();
  pls.bg.material.uniforms.uC.value.set(bx / W, 1 - by / H);
  pls.bg.material.uniforms.uAsp.value.set(W / Math.max(W, H) * 1.25, H / Math.max(W, H) * 1.25);
}

/** CSS px (x, y) in the band plus a depth (world units toward the camera) → world point. */
function plsPxToWorld(x, y, z, out) {
  const f = pls.frame;
  return out.copy(f.C).addScaledVector(f.R, (x - f.bx) * f.s).addScaledVector(f.U, (f.by - y) * f.s).addScaledVector(f.F, z);
}

/** World units per CSS px at the composition. */
export function plsPxScale() { return pls.frame ? pls.frame.s : 0.01; }

/** Project a world point to CSS px (whole pixels). out: {x, y, z}. */
export function plsProject(v, out) {
  const p = pls.v.p.copy(v).project(pls.cam);
  out.x = Math.round((p.x + 1) / 2 * pls.frame.W);
  out.y = Math.round((1 - p.y) / 2 * pls.frame.H);
  out.z = p.z;
  return out;
}

/* ---------- area shapes ---------- */

/**
 * The real shape of one area, once per open:
 * - a cortical patch: the left hemisphere's triangles of that region (largest connected piece),
 *   copied into a compact buffer, its jagged border smoothed, and given a little thickness, so it
 *   reads as a slab of cortex rather than a torn sheet;
 * - a deep structure: its own mesh (shared geometry, drawn with our material, never disposed here);
 * - otherwise (too small or missing): an abstract pebble, so nothing ragged ever shows.
 */
function plsShape(id) {
  if (pls.shapes.has(id)) return pls.shapes.get(id);
  let sh = null;
  try {
    if (CORTICAL_IDS.indexOf(id) >= 0) sh = plsPatchShape(id);
    else sh = plsStructShape(id);
  } catch (err) { sh = null; }
  if (!sh) sh = plsPebble(id);
  pls.shapes.set(id, sh);
  return sh;
}

function plsPatchShape(id) {
  const b = pls.sc.brain;
  const h = b && b.hemispheres && (b.hemispheres.find((x) => x.side === 'left') || b.hemispheres[0]);
  if (!h || !h.geometry || !h.geometry.index) return null;
  const g = h.geometry;
  const pos = g.getAttribute('position'), rid = g.getAttribute('regionId');
  if (!pos || !rid) return null;
  const ci = CORTICAL_IDS.indexOf(id);
  const idx = g.index.array;
  const sel = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], bb = idx[t + 1], c = idx[t + 2];
    if (Math.abs(rid.getX(a) - ci) < 0.5 && Math.abs(rid.getX(bb) - ci) < 0.5 && Math.abs(rid.getX(c) - ci) < 0.5) sel.push(a, bb, c);
  }
  if (sel.length < 3 * 80) return null;
  // erode the border once or twice: thin slivers along a region's edge would read as torn flaps
  for (let pass = 0; pass < 2; pass++) {
    const ec = new Map();
    const ek = (a, c) => (a < c ? a + ':' + c : c + ':' + a);
    for (let t = 0; t < sel.length; t += 3) for (let k = 0; k < 3; k++) { const key = ek(sel[t + k], sel[t + (k + 1) % 3]); ec.set(key, (ec.get(key) || 0) + 1); }
    const rim = new Set();
    for (const [key, c] of ec) if (c === 1) { const [a, c2] = key.split(':'); rim.add(+a); rim.add(+c2); }
    const kept = [];
    for (let t = 0; t < sel.length; t += 3) {
      const nOn = (rim.has(sel[t]) ? 1 : 0) + (rim.has(sel[t + 1]) ? 1 : 0) + (rim.has(sel[t + 2]) ? 1 : 0);
      if (nOn < 2) kept.push(sel[t], sel[t + 1], sel[t + 2]);
    }
    if (kept.length < 3 * 60) break;
    sel.length = 0; for (const x of kept) sel.push(x);
  }
  // the largest connected piece (drop islands)
  const parent = new Map();
  const find = (x) => { let r = x; while (parent.get(r) !== r) r = parent.get(r); let y = x; while (parent.get(y) !== r) { const n = parent.get(y); parent.set(y, r); y = n; } return r; };
  for (const v of sel) if (!parent.has(v)) parent.set(v, v);
  for (let t = 0; t < sel.length; t += 3) { const r0 = find(sel[t]); parent.set(find(sel[t + 1]), r0); parent.set(find(sel[t + 2]), find(sel[t])); }
  const count = new Map();
  for (let t = 0; t < sel.length; t += 3) { const r = find(sel[t]); count.set(r, (count.get(r) || 0) + 1); }
  let best = -1, bestN = 0;
  for (const [r, n] of count) if (n > bestN) { best = r; bestN = n; }
  if (bestN < 60) return null;
  const remap = new Map();
  const P = [];
  const tris = [];
  h.mesh.updateWorldMatrix(true, false);
  const mw = h.mesh.matrixWorld;
  const flip = mw.determinant() < 0;
  const v = new THREE.Vector3();
  for (let t = 0; t < sel.length; t += 3) {
    if (find(sel[t]) !== best) continue;
    const tri = [sel[t], sel[t + 1], sel[t + 2]].map((o) => {
      if (!remap.has(o)) { remap.set(o, P.length / 3); v.fromBufferAttribute(pos, o).applyMatrix4(mw); P.push(v.x, v.y, v.z); }
      return remap.get(o);
    });
    if (flip) tris.push(tri[0], tri[2], tri[1]); else tris.push(tri[0], tri[1], tri[2]);
  }
  const n = P.length / 3;
  // neighbours and the border
  const nb = Array.from({ length: n }, () => new Set());
  const edge = new Map();
  for (let t = 0; t < tris.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = tris[t + k], c = tris[t + (k + 1) % 3];
      nb[a].add(c); nb[c].add(a);
      const key = a < c ? a * n + c : c * n + a;
      const e = edge.get(key);
      if (e) e.n++; else edge.set(key, { n: 1, a, b: c });
    }
  }
  const bnb = Array.from({ length: n }, () => []);
  const onB = new Uint8Array(n);
  const bEdges = [];
  for (const e of edge.values()) if (e.n === 1) { bEdges.push(e); onB[e.a] = 1; onB[e.b] = 1; bnb[e.a].push(e.b); bnb[e.b].push(e.a); }
  // Taubin smoothing: the inside gently, the border along itself (no shrinking blob)
  const Q = new Float32Array(P);
  const tmp = new Float32Array(Q.length);
  for (let it = 0; it < 28; it++) {
    const lam = it % 2 ? -0.53 : 0.5;
    for (let i = 0; i < n; i++) {
      const list = onB[i] ? bnb[i] : nb[i];
      let sx = 0, sy = 0, sz = 0, c = 0;
      for (const j of list) { sx += Q[3 * j]; sy += Q[3 * j + 1]; sz += Q[3 * j + 2]; c++; }
      if (!c) { tmp[3 * i] = Q[3 * i]; tmp[3 * i + 1] = Q[3 * i + 1]; tmp[3 * i + 2] = Q[3 * i + 2]; continue; }
      const w = onB[i] ? lam * 1.25 : lam;
      tmp[3 * i] = Q[3 * i] + w * (sx / c - Q[3 * i]);
      tmp[3 * i + 1] = Q[3 * i + 1] + w * (sy / c - Q[3 * i + 1]);
      tmp[3 * i + 2] = Q[3 * i + 2] + w * (sz / c - Q[3 * i + 2]);
    }
    Q.set(tmp);
  }
  // per-vertex normals of the smoothed sheet, and the area-weighted mean (the patch's outward face)
  const Nn = new Float32Array(Q.length);
  const mean = new THREE.Vector3();
  const pa = new THREE.Vector3(), pb = new THREE.Vector3(), pc = new THREE.Vector3(), cr = new THREE.Vector3(), ab = new THREE.Vector3();
  for (let t = 0; t < tris.length; t += 3) {
    pa.fromArray(Q, 3 * tris[t]); pb.fromArray(Q, 3 * tris[t + 1]); pc.fromArray(Q, 3 * tris[t + 2]);
    cr.subVectors(pc, pb); ab.subVectors(pa, pb); cr.cross(ab);
    mean.add(cr);
    for (let k = 0; k < 3; k++) { const o = 3 * tris[t + k]; Nn[o] += cr.x; Nn[o + 1] += cr.y; Nn[o + 2] += cr.z; }
  }
  for (let i = 0; i < n; i++) { v.fromArray(Nn, 3 * i).normalize(); v.toArray(Nn, 3 * i); }
  mean.normalize();
  // a slab: the sheet, a back copy pushed inward, and side walls along the border
  const geo0 = new THREE.BufferGeometry();
  geo0.setAttribute('position', new THREE.BufferAttribute(Q, 3));
  geo0.computeBoundingSphere();
  const rad = geo0.boundingSphere.radius;
  geo0.dispose();
  const th = rad * 0.2;
  const all = new Float32Array(Q.length * 2);
  all.set(Q);
  for (let i = 0; i < n; i++) {
    all[3 * (n + i)] = Q[3 * i] - mean.x * th;
    all[3 * (n + i) + 1] = Q[3 * i + 1] - mean.y * th;
    all[3 * (n + i) + 2] = Q[3 * i + 2] - mean.z * th;
  }
  const index = [];
  for (let t = 0; t < tris.length; t += 3) {
    index.push(tris[t], tris[t + 1], tris[t + 2]);
    index.push(n + tris[t], n + tris[t + 2], n + tris[t + 1]);
  }
  // border edges, in the winding of their own triangle
  const dirOf = new Map();
  for (let t = 0; t < tris.length; t += 3) for (let k = 0; k < 3; k++) { const a = tris[t + k], c = tris[t + (k + 1) % 3]; dirOf.set(a * n + c, 1); }
  for (const e of bEdges) {
    let a = e.a, c = e.b;
    if (!dirOf.has(a * n + c)) { a = e.b; c = e.a; }
    index.push(a, n + a, n + c, a, n + c, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(all, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return { geo, owned: true, matrix: null, centre: geo.boundingSphere.center.clone(), radius: geo.boundingSphere.radius, face: mean, kind: 'patch' };
}

function plsStructShape(id) {
  const b = pls.sc.brain;
  const s = b && b.structures && b.structures.get(id);
  if (!s || !s.meshes || !s.meshes.length) return null;
  const want = pls.sc.centroid ? pls.sc.centroid(id) : null;
  let best = null, bestD = Infinity;
  const v = new THREE.Vector3();
  for (const m of s.meshes) {
    if (!m.geometry || !m.geometry.getAttribute('position')) continue;
    m.updateWorldMatrix(true, false);
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    v.copy(m.geometry.boundingSphere.center).applyMatrix4(m.matrixWorld);
    const d = want ? v.distanceToSquared(want) : 0;
    if (d < bestD) { bestD = d; best = m; }
  }
  if (!best) return null;
  const mw = best.matrixWorld.clone();
  const c = best.geometry.boundingSphere.center.clone().applyMatrix4(mw);
  const r = best.geometry.boundingSphere.radius * mw.getMaxScaleOnAxis();
  return { geo: best.geometry, owned: false, matrix: mw, centre: c, radius: r, face: null, kind: 'struct' };
}

/** An abstract, smooth pebble (deterministic per id) for an area with no clean shape of its own. */
function plsPebble(id) {
  const geo = new THREE.IcosahedronGeometry(1, 5);
  const p = geo.getAttribute('position');
  const h1 = plsHash(id) * 6.28, h2 = plsHash(id + 'b') * 6.28;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.08 * Math.sin(2.2 * v.x + h1) * Math.sin(1.7 * v.y + h2) + 0.05 * Math.sin(3.1 * v.z + h2);
    v.multiplyScalar(k); v.y *= 0.82;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const want = pls.sc.centroid ? pls.sc.centroid(id) : new THREE.Vector3();
  geo.scale(0.12, 0.12, 0.12);
  geo.translate(want.x, want.y, want.z);
  geo.computeBoundingSphere();
  return { geo, owned: true, matrix: null, centre: geo.boundingSphere.center.clone(), radius: geo.boundingSphere.radius, face: null, kind: 'pebble' };
}

/* ---------- specimens ---------- */

function plsSpecMaterial() {
  const tier = plsTier();
  const opts = {
    color: PLS_C.body, roughness: 0.34, metalness: 0, transparent: true, depthWrite: true,
    clearcoat: 1, clearcoatRoughness: 0.12, sheen: 0.55, sheenColor: new THREE.Color(0xffcdea), sheenRoughness: 0.45,
    envMapIntensity: 0.9, side: THREE.FrontSide,
  };
  if (tier === 'high') { opts.iridescence = 0.28; opts.iridescenceIOR = 1.3; opts.iridescenceThicknessRange = [220, 480]; }
  const m = tier === 'low' ? new THREE.MeshStandardMaterial({ color: PLS_C.body, roughness: 0.4, transparent: true, envMapIntensity: 0.9 }) : new THREE.MeshPhysicalMaterial(opts);
  const u = {
    uRimCol: { value: new THREE.Color(PLS_C.rim) }, uRim: { value: 0.9 },
    uGlowCol: { value: new THREE.Color(PLS_C.glow) }, uGlow: { value: 0.08 },
    uHatch: { value: 0 }, uHatchPx: { value: 9 },
  };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = 'uniform vec3 uRimCol; uniform float uRim; uniform vec3 uGlowCol; uniform float uGlow; uniform float uHatch; uniform float uHatchPx;\n'
      + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float plsNdv = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
        totalEmissiveRadiance += uRimCol * pow(1.0 - plsNdv, 3.0) * uRim + uGlowCol * uGlow * (0.25 + 0.75 * pow(plsNdv, 1.5));`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        if (uHatch > 0.5) { float plsH = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / uHatchPx)); gl_FragColor.rgb *= mix(1.0, 0.62, plsH); }`);
  };
  m.customProgramCacheKey = () => 'pls-spec-' + tier;
  return m;
}

function plsNewSpec(id) {
  const sh = plsShape(id);
  const outer = new THREE.Group();
  const inner = new THREE.Group();
  inner.position.copy(sh.centre).negate();
  outer.add(inner);
  const mat = plsSpecMaterial();
  const mesh = new THREE.Mesh(sh.geo, mat);
  if (sh.matrix) { mesh.matrixAutoUpdate = false; mesh.matrix.copy(sh.matrix); }
  inner.add(mesh);
  pls.root.add(outer);
  // the pool of light below it
  const poolMat = new THREE.ShaderMaterial({
    vertexShader: PLS_POOL_VS, fragmentShader: PLS_POOL_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uCol: { value: new THREE.Color(0x6d5a8c) }, uA: { value: 0 } },
  });
  const pool = new THREE.Mesh(pls.tmplPool || (pls.tmplPool = plsOwn(new THREE.PlaneGeometry(1, 1))), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.renderOrder = -10;
  pls.root.add(pool);
  // presentation turn: a cortical slab shows its outer face to the viewer, lit from the key side
  const q = new THREE.Quaternion();
  if (sh.face && pls.frame) {
    const to = pls.frame.F.clone().addScaledVector(pls.frame.Y, 0.3).addScaledVector(pls.frame.R, -0.22).normalize();
    q.setFromUnitVectors(sh.face, to);
  }
  const s = {
    id, sh, outer, inner, mesh, mat, pool, poolMat, q,
    pos: new THREE.Vector3(), rw: 0.3, op: 0, off: false, top: 1, stamp: 0, tier: plsTier(),
  };
  pls.specs.set(id, s);
  return s;
}

function plsDropSpec(s) {
  pls.root.remove(s.outer); pls.root.remove(s.pool);
  s.mat.dispose(); s.poolMat.dispose();
}

/**
 * One area, every frame. x, y: its centre in CSS px (from the layout), r: its radius in px,
 * op: opacity 0..1, top: 1 in the step's piece (dimmer in the whole story), off: switched off.
 */
export function plsNode(id, x, y, r, op, top, off, depth) {
  if (!pls.on || !pls.frame) return;
  let s = pls.specs.get(id);
  if (!s) s = plsNewSpec(id);
  if (s.tier !== plsTier()) {   // the quality tier changed under us: new material, same shape
    s.mat.dispose(); s.mat = plsSpecMaterial(); s.mesh.material = s.mat; s.tier = plsTier();
  }
  s.stamp = pls.stamp;
  plsPxToWorld(x, y, depth || 0, s.pos);
  s.rw = r * pls.frame.s;
  s.op = op; s.top = top; s.off = !!off;
}

/** Where an area's name goes: just under the specimen, projected (whole px). */
export function plsAnchor(id, out) {
  const s = pls.specs.get(id);
  if (!s || !pls.frame) return null;
  const v = pls.v.a.copy(s.outer.position).addScaledVector(pls.frame.U, -s.rw * 1.02);
  return plsProject(v, out);
}

/* ---------- fibre bundles ---------- */

function plsTemplates() {
  const tier = plsTier();
  if (pls.tmpl && pls.tmplKey === tier) return pls.tmpl;
  if (pls.tmpl) { pls.tmpl.strands.dispose(); pls.tmpl.sleeve.dispose(); }
  const S = PLS_STRANDS[tier], M = PLS_SEGS[tier], K = PLS_RING[tier];
  pls.tmpl = { strands: plsTube(S, M, K, false), sleeve: plsTube(1, M, 28, true), S };
  pls.tmplKey = tier;
  return pls.tmpl;
}

function plsTube(S, M, K, sleeve) {
  const nv = S * (M + 1) * (K + 1);
  const pos = new Float32Array(nv * 3);
  const A = new Float32Array(nv * 4), ring = new Float32Array(nv * 2), off = new Float32Array(nv * 2);
  const index = [];
  let o = 0;
  for (let i = 0; i < S; i++) {
    const rr = sleeve ? 0 : Math.sqrt((i + 0.5) / S), th = i * 2.399963;
    const ox = rr * Math.cos(th), oy = rr * Math.sin(th);
    const ph = sleeve ? 0 : plsHash('s' + i), br = sleeve ? 1 : 0.72 + 0.28 * plsHash('b' + i);
    const base = o;
    for (let m = 0; m <= M; m++) {
      const t = m / M;
      for (let k = 0; k <= K; k++) {
        const a = k / K * Math.PI * 2;
        A[o * 4] = t; A[o * 4 + 1] = i; A[o * 4 + 2] = ph; A[o * 4 + 3] = br;
        ring[o * 2] = Math.cos(a); ring[o * 2 + 1] = Math.sin(a);
        off[o * 2] = ox; off[o * 2 + 1] = oy;
        o++;
      }
    }
    for (let m = 0; m < M; m++) {
      for (let k = 0; k < K; k++) {
        const a = base + m * (K + 1) + k, b = a + K + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aA', new THREE.BufferAttribute(A, 4));
  g.setAttribute('aRing', new THREE.BufferAttribute(ring, 2));
  g.setAttribute('aOff', new THREE.BufferAttribute(off, 2));
  g.setIndex(index);
  return g;
}

function plsNewLink(k) {
  const T = plsTemplates();
  const curve = { uP0: { value: new THREE.Vector3() }, uP1: { value: new THREE.Vector3() }, uP2: { value: new THREE.Vector3() }, uP3: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3(0, 0, 1) } };
  const shape = { uR: { value: 0.1 }, uSr: { value: 0.01 }, uN: { value: 3 }, uSleeve: { value: 0 }, uGR: { value: 0 } };
  const fu = Object.assign({}, curve, shape, THREE.UniformsUtils.clone(THREE.UniformsLib.fog), {
    uCol: { value: new THREE.Color(PLS_C.accent) }, uTintCol: { value: new THREE.Color(PLS_C.warm) }, uSigCol: { value: new THREE.Color(PLS_C.signal) },
    uKey: { value: new THREE.Vector3(0, 1, 0) }, uRimDir: { value: new THREE.Vector3(0, 0, -1) }, uRimCol: { value: new THREE.Color(0x9fc4ff) },
    uOp: { value: 0 }, uTint: { value: 0 }, uHead: { value: -1 }, uSig: { value: 0 }, uW: { value: 0 }, uDash: { value: 0 },
    uReveal: { value: 1 }, uS: { value: T.S }, uBreath: { value: 1 },
  });
  const mat = new THREE.ShaderMaterial({ vertexShader: PLS_FIBRE_VS, fragmentShader: PLS_FIBRE_FS, uniforms: fu, transparent: true, fog: true });
  const mesh = new THREE.Mesh(T.strands, mat);
  mesh.frustumCulled = false;
  const su = Object.assign({}, curve, {
    uR: { value: 0 }, uSr: { value: 0 }, uN: { value: 0 }, uSleeve: { value: 1 }, uGR: { value: 0 },
    uCol: { value: new THREE.Color(PLS_C.sleeve) }, uOp: { value: 0 }, uReveal: { value: 1 },
  });
  const smat = new THREE.ShaderMaterial({ vertexShader: PLS_FIBRE_VS, fragmentShader: PLS_SLEEVE_FS, uniforms: su, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
  const sleeve = new THREE.Mesh(T.sleeve, smat);
  sleeve.frustumCulled = false;
  sleeve.renderOrder = 20;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: pls.glowTex, color: PLS_C.signal, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  sprite.renderOrder = 30;
  pls.root.add(mesh); pls.root.add(sleeve); pls.root.add(sprite);
  const L = { k, mesh, mat, sleeve, smat, sprite, stamp: 0, tier: plsTier(), from: '', to: '', bend: 0 };
  pls.links.set(k, L);
  return L;
}

function plsDropLink(L) {
  pls.root.remove(L.mesh); pls.root.remove(L.sleeve); pls.root.remove(L.sprite);
  L.mat.dispose(); L.smat.dispose(); L.sprite.material.dispose();
}

/**
 * One link, every frame.
 * o: {from, to, bend, w (current weight 0..1), wb (earlier weight for the sleeve), sleeve (0..1),
 *     col (hex), tint (0..1), tintCol (hex), off, op, head (0..1 signal position or -1), reveal (0..1)}
 */
export function plsLink(k, o) {
  if (!pls.on || !pls.frame) return;
  let L = pls.links.get(k);
  if (L && L.tier !== plsTier()) { plsDropLink(L); pls.links.delete(k); L = null; }
  if (!L) L = plsNewLink(k);
  L.stamp = pls.stamp;
  L.from = o.from; L.to = o.to; L.bend = o.bend || 0;
  const u = L.mat.uniforms, su = L.smat.uniforms;
  const S = u.uS.value;
  const w = plsClamp(o.w, 0, 1);
  u.uW.value = w;
  u.uN.value = 3 + (S - 3) * w;
  u.uCol.value.setHex(o.col);
  u.uTint.value = o.tint || 0;
  if (o.tintCol != null) u.uTintCol.value.setHex(o.tintCol);
  u.uDash.value = o.off ? 1 : 0;
  u.uOp.value = o.op;
  u.uReveal.value = o.reveal == null ? 1 : o.reveal;
  su.uReveal.value = u.uReveal.value;
  u.uHead.value = o.head;
  u.uSig.value = o.head >= 0 && o.head <= 1.15 ? 1 : 0;
  // the sleeve sits at the earlier weight's radius
  L.wb = plsClamp(o.wb == null ? w : o.wb, 0, 1);
  L.sleeveA = o.sleeve || 0;
  L.head = o.head;
}

/** After a frame's plsNode/plsLink calls: anything not mentioned this frame goes. */
export function plsSweep() {
  if (!pls.on) return;
  for (const [id, s] of pls.specs) if (s.stamp !== pls.stamp) { plsDropSpec(s); pls.specs.delete(id); }
  for (const [k, L] of pls.links) if (L.stamp !== pls.stamp) { plsDropLink(L); pls.links.delete(k); }
  pls.stamp++;
}

/** The link's top, projected: where its words go. Returns null when unknown. */
export function plsLinkLabel(k, out) {
  const L = pls.links.get(k);
  if (!L || !pls.frame) return null;
  const u = L.mat.uniforms;
  // above the crest, unless the link runs below the middle of the picture (then under its belly),
  // so two stacked links never put their words on top of each other
  let my = 0, n = 0;
  for (const [, s] of pls.specs) { plsProject(s.outer.position, out); my += out.y; n++; }
  my = n ? my / n : 0;
  const mid = plsBez(u, 0.5, pls.v.e);
  plsProject(mid, out);
  const below = out.y > my + 4;
  const rad = u.uR.value * Math.sqrt(Math.max(u.uN.value, 3 + (u.uS.value - 3) * L.wb) / u.uS.value) + pls.frame.s * 6;
  const v = mid.addScaledVector(pls.frame.U, below ? -rad : rad);
  plsProject(v, out);
  out.below = below;
  return out;
}

function plsBez(u, t, out) {
  const a = u.uP0.value, b = u.uP1.value, c = u.uP2.value, d = u.uP3.value, m = 1 - t;
  return out.set(
    m * m * m * a.x + 3 * m * m * t * b.x + 3 * m * t * t * c.x + t * t * t * d.x,
    m * m * m * a.y + 3 * m * m * t * b.y + 3 * m * t * t * c.y + t * t * t * d.y,
    m * m * m * a.z + 3 * m * m * t * b.z + 3 * m * t * t * c.z + t * t * t * d.z);
}

/* ---------- transitions ---------- */

/** The lift out of the brain ('lift'), the drop back ('drop'), the reduced-motion fades ('in'/'out'), or null. */
export function plsTransition(kind, u) {
  if (!pls.on) return;
  if (!kind) { pls.tr = null; return; }
  if (!pls.tr || pls.tr.kind !== kind) {
    // remember where the brain's camera was: the lift starts from exactly that picture
    const sc = pls.sc;
    pls.start = { pos: sc.camera.position.clone(), target: sc.controls ? sc.controls.target.clone() : new THREE.Vector3(), fov: sc.camera.fov };
    if (kind === 'drop' || kind === 'out') pls.start.from = { pos: pls.cam.position.clone() };
  }
  pls.tr = { kind, u };
}

export function plsResetView() {
  if (!pls.on || !pls.frame) return;
  pls.drag.back = { t: 0, from: pls.cam.position.clone() };
}

/* ---------- per frame ---------- */

/** Pose everything for this frame (after plsNode/plsLink), then render. Call after the brain's camera moved. */
export function plsRender(dt) {
  if (!pls.on || !pls.frame || !pls.sc) return;
  const sc = pls.sc, renderer = sc.renderer, f = pls.frame, V = pls.v;
  pls.time += dt;
  const tr = pls.tr;
  const u = tr ? tr.u : 1;
  const lift = tr && (tr.kind === 'lift' || tr.kind === 'drop');
  const fade = tr && (tr.kind === 'in' || tr.kind === 'out');
  // e: 0 = in the brain, 1 = on the stage
  let eCam = 1, eBg = 1, eWhisper = 1;
  if (tr && tr.kind === 'lift') { eCam = plsWin(u, 0, 0.9); eBg = plsWin(u, 0.02, 0.55); eWhisper = plsLin(u, 0.35, 1); }
  else if (tr && tr.kind === 'drop') { eCam = 1 - plsWin(u, 0.1, 1); eBg = 1 - plsWin(u, 0.45, 0.98); eWhisper = 1 - plsLin(u, 0, 0.5); }
  else if (tr && tr.kind === 'in') { eBg = plsLin(u, 0, 1); eWhisper = eBg; }
  else if (tr && tr.kind === 'out') { eBg = 1 - plsLin(u, 0, 1); eWhisper = eBg; }
  const W = f.W, H = f.H;
  const cam = pls.cam;
  cam.aspect = W / H;
  // ---- camera
  const ctl = pls.controls;
  if (lift) {
    ctl.enabled = false;
    const st = pls.start;
    const fromPos = tr.kind === 'drop' && st.from ? st.from.pos : f.home;
    V.pos.copy(st.pos).lerp(tr.kind === 'drop' ? fromPos : f.home, eCam);
    if (tr.kind === 'drop') V.pos.copy(st.pos).lerp(fromPos, eCam);
    V.tgt.copy(st.target).lerp(f.C, eCam);
    cam.position.copy(V.pos); cam.up.set(0, 1, 0); cam.lookAt(V.tgt);
    cam.fov = st.fov + (f.fov - st.fov) * eCam;
    cam.setViewOffset(W, H, f.ox * eCam, f.oy * eCam, W, H);
    ctl.target.copy(V.tgt);
  } else {
    cam.fov = f.fov;
    cam.setViewOffset(W, H, f.ox, f.oy, W, H);
    ctl.enabled = !fade;
    ctl.target.copy(f.C);
    // ease back home a little after the reader lets go (only if they do not drag again)
    const dg = pls.drag;
    if (!dg.active) {
      dg.idle += dt;
      if (!dg.back && dg.idle > PLS_HOME_BACK.wait && cam.position.distanceToSquared(f.home) > 1e-5) dg.back = { t: 0, from: cam.position.clone() };
      if (dg.back) {
        dg.back.t += dt;
        const p = pls.reduced ? 1 : plsOutCubic(dg.back.t / PLS_HOME_BACK.dur);
        V.sph.setFromVector3(V.a.copy(dg.back.from).sub(f.C));
        V.sph2.setFromVector3(V.b.copy(f.home).sub(f.C));
        V.sph.theta += (V.sph2.theta - V.sph.theta) * p; V.sph.phi += (V.sph2.phi - V.sph.phi) * p; V.sph.radius = f.D;
        cam.position.setFromSpherical(V.sph).add(f.C);
        cam.lookAt(f.C);
        if (p >= 1) { dg.back = null; dg.idle = -1e9; }
      }
    }
    ctl.update();
  }
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();

  // ---- specimens
  let i = 0;
  const breath = pls.reduced ? 1 : 1 + 0.04 * Math.sin(pls.time * 2 * Math.PI * 0.12);
  for (const [, s] of pls.specs) {
    const sh = s.sh;
    let e = 1;
    if (lift) e = tr.kind === 'lift' ? plsWin(u, 0.06 + 0.05 * i, 0.82 + 0.04 * i) : 1 - plsWin(u, 0.02 * i, 0.85 + 0.02 * i);
    const k = s.rw / Math.max(sh.radius, 1e-4);
    // position along a gentle arc toward the viewer
    s.outer.position.copy(sh.centre).lerp(s.pos, e);
    if (lift) s.outer.position.addScaledVector(f.F, Math.sin(Math.PI * e) * 0.6);
    s.outer.quaternion.identity().slerp(s.q, e);
    const sc0 = 1 + (k - 1) * e;
    s.outer.scale.setScalar(sc0 * (0.92 + 0.08 * Math.min(1, s.op * 1.5)));
    const op = s.op * (fade ? eBg : 1);
    s.outer.visible = op > 0.004;
    const m = s.mat;
    m.opacity = op;
    const uu = m.userData.u;
    if (s.off) { m.color.setHex(PLS_C.bodyOff); m.roughness = 0.9; uu.uRim.value = 0; uu.uGlow.value = 0; uu.uHatch.value = 1; if ('clearcoat' in m) m.clearcoat = 0.2; if ('sheen' in m) m.sheen = 0; }
    else {
      m.color.setHex(PLS_C.body); m.roughness = 0.34;
      if ('clearcoat' in m) m.clearcoat = 1;
      if ('sheen' in m) m.sheen = 0.55;
      uu.uRim.value = 0.75 * s.top; uu.uGlow.value = (0.03 + 0.05 * s.top) * breath; uu.uHatch.value = 0;
      if (s.top < 1) m.color.setHex(0x9a96a8);
    }
    uu.uHatchPx.value = 9 * renderer.getPixelRatio();
    // light pool below
    s.pool.position.copy(s.outer.position).addScaledVector(f.Y, -s.rw * 1.25);
    s.pool.scale.setScalar(s.rw * 3.4);
    s.poolMat.uniforms.uA.value = (s.off ? 0.25 : 0.55) * op * (lift ? e : 1) * s.top;
    i++;
  }

  // ---- links: the curve between the two specimens' faces, lifted toward the viewer
  const kd = pls.lights.keyDir, rd = pls.lights.rimDir;
  for (const [, L] of pls.links) {
    const a = pls.specs.get(L.from), b = pls.specs.get(L.to);
    const u0 = L.mat.uniforms, su = L.smat.uniforms;
    if (!a || !b) { L.mesh.visible = L.sleeve.visible = L.sprite.visible = false; continue; }
    const pa = a.outer.position, pb = b.outer.position;
    const dir = V.a.subVectors(pb, pa);
    const dist = Math.max(dir.length(), 1e-4);
    dir.multiplyScalar(1 / dist);
    const P0 = u0.uP0.value.copy(pa).addScaledVector(dir, a.rw * 0.78);
    const P3 = u0.uP3.value.copy(pb).addScaledVector(dir, -b.rw * 0.78);
    const span = P0.distanceTo(P3);
    const side = V.b.crossVectors(f.F, dir).normalize();   // in the picture plane, across the link
    const bow = V.c.copy(f.F).multiplyScalar(span * 0.22).addScaledVector(side, span * 0.16 * (L.bend > 0 ? 1 : (L.bend < 0 ? -1 : 0)));
    u0.uP1.value.copy(P0).addScaledVector(dir, span * 0.3).add(bow);
    u0.uP2.value.copy(P3).addScaledVector(dir, -span * 0.3).add(bow);
    u0.uFwd.value.copy(f.F);
    // bundle size from the specimens' scale
    const rMax = Math.min(a.rw, b.rw) * 0.42;
    u0.uR.value = rMax;
    u0.uSr.value = rMax * (plsTier() === 'low' ? 0.22 : 0.16);
    u0.uKey.value.copy(kd); u0.uRimDir.value.copy(rd);
    u0.uBreath.value = breath;
    const S = u0.uS.value;
    su.uGR.value = rMax * Math.sqrt((3 + (S - 3) * L.wb) / S) + u0.uSr.value * 1.1;
    su.uOp.value = 0.85 * L.sleeveA * u0.uOp.value;
    L.sleeve.visible = su.uOp.value > 0.01;
    if (lift) { const m = tr.kind === 'lift' ? plsWin(u, 0.62, 0.98) : 1 - plsWin(u, 0, 0.3); u0.uOp.value *= m; u0.uReveal.value = Math.min(u0.uReveal.value, m); su.uReveal.value = u0.uReveal.value; }
    if (fade) u0.uOp.value *= eBg;
    L.mesh.visible = u0.uOp.value > 0.004;
    // fog uniforms follow the scene's fog
    if (u0.fogColor) { u0.fogColor.value.copy(pls.scene.fog.color); u0.fogNear.value = pls.scene.fog.near; u0.fogFar.value = pls.scene.fog.far; }
    // the signal's glint (a soft sprite at the head; with bloom it is a small halo, without it the glow itself)
    const head = L.head;
    const on = head >= 0 && head <= 1 && u0.uOp.value > 0.2 && !pls.reduced;
    L.sprite.visible = on;
    if (on) {
      plsBez(u0, head, L.sprite.position);
      const sz = rMax * (pls.sc.bloomEnabled ? 3.2 : 4.6);
      L.sprite.scale.set(sz, sz, 1);
      L.sprite.material.opacity = Math.sin(Math.PI * plsClamp(head, 0, 1)) * 0.9;
    }
  }

  // ---- backdrop, whisper
  pls.bg.material.uniforms.uA.value = eBg;
  if (pls.whisper) {
    pls.whisper.visible = plsTier() !== 'low' && eWhisper > 0.01;
    pls.whisper.children.forEach((m) => { m.material.uniforms.uA.value = 0.05 * eWhisper; });
  }
  if (pls.scene.environment !== sc.scene.environment) pls.scene.environment = sc.scene.environment;

  // ---- render
  if (pls.lost) return;
  const tm = renderer.toneMapping, tx = renderer.toneMappingExposure;
  const plsTm = PLS_TONE === 'agx' ? THREE.AgXToneMapping : THREE.NeutralToneMapping;
  renderer.toneMapping = plsTm;
  renderer.toneMappingExposure = PLS_EXPOSURE;
  const covered = !tr || eBg >= 0.999;
  if (!covered) {
    // the brain under the lifting areas: its own picture first, ours over it
    renderer.toneMapping = tm; renderer.toneMappingExposure = tx;
    sc.render();
    renderer.toneMapping = plsTm; renderer.toneMappingExposure = PLS_EXPOSURE;
    const ac = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(pls.scene, cam);
    renderer.autoClear = ac;
    pls.bloomRamp = 0;
  } else if (sc.bloomEnabled && !tr) {
    const c = plsComposer();
    pls.bloomRamp = Math.min(1, pls.bloomRamp + dt / 0.6);
    pls.bloom.strength = PLS_BLOOM.strength * pls.bloomRamp;
    c.render(dt);
  } else {
    if (pls.composer && !sc.bloomEnabled) plsDropComposer();
    renderer.render(pls.scene, cam);
  }
  renderer.toneMapping = tm;
  renderer.toneMappingExposure = tx;
}

function plsComposer() {
  const renderer = pls.sc.renderer;
  const size = renderer.getSize(pls.v.size);
  const pr = renderer.getPixelRatio();
  const key = size.x + 'x' + size.y + '@' + pr;
  if (pls.composer && pls.composer.userData === key) return pls.composer;
  if (pls.composer) { pls.composer.setPixelRatio(pr); pls.composer.setSize(size.x, size.y); pls.composer.userData = key; return pls.composer; }
  const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.round(size.x * pr)), Math.max(1, Math.round(size.y * pr)), { type: THREE.HalfFloatType, samples: pr >= 1.75 ? 2 : 4 });
  const c = new EffectComposer(renderer, rt);
  c.addPass(new RenderPass(pls.scene, pls.cam));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), PLS_BLOOM.strength, PLS_BLOOM.radius, PLS_BLOOM.threshold);
  c.addPass(bloom);
  c.addPass(new OutputPass());
  c.setPixelRatio(pr);
  c.setSize(size.x, size.y);
  c.userData = key;
  pls.composer = c; pls.bloom = bloom;
  return c;
}
