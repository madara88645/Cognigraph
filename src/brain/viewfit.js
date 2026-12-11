// brain/viewfit.js — pure maths for framing the brain in the free part of the screen (scene.setViewInset)
// and for the name tag's anchor. No DOM, no THREE: node-tested in tests/view-inset.test.mjs.

/**
 * How much of the canvas a framing designed for the whole canvas really needs, as a share of its width
 * and height. A wide window's home pose fills about half the width and two thirds of the height; a
 * portrait phone's fills the whole width and about two fifths of the height.
 */
export const BVF_NEED_WIDE = { w: 0.56, h: 0.74 };
export const BVF_NEED_TALL = { w: 1.0, h: 0.42 };
/** Never shrink the picture below this to make it fit (a tiny brain is worse than a cropped one). */
export const BVF_MIN_ZOOM = 0.5;

/** A clean inset in CSS px: four finite numbers, none below 0. */
export function bvfInset(v) {
  const o = v || {};
  const n = (x) => (Number.isFinite(+x) && +x > 0 ? +x : 0);
  return { top: n(o.top), right: n(o.right), bottom: n(o.bottom), left: n(o.left) };
}

/** True when the inset moves the picture at all. */
export function bvfInsetOn(v) {
  const i = bvfInset(v);
  return i.top + i.right + i.bottom + i.left > 0.5;
}

/**
 * The camera's view offset and zoom for a canvas of W x H CSS px with these insets. The picture's
 * centre (the orbit target) moves to the centre of the free rectangle (ox, oy: the setViewOffset
 * offsets) and, where the free rectangle is smaller than what the framing needs, the picture shrinks
 * about that centre (zoom), never below BVF_MIN_ZOOM. The pixel scale is otherwise unchanged.
 */
export function bvfFit(W, H, inset) {
  const i = bvfInset(inset);
  const w = Math.max(1, W), h = Math.max(1, H);
  const fw = Math.max(1, w - i.left - i.right), fh = Math.max(1, h - i.top - i.bottom);
  const need = w / h >= 1.15 ? BVF_NEED_WIDE : BVF_NEED_TALL;
  const zoom = Math.max(BVF_MIN_ZOOM, Math.min(1, (fw / w) / need.w, (fh / h) / need.h));
  return { ox: (i.right - i.left) / 2, oy: (i.bottom - i.top) / 2, zoom, free: { x: i.left, y: i.top, w: fw, h: fh } };
}

/** One eased step of the inset towards its target (k: 0..1 this frame); snaps within half a pixel. */
export function bvfEase(cur, target, k) {
  const out = {};
  let moving = false;
  for (const s of ['top', 'right', 'bottom', 'left']) {
    const d = target[s] - cur[s];
    if (Math.abs(d) <= 0.5) out[s] = target[s];
    else { out[s] = cur[s] + d * k; moving = true; }
  }
  return { inset: out, moving };
}

/**
 * Where the name tag hangs from: of the candidate points (screen px, y down, `seen` true when the
 * camera sees that point of the part), the one highest on screen among the seen ones, so the name
 * sits above the part and never covers it. Ties go to the point nearer the part's middle (cx).
 * Returns the index, or -1 when no point is seen.
 */
export function bvfAnchorIndex(pts, cx) {
  let best = -1;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    if (!p || !p.seen) continue;
    if (best < 0) { best = k; continue; }
    const b = pts[best];
    if (p.y < b.y - 2 || (Math.abs(p.y - b.y) <= 2 && Math.abs(p.x - cx) < Math.abs(b.x - cx))) best = k;
  }
  return best;
}
