// A shared time axis for the spike raster, membrane trace and firing rates.
// Advance by whole physical pixels. In particular, many partial frames must
// add up to the same distance as a single step through the same simulation.
export function nsPlotWindow(width, now, span, previous) {
  const scale = width / span;
  const edge = Math.floor(now * scale);
  const shift = previous == null || previous > edge ? width : Math.min(width, edge - previous);
  return { edge, shift, x: t => width - 1 + Math.floor(t * scale) - edge };
}

/** Draw the new strip from time-stamped samples. A resize, an expanded
 * details element or a paused recording can use exactly the same operation
 * to reconstruct the entire plot. No screenshot scaling. */
export function nsPlotStrip(plot, now, span, times, draw) {
  if (!plot) return;
  const { cv, ctx, dpr } = plot, w = cv.width, h = cv.height;
  const { edge, shift, x } = nsPlotWindow(w, now, span, plot.edge);
  if (!shift && plot.time === now) return;
  plot.edge = edge;
  plot.time = now;
  if (shift > 0 && shift < w) {
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(cv, -shift, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  // Refresh the partial column too. Several spikes can land in it before
  // one pixel of simulation time has elapsed. Include a sample on its left
  // so a line crossing the strip boundary has a continuous stroke.
  const left = Math.max(0, w - shift - Math.ceil(2 * dpr));
  ctx.clearRect(left, 0, w - left, h);
  let first = times.length;
  while (first && x(times[first - 1]) >= left - dpr) first--;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, 0, w - left, h);
  ctx.clip();
  ctx.lineWidth = Math.max(1, dpr);
  ctx.lineJoin = 'round';
  draw(ctx, h, dpr, Math.max(0, first - 1), k => x(times[k]));
  ctx.restore();
}

/** Keep the entire title bar inside the stage, even after a viewport shrink. */
export function nsPlotPosition(x, y, w, h, vw, vh, top) {
  return {
    left: Math.round(Math.max(8, Math.min(vw - w - 8, x))),
    top: Math.round(Math.max(top, Math.min(vh - h - 8, y))),
  };
}
