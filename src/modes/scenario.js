// Scenario mode (Worker B): describe a moment in plain English, get a region-by-region replay and a
// neuromodulator profile back.
//
// Two engines behind one button. With no key it is `classifyLocal()` — a keyword heuristic that is
// honest about being one. With the user's own OpenRouter key it asks a model, hardens whatever comes
// back, and falls back to the heuristic out loud on any failure. Playback borrows the Pathways
// sequencer via pwPlayExternal(); "Send to Neurons" hands the profile to nsApplyModulators().
//
// The key never leaves localStorage except in the Authorization header of the one POST to
// openrouter.ai, and that POST is the only network call this app ever makes.
import { REGIONS } from '../data/regions.js';
import { registerHowTabs } from '../data/howitworks.js';
import { classifyLocal, llmDetectSensitive, LLM_MODULATORS, LLM_BASELINE } from '../llm/classify-local.js';
import { askScenarioRecord } from '../llm/ask.js';
import { askSetContext, askMount, askRefresh } from '../ui/ask.js';
import { classifyWithOpenRouter, llmStoredKey, llmSetStoredKey, llmStoredModel, llmSetStoredModel, llmMaskKey, LLM_MODELS } from '../llm/openrouter.js';
import { PathwaysMode, pwPlayExternal, pwStopExternal } from './pathways.js';
import { PLX_PLAIN_NAMES } from '../data/plasticity-examples.js';
import { nsApplyModulators, nsSetHypothesis } from './neurons-ui.js';
import { explain, setSidePanel, registerDrawerTab, openDrawer, toast, showTimeline, hoverLabel, uiPanelDone, uiPanelHintHtml, setPanelCollapsed, uiNarrow } from '../ui/panels.js';
import { i18nT, i18nTK, i18nSettingsHtml } from '../lib/i18n.js';

const SC_ACCENT = 0xf28b74;
const SC_TIMEOUT_MS = 20000;
const SC_MAX_INPUT = 1200;
const SC_SETTINGS_TAB = 'scenario-settings';
const SC_SETTINGS_LABEL = 'Settings';   // shared by Scenario, Plasticity and Ask; opened as its own drawer view
const SC_MAX_STEPS = 6;                 // mirrors LLM_MAX_STEPS in openrouter.js, for the copy only

/** The six preset moments the first CogniGraph shipped with, brought back as one-click examples. */
const SC_PRESETS = [
  { id: 'exam', emoji: '🎓', label: 'Academic Exam Stress', text: 'Struggling to remember answers during a high-stakes final exam under extreme time pressure.' },
  { id: 'focus', emoji: '💻', label: 'Deep Focus Study Session', text: 'Engrossed in writing a complex software algorithm, completely in the zone and ignoring distractions.' },
  { id: 'creative', emoji: '🎨', label: 'Creative Brainstorming', text: 'Generating a flood of novel ideas for a new sci-fi story, jumping from concept to concept.' },
  { id: 'speaking', emoji: '🎤', label: 'Public Speaking Anxiety', text: 'Stepping onto a stage in front of a thousand people, feeling a sudden surge of stage fright.' },
  { id: 'gaming', emoji: '🎮', label: 'Competitive Gaming Focus', text: 'Playing a fast-paced multiplayer match, tracking multiple opponents and making split-second tactical decisions.' },
  { id: 'campfire', emoji: '🔥', label: 'Social Campfire', text: 'Engaging in warm, relaxed storytelling with close friends around a campfire.' },
];

/** Chips shown before "More examples". */
const SC_CHIPS_VISIBLE = 3;

/**
 * Text that describes practice over time rather than one moment. Scenario still runs it; a hint
 * points at Plasticity, which is the mode that shows connections changing.
 */
export const SC_LEARNING_HINT_RE = /\b(learn(?:ing|ed|s)?|practi[cs](?:e|ed|es|ing)|stud(?:y|ying|ied)|train(?:ing|ed)?|every day|each day|daily|weeks?|months?|habits?|getting better|improv(?:e|ing))\b/i;

const SC_MOD_LABELS = {
  dopamine: 'Dopamine', acetylcholine: 'Acetylcholine', noradrenaline: 'Noradrenaline',
  serotonin: 'Serotonin', gaba: 'GABA tone', cortisol: 'Cortisol / stress',
};

const SC_CAVEATS = 'Assembled for one typed sentence, not measured. Treat the order as a sketch and any '
  + 'millisecond value as borrowed from lab group averages.';

const sc = {
  app: null,
  result: null,       // last ScenarioResult shown
  lastText: '',
  note: '',           // the line under the result explaining how it was produced
  status: null,       // {kind, model, reason}
  ctl: null,          // AbortController of the in-flight request
  timer: 0,
  replaying: false,
  listeners: [],
  wired: false,       // settings delegation is installed once and left in place
};

/* ---------- small helpers ---------- */

function scEl(id) { return document.getElementById(id); }

/** Quotes are escaped too: LLM text lands in `title="…"` attributes, where a bare " would break out. */
function scEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function scOn(el, type, fn) {
  if (!el) return;
  el.addEventListener(type, fn);
  sc.listeners.push({ el, type, fn });
}

function scOffAll() {
  for (const l of sc.listeners) l.el.removeEventListener(l.type, l.fn);
  sc.listeners.length = 0;
}

function scRegionName(id) {
  const r = REGIONS.find((x) => x.id === id);
  return r ? r.name : id;
}

function scShortName(id) {
  const r = REGIONS.find((x) => x.id === id);
  if (!r) return id;
  const paren = r.name.match(/\(([^()]{1,12})\)\s*$/);
  if (paren) return paren[1];
  return r.name.replace(/\s*\([^()]*\)\s*$/, '').replace(/ Cortex$/, '');
}

/** True when the page is running inside a sandbox we already know blocks outbound fetch. */
export function scSandboxed() {
  try {
    if (typeof location === 'undefined' || !location) return false;
    const h = String(location.hostname || '');
    return h === 'claude.ai' || h.endsWith('.claude.ai') || h.endsWith('claudeusercontent.com');
  } catch (err) { return false; }
}

/* ---------- side panel ---------- */

function scRenderPanel() {
  const chip = (p) => `
    <button class="sc-chip" type="button" data-preset="${scEsc(p.id)}" title="${scEsc(p.text)}">
      <span class="sc-chip-emoji" aria-hidden="true">${p.emoji}</span>${scEsc(p.label)}
    </button>`;
  const first = SC_PRESETS.slice(0, SC_CHIPS_VISIBLE).map(chip).join('');
  const rest = SC_PRESETS.slice(SC_CHIPS_VISIBLE).map(chip).join('');

  const body = setSidePanel(`
    <div class="panel-title">Scenario: a moment</div>
    <textarea id="sc-input" class="search sc-input" rows="3" maxlength="${SC_MAX_INPUT}"
      aria-label="Describe a moment"
      placeholder="e.g. I walked into the exam and my mind went blank."></textarea>
    <div class="sc-runrow">
      <button class="text-btn primary" id="sc-run" type="button">Run</button>
      <span class="sc-hint mono">⌘/Ctrl + ↵</span>
    </div>
    <div class="sc-learn-hint" id="sc-learn-hint" hidden>This sounds like learning over time. Plasticity shows how
      connections change with practice. <a href="#" id="sc-hint-go">Try Plasticity →</a></div>
    <div class="sc-status" id="sc-status"></div>

    <h3>Examples</h3>
    <div class="sc-chips">${first}</div>
    <details class="sc-more-ex"><summary>More examples</summary><div class="sc-chips">${rest}</div></details>
    <p class="cross-link">Practice over days, not one moment? <a href="#" id="sc-to-learning">Try Plasticity →</a></p>`);

  const input = scEl('sc-input');
  if (input) {
    input.value = sc.lastText || '';
    scOn(input, 'keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'Enter' || e.key === 'NumpadEnter')) {
        e.preventDefault();
        scRun(input.value);
      }
      e.stopPropagation();   // 1-4 and space belong to the textarea while it has focus
    });
    scOn(input, 'input', () => scPaintLearningHint(input.value));
  }
  scOn(scEl('sc-run'), 'click', () => scRun(scEl('sc-input') ? scEl('sc-input').value : ''));
  const toLearning = (e) => { e.preventDefault(); scSendToLearning(); };
  scOn(scEl('sc-to-learning'), 'click', toLearning);
  scOn(scEl('sc-hint-go'), 'click', toLearning);
  scOn(scEl('sc-status'), 'click', (e) => {
    if (e.target && e.target.closest && e.target.closest('.sc-connect')) { e.preventDefault(); scOpenSettings(); }
  });
  body.querySelectorAll('.sc-chip').forEach((el) => {
    scOn(el, 'click', () => {
      const p = SC_PRESETS.find((x) => x.id === el.dataset.preset);
      if (!p) return;
      const box = scEl('sc-input');
      if (box) box.value = p.text;
      sc.lastText = p.text;
      scPaintLearningHint(p.text);
      scRun(p.text);
    });
  });

  scPaintStatus();
  scPaintLearningHint(sc.lastText);
}

/** Show the "this sounds like learning" hint under Run. It never blocks a run. */
function scPaintLearningHint(text) {
  const el = scEl('sc-learn-hint');
  if (el) el.hidden = !SC_LEARNING_HINT_RE.test(String(text || ''));
}

/** Go to Plasticity, carrying whatever is typed into its "write your own" box when there is one. */
function scSendToLearning() {
  const box = scEl('sc-input');
  const t = box ? box.value.trim() : '';
  if (typeof window !== 'undefined' && window.switchMode) window.switchMode('plasticity');
  if (t && typeof plasPrefill === 'function') plasPrefill(t);
}

/** The one line under the Run button that always says which engine produced (or will produce) a result. */
function scPaintStatus() {
  const el = scEl('sc-status');
  const key = llmStoredKey();
  const model = llmStoredModel();
  if (!el) return;

  const st = sc.status || { kind: key ? 'ready-llm' : 'ready-local' };
  const model_ = st.model || model;
  const connect = `<a href="#" class="sc-connect">Connect AI</a>`;
  if (st.kind === 'running') {
    el.className = 'sc-status sc-running';
    el.innerHTML = `<span class="sc-spinner" aria-hidden="true"></span>Asking <span class="mono">${scEsc(model_)}</span>… <span class="muted">up to 20 s</span>`;
    return;
  }
  if (st.kind === 'llm') {
    el.className = 'sc-status sc-ok';
    el.innerHTML = `<span class="sc-dot"></span>AI · <span class="mono">${scEsc(model_)}</span>`;
    return;
  }
  if (st.kind === 'fallback') {
    el.className = 'sc-status sc-warn';
    el.innerHTML = `<span class="sc-dot"></span>Built-in rules — the AI call did not go through. <span class="muted">${scEsc(st.reason || '')}</span>`;
    return;
  }
  if (st.kind === 'not-run') {
    el.className = 'sc-status sc-warn';
    el.innerHTML = `<span class="sc-dot"></span>Not run. <span class="muted">Nothing was sent anywhere.</span>`;
    return;
  }
  if (st.kind === 'ready-llm') {
    el.className = 'sc-status';
    el.innerHTML = `<span class="sc-dot sc-dot-on"></span>AI · <span class="mono">${scEsc(model_)}</span> <span class="muted">writes a fresh sequence</span>`;
    return;
  }
  // 'local' and 'ready-local': the keyword rules, which need nothing
  el.className = 'sc-status';
  el.innerHTML = `<span class="sc-dot"></span>Built-in rules (no AI) · ${connect}`;
}

function scSetStatus(kind, extra) {
  sc.status = Object.assign({ kind }, extra || {});
  scPaintStatus();
}

/* ---------- result card ---------- */

/** One closed disclosure, so the detail is reachable without being on screen by default. */
function scFold(summary, inner) {
  return `<details class="more"><summary>${scEsc(summary)}</summary>${inner}</details>`;
}

function scBars(profile) {
  return `<div class="sc-bars">` + LLM_MODULATORS.map((k) => {
    const v = typeof profile[k] === 'number' ? profile[k] : LLM_BASELINE[k];
    const base = LLM_BASELINE[k];
    const above = v >= base;
    return `<div class="sc-bar${above ? '' : ' sc-bar-down'}">
      <span class="sc-bar-name">${scEsc(SC_MOD_LABELS[k] || k)}</span>
      <span class="sc-bar-track"><i style="width:${Math.round(v * 100)}%"></i><b style="left:${Math.round(base * 100)}%"></b></span>
      <span class="sc-bar-val mono">${v.toFixed(2)}</span>
    </div>`;
  }).join('') + `</div>`;
}

/** First sentence only. The rest of a long step stays on the element as a tooltip, not on screen. */
function scFirstSentence(text) {
  const t = String(text || '').trim();
  const m = t.match(/^[\s\S]*?[.!?](?=\s|$)/);
  const first = m ? m[0].trim() : t;
  return (first.length >= 20 || !t) ? first : t;
}

/**
 * One line per broken step, in the step's own row. The step is kept, not removed: a sequence with a
 * hole in it is the honest picture of what a lesion does to a story, and deleting the step would show
 * a chain that still works.
 */
function scBrokenHtml(s) {
  const ids = Array.isArray(s.broken_ids) ? s.broken_ids : [];
  if (!s.broken || !ids.length) return '';
  const names = ids.map(scPlainName).join(' and ');
  const verb = ids.length === 1 ? 'is' : 'are';
  return `<span class="sc-step-broken">Broken: ${scEsc(names)} ${verb} switched off in Atlas</span>`;
}

/** Everyday region name first ("Memory hub"), the same words Pathways and Plasticity use. */
function scPlainName(id) { return (typeof PLX_PLAIN_NAMES !== 'undefined' && PLX_PLAIN_NAMES[id]) || scShortName(id); }

function scStepsHtml(result) {
  return `<ol class="sc-steps" id="sc-steps">` + result.steps.map((s, i) => {
    const names = s.region_ids.map(scPlainName).join(' + ');
    // seconds, the unit Pathways uses on its cards; the exact milliseconds stay in Pathways' "More"
    const ms = (typeof s.approx_ms === 'number') ? '~' + parseFloat((s.approx_ms / 1000).toFixed(s.approx_ms < 1000 ? 2 : 1)) + ' s' : 'order only';
    const what = s.plain || scFirstSentence(s.what_happens);
    const full = [s.region_ids.map(scShortName).join(' + '), s.what_happens, s.why_it_matters].filter(Boolean).join('\n\n');
    return `<li data-i="${i}"${i === 0 ? ' class="active"' : ''}${s.broken ? ' data-broken="1"' : ''} title="${scEsc(full)}" role="button" tabindex="0">
      <span class="sc-step-head">
        <span class="sc-step-n mono">${i + 1}</span>
        <span class="sc-step-regions">${scEsc(names)}</span>
        <span class="sc-step-ms mono">${scEsc(ms)}</span>
      </span>
      ${scBrokenHtml(s)}
      <span class="sc-step-what">${scEsc(what)}</span>
    </li>`;
  }).join('') + `</ol>`;
}

/** The one-line summary above the list when the Atlas has regions switched off. */
function scLesionNoteHtml(result) {
  const ids = Array.isArray(result.lesioned) ? result.lesioned : [];
  if (!ids.length) return '';
  const n = result.steps.filter((s) => s.broken).length;
  return `<div class="note sc-lesion-note">${n === 1 ? 'One step goes' : n + ' steps go'} through
    ${scEsc(ids.map(scPlainName).join(', '))}, switched off in Atlas. Those steps stay in the list, marked
    as broken. The brain-chemistry line is not adjusted, because nothing here models that.</div>`;
}

/**
 * A replay owns the timeline, the highlights and the onPick routing, and all three point at the
 * pathway that was playing. Anything that replaces the result must stop it first, or the timeline
 * keeps scrubbing the previous scenario while the card shows a new one.
 */
function scStopReplay() {
  if (!sc.replaying) return;
  pwStopExternal();
  sc.replaying = false;
}

/**
 * What the hardening layer changed, said precisely. Hitting the six-step cap is this app's rule and
 * nothing is wrong with the reply; a malformed step is the model's fault. The old copy called both
 * "unusable", which read as if the model had failed whenever a long answer came back.
 */
function scDroppedHtml(d) {
  if (!d) return '';
  const parts = [];
  if (d.region_ids) parts.push('removed ' + d.region_ids + ' unrecognised region id' + (d.region_ids === 1 ? '' : 's'));
  if (d.capped) parts.push('kept the first ' + SC_MAX_STEPS + ' steps');
  if (d.malformed) parts.push('removed ' + d.malformed + ' malformed step' + (d.malformed === 1 ? '' : 's'));
  if (!parts.length) return '';
  const list = parts.length === 1 ? parts[0]
    : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  return `<p class="muted">Hardening ${scEsc(list)} from the model's reply.</p>`;
}

function scShowResult(result, note) {
  scStopReplay();
  sc.result = result;
  if (typeof note === 'string') sc.note = note;
  const llm = result.source === 'llm';
  const conf = typeof result.confidence === 'number' ? result.confidence.toFixed(2) : '—';
  const intensity = typeof result.intensity === 'number' ? result.intensity.toFixed(2) : '—';
  const meta = [
    llm ? 'AI via OpenRouter' : 'Built-in rules',
    result.model ? result.model : null,
    'confidence ' + conf,
    'intensity ' + intensity,
  ].filter(Boolean).map(scEsc).join(' · ');
  const dropped = scDroppedHtml(result.dropped);
  const screened = (result.screened && result.screened.flagged)
    ? `<div class="note">The wording drifted toward diagnosis or advice. Read it as a story about
       mechanisms only.</div>`
    : '';
  // Without AI the rules reuse one of the eight built-in pathways. Say so in the title, so the result
  // never passes for something written for this sentence.
  const title = (!llm && result.pathway_id && result.title) ? 'The closest moment we know: ' + result.title
    : (result.title || 'Your scenario');

  explain({
    title,
    badge: llm ? 'Written by an AI, not evidence' : 'Built-in rules, not evidence',
    badgeClass: 'low',
    html: `
      ${sc.lastText ? `<p class="sc-quote">${scEsc(sc.lastText)}</p>` : ''}
      ${scLesionNoteHtml(result)}
      ${scStepsHtml(result)}
      <div class="explain-actions" id="sc-replay-row">
        <button class="text-btn primary" id="sc-replay" type="button">Play it on the brain</button>
      </div>
      <p class="sc-chem">${scEsc(scChemLine(result.neuromodulators))}</p>
      ${screened}
      <div class="note">${llm
        ? 'An AI wrote this: a plausible story, not a reading of anyone\'s brain. Only the region names were checked.'
        : 'Keyword matching, not understanding: it picked the nearest of the eight built-in moments. With your own AI key (Settings) you get a sequence written for your sentence.'}</div>
      <details class="more">
        <summary>More: brain chemistry, reasoning, Neurons</summary>
        <p class="more-h">Brain chemistry (neuromodulators)</p>
        ${scBars(result.neuromodulators)}
        <p class="muted sc-bar-legend">Past the tick = more in play than usual, not a dose.</p>
        <p class="more-h">Why these regions</p>
        <p class="sc-rationale">${scEsc(result.rationale || '(no rationale returned)')}</p>
        ${sc.note ? `<p class="muted">${scEsc(sc.note)}</p>` : ''}
        ${dropped}
        <p class="muted sc-meta">${meta}</p>
        <p><button class="text-btn" id="sc-neurons" type="button">Send these chemicals to Neurons</button></p>
      </details>`,
  });

  if (typeof askSetContext === 'function') {
    askSetContext({ label: result.title || 'This scenario', records: [askScenarioRecord(result)].filter(Boolean) });
  }

  // the row is re-drawn on every step, so its buttons are delegated
  scOn(scEl('sc-replay-row'), 'click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    if (b.id === 'sc-replay') scReplay(false);
    else if (b.id === 'sc-step-next') scStep(1);
    else if (b.id === 'sc-step-back') scStep(-1);
    else if (b.id === 'sc-autoplay') scReplay(true);
  });
  scOn(scEl('sc-neurons'), 'click', scToNeurons);
  // Only the open step shows its sentence, so the list stays a list; clicking another one opens it.
  const list = scEl('sc-steps');
  if (list) {
    const pick = (el) => { const i = parseInt(el.dataset.i, 10); if (isFinite(i)) scMarkStep(i); };
    scOn(list, 'click', (e) => { const li = e.target.closest ? e.target.closest('li[data-i]') : null; if (li) pick(li); });
    scOn(list, 'keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const li = e.target.closest ? e.target.closest('li[data-i]') : null;
      if (li) { e.preventDefault(); pick(li); }
    });
  }
}

/** Everyday names for the six neuromodulators, used in the one-line chemistry summary. */
const SC_MOD_PLAIN = {
  dopamine: 'reward signal', acetylcholine: 'focus signal', noradrenaline: 'alertness signal',
  serotonin: 'mood signal', gaba: 'calming signal', cortisol: 'stress hormone',
};

/**
 * One plain line instead of six bars: the (at most two) chemicals that moved furthest from their resting
 * level, and which way. The bars and the numbers stay under "More".
 */
export function scChemLine(profile) {
  const moved = LLM_MODULATORS.map((k) => {
    const v = profile && typeof profile[k] === 'number' ? profile[k] : LLM_BASELINE[k];
    return { k, d: v - LLM_BASELINE[k] };
  }).filter((x) => Math.abs(x.d) >= 0.05).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 2);
  if (!moved.length) return 'Brain chemistry: close to its usual level.';
  return 'Brain chemistry: ' + moved.map((x) => SC_MOD_PLAIN[x.k] + (x.d > 0 ? ' higher' : ' lower') + ' than usual').join(', ') + '.';
}

function scIntro() {
  explain({
    title: 'What happens in my brain in this moment?',
    badge: 'a plausible story, not evidence',
    badgeClass: 'low',
    html: `
      <p class="pw-lede">Type a moment, or pick an example. You get the parts of the brain that join in, in
      order, and can play them on the brain at your own pace.</p>
      <button class="text-btn primary" type="button" data-open-panel>Type a moment or pick an example</button>
      ${uiPanelHintHtml('scenario')}
      <div class="note">Not evidence. Without an AI key, built-in rules pick the closest of eight textbook
      moments; with your own key, an AI writes one for your words.</div>
      ${scFold('How each engine works', `
        <p>With no key it is a <strong>local keyword heuristic</strong>: it matches your words against the
        eight built-in pathways and a small lexicon, and tells you which words it matched.</p>
        <p>With your own OpenRouter key it asks a <strong>language model</strong>, then drops anything this
        app cannot verify: unknown region ids, out-of-range numbers, missing fields.</p>`)}`,
  });
}

/** Mark the step the replay is currently on, inside the result card. */
function scMarkStep(i) {
  const list = scEl('sc-steps');
  if (!list) return;
  list.querySelectorAll('li').forEach((el) => {
    el.classList.toggle('active', parseInt(el.dataset.i, 10) === i);
  });
}

/**
 * While the replay is on the brain, the card's action row says where it is and moves only when the
 * reader presses Next. Playing by itself is offered once the last step is reached.
 */
function scReplayRow(i, n) {
  const row = scEl('sc-replay-row');
  if (!row) return;
  const last = i >= n - 1;
  // the row is rebuilt, so a keyboard reader's focus is handed to the button that now does the same job
  const had = typeof document !== 'undefined' && row.contains && document.activeElement && row.contains(document.activeElement)
    ? document.activeElement.id : '';
  row.innerHTML = `<span class="muted">Step ${i + 1} of ${n}</span>
    ${i > 0 ? '<button class="text-btn" id="sc-step-back" type="button">‹ Back</button>' : ''}
    ${last
    ? '<button class="text-btn" id="sc-autoplay" type="button">Watch it play by itself</button>'
    : '<button class="text-btn primary" id="sc-step-next" type="button">Next ›</button>'}`;
  if (had) {
    const to = scEl(had) || scEl(last ? 'sc-autoplay' : 'sc-step-next');
    if (to) { try { to.focus({ preventScroll: true }); } catch (err) { /* old browser */ } }
  }
  // on a phone the list can push the row below the card's edge: keep Next in view
  if (uiNarrow() && typeof row.scrollIntoView === 'function') { try { row.scrollIntoView({ block: 'nearest' }); } catch (err) { /* old browser */ } }
}

/** Back / Next on the replay: the same route the arrow keys take into the borrowed Pathways engine. */
function scStep(delta) {
  if (!sc.replaying) return;
  PathwaysMode.onKey({ key: delta > 0 ? 'ArrowRight' : 'ArrowLeft' }, sc.app);
}

/* ---------- actions ---------- */

/**
 * Show the result on the brain. By default it opens on step 1, lit, and waits for Next; autoplay
 * (offered on the last step as "Watch it play by itself") runs the same reading-paced clock as Pathways.
 */
function scReplay(autoplay) {
  if (!sc.result || !sc.result.steps || !sc.result.steps.length) { toast('Nothing to replay yet.'); return; }
  const onStep = (i, step, p) => { scMarkStep(i); scReplayRow(i, p && p.steps ? p.steps.length : 1); };
  const played = pwPlayExternal({
    id: 'scenario-run',
    title: sc.result.title,
    scenario_sentence: sc.lastText,
    steps: sc.result.steps,
    accuracy_caveats: SC_CAVEATS,
  }, { app: sc.app, onStep, color: SC_ACCENT, autoplay: autoplay === true });
  if (!played) { toast('This result has no usable steps to replay.'); return; }
  sc.replaying = true;
}

function scToNeurons() {
  const profile = sc.result && sc.result.neuromodulators;
  if (!profile) { toast('Run a scenario first.'); return; }
  const pill = document.querySelector('.mode-pill[data-mode="neurons"]');
  if (!pill) { toast('Neurons mode is not available.'); return; }
  pill.click();
  // land on the sliders that are about to move (a hand-off, so the reader's own panel choice is not stored)
  if (!uiNarrow()) setPanelCollapsed(false);
  setTimeout(() => {
    if (!nsApplyModulators(profile)) { toast('Neurons mode was not ready for the profile.'); return; }
    // The prediction has to be stated before the network is watched, or it is not a prediction.
    if (typeof nsSetHypothesis === 'function') {
      nsSetHypothesis({ title: sc.result.title || 'Your scenario', profile });
    }
  }, 0);
}

function scAbort() {
  if (sc.timer) { clearTimeout(sc.timer); sc.timer = 0; }
  if (sc.ctl) { try { sc.ctl.abort(); } catch (err) { /* already gone */ } sc.ctl = null; }
}

/**
 * Turn a failed LLM attempt into one sentence a reader can act on.
 *
 * A timeout is checked FIRST. On a claude.ai host the sandbox heuristic below would otherwise claim
 * every statusless failure was "blocked", so a request that left the page and then ran out of time
 * was reported as a CSP problem — and the reader would go looking for the wrong fix.
 */
function scFailureMessage(res) {
  if (res && res.aborted) return 'The LLM request timed out after 20 seconds, so the local heuristic ran instead.';
  if (res && res.blocked) {
    return 'The LLM path is blocked in this sandbox — open the hosted version or the local file. '
      + 'The heuristic still works.';
  }
  const reason = (res && res.reason) ? res.reason : 'The LLM call failed for an unknown reason.';
  return reason + ' The local heuristic ran instead.';
}

/* ---------- sensitive input ---------- */

export const SC_REFUSALS = {
  crisis: {
    title: 'This isn’t something to simulate',
    body: 'This reads as being about your own wellbeing, and an educational simulation can’t help with '
      + 'that. If you’re struggling, please reach out to someone you trust or a local helpline.',
  },
  medical: {
    title: 'This isn’t something to simulate',
    body: 'CogniGraph does not diagnose or advise on health. Try describing an everyday moment instead.',
  },
};

/**
 * Stop before either engine runs and say why. No pathway, no bars, no badge, and — the point of it —
 * no network call: this returns before the key is ever read.
 */
function scRefuse(kind) {
  scStopReplay();
  sc.result = null;
  sc.note = '';
  scSetStatus('not-run');
  if (sc.app && sc.app.scene) sc.app.scene.clearHighlights();
  const copy = SC_REFUSALS[kind] || SC_REFUSALS.medical;
  explain({
    title: copy.title,
    html: `<p class="sc-refusal">${scEsc(copy.body)}</p>`,
  });
}

async function scRun(text) {
  const t = String(text == null ? '' : text).trim().slice(0, SC_MAX_INPUT);
  if (!t) { toast('Describe a moment first.'); return; }
  sc.lastText = t;
  uiPanelDone();

  // Before either engine, and before the key is read: some sentences should not be turned into an
  // animation at all. Both branches return, so nothing is sent anywhere.
  const sensitive = llmDetectSensitive(t);
  if (sensitive.crisis) { scAbort(); scRefuse('crisis'); return; }
  if (sensitive.medical) { scAbort(); scRefuse('medical'); return; }

  const key = llmStoredKey();
  const model = llmStoredModel();
  // Both engines see the same list, so a lesion changes the answer the same way whichever one runs.
  const lesions = Array.from((sc.app && sc.app.lesions) || []);

  if (!key) {
    scSetStatus('local');
    scShowResult(classifyLocal(t, { lesions }), 'Built-in keyword rules: no AI connected. Connect AI in Settings for a sequence written for your words.');
    return;
  }

  scAbort();
  const ctl = (typeof AbortController === 'function') ? new AbortController() : null;
  sc.ctl = ctl;
  if (ctl) sc.timer = setTimeout(() => { try { ctl.abort(); } catch (err) { /* ignore */ } }, SC_TIMEOUT_MS);
  scSetStatus('running', { model });

  let res;
  try {
    res = await classifyWithOpenRouter(t, { key, model, lesions, signal: ctl ? ctl.signal : undefined });
  } catch (err) {
    res = { ok: false, reason: 'Unexpected error while calling OpenRouter.' };
  }
  if (sc.ctl !== ctl) return;          // superseded by a newer run, or the mode was left
  if (sc.timer) { clearTimeout(sc.timer); sc.timer = 0; }
  sc.ctl = null;

  if (res && res.ok) {
    scSetStatus('llm', { model: res.model || model });
    scShowResult(res, 'Written by ' + (res.model || model) + ' through OpenRouter, then filtered.');
    return;
  }

  const aborted = !!(res && res.aborted);
  const blocked = !aborted && (!!(res && res.blocked) || (scSandboxed() && res && !res.status));
  const message = scFailureMessage(blocked ? Object.assign({}, res, { blocked: true }) : res);
  scSetStatus('fallback', { model, reason: (res && res.reason) ? res.reason : 'unknown error' });
  scShowResult(classifyLocal(t, { lesions }), message);
  toast('AI call failed — showing the built-in rules.');
}

/* ---------- settings drawer tab ---------- */

function scSettingsHtml() {
  const key = llmStoredKey();
  const model = llmStoredModel();
  const options = LLM_MODELS.map((m) => `<option value="${scEsc(m.id)}"${m.id === model ? ' selected' : ''}>${scEsc(i18nTK(m.label))}</option>`).join('');
  const custom = LLM_MODELS.some((m) => m.id === model) ? '' : `<option value="${scEsc(model)}" selected>${i18nT('{model} (stored)', { model: scEsc(model) })}</option>`;
  // the language picker comes first: a reader who cannot read this page yet must find it at once
  return `${typeof i18nSettingsHtml === 'function' ? i18nSettingsHtml() : ''}
    <h3>${i18nT('AI connection <span class="muted">(optional)</span>')}</h3>
    <p>${i18nT(`CogniGraph works without AI. With your own OpenRouter key, Scenario and Plasticity write a fresh
      sequence for whatever you type, and Ask can answer questions about what is on screen.`)}</p>
    <label class="sc-field">
      <span>${i18nT('OpenRouter key')}</span>
      <input type="password" id="sc-key" class="search" autocomplete="off" spellcheck="false"
        placeholder="${key ? i18nT('{mask} — type a new key to replace it', { mask: scEsc(llmMaskKey(key)) }) : 'sk-or-v1-…'}">
    </label>
    <div class="sc-field-actions">
      <button class="text-btn primary" id="sc-key-save" type="button">${i18nT('Save key')}</button>
      <button class="text-btn" id="sc-key-clear" type="button">${i18nT('Clear key')}</button>
      <span class="muted" id="sc-key-status">${key ? i18nT('AI on · {mask}', { mask: scEsc(llmMaskKey(key)) }) : i18nT('AI off: no key stored.')}</span>
    </div>
    <ul class="sc-facts muted">
      <li>${i18nT('Stored only in this browser (<code>cg.openrouter.key</code>). CogniGraph has no server.')}</li>
      <li>${i18nT('Sent only to openrouter.ai, once per Run or question.')}</li>
      <li>${i18nT('Shared computer? Clear it when you are done.')}</li>
    </ul>
    <details class="more">
      <summary>${i18nT('Model')}</summary>
      <label class="sc-field">
        <span>${i18nT('Model id')}</span>
        <select id="sc-model">${custom}${options}</select>
      </label>
      <p class="muted">${i18nT('GPT-4o and GPT-4.1 selections, including the dated GPT-4o versions, are replaced with GPT-6 Luna ahead of their OpenRouter retirement on 14 January 2027. Other model choices are kept.')}</p>
    </details>

    <h3>${i18nT('Display')}</h3>
    <p class="muted">${i18nT(`Rendering quality, the see-through cortex and Reset view live behind the eye button
      in the corner of the screen.`)}</p>

    <h3>${i18nT('Your data')}</h3>
    <p class="muted">${i18nT('Quiz progress and your Stroop timing are stored in this browser only. Nothing is uploaded.')}</p>
    <p><button class="text-btn" type="button" data-welcome-open>${i18nT('Show intro again')}</button></p>`;
}

/**
 * Also the app's boot hook for the Ask panel: main.js calls this by name at startup (it is one of the
 * three registration functions in its list), and it is the only place in this worker's files that runs
 * before any mode is entered. Ask has to exist in Atlas and Pathways too, and neither is ours.
 */
function scRegisterSettings() {
  if (typeof registerDrawerTab === 'function') registerDrawerTab(SC_SETTINGS_TAB, SC_SETTINGS_LABEL, scSettingsHtml());
  try { if (typeof askMount === 'function') askMount(); } catch (err) { /* the panel is optional chrome */ }
}

export function scOpenSettings() {
  scRegisterSettings();
  openDrawer(SC_SETTINGS_TAB);
}

/**
 * The drawer rewrites its body on every open, so the settings controls are wired by delegation on
 * document and installed exactly once. Nothing here runs unless one of the four scenario ids is hit.
 */
function scWireSettingsOnce() {
  if (sc.wired) return;
  sc.wired = true;
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('#sc-key-save')) {
      const input = scEl('sc-key');
      const v = input ? String(input.value || '').trim() : '';
      if (!v) { toast(i18nT('Paste a key first, or press Clear key.')); return; }
      const ok = llmSetStoredKey(v);
      if (input) input.value = '';
      toast(ok ? i18nT('Key saved in this browser only.') : i18nT('This browser refused to store the key.'));
      scRegisterSettings();
      openDrawer(SC_SETTINGS_TAB);
      scPaintStatus();
      if (typeof askRefresh === 'function') askRefresh();   // the Ask box appears with the key
      document.dispatchEvent(new CustomEvent('cg-llm-key'));  // Plasticity repaints its panel
      return;
    }
    if (t.closest('#sc-key-clear')) {
      llmSetStoredKey('');
      toast(i18nT('Key cleared from this browser.'));
      scRegisterSettings();
      openDrawer(SC_SETTINGS_TAB);
      scPaintStatus();
      if (typeof askRefresh === 'function') askRefresh();
      document.dispatchEvent(new CustomEvent('cg-llm-key'));
    }
  });
  document.addEventListener('change', (e) => {
    if (!e.target || e.target.id !== 'sc-model') return;
    llmSetStoredModel(e.target.value);
    toast(i18nT('Model set to {model}.', { model: e.target.value }));
    scPaintStatus();
    document.dispatchEvent(new CustomEvent('cg-llm-key'));
  });
}

/* ---------- mode ---------- */

export const ScenarioMode = {
  id: 'scenario',
  label: 'Scenario',
  accent: SC_ACCENT,

  enter(app) {
    sc.app = app;
    sc.replaying = false;
    registerHowTabs();
    scRegisterSettings();
    scWireSettingsOnce();
    scRenderPanel();
    if (typeof askMount === 'function') askMount(app);
    if (sc.result) scShowResult(sc.result);
    else { scIntro(); if (typeof askSetContext === 'function') askSetContext(null); }
  },

  exit(app) {
    scAbort();
    scStopReplay();
    sc.status = null;
    showTimeline(false);
    hoverLabel(null);
    scOffAll();
    if (app && app.scene) app.scene.clearHighlights();
  },

  update(dt, app) {
    if (sc.replaying) PathwaysMode.update(dt, app);
  },

  onPick(id, app, pos) {
    if (sc.replaying) { PathwaysMode.onPick(id, app, pos); return; }
    if (id) toast(scRegionName(id) + ' — run a scenario to see it in a sequence.');
  },

  onHover(id, app, pos) {
    hoverLabel(id ? scRegionName(id) : null, pos);
  },

  onKey(e, app) {
    if (sc.replaying && PathwaysMode.onKey) return PathwaysMode.onKey(e, app);
    return false;
  },
};
