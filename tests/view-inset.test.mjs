// The free-area framing (scene.setViewInset) and the name tag on the brain: the pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bvfInset, bvfInsetOn, bvfFit, bvfEase, bvfAnchorIndex, bvfFrameAdjust, BVF_FIT_MARGIN, BVF_MIN_ZOOM } from '../src/brain/viewfit.js';
import { uiFreeInset } from '../src/ui/panels.js';
import { rtagPlace, rtagMotionPx, RTAG_DOT, RTAG_STEM, RTAG_GAP, RTAG_STILL_PX, RTAG_SETTLE } from '../src/ui/region-tag.js';

test('bvfInset cleans its input; bvfInsetOn is false only for no inset', () => {
  assert.deepEqual(bvfInset(null), { top: 0, right: 0, bottom: 0, left: 0 });
  assert.deepEqual(bvfInset({ top: 80, right: -3, bottom: 'x', left: NaN }), { top: 80, right: 0, bottom: 0, left: 0 });
  assert.equal(bvfInsetOn(null), false);
  assert.equal(bvfInsetOn({ right: 428 }), true);
});

test('bvfFit moves the picture centre to the middle of the free area and keeps its scale when it fits', () => {
  // desktop 1440x900, top bar 78, card column 428 on the right, disclaimer 30
  const f = bvfFit(1440, 900, { top: 78, right: 428, bottom: 30, left: 0 });
  assert.equal(f.ox, 214);            // half the right inset: the centre slides left
  assert.equal(f.oy, -24);            // (30 - 78) / 2: the centre slides down below the bar
  assert.equal(f.zoom, 1);
  assert.deepEqual(f.free, { x: 0, y: 78, w: 1012, h: 792 });
  // the free centre is where the picture centre lands: W/2 - ox, H/2 - oy
  assert.equal(1440 / 2 - f.ox, f.free.x + f.free.w / 2);
  assert.equal(900 / 2 - f.oy, f.free.y + f.free.h / 2);
});

test('bvfFit shrinks the picture where the free area is too small, never below the floor', () => {
  // side panel open as well: 660 px of 1440 left
  const both = bvfFit(1440, 900, { top: 78, right: 428, bottom: 30, left: 352 });
  assert.ok(both.zoom < 1 && both.zoom > 0.75, `zoom ${both.zoom}`);
  // phone 390x844, sheet at rest (about 220 px) leaves room; opened to 62vh it does not
  assert.equal(bvfFit(390, 844, { top: 66, bottom: 230 }).zoom, 1);
  const open = bvfFit(390, 844, { top: 66, bottom: 0.62 * 844 + 50 });
  assert.ok(open.zoom < 0.75 && open.zoom >= BVF_MIN_ZOOM, `zoom ${open.zoom}`);
  assert.equal(bvfFit(390, 844, { top: 400, bottom: 400 }).zoom, BVF_MIN_ZOOM);
});

test('bvfEase moves towards the target and snaps within half a pixel', () => {
  const a = bvfEase({ top: 0, right: 0, bottom: 0, left: 0 }, { top: 100, right: 0, bottom: 0, left: 0 }, 0.5);
  assert.equal(a.inset.top, 50); assert.equal(a.moving, true);
  const b = bvfEase({ top: 99.7, right: 0, bottom: 0, left: 0 }, { top: 100, right: 0, bottom: 0, left: 0 }, 0.1);
  assert.equal(b.inset.top, 100); assert.equal(b.moving, false);
});

test('the tag anchor is the highest seen point; ties go to the middle; nothing seen gives -1', () => {
  const pts = [{ x: 10, y: 50, seen: true }, { x: 40, y: 20, seen: false }, { x: 90, y: 30, seen: true }, { x: 52, y: 31, seen: true }];
  assert.equal(bvfAnchorIndex(pts, 50), 3);   // 30 and 31 tie within 2 px; 52 is nearer the middle
  assert.equal(bvfAnchorIndex(pts, 95), 2);
  assert.equal(bvfAnchorIndex([{ x: 0, y: 0, seen: false }], 0), -1);
});

test('uiFreeInset: desktop card column and open panel; phone bottom sheet and timeline; never too small', () => {
  const bar = { bottom: 68 };
  const card = { left: 1028, top: 720, width: 400 };
  assert.deepEqual(uiFreeInset({ vw: 1440, vh: 900, narrow: false, bar, card, panel: null, timeline: null }), { top: 78, right: 424, bottom: 30, left: 0 });
  assert.deepEqual(uiFreeInset({ vw: 1440, vh: 900, narrow: false, bar, card, panel: { right: 352 }, timeline: null }).left, 364);
  // desktop Pathways: the timeline is a band at the bottom between the panels
  assert.equal(uiFreeInset({ vw: 1440, vh: 900, narrow: false, bar, card, panel: null, timeline: { top: 810 } }).bottom, 100);
  // phone: the card is the bottom sheet, the panel (an overlay) is ignored
  const phone = uiFreeInset({ vw: 390, vh: 844, narrow: true, bar: { bottom: 58 }, card: { left: 12, top: 620, width: 366 }, panel: { right: 378 }, timeline: null });
  assert.deepEqual(phone, { top: 68, right: 0, bottom: 234, left: 0 });
  // the sheet opened to 62vh: at least a quarter of the height stays free
  const open = uiFreeInset({ vw: 390, vh: 844, narrow: true, bar: { bottom: 58 }, card: { left: 12, top: 844 - 40 - 523, width: 366 }, panel: null, timeline: null });
  assert.ok(844 - open.top - open.bottom >= 0.25 * 844 - 1, JSON.stringify(open));
  // no chrome: no inset
  assert.deepEqual(uiFreeInset({ vw: 800, vh: 600, narrow: false }), { top: 0, right: 0, bottom: 30, left: 0 });
});

test('rtagPlace: the name above the dot on its stem, flipped below under the top edge, kept inside, hidden outside', () => {
  const safe = { left: 0, top: 78, right: 1012, bottom: 870 };
  const size = { w: 90, h: 17 };
  const a = rtagPlace({ x: 500, y: 400 }, safe, size);
  assert.equal(a.hidden, false); assert.equal(a.below, false);
  assert.equal(a.ly, 400 - (RTAG_DOT / 2 + RTAG_STEM + RTAG_GAP) - 17);
  assert.equal(a.lx, 455);
  const b = rtagPlace({ x: 500, y: 100 }, safe, size);
  assert.equal(b.below, true); assert.equal(b.ly, 100 + RTAG_DOT / 2 + RTAG_STEM + RTAG_GAP);
  assert.equal(rtagPlace({ x: 1005, y: 400 }, safe, size).lx, 1012 - 90);   // slides left, never onto the card
  assert.equal(rtagPlace({ x: 1100, y: 400 }, safe, size).hidden, true);    // the dot is under the card
  assert.equal(rtagPlace({ x: 500, y: 60 }, safe, size).hidden, true);      // under the top bar
  assert.equal(rtagPlace(null, safe, size).hidden, true);
});

test('bvfFrameAdjust: a brain that fits is left alone; one past an edge slides back in; one too big backs off first', () => {
  // phone 390x844: top bar 66, bottom sheet from 600
  const free = { left: 0, top: 66, right: 390, bottom: 600 };
  const m = BVF_FIT_MARGIN;
  assert.deepEqual(bvfFrameAdjust({ left: 40, top: 150, right: 350, bottom: 420 }, free), { scale: 1, dx: 0, dy: 0 });
  // Broca at 3.5 away: the cerebellum ran 30 px past the right edge
  const a = bvfFrameAdjust({ left: 80, top: 190, right: 420, bottom: 490 }, free);
  assert.equal(a.scale, 1);
  assert.equal(a.dx, 390 - m - 420);
  assert.equal(a.dy, 0);
  // wider than the free area: backs off just enough, then centres, and the result is inside
  const b = bvfFrameAdjust({ left: -60, top: 100, right: 460, bottom: 480 }, free);
  assert.ok(b.scale > 1);
  const cx = 195;
  const l = cx + (-60 - cx) / b.scale + b.dx, r = cx + (460 - cx) / b.scale + b.dx;
  assert.ok(l >= m - 0.01 && r <= 390 - m + 0.01, `${l}..${r}`);
  // off the bottom (into the sheet): slides up
  const c = bvfFrameAdjust({ left: 40, top: 300, right: 350, bottom: 640 }, free);
  assert.equal(c.dy, 600 - m - 640);
});

test('rtagMotionPx: screen motion in CSS px; the damping tail after a drag counts as still well before it ends', () => {
  const a = [4.5, 0, 0, 0, 0, 0];
  assert.equal(rtagMotionPx(a, a, 40, 900), 0);
  assert.equal(rtagMotionPx(null, a, 40, 900), Infinity);
  // a 0.01 rad orbit step at 4.5 away on a 900 px tall canvas: about 12 px
  const b = [4.5 * Math.cos(0.01), 0, 4.5 * Math.sin(0.01), 0, 0, 0];
  const px = rtagMotionPx(a, b, 40, 900);
  assert.ok(px > 11 && px < 13.5, String(px));
  // OrbitControls damping (0.075 per frame) after a brisk drag (0.03 rad a frame), at 60 frames a second:
  // the old test (any coordinate moving 1e-4, about 0.04 px) held the tag back half a second and more
  // after the picture had slowed below RTAG_STILL_PX; at 30 frames a second, twice that.
  let v = 0.03, ang = 0, prev = [4.5, 0, 0, 0, 0, 0], oldStill = null, newStill = null;
  for (let f = 1; f < 600; f++) {
    v *= 1 - 0.075; ang += v;
    const now = [4.5 * Math.cos(ang), 0, 4.5 * Math.sin(ang), 0, 0, 0];
    if (oldStill === null && now.every((x, k) => Math.abs(x - prev[k]) <= 1e-4)) oldStill = f / 60;
    if (newStill === null && rtagMotionPx(prev, now, 40, 900) <= RTAG_STILL_PX) newStill = f / 60;
    prev = now;
  }
  assert.ok(newStill < oldStill - 0.45, `${newStill} vs ${oldStill}`);
  assert.ok(RTAG_SETTLE <= 0.3);
});
