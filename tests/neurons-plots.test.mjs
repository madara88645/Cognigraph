import test from 'node:test';
import assert from 'node:assert/strict';
import { nsPlotWindow, nsPlotPosition, nsPlotStrip } from '../src/modes/neurons-plots.js';

test('one simulated second advances a third of a recording, independent of refresh rate', () => {
  for (const step of [1, 2, 10, 20, 100, 1000]) {
    let edge = 0, total = 0;
    for (let ms = step; ms <= 1000; ms += step) {
      const win = nsPlotWindow(900, ms, 3000, edge);
      edge = win.edge;
      total += win.shift;
    }
    assert.equal(total, 300);
  }
});

test('a new canvas replays its full time window while paused and skips unchanged frames', () => {
  const counts = [];
  const ctx = { save() {}, restore() {}, clearRect() {}, beginPath() {}, rect() {}, clip() {} };
  const seq = [10, 1400, 2600, 3500, 5000], draw = (_, h, dpr, first, x) => {
    counts.push(seq.map((t, k) => x(k)).filter(x => x >= 0));
    assert.ok(first <= 2);
  };
  for (const width of [300, 900]) {
    const plot = { cv: { width, height: 150 }, ctx, dpr: 1 };
    nsPlotStrip(plot, 5000, 3000, seq, draw);
    nsPlotStrip(plot, 5000, 3000, seq, draw);
  }
  assert.deepEqual(counts, [[59, 149, 299], [179, 449, 899]]);
});

test('a skipped interval or a restarted simulation invalidates the previous plot', () => {
  assert.equal(nsPlotWindow(800, 0, 3000, 500).shift, 800);
  assert.equal(nsPlotWindow(800, 4100, 3000, 20).shift, 800);
  assert.equal(nsPlotWindow(800, 0, 3000).shift, 800);
});

test('dragging or using the arrow keys cannot strand the expanded plot controls offscreen', () => {
  const pos = (x, y) => nsPlotPosition(x, y, 680, 450, 1200, 720, 98);
  assert.deepEqual(pos(-500, -900), { left: 8, top: 98 });
  assert.deepEqual(pos(800, 700), { left: 512, top: 262 });
  assert.deepEqual(pos(180, 140), { left: 180, top: 140 });
});
