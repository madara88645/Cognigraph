// brain/scene.js — renderer, camera, lights, picking, highlight/lesion state, camera
// easing, quality gating, the surface/glass cortex and the pulse effect. Implements the
// Scene API in CONTRACTS.md. No top-level side effects: everything happens inside createScene().

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildBrain, regionColor, STRUCTURE_REST_EMISSIVE } from './geometry.js';
import { brainLoadAnatomy } from './anatomy.js';
import { CORTICAL_IDS } from './parcellation.js';

// Default pose: a lateral three-quarter of the LEFT hemisphere, 15 degrees above the
// horizontal, 22 degrees round towards the front. The left hemisphere is world +x (see the
// frame note in geometry.js), and looking at it from there puts the frontal pole on the
// viewer's LEFT and the cerebellum bottom-right — the standard lateral illustration.
//
// On a desktop-shaped window the brain has to fit in the GAP between the side panel (ends at
// x=352 at 1440x900) and the Explain card (starts at x=1028), so the rig sits 4.50 away and
// is panned along the camera's screen-RIGHT axis by BRAIN_HOME_PAN, which slides the brain
// LEFT until the frontal pole clears the panel. On narrow / portrait screens brainHomePose()
// drops that pan, backs off until the whole brain fits the WIDTH, and lifts the brain into the
// top half, which is what the bottom sheet leaves free.
const BRAIN_HOME_POS = [4.038, 0.992, 1.569];
const BRAIN_HOME_TARGET = [0.009, -0.17, -0.065];
const BRAIN_HOME_PAN = 0.064;
const BRAIN_HOVER_HZ = 30;

// Deep structures are lit, not self-lit, until you touch them. Selection adds a modest
// self-light in the highlight colour; the crisp outline and the see-through pass (below) do
// the rest, so nothing has to glow into a bloom halo to be readable.
const BRAIN_EMISSIVE_REST = STRUCTURE_REST_EMISSIVE;   // 0.04
const BRAIN_EMISSIVE_GAIN = 0.55;                      // added at highlight weight 1

/* ------------------------------------------------------------- image pipeline */
// Neutral (Khronos PBR Neutral) rather than AgX: it keeps the region and family hues where
// they were authored, where AgX pulls saturated violet and red towards pastel. Exposure 1.0
// is the prototype's value; the art-director's 0.85-1.2 range is for a real GPU.
const BRAIN_EXPOSURE = 1.0;
// Image-based light from three's RoomEnvironment through PMREM. This is what gives a matte
// surface soft shading in every direction; without it a fold that faces away from the key is
// flat black.
const BRAIN_ENV_INTENSITY = 0.42;
// Bloom only for things that are actually bright: pulses, additive overlays, a selection's
// self-light. Lit tissue tops out under the threshold.
const BRAIN_BLOOM_STRENGTH = 0.35;
const BRAIN_BLOOM_RADIUS = 0.40;
const BRAIN_BLOOM_THRESHOLD = 0.85;
const BRAIN_MSAA_SAMPLES = 4;

/* ------------------------------------------------------------------ the backdrop */
// A very soft radial vignette — deep navy where the brain is, near-black at the corners —
// costs one screen-space quad and gives the brain both a ground and an edge.
const BRAIN_BG_STOPS = [
  [0.00, '#181d33'],
  [0.34, '#121523'],   // the centre colour the brief asks for
  [0.70, '#0d0f17'],
  [1.00, '#0a0b0f'],   // the old flat clear colour, now only at the corners
];
const BRAIN_BG_EDGE = 0x0a0b0f;
// Ground glow: a wide, very dim disc lying under the brain. Additive and low enough that
// you read it as "the object is standing on something", not as a light source.
const BRAIN_GLOW_COLOR = 0x2b3862;
const BRAIN_GLOW_OPACITY = 0.12;

/* -------------------------------------------------------------- depth & idle motion */
// How much a structure at the FAR side of the brain recedes compared with one at the near
// side (only matters in glass view, where the deep structures are visible at all).
const BRAIN_DEPTH_CUE = 0.30;
const BRAIN_DEPTH_TINT = 0x2a3252;
const BRAIN_DEPTH_HALF = 0.85;

const BRAIN_IDLE_DELAY = 4.0;                        // seconds of stillness before the drift
const BRAIN_IDLE_SPEED = 4 * Math.PI / 180;          // 4 degrees per second
const BRAIN_IDLE_RAMP = 1.6;                         // seconds to reach that speed
const BRAIN_PULSE_HZ = 0.55;                         // selection breathing, ~1.8 s period
const BRAIN_PULSE_AMP = 0.10;                        // +/- 10 %

/* ---------------------------------------------------------------- surface & glass */
// The cortex has two looks. SURFACE (default): an opaque, matte specimen with the fold
// pattern baked in as shading. GLASS: a fresnel-edged shell, almost clear face-on and dense
// at grazing angles, with the deep structures opaque and in colour inside it. Glass turns on
// by itself while anything deep is highlighted, lesioned or pulsing (see brainWantsGlass),
// and stays on BRAIN_GLASS_HOLD seconds after the last such thing so a Pathways step change
// does not flash the surface back in between.
const BRAIN_GLASS_HOLD = 1.2;
const BRAIN_GLASS_RATE = 5.5;                        // 1/s, the ease of the cross-fade
const BRAIN_GLASS_COLOR = 0xbcd0ff;
// The cortical selection's look (see the cortex shader): coloured fill, crisp edge, and
// the rest of the cortex greyed while a region is in focus.
const BRAIN_FOCUS_GREY = 0.70;
const BRAIN_HATCH_PX = 9;                            // CSS px between lesion hatch lines
const BRAIN_LESION_GREY = 0x5a5f6e;
const BRAIN_LESION_INK = 0xc2475a;
// Every structure except the cerebellum lies under the cortex and needs glass to be seen.
const BRAIN_SURFACE_STRUCTURES = ['cerebellum'];
// Mean medial-wall weight above which a cortical patch counts as hidden (needs glass to be seen).
const BRAIN_MEDIAL_PATCH = 0.5;

function brainEaseOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function brainEaseInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
function brainClamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
/** smoothstep, JS side (geometry.js has its own; the bundle shares one scope). */
function brainStep01(e0, e1, x) {
  const t = brainClamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/**
 * Radial gradient painted into a canvas and used as scene.background. A texture background
 * is drawn as a full-screen quad with uv 0..1, so a square texture stretches to the
 * viewport and the vignette comes out as an ellipse.
 */
function brainMakeBackdrop(size = 512) {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = BRAIN_BG_STOPS[BRAIN_BG_STOPS.length - 1][1];
  ctx.fillRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.02, size * 0.5, size * 0.5, size * 0.68);
  for (const [stop, hex] of BRAIN_BG_STOPS) g.addColorStop(stop, hex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;   // it is authored in sRGB; without this it renders washed out
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

/** Soft round falloff, alpha only: the ground glow's texture. */
function brainMakeGlowTexture(size = 256) {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 0, size * 0.5, size * 0.5, size * 0.5);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.42)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.09)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

/**
 * Outline for a deep structure: the mesh's own geometry pushed out along its normals and
 * drawn back faces only (an inverted hull). Crisp at any zoom, no post-processing pass.
 */
function brainHullMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xffffff) }, uThick: { value: 0.012 } },
    vertexShader: [
      'uniform float uThick;',
      'void main() {',
      '  vec3 p = position + normalize(normal) * uThick;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor;',
      'void main() {',
      '  gl_FragColor = vec4(uColor, 1.0);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    side: THREE.BackSide,
  });
}

/**
 * "Seen-through" pass for a selected deep structure: a fresnel silhouette drawn where it is
 * hidden, so a thalamus behind the striatum (or under the opaque surface) is still traceable.
 * renderOrder 0.5 puts it in the transparent list BEFORE the glass shell's depth pre-pass, so
 * it is tested against the opaque scene only.
 */
function brainXrayMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xffffff) }, uAlpha: { value: 0 } },
    vertexShader: [
      'varying vec3 vN; varying vec3 vV;',
      'void main() {',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);',
      '  gl_Position = projectionMatrix * mv;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor; uniform float uAlpha;',
      'varying vec3 vN; varying vec3 vV;',
      'void main() {',
      '  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6);',
      '  gl_FragColor = vec4(uColor, uAlpha * (0.18 + 0.82 * f));',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    // GreaterDepth: drawn only where something nearer already covers the structure, so the
    // visible part keeps its own clean colour and only the hidden part shows as a silhouette.
    transparent: true, depthTest: true, depthFunc: THREE.GreaterDepth, depthWrite: false,
  });
}

export async function createScene(canvas, opts = {}) {
  /* ------------------------------------------------------------------ renderer */
  // antialias covers the direct (no bloom) path; the bloom path gets its own multisampled
  // target in brainEnsureComposer, because EffectComposer's default target has samples: 0
  // and that is where the edges used to lose their antialiasing.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  const maxDpr = 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setClearColor(BRAIN_BG_EDGE, 1);
  renderer.shadowMap.enabled = false;                       // never: the baked fold shade does that job
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = BRAIN_EXPOSURE;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const backdrop = brainMakeBackdrop();
  scene.background = backdrop;                              // soft navy vignette, not a flat black
  scene.environmentIntensity = BRAIN_ENV_INTENSITY;
  // No fog: an opaque specimen has nothing behind it to fade into, and fog only greys it.
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 100);
  camera.position.set(BRAIN_HOME_POS[0], BRAIN_HOME_POS[1], BRAIN_HOME_POS[2]);
  scene.add(camera);   // the key and rim lights ride on the camera (below)

  let envTarget = null;
  /** RoomEnvironment through PMREM. Called at start-up and again after a context restore. */
  function brainMakeEnvironment() {
    const pm = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    envTarget = pm.fromScene(room, 0.04);
    scene.environment = envTarget.texture;
    if (typeof room.dispose === 'function') room.dispose();
    pm.dispose();
  }
  brainMakeEnvironment();

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.rotateSpeed = 0.75;
  controls.minDistance = 1.3;
  controls.maxDistance = 12;
  controls.target.set(BRAIN_HOME_TARGET[0], BRAIN_HOME_TARGET[1], BRAIN_HOME_TARGET[2]);

  /* -------------------------------------------------------------------- lights */
  // Image-based light does the fill. On top of it: one warm key, up and to the right of the
  // viewer, and one cool rim from behind-left that draws the silhouette. Both are children
  // of the camera, so the brain is lit the same way from every side you orbit to, which is
  // what a specimen photograph does. No hemisphere light: it is flat ambient, and ambient is
  // what fills the grooves in.
  const key = new THREE.DirectionalLight(0xfff1e6, 2.1); key.position.set(2.6, 3.4, 2.2); camera.add(key);
  const rim = new THREE.DirectionalLight(0x9fb6ff, 1.25); rim.position.set(-3.6, 1.8, -9.0); camera.add(rim);

  /* ---------------------------------------------------------------- ground glow */
  const glowTex = brainMakeGlowTexture();
  const groundGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: glowTex, color: BRAIN_GLOW_COLOR, transparent: true, opacity: BRAIN_GLOW_OPACITY,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
  groundGlow.rotation.x = -Math.PI / 2;
  groundGlow.position.set(0, -1.62, -0.15);
  groundGlow.scale.set(4.6, 2.3, 1);
  groundGlow.renderOrder = -1;
  groundGlow.name = 'ground-glow';
  scene.add(groundGlow);

  /* ---------------------------------------------------------------- the brain */
  // The anatomical (atlas-derived) brain when its asset loads; the procedural one otherwise.
  // Both descriptors have the same shape, so everything below is the same code path.
  const brain = (await brainLoadAnatomy(renderer, opts)) || buildBrain();
  const anatomy = brain.anatomy === 'atlas' ? 'atlas' : 'procedural';
  scene.add(brain.group);
  const overlays = new THREE.Group(); overlays.name = 'overlays'; scene.add(overlays);
  const hemiMeshes = brain.hemispheres.map((h) => h.mesh);
  const deepIds = new Set(brain.structureIds.filter((id) => !BRAIN_SURFACE_STRUCTURES.includes(id)));
  // A cortical patch that lies on the MEDIAL wall (the ACC) is hidden by the other hemisphere
  // from every outside view, so it gets the glass treatment too.
  for (const h of brain.hemispheres) {
    const med = h.geometry.attributes.medial;
    if (!med) continue;
    for (const [id, list] of h.patchVerts) {
      let sum = 0;
      for (let k = 0; k < list.length; k++) sum += med.getX(list[k]);
      if (list.length && sum / list.length > BRAIN_MEDIAL_PATCH) deepIds.add(id);
    }
  }

  // Depth pre-pass for the glass shell: the shell's own nearest layer writes depth first, so
  // the blended pass draws ONE layer of glass instead of every fold stacked behind it. It is
  // flagged transparent only so that it sorts into the transparent list: after the opaque
  // deep structures (which therefore still show through) and after the brainstem's own
  // see-through pass (renderOrder 0), before the shell (renderOrder 2).
  const prepassMat = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, depthWrite: true });
  const prepasses = hemiMeshes.map((m) => {
    const p = new THREE.Mesh(m.geometry, prepassMat);
    p.name = m.name + '-depth';
    p.renderOrder = 1;
    p.visible = false;
    p.raycast = () => {};
    m.add(p);
    return p;
  });

  // Hidden part of a highlighted cortical patch, seen through the glass shell. A patch on the
  // medial wall (the ACC) faces the other hemisphere, so in glass mode the nearest glass layer
  // (pre-pass depth) covers it. GreaterDepth draws only where something nearer covers the patch,
  // so the visible part is not drawn twice. Off on the surface style (uAlpha follows the glass).
  const brainPatchXrayMat = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 } },
    vertexShader: [
      'attribute float highlight; attribute vec3 hlColor; attribute vec4 tint;',
      'varying float vHi; varying vec3 vHlCol; varying float vIn;',
      'void main() {',
      '  vHi = highlight; vHlCol = hlColor; vIn = tint.a;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform float uAlpha;',
      'varying float vHi; varying vec3 vHlCol; varying float vIn;',
      'void main() {',
      '  if (vHi < 0.02 || vIn < 0.10) discard;',
      '  vec3 c = mix(vHlCol / max(vHi, 1e-4), vec3(1.0), 0.2);',
      '  gl_FragColor = vec4(c, uAlpha * 0.55 * clamp(vHi * 1.8, 0.0, 1.0));',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: true, depthTest: true, depthFunc: THREE.GreaterDepth, depthWrite: false,
  });
  const patchXrays = hemiMeshes.map((m) => {
    const x = new THREE.Mesh(m.geometry, brainPatchXrayMat);
    x.name = m.name + '-patch-xray';
    x.renderOrder = 3;
    x.visible = false;
    x.raycast = () => {};
    m.add(x);
    return x;
  });

  /* ------------------------------------- cortex shader: shade, tint, select, lesion, glass */
  let cortexShader = null;
  const hatchPx = { value: BRAIN_HATCH_PX * renderer.getPixelRatio() };
  const cortexUniforms = {
    uRim: { value: 0.12 },                                     // a cool edge, not a glow
    uRimColor: { value: new THREE.Color(0x8fa6ff) },
    // At rest the thirteen patches are only a hint; colour appears on selection.
    uTintMix: { value: 0.10 },
    uSulcusAO: { value: 0.70 },                                // how dark a groove floor gets
    uMedialFade: { value: 0.0 },                               // glass only (set per frame)
    uHiPulse: { value: 0.0 },                                  // selection breathing, set per frame
    uFocus: { value: 0.0 },                                    // 1 while a region is selected
    uGlass: { value: 0.0 },                                    // 0 surface .. 1 glass
    uFade: { value: 1.0 },                                     // whole-shell alpha (slider below 0.4)
    uGlassColor: { value: new THREE.Color(BRAIN_GLASS_COLOR) },
    uLesGrey: { value: new THREE.Color(BRAIN_LESION_GREY) },
    uLesInk: { value: new THREE.Color(BRAIN_LESION_INK) },
    uHatch: hatchPx,
  };
  brain.cortexMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, cortexUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', [
        '#include <common>',
        'attribute float highlight;',
        'attribute float lesion;',
        'attribute float medial;',
        'attribute float depth;',
        'attribute float curv;',
        'attribute vec3 hlColor;',
        'attribute vec4 tint;',
        'varying float vHi;',
        'varying float vLes;',
        'varying float vMed;',
        'varying float vDep;',
        'varying float vCurv;',
        'varying vec3 vHlCol;',
        'varying vec4 vTint;',
      ].join('\n'))
      .replace('#include <begin_vertex>', [
        '#include <begin_vertex>',
        'vHi = highlight; vLes = lesion; vHlCol = hlColor; vTint = tint; vMed = medial; vDep = depth; vCurv = curv;',
      ].join('\n'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'uniform float uRim;',
        'uniform vec3 uRimColor;',
        'uniform float uTintMix;',
        'uniform float uSulcusAO;',
        'uniform float uMedialFade;',
        'uniform float uHiPulse;',
        'uniform float uFocus;',
        'uniform float uGlass;',
        'uniform float uFade;',
        'uniform vec3 uGlassColor;',
        'uniform vec3 uLesGrey;',
        'uniform vec3 uLesInk;',
        'uniform float uHatch;',
        'varying float vHi;',
        'varying float vLes;',
        'varying float vMed;',
        'varying float vDep;',
        'varying float vCurv;',
        'varying vec3 vHlCol;',
        'varying vec4 vTint;',
      ].join('\n'))
      .replace('#include <emissivemap_fragment>', [
        '#include <emissivemap_fragment>',
        // --- patch geometry: a crisp, antialiased boundary --------------------------------
        // vTint.a is the patch-interior field (0 at the cone edge, 1 a third of the way in).
        // Thresholding it with its own screen-space derivative gives an edge one pixel wide
        // at any zoom, instead of a feathered blob that stair-steps along triangle edges.
        'float bFw = max(fwidth(vTint.a), 1e-4);',
        'float bD = (vTint.a - 0.10) / bFw;',
        'float bFill = clamp(bD + 0.5, 0.0, 1.0);',
        'float bEdge = 1.0 - clamp(abs(bD) - 0.6, 0.0, 1.0);',
        // highlight weight; hlColor is written premultiplied by it, so this division gives
        // the exact colour even across the triangles that straddle the patch edge
        'float bW = clamp(vHi * 1.8, 0.0, 1.0);',
        'vec3 bHlCol = vHlCol / max(vHi, 1e-4);',
        'float bHi = bW * bFill;',
        'float bLw = clamp(vLes * 1.8, 0.0, 1.0);',
        'float bLes = bLw * bFill;',
        // --- resting tint: a hint, gone while something else is in focus ------------------
        'diffuseColor.rgb = mix(diffuseColor.rgb, vTint.rgb, uTintMix * vTint.a * (1.0 - uFocus));',
        // --- baked fold shading ------------------------------------------------------------
        // Groove floors dark and cool, crowns lifted and warm, convex ridges a touch brighter.
        // bSul: 1 on a sulcal floor, 0 on a crown, from the depth baked off the final mesh
        // (geometry.js brainBakeCurvature), so the shade follows the actual folds.
        'float bSul = 1.0 - smoothstep(0.15, 0.85, vDep);',
        'float bCv = smoothstep(0.25, 0.75, vCurv);',
        'float bAo = mix(1.06, 1.0 - uSulcusAO, bSul) * mix(0.82, 1.06, bCv);',
        'vec3 bTone = mix(vec3(1.03, 1.0, 0.965), vec3(0.80, 0.87, 1.10), bSul);',
        'diffuseColor.rgb *= bAo * bTone;',
        // --- focus: the rest of the cortex goes grey while a region is selected ------------
        'float bLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
        'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(bLum) * 0.82, uFocus * (1.0 - bHi) * ' + BRAIN_FOCUS_GREY.toFixed(2) + ');',
        // --- selection: a clean coloured fill that still shows the folds -------------------
        'float bPulse = 1.0 + uHiPulse * smoothstep(0.55, 1.0, bHi);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, bHlCol * mix(1.0, 0.45, bSul), bHi * 0.90);',
        'totalEmissiveRadiance += bHlCol * (bHi * 0.10 * bPulse);',
        'totalEmissiveRadiance += mix(bHlCol, vec3(1.0), 0.55) * (bEdge * bW * 0.85);',
        // --- lesion: grey + diagonal screen-space hatching + an ink outline ----------------
        // colour-blind safe: it reads by luminance and texture, not by hue
        'float bHatch = step(0.62, fract((gl_FragCoord.x + gl_FragCoord.y) / uHatch));',
        'vec3 bLesCol = mix(uLesGrey * mix(1.0, 0.55, bSul), uLesInk, bHatch * 0.85);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, bLesCol, bLes);',
        'totalEmissiveRadiance += uLesInk * (bEdge * bLw * 0.9 * (1.0 - bW));',
        // --- fresnel rim: a cool edge that separates the silhouette from the page ----------
        'float bFres = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 3.0);',
        'totalEmissiveRadiance += uRimColor * (uRim * bFres) * (1.0 - 0.8 * bSul) * (1.0 - bLes);',
      ].join('\n'))
      .replace('#include <opaque_fragment>', [
        '#include <opaque_fragment>',
        // --- glass: a fresnel shell, nearly clear face-on, dense at grazing angles ---------
        'float gNv = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);',
        'float gF = pow(1.0 - gNv, 2.2);',
        'float gA = 0.035 + 0.80 * gF + 0.18 * bSul;',
        'gA *= 1.0 - uMedialFade * vMed;',
        'vec3 gCol = uGlassColor * (0.42 + 0.95 * gF);',
        'gCol = mix(gCol, bHlCol, bHi * 0.9); gA = max(gA, bHi * 0.72);',
        'gCol = mix(gCol, bLesCol, bLes); gA = max(gA, bLes * 0.6);',
        'gl_FragColor.rgb = mix(gl_FragColor.rgb, gCol, uGlass);',
        'gl_FragColor.a = clamp(mix(1.0, gA, uGlass) * uFade, 0.0, 1.0);',
      ].join('\n'));
    cortexShader = shader;
  };

  /* ----------------------------------------- deep-structure outline, x-ray and hatching */
  const structFx = new Map();   // id -> { hullMat, xrayMat, hulls[], xrays[], les }
  for (const [id, s] of brain.structures) {
    const fx = { hullMat: brainHullMaterial(), xrayMat: brainXrayMaterial(), hulls: [], xrays: [], les: { value: 0 } };
    for (const m of s.meshes) {
      const hull = new THREE.Mesh(m.geometry, fx.hullMat);
      hull.name = m.name + '-outline'; hull.visible = false; hull.raycast = () => {};
      m.add(hull); fx.hulls.push(hull);
      const xr = new THREE.Mesh(m.geometry, fx.xrayMat);
      xr.name = m.name + '-xray'; xr.visible = false; xr.renderOrder = 0.5; xr.raycast = () => {};
      m.add(xr); fx.xrays.push(xr);
    }
    const les = fx.les;
    s.material.onBeforeCompile = (shader) => {
      shader.uniforms.uLes = les;
      shader.uniforms.uHatch = hatchPx;
      shader.uniforms.uLesInk = cortexUniforms.uLesInk;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uLes;\nuniform float uHatch;\nuniform vec3 uLesInk;')
        .replace('#include <emissivemap_fragment>', [
          '#include <emissivemap_fragment>',
          'float sHatch = step(0.62, fract((gl_FragCoord.x + gl_FragCoord.y) / uHatch));',
          'diffuseColor.rgb = mix(diffuseColor.rgb, uLesInk, sHatch * uLes * 0.85);',
        ].join('\n'));
    };
    s.material.needsUpdate = true;
    structFx.set(id, fx);
  }

  /* ---------------------------------------------------------------- centroids */
  // `centroids` is the both-sides mean (used for the depth cue and as the "has" check).
  // `sideCentroids` keeps each side apart, so a1 or the amygdala can resolve to a real place
  // on one hemisphere instead of to the midline between the two.
  const centroids = new Map();
  const sideCentroids = new Map();   // id -> { left?: Vector3, right?: Vector3 }
  brain.group.updateMatrixWorld(true);
  {
    const v = new THREE.Vector3();
    const add = (acc, key, p) => { const a = acc[key] || (acc[key] = { sum: new THREE.Vector3(), n: 0 }); a.sum.add(p); a.n++; };
    const finish = (id, acc) => {
      const sides = {};
      let all = null, n = 0;
      for (const k of Object.keys(acc)) {
        const c = acc[k].sum.clone().multiplyScalar(1 / acc[k].n);
        if (k !== 'mid') sides[k] = c;
        all = all ? all.add(acc[k].sum) : acc[k].sum.clone();
        n += acc[k].n;
      }
      if (!all) return;
      centroids.set(id, all.multiplyScalar(1 / n));
      if (sides.left && sides.right) sideCentroids.set(id, sides);
    };
    for (const id of CORTICAL_IDS) {
      const acc = {};
      for (const h of brain.hemispheres) {
        const c = h.patchCentroid.get(id);
        if (!c) continue;
        v.copy(c); h.mesh.localToWorld(v);
        add(acc, h.side, v);
      }
      finish(id, acc);
    }
    for (const [id, s] of brain.structures) {
      const acc = {};
      for (const m of s.meshes) {
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        v.copy(m.geometry.boundingSphere.center); m.localToWorld(v);
        // +x is the subject's LEFT (see geometry.js)
        add(acc, v.x > 0.02 ? 'left' : (v.x < -0.02 ? 'right' : 'mid'), v);
      }
      finish(id, acc);
    }
  }
  const regionIds = CORTICAL_IDS.concat(brain.structureIds);

  /* -------------------------------------------------------------- depth cue state */
  const brainBounds = new THREE.Box3().setFromObject(brain.group);
  const brainCentre = brainBounds.getCenter(new THREE.Vector3());
  const structDepth = new Map();          // id -> 0 (nearest the camera) .. 1 (far side)
  const brainDepthTint = new THREE.Color(BRAIN_DEPTH_TINT);
  const tmpVec = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const lastDepthCam = new THREE.Vector3(1e9, 0, 0);
  let depthDirty = true;

  /**
   * Recompute each structure's depth along the view axis. Returns true when anything moved,
   * which is the signal to rewrite the structure materials.
   */
  function brainUpdateDepth() {
    if (!depthDirty && camera.position.distanceToSquared(lastDepthCam) < 1e-8) return false;
    lastDepthCam.copy(camera.position);
    depthDirty = false;
    camera.getWorldDirection(tmpFwd);
    for (const id of brain.structureIds) {
      const c = centroids.get(id);
      if (!c) { structDepth.set(id, 0.5); continue; }
      tmpVec.copy(c).sub(brainCentre);
      structDepth.set(id, brainClamp01(0.5 + tmpVec.dot(tmpFwd) / (2 * BRAIN_DEPTH_HALF)));
    }
    return true;
  }

  /* ------------------------------------------- animation clock, pulse and idle drift */
  let sceneTime = 0;
  let pulsePhase = 0;
  let idleRotate = true;          // scene.setIdleRotate(); Pathways turns it off while playing
  let lastInteractAt = 0;
  let idleRamp = 0;
  let atHome = true;              // camera untouched since the last home pose: re-fit on resize
  const brainUpAxis = new THREE.Vector3(0, 1, 0);
  const idleOffset = new THREE.Vector3();
  function brainNoteInteraction() { lastInteractAt = sceneTime; idleRamp = 0; }

  /* ------------------------------------------------- highlight / lesion state */
  const hlState = new Map();   // id -> { cur, target, color, dirty }
  const lesState = new Map();  // id -> { cur, target }
  const dirtyGeos = new Set();
  const touchedIds = new Set();
  const BRAIN_GREY = new THREE.Color(0x555b6a);
  const lesGrey = new THREE.Color(BRAIN_LESION_GREY);
  const lesInk = new THREE.Color(BRAIN_LESION_INK);
  const focusGrey = new THREE.Color(0x6a6f7c);
  const white = new THREE.Color(0xffffff);
  const tmpColor = new THREE.Color();
  let focusAmt = 0;            // smoothed: 1 while some region is selected (weight >= 0.9)

  function stateFor(map, id, make) {
    let s = map.get(id);
    if (!s) { s = make(); map.set(id, s); }
    return s;
  }
  function hlFor(id) { return stateFor(hlState, id, () => ({ cur: 0, target: 0, color: new THREE.Color(0xa98ef2), dirty: true })); }
  function lesFor(id) { return stateFor(lesState, id, () => ({ cur: 0, target: 0 })); }

  function brainWritePatch(id) {
    const hl = hlState.get(id), les = lesState.get(id);
    const w = hl ? hl.cur : 0, lw = les ? les.cur : 0;
    const col = hl ? hl.color : BRAIN_GREY;
    for (const h of brain.hemispheres) {
      const list = h.patchVerts.get(id);
      if (!list || !list.length) continue;
      const a = h.geometry.attributes;
      const hi = a.highlight.array, le = a.lesion.array, hc = a.hlColor.array;
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        hi[i] = w; le[i] = lw;
        // premultiplied by the weight: the shader divides it back out (exact colour at the edge)
        hc[i * 3] = col.r * w; hc[i * 3 + 1] = col.g * w; hc[i * 3 + 2] = col.b * w;
      }
      dirtyGeos.add(h.geometry);
    }
  }

  function brainWriteStructure(id) {
    const s = brain.structures.get(id);
    if (!s) return;
    const fx = structFx.get(id);
    const hl = hlState.get(id), les = lesState.get(id);
    const w = hl ? hl.cur : 0, lw = les ? les.cur : 0;
    const base = tmpColor.setHex(s.baseColor);
    const mat = s.material;
    mat.color.copy(base);
    // selection keeps the structure's own identity and leans it towards the highlight colour
    if (hl) mat.color.lerp(hl.color, 0.6 * Math.min(1, w));
    // others step back while one region is in focus
    const dim = focusAmt * (1 - Math.min(1, w * 1.5)) * 0.55;
    if (dim > 0.001) mat.color.lerp(focusGrey, dim);
    mat.color.lerp(lesGrey, lw);
    mat.emissive.copy(base);
    if (hl) mat.emissive.lerp(hl.color, Math.min(1, w));
    // Depth cue (glass view): a structure on the far side recedes towards the backdrop navy.
    // Off for whatever is selected, as the cortex slider opens, and under a lesion.
    const veil = Math.min(1, brain.cortexMaterial.opacity / 0.5);
    const cue = BRAIN_DEPTH_CUE * (structDepth.get(id) || 0) * veil * (1 - w) * (1 - lw);
    if (cue > 0.001) mat.color.lerp(brainDepthTint, cue);
    const pulse = 1 + pulsePhase * brainStep01(0.55, 1.0, w);
    mat.emissiveIntensity = (BRAIN_EMISSIVE_REST + BRAIN_EMISSIVE_GAIN * w)
      * pulse * (1 - 0.92 * lw) * (1 - 0.5 * cue);
    if (fx) {
      fx.les.value = lw;
      const showHull = w > 0.02 || lw > 0.02;
      if (lw > w) fx.hullMat.uniforms.uColor.value.copy(lesInk);
      else if (hl) fx.hullMat.uniforms.uColor.value.copy(hl.color).lerp(white, 0.55);
      for (const h of fx.hulls) h.visible = showHull;
      const xa = 0.75 * brainStep01(0.3, 1.0, w) * (1 - lw);
      if (hl) fx.xrayMat.uniforms.uColor.value.copy(hl.color).lerp(white, 0.25);
      fx.xrayMat.uniforms.uAlpha.value = xa;
      for (const x of fx.xrays) x.visible = xa > 0.01;
    }
  }

  function brainWrite(id) {
    if (brain.structures.has(id)) brainWriteStructure(id); else brainWritePatch(id);
  }

  /* -------------------------------------------------------- surface / glass state */
  let cortexStyle = 'auto';   // 'auto' | 'surface' | 'glass'
  let cortexOpacity = 1;
  let glassAmt = 0;           // smoothed 0..1
  let glassHold = 0;          // seconds left before auto-glass lets go
  let shellTransparent = null;

  /** Does anything on screen need to be seen THROUGH the cortex right now? */
  function brainWantsGlass() {
    if (cortexStyle === 'glass') return true;
    if (cortexStyle === 'surface') return false;
    for (const id of deepIds) {
      const h = hlState.get(id); if (h && h.target > 0.05) return true;
      const l = lesState.get(id); if (l && l.target > 0.5) return true;
    }
    for (const p of pulses) if (p.deep) return true;
    return false;
  }

  /** Effective glass amount: the automatic/forced style, or the slider pulled below 1. */
  function brainGlassLevel() {
    return Math.max(glassAmt, brainClamp01((1 - cortexOpacity) / 0.6));
  }

  function brainApplyShell() {
    const g = brainGlassLevel();
    const fade = cortexOpacity >= 0.4 ? 1 : cortexOpacity / 0.4;
    cortexUniforms.uGlass.value = g;
    cortexUniforms.uFade.value = fade;
    cortexUniforms.uMedialFade.value = 0.6 * g;
    const transparent = g > 0.003 || fade < 0.999;
    const m = brain.cortexMaterial;
    if (transparent !== shellTransparent) {
      shellTransparent = transparent;
      m.transparent = transparent;
      m.depthWrite = !transparent;
      m.needsUpdate = true;
    }
    for (const p of prepasses) p.visible = transparent && fade > 0.5;
    brainPatchXrayMat.uniforms.uAlpha.value = g * fade;
    for (const x of patchXrays) x.visible = g > 0.05 && fade > 0.5;
    // The brainstem goes see-through with the shell, so VTA, SN, LC and raphe inside it show.
    const sm = brain.brainstemMesh.material;
    const stemClear = g > 0.003;
    sm.opacity = 1 - 0.72 * g;
    if (sm.transparent !== stemClear) { sm.transparent = stemClear; sm.depthWrite = !stemClear; sm.needsUpdate = true; }
  }

  /* ------------------------------------------------------------------ picking */
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pickCb = null, hoverCb = null;
  let hovered = null;
  let pendingHover = null, lastHoverAt = 0;

  function brainCortexHitId(hit) {
    const attr = hit.object.geometry.attributes.regionId;
    const f = hit.face;
    const a = attr.getX(f.a), b = attr.getX(f.b), c = attr.getX(f.c);
    const idx = (a === b || a === c) ? a : (b === c ? b : a);   // majority vote
    return idx >= 0 ? CORTICAL_IDS[idx] : null;                 // lobe fallback → null
  }

  function brainPickAt(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(brain.pickables, false);
    const shellOn = brain.cortexMaterial.opacity >= 0.03 && hemiMeshes.some((m) => m.visible);
    const hh = shellOn ? raycaster.intersectObjects(hemiMeshes, false) : [];
    const cortexHit = hh.length && hh[0].face ? hh[0] : null;
    // An opaque surface hides what is under it, so the NEAREST hit wins. Through glass the
    // deep structures are what you are pointing at, so they win.
    const solid = brainGlassLevel() < 0.5 && cortexOpacity > 0.5;
    if (hits.length && (!solid || !cortexHit || hits[0].distance <= cortexHit.distance)) {
      return hits[0].object.userData.regionId || null;
    }
    return cortexHit ? brainCortexHitId(cortexHit) : null;
  }

  let downAt = null;
  canvas.addEventListener('pointerdown', (e) => { brainNoteInteraction(); downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('wheel', () => { brainNoteInteraction(); atHome = false; }, { passive: true });
  canvas.addEventListener('pointerup', (e) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > 5) return;                                     // a drag, not a click
    if (pickCb) pickCb(brainPickAt(e.clientX, e.clientY), { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('pointermove', (e) => { brainNoteInteraction(); pendingHover = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerleave', () => {
    pendingHover = null;
    if (hovered !== null) { hovered = null; if (hoverCb) hoverCb(null, { x: 0, y: 0 }); }
  });

  /* ---------------------------------------------------------- camera easing */
  let fly = null;
  // 'start' only, never 'change': 'change' also fires for the camera moves this file makes
  // itself, so listening to it would let the idle drift keep resetting its own timer.
  controls.addEventListener('start', () => { fly = null; brainNoteInteraction(); atHome = false; });

  function brainStartFly(toPos, toTarget, duration, ease) {
    fly = {
      t: 0, duration: Math.max(0.05, duration), ease: ease === 'inOutCubic' ? 'inOutCubic' : 'outCubic',
      fromPos: camera.position.clone(), toPos,
      fromTgt: controls.target.clone(), toTgt: toTarget,
    };
  }

  /**
   * The home pose for a given aspect ratio. Wide windows get the hand-tuned desktop pose.
   * Narrow ones lose the desktop pan, back off until the brain fits the WIDTH (portrait
   * phones used to crop it: their horizontal field of view is only ~19 degrees), and in
   * portrait lift the brain into the upper half of the screen.
   */
  function brainHomePose(aspect) {
    const pos = new THREE.Vector3(BRAIN_HOME_POS[0], BRAIN_HOME_POS[1], BRAIN_HOME_POS[2]);
    const target = new THREE.Vector3(BRAIN_HOME_TARGET[0], BRAIN_HOME_TARGET[1], BRAIN_HOME_TARGET[2]);
    if (!(aspect < 1.15)) return { pos, target };
    const fwd = target.clone().sub(pos).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, brainUpAxis).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const shift = right.clone().multiplyScalar(-BRAIN_HOME_PAN);       // undo the desktop pan
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = tanV * Math.max(0.2, aspect);
    const d0 = pos.distanceTo(target);
    const d = Math.min(controls.maxDistance - 0.5, Math.max(d0, 1.42 / tanH));
    if (aspect < 0.8) shift.addScaledVector(up, -0.33 * d * tanV);     // brain into the top half
    target.add(shift);
    pos.copy(target).addScaledVector(fwd, -d);
    return { pos, target };
  }
  /** How much further back than on a desktop the camera has to sit to show the same width. */
  function brainFitScale() {
    const a = camera.aspect;
    if (!(a < 1.15)) return 1;
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(0.2, a);
    return Math.min(2.2, Math.max(1, (1.42 / tanH) / 4.5));
  }

  /* -------------------------------------------------------------- quality */
  // Tiers: 'high' = MSAA'd bloom chain at DPR <= 1.5; 'reduced' (what Auto falls back to on
  // a slow device) = no bloom, DPR <= 1.25, still multisampled by the canvas; 'low' = no
  // bloom, DPR 1. Auto used to drop straight to DPR 1 after 60 frames, and the first frames
  // include shader compiles, so on many machines the brain was simply rendered at low
  // resolution — a large part of the "blurry" report.
  let composer = null, bloomPass = null;
  let quality = opts.quality || 'auto';
  let bloomOn = false;
  let tier = 'high';
  let measure = null;

  function brainEnsureComposer() {
    if (composer) return composer;
    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.round(size.x * pr)), Math.max(1, Math.round(size.y * pr)), {
      type: THREE.HalfFloatType, samples: BRAIN_MSAA_SAMPLES,
    });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), BRAIN_BLOOM_STRENGTH, BRAIN_BLOOM_RADIUS, BRAIN_BLOOM_THRESHOLD);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
    composer.setPixelRatio(pr);
    composer.setSize(size.x, size.y);
    return composer;
  }

  /**
   * Throw away the whole post-processing chain, including every render target the bloom
   * pass owns. Called on context LOSS, on purpose: while the context is lost every GL
   * delete is a no-op, so the framebuffers/textures go away quietly. Disposing them after
   * the context comes back instead produced "delete: object does not belong to this context".
   */
  function brainDisposeComposer() {
    if (!composer) { bloomPass = null; return; }
    for (const pass of composer.passes) {
      if (pass && typeof pass.dispose === 'function') { try { pass.dispose(); } catch (e) { /* dead context */ } }
    }
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
      if (rt && typeof rt.dispose === 'function') { try { rt.dispose(); } catch (e) { /* dead context */ } }
    }
    composer.renderTarget1 = null;
    composer.renderTarget2 = null;
    composer = null;
    bloomPass = null;
  }

  function brainApplyQuality(nextTier) {
    tier = nextTier;
    bloomOn = tier === 'high';
    if (bloomOn) brainEnsureComposer();
    const cap = tier === 'high' ? maxDpr : (tier === 'reduced' ? 1.25 : 1.0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    brainResize();
  }

  /* --------------------------------------------------------------- resize */
  let lastAspectWide = null;
  function brainResize() {
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    renderer.setSize(w, h, false);
    if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); }
    hatchPx.value = BRAIN_HATCH_PX * renderer.getPixelRatio();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Re-frame for the new shape, but only if the user has not moved the camera since.
    const wide = camera.aspect >= 1.15 ? 'wide' : (camera.aspect >= 0.8 ? 'square' : 'tall');
    if (atHome && !fly && wide !== lastAspectWide) {
      const home = brainHomePose(camera.aspect);
      camera.position.copy(home.pos); controls.target.copy(home.target);
    }
    lastAspectWide = wide;
  }
  window.addEventListener('resize', brainResize);
  if (typeof ResizeObserver === 'function') { try { new ResizeObserver(brainResize).observe(canvas); } catch (e) { /* ignore */ } }
  brainResize();

  /* --------------------------------------------------------- context loss */
  let contextLost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); contextLost = true;
    brainDisposeComposer();      // every GL object the chain owns died with the context
    if (envTarget) { try { envTarget.dispose(); } catch (err) { /* dead context */ } envTarget = null; }
    const el = document.getElementById('webgl-lost'); if (el) el.hidden = false;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    const el = document.getElementById('webgl-lost'); if (el) el.hidden = true;
    brainDisposeComposer();      // belt and braces: never render into a target from the dead context
    brainResize();
    api.setQuality(quality);     // rebuilds the composer, the bloom pass and their targets
    brainMakeEnvironment();      // the PMREM environment map died with the context too
  });

  /* ---------------------------------------------------------------- pulses */
  const pulses = [];
  const pulseGeo = new THREE.SphereGeometry(0.055, 14, 10);

  /** Centroid of one side of a paired region; with no side, the side nearer the camera. */
  function brainCentroid(id, side) {
    const sides = sideCentroids.get(id);
    if (sides) {
      if (side === 'left' || side === 'right') return sides[side].clone();
      if (side !== 'mid' && side !== 'both') {
        const l = sides.left, r = sides.right;
        return (camera.position.distanceToSquared(l) <= camera.position.distanceToSquared(r) ? l : r).clone();
      }
    }
    const c = centroids.get(id);
    return c ? c.clone() : new THREE.Vector3();
  }

  /* ------------------------------------------------------------------- API */
  const api = {
    THREE, renderer, camera, scene, controls,
    brain,
    regionIds,
    /** 'atlas' (meshes baked from the Allen HRA 3D 2020 + MASSP 2.0) or 'procedural' (the fallback). */
    anatomy,

    /**
     * World-space centre of a region. `side` is 'left' | 'right' | 'mid' (both-sides mean);
     * omitted, a paired region resolves to the side nearer the camera, an unpaired one to
     * its own centre.
     */
    centroid(id, side) {
      return brainCentroid(id, side);
    },

    highlight(id, weight = 1, colorHex = 0xa98ef2) {
      if (!centroids.has(id)) return;
      const s = hlFor(id);
      s.target = Math.max(0, Math.min(1, weight));
      s.color.setHex(colorHex);
      s.dirty = true;
    },

    clearHighlights() {
      for (const s of hlState.values()) { s.target = 0; s.dirty = true; }
    },

    setLesion(id, on) {
      if (!centroids.has(id)) return;
      const s = lesFor(id);
      s.target = on ? 1 : 0;
      const h = hlFor(id); h.dirty = true;   // force a rewrite next frame
    },

    clearLesions() {
      for (const [id, s] of lesState) { s.target = 0; hlFor(id).dirty = true; }
    },

    flyTo(target, options = {}) {
      const duration = options.duration != null ? options.duration : 0.85;
      const p = (typeof target === 'string') ? api.centroid(target) : target.clone();
      const camDir = camera.position.clone().sub(controls.target);
      const dist = (options.distance != null ? options.distance
        : Math.min(controls.maxDistance, Math.max(controls.minDistance, 2.6))) * brainFitScale();
      if (camDir.lengthSq() < 1e-6) camDir.set(0, 0.4, 1);
      camDir.normalize();
      const out = p.clone();
      // Only reorient the camera for targets that are actually out near the surface.
      // Deep structures sit close to the origin, where "outward" is meaningless — for those
      // we keep the viewing direction and just re-centre.
      if (out.length() > 0.55) {
        out.normalize();
        camDir.lerp(out, 0.55);
        if (camDir.lengthSq() < 1e-6) camDir.set(0, 0.4, 1);
        camDir.normalize();
      }
      brainNoteInteraction();
      atHome = false;
      brainStartFly(p.clone().add(camDir.multiplyScalar(Math.min(controls.maxDistance, dist))), p, duration, options.ease);
    },

    /**
     * Fly to an exact camera position and orbit target (both Vector3). For modes that choreograph the
     * camera and need to return to a stored pose; flyTo() re-aims toward the surface and cannot do that.
     */
    flyToPose(pos, target, options = {}) {
      const duration = options.duration != null ? options.duration : 0.85;
      brainNoteInteraction();
      atHome = false;
      brainStartFly(pos.clone(), target.clone(), duration, options.ease);
    },

    resetView() {
      brainNoteInteraction();
      const home = brainHomePose(camera.aspect);
      brainStartFly(home.pos, home.target, 0.85);
      atHome = true;
    },

    /**
     * Cortex shell opacity, 0..1. 1 is the opaque surface; pulling it down cross-fades into
     * the glass shell (fully glass at 0.4), and below 0.4 the glass itself fades out.
     */
    setCortexOpacity(v) {
      const o = Math.max(0, Math.min(1, v));
      cortexOpacity = o;
      brain.cortexMaterial.opacity = o;
      for (const m of hemiMeshes) m.visible = o > 0.015;
      brainApplyShell();
      depthDirty = true;    // with the shell open, nothing should still be receding behind it
    },

    /**
     * 'auto' (default): an opaque surface that turns to glass by itself while a deep
     * structure is highlighted, lesioned or pulsing. 'surface' / 'glass' pin one look.
     */
    setCortexStyle(style) {
      cortexStyle = (style === 'surface' || style === 'glass') ? style : 'auto';
      return cortexStyle;
    },
    get cortexStyle() { return cortexStyle; },
    /** Current glass amount, 0 (surface) .. 1 (glass); for checks and for modes that care. */
    get glass() { return brainGlassLevel(); },

    /**
     * Slow auto-rotation (4 degrees a second) after BRAIN_IDLE_DELAY seconds of no pointer
     * interaction. On by default. Any pointer event, wheel, orbit drag or flyTo stops it and
     * restarts the timer; a mode that is animating the camera itself (Pathways) should turn
     * it off for the duration.
     */
    setIdleRotate(on) {
      idleRotate = !!on;
      idleRamp = 0;
      lastInteractAt = sceneTime;    // always wait out the full delay before drifting again
      return idleRotate;
    },
    get idleRotate() { return idleRotate; },

    setQuality(mode) {
      quality = mode || 'auto';
      measure = null;
      if (quality === 'high') brainApplyQuality('high');
      else if (quality === 'low') brainApplyQuality('low');
      else { brainApplyQuality('high'); measure = { frames: 0, sum: 0 }; }  // measure, then decide
      return quality;
    },
    get quality() { return quality; },
    get qualityTier() { return tier; },
    get bloomEnabled() { return bloomOn; },

    onPick(cb) { pickCb = cb; },
    onHover(cb) { hoverCb = cb; },

    pulse(fromId, toId, options = {}) {
      const color = options.color != null ? options.color : 0x5ee1d6;
      const duration = options.duration != null ? options.duration : 0.9;
      const a = api.centroid(fromId), b = api.centroid(toId);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y += 0.18 + 0.30 * a.distanceTo(b);
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      // Drawn over everything: a pulse is a signal, and it must stay visible when it runs
      // under the opaque surface or behind a structure.
      const mat = new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      });
      const dot = new THREE.Mesh(pulseGeo, mat);
      dot.renderOrder = 6;
      overlays.add(dot);
      const deep = deepIds.has(fromId) || deepIds.has(toId);
      return new Promise((resolve) => { pulses.push({ curve, dot, mat, t: 0, duration, resolve, deep }); });
    },

    addOverlay(o) { if (o) overlays.add(o); },
    removeOverlay(o) { if (o) overlays.remove(o); },

    update(dt) {
      if (contextLost) return;
      const now = performance.now();
      sceneTime += dt;
      pulsePhase = BRAIN_PULSE_AMP * Math.sin(sceneTime * BRAIN_PULSE_HZ * 2 * Math.PI);
      if (cortexShader) cortexShader.uniforms.uHiPulse.value = pulsePhase;

      // hover raycast, throttled
      if (pendingHover && now - lastHoverAt > 1000 / BRAIN_HOVER_HZ) {
        lastHoverAt = now;
        const pos = pendingHover; pendingHover = null;
        const id = brainPickAt(pos.x, pos.y);
        canvas.style.cursor = id ? 'pointer' : '';   // '' → the grab/grabbing rule in 10-brain.css
        hovered = id;
        if (hoverCb) hoverCb(id, pos);
      }

      // smoothed highlight / lesion
      const k = 1 - Math.exp(-dt * 8);
      const touched = touchedIds;
      touched.clear();
      let wantFocus = 0;
      for (const [id, s] of hlState) {
        if (s.target >= 0.9) wantFocus = 1;
        if (s.dirty || Math.abs(s.cur - s.target) > 0.0015) {
          s.cur += (s.target - s.cur) * k;
          if (Math.abs(s.cur - s.target) <= 0.0015) s.cur = s.target;
          s.dirty = false;
          touched.add(id);
        }
      }
      for (const [id, s] of lesState) {
        if (Math.abs(s.cur - s.target) > 0.0015) {
          s.cur += (s.target - s.cur) * k;
          if (Math.abs(s.cur - s.target) <= 0.0015) s.cur = s.target;
          touched.add(id);
        }
      }
      // focus (the rest greys out) and glass (the shell clears) ease in and out
      const kf = 1 - Math.exp(-dt * BRAIN_GLASS_RATE);
      const focusMoving = Math.abs(focusAmt - wantFocus) > 0.002;
      focusAmt = focusMoving ? focusAmt + (wantFocus - focusAmt) * kf : wantFocus;
      cortexUniforms.uFocus.value = focusAmt;
      if (brainWantsGlass()) glassHold = BRAIN_GLASS_HOLD; else glassHold = Math.max(0, glassHold - dt);
      const glassTarget = glassHold > 0 ? 1 : 0;
      if (Math.abs(glassAmt - glassTarget) > 0.002) {
        glassAmt += (glassTarget - glassAmt) * kf;
        depthDirty = true;
      } else glassAmt = glassTarget;
      brainApplyShell();

      for (const id of touched) brainWrite(id);
      // The depth cue, focus and the selection breath are camera- and time-driven, so the
      // structures need a rewrite whenever the view moves or something is lit up.
      const depthMoved = brainUpdateDepth();
      for (const id of brain.structureIds) {
        if (touched.has(id)) continue;
        const hl = hlState.get(id), les = lesState.get(id);
        const w = hl ? hl.cur : 0;
        if (depthMoved || focusMoving || w > 0.005 || (les && les.cur > 0.005)) brainWriteStructure(id);
      }
      if (dirtyGeos.size) {
        for (const g of dirtyGeos) {
          g.attributes.highlight.needsUpdate = true;
          g.attributes.lesion.needsUpdate = true;
          g.attributes.hlColor.needsUpdate = true;
        }
        dirtyGeos.clear();
      }

      // camera
      if (fly) {
        fly.t += dt;
        const ft = Math.min(1, fly.t / fly.duration);
        // ease-out (default) for clicks; in-out for choreographed moves that start from rest (Plasticity)
        const e = fly.ease === 'inOutCubic' ? brainEaseInOutCubic(ft) : brainEaseOutCubic(ft);
        camera.position.lerpVectors(fly.fromPos, fly.toPos, e);
        controls.target.lerpVectors(fly.fromTgt, fly.toTgt, e);
        if (fly.t >= fly.duration) fly = null;
      }
      // Idle drift. The CAMERA orbits the target — the brain group is never rotated, because
      // every centroid, pulse curve and overlay is cached in world space.
      if (idleRotate && !fly && !pulses.length && sceneTime - lastInteractAt > BRAIN_IDLE_DELAY) {
        idleRamp = Math.min(1, idleRamp + dt / BRAIN_IDLE_RAMP);
        idleOffset.copy(camera.position).sub(controls.target)
          .applyAxisAngle(brainUpAxis, BRAIN_IDLE_SPEED * idleRamp * dt);
        camera.position.copy(controls.target).add(idleOffset);
      } else if (idleRamp) {
        idleRamp = 0;
      }
      controls.update();

      // pulses
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.t += dt;
        const u = Math.min(1, p.t / p.duration);
        p.dot.position.copy(p.curve.getPoint(u));
        const s = 0.6 + 0.9 * Math.sin(Math.PI * u);
        p.dot.scale.setScalar(s);
        p.mat.opacity = 0.35 + 0.6 * Math.sin(Math.PI * u);
        if (u >= 1) {
          overlays.remove(p.dot); p.mat.dispose(); pulses.splice(i, 1);
          p.resolve();
        }
      }

      // auto quality: skip warm-up frames (shader compiles), then average
      if (measure) {
        measure.frames++;
        if (measure.frames > 30) measure.sum += dt;
        if (measure.frames >= 90) {
          const avg = measure.sum / (measure.frames - 30);
          if (avg > 0.022) brainApplyQuality('reduced');
          measure = null;
        }
      }
    },

    render() {
      if (contextLost) return;
      if (bloomOn && composer) composer.render();
      else renderer.render(scene, camera);
    },

    // --- extras used by the Atlas / verification -------------------------------
    regionColor,
    cortexShader() { return cortexShader; },
    /**
     * Real per-frame triangle count. Reading renderer.info directly is misleading when
     * bloom is on, because EffectComposer's last pass is a full-screen quad — so this does
     * one plain scene render and reports that instead.
     */
    triangleCount() { renderer.render(scene, camera); return renderer.info.render.triangles; },
  };

  api.setQuality(quality);
  api.setCortexOpacity(1);    // must match #cortex-opacity's default in body.html
  {
    const home = brainHomePose(camera.aspect);
    camera.position.copy(home.pos); controls.target.copy(home.target); controls.update();
  }
  return api;
}
