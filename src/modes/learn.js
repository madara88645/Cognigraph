// Learn mode (Worker Q): four-choice questions generated from the app's own data, with three Leitner
// boxes behind them so the things you miss come back and the things you know get out of the way.
//
// Nothing here is a test. There is no score, no streak, no timer and no "keep it up" — an item you get
// wrong goes back to box 1 and returns, and that is the whole mechanism. The card always shows the
// record the question came from, so a wrong answer teaches something instead of just being wrong.
//
// Questions come from src/learn/quiz.js (pure, seeded) and the schedule from src/learn/leitner.js
// (pure, localStorage). This file is only the screen.
import { lqItemIds, lqQuestion, lqSeenTermItems, lqSeenTerms } from '../learn/quiz.js';
import { ltLoad, ltSave, ltClear, ltRate, ltDue, ltNext, ltCounts, ltEntry, LT_STORAGE } from '../learn/leitner.js';
import { REGIONS } from '../data/regions.js';
import { registerHowTabs } from '../data/howitworks.js';
import { askRegionRecord } from '../llm/ask.js';
import { askSetContext, askMount } from '../ui/ask.js';
import { explain, setSidePanel, toast, hoverLabel, uiPanelDone } from '../ui/panels.js';
import { i18nT } from '../lib/i18n.js';
import { i18nRegionName } from '../lib/i18n-data.js';

const LR_ACCENT = 0xf2a93b;
/** Fixed, so an item you missed comes back as the same question rather than a fresh roll of the dice. */
const LR_SEED = 20260906;

const lrn = {
  app: null,
  state: null,          // Leitner state
  current: null,        // the question on screen
  answered: null,       // {picked, correct} once the reader has chosen
  filter: false,        // "terms you looked up" first
  listeners: [],
  keys: null,           // capture-phase key handler (1-4 reach the mode switcher otherwise)
  saved: true,          // whether the last write to localStorage went through
};

/* ---------- helpers ---------- */

function lrEl(id) { return document.getElementById(id); }

function lrEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Both halves of this screen are redrawn with innerHTML, so every redraw used to leave its old
 * listeners on the bookkeeping list for ever — twenty questions meant forty dead entries. Each
 * listener now names the half it belongs to, and that half drops its own before it repaints.
 * @param {string} scope 'panel' (the side panel) or 'card' (the question card)
 */
function lrOn(el, type, fn, scope) {
  if (!el) return;
  el.addEventListener(type, fn);
  lrn.listeners.push({ el, type, fn, scope: scope || 'panel' });
}

/** Remove one scope's listeners, or every one of them when called with no scope (mode exit). */
function lrOffAll(scope) {
  const keep = [];
  for (const l of lrn.listeners) {
    if (scope && l.scope !== scope) { keep.push(l); continue; }
    l.el.removeEventListener(l.type, l.fn);
  }
  lrn.listeners = keep;
}

function lrNow() { return Date.now(); }

/** The item pool, in the order the queue should walk it. */
function lrPool() {
  const all = lqItemIds();
  if (!lrn.filter) return all;
  const seen = lqSeenTermItems();
  if (!seen.length) return all;
  const rest = all.filter((id) => seen.indexOf(id) < 0);
  return seen.concat(rest);
}

function lrDueIds() { return ltDue(lrn.state, lrPool(), lrNow()); }

/** "in 3 hours" / "tomorrow" — for the line shown when the queue is empty. */
function lrWhenNext() {
  const pool = lrPool();
  let soonest = Infinity;
  for (const id of pool) {
    const due = ltEntry(lrn.state, id).due;
    if (due < soonest) soonest = due;
  }
  if (!isFinite(soonest)) return '';
  const ms = soonest - lrNow();
  if (ms <= 0) return i18nT('now');
  const h = ms / 3600000;
  if (h < 1) return i18nT('in {n} minutes', { n: Math.max(1, Math.round(ms / 60000)) });
  if (h < 24) return Math.round(h) === 1 ? i18nT('in {n} hour', { n: 1 }) : i18nT('in {n} hours', { n: Math.round(h) });
  const d = Math.round(h / 24);
  return d === 1 ? i18nT('in {n} day', { n: 1 }) : i18nT('in {n} days', { n: d });
}

/* ---------- side panel ---------- */

function lrRenderPanel() {
  lrOffAll('panel');
  const counts = ltCounts(lrn.state, lrPool());
  const due = lrDueIds().length;
  const seenN = lqSeenTerms().length;

  const body = setSidePanel(`
    <div class="panel-title">${i18nT('Quiz')}</div>
    <div class="panel-sub">${i18nT('A quick check on what stuck.')}</div>

    <div class="lr-queue" id="lr-queue">${lrQueueHtml(due)}</div>
    <div class="lr-actions">
      <button class="text-btn primary" id="lr-start" type="button">${lrn.current ? i18nT('Skip to next') : i18nT('Start')}</button>
    </div>

    <details class="more">
      <summary>${i18nT('How this works')}</summary>
      <p class="muted">${due === 1 ? i18nT('{n} question is due.', { n: due }) : i18nT('{n} questions are due.', { n: due })}</p>
      <div class="lr-progress mono" id="lr-progress">${lrBoxLine(counts)}</div>
      <p class="muted">${i18nT('Right answers come back less often: box 2 tomorrow, box 3 in four days. Wrong answers go back to box 1 and come back this session.')}</p>
      <label class="toggle-row lr-toggle">
        <span>${seenN ? i18nT('Terms you looked up first ({n})', { n: seenN }) : i18nT('Terms you looked up first')}</span>
        <input type="checkbox" id="lr-filter"${lrn.filter ? ' checked' : ''}${seenN ? '' : ' disabled'}>
      </label>
      <p class="muted">${seenN
        ? i18nT('Puts the glossary terms you opened at the front of the queue.')
        : i18nT('Click a dotted term anywhere in the app and it shows up here.')}</p>
      <p class="muted">${i18nT('Kept in this browser only, under <span class="mono">{key}</span>.', { key: lrEsc(LT_STORAGE) })}${lrn.saved ? '' : ' ' + i18nT('This browser refused to store it, so it will not survive a reload.')}</p>
      <button class="text-btn" id="lr-reset" type="button">${i18nT('Reset progress')}</button>
    </details>`);

  lrOn(lrEl('lr-start'), 'click', () => { uiPanelDone(); lrNextQuestion(); }, 'panel');
  lrOn(lrEl('lr-filter'), 'change', (e) => {
    lrn.filter = !!e.target.checked;
    lrRenderPanel();
    toast(lrn.filter ? i18nT('Terms you looked up come first.') : i18nT('Back to the full queue.'));
  }, 'panel');
  lrOn(lrEl('lr-reset'), 'click', () => {
    ltClear();
    lrn.state = ltLoad();
    lrn.current = null;
    lrn.answered = null;
    lrRenderPanel();
    lrIntro();
    toast(i18nT('Boxes cleared. Nothing else was stored.'));
  }, 'panel');
  return body;
}

/** One question at a time: a big "139 questions ready" only made the quiz look like homework. */
function lrQueueHtml(due) {
  return due > 0
    ? `<span class="lr-queue-label">${i18nT('Questions are ready, one at a time.')}</span>`
    : `<span class="lr-queue-label">${i18nT('Nothing due right now.')}</span>`;
}

/** "Box 1: 3 · Box 2: 0 · Box 3: 1". */
function lrBoxLine(counts) {
  return i18nT('Box 1: {a} · Box 2: {b} · Box 3: {c}', { a: counts[1], b: counts[2], c: counts[3] });
}

function lrRefreshPanelNumbers() {
  const counts = ltCounts(lrn.state, lrPool());
  const prog = lrEl('lr-progress');
  if (prog) prog.textContent = lrBoxLine(counts);
  const q = lrEl('lr-queue');
  if (q) {
    const due = lrDueIds().length;
    q.innerHTML = lrQueueHtml(due);
  }
}

/* ---------- the card ---------- */

function lrIntro() {
  explain({
    title: i18nT('Quick self-test'),
    badge: i18nT('Simplified'),
    badgeClass: 'mid',
    html: `
      <p>${i18nT(`Four-choice questions about the brain areas, moments and words in this app. Press <strong>Start</strong>
      when you are ready.`)}</p>
      <button class="text-btn primary only-narrow" type="button" data-open-panel>${i18nT('Open the quiz')}</button>
      <details class="more"><summary>${i18nT('How the boxes work')}</summary>
        <p>${i18nT(`Three boxes. A new item sits in box 1 and is asked straight away; get it right and it moves to
        box 2 (tomorrow), then box 3 (four days).`)}</p>
        <p>${i18nT(`Get it wrong and it goes back to box 1, which means it comes back this session. That is the
        whole system — there is no score to protect.`)}</p>
      </details>
      <div class="note">${i18nT(`A four-choice question can only check recognition. Being able to pick the right
      option is not the same as understanding the mechanism.`)}</div>`,
  });
}

/** Keyboard hints only where there is likely a keyboard (a fine pointer that can hover). */
function lrHasKeyboard() {
  try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (err) { return false; }
}

/** Options are a list of buttons; the number in front of each is also its keyboard shortcut. */
function lrOptionsHtml(q) {
  return q.options.map((opt, i) => {
    const state = lrn.answered
      ? (i === q.answer ? ' lr-right' : (i === lrn.answered.picked ? ' lr-wrong' : ' lr-dim'))
      : '';
    return `<button class="lr-opt${state}" type="button" data-i="${i}"${lrn.answered ? ' disabled' : ''}>
      <span class="lr-key mono">${i + 1}</span><span class="lr-opt-text">${lrEsc(opt)}${q.subs && q.subs[i] ? `<span class="lr-opt-sub">${lrEsc(q.subs[i])}</span>` : ''}</span>
    </button>`;
  }).join('');
}

function lrSourceHtml(q) {
  const src = q.source || {};
  const lines = (src.lines || []).filter(Boolean).map((l) => `<p>${lrEsc(l)}</p>`).join('');
  const more = (src.more || []).filter(Boolean).map((l) => `<p>${lrEsc(l)}</p>`).join('');
  return `
    <div class="lr-source">
      <div class="lr-source-head">
        <span class="lr-source-title">${lrEsc(src.title || '')}${src.sub ? `<span class="lr-source-sub">${lrEsc(src.sub)}</span>` : ''}</span>
        <span class="badge mid">${lrEsc(src.badge || i18nT('from this app’s data'))}</span>
      </div>
      ${lines}
      ${more ? `<details class="more"><summary>${i18nT('More')}</summary>${more}</details>` : ''}
    </div>`;
}

function lrPaintCard() {
  lrOffAll('card');
  const q = lrn.current;
  if (!q) { lrIntro(); return; }
  const a = lrn.answered;
  const verdict = a
    ? `<div class="lr-verdict ${a.correct ? 'lr-verdict-right' : 'lr-verdict-wrong'}">
         ${a.correct ? i18nT('Correct.') : i18nT('Not this time.')}
         <span class="muted">${a.correct ? i18nT('It moves up a box.') : i18nT('It goes back to box 1 and returns later.')}</span>
       </div>`
    : '';

  explain({
    title: q.kicker,
    badge: i18nT('Simplified'),
    badgeClass: 'mid',
    html: `
      <div class="lr-card" data-nolink>
        <p class="lr-prompt">${lrEsc(q.prompt)}</p>
        ${q.promptSub ? `<p class="muted lr-prompt-sub">${lrEsc(q.promptSub)}</p>` : ''}
        <div class="lr-options" id="lr-options">${lrOptionsHtml(q)}</div>
        ${verdict}
        ${a ? lrSourceHtml(q) : ''}
        ${a ? `<div class="lr-next-row"><button class="text-btn primary" id="lr-next" type="button">${i18nT('Next')}</button>
               ${lrHasKeyboard() ? `<span class="muted lr-hint">${i18nT('or press ↵')}</span>` : ''}</div>` : (lrHasKeyboard() ? `<p class="muted lr-hint">${i18nT('Press 1–4, or click.')}</p>` : '')}
      </div>`,
  });

  const list = lrEl('lr-options');
  if (list) {
    lrOn(list, 'click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('.lr-opt') : null;
      if (b && !lrn.answered) lrAnswer(parseInt(b.dataset.i, 10));
    }, 'card');
  }
  lrOn(lrEl('lr-next'), 'click', () => lrNextQuestion(), 'card');
}

/* ---------- flow ---------- */

function lrNextQuestion() {
  lrn.answered = null;
  const id = ltNext(lrn.state, lrPool(), lrNow());
  if (!id) {
    lrn.current = null;
    explain({
      title: i18nT('Nothing due right now'),
      html: `<p>${i18nT('Every item you have seen is waiting in box 2 or box 3. The next one is due {when}.', { when: lrEsc(lrWhenNext()) })}</p>
        <p class="muted">${i18nT('Nothing to do about that — go and read something instead, or reset the boxes in the panel.')}</p>`,
    });
    lrRefreshPanelNumbers();
    return;
  }
  const q = lqQuestion(id, LR_SEED);
  if (!q) { toast(i18nT('That item could not be turned into a question.')); return; }
  lrn.current = q;
  if (lrn.app && lrn.app.scene) lrn.app.scene.clearHighlights();
  lrPaintCard();
  lrRefreshPanelNumbers();
  const start = lrEl('lr-start');
  if (start) start.textContent = i18nT('Skip to next');
}

function lrAnswer(i) {
  const q = lrn.current;
  if (!q || lrn.answered || !(i >= 0)) return;
  const correct = i === q.answer;
  lrn.answered = { picked: i, correct };
  lrn.state = ltRate(lrn.state, q.id, correct, lrNow());
  lrn.saved = ltSave(lrn.state);
  lrPaintCard();
  lrRefreshPanelNumbers();
  lrShowRegion(q.regionId);
}

/** Put the region on the brain, so the answer has somewhere to live besides the card. */
function lrShowRegion(id) {
  const app = lrn.app;
  if (!app || !app.scene) return;
  app.scene.clearHighlights();
  if (!id) { if (typeof askSetContext === 'function') askSetContext(null); return; }
  const region = REGIONS.find((r) => r.id === id);
  try {
    app.scene.highlight(id, 1, LR_ACCENT);
    // same framing Atlas uses, so a region looks the same wherever you meet it
    if (typeof app.scene.flyTo === 'function') app.scene.flyTo(id, { distance: 3.5, duration: 0.85 });
  } catch (err) { /* a region with no 3D geometry just does not light up */ }
  if (typeof askSetContext === 'function' && region) {
    const rec = askRegionRecord(id);
    if (rec) askSetContext({ label: i18nRegionName(region), records: [rec] });
  }
}

/* ---------- keyboard ---------- */

/**
 * 1-4 are the app's mode switcher, and panels.js takes them before any mode sees them. A capture-phase
 * listener gets there first; it stops propagation ONLY for the keys this mode actually uses, so
 * Escape, R and the mode pills keep working.
 */
function lrInstallKeys() {
  if (lrn.keys) return;
  lrn.keys = (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    // stopImmediatePropagation as well as stopPropagation: the mode switcher listens on window too, and
    // an event whose target IS window (a synthetic one, say) would otherwise still reach it.
    if (e.key >= '1' && e.key <= '4') {
      if (!lrn.current || lrn.answered) return;             // no question on screen: let it switch modes
      e.stopPropagation(); e.stopImmediatePropagation(); e.preventDefault();
      lrAnswer(parseInt(e.key, 10) - 1);
      return;
    }
    if (e.key === 'Enter') {
      e.stopPropagation(); e.stopImmediatePropagation(); e.preventDefault();
      lrNextQuestion();
    }
  };
  window.addEventListener('keydown', lrn.keys, true);
}

function lrRemoveKeys() {
  if (!lrn.keys) return;
  window.removeEventListener('keydown', lrn.keys, true);
  lrn.keys = null;
}

/* ---------- mode ---------- */

export const LearnMode = {
  id: 'learn',
  label: 'Quiz',
  accent: LR_ACCENT,

  enter(app) {
    lrn.app = app;
    lrn.state = ltLoad();
    registerHowTabs();
    lrRenderPanel();
    lrInstallKeys();
    if (typeof askMount === 'function') askMount(app);
    if (lrn.current) lrPaintCard(); else lrIntro();
  },

  exit(app) {
    lrOffAll();
    lrRemoveKeys();
    hoverLabel(null);
    if (app && app.scene) app.scene.clearHighlights();
  },

  update() {},

  onPick(id, app) {
    if (!id) return;
    const r = REGIONS.find((x) => x.id === id);
    if (r) toast(i18nT('{name} — answer the question to see where it lights up.', { name: i18nRegionName(r) }));
  },

  onHover(id, app, pos) {
    const r = id ? REGIONS.find((x) => x.id === id) : null;
    hoverLabel(r ? i18nRegionName(r) : null, pos);
  },

  onKey() { return false; },   // 1-4 and Enter are handled in the capture phase, above
};
