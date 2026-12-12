// Shared UI chrome: mode switcher (pills on desktop, one mode button + menu on phones), explain panel,
// side panel, drawer ("How it works" and its own "Settings" view), the view menu, toast, keyboard.
// Owned by the orchestrator. Modes call explain()/setSidePanel()/registerDrawerTab()/toast().
import { i18nT, i18nK, i18nTK } from '../lib/i18n.js';

const $ = (id) => document.getElementById(id);
const drawerTabs = []; // {id, label, html}
let appRef = null;
let switchModeFn = null;

/** The drawer tab that holds the key and the model. Registered by scenario.js (SC_SETTINGS_TAB). */
export const UI_SETTINGS_TAB = 'scenario-settings';
/** Phones and narrow windows: one mode button instead of the pill row. Must match the CSS breakpoint. */
export const UI_NARROW_PX = 760;
/** "How it works" topic order. Unlisted tabs keep their registration order, in the middle. */
const UI_TAB_WEIGHT = { about: 0, rendering: 90, glossary: 95 };

/**
 * Modes that open with the side panel folded. A mode is listed here only once its card carries a
 * visible "open the panel" link on every width; unlisted modes keep opening the panel on desktop.
 */
const UI_PANEL_FOLD = { pathways: true, atlas: true, scenario: true, neurons: true };
/** What the ☰ opens in each mode (its aria-label and title). */
const UI_PANEL_LABEL = { pathways: i18nK('All moments'), atlas: i18nK('All 28 parts'), neurons: i18nK('All controls'), scenario: i18nK('Examples & settings'), plasticity: i18nK('Details') };
/** The reader's own panel choice per folded mode, 'open' | 'closed'; desktop widths only. */
export const UI_PANEL_KEY = 'cg.panel.';
/** Set once the reader has opened a folded mode's panel, so the one-time hint on the card link stops. */
const UI_PANEL_HINT_KEY = 'cg.panel.hint.';
let uiPanelAppliedFor = null;   // the mode whose folded/open start has already been applied
/** The mode's own kicker line (its one-line description); a card may hide it with kicker: ''. */
let uiKickerDefault = '';
/** What the Explain card's round close button (and Escape, when nothing else is open) does; null hides it. */
let uiExplainClose = null;

/**
 * Modes whose brain is framed in the free area (scene.setViewInset): the space the top bar, the open
 * side panel and the card leave. The Neurons disc and Plasticity diagram own their framing.
 */
export const UI_FRAME_FREE = { atlas: true, pathways: true, scenario: true, learn: true };

/**
 * The free area as insets from the canvas edges, in CSS px. m: {vw, vh, narrow, bar, card, panel, timeline},
 * where bar is {bottom}, card {left, top, width}, panel {right} and timeline {top}; null when hidden.
 * A reading column and a library drawer may each be on either side of the canvas. On a phone
 * the card is a bottom sheet or landscape column and the panel an overlay (ignored). At least 40% of the width and 25% of
 * the height always stay free. Pure: node-tested.
 */
export function uiFreeInset(m) {
  const vw = Math.max(1, m.vw || 0), vh = Math.max(1, m.vh || 0);
  let top = m.bar ? m.bar.bottom + 10 : 0;
  if (m.toolbar) top = Math.max(top, m.toolbar.bottom + 5);
  let left = 0, right = 0, bottom = m.narrow ? 8 : 30;
  const column = box => {
    if (box.left >= vw / 2) right = Math.max(right, vw - box.left + 12);
    else left = Math.max(left, (box.right ?? (box.left + box.width)) + 12);
  };
  if (!m.narrow && m.panel) column(m.panel);
  if (m.card) {
    if (m.card.width < 0.5 * vw) column(m.card);
    else bottom = Math.max(bottom, vh - m.card.top + 10);
  }
  if (m.rail) right = Math.max(right, vw - m.rail.left + 8);
  if (m.foot) bottom = Math.max(bottom, vh - m.foot.top + 8);
  if (m.timeline) bottom = Math.max(bottom, vh - m.timeline.top + 10);
  if (m.narrow && (left || right)) bottom = Math.max(bottom, 38);
  if (vw - left - right < 0.4 * vw) { const s = (0.6 * vw) / (left + right); left *= s; right *= s; }
  if (vh - top - bottom < 0.25 * vh) { const s = (0.75 * vh) / (top + bottom); top *= s; bottom *= s; }
  return { top: Math.round(top), right: Math.round(right), bottom: Math.round(bottom), left: Math.round(left) };
}

/** An element's layout box (transforms ignored, so a sliding panel reads where it will rest), or null when hidden. */
function uiBox(el) {
  if (!el || el.hidden || !el.offsetWidth || !el.offsetHeight) return null;
  return { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, right: el.offsetLeft + el.offsetWidth, bottom: el.offsetTop + el.offsetHeight };
}

let uiFrameQueued = false;
let uiFrameFirst = true;
/** Measure the chrome and tell the scene where the free area is (next frame, once per frame). */
export function uiFrameSync() {
  if (uiFrameQueued || !appRef || !appRef.scene || !appRef.scene.setViewInset) return;
  uiFrameQueued = true;
  const run = () => {
    uiFrameQueued = false;
    if ($('app').classList.contains('stage-only')) {
      appRef.scene.setViewInset({ top: 36, left: 8, right: 8, bottom: 36 }, { instant: $('app').classList.contains('reduced-motion') });
      return;
    }
    const id = uiModeId();
    const side = $('side-panel');
    const welcome = uiBox($('welcome'));
    const stories = id === 'plasticity' && !$('app').classList.contains('plas-story') && uiBox(document.querySelector('.plas-card'));
    const inset = UI_FRAME_FREE[id] || welcome || stories ? uiFreeInset({
      vw: window.innerWidth, vh: window.innerHeight, narrow: uiNarrow(),
      bar: uiBox($('topbar')), card: welcome || stories || uiBox($('explain-panel')),
      panel: side && !side.classList.contains('collapsed') ? uiBox(side) : null,
      timeline: !welcome && uiBox($('timeline')),
      rail: uiNarrow() ? null : uiBox($('stage-tools')),
      toolbar: uiNarrow() ? uiBox($('stage-tools')) || uiBox($('view-controls')) : null,
      foot: uiNarrow() ? null : uiBox($('view-controls')),
    }) : null;
    const layers = $('brain-layers');
    if (inset && layers && layers.offsetHeight) {
      const mid = (window.innerWidth + inset.left - inset.right) / 2;
      layers.style.left = mid + 'px';
      layers.style.bottom = inset.bottom + 'px';
      inset.bottom += layers.offsetHeight + 5;
    }
    // reduced motion: the brain jumps to its new frame instead of sliding there
    const still = uiFrameFirst || $('app').classList.contains('reduced-motion');
    appRef.scene.setViewInset(inset, { instant: still });
    uiFrameFirst = false;
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else run();
}

// Preserve both the translated string and the text read by assistive technology.
// Only short, introductory titles use the tour's italic ending.
function uiHeadline(el, text) {
  const split = text.lastIndexOf(' ');
  if (split < 1 || !el.ownerDocument) { el.textContent = text; return; }
  const em = el.ownerDocument.createElement('em');
  em.textContent = text.slice(split + 1);
  el.replaceChildren(text.slice(0, split + 1), em);
}

export function uiNarrow() { return typeof window !== 'undefined' && window.innerWidth <= UI_NARROW_PX; }

export function initUI(app, switchMode) {
  appRef = app; switchModeFn = switchMode;
  const intro = $('welcome-title');
  if (intro) uiHeadline(intro, intro.textContent);
  document.querySelectorAll('.mode-pill').forEach((b) => b.addEventListener('click', () => { uiCloseModeMenu(); uiCloseWelcome(); switchMode(b.dataset.mode); }));
  // the three ways a reader opens or folds the panel themselves; only these are remembered
  $('side-panel-toggle').addEventListener('click', () => { setPanelCollapsed(true); uiPanelRemember(false); uiFocus($('panel-open')); });
  $('panel-open').addEventListener('click', () => { setPanelCollapsed(false); uiPanelRemember(true); uiPanelFocusFirst(); });
  if (uiNarrow()) setPanelCollapsed(true);
  $('help-btn').addEventListener('click', () => (isDrawerOpen() && !uiDrawerIsSettings() ? closeDrawer() : openDrawer()));
  $('how-close').addEventListener('click', closeDrawer);
  $('settings-btn').addEventListener('click', () => uiOpenSettings());
  $('quality-toggle').addEventListener('change', (e) => { app.quality = e.target.value; app.scene.setQuality(app.quality); });
  $('cortex-opacity').addEventListener('input', (e) => {
    if (app.scene.inspection === 'deep') app.scene.resetView();
    app.scene.setCortexOpacity(parseFloat(e.target.value));
  });
  $('reset-view').addEventListener('click', () => app.scene.resetView());
  $('webgl-reload').addEventListener('click', () => location.reload());
  $('view-btn').addEventListener('click', () => uiToggleViewMenu());
  $('explain-close').addEventListener('click', () => { if (uiExplainClose) uiExplainClose(); });
  $('mode-menu-btn').addEventListener('click', () => uiToggleModeMenu());
  // outside clicks close the two small popovers (view menu, phone mode menu)
  document.addEventListener('pointerdown', (e) => {
    const t = e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (!$('view-menu').hidden && !t.closest('#view-controls')) uiToggleViewMenu(false);
    if ($('app').classList.contains('mode-menu-open') && !t.closest('#mode-switcher') && !t.closest('#mode-menu-btn')) uiCloseModeMenu();
  });
  // on phones the side panel is a closed overlay; a mode's Explain card can carry a button that opens it
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('[data-open-panel]') : null;
    if (!b) return;
    e.preventDefault();
    setPanelCollapsed(false);
    uiPanelRemember(true);
    uiPanelFocusFirst();
  });
  // "Show intro again" buttons live in drawer tabs that are re-rendered, so they are delegated
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('[data-welcome-open]') : null;
    if (!b) return;
    e.preventDefault();
    closeDrawer();
    // The opening screen shares its stage with the Pathways introduction.
    // Leave any quiz, neuron overlay or Plasticity diagram before showing it.
    if (uiModeId() !== 'pathways') switchModeFn('pathways');
    if (typeof welcomeOpen === 'function') welcomeOpen();
  });
  window.addEventListener('keydown', onKey);
  // phones stack the timeline right on top of the Explain card, whose height changes with its content
  try {
    if (typeof ResizeObserver === 'function') {
      const ex = $('explain-panel');
      new ResizeObserver(() => $('app').style.setProperty('--explain-h', ex.offsetHeight + 'px')).observe(ex);
      // the free area the brain is framed in follows the chrome round it
      const ro = new ResizeObserver(() => uiFrameSync());
      for (const k of ['topbar', 'explain-panel', 'side-panel', 'timeline', 'welcome', 'stage-tools', 'brain-layers']) if ($(k)) ro.observe($(k));
    }
  } catch (err) { /* old browser: the CSS fallback height is used */ }
  let narrow = uiNarrow();
  window.addEventListener('resize', () => {
    if (narrow !== uiNarrow()) {
      narrow = uiNarrow();
      // A desktop column would cover the stage once it becomes a phone overlay.
      if (narrow) setPanelCollapsed(true);
      else uiCloseModeMenu();
    }
    uiFrameSync();
  });
  uiFrameSync();
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) $('app').classList.add('reduced-motion');
  } catch (err) { /* old browser */ }
  registerDrawerTab('about', i18nT('About'), `
    <p>${i18nT('<strong>CogniGraph</strong> is a learning tool that runs entirely in your browser. Nothing leaves your device, unless you add your own AI key (OpenRouter) in Settings. The optional reaction test in Pathways is saved only in this browser.')}</p>
    <p>${i18nT('<strong>Pathways</strong> walks through everyday moments step by step. <strong>Atlas</strong> lets you explore regions and switch them off. <strong>Neurons</strong> is a small network of model cells. <strong>Scenario</strong> turns your own sentence into a sequence. <strong>Plasticity</strong> shows how practice makes connections stronger or weaker. <strong>Quiz</strong> checks what stuck.')}</p>
    <p class="muted">${i18nT('Every region is a simplified hub and every time is an average. The other tabs say what is real physiology and what is a metaphor.')}</p>
    <p><button class="text-btn" type="button" data-welcome-open>${i18nT('Show the start screen again')}</button></p>`);
}

/** Escape goes on to the mode only when nothing it should close first is open. Pure: node-tested. */
export function uiEscapeToMode(open) {
  const o = open || {};
  return !(o.drawer || o.popover || o.askAnswer);
}

function onKey(e) {
  if ($('app').classList.contains('stage-only')) {
    if (e.key === 'Escape') { $('stage-restore').click(); e.preventDefault(); }
    else if (e.key.toLowerCase() === 'r') appRef.scene.resetView();
    return;
  }
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
  if (e.key === 'Escape') {
    // close the topmost thing only; Escape never opens anything
    if ($('app').classList.contains('mode-menu-open')) { uiCloseModeMenu(true); return; }
    if (!$('view-menu').hidden) { uiToggleViewMenu(false); $('view-btn').focus(); return; }
    if (typeof welcomeClose === 'function' && welcomeClose()) return;
    const pop = $('glossary-popover');
    // the Ask bar itself (#app.ask-on) is always there once a key is saved, so only an answer on show counts
    const busy = !uiEscapeToMode({ drawer: isDrawerOpen(), popover: !!(pop && !pop.hidden), askAnswer: $('app').classList.contains('ask-open') });
    closeDrawer(); hidePopover();
    // nothing else wanted Escape: the mode may use it (Atlas: back to the whole brain)
    if (!busy && appRef.mode && appRef.mode.onKey && appRef.mode.onKey(e, appRef)) e.preventDefault();
    return;
  }
  // something already handled this key (a list item's own keydown, an overlay): leave it alone
  if (e.defaultPrevented) return;
  // Space / Enter on a focused control belong to that control, not to the mode's shortcut
  if ((e.key === ' ' || e.key === 'Enter' || e.code === 'Space') && e.target && typeof e.target.closest === 'function'
    && e.target.closest('button, a[href], summary, [role="button"], [role="menuitem"]')) return;
  // the active mode gets first refusal (Quiz uses 1-4 for answers, Pathways uses arrows/space)
  if (appRef.mode && appRef.mode.onKey && appRef.mode.onKey(e, appRef)) { e.preventDefault(); return; }
  // number keys follow the visual pill order (1 Pathways … 5 Plasticity, 6 Quiz), read from the DOM
  if (/^[1-9]$/.test(e.key)) {
    const pill = document.querySelectorAll('.mode-pill')[parseInt(e.key, 10) - 1];
    if (pill && pill.dataset.mode) { uiCloseWelcome(); return switchModeFn(pill.dataset.mode); }
  }
  if (e.key === '?') return openDrawer();
  if (e.key === 'r' || e.key === 'R') return appRef.scene.resetView();
}

export function setModeChrome(id, mode) {
  // the first-run card says "you can switch any time from the bar at the top": switching is a choice too
  uiCloseWelcome();
  const previous = $('app').dataset.mode;
  if (previous && previous !== id && uiNarrow() && !$('side-panel').classList.contains('collapsed')) setPanelCollapsed(true);
  $('app').dataset.mode = id;
  document.querySelectorAll('.mode-pill').forEach((b) => {
    const on = b.dataset.mode === id;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  const name = document.querySelector(`.mode-pill[data-mode="${id}"] .pill-name`);
  // the card's kicker says, in the tab's own plain words, what this mode is for
  const desc = document.querySelector(`.mode-pill[data-mode="${id}"] .pill-desc`);
  const kicker = document.querySelector('#explain-panel .explain-kicker');
  uiKickerDefault = desc ? desc.textContent : ((mode && mode.label) || '');
  if (kicker) { kicker.textContent = uiKickerDefault; kicker.hidden = !uiKickerDefault; }
  const label = $('mode-menu-label');
  if (label) label.textContent = name ? name.textContent : ((mode && mode.label) || id);
  uiCloseModeMenu();
  const opener = $('panel-open');
  if (opener) { const l = UI_PANEL_LABEL[id] ? i18nTK(UI_PANEL_LABEL[id]) : i18nT('Show controls'); opener.setAttribute('aria-label', l); opener.title = l; }
  uiPanelAppliedFor = null;   // the new mode's first setSidePanel() decides folded or open
  showTimeline(false); showNeuronPlots(false);
  uiFrameSync();
  // a short fade so a mode switch reads as one change, not several panels popping (CSS honours reduced motion)
  const app = $('app');
  app.classList.remove('mode-enter'); void app.offsetWidth; app.classList.add('mode-enter');
}

/**
 * Update the persistent Explain panel. html is trusted app-authored markup; glossary terms get auto-linked.
 * Optional: titleSr (read after the title by screen readers only, e.g. the textbook name), kicker (a string
 * replaces the mode's line, '' hides it), onClose (shows the round close button; Escape calls it too when
 * nothing else is open), card (a name for CSS, set as data-card on the panel).
 */
export function explain({ title, titleSr, html, badge, badgeClass, kicker, onClose, card }) {
  const t = $('explain-title');
  if (title && !titleSr && !card && title.length < 55) uiHeadline(t, title);
  else t.textContent = title || '';
  if (titleSr) { const sr = document.createElement('span'); sr.className = 'sr-only'; sr.textContent = titleSr; t.appendChild(sr); }
  const k = document.querySelector('#explain-panel .explain-kicker');
  if (k) { const line = typeof kicker === 'string' ? kicker : uiKickerDefault; k.textContent = line; k.hidden = !line; }
  const linked = (typeof linkTerms === 'function') ? linkTerms(html || '') : (html || '');
  $('explain-body').innerHTML = linked;
  const b = $('explain-badge');
  if (badge) { b.textContent = badge; b.className = 'badge ' + (badgeClass || ''); b.hidden = false; } else { b.hidden = true; }
  uiExplainClose = typeof onClose === 'function' ? onClose : null;
  $('explain-close').hidden = !uiExplainClose;
  const panel = $('explain-panel');
  panel.style.minHeight = '';   // a height held for one card's tabs (uiTabs steady) never carries to the next
  panel.classList.toggle('has-close', !!uiExplainClose);
  if (card) panel.dataset.card = card; else delete panel.dataset.card;
  panel.scrollTop = 0;
  uiFrameSync();
}

/** Replace the side panel content. Accepts an HTML string or an Element. */
export function setSidePanel(content) {
  const body = $('side-panel-body');
  body.innerHTML = '';
  if (typeof content === 'string') body.innerHTML = content; else if (content) body.appendChild(content);
  const id = uiModeId();
  if (!uiNarrow() && !uiWelcomeOpen()) {
    if (!UI_PANEL_FOLD[id] || uiPanelStored(id) === 'open') setPanelCollapsed(false);
    else if (uiPanelAppliedFor !== id) setPanelCollapsed(true);
    // otherwise a re-render keeps whatever is showing (a hand-off may have opened it for the reader)
  }
  uiPanelAppliedFor = id;
  return body;
}

function uiModeId() { return (appRef && appRef.mode && appRef.mode.id) || ($('app') && $('app').dataset.mode) || ''; }

/** The stored choice, re-read on every call: 'open', 'closed' or null. */
function uiPanelStored(id) {
  try { return localStorage.getItem(UI_PANEL_KEY + id); } catch (err) { return null; }
}

/**
 * Remember the reader's own open/fold of a folded mode's panel. Called only from the ☰, the ‹ and
 * [data-open-panel] links; programmatic opens (welcome card, uiPanelDone, hand-offs) never write it.
 * The choice is stored on desktop widths only: on phones the panel is an overlay that always starts closed.
 */
function uiPanelRemember(open) {
  const id = uiModeId();
  if (!UI_PANEL_FOLD[id]) return;
  try {
    if (open) {
      localStorage.setItem(UI_PANEL_HINT_KEY + id, 'seen');
      uiPanelHintNow.delete(id);
      document.querySelectorAll('.panel-hint').forEach((el) => el.remove());
    }
    if (!uiNarrow()) localStorage.setItem(UI_PANEL_KEY + id, open ? 'open' : 'closed');
  } catch (err) { /* private mode: the panel just starts folded again */ }
}

/** Modes whose hint is showing in this page visit: it stays put until a reload, then never again. */
const uiPanelHintNow = new Set();

/**
 * The one-time line under a card's panel link. It is stored as seen the first time it is shown, keeps
 * showing for the rest of that visit (cards re-render often), and ends at once when the panel is opened.
 * Returns '' for modes that do not fold, and on every later visit.
 */
export function uiPanelHintHtml(id) {
  if (!UI_PANEL_FOLD[id]) return '';
  if (!uiPanelHintNow.has(id)) {
    try {
      if (localStorage.getItem(UI_PANEL_HINT_KEY + id) === 'seen') return '';
      localStorage.setItem(UI_PANEL_HINT_KEY + id, 'seen');
    } catch (err) { return ''; }
    uiPanelHintNow.add(id);
  }
  return `<p class="panel-hint">${i18nT('Your lists and controls are here.')}</p>`;
}

function uiFocus(el) {
  if (el && typeof el.focus === 'function') { try { el.focus({ preventScroll: true }); } catch (err) { /* old browser */ } }
}

/** After the reader opens the panel: move focus to its first control (the search box, the first moment…). */
function uiPanelFocusFirst() {
  const body = $('side-panel-body');
  if (!body || typeof body.querySelector !== 'function') return;
  uiFocus(body.querySelector('input:not([type=hidden]):not([disabled]), textarea, select, button:not([disabled]), summary, a[href], [tabindex="0"]'));
}

/** Collapse/expand the side panel; on narrow viewports it is an overlay and starts collapsed. */
export function setPanelCollapsed(on) {
  const side = $('side-panel');
  // a folded panel is out of sight, so it is out of the Tab order and the screen-reader tree too
  const hadFocus = on && typeof document !== 'undefined' && side.contains && side.contains(document.activeElement);
  side.classList.toggle('collapsed', on);
  side.inert = !!on;
  if (hadFocus) uiFocus($('panel-open'));
  $('app').classList.toggle('panel-collapsed', on);
  // a tablet-portrait home pose leaves room for the panel: re-frame when it folds or opens
  if (appRef && appRef.scene && appRef.scene.refit) appRef.scene.refit();
  uiFrameSync();
}

/** After a choice made in the side panel: on phones close the overlay so the result is visible. */
export function uiPanelDone() { if (uiNarrow()) setPanelCollapsed(true); }

export function showTimeline(on) { $('timeline').hidden = !on; $('app').classList.toggle('tl-on', !!on); uiFrameSync(); }
export function showNeuronPlots(on) { $('neuron-plots').hidden = !on; }

export function toast(msg, ms = 2200) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(t._timer); t._timer = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- phone mode menu ---------- */

function uiToggleModeMenu(force) {
  const app = $('app');
  const open = typeof force === 'boolean' ? force : !app.classList.contains('mode-menu-open');
  app.classList.toggle('mode-menu-open', open);
  $('mode-menu-btn').setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) { const a = document.querySelector('.mode-pill.active') || document.querySelector('.mode-pill'); if (a) a.focus(); }
}
function uiCloseModeMenu(returnFocus) {
  const app = $('app');
  if (!app || !app.classList.contains('mode-menu-open')) return;
  uiToggleModeMenu(false);
  if (returnFocus) $('mode-menu-btn').focus();
}

/* ---------- view menu (see-through, quality, reset) ---------- */

function uiToggleViewMenu(force) {
  const menu = $('view-menu');
  const open = typeof force === 'boolean' ? force : menu.hidden;
  if (open === !menu.hidden) return;
  menu.hidden = !open;
  $('view-btn').setAttribute('aria-expanded', open ? 'true' : 'false');
  $('view-btn').classList.toggle('active', open);
}

/** Open the Settings view of the drawer, re-rendered by Scenario so it shows the stored key state. */
export function uiOpenSettings() {
  if (typeof scOpenSettings === 'function') { scOpenSettings(); return; }
  openDrawer(UI_SETTINGS_TAB);
}

/* ---------- drawer ---------- */

export function registerDrawerTab(id, label, html) {
  const i = drawerTabs.findIndex((t) => t.id === id);
  if (i >= 0) drawerTabs[i] = { id, label, html }; else drawerTabs.push({ id, label, html });
}
export function isDrawerOpen() { return !$('how-drawer').hidden; }
function uiDrawerIsSettings() { return $('how-drawer').dataset.view === 'settings'; }
function uiHowTabs() {
  const w = (t) => (t.id in UI_TAB_WEIGHT ? UI_TAB_WEIGHT[t.id] : 50);
  return drawerTabs.filter((t) => t.id !== UI_SETTINGS_TAB)
    .map((t, i) => ({ t, i })).sort((a, b) => (w(a.t) - w(b.t)) || (a.i - b.i)).map((x) => x.t);
}
/**
 * Open the drawer. The Settings tab is its own view ("Settings", no topic row); every other tab shows
 * under "How it works" with the topic row.
 */
export function openDrawer(tabId) {
  const drawer = $('how-drawer');
  const wasOpen = !drawer.hidden;
  drawer.hidden = false;
  const tabs = $('how-tabs'); tabs.innerHTML = '';
  const how = uiHowTabs();
  const settings = tabId === UI_SETTINGS_TAB;
  const prev = tabs.dataset.active && tabs.dataset.active !== UI_SETTINGS_TAB ? tabs.dataset.active : '';
  const active = settings ? UI_SETTINGS_TAB : (tabId || prev || (how[0] && how[0].id));
  drawer.dataset.view = settings ? 'settings' : 'how';
  $('how-title').textContent = settings ? i18nT('Settings') : i18nT('How it works');
  tabs.hidden = settings;
  if (!settings) {
    how.forEach((t) => {
      const b = document.createElement('button'); b.textContent = t.label; b.className = t.id === active ? 'active' : '';
      b.type = 'button';
      if (t.id === active) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => openDrawer(t.id)); tabs.appendChild(b);
    });
    tabs.dataset.active = active;
  }
  const t = drawerTabs.find((x) => x.id === active);
  const html = t ? t.html : '';
  $('how-body').innerHTML = (typeof linkTerms === 'function') ? linkTerms(html) : html;
  $('how-body').scrollTop = 0;
  if (!wasOpen) $('how-close').focus();
}
export function closeDrawer() { $('how-drawer').hidden = true; }
export function hidePopover() { const p = $('glossary-popover'); if (p) p.hidden = true; }

function uiWelcomeOpen() { const w = $('welcome'); return !!(w && !w.hidden); }
function uiCloseWelcome() { if (uiWelcomeOpen() && typeof welcomeClose === 'function') welcomeClose(); }

/** Position the floating hover label near the cursor. Pass null to hide. */
export function hoverLabel(text, pos) {
  const el = $('hover-label');
  if (!text) { el.hidden = true; return; }
  if (el.textContent !== text) el.textContent = text;
  el.hidden = false;
  const left = pos.x + 12 + el.offsetWidth > window.innerWidth - 8;
  el.style.transform = left ? 'translate(calc(-100% - 12px), -50%)' : '';
  el.style.left = pos.x + 'px';
  el.style.top = Math.min(window.innerHeight - 26, Math.max(26, pos.y)) + 'px';
}

/* ---------- tabs (WAI-ARIA tablist) ---------- */

/**
 * Which tab a key moves to: Left/Right wrap, Home/End jump to the ends; -1 for any other key.
 * Pure, so it is node-tested.
 */
export function uiTabsKeyIndex(i, key, n) {
  if (!(n > 0)) return -1;
  if (key === 'ArrowRight') return (i + 1) % n;
  if (key === 'ArrowLeft') return (i - 1 + n) % n;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return -1;
}

/**
 * A row of tabs and one tab panel inside `host`. sections: [{id, label, html}], where html is trusted
 * app markup or a function returning it (read each time its tab is shown; glossary terms get linked).
 * opts: {selected, label (the tablist's accessible name), idPrefix, onSelect(id), focus, steady (a box to hold
 * at the tallest page's height)}.
 * Arrow keys, Home and End work only while focus is on a tab, and switching a tab redraws only the panel.
 * Returns {select(id, focus)}.
 */
let uiSteadyBox = null;
let uiSteadyBound = false;
/** A measured height goes stale when the window changes size: drop it then (the card simply fits again). */
function uiSteadyWatch(box) {
  uiSteadyBox = box;
  if (uiSteadyBound || typeof window === 'undefined' || !window.addEventListener) return;
  uiSteadyBound = true;
  window.addEventListener('resize', () => { if (uiSteadyBox) uiSteadyBox.style.minHeight = ''; });
}

export function uiTabs(host, sections, opts = {}) {
  if (!host || !sections || !sections.length) return null;
  const pre = opts.idPrefix || 'ui-tab';
  let cur = sections.some((s) => s.id === opts.selected) ? opts.selected : sections[0].id;
  host.innerHTML = '';
  const list = document.createElement('div');
  list.className = 'ui-tablist';
  list.setAttribute('role', 'tablist');
  if (opts.label) list.setAttribute('aria-label', opts.label);
  const panel = document.createElement('div');
  panel.className = 'ui-tabpanel';
  panel.id = pre + '-panel';
  panel.setAttribute('role', 'tabpanel');
  // inside a polite live region (the Explain card) a tab switch would read the whole new page out on top
  // of the tab name; the page is reached through the tab (aria-controls / aria-labelledby) instead
  panel.setAttribute('aria-live', 'off');
  panel.tabIndex = 0;
  const tabs = sections.map((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ui-tab';
    b.id = pre + '-' + s.id;
    b.dataset.tab = s.id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', panel.id);
    b.textContent = s.label;
    list.appendChild(b);
    return b;
  });
  host.appendChild(list);
  host.appendChild(panel);
  const pageHtml = (s) => {
    const html = typeof s.html === 'function' ? s.html() : (s.html || '');
    return (typeof linkTerms === 'function') ? linkTerms(html) : html;
  };
  // opts.steady: the box (the whole card) keeps one height across tabs, so the head and the tab row do not
  // jump from under the pointer. Each page is measured once, at mount; the box's own max-height still caps it.
  if (opts.steady && opts.steady.style) {
    const box = opts.steady;
    box.style.minHeight = '';
    let tall = 0;
    sections.forEach((s) => { panel.innerHTML = pageHtml(s); tall = Math.max(tall, box.offsetHeight || 0); });
    if (tall) box.style.minHeight = tall + 'px';
    uiSteadyWatch(box);
  }
  function select(id, focus) {
    const i = sections.findIndex((s) => s.id === id);
    if (i < 0) return;
    cur = id;
    tabs.forEach((b, j) => {
      b.setAttribute('aria-selected', j === i ? 'true' : 'false');
      b.tabIndex = j === i ? 0 : -1;
    });
    panel.setAttribute('aria-labelledby', tabs[i].id);
    panel.innerHTML = pageHtml(sections[i]);
    panel.scrollTop = 0;
    if (focus) uiFocus(tabs[i]);
    if (typeof tabs[i].scrollIntoView === 'function') tabs[i].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (typeof opts.onSelect === 'function') opts.onSelect(id);
  }
  list.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('[role="tab"]') : null;
    if (b && b.dataset.tab !== cur) select(b.dataset.tab, true);
  });
  list.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(e.target);
    if (i < 0) return;
    const n = uiTabsKeyIndex(i, e.key, tabs.length);
    if (n < 0) return;
    e.preventDefault();
    select(sections[n].id, true);
  });
  // a row too wide for its box scrolls sideways; a soft fade on the far edge says there is more
  const edge = () => {
    const more = list.scrollWidth > list.clientWidth + 1 && list.scrollLeft + list.clientWidth < list.scrollWidth - 1;
    list.classList.toggle('ui-tabs-more', more);
  };
  list.addEventListener('scroll', edge);
  select(cur, !!opts.focus);
  edge();
  return { select, get selected() { return cur; } };
}
