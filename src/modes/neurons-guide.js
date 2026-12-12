// Neurons guide (simple-first step 11): four reader-paced cards over the live dot disc.
// Pure by design: the card text, the remembered place and the small maths live here (node-tested);
// neurons-ui.js owns the network, the DOM and the wiring, and renders what this file returns.
// Prefix nsg / NSG_. Nothing here runs at module scope.
import { i18nT, i18nK, i18nTK } from '../lib/i18n.js';

/** Where the reader is: a guide step (1..NSG_COUNT) or 'all' once they chose All controls. */
export const NSG_LEVEL_KEY = 'cg.neurons.level';
export const NSG_COUNT = 4;
/** How bright the other group stays when one group is shown (step 2). */
export const NSG_DIM = 0.15;
/** The honesty line. It is on every card of this mode, and it is written only here. */
export const NSG_TOY = i18nK('A toy network of 150 cells, not a real brain.');

/** '1'..'4' or 'all' from storage; anything else (missing, old, broken) starts the guide at step 1. */
export function nsgParseLevel(raw) {
  if (raw === 'all') return 'all';
  const n = parseInt(raw, 10);
  return (String(n) === String(raw) && n >= 1 && n <= NSG_COUNT) ? n : 1;
}

export function nsgLoadLevel() {
  try { return nsgParseLevel(localStorage.getItem(NSG_LEVEL_KEY)); } catch (err) { return 1; }
}

export function nsgSaveLevel(level) {
  const v = level === 'all' ? 'all' : String(nsgParseLevel(String(level)));
  try { localStorage.setItem(NSG_LEVEL_KEY, v); } catch (err) { /* private mode: the place is kept for this visit only */ }
  return v;
}

/** One step on: never past the ends, and 'all' is not a step (it stays 'all'). */
export function nsgStepBy(level, delta) {
  if (level === 'all') return 'all';
  const n = nsgParseLevel(String(level));
  return Math.max(1, Math.min(NSG_COUNT, n + (delta > 0 ? 1 : delta < 0 ? -1 : 0)));
}

/**
 * Brightness factors for the two groups on the disc. show: 'e' (only the excite cells),
 * 'i' (only the calm cells), anything else = both at full.
 */
export function nsgDim(show) {
  if (show === 'e') return { e: 1, i: NSG_DIM };
  if (show === 'i') return { e: NSG_DIM, i: 1 };
  return { e: 1, i: 1 };
}

/** Which cell a point on the flash record belongs to (the raster draws cell i at y = i / n of its height). */
export function nsgRowAt(y, h, n) {
  const N = Math.max(1, n | 0);
  if (!(h > 0) || !isFinite(y)) return 0;
  return Math.max(0, Math.min(N - 1, Math.floor((y / h) * N)));
}

function nsgEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function nsgMore(summary, inner) {
  return `<details class="more"><summary>${nsgEsc(summary)}</summary>${inner}</details>`;
}

/**
 * The plain word a screen reader hears for a card slider, whose number is hidden on screen:
 * the lowest third of the range is 'low', the middle third 'medium', the top third 'high'.
 */
export function nsgBand(value, R) {
  const v = Number(value), lo = R && isFinite(R.min) ? R.min : 0, hi = R && isFinite(R.max) ? R.max : 1;
  if (!isFinite(v) || !(hi > lo)) return 'medium';
  const f = (v - lo) / (hi - lo);
  return f < 1 / 3 ? 'low' : f < 2 / 3 ? 'medium' : 'high';
}

/** nsgBand's word in the reader's language (the token itself stays English: code and tests read it). */
export function nsgBandWord(value, R) {
  const b = nsgBand(value, R);
  return b === 'low' ? i18nT('low') : b === 'high' ? i18nT('high') : i18nT('medium');
}

/** The settings the guide itself shows (push, chatter) or that only change the viewing (speed). */
export const NSG_OWN_KEYS = ['I_bg', 'noise', 'speed'];

/**
 * The other settings that differ from the model's defaults: chemicals, cell types, the Advanced
 * numbers. Changed in All controls or by the Scenario hand-off, they still act while the guide shows,
 * so the guide card says so, with its undo.
 * @returns {string[]} the changed keys of params, in the defaults' order
 */
export function nsgChanged(params, defaults) {
  if (!params || !defaults) return [];
  const out = [];
  for (const k of Object.keys(defaults)) {
    if (NSG_OWN_KEYS.includes(k)) continue;
    const a = params[k], b = defaults[k];
    if (typeof b === 'number' ? !(typeof a === 'number' && Math.abs(a - b) < 1e-9) : a !== b) out.push(k);
  }
  return out;
}

/** The two slider labels, marked as keys here: their call sites stay plain literals (a test pins them). */
export const NSG_SLIDER_LABELS = [i18nK('Push on the cells'), i18nK('Chatter from the rest of the brain')];

/** An inline slider with "less" and "more" at its ends; the number stays hidden (a word band is read out instead). */
function nsgSlider(id, label, R, value, hint) {
  return `<div class="ns-push">
      <div class="ns-push-head"><label class="ns-push-label" for="${id}">${nsgEsc(i18nTK(label))}</label>${hint || ''}</div>
      <div class="ns-push-row"><span class="ns-push-end" aria-hidden="true">${i18nT('less')}</span>
        <input type="range" id="${id}" min="${R.min}" max="${R.max}" step="${R.step}" value="${value}" aria-valuetext="${nsgBandWord(value, R)}">
        <span class="ns-push-end" aria-hidden="true">${i18nT('more')}</span></div>
    </div>`;
}

/**
 * Step 1's More (also the More of the All controls card): what the dots are, and what the push does.
 * The All controls card adds how to read the plots, which only it shows.
 */
function nsgMoreWhat(all) {
  return nsgMore(i18nT('More: what this is'), `
        <p>${i18nT(`Not a specific brain area: 150 simple model cells wired at random. 120 excite the cells they connect
        to and 30 calm them down. Nothing is scripted, and it never thinks or remembers.`)}</p>
        <p>${i18nT(`The signal a cell sends is called a <span class="term" data-term="Action potential">spike</span>.
        "Push on the cells" is a steady background current into every cell, like an experimenter's electrode
        (Background drive in All controls). Excite cells get the full push, calm cells 60% of it.`)}</p>
        <p>${i18nT(`With the random chatter (Noise) at zero, the push alone has to pass about 4 before any cell fires.
        Pushed high, the cells fire more often and start to fire more in step.`)}</p>${all ? `
        <p>${i18nT(`In the plots, the spike record shows one dot per spike: rows are cells (excite cells on top),
        columns are time, the newest on the right. Click a row to follow that cell in the trace under
        "More plots", which shows the same events as a continuous voltage <em>v</em> with its recovery
        variable <em>u</em>. The record covers the last 3 s of model time, slowed down for watching.`)}</p>` : ''}
        <p>${i18nT(`The cells run on the two-equation <strong>Izhikevich (2003)</strong> model. Open
        <strong>How it works → Neuron equations</strong> for the maths in plain English.`)}</p>`);
}

/**
 * The line that names the lit cell on step 4 ('' when none). Shared with neurons-ui.js, which
 * rewrites it in place when the reader points at another row.
 * @param {{i:number, exc:boolean, pinned:boolean}|null} lit
 */
export function nsgLitLine(lit) {
  if (!lit) return '';
  const line = lit.exc ? i18nT('Lit: cell {n}, an excite cell.', { n: lit.i + 1 }) : i18nT('Lit: cell {n}, a calm cell.', { n: lit.i + 1 });
  return line + (lit.pinned ? ` <button class="link-btn" type="button" id="nsg-unlit">${i18nT('Clear')}</button>` : '');
}

/**
 * The card for one place in the guide, or for 'all'. Pure: returns {title, html}.
 * @param {number|'all'} view
 * @param {object} s  pushR / noiseR ranges, push / noise values, pushHint and panelHint (html, may be ''),
 *   show ('e'|'i'|''), lit ({i, exc, pinned} or null), touch (true when there is no hover),
 *   changed (true when nsgChanged() found other settings moved away from their defaults)
 */
export function nsgCard(view, s) {
  const toy = `<p class="ns-toy">${i18nTK(NSG_TOY)}</p>`;
  const push = nsgSlider('ns-push', 'Push on the cells', s.pushR, s.push, s.pushHint);
  const open = `<button class="link-btn" type="button" data-open-panel>${i18nT('All controls')}</button>`;

  if (view === 'all') {
    return {
      title: i18nT('Each dot is a model brain cell'),
      html: `
      <p>${i18nT('When a dot flashes, that cell just sent a signal.')}</p>
      ${toy}
      ${push}
      <div class="ns-open-row">${open}<button class="link-btn nsg-quiet" type="button" id="nsg-restart">${i18nT('Start the guide again')}</button></div>
      ${nsgMoreWhat(true)}`,
    };
  }

  const n = nsgParseLevel(String(view));
  // On the last step Next stays where it was, switched off (aria-disabled keeps it focusable, so a
  // double click or a held Enter from step 3 lands on it and does nothing); Start over is a quiet link
  // beside All controls, never under the reader's pointer.
  const nav = (last) => `<div class="nsg-nav" id="nsg-nav">
      <span class="nsg-count">${i18nT('Step {n} of {total}', { n, total: NSG_COUNT })}</span>
      ${n > 1 ? `<button class="text-btn" type="button" id="nsg-back">${i18nT('‹ Back')}</button>` : ''}
      <button class="text-btn${last ? ' nsg-off' : ''}" type="button" id="nsg-next"${last ? ' aria-disabled="true"' : ''}>${i18nT('Next ›')}</button>
    </div>`;
  const again = n === NSG_COUNT ? `<button class="link-btn" type="button" id="nsg-again">${i18nT('Start over')}</button>` : '';
  const links = `<div class="ns-open-row">${open}${again}${s.panelHint || ''}</div>`;
  // settings changed in All controls (or by a hand-off) still act here: say so, with the way back
  const changed = s.changed
    ? `<p class="nsg-state nsg-changed">${i18nT('Some settings in All controls are changed.')} <button class="link-btn" type="button" id="nsg-reset-rest">${i18nT('Put them back')}</button></p>`
    : '';

  if (n === 1) {
    return {
      title: i18nT('Each dot is a model brain cell'),
      html: `
      <p>${i18nT('When a dot flashes, that cell just sent a signal.')}</p>
      ${toy}${changed}
      ${push}
      ${nav(false)}
      ${links}
      ${nsgMoreWhat(false)}`,
    };
  }

  if (n === 2) {
    const btn = (k, label) => `<button class="text-btn nsg-show${s.show === k ? ' active' : ''}" type="button" id="nsg-show-${k}"
        aria-pressed="${s.show === k ? 'true' : 'false'}"><i class="nsg-sw ${k}" aria-hidden="true"></i>${label}</button>`;
    const only = s.show === 'e' ? i18nT('Only the excite cells are lit.') : s.show === 'i' ? i18nT('Only the calm cells are lit.') : '';
    return {
      title: i18nT('Excite cells and calm cells'),
      html: `
      <p>${i18nT('120 cells excite the cells they connect to, and 30 calm them down.')}</p>
      ${toy}${changed}
      <div class="nsg-showrow" role="group" aria-label="${i18nT('Show one group')}"><span class="nsg-lab">${i18nT('Show:')}</span>${btn('e', i18nT('excite cells'))}${btn('i', i18nT('calm cells'))}</div>
      <p class="nsg-state" aria-live="polite">${only
    ? `${only} <button class="link-btn" type="button" id="nsg-show-all">${i18nT('Show all cells')}</button>`
    : ''}</p>
      ${nav(false)}
      ${links}
      ${nsgMore(i18nT('More: the science words'), `
        <p>${i18nT(`Excite cells are <strong>excitatory</strong>: each spike makes the cells they reach a little more
        likely to fire. Calm cells are <strong>inhibitory</strong>: they make them less likely.`)}</p>
        <p>${i18nT(`120 to 30 follows the rough 80/20 split often quoted for the cortex; the real ratio varies by
        region, layer and species.`)}</p>
        <p>${i18nT(`<strong>Dale's law</strong> holds here: a cell excites every cell it reaches, or calms every one,
        never a mix.`)}</p>
        <p>${i18nT(`Calm cells do more than turn firing down: they also shape <em>when</em> cells fire, which helps
        groups of cells fire in step.`)}</p>
        <p class="muted">${i18nT('All controls → Cell types lets you give each group a different firing style.')}</p>`)}`,
    };
  }

  if (n === 3) {
    return {
      title: i18nT('The rest of the brain chatters too'),
      html: `
      <p>${i18nT('Real cells also get a steady murmur of signals from the rest of the brain.')}</p>
      ${toy}${changed}
      ${push}
      ${nsgSlider('nsg-chatter', 'Chatter from the rest of the brain', s.noiseR, s.noise, '')}
      <p class="nsg-try">${i18nT('Try: turn both down, and the network goes quiet.')}</p>
      ${nav(false)}
      ${links}
      ${nsgMore(i18nT('More: what the chatter is'), `
        <p>${i18nT(`The chatter is random input, drawn fresh for every cell at every moment. It stands in for the
        thousands of inputs a real cell gets that this model leaves out; it is not a claim that cells are
        noisy by design.`)}</p>
        <p>${i18nT('With the chatter at zero and the push low, the network falls silent: nothing is keeping it going.')}</p>
        <p class="muted">${i18nT('In All controls this slider is called Noise.')}</p>`)}`,
    };
  }

  const lit = s.lit;
  const litLine = nsgLitLine(lit);
  return {
    title: i18nT('The flash record'),
    html: `
      <p>${i18nT('Each flash is also written down in the strip: one row per cell, the newest on the right.')}</p>
      ${toy}${changed}
      <p class="nsg-try">${s.touch ? i18nT('Tap the strip to light a cell\'s dot.') : i18nT('Point at a row to light its dot.')}</p>
      <p class="nsg-state" id="nsg-lit" aria-live="polite">${litLine}</p>
      ${nav(true)}
      ${links}
      ${nsgMore(i18nT('More: how to read the record'), `
        <p>${i18nT(`1 dot = 1 spike, last 3 s (of model time, slowed down for watching). Each row is one cell: the
        excite cells fill the top rows (amber), the calm cells the bottom ones (blue).`)}</p>
        <p>${i18nT(`An upright stripe means many cells fired together. With little chatter and a hard push the record
        turns to stripes: that is the network's own rhythm, not a drawing glitch.`)}</p>
        <p class="muted">${i18nT(`All controls adds the membrane trace, the population rate and the phase portrait
        under "More plots"; click a row there to follow that cell.`)}</p>`)}`,
  };
}
