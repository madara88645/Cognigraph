import { uiFrameSync, hoverLabel } from './panels.js';

// Direct controls for the same orbit target that pointer and touch gestures use.
export function uiCameraTools(app) {
  const id = s => document.getElementById('stage-' + s);
  const rail = id('tools'), scale = id('scale'), orbit = id('orbit'), full = id('fit');
  const view = app.scene;
  const root = document.getElementById('app');
  const focus = id('focus'), restore = id('restore');
  const layers = document.getElementById('brain-layers');
  const buttons = layers ? [...layers.querySelectorAll('button')] : [];
  const slider = document.getElementById('cortex-opacity');
  const isolated = () => !!root?.classList.contains('stage-only');
  const clean = on => {
    if (!restore || on === isolated()) return;
    root.classList.toggle('stage-only', on);
    restore.hidden = !on;
    hoverLabel(null);
    uiFrameSync();
    (on ? restore : focus).focus({ preventScroll: true });
  };
  if (focus) focus.onclick = () => clean(true);
  if (restore) restore.onclick = () => {
    clean(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  for (const button of buttons) button.onclick = () => {
    if (app.mode?.clearSelection) app.mode.clearSelection(app);
    slider.value = '1';
    view.inspectLayer(button.dataset.layer);
    hoverLabel(null);
  };
  const stop = () => { if (view.orbit) view.setOrbit(false); };
  id('plus').onclick = () => view.zoomBy(1.19);
  id('minus').onclick = () => view.zoomBy(1 / 1.19);
  id('reset').onclick = () => { stop(); view.resetView(); };
  orbit.onclick = () => view.setOrbit(!view.orbit);
  full.hidden = !document.fullscreenEnabled;
  full.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { full.hidden = true; }
  };
  document.addEventListener('fullscreenchange', () => {
    full.setAttribute('aria-pressed', String(!!document.fullscreenElement));
    clean(!!document.fullscreenElement);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  const shortcuts = new Map([['+', 'plus'], ['=', 'plus'], ['-', 'minus'], ['f', 'fit'], ['d', 'orbit']]);
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey || !rail.offsetWidth ||
        e.target?.closest?.('input,select,textarea,[contenteditable=true]') ||
        !document.getElementById('how-drawer').hidden || !document.getElementById('lab-overlay').hidden) return;
    const key = e.key.toLowerCase();
    if (key === 'h' && focus && !e.repeat) {
      e.preventDefault();
      (isolated() ? restore : focus).click();
      return;
    }
    const action = shortcuts.get(key);
    if (action && !id(action).hidden) {
      e.preventDefault();
      if (!e.repeat || action === 'plus' || action === 'minus') id(action).click();
    }
    if (key === 'escape') stop();
  });
  let lastScale, lastOrbit, lastLayer;
  return () => {
    const layer = view.cut ? 'cut' : view.inspection === 'deep' || view.glass >= .5 ? 'deep' : 'surface';
    if (lastLayer !== layer) {
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.layer === layer));
      lastLayer = layer;
    }
    const value = Math.round(100 * view.viewScale);
    if (value !== lastScale) {
      scale.textContent = document.documentElement.lang === 'tr' ? '%' + value : value + '%';
      lastScale = value;
    }
    if (lastOrbit !== view.orbit) {
      orbit.setAttribute('aria-pressed', String(view.orbit));
      lastOrbit = view.orbit;
    }
  };
}
