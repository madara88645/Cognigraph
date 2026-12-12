// Pathways mode (Worker B): pick an everyday moment and step through it region by region on the brain.
// Reader-paced: picking a moment opens step 1 and waits; Next (→) moves on. ▶ is an opt-in autoplay that
// holds each step long enough to read it (plpHoldSeconds). Plain words first; the science under "More".
import { PATHWAYS } from '../data/pathways.js';
import { REGIONS } from '../data/regions.js';
import { MOD_BADGE_LABEL, MOD_WORDS, modTiming, modWorstBadge } from '../data/modulation.js';
import { registerHowTabs } from '../data/howitworks.js';
import { cueAdvance, cueBegin, CUE_PAGES } from '../learn/stroop-cues.js';
import { pwCuePage } from './pathways-cues.js';
import { LAB_COLORS, labCloseStroop, labIsOpen, labLoadMeasures, labMeasureUsable, labOpenStroop } from '../lab/stroop.js';
import { PLX_PLAIN_NAMES } from '../data/plasticity-examples.js';
import { plpWords, plpHoldSeconds } from '../learn/plasticity-pace.js';
import { explain, setSidePanel, showTimeline, hoverLabel, toast, uiPanelDone, uiPanelHintHtml, isDrawerOpen } from '../ui/panels.js';
import { rtagUpdate, rtagRemove } from '../ui/region-tag.js';
import { i18nT, i18nK, i18nTK, i18nLang, i18nList, i18nDec, i18nLower } from '../lib/i18n.js';
import { i18nRegionName, i18nPlainName } from '../lib/i18n-data.js';

const PW_ACCENT = 0xf2a93b;
const PW_PULSE_S = 1.4;
const PW_PAST_W = 0.08;        // earlier steps keep only a faint trace of outline (no fill): the current step is the one strong colour        // one signal travelling into the new step: slow enough to follow with the eye
const PW_MIN_MARK_PX = 24;     // no two timeline dots may sit closer than this
const PW_LABEL_MIN_PX = 56;    // below this the markers stay bare dots rather than crowding labels

/** How each evidence tier is shown: badge class, the plain words on the badge, and the science name. */
const PW_TIER = {
  human_direct: { cls: 'ok', label: i18nK('Measured in people'), sci: i18nK('Human recording') },
  animal_inferred: { cls: 'mid', label: i18nK('Mostly animal studies'), sci: i18nK('Animal model') },
  estimated: { cls: 'low', label: i18nK('Educated guess'), sci: i18nK('Estimated') },
};

/** Pathways whose steps are close enough to the Stroop task to sit beside a personal measurement. */
const PW_MEASURE_PATHWAYS = ['attention_shift', 'making_decision'];

const pw = {
  cue: null,          // the optional, untimed colour/word experiment
  under: null,        // the key of the view a hidden step turned to (scene.viewFor), or null (see pwFrameStep)
  pathway: null,      // the selected PATHWAYS entry
  index: 0,           // current step
  playing: false,
  elapsed: 0,         // seconds spent on the current step
  duration: 6,
  marks: [],          // {el, pos} timeline markers
  pos: [],            // laid-out marker positions 0..1 (raw latency spacing, de-crowded)
  playhead: null,
  fill: null,
  listeners: [],      // {el, type, fn}
  app: null,
  external: null,     // opts of a pwPlayExternal() run (Scenario mode borrows the engine); null when Pathways owns it
  transient: false,   // true while pw.pathway is a one-off object that must never survive a mode switch
  stashed: null,      // {pathway, index} parked by pwPlayExternal() so the user's own selection survives
  showTiers: false,   // panel toggle: colour the timeline dots by evidence tier (Pathways' own runs only)
};

/* ---------- small helpers ---------- */

function pwEl(id) { return document.getElementById(id); }

function pwOn(el, type, fn) {
  if (!el) return;
  el.addEventListener(type, fn);
  pw.listeners.push({ el, type, fn });
}

function pwOffAll() {
  for (const l of pw.listeners) l.el.removeEventListener(l.type, l.fn);
  pw.listeners.length = 0;
}

function pwEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function pwRegion(id) { return REGIONS.find((r) => r.id === id) || null; }

/**
 * Short display label: the trailing abbreviation if there is one ("(V1)"), otherwise the name with any
 * trailing gloss dropped — "Substantia Nigra (pars compacta)" is a title, not a label.
 */
function pwShortName(id) {
  const r = pwRegion(id);
  if (!r) return id;
  const name = i18nRegionName(r);
  const paren = name.match(/\(([^()]{1,12})\)\s*$/);
  // a Turkish gloss in brackets ("Beyincik (serebellum)") is not an abbreviation: only one with a capital or digit is
  if (paren && (i18nLang() !== 'tr' || /[A-Z0-9]/.test(paren[1]))) return paren[1];
  return name
    .replace(/\s*\([^()]*\)\s*$/, '')
    .replace(/^(Primary |Visual Area |Middle Temporal Area )/, '')
    .replace(/ Cortex$/, '');
}

function pwStepLabel(step) {
  const names = step.region_ids.map(pwShortName);
  if (names.length <= 2) return names.join(' + ');
  return names.slice(0, 2).join(' + ') + ' +' + (names.length - 2);
}

/** Everyday name first ("Face area"); the science name lives in the tooltip and under "More". */
function pwPlainName(id) { return i18nPlainName(id, PLX_PLAIN_NAMES[id]) || pwShortName(id); }

function pwPlainLabel(step) {
  const names = step.region_ids.map(pwPlainName);
  if (names.length <= 2) return names.join(' + ');
  return names.slice(0, 2).join(' + ') + ' +' + (names.length - 2);
}

/** The beginner sentence for a step: its hand-written `plain` line, else the first sentence of the science text. */
function pwPlainText(step) {
  if (step && step.plain) return step.plain;
  const first = pwSentences(step && step.what_happens)[0];
  return first || '';
}

function pwIsSchematic(p) { return !p || p.timeline === 'schematic'; }

/* ---------- modulator-weighted timing ---------- */

/**
 * What the Neurons sliders do to this step's latency, or null when nothing scales it: schematic
 * pathways (their numbers are an animation order), a borrowed transient pathway, or no rule in play.
 */
function pwTiming(p, i) {
  if (!p || pwIsSchematic(p) || pw.transient) return null;
  const mods = pw.app && pw.app.modulators;
  if (!mods) return null;
  const t = modTiming(p.id, i, p.steps[i].approx_ms, mods);
  return t.active.length ? t : null;
}

/**
 * Every step's effective latency, in order. Steps are scaled one by one, so two neighbours with
 * different sensitivities could otherwise swap places; a running floor keeps the sequence a sequence,
 * because a later step arriving earlier than an earlier one would be a claim about the brain, not a
 * knob effect.
 */
function pwEffMsSeq(p) {
  let prev = -Infinity;
  return p.steps.map((s, i) => {
    const t = pwTiming(p, i);
    let ms = (t && t.changed) ? t.ms : s.approx_ms;
    if (ms < prev) ms = prev;
    prev = ms;
    return ms;
  });
}

/** Milliseconds actually used for the readout and for playback pacing. */
function pwEffMs(p, i) { return pwEffMsSeq(p)[i]; }

function pwAnyScaled(p) {
  if (!p || pwIsSchematic(p)) return false;
  return pwEffMsSeq(p).some((ms, i) => ms !== p.steps[i].approx_ms);
}

function pwMsText(p, step, i) {
  if (pwIsSchematic(p)) return i18nT('schematic order');
  const ms = (typeof i === 'number') ? pwEffMs(p, i) : step.approx_ms;
  return '~' + ms + ' ms';
}

/**
 * The timeline readout. English keeps milliseconds ("~400 ms"). In Turkish it is seconds with a
 * decimal comma ("~0,4 sn"), the unit the Scenario step list and the step cards use on the same screen.
 */
function pwReadoutMs(p, i) {
  if (i18nLang() !== 'tr') return pwMsText(p, p.steps[i], i);
  const ms = pwEffMs(p, i);
  return i18nT('~{s} s', { s: i18nDec(parseFloat((ms / 1000).toFixed(ms < 1000 ? 2 : 1))) });
}

/** "about 0.17 s in": the same number as the ms readout, in words a beginner reads without converting. */
function pwWhenText(p, i) {
  if (pwIsSchematic(p)) return i18nT('order only, not real time');
  const ms = pwEffMs(p, i);
  const sec = ms / 1000;
  const shown = sec < 0.1 ? sec.toFixed(2) : (Math.round(sec * 100) / 100).toString();
  return i18nT('about {s} s in (a rough average)', { s: i18nDec(shown) });
}

/**
 * Seconds to hold one step during autoplay: long enough to read what is on the card, never shorter than
 * 6 s (plpHoldSeconds, the same rule Plasticity uses). The real latencies are milliseconds apart; the
 * replay is a slowed-down picture of the order, which the step line says.
 */
function pwStepDuration(p, i) {
  const s = p && p.steps[i];
  if (!s) return plpHoldSeconds(0);
  const text = pw.external ? (s.what_happens || '') : pwPlainText(s);
  return plpHoldSeconds(plpWords(text));
}

/* ---------- lesions: which steps the replay can no longer promise ---------- */

function pwLesionSet() {
  const s = pw.app && pw.app.lesions;
  return (s && typeof s.has === 'function' && s.size) ? s : null;
}

/** The regions of this step that are currently lesioned in Atlas. */
function pwBrokenIn(step) {
  const les = pwLesionSet();
  if (!les) return [];
  return step.region_ids.filter((id) => les.has(id));
}

/**
 * broken = a step whose own region is lesioned. dimmed = a later step that either shares a region
 * with a broken one or is the pathway's last step: once something upstream is gone, the sequence
 * cannot land where the timeline says it lands.
 */
function pwBreakMap(p) {
  const broken = new Set(), dimmed = new Set();
  if (!p || !pwLesionSet()) return { broken, dimmed };
  const brokenIds = new Set();
  p.steps.forEach((s, i) => {
    const hit = pwBrokenIn(s);
    if (hit.length) { broken.add(i); for (const id of hit) brokenIds.add(id); }
  });
  if (!broken.size) return { broken, dimmed };
  let first = Infinity;
  broken.forEach((i) => { if (i < first) first = i; });
  p.steps.forEach((s, i) => {
    if (i <= first || broken.has(i)) return;
    if (s.region_ids.some((id) => brokenIds.has(id)) || i === p.steps.length - 1) dimmed.add(i);
  });
  return { broken, dimmed };
}

/**
 * Split prose into sentences. The step card shows one or two of them and folds the rest away, so the
 * card never grows taller than the panel it lives in.
 *
 * Lossless on purpose: the pieces put back together are the original text, so nothing a caveat says
 * can go missing between the visible part and the folded one. A full stop only ends a sentence when
 * whitespace (or the end of the string) follows it — otherwise "1.5 seconds" would be two sentences,
 * and the first half of the number would be dropped.
 */
function pwSentences(text) {
  const t = String(text || '').trim();
  if (!t) return [];
  const out = [];
  let start = 0;
  for (let i = 0; i < t.length; i++) {
    if ('.!?'.indexOf(t[i]) < 0) continue;
    let j = i + 1;
    while (j < t.length && '.!?\'")]'.indexOf(t[j]) >= 0) j++;   // "…?!" and closing quotes belong to it
    if (j < t.length && !/\s/.test(t[j])) { i = j - 1; continue; }
    out.push(t.slice(start, j).trim());
    start = j;
    i = j - 1;
  }
  const tail = t.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

/**
 * The pathway caveat, as it appears at the foot of a step card: two sentences in the note itself and
 * the remainder behind a disclosure, so the note stays the same height whatever pathway is open.
 */
function pwCaveatHtml(text) {
  const all = pwSentences(text);
  const head = all.slice(0, 2).join(' ');
  const tail = all.slice(2);
  return `<div class="note pw-caveat">${pwEsc(head)}${tail.length ? `
    <details class="pw-more pw-caveat-more">
      <summary>${i18nT('The rest of the caveat')}</summary>
      ${tail.map((line) => `<p>${pwEsc(line)}</p>`).join('')}
    </details>` : ''}</div>`;
}

/** One line saying what the rest of the sequence would look like with this region gone. */
function pwDownstreamLine(p, i, names) {
  const later = [];
  pwBreakMap(p).dimmed.forEach((k) => { if (k > i) later.push(k + 1); });
  later.sort((a, b) => a - b);
  if (!later.length) return i18nT('The later steps still run, but whatever this region contributes is missing from them.');
  if (later.length === 1) {
    return i18nT('With {names} out, step {n} is dimmed on the timeline: it leans on the same region, or it is where the sequence was meant to arrive.', { names, n: later[0] });
  }
  return i18nT('With {names} out, steps {list} are dimmed on the timeline: they lean on the same region, or they are where the sequence was meant to arrive.', { names, list: i18nList(later) });
}

/** Repair every lesion from inside Pathways (Atlas owns the set; this only empties it). */
function pwResetLesions() {
  const app = pw.app;
  if (!app || !app.lesions) return;
  app.lesions.clear();
  if (app.scene && typeof app.scene.clearLesions === 'function') {
    try { app.scene.clearLesions(); } catch (err) { /* a scene without lesion support must not break the button */ }
  }
  pwRenderPanel();
  pwBuildTimeline();
  pwPaintPlayhead(pw.duration > 0 ? pw.elapsed / pw.duration : 0);
  if (pw.pathway && !pw.external) pwExplainStep();
  toast(i18nT('All regions switched back on'));
}

/* ---------- evidence tier + personal measurement ---------- */

function pwTierBadge(step) {
  const t = PW_TIER[step && step.evidence_tier] || PW_TIER.estimated;
  return `<span class="badge ${t.cls} pw-tier" title="${pwEsc(step && step.tier_reason || '')}">${i18nTK(t.label)}</span>`;
}

function pwMeasurement() {
  const m = pw.app && pw.app.measure && pw.app.measure.stroop;
  return labMeasureUsable(m) ? m : null;
}

/** "Your timing" line, only on the two pathways the Stroop task actually speaks to. */
function pwMeasureHtml(p) {
  if (!p || PW_MEASURE_PATHWAYS.indexOf(p.id) < 0) return '';
  const m = pwMeasurement();
  if (!m) return '';
  return `<div class="pw-yours">${i18nT('Your Stroop interference: <span class="mono">{ms} ms</span> (n={n}).', { ms: Math.round(m.interference), n: m.n })}</div>
    <div class="note pw-soft">${i18nT(`That is a reaction-time cost from a colour-word task, not a stage latency — shown for
      interest, not for comparison with the ms above. One session on one keyboard, and not diagnostic.`)}</div>`;
}

/** Marker position along the track, 0..1 — true latency spacing, or even for schematic pathways. */
function pwStepPos(p, i) {
  const n = p.steps.length;
  if (n <= 1) return 0.5;
  if (pwIsSchematic(p)) return i / (n - 1);
  const first = p.steps[0].approx_ms, last = p.steps[n - 1].approx_ms;
  if (last <= first) return i / (n - 1);
  return (p.steps[i].approx_ms - first) / (last - first);
}

/**
 * Marker positions along the track, 0..1: true latency spacing, then nudged apart so no two dots sit
 * closer than PW_MIN_MARK_PX. Two passes (push right, then pull back from the end) leave the order
 * intact and the first/last markers on the ends.
 */
function pwLayoutPositions(p, trackPx) {
  const n = p.steps.length;
  const raw = p.steps.map((s, i) => pwStepPos(p, i));
  if (!(trackPx > 0) || n < 2) return raw;
  const min = PW_MIN_MARK_PX / trackPx;
  if (min * (n - 1) >= 1) return raw.map((v, i) => i / (n - 1));   // no room even for even spacing
  const out = raw.slice();
  for (let i = 1; i < n; i++) out[i] = Math.max(out[i], out[i - 1] + min);
  out[n - 1] = Math.min(out[n - 1], 1);
  for (let i = n - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] - min);
  return out.map((v) => Math.max(0, Math.min(1, v)));
}

/** Where step i actually sits on the track (the de-crowded position when one has been measured). */
function pwPosAt(i) {
  if (pw.pos.length > i && typeof pw.pos[i] === 'number') return pw.pos[i];
  return pw.pathway ? pwStepPos(pw.pathway, i) : 0;
}

/* ---------- side panel ---------- */

function pwRenderPanel() {
  if (pw.external) return;   // Scenario mode owns the side panel while it is borrowing the engine
  // Titles only: the active moment shows its one-line situation under the title, the rest stay short.
  const items = PATHWAYS.map((p) => {
    const on = pw.pathway && pw.pathway.id === p.id;
    return `
    <div class="list-item pw-item${on ? ' active' : ''}" data-pw="${pwEsc(p.id)}" role="button" tabindex="0" title="${pwEsc(p.scenario_sentence)}"${on ? ' aria-current="true"' : ''}>
      <span class="dot"></span>
      <span class="pw-item-text">
        <span class="pw-item-title">${pwEsc(p.title)}</span>
        ${on ? `<span class="muted">${pwEsc(p.scenario_sentence)}</span>` : ''}
      </span>
    </div>`;
  }).join('');

  let steps = '';
  if (pw.pathway) {
    const p = pw.pathway;
    const { broken, dimmed } = pwBreakMap(p);
    const n = pwLesionSet() ? pwLesionSet().size : 0;
    const chip = n ? `<div class="pw-lesion-chip">
        <span class="badge danger">${n === 1 ? i18nT('{n} region switched off in Atlas', { n }) : i18nT('{n} regions switched off in Atlas', { n })}</span>
        <button class="text-btn pw-lesion-reset" type="button">${i18nT('Switch back on')}</button>
      </div>` : '';
    steps = `
      <h3>${i18nT('Steps')}</h3>
      ${chip}
      <div class="list" id="pw-steps">${p.steps.map((s, i) => `
        <div class="list-item pw-step${i === pw.index ? ' active' : ''}${broken.has(i) ? ' pw-step-broken' : ''}${dimmed.has(i) ? ' pw-step-dimmed' : ''}" data-step="${i}" role="button" tabindex="0" title="${pwEsc(pwStepLabel(s) + ' · ' + pwMsText(p, s, i))}">
          <span class="pw-step-n mono">${i + 1}</span>
          <span class="pw-item-text"><span>${pwEsc(pwPlainLabel(s))}</span></span>
        </div>`).join('')}
      </div>`;
  }

  const m = pwMeasurement();
  const measure = `
    <details class="more pw-measure-fold"${m ? ' open' : ''}>
      <summary>${i18nT('Try it on yourself: a one-minute reaction test')}</summary>
      <p class="muted pw-measure-note">${m
        ? i18nT('Last run: <span class="mono">{ms} ms</span> slower on mismatched colour words, over {n} trials.', { ms: Math.round(m.interference), n: m.n })
        : i18nT('The Stroop test: name the ink colour, not the word. It runs and stays on this device.')}</p>
      <button class="text-btn pw-measure" type="button">${i18nT('Start the test')}</button>
    </details>`;

  // The timeline dots are neutral; this colours them by how sure the timing is (Pathways only).
  const tiers = pw.pathway ? `
    <label class="toggle-row pw-tiers-row">
      <span>${i18nT('Show how sure we are on the timeline')}</span>
      <input type="checkbox" id="pw-show-tiers"${pw.showTiers ? ' checked' : ''}>
    </label>
    <details class="more pw-tiers-more">
      <summary>${i18nT('More: what the dot colours mean')}</summary>
      <p>${i18nT(`<span class="badge ok">Measured in people</span> a recording in people backs the area and roughly
      the timing.`)}</p>
      <p>${i18nT(`<span class="badge mid">Mostly animal studies</span> the main support is monkey or rodent work, and
      the human number is inferred from it.`)}</p>
      <p>${i18nT(`<span class="badge low">Educated guess</span> the step is real but its timing is extrapolated, or
      the whole sequence is order only.`)}</p>
    </details>` : '';

  const body = setSidePanel(`
    <div class="panel-title">${i18nT('Pathways')}</div>
    <div class="list" id="pw-list">${items}</div>
    ${steps}
    ${tiers}
    <button type="button" class="text-btn pw-cue-open" id="pw-cue-panel">${pw.cue ? i18nT('Back to moments') : i18nT('Colour or word? You and AI')}</button>
    ${measure}
    <details class="more pw-links-more">
      <summary>${i18nT('More: keys and links to other modes')}</summary>
      <p class="muted">${i18nT(`Keys: <span class="mono">←</span> <span class="mono">→</span> step ·
      <span class="mono">space</span> plays the steps by themselves, at reading pace.`)}</p>
      <p class="muted">${i18nT(`Switch an area off in Atlas and the steps that use it are marked here. Move the
      Neurons sliders and the step timings shift with them (direction only). Two of the eight are far too
      slow for milliseconds and are marked as order only.`)}</p>
    </details>`);

  body.querySelector('#pw-cue-panel').addEventListener('click', () => {
    if (pw.cue) { uiPanelDone(); pwLeaveCue(true); }
    else pwOpenCue();
  });
  const tierBox = body.querySelector('#pw-show-tiers');
  if (tierBox) tierBox.addEventListener('change', () => { pw.showTiers = tierBox.checked; pwPaintTimelineChrome(); });

  const reset = body.querySelector('.pw-lesion-reset');
  if (reset) reset.addEventListener('click', pwResetLesions);
  const measureBtn = body.querySelector('.pw-measure');
  if (measureBtn) measureBtn.addEventListener('click', () => {
    pw.playing = false; pwSyncTransport();
    labOpenStroop(pw.app, () => { pwRenderPanel(); if (pw.pathway) pwExplainStep(); });
  });

  body.querySelectorAll('.pw-item').forEach((el) => {
    const go = () => { uiPanelDone(); pwSelect(el.dataset.pw); };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
  body.querySelectorAll('.pw-step').forEach((el) => {
    const go = () => { uiPanelDone(); pw.playing = false; pwSyncTransport(); pwGoTo(parseInt(el.dataset.step, 10)); };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}

function pwMarkPanelStep() {
  document.querySelectorAll('#pw-steps .pw-step').forEach((el) => {
    el.classList.toggle('active', parseInt(el.dataset.step, 10) === pw.index);
  });
}

/* ---------- timeline ---------- */

function pwBuildTimeline() {
  const track = pwEl('timeline-track');
  if (!track) return;
  track.innerHTML = '';
  pw.marks = [];
  pw.pos = [];
  pw.fill = null;
  pw.playhead = null;
  if (!pw.pathway) { pwReadout(''); return; }

  const fill = document.createElement('div');
  fill.className = 'tl-fill';
  track.appendChild(fill);
  pw.fill = fill;

  const trackPx = track.getBoundingClientRect().width;
  pw.pos = pwLayoutPositions(pw.pathway, trackPx);
  let minGapPx = Infinity;
  for (let i = 1; i < pw.pos.length; i++) minGapPx = Math.min(minGapPx, (pw.pos[i] - pw.pos[i - 1]) * trackPx);
  const withLabels = trackPx > 0 && minGapPx >= PW_LABEL_MIN_PX;   // otherwise: bare dots, no crowding

  track.classList.toggle('tl-labelled', withLabels);
  const { broken, dimmed } = pwBreakMap(pw.pathway);
  pw.pathway.steps.forEach((s, i) => {
    const pos = pw.pos[i];
    // The track is one keyboard slider. Its ticks are pointer targets, not
    // nested Tab stops that disappear from the accessibility tree.
    const m = document.createElement('span');
    const tier = PW_TIER[s.evidence_tier] ? s.evidence_tier : 'estimated';
    m.className = 'tl-marker tl-tier-' + tier + (broken.has(i) ? ' tl-broken' : '') + (dimmed.has(i) ? ' tl-dimmed' : '');
    m.setAttribute('aria-hidden', 'true');
    m.style.left = (pos * 100) + '%';
    m.title = i18nT('Step {n}: {label} ({ms}) · {tier}', { n: i + 1, label: pwPlainLabel(s), ms: pwMsText(pw.pathway, s, i), tier: i18nTK(PW_TIER[tier].label) })
      + (s.tier_reason ? ' — ' + s.tier_reason : '')
      + (broken.has(i) ? ' · ' + i18nT('switched off, this step is broken') : (dimmed.has(i) ? ' · ' + i18nT('after a switched-off area') : ''));
    if (withLabels) {
      const cap = document.createElement('span');
      cap.className = 'tl-cap';
      cap.textContent = String(i + 1);   // a step number, not an abbreviation: the names are on the card
      m.appendChild(cap);
    }
    m.addEventListener('click', (e) => {
      e.stopPropagation();
      track.focus({ preventScroll: true });
      pw.playing = false; pwSyncTransport(); pwGoTo(i);
    });
    track.appendChild(m);
    pw.marks.push({ el: m, pos });
  });

  const head = document.createElement('div');
  head.className = 'tl-playhead';
  track.appendChild(head);
  pw.playhead = head;
  pwTimelineNote(pwAnyScaled(pw.pathway) ? i18nT('Timing scaled by your Neurons sliders (direction only)') : '');
  pwPaintTimelineChrome();
  pwPaintPlayhead(0);
}

/**
 * Pathways' own timeline is calm: neutral dots and no millisecond readout (its text is still filled, for
 * the tooltip-free record and the smoke test). A Scenario replay (pw.external) keeps today's look.
 */
function pwPaintTimelineChrome() {
  const bar = pwEl('timeline');
  if (!bar) return;
  const own = !pw.external && !!pw.pathway;
  bar.classList.toggle('pw-calm', own);
  bar.classList.toggle('pw-show-tiers', own && pw.showTiers);
}

/** One muted line attached to the timeline bar; pass '' to remove it. */
function pwTimelineNote(text) {
  const bar = pwEl('timeline');
  if (!bar) return;
  let el = bar.querySelector('.pw-tl-note');
  if (!text) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.className = 'pw-tl-note muted'; bar.appendChild(el); }
  el.textContent = text;
}

function pwPaintPlayhead(frac) {
  if (!pw.pathway || !pw.playhead) return;
  const i = pw.index;
  const a = pwPosAt(i);
  const b = pwPosAt(Math.min(pw.pathway.steps.length - 1, i + 1));
  const pos = a + (b - a) * Math.max(0, Math.min(1, frac));
  pw.playhead.style.left = (pos * 100) + '%';
  if (pw.fill) pw.fill.style.width = (pos * 100) + '%';
  pw.marks.forEach((m, k) => m.el.classList.toggle('done', k <= i));
}

function pwReadout(text) {
  const el = pwEl('timeline-readout');
  if (el) el.textContent = text;
}

function pwSyncTransport() {
  const play = pwEl('tl-play');
  if (play) {
    play.textContent = pw.playing ? '⏸' : '▶';
    play.title = pw.playing ? i18nT('Pause (space)') : i18nT('Play the steps by themselves, at reading pace (space)');
    play.setAttribute('aria-label', pw.playing ? i18nT('Pause') : i18nT('Play the steps by themselves'));
  }
  const auto = pwEl('pw-auto');
  if (auto) auto.textContent = pw.playing ? i18nT('Stop autoplay') : i18nT('Play by itself');
}

/** Keep the slider semantics of the track in step with the current step (screen readers). */
function pwSyncTrackAria() {
  const track = pwEl('timeline-track');
  if (!track || !pw.pathway) return;
  const n = pw.pathway.steps.length;
  track.setAttribute('aria-valuemin', '1');
  track.setAttribute('aria-valuemax', String(n));
  track.setAttribute('aria-valuenow', String(pw.index + 1));
  track.setAttribute('aria-valuetext', i18nT('Step {n} of {total}: {label}', { n: pw.index + 1, total: n, label: pwPlainLabel(pw.pathway.steps[pw.index]) }));
}

/* ---------- playback ---------- */

function pwSelect(id) {
  const p = PATHWAYS.find((x) => x.id === id);
  if (!p) return;
  pwLeaveCue(false);
  pw.pathway = p;
  pw.index = 0;
  pw.elapsed = 0;
  pw.under = null;
  pw.playing = false;          // reader-paced: step 1 opens and waits for Next
  if (!pw.external) showTimeline(true);
  pwRenderPanel();
  pwBuildTimeline();
  pwSyncTransport();
  // One steady view for the whole moment: the camera does not fly around between steps, and the idle
  // drift stops so the lit regions stay where the reader found them.
  if (pw.app && pw.app.scene) {
    try { if (pw.app.scene.setIdleRotate) pw.app.scene.setIdleRotate(false); pw.app.scene.resetView(); hoverLabel(null); } catch (err) { /* ignore */ }
  }
  pwGoTo(0, { pulse: false, force: true });
}

/** Open one of the eight moments by id (the first-run card uses this). Returns false if unknown. */
export function pwOpen(id) {
  if (!PATHWAYS.some((x) => x.id === id)) return false;
  pwSelect(id);
  return true;
}

/** Playback colour: the borrowing mode's accent when the engine is on loan, otherwise Pathways' own. */
function pwColor() {
  return (pw.external && typeof pw.external.color === 'number') ? pw.external.color : PW_ACCENT;
}

function pwHighlight() {
  const app = pw.app;
  if (!app || !app.scene || !pw.pathway) return;
  const scene = app.scene;
  const color = pwColor();
  scene.clearHighlights();
  for (let k = 0; k <= pw.index; k++) {
    const w = k === pw.index ? 1 : PW_PAST_W;  // earlier steps stay faintly lit, they have not switched off
    for (const id of pw.pathway.steps[k].region_ids) scene.highlight(id, w, color);
  }
}

function pwPulseInto(i) {
  const app = pw.app;
  if (!app || !app.scene || !pw.pathway || i <= 0) return;
  const prev = pw.pathway.steps[i - 1].region_ids;
  const cur = pw.pathway.steps[i].region_ids;
  const n = Math.min(4, Math.max(prev.length, cur.length));
  for (let k = 0; k < n; k++) {
    const from = prev[k % prev.length], to = cur[k % cur.length];
    if (!from || !to || from === to) continue;
    try {
      const pr = app.scene.pulse(from, to, { color: pwColor(), duration: PW_PULSE_S });
      if (pr && typeof pr.catch === 'function') pr.catch(() => {});
    } catch (err) { /* a region missing from the 3D model must never break playback */ }
  }
}

function pwExplainStep() {
  const p = pw.pathway;
  if (!p) return;
  const i = pw.index;
  const s = p.steps[i];
  const n = p.steps.length;
  const last = i === n - 1;
  // Everyday names in the title; the science names (V1, FFA…) sit under "More" and in the tooltips.
  const title = s.region_ids.map(pwPlainName).join(' + ');

  /* --- lesioned? the step still plays, but it says what is missing --- */
  const brokenIds = pwBrokenIn(s);
  let brokenHtml = '';
  if (brokenIds.length) {
    const brokenNames = brokenIds.map((id) => pwPlainName(id)).reduce((a, b) => i18nT('{a} and {b}', { a, b }));
    // Two sentences on the card by default: the bold lead and the first thing the deficit does.
    // Everything else — the rest of the lesion text and what it costs downstream — folds away.
    const effects = [];
    for (const id of brokenIds) {
      const r = pwRegion(id);
      if (r) for (const line of pwSentences(r.lesion_plain || r.lesion_effects).slice(0, 2)) effects.push(line);
    }
    const lead = effects.length ? effects[0] : '';
    const rest = effects.slice(1);
    brokenHtml = `<div class="note pw-broken">
      <strong>${i18nT('Switched off: {names}.', { names: pwEsc(brokenNames) })}</strong> ${pwEsc(lead)}
      <details class="more pw-broken-more">
        <summary>${i18nT('What it costs the rest of the sequence')}</summary>
        ${rest.map((line) => `<p>${pwEsc(line)}</p>`).join('')}
        <p>${pwEsc(pwDownstreamLine(p, i, brokenNames))}</p>
      </details>
    </div>`;
  }

  /* --- modulator-weighted timing --- */
  const t = pwTiming(p, i);
  const eff = pwEffMs(p, i);
  let timingHtml = '';
  if (t && eff !== s.approx_ms) {
    const worst = modWorstBadge(t.active.map((a) => a.rule));
    const who = t.active.map((a) => `${i18nTK(MOD_WORDS[a.rule.modulator] || a.rule.modulator)} ${i18nTK(MOD_WORDS[a.level] || a.level)}`).join(', ');
    const badge = i18nTK(MOD_BADGE_LABEL[worst]);
    const tip = i18nT('{badge} — direction only; the millisecond size of these effects is not established.', { badge });
    timingHtml = `
      <div class="pw-timing" title="${pwEsc(tip)}">
        <span>${i18nT('Timing: <span class="mono">~{from} ms</span> → <span class="mono">~{to} ms</span> · {who}', { from: s.approx_ms, to: eff, who: pwEsc(who) })}</span>
        <span class="pw-timing-conf">${pwEsc(i18nLower(badge))}</span>
      </div>
      <details class="more">
        <summary>${i18nT('Why this moves')}</summary>
        ${t.active.map((a) => `<p class="muted">${pwEsc(a.rule.why)}</p>`).join('')}
        <p class="muted">${i18nT('Direction only. The sign of these effects is textbook; the millisecond size is not.')}</p>
      </details>`;
  }

  const sciNames = s.region_ids.map((id) => { const r = pwRegion(id); return r ? i18nRegionName(r) : id; }).join(', ');
  const tier = PW_TIER[s.evidence_tier] || PW_TIER.estimated;
  // The plain caveat opens and closes the walk; in between, the badge and "a rough average" carry it.
  const caveatPlain = (i === 0 || last) && p.caveat_plain ? `<div class="note pw-caveat">${pwEsc(p.caveat_plain)}</div>` : '';
  const actions = last
    ? `<button class="text-btn" type="button" id="pw-back">${i18nT('‹ Back')}</button>
       <button class="text-btn primary" type="button" id="pw-again">${i18nT('Start again')}</button>
       <button class="link-btn pw-other" type="button" id="pw-other">${i18nT('Pick another moment')}</button>`
    : `${i > 0 ? `<button class="text-btn" type="button" id="pw-back">${i18nT('‹ Back')}</button>` : ''}
       <button class="text-btn primary pw-next" type="button" id="pw-next">${i18nT('Next step ›')}</button>`;

  // parts switched off in Atlas stay named on the card with their undo, even with the panel folded
  const off = pwLesionSet() ? pwLesionSet().size : 0;
  const offLine = off && !pw.external
    ? `<p class="pw-lesion-line">${i18nT('{n} switched off in Atlas', { n: off })} · <button class="link-btn pw-lesion-card-reset" type="button">${i18nT('Switch back on')}</button></p>`
    : '';
  // the card is redrawn on every step: a keyboard reader's focus moves to the button that does the same job
  const ae = document.activeElement;
  const hadFocus = ae && ae.id && pwEl('explain-panel') && pwEl('explain-panel').contains(ae) ? ae.id : '';

  explain({
    title,
    badge: brokenIds.length ? i18nT('Switched off in Atlas') : i18nTK(tier.label),
    badgeClass: brokenIds.length ? 'danger' : tier.cls,
    html: `
      <p class="pw-stepline">${i18nT('Step {n} of {total}', { n: i + 1, total: n })} · ${pwEsc(pwWhenText(p, i))}</p>
      <p class="pw-lede">${pwEsc(pwPlainText(s))}</p>
      ${brokenHtml}
      ${timingHtml}
      ${pwMeasureHtml(p)}
      ${caveatPlain}
      ${offLine}
      <div class="explain-actions">${actions}</div>
      <details class="more">
        <summary>${i18nT('More: the science words')}</summary>
        <p class="more-h">${i18nT('Science names')}</p>
        <p>${pwEsc(sciNames)} · <span class="mono">${pwEsc(pwMsText(p, s, i))}</span></p>
        <p class="more-h">${i18nT('What happens')}</p>
        <p>${pwEsc(s.what_happens)}</p>
        ${s.why_it_matters ? `<p class="more-h">${i18nT('Why it matters')}</p><p>${pwEsc(s.why_it_matters)}</p>` : ''}
        ${s.evidence_or_method ? `<p class="more-h">${i18nT('How we know')} · ${pwEsc(i18nTK(tier.label))}</p>
        <p class="muted">${pwEsc(s.evidence_or_method)}</p>
        <p class="muted"><strong>${pwEsc(i18nTK(tier.sci))}:</strong> ${pwEsc(s.tier_reason || '')}</p>` : ''}
        <p class="more-h">${i18nT('How sure is this?')}</p>
        <p class="muted">${pwEsc(p.accuracy_caveats)}</p>
        <p class="muted">${i18nT('Keys: <span class="mono">←</span> <span class="mono">→</span> step · <span class="mono">space</span> plays by itself.')}</p>
      </details>`,
  });
  pwWireCard();
  if (hadFocus) pwFocus(pwEl(hadFocus) || pwEl(last ? 'pw-again' : 'pw-next'));
}

function pwFocus(el) {
  if (el && typeof el.focus === 'function') { try { el.focus({ preventScroll: true }); } catch (err) { /* old browser */ } }
}

/** The Back / Next / Start again buttons live in the Explain card, which is re-rendered on every step. */
function pwWireCard() {
  const stop = () => { if (pw.playing) { pw.playing = false; pwSyncTransport(); } };
  const back = pwEl('pw-back'); if (back) back.addEventListener('click', () => { stop(); pwStepBy(-1); });
  const next = pwEl('pw-next'); if (next) next.addEventListener('click', () => { stop(); pwStepBy(1); });
  const again = pwEl('pw-again'); if (again) again.addEventListener('click', () => { stop(); pwGoTo(0, { pulse: false, force: true }); });
  const other = pwEl('pw-other'); if (other) other.addEventListener('click', () => pwHome());
  const off = document.querySelector('#explain-body .pw-lesion-card-reset');
  if (off) off.addEventListener('click', () => { pwResetLesions(); pwFocus(pwEl('pw-next') || pwEl('pw-again')); });
}

/** Back to the list of moments: nothing selected, the idle card, the brain at rest. */
function pwHome() {
  pw.playing = false;
  pw.pathway = null;
  pw.index = 0;
  if (pw.app && pw.app.scene) {
    pw.app.scene.clearHighlights();
  }
  showTimeline(false);
  pwBuildTimeline();
  pwRenderPanel();
  pwIntro();
}

function pwGoTo(i, opts = {}) {
  const p = pw.pathway;
  if (!p) return;
  const n = p.steps.length;
  const next = Math.max(0, Math.min(n - 1, i));
  const moved = next !== pw.index || opts.force;
  pw.index = next;
  pw.elapsed = 0;
  pw.duration = pwStepDuration(p, next);

  pwHighlight();
  if (opts.pulse !== false && moved) pwPulseInto(next);
  // No camera flight per step: the view stays put and the lit region does the pointing, except for a
  // step on the underside, which cannot be seen from the side: the view tilts to it, and back after.
  pwFrameStep(p.steps[next]);
  if (pw.external) { if (typeof pw.external.onStep === 'function') pw.external.onStep(next, p.steps[next], p); }
  else pwExplainStep();
  pwMarkPanelStep();
  pwPaintPlayhead(0);
  pwSyncTrackAria();
  const scaled = !pwIsSchematic(p) && pwEffMs(p, next) !== p.steps[next].approx_ms;
  pwReadout(pwIsSchematic(p) ? i18nT('schematic') : pwReadoutMs(p, next) + (scaled ? ' · ' + i18nT('scaled') : ''));
}

function pwFrameStep(step) {
  const sc = pw.app && pw.app.scene;
  if (!sc || !step || !step.region_ids || !step.region_ids.length) return;
  try {
    // A step whose areas are hidden from the side (V1 at the back, FFA and V4 underneath) turns the
    // solid brain towards them, so they are seen filled and outlined rather than through the glass.
    const view = sc.viewFor ? sc.viewFor(step.region_ids) : null;
    if (view) {
      if (pw.under !== view.key && sc.flyToPose) { sc.flyToPose(view.pos, view.target, { duration: 1.1, ease: 'inOutCubic', fit: true }); hoverLabel(null); }
      if (sc.setCut) sc.setCut(view.cut || null);   // a medial-wall area: the near hemisphere is opened away
      pw.under = view.key;
    } else if (pw.under) {
      pw.under = null;
      if (sc.resetView) sc.resetView();
      hoverLabel(null);   // the camera moved under the pointer: a name left from before would point at the wrong part
    }
  } catch (err) { /* framing is a nicety; a missing region must never break a step */ }
}

function pwStepBy(delta) {
  if (!pw.pathway) return;
  const n = pw.pathway.steps.length;
  const next = pw.index + delta;
  if (next < 0 || next > n - 1) return;
  pwGoTo(next);
}

function pwTogglePlay() {
  if (!pw.pathway) { toast(i18nT('Pick a moment first.')); return; }
  if (!pw.playing && pw.index >= pw.pathway.steps.length - 1) pwGoTo(0, { pulse: false, force: true });
  pw.playing = !pw.playing;
  pwSyncTransport();
}

/** The one moment the opening card offers; every other moment is one link away. */
const PW_FIRST = 'recognize_face';

// This activity borrows the Pathways card and camera. Park any moment (and
// its step) so that leaving mid-experiment always returns to the same place.
export function pwOpenCue() {
  if (!pw.app || pw.external || labIsOpen()) return;
  if (!pw.cue) pw.cue = { pathway: pw.pathway, index: pw.index, style: pw.app.scene.cortexStyle };
  pw.cue.state = cueBegin();
  pw.pathway = null;
  pw.under = null;
  pw.playing = false;
  pwSyncTransport();
  showTimeline(false);
  pwTimelineNote('');
  uiPanelDone();
  pwRenderPanel();
  pwShowCue();
}

function pwLeaveCue(restore) {
  if (!pw.cue) return;
  pw.pathway = pw.cue.pathway;
  pw.index = pw.cue.index;
  pw.app.scene.setCortexStyle?.(pw.cue.style);
  pw.under = null;
  pw.cue = null;
  rtagRemove();
  pw.app.scene.clearHighlights();
  pw.app.scene.setCut?.(null);
  if (!restore) return;
  pw.app.scene.resetView({ ifMoved: true });
  showTimeline(!!pw.pathway);
  pwRenderPanel();
  pwBuildTimeline();
  if (pw.pathway) pwGoTo(pw.index, { pulse: false, force: true });
  else pwIntro();
  pwFocus(pwEl('pw-cue') || pwEl('pw-next') || pwEl('pw-again'));
}

function pwDoCue(action) {
  if (!pw.cue) return;
  if (action === 'close') return pwLeaveCue(true);
  if (action === 'timed') {
    labOpenStroop(pw.app, () => {
      if (!pw.cue) return;
      pwRenderPanel();
      pwFocus(pwEl('explain-body').querySelector('[data-cue="timed"]'));
    });
    return;
  }
  const next = cueAdvance(pw.cue.state, action);
  if (next === pw.cue.state) return;
  pw.cue.state = next;
  pwShowCue(action);
}

function pwShowCue(action) {
  const { state } = pw.cue;
  const { title, kicker, html, regions = [] } = pwCuePage(state, pwLesionSet());
  const step = CUE_PAGES.indexOf(state.page);
  const dots = CUE_PAGES.map((id, i) => `<i class="${i === step ? 'now' : i < step ? 'done' : ''}"></i>`).join('');
  explain({
    title, kicker, onClose: () => pwLeaveCue(true), card: 'stroop',
    html: `<div class="cue-stage" data-cue-page="${state.page}">
      <div class="cue-progress" role="img" aria-label="${i18nT('Step {n} of {total}', { n: step + 1, total: CUE_PAGES.length })}">${dots}</div>${html}</div>`,
  });
  const box = pwEl('explain-body');
  box.querySelectorAll('[data-cue]').forEach((button) => {
    button.addEventListener('click', () => pwDoCue(button.dataset.cue));
  });
  // Keep the picture fixed on the same card and while fitting the model.
  if (!action || pw.cue.region !== regions[0]) {
    const sc = pw.app.scene;
    hoverLabel(null);
    sc.clearHighlights();
    pw.cue.region = regions[0];
    // Always score a new pose on an intact brain. A previous medial cut
    // otherwise makes an interior patch appear visible from the home pose.
    sc.setCut?.(null);
    const vision = state.page === 'vision';
    sc.setCortexStyle?.(vision && sc.anatomy === 'atlas' ? 'surface' : pw.cue.style);
    const view = regions.length && sc.viewFor?.(regions, { focus: vision ? 0.04 : 0.15 });
    if (vision && view) {
      // Face both occipital poles together, as in the film, before cutting
      // to the medial wall in the next step. Keep the fitted camera distance.
      const d = view.pos.distanceTo(view.target);
      view.pos.set(0.10, 0.05, -1).setLength(d).add(view.target);
      view.cut = null;
    }
    if (view && sc.flyToPose) {
      sc.flyToPose(view.pos, view.target, { duration: 1.1, ease: 'inOutCubic', fit: true });
      sc.setCut?.(view.cut || null);
    } else sc.resetView({ ifMoved: true });
    for (const id of regions) sc.highlight(id, 1, vision ? 0x6aa8ff : PW_ACCENT, id === 'acc' ? 'dorsal' : null);
  }
  if (action === 'ink' || action === 'word') {
    pwFocus(box.querySelector('[aria-pressed="true"]'));
  } else {
    const heading = pwEl('explain-title');
    heading.tabIndex = -1;
    pwFocus(heading);
    heading.removeAttribute('tabindex');
  }
}

function pwCueKey(e) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || isDrawerOpen() || !pwEl('glossary-popover').hidden
    || !pwEl('view-menu').hidden || pwEl('app').classList.contains('mode-menu-open')) return false;
  if (e.repeat) return ['ArrowLeft', 'ArrowRight', 'd', 'f', 'j', 'k'].includes(e.key);
  if (e.key === 'Escape') { pwLeaveCue(true); return true; }
  if (e.key === 'ArrowLeft') { pwDoCue('back'); return true; }
  if (e.key === 'ArrowRight') { pwDoCue('next'); return true; }
  if (!pwEl('explain-body').querySelector('.cue-answer')) return false;
  const color = LAB_COLORS.find((item) => item.key === e.key.toLowerCase());
  if (!color) return false;
  pwDoCue(color.id);
  return true;
}

function pwIntro() {
  // One moment and one button. The other seven sit behind one quiet link: on desktop it opens the folded
  // panel; on phones (where the panel would cover the brain) it unfolds them as chips on the card.
  const others = PATHWAYS.filter((p) => p.id !== PW_FIRST);
  const picks = others.map((p) => `<button class="text-btn pw-pick" type="button" data-pw="${pwEsc(p.id)}">${pwEsc(p.title)}</button>`).join('');
  const more = i18nT('All moments ({n} more)', { n: others.length });
  explain({
    title: i18nT('Watch your brain recognise a friend'),
    html: `
      <p class="pw-lede">${i18nT(`You glance across a room and know a face in under half a second. Press Start to see
      which parts join in.`)}</p>
      <div class="explain-actions"><button class="text-btn primary pw-start" type="button" id="pw-start">${i18nT('Start')}</button></div>
      <button class="link-btn pw-cue-open" id="pw-cue" type="button">${i18nT('Colour or word? You and AI')}</button>
      <div class="only-wide"><button class="link-btn pw-all" type="button" data-open-panel>${more}</button>${uiPanelHintHtml('pathways')}</div>
      <button class="link-btn pw-all-chips only-narrow" type="button" aria-expanded="false" aria-controls="pw-picks">${more}</button>
      <div class="pw-picks" id="pw-picks">${picks}</div>`,
  });
  pwEl('pw-cue')?.addEventListener('click', pwOpenCue);
  const start = pwEl('pw-start');
  // Start redraws the card: focus goes on to the step's Next, not back to the page
  if (start) start.addEventListener('click', () => { pwSelect(PW_FIRST); pwFocus(pwEl('pw-next')); });
  const chips = document.querySelector('#explain-body .pw-all-chips');
  if (chips) chips.addEventListener('click', () => {
    const box = pwEl('pw-picks');
    const open = !box.classList.contains('open');
    box.classList.toggle('open', open);
    chips.setAttribute('aria-expanded', open ? 'true' : 'false');
    // the card grows while the chips are open (20-pathways.css), so its title and sentence stay in view
    if (open && box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
  });
  document.querySelectorAll('#explain-body .pw-pick').forEach((b) => b.addEventListener('click', () => pwSelect(b.dataset.pw)));
}

/** Transport + track + resize wiring. Shared by PathwaysMode.enter() and pwPlayExternal(). */
function pwWireTimeline() {
  pwOn(pwEl('tl-play'), 'click', pwTogglePlay);
  pwOn(pwEl('tl-prev'), 'click', () => { pw.playing = false; pwSyncTransport(); pwStepBy(-1); });
  pwOn(pwEl('tl-next'), 'click', () => { pw.playing = false; pwSyncTransport(); pwStepBy(1); });
  pwOn(pwEl('timeline-track'), 'keydown', (e) => {
    if (!pw.pathway || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    let next;
    switch (e.key) {
      case 'Home': next = 0; break;
      case 'End': next = pw.marks.length - 1; break;
      case 'ArrowDown': case 'ArrowLeft': next = pw.index - 1; break;
      case 'ArrowUp': case 'ArrowRight': next = pw.index + 1; break;
      default: return;
    }
    e.preventDefault();
    pw.playing = false; pwSyncTransport(); pwGoTo(next);
  });
  pwOn(pwEl('timeline-track'), 'click', (e) => {
    if (!pw.pathway || !pw.marks.length) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / Math.max(1, r.width);
    let best = 0, bestD = Infinity;
    pw.marks.forEach((m, i) => { const d = Math.abs(m.pos - x); if (d < bestD) { bestD = d; best = i; } });
    pw.playing = false; pwSyncTransport(); pwGoTo(best);
  });
  pwOn(window, 'resize', () => {
    if (!pw.pathway) return;
    pwBuildTimeline();
    pwPaintPlayhead(pw.duration > 0 ? pw.elapsed / pw.duration : 0);
  });
}

/* ---------- borrowing the engine (Scenario mode) ---------- */

/**
 * Play a PATHWAYS-shaped object that is NOT in the list — used by Scenario mode to replay an LLM or
 * heuristic result with the same sequencer, camera moves, pulses and timeline.
 *
 * The pathway is transient: it never enters PATHWAYS, never renders the Pathways side panel, and the
 * Explain panel is left alone (the caller gets `opts.onStep(i, step, pathway)` instead, so it can mark
 * its own result card). Driving it needs `PathwaysMode.update(dt, app)` to be called each frame.
 *
 * @param {object} pathwayLike {title, scenario_sentence?, steps[{region_ids[], approx_ms|null, what_happens, why_it_matters}], accuracy_caveats?}
 * @param {object} opts {app, onStep, color, autoplay}: autoplay (default true) starts the reading-paced
 *   clock; autoplay:false opens step 1, lit, and waits for the caller's Next
 * @returns {object|null} the transient pathway actually played, or null if it had no usable steps
 */
export function pwPlayExternal(pathwayLike, opts = {}) {
  if (opts.app) pw.app = opts.app;
  const src = (pathwayLike && Array.isArray(pathwayLike.steps)) ? pathwayLike.steps : [];
  const steps = src
    .filter((s) => s && Array.isArray(s.region_ids) && s.region_ids.length)
    .map((s, i) => ({
      region_ids: s.region_ids.slice(),
      approx_ms: (typeof s.approx_ms === 'number' && isFinite(s.approx_ms)) ? s.approx_ms : i * 200,
      what_happens: s.what_happens || '',
      why_it_matters: s.why_it_matters || '',
      evidence_or_method: s.evidence_or_method || '',
    }));
  if (!steps.length) return null;

  // Real millisecond values only when every step carried one, and only when they actually advance:
  // otherwise the markers would claim a latency spacing the numbers do not support.
  const allMs = src.length === steps.length && src.every((s) => typeof s.approx_ms === 'number' && isFinite(s.approx_ms));
  const increasing = steps.every((s, i) => i === 0 || s.approx_ms >= steps[i - 1].approx_ms);
  const spread = steps[steps.length - 1].approx_ms - steps[0].approx_ms;

  pwOffAll();
  // Park a real selection so a Scenario replay does not cost the user their place in Pathways. Only the
  // first external run stashes: a second replay must not overwrite the stash with a transient pathway.
  if (pw.pathway && !pw.transient) pw.stashed = { pathway: pw.pathway, index: pw.index };
  pw.external = opts;
  pw.transient = true;
  pw.pathway = {
    id: pathwayLike.id || 'scenario-transient',
    timeline: (allMs && increasing && spread > 0 && spread <= 120000) ? 'ms' : 'schematic',
    title: pathwayLike.title || i18nT('Scenario'),
    scenario_sentence: pathwayLike.scenario_sentence || '',
    steps,
    accuracy_caveats: pathwayLike.accuracy_caveats || '',
  };
  pw.index = 0;
  pw.elapsed = 0;
  pw.playing = opts.autoplay !== false;
  showTimeline(true);
  pwWireTimeline();
  pwBuildTimeline();
  pwSyncTransport();
  pwGoTo(0, { pulse: false, force: true });
  return pw.pathway;
}

/** Stop a pwPlayExternal() run and put the engine back exactly as PathwaysMode.exit() leaves it. */
export function pwStopExternal() {
  if (!pw.external && !pw.transient) return;
  pw.playing = false;
  pw.external = null;
  pw.transient = false;
  // Put the user's own selection back rather than clearing it: returning to Pathways after a Scenario
  // replay should land on the pathway (and step) they had open, not on the empty intro.
  pw.pathway = pw.stashed ? pw.stashed.pathway : null;
  pw.index = pw.stashed ? pw.stashed.index : 0;
  pw.stashed = null;
  pwOffAll();
  pwTimelineNote('');
  showTimeline(false);
  const track = pwEl('timeline-track');
  if (track) track.innerHTML = '';
  pw.marks = []; pw.pos = []; pw.playhead = null; pw.fill = null;
  pwPaintTimelineChrome();
  if (pw.app && pw.app.scene) pw.app.scene.clearHighlights();
}

/* ---------- mode ---------- */

export const PathwaysMode = {
  id: 'pathways',
  label: 'Pathways',
  accent: PW_ACCENT,

  enter(app) {
    pw.app = app;
    // A Scenario replay may have left a transient pathway behind; Pathways only ever shows its own eight.
    if (pw.transient) { pw.pathway = null; pw.index = 0; }
    pw.external = null;
    pw.transient = false;
    pw.stashed = null;         // pw.pathway is authoritative in this mode; a stash here would be stale
    registerHowTabs();
    labLoadMeasures(app);      // a Stroop result from an earlier visit belongs on the step cards
    pw.playing = false;        // coming back to a moment never resumes on its own
    showTimeline(!!pw.pathway);   // no empty timeline before a moment is picked
    pwRenderPanel();
    pwSyncTransport();
    pwWireTimeline();

    if (pw.pathway) {
      if (app.scene && app.scene.setIdleRotate) app.scene.setIdleRotate(false);
      pwBuildTimeline(); pwGoTo(pw.index, { pulse: false, force: true });
    } else { pwBuildTimeline(); pwIntro(); }
  },

  exit(app) {
    pwLeaveCue(false);
    pw.playing = false;
    pw.under = null;
    pw.external = null;
    if (pw.transient) { pw.transient = false; pw.pathway = null; pw.index = 0; }
    pw.stashed = null;
    if (labIsOpen()) labCloseStroop();
    pwOffAll();
    hoverLabel(null);
    rtagRemove();
    pwTimelineNote('');
    showTimeline(false);
    const track = pwEl('timeline-track');
    if (track) track.innerHTML = '';
    pw.marks = []; pw.pos = []; pw.playhead = null; pw.fill = null;
    const bar = pwEl('timeline');
    if (bar) bar.classList.remove('pw-calm', 'pw-show-tiers');
    if (app && app.scene) app.scene.clearHighlights();
  },

  update(dt, app) {
    if (!pw.pathway) return;
    if (!pw.playing) return;
    pw.elapsed += dt;
    const frac = pw.duration > 0 ? pw.elapsed / pw.duration : 1;
    pwPaintPlayhead(frac);
    if (frac >= 1) {
      if (pw.index >= pw.pathway.steps.length - 1) {
        pw.playing = false;
        pwSyncTransport();
        pwPaintPlayhead(0);
      } else {
        pwGoTo(pw.index + 1);
      }
    }
  },

  // after the camera moved: the current step's part named on the brain (one tag, its first part only)
  lateUpdate(dt, app) {
    if (pw.cue) {
      const id = pw.cue.region;
      rtagUpdate(dt, app, id || null, id ? pwPlainName(id) : '');
      return;
    }
    const step = pw.pathway && pw.pathway.steps[pw.index];
    const id = step && step.region_ids && step.region_ids[0];
    rtagUpdate(dt, app, id || null, id ? pwPlainName(id) : '');
  },

  onPick(id, app) {
    if (!id) return;
    if (pw.cue) { toast(pwPlainName(id)); return; }
    if (!pw.pathway) { const r = pwRegion(id); if (r) toast(i18nT('{name} — pick a moment to see it in a sequence.', { name: pwPlainName(id) })); return; }
    const i = pw.pathway.steps.findIndex((s) => s.region_ids.indexOf(id) >= 0);
    if (i >= 0) { pw.playing = false; pwSyncTransport(); pwGoTo(i, { force: true }); }
    else toast(i18nT('{name} is not part of {moment}.', { name: pwPlainName(id), moment: pw.pathway.title }));
  },

  onHover(id, app, pos) {
    const r = id ? pwRegion(id) : null;
    // Plain name only (the science names sit under the card's "More"); a part with no plain name keeps its own.
    hoverLabel(r ? (i18nPlainName(id, PLX_PLAIN_NAMES[id]) || i18nRegionName(r)) : null, pos);
  },

  onKey(e) {
    // While the Stroop overlay is up it owns the keyboard completely. Claiming every key here is what
    // actually stops the mode switcher: panels.js asks the active mode first and returns the moment a
    // mode says it handled the key, so '2' can no longer drop the reader into Atlas mid-trial. (The
    // overlay's own capture listener stops real key events earlier; this covers the rest, including
    // events dispatched straight at window, where a capture listener has no head start.) Escape never
    // reaches here — panels.js takes it first — so the overlay can still be closed.
    if (labIsOpen()) return true;
    if (pw.cue) return pwCueKey(e);
    if (e.key === 'ArrowLeft') { pw.playing = false; pwSyncTransport(); pwStepBy(-1); return true; }
    if (e.key === 'ArrowRight') { pw.playing = false; pwSyncTransport(); pwStepBy(1); return true; }
    if (e.key === ' ' || e.key === 'Spacebar') { pwTogglePlay(); return true; }
    return false;
  },
};
