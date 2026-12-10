// Plasticity's Diagram view, in 3D: the "lifted anatomy" stage.
//
// The two or three brain areas the current step is about lift out of the brain as their own real
// shapes (a cortical patch becomes a thin slab of cortex, a deep structure keeps its own mesh), and
// float apart in a dark studio as pale, softly lit specimens with a fine rim light. The links between
// them are fibre bundles of hair-fine threads: the thread count (and brightness) follows the model
// weight from 0, threads a step added stay warm, threads it took away stay as a dotted cool ghost, a
// fine chevron near the target gives the direction, and one signal travels when the page runs.
//
// One object = one brain area. The model knows nothing finer, so nothing here draws single cells.
//
// This file owns the WebGL side only: its own Scene and camera on the app's renderer, its own drag
// controls, an optional bloom chain on the high tier, and disposal of all of it. plasticity-diagram.js
// stays the conductor: every frame it says where each area sits on screen, how strong each link is
// and how far the page has got, and it places and draws the words (crisp SVG text, from plsSpecAt() and
// plsLinkAt()).
// Nothing here runs at load time.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CORTICAL_IDS } from '../brain/parcellation.js';
import { plgStrands, plgGlow, PLG_STRANDS } from '../learn/plasticity-graph.js';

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
  bgIn: 0x141622, bgOut: 0x040509, bgHaze: 0x1c1830,
  socket: 0xf3a6dc,     // the outline left for a moment where an area came out of the brain
});
const PLS_FOV = { wide: 30, narrow: 34 };
const PLS_DIST = 9;                 // camera distance to the composition (world units)
const PLS_ELEV = 15 * Math.PI / 180;
const PLS_FH = [4.03, 0, 1.63];     // the brain view's home direction, flattened (the stage faces it)
const PLS_SEGS = { high: 72, reduced: 60, low: 44 };
const PLS_EXPOSURE = 1.0;
const PLS_TONE = 'neutral';
// bloom: the brain view's own values at the first frame of the extraction, the stage's at rest, so
// nothing pops when the film starts or lands (the brain is drawn through the same chain meanwhile)
const PLS_BLOOM = { strength: 0.42, radius: 0.42, threshold: 0.9 };
const PLS_BLOOM_BRAIN = { strength: 0.35, radius: 0.40, threshold: 0.85 };
const PLS_SPEC_SCALE = { wide: 1.22, narrow: 1.08 };
const PLS_HOME_BACK = { wait: 2.6, dur: 1.2 };
/**
 * The extraction, as one timeline P (0 = the brain view, 1 = the stage). The conductor moves P at
 * 1/3.6 per second out and 1/1.8 back, so every beat below is a window of P and the film can stop
 * or turn round at any frame without a jump. Seconds out = P * 3.6.
 *   where   0.00-0.22  the step's areas light up in place; the brain dims a little around them
 *   release 0.15-0.42  each area comes loose along its own outward line (staggered), turning its face
 *   clear   0.18-0.87  the camera glides back to the stage view and the areas travel with it, on the
 *                      same curve (so none ever rushes at the lens); the brain recedes and dissolves
 *   settle  0.60-0.87  the areas arrive with a small damped overshoot; light pools fade in under them
 *   draw    0.84-0.96  the fibre bundles draw themselves from source to target (the words follow)
 */
const PLS_FILM = Object.freeze({
  visA: 0.02, visB: 0.16, stagger: 0.035, relA: 0.15, relLen: 0.2,
  camA: 0.18, camB: 0.8, veil: [0.04, 0.22, 0.34, 0.72], veilDim: 0.32, fibre: [0.84, 0.96], glow: 0.9,
});

const pls = {
  sc: null, on: false,
  scene: null, cam: null, controls: null, root: null,
  bg: null, lights: null, env: null,
  specs: new Map(), links: new Map(), shapes: new Map(),
  owned: [],                // geometries/materials/textures this file made
  tmpl: null, tmplKey: '',  // the thread geometry every link shares
  composer: null, bloom: null, bloomRamp: 0,
  frame: null,              // {C, R, U, F, Y, D, fov, s, ox, oy, W, H, band}
  bandKey: '',
  film: null,               // {kind: 'film' | 'fade', P, end (stage camera pose the film lands on)}
  nodeN: 0,                 // order of plsNode calls this frame (the release is staggered by it)
  brainCam: null,           // the brain camera's own pose, saved while the film borrows it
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

// The fibre bundle: hair-fine threads drawn as screen-space ribbons. Each vertex carries where it is
// along one thread (aU) and which side of the ribbon it is (aSide); the ribbon is widened in device
// pixels in clip space, so a thread stays about 1 CSS px wide at any distance and any pixel ratio, and
// its edge is anti-aliased analytically in the fragment shader (crisp with or without MSAA or bloom).
// The centre line is a cubic Bezier given by four uniforms, so the bundle follows the areas while they
// glide, with nothing rebuilt or allocated per frame. Thread i sits at slot plgSlot(i) of a flat
// fascicle (0, +1, -1, +2, ...) with a little depth and a slow twist, pinched at both ends and tapering
// toward the target. The weight says how many threads are drawn (uCount = plgStrands(w)); the thread at
// the edge of the count is drawn as far along as the weight reaches. Two short arms (aT < 0) make a fine
// chevron near the target: the direction, readable in a still.
const PLS_FIBRE_VS = `
uniform vec3 uP0; uniform vec3 uP1; uniform vec3 uP2; uniform vec3 uP3;
uniform vec3 uFwd;
uniform float uSp; uniform float uArrowT; uniform float uArrowL;
uniform vec2 uRes; uniform float uPx; uniform float uHaloPx;
uniform float uHead; uniform float uSig; uniform float uFogNear; uniform float uFogFar;
attribute float aU; attribute float aSide; attribute float aT; attribute float aJit;
varying float vD; varying float vU; varying float vT; varying float vJit; varying float vFog; varying float vW;
vec3 plsBez(float t) { float u = 1.0 - t; return u*u*u*uP0 + 3.0*u*u*t*uP1 + 3.0*u*t*t*uP2 + t*t*t*uP3; }
vec3 plsBezD(float t) { float u = 1.0 - t; return 3.0*u*u*(uP1-uP0) + 6.0*u*t*(uP2-uP1) + 3.0*t*t*(uP3-uP2); }
float plsSlot(float i) { if (i < 0.5) return 0.0; float k = floor((i + 1.0) * 0.5); return mod(i, 2.0) > 0.5 ? k : -k; }
float plsPinch(float t) { return mix(0.12, 1.0, pow(sin(3.14159265 * t), 0.7)) * (1.0 - 0.3 * t); }
vec3 plsStrand(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 p = plsBez(t);
  vec3 T = normalize(plsBezD(clamp(t, 0.002, 0.998)));
  vec3 N = normalize(cross(T, uFwd));
  vec3 B = cross(N, T);
  float tw = 0.7 * (t - 0.5) + (aJit - 0.5) * 0.3;
  vec2 o = vec2(plsSlot(aT) + 0.22 * sin(t * 7.0 + aJit * 19.0), (aJit - 0.5) * 2.2);
  o = vec2(o.x * cos(tw) - o.y * sin(tw), o.x * sin(tw) + o.y * cos(tw));
  return p + (N * o.x + B * o.y) * uSp * plsPinch(t);
}
vec3 plsArm(float u) {
  vec3 H = plsBez(uArrowT);
  vec3 T = normalize(plsBezD(uArrowT));
  vec3 N = normalize(cross(T, uFwd));
  float sg = aT < -1.5 ? -1.0 : 1.0;
  return H + (-T + N * sg * 0.62) * uArrowL * u;
}
void main() {
  vU = aU; vT = aT; vJit = aJit;
  vec3 p, a, b;
  if (aT < -0.5) { p = plsArm(aU); a = plsArm(aU - 0.05); b = plsArm(aU + 0.05); }
  else { float du = 1.0 / PLS_SEG; p = plsStrand(aU); a = plsStrand(aU - du); b = plsStrand(aU + du);
    if (aU <= 0.0) a = p - (b - p); if (aU >= 1.0) b = p + (p - a); }
  mat4 mvp = projectionMatrix * modelViewMatrix;
  vec4 c = mvp * vec4(p, 1.0);
  vec4 ca = mvp * vec4(a, 1.0);
  vec4 cb = mvp * vec4(b, 1.0);
  vec2 h = uRes * 0.5;
  vec2 sc = c.xy / c.w * h, sa = ca.xy / ca.w * h, sb = cb.xy / cb.w * h;
  vec2 t = vec2(0.0);
  vec2 d1 = sc - sa, d2 = sb - sc;
  if (dot(d1, d1) > 1e-8) t += normalize(d1);
  if (dot(d2, d2) > 1e-8) t += normalize(d2);
  if (dot(t, t) < 1e-8) t = vec2(1.0, 0.0);
  t = normalize(t);
  vec2 n = vec2(-t.y, t.x);
  // core width in CSS px; the ribbon also holds a soft halo, wider where the signal is
  float w = aT < -0.5 ? 1.35 : 1.0;
  float hd = uHead - fract(max(aT, 0.0) * 0.618) * 0.06;
  float near = uSig * exp(-pow((aU - hd) / 0.08, 2.0));
  float halfPx = (w * 0.5 + uHaloPx * (2.4 + 1.6 * near)) * uPx + 1.0;
  c.xy += n * aSide * halfPx / h * c.w;
  vD = aSide * halfPx;
  vW = w * uPx;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vFog = 1.0 - 0.55 * smoothstep(uFogNear, uFogFar, -mv.z);
  gl_Position = c;
}`;

const PLS_FIBRE_FS = `
uniform vec3 uCol; uniform vec3 uColNew; uniform vec3 uColGhost; uniform vec3 uTintCol; uniform vec3 uSigCol;
uniform float uCount; uniform float uBase; uniform float uGhost; uniform float uNewMix; uniform float uOp; uniform float uBright;
uniform float uTint; uniform float uHead; uniform float uSig; uniform float uStatic; uniform float uReveal; uniform float uDotted;
uniform float uPx; uniform float uHaloPx; uniform float uHaloK; uniform float uArrow; uniform float uSmax;
varying float vD; varying float vU; varying float vT; varying float vJit; varying float vFog; varying float vW;
float plsCore(float d, float w) { float hw = max(w * 0.5, 0.5); return (1.0 - smoothstep(hw - 0.6, hw + 0.6, d)) * min(1.0, w); }
void main() {
  float d = abs(vD);
  float s = max(uHaloPx * uPx, 0.5);
  float halo = exp(-(d * d) / (s * s)) * uHaloK;
  float core = plsCore(d, vW);
  vec3 col; float a;
  if (vT < -0.5) {
    // the direction chevron: solid, a touch brighter than the threads
    a = (core + halo * 0.6) * uArrow;
    col = (mix(uCol, uTintCol, uTint * 0.5) * (0.8 + 0.4 * uBright) + uSigCol * uStatic * 0.6) * a;
  } else {
    // the draw-in: inner threads first, each from the sending end, with a bright growing tip
    float rk = vT / uSmax;
    float rv = clamp(uReveal * 1.5 - rk * 0.5, 0.0, 1.0);
    float drawn = 1.0 - smoothstep(rv - 0.02, rv, vU);
    float tip = rv > 0.001 && rv < 0.999 ? exp(-abs(vU - rv) * 80.0) : 0.0;
    // how much of this thread the weight reaches (the edge thread fades out along its length)
    float shown = clamp(uCount - vT, 0.0, 1.0);
    float part = shown >= 0.999 ? 1.0 : step(0.001, shown) * (1.0 - smoothstep(shown - 0.12, shown + 0.001, vU));
    // threads lost this step: a dotted ghost where they were (cool), as plain as the threads that came
    float lost = step(vT + 0.001, uGhost) * (1.0 - part);
    float dots = 1.0 - smoothstep(0.28, 0.4, abs(fract(vU * 34.0) - 0.5));
    float ghost = lost * dots * step(0.06, vU) * step(vU, 0.94);
    // threads added this step keep a warm colour until the page changes
    float isNew = step(uBase - 0.95, vT) * uNewMix;
    vec3 base = mix(uCol, uColNew, isNew);
    base = mix(base, uTintCol, uTint * 0.55);
    float pinch = mix(0.12, 1.0, pow(sin(3.14159265 * vU), 0.7));
    float br = uBright * (0.72 + 0.28 * vJit) * mix(0.5, 1.0, pinch);
    float dash = uDotted > 0.5 ? step(0.45, fract(vU * 30.0)) : 1.0;
    // the signal: one pulse, a few hundredths apart per thread, so it reads as light, not a rail
    float hd = uHead - fract(vT * 0.618) * 0.06;
    float pulse = exp(-pow((vU - hd) / 0.028, 2.0)) + (vU < hd ? exp(-(hd - vU) * 12.0) * 0.3 : 0.0);
    pulse *= uSig * smoothstep(0.0, 0.08, hd) * (1.0 - smoothstep(0.9, 1.02, hd));
    // reduced motion: a still highlight at the head instead of a travelling one
    pulse += uStatic * exp(-pow((vU - 0.84) / 0.06, 2.0)) * 0.8;
    float body = (core + halo) * part * dash * drawn;
    float gh = (plsCore(d, 1.1 * uPx) * 0.55 + halo * 0.5) * ghost * drawn;
    float tp = tip * (core + halo * 2.0) * step(vT + 0.001, uCount);
    col = base * br * body + uSigCol * pulse * (core * 1.25 + halo * 1.4) * part * drawn + uColGhost * gh + uColNew * tp * 0.8;
    a = max(body * br, max(gh, max(pulse * (core + halo) * part * drawn, tp)));
    a = clamp(a, 0.0, 1.0);
  }
  a *= uOp * vFog;
  // premultiplied: overlapping threads never add up past their own colour (no white knots at the ends)
  gl_FragColor = vec4(col * uOp * vFog, a);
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

// the "socket": for a moment, the place an area came out of keeps its glowing outline (edges only,
// additive), so the eye keeps the link between the place in the head and the piece on the stage
const PLS_SOCKET_VS = `
varying vec3 vN; varying vec3 vV;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const PLS_SOCKET_FS = `
uniform vec3 uCol; uniform float uA;
varying vec3 vN; varying vec3 vV;
void main() {
  float e = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
  gl_FragColor = vec4(uCol * (0.12 + e) * uA, 1.0);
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
    size: new THREE.Vector2(), white: new THREE.Color(0xfff3f8),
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
  pls.lights = { key, rim, rim2 };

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
  plsOn(canvas, 'webglcontextlost', () => { pls.lost = true; plsDropComposer(); plsDropEnv(); });
  plsOn(canvas, 'webglcontextrestored', () => { pls.lost = false; plsDropComposer(); plsDropEnv(); });
  pls.drag = { active: false, idle: 99, back: null };
  pls.frame = null; pls.bandKey = ''; pls.film = null; pls.time = 0; pls.bloomRamp = 0; pls.brainCam = null;
}

export function plsIsOpen() { return pls.on; }

/** Free everything the stage made, and give the brain its controls back. */
export function plsClose() {
  if (!pls.on) return;
  const sc = pls.sc;
  plsBrainCamRestore();
  for (const l of pls.listeners) l.el.removeEventListener(l.type, l.fn, l.opt);
  pls.listeners.length = 0;
  if (pls.controls) { pls.controls.dispose(); pls.controls = null; }
  if (sc && sc.controls) sc.controls.enabled = true;
  plsDropComposer();
  plsDropEnv();
  for (const [, s] of pls.specs) plsDropSpec(s);
  pls.specs.clear();
  for (const [, L] of pls.links) plsDropLink(L);
  pls.links.clear();
  for (const [, sh] of pls.shapes) if (sh.owned && sh.geo) sh.geo.dispose();
  pls.shapes.clear();
  if (pls.tmpl) { pls.tmpl.geo.dispose(); pls.tmpl = null; pls.tmplKey = ''; }
  for (const x of pls.owned) { try { x.dispose(); } catch (err) { /* already gone */ } }
  pls.owned.length = 0;
  if (pls.scene) pls.scene.clear();
  pls.scene = pls.cam = pls.root = pls.bg = pls.lights = pls.tmplPool = null;
  pls.frame = null; pls.film = null; pls.on = false; pls.sc = null;
}

function plsDropComposer() {
  const c = pls.composer;
  if (!c) return;
  for (const p of c.passes) if (p && p.dispose) { try { p.dispose(); } catch (err) { /* dead context */ } }
  for (const rt of [c.renderTarget1, c.renderTarget2]) if (rt) { try { rt.dispose(); } catch (err) { /* dead context */ } }
  c.renderTarget1 = c.renderTarget2 = null;
  pls.composer = null; pls.bloom = null;
}

function plsDropEnv() {
  if (pls.env) { try { pls.env.dispose(); } catch (err) { /* dead context */ } pls.env = null; }
}

/**
 * A soft studio for the specimens' reflections (made once per show, on the GPU, no download): a big
 * round softbox high on the key side, a tall strip on the other side, a warm-pink rim strip behind and
 * a dim floor. Broad, soft-edged sources give milk glass long gentle highlights instead of the hard
 * little squares a room map or a lamp leaves. Placed in the stage's own frame (it never turns).
 */
function plsStudio(renderer) {
  const env = new THREE.Scene();
  const parts = [];
  const Y = new THREE.Vector3(0, 1, 0);
  const Fh = new THREE.Vector3(PLS_FH[0], PLS_FH[1], PLS_FH[2]).normalize();
  const R = new THREE.Vector3().crossVectors(Y, Fh).normalize();
  const at = (r, y, f) => new THREE.Vector3().addScaledVector(R, r).addScaledVector(Y, y).addScaledVector(Fh, f);
  const add = (geo, hex, k, p) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.copy(p); mesh.lookAt(0, 0, 0);
    env.add(mesh); parts.push(geo, m);
  };
  const shell = new THREE.SphereGeometry(30, 32, 16);
  const shellMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x0b0c14), side: THREE.BackSide });
  env.add(new THREE.Mesh(shell, shellMat)); parts.push(shell, shellMat);
  add(new THREE.CircleGeometry(3.2, 48), 0xfff4ea, 3.4, at(-7, 8, 9));      // key softbox
  add(new THREE.PlaneGeometry(1.2, 15), 0xdfe8ff, 2.2, at(11, 1, 3));       // fill strip
  add(new THREE.PlaneGeometry(18, 0.9), 0xffc2e4, 2.0, at(0, 4, -11));      // rim strip, behind
  add(new THREE.PlaneGeometry(1.0, 12), 0xb9ccff, 1.6, at(-10, 0, -6));     // cool rim, behind left
  add(new THREE.CircleGeometry(5, 48), 0xe8eeff, 0.7, at(0, 14, 1));        // overhead
  add(new THREE.PlaneGeometry(30, 30), 0x1a1522, 0.5, at(0, -12, 0));       // floor
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.02);
  pm.dispose();
  for (const o of parts) o.dispose();
  return rt;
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
  const Fh = new THREE.Vector3(PLS_FH[0], PLS_FH[1], PLS_FH[2]).normalize();
  const F = Fh.clone().multiplyScalar(Math.cos(PLS_ELEV)).addScaledVector(Y, Math.sin(PLS_ELEV)).normalize();
  const R = new THREE.Vector3().crossVectors(Y, F).normalize();
  const U = new THREE.Vector3().crossVectors(F, R).normalize();
  const C = bc.clone().addScaledVector(Fh, Math.max(bsz.x, bsz.z) * 1.7).addScaledVector(Y, bsz.y * 0.12);
  const D = PLS_DIST;
  const s = 2 * D * Math.tan(fov * Math.PI / 360) / H;   // world units per CSS px at the composition
  const bx = (band.left + band.right) / 2, by = (band.top + band.bottom) / 2;
  pls.frame = { C, R, U, F, Y, D, fov, s, bx, by, ox: W / 2 - bx, oy: H / 2 - by, W, H, narrow, bc, bsz: bsz.length() };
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
  if (!pls.film && !pls.drag.active) { pls.cam.position.copy(home); pls.cam.up.set(0, 1, 0); pls.cam.lookAt(C); }
  // lights sit in the stage frame (fixed in the world), so turning the stage moves the highlights
  const L = pls.lights;
  L.key.position.copy(C).addScaledVector(R, -4).addScaledVector(Y, 5).addScaledVector(F, 4); L.key.target.position.copy(C);
  L.rim.position.copy(C).addScaledVector(R, 3.5).addScaledVector(Y, 2.5).addScaledVector(F, -5); L.rim.target.position.copy(C);
  L.rim2.position.copy(C).addScaledVector(R, -4).addScaledVector(Y, -1.5).addScaledVector(F, -3.5); L.rim2.target.position.copy(C);
  pls.bg.material.uniforms.uC.value.set(bx / W, 1 - by / H);
  pls.bg.material.uniforms.uAsp.value.set(W / Math.max(W, H) * 1.25, H / Math.max(W, H) * 1.25);
}

/** CSS px (x, y) in the band plus a depth (world units toward the camera) → world point. */
function plsPxToWorld(x, y, z, out) {
  const f = pls.frame;
  return out.copy(f.C).addScaledVector(f.R, (x - f.bx) * f.s).addScaledVector(f.U, (f.by - y) * f.s).addScaledVector(f.F, z);
}

/** Project a world point to CSS px (whole pixels). out: {x, y, z}. */
function plsProject(v, out) {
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
  // the folds, read off the real (unsmoothed) surface: how far each point sits below or above its
  // neighbours along the surface normal. Sulci (below) come out dark and rosy, gyral crowns pale, so the
  // slab keeps the look of cortex once the mesh is smoothed. 0 = deep in a fold, 1 = on a crown.
  const cav = plsCavity(P, tris, nb, n);
  // Taubin smoothing, lightly: the inside gently, the border along itself (no shrinking blob). Light
  // enough that the larger folds survive in the shape itself, not only in the shading.
  const Q = new Float32Array(P);
  const tmp = new Float32Array(Q.length);
  for (let it = 0; it < 12; it++) {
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
  const cv = new Float32Array(2 * n);
  cv.set(cav);
  cv.fill(0.62, n);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(all, 3));
  geo.setAttribute('aCav', new THREE.BufferAttribute(cv, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return { geo, owned: true, matrix: null, centre: geo.boundingSphere.center.clone(), radius: geo.boundingSphere.radius, face: mean, kind: 'patch' };
}

/** Per-vertex fold depth (0 = deep in a sulcus, 1 = on a crown) of a sheet, smoothed a little. */
function plsCavity(P, tris, nb, n) {
  const N = new Float32Array(3 * n);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let edge = 0, ne = 0;
  for (let t = 0; t < tris.length; t += 3) {
    a.fromArray(P, 3 * tris[t]); b.fromArray(P, 3 * tris[t + 1]); c.fromArray(P, 3 * tris[t + 2]);
    e1.subVectors(c, b); e2.subVectors(a, b); e1.cross(e2);
    for (let k = 0; k < 3; k++) { const o = 3 * tris[t + k]; N[o] += e1.x; N[o + 1] += e1.y; N[o + 2] += e1.z; }
    edge += a.distanceTo(b); ne++;
  }
  edge = Math.max(edge / Math.max(ne, 1), 1e-6);
  let d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const list = nb[i];
    if (!list.size) continue;
    let sx = 0, sy = 0, sz = 0;
    for (const j of list) { sx += P[3 * j]; sy += P[3 * j + 1]; sz += P[3 * j + 2]; }
    const k = 1 / list.size;
    a.set(sx * k - P[3 * i], sy * k - P[3 * i + 1], sz * k - P[3 * i + 2]);
    b.fromArray(N, 3 * i).normalize();
    d[i] = a.dot(b) / edge;            // > 0: the neighbours stand above this point (a fold)
  }
  // a few passes of averaging: the folds are broad, not per-vertex noise
  let tmp = new Float32Array(n);
  for (let it = 0; it < 10; it++) {
    for (let i = 0; i < n; i++) { let s2 = d[i], c2 = 1; for (const j of nb[i]) { s2 += d[j]; c2++; } tmp[i] = s2 / c2; }
    const sw = d; d = tmp; tmp = sw;
  }
  // a robust spread (90th percentile of |d|) maps the folds onto 0..1 the same way for every area
  const abs = Array.from(d, Math.abs).sort((x, y) => x - y);
  const q = Math.max(abs[Math.floor(abs.length * 0.9)] || 0, 1e-6);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = plsClamp(0.5 - 0.5 * d[i] / q, 0, 1);
  return out;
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

/**
 * The specimen material: pale milk glass. The studio environment does the reflections; on top, in the
 * shader: the folds (sulci darker and rosier, crowns pale: the "subsurface" of a thin translucent body),
 * a fine cool rim at the silhouette, and an inner light that is strongest where the surface faces the
 * viewer (a lit core). uGlow is also how an area "lights up from within" at the start of the extraction.
 */
function plsSpecMaterial(sh) {
  const tier = plsTier();
  const cav = !!(sh && sh.geo && sh.geo.getAttribute && sh.geo.getAttribute('aCav'));
  const opts = {
    color: PLS_C.body, roughness: 0.42, metalness: 0, transparent: true, depthWrite: true,
    clearcoat: 0.6, clearcoatRoughness: 0.26, sheen: 0.5, sheenColor: new THREE.Color(0xffcdea), sheenRoughness: 0.5,
    envMapIntensity: 1.15, side: THREE.FrontSide,
  };
  if (tier === 'high') { opts.iridescence = 0.22; opts.iridescenceIOR = 1.3; opts.iridescenceThicknessRange = [220, 480]; }
  const m = tier === 'low' ? new THREE.MeshStandardMaterial({ color: PLS_C.body, roughness: 0.42, transparent: true, envMapIntensity: 1.0 }) : new THREE.MeshPhysicalMaterial(opts);
  const u = {
    uRimCol: { value: new THREE.Color(PLS_C.rim) }, uRim: { value: 0.9 },
    uGlowCol: { value: new THREE.Color(PLS_C.glow) }, uGlow: { value: 0.08 },
    uSssCol: { value: new THREE.Color(0xc25a9c) }, uFold: { value: 1 },
    uHatch: { value: 0 }, uHatchPx: { value: 9 },
  };
  m.userData.u = u;
  if (cav) m.defines = Object.assign(m.defines || {}, { PLS_CAV: '' });
  m.onBeforeCompile = (sh2) => {
    Object.assign(sh2.uniforms, u);
    sh2.vertexShader = '#ifdef PLS_CAV\nattribute float aCav;\n#endif\nvarying float vPlsCav;\n'
      + sh2.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef PLS_CAV
        vPlsCav = aCav;
        #else
        vPlsCav = 0.7;
        #endif`);
    sh2.fragmentShader = 'uniform vec3 uRimCol; uniform float uRim; uniform vec3 uGlowCol; uniform float uGlow; uniform vec3 uSssCol; uniform float uFold; uniform float uHatch; uniform float uHatchPx;\nvarying float vPlsCav;\n'
      + sh2.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
        float plsFold = mix(1.0, smoothstep(0.0, 0.85, vPlsCav), uFold);
        diffuseColor.rgb *= mix(0.6, 1.0, plsFold);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float plsNdv = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
        totalEmissiveRadiance += uRimCol * pow(1.0 - plsNdv, 3.0) * uRim
          + uGlowCol * uGlow * (0.2 + 0.8 * pow(plsNdv, 1.5))
          + uSssCol * (1.0 - plsFold) * 0.2 * uFold * (0.4 + 0.6 * plsNdv);`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        if (uHatch > 0.5) { float plsH = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / uHatchPx)); gl_FragColor.rgb *= mix(1.0, 0.62, plsH); }`);
  };
  m.customProgramCacheKey = () => 'pls-spec-' + tier + (cav ? '-cav' : '');
  return m;
}

/** The socket outline: the area's own shape where it sat in the brain, edges only, additive. */
function plsSocketMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: PLS_SOCKET_VS, fragmentShader: PLS_SOCKET_FS,
    uniforms: { uCol: { value: new THREE.Color(PLS_C.socket) }, uA: { value: 0 } },
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  });
}

function plsNewSpec(id) {
  const sh = plsShape(id);
  const outer = new THREE.Group();
  const inner = new THREE.Group();
  inner.position.copy(sh.centre).negate();
  outer.add(inner);
  const mat = plsSpecMaterial(sh);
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
  // the socket: the same shape at the same place in the brain, edges only (shared geometry, own material)
  const sockMat = plsSocketMaterial();
  const sock = new THREE.Mesh(sh.geo, sockMat);
  sock.matrixAutoUpdate = false;
  if (sh.matrix) sock.matrix.copy(sh.matrix);
  sock.renderOrder = 40;
  sock.frustumCulled = false;
  sock.visible = false;
  pls.root.add(sock);
  // the way out of the brain: from the brain's middle through the area, tipped toward the viewer
  const out = new THREE.Vector3();
  if (pls.frame) {
    out.subVectors(sh.centre, pls.frame.bc);
    if (out.lengthSq() < 1e-8) out.copy(pls.frame.F);
    out.normalize().addScaledVector(pls.frame.F, 0.8).normalize();
  }
  // presentation turn: a cortical slab shows its outer face to the viewer, lit from the key side
  const q = new THREE.Quaternion();
  if (sh.face && pls.frame) {
    const to = pls.frame.F.clone().addScaledVector(pls.frame.Y, 0.3).addScaledVector(pls.frame.R, -0.22).normalize();
    q.setFromUnitVectors(sh.face, to);
  }
  const s = {
    id, sh, outer, inner, mesh, mat, pool, poolMat, q, sock, sockMat, out,
    pos: new THREE.Vector3(), rw: 0.3, op: 0, off: false, top: 1, stamp: 0, tier: plsTier(), away: 0, idx: 0,
  };
  pls.specs.set(id, s);
  return s;
}

function plsDropSpec(s) {
  pls.root.remove(s.outer); pls.root.remove(s.pool); pls.root.remove(s.sock);
  s.mat.dispose(); s.poolMat.dispose(); s.sockMat.dispose();
}

/**
 * One area, every frame. x, y: its centre in CSS px (from the layout), r: its radius in px,
 * op: opacity 0..1, top: 1 in the step's piece (dimmer in the whole story), off: switched off,
 * depth: world units toward the camera, away: 0 on the stage .. 1 back at its place in the brain (an
 * area leaving or joining the step travels that way: a small echo of the extraction).
 */
export function plsNode(id, x, y, r, op, top, off, depth, away) {
  if (!pls.on || !pls.frame) return;
  let s = pls.specs.get(id);
  if (!s) s = plsNewSpec(id);
  if (s.tier !== plsTier()) {   // the quality tier changed under us: new material, same shape
    s.mat.dispose(); s.mat = plsSpecMaterial(s.sh); s.mesh.material = s.mat; s.tier = plsTier();
  }
  s.stamp = pls.stamp;
  plsPxToWorld(x, y, depth || 0, s.pos);
  // the layout's radius is a circle's; an irregular real shape fills less of it, so it is drawn larger
  s.rw = r * pls.frame.s * (pls.frame.narrow ? PLS_SPEC_SCALE.narrow : PLS_SPEC_SCALE.wide);
  s.op = op; s.top = top; s.off = !!off;
  s.away = plsClamp(away || 0, 0, 1);
  s.idx = pls.nodeN++;
}

/* ---------- fibre bundles ---------- */

function plsTemplates() {
  const tier = plsTier();
  if (pls.tmpl && pls.tmplKey === tier) return pls.tmpl;
  if (pls.tmpl) pls.tmpl.geo.dispose();
  pls.tmpl = { geo: plsThreads(PLG_STRANDS, PLS_SEGS[tier]), M: PLS_SEGS[tier] };
  pls.tmplKey = tier;
  return pls.tmpl;
}

/** The thread geometry every link shares: S threads × (M + 1) points × 2 sides, plus the two chevron arms. */
function plsThreads(S, M) {
  const arms = 2, AM = 2;
  const nv = S * (M + 1) * 2 + arms * (AM + 1) * 2;
  const u = new Float32Array(nv), side = new Float32Array(nv), t = new Float32Array(nv), jit = new Float32Array(nv);
  const index = [];
  let o = 0;
  const strip = (id, segs, j) => {
    const base = o;
    for (let m = 0; m <= segs; m++) {
      for (const sd of [-1, 1]) { u[o] = m / segs; side[o] = sd; t[o] = id; jit[o] = j; o++; }
    }
    for (let m = 0; m < segs; m++) { const q = base + m * 2; index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  };
  for (let i = 0; i < S; i++) strip(i, M, plsHash('t' + i));
  strip(-1, AM, 0.5); strip(-2, AM, 0.5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
  g.setAttribute('aU', new THREE.BufferAttribute(u, 1));
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  g.setAttribute('aT', new THREE.BufferAttribute(t, 1));
  g.setAttribute('aJit', new THREE.BufferAttribute(jit, 1));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  return g;
}

function plsNewLink(k) {
  const T = plsTemplates();
  const u = {
    uP0: { value: new THREE.Vector3() }, uP1: { value: new THREE.Vector3() }, uP2: { value: new THREE.Vector3() }, uP3: { value: new THREE.Vector3() },
    uFwd: { value: new THREE.Vector3(0, 0, 1) }, uSp: { value: 0.01 }, uArrowT: { value: 0.86 }, uArrowL: { value: 0.05 },
    uRes: { value: new THREE.Vector2(1, 1) }, uPx: { value: 1 }, uHaloPx: { value: 1.1 }, uHaloK: { value: 0.16 },
    uFogNear: { value: 8 }, uFogFar: { value: 14 },
    uCol: { value: new THREE.Color(PLS_C.accent) }, uColNew: { value: new THREE.Color(PLS_C.warm) }, uColGhost: { value: new THREE.Color(PLS_C.cool) },
    uTintCol: { value: new THREE.Color(PLS_C.warm) }, uSigCol: { value: new THREE.Color(PLS_C.signal) },
    uCount: { value: 0 }, uBase: { value: 0 }, uGhost: { value: 0 }, uNewMix: { value: 0 }, uOp: { value: 0 }, uBright: { value: 1 },
    uTint: { value: 0 }, uHead: { value: -1 }, uSig: { value: 0 }, uStatic: { value: 0 }, uReveal: { value: 1 }, uDotted: { value: 0 },
    uArrow: { value: 1 }, uSmax: { value: PLG_STRANDS },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: PLS_FIBRE_VS, fragmentShader: PLS_FIBRE_FS, uniforms: u, defines: { PLS_SEG: T.M.toFixed(1) },
    transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(T.geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;   // after the specimens, so a specimen in front hides the threads behind it
  pls.root.add(mesh);
  const L = { k, mesh, mat, stamp: 0, tier: plsTier(), from: '', to: '', bend: 0, w: 0, head: -1, half: 0 };
  pls.links.set(k, L);
  return L;
}

function plsDropLink(L) {
  pls.root.remove(L.mesh);
  L.mat.dispose();
}

/**
 * One link, every frame (o is the caller's reused object; nothing is kept from it).
 * o: {from, to, bend (px, the layout's), w (current weight 0..1), wb (the earlier weight: threads lost
 *     since then show as a dotted ghost; threads gained show warm when newMix is 1), newMix (0..1),
 *     col (hex), tint (0..1 flush), tintCol (hex), dotted (switched off), op, head (0..1 signal or -1),
 *     still (0..1: the reduced-motion highlight at the head), reveal (0..1 draw-in)}
 */
export function plsLink(k, o) {
  if (!pls.on || !pls.frame) return;
  let L = pls.links.get(k);
  if (L && L.tier !== plsTier()) { plsDropLink(L); pls.links.delete(k); L = null; }
  if (!L) L = plsNewLink(k);
  L.stamp = pls.stamp;
  L.from = o.from; L.to = o.to; L.bend = o.bend || 0;
  const u = L.mat.uniforms;
  const w = plsClamp(o.w, 0, 1);
  const wb = plsClamp(o.wb == null ? w : o.wb, 0, 1);
  L.w = w;
  u.uCount.value = plgStrands(w);
  u.uBase.value = plgStrands(wb);
  u.uGhost.value = wb > w ? plgStrands(wb) : 0;
  u.uNewMix.value = wb < w ? (o.newMix || 0) : 0;
  u.uBright.value = plgGlow(w);
  u.uCol.value.setHex(o.col);
  u.uTint.value = o.tint || 0;
  if (o.tintCol != null) u.uTintCol.value.setHex(o.tintCol);
  u.uDotted.value = o.dotted ? 1 : 0;
  u.uOp.value = o.op;
  u.uReveal.value = o.reveal == null ? 1 : o.reveal;
  u.uStatic.value = o.still || 0;
  L.head = o.head;
}

/** After a frame's plsNode/plsLink calls: anything not mentioned this frame goes. */
export function plsSweep() {
  if (!pls.on) return;
  for (const [id, s] of pls.specs) if (s.stamp !== pls.stamp) { plsDropSpec(s); pls.specs.delete(id); }
  for (const [k, L] of pls.links) if (L.stamp !== pls.stamp) { plsDropLink(L); pls.links.delete(k); }
  pls.stamp++;
  pls.nodeN = 0;
}

/** A point of a link's centre line at t, projected (whole CSS px). Returns null when unknown. */
export function plsLinkAt(k, t, out) {
  const L = pls.links.get(k);
  if (!L || !pls.frame) return null;
  return plsProject(plsBez(L.mat.uniforms, t, pls.v.e), out);
}

/** Half the width of a link's bundle at its middle, in CSS px (for keeping words off it). */
export function plsLinkHalfPx(k) {
  const L = pls.links.get(k);
  return L && pls.frame ? L.half : 0;
}

/** An area as the reader sees it now: its projected centre and a radius that holds the whole shape (CSS px). */
export function plsSpecAt(id, out) {
  const s = pls.specs.get(id);
  if (!s || !pls.frame || !s.outer.visible) return null;
  plsProject(s.outer.position, out);
  const cx = out.x, cy = out.y;
  const v = pls.v.a.copy(s.outer.position).addScaledVector(pls.frame.U, s.sh.radius * s.outer.scale.x);
  plsProject(v, out);
  out.r = Math.hypot(out.x - cx, out.y - cy);
  out.x = cx; out.y = cy;
  return out;
}

/** A number that changes whenever the stage camera moves (the conductor re-places words once it rests). */
export function plsCamStamp() {
  if (!pls.cam) return 0;
  const p = pls.cam.position;
  return Math.round(p.x * 2000) + Math.round(p.y * 2000) * 7 + Math.round(p.z * 2000) * 13;
}

/** True while the reader holds the stage turned away from its home view (or it is easing back). */
export function plsTurned() {
  if (!pls.on || !pls.frame || !pls.cam) return false;
  return pls.drag.active || !!pls.drag.back || pls.cam.position.distanceToSquared(pls.frame.home) > 1e-4;
}

function plsBez(u, t, out) {
  const a = u.uP0.value, b = u.uP1.value, c = u.uP2.value, d = u.uP3.value, m = 1 - t;
  return out.set(
    m * m * m * a.x + 3 * m * m * t * b.x + 3 * m * t * t * c.x + t * t * t * d.x,
    m * m * m * a.y + 3 * m * m * t * b.y + 3 * m * t * t * c.y + t * t * t * d.y,
    m * m * m * a.z + 3 * m * m * t * b.z + 3 * m * t * t * c.z + t * t * t * d.z);
}

/* ---------- transitions ---------- */

function plsSmooth(x) { const t = plsClamp(x, 0, 1); return t * t * (3 - 2 * t); }

/**
 * The film's state, set by the conductor every frame: kind 'film' (the extraction, P from 0 = brain to
 * 1 = stage), 'fade' (reduced motion: a cross-fade with no travel, P the same way), or null (at rest).
 * The camera pose the film lands on is taken when a film starts: the stage's home pose when it starts
 * from the brain, wherever the reader had turned the stage when it starts from the stage.
 */
export function plsTransition(kind, P) {
  if (!pls.on) return;
  if (!kind) { if (pls.film) { pls.film = null; plsBrainCamRestore(); } return; }
  if (!pls.film || pls.film.kind !== kind) {
    const end = new THREE.Vector3();
    if (P > 0.5 && pls.cam) end.copy(pls.cam.position); else if (pls.frame) end.copy(pls.frame.home);
    pls.film = { kind, P, end };
  }
  pls.film.P = plsClamp(P, 0, 1);
}

export function plsResetView() {
  if (!pls.on || !pls.frame) return;
  pls.drag.back = { t: 0, from: pls.cam.position.clone() };
}

/* ---------- the brain's camera, borrowed during the film ---------- */

// While the film runs, the brain is drawn through the STAGE camera, so it recedes and turns with the
// camera's glide exactly as the lifting areas do (one world, one camera). The brain's own camera pose
// is put back right after the draw, every frame, so its controls and flights never notice.
function plsBrainCamBorrow(cam) {
  const bc = pls.sc.camera;
  if (!pls.brainCam) {
    pls.brainCam = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 40, view: null, near: 0.05, far: 100 };
  }
  const k = pls.brainCam;
  k.pos.copy(bc.position); k.quat.copy(bc.quaternion); k.fov = bc.fov; k.near = bc.near; k.far = bc.far;
  k.view = bc.view && bc.view.enabled ? { ox: bc.view.offsetX, oy: bc.view.offsetY, fw: bc.view.fullWidth, fh: bc.view.fullHeight, w: bc.view.width, h: bc.view.height } : null;
  k.held = true;
  bc.position.copy(cam.position); bc.quaternion.copy(cam.quaternion); bc.fov = cam.fov;
  if (cam.view && cam.view.enabled) bc.setViewOffset(cam.view.fullWidth, cam.view.fullHeight, cam.view.offsetX, cam.view.offsetY, cam.view.width, cam.view.height);
  bc.updateProjectionMatrix();
  bc.updateMatrixWorld(true);
}

function plsBrainCamRestore() {
  const k = pls.brainCam;
  if (!k || !k.held || !pls.sc || !pls.sc.camera) return;
  const bc = pls.sc.camera;
  bc.position.copy(k.pos); bc.quaternion.copy(k.quat); bc.fov = k.fov;
  if (k.view) bc.setViewOffset(k.view.fw, k.view.fh, k.view.ox, k.view.oy, k.view.w, k.view.h); else bc.clearViewOffset();
  bc.updateProjectionMatrix();
  bc.updateMatrixWorld(true);
  k.held = false;
}

/* ---------- per frame ---------- */

/** Pose everything for this frame (after plsNode/plsLink), then render. Call after the brain's camera moved. */
export function plsRender(dt) {
  if (!pls.on || !pls.frame || !pls.sc) return;
  const sc = pls.sc, renderer = sc.renderer, f = pls.frame, V = pls.v, FL = PLS_FILM;
  pls.time += dt;
  const film = pls.film;
  const isFilm = !!(film && film.kind === 'film');
  const isFade = !!(film && film.kind === 'fade');
  const P = film ? film.P : 1;
  const W = f.W, H = f.H;
  const cam = pls.cam;
  cam.aspect = W / H;
  // the camera glide (one continuous ease from the brain's own view to the stage view)
  const eCam = isFilm ? plsWin(P, FL.camA, FL.camB) : 1;
  // the veil: the stage's backdrop drawn over the brain. A light dim while the areas light up, then
  // the brain dissolves while it recedes. At rest it covers everything and the brain is not drawn.
  let veil = 1;
  if (isFilm) veil = FL.veilDim * plsWin(P, FL.veil[0], FL.veil[1]) + (1 - FL.veilDim) * plsWin(P, FL.veil[2], FL.veil[3]);
  else if (isFade) veil = P;

  // ---- camera
  const ctl = pls.controls;
  if (isFilm) {
    ctl.enabled = false;
    // live: the brain's camera now (it may still be settling) toward the pose the film lands on
    const bcam = sc.camera;
    const btgt = sc.controls ? sc.controls.target : f.bc;
    V.pos.copy(bcam.position).lerp(film.end, eCam);
    V.tgt.copy(btgt).lerp(f.C, eCam);
    cam.position.copy(V.pos); cam.up.set(0, 1, 0); cam.lookAt(V.tgt);
    cam.fov = bcam.fov + (f.fov - bcam.fov) * eCam;
    cam.setViewOffset(W, H, f.ox * eCam, f.oy * eCam, W, H);
    ctl.target.copy(V.tgt);
  } else {
    cam.fov = f.fov;
    cam.setViewOffset(W, H, f.ox, f.oy, W, H);
    ctl.enabled = !film;
    ctl.target.copy(f.C);
    // ease back home a little after the reader lets go (only if they do not drag again)
    const dg = pls.drag;
    if (!dg.active && !film) {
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
    if (!film) ctl.update();
  }
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();

  // ---- specimens
  const breath = pls.reduced ? 1 : 1 + 0.04 * Math.sin(pls.time * 2 * Math.PI * 0.12);
  const nSpec = Math.max(1, pls.specs.size);
  const stagger = nSpec > 1 ? Math.min(FL.stagger, 0.16 / (nSpec - 1)) : 0;
  let lastLand = 0;
  for (const [, s] of pls.specs) {
    const sh = s.sh, i = s.idx;
    const k = s.rw / Math.max(sh.radius, 1e-4);
    // this area's own beats (staggered by its order)
    let vis = 1, rel = 1, trv = 1, rot = 1, glow = 0, sock = 0, land = 1, over = 0;
    if (isFilm) {
      const a = FL.relA + stagger * i;
      vis = plsWin(P, FL.visA + 0.02 * i, FL.visB + 0.02 * i);
      rel = plsOutCubic(plsLin(P, a, a + FL.relLen));
      const tx = plsLin(P, FL.camA + stagger * i, FL.camB + stagger * i);
      trv = plsWin(tx, 0, 1);
      // the settle: a small overshoot along the way it came, damped back to rest
      const q = plsLin(tx, 0.6, 1);
      over = Math.sin(Math.PI * q) * (1 - q) * 2.2;
      land = tx;
      rot = plsSmooth(plsLin(P, a + 0.03, a + 0.55));
      glow = FL.glow * plsWin(P, 0.02, 0.18) * (1 - plsWin(P, a + 0.1, a + 0.45));
      sock = plsWin(P, a, a + 0.08) * (1 - plsWin(P, a + 0.18, a + 0.45));
      lastLand = Math.max(lastLand, FL.camB + stagger * i);
    }
    // an area joining or leaving the step between pages: the same road, a little of it
    const aw = s.away;
    if (aw > 0) {
      trv = Math.min(trv, 1 - aw); rel = Math.min(rel, 1 - plsSmooth(plsLin(aw, 0.75, 1))); rot = Math.min(rot, 1 - plsSmooth(aw));
      vis *= 1 - plsSmooth(plsLin(aw, 0.45, 0.95));
      glow = Math.max(glow, 0.55 * Math.sin(Math.PI * aw));
      land = Math.min(land, 1 - aw);
    }
    // where: from its true place, out along its own line, then on to the composition
    V.d.copy(sh.centre).addScaledVector(s.out, (f.bsz || 1) * 0.28 * rel);
    s.outer.position.copy(V.d).lerp(s.pos, trv).addScaledVector(f.F, over * 0.012 * f.D);
    s.outer.quaternion.identity().slerp(s.q, rot);
    const sc0 = 1 + (k - 1) * trv;
    s.outer.scale.setScalar(Math.max(1e-3, sc0 * (0.92 + 0.08 * Math.min(1, s.op * 1.5))));
    const op = s.op * vis * (isFade ? P : 1);
    s.outer.visible = op > 0.004;
    const m = s.mat;
    m.opacity = op;
    const uu = m.userData.u;
    if (s.off) { m.color.setHex(PLS_C.bodyOff); m.roughness = 0.9; uu.uRim.value = 0; uu.uGlow.value = 0; uu.uHatch.value = 1; uu.uFold.value = 0.5; if ('clearcoat' in m) m.clearcoat = 0.2; if ('sheen' in m) m.sheen = 0; }
    else {
      m.color.setHex(s.top < 1 ? 0x9a96a8 : PLS_C.body); m.roughness = 0.42;
      if ('clearcoat' in m) m.clearcoat = 0.6;
      if ('sheen' in m) m.sheen = 0.5;
      uu.uRim.value = 0.7 * s.top; uu.uHatch.value = 0; uu.uFold.value = 1;
      uu.uGlow.value = (0.03 + 0.05 * s.top) * breath + glow;
      // lit from within: the light runs from the usual faint pink toward a warm white as it swells
      uu.uGlowCol.value.setHex(PLS_C.glow).lerp(V.white, plsClamp(glow / FL.glow, 0, 1) * 0.7);
    }
    uu.uHatchPx.value = 9 * renderer.getPixelRatio();
    // light pool below: only once it has (nearly) landed
    s.pool.position.copy(s.outer.position).addScaledVector(f.Y, -s.rw * 1.3);
    s.pool.scale.setScalar(s.rw * 3.6);
    s.poolMat.uniforms.uA.value = (s.off ? 0.25 : 0.5) * op * plsSmooth(plsLin(land, 0.6, 1)) * s.top;
    // the socket outline at its true place
    const sa = sock * (1 - 0.6 * plsLin(veil, 0.5, 1)) * (s.off ? 0.4 : 1);
    s.sock.visible = sa > 0.004;
    s.sockMat.uniforms.uA.value = 0.55 * sa;
  }

  // ---- links: the curve between the two specimens' faces, lifted toward the viewer
  // the bundles draw themselves once the areas have (nearly) landed (the words follow in the conductor)
  const fibre = isFilm ? plsLin(P, Math.min(FL.fibre[0], Math.max(0.7, lastLand - 0.06)), FL.fibre[1]) : 1;
  renderer.getDrawingBufferSize(V.size);
  const px = renderer.getPixelRatio();
  for (const [, L] of pls.links) {
    const a = pls.specs.get(L.from), b = pls.specs.get(L.to);
    const u0 = L.mat.uniforms;
    if (!a || !b) { L.mesh.visible = false; continue; }
    const pa = a.outer.position, pb = b.outer.position;
    const dir = V.a.subVectors(pb, pa);
    const dist = Math.max(dir.length(), 1e-4);
    dir.multiplyScalar(1 / dist);
    const ra = a.sh.radius * a.outer.scale.x, rb = b.sh.radius * b.outer.scale.x;   // world radius now
    const P0 = u0.uP0.value.copy(pa).addScaledVector(dir, ra * 0.62);
    const P3 = u0.uP3.value.copy(pb).addScaledVector(dir, -rb * 0.62);
    const span = P0.distanceTo(P3);
    const side = V.b.crossVectors(f.F, dir).normalize();   // in the picture plane, across the link
    // a link the layout bends (a loop, a skip past a middle area, a two-way pair) bows by as much in
    // the picture plane, plus a little toward the viewer. The layout's bend is a quadratic control
    // offset (peak bend/2); both cubic handles offset by B peak at 0.75·B, so B = bend·2/3 matches it
    const bendW = L.bend * f.s * (2 / 3);
    const bow = V.c.copy(f.F).multiplyScalar(span * 0.16).addScaledVector(side, -bendW);
    u0.uP1.value.copy(P0).addScaledVector(dir, span * 0.3).add(bow);
    u0.uP2.value.copy(P3).addScaledVector(dir, -span * 0.3).add(bow);
    u0.uFwd.value.copy(f.F);
    // thread spacing: from the areas' size, never under about 2.3 CSS px (so the gaps stay dark)
    const sp = Math.max(f.s * (f.narrow ? 2.3 : 2.8), Math.min(a.rw, b.rw) * 0.026);
    u0.uSp.value = sp;
    L.half = (Math.max(u0.uCount.value, u0.uGhost.value, 1) * 0.5 + 1) * sp / f.s;
    u0.uArrowT.value = 0.86;
    u0.uArrowL.value = Math.max(f.s * 11, sp * Math.max(u0.uCount.value, 2) * 0.42);
    u0.uRes.value.copy(V.size); u0.uPx.value = px;
    u0.uHaloK.value = sc.bloomEnabled ? 0.08 : 0.14;
    u0.uFogNear.value = pls.scene.fog.near; u0.uFogFar.value = pls.scene.fog.far;
    // an end still travelling (joining or leaving the step) holds its bundle back
    const ends = Math.min(1 - plsSmooth(plsLin(a.away, 0, 0.35)), 1 - plsSmooth(plsLin(b.away, 0, 0.35)));
    const m = Math.min(fibre, ends);
    u0.uOp.value *= plsSmooth(plsLin(m, 0, 0.15)) * (isFade ? P : 1) * breath;
    u0.uReveal.value = Math.min(u0.uReveal.value, m);
    u0.uArrow.value = plsSmooth(plsLin(u0.uReveal.value, 0.85, 1));
    L.mesh.visible = u0.uOp.value > 0.004 && u0.uReveal.value > 0.002;
    // one signal: a pulse of light along the threads (no sprite: the threads carry their own halo)
    const head = L.head;
    const on = head >= 0 && head <= 1.15 && !pls.reduced;
    u0.uHead.value = on ? head : -1;
    u0.uSig.value = on ? 1 : 0;
  }

  // ---- backdrop, environment
  pls.bg.material.uniforms.uA.value = veil;
  if (!pls.lost && !pls.env) { try { pls.env = plsStudio(renderer); } catch (err) { pls.env = null; } }
  const envTex = pls.env ? pls.env.texture : sc.scene.environment;
  if (pls.scene.environment !== envTex) pls.scene.environment = envTex;

  // ---- render
  if (pls.lost) return;
  const brainOn = veil < 0.999;
  const tm = renderer.toneMapping, tx = renderer.toneMappingExposure;
  const plsTm = PLS_TONE === 'agx' ? THREE.AgXToneMapping : THREE.NeutralToneMapping;
  // during the film the brain is drawn through the stage camera; during the reduced-motion cross-fade
  // it stays where it is (no travel)
  if (brainOn && isFilm) plsBrainCamBorrow(cam);
  try {
    if (sc.bloomEnabled) {
      // one chain for brain and stage alike, so the glow never pops when the film starts or lands
      const c = plsComposer();
      c.passes[0].enabled = brainOn;
      c.passes[1].clear = !brainOn;
      c.passes[1].clearDepth = brainOn;
      const e = isFilm ? eCam : (isFade ? P : 1);
      pls.bloom.strength = PLS_BLOOM_BRAIN.strength + (PLS_BLOOM.strength - PLS_BLOOM_BRAIN.strength) * e;
      pls.bloom.radius = PLS_BLOOM_BRAIN.radius + (PLS_BLOOM.radius - PLS_BLOOM_BRAIN.radius) * e;
      pls.bloom.threshold = PLS_BLOOM_BRAIN.threshold + (PLS_BLOOM.threshold - PLS_BLOOM_BRAIN.threshold) * e;
      renderer.toneMapping = plsTm;
      renderer.toneMappingExposure = PLS_EXPOSURE;
      c.render(dt);
    } else {
      if (pls.composer) plsDropComposer();
      if (brainOn) {
        // the brain under the lifting areas: its own picture first, ours over it
        sc.render();
        renderer.toneMapping = plsTm; renderer.toneMappingExposure = PLS_EXPOSURE;
        const ac = renderer.autoClear;
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(pls.scene, cam);
        renderer.autoClear = ac;
      } else {
        renderer.toneMapping = plsTm; renderer.toneMappingExposure = PLS_EXPOSURE;
        renderer.render(pls.scene, cam);
      }
    }
  } finally {
    plsBrainCamRestore();
    renderer.toneMapping = tm;
    renderer.toneMappingExposure = tx;
  }
}

function plsComposer() {
  const renderer = pls.sc.renderer;
  const size = renderer.getSize(pls.v.size);
  const pr = renderer.getPixelRatio();
  const key = size.x + 'x' + size.y + '@' + pr;
  if (pls.composer && pls.composer.userData === key) return pls.composer;
  if (pls.composer) { pls.composer.setPixelRatio(pr); pls.composer.setSize(size.x, size.y); pls.composer.userData = key; return pls.composer; }
  // stencil: the brain's own x-ray of its patches marks pixels in it (scene.js), and it is drawn here too
  const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.round(size.x * pr)), Math.max(1, Math.round(size.y * pr)), { type: THREE.HalfFloatType, samples: pr >= 1.75 ? 2 : 4, stencilBuffer: true });
  const c = new EffectComposer(renderer, rt);
  c.addPass(new RenderPass(pls.sc.scene, pls.sc.camera));   // the brain (only while the film shows it)
  const stage = new RenderPass(pls.scene, pls.cam);
  c.addPass(stage);
  // the same resolution as the brain view's own bloom, so the first frame of the film matches it
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), PLS_BLOOM.strength, PLS_BLOOM.radius, PLS_BLOOM.threshold);
  c.addPass(bloom);
  c.addPass(new OutputPass());
  c.setPixelRatio(pr);
  c.setSize(size.x, size.y);
  c.userData = key;
  pls.composer = c; pls.bloom = bloom;
  return c;
}
