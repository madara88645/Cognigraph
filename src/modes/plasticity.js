// Plasticity mode: type something you are learning; a language model (your own OpenRouter key) writes
// a short story of which connections change, streamed line by line; the app validates it, computes
// every weight with a toy plasticity rule, and animates it — glowing links, travelling signals and a
// close-up of one synapse gaining or losing receptors.
//
// Honesty rules kept here: the model chooses regions, routes, mechanisms and words; the app computes the
// numbers. LLM text is escaped before it reaches the DOM. The key is read only after the sensitive-input
// gate and is only ever passed to pllStreamPlasticity (one POST to openrouter.ai).
import { REGIONS } from '../data/regions.js';
import { PLX_ARCHETYPES, plxLocalPick, plxTemplate } from '../data/plasticity-examples.js';
import { llmDetectSensitive } from '../llm/classify-local.js';
import { llmStoredKey, llmStoredModel } from '../llm/openrouter.js';
import { pllStreamPlasticity, pllValidateScenario, PLL_MECHS } from '../llm/plasticity-llm.js';
import { plmSimulate } from '../learn/plasticity-model.js';
import { scOpenSettings, scSandboxed, SC_REFUSALS } from './scenario.js';
import { plvInit, plvDispose, plvUpdate, plvAddLink, plvClearLinks, plvSetWeight, plvSweep, plvSetAllActivity, plvSetActivity, plvShed, plvRing, plvCloseupStart, plvCloseupAbort, plvCloseupActive, plvCloseupSkip, plv, } from './plasticity-3d.js';
import { explain, setSidePanel, registerDrawerTab, openDrawer, toast, hoverLabel } from '../ui/panels.js';

const PLAS_ACCENT = 0xec8fd0;
const PLAS_ROUND = 3.4;         // seconds per round at 1×
const PLAS_LEARN_AT = 1.8;      // the learning moment inside a round
const PLAS_RING_AT = 2.4;
const PLAS_MAX_INPUT = 600;
const PLAS_BASE_MODS = { dopamine: 0.25, cortisol: 0.2 };
const PLAS_TIER_LABEL = { human_direct: 'human-direct', animal_inferred: 'animal-inferred', estimated: 'estimated' };

const plas = {
  app: null,
  listeners: [],
  docListeners: [],
  text: '',
  status: null,          // {kind, ...}
  ctl: null,             // AbortController of the in-flight generation
  scen: null,            // the scenario being shown (validated; may still be growing while streaming)
  meta: null,            // {source:'llm'|'local', model, partial, note, template}
  sim: null,
  ghost: null,
  linkK: new Map(),      // link id -> plv index
  round: 0, rt: 0, begun: false, learned: false, ringed: false,
  playing: false, speed: 1, closeAuto: true, closeSeen: new Set(), streaming: false, finished: false,
  mq: null, mqFn: null, reduced: false,
  caption: null,
  lastStageShown: -1,
};

/* ---------- helpers ---------- */

function plasEl(id) { return typeof document !== 'undefined' ? document.getElementById(id) : null; }

/** Escape for text and attribute positions: & < > " (LLM text is hostile). */
export function plasEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function plasOn(el, type, fn, list) {
  if (!el) return;
  el.addEventListener(type, fn);
  (list || plas.listeners).push({ el, type, fn });
}
function plasOffAll() {
  for (const l of plas.listeners) l.el.removeEventListener(l.type, l.fn);
  plas.listeners.length = 0;
}
function plasOffDoc() {
  for (const l of plas.docListeners) l.el.removeEventListener(l.type, l.fn);
  plas.docListeners.length = 0;
}

function plasRegionName(id) { const r = REGIONS.find((x) => x.id === id); return r ? r.name : id; }
function plasShort(id) {
  const r = REGIONS.find((x) => x.id === id);
  if (!r) return id;
  const paren = r.name.match(/\(([^()]{1,12})\)\s*$/);
  if (paren) return paren[1];
  return r.name.replace(/\s*\([^()]*\)\s*$/, '').replace(/ Cortex$/, '');
}

function plasMechShort(m) { return PLL_MECHS[m] ? PLL_MECHS[m].short : m; }
function plasMechPill(m) { return `<span class="plas-mech plas-mech-${plasEsc(m)}">${plasEsc(plasMechShort(m))}</span>`; }

/** One stage list item. Every string goes through plasEsc. */
export function plasStageHtml(stage, i, active) {
  const mechs = [];
  for (const c of (stage && Array.isArray(stage.changes) ? stage.changes : [])) if (mechs.indexOf(c.mech) < 0) mechs.push(c.mech);
  return `<li data-s="${i}" class="plas-stage${active ? ' active' : ''}" role="button" tabindex="0">
    <span class="plas-stage-head"><span class="plas-stage-n mono">${i + 1}</span>
      <span class="plas-stage-label">${plasEsc(stage && stage.label)}</span>${stage && stage.sleep ? '<span class="plas-moon" title="Sleep">☾</span>' : ''}</span>
    <span class="plas-stage-mechs">${mechs.map(plasMechPill).join('')}</span>
    <span class="plas-stage-text">${plasEsc(stage && stage.text)}</span>
  </li>`;
}

function plasReducedMotion() {
  try { return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (err) { return false; }
}

function plasLesions() { return Array.from((plas.app && plas.app.lesions) || []); }

/* ---------- side panel ---------- */

function plasRenderPanel() {
  const key = llmStoredKey();
  const model = llmStoredModel();
  const sandbox = scSandboxed();
  const chips = PLX_ARCHETYPES.filter((a) => a.chip).map((a) =>
    `<button class="sc-chip plas-chip" type="button" data-arche="${plasEsc(a.id)}">${plasEsc(a.chip)}</button>`).join('');
  const actions = key
    ? `<button class="text-btn primary plas-go" id="plas-go" type="button">Generate</button><span class="sc-hint mono">⌘/Ctrl + ↵</span>`
    : `<button class="text-btn primary" id="plas-connect" type="button">Connect a key</button>
       <button class="text-btn plas-ghost" id="plas-try" type="button">Try without a key</button>`;
  const body = setSidePanel(`
    <div class="panel-title">Plasticity</div>
    <div class="panel-sub">How practice changes the connections between brain regions.</div>
    <textarea id="plas-input" class="search sc-input" rows="2" maxlength="${PLAS_MAX_INPUT}"
      placeholder="What are you learning? e.g. riding a bike, a new language, a friend’s name"></textarea>
    <div class="sc-runrow plas-runrow">${actions}</div>
    <div class="sc-status" id="plas-status"></div>
    ${key ? '' : `<p class="muted plas-nokey">To write a story for your own words, this mode uses a language model through your own OpenRouter key. Without one, you get a hand-written template.</p>`}
    ${sandbox ? `<p class="muted plas-nokey">Generation can’t run inside this preview. Open the hosted version to use a key.</p>` : ''}
    <div class="plas-examples"><span class="muted">Examples</span>${chips}</div>
    <div id="plas-player" hidden></div>
    <p class="muted plas-cross">One moment, not practice over time? <a href="#" id="plas-to-scenario">Try Scenario →</a></p>`);

  const input = plasEl('plas-input');
  if (input) {
    input.value = plas.text || '';
    plasOn(input, 'keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'Enter' || e.key === 'NumpadEnter')) { e.preventDefault(); plasPrimary(); }
      e.stopPropagation();
    });
    plasOn(input, 'input', () => { plas.text = input.value; });
  }
  plasOn(plasEl('plas-go'), 'click', () => plasPrimary());
  plasOn(plasEl('plas-connect'), 'click', () => scOpenSettings());
  plasOn(plasEl('plas-try'), 'click', () => {
    const t = input ? input.value : '';
    plasLocal(t, t.trim() ? 'Built-in template — not written for your words.' : 'Built-in template.');
  });
  plasOn(plasEl('plas-to-scenario'), 'click', (e) => {
    e.preventDefault();
    const t = input ? input.value.trim() : '';
    if (typeof window !== 'undefined' && window.switchMode) window.switchMode('scenario');
    const box = plasEl('sc-input');
    if (box && t) box.value = t;
  });
  body.querySelectorAll('.plas-chip').forEach((el) => {
    plasOn(el, 'click', () => {
      const a = plxTemplate(el.dataset.arche);
      if (input) input.value = '';
      plas.text = '';
      plasLoad(a, { source: 'local', template: a, note: 'Built-in example, written by hand.' });
    });
  });
  plasPaintStatus();
  plasRenderPlayer();
}

function plasPaintStatus() {
  const el = plasEl('plas-status');
  if (!el) return;
  const key = llmStoredKey();
  const st = plas.status || { kind: key ? 'ready-llm' : 'ready-local' };
  const model = st.model || llmStoredModel();
  const set = (cls, html) => { el.className = 'sc-status ' + cls; el.innerHTML = html; };
  const go = plasEl('plas-go');
  if (go) go.textContent = st.kind === 'asking' || st.kind === 'writing' ? 'Stop' : 'Generate';
  if (st.kind === 'asking') return set('sc-running', `<span class="sc-spinner" aria-hidden="true"></span>Asking the model…`);
  if (st.kind === 'writing') return set('sc-running', `<span class="sc-spinner" aria-hidden="true"></span>Writing your story… ${st.stages ? 'stage ' + st.stages : 'connections'}`);
  if (st.kind === 'llm') return set('sc-ok', `<span class="sc-dot"></span>Written by <span class="mono">${plasEsc(model)}</span>`);
  if (st.kind === 'note') return set('sc-warn', `<span class="sc-dot"></span>${plasEsc(st.text)}`);
  if (st.kind === 'template') return set('', `<span class="sc-dot"></span>${plasEsc(st.text)}`);
  if (st.kind === 'refused') return set('sc-warn', `<span class="sc-dot"></span>Not run. <span class="muted">Nothing was sent anywhere.</span>`);
  if (st.kind === 'ready-llm') return set('', `<span class="sc-dot"></span>Using <span class="mono">${plasEsc(model)}</span> · your key stays in this browser`);
  return set('', `<span class="sc-dot"></span>No key connected · templates only`);
}

function plasSetStatus(kind, extra) {
  plas.status = Object.assign({ kind }, extra || {});
  plasPaintStatus();
}

/** Generate when idle; Stop while generating. */
function plasPrimary() {
  if (plas.ctl) { try { plas.ctl.abort(); } catch (err) { /* ignore */ } return; }
  const input = plasEl('plas-input');
  plasRun(input ? input.value : plas.text);
}

/* ---------- player (transport, chart, stage list, details) ---------- */

function plasRenderPlayer() {
  const host = plasEl('plas-player');
  if (!host) return;
  if (!plas.scen) { host.hidden = true; host.innerHTML = ''; return; }
  host.hidden = false;
  const speeds = [0.5, 1, 2].map((s) => `<button class="text-btn plas-speed${plas.speed === s ? ' active' : ''}" data-speed="${s}" type="button">${s}×</button>`).join('');
  host.innerHTML = `
    <div class="plas-transport">
      <button class="icon-btn plas-tbtn" id="plas-prev" type="button" title="Previous round (←)" aria-label="Previous round">⏮</button>
      <button class="icon-btn plas-tbtn plas-play" id="plas-play" type="button" title="Play / pause (space)" aria-label="Play">▶</button>
      <button class="icon-btn plas-tbtn" id="plas-next" type="button" title="Next round (→)" aria-label="Next round">⏭</button>
      <span class="plas-speeds">${speeds}</span>
    </div>
    <div class="plas-transport plas-transport-2">
      <button class="text-btn" id="plas-cu" type="button" title="Synapse close-up (C)">Close-up: ${plas.closeAuto ? 'Auto' : 'Off'}</button>
      <button class="text-btn" id="plas-replay" type="button">Replay</button>
    </div>
    <div class="plas-readout mono" id="plas-readout"></div>
    <canvas id="plas-chart" class="plas-chart" aria-label="Learning curve"></canvas>
    <div class="plas-axes"><span>practice →</span><span>how much changed</span></div>
    <p class="muted plas-chart-note">Computed by the app’s toy model, not measured.</p>
    <ol class="plas-stages" id="plas-stages"></ol>
    <details class="sc-fold plas-details" id="plas-details"><summary>Details</summary><div id="plas-details-body"></div></details>`;
  plasOn(plasEl('plas-prev'), 'click', () => plasSeek(plas.round - 1));
  plasOn(plasEl('plas-next'), 'click', () => plasSeek(plas.round + 1));
  plasOn(plasEl('plas-play'), 'click', () => plasTogglePlay());
  plasOn(plasEl('plas-replay'), 'click', () => { plas.closeSeen.clear(); plasSeek(0); plas.playing = true; plasPaintTransport(); });
  plasOn(plasEl('plas-cu'), 'click', () => {
    plas.closeAuto = !plas.closeAuto;
    const b = plasEl('plas-cu'); if (b) b.textContent = 'Close-up: ' + (plas.closeAuto ? 'Auto' : 'Off');
    if (!plas.closeAuto && plvCloseupActive()) plvCloseupSkip();
  });
  host.querySelectorAll('.plas-speed').forEach((b) => plasOn(b, 'click', () => {
    plas.speed = parseFloat(b.dataset.speed) || 1;
    host.querySelectorAll('.plas-speed').forEach((x) => x.classList.toggle('active', x === b));
  }));
  const list = plasEl('plas-stages');
  if (list) {
    const pick = (li) => { const s = parseInt(li.dataset.s, 10); if (isFinite(s)) plasSeekStage(s); };
    plasOn(list, 'click', (e) => { const li = e.target.closest ? e.target.closest('li[data-s]') : null; if (li) pick(li); });
    plasOn(list, 'keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const li = e.target.closest ? e.target.closest('li[data-s]') : null;
      if (li) { e.preventDefault(); e.stopPropagation(); pick(li); }
    });
  }
  plasRenderStages();
  plasRenderDetails();
  plasPaintTransport();
  plasDrawChart();
}

function plasRenderStages() {
  const list = plasEl('plas-stages');
  if (!list || !plas.scen) return;
  const cur = plasCurrentStage();
  list.innerHTML = plas.scen.stages.map((s, i) => plasStageHtml(s, i, i === cur)).join('');
}

function plasAppendStageItem(i) {
  const list = plasEl('plas-stages');
  if (!list || !plas.scen) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = plasStageHtml(plas.scen.stages[i], i, false);
  const li = tmp.firstElementChild || tmp.children[0];
  if (li) { li.classList.add('plas-new'); list.appendChild(li); }
}

function plasCurrentStage() {
  const r = plas.sim && plas.sim.rounds[Math.min(plas.round, plas.sim.rounds.length - 1)];
  return r ? r.stage : -1;
}

function plasPaintTransport() {
  const play = plasEl('plas-play');
  if (play) { play.textContent = plas.playing ? '❚❚' : '▶'; play.setAttribute('aria-label', plas.playing ? 'Pause' : 'Play'); }
  const ro = plasEl('plas-readout');
  if (ro && plas.sim) {
    const n = plas.sim.rounds.length;
    const r = Math.min(plas.round, Math.max(0, n - 1));
    const st = plas.scen && plas.sim.rounds[r] ? plas.scen.stages[plas.sim.rounds[r].stage] : null;
    ro.textContent = n ? `Round ${Math.min(plas.round + 1, n)} of ${n}${plas.streaming ? '+' : ''}${st ? ' · ' + st.label : ''}` : 'Waiting for the first stage…';
  }
  const list = plasEl('plas-stages');
  if (list) {
    const cur = plasCurrentStage();
    list.querySelectorAll('li[data-s]').forEach((li) => li.classList.toggle('active', parseInt(li.dataset.s, 10) === cur));
  }
}

/** The learning curve: P per round, a dot at the current round, stage ticks, moons on sleep stages, ghost line. */
function plasDrawChart() {
  const cv = plasEl('plas-chart');
  if (!cv || !cv.getContext || !plas.sim) return;
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const w = Math.max(120, cv.clientWidth || 280), h = 96;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const rounds = plas.sim.rounds;
  const n = Math.max(rounds.length, 2);
  const padL = 8, padR = 10, padT = 12, padB = 10;
  const X = (i) => padL + (w - padL - padR) * ((i + 1) / n);
  const Y = (p) => padT + (h - padT - padB) * (1 - p);
  // grid
  g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1;
  for (const p of [0, 0.5, 1]) { g.beginPath(); g.moveTo(padL, Y(p)); g.lineTo(w - padR, Y(p)); g.stroke(); }
  // stage ticks and moons
  let prevStage = -1;
  rounds.forEach((r, i) => {
    if (r.stage !== prevStage) {
      prevStage = r.stage;
      const x = X(i) - (w - padL - padR) / n / 2;
      g.strokeStyle = 'rgba(255,255,255,0.10)'; g.beginPath(); g.moveTo(x, padT - 6); g.lineTo(x, h - padB); g.stroke();
      if (plas.scen && plas.scen.stages[r.stage] && plas.scen.stages[r.stage].sleep) {
        g.fillStyle = 'rgba(200,190,255,0.75)'; g.font = '10px sans-serif'; g.fillText('☾', x + 3, padT + 1);
      }
    }
  });
  const line = (pts, color, width, dash) => {
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash || []);
    g.beginPath(); g.moveTo(padL, Y(0));
    pts.forEach((p, i) => g.lineTo(X(i), Y(p)));
    g.stroke(); g.setLineDash([]);
  };
  if (plas.ghost && plas.ghost.rounds.length) line(plas.ghost.rounds.map((r) => r.P), 'rgba(185,192,212,0.45)', 1.2, [4, 3]);
  line(rounds.map((r) => r.P), 'rgba(236,143,208,0.28)', 1.5);
  const played = Math.min(rounds.length, plas.round + (plas.learned ? 1 : 0));
  if (played > 0) line(rounds.slice(0, played).map((r) => r.P), '#ec8fd0', 2.2);
  const cur = Math.min(Math.max(0, played - 1), rounds.length - 1);
  if (rounds[cur] && played > 0) {
    g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(X(cur), Y(rounds[cur].P), 3.6, 0, Math.PI * 2); g.fill();
  }
}

function plasRenderDetails() {
  const body = plasEl('plas-details-body');
  if (!body || !plas.scen) return;
  const app = plas.app || {};
  const mods = app.modulators || {};
  const da = typeof mods.dopamine === 'number' ? mods.dopamine : 0.25;
  const co = typeof mods.cortisol === 'number' ? mods.cortisol : 0.2;
  const les = plasLesions();
  const fin = plas.sim ? plas.sim.final : [];
  const rows = plas.scen.links.map((l, k) => {
    const mechs = [];
    for (const s of plas.scen.stages) for (const c of s.changes) if (c.link === l.id && mechs.indexOf(c.mech) < 0) mechs.push(c.mech);
    const now = plas.sim && plas.sim.rounds.length ? plasStartWeights(plas.round + (plas.learned ? 1 : 0))[k] : l.w0;
    return `<tr><td>${plasEsc(plasShort(l.from))} → ${plasEsc(plasShort(l.to))}${l.blocked ? ' <span class="badge danger">blocked</span>' : ''}
      <div class="muted">${plasEsc(l.role)}</div></td>
      <td class="mono">${l.w0.toFixed(2)} → ${(typeof now === 'number' ? now : l.w0).toFixed(2)}<div class="muted">end ${(typeof fin[k] === 'number' ? fin[k] : l.w0).toFixed(2)}</div></td>
      <td>${mechs.map(plasMechPill).join(' ')}</td></tr>`;
  }).join('');
  const d = plas.scen.dropped || {};
  const ign = [];
  if (d.region_ids) ign.push(d.region_ids + ' unknown region' + (d.region_ids === 1 ? '' : 's'));
  if (d.lines) ign.push(d.lines + ' unusable line' + (d.lines === 1 ? '' : 's'));
  if (d.links) ign.push(d.links + ' unusable link' + (d.links === 1 ? '' : 's'));
  if (d.changes) ign.push(d.changes + ' unusable change' + (d.changes === 1 ? '' : 's'));
  if (d.stages) ign.push(d.stages + ' empty stage' + (d.stages === 1 ? '' : 's'));
  if (d.capped) ign.push(d.capped + ' over the size limit');
  if (d.coerced) ign.push(d.coerced + ' direction' + (d.coerced === 1 ? '' : 's') + ' corrected to match the mechanism');
  const meta = plas.meta || {};
  body.innerHTML = `
    <h3>What if</h3>
    <div class="slider-row"><span class="label">Dopamine <span class="badge low">direction only</span></span><span class="value" id="plas-da-v">${da.toFixed(2)}</span>
      <input type="range" id="plas-da" min="0" max="1" step="0.01" value="${da}"></div>
    <div class="slider-row"><span class="label">Stress (cortisol) <span class="badge low">direction only</span></span><span class="value" id="plas-co-v">${co.toFixed(2)}</span>
      <input type="range" id="plas-co" min="0" max="1" step="0.01" value="${co}"></div>
    <p class="muted">Re-runs the app’s model instantly; nothing is sent to the language model.</p>
    <p class="muted">${les.length ? 'Lesions from Atlas: ' + plasEsc(les.map(plasShort).join(', ')) + '.' : 'No lesions.'} <a href="#" id="plas-to-atlas">Edit in Atlas</a></p>
    <h3>Connections</h3>
    <table class="plas-table"><thead><tr><th>Link</th><th>Weight</th><th>How</th></tr></thead><tbody>${rows}</tbody></table>
    ${plas.scen.rationale ? `<h3>Why these regions</h3><p class="sc-rationale">${plasEsc(plas.scen.rationale)}</p>` : ''}
    <p class="muted">${meta.source === 'llm' ? 'Model: <span class="mono">' + plasEsc(meta.model || '') + '</span> · confidence ' + (typeof plas.scen.confidence === 'number' ? plas.scen.confidence.toFixed(2) : '—') : 'Built-in template'}${ign.length ? ' · Ignored: ' + plasEsc(ign.join(', ')) : ''}</p>
    ${plas.scen.screened && plas.scen.screened.flagged ? '<div class="note">Some wording reads like medical advice. It isn’t; this is a teaching sketch.</div>' : ''}`;
  const onSlider = (id, key, vid) => plasOn(plasEl(id), 'input', (e) => {
    const v = parseFloat(e.target.value);
    if (!plas.app.modulators) plas.app.modulators = {};
    plas.app.modulators[key] = v;
    const ve = plasEl(vid); if (ve) ve.textContent = v.toFixed(2);
    plasResim(true);
  });
  onSlider('plas-da', 'dopamine', 'plas-da-v');
  onSlider('plas-co', 'cortisol', 'plas-co-v');
  plasOn(plasEl('plas-to-atlas'), 'click', (e) => { e.preventDefault(); if (window.switchMode) window.switchMode('atlas'); });
}

/** Update the numbers in the link table without rebuilding the sliders. */
function plasRefreshTable() {
  const d = plasEl('plas-details');
  if (!d || !d.open) return;
  const da = plasEl('plas-da'), co = plasEl('plas-co');
  if (da && typeof document !== 'undefined' && (document.activeElement === da || document.activeElement === co)) return;
  plasRenderDetails();
}

/* ---------- simulation + playback ---------- */

function plasModsDiffer() {
  const m = (plas.app && plas.app.modulators) || {};
  return Math.abs((m.dopamine == null ? 0.25 : m.dopamine) - PLAS_BASE_MODS.dopamine) > 1e-6
    || Math.abs((m.cortisol == null ? 0.2 : m.cortisol) - PLAS_BASE_MODS.cortisol) > 1e-6;
}

function plasResim(keepPose) {
  if (!plas.scen) { plas.sim = plas.ghost = null; return; }
  const ctx = { lesions: plasLesions(), modulators: (plas.app && plas.app.modulators) || {} };
  plas.sim = plmSimulate(plas.scen, ctx);
  plas.ghost = (ctx.lesions.length || plasModsDiffer()) ? plmSimulate(plas.scen, { lesions: [], modulators: PLAS_BASE_MODS }) : null;
  if (keepPose) {
    const w = plasStartWeights(plas.round + (plas.learned ? 1 : 0));
    w.forEach((x, k) => plvSetWeight(k, x, 'instant'));
  }
  plasDrawChart();
  plasPaintTransport();
}

/** Weights at the START of round i (i = rounds.length → final). */
function plasStartWeights(i) {
  if (!plas.sim || !plas.scen) return [];
  if (i <= 0 || !plas.sim.rounds.length) return plas.scen.links.map((l) => l.w0);
  const r = plas.sim.rounds[Math.min(i, plas.sim.rounds.length) - 1];
  return r ? r.weights.slice() : plas.scen.links.map((l) => l.w0);
}

function plasSeek(i) {
  if (!plas.sim) return;
  const n = plas.sim.rounds.length;
  const target = Math.max(0, Math.min(i, n));
  if (plvCloseupActive()) plvCloseupAbort();
  plas.round = target; plas.rt = 0; plas.begun = false; plas.learned = false; plas.ringed = false;
  plas.finished = false;
  plasStartWeights(target).forEach((x, k) => plvSetWeight(k, x, 'instant'));
  plasPaintTransport();
  plasDrawChart();
}

function plasSeekStage(s) {
  if (!plas.sim) return;
  const i = plas.sim.rounds.findIndex((r) => r.stage === s);
  if (i >= 0) { plas.closeSeen.delete(s); plasSeek(i); plas.playing = true; plasPaintTransport(); }
}

function plasTogglePlay() {
  if (!plas.sim) return;
  if (!plas.playing && plas.round >= plas.sim.rounds.length && !plas.streaming) { plas.closeSeen.clear(); plasSeek(0); }
  plas.playing = !plas.playing;
  if (plas.app && plas.app.scene) plas.app.scene.setIdleRotate(!plas.playing && !plasReducedMotion() ? true : false);
  plasPaintTransport();
}

/** Region glow for one stage's links. */
function plasHighlight(stageIdx, level) {
  const sc = plas.app && plas.app.scene;
  if (!sc) return;
  sc.clearHighlights();
  const st = plas.scen && plas.scen.stages[stageIdx];
  if (!st) return;
  const ids = new Set();
  for (const c of st.changes) { const l = plas.scen.links.find((x) => x.id === c.link); if (l) { ids.add(l.from); ids.add(l.to); } }
  for (const id of ids) if (!plas.app.lesions.has(id)) sc.highlight(id, 0.15 + 0.3 * level, PLAS_ACCENT);
}

function plasActivateStage(stageIdx) {
  plvSetAllActivity(0.12);
  const st = plas.scen && plas.scen.stages[stageIdx];
  if (!st) return;
  for (const c of st.changes) { const k = plas.linkK.get(c.link); if (k !== undefined) plvSetActivity(k, 1); }
}

function plasBeginRound() {
  const r = plas.sim.rounds[plas.round];
  plas.begun = true; plas.learned = false; plas.ringed = false;
  plasStartWeights(plas.round).forEach((x, k) => plvSetWeight(k, x, 'instant'));
  plasActivateStage(r.stage);
  plasHighlight(r.stage, 0.6);
  plasPaintTransport();
  plasCaption(r);
  if (r.repeat === 0 && plas.lastStageShown !== r.stage) { plas.lastStageShown = r.stage; plasExplainStage(r.stage, r); }
}

function plasLearnMoment() {
  const r = plas.sim.rounds[plas.round];
  plas.learned = true;
  const start = plasStartWeights(plas.round);
  for (const c of r.changes) {
    const k = c.k;
    const l = plas.scen.links[k];
    const pk = l ? plas.linkK.get(l.id) : undefined;
    if (pk === undefined) continue;
    const dw = r.weights[k] - start[k];
    if (c.g <= 0.02 || Math.abs(dw) < 1e-5) { plvSweep(pk, true); continue; }
    if (c.dir === 'up') { plvSweep(pk, false); plvSetWeight(pk, r.weights[k], 'up'); }
    else { plvSetWeight(pk, r.weights[k], 'down'); plvShed(pk); }
  }
  plasDrawChart();
  plasRefreshTable();
}

function plasRingMoment() {
  const r = plas.sim.rounds[plas.round];
  plas.ringed = true;
  const seen = new Set();
  for (const c of r.changes) {
    const l = plas.scen.links[c.k];
    if (!l || seen.has(l.to)) continue;
    seen.add(l.to);
    if (c.g > 0.02) plvRing(l.to, c.dir);
  }
}

function plasUpdate(dt) {
  plvUpdate(dt);
  if (!plas.sim || !plas.scen) return;
  if (plvCloseupActive()) return;          // the round clock waits while the magnifier is open
  if (!plas.playing) return;
  const n = plas.sim.rounds.length;
  if (plas.round >= n) {
    if (plas.streaming) {
      if (!plas.waiting) { plas.waiting = true; plvSetAllActivity(0.18); plasCaption(null, n ? 'Waiting for the next stage…' : 'Waiting for the first stage…'); }
      return;
    }
    if (!plas.finished) plasFinish();
    return;
  }
  plas.waiting = false;
  if (!plas.begun) plasBeginRound();
  plas.rt += dt * plas.speed;
  if (!plas.learned && plas.rt >= PLAS_LEARN_AT) {
    // first round of each stage: zoom into one synapse right at the learning moment, then come back
    // out and let the whole link change (the round clock waits while the lens is open)
    const r = plas.sim.rounds[plas.round];
    if (plas.closeAuto && r.repeat === 0 && !plas.closeSeen.has(r.stage)) {
      plas.closeSeen.add(r.stage);
      plas.rt = PLAS_LEARN_AT;
      if (plasCloseup(plas.round)) return;
    }
    plasLearnMoment();
  }
  if (!plas.ringed && plas.rt >= PLAS_RING_AT) plasRingMoment();
  if (plas.rt >= PLAS_ROUND) {
    plas.round++; plas.rt = 0; plas.begun = false; plas.learned = false; plas.ringed = false;
    plasPaintTransport();
  }
}

function plasFinish() {
  plas.finished = true;
  plas.playing = false;
  plasStartWeights(plas.sim.rounds.length).forEach((x, k) => plvSetWeight(k, x, 'instant'));
  plvSetAllActivity(0.25);
  if (plas.app && plas.app.scene) { plas.app.scene.clearHighlights(); if (!plasReducedMotion()) plas.app.scene.setIdleRotate(true); }
  plasCaption(null);
  plasPaintTransport();
  plasDrawChart();
  plasRefreshTable();
  plasExplainFinished();
}

/* ---------- close-up ---------- */

function plasCloseup(roundIdx, viaLinkK) {
  if (!plas.sim || !plas.scen || !plas.sim.rounds.length) return false;
  const r = plas.sim.rounds[Math.min(roundIdx, plas.sim.rounds.length - 1)];
  let k, change = null, wBefore, wAfter, gate = 1, dir = 'none', mech = 'none';
  const start = plasStartWeights(r ? Math.min(roundIdx, plas.sim.rounds.length - 1) : 0);
  if (viaLinkK !== undefined) {
    k = viaLinkK;
    change = r ? r.changes.find((c) => c.k === k) : null;
  } else if (r && r.changes.length) { change = r.changes[0]; k = change.k; }
  if (k === undefined || !plas.scen.links[k]) return false;
  const now = start[k];
  if (change) { wBefore = now; wAfter = r.weights[k]; gate = change.g; dir = change.dir; mech = change.mech; }
  else { wBefore = wAfter = now; }
  const link = plas.scen.links[k];
  const ok = plvCloseupStart({
    regionId: link.to, wBefore, wAfter, dir, mech, gate,
    onDone: () => { plasCaptionCloseup(false); if (plas.sim && plas.sim.rounds[plas.round]) plasExplainStage(plas.sim.rounds[plas.round].stage, plas.sim.rounds[plas.round]); },
  });
  if (ok) { plasCaptionCloseup(true, link, change); plasExplainCloseup(link, change); }
  return ok;
}

/* ---------- caption chip ---------- */

function plasEnsureCaption() {
  if (plas.caption || typeof document === 'undefined') return plas.caption;
  const el = document.createElement('div');
  el.id = 'plas-caption';
  el.className = 'glass plas-caption';
  el.hidden = true;
  (document.getElementById('app') || document.body).appendChild(el);
  plas.caption = el;
  plasOn(el, 'click', (e) => { const b = e.target.closest ? e.target.closest('#plas-back') : null; if (b) plvCloseupSkip(); });
  return el;
}

function plasCaption(r, text) {
  const el = plasEnsureCaption();
  if (!el) return;
  if (!r && !text) { el.hidden = true; return; }
  el.hidden = false;
  if (text) { el.innerHTML = `<span class="plas-cap-text">${plasEsc(text)}</span>`; return; }
  const st = plas.scen.stages[r.stage];
  const blocked = r.changes.filter((c) => c.g <= 0.02);
  let why = '';
  if (blocked.length) {
    const c = blocked[0];
    const l = plas.scen.links[c.k];
    const les = l ? [l.from, l.to].filter((id) => plas.app.lesions.has(id)) : [];
    if (les.length) why = 'Blocked: ' + plasShort(les[0]) + ' is lesioned';
    else if (c.mech === 'dopamine_gated') why = 'No dopamine signal: the change does not stick';
    else if (c.mech === 'replay_consolidation') why = 'Blocked: replay needs the hippocampus';
  }
  const mechs = [];
  for (const c of st.changes) if (mechs.indexOf(c.mech) < 0) mechs.push(c.mech);
  el.innerHTML = `<span class="plas-cap-label">${plasEsc(st.label)}</span>${mechs.map(plasMechPill).join('')}
    ${why ? `<span class="plas-cap-why">${plasEsc(why)}</span>` : ''}`;
}

function plasCaptionCloseup(on, link, change) {
  const el = plasEnsureCaption();
  if (!el) return;
  if (!on) { el.hidden = true; return; }
  el.hidden = false;
  const tagged = change && change.g <= 0.02 && change.mech === 'dopamine_gated';
  el.innerHTML = `<span class="plas-cap-label">One synapse on ${plasEsc(plasShort(link.from))} → ${plasEsc(plasShort(link.to))}</span>
    ${change ? plasMechPill(change.mech) : ''}${tagged ? '<span class="plas-cap-why">Tagged, but no dopamine arrived, so the change fades.</span>' : ''}
    <button class="text-btn plas-back" id="plas-back" type="button">Back to brain</button>`;
}

/* ---------- explain panel ---------- */

function plasBadge() {
  const m = plas.meta || {};
  if (m.source === 'llm') return { badge: m.partial ? 'LLM-generated, not evidence · partial' : 'LLM-generated, not evidence', badgeClass: 'low' };
  const tier = m.template && PLAS_TIER_LABEL[m.template.evidence_tier];
  return { badge: 'Template' + (tier ? ' · ' + tier : ''), badgeClass: 'mid' };
}

function plasExplainIntro() {
  explain({
    title: 'Plasticity',
    badge: 'simplified model', badgeClass: 'low',
    html: `<p>Learning changes how strongly brain regions talk to each other. Type something you’re learning and watch the connections that strengthen glow brighter and carry more signals, while unused ones fade.</p>
      <p class="muted">Each new stage zooms into one synapse, and you can click a glowing region to look again.</p>
      <div class="note">The language model writes the story; this app computes every number and draws everything. Not evidence.</div>`,
  });
}

function plasExplainGenerating() {
  explain({
    title: 'Writing your story', badge: 'LLM-generated, not evidence', badgeClass: 'low',
    html: `<p>A language model is choosing the regions and the kind of learning at each step. The app does the maths and the animation itself.</p>`,
  });
}

function plasExplainStage(si, r) {
  if (!plas.scen) return;
  const st = plas.scen.stages[si];
  if (!st) return;
  const mechs = [];
  for (const c of st.changes) if (mechs.indexOf(c.mech) < 0) mechs.push(c.mech);
  const lines = mechs.map((m) => PLL_MECHS[m] ? `<p class="note">${plasEsc(PLL_MECHS[m].line)}</p>` : '').join('');
  const blockedLinks = st.changes.map((c) => plas.scen.links.find((l) => l.id === c.link)).filter((l) => l && l.blocked);
  let blocked = '';
  if (blockedLinks.length) {
    const ids = [];
    for (const l of blockedLinks) for (const id of [l.from, l.to]) if (plas.app.lesions.has(id) && ids.indexOf(id) < 0) ids.push(id);
    blocked = `<div class="note">This change needs the ${plasEsc(ids.map(plasRegionName).join(' and '))}, which ${ids.length === 1 ? 'is' : 'are'} lesioned in Atlas.${ids.indexOf('hippocampus') >= 0 ? ' Patient H.M. lost his hippocampi and could not learn new facts, but could still learn new motor skills.' : ''}</div>`;
  } else if (st.changes.some((c) => c.mech === 'replay_consolidation') && plas.app.lesions.has('hippocampus')) {
    blocked = `<div class="note">Sleep replay needs the hippocampus, which is lesioned in Atlas, so this consolidation does not happen.</div>`;
  }
  const b = plasBadge();
  explain({
    title: st.label + (blockedLinks.length ? ': blocked' : ''),
    badge: b.badge, badgeClass: b.badgeClass,
    html: `<p>${plasEsc(st.text || '')}</p>${blocked}${lines}`,
  });
}

function plasExplainCloseup(link, change) {
  const b = plasBadge();
  explain({
    title: 'One synapse, up close',
    badge: 'simplified model', badgeClass: 'low',
    html: `<p>Top: the sending terminal releases chemical messengers from small bubbles (vesicles). They cross the gap and open receptors on the receiving spine. When learning happens, the spine adds receptors and grows, so the same signal has more effect next time.</p>
      ${change && change.g <= 0.02 && change.mech === 'dopamine_gated' ? '<div class="note">Tagged, but no dopamine arrived, so the change fades: the three-factor rule.</div>' : ''}
      <p class="muted">Not to scale: the real gap is about 20 nanometres. One drawn synapse stands for many along this route. ${plasEsc(b.badge)}.</p>`,
  });
}

function plasExplainFinished() {
  if (!plas.scen) return;
  const b = plasBadge();
  const m = plas.meta || {};
  const t = m.template;
  explain({
    title: plas.scen.title || 'Your learning story',
    badge: b.badge, badgeClass: b.badgeClass,
    html: `${plas.scen.takeaway ? `<p><strong>${plasEsc(plas.scen.takeaway)}</strong></p>` : ''}
      <div class="note">What’s real and what isn’t: the app computed the weights; ${m.source === 'llm' ? 'the language model wrote the story, and nothing checks its science.' : 'the story is a hand-written template.'}</div>
      ${t ? `<p class="muted">Evidence: ${plasEsc(PLAS_TIER_LABEL[t.evidence_tier] || t.evidence_tier)}. ${plasEsc(t.tier_reason)} ${plasEsc(t.caveat)}</p>` : ''}
      ${m.partial ? '<p class="muted">Partial answer: the model stopped early, so this is what arrived.</p>' : ''}
      <p class="muted">Press Replay, or change dopamine or stress under Details.</p>`,
  });
}

/* ---------- loading a scenario ---------- */

function plasReset() {
  if (plvCloseupActive()) plvCloseupAbort();
  plvClearLinks();
  plas.linkK.clear();
  plas.closeSeen.clear();
  plas.round = 0; plas.rt = 0; plas.begun = false; plas.learned = false; plas.ringed = false;
  plas.finished = false; plas.waiting = false; plas.lastStageShown = -1;
  plas.sim = plas.ghost = null;
  plasCaption(null);
  if (plas.app && plas.app.scene) plas.app.scene.clearHighlights();
}

/** Show a complete validated scenario (template or LLM result). */
function plasLoad(scenario, meta) {
  plasAbort();
  plasReset();
  const v = scenario && scenario.links && !('dropped' in scenario) ? plasValidateTemplate(scenario) : scenario;
  plas.scen = v;
  plas.meta = meta || { source: 'local' };
  plas.streaming = false;
  for (const l of v.links) plas.linkK.set(l.id, plvAddLink(l, { reveal: true }));
  plasResim(false);
  plas.playing = true;
  if (plas.app && plas.app.scene) plas.app.scene.setIdleRotate(false);
  if (plas.meta.source === 'local') plasSetStatus('template', { text: plas.meta.note || 'Built-in template.' });
  plasRenderPlayer();
}

/** Templates are already valid, but they go through the same validator as model output. */
function plasValidateTemplate(a) {
  const v = pllValidateScenario(a, { lesions: plasLesions(), source: 'local' });
  v.title = a.title;
  return v;
}

function plasLocal(text, note) {
  const a = plxLocalPick(text);
  plasLoad(a, { source: 'local', template: a, note });
}

function plasAbort() {
  if (plas.ctl) { const c = plas.ctl; plas.ctl = null; try { c.abort(); } catch (err) { /* ignore */ } }
}

/** The sensitive gate runs first and returns before the key is read. */
function plasRefuse(kind) {
  plasAbort();
  plasReset();
  plas.scen = null;
  plasRenderPlayer();
  plasSetStatus('refused');
  const copy = SC_REFUSALS[kind] || SC_REFUSALS.medical;
  explain({ title: copy.title, html: `<p class="sc-refusal">${plasEsc(copy.body)}</p>` });
}

function plasFailNote(res) {
  if (res && res.timedOut === 'first') return 'The model didn’t answer within 12 seconds. Showing a template.';
  if (res && res.blocked) return 'Generation is blocked in this sandbox. Open the hosted version to generate. Showing a template.';
  if (res && res.status) return (res.reason || 'OpenRouter returned an error.') + ' Showing a template.';
  if (res && res.reason && /could not be used/.test(res.reason)) return 'The model’s answer could not be used. Showing a template.';
  return (res && res.reason ? res.reason + ' ' : '') + 'Showing a template.';
}

export async function plasRun(text) {
  const t = String(text == null ? '' : text).trim().slice(0, PLAS_MAX_INPUT);
  if (!t) { toast('Type something you are learning first.'); return; }
  plas.text = t;

  const sensitive = llmDetectSensitive(t);
  if (sensitive.crisis) { plasRefuse('crisis'); return; }
  if (sensitive.medical) { plasRefuse('medical'); return; }

  const key = llmStoredKey();
  if (!key) { plasLocal(t, 'Built-in template — not written for your words.'); return; }
  if (scSandboxed()) { plasLocal(t, 'Generation is blocked in this sandbox. Open the hosted version to generate. Showing a template.'); return; }

  const model = llmStoredModel();
  const lesions = plasLesions();
  plasAbort();
  plasReset();
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  plas.ctl = ctl;
  plas.scen = { ok: false, title: 'Your learning story', kind: 'other', confidence: 0.5, links: [], stages: [], takeaway: '', rationale: '', dropped: {}, screened: { flagged: false, fields: [] } };
  plas.meta = { source: 'llm', model, partial: false };
  plas.streaming = true;
  plas.playing = true;
  if (plas.app && plas.app.scene) plas.app.scene.setIdleRotate(false);
  plasSetStatus('asking', { model });
  plasRenderPlayer();
  plasExplainGenerating();

  const onEvent = (ev) => {
    if (plas.ctl !== ctl || !plas.scen) return;
    if (ev.type === 'meta') { plas.scen.title = ev.item.title; plas.scen.kind = ev.item.kind; plas.scen.confidence = ev.item.confidence; }
    else if (ev.type === 'link') {
      plas.scen.links.push(ev.item);
      plas.linkK.set(ev.item.id, plvAddLink(ev.item, { reveal: true }));
      plasResim(false);
      if (plas.status && plas.status.kind === 'asking') plasSetStatus('writing', { model, stages: 0 });
    } else if (ev.type === 'stage') {
      plas.scen.stages.push(ev.item);
      plasResim(false);
      plasAppendStageItem(plas.scen.stages.length - 1);
      plasSetStatus('writing', { model, stages: plas.scen.stages.length });
    } else if (ev.type === 'end') { plas.scen.takeaway = ev.item.takeaway; plas.scen.rationale = ev.item.rationale; }
  };

  let res;
  try {
    res = await pllStreamPlasticity(t, { key, model, lesions, signal: ctl ? ctl.signal : undefined, onEvent });
  } catch (err) {
    res = { ok: false, reason: 'Unexpected error while calling OpenRouter.' };
  }
  if (plas.ctl !== ctl) return;       // superseded by a new request, or the mode was left (Stop keeps ctl)
  plas.ctl = null;
  plas.streaming = false;

  if (res && res.ok) {
    // the final result is the authority (same validator, same order); keep the already-drawn links
    plas.scen = res;
    plas.meta = { source: 'llm', model: res.model || model, partial: !!res.partial };
    plasResim(false);
    plasRenderPlayer();
    if (res.partial) {
      plasSetStatus('note', { text: res.aborted ? 'Stopped. Showing what arrived.' : 'The answer stopped after stage ' + res.stages.length + '; showing what arrived.' });
    } else plasSetStatus('llm', { model: res.model || model });
    plas.waiting = false;
    return;
  }
  if (res && res.aborted && plas.scen && !plas.scen.stages.length) {
    plasReset(); plas.scen = null; plasRenderPlayer();
    plasSetStatus('note', { text: 'Stopped before anything arrived.' });
    plasExplainIntro();
    return;
  }
  const note = plasFailNote(res);
  plasLocal(t, note);
  plasSetStatus('note', { text: note });
}

/* ---------- drawer tab ---------- */

export function plasRegisterHowTab() {
  if (typeof registerDrawerTab !== 'function') return;
  registerDrawerTab('plasticity', 'Plasticity', `
    <p><strong>Plasticity</strong> shows how practice changes the connections between brain regions. A language model (with your own key) or a hand-written template chooses the story; this app computes every number.</p>
    <h3>Real physiology</h3>
    <ul>
      <li>Long-term potentiation and depression exist and are well studied, first in hippocampal slices (Bliss &amp; Lømo 1973).</li>
      <li>With LTP, dendritic spines enlarge and gain AMPA receptors (Matsuzaki et al. 2004). The close-up shows this receiving-side change.</li>
      <li>Dopamine neurons signal reward prediction error (Schultz et al. 1997) and gate corticostriatal plasticity: a three-factor learning rule.</li>
      <li>Cerebellar learning uses climbing-fibre error signals (Ito).</li>
      <li>The hippocampus replays recent experience during sleep (Wilson &amp; McNaughton 1994).</li>
      <li>The hippocampus is needed for new facts but not new motor skills (H.M.: Scoville &amp; Milner 1957; Milner 1962).</li>
    </ul>
    <h3>Metaphor</h3>
    <ul>
      <li>One glowing link stands for millions of synapses along a route.</li>
      <li>"Weight" is a single number; real connections change in many ways.</li>
      <li>A "round" has no real duration.</li>
      <li>The synaptic cleft is drawn about 3 million times too wide (the real gap is about 20 nm).</li>
      <li>Release probability is fixed in the drawing.</li>
    </ul>
    <h3>The rule (a textbook soft-bounded update, not fitted to data)</h3>
    <div class="eq">up:   Δw = +η · a · g · (1 − w)
down: Δw = −η · a · g · (w − 0.02)
η = 0.30 per round · a = the story's amount (0.1–1)</div>
    <p>The gate <code>g</code>: 0 if either end of the link is lesioned. LTP: 1, or 0.6 for hippocampal links when stress (cortisol) is above 0.5. LTD: 1. Dopamine-gated: dopamine ÷ 0.25, capped at 1.6 (halved if the VTA or substantia nigra is lesioned, 0 if both). Error-driven: 1 − performance (at least 0.15), so errors teach less as you improve. Sleep replay: 1 only in a sleep stage with the hippocampus intact.</p>
    <p>The learning curve is the mean progress of every changed link toward its target. It is a readout of this toy model, not a measured learning curve.</p>
    <h3>Not modelled</h3>
    <ul>
      <li>Spike timing (no STDP window), individual synapses or neurons.</li>
      <li>Forgetting between sessions (except LTD the story asks for), metaplasticity, homeostatic scaling, interference between memories.</li>
      <li>Real time constants, and noradrenaline, serotonin or acetylcholine effects.</li>
      <li>Whether a route really exists: the app only checks that the region ids are real.</li>
    </ul>
    <h3>Written by the language model vs computed by the app</h3>
    <p>The model chooses the regions, the routes, the mechanism per stage, the relative amounts and all the words. It can be wrong, and nothing checks the science. The app validates the structure, computes every weight, the curve and the lesion and dopamine effects, and draws everything.</p>`);
}

/* ---------- mode ---------- */

function plasOnKeyChange() { plasRenderPanel(); }

export const PlasticityMode = {
  id: 'plasticity',
  label: 'Plasticity',
  accent: PLAS_ACCENT,

  enter(app) {
    plas.app = app;
    plas.reduced = plasReducedMotion();
    plvInit(app.scene, { reduced: plas.reduced });
    plasRegisterHowTab();
    if (typeof scRegisterSettings === 'function') scRegisterSettings();
    if (typeof scWireSettingsOnce === 'function') scWireSettingsOnce();
    for (const id of app.lesions || []) app.scene.setLesion(id, true);
    try {
      if (typeof window !== 'undefined' && window.matchMedia) {
        plas.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        plas.mqFn = () => { plas.reduced = plas.mq.matches; plv.reduced = plas.reduced; };
        if (plas.mq.addEventListener) plas.mq.addEventListener('change', plas.mqFn);
      }
    } catch (err) { plas.mq = null; }
    if (typeof document !== 'undefined') plasOn(document, 'cg-llm-key', plasOnKeyChange, plas.docListeners);
    plasRenderPanel();
    if (plas.scen && plas.scen.stages && plas.scen.stages.length && !plas.streaming) {
      // coming back: rebuild the links against the (possibly changed) lesions and replay from the start
      const prev = plas.scen, meta = plas.meta;
      plas.scen = null;
      if (meta && meta.source === 'local' && meta.template) plasLoad(meta.template, meta);
      else {
        const lesions = new Set(plasLesions());
        prev.links.forEach((l) => { l.blocked = lesions.has(l.from) || lesions.has(l.to); });
        plasLoad(prev, meta);
      }
      plas.playing = false;
      plasPaintTransport();
      plasExplainFinished();
    } else {
      plas.scen = null; plas.streaming = false;
      plasRenderPlayer();
      plasExplainIntro();
    }
    if (plas.reduced) app.scene.setIdleRotate(false);
  },

  exit(app) {
    plasAbort();
    plas.streaming = false;
    plas.status = null;
    if (plas.mq && plas.mqFn && plas.mq.removeEventListener) plas.mq.removeEventListener('change', plas.mqFn);
    plas.mq = plas.mqFn = null;
    plasOffDoc();
    plasOffAll();
    plvDispose();
    plas.linkK.clear();
    if (plas.caption && plas.caption.parentNode) plas.caption.parentNode.removeChild(plas.caption);
    plas.caption = null;
    hoverLabel(null);
    const sc = app && app.scene;
    if (sc) {
      const v = plasEl('cortex-opacity');
      sc.setCortexOpacity(v ? parseFloat(v.value) || 0.63 : 0.63);
      sc.setIdleRotate(true);
      sc.clearHighlights();
      sc.clearLesions();
    }
  },

  update(dt) { plasUpdate(dt); },

  onPick(id) {
    if (!id) return;
    if (!plas.scen || !plas.scen.links.length) { toast(plasRegionName(id) + ' — generate a story to see its connections.'); return; }
    let k = plas.scen.links.findIndex((l) => l.to === id);
    if (k < 0) k = plas.scen.links.findIndex((l) => l.from === id);
    if (k < 0) { toast(plasRegionName(id) + ' is not part of this story.'); return; }
    plasCloseup(Math.min(plas.round, Math.max(0, plas.sim.rounds.length - 1)), k);
  },

  onHover(id, app, pos) { hoverLabel(id ? plasRegionName(id) : null, pos); },

  onKey(e) {
    if (e.key === ' ' || e.code === 'Space') { if (!plas.sim) return false; plasTogglePlay(); return true; }
    if (e.key === 'ArrowRight') { plasSeek(plas.round + 1); return true; }
    if (e.key === 'ArrowLeft') { plasSeek(plas.round - 1); return true; }
    if (e.key === 'c' || e.key === 'C') {
      if (plvCloseupActive()) { plvCloseupSkip(); return true; }
      if (plas.sim && plas.sim.rounds.length) { plasCloseup(Math.min(plas.round, plas.sim.rounds.length - 1)); return true; }
      return false;
    }
    if (e.key === 'g' || e.key === 'G') { const i = plasEl('plas-input'); if (i) { i.focus(); return true; } }
    return false;
  },
};
