// Direct controls for the same orbit target that pointer and touch gestures use.
export function uiCameraTools(app) {
  const id = s => document.getElementById('stage-' + s);
  const rail = id('tools'), scale = id('scale'), orbit = id('orbit'), full = id('fit');
  const view = app.scene;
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
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  const shortcuts = new Map([['+', 'plus'], ['=', 'plus'], ['-', 'minus'], ['f', 'fit'], ['d', 'orbit']]);
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey || !rail.offsetWidth ||
        e.target?.closest?.('input,select,textarea,[contenteditable=true]') ||
        !document.getElementById('how-drawer').hidden || !document.getElementById('lab-overlay').hidden) return;
    const key = e.key.toLowerCase();
    const action = shortcuts.get(key);
    if (action && !id(action).hidden) {
      e.preventDefault();
      if (!e.repeat || action === 'plus' || action === 'minus') id(action).click();
    }
    if (key === 'escape') stop();
  });
  let lastScale, lastOrbit;
  return () => {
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
