// ui/region-tag.js — the chosen part's everyday name, on the brain: an 8 px dot on the part, a thin
// 22 px stem, the name unboxed with a dark halo. One tag at a time; aria-hidden (the card names the part).
// It hides while the camera moves and comes back once the view has been still for a moment, and only
// where the part is in view; it never leaves the free area (so never sits on the card, the top bar or
// the side panel). Atlas, Pathways and Scenario drive it from lateUpdate. No top-level side effects.

/** Dot size, stem length and the gap between the stem and the name, in CSS px (match 10-brain.css). */
export const RTAG_DOT = 8;
export const RTAG_STEM = 22;
export const RTAG_GAP = 3;
/** Seconds the view must be still before the tag comes back. */
export const RTAG_SETTLE = 0.2;

/**
 * Where the tag goes. pt: the anchor {x, y} in CSS px; safe: the free rectangle {left, top, right, bottom};
 * size: the name's {w, h}. The name sits above the dot on a stem; it flips below when it would cross the
 * top of the free area, slides sideways to stay inside it, and is hidden when the dot is outside it or the
 * name fits neither way. Returns {hidden} or {hidden:false, x, y, below, lx, ly}. Pure: node-tested.
 */
export function rtagPlace(pt, safe, size) {
  if (!pt || !safe || !size) return { hidden: true };
  const m = RTAG_DOT / 2 + 2;
  if (!(pt.x >= safe.left + m && pt.x <= safe.right - m && pt.y >= safe.top + m && pt.y <= safe.bottom - m)) return { hidden: true };
  if (size.w > safe.right - safe.left) return { hidden: true };
  const reach = RTAG_DOT / 2 + RTAG_STEM + RTAG_GAP;
  let below = false;
  let ly = pt.y - reach - size.h;
  if (ly < safe.top) {
    below = true;
    ly = pt.y + reach;
    if (ly + size.h > safe.bottom) return { hidden: true };
  }
  const lx = Math.min(Math.max(pt.x - size.w / 2, safe.left), safe.right - size.w);
  return { hidden: false, x: pt.x, y: pt.y, below, lx, ly };
}

let rtagEl = null;
let rtagName = '';
let rtagSize = null;
let rtagStill = 0;
let rtagLastCam = null;
let rtagShownBox = null;   // the name's box while it is on screen, for the hover label to avoid
let rtagState = 'hidden';

function rtagMake() {
  if (rtagEl && rtagEl.isConnected) return rtagEl;
  const host = document.getElementById('app') || document.body;
  rtagEl = document.createElement('div');
  rtagEl.id = 'region-tag';
  rtagEl.className = 'region-tag';
  rtagEl.setAttribute('aria-hidden', 'true');
  rtagEl.innerHTML = '<span class="rt-stem"></span><span class="rt-dot"></span><span class="rt-name"></span>';
  host.appendChild(rtagEl);
  return rtagEl;
}

/** Remove the tag (a mode's exit). */
export function rtagRemove() {
  if (rtagEl) rtagEl.remove();
  rtagEl = null; rtagName = ''; rtagSize = null; rtagShownBox = null; rtagLastCam = null; rtagState = 'hidden';
}

function rtagHide() {
  if (rtagEl) rtagEl.classList.remove('on');
  rtagShownBox = null;
}

/** The name's box while the tag is showing ({left, top, right, bottom}), else null. */
export function rtagBox() { return rtagShownBox; }

/**
 * Once per frame, after the camera moved (lateUpdate). id: the part to name, or null for none; name: its
 * everyday name in the page language. Returns 'shown' | 'moving' | 'away' (still, but the part is turned
 * away or off screen) | 'hidden' (nothing chosen, or no room).
 */
export function rtagUpdate(dt, app, id, name) {
  const sc = app && app.scene;
  if (!id || !sc || !sc.labelPoint) { rtagHide(); rtagState = 'hidden'; return rtagState; }
  const el = rtagMake();
  if (name !== rtagName) {
    rtagName = name;
    el.querySelector('.rt-name').textContent = name;
    rtagSize = null;
    rtagStill = 0;
  }
  // moving: the camera or its target changed since the last frame (a flight, a drag, the damping after it)
  const c = sc.camera.position, t = sc.controls.target;
  const now = [c.x, c.y, c.z, t.x, t.y, t.z];
  const moved = !rtagLastCam || now.some((v, k) => Math.abs(v - rtagLastCam[k]) > 1e-4);
  rtagLastCam = now;
  if (moved) { rtagStill = 0; rtagHide(); rtagState = 'moving'; return rtagState; }
  rtagStill += dt;
  if (rtagStill < RTAG_SETTLE) return rtagState;
  const lp = sc.labelPoint(id);
  if (!lp || !lp.seen) { rtagHide(); rtagState = 'away'; return rtagState; }
  if (!rtagSize) {
    const n = el.querySelector('.rt-name');
    rtagSize = { w: n.offsetWidth || 0, h: n.offsetHeight || 0 };
    if (!rtagSize.w) { rtagSize = null; return rtagState; }
  }
  const fr = sc.freeRect ? sc.freeRect() : null;
  const r = sc.renderer.domElement.getBoundingClientRect();
  const safe = fr ? { left: r.left + fr.left, top: r.top + fr.top, right: r.left + fr.right, bottom: r.top + fr.bottom }
    : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  const p = rtagPlace(lp, safe, rtagSize);
  if (p.hidden) { rtagHide(); rtagState = 'hidden'; return rtagState; }
  el.style.setProperty('--rt-x', p.x.toFixed(1) + 'px');
  el.style.setProperty('--rt-y', p.y.toFixed(1) + 'px');
  el.style.setProperty('--rt-lx', p.lx.toFixed(1) + 'px');
  el.style.setProperty('--rt-ly', p.ly.toFixed(1) + 'px');
  el.classList.toggle('below', p.below);
  el.classList.add('on');
  rtagShownBox = { left: p.lx, top: p.ly, right: p.lx + rtagSize.w, bottom: p.ly + rtagSize.h };
  rtagState = 'shown';
  return rtagState;
}
