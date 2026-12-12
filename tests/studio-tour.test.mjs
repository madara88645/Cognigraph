import test from 'node:test';
import assert from 'node:assert/strict';
import { tourFit, tourTurn, tourEase, portraitDpr, portraitPose } from '../src/brain/portrait.js';
import { uiFreeInset } from '../src/ui/panels.js';
import { uiCameraTools } from '../src/ui/camera-tools.js';
import { bvfFit } from '../src/brain/viewfit.js';
import { tourRegions, tourStops, tourLayer, tourSearch, tourDescriptions } from '../demo/regions.js';
import { CORTICAL_IDS } from '../src/brain/parcellation.js';
import { I18N_TRD_REGIONS } from '../src/lib/i18n-tr-regions.js';
import { REGIONS } from '../src/data/regions.js';

const rad = Math.PI / 180;

test('camera shortcuts defer to editors, dialogs and the active mode, and reflect the current pose', t => {
  const events = {}, elements = {};
  const listen = (name, fn) => { events[name] = fn; };
  for (const key of ['tools', 'scale', 'plus', 'minus', 'reset', 'orbit', 'fit']) {
    elements['stage-' + key] = {
      offsetWidth: 42, click() { this.onclick(); },
      setAttribute(name, value) { this[name] = value; },
    };
  }
  elements['how-drawer'] = { hidden: true };
  elements['lab-overlay'] = { hidden: true };
  globalThis.window = { addEventListener: listen };
  globalThis.document = {
    documentElement: { lang: 'tr' }, addEventListener: listen,
    getElementById: key => elements[key], fullscreenEnabled: false,
  };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const scene = {
    orbit: false, viewScale: 1, setOrbit(on) { this.orbit = on; },
    zoomBy(n) { this.viewScale *= n; }, resetView() { this.viewScale = 1; },
  };
  const refresh = uiCameraTools({ scene });
  const key = (key, options = {}) => events.keydown({ key, preventDefault() {}, ...options });
  refresh();
  assert.equal(elements['stage-fit'].hidden, true);
  assert.equal(elements['stage-scale'].textContent, '%100');
  for (const opts of [{ ctrlKey: true }, { isComposing: true }, { defaultPrevented: true }, { target: { closest: () => true } }]) key('+', opts);
  assert.equal(scene.viewScale, 1);
  for (const id of ['lab-overlay', 'how-drawer']) {
    elements[id].hidden = false;
    key('D');
    assert.equal(scene.orbit, false);
    elements[id].hidden = true;
  }
  key('+'); refresh();
  assert.equal(elements['stage-scale'].textContent, '%119');
  key('D'); key('d', { repeat: true }); refresh();
  assert.equal(elements['stage-orbit']['aria-pressed'], 'true');
  key('Escape'); refresh();
  assert.equal(elements['stage-orbit']['aria-pressed'], 'false');
  elements['stage-orbit'].click();
  document.hidden = true;
  events.visibilitychange();
  assert.equal(scene.orbit, false);
  elements['stage-reset'].click();
  assert.equal(scene.viewScale, 1);
  elements['stage-tools'].offsetWidth = 0;
  key('d');
  assert.equal(scene.orbit, false);
});

test('the reading column, right library, rail and bottom controls leave the correct stage', () => {
  const layout = {
    vw: 1440, vh: 900, narrow: false, bar: { bottom: 80 },
    card: { left: 63, width: 374, right: 437, top: 381 },
    rail: { left: 1340 }, foot: { top: 843 },
  };
  assert.deepEqual(uiFreeInset(layout), { top: 90, right: 108, bottom: 65, left: 449 });
  const open = { ...layout, rail: null, panel: { left: 1040, right: 1377, width: 337 } };
  assert.deepEqual(uiFreeInset(open), { top: 90, right: 412, bottom: 65, left: 449 });
  const tablet = { vw: 820, vh: 1180, narrow: false, bar: { bottom: 101 },
    card: { left: 70, top: 780, width: 680 }, rail: { left: 763 }, timeline: { top: 718 } };
  assert.deepEqual(uiFreeInset(tablet), { top: 111, right: 65, bottom: 472, left: 0 });
  const phone = { vw: 375, vh: 700, narrow: true, bar: { bottom: 56 },
    card: { left: 18, top: 391, width: 339 }, toolbar: { bottom: 97 } };
  assert.deepEqual(uiFreeInset(phone), { top: 102, right: 0, bottom: 319, left: 0 });
  const landscape = { ...phone, vw: 667, vh: 375, card: { left: 18, top: 98, width: 293 },
    panel: { left: 12, right: 352 }, timeline: { top: 291 } };
  assert.deepEqual(uiFreeInset(landscape), { top: 102, right: 0, bottom: 94, left: 323 });
});

for (const layer of ['surface', 'cut', 'deep']) test(layer + ' camera uses the measured crop and the full canvas field of view only once', () => {
  const points = [-.81, .6, .64, .9, .48, -.64, .3, -.94, -.7, -.25, .01, 1.15, .04, .35, -1.15];
  for (const [w, h, inset] of [
    [1440, 900, { left: 449, right: 412, top: 90, bottom: 65 }],
    [820, 1180, { top: 111, right: 65, bottom: 472 }],
    [375, 700, { top: 102, bottom: 319 }],
  ]) {
    const { free, zoom } = bvfFit(w, h, inset);
    const fit = portraitPose(points, h, free, zoom, 40 * rad, layer);
    assert.equal(fit.yaw, { surface: 83, cut: 90, deep: 66 }[layer] * Math.PI / 180);
    const a = Math.cos(fit.yaw), b = Math.sin(fit.yaw), c = Math.cos(fit.pitch), s = Math.sin(fit.pitch);
    const f = .5 * h * zoom / Math.tan(20 * rad);
    let coverage = 0;
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i], y = points[i + 1], z = points[i + 2];
      const front = b * x + a * z;
      const scale = f / (fit.distance - s * y - c * front);
      assert.ok(scale > 0);
      const u = (a * x - b * z - fit.x) * scale;
      const v = (c * y - s * front - fit.y) * scale;
      coverage = Math.max(coverage, 2 * Math.abs(u) / free.w, 2 * Math.abs(v) / free.h);
    }
    assert.ok(coverage > .93 && coverage < .95, 'unexpected fit at ' + w + 'x' + h);
  }
});

test('the still frame has extra samples up to the pixel budget and low mode uses the native CSS size', () => {
  assert.equal(portraitDpr(1440, 900, 1, 'high'), 1.45);
  assert.equal(portraitDpr(375, 700, 3, 'high'), 2.65);
  assert.equal(portraitDpr(375, 700, 3, 'reduced'), 1.5);
  assert.equal(portraitDpr(375, 700, 3, 'low'), 1);
  for (const [w, h] of [[2560, 1440], [1440, 900], [390, 844], [3840, 2160]]) {
    const px = portraitDpr(w, h, 3, 'high');
    assert.ok(px >= 1 && w * h * px * px <= Math.max(4400001, w * h));
  }
});

test('the five stops, search and layer choices agree with all 28 regions', () => {
  const names = tourRegions.map(r => r[0]);
  assert.deepEqual([...names].sort(), REGIONS.map(r => r.id).sort());
  for (const [id, name, type, yaw, pitch] of tourRegions) {
    assert.ok(name && type && (tourDescriptions[id] || I18N_TRD_REGIONS[id]?.plain), id);
    assert.ok(Math.abs(yaw) <= 180 && Math.abs(pitch) < 90, name);
    const layer = tourLayer(id, CORTICAL_IDS);
    if (id === 'acc') assert.equal(layer, 'cut');
    else assert.equal(layer, CORTICAL_IDS.includes(id) || id === 'cerebellum' ? 'surface' : 'deep');
  }
  assert.equal(tourLayer(null, CORTICAL_IDS), 'surface');
  assert.equal(new Set(tourStops).size, 5);
  for (const id of tourStops) assert.ok(names.includes(id) && tourDescriptions[id]);
  assert.equal(tourSearch('  İŞİTME KORTEKSİ  '), 'isitme korteksi');
  assert.equal(tourSearch('Bağlantı'), 'baglanti');
});

test('a camera crossing the back of the brain takes the shorter arc and eases to a stop', () => {
  for (const [start, target, expected] of [[179, -178, 182], [-171, 179, -181], [725, 0, 720]]) {
    assert.ok(Math.abs(tourTurn(start * rad, target * rad) / rad - expected) < 1e-6);
  }
  assert.equal(tourEase(-1), 0);
  assert.equal(tourEase(.5), .5);
  assert.equal(tourEase(2), 1);
  assert.ok(tourEase(.01) < .00002 && tourEase(.99) > .99998);
  for (let i = 1; i <= 100; i++) assert.ok(tourEase(i / 100) > tourEase((i - 1) / 100));
});

test('no region preset clips a perspective view at rest, including narrow portrait screens', () => {
  // A deliberately asymmetric volume including the low back of the cerebellum.
  const points = [-.81, .6, .64, .9, .48, -.64, .3, -.94, -.7, -.25, .01, 1.15, .04, .35, -1.15];
  const fov = 29 * rad;
  for (const [, , , az, el] of tourRegions) {
    const yaw = az * rad, pitch = el * rad;
    const a = Math.cos(yaw), b = Math.sin(yaw), c = Math.cos(pitch), s = Math.sin(pitch);
    for (const aspect of [.42, .86, 1, 1.6, 2.8]) {
      const fit = tourFit(points, yaw, pitch, aspect, fov);
      let extent = 0;
      for (let i = 0; i < points.length; i += 3) {
        const x = points[i], y = points[i + 1], z = points[i + 2];
        const near = b * x + a * z;
        const h = (fit.distance - s * y - c * near) * Math.tan(fov / 2);
        assert.ok(h > 0);
        const u = (a * x - b * z - fit.x) / (h * aspect);
        const v = (c * y - s * near - fit.y) / h;
        extent = Math.max(extent, Math.abs(u), Math.abs(v));
      }
      assert.ok(extent > .93 && extent < .95, String(extent));
    }
  }
});
