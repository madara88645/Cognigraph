// Neurons mode (Worker B): 150 Izhikevich point neurons running live, with honest controls.
// Sliders -> neurons-core.js (pure). Plots are 2D canvases drawn incrementally; the 3D dots are one
// InstancedMesh handed to the scene as an overlay. Nothing here narrates the network mentalistically.
import { NEURON_PRESETS, NEUROMOD_DEFS } from '../data/neuro.js';
import { NEUROMOD_UI, neuroConfidenceBadge, registerHowTabs } from '../data/howitworks.js';
import { createNetwork, nsimStep, nsimSanitize, resetNetwork, nsimBufferCap, nsimTrim, NSIM_DEFAULTS, NSIM_RANGES } from './neurons-core.js';
import { explain, setSidePanel, showNeuronPlots, toast, uiPanelHintHtml, uiNarrow, setPanelCollapsed, isDrawerOpen } from '../ui/panels.js';
import { nsgCard, nsgDim, nsgRowAt, nsgLoadLevel, nsgSaveLevel, nsgStepBy, nsgBandWord, nsgChanged, nsgLitLine, NSG_OWN_KEYS, NSG_TOY } from './neurons-guide.js';
import { askMount } from '../ui/ask.js';
import { i18nT, i18nTC, i18nTK, i18nK, i18nN, i18nDec } from '../lib/i18n.js';
import { i18nModName, i18nNeuroConfidence, i18nPreset } from '../lib/i18n-data.js';

const NS_ACCENT = 0xf2a93b;
const NS_COL_E = '#f5b74a';       // excitatory: amber (mode accent)
const NS_COL_I = '#6aa6ff';       // inhibitory: blue
const NS_WINDOW_MS = 3000;        // rolling plot window, in simulated ms
const NS_BIN_MS = 10;             // population-rate bin
const NS_MAX_TICKS_PER_FRAME = 24;
const NS_TICKS_PER_SEC = 120;     // at speed 1x: 120 simulated ms per real second (4 sub-steps/frame @60fps)
const NS_KEEP_MS = NS_WINDOW_MS * 1.2;   // slack the rolling buffers keep beyond the drawn window
const NS_SPIKES_PER_MS = 3;       // assumed population ceiling (150 cells at ~20 Hz mean) for the spike buffer

/* The 3D population disc is the subject of this mode: anchored in SCREEN space in the middle of the
   free stage, in front of a ghosted brain, and drawn over everything. Its diameter is the smaller of
   a height fraction and a width fraction, re-measured on resize; on a phone it also fits the gap
   between the top bar and the card, so nothing ever covers it. */
const NS_DISC_DIST = 1.15;        // world units in front of the camera (the brain sits ~4.5 away)
const NS_DISC_HFRAC = 0.4;        // disc DIAMETER: at most this fraction of the stage height…
const NS_DISC_WFRAC = 0.55;       // …and at most this fraction of its width
const NS_DISC_DOT = 1.1;          // dot size relative to the cell spacing (1 = a straight scale-down)
const NS_CTL_H = 58;              // px kept free under the disc for its Pause button (NS_CTL_GAP + the button)
const NS_CTL_GAP = 20;            // px between the disc's bottom ring and the top of Pause
const NS_GHOST = 0.9;             // how far the brain fades behind the disc (scene.setGhost)
const NS_DOT_REST = 0.1;          // a dot's brightness at rest; a flash adds up to 1.5 on top, so a flash stands out
const NS_PUSH_HINT_KEY = 'cg.neurons.hint.push';   // the one-time "More push, more flashes." line

/* Hypothesis card: 3 s of simulated time on each side of the profile change. */
const NS_HYP_MS = 3000;
const NS_HYP_MIN_SPAN = 1200;     // usable history before the change; below this we measure a fresh baseline
const NS_HYP_FLAT = 0.06;         // |score| under this predicts "about the same" rather than a direction

const ns = {
  net: null,
  params: null,
  running: true,
  app: null,
  tickAcc: 0,
  highlight: 0,
  spkT: [], spkI: [],                     // rolling spike buffer
  trT: [], trV: [], trU: [],              // membrane trace of the highlighted neuron
  rtT: [], rtE: [], rtI: [],              // binned population rate
  binT: 0, binE: 0, binI: 0,
  rateE: 0, rateI: 0,
  plots: null,
  overlay: null, act: null, dummy: null, colE: null, colI: null, tmpCol: null,
  listeners: [],
  ro: null,                               // ResizeObserver on the plots container
  statusEl: null, statusAcc: 0,
  lastExplainKey: '',
  applied: null,                          // {beforeParams, before, after, profile} from the last Scenario hand-off
  hyp: null,                              // live hypothesis card (see nsSetHypothesis)
  discNdc: null,                          // cached screen layout of the population disc (nsDiscAnchor)
  discD: 0,                               // diameter (px) the instance matrices were last written for
  discUnit: null,                         // per cell: x, y on a unit disc and its size factor
  ctl: null,                              // the Pause button by the disc
  full: false,                            // the plots are revealed (the reader opened All controls)
  pushHintNow: false,                     // the one-time push line is showing in this visit
  view: 1,                                // the guide step on the card (1..NSG_COUNT) or 'all' (neurons-guide.js)
  show: '',                               // guide step 2: 'e' or 'i' lights only that group ('' = both)
  lit: -1,                                // the cell lit from the flash record (-1 = none)
  litPinned: false,                       // lit by a tap or a key (stays) rather than by hovering
  discR: 0,                               // world radius of the disc, for re-scaling the lit dot
  band: null,                             // the highlight over the lit row of the flash record
};

/* ---------- helpers ---------- */

function nsEl(id) { return document.getElementById(id); }
function nsEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function nsClamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }

function nsOn(el, type, fn) {
  if (!el) return;
  el.addEventListener(type, fn);
  ns.listeners.push({ el, type, fn });
}
function nsOffAll() {
  for (const l of ns.listeners) l.el.removeEventListener(l.type, l.fn);
  ns.listeners.length = 0;
}

/**
 * Per-buffer ceilings, derived from the plot window rather than a flat constant, so a maxed-out
 * speed/current slider cannot pile up megabytes before the first trim. Memoised, not computed at
 * top level, because nothing in this file may run at module scope.
 */
let nsCapCache = null;
function nsCaps() {
  if (!nsCapCache) {
    nsCapCache = {
      spikes: nsimBufferCap(NS_WINDOW_MS, NS_SPIKES_PER_MS, NS_MAX_TICKS_PER_FRAME),
      trace: nsimBufferCap(NS_WINDOW_MS, 1, NS_MAX_TICKS_PER_FRAME),
      rate: nsimBufferCap(NS_WINDOW_MS, 1 / NS_BIN_MS, NS_MAX_TICKS_PER_FRAME),
    };
  }
  return nsCapCache;
}

/** Read-only snapshot for browser checks: NeuroScope.neurons.debug(). */
function nsDebug() {
  const net = ns.net;
  return Object.freeze({
    t: net ? net.t : 0,
    ticks: net ? net.ticks : 0,
    diverged: net ? net.diverged : 0,
    running: ns.running,
    speed: ns.params ? ns.params.speed : 0,
    rateE: ns.rateE, rateI: ns.rateI,
    buffers: Object.freeze({
      spikes: ns.spkT.length, spikeIds: ns.spkI.length,
      trace: ns.trT.length, rate: ns.rtT.length,
      total: ns.spkT.length * 2 + ns.trT.length * 3 + ns.rtT.length * 3,
    }),
    caps: Object.freeze({ ...nsCaps() }),
  });
}

function nsModDef(modulator) { return NEUROMOD_DEFS.find((d) => d.modulator === modulator) || {}; }

/* ---------- side panel ---------- */

function nsPresetOptions(sel) {
  return Object.keys(NEURON_PRESETS).map((k) => {
    const p = i18nPreset(k, NEURON_PRESETS[k]);
    return `<option value="${k}"${k === sel ? ' selected' : ''}>${nsEsc(k)} — ${nsEsc(p.name)}</option>`;
  }).join('');
}

function nsSliderRow(id, label, value, range, unit) {
  return `<div class="slider-row">
      <label class="label" for="${id}">${nsEsc(label)}</label>
      <span class="value mono" id="${id}-val">${i18nDec(value)}${unit || ''}</span>
      <input type="range" id="${id}" min="${range.min}" max="${range.max}" step="${range.step}" value="${value}">
    </div>`;
}

/** One closed disclosure. Everything that is only for the curious goes inside one of these. */
function nsFold(summary, inner) {
  return `<details class="ns-why"><summary>${nsEsc(summary)}</summary><div class="ns-two">${inner}</div></details>`;
}

/** The calm disclosure every mode's Explain card uses (details.more). */
function nsMore(summary, inner) {
  return `<details class="more"><summary>${nsEsc(summary)}</summary>${inner}</details>`;
}

function nsModBlock(m) {
  const def = nsModDef(m.modulator);
  const badge = neuroConfidenceBadge(def.confidence);
  const R = NSIM_RANGES[m.key] || NSIM_RANGES.da;
  const val = ns.params[m.key === 'ach' ? 'achD' : m.key];
  return `<div class="ns-mod" data-mod="${m.key}">
      <div class="ns-mod-head">
        <span class="ns-mod-name">${nsEsc(i18nModName(m))}</span>
        <span class="badge ${badge.cls}" title="${nsEsc(i18nTK(badge.label))}">${nsEsc(i18nTK(badge.label))}</span>
      </div>
      ${nsSliderRow('ns-' + m.key, i18nT('level'), val, R, '')}
      <p class="ns-short"><span class="ns-lead">${i18nT('Here:')}</span> ${nsEsc(m.short || m.sim)}</p>
      <details class="ns-why">
        <summary>${i18nT('why')}</summary>
        <div class="ns-two">
          <p><span class="ns-lead">${i18nT('In real circuits:')}</span> ${nsEsc(m.real)}</p>
          <p><span class="ns-lead">${i18nT('In this simulation:')}</span> ${i18nT('the slider {sim}', { sim: nsEsc(m.sim) })}</p>
        </div>
      </details>
    </div>`;
}

function nsRenderPanel() {
  const p = ns.params;
  const R = NSIM_RANGES;
  const body = setSidePanel(`
    <div class="panel-title">${i18nT('Neurons')}</div>
    <p class="nsg-panel-restart"><button class="link-btn" type="button" id="nsg-restart-panel">${i18nT('Start the guide again')}</button></p>
    <div class="ns-hyp" id="ns-hyp" hidden></div>

    <div class="ns-status" id="ns-status">${i18nT('warming up…')}</div>
    <div class="ns-transport">
      <button class="text-btn" id="ns-toggle" type="button">${i18nT('Pause')}</button>
      <button class="text-btn" id="ns-reset" type="button">${i18nT('Reset network')}</button>
    </div>

    <h3>${i18nT('Try this')}</h3>
    ${nsSliderRow('ns-I_bg', i18nT('Background drive'), p.I_bg, R.I_bg, '')}
    <p class="muted">${i18nT('A steady push into every cell. Turn it up and they fire more.')}</p>
    ${nsSliderRow('ns-noise', i18nT('Noise'), p.noise, R.noise, '')}
    <p class="muted">${i18nT('Random input, standing in for everything this model leaves out.')}</p>
    ${nsSliderRow('ns-speed', i18nT('Speed'), p.speed, R.speed, '×')}
    <p class="muted">${i18nT('Viewing speed only, not how fast real cells run.')}</p>

    <details class="more ns-more-group">
      <summary>${i18nT('Cell types')}</summary>
      <div class="ns-selects">
        <label>${i18nT('Excitatory (120)')}<select id="ns-presetE">${nsPresetOptions(p.presetE)}</select></label>
        <label>${i18nT('Inhibitory (30)')}<select id="ns-presetI">${nsPresetOptions(p.presetI)}</select></label>
      </div>
      <p class="muted">${i18nT('Dale\'s law is enforced: a cell is excitatory or inhibitory to <em>every</em> target.')}</p>
      ${nsFold(i18nT('why 80/20'), `<p>${i18nT('The 80/20 split is a common cortex-wide approximation, not a constant — real ratios vary by region, layer and species.')}</p>`)}
      ${nsFold(i18nT('why noise'), `<p>${i18nT('A real cortical neuron receives thousands of synaptic inputs this model does not track one by one. The noise term stands in for them — it is not a claim that neurons contain a random-number generator.')}</p>`)}
    </details>

    <details class="more" id="ns-mods">
      <summary>${i18nT('Brain chemicals')}</summary>
      <p class="muted ns-group-note">${i18nT('One line each. Open <em>why</em> for the real-circuit story.')}</p>
      ${NEUROMOD_UI.map(nsModBlock).join('')}
    </details>

    <details class="ns-adv more">
      <summary>${i18nT('Advanced')}</summary>
      <p class="muted">${i18nT('The model\'s four raw numbers (a, b, c, d). These override the excitatory preset; ranges are clamped to keep the maths stable.')}</p>
      ${nsSliderRow('ns-a', i18nT('a — recovery speed'), R.a.def, R.a, '')}
      ${nsSliderRow('ns-b', i18nT('b — sub-threshold coupling'), R.b.def, R.b, '')}
      ${nsSliderRow('ns-c', i18nT('c — reset voltage'), R.c.def, R.c, ' mV')}
      ${nsSliderRow('ns-d', i18nT('d — after-spike jump'), R.d.def, R.d, '')}
      <div class="toggle-row"><span>${i18nT('Use these instead of the preset')}</span>
        <input type="checkbox" id="ns-adv-on"></div>
    </details>`);

  ns.statusEl = nsEl('ns-status');
  nsPaintHypothesis();
  nsWirePanel(body);
}

function nsSetVal(id, text) { const el = nsEl(id + '-val'); if (el) el.textContent = text; }

/**
 * True while something sits over the guide (the help drawer, the glossary popover, the view menu) or
 * the focus is in the side panel: then ← and → belong to that, not to Back and Next.
 */
function nsOverGuide() {
  try {
    if (isDrawerOpen()) return true;
    const pop = nsEl('glossary-popover'), menu = nsEl('view-menu');
    if ((pop && !pop.hidden) || (menu && !menu.hidden)) return true;
    const ae = document.activeElement;
    return !!(ae && ae.closest && ae.closest('#side-panel, #how-drawer, #glossary-popover, #view-controls'));
  } catch (err) { return false; }
}

/** Run or pause the network; the panel's button and the one by the disc always say the same thing. */
function nsSetRunning(on) {
  ns.running = !!on;
  for (const id of ['ns-toggle', 'ns-pause']) {
    const b = nsEl(id);
    if (!b) continue;
    b.textContent = ns.running ? i18nT('Pause') : i18nT('Resume');   // the label says the state; no aria-pressed on top of it
  }
}

/**
 * The card's own slider moved: it IS Background drive (same range, same value), so the panel slider
 * follows it. The card stays put (no explain swap), and the first move ever adds one line.
 */
function nsPushInput(e) {
  const v = parseFloat(e.target.value);
  if (!isFinite(v) || !ns.params) return;
  ns.params.I_bg = v;
  e.target.setAttribute('aria-valuetext', nsgBandWord(v, NSIM_RANGES.I_bg));
  const panel = nsEl('ns-I_bg');
  if (panel) panel.value = String(v);
  nsSetVal('ns-I_bg', i18nDec(Math.round(v * 100) / 100));
  const hint = nsEl('ns-push-hint');
  if (hint && !ns.pushHintNow) {             // the slot is only rendered while the line is still unseen
    ns.pushHintNow = true;
    hint.textContent = i18nT('More push, more flashes.');
    hint.classList.add('on');
    try { localStorage.setItem(NS_PUSH_HINT_KEY, 'seen'); } catch (err) { /* private mode: it shows once per visit */ }
  }
}

/** The guide's "Chatter from the rest of the brain" slider is Noise: the panel slider follows it. */
function nsChatterInput(e) {
  const v = parseFloat(e.target.value);
  if (!isFinite(v) || !ns.params) return;
  ns.params.noise = v;
  e.target.setAttribute('aria-valuetext', nsgBandWord(v, NSIM_RANGES.noise));
  const panel = nsEl('ns-noise');
  if (panel) panel.value = String(v);
  nsSetVal('ns-noise', i18nDec(Math.round(v * 100) / 100));
}

/**
 * The one-time line's place: at the end of the slider's label row, blank until the first move. It
 * takes no line of its own, so there is no empty gap before the move and nothing jumps under a finger.
 */
function nsPushHintHtml() {
  let seen = false;
  try { seen = localStorage.getItem(NS_PUSH_HINT_KEY) === 'seen'; } catch (err) { seen = true; }
  if (seen && !ns.pushHintNow) return '';
  return `<span class="ns-push-hint${ns.pushHintNow ? ' on' : ''}" id="ns-push-hint" aria-live="polite">${ns.pushHintNow ? i18nT('More push, more flashes.') : ''}</span>`;
}

function nsWirePanel(body) {
  const p = ns.params;

  nsOn(nsEl('ns-toggle'), 'click', () => nsSetRunning(!ns.running));
  nsSetRunning(ns.running);
  nsOn(nsEl('ns-reset'), 'click', () => {
    resetNetwork(ns.net);
    nsClearBuffers();
    nsHypCancel(i18nT('the network was reset'));
    toast(i18nT('Network reset to rest.'));
  });
  nsOn(nsEl('ns-presetE'), 'change', (e) => { p.presetE = e.target.value; nsHypCancel(i18nT('the cell type changed')); nsExplainPreset('E', e.target.value); });
  nsOn(nsEl('ns-presetI'), 'change', (e) => { p.presetI = e.target.value; nsHypCancel(i18nT('the cell type changed')); nsExplainPreset('I', e.target.value); });

  const bindSlider = (id, key, unit, after) => {
    nsOn(nsEl(id), 'input', (e) => {
      const v = parseFloat(e.target.value);
      if (!isFinite(v)) return;
      p[key] = v;
      nsSetVal(id, i18nDec(Math.round(v * 100) / 100) + (unit || ''));
      if (after) after(v);
    });
  };
  bindSlider('ns-speed', 'speed', '×');
  // The card's two sliders ARE these two (same ranges, same values), so each pair moves together.
  // Their words live in the guide's More folds, so moving them never swaps the card away.
  bindSlider('ns-I_bg', 'I_bg', '', (v) => {
    const push = nsEl('ns-push');
    if (push) { push.value = String(v); push.setAttribute('aria-valuetext', nsgBandWord(v, NSIM_RANGES.I_bg)); }
  });
  bindSlider('ns-noise', 'noise', '', (v) => {
    const chat = nsEl('nsg-chatter');
    if (chat) { chat.value = String(v); chat.setAttribute('aria-valuetext', nsgBandWord(v, NSIM_RANGES.noise)); }
  });
  nsOn(nsEl('nsg-restart-panel'), 'click', nsRestartGuide);

  for (const m of NEUROMOD_UI) {
    nsOn(nsEl('ns-' + m.key), 'input', (e) => {
      const v = parseFloat(e.target.value);
      if (!isFinite(v)) return;
      if (m.key === 'ach') { p.achD = v; p.achEE = v; } else { p[m.key] = v; }
      nsSetVal('ns-' + m.key, i18nDec(Math.round(v * 100) / 100));
      nsHypCancel(i18nT('a slider moved mid-measurement'));
      nsExplainMod(m);
    });
  }

  const adv = () => {
    const on = nsEl('ns-adv-on') && nsEl('ns-adv-on').checked;
    if (!on) { p.advanced = null; return; }
    p.advanced = {
      a: parseFloat(nsEl('ns-a').value), b: parseFloat(nsEl('ns-b').value),
      c: parseFloat(nsEl('ns-c').value), d: parseFloat(nsEl('ns-d').value),
    };
  };
  for (const k of ['a', 'b', 'c', 'd']) {
    nsOn(nsEl('ns-' + k), 'input', (e) => {
      const v = parseFloat(e.target.value);
      nsSetVal('ns-' + k, i18nDec(Math.round(v * 1000) / 1000) + (k === 'c' ? ' mV' : ''));
      adv();
      nsExplainAdvanced(k, v);
    });
  }
  nsOn(nsEl('ns-adv-on'), 'change', adv);
  if (body) body.querySelectorAll('input[type=range]').forEach((el) => {
    el.addEventListener('keydown', (e) => e.stopPropagation());  // arrows belong to the slider here
  });
}

/* ---------- explain copy ---------- */

/* ---------- the guide (card text and pure logic: neurons-guide.js) ---------- */

function nsFocus(el) {
  if (el && typeof el.focus === 'function') { try { el.focus({ preventScroll: true }); } catch (err) { /* old browser */ } }
}

/** True on a touch screen without hover: step 4 then says "Tap a row" instead of "Point at a row". */
function nsTouch() {
  try { return !!(window.matchMedia && window.matchMedia('(hover: none)').matches); } catch (err) { return false; }
}

/**
 * Draw the card for where the reader is (a guide step, or 'all'). The card is re-rendered on every
 * step, so a keyboard reader's focus goes back to the button that was pressed, or to the one that now
 * does the same job (Next on step 1, Start over on step 4).
 */
function nsRenderCard() {
  const R = NSIM_RANGES;
  const view = ns.view;
  const p = ns.params || NSIM_DEFAULTS;
  const card = nsgCard(view, {
    pushR: R.I_bg, push: p.I_bg,
    noiseR: R.noise, noise: p.noise,
    pushHint: (view === 1 || view === 'all') ? nsPushHintHtml() : '',
    panelHint: nsPanelHint(view),
    show: ns.show,
    lit: nsLitInfo(),
    touch: nsTouch(),
    changed: nsgChanged(p, NSIM_DEFAULTS).length > 0,
  });
  const ex = nsEl('explain-panel');
  const ae = document.activeElement;
  const had = ae && ae.id && ex && ex.contains(ae) ? ae.id : '';
  ns.lastExplainKey = 'guide:' + view;
  explain({ title: card.title, html: card.html });
  if (!had) return;
  const same = { 'nsg-show-all': 'nsg-show-' + (ns.show || 'e') };
  nsFocus(nsEl(had) || nsEl(same[had] || '') || nsEl('nsg-next') || nsEl('nsg-back'));
}

/**
 * The one-visit "Your lists and controls are here." line goes on the first card that shows it, and
 * only there: once the reader has moved on (Next, or All controls), it has done its job.
 */
function nsPanelHint(view) {
  if (ns.hintView === undefined) ns.hintView = uiPanelHintHtml('neurons') ? view : null;
  return ns.hintView === view ? uiPanelHintHtml('neurons') : '';
}

/**
 * "Put them back" on a guide card: the chemicals, cell types and Advanced numbers return to the
 * model's defaults (the guide's own push and chatter, and the speed, stay as the reader set them).
 */
function nsResetRest() {
  if (!ns.params) return;
  for (const k of nsgChanged(ns.params, NSIM_DEFAULTS)) {
    if (!NSG_OWN_KEYS.includes(k)) ns.params[k] = NSIM_DEFAULTS[k];
  }
  nsHypCancel(i18nT('the settings were put back'));
  nsRenderPanel();                     // the panel's sliders, selects and the Advanced switch follow
  nsRenderCard();
  nsFocus(nsEl('nsg-next') || nsEl('ns-push'));   // the pressed link is gone: keep the keyboard on the card
  toast(i18nT('Settings put back to their defaults.'));
}

/** Undo whatever a guide step turned on (a dimmed group, a lit cell, the flash record). */
function nsClearStep() {
  ns.show = '';
  nsSetLit(-1, false);
  const app = nsEl('app');
  if (app) {
    app.classList.remove('nsg-record');
    app.classList.toggle('nsg-guide', ns.view !== 'all');   // the guide's card may grow taller (30-neurons.css)
  }
  nsPlaceRecord(null);
  nsRecordWords(false);
  if (!ns.full) showNeuronPlots(false);
}

/** Turn on what the current step needs: step 4 shows the flash record (and only the record). */
function nsApplyStep() {
  nsClearStep();
  if (ns.view === 4 && !ns.full) {
    const app = nsEl('app');
    if (app) app.classList.add('nsg-record');
    nsRecordWords(true);
    showNeuronPlots(true);
    nsPlaceRecord(ns.discNdc || nsDiscAnchor());
    nsRelayoutPlots();
  }
}

/**
 * Guide step 4 on a wide screen: the flash record sits centred under the disc (CSS puts it at the
 * bottom; this lines it up with the disc and keeps it clear of the card). null puts it back.
 */
function nsPlaceRecord(lay) {
  const box = nsEl('neuron-plots');
  const app = nsEl('app');
  if (!box) return;
  if (!lay || uiNarrow() || !app || !app.classList.contains('nsg-record')) {
    box.style.left = ''; box.style.width = '';
    return;
  }
  const W = (nsEl('stage') && nsEl('stage').clientWidth) || window.innerWidth || 1440;
  const ex = nsRect(nsEl('explain-panel'));
  const left = ex && ex.right <= W * .5 ? ex.right : 0;
  const right = ex && ex.left > W * 0.5 ? ex.left : W;
  const width = Math.min(420, right - left - 32);
  const x = Math.max(left + 16, Math.min(right - width - 16, lay.cx - width / 2));
  box.style.left = Math.round(x) + 'px';
  box.style.width = Math.round(width) + 'px';
}

/** Move the guide to a step and remember it (cg.neurons.level). */
function nsGo(view) {
  if (ns.view === 'all') return;
  ns.view = view;
  nsgSaveLevel(view);
  nsApplyStep();
  nsRenderCard();
}

/**
 * The reader chose All controls (the card link or the ☰): remember it, and show the plots and the
 * status for the visit. A hand-off (save = false) shows the same without changing the reader's place.
 */
function nsChooseAll(save, render) {
  if (save) nsgSaveLevel('all');
  ns.view = 'all';
  nsClearStep();
  nsRevealFull();
  if (render !== false) nsRenderCard();
}

/** "Start the guide again" (on the card and at the top of All controls): fold the panel, back to step 1. */
function nsRestartGuide() {
  ns.full = false;
  setPanelCollapsed(true);           // programmatic: the reader's stored panel choice is left alone
  showNeuronPlots(false);
  ns.view = 1;
  nsgSaveLevel(1);
  nsApplyStep();
  nsRenderCard();
  nsFocus(nsEl('nsg-next'));
}

/** One delegated listener for everything on the card, which is re-rendered often. */
function nsCardClick(e) {
  const t = e.target && e.target.closest ? e.target.closest('button') : null;
  if (!t) return;
  if (t.hasAttribute('data-open-panel')) { nsChooseAll(true); return; }   // panels.js opens the panel itself
  switch (t.id) {
    case 'nsg-next': if (t.getAttribute('aria-disabled') !== 'true') nsGo(nsgStepBy(ns.view, 1)); break;
    case 'nsg-back': nsGo(nsgStepBy(ns.view, -1)); break;
    case 'nsg-again': nsGo(1); break;
    case 'nsg-restart': nsRestartGuide(); break;
    case 'nsg-home': nsRenderCard(); nsFocus(nsEl('ns-push')); break;
    case 'nsg-reset-rest': nsResetRest(); break;
    case 'nsg-show-e': case 'nsg-show-i': {
      const k = t.id.slice(-1);
      ns.show = ns.show === k ? '' : k;
      nsRenderCard();
      break;
    }
    case 'nsg-show-all': ns.show = ''; nsRenderCard(); break;
    case 'nsg-unlit': nsSetLit(-1, false); nsFocus(nsEl('plot-raster')); break;
    default: break;
  }
}

function nsCardInput(e) {
  const id = e.target && e.target.id;
  if (id === 'ns-push') nsPushInput(e);
  else if (id === 'nsg-chatter') nsChatterInput(e);
}

/** The lit cell, as the card describes it. */
function nsLitInfo() {
  return ns.lit >= 0 && ns.net ? { i: ns.lit, exc: !!ns.net.isExc[ns.lit], pinned: ns.litPinned } : null;
}

/**
 * Light one cell from the flash record: its dot turns white and grows, its row gets a band, and the
 * card's line names it. -1 clears all three.
 */
function nsSetLit(i, pinned) {
  const N = ns.net ? ns.net.N : 0;
  const next = i >= 0 && i < N ? i : -1;
  const pin = next >= 0 && !!pinned;
  if (next === ns.lit && pin === ns.litPinned) return;
  const prev = ns.lit;
  ns.lit = next;
  ns.litPinned = pin;
  if (prev >= 0) nsCellMatrix(prev);
  if (next >= 0) nsCellMatrix(next);
  if (ns.overlay) ns.overlay.instanceMatrix.needsUpdate = true;
  nsPaintBand();
  const line = nsEl('nsg-lit');
  if (line) {
    const L = nsLitInfo();
    line.innerHTML = nsgLitLine(L);
  }
}

/** The band over the lit row of the flash record (a thin strip, so the record stays readable). */
function nsPaintBand() {
  const cv = nsEl('plot-raster');
  if (ns.lit < 0 || !cv || !cv.parentNode || !ns.net) { if (ns.band) ns.band.hidden = true; return; }
  if (!ns.band) {
    ns.band = document.createElement('div');
    ns.band.className = 'nsg-band';
    ns.band.setAttribute('aria-hidden', 'true');
  }
  if (ns.band.parentNode !== cv.parentNode) cv.parentNode.appendChild(ns.band);
  const h = cv.clientHeight, row = h / ns.net.N;
  ns.band.style.left = cv.offsetLeft + 'px';
  ns.band.style.width = cv.clientWidth + 'px';
  ns.band.style.top = Math.round(cv.offsetTop + (ns.lit + 0.5) * row - 2) + 'px';
  ns.band.hidden = false;
}

/** Hover (mouse), tap, and the up/down keys on the flash record light a row's dot. */
function nsWireRaster() {
  const cv = nsEl('plot-raster');
  if (!cv) return;
  const row = (e) => { const r = cv.getBoundingClientRect(); return nsgRowAt(e.clientY - r.top, r.height, ns.net ? ns.net.N : 1); };
  cv.tabIndex = 0;
  cv.setAttribute('aria-label', i18nT('Flash record: one row per cell. Up and down arrows light a cell on the disc.'));
  nsOn(cv, 'pointermove', (e) => { if (e.pointerType === 'mouse' && !ns.litPinned) nsSetLit(row(e), false); });
  nsOn(cv, 'pointerleave', (e) => { if (e.pointerType === 'mouse' && !ns.litPinned) nsSetLit(-1, false); });
  nsOn(cv, 'click', (e) => {
    const i = row(e);
    if (ns.view === 'all') { nsFollow(i); return; }     // All controls: a click follows the cell in the trace
    if (ns.litPinned && ns.lit === i) nsSetLit(-1, false); else nsSetLit(i, true);
  });
  nsOn(cv, 'keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    e.stopPropagation();                                   // up/down belong to the record here
    const N = ns.net ? ns.net.N : 1;
    const from = ns.lit >= 0 ? ns.lit : (e.key === 'ArrowDown' ? -1 : N);
    nsSetLit(Math.max(0, Math.min(N - 1, from + (e.key === 'ArrowDown' ? 1 : -1))), ns.view !== 'all');
  });
  nsOn(cv, 'blur', () => { if (ns.view === 'all' && !ns.litPinned) nsSetLit(-1, false); });
}

/** Follow one cell in the membrane trace (All controls). */
function nsFollow(i) {
  ns.highlight = nsClamp(i, 0, ns.net.N - 1);
  ns.trT.length = 0; ns.trV.length = 0; ns.trU.length = 0;
  const t = ns.plots && ns.plots.trace;
  if (t) { t.ctx.clearRect(0, 0, t.cv.width, t.cv.height); t.lastT = ns.net.t; }
  nsSetFollowLabel();
  toast(ns.net.isExc[ns.highlight] ? i18nT('Following neuron #{n} (excitatory).', { n: ns.highlight }) : i18nT('Following neuron #{n} (inhibitory).', { n: ns.highlight }));
}

/** The quiet way back from a panel control's explanation to the cells (the All controls card). */
function nsBackRow() {
  return `<p class="ns-toy">${i18nTK(NSG_TOY)}</p>
      <div class="ns-open-row"><button class="link-btn" type="button" id="nsg-home">${i18nT('‹ Back to the cells')}</button></div>`;
}

function nsExplainMod(m) {
  if (ns.lastExplainKey === 'mod:' + m.key) return;
  ns.lastExplainKey = 'mod:' + m.key;
  const def = nsModDef(m.modulator);
  const badge = neuroConfidenceBadge(def.confidence);
  explain({
    title: i18nModName(m),
    badge: i18nTK(badge.label),
    badgeClass: badge.cls,
    html: `
      <p><span class="ns-lead">${i18nT('Here:')}</span> ${nsEsc(m.short || m.sim)}</p>
      ${nsFold(i18nT('Real circuits vs this simulation'), `
        <p><span class="ns-lead">${i18nT('In real circuits:')}</span> ${nsEsc(m.real)}</p>
        <p><span class="ns-lead">${i18nT('In this simulation:')}</span> ${i18nT('the slider {sim}', { sim: nsEsc(m.sim) })}</p>
        <p class="muted">${i18nT('Parameters touched: <span class="mono">{param}</span>', { param: nsEsc(m.param) })}</p>
        <p class="muted">${nsEsc(i18nNeuroConfidence(def))}</p>`)}
      <div class="note">${nsEsc(m.caution || '')}</div>
      ${nsBackRow()}`,
  });
}

function nsExplainPreset(which, key) {
  const p = NEURON_PRESETS[key];
  if (!p) return;
  const shown = i18nPreset(key, p);
  ns.lastExplainKey = 'preset:' + which + key;
  explain({
    title: `${shown.name}`,
    badge: which === 'E' ? i18nT('excitatory population') : i18nT('inhibitory population'),
    html: `
      <p>${nsEsc(shown.note)}</p>
      <p class="mono">a = ${i18nDec(p.a)} · b = ${i18nDec(p.b)} · c = ${i18nDec(p.c)} mV · d = ${i18nDec(p.d)}</p>
      ${nsFold(i18nT('why this matters'), `<p>${i18nT('Same two equations, four different numbers. One recipe reproduces regular spiking, bursting, chattering, fast spiking and low-threshold spiking without changing anything else.')}</p>`)}
      ${key === 'TC' ? `<div class="note">${i18nT('This set only bursts from a hyperpolarised hold, so turn the background drive down to see it. What a preset does depends on the current you inject too.')}</div>` : ''}
      ${nsBackRow()}`,
  });
}

function nsExplainAdvanced(k, v) {
  const copy = {
    a: i18nT('How fast the recovery variable u chases v. Small a means slow recovery: bursting and adaptation.'),
    b: i18nT('How strongly sub-threshold voltage wobbles recruit u. Larger b makes the neuron resonant.'),
    c: i18nT('The voltage the neuron snaps back to right after a spike. A less negative c makes bursting easier.'),
    d: i18nT('How big a jump u takes after every spike. Larger d means more spike-frequency adaptation.'),
  };
  ns.lastExplainKey = 'adv:' + k;
  explain({
    title: i18nT('Parameter {k} = {v}', { k, v: i18nDec(Math.round(v * 1000) / 1000) }),
    badge: i18nT('fitted parameter'),
    badgeClass: 'mid',
    html: `<p>${copy[k]}</p>
      <div class="note">${i18nT(`None of these four are biophysical quantities — they are curve-fit numbers, so no
      term here maps onto a measured ion-channel conductance.`)}</div>
      ${nsBackRow()}`,
  });
}

/* ---------- plots ---------- */

/**
 * The plots container is short (it is bottom-bound so it can never reach the Explain card), so only
 * the raster and the membrane trace stay open. Population rate joins the phase portrait in the one
 * collapsible group, which starts open only on a tall viewport. Structure only — the container's own
 * position and bounds belong to the skeleton.
 * @returns {HTMLDetailsElement|null} the "more plots" group
 */
function nsBuildPlotLayout() {
  const box = nsEl('neuron-plots');
  const phase = nsEl('plot-phase');
  const det = phase && phase.closest ? phase.closest('details') : null;
  if (!box || !det) return det;
  det.classList.add('ns-more');

  const sum = det.querySelector(':scope > summary');
  if (sum) sum.textContent = i18nT('More plots');

  const rate = nsEl('plot-rate');
  const rateBlock = rate && rate.closest ? rate.closest('.plot') : null;
  if (rateBlock && rateBlock !== det && !det.contains(rateBlock)) {
    if (sum && sum.nextSibling) det.insertBefore(rateBlock, sum.nextSibling);
    else det.appendChild(rateBlock);
  }
  // Short labels only: each shares one row with its legend, so a long label pushes the legend out.
  for (const [id, text] of [['plot-raster', i18nT('Spikes')], ['plot-trace', i18nT('Membrane v, u')], ['plot-rate', i18nT('Rate')]]) {
    const cv = nsEl(id);
    const lab = cv && cv.parentNode ? cv.parentNode.querySelector('.plot-label') : null;
    if (lab) lab.textContent = text;
  }

  if (!det.dataset.nsInit) {                                   // first entry decides; a user toggle wins after
    det.dataset.nsInit = '1';
    det.open = false;   // the raster alone is the default view; the instruments are one click away
  }
  return det;
}

function nsSetupPlots() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const prev = ns.plots || {};
  // Size every canvas from its own CSS box, never from a fixed pixel guess. A canvas inside the
  // closed "more plots" group measures 0 and is simply not drawn until it is opened again.
  const make = (id, key) => {
    const cv = nsEl(id);
    if (!cv) return null;
    const box = cv.getBoundingClientRect();
    const w = Math.round(box.width * dpr), h = Math.round(box.height * dpr);
    if (w < 8 || h < 8) return null;
    const old = prev[key];
    if (old && old.cv === cv && old.dpr === dpr && cv.width === w && cv.height === h) return old;
    cv.width = w; cv.height = h;                                               // resizing clears it
    return { cv, ctx: cv.getContext('2d'), acc: 0, lastT: ns.net ? ns.net.t : 0, dpr };
  };
  ns.plots = {
    raster: make('plot-raster', 'raster'),
    trace: make('plot-trace', 'trace'),
    rate: make('plot-rate', 'rate'),
    phase: make('plot-phase', 'phase'),
  };
}

/** Re-measure after anything that can change the container's box or its content height. */
function nsRelayoutPlots() {
  nsSetupPlots();
  nsUpdatePlotFade();
  ns.discNdc = null;                        // the stage changed size: re-measure the inset's anchor
}

/** Fade the bottom edge only while there is clipped content below, so it reads as "more below". */
function nsUpdatePlotFade() {
  const box = nsEl('neuron-plots');
  if (!box) return;
  const more = box.scrollHeight - box.clientHeight - box.scrollTop;
  box.classList.toggle('ns-fade', box.scrollHeight - box.clientHeight > 4 && more > 4);
}

/** Guide step 4 shows the record under its plain name; All controls keeps 'Spikes' and its legend. */
const NS_RECORD_GUIDE = { label: 'Flash record', labelKey: i18nK('Flash record'), legend: i18nK('<span class="key"><i class="swatch e"></i>excite</span><span class="key"><i class="swatch i"></i>calm</span><span class="sep">·</span><span>one row per cell</span>') };

/** Name the record for the guide (plain words) or for All controls (the science words). */
function nsRecordWords(guide) {
  const cv = nsEl('plot-raster');
  const head = cv && cv.parentNode ? cv.parentNode.querySelector(':scope > .ns-plot-head') : null;
  if (!head) return;
  const lab = head.querySelector('.plot-label'), leg = head.querySelector('.ns-legend');
  if (lab) lab.textContent = guide ? i18nTK(NS_RECORD_GUIDE.labelKey) : i18nT('Spikes');
  if (leg) leg.innerHTML = guide ? i18nTK(NS_RECORD_GUIDE.legend) : i18nTK(NS_LEGENDS['plot-raster']);
}

const NS_LEGENDS = {
  'plot-raster': i18nK('<span class="key"><i class="swatch e"></i>excite</span><span class="key"><i class="swatch i"></i>calm</span><span class="sep">·</span><span>1 dot = 1 spike · last 3 s</span>'),
  'plot-trace': i18nK('<span class="key"><i class="swatch e"></i>voltage</span><span class="key"><i class="swatch i"></i>recovery</span><span class="sep">·</span><span id="ns-follow">neuron #0</span>'),
  'plot-rate': i18nK('<span class="key"><i class="swatch e"></i>excite</span><span class="key"><i class="swatch i"></i>calm</span><span class="sep">·</span><span>Hz · 10 ms bins · 0-40</span>'),
  'plot-phase': i18nK('<span class="key"><i class="swatch n"></i>dv/dt=0</span><span class="key"><i class="swatch i"></i>du/dt=0</span><span class="sep">·</span><span>amber = live (v, u)</span>'),
};

/**
 * Legends are injected here rather than in body.html, which the orchestrator owns. Each one shares a
 * single header row with the plot's label, which saves a whole line of height per plot.
 */
function nsAddLegends() {
  for (const id of Object.keys(NS_LEGENDS)) {
    const cv = nsEl(id);
    if (!cv || !cv.parentNode) continue;
    const block = cv.parentNode;
    let head = block.querySelector(':scope > .ns-plot-head');
    if (!head) {
      head = document.createElement('div');
      head.className = 'ns-plot-head';
      block.insertBefore(head, cv);
    }
    const lab = block.querySelector(':scope > .plot-label');   // never a <summary>: that must stay put
    if (lab) head.insertBefore(lab, head.firstChild);
    let leg = head.querySelector(':scope > .ns-legend');
    if (!leg) {
      leg = document.createElement('div');
      leg.className = 'ns-legend';
      head.appendChild(leg);
    }
    leg.innerHTML = i18nTK(NS_LEGENDS[id]);
  }
  nsSetFollowLabel();
}

function nsSetFollowLabel() {
  const el = nsEl('ns-follow');
  if (!el || !ns.net) return;
  el.textContent = ns.net.isExc[ns.highlight] ? i18nT('cell #{n} (excites)', { n: ns.highlight }) : i18nT('cell #{n} (calms)', { n: ns.highlight });
}

function nsScroll(p, dx) {
  const { ctx, cv } = p;
  const buf = p.buf || (p.buf = document.createElement('canvas'));
  if (buf.width !== cv.width || buf.height !== cv.height) { buf.width = cv.width; buf.height = cv.height; }
  const bctx = p.bctx || (p.bctx = buf.getContext('2d'));
  bctx.globalCompositeOperation = 'copy';
  bctx.drawImage(cv, 0, 0);
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(buf, -dx, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(cv.width - dx, 0, dx, cv.height);
}

function nsDrawStrips() {
  const net = ns.net;
  if (!net || !ns.plots) return;
  const now = net.t;

  // --- raster -------------------------------------------------------------------
  const R = ns.plots.raster;
  if (R && R.cv.width > 4) {
    const w = R.cv.width, h = R.cv.height, dpr = R.dpr;
    R.acc += (now - R.lastT) * (w / NS_WINDOW_MS);
    const dx = Math.floor(R.acc);
    if (dx >= w) { R.ctx.clearRect(0, 0, w, h); R.acc = 0; R.lastT = now; }
    else if (dx > 0) {
      R.acc -= dx;
      nsScroll(R, dx);
      const t0 = R.lastT, span = Math.max(1e-6, now - t0);
      const ctx = R.ctx;
      const dotH = Math.max(1, Math.round(h / net.N));
      for (let k = ns.spkT.length - 1; k >= 0; k--) {
        const t = ns.spkT[k];
        if (t <= t0) break;
        if (t > now) continue;
        const i = ns.spkI[k];
        const x = w - dx + ((t - t0) / span) * dx;
        ctx.fillStyle = net.isExc[i] ? NS_COL_E : NS_COL_I;
        ctx.fillRect(x, (i / net.N) * h, Math.max(1, dpr), dotH);
      }
      R.lastT = now;
    }
  }

  // --- membrane trace ------------------------------------------------------------
  const T = ns.plots.trace;
  if (T && T.cv.width > 4) {
    const w = T.cv.width, h = T.cv.height, dpr = T.dpr;
    T.acc += (now - T.lastT) * (w / NS_WINDOW_MS);
    const dx = Math.floor(T.acc);
    if (dx >= w) { T.ctx.clearRect(0, 0, w, h); T.acc = 0; T.lastT = now; }
    else if (dx > 0) {
      T.acc -= dx;
      nsScroll(T, dx);
      const ctx = T.ctx, t0 = T.lastT;
      let vmin = 1e9, vmax = -1e9, umin = 1e9, umax = -1e9, any = false;
      for (let k = ns.trT.length - 1; k >= 0; k--) {
        if (ns.trT[k] <= t0) break;
        any = true;
        vmin = Math.min(vmin, ns.trV[k]); vmax = Math.max(vmax, ns.trV[k]);
        umin = Math.min(umin, ns.trU[k]); umax = Math.max(umax, ns.trU[k]);
      }
      if (any) {
        const vy = (v) => h - ((nsClamp(v, -90, 35) + 90) / 125) * h * 0.92 - h * 0.04;
        const uy = (u) => h - ((nsClamp(u, -25, 25) + 25) / 50) * h * 0.92 - h * 0.04;
        ctx.lineWidth = Math.max(1, dpr);
        ctx.strokeStyle = 'rgba(106,166,255,0.85)';
        ctx.beginPath(); ctx.moveTo(w - dx, uy(umin)); ctx.lineTo(w - 0.5, uy(umax)); ctx.stroke();
        ctx.strokeStyle = NS_COL_E;
        ctx.beginPath(); ctx.moveTo(w - dx, vy(vmin)); ctx.lineTo(w - 0.5, vy(vmax)); ctx.stroke();
      }
      T.lastT = now;
    }
  }

  // --- population rate -----------------------------------------------------------
  const P = ns.plots.rate;
  if (P && P.cv.width > 4) {
    const w = P.cv.width, h = P.cv.height, dpr = P.dpr;
    P.acc += (now - P.lastT) * (w / NS_WINDOW_MS);
    const dx = Math.floor(P.acc);
    if (dx >= w) { P.ctx.clearRect(0, 0, w, h); P.acc = 0; P.lastT = now; P.prevE = undefined; }
    else if (dx > 0) {
      P.acc -= dx;
      nsScroll(P, dx);
      const ctx = P.ctx;
      const top = 40;                                    // Hz at the top of the plot (values above it clip)
      const y = (r) => h - nsClamp(r / top, 0, 1) * (h - 2) - 1;
      ctx.lineWidth = Math.max(1, dpr);
      if (P.prevE !== undefined) {
        ctx.strokeStyle = 'rgba(106,166,255,0.9)';
        ctx.beginPath(); ctx.moveTo(w - dx, y(P.prevI)); ctx.lineTo(w - 0.5, y(ns.rateI)); ctx.stroke();
        ctx.strokeStyle = NS_COL_E;
        ctx.beginPath(); ctx.moveTo(w - dx, y(P.prevE)); ctx.lineTo(w - 0.5, y(ns.rateE)); ctx.stroke();
      }
      P.prevE = ns.rateE; P.prevI = ns.rateI;
      P.lastT = now;
    }
  }
}

function nsDrawPhase() {
  const P = ns.plots && ns.plots.phase;
  const net = ns.net;
  if (!P || !net) return;
  const det = P.cv.closest ? P.cv.closest('details') : null;
  if (det && !det.open) return;                 // sizing happens in nsSetupPlots, on the toggle event
  const { ctx, cv, dpr } = P;
  const w = cv.width, h = cv.height;
  if (w < 8) return;
  ctx.clearRect(0, 0, w, h);

  const i = ns.highlight;
  const vLo = -90, vHi = 35, uLo = -25, uHi = 25;
  const X = (v) => ((nsClamp(v, vLo, vHi) - vLo) / (vHi - vLo)) * (w - 2) + 1;
  const Y = (u) => h - ((nsClamp(u, uLo, uHi) - uLo) / (uHi - uLo)) * (h - 2) - 1;
  const I = net.Isyn_E[i] - net.Isyn_I[i] + (net.isExc[i] ? ns.params.I_bg : ns.params.I_bg * 0.6);

  ctx.lineWidth = Math.max(1, dpr);
  ctx.strokeStyle = 'rgba(232,234,240,0.25)';            // dv/dt = 0
  ctx.beginPath();
  for (let v = vLo; v <= vHi; v += 1) {
    const u = 0.04 * v * v + 5 * v + 140 + I;
    if (v === vLo) ctx.moveTo(X(v), Y(u)); else ctx.lineTo(X(v), Y(u));
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(106,166,255,0.4)';             // du/dt = 0
  ctx.beginPath();
  ctx.moveTo(X(vLo), Y(net.b[i] * vLo));
  ctx.lineTo(X(vHi), Y(net.b[i] * vHi));
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245,183,74,0.7)';
  ctx.beginPath();
  const from = Math.max(0, ns.trV.length - 400);
  for (let k = from; k < ns.trV.length; k++) {
    const x = X(ns.trV[k]), y = Y(ns.trU[k]);
    if (k === from) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = NS_COL_E;
  ctx.beginPath();
  ctx.arc(X(net.v[i]), Y(net.u[i]), 2.5 * dpr, 0, Math.PI * 2);
  ctx.fill();
}

function nsClearBuffers() {
  ns.spkT.length = 0; ns.spkI.length = 0;
  ns.trT.length = 0; ns.trV.length = 0; ns.trU.length = 0;
  ns.rtT.length = 0; ns.rtE.length = 0; ns.rtI.length = 0;
  ns.binT = ns.net ? ns.net.t : 0; ns.binE = 0; ns.binI = 0;
  if (ns.plots) {
    for (const k of ['raster', 'trace', 'rate']) {
      const p = ns.plots[k];
      if (!p) continue;
      p.ctx.clearRect(0, 0, p.cv.width, p.cv.height);
      p.lastT = ns.net ? ns.net.t : 0; p.acc = 0; p.prevE = undefined; p.prevI = undefined;
    }
  }
}

/* ---------- 3D overlay ---------- */

/** A visible element's box, or null. */
function nsRect(el) {
  try {
    if (el && !el.hidden) { const b = el.getBoundingClientRect(); if (b.width > 0 && b.height > 0) return b; }
  } catch (err) { /* detached */ }
  return null;
}

/**
 * Where the population sits and how big it is: the middle of the free stage, anchored in SCREEN space.
 *
 * The disc is the subject here, so it is large: its diameter is the smaller of NS_DISC_HFRAC of the
 * height and NS_DISC_WFRAC of the width. It keeps clear of the top bar, the side panel, the card and
 * the plots, and leaves NS_CTL_H under itself for its Pause button. On a phone the card is a bottom
 * sheet, so the disc fills the gap above it (and shrinks if that gap is smaller), never under it.
 *
 * @returns {{x:number, y:number, d:number, cx:number, cy:number, H:number}} the centre in normalised
 *   device coordinates (-1..1, y up), the diameter and centre in px, and the stage height in px
 */
function nsDiscAnchor() {
  const stage = nsEl('stage');
  const W = (stage && stage.clientWidth) || window.innerWidth || 1440;
  const H = (stage && stage.clientHeight) || window.innerHeight || 900;
  const bar = nsRect(nsEl('topbar'));
  const ex = nsRect(nsEl('explain-panel'));
  const plots = nsRect(nsEl('neuron-plots'));
  let top = (bar ? bar.bottom : 64) + 12;
  let bottom = H - 36;                        // the footer disclaimer
  let left = 0, right = W;
  if (W <= 760) {
    const credit = nsRect(document.querySelector('.brain-credit'));
    if (credit) top = Math.max(top, credit.bottom + 8);
    // On a landscape phone the plots sit below the disc, to the right of the text.
    if (ex && ex.width < W * .5) {
      left = ex.right;
      top = Math.max(top, nsRect(nsEl('view-controls'))?.bottom || 0);
      if (plots) bottom = Math.min(bottom, plots.top - 6);
    } else {
      if (plots) top = Math.max(top, plots.bottom + 10);
      if (ex) bottom = Math.min(bottom, ex.top - 6);
    }
  } else {
    const side = nsEl('side-panel');
    if (side && !side.classList.contains('collapsed')) { const r = nsRect(side); if (r) right = r.left; }
    // Keep both the text and its plots to the left of the live disc.
    for (const r of [ex, plots]) {
      if (!r) continue;
      if (r === plots && ns.view === 4 && !ns.full) bottom = Math.min(bottom, r.top - 6);
      else if (r.left > W * 0.5) right = Math.min(right, r.left);
      else if (r.right < W * 0.55) left = Math.max(left, r.right);
      else if (r.top > H * 0.5) bottom = Math.min(bottom, r.top - 6);
    }
  }
  bottom -= NS_CTL_H;
  const d = Math.max(48, Math.min(H * NS_DISC_HFRAC, W * NS_DISC_WFRAC, bottom - top, right - left - 32));
  let cx = W / 2;
  const lo = left + 16 + d / 2, hi = right - 16 - d / 2;
  cx = lo <= hi ? Math.min(hi, Math.max(lo, cx)) : (left + right) / 2;
  let cy = W <= 760 ? (top + bottom) / 2 : H * 0.5;
  if (W > 760) cy = Math.min(bottom - d / 2, Math.max(top + d / 2, cy));
  return { x: (cx / W) * 2 - 1, y: 1 - (cy / H) * 2, d, cx, cy, H };
}

/** Keep the inset at its screen anchor, face-on to the camera, one fixed distance in front of it. */
function nsAnchorOverlay(app) {
  const mesh = ns.overlay;
  const scene = app && app.scene;
  if (!mesh || !scene || !scene.camera || !scene.THREE) return;
  const cam = scene.camera;
  if (!ns.discNdc) ns.discNdc = nsDiscAnchor();
  if (Math.abs(ns.discNdc.d - ns.discD) > 0.5) nsSizeOverlay(scene, ns.discNdc);
  cam.updateMatrixWorld();                        // the camera moved this frame and has not been rendered yet
  const v = new scene.THREE.Vector3(ns.discNdc.x, ns.discNdc.y, 0.5);
  v.unproject(cam);
  v.sub(cam.position).normalize().multiplyScalar(NS_DISC_DIST).add(cam.position);
  mesh.position.copy(v);
  mesh.quaternion.copy(cam.quaternion);
}

/** The scene's vertical field of view in radians (40 degrees today; read it rather than assume it). */
function nsCameraFovRad(scene) {
  const fov = scene && scene.camera ? scene.camera.fov : 0;
  return (typeof fov === 'number' && fov > 1 && fov < 179) ? (fov * Math.PI) / 180 : 0;
}

/** Rewrite the 150 instance matrices for a disc of lay.d px on a stage lay.H px tall, and move the Pause button under it. */
function nsSizeOverlay(scene, lay) {
  const mesh = ns.overlay, unit = ns.discUnit;
  if (!mesh || !unit || !scene || !scene.THREE) return;
  const halfFov = (nsCameraFovRad(scene) || 0.698) / 2;
  ns.discR = (lay.d / Math.max(1, lay.H)) * NS_DISC_DIST * Math.tan(halfFov);   // world radius of lay.d px
  if (!ns.dummy) ns.dummy = new scene.THREE.Object3D();
  const N = unit.length / 3;
  for (let i = 0; i < N; i++) nsCellMatrix(i);
  mesh.instanceMatrix.needsUpdate = true;
  ns.discD = lay.d;
  nsPlaceControls(lay);
}

/** One cell's place and size on the disc; the cell lit from the flash record is drawn larger. */
function nsCellMatrix(i) {
  const mesh = ns.overlay, unit = ns.discUnit, dummy = ns.dummy, R = ns.discR;
  if (!mesh || !unit || !dummy || !(R > 0)) return;
  dummy.position.set(unit[i * 3] * R, unit[i * 3 + 1] * R, 0);
  dummy.scale.setScalar(unit[i * 3 + 2] * R * NS_DISC_DOT * (i === ns.lit ? 1.9 : 1));   // geometry is a 0.05-radius sphere
  dummy.updateMatrix();
  mesh.setMatrixAt(i, dummy.matrix);
}

/** The Pause button sits centred just under the disc. */
function nsPlaceControls(lay) {
  const el = ns.ctl;
  if (!el || !lay) return;
  el.style.left = Math.round(lay.cx) + 'px';
  el.style.top = Math.round(lay.cy + lay.d / 2 + NS_CTL_GAP) + 'px';
}

function nsBuildOverlay(app) {
  const scene = app && app.scene;
  if (!scene || !scene.THREE || typeof scene.addOverlay !== 'function') return;
  const THREE = scene.THREE;
  const net = ns.net;
  const geo = new THREE.SphereGeometry(0.05, 12, 8);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.95,
    depthWrite: false, depthTest: false, fog: false,   // an inset in front of the scene, not inside it
  });
  const mesh = new THREE.InstancedMesh(geo, mat, net.N);
  mesh.frustumCulled = false;
  mesh.renderOrder = 999;
  const col = new THREE.Color();
  // A unit disc: 120 excitatory cells on a phyllotaxis spiral, 30 inhibitory ones on a ring around them.
  // nsSizeOverlay scales it to the current diameter.
  const unit = new Float32Array(net.N * 3);
  let e = 0, inh = 0;
  for (let i = 0; i < net.N; i++) {
    const exc = net.isExc[i] === 1;
    const n = exc ? net.nExc : net.nInh;
    const k = exc ? e++ : inh++;
    let x, y;
    if (exc) {
      const r = 0.82 * Math.sqrt((k + 0.5) / n);
      const a = k * 2.39996323;
      x = Math.cos(a) * r; y = Math.sin(a) * r;
    } else {
      const a = (k / n) * Math.PI * 2;
      x = Math.cos(a); y = Math.sin(a);
    }
    unit[i * 3] = x; unit[i * 3 + 1] = y; unit[i * 3 + 2] = exc ? 1 : 1.25;
    mesh.setColorAt(i, col.set(exc ? NS_COL_E : NS_COL_I).multiplyScalar(NS_DOT_REST));
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.addOverlay(mesh);
  ns.overlay = mesh;
  ns.discUnit = unit;
  ns.discD = 0;
  ns.discNdc = nsDiscAnchor();
  nsSizeOverlay(scene, ns.discNdc);
  ns.act = new Float32Array(net.N);
  ns.colE = new THREE.Color(NS_COL_E);
  ns.colI = new THREE.Color(NS_COL_I);
  ns.tmpCol = new THREE.Color();
}

function nsUpdateOverlay(dt) {
  const mesh = ns.overlay;
  if (!mesh || !ns.act) return;
  const net = ns.net;
  const decay = Math.exp(-dt / 0.13);
  const c = ns.tmpCol;
  const dim = nsgDim(ns.show);                   // guide step 2 can light one group only
  for (let i = 0; i < net.N; i++) {
    const a = (ns.act[i] *= decay);
    if (i === ns.lit) c.setRGB(1, 1, 1).multiplyScalar(0.75 + 0.6 * a);
    else c.copy(net.isExc[i] ? ns.colE : ns.colI).multiplyScalar((NS_DOT_REST + 1.5 * a) * (net.isExc[i] ? dim.e : dim.i));
    mesh.setColorAt(i, c);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/* ---------- status ---------- */

function nsNetworkState() {
  if (ns.rateE < 0.4 && ns.rateI < 0.4) return { label: i18nT('silent'), hint: i18nT('nothing is driving it — raise the background current or noise, or lower GABA tone') };
  if (ns.rateE > 60 || ns.rateI > 120) return { label: i18nT('running away'), hint: i18nT('firing near the model ceiling — this is a runaway regime, not a healthy one') };
  return { label: i18nT('firing out of step'), hint: i18nT('irregular firing, no global lockstep (asynchronous)') };
}

function nsUpdateStatus() {
  if (!ns.statusEl) return;
  const st = nsNetworkState();
  ns.statusEl.innerHTML =
    `<span class="ns-dot ns-dot-e"></span><span>${i18nT('excite cells: <span class="mono">{n}</span> spikes a second', { n: Math.round(ns.rateE) })}</span>` +
    `<span class="ns-dot ns-dot-i"></span><span>${i18nT('calm cells: <span class="mono">{n}</span> a second', { n: Math.round(ns.rateI) })}</span>` +
    `<span class="ns-state">${nsEsc(st.label)}</span>`;
  ns.statusEl.title = i18nT('{hint}. Excitatory {e} Hz, inhibitory {i} Hz.', { hint: st.hint, e: i18nN(ns.rateE, 1), i: i18nN(ns.rateI, 1) });
}

/* ---------- hypothesis card (predicted vs observed) ---------- */

/**
 * The rule table. Each row says which way a parameter pushes the excitatory and inhibitory rates,
 * and how to say that in one sentence. These are the directions THIS simulation is wired for — read
 * nsimStep for the arithmetic — not claims about real neuromodulators.
 *
 * `span` is the parameter's own range, so a change is scored as a fraction of what the slider can do.
 */
const NS_HYP_RULES = [
  {
    key: 'gainNE', label: i18nK('noradrenaline'), span: 1, e: 1.0, i: 0.7,
    up: i18nK('raises the gain on every input (and trims the noise), so firing should rise'),
    down: i18nK('lowers the gain on every input, so firing should fall'),
  },
  {
    key: 'gaba', label: i18nK('GABA tone'), span: 2, e: -1.2, i: -0.9,
    up: i18nK('scales every inhibitory synapse up, so both rates should fall'),
    down: i18nK('weakens every inhibitory synapse, so both rates should rise'),
  },
  {
    key: 'achD', label: i18nK('acetylcholine'), span: 1, e: 0.4, i: 0.25,
    up: i18nK('trims spike-frequency adaptation, so excitatory cells should fire a little more'),
    down: i18nK('restores adaptation, so excitatory cells should fire a little less'),
  },
  {
    key: 'cortisol', label: i18nK('cortisol'), span: 1, e: 0.6, i: 0.45,
    up: i18nK('adds noise on top of the drive, so firing should get higher and rougher'),
    down: i18nK('takes that extra noise away, so firing should settle'),
  },
  {
    key: 'da', label: i18nK('dopamine'), span: 1, e: 0.35, i: 0.2,
    up: i18nK('depolarises its target subgroup, so part of the excitatory population should speed up'),
    down: i18nK('stops depolarising its target subgroup'),
  },
  {
    key: 'sero', label: i18nK('serotonin'), span: 1, e: 0.15, i: 0.4,
    up: i18nK('shifts the E/I set point toward driving inhibitory cells'),
    down: i18nK('shifts the E/I set point away from inhibitory cells'),
  },
];

/**
 * The params the integrator should use right now — the pre-change ones while a baseline is running.
 * Speed rides along from the live params: it is a viewing control and changes nothing being compared,
 * so a frozen speed slider would look broken for no gain.
 */
function nsActiveParams() {
  if (ns.hyp && ns.hyp.phase === 'pre' && ns.hyp.beforeParams) {
    return { ...ns.hyp.beforeParams, speed: ns.params.speed };
  }
  return ns.params;
}

function nsArrow(score) {
  if (score > NS_HYP_FLAT) return '\u2191';
  if (score < -NS_HYP_FLAT) return '\u2193';
  return '\u2192';
}

/**
 * Predicted direction for the two population rates, from the parameter change alone.
 * @returns {{e:number, i:number, why:string}} scores (sign = direction) and the one-line reason
 */
function nsPredict(before, after) {
  let e = 0, i = 0, top = null, topWeight = 0;
  for (const rule of NS_HYP_RULES) {
    const d = ((after[rule.key] || 0) - (before[rule.key] || 0)) / rule.span;
    if (!isFinite(d) || Math.abs(d) < 0.01) continue;
    e += rule.e * d;
    i += rule.i * d;
    const w = Math.abs(rule.e * d) + Math.abs(rule.i * d);
    if (w > topWeight) { topWeight = w; top = { rule, up: d > 0 }; }
  }
  const why = !top ? i18nT('Nothing moved far enough to predict a change.')
    : top.up ? i18nT('{label} went up, which {effect}.', { label: i18nTK(top.rule.label), effect: i18nTK(top.rule.up) })
      : i18nT('{label} went down, which {effect}.', { label: i18nTK(top.rule.label), effect: i18nTK(top.rule.down) });
  return { e, i, why };
}

/** Mean binned rates inside a simulated-time window, or null when there are no samples in it. */
function nsMeanRates(from, to) {
  let e = 0, i = 0, n = 0, first = null, last = null;
  for (let k = 0; k < ns.rtT.length; k++) {
    const t = ns.rtT[k];
    if (t < from || t > to) continue;
    e += ns.rtE[k]; i += ns.rtI[k]; n++;
    if (first === null) first = t;
    last = t;
  }
  return n ? { e: e / n, i: i / n, n, span: last - first } : null;
}

/** "+18 %" when there is enough baseline to divide by, plain Hz when there is not. */
function nsChangeText(name, base, obs) {
  if (base >= 0.5) {
    const pct = Math.round(((obs - base) / base) * 100);
    return i18nT('{name} {sign}{pct} %', { name, sign: pct >= 0 ? '+' : '\u2212', pct: Math.abs(pct) });
  }
  return name + ' ' + i18nN(base, 1) + '\u2192' + i18nN(obs, 1) + ' Hz';
}

function nsHypProgressText() {
  const h = ns.hyp;
  if (!h || !ns.net) return '';
  const done = Math.max(0, Math.min(NS_HYP_MS, ns.net.t - h.t0));
  const s = i18nN(done / 1000, 1);
  if (h.phase === 'pre') return i18nT('Baseline first: {s} s of 3 s at the previous settings.', { s });
  if (h.phase === 'post') return i18nT('Watching: {s} s of 3 s with this profile.', { s });
  return '';
}

function nsPaintHypothesis() {
  const el = nsEl('ns-hyp');
  const h = ns.hyp;
  if (!el) return;
  if (!h) { el.hidden = true; el.innerHTML = ''; return; }
  const pred = 'E ' + nsArrow(h.pred.e) + ' I ' + nsArrow(h.pred.i);
  let observed;
  if (h.cancelled) observed = '<span class="ns-hyp-pending">' + i18nT('cancelled — {reason}', { reason: nsEsc(h.cancelled) }) + '</span>';
  else if (h.obs && h.base) observed = nsEsc(nsChangeText('E', h.base.e, h.obs.e) + ' ' + nsChangeText('I', h.base.i, h.obs.i));
  else observed = '<span class="ns-hyp-pending">' + i18nT('measuring\u2026') + '</span>';

  el.hidden = false;
  el.innerHTML = `
    <div class="ns-hyp-head">
      <span class="ns-hyp-kicker">${i18nT('Hypothesis')}</span>
      <span class="badge mid">${i18nT('A toy check, not confirmation')}</span>
    </div>
    <div class="ns-hyp-title">${nsEsc(h.title)}</div>
    <div class="ns-hyp-line"><b>${i18nT('Prediction:')}</b> ${nsEsc(pred)} \u00b7 <b>${i18nT('Observed:')}</b> ${observed}</div>
    <div class="ns-hyp-why">${nsEsc(h.pred.why)}</div>
    <div class="ns-hyp-progress" id="ns-hyp-progress">${nsEsc(nsHypProgressText())}</div>`;
}

/** Drop the measurement when the network stops being the one the prediction was made about. */
function nsHypCancel(reason) {
  if (!ns.hyp || ns.hyp.phase === 'done') return;
  ns.hyp.phase = 'done';
  ns.hyp.cancelled = reason;
  nsPaintHypothesis();
}

/** Advance the two measurement windows. Called once a frame; does nothing unless one is running. */
function nsHypTick() {
  const h = ns.hyp;
  if (!h || h.phase === 'done' || !ns.net) return;
  const t = ns.net.t;
  if (h.phase === 'pre') {
    if (t < h.t0 + NS_HYP_MS) return;
    h.base = nsMeanRates(h.t0, t) || { e: ns.rateE, i: ns.rateI, n: 1, span: 0 };
    h.phase = 'post';
    h.t0 = t;
    nsPaintHypothesis();
    return;
  }
  if (t >= h.t0 + NS_HYP_MS) {
    h.obs = nsMeanRates(h.t0, t) || { e: ns.rateE, i: ns.rateI, n: 1, span: 0 };
    h.phase = 'done';
    nsPaintHypothesis();
  }
}

/**
 * Show what the last applied profile is expected to do, then what it actually did.
 *
 * Prediction comes from the parameter change and the rule table above — stated before the network is
 * watched, because a prediction written after the fact is not one. Observation is the mean population
 * rate over 3 s of simulated time on each side of the change. If there is no usable history before the
 * change (the usual case when Scenario has just switched modes), the previous parameters are held for
 * one 3 s window first and the card says so.
 *
 * @param {{title:string, profile:object}} card
 * @returns {boolean} whether a card was started
 */
export function nsSetHypothesis(card) {
  if (!card || !ns.net || !ns.applied) return false;
  const { before, after, beforeParams } = ns.applied;
  const t = ns.net.t;
  const history = nsMeanRates(t - NS_HYP_MS, t);
  const usable = history && history.span >= NS_HYP_MIN_SPAN;
  ns.hyp = {
    title: card.title || i18nT('Scenario profile'),
    pred: nsPredict(before, after),
    base: usable ? history : null,
    obs: null,
    beforeParams,
    phase: usable ? 'post' : 'pre',
    t0: t,
    cancelled: '',
  };
  nsPaintHypothesis();
  return true;
}

/* ---------- profile hand-off from Scenario mode ---------- */

/**
 * How a 0..1 "how much is this system in play" profile value becomes a simulation parameter.
 * Most sliders are already 0..1; GABA tone runs 0..2 with 1.0 as baseline, so 0.5 maps to 1.0 there.
 */
const NS_PROFILE_MAP = {
  dopamine: { key: 'da', to: (v) => v },
  acetylcholine: { key: 'ach', to: (v) => v },
  noradrenaline: { key: 'gainNE', to: (v) => v },
  serotonin: { key: 'sero', to: (v) => v },
  gaba: { key: 'gaba', to: (v) => 0.4 + v * 1.2 },
  cortisol: { key: 'cortisol', to: (v) => v },
};

/** The profile keys as the "what moved" list names them (English: the key itself). */
const NS_PROFILE_WORD = {
  dopamine: i18nK('dopamine'), acetylcholine: i18nK('acetylcholine'), noradrenaline: i18nK('noradrenaline'),
  serotonin: i18nK('serotonin'), gaba: i18nK('gaba'), cortisol: i18nK('cortisol'),
};

/**
 * Apply a six-value neuromodulator profile (0..1 each) from Scenario mode to the sliders and params.
 * Safe to call before the mode has ever been entered — it just reports false.
 * @param {object} profile {dopamine, acetylcholine, noradrenaline, serotonin, gaba, cortisol}
 * @returns {boolean} whether anything was applied
 */
/** Publish the six slider positions as 0..1 modulator levels on app.modulators (baseline = main.js defaults). Pathways reads them for timing. */
function nsPublishModulators(app) {
  if (!app || !app.modulators || !ns.params) return;
  const P = ns.params, M = app.modulators;
  const up = (v, base) => base + nsClamp(v, 0, 1) * (1 - base);           // sliders whose default is 0
  const around = (v, def, max, base) => (v < def ? base * (v / def) : base + ((v - def) / (max - def)) * (1 - base));
  M.dopamine = up(P.da, 0.25);
  M.acetylcholine = up(P.achD, 0.3);
  M.noradrenaline = around(P.gainNE, 0.5, 1, 0.3);
  M.serotonin = nsClamp(P.sero, 0, 1);
  M.gaba = around(P.gaba, 1, 2, 0.5);
  M.cortisol = up(P.cortisol, 0.2);
}

export function nsApplyModulators(profile) {
  if (!profile || typeof profile !== 'object' || !ns.params) return false;
  // Snapshot first: the hypothesis card compares the network before and after this call, so the
  // previous parameters have to survive the assignment that is about to happen.
  const beforeParams = { ...ns.params };
  const applied = [];
  for (const name of Object.keys(NS_PROFILE_MAP)) {
    const raw = profile[name];
    const n = typeof raw === 'number' ? raw : parseFloat(raw);
    if (!isFinite(n)) continue;
    const spec = NS_PROFILE_MAP[name];
    const R = NSIM_RANGES[spec.key] || NSIM_RANGES.da;
    const v = Math.round(nsClamp(spec.to(nsClamp(n, 0, 1)), R.min, R.max) * 100) / 100;
    if (spec.key === 'ach') { ns.params.achD = v; ns.params.achEE = v; } else { ns.params[spec.key] = v; }
    const el = nsEl('ns-' + spec.key);
    if (el) el.value = String(v);
    nsSetVal('ns-' + spec.key, i18nDec(v));
    applied.push({ name, v, profile: Math.round(nsClamp(n, 0, 1) * 100) / 100 });
  }
  if (!applied.length) return false;
  const modsFold = nsEl('ns-mods');
  if (modsFold) modsFold.open = true;   // arriving from Scenario: show the sliders that just moved
  // a hand-off skips the guide and lands in All controls, without changing the reader's own place
  if (ns.overlay) nsChooseAll(false, false);

  const keys = ['gainNE', 'achD', 'da', 'sero', 'gaba', 'cortisol'];
  const pick = (src) => keys.reduce((o, k) => { o[k] = src[k]; return o; }, {});
  ns.applied = { beforeParams, before: pick(beforeParams), after: pick(ns.params), profile };

  const rows = applied.map((a) => `<dt>${nsEsc(i18nTK(NS_PROFILE_WORD[a.name] || a.name))}</dt><dd class="mono">${i18nT('{from} → slider {to}', { from: i18nN(a.profile, 2), to: i18nDec(a.v) })}</dd>`).join('');
  explain({
    title: i18nT('Profile applied from Scenario'),
    badge: i18nT('not a measurement'),
    badgeClass: 'low',
    html: `
      ${uiNarrow() ? '' : `<p class="muted">${i18nT('Showing all controls')}</p>`}
      <p>${applied.length >= Object.keys(NS_PROFILE_MAP).length
        ? i18nT('The six sliders now sit where the Scenario result put them.')
        : i18nT('{n} of the six sliders now sit where the Scenario result put them. The others were left alone, because the result gave no level for them.', { n: applied.length })}</p>
      ${nsFold(i18nT('what moved'), `<dl class="kv">${rows}</dl>`)}
      <div class="note">${i18nT(`Nothing here knows what the scenario was. Moving knobs in a generic population does
      not make it stressed, focused or rewarded.`)}</div>
      ${nsBackRow()}`,
  });
  ns.lastExplainKey = 'scenario-profile';
  return true;
}

/* ---------- mode ---------- */

/**
 * The reader opened All controls (or a hand-off opened it for them): the plots and the status chip
 * join the stage for the rest of this visit, so a phone, where the panel is an overlay, can see them too.
 */
function nsRevealFull() {
  if (ns.full) return;
  ns.full = true;
  showNeuronPlots(true);
  nsRelayoutPlots();
  nsUpdateStatus();
}

/** The Pause button that sits by the disc (Space does the same). Removed again in exit(). */
function nsMountControls() {
  const host = nsEl('app');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'ns-stage-ctl';
  el.innerHTML = `<button class="text-btn" id="ns-pause" type="button" title="${i18nT('Pause or resume the cells (Space)')}">${i18nT('Pause')}</button>`;
  const card = nsEl('explain-panel');
  if (card && card.parentNode === host) host.insertBefore(el, card); else host.appendChild(el);   // Tab order follows the screen
  ns.ctl = el;
  nsOn(nsEl('ns-pause'), 'click', () => nsSetRunning(!ns.running));
}

export const NeuronsMode = {
  id: 'neurons',
  label: 'Neurons',
  accent: NS_ACCENT,

  enter(app) {
    ns.app = app;
    registerHowTabs();
    if (!ns.net) {
      ns.net = createNetwork({ N: 150, excFrac: 0.8, connProb: 0.1, seed: 20260906 });
      ns.params = { ...NSIM_DEFAULTS };
    }
    ns.running = true;
    ns.full = false;
    ns.view = nsgLoadLevel();             // the reader's place: a guide step, or 'all'
    ns.show = ''; ns.lit = -1; ns.litPinned = false;
    // the dots are the subject: the brain stays, still and faint, behind them
    if (app && app.scene && typeof app.scene.setGhost === 'function') app.scene.setGhost(NS_GHOST);
    showNeuronPlots(false);
    nsMountControls();
    nsRenderPanel();
    nsBuildPlotLayout();
    nsAddLegends();
    nsSetupPlots();
    nsClearBuffers();
    nsUpdatePlotFade();
    if (typeof askMount === 'function') askMount(app);
    nsSetRunning(true);
    nsBuildOverlay(app);
    nsAnchorOverlay(app);
    // In the guide the panel stays folded, whatever was stored for it; 'all' keeps the stored choice.
    if (ns.view === 'all') nsChooseAll(false);
    else {
      if (!uiNarrow()) setPanelCollapsed(true);
      nsApplyStep();
      nsRenderCard();
    }
    const card = nsEl('explain-panel');
    nsOn(card, 'click', nsCardClick);
    nsOn(card, 'input', nsCardInput);
    nsOn(card, 'keydown', (e) => { if (e.target && e.target.type === 'range') e.stopPropagation(); });  // arrows belong to the slider
    nsOn(nsEl('panel-open'), 'click', () => nsChooseAll(true));   // the ☰ is the reader choosing All controls too
    app.neurons = ns.net;                 // debug/verification handle: NeuroScope.neurons
    if (typeof ns.net.debug !== 'function') {
      Object.defineProperty(ns.net, 'debug', { value: nsDebug, enumerable: false, configurable: true });
    }

    nsWireRaster();
    nsOn(window, 'resize', nsRelayoutPlots);
    nsOn(nsEl('neuron-plots'), 'scroll', nsUpdatePlotFade);
    const det = nsEl('plot-phase') && nsEl('plot-phase').closest('details');
    nsOn(det, 'toggle', nsRelayoutPlots);
    // The container is bottom-bound by the skeleton, so its box changes with the viewport, not with
    // its content: measure from the box itself instead of trusting any fixed pixel size.
    if (typeof ResizeObserver === 'function' && nsEl('neuron-plots')) {
      ns.ro = new ResizeObserver(() => nsRelayoutPlots());
      ns.ro.observe(nsEl('neuron-plots'));
    }
  },

  exit(app) {
    nsHypCancel('you left the mode mid-measurement');   // the network stops advancing while away
    nsClearStep();                                          // a dimmed group, a lit cell, the record
    const host = nsEl('app');
    if (host) host.classList.remove('nsg-guide');
    nsOffAll();
    const cv = nsEl('plot-raster');
    if (cv) { cv.removeAttribute('tabindex'); cv.removeAttribute('aria-label'); }
    if (ns.band) { ns.band.remove(); ns.band = null; }
    if (ns.ro) { ns.ro.disconnect(); ns.ro = null; }
    const box = nsEl('neuron-plots');
    if (box) box.classList.remove('ns-fade');
    showNeuronPlots(false);
    if (ns.overlay && app && app.scene && typeof app.scene.removeOverlay === 'function') {
      app.scene.removeOverlay(ns.overlay);
      if (ns.overlay.geometry) ns.overlay.geometry.dispose();
      if (ns.overlay.material) ns.overlay.material.dispose();
    }
    ns.overlay = null;
    ns.discUnit = null; ns.discD = 0; ns.discNdc = null;
    if (ns.ctl) { ns.ctl.remove(); ns.ctl = null; }
    ns.full = false;
    ns.statusEl = null;
    // every other mode gets the brain back exactly as it was
    if (app && app.scene && typeof app.scene.setGhost === 'function') app.scene.setGhost(0);
  },

  /** Pin the disc to its screen spot AFTER the camera moved this frame (main.js calls this after scene.update). */
  lateUpdate(dt, app) { nsAnchorOverlay(app); },

  update(dt, app) {
    nsPublishModulators(app);
    const net = ns.net;
    if (!net) return;

    if (ns.running) {
      // Sanitise once per frame, not once per tick: the sliders cannot move between two ticks of the
      // same frame, so up to NS_MAX_TICKS_PER_FRAME redundant clamp passes were being done for nothing.
      // nsimStep still sanitises anything it is handed that is not marked, so this is an optimisation
      // and not a new contract.
      const p = nsimSanitize(nsActiveParams());
      ns.tickAcc += dt * NS_TICKS_PER_SEC * p.speed;
      let ticks = Math.min(NS_MAX_TICKS_PER_FRAME, Math.floor(ns.tickAcc));
      ns.tickAcc -= ticks;
      if (ns.tickAcc > NS_MAX_TICKS_PER_FRAME) ns.tickAcc = 0;   // never build a backlog
      while (ticks-- > 0) {
        const spikes = nsimStep(net, p);
        const t = net.t;
        for (let k = 0; k < spikes.length; k++) {
          const i = spikes[k];
          ns.spkT.push(t); ns.spkI.push(i);
          if (ns.act) ns.act[i] = 1;
          if (net.isExc[i]) ns.binE++; else ns.binI++;
        }
        ns.trT.push(t); ns.trV.push(net.v[ns.highlight]); ns.trU.push(net.u[ns.highlight]);
        if (t - ns.binT >= NS_BIN_MS) {
          const sec = (t - ns.binT) / 1000;
          const e = ns.binE / net.nExc / sec, i2 = ns.binI / net.nInh / sec;
          ns.rateE += (e - ns.rateE) * 0.25;                     // light smoothing
          ns.rateI += (i2 - ns.rateI) * 0.25;
          ns.rtT.push(t); ns.rtE.push(ns.rateE); ns.rtI.push(ns.rateI);
          ns.binT = t; ns.binE = 0; ns.binI = 0;
        }
      }
      const caps = nsCaps();
      const keepFrom = net.t - NS_KEEP_MS;
      nsimTrim([ns.spkT, ns.spkI], keepFrom, caps.spikes);
      nsimTrim([ns.trT, ns.trV, ns.trU], keepFrom, caps.trace);
      nsimTrim([ns.rtT, ns.rtE, ns.rtI], keepFrom, caps.rate);
    }

    nsUpdateOverlay(dt);
    nsHypTick();
    if (!ns.full) {                         // the panel was opened by something else (a hand-off): All controls
      const side = nsEl('side-panel');
      if (side && !side.classList.contains('collapsed')) nsChooseAll(false);
    }
    ns.statusAcc += dt;
    const tick = ns.statusAcc > 0.25;
    if (tick) {
      ns.statusAcc = 0;
      ns.discNdc = nsDiscAnchor();          // the disc follows the panel, the card and the plots
      if (ns.ctl) nsPlaceControls(ns.discNdc);
      if (ns.view === 4 && !ns.full) nsPlaceRecord(ns.discNdc);
    }
    if (document.hidden || (nsEl('neuron-plots') && nsEl('neuron-plots').hidden)) return;
    nsDrawStrips();
    nsDrawPhase();
    if (tick) {
      nsUpdateStatus();
      const prog = nsEl('ns-hyp-progress');
      if (prog && ns.hyp && ns.hyp.phase !== 'done') prog.textContent = nsHypProgressText();
    }
  },

  onPick() {},
  onHover() {},

  onKey(e) {
    if (e.key === ' ' || e.key === 'Spacebar') {
      nsSetRunning(!ns.running);
      return true;
    }
    // ← / → are Back / Next while the guide is on the card (sliders and the record keep their own arrows)
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && ns.view !== 'all' && !e.altKey && !e.ctrlKey && !e.metaKey
      && !nsOverGuide()) {
      const to = nsgStepBy(ns.view, e.key === 'ArrowRight' ? 1 : -1);
      if (to !== ns.view) nsGo(to);
      return true;
    }
    return false;
  },
};
