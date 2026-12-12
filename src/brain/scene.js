// brain/scene.js — renderer, camera, lights, picking, highlight/lesion state, camera
// easing, quality gating, the surface/glass cortex and the pulse effect. Implements the
// Scene API in CONTRACTS.md. No top-level side effects: everything happens inside createScene().

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildBrain, regionColor, STRUCTURE_REST_EMISSIVE, DEEP_REST_COLOR } from './geometry.js';
import { brainLoadAnatomy } from './anatomy.js';
import { studioTextures } from './tissue.js';
import { studioSurface } from './studio.js';
import { portraitPose, portraitDpr, tourTurn, tourEase } from './portrait.js';
import { bmcLerpAttr } from './meshcodec.js';
import { CORTICAL_IDS } from './parcellation.js';
import { bvfInset, bvfInsetOn, bvfFit, bvfEase, bvfAnchorIndex, bvfFrameAdjust } from './viewfit.js';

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
// top half, which is what the bottom sheet leaves free. Where the side panel is still a left
// column (a portrait tablet, wider than BRAIN_SHEET_MAX_W) it fits the strip right of the panel.
const BRAIN_HOME_POS = [4.038, 0.992, 1.569];
const BRAIN_HOME_TARGET = [0.009, -0.17, -0.065];
const BRAIN_HOME_PAN = 0.064;
const BRAIN_HOVER_HZ = 30;
// Layout facts the narrow home pose needs (src/styles/00-base.css): up to 760 px wide the side
// panel is an overlay sheet; above that it is a column of --panel-w (290 px up to 1000 px wide,
// 340 px above) starting 12 px from the left edge, plus a 12 px gap before the free canvas.
const BRAIN_SHEET_MAX_W = 760;
function brainPanelClearPx(cssW) {
  // a folded panel (first-run card, Plasticity, the fold button) leaves the whole width free
  const el = typeof document !== 'undefined' && document.getElementById ? document.getElementById('side-panel') : null;
  if (el && el.classList && el.classList.contains('collapsed')) return 0;
  return (cssW > 1000 ? 340 : 290) + 24;
}

// Deep structures are lit, not self-lit, until you touch them. Selection adds a modest
// self-light in the highlight colour; the crisp outline and the see-through pass (below) do
// the rest, so nothing has to glow into a bloom halo to be readable.
const BRAIN_EMISSIVE_REST = STRUCTURE_REST_EMISSIVE;   // 0.04
const BRAIN_EMISSIVE_GAIN = 0.08;                      // added at full fill: the cortex fill's own glow

/* ------------------------------------------------------------- image pipeline */
// Neutral (Khronos PBR Neutral) rather than AgX: it keeps the region and family hues where
// they were authored, where AgX pulls saturated violet and red towards pastel. Exposure 1.0
// is the prototype's value; the art-director's 0.85-1.2 range is for a real GPU.
const BRAIN_EXPOSURE = 1.0;
// Image-based light from three's RoomEnvironment through PMREM. This is what gives a matte
// surface soft shading in every direction; without it a fold that faces away from the key is
// flat black.
const BRAIN_ENV_INTENSITY = 0.28;
// No post-processing. Every tier draws straight to the multisampled canvas: the bloom chain's
// half-float composite made the high tier (the one real laptops get) about 40% milkier than the
// direct path that headless reviews saw, added nothing visible in the glass views, and cost frame
// time. Tone mapping happens in the materials (renderer.toneMapping), the same on every tier.

/* ------------------------------------------------------------------ the backdrop */
// A very soft radial vignette — a lighter neutral grey where the brain is, near-black at the corners —
// costs one screen-space quad and gives the brain both a ground and an edge.
const BRAIN_BG_STOPS = [
  [0.00, '#464646'],   // painted through brainToneHex: these show as about #2a, #1b, #0e and #06
  [0.34, '#3a3a3a'],   // the centre colour: neutral grey, no navy (theme G)
  [0.70, '#2d2d2d'],
  [1.00, '#232323'],   // near-black at the corners, by the page ground (--bg)
];
const BRAIN_BG_EDGE = 0x090909;
// Ground glow: a wide, very dim disc lying under the brain. Additive and low enough that
// you read it as "the object is standing on something", not as a light source.
const BRAIN_GLOW_COLOR = 0x34322e;
const BRAIN_GLOW_OPACITY = 0.12;

/* -------------------------------------------------------------- depth & idle motion */
// How much a structure at the FAR side of the brain recedes compared with one at the near
// side (only matters in glass view, where the deep structures are visible at all).
const BRAIN_DEPTH_CUE = 0.30;
const BRAIN_DEPTH_TINT = 0x2b2b29;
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
// Highlight weight above which a hidden region turns the glass on (a step's own regions, not an after-glow).
const BRAIN_GLASS_FOCUS = 0.3;
// The cortical selection's look (see the cortex shader): coloured fill, crisp edge, and
// the rest of the cortex greyed while a region is in focus.
const BRAIN_FOCUS_GREY = 0.70;
// Resting patch colour: a hint in the narrating modes, clearly separated regions in the Atlas.
const BRAIN_TINT_QUIET = 0.04;
const BRAIN_TINT_ATLAS = 0.55;
// Chroma gain of the resting tint about the tissue's own lightness.
const BRAIN_TINT_CHROMA = 1.3;
const BRAIN_HATCH_PX = 9;
// Outlines, in CSS px (times the pixel ratio in the shaders): a selected part's line, just inside its
// border, and the hairline where two resting regions meet in the Atlas. Even width at any zoom.
const BRAIN_LINE_PX = 1.5;
const BRAIN_REST_LINE_PX = 0.7;
// Highlight weight -> look. The fill comes in between these two weights; below the first only the
// outline shows (Atlas hover at 0.35 is an outline and a hint of fill; Pathways' earlier steps a faint
// trace of outline, no fill), so whatever is at weight 1 is the only strong colour on screen.
const BRAIN_FILL_FROM = 0.12;
// Fill strength of a part below BRAIN_FILL_FROM (Pathways' earlier steps): a faint accent, no outline.
const BRAIN_TRACE_FILL = 0.18;
const BRAIN_FILL_FULL = 0.85;
// The occipital notch (brainNotch): the near-midline, posterior box it is measured in, the sideways
// reach of its neighbourhood, and the recess past which a fill there is hidden (poles <= 0.03, the
// floor between them >= 0.08 on the shipped mesh).
const BRAIN_NOTCH_X = 0.2;
const BRAIN_NOTCH_Z = -0.7;
const BRAIN_NOTCH_DX = 0.1;
const BRAIN_NOTCH_CUT = 0.055;
// Deep structures at rest: one quiet neutral, a step lighter or darker per structure so neighbours
// still separate; colour is for whatever is selected (the same accent as a selected surface part).
const BRAIN_DEEP_NEUTRAL = DEEP_REST_COLOR;
const BRAIN_DEEP_SHADES = [1.0, 0.90, 1.08, 0.95, 1.04, 0.86];
// Deep-part focus (scene.setFocusStyle('only'), the Atlas while a deep part is chosen): the chosen part is
// the only solid thing; every other deep structure is hidden (this opacity), the cerebellum and the
// brainstem drop to a faint shape for orientation, and the glass shell keeps this share of its alpha, so
// it reads as a clean see-through outline. 'context' (the default) keeps today's ghosts.
const BRAIN_FOCUS_OTHER_DEEP = 0.0;
const BRAIN_FOCUS_HINDBRAIN = 0.16;
const BRAIN_FOCUS_SHELL = 0.55;
// The free-area framing (scene.setViewInset) eases this fast (1/s): about half a second.
const BRAIN_INSET_RATE = 7.0;
// Name-tag anchor candidates per side of a cortical part, and how squarely a point must face the camera.
const BRAIN_TAG_SAMPLES = 160;
const BRAIN_TAG_FACING = 0.12;
// Crease line (fold-scale cavity): how strongly, and towards what, a crease floor goes.
const BRAIN_CREASE = 1.0;
// The key: brighter and further round to the side than before, so every gyrus has a lit
// flank and a shaded flank (a terminator) instead of being lit flat from the front.
const BRAIN_KEY = 2.4;
// Soft tissue, not plastic: at 0.44 the moist highlight read as a lacquered toy up close.
const BRAIN_CORTEX_ROUGHNESS = 0.60;
// One calm tissue tone, a step darker than the old pastel so lit crowns do not clip white, and a
// touch warmer than the old blue-grey (grey-pink, still b > r) so it reads as tissue, not plastic.
const BRAIN_CORTEX_COLOR = 0x9f9ba6;
// The atlas cerebellum and the brainstem: the cortex's own tone (a cooler, darker grey read as a
// separate blue plastic part next to the cerebrum).
const BRAIN_CEREBELLUM_COLOR = BRAIN_CORTEX_COLOR;
// The crease line: a neutral dark (a navy crease filled the grooves with a blue-lilac cast).
const BRAIN_CREASE_COLOR = 0x1a1817;
const BRAIN_LESION_GREY = 0x5a5f6e;
const BRAIN_LESION_INK = 0xc2475a;
// Every structure except the cerebellum lies under the cortex and needs glass to be seen.
const BRAIN_SURFACE_STRUCTURES = ['cerebellum'];
// Mean medial-wall weight above which a cortical patch counts as hidden (needs glass to be seen).
// The T1 cortex folds the cingulate gyrus, so the ACC's normals point medially less often than on
// the old label mesh: its mean is ~0.42 (0.78 before), the next patch (V1) ~0.23. At 0.5 the ACC
// stopped counting as medial and the medial cut never opened.
const BRAIN_MEDIAL_PATCH = 0.32;
// Mean downward normal above which a patch over the cerebellum counts as hidden too.
const BRAIN_VENTRAL_PATCH = 0.45;
// The same two tests on the atlas brain use AREA-WEIGHTED mean normals, and lower bars: the T1
// cortex is folded, so a patch's normals spread over its gyri and its mean shrinks. Shipped mesh:
// back V1 0.22 (next V4 0.15, FFA 0.12, every lateral patch <= 0.05); down V4 0.47, FFA 0.34,
// vmPFC/OFC 0.30 (in front of the cerebellum, so left out), every other patch <= 0.03. At the old
// bars (0.35 / 0.45 on vertex means) V1, FFA and V4 never counted and Pathways never turned to them.
const BRAIN_VENTRAL_PATCH_ATLAS = 0.20;
// Mean backward-facing normal above which a patch counts as hidden too (atlas only; see the loop below).
const BRAIN_POSTERIOR_PATCH = 0.15;
// View-dependent patches (atlas): how many vertices per side are ray-tested, how far short of the
// vertex a ray stops (so its own triangle never blocks it), and the visible share below which the
// patch counts as hidden (and the glass comes on).
const BRAIN_VIS_SAMPLES = 48;
const BRAIN_VIS_EPS = 0.02;
const BRAIN_VIS_MIN = 0.10;
// Camera directions (from the target, world frame; +x is the left hemisphere's lateral side)
// scene.viewFor() may choose for a region that is hidden from the home view. The first is home.
// A solid cortex turned towards the region reads crisply; the glass shell is the last resort.
// The medial cut's camera: on the (hidden) left side, a little above, looking at the right hemisphere's medial wall.
const BRAIN_VIEW_MEDIAL = [0.96, 0.22, 0.08];
const BRAIN_VIEW_DIRS = [
  ['back', [0.55, 0.32, -0.77]],          // V1 at the pole and on the cuneus
  ['back-low', [0.47, -0.30, -0.83]],     // V4 on the lingual and fusiform gyri, V1 too
  ['back-level', [0.50, 0.0, -0.87]],     // the face area, round the occipitotemporal corner
  ['back-side-low', [0.66, -0.34, -0.66]], // the face area on the fusiform gyrus
  ['under-back', [0.60, -0.57, -0.55]],    // V4 from below, past the cerebellum
  ['side-back', [0.81, -0.10, -0.50]],
  ['side-low', [0.86, -0.44, -0.26]],     // the face area and V4 from the side and below, past the cerebellum
  ['back-high', [0.30, 0.62, -0.72]],
];

// Cerebellar folia on the atlas cerebellum: lines per full turn round the folia axis, and how dark
// a line gets. The baked cerebellum is a smooth closed body (carved grooves and a shaded bump read
// as warts, raised worms and scan lines); the folia are thin dark lines drawn on it, fanning round
// a left-right axis in front of the cerebellum as they do towards the peduncles. Each line arcs down
// towards the side of its hemisphere, the spacing drifts, and every line has its own weight (most
// faint, now and then a darker fissure), so from behind they read as folia, not as contour lines.
const BRAIN_FOLIA_COUNT = 130;
const BRAIN_FOLIA_INK = 0.16;

/** Object-space centre of the cerebellar folia fan: mid-height, a little in FRONT of the cerebellum
 *  (+z), so on the lateral face the folia run front to back in a gentle fan, not a scallop. */
function brainFoliaFrame(geo) {
  if (!geo.boundingBox) geo.computeBoundingBox();
  const b = geo.boundingBox;
  const c = b.getCenter(new THREE.Vector3());
  c.z = b.max.z - 0.18 * (b.max.z - b.min.z);
  c.y = b.min.y + 0.55 * (b.max.y - b.min.y);
  return { centre: c };
}

/**
 * The occipital notch field (see its use in createScene): for each vertex within BRAIN_NOTCH_X of the
 * midline and behind BRAIN_NOTCH_Z (hemisphere frame: +x lateral, -z back), how far in front (+z) of
 * the back-most vertex in its neighbourhood (same height +-0.04, sideways +-BRAIN_NOTCH_DX) it sits.
 * 0 everywhere else. Cells of 0.02, so it costs two passes over the vertices.
 */
function brainNotch(P) {
  const n = P.length / 3, C = 0.02, WX = Math.round(BRAIN_NOTCH_DX / C), WY = 2;
  const out = new Float32Array(n);
  const zmin = new Map();
  const key = (i, j) => i * 100003 + j;
  for (let v = 0; v < n; v++) {
    const k = key(Math.floor(P[3 * v] / C), Math.floor(P[3 * v + 1] / C));
    const o = zmin.get(k);
    if (o === undefined || P[3 * v + 2] < o) zmin.set(k, P[3 * v + 2]);
  }
  for (let v = 0; v < n; v++) {
    const x = P[3 * v], z = P[3 * v + 2];
    if (x > BRAIN_NOTCH_X || z > BRAIN_NOTCH_Z) continue;
    const i = Math.floor(x / C), j = Math.floor(P[3 * v + 1] / C);
    let m = Infinity;
    for (let a = -WX; a <= WX; a++) for (let b = -WY; b <= WY; b++) {
      const q = zmin.get(key(i + a, j + b));
      if (q !== undefined && q < m) m = q;
    }
    out[v] = Math.max(0, z - m);
  }
  return out;
}

/**
 * Fold-scale cavity, measured from the geometry at load (no baked extras, so a denser mesh
 * gets finer creases for free). Two scales, both signed (+ convex crown, - concave crease):
 *   fine:   discrete mean curvature 2 (p - mean(ring)) . n / mean(|edge|^2), lightly smoothed —
 *           the narrow line where two gyral banks meet, the thing the depth term is too wide for;
 *   medium: how far the vertex stands off a 6-pass relaxed copy along its normal — the groove.
 * Each is scaled by its own 92nd percentile of |value|, so the result is resolution-free.
 * Returns a Float32Array in about [-1.6, 1.6].
 */
function brainCavity(geo) {
  const P = geo.attributes.position.array, N = geo.attributes.normal.array;
  const index = geo.getIndex();
  const n = P.length / 3;
  const out = new Float32Array(n);
  if (!index || !N) return out;
  const idx = index.array;
  const deg = new Uint32Array(n);
  for (let t = 0; t < idx.length; t++) deg[idx[t]] += 2;
  const start = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + deg[i];
  const adj = new Uint32Array(start[n]);
  const fill = start.slice(0, n);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    adj[fill[a]++] = b; adj[fill[a]++] = c; adj[fill[b]++] = a;
    adj[fill[b]++] = c; adj[fill[c]++] = a; adj[fill[c]++] = b;
  }
  const fine = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0, z = 0, r2 = 0;
    const s = start[i], e = start[i + 1];
    const px = P[3 * i], py = P[3 * i + 1], pz = P[3 * i + 2];
    for (let k = s; k < e; k++) {
      const j = adj[k], dx = P[3 * j] - px, dy = P[3 * j + 1] - py, dz = P[3 * j + 2] - pz;
      x += dx; y += dy; z += dz; r2 += dx * dx + dy * dy + dz * dz;
    }
    // mean(ring) - p points INTO a convex bump, so flip the sign: + crown, - crease
    fine[i] = r2 > 0 ? -2 * (x * N[3 * i] + y * N[3 * i + 1] + z * N[3 * i + 2]) / r2 : 0;
  }
  const smooth = (arr, passes) => {
    const tmp = new Float32Array(n);
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < n; i++) {
        let s2 = 0; const s = start[i], e = start[i + 1];
        for (let k = s; k < e; k++) s2 += arr[adj[k]];
        tmp[i] = 0.5 * arr[i] + 0.5 * s2 / Math.max(1, e - s);
      }
      arr.set(tmp);
    }
    return arr;
  };
  smooth(fine, 1);
  let S = Float32Array.from(P), T = new Float32Array(P.length);
  for (let p = 0; p < 6; p++) {
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0, z = 0; const s = start[i], e = start[i + 1];
      for (let k = s; k < e; k++) { const j = adj[k]; x += S[3 * j]; y += S[3 * j + 1]; z += S[3 * j + 2]; }
      const inv = 1 / Math.max(1, e - s);
      T[3 * i] = x * inv; T[3 * i + 1] = y * inv; T[3 * i + 2] = z * inv;
    }
    const sw = S; S = T; T = sw;
  }
  const med = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    med[i] = (P[3 * i] - S[3 * i]) * N[3 * i] + (P[3 * i + 1] - S[3 * i + 1]) * N[3 * i + 1] + (P[3 * i + 2] - S[3 * i + 2]) * N[3 * i + 2];
  }
  const scale = (arr) => {
    const a = Float32Array.from(arr, Math.abs).sort();
    return 1 / (a[Math.floor(n * 0.92)] || 1);
  };
  const kf = scale(fine), km = scale(med);
  for (let i = 0; i < n; i++) out[i] = Math.max(-1.6, Math.min(1.6, 0.6 * fine[i] * kf + 0.4 * med[i] * km));
  return out;
}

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
function brainMakeBackdrop(size = 512, tone = false, portrait = false) {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d');
  const col = (hex) => (tone ? brainToneHex(hex) : hex);
  ctx.fillStyle = col(BRAIN_BG_STOPS[BRAIN_BG_STOPS.length - 1][1]);
  ctx.fillRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.02, size * 0.5, size * 0.5, size * 0.68);
  for (const [stop, hex] of BRAIN_BG_STOPS) g.addColorStop(stop, col(hex));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  if (portrait) {
    // Match the viewer's three very soft elliptical lights, in display sRGB.
    const wash = (x, y, w, h, stops) => {
      ctx.save();
      ctx.translate(x * size, y * size);
      ctx.scale(w * size, h * size);
      const light = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      for (const [offset, colour] of stops) light.addColorStop(offset, colour);
      ctx.fillStyle = light;
      ctx.fillRect(-3, -3, 6, 6);
      ctx.restore();
    };
    wash(.53, .41, .79, .94, [[0, '#171a20'], [.61, '#08090c'], [1, '#040507']]);
    wash(.46, .45, .51, .54, [[0, '#352b2be0'], [1, '#352b2b00']]);
    wash(.70, .43, .39, .58, [[0, '#33465b59'], [1, '#33465b00']]);
    wash(.62, .86, .25, .04, [[0, '#00000080'], [1, '#00000000']]);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;   // it is authored in sRGB; without this it renders washed out
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

/**
 * An sRGB hex colour as three's NeutralToneMapping (at BRAIN_EXPOSURE) would show it. Three draws an
 * sRGB background texture untouched (no tone map), so the backdrop is painted from these colours, so
 * the navy is the same on every tier (and the Diagram film does not turn grey on the reduced tier).
 */
function brainToneHex(hex) {
  const c = new THREE.Color(hex);   // linear working space
  let r = c.r * BRAIN_EXPOSURE, g = c.g * BRAIN_EXPOSURE, b = c.b * BRAIN_EXPOSURE;
  const x = Math.min(r, g, b);
  const off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  r -= off; g -= off; b -= off;
  const start = 0.8 - 0.04, peak = Math.max(r, g, b);
  if (peak >= start) {
    const d = 1 - start, np = 1 - d * d / (peak + d - start), k = np / peak;
    r *= k; g *= k; b *= k;
    const t = 1 - 1 / (0.15 * (peak - np) + 1);
    r += (np - r) * t; g += (np - g) * t; b += (np - b) * t;
  }
  return '#' + c.setRGB(r, g, b).getHexString();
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
 * drawn back faces only (an inverted hull), pushed out a fixed number of pixels on screen, so the
 * line is as thin and even as a selected surface part's outline. No post-processing pass.
 */
function brainHullMaterial(px, res) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xffffff) }, uAlpha: { value: 1 }, uPx: px, uRes: res },
    vertexShader: [
      'uniform float uPx; uniform vec2 uRes;',
      'void main() {',
      '  vec4 c = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      // push the back faces out by uPx device pixels on screen: an even line at any distance
      '  vec2 nd = (projectionMatrix * vec4(normalize(normalMatrix * normal), 0.0)).xy;',
      '  c.xy += normalize(nd + vec2(1e-6)) * (2.0 * uPx / max(uRes, vec2(1.0))) * c.w;',
      '  gl_Position = c;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor; uniform float uAlpha;',
      'void main() {',
      '  gl_FragColor = vec4(uColor, uAlpha);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    side: THREE.BackSide, transparent: true, depthWrite: false,
  });
}

/**
 * "Seen-through" pass for a selected deep structure: wherever something nearer covers it (the glass
 * shell's nearest layer, the striatum in front of the thalamus, the opaque surface), the structure is
 * drawn again OVER that cover, softly shaded in its selection colour with a light rim, so the part
 * reads through the glass as a solid shape instead of a veiled one. renderOrder 3 puts it after the
 * shell (renderOrder 2), and GreaterDepth against the shell's depth pre-pass keeps it to the covered
 * part; a stencil mark lets one fragment per pixel through, so its own folds do not stack.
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
      '  vec3 n = normalize(vN);',
      '  float nv = abs(dot(n, normalize(vV)));',
      '  float key = clamp(dot(n, normalize(vec3(0.45, 0.65, 0.6))), 0.0, 1.0);',
      '  float rim = pow(1.0 - nv, 2.0);',
      '  vec3 c = uColor * (0.50 + 0.30 * nv + 0.25 * key) + vec3(0.22) * rim;',
      '  gl_FragColor = vec4(c, uAlpha * (0.62 + 0.30 * rim));',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: true, depthTest: true, depthFunc: THREE.GreaterDepth, depthWrite: false,
    stencilWrite: true, stencilRef: 2, stencilFunc: THREE.NotEqualStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp,
  });
}

/* --------------------------------------------------- loading note, data credit */
function brainShowLoading(host) {
  if (!host || typeof document === 'undefined') return null;
  const el = document.createElement('div');
  el.className = 'brain-loading';
  el.setAttribute('role', 'status');
  el.textContent = 'Loading the brain model…';
  host.appendChild(el);
  return el;
}

// The atlas data's credit. CC BY 4.0 and the Allen Institute's citation policy want it on the
// same page as the data, easy to find, in every view: so it is a small line over the canvas
// itself (not in the disclaimer, which Pathways and phones hide), that opens to the full
// citation. URLs are plain text: the bundle links no host outside the CDN allowlist.
const BRAIN_CREDIT_ATLAS = {
  summary: 'Brain model: Allen Human Reference Atlas · MASSP 2.0 · CC BY 4.0',
  lines: [
    'Cortex, cerebellum, brainstem and most deep structures are meshed from the Allen Human Reference Atlas – 3D, 2020. © 2019 Allen Institute for Brain Science. Ding S-L et al. (2020), RRID:SCR_017764. Source: download.alleninstitute.org/informatics-archive/allen_human_reference_atlas_3d_2020/version_1/',
    'VTA and raphe nuclei are meshed from MASSP 2.0 (Bazin, Forstmann, Alkemade, Miletić 2024). Source: doi.org/10.21942/uva.27291579.v2',
    'Both used under CC BY 4.0 (creativecommons.org/licenses/by/4.0/). Modified: meshed, smoothed, decimated, mirrored, relabelled, rescaled. The cortical surface shape is taken from the MNI ICBM 2009b symmetric T1 template; template and template space © 1993–2004 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University.',
    'Approximate: V4, MT/V5 and the face area are drawn at their usual spot by a simple rule, not traced from the atlas; the locus coeruleus is a thickened marker placed by hand.',
  ],
};
const BRAIN_CREDIT_PROCEDURAL = {
  summary: 'Schematic brain, drawn by code',
  lines: ['This is the simple fallback brain, drawn by code: parts sit in roughly the right places, but nothing was measured from a real brain.'],
};

function brainMountCredit(host, anatomy, surface) {
  if (!host || typeof document === 'undefined') return null;
  const c = surface === 'colin27' ? {
    summary: 'Colin27 · Allen · MASSP',
    lines: [
      'Cortex estimated from the Colin27 2008 single-subject template, mirrored and simplified. © 1993–2009 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University. Source and terms: www.bic.mni.mcgill.ca/ServicesAtlases/Colin27Highres',
      'Cortical labels transferred in template space, cerebellum, brainstem and most deep structures from the Allen Human Reference Atlas – 3D, 2020. © 2019 Allen Institute for Brain Science. Ding S-L et al. (2020), RRID:SCR_017764. Source: download.alleninstitute.org/informatics-archive/allen_human_reference_atlas_3d_2020/version_1/',
      BRAIN_CREDIT_ATLAS.lines[1],
      'Allen and MASSP under CC BY 4.0 (creativecommons.org/licenses/by/4.0/). Meshed, smoothed, decimated, mirrored, relabelled and rescaled. ICBM space © 1993–2004 Louis Collins, McGill University. Boundaries are approximate teaching aids.',
      BRAIN_CREDIT_ATLAS.lines[3],
    ],
  } : anatomy === 'atlas' ? BRAIN_CREDIT_ATLAS : BRAIN_CREDIT_PROCEDURAL;
  const el = document.createElement('details');
  el.className = 'brain-credit';
  el.dataset.anatomy = anatomy;
  const sum = document.createElement('summary');
  sum.textContent = c.summary;
  el.appendChild(sum);
  const body = document.createElement('div');
  body.className = 'brain-credit-body';
  for (const line of c.lines) { const pEl = document.createElement('p'); pEl.textContent = line; body.appendChild(pEl); }
  el.appendChild(body);
  host.appendChild(el);
  return el;
}

/* ------------------------------------------------------------ fast cortex picking */
// three's Mesh.raycast tests every triangle: ~20 ms per hover pick over the 240k-triangle atlas
// cortex. A uniform grid of triangle lists, walked cell by cell along the ray (3D DDA), finds
// the nearest hit after a few hundred triangles instead.
const BRAIN_GRID_RES = 40;

function brainBuildTriGrid(geo) {
  const pos = geo.attributes.position.array;
  const idx = geo.index.array;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const box = geo.boundingBox.clone().expandByScalar(1e-4);
  const size = box.getSize(new THREE.Vector3());
  const n = BRAIN_GRID_RES;
  const inv = [n / size.x, n / size.y, n / size.z];
  const lo = [box.min.x, box.min.y, box.min.z];
  const ntri = idx.length / 3;
  const cellOf = (v, ax) => Math.max(0, Math.min(n - 1, Math.floor((v - lo[ax]) * inv[ax])));
  const span = new Int32Array(6);
  function triSpan(t) {
    for (let ax = 0; ax < 3; ax++) {
      const a = pos[idx[t * 3] * 3 + ax], b = pos[idx[t * 3 + 1] * 3 + ax], c = pos[idx[t * 3 + 2] * 3 + ax];
      span[ax] = cellOf(Math.min(a, b, c), ax); span[ax + 3] = cellOf(Math.max(a, b, c), ax);
    }
  }
  const counts = new Uint32Array(n * n * n + 1);
  for (let t = 0; t < ntri; t++) {
    triSpan(t);
    for (let z = span[2]; z <= span[5]; z++) for (let y = span[1]; y <= span[4]; y++) for (let x = span[0]; x <= span[3]; x++) counts[(z * n + y) * n + x + 1]++;
  }
  for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
  const items = new Uint32Array(counts[counts.length - 1]);
  const fill = counts.slice(0, n * n * n);
  for (let t = 0; t < ntri; t++) {
    triSpan(t);
    for (let z = span[2]; z <= span[5]; z++) for (let y = span[1]; y <= span[4]; y++) for (let x = span[0]; x <= span[3]; x++) items[fill[(z * n + y) * n + x]++] = t;
  }
  return { box, n, lo, cell: [size.x / n, size.y / n, size.z / n], start: counts, items, stamp: new Uint32Array(ntri), pass: 0 };
}

/** Mesh.raycast replacement over a brainBuildTriGrid grid; same hit shape as three's. */
function brainGridRaycast(mesh, grid, raycaster, intersects) {
  const T = brainGridRaycast;
  if (!T.tmp) T.tmp = { inv: new THREE.Matrix4(), ray: new THREE.Ray(), p: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), hit: new THREE.Vector3(), entry: new THREE.Vector3() };
  const q = T.tmp;
  q.inv.copy(mesh.matrixWorld).invert();
  q.ray.copy(raycaster.ray).applyMatrix4(q.inv);
  const r = q.ray;
  let tEnter = 0;
  if (!grid.box.containsPoint(r.origin)) {
    if (!r.intersectBox(grid.box, q.entry)) return;
    tEnter = q.entry.distanceTo(r.origin);
  }
  const pos = mesh.geometry.attributes.position.array, idx = mesh.geometry.index.array;
  const cull = mesh.material && mesh.material.side === THREE.FrontSide;
  const n = grid.n, o = [r.origin.x, r.origin.y, r.origin.z], d = [r.direction.x, r.direction.y, r.direction.z];
  const cellI = [0, 0, 0], step = [0, 0, 0], tMax = [0, 0, 0], tDelta = [0, 0, 0];
  for (let ax = 0; ax < 3; ax++) {
    const p = o[ax] + d[ax] * (tEnter + 1e-6);
    let c = Math.floor((p - grid.lo[ax]) / grid.cell[ax]);
    c = Math.max(0, Math.min(n - 1, c));
    cellI[ax] = c;
    if (d[ax] > 0) { step[ax] = 1; tMax[ax] = (grid.lo[ax] + (c + 1) * grid.cell[ax] - o[ax]) / d[ax]; tDelta[ax] = grid.cell[ax] / d[ax]; }
    else if (d[ax] < 0) { step[ax] = -1; tMax[ax] = (grid.lo[ax] + c * grid.cell[ax] - o[ax]) / d[ax]; tDelta[ax] = -grid.cell[ax] / d[ax]; }
    else { step[ax] = 0; tMax[ax] = Infinity; tDelta[ax] = Infinity; }
  }
  grid.pass = (grid.pass + 1) >>> 0;
  if (grid.pass === 0) { grid.stamp.fill(0); grid.pass = 1; }
  let best = Infinity, bestTri = -1;
  for (let guard = 0; guard < 3 * n + 3; guard++) {
    const ci = (cellI[2] * n + cellI[1]) * n + cellI[0];
    for (let k = grid.start[ci], e = grid.start[ci + 1]; k < e; k++) {
      const t = grid.items[k];
      if (grid.stamp[t] === grid.pass) continue;
      grid.stamp[t] = grid.pass;
      const ia = idx[t * 3] * 3, ib = idx[t * 3 + 1] * 3, ic = idx[t * 3 + 2] * 3;
      q.a.set(pos[ia], pos[ia + 1], pos[ia + 2]); q.b.set(pos[ib], pos[ib + 1], pos[ib + 2]); q.c.set(pos[ic], pos[ic + 1], pos[ic + 2]);
      // In local space the ray is mirrored along with the mesh, so the local winding is the
      // right one to cull with even for the mirrored right hemisphere (as in Mesh.raycast).
      const hit = r.intersectTriangle(q.a, q.b, q.c, cull, q.p);
      if (!hit) continue;
      const dist = q.p.distanceTo(r.origin);
      if (dist < best) { best = dist; bestTri = t; q.hit.copy(q.p); }
    }
    const exit = Math.min(tMax[0], tMax[1], tMax[2]);
    if (best <= exit) break;
    const ax = tMax[0] === exit ? 0 : (tMax[1] === exit ? 1 : 2);
    cellI[ax] += step[ax];
    if (cellI[ax] < 0 || cellI[ax] >= n) break;
    tMax[ax] += tDelta[ax];
  }
  if (bestTri < 0) return;
  const point = q.hit.clone().applyMatrix4(mesh.matrixWorld);
  const distance = raycaster.ray.origin.distanceTo(point);
  if (distance < raycaster.near || distance > raycaster.far) return;
  intersects.push({
    distance, point, object: mesh, faceIndex: bestTri,
    face: { a: idx[bestTri * 3], b: idx[bestTri * 3 + 1], c: idx[bestTri * 3 + 2], normal: new THREE.Vector3(), materialIndex: 0 },
  });
}

export async function createScene(canvas, opts = {}) {
  /* ------------------------------------------------------------------ renderer */
  // antialias: the canvas is multisampled, and every tier renders straight into it.
  // stencil: the patch x-ray (below) marks each pixel it draws so hidden folds cannot stack
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, stencil: true, powerPreference: 'high-performance' });
  // Initial ceiling while the mesh loads. The detailed surface has its own
  // density and area limits once the type of model is known.
  const maxDpr = 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setClearColor(BRAIN_BG_EDGE, 1);
  renderer.shadowMap.enabled = false;                       // never: the baked fold shade does that job
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = BRAIN_EXPOSURE;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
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
  controls.minDistance = 2.0;   // closer than this the 0.5 mm atlas mesh turns to wax
  controls.maxDistance = 12;
  controls.target.set(BRAIN_HOME_TARGET[0], BRAIN_HOME_TARGET[1], BRAIN_HOME_TARGET[2]);

  /* -------------------------------------------------------------------- lights */
  // Image-based light does the fill. On top of it: one warm key, up and to the right of the
  // viewer, and one cool rim from behind-left that draws the silhouette. Both are children
  // of the camera, so the brain is lit the same way from every side you orbit to, which is
  // what a specimen photograph does. No hemisphere light: it is flat ambient, and ambient is
  // what fills the grooves in. The rim is a near-neutral grey-blue: a saturated blue rim lit
  // every groove wall turned away from the key lilac-blue, which read as plastic.
  const key = new THREE.DirectionalLight(0xfff1e6, BRAIN_KEY); key.position.set(3.6, 2.4, 0.8); camera.add(key);
  const rim = new THREE.DirectionalLight(0xc8cddb, 0.85); rim.position.set(-3.6, 1.8, -9.0); camera.add(rim);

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
  // The UI starts only after this, so a slow download must not look like a dead page.
  const host = canvas.parentElement;
  let loadingEl = null;
  const loadingTimer = setTimeout(() => { loadingEl = brainShowLoading(host); }, 250);
  const brain = (await brainLoadAnatomy(renderer, opts)) || buildBrain();
  clearTimeout(loadingTimer);
  if (loadingEl) loadingEl.remove();
  const anatomy = brain.anatomy === 'atlas' ? 'atlas' : 'procedural';
  const studio = brain.surface === 'colin27' && brain.hemispheres.every(h => h.geometry.hasAttribute('ao'));
  const backdrop = brainMakeBackdrop(768, true, studio);
  scene.background = backdrop;
  groundGlow.visible = !studio;
  const creditEl = studio ? brainMountCredit(host, anatomy, brain.surface) : brainMountCredit(host, anatomy);
  scene.add(brain.group);
  const overlays = new THREE.Group(); overlays.name = 'overlays'; scene.add(overlays);
  // scene.setGhost(): the backdrop itself, laid over the brain (after it, before the overlays at
  // renderOrder 999), so the brain fades into a faint ghost. Hidden at 0, the default.
  const ghostVeil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    map: backdrop, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  }));
  ghostVeil.renderOrder = 900; ghostVeil.visible = false; ghostVeil.frustumCulled = false; ghostVeil.position.z = -0.1;   // placed every frame (update)
  camera.add(ghostVeil);
  const hemiMeshes = brain.hemispheres.map((h) => h.mesh);
  {
    const grids = new Map();   // the atlas hemispheres share one index/position buffer
    for (const m of hemiMeshes) {
      const g = m.geometry;
      if (!g.index || !g.attributes.position) continue;
      let grid = grids.get(g.index.array);
      if (!grid) { grid = brainBuildTriGrid(g); grids.set(g.index.array, grid); }
      m.raycast = (rc, out) => brainGridRaycast(m, grid, rc, out);
    }
  }
  const deepIds = new Set(brain.structureIds.filter((id) => !BRAIN_SURFACE_STRUCTURES.includes(id)));
  // A cortical patch that lies on the MEDIAL wall (the ACC) is hidden by the other hemisphere
  // from every outside view, so it gets the glass treatment too.
  // A patch on the UNDERSIDE behind the temporal pole (FFA, V4 on the fusiform/lingual gyri)
  // is covered by the cerebellum from below and by the temporal lobe from the side, so it is
  // treated the same way.
  /**
   * Area-weighted mean backward (-z) and downward (-y) normal of each cortical patch of one
   * hemisphere, from the triangles whose three corners lie in that patch: id -> { back, down }.
   * Vertex means under-count a folded patch where the decimated mesh is dense in its sulci.
   */
  function brainPatchFacing(h) {
    const out = new Map();
    const idx = h.geometry.index, pos = h.geometry.attributes.position;
    if (!idx || !pos) return out;
    const owner = new Int32Array(pos.count).fill(-1);
    const ids = [];
    for (const [id, list] of h.patchVerts) { const k = ids.push(id) - 1; for (let j = 0; j < list.length; j++) owner[list[j]] = k; }
    const acc = new Float64Array(ids.length * 3);
    const I = idx.array, P = pos.array;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], e = I[t + 2], k = owner[a];
      if (k < 0 || owner[b] !== k || owner[e] !== k) continue;
      const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
      const vx = P[3 * e] - P[3 * a], vy = P[3 * e + 1] - P[3 * a + 1], vz = P[3 * e + 2] - P[3 * a + 2];
      const ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nx = uy * vz - uz * vy;
      acc[3 * k] -= nz; acc[3 * k + 1] -= ny; acc[3 * k + 2] += Math.hypot(nx, ny, nz);
    }
    ids.forEach((id, k) => { const A = acc[3 * k + 2]; if (A > 0) out.set(id, { back: acc[3 * k] / A, down: acc[3 * k + 1] / A }); });
    return out;
  }
  brain.group.updateMatrixWorld(true);
  const medialIds = new Set();      // atlas medial-wall patches (shown by the medial cut)
  const backPatches = new Map();   // id -> [{ n: mean world normal, c: world centre }] per side, atlas only
  const cerebBox = brain.cerebellum ? new THREE.Box3().setFromObject(brain.cerebellum) : null;
  for (const h of brain.hemispheres) {
    const med = h.geometry.attributes.medial;
    const nrm = h.geometry.attributes.normal;
    const facing = anatomy === 'atlas' ? brainPatchFacing(h) : null;
    for (const [id, list] of h.patchVerts) {
      if (!list.length) continue;
      let sum = 0, down = 0, back = 0;
      for (let k = 0; k < list.length; k++) {
        if (med) sum += med.getX(list[k]);
        if (nrm) { down -= nrm.getY(list[k]); back -= nrm.getZ(list[k]); }
      }
      const fw = facing && facing.get(id);
      const backM = fw ? fw.back : back / list.length;
      const downM = fw ? fw.down : down / list.length;
      // On the atlas brain a medial-wall patch (the ACC) is view-dependent too: hidden from every
      // outside view, in plain view once the near hemisphere is cut away (scene.setCut).
      if (med && sum / list.length > BRAIN_MEDIAL_PATCH) {
        if (anatomy === 'atlas') { if (!backPatches.has(id)) backPatches.set(id, []); medialIds.add(id); }
        else deepIds.add(id);
      }
      // A patch that faces the back of the head (V1 on the atlas brain: the occipital pole and
      // the calcarine banks) cannot be seen from the front-lateral home view that Pathways keeps,
      // but it is in plain view once the camera goes round the back (Atlas flies there). So it is
      // only hidden while it faces away from the camera: see brainBackFacing(). The fallback brain
      // shows its back patches on the lateral surface and never needed this.
      if (anatomy === 'atlas' && nrm && backM > BRAIN_POSTERIOR_PATCH) {
        const n = new THREE.Vector3();
        for (let k = 0; k < list.length; k++) { n.x += nrm.getX(list[k]); n.y += nrm.getY(list[k]); n.z += nrm.getZ(list[k]); }
        n.transformDirection(h.mesh.matrixWorld);
        const c = h.mesh.localToWorld(h.patchCentroid.get(id).clone());
        if (!backPatches.has(id)) backPatches.set(id, []);
        backPatches.get(id).push({ n, c });
      }
      const c = h.patchCentroid.get(id);
      if (cerebBox && c && downM > (anatomy === 'atlas' ? BRAIN_VENTRAL_PATCH_ATLAS : BRAIN_VENTRAL_PATCH)) {
        const w = h.mesh.localToWorld(c.clone());
        // On the atlas brain an underside patch is view-dependent like a back patch: hidden from
        // the side, in plain view from below (brainBackFacing tests what the camera can see).
        if (w.z < cerebBox.max.z + 0.25) {
          if (anatomy === 'atlas') { if (!backPatches.has(id)) backPatches.set(id, []); }
          else deepIds.add(id);
        }
      }
    }
  }
  // Which cortical vertices may show through the glass as an x-ray: those of hidden patches
  // only. A lateral patch is already drawn on the nearest glass layer; x-raying it as well
  // only stacked its own hidden folds on top of it.
  const deepPatchIdx = new Set();
  CORTICAL_IDS.forEach((id, i) => { if (deepIds.has(id) || backPatches.has(id)) deepPatchIdx.add(i); });
  // What the camera can actually see of a cortical patch: rays from the camera to a sample of the
  // patch's vertices, blocked by either hemisphere, the cerebellum or the brainstem. A back patch
  // (V1) or an underside patch (FFA, V4) is hidden while too little of it is in view, and
  // scene.viewFor() turns the camera to where most of it is. Only atlas patches that CAN hide are
  // ever tested, and the answer is cached per camera position.
  const visOccluders = hemiMeshes.slice();
  const visRay = new THREE.Raycaster();
  {
    const extra = [];
    const cb = brain.structures.get('cerebellum');
    if (cb) for (const m of cb.meshes) extra.push(m);
    if (brain.brainstemMesh) extra.push(brain.brainstemMesh);
    for (const m of extra) {
      const g = m.geometry;
      if (g && g.index && g.attributes.position) {
        const grid = brainBuildTriGrid(g);
        visOccluders.push({ mesh: m, grid });
      }
    }
  }
  const visSamples = new Map();   // id -> [{ p: [world points], n: [world normals] } per side]
  function brainPatchSamples(id) {
    if (visSamples.has(id)) return visSamples.get(id);
    const out = [];
    for (const h of brain.hemispheres) {
      const list = h.patchVerts.get(id);
      const pos = h.geometry.attributes.position, nrm = h.geometry.attributes.normal;
      if (!list || !list.length || !nrm) continue;
      const step = Math.max(1, Math.floor(list.length / BRAIN_VIS_SAMPLES));
      const side = { p: [], n: [] };
      for (let k = 0; k < list.length; k += step) {
        side.p.push(h.mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(pos, list[k])));
        side.n.push(new THREE.Vector3().fromBufferAttribute(nrm, list[k]).transformDirection(h.mesh.matrixWorld));
      }
      out.push(side);
    }
    visSamples.set(id, out);
    return out;
  }
  const visHits = [];
  const visDir = new THREE.Vector3();
  /**
   * How much of a cortical patch is in view from camPos, 0..1: the share of its sample vertices that
   * no surface blocks, each weighted by how squarely it faces the camera (a sliver seen edge-on
   * scores low), for the better-seen side.
   */
  function brainVisibleFrac(id, camPos) {
    let best = 0;
    for (const side of brainPatchSamples(id)) {
      let seen = 0;
      for (let k = 0; k < side.p.length; k++) {
        const p = side.p[k];
        visDir.copy(camPos).sub(p);
        const d = visDir.length();
        visDir.multiplyScalar(1 / d);
        const facing = visDir.dot(side.n[k]);
        if (facing <= 0.05) continue;
        visRay.set(camPos, visDir.negate());
        visRay.near = 0; visRay.far = d - BRAIN_VIS_EPS;
        visHits.length = 0;
        let blocked = false;
        for (const o of visOccluders) {
          if (o.isMesh) { if (o.visible) o.raycast(visRay, visHits); }
          else if (o.mesh.visible) brainGridRaycast(o.mesh, o.grid, visRay, visHits);
          if (visHits.length) { blocked = true; break; }
        }
        if (!blocked) seen += facing;
      }
      if (side.p.length) best = Math.max(best, seen / side.p.length);
    }
    return best;
  }
  /** Where the camera is, or where it is about to be: a flight's destination decides glass up front. */
  function brainEvalCam() { return fly ? fly.toPos : camera.position; }
  const visCache = new Map();   // id -> { p: camera position, v: visible fraction }
  /** A view-dependent (back or underside) patch is hidden while too little of it is in view. */
  function brainBackFacing(id) {
    if (!backPatches.has(id)) return false;
    const cam = brainEvalCam();
    let c = visCache.get(id);
    if (!c || c.p.distanceToSquared(cam) > 0.0025) { c = { p: cam.clone(), v: brainVisibleFrac(id, cam) }; visCache.set(id, c); }
    return c.v < BRAIN_VIS_MIN;
  }
  // The medial cut: one hemisphere hidden, with the deep structures on its side, so the other
  // hemisphere's medial wall faces the camera as a solid, shaded surface. Midline structures stay
  // and turn a quiet neutral (see brainWriteStructure) instead of the near-black of a fissure.
  let cutSide = null;
  // The manual layer chooser is independent of the auto-cut and auto-glass
  // used by lessons. A camera cue from a lesson always takes ownership back.
  let inspection = null;
  const cutHidden = [];      // structure meshes the cut hid (restored exactly, nothing else touched)
  const cutWho = new Map();  // structure mesh -> 'left' | 'right' | 'mid'
  for (const [, st] of brain.structures) for (const m of st.meshes) {
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const c = m.localToWorld(m.geometry.boundingSphere.center.clone());
    cutWho.set(m, c.x > 0.05 ? 'left' : (c.x < -0.05 ? 'right' : 'mid'));
  }
  function brainApplyCut(side) {
    const next = side === 'left' || side === 'right' ? side : null;
    if (next === cutSide) return;
    paintNeeded = true;
    for (const m of cutHidden) m.visible = true;
    cutHidden.length = 0;
    cutSide = next;
    for (const h of brain.hemispheres) h.mesh.visible = cortexOpacity > 0.015 && h.side !== cutSide;
    if (cutSide) for (const [m, who] of cutWho) if (who === cutSide && m.visible) { m.visible = false; cutHidden.push(m); }
    visCache.clear();
    depthDirty = true;
  }
  /** Needs the glass to be seen right now: a deep structure, a hidden patch, or a back patch seen from the front. */
  function brainIsHidden(id) { return deepIds.has(id) || brainBackFacing(id); }
  for (const h of brain.hemispheres) {
    const rid = h.geometry.attributes.regionId;
    const n = h.geometry.attributes.position.count;
    const xr = new Float32Array(n);
    if (rid) for (let i = 0; i < n; i++) xr[i] = deepPatchIdx.has(rid.getX(i)) ? 1 : 0;
    h.geometry.setAttribute('xray', new THREE.BufferAttribute(xr, 1));
  }
  // Fold-scale cavity for the crease shading, measured once per shared surface (the two
  // hemispheres share their position buffer; the mirror does not change curvature).
  {
    const cavBy = new Map();
    for (const h of brain.hemispheres) {
      const key = h.geometry.attributes.position;
      if (!cavBy.has(key)) {
        // The atlas cortex is cut along its region borders (anatomy.js): measure on the uncut surface,
        // where every vertex has its whole ring, and carry the values onto the cut.
        const u = h.geometry.userData.cgUncut;
        const cav = u
          ? bmcLerpAttr(brainCavity({ attributes: { position: { array: u.positions }, normal: { array: u.normals } }, getIndex: () => ({ array: u.indices }) }), 1, u.nv, u.split)
          : brainCavity(h.geometry);
        cavBy.set(key, new THREE.BufferAttribute(cav, 1));
      }
      h.geometry.setAttribute('cav', cavBy.get(key));
    }
  }

  // The occipital notch: between the two occipital poles the back of the brain recedes towards the
  // midline, and the V1 surface on that floor (back-facing, so not caught by the medial test) showed
  // through the gap as a violet bridge joining the two V1 patches. `notch` is how far a posterior,
  // near-midline vertex sits in front of the back-most surface around it (same height, within
  // BRAIN_NOTCH_DX sideways): about 0 on the poles, 0.08-0.26 on that floor. The cortex shader hides a
  // selection fill past BRAIN_NOTCH_CUT unless the medial cut or the glass is on. Atlas brain only.
  {
    const notchBy = new Map();
    for (const h of brain.hemispheres) {
      const key = h.geometry.attributes.position;
      if (!notchBy.has(key)) notchBy.set(key, new THREE.BufferAttribute(anatomy === 'atlas' ? brainNotch(key.array) : new Float32Array(key.count), 1));
      h.geometry.setAttribute('notch', notchBy.get(key));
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

  // Hidden part of a highlighted HIDDEN patch (medial: ACC; ventral: FFA, V4), seen through the
  // glass shell or the cerebellum. GreaterDepth draws only where something nearer covers the
  // patch. Three guards keep it clean: only vertices flagged `xray` (hidden patches) draw; a
  // polygon offset pulls it towards the camera so where the patch IS the nearest layer the
  // depth test fails cleanly instead of flickering against the pre-pass (self z-fighting); and
  // a stencil mark lets only the first x-ray fragment per pixel through, so folds behind folds
  // do not pile up into streaks. Off on the surface style (uAlpha follows the glass).
  // Both outline widths follow the pixel ratio (set again whenever the quality tier changes it).
  const linePx = { value: BRAIN_LINE_PX * renderer.getPixelRatio() };
  const restLinePx = { value: BRAIN_REST_LINE_PX * renderer.getPixelRatio() };
  const seamU = { value: anatomy === 'atlas' ? 1 : 0 };   // 1: tint.a is the distance in from a true border (anatomy.js)
  const brainPatchXrayMat = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 }, uLinePx: linePx, uSeam: seamU },
    vertexShader: [
      'attribute float highlight; attribute vec3 hlColor; attribute vec4 tint; attribute float xray;',
      'varying float vHi; varying vec3 vHlCol; varying float vIn; varying float vXr;',
      'void main() {',
      '  vHi = highlight; vHlCol = hlColor; vIn = tint.a; vXr = xray;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform float uAlpha; uniform float uLinePx; uniform float uSeam;',
      'varying float vHi; varying vec3 vHlCol; varying float vIn; varying float vXr;',
      'void main() {',
      // a quiet see-through fill with the same thin, antialiased outline as the solid selection
      '  float fw = max(fwidth(vIn), 1e-5);',
      '  float inside = mix(clamp((vIn - 0.10) / fw + 0.5, 0.0, 1.0), 1.0, uSeam);',
      '  float line = uSeam * (1.0 - smoothstep(uLinePx - 0.75, uLinePx + 0.75, vIn / fw));',
      '  float a = inside * (0.26 + 0.50 * line) * clamp(vHi * 2.2, 0.0, 1.0);',
      '  if (vXr < 0.5 || vHi < 0.02 || a < 0.004) discard;',
      '  vec3 c = mix(vHlCol / max(vHi, 1e-4), vec3(1.0), 0.40 * line);',
      '  gl_FragColor = vec4(c, uAlpha * a);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: true, depthTest: true, depthFunc: THREE.GreaterDepth, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp,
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
    uRim: { value: 0.06 },                                     // a faint edge, not a glow
    uRimColor: { value: new THREE.Color(0xa9aec4) },
    // At rest the thirteen patches are only a hint; colour appears on selection.
    uTintMix: { value: BRAIN_TINT_QUIET },
    uSulcusAO: { value: 0.52 },                                // how dark a groove floor gets
    uMedialFade: { value: 0.0 },                               // glass only (set per frame)
    uCutOpen: { value: 0.0 },                                  // 1 while the medial cut is open
    uHiPulse: { value: 0.0 },                                  // selection breathing, set per frame
    uFocus: { value: 0.0 },                                    // 1 while a region is selected
    uGlass: { value: 0.0 },                                    // 0 surface .. 1 glass
    uFade: { value: 1.0 },                                     // whole-shell alpha (slider below 0.4)
    uGlassColor: { value: new THREE.Color(BRAIN_GLASS_COLOR) },
    uLesGrey: { value: new THREE.Color(BRAIN_LESION_GREY) },
    uLesInk: { value: new THREE.Color(BRAIN_LESION_INK) },
    uHatch: hatchPx,
    uCrease: { value: BRAIN_CREASE },
    uCreaseCol: { value: new THREE.Color(BRAIN_CREASE_COLOR) },
    uSeam: seamU,
    uLinePx: linePx,
    uRestPx: restLinePx,
  };
  brain.cortexMaterial.roughness = BRAIN_CORTEX_ROUGHNESS;
  if (anatomy === 'atlas') {
    brain.cortexMaterial.color.setHex(BRAIN_CORTEX_COLOR);
    // The atlas cerebellum carries its fissures in the geometry now; in the cortex's own tone
    // and finish it sits with the cerebrum as one tissue instead of a grey-green add-on.
    const cb = brain.structures.get('cerebellum');
    if (cb) { cb.baseColor = BRAIN_CEREBELLUM_COLOR; cb.material.roughness = BRAIN_CORTEX_ROUGHNESS + 0.06; }
    // the brainstem in the same tissue tone (it was a cold blue-grey stump with a navy glow)
    const stm = brain.brainstemMesh && brain.brainstemMesh.material;
    if (stm) { stm.color.setHex(BRAIN_CEREBELLUM_COLOR).multiplyScalar(0.94); stm.emissiveIntensity = 0; stm.roughness = BRAIN_CORTEX_ROUGHNESS + 0.06; }
  }
  // The Colin27 build supplies baked visibility. Reuse the atlas state machine,
  // including its glass depth pass, label weights, cuts and lesion controls.
  if (studio) {
    Object.assign(cortexUniforms, studioTextures(window.CG_CORTICAL_ART));
    brain.cortexMaterial.customProgramCacheKey = () => 'colin27-cortex';
    const stem = brain.brainstemMesh.material;
    stem.customProgramCacheKey = () => 'colin27-stem';
    stem.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, cortexUniforms, { uStrength: { value: 0 }, uLes: { value: 0 } });
      Object.assign(shader, studioSurface('stem'));
    };
  }
  brain.cortexMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, cortexUniforms);
    if (studio) {
      Object.assign(shader, studioSurface('cortex', !!cortexUniforms.uPaths));
      cortexShader = shader;
      return;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', [
        '#include <common>',
        'attribute float highlight;',
        'attribute float lesion;',
        'attribute float medial;',
        'attribute float depth;',
        'attribute float curv;',
        'attribute float cav;',
        'attribute float notch;',
        'attribute vec3 hlColor;',
        'attribute vec4 tint;',
        'varying float vHi;',
        'varying float vLes;',
        'varying float vMed;',
        'varying float vDep;',
        'varying float vCurv;',
        'varying float vCav;',
        'varying vec3 vHlCol;',
        'varying vec4 vTint;',
        'varying float vNotch;',
      ].join('\n'))
      .replace('#include <begin_vertex>', [
        '#include <begin_vertex>',
        'vHi = highlight; vLes = lesion; vHlCol = hlColor; vTint = tint; vMed = medial; vDep = depth; vCurv = curv; vCav = cav;',
        'vNotch = notch;',
      ].join('\n'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'uniform float uRim;',
        'uniform vec3 uRimColor;',
        'uniform float uTintMix;',
        'uniform float uSulcusAO;',
        'uniform float uMedialFade;',
        'uniform float uCutOpen;',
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
        'varying float vCav;',
        'uniform float uCrease;',
        'uniform vec3 uCreaseCol;',
        'uniform float uSeam;',
        'uniform float uLinePx;',
        'uniform float uRestPx;',
        'varying vec3 vHlCol;',
        'varying vec4 vTint;',
        'varying float vNotch;',
      ].join('\n'))
      .replace('#include <emissivemap_fragment>', [
        '#include <emissivemap_fragment>',
        // --- patch geometry: the true border, an even outline ------------------------------
        // Atlas (uSeam 1): anatomy.js cuts every triangle that straddles a border, so each triangle
        // belongs to one region and vTint.a is the distance in from the region's true border (0 on
        // it). A selection fills right up to the border; bPx, that distance over its own screen-space
        // derivative, is in device pixels, so the outline is the same width at any zoom or angle.
        // Procedural brain: vTint.a is a cone weight, cut at 0.10 with the same derivative trick.
        'float bFw = max(fwidth(vTint.a), 1e-5);',
        'float bPx = vTint.a / bFw;',
        'float bD = (vTint.a - 0.10) / bFw;',
        'float bFill = mix(clamp(bD + 0.5, 0.0, 1.0), 1.0, uSeam);',
        'float bEdge = mix(1.0 - clamp(abs(bD) - 0.6, 0.0, 1.0), 1.0 - smoothstep(uLinePx - 0.75, uLinePx + 0.75, bPx), uSeam);',
        // highlight weight; hlColor is written premultiplied by it, so this division gives the exact colour
        // Below BRAIN_FILL_FROM (Pathways' earlier steps) a part keeps only a faint fill of its accent:
        // history, not a white chalk outline.
        'float bW = max(smoothstep(' + BRAIN_FILL_FROM.toFixed(2) + ', ' + BRAIN_FILL_FULL.toFixed(2) + ', vHi), ' + BRAIN_TRACE_FILL.toFixed(2) + ' * smoothstep(0.02, 0.08, vHi));',
        // The selection outline is the procedural brain's only (its cone-weight edge is smooth). On the
        // atlas brain borders often run in a cleft, where a line showed on some edges only, doubled
        // and ragged; the crisp fill edge alone reads as the part.
        'float bL = clamp(vHi * 2.2, 0.0, 1.0) * (1.0 - uSeam);',
        'vec3 bHlCol = vHlCol / max(vHi, 1e-4);',
        // seen at a grazing angle (the far hemisphere's patch over the top edge) the fill fades out,
        // so it never reads as a stray halo along the silhouette
        'float bNv = abs(dot(normalize(normal), normalize(vViewPosition)));',
        'float bHi = bW * bFill * smoothstep(0.04, 0.22, bNv);',
        // the medial wall is lit only while the medial cut or the glass shows it: seen through the
        // midline gap from behind, V1's two calcarine banks joined its two patches into a dog-bone.
        // A crisp antialiased cut at vMed 0.5 (the old 90% fade along vMed read as a soft, smeared
        // edge on V1's inner side), plus the floor of the occipital notch, which faces back, not
        // medially, and was the violet bridge left across the gap.
        'float bMedW = max(fwidth(vMed), 1e-4);',
        'float bHide = smoothstep(0.5 - bMedW, 0.5 + bMedW, vMed);',
        'float bNoW = max(fwidth(vNotch), 1e-5);',
        'bHide = max(bHide, uSeam * smoothstep(' + BRAIN_NOTCH_CUT.toFixed(3) + ' - bNoW, ' + BRAIN_NOTCH_CUT.toFixed(3) + ' + bNoW, vNotch));',
        'bHi *= 1.0 - bHide * (1.0 - uCutOpen) * (1.0 - uGlass);',
        'float bLw = clamp(vLes * 1.8, 0.0, 1.0);',
        'float bLes = bLw * bFill;',
        // --- resting tint: the patch hue at the TISSUE's own lightness, chroma lifted ------
        // (a 55% mix into grey tissue went olive and dusty). On the atlas brain it reaches the
        // border, where a hairline separates it from its neighbour: a clean map, not feathered blots.
        'float tL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
        'vec3 tCol = vTint.rgb * (tL / max(dot(vTint.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3));',
        'tCol = max(vec3(tL) + (tCol - vec3(tL)) * ' + BRAIN_TINT_CHROMA.toFixed(2) + ', vec3(0.0));',
        'float tIn = mix(smoothstep(0.04, 0.30, vTint.a), 1.0, uSeam) * step(1e-3, vTint.r + vTint.g + vTint.b);',
        'float tRest = uTintMix * (1.0 - uFocus);',
        // the medial wall keeps its resting tint only while the medial cut shows it (from above, a
        // tinted sliver down the midline gap read as a stray stripe)
        'tIn *= 1.0 - vMed * (1.0 - uCutOpen);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, tCol, tRest * tIn);',
        'float tLine = uSeam * tIn * (1.0 - smoothstep(uRestPx - 0.6, uRestPx + 0.6, bPx));',
        'diffuseColor.rgb *= 1.0 - 0.42 * tLine * clamp(tRest / 0.5, 0.0, 1.0);',
        // --- baked fold shading ------------------------------------------------------------
        // Groove floors dark and cool, crowns lifted and warm, convex ridges a touch brighter.
        // bSul: 1 on a sulcal floor, 0 on a crown, from the depth baked off the final mesh
        // (geometry.js brainBakeCurvature), so the shade follows the actual folds.
        'float bSul = 1.0 - smoothstep(0.15, 0.85, vDep);',
        'float bCv = smoothstep(0.25, 0.75, vCurv);',
        'float bAo = mix(1.06, 1.0 - uSulcusAO, bSul) * mix(0.82, 1.06, bCv);',
        'vec3 bTone = mix(vec3(1.02, 1.0, 0.98), vec3(0.80, 0.79, 0.80), bSul);',
        'diffuseColor.rgb *= bAo * bTone;',
        // --- crease shading (fold scale, from brainCavity) --------------------------------
        // A narrow, dark, cool line where two gyral banks meet and a slightly lighter crown.
        // Two orders of magnitude sharper than the depth term above, which only knows "groove".
        // Only the cleft itself: on open sulci a wider band painted black outlines round every lip.
        'float cCr = smoothstep(0.30, 1.05, -vCav) * uCrease;',
        'float cCw = smoothstep(0.10, 1.00, vCav);',
        // --- focus: the rest of the cortex goes grey while a region is selected ------------
        'float bLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
        'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(bLum) * 0.82, uFocus * (1.0 - bHi) * ' + BRAIN_FOCUS_GREY.toFixed(2) + ');',
        // --- selection: a clean coloured fill that still shows the folds -------------------
        'float bPulse = 1.0 + uHiPulse * smoothstep(0.55, 1.0, bHi);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, bHlCol * mix(0.80, 0.42, bSul), bHi * 0.90);',
        'totalEmissiveRadiance += bHlCol * (bHi * 0.08 * bPulse);',
        // --- lesion: grey + diagonal screen-space hatching + an ink outline ----------------
        // colour-blind safe: it reads by luminance and texture, not by hue
        'float bHatch = step(0.62, fract((gl_FragCoord.x + gl_FragCoord.y) / uHatch));',
        'vec3 bLesCol = mix(uLesGrey * mix(1.0, 0.55, bSul), uLesInk, bHatch * 0.85);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, bLesCol, bLes);',
        // crease line after the fill, so a selected or lesioned patch keeps its folds
        'diffuseColor.rgb *= mix(vec3(1.0), uCreaseCol, cCr * (1.0 - 0.10 * bHi)) * (1.0 + 0.12 * cCw);',
        // --- outline: one thin line just inside the border, the accent lifted towards white;
        // a switched-off part's line is the lesion ink instead, so the two never read alike
        'float bLn = bEdge * max(bL, bLw);',
        'vec3 bLnCol = mix(mix(bHlCol, vec3(1.0), 0.62), uLesInk, step(bL, bLw));',
        'diffuseColor.rgb = mix(diffuseColor.rgb, bLnCol * 0.80, bLn * 0.90);',
        'totalEmissiveRadiance += bLnCol * (bLn * 0.55);',
        // --- fresnel rim: a cool edge that separates the silhouette from the page ----------
        'float bFres = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 3.0);',
        'totalEmissiveRadiance += uRimColor * (uRim * bFres) * (1.0 - bSul) * (1.0 - cCr) * (1.0 - bLes);',
      ].join('\n'))
      .replace('#include <aomap_fragment>', [
        '#include <aomap_fragment>',
        // cavity occlusion: a crease and a groove floor see little of the room and no highlight
        'float cAo = (1.0 - 0.80 * cCr) * mix(1.0, 0.55, bSul);',
        'reflectedLight.indirectDiffuse *= cAo;',
        'reflectedLight.indirectSpecular *= cAo * cAo;',
        'reflectedLight.directSpecular *= cAo * (1.0 - 0.5 * bSul);',
      ].join('\n'))
      .replace('#include <opaque_fragment>', [
        '#include <opaque_fragment>',
        // --- glass: a fresnel shell, nearly clear face-on, dense at grazing angles ---------
        'float gNv = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);',
        'float gF = pow(1.0 - gNv, 2.2);',
        'float gA = 0.035 + 0.80 * gF + 0.18 * bSul;',
        'gA *= 1.0 - uMedialFade * vMed;',
        'vec3 gCol = uGlassColor * (0.42 + 0.95 * gF);',
        // a lit or switched-off part stays a shaded, solid piece of tissue (folds and outline
        // included) while the rest of the cortex turns to glass round it
        'float gK = uGlass * (1.0 - max(max(bHi, bLes), bLn));',
        'gl_FragColor.rgb = mix(gl_FragColor.rgb, gCol, gK);',
        'gl_FragColor.a = clamp(mix(1.0, gA, gK) * uFade, 0.0, 1.0);',
      ].join('\n'));
    cortexShader = shader;
  };

  /* ----------------------------------------- deep-structure outline, x-ray and hatching */
  const structFx = new Map();   // id -> { hullMat, xrayMat, hulls[], xrays[], les }
  const hullRes = { value: new THREE.Vector2(1, 1) };   // drawing-buffer size, for the hull's pixel width
  // Deep structures rest as quiet neutral shapes (see BRAIN_DEEP_NEUTRAL); the cerebellum keeps its tissue tone.
  {
    let k = 0;
    const c = new THREE.Color();
    for (const [id, s] of brain.structures) {
      if (!deepIds.has(id)) continue;
      c.setHex(studio ? 0xc8a897 : BRAIN_DEEP_NEUTRAL).multiplyScalar(BRAIN_DEEP_SHADES[k++ % BRAIN_DEEP_SHADES.length]);
      s.baseColor = c.getHex();
    }
  }
  for (const [id, s] of brain.structures) {
    const fx = { hullMat: brainHullMaterial(linePx, hullRes), xrayMat: brainXrayMaterial(), hulls: [], xrays: [], les: { value: 0 } };
    for (const m of s.meshes) {
      const hull = new THREE.Mesh(m.geometry, fx.hullMat);
      hull.name = m.name + '-outline'; hull.visible = false; hull.raycast = () => {};
      m.add(hull); fx.hulls.push(hull);
      const xr = new THREE.Mesh(m.geometry, fx.xrayMat);
      xr.name = m.name + '-xray'; xr.visible = false; xr.renderOrder = 3; xr.raycast = () => {};
      m.add(xr); fx.xrays.push(xr);
    }
    const les = fx.les;
    fx.strength = { value: 0 };
    const folia = id === 'cerebellum' && anatomy === 'atlas' ? brainFoliaFrame(s.meshes[0].geometry) : null;
    s.material.onBeforeCompile = (shader) => {
      if (studio) {
        // This mutable colour includes depth, the midline cut and lesion cues.
        Object.assign(shader.uniforms, cortexUniforms, { uStrength: fx.strength, uLes: les, uRest: { value: s.material.color } });
        Object.assign(shader, studioSurface(folia ? 'cerebellum' : 'deep'));
        return;
      }
      shader.uniforms.uLes = les;
      shader.uniforms.uHatch = hatchPx;
      shader.uniforms.uLesInk = cortexUniforms.uLesInk;
      const frag = [
        '#include <emissivemap_fragment>',
        'float sHatch = step(0.62, fract((gl_FragCoord.x + gl_FragCoord.y) / uHatch));',
        'diffuseColor.rgb = mix(diffuseColor.rgb, uLesInk, sHatch * uLes * 0.85);',
      ];
      const fragHead = '#include <common>\nuniform float uLes;\nuniform float uHatch;\nuniform vec3 uLesInk;';
      if (folia) {
        shader.uniforms.uFolC = { value: folia.centre };
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vFolP;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFolP = position;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uFolC;\nvarying vec3 vFolP;')
          .replace('#include <emissivemap_fragment>', [
            '#include <emissivemap_fragment>',
            'vec2 fD = vec2(uFolC.z - vFolP.z, vFolP.y - uFolC.y);',
            // the angle round the fan, bent so each folium arcs down towards the side of the
            // hemisphere (a horseshoe round the peduncles) and rises a little over the vermis
            'float fX = vFolP.x;',
            'float fA = atan(fD.y, fD.x) - 0.45 * fX * fX + 0.05 * exp(-fX * fX * 120.0);',
            'float fPh = fA * ' + BRAIN_FOLIA_COUNT.toFixed(1) + ' + 1.7 * sin(length(fD) * 17.0 + fX * 7.0) + 0.8 * sin(fX * 23.0 - length(fD) * 9.0) + 1.6 * sin(fA * 9.0 + fX * 3.0);',
            'float fFw = fwidth(fPh);',
            'float fG = 0.5 - 0.5 * cos(fPh);',   // 0 on a line, 1 between
            // each line its own weight: most folia faint, now and then a darker fissure between lobules
            'float fN = floor(fPh / 6.2831853 + 0.5);',
            'float fH = fract(sin(fN * 12.9898) * 43758.5453);',
            'float fW = mix(0.45, 1.0, fH) + 0.9 * step(0.90, fH);',
            // gone before lines are ~4 px apart (no moire), and near the fan's centre
            'float fK = (1.0 - smoothstep(0.9, 2.2, fFw)) * smoothstep(0.02, 0.12, length(fD));',
            'diffuseColor.rgb *= 1.0 - fK * fW * ' + BRAIN_FOLIA_INK.toFixed(2) + ' * (1.0 - smoothstep(0.0, 0.20, fG));',
          ].join('\n'));
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', fragHead)
        .replace('#include <emissivemap_fragment>', frag.join('\n'));
    };
    // three caches programs by onBeforeCompile's SOURCE TEXT, which is the same closure for
    // every structure: without a distinct key the cerebellum's folia program would be reused
    // for the striatum, the hippocampus and the rest.
    s.material.customProgramCacheKey = () => studio ? (folia ? 'colin27-cerebellum' : 'colin27-deep')
      : (folia ? 'cg-structure-folia' : 'cg-structure');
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
  let paintNeeded = true, rest = .4;
  let turn = false;
  const touchScene = () => { paintNeeded = true; rest = 0; };
  controls.addEventListener('change', touchScene);
  let lastWrittenOpacity = -1;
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
  const cbGrey = new THREE.Color();
  const brainCaveColor = new THREE.Color(0x07080d);
  const brainCutColor = new THREE.Color(0x868b98);   // midline structures at the medial cut: quiet, never a black hole
  const white = new THREE.Color(0xffffff);
  const tmpColor = new THREE.Color();
  const hlFill = new THREE.Color();
  let focusAmt = 0;            // smoothed: 1 while some region is selected (weight >= 0.9)
  let focusStyle = 'context';  // scene.setFocusStyle(): 'only' hides the other deep parts round a chosen deep part
  let onlyAmt = 0;             // smoothed: 1 while that is happening

  function stateFor(map, id, make) {
    let s = map.get(id);
    if (!s) { s = make(); map.set(id, s); }
    return s;
  }
  function hlFor(id) { return stateFor(hlState, id, () => ({ cur: 0, target: 0, color: new THREE.Color(0xf2a93b), dirty: true })); }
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
        // For the conflict example only, emphasise the dorsal portion of the
        // ACC above the callosum. This soft teaching mask is in Colin27 scene
        // coordinates. It never alters the parcellation, lesions or picking.
        let strength = w;
        if (hl?.dorsal) {
          const y = a.position.getY(i), z = a.position.getZ(i);
          const rise = 0.85 * (z - 0.37) * brainStep01(0.37, 0.58, z);
          strength *= brainStep01(0.008, 0.086, y + rise);
        }
        hi[i] = strength; le[i] = lw;
        // premultiplied by the weight: the shader divides it back out (exact colour at the edge)
        hc[i * 3] = col.r * strength; hc[i * 3 + 1] = col.g * strength; hc[i * 3 + 2] = col.b * strength;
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
    if (studio && fx) fx.strength.value = w;
    const base = tmpColor.setHex(s.baseColor);
    const mat = s.material;
    mat.color.copy(base);
    // Selection speaks the same accent as a selected surface part: the fill comes in with the same
    // weight curve and strength (the cortex shader's bW), the outline below is the same thin line.
    const fillW = brainStep01(BRAIN_FILL_FROM, BRAIN_FILL_FULL, w);
    const lineW = Math.min(1, w * 2.2);
    if (hl) mat.color.lerp(hlFill.copy(hl.color).multiplyScalar(0.82), 0.90 * fillW);   // the cortex fill: accent x 0.80 on a crown
    // Others step back while one region is in focus: greyed, and through the glass also faded
    // to a ghost that no longer writes depth, so the focus structure draws solid and saturated
    // even where the striatum or the callosum sits in front of it. A lesion keeps its look.
    const back = focusAmt * (1 - Math.min(1, w * 1.5)) * (1 - lw);
    const dim = back * 0.80;
    if (dim > 0.001) {
      // the cerebellum is cortex-coloured tissue: it steps back as the cortex does (towards its own
      // grey, a step darker), not to the deep parts' dark slate, which made it a heavy blue lump
      if (id === 'cerebellum') {
        const l = 0.82 * (0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b);
        mat.color.lerp(cbGrey.setRGB(l, l, l), back * BRAIN_FOCUS_GREY);
      } else mat.color.lerp(focusGrey, dim);
    }
    mat.color.lerp(lesGrey, lw);
    const glassNow = brainGlassLevel();
    const behind = studio && inspection === 'deep' ? .79 * (1 - w) * (1 - lw) : 0;
    const ghost = id === 'cerebellum' ? glassNow * Math.max(back * .55, behind) : back * glassNow * .78;
    // Deep-part focus ('only'): every other deep part goes, the cerebellum keeps a faint shape.
    // A switched-off part stays: it is state the reader made.
    let hide = 0;
    if (onlyAmt > 0.001) {
      const other = (1 - Math.min(1, w * 1.5)) * (1 - lw);
      if (deepIds.has(id)) hide = onlyAmt * other * (1 - BRAIN_FOCUS_OTHER_DEEP);
      else if (id === 'cerebellum') hide = onlyAmt * other * (1 - BRAIN_FOCUS_HINDBRAIN / Math.max(0.05, 1 - ghost));
    }
    hide = brainClamp01(hide);
    const wantClear = ghost > 0.01 || hide > 0.01;
    mat.opacity = (1 - ghost) * (1 - hide);
    mat.visible = hide < 0.995;
    if (mat.transparent !== wantClear) { mat.transparent = wantClear; mat.depthWrite = !wantClear; mat.needsUpdate = true; }
    // On the opaque surface a deep structure is only ever seen through the 0.75 mm midline
    // fissure (and from below). Lit, it read as a bright ivory/green stripe down the fissure;
    // a real fissure is a dark cleft, so it is shaded into the cleft's dark until the glass
    // (or its own selection) brings it out.
    // The hypothalamus is the exception: its floor is the brain's own underside, seen directly
    // from below, where a fissure-dark shape read as a black glossy hole.
    const cave = deepIds.has(id) && id !== 'hypothalamus' ? (1 - glassNow) * (1 - Math.min(1, w * 2)) : 0;
    if (cave > 0.001) mat.color.lerp(cutSide ? brainCutColor : brainCaveColor, (cutSide ? 0.75 : 0.9) * cave);
    mat.emissive.copy(base);
    if (hl) mat.emissive.lerp(hl.color, fillW);
    // Depth cue (glass view): a structure on the far side recedes towards the backdrop navy.
    // Off for whatever is selected, as the cortex slider opens, and under a lesion.
    const veil = Math.min(1, brain.cortexMaterial.opacity / 0.5);
    const cue = BRAIN_DEPTH_CUE * (structDepth.get(id) || 0) * veil * (1 - w) * (1 - lw);
    if (cue > 0.001) mat.color.lerp(brainDepthTint, cue);
    const pulse = 1 + pulsePhase * brainStep01(0.55, 1.0, w);
    const caveDark = cutSide ? 0 : cave;
    mat.emissiveIntensity = (BRAIN_EMISSIVE_REST + BRAIN_EMISSIVE_GAIN * fillW)
      * pulse * (1 - 0.92 * lw) * (1 - 0.5 * cue) * (1 - caveDark);
    if (fx) {
      fx.les.value = lw;
      const showHull = lineW > 0.02 || lw > 0.02;
      if (lw > w) fx.hullMat.uniforms.uColor.value.copy(lesInk);
      else if (hl) fx.hullMat.uniforms.uColor.value.copy(hl.color).lerp(white, 0.62);
      fx.hullMat.uniforms.uAlpha.value = Math.max(lineW, Math.min(1, lw * 1.8)) * 0.9;
      for (const h of fx.hulls) h.visible = showHull;
      const xa = 0.85 * brainStep01(0.3, 1.0, w) * (1 - lw);
      if (hl) fx.xrayMat.uniforms.uColor.value.copy(hl.color);   // saturated: it is the focus
      fx.xrayMat.uniforms.uAlpha.value = xa;
      for (const x of fx.xrays) x.visible = xa > 0.01;
    }
  }

  function brainWrite(id) {
    if (brain.structures.has(id)) brainWriteStructure(id); else brainWritePatch(id);
  }

  // Only the near hemisphere lifts. Reuse the atlas geometry, lighting,
  // picking data and depth mask. The far side keeps writing opaque depth.
  const nearIndex = brain.hemispheres.findIndex(h => h.side === 'left');
  const nearShell = hemiMeshes[nearIndex];
  const peelAlpha = { value: 1 };
  let peelMaterial = null, peel = 0, peeling = false;
  function brainLift(dt) {
    if (!peeling) return;
    const to = inspection === 'cut' ? 1 : 0;
    const step = host?.classList.contains('reduced-motion') ? 1 : dt / .72;
    peel += Math.sign(to - peel) * Math.min(Math.abs(to - peel), step);
    const amount = tourEase(peel);
    peeling = Math.abs(peel - to) > 1e-6;
    if (!peeling) peel = to;
    if (peeling && !peelMaterial) {
      peelMaterial = brain.cortexMaterial.clone();
      peelMaterial.transparent = true;
      peelMaterial.depthWrite = false;
      peelMaterial.customProgramCacheKey = () => 'colin27-lift';
      peelMaterial.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, cortexUniforms, { uFade: peelAlpha });
        Object.assign(shader, studioSurface('cortex', !!cortexUniforms.uPaths));
      };
    }
    nearShell.material = peeling ? peelMaterial : brain.cortexMaterial;
    nearShell.visible = cortexOpacity > .015 && (peeling || cutSide !== 'left');
    nearShell.position.x = peeling ? .16 * amount : 0;
    if (peeling) {
      peelAlpha.value = cortexUniforms.uFade.value * (1 - amount);
      prepasses[nearIndex].visible = true;
    }
    touchScene();
  }
  function brainEndInspection() {
    if (!inspection) return;
    inspection = null;
    glassHold = 0;
    brainApplyCut(null);
    if (peel || peeling) {
      peel = 0;
      brainLift(0);
    }
  }

  /* -------------------------------------------------------- surface / glass state */
  let cortexStyle = 'auto';   // 'auto' | 'surface' | 'glass'
  let cortexOpacity = 1;
  let glassAmt = 0;           // smoothed 0..1
  let glassHold = 0;          // seconds left before auto-glass lets go
  let shellTransparent = null;

  /** Does anything on screen need to be seen THROUGH the cortex right now? */
  function brainWantsGlass() {
    if (inspection) return inspection === 'deep';
    if (cortexStyle === 'glass') return true;
    if (cortexStyle === 'surface') return false;
    // Only what is in focus calls the glass: a faint after-glow (Pathways keeps earlier steps lit at
    // 0.1) must not turn the whole brain to haze for a step that is on the surface.
    for (const id of deepIds) {
      const h = hlState.get(id); if (h && h.target > BRAIN_GLASS_FOCUS) return true;
      const l = lesState.get(id); if (l && l.target > 0.5) return true;
    }
    for (const id of backPatches.keys()) {
      const h = hlState.get(id), l = lesState.get(id);
      if (((h && h.target > BRAIN_GLASS_FOCUS) || (l && l.target > 0.5)) && brainBackFacing(id)) return true;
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
    cortexUniforms.uFade.value = fade * (1 - (1 - BRAIN_FOCUS_SHELL) * onlyAmt);
    cortexUniforms.uMedialFade.value = 0.6 * g;
    cortexUniforms.uCutOpen.value = cutSide ? 1 : 0;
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
    // only while a hidden patch is actually lit: otherwise it is a third full-cortex draw for nothing
    let hiddenLit = false;
    for (const [id, h] of hlState) if (h.cur > 0.02 && !brain.structures.has(id) && brainIsHidden(id)) { hiddenLit = true; break; }
    for (const x of patchXrays) x.visible = hiddenLit && g > 0.05 && fade > 0.5;
    // The brainstem goes see-through with the shell, so VTA, SN, LC and raphe inside it show.
    const sm = brain.brainstemMesh.material;
    const stemClear = g > 0.003 || onlyAmt > 0.003;
    sm.opacity = (1 - 0.72 * g) + (BRAIN_FOCUS_HINDBRAIN - (1 - 0.72 * g)) * onlyAmt;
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
    // three r170's Raycaster does not skip invisible objects: the medial cut hides some
    // a part hidden by the deep-part focus (material.visible false) is not there to be picked either
    const hits = raycaster.intersectObjects(brain.pickables.filter((o) => o.visible && !(o.material && o.material.visible === false)), false);
    const shellOn = brain.cortexMaterial.opacity >= 0.03 && hemiMeshes.some((m) => m.visible);
    const hh = shellOn ? raycaster.intersectObjects(hemiMeshes.filter((m) => m.visible), false) : [];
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
  let appOwnsPose = true; // changing an explanation must not undo a manual close-up
  // 'start' only, never 'change': 'change' also fires for the camera moves this file makes
  // itself, so listening to it would let the idle drift keep resetting its own timer.
  controls.addEventListener('start', () => { fly = null; brainNoteInteraction(); atHome = false; appOwnsPose = false; turn = false; });

  function brainStartFly(toPos, toTarget, duration, ease, fit) {
    appOwnsPose = true;
    turn = false;
    const still = host?.classList.contains('reduced-motion');
    fly = {
      t: 0, duration: still ? .001 : Math.max(0.05, duration), ease: ease === 'inOutCubic' ? 'inOutCubic' : 'outCubic',
      fromPos: camera.position.clone(), toPos,
      fromTgt: controls.target.clone(), toTgt: toTarget,
      // narrow screens: the end pose is fitted to the free area once the frame is known (brainFlyFit)
      fit: !!fit && (camera.aspect < 1.15 || (studio && insetOn)),
      rawPos: toPos.clone(), rawTgt: toTarget.clone(), fitKey: '',
    };
  }
  /**
   * Fit the flight's end pose so the whole brain is inside the free area (brainFitWhole). Run every
   * frame of the first half of the flight, and again only when what it depends on changes: the card
   * that opens with a selection resizes the free area a frame or two after the flight starts, and a
   * medial cut is applied just after it. Starts from the pose asked for, so refits never compound.
   */
  function brainFlyFit() {
    if (!fly || !fly.fit || fly.t > 0.5 * fly.duration) return;
    const i = insetTarget;
    const key = [i.top, i.right, i.bottom, i.left, cutSide, canvas.clientWidth, canvas.clientHeight].join(',');
    if (key === fly.fitKey) return;
    fly.fitKey = key;
    const pos = fly.rawPos.clone(), tgt = fly.rawTgt.clone();
    brainFitWhole(pos, tgt);
    fly.toPos.copy(pos); fly.toTgt.copy(tgt);
  }

  /**
   * The home pose for a given aspect ratio. Wide windows get the hand-tuned desktop pose.
   * Narrow ones lose the desktop pan, back off until the brain fits the WIDTH (portrait
   * phones used to crop it: their horizontal field of view is only ~19 degrees), and in
   * portrait lift the brain into the upper half of the screen.
   */
  let portraitPoints = null, homeRadius = 4.5;
  function brainHomePose(aspect) {
    if (studio && insetOn) {
      if (!portraitPoints) portraitPoints = new Float32Array(brainFitPoints().flatMap(q => q.p.toArray()));
      const W = canvas.clientWidth || window.innerWidth, H = canvas.clientHeight || window.innerHeight;
      const { free, zoom } = bvfFit(W, H, insetTarget);
      const fit = portraitPose(portraitPoints, H, free, zoom, THREE.MathUtils.degToRad(camera.fov), inspection);
      homeRadius = fit.distance;
      const { yaw, pitch } = fit, cp = Math.cos(pitch);
      const axis = new THREE.Vector3(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
      const x = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const y = new THREE.Vector3().crossVectors(axis, x);
      const centre = x.multiplyScalar(fit.x).addScaledVector(y, fit.y);
      return { pos: centre.clone().addScaledVector(axis, fit.distance), target: centre };
    }
    const pos = new THREE.Vector3(BRAIN_HOME_POS[0], BRAIN_HOME_POS[1], BRAIN_HOME_POS[2]);
    const target = new THREE.Vector3(BRAIN_HOME_TARGET[0], BRAIN_HOME_TARGET[1], BRAIN_HOME_TARGET[2]);
    const fwd = target.clone().sub(pos).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, brainUpAxis).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const shift = right.clone().multiplyScalar(-BRAIN_HOME_PAN);       // undo the desktop pan
    // With a view inset the projection already centres the brain in the free area: no pan.
    if (!(aspect < 1.15) && insetOn) return { pos: pos.add(shift), target: target.add(shift) };
    if (!(aspect < 1.15)) return { pos, target };
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = tanV * Math.max(0.2, aspect);
    const d0 = pos.distanceTo(target);
    // Tablet portrait (and other narrow-but-not-phone windows): the side panel is still a
    // column on the left, not a bottom sheet, so fit the brain into the strip to its right
    // and centre it there instead of hiding the frontal lobe under the list.
    const cssW = canvas.clientWidth || window.innerWidth || 0;
    // (the view inset, when there is one, already keeps the panel and the bottom sheet clear)
    const blocked = cssW > BRAIN_SHEET_MAX_W && !insetOn ? brainPanelClearPx(cssW) : 0;
    const free = blocked > 0 ? Math.max(0.4, (cssW - blocked) / cssW) : 1;
    const d = Math.min(controls.maxDistance - 0.5, Math.max(d0, 1.42 / (tanH * free)));
    if (blocked > 0) shift.addScaledVector(right, -(blocked / cssW) * d * tanH);  // brain right by half the panel
    if (aspect < 0.8 && !insetOn) shift.addScaledVector(up, -0.33 * d * tanV);     // brain into the top half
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

  /** A pose looking along -dir at the brain, pulled towards the regions' centre by `focus`. */
  function brainViewPose(dir, ids, opts) {
    const home = brainHomePose(camera.aspect);
    const target = home.target.clone();
    const focus = opts.focus != null ? opts.focus : 0.3;
    if (focus > 0) {
      const c = new THREE.Vector3();
      for (const id of ids) c.add(brainCentroid(id));
      c.multiplyScalar(1 / ids.length);
      target.lerp(c, focus);
    }
    const d = (opts.distance != null ? opts.distance : home.pos.distanceTo(home.target)) * (opts.distance != null ? brainFitScale() : 1);
    const v = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
    return { pos: target.clone().addScaledVector(v, d), target };
  }

  function brainViewFor(ids, opts) {
    if (anatomy !== 'atlas' || !ids.length) return null;
    const cort = ids.filter((id) => CORTICAL_IDS.indexOf(id) >= 0);
    // a deep structure or a medial patch is not shown by turning the camera: the glass does that
    if (cort.length !== ids.length || cort.some((id) => deepIds.has(id))) return null;
    if (!cort.some((id) => backPatches.has(id))) return null;          // all lateral: home shows them
    const score = (pos) => {
      let s = 1;
      for (const id of cort) s = Math.min(s, brainVisibleFrac(id, pos));
      return s;
    };
    const home = brainHomePose(camera.aspect);
    if (score(home.pos) >= BRAIN_VIS_MIN * 2) return null;
    let best = null;
    for (const [key, dir] of BRAIN_VIEW_DIRS) {
      const pose = brainViewPose(dir, cort, opts);
      const s = score(pose.pos);
      if (!best || s > best.s + 0.02) best = { key, s, pos: pose.pos, target: pose.target, cut: null };
    }
    // A medial-wall region: also try the medial cut (the near, left hemisphere hidden, the camera on
    // its side looking at the right hemisphere's medial wall), scored with the cut actually applied.
    if (cort.some((id) => medialIds.has(id))) {
      const was = cutSide;
      brainApplyCut('left');
      const pose = brainViewPose(BRAIN_VIEW_MEDIAL, cort, Object.assign({}, opts, { focus: opts.focus != null ? opts.focus : 0.15 }));
      const s = score(pose.pos);
      brainApplyCut(was);
      if (!best || s > best.s + 0.02) best = { key: 'medial', s, pos: pose.pos, target: pose.target, cut: 'left' };
    }
    return best && best.s >= BRAIN_VIS_MIN ? { key: best.key, pos: best.pos, target: best.target, cut: best.cut, visible: +best.s.toFixed(2) } : null;
  }

  /* -------------------------------------------------------------- quality */
  // Auto can reduce pixel density in motion. The detailed model also has a
  // fixed pixel budget; low always draws at the CSS size.
  let quality = opts.quality || 'auto';
  let tier = 'high';
  let measure = null;

  function brainTierPixelRatio() {
    if (studio) {
      const drawTier = tier === 'reduced' && rest >= .23 ? 'high' : tier;
      return portraitDpr(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1, drawTier);
    }
    const cap = tier === 'high' ? maxDpr : (tier === 'reduced' ? 1.5 : 1.0);
    return Math.min(window.devicePixelRatio || 1, cap);
  }
  function brainApplyQuality(nextTier) {
    tier = nextTier;
    renderer.setPixelRatio(brainTierPixelRatio());
    brainResize();
  }
  // The pixel ratio changes when the window moves to another screen or the page is zoomed, often
  // without a resize event: watch it, and re-read it on every resize too (brainResize).
  function brainWatchPixelRatio() {
    if (typeof window.matchMedia !== 'function') return;
    try {
      const q = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
      const on = () => { q.removeEventListener('change', on); brainResize(); brainWatchPixelRatio(); };
      q.addEventListener('change', on);
    } catch (err) { /* old browser: resize events still re-read it */ }
  }

  /* ------------------------------------------------------- free-area framing */
  // scene.setViewInset(): the top bar, the side panel and the card cover parts of the canvas. The
  // projection's centre moves to the middle of what is left (camera.setViewOffset) and the picture
  // shrinks a little where that space is too small (camera.zoom), so the home pose and every flight
  // land in the free area. Poses and the orbit target are unchanged; the inset eases, so nothing jumps.
  let insetTarget = bvfInset(null);
  let insetCur = bvfInset(null);
  let insetOn = false;
  function brainApplyView() {
    paintNeeded = true;
    const W = Math.max(1, canvas.clientWidth || window.innerWidth);
    const H = Math.max(1, canvas.clientHeight || window.innerHeight);
    const f = bvfFit(W, H, insetCur);
    camera.zoom = f.zoom;
    if (Math.abs(f.ox) < 0.25 && Math.abs(f.oy) < 0.25) {
      if (camera.view && camera.view.enabled) camera.clearViewOffset();
      camera.updateProjectionMatrix();
    } else camera.setViewOffset(W, H, f.ox, f.oy, W, H);   // updates the projection
  }
  /** The free rectangle the picture is framed in now, in canvas CSS px. */
  function brainFreeRect() {
    const W = Math.max(1, canvas.clientWidth || window.innerWidth);
    const H = Math.max(1, canvas.clientHeight || window.innerHeight);
    const i = insetTarget;
    return { left: i.left, top: i.top, right: W - i.right, bottom: H - i.bottom, width: W, height: H };
  }

  /* ---------------------------------------------- whole brain in the free area (narrow screens) */
  // A flight towards a part (Atlas's 3.5 away, the back and underside views) aims at the part, so on
  // a portrait phone the far end of the brain ran past the screen edge (the cerebellum cut off after
  // Broca, the frontal pole after V1). On a narrow screen every flight's end pose is checked against
  // the free area and, where the brain would cross its edge, the camera slides (and, only if it must,
  // backs off) until the whole brain is inside with BVF_FIT_MARGIN to spare.
  let fitPts = null;   // [{ p: world point, side: 'left'|'right'|null }], a thinned sample of the outer meshes
  function brainFitPoints() {
    if (fitPts) return fitPts;
    fitPts = [];
    const add = (mesh, side, want) => {
      const P = mesh.geometry && mesh.geometry.attributes.position;
      if (!P) return;
      mesh.updateMatrixWorld(true);
      const step = Math.max(1, Math.floor(P.count / want));
      for (let i = 0; i < P.count; i += step) fitPts.push({ p: new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld), side });
    };
    for (const h of brain.hemispheres) add(h.mesh, h.side, 1500);
    const cb = brain.structures.get('cerebellum');
    if (cb) for (const m of cb.meshes) add(m, null, 600);
    if (brain.brainstemMesh) add(brain.brainstemMesh, null, 300);
    return fitPts;
  }
  /** The brain's bounds on screen (canvas CSS px) for a camera at pos looking at tgt, framed by the target inset. */
  function brainProjectedBox(pos, tgt, side) {
    const W = Math.max(1, canvas.clientWidth || window.innerWidth);
    const H = Math.max(1, canvas.clientHeight || window.innerHeight);
    const f = bvfFit(W, H, insetTarget);
    const fwd = tgt.clone().sub(pos).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, brainUpAxis).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), tanH = tanV * camera.aspect;
    const cx = W / 2 - f.ox, cy = H / 2 - f.oy;
    const rel = new THREE.Vector3();
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const q of brainFitPoints()) {
      if (side && q.side === side) continue;
      rel.copy(q.p).sub(pos);
      const z = rel.dot(fwd);
      if (z < 0.05) continue;
      const x = cx + rel.dot(right) / (z * tanH) * f.zoom * W / 2;
      const y = cy - rel.dot(up) / (z * tanV) * f.zoom * H / 2;
      if (x < box.left) box.left = x; if (x > box.right) box.right = x;
      if (y < box.top) box.top = y; if (y > box.bottom) box.bottom = y;
    }
    return { box, zoom: f.zoom, H };
  }
  /** Move the pose (pos, tgt: Vector3, changed in place) so the whole brain is inside the free area. */
  function brainFitWhole(pos, tgt) {
    const fr = brainFreeRect();
    for (let k = 0; k < 4; k++) {
      const { box, zoom, H } = brainProjectedBox(pos, tgt, cutSide);
      if (!(box.right > box.left)) return;
      const a = bvfFrameAdjust(box, fr);
      if (a.scale <= 1.002 && Math.abs(a.dx) < 0.5 && Math.abs(a.dy) < 0.5) return;
      const off = pos.clone().sub(tgt);
      const d = Math.min(controls.maxDistance, off.length() * a.scale);
      pos.copy(tgt).addScaledVector(off.normalize(), d);
      const fwd = off.negate();
      const right = new THREE.Vector3().crossVectors(fwd, brainUpAxis).normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
      const wpp = 2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / (zoom * H);   // world per px at the target
      const shift = right.multiplyScalar(-a.dx * wpp).addScaledVector(up, a.dy * wpp);
      pos.add(shift); tgt.add(shift);
    }
  }

  /* --------------------------------------------------------------- resize */
  let lastAspectWide = null;
  /** Which home framing applies: the window shape, plus whether a tablet's side panel takes the left strip. */
  function brainFrameKey(w) {
    if (studio && insetOn) return ['portrait', w, canvas.clientHeight, ...Object.values(insetTarget)].join(':');
    return (insetOn ? 'inset:' : '') + (camera.aspect >= 1.15 ? 'wide' : (camera.aspect >= 0.8 ? 'square' : 'tall'))
      + (camera.aspect < 1.15 && w > BRAIN_SHEET_MAX_W && brainPanelClearPx(w) > 0 ? '+panel' : '');
  }
  function brainResize() {
    paintNeeded = true;
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    if (renderer.getPixelRatio() !== brainTierPixelRatio()) renderer.setPixelRatio(brainTierPixelRatio());
    renderer.setSize(w, h, false);
    hatchPx.value = BRAIN_HATCH_PX * renderer.getPixelRatio();
    linePx.value = BRAIN_LINE_PX * renderer.getPixelRatio();
    restLinePx.value = BRAIN_REST_LINE_PX * renderer.getPixelRatio();
    renderer.getDrawingBufferSize(hullRes.value);
    camera.aspect = w / h;
    brainApplyView();
    // Re-frame for the new shape, but only if the user has not moved the camera since.
    const wide = brainFrameKey(w);
    if (atHome && !fly && wide !== lastAspectWide) {
      const home = brainHomePose(camera.aspect);
      camera.position.copy(home.pos); controls.target.copy(home.target);
    }
    lastAspectWide = wide;
  }
  window.addEventListener('resize', brainResize);
  brainWatchPixelRatio();
  if (typeof ResizeObserver === 'function') { try { new ResizeObserver(brainResize).observe(canvas); } catch (e) { /* ignore */ } }
  brainResize();

  /* --------------------------------------------------------- context loss */
  let contextLost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); contextLost = true;
    if (envTarget) { try { envTarget.dispose(); } catch (err) { /* dead context */ } envTarget = null; }
    const el = document.getElementById('webgl-lost'); if (el) el.hidden = false;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    const el = document.getElementById('webgl-lost'); if (el) el.hidden = true;
    brainResize();
    api.setQuality(quality);     // re-applies the tier's pixel ratio
    brainMakeEnvironment();      // the PMREM environment map died with the context too
  });

  /* ---------------------------------------------------------------- pulses */
  const pulses = [];
  // a touch larger than with bloom, which used to spread it: a pulse must still read as a signal
  const pulseGeo = new THREE.SphereGeometry(0.064, 16, 12);

  /**
   * Centroid of one side of a paired region. With no side it is deterministic: the LEFT one,
   * the hemisphere the home view shows. It must not depend on the camera, because modes cache
   * it (Plasticity builds its link tubes once and asks again later for rings and the close-up).
   * 'near' asks for the side nearer the camera right now.
   */
  function brainCentroid(id, side) {
    const sides = sideCentroids.get(id);
    if (sides) {
      if (side === 'left' || side === 'right') return sides[side].clone();
      if (side === 'near') {
        const l = sides.left, r = sides.right;
        return (camera.position.distanceToSquared(l) <= camera.position.distanceToSquared(r) ? l : r).clone();
      }
      if (side !== 'mid' && side !== 'both') return sides.left.clone();
    }
    const c = centroids.get(id);
    return c ? c.clone() : new THREE.Vector3();
  }

  /**
   * A few world-space points on a region's outer edge (its extremes along x, y and z, plus the
   * centre), for modes that frame the camera on whole regions, not just their centres. Same side
   * rule as brainCentroid with no side: the LEFT one of a pair. Cached; the brain never moves.
   */
  const regionPointCache = new Map();
  function brainRegionPoints(id) {
    if (regionPointCache.has(id)) return regionPointCache.get(id).map((p) => p.clone());
    const c = brainCentroid(id);
    const lo = [null, null, null], hi = [null, null, null];
    const v = new THREE.Vector3();
    const take = (p) => {
      for (let k = 0; k < 3; k++) {
        if (!lo[k] || p.getComponent(k) < lo[k].getComponent(k)) lo[k] = p.clone();
        if (!hi[k] || p.getComponent(k) > hi[k].getComponent(k)) hi[k] = p.clone();
      }
    };
    if (CORTICAL_IDS.indexOf(id) >= 0) {
      const h = brain.hemispheres.find((x) => x.side === 'left') || brain.hemispheres[0];
      const list = h && h.patchVerts.get(id);
      const pos = h && h.geometry.getAttribute('position');
      if (list && pos) {
        const step = Math.max(1, Math.floor(list.length / 400));
        for (let k = 0; k < list.length; k += step) { v.fromBufferAttribute(pos, list[k]); h.mesh.localToWorld(v); take(v); }
      }
    } else if (brain.structures.has(id)) {
      const box = new THREE.Box3();
      for (const m of brain.structures.get(id).meshes) {
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        box.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
        const mid = box.getCenter(v);
        if (mid.x < -0.02 && sideCentroids.has(id)) continue;   // the right copy of a pair
        take(box.min); take(box.max);
        take(new THREE.Vector3(box.min.x, box.max.y, box.min.z)); take(new THREE.Vector3(box.max.x, box.min.y, box.max.z));
      }
    }
    const out = [c].concat(lo.filter(Boolean), hi.filter(Boolean));
    regionPointCache.set(id, out);
    return out.map((p) => p.clone());
  }

  /* ------------------------------------------------------------- name-tag anchor */
  // Where a chosen part's name hangs from (scene.labelPoint): the highest point of the part on screen
  // that the camera actually sees, so the name sits above the part and never covers it. Candidates are
  // a fixed sample of the part's vertices; the ray tests run only when the camera pose changed, and
  // the chosen world point is projected again on every call (cheap), so the tag rides an easing inset.
  const tagSamples = new Map();   // id -> [{ mesh, p: [world], n: [world normals] | null }]
  function brainTagSamples(id) {
    if (tagSamples.has(id)) return tagSamples.get(id);
    const out = [];
    const v = new THREE.Vector3();
    if (brain.structures.has(id)) {
      for (const m of brain.structures.get(id).meshes) {
        const pos = m.geometry.attributes.position;
        const step = Math.max(1, Math.floor(pos.count / BRAIN_TAG_SAMPLES));
        const g = { mesh: m, p: [], n: null };
        for (let k = 0; k < pos.count; k += step) g.p.push(m.localToWorld(v.fromBufferAttribute(pos, k).clone()));
        out.push(g);
      }
    } else {
      for (const h of brain.hemispheres) {
        const list = h.patchVerts.get(id);
        const pos = h.geometry.attributes.position, nrm = h.geometry.attributes.normal;
        if (!list || !list.length || !nrm) continue;
        const step = Math.max(1, Math.floor(list.length / BRAIN_TAG_SAMPLES));
        const g = { mesh: h.mesh, p: [], n: [] };
        for (let k = 0; k < list.length; k += step) {
          g.p.push(h.mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(pos, list[k])));
          g.n.push(new THREE.Vector3().fromBufferAttribute(nrm, list[k]).transformDirection(h.mesh.matrixWorld));
        }
        out.push(g);
      }
    }
    tagSamples.set(id, out);
    return out;
  }
  /** Can the camera see world point p? Blocked by any visible surface in between (not by the glass shell). */
  function brainPointSeen(camPos, p, skipHemis) {
    visDir.copy(camPos).sub(p);
    const d = visDir.length();
    visDir.multiplyScalar(1 / d);
    visRay.set(camPos, visDir.negate());
    visRay.near = 0; visRay.far = d - BRAIN_VIS_EPS;
    visHits.length = 0;
    for (const o of visOccluders) {
      if (o.isMesh) { if (o.visible && !skipHemis) o.raycast(visRay, visHits); }
      else if (o.mesh.visible && o.mesh.material.visible !== false && o.mesh.material.opacity > 0.5) brainGridRaycast(o.mesh, o.grid, visRay, visHits);
      if (visHits.length) return false;
    }
    return true;
  }
  let tagCache = null;   // { id, key, p: Vector3 | null, deep }
  const tagProj = new THREE.Vector3();
  function brainLabelAnchor(id) {
    const glassy = brainGlassLevel() > 0.5;
    const key = [camera.position.x, camera.position.y, camera.position.z, controls.target.x, controls.target.y, controls.target.z]
      .map((x) => x.toFixed(3)).join(',') + '|' + cutSide + '|' + glassy + '|' + onlyAmt.toFixed(1);
    if (tagCache && tagCache.id === id && tagCache.key === key) return tagCache;
    const isStruct = brain.structures.has(id);
    const deep = isStruct && deepIds.has(id);
    const cam = camera.position;
    const toCam = new THREE.Vector3();
    let groups = brainTagSamples(id).filter((g) => g.mesh.visible && g.mesh.material.visible !== false);
    // a paired deep part: the copy nearer the camera
    if (isStruct && groups.length > 1) {
      let best = null, bd = Infinity;
      for (const g of groups) {
        const c = g.p.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, g.p.length));
        const d = c.distanceToSquared(cam);
        if (d < bd) { bd = d; best = g; }
      }
      groups = [best];
    }
    let pick = null, pickSeen = -1;
    const cw = Math.max(1, canvas.clientWidth || window.innerWidth), ch = Math.max(1, canvas.clientHeight || window.innerHeight);
    for (const g of groups) {
      const pts = [];
      let cx = 0, seenN = 0;
      for (let k = 0; k < g.p.length; k++) {
        const p = g.p[k];
        tagProj.copy(p).project(camera);
        const onScreen = tagProj.z < 1 && Math.abs(tagProj.x) <= 1 && Math.abs(tagProj.y) <= 1;
        let seen = onScreen;
        if (seen && g.n) seen = toCam.copy(cam).sub(p).normalize().dot(g.n[k]) > BRAIN_TAG_FACING;
        // a deep part is seen through the glass; a surface part (or the cerebellum) only where nothing covers it
        if (seen && !deep) seen = brainPointSeen(cam, p, glassy);
        // in canvas px (y down), so the anchor rule's pixel tolerance means what it says
        const px = (tagProj.x + 1) / 2 * cw, py = (1 - tagProj.y) / 2 * ch;
        pts.push({ x: px, y: py, seen });
        cx += px;
        if (seen) seenN++;
      }
      if (!pts.length) continue;
      const k = bvfAnchorIndex(pts, cx / pts.length);
      if (k >= 0 && seenN > pickSeen) { pickSeen = seenN; pick = g.p[k]; }
    }
    tagCache = { id, key, p: pick ? pick.clone() : null, deep };
    return tagCache;
  }
  /** The tag anchor of a part in client CSS px: { x, y, seen, deep }; seen false when no point of it is in view. */
  function brainLabelPoint(id) {
    if (!centroids.has(id)) return null;
    const a = brainLabelAnchor(id);
    const r = canvas.getBoundingClientRect();
    const W = r.width || canvas.clientWidth || 1, H = r.height || canvas.clientHeight || 1;
    tagProj.copy(a.p || brainCentroid(id, 'near')).project(camera);
    return { x: r.left + (tagProj.x + 1) / 2 * W, y: r.top + (1 - tagProj.y) / 2 * H, seen: !!a.p && tagProj.z < 1, deep: a.deep };
  }

  /* ------------------------------------------------------------------- API */
  const api = {
    THREE, renderer, camera, scene, controls,
    brain,
    regionIds,
    /** 'atlas' (meshes baked from the Allen HRA 3D 2020 + MASSP 2.0) or 'procedural' (the fallback). */
    anatomy,
    /** The on-canvas data credit (a <details> element), for modes that want to point at it. */
    creditElement: creditEl,

    /**
     * World-space centre of a region. `side` is 'left' | 'right' | 'near' (nearer the camera
     * now) | 'mid' (both-sides mean); omitted, a paired region resolves to the LEFT side
     * (fixed, so cached positions stay valid), an unpaired one to its own centre.
     */
    centroid(id, side) {
      return brainCentroid(id, side);
    },

    /** World points on the region's outer edge (see brainRegionPoints): fit these, not the centroid, to keep a whole region on screen. */
    regionPoints(id) {
      return brainRegionPoints(id);
    },

    /** Re-fit the home framing after the side panel folds or opens (only while the camera is home). */
    refit() {
      const key = brainFrameKey(Math.max(1, canvas.clientWidth || window.innerWidth));
      if (atHome && key !== lastAspectWide) {
        const home = brainHomePose(camera.aspect);
        brainStartFly(home.pos, home.target, 0.6);
      }
      lastAspectWide = key;
    },

    /** World-space bounding box of the whole brain (a copy). */
    brainBox() { return brainBounds.clone(); },

    /**
     * Frame the picture in the part of the canvas that chrome leaves free: {top, right, bottom, left}
     * in CSS px (panels.js measures the top bar, the side panel and the card). The view eases there
     * (options.instant snaps); the home pose re-fits when the inset turns on or off and the camera is home.
     */
    setViewInset(inset, options = {}) {
      const before = insetTarget;
      insetTarget = bvfInset(inset);
      if (options.instant) { insetCur = Object.assign({}, insetTarget); brainApplyView(); }
      const on = bvfInsetOn(insetTarget);
      if (on !== insetOn || (studio && on && Object.keys(insetTarget).some(k => before[k] !== insetTarget[k]))) {
        insetOn = on;
        if (options.instant && atHome) {
          const home = brainHomePose(camera.aspect);
          fly = null;
          camera.position.copy(home.pos); controls.target.copy(home.target);
          controls.update();
          lastAspectWide = brainFrameKey(canvas.clientWidth);
        } else if (atHome) api.refit();
        else if (studio && !fly && on && !controls.autoRotate && appOwnsPose) {
          const pos = camera.position.clone(), target = controls.target.clone();
          brainFitWhole(pos, target);
          if (options.instant) { camera.position.copy(pos); controls.target.copy(target); controls.update(); }
          else brainStartFly(pos, target, .42);
        }
      }
      return insetTarget;
    },
    /** The inset asked for last (a copy), and the free rectangle it leaves in canvas CSS px. */
    get viewInset() { return Object.assign({}, insetTarget); },
    freeRect() { return brainFreeRect(); },

    /**
     * Where a part's name tag hangs from, in client CSS px: { x, y, seen, deep } (null for an unknown id).
     * The highest point of the part on screen that the camera sees (a deep part: through the glass);
     * seen is false when the part is turned away or off screen. Read-only; the ray tests are cached per
     * camera pose, so calling it every frame costs a projection while the camera is still.
     */
    labelPoint(id) { return brainLabelPoint(id); },
    /** True for a deep structure (one the glass shows): the hippocampus, the thalamus, … */
    isDeep(id) { return deepIds.has(id) && brain.structures.has(id); },

    /**
     * 'only': while a deep part is chosen (highlighted at 0.9 or more), it is the only solid deep thing;
     * the other deep parts are hidden, the cerebellum and brainstem faint, and the glass shell a faint
     * outline. 'context' (default): the other parts stay as quiet ghosts round it.
     */
    setFocusStyle(style) { focusStyle = style === 'only' ? 'only' : 'context'; return focusStyle; },
    get focusStyle() { return focusStyle; },

    highlight(id, weight = 1, colorHex = 0xf2a93b, portion = null) {
      if (!centroids.has(id)) return;
      const s = hlFor(id);
      s.target = Math.max(0, Math.min(1, weight));
      s.color.setHex(colorHex);
      s.dorsal = studio && id === 'acc' && portion === 'dorsal';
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
      brainEndInspection();
      brainApplyCut(null);
      const duration = options.duration != null ? options.duration : 0.85;
      const p = (typeof target === 'string') ? api.centroid(target) : target.clone();
      // fromHome: aim as from the home pose, not from wherever the reader turned the brain (Atlas's "Show it again")
      const home = options.fromHome ? brainHomePose(camera.aspect) : null;
      const camDir = home ? home.pos.clone().sub(home.target) : camera.position.clone().sub(controls.target);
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
        // never from well below: after a deep part (seen from a low angle) a surface part was
        // flown to from underneath, and the brainstem ran off the bottom of the screen
        camDir.normalize();
        if (camDir.y < -0.12) { camDir.y = -0.12; camDir.normalize(); }
        if (camDir.lengthSq() < 1e-6) camDir.set(0, 0.4, 1);
        camDir.normalize();
      }
      let d = Math.min(controls.maxDistance, dist);
      // A deep part on a narrow (phone) screen: the whole see-through brain round it must fit the
      // width, so aim half way to the brain's centre and stand at least at the home distance (aimed
      // at the part itself, the frontal pole ran off the screen's edge).
      if (camera.aspect < 1.15 && out.length() <= 0.55) {
        const h = brainHomePose(camera.aspect);
        p.lerp(h.target, 0.5);
        d = Math.max(d, Math.min(controls.maxDistance, h.pos.distanceTo(h.target)));
      }
      // On a tall screen the bottom card covers the lower half, so aim a little BELOW the
      // region: it then lands in the top half, where the home pose puts the brain too.
      // Where the side panel is still a left column on a narrow window (portrait tablet), aim
      // left of the region too, so it lands in the middle of the strip the panel leaves free.
      if (camera.aspect < 1.15 && !insetOn) {
        const fwd = camDir.clone().negate();
        const right = new THREE.Vector3().crossVectors(fwd, brainUpAxis).normalize();
        const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
        const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const cssW = canvas.clientWidth || window.innerWidth || 0;
        if (cssW > BRAIN_SHEET_MAX_W) p.addScaledVector(right, -(brainPanelClearPx(cssW) / cssW) * d * tanV * camera.aspect);
        if (camera.aspect < 0.8) p.addScaledVector(up, -0.33 * d * tanV);
      }
      brainNoteInteraction();
      atHome = false;
      // The camera looks along the ray through the part, but orbits round the point of that ray
      // nearest the brain's centre: orbiting round a point on the surface swung the brain's body at
      // the camera, huge, under the card and off the screen.
      const pos = p.clone().addScaledVector(camDir, d);
      const centre = brainHomePose(camera.aspect).target;
      const along = centre.clone().sub(pos).dot(camDir.clone().negate());
      const pivot = pos.clone().addScaledVector(camDir, -Math.min(d + 1.2, Math.max(d, along)));
      brainStartFly(pos, pivot, duration, options.ease, true);
    },

    /**
     * Fly to an exact camera position and orbit target (both Vector3). For modes that choreograph the
     * camera and need to return to a stored pose; flyTo() re-aims toward the surface and cannot do that.
     * options.fit: on a narrow screen, slide the end pose so the whole brain stays in the free area
     * (a viewFor() pose); off by default, so a choreographed close-up is flown exactly.
     */
    /**
     * The view that shows these regions best, or null when the home view already does (or when
     * nothing would: a deep structure or a medial patch, which the glass shows instead). Returns
     * { key, pos, target } for flyToPose; `key` names the view so a mode can skip a re-flight.
     * opts.distance (default: the home distance) and opts.focus (0 = brain centre, 1 = the
     * regions' centre; default 0.3) shape the pose. Atlas brain only.
     */
    viewFor(ids, opts = {}) {
      return brainViewFor(Array.isArray(ids) ? ids : [ids], opts);
    },

    /**
     * The medial cut: 'left' | 'right' hides that hemisphere and the deep structures on its side
     * (picking skips them), null restores the whole brain. viewFor() asks for it (view.cut) for a
     * medial-wall region; resetView() and flyTo() clear it, so it never leaks into another view.
     */
    setCut(side) { brainEndInspection(); brainApplyCut(side); return cutSide; },
    get inspection() { return inspection; },
    inspectLayer(layer) {
      if (!['surface', 'cut', 'deep'].includes(layer)) return;
      inspection = layer;
      glassHold = 0;
      api.setCortexOpacity(1);
      brainApplyCut(layer === 'cut' ? 'left' : null);
      peeling = studio && !!nearShell && (peel > 0 || layer === 'cut');
      const home = brainHomePose(camera.aspect);
      brainNoteInteraction();
      brainStartFly(home.pos, home.target, .86, 'inOutCubic');
      atHome = true;
      touchScene();
    },
    /** World-space samples for the separate Plasticity story camera. Read-only. */
    shellPoints() { return brainFitPoints().map(q => q.p); },
    get cut() { return cutSide; },

    flyToPose(pos, target, options = {}) {
      brainEndInspection();
      const duration = options.duration != null ? options.duration : 0.85;
      brainNoteInteraction();
      atHome = false;
      brainStartFly(pos.clone(), target.clone(), duration, options.ease, options.fit === true);
    },

    /** Ease back to the home pose. {ifMoved: true} does nothing when the camera is already home (idle drift aside). */
    resetView(options = {}) {
      if (inspection) atHome = false;
      brainEndInspection();
      brainApplyCut(null);
      if (options.ifMoved && atHome && !fly) return;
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
      for (const h of brain.hemispheres) h.mesh.visible = o > 0.015 && h.side !== cutSide;
      brainApplyShell();
      depthDirty = true;    // with the shell open, nothing should still be receding behind it
    },

    /**
     * 'auto' (default): an opaque surface that turns to glass by itself while a deep
     * structure is highlighted, lesioned or pulsing. 'surface' / 'glass' pin one look.
     */
    setCortexStyle(style) {
      const wasPinned = cortexStyle === 'glass';
      cortexStyle = (style === 'surface' || style === 'glass') ? style : 'auto';
      if (cortexStyle === 'surface' || (wasPinned && cortexStyle === 'auto')) glassHold = 0;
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

    /** The explicit orbit and zoom tools are independent of the idle drift. */
    setOrbit(on) {
      if (on) { atHome = false; fly = null; appOwnsPose = false; }
      turn = !!on;
      brainNoteInteraction();
    },
    get orbit() { return turn; },
    get viewScale() { return homeRadius / camera.position.distanceTo(controls.target); },
    zoomBy(factor) {
      if (!Number.isFinite(factor) || factor <= 0) return;
      const end = fly && fly.zoom ? fly.toPos : camera.position;
      const axis = end.clone().sub(controls.target);
      const d = THREE.MathUtils.clamp(axis.length() / factor, controls.minDistance, controls.maxDistance);
      const pos = controls.target.clone().addScaledVector(axis.normalize(), d);
      atHome = false;
      brainNoteInteraction();
      brainStartFly(pos, controls.target.clone(), .24);
      fly.zoom = true;
      appOwnsPose = false;
      touchScene();
    },

    /** Ghost the brain behind the overlays: 0 (default) = untouched, 1 = gone. Neurons sets it and resets it to 0 on exit. */
    setGhost(v) {
      const g = Math.max(0, Math.min(1, Number(v) || 0));
      if (g !== ghostVeil.material.opacity) paintNeeded = true;
      ghostVeil.material.opacity = g;
      ghostVeil.visible = g > 0;
      return g;
    },
    get ghost() { return ghostVeil.visible ? ghostVeil.material.opacity : 0; },

    /**
     * How strongly the thirteen cortical patches are coloured at rest: 0..1, or 'atlas' /
     * 'quiet' for the two tuned looks. Default
     * BRAIN_TINT_QUIET (a hint, so a narrating mode's highlights pop); the Atlas asks for
     * BRAIN_TINT_ATLAS so the regions read as regions. Selection still greys the rest.
     */
    setRegionTint(v) {
      const n = v === 'atlas' ? (studio ? .34 : BRAIN_TINT_ATLAS) : (v === 'quiet' ? (studio ? 0 : BRAIN_TINT_QUIET) : Number(v) || 0);
      const t = Math.max(0, Math.min(1, n));
      if (t !== cortexUniforms.uTintMix.value) paintNeeded = true;
      cortexUniforms.uTintMix.value = t;
      return t;
    },
    get regionTint() { return cortexUniforms.uTintMix.value; },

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
    /** Always false since the sharpness round (no post-processing); kept for modes that ask. */
    get bloomEnabled() { return false; },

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
      const deep = brainIsHidden(fromId) || brainIsHidden(toId);
      return new Promise((resolve) => { pulses.push({ curve, dot, mat, t: 0, duration, resolve, deep }); });
    },

    addOverlay(o) { if (o) { overlays.add(o); touchScene(); } },
    removeOverlay(o) { if (o) { overlays.remove(o); touchScene(); } },

    update(dt) {
      if (contextLost) return;
      const now = performance.now();
      sceneTime += dt;
      rest += dt;
      pulsePhase = BRAIN_PULSE_AMP * Math.sin(sceneTime * BRAIN_PULSE_HZ * 2 * Math.PI);
      if (studio && !overlays.children.length) pulsePhase = 0;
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
      const kf = host?.classList.contains('reduced-motion') ? 1 : 1 - Math.exp(-dt * BRAIN_GLASS_RATE);
      const focusMoving = Math.abs(focusAmt - wantFocus) > 0.002;
      focusAmt = focusMoving ? focusAmt + (wantFocus - focusAmt) * kf : wantFocus;
      cortexUniforms.uFocus.value = focusAmt;
      let wantOnly = 0;
      if (focusStyle === 'only') {
        for (const id of deepIds) { const h = hlState.get(id); if (h && h.target >= 0.9 && brain.structures.has(id)) { wantOnly = 1; break; } }
      }
      const onlyMoving = Math.abs(onlyAmt - wantOnly) > 0.002;
      onlyAmt = onlyMoving ? onlyAmt + (wantOnly - onlyAmt) * kf : wantOnly;
      if (brainWantsGlass()) glassHold = BRAIN_GLASS_HOLD; else glassHold = Math.max(0, glassHold - dt);
      const glassTarget = glassHold > 0 ? 1 : 0;
      const glassBefore = brainGlassLevel();
      if (Math.abs(glassAmt - glassTarget) > 0.002) {
        glassAmt += (glassTarget - glassAmt) * kf;
        depthDirty = true;
      } else glassAmt = glassTarget;
      brainApplyShell();
      brainLift(dt);
      const glassMoving = brainGlassLevel() !== glassBefore || cortexOpacity !== lastWrittenOpacity;
      lastWrittenOpacity = cortexOpacity;

      for (const id of touched) brainWrite(id);
      // The depth cue, focus and the selection breath are camera- and time-driven, so the
      // structures need a rewrite whenever the view moves or something is lit up.
      const depthMoved = brainUpdateDepth();
      for (const id of brain.structureIds) {
        if (touched.has(id)) continue;
        const hl = hlState.get(id), les = lesState.get(id);
        const w = hl ? hl.cur : 0;
        if (depthMoved || focusMoving || onlyMoving || glassMoving || w > 0.005 || (les && les.cur > 0.005)) brainWriteStructure(id);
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
        brainFlyFit();
        fly.t += dt;
        const ft = Math.min(1, fly.t / fly.duration);
        // ease-out (default) for clicks; in-out for choreographed moves that start from rest (Plasticity)
        const e = fly.ease === 'inOutCubic' ? brainEaseInOutCubic(ft) : brainEaseOutCubic(ft);
        if (studio && insetOn && (fly.fit || atHome)) {
          // Interpolate on an orbit. A straight chord through V1 can otherwise
          // take the camera through the front of the cortex on the way round.
          const a = new THREE.Spherical().setFromVector3(fly.fromPos.clone().sub(fly.fromTgt));
          const b = new THREE.Spherical().setFromVector3(fly.toPos.clone().sub(fly.toTgt));
          const k = tourEase(ft), mix = (u, v) => u + (v - u) * k;
          const end = tourTurn(a.theta, b.theta);
          const lift = Math.sin(k * Math.PI) * Math.min(.12, Math.abs(end - a.theta) * .045);
          controls.target.lerpVectors(fly.fromTgt, fly.toTgt, k);
          camera.position.setFromSphericalCoords(mix(a.radius, b.radius) * (1 + lift),
            mix(a.phi, b.phi), mix(a.theta, end)).add(controls.target);
        } else {
          camera.position.lerpVectors(fly.fromPos, fly.toPos, e);
          controls.target.lerpVectors(fly.fromTgt, fly.toTgt, e);
        }
        if (fly.t >= fly.duration) fly = null;
      }
      // Idle drift. The CAMERA orbits the target — the brain group is never rotated, because
      // every centroid, pulse curve and overlay is cached in world space.
      if (idleRotate && !fly && !pulses.length && !turn && sceneTime - lastInteractAt > BRAIN_IDLE_DELAY) {
        idleRamp = Math.min(1, idleRamp + dt / BRAIN_IDLE_RAMP);
        idleOffset.copy(camera.position).sub(controls.target)
          .applyAxisAngle(brainUpAxis, BRAIN_IDLE_SPEED * idleRamp * dt);
        camera.position.copy(controls.target).add(idleOffset);
      } else if (idleRamp) {
        idleRamp = 0;
      }
      if (turn) {
        idleOffset.copy(camera.position).sub(controls.target).applyAxisAngle(brainUpAxis, .22 * dt);
        camera.position.copy(controls.target).add(idleOffset);
      }
      const ins = bvfEase(insetCur, insetTarget, 1 - Math.exp(-dt * BRAIN_INSET_RATE));
      if (ins.moving || ins.inset.top !== insetCur.top || ins.inset.right !== insetCur.right
        || ins.inset.bottom !== insetCur.bottom || ins.inset.left !== insetCur.left) { insetCur = ins.inset; brainApplyView(); }
      controls.update();
      if (touched.size || focusMoving || onlyMoving || glassMoving || depthMoved || ins.moving ||
          fly || turn || idleRamp || overlays.children.length) touchScene();
      if (ghostVeil.visible) {   // fill the view exactly (an offset view too), so the backdrop lines up with scene.background
        const e = camera.projectionMatrix.elements, D = 0.1;
        ghostVeil.scale.set(2 * D / e[0] * 1.02, 2 * D / e[5] * 1.02, 1);
        ghostVeil.position.set(e[8] * D / e[0], e[9] * D / e[5], -D);
      }

      // pulses
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.t += dt;
        const u = Math.min(1, p.t / p.duration);
        p.dot.position.copy(p.curve.getPoint(u));
        const s = 0.6 + 0.9 * Math.sin(Math.PI * u);
        p.dot.scale.setScalar(s);
        p.mat.opacity = 0.45 + 0.55 * Math.sin(Math.PI * u);
        if (u >= 1) {
          overlays.remove(p.dot); p.mat.dispose(); pulses.splice(i, 1);
          p.resolve();
        }
      }

      // Slow devices may lower sampling while moving. Restore full detail for the
      // last frame and keep that frame on screen without re-drawing it at 60 Hz.
      if (studio && tier === 'reduced' && renderer.getPixelRatio() !== brainTierPixelRatio()) brainResize();
      if (measure && (!studio || paintNeeded)) {
        measure.frames++;
        if (measure.frames > 30) measure.sum += dt;
        if (measure.frames >= 90) {
          const avg = measure.sum / (measure.frames - 30);
          if (avg > 0.022) brainApplyQuality('reduced');
          measure = null;
        }
      }
    },

    render(force = false) {
      if (contextLost || (studio && !paintNeeded && !force)) return;
      renderer.render(scene, camera);
      paintNeeded = false;
    },

    // --- extras used by the Atlas / verification -------------------------------
    regionColor,
    cortexShader() { return cortexShader; },
    /** Share (0..1) of a cortical region's better-seen side that is in view from `pos` (default: the camera). */
    visibleFraction(id, pos) { return brainVisibleFrac(id, pos || camera.position); },
    /** Real per-frame triangle count: one plain scene render, reported. */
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
