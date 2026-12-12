#!/usr/bin/env node
// Browser smoke test for dist/index.html. LOCAL ONLY — not part of `node --test`, not run in CI:
// it needs a real Chrome, a real GPU-ish context and the network (three.js + Google Fonts).
//
//   node tests/smoke/smoke.mjs
//
// It drives headless Chrome over the DevTools protocol (no dependencies — Node's own WebSocket) and
// checks the built single file the way a reader meets it: served over http, and opened from file://.
// The bar is ZERO console errors and ZERO uncaught exceptions across every mode, every mode
// transition, every pathway, every region, the Stroop lab, a Learn answer, a Scenario preset, the
// cortex slider, both quality settings, a WebGL context loss/restore round-trip, the Plasticity diagram
// view (lift, pages, whole story, back to Brain, clean exit), and a 375x700 viewport with no horizontal overflow.
//
// Everything it asserts is behaviour the unit tests cannot see: real WebGL, real layout, real events.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist', 'index.html');
// macOS Chrome by default; set CG_CHROME to another Chrome/Chromium binary (e.g. Playwright's) elsewhere.
const CHROME = process.env.CG_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const HTTP_PORT = 8799;
const CDP_PORT = 9789;
const BOOT_TIMEOUT_MS = 30000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ tiny CDP client */

class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.handlers = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('CDP socket failed')), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (err) { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
        return;
      }
      for (const h of this.handlers) h(msg);
    });
  }

  on(fn) { this.handlers.push(fn); }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }
      }, 60000);
    });
  }

  close() { try { this.ws.close(); } catch (err) { /* already gone */ } }
}

/* ------------------------------------------------------------------ processes */

async function waitFor(fn, ms, what) {
  const until = Date.now() + ms;
  let last = null;
  while (Date.now() < until) {
    try { const v = await fn(); if (v) return v; } catch (err) { last = err; }
    await sleep(150);
  }
  throw new Error('timed out waiting for ' + what + (last ? ' (' + last.message + ')' : ''));
}

function startServer() {
  const proc = spawn('python3', ['-m', 'http.server', String(HTTP_PORT), '--directory', path.join(ROOT, 'dist')],
    { stdio: 'ignore' });
  return proc;
}

function startChrome(profileDir) {
  const proc = spawn(CHROME, [
    '--headless=new',
    '--remote-debugging-port=' + CDP_PORT,
    '--user-data-dir=' + profileDir,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--allow-file-access-from-files',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--window-size=1400,900',
    '--lang=en-US',   // the checks read English; the app picks Turkish on a Turkish machine otherwise
    'about:blank',
  ], { stdio: 'ignore' });
  return proc;
}

/* ------------------------------------------------------------------ page session */

/** Open a fresh tab, wire up error collection, and return helpers bound to it. */
async function openPage(cdp, url) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

  const errors = [];
  const note = (kind, text, extra) => {
    const line = kind + ': ' + String(text).replace(/\s+/g, ' ').trim().slice(0, 400);
    errors.push(extra ? line + ' @ ' + extra : line);
  };
  cdp.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      note('console.error', msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      note('exception', (d.exception && (d.exception.description || d.exception.value)) || d.text);
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      // python -m http.server has no /favicon.ico; the Artifact host and any real deploy do. That 404
      // is the test rig, not the page, so it is the one thing filtered out here.
      if (/\/favicon\.ico$/.test(msg.params.entry.url || '')) return;
      note('log(' + msg.params.entry.source + ')', msg.params.entry.text, msg.params.entry.url);
    }
  });

  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send('Log.enable', {}, sessionId);
  await cdp.send('Page.enable', {}, sessionId);
  // Pin the page to English on any machine: the app follows the browser language on a first visit
  // (cg.lang, see CONTRACTS.md Phase 6), and every check below reads English text.
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { if (!localStorage.getItem('cg.lang')) localStorage.setItem('cg.lang', 'en'); } catch (e) { /* storage blocked */ }",
  }, sessionId);

  const evaluate = async (expression, awaitPromise = true) => {
    const res = await cdp.send('Runtime.evaluate', {
      expression, awaitPromise, returnByValue: true, allowUnsafeEvalBlockedByCSP: false,
    }, sessionId);
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error('page threw: ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text));
    }
    return res.result.value;
  };

  const goto = async (target) => {
    await cdp.send('Page.navigate', { url: target }, sessionId);
    await waitFor(() => evaluate('!!(window.NeuroScope && window.NeuroScope.scene && window.NeuroScope.mode)'),
      BOOT_TIMEOUT_MS, 'the app to boot at ' + target);
    await sleep(600);   // one or two animation frames of settling
  };

  await goto(url);
  return { sessionId, targetId, errors, evaluate, goto, cdp };
}

/* ------------------------------------------------------------------ the checks */

const CHECK_JS = {
  /** Click helper available to every step. */
  helpers: `
    window.__smoke = {
      click(sel) { const el = document.querySelector(sel); if (!el) throw new Error('no element ' + sel); el.click(); return true; },
      sleep(ms) { return new Promise((r) => setTimeout(r, ms)); },
      frames(n) { return new Promise((r) => { let i = 0; const tick = () => (++i >= n ? r(true) : requestAnimationFrame(tick)); requestAnimationFrame(tick); }); },
    };
    true;`,
};

async function runSuite(page, label) {
  const results = [];
  const step = async (name, expression) => {
    const before = page.errors.length;
    let value;
    try { value = await page.evaluate(expression); }
    catch (err) { results.push({ name, ok: false, detail: err.message }); return null; }
    const newErrors = page.errors.slice(before);
    results.push({ name, ok: newErrors.length === 0, detail: newErrors.join(' | '), value });
    return value;
  };

  await page.evaluate(CHECK_JS.helpers);

  await step('boot: 6 modes registered, scene covers 28 regions', `(async () => {
    const app = window.NeuroScope;
    const modes = Object.keys(app.modes).sort().join(',');
    if (modes !== 'atlas,learn,neurons,pathways,plasticity,scenario') throw new Error('modes: ' + modes);
    if (app.scene.regionIds.length !== 28) throw new Error('regionIds: ' + app.scene.regionIds.length);
    for (const id of app.scene.regionIds) {
      const c = app.scene.centroid(id);
      if (!c || !isFinite(c.x) || !isFinite(c.y) || !isFinite(c.z)) throw new Error('centroid ' + id);
    }
    return app.scene.regionIds.length;
  })()`);

  await step('drawer: every "How this works" tab renders', `(async () => {
    document.getElementById('help-btn').click();
    await window.__smoke.frames(2);
    const tabs = [...document.querySelectorAll('#how-tabs button')];
    if (tabs.length < 8) throw new Error('only ' + tabs.length + ' drawer tabs');
    for (const t of tabs) {
      t.click();
      await window.__smoke.frames(1);
      const body = document.getElementById('how-body').innerHTML;
      if (!body || body.length < 50) throw new Error('empty tab: ' + t.textContent);
      if (/undefined|\\[object Object\\]/.test(body)) throw new Error('junk in tab: ' + t.textContent);
    }
    document.getElementById('how-close').click();
    return tabs.length;
  })()`);

  await step('all 6 modes enter cleanly', `(async () => {
    for (const id of ['pathways', 'atlas', 'neurons', 'scenario', 'plasticity', 'learn']) {
      window.switchMode(id);
      await window.__smoke.frames(3);
      if (window.NeuroScope.mode.id !== id) throw new Error('did not enter ' + id);
      if (document.getElementById('app').dataset.mode !== id) throw new Error('chrome not switched for ' + id);
    }
    return 6;
  })()`);

  await step('all 30 ordered mode pairs', `(async () => {
    const ids = ['pathways', 'atlas', 'neurons', 'scenario', 'plasticity', 'learn'];
    let n = 0;
    for (const a of ids) for (const b of ids) {
      if (a === b) continue;
      window.switchMode(a); await window.__smoke.frames(2);
      window.switchMode(b); await window.__smoke.frames(2);
      if (window.NeuroScope.mode.id !== b) throw new Error(a + ' -> ' + b + ' failed');
      n++;
    }
    if (n !== 30) throw new Error('only ' + n + ' pairs');
    return n;
  })()`);

  await step('only Plasticity turns the brain by itself; a folded panel is out of the Tab order', `(async () => {
    const side = document.getElementById('side-panel');
    for (const id of ['pathways', 'atlas', 'neurons', 'scenario', 'learn', 'plasticity', 'atlas']) {
      window.switchMode(id); await window.__smoke.frames(3);
      const want = id === 'plasticity' && !document.getElementById('app').classList.contains('reduced-motion');
      if (!!window.NeuroScope.scene.idleRotate !== want) throw new Error(id + ': idleRotate is ' + window.NeuroScope.scene.idleRotate);
      if (!!side.inert !== side.classList.contains('collapsed')) throw new Error(id + ': folded panel inert=' + side.inert);
    }
    return 'ok';
  })()`);

  await step('Pathways opens on one moment: Start opens step 1, the readout is hidden but filled', `(async () => {
    window.switchMode('pathways');
    await window.__smoke.frames(3);
    const start = document.getElementById('pw-start');
    if (!start) throw new Error('no Start on the opening card');
    if (document.querySelectorAll('#explain-body .pw-pick').length !== 7) throw new Error('the card should hold the other 7 moments for phones');
    start.click();
    await window.__smoke.sleep(120);
    const on = document.querySelector('#pw-list .pw-item.active');
    if (!on || on.dataset.pw !== 'recognize_face') throw new Error('Start opened ' + (on && on.dataset.pw));
    const active = document.querySelector('#pw-steps .pw-step.active');
    if (!active || active.dataset.step !== '0') throw new Error('Start did not open step 1');
    const ro = document.getElementById('timeline-readout');
    if (getComputedStyle(ro).display !== 'none') throw new Error('the ms readout still shows');
    if (!ro.textContent || /undefined|NaN/.test(ro.textContent)) throw new Error('readout: ' + ro.textContent);
    if (!document.getElementById('timeline').classList.contains('pw-calm')) throw new Error('timeline is not neutral');
    return ro.textContent;
  })()`);

  await step('all 8 pathways step to their last step', `(async () => {
    window.switchMode('pathways');
    await window.__smoke.frames(3);
    const items = [...document.querySelectorAll('#pw-list .pw-item')];
    if (items.length !== 8) throw new Error('pathway list has ' + items.length);
    let played = 0;
    for (const item of items) {
      item.click();
      await window.__smoke.sleep(120);
      const steps = document.querySelectorAll('#pw-steps .pw-step').length;
      if (steps < 4) throw new Error('pathway ' + item.dataset.pw + ' shows ' + steps + ' steps');
      for (let i = 1; i < steps; i++) {
        document.getElementById('tl-next').click();
        await window.__smoke.sleep(90);
      }
      const active = document.querySelector('#pw-steps .pw-step.active');
      if (!active || parseInt(active.dataset.step, 10) !== steps - 1) {
        throw new Error('pathway ' + item.dataset.pw + ' did not reach its last step');
      }
      const readout = document.getElementById('timeline-readout').textContent;
      if (!readout || /undefined|NaN/.test(readout)) throw new Error('readout: ' + readout);
      played++;
    }
    return played;
  })()`);

  await step('one pathway plays on its own clock', `(async () => {
    window.switchMode('pathways');
    await window.__smoke.frames(3);
    // selecting a pathway opens it paused on step 1 (reader-paced); play starts the clock, and each
    // step holds for at least its reading time (6 s minimum), so wait past one hold
    document.querySelector('#pw-list .pw-item').click();
    await window.__smoke.frames(2);
    document.getElementById('tl-play').click();
    // wait 13 s of APP time, not wall time: the app caps each frame at 0.1 s, so on a software
    // renderer (a few frames a second) 13 wall seconds are only 2-3 app seconds
    const t0 = window.NeuroScope.time, wall0 = Date.now();
    const stepNow = () => { const a = document.querySelector('#pw-steps .pw-step.active'); return a ? parseInt(a.dataset.step, 10) : -1; };
    while (stepNow() < 1 && window.NeuroScope.time - t0 < 13 && Date.now() - wall0 < 55000) await window.__smoke.sleep(250);
    const i = stepNow();
    document.getElementById('tl-play').click();
    await window.__smoke.frames(2);
    if (i < 1) throw new Error('playback did not advance on its own (step ' + i + ')');
    return i;
  })()`);

  await step('28 regions are pickable in Atlas', `(async () => {
    window.switchMode('atlas');
    await window.__smoke.frames(3);
    const app = window.NeuroScope;
    let n = 0;
    for (const id of app.scene.regionIds) {
      app.mode.onPick(id, app, { x: 700, y: 450 });
      await window.__smoke.frames(1);
      if (app.selection !== id) throw new Error('pick did not select ' + id);
      const title = document.getElementById('explain-title').textContent;
      if (!title || /undefined/.test(title)) throw new Error('explain title for ' + id + ': ' + title);
      const body = document.getElementById('explain-body').innerHTML;
      if (/undefined|\\[object Object\\]|NaN/.test(body)) throw new Error('junk in explain for ' + id);
      n++;
    }
    app.mode.onPick(null, app, { x: 0, y: 0 });
    await window.__smoke.frames(1);
    return n;
  })()`);

  await step('Stroop lab opens and closes', `(async () => {
    window.switchMode('pathways');
    await window.__smoke.frames(3);
    window.__smoke.click('.pw-measure');
    await window.__smoke.frames(2);
    const overlay = document.getElementById('lab-overlay');
    if (overlay.hidden) throw new Error('lab overlay did not open');
    if (!overlay.querySelector('.lab-start')) throw new Error('no start button');
    window.__smoke.click('.lab-start');
    await window.__smoke.sleep(400);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await window.__smoke.frames(3);
    if (!document.getElementById('lab-overlay').hidden) throw new Error('lab overlay did not close');
    return true;
  })()`);

  await step('Learn answers a question and moves on', `(async () => {
    window.switchMode('learn');
    await window.__smoke.frames(3);
    window.__smoke.click('#lr-start');
    await window.__smoke.sleep(250);
    const opts = [...document.querySelectorAll('#lr-options .lr-opt')];
    if (opts.length !== 4) throw new Error('learn shows ' + opts.length + ' options');
    const texts = opts.map((o) => o.textContent.trim());
    if (new Set(texts).size !== 4) throw new Error('duplicate options: ' + texts.join(' | '));
    opts[0].click();
    await window.__smoke.sleep(250);
    if (!document.getElementById('lr-next')) throw new Error('no Next after answering');
    document.getElementById('lr-next').click();
    await window.__smoke.sleep(250);
    return texts.length;
  })()`);

  await step('Scenario runs a preset with no key (local heuristic)', `(async () => {
    window.switchMode('scenario');
    await window.__smoke.frames(3);
    try { localStorage.removeItem('cg.openrouter.key'); } catch (e) { /* private mode */ }
    const chip = document.querySelector('.sc-chip');
    if (!chip) throw new Error('no scenario presets');
    chip.click();
    await window.__smoke.sleep(150);
    document.getElementById('sc-run').click();
    await window.__smoke.sleep(1200);
    const steps = document.querySelectorAll('#sc-steps li').length;
    if (steps < 1) throw new Error('scenario produced no steps');
    const html = document.getElementById('side-panel-body').innerHTML;
    if (/undefined|\\[object Object\\]|NaN ms/.test(html)) throw new Error('junk in scenario result');
    const replay = document.getElementById('sc-replay');
    if (replay) {
      replay.click(); await window.__smoke.sleep(1500);
      // the calm Pathways timeline (neutral dots, hidden readout) is gated on Pathways' own runs
      if (document.getElementById('timeline').classList.contains('pw-calm')) throw new Error('Scenario replay inherited the Pathways timeline look');
      // the replay waits on step 1 for the reader's Next, and Next keeps keyboard focus as the row is redrawn
      const row = document.getElementById('sc-replay-row');
      if (!/Step 1 of/.test(row.textContent)) throw new Error('replay did not wait on step 1: ' + row.textContent.trim());
      const next = document.getElementById('sc-step-next');
      if (!next) throw new Error('no Next on the replay');
      next.focus(); next.click(); await window.__smoke.sleep(300);
      if (!/Step 2 of/.test(row.textContent)) throw new Error('Next did not move to step 2: ' + row.textContent.trim());
      const f = document.activeElement;
      if (!f || f.id !== 'sc-step-next') throw new Error('focus lost after Next: ' + (f && (f.id || f.tagName)));
    }
    return steps;
  })()`);

  await step('Plasticity plays a built-in story page by page with no key, and number keys 5/6 reach Plasticity/Quiz', `(async () => {
    try { localStorage.removeItem('cg.openrouter.key'); } catch (e) { /* private mode */ }
    window.switchMode('atlas'); await window.__smoke.frames(2);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '6', bubbles: true }));
    await window.__smoke.frames(2);
    if (window.NeuroScope.mode.id !== 'learn') throw new Error('key 6 went to ' + window.NeuroScope.mode.id);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true }));
    await window.__smoke.frames(3);
    if (window.NeuroScope.mode.id !== 'plasticity') throw new Error('key 5 went to ' + window.NeuroScope.mode.id);
    const chip = document.querySelector('.plas-choice');
    if (!chip) throw new Error('no plasticity story choices');
    chip.click();
    await window.__smoke.sleep(2500);
    const card = document.getElementById('plas-card');
    if (!card || !card.querySelector('.plas-next')) throw new Error('story page has no Next button');
    // reader-paced: walk the pages by hand until the end card
    let stages = 0;
    for (let i = 0; i < 12 && !card.querySelector('[data-act="replay"]'); i++) {
      const next = card.querySelector('.plas-next');
      if (!next || next.disabled) break;
      next.click(); stages++;
      await window.__smoke.sleep(300);
    }
    if (!card.querySelector('[data-act="replay"]')) throw new Error('never reached the end card');
    const html = card.innerHTML + document.getElementById('side-panel-body').innerHTML;
    if (/undefined|\\[object Object\\]|NaN/.test(html)) throw new Error('junk in plasticity card or panel');
    window.switchMode('atlas'); await window.__smoke.frames(3);
    for (const id of ['plas-card', 'plas-home', 'plas-tags', 'plas-labels'])
      if (document.getElementById(id)) throw new Error('plasticity DOM left behind: ' + id);
    return stages;
  })()`);

  await step('Plasticity diagram view: name p1 (only the step\'s piece), the lift at mid-point, name p4, whole story, back to Brain, nothing left behind', `(async () => {
    window.switchMode('plasticity'); await window.__smoke.frames(3);
    const home = document.getElementById('plas-home');
    if (home && !home.hidden) { home.click(); await window.__smoke.frames(2); }
    document.querySelector('.plas-choice').click();
    await window.__smoke.sleep(2000);
    const sw = document.getElementById('plas-viewswitch');
    if (!sw || sw.hidden) throw new Error('no Brain | Diagram switch on a story page');
    sw.querySelector('[data-dview="diagram"]').click();
    // the extraction film: about half of its 3.6 s
    await window.__smoke.sleep(1800);
    // the 3D stage draws on the same canvas: it must stay visible (the brain fades under the stage's backdrop)
    const st = document.getElementById('stage');
    if (!document.querySelector('.pld-svg')) throw new Error('no diagram during the lift');
    if (!document.getElementById('app').classList.contains('pld-on')) throw new Error('no pld-on during the lift');
    await window.__smoke.sleep(2600);
    if (getComputedStyle(st).visibility === 'hidden') throw new Error('the canvas was hidden: the 3D stage needs it');
    if (window.NeuroScope.scene.controls.enabled) throw new Error('the brain controls still turn the hidden brain under the stage');
    const p1 = document.querySelectorAll('.pld-svg .pld-node').length;
    if (p1 < 2 || p1 > 4) throw new Error('name p1 should show only its piece (2-4 areas), got ' + p1);
    const reset = document.querySelector('.pld-reset');
    if (!reset || reset.tagName !== 'BUTTON' || reset.offsetParent === null) throw new Error('no visible Reset view button');
    reset.focus(); if (document.activeElement !== reset) throw new Error('Reset view is not keyboard reachable');
    const card = document.getElementById('plas-card');
    if (card.querySelector('.plas-meter')) throw new Error('the card keeps its bars in diagram view');
    for (let i = 0; i < 3; i++) { card.querySelector('.plas-next').click(); await window.__smoke.sleep(400); }
    await window.__smoke.sleep(1500);
    if (!/4 of 4/.test(card.textContent)) throw new Error('did not reach name p4');
    document.querySelector('.pld-map').click(); await window.__smoke.sleep(1200);
    const whole = document.querySelectorAll('.pld-svg .pld-node').length;
    if (whole < 3) throw new Error('whole story shows ' + whole + ' areas');
    if (document.querySelectorAll('.pld-svg .pld-pill').length < 1) throw new Error('no readout pill on p4');
    if (document.querySelector('.pld-map').getAttribute('aria-pressed') !== 'true') throw new Error('map aria-pressed');
    sw.querySelector('[data-dview="brain"]').click();
    await window.__smoke.sleep(3000);
    if (document.querySelector('.pld-svg')) throw new Error('diagram left behind after Brain');
    if (st.style.opacity || st.style.visibility) throw new Error('canvas style left behind: ' + st.getAttribute('style'));
    sw.querySelector('[data-dview="diagram"]').click(); await window.__smoke.sleep(300);
    window.switchMode('atlas'); await window.__smoke.frames(3);
    for (const sel of ['.pld-svg', '.pld-map', '.pld-reset', '.pld-legend', '#plas-viewswitch', '#plas-row'])
      if (document.querySelector(sel)) throw new Error('diagram DOM left behind: ' + sel);
    if (document.getElementById('app').classList.contains('pld-on')) throw new Error('pld-on left on #app');
    try { localStorage.removeItem('cg.plas.view'); } catch (e) { /* private mode */ }
    return p1 + ' areas on p1, ' + whole + ' in the whole story';
  })()`);

  await step('layer choices and the clean view release control on reset', `(async () => {
    window.switchMode('atlas');
    const app = window.NeuroScope;
    const { click, frames } = window.__smoke;
    for (const layer of ['cut', 'deep', 'surface']) {
      click('[data-layer="' + layer + '"]');
      await frames(2);
      if (app.scene.inspection !== layer) throw new Error('missed layer ' + layer);
      if ((layer === 'cut') !== (app.scene.cut === 'left')) throw new Error('wrong cut for ' + layer);
    }
    click('#stage-focus');
    if (!document.getElementById('app').classList.contains('stage-only')) throw new Error('focus mode did not open');
    click('#stage-restore');
    click('#stage-reset');
    if (app.scene.inspection || document.querySelector('#app.stage-only')) throw new Error('view did not reset');
    return true;
  })()`);

  await step('Neurons expands all four graphs at the paused time', `(async () => {
    const { click, frames } = window.__smoke;
    window.switchMode('neurons');
    await frames(3);
    const all = document.querySelector('#explain-panel [data-open-panel]');
    if (all) all.click();
    await frames(6);
    click('#ns-pause');
    const time = window.NeuroScope.neurons.t;
    click('#ns-plot-expand');
    await frames(3);
    const graphs = [...document.querySelectorAll('#neuron-plots.ns-enlarged canvas')];
    if (graphs.length !== 4 || graphs.some(c => c.offsetWidth < 8 || c.offsetHeight < 8)) throw new Error('missing graph');
    const bottom = document.getElementById('neuron-plots').getBoundingClientRect().bottom;
    if (bottom > document.getElementById('disclaimer').getBoundingClientRect().top) throw new Error('plots cover the footer');
    if (time !== window.NeuroScope.neurons.t) throw new Error('paused time changed');
    click('#ns-plot-expand');
    if (document.querySelector('#neuron-plots.ns-enlarged')) throw new Error('graph did not shrink');
    // The expanded sheet may cover the card. The regular stack must leave
    // both scroll areas accessible, even with More plots and Ask open.
    const more = document.querySelector('#neuron-plots .more-plots');
    more.open = true;
    for (const withAsk of [false, true]) {
      if (withAsk) click('#explain-ask');
      await frames(4);
      const plots = document.getElementById('neuron-plots').getBoundingClientRect();
      const card = document.getElementById('explain-panel').getBoundingClientRect();
      if (withAsk && document.getElementById('ask-panel').hidden) throw new Error('Ask did not open');
      if (plots.height < 64 || plots.bottom > card.top - 8) throw new Error('plot stack touches reading card');
    }
    click('#explain-ask');
    more.open = false;
    window.switchMode('atlas');
    return graphs.length;
  })()`);

  await step('You and AI replays rates and music without overwriting the eight guesses', `(async () => {
    window.switchMode('plasticity');
    const home = document.getElementById('plas-home');
    if (home && !home.hidden) home.click();
    const act = name => window.__smoke.click('[data-act="pred-' + name + '"]');
    const points = () => document.querySelector('.plc-plot polyline').getAttribute('points');
    act('start');
    for (let i = 0; i < 8; i++) {
      act(i < 5 ? 'yes' : 'no');
      if (document.querySelectorAll('.plc-plot circle').length !== i + 2) throw new Error('incorrect prediction count');
      act('next');
    }
    const record = () => document.querySelector('.plc-table tbody tr').textContent;
    const before = record();
    act('slow');
    const slow = points();
    act('fast');
    if (points() === slow) throw new Error('no rate change');
    act('music');
    const one = points();
    act('repeat');
    if (points() === one) throw new Error('no response to repeated skips');
    act('back');
    if (record() !== before) throw new Error('lost reader predictions');
    act('home');
    if (document.querySelector('#app.plas-comparing')) throw new Error('comparison still active');
    window.switchMode('atlas');
    return true;
  })()`);

  await step('cortex slider and both quality settings', `(async () => {
    window.switchMode('atlas');
    await window.__smoke.frames(2);
    const slider = document.getElementById('cortex-opacity');
    for (const v of ['0', '0.35', '1', '0.63']) {
      slider.value = v;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      await window.__smoke.frames(2);
    }
    const q = document.getElementById('quality-toggle');
    for (const v of ['high', 'low', 'auto']) {
      q.value = v;
      q.dispatchEvent(new Event('change', { bubbles: true }));
      await window.__smoke.frames(4);
    }
    return true;
  })()`);

  await step('WEBGL_lose_context round-trip rebuilds the renderer', `(async () => {
    const gl = window.NeuroScope.scene.renderer.getContext();
    const ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) throw new Error('WEBGL_lose_context is unavailable in this browser');
    ext.loseContext();
    await window.__smoke.sleep(400);
    if (document.getElementById('webgl-lost').hidden) throw new Error('the lost-context notice never appeared');
    ext.restoreContext();
    await window.__smoke.sleep(1500);
    if (!document.getElementById('webgl-lost').hidden) throw new Error('the lost-context notice never cleared');
    window.NeuroScope.scene.render();
    await window.__smoke.frames(5);
    return true;
  })()`);

  return results;
}

/** Reload at 375x700 and check nothing spills sideways. */
async function runMobile(page, url) {
  await page.cdp.send('Emulation.setDeviceMetricsOverride',
    { width: 375, height: 700, deviceScaleFactor: 2, mobile: true }, page.sessionId);
  await page.goto(url);
  await page.evaluate(CHECK_JS.helpers);
  const before = page.errors.length;
  let detail = '';
  let ok = true;
  try {
    const overflow = await page.evaluate(`(async () => {
      window.switchMode('pathways'); await window.__smoke.frames(3);
      window.switchMode('atlas'); await window.__smoke.frames(3);
      window.switchMode('neurons'); await window.__smoke.frames(3);
      window.switchMode('scenario'); await window.__smoke.frames(3);
      const de = document.documentElement;
      const spill = [];
      // the Plasticity diagram at phone size: the switch, the map and the legend share the narrow screen
      window.switchMode('plasticity'); await window.__smoke.frames(3);
      document.querySelector('.plas-choice').click(); await window.__smoke.sleep(1500);
      document.querySelector('#plas-viewswitch [data-dview="diagram"]').click(); await window.__smoke.sleep(3500);
      for (const el of document.querySelectorAll('#app > *')) {
        const r = el.getBoundingClientRect();
        if (r.width && r.right > de.clientWidth + 1) spill.push('diagram: ' + (el.id || el.className) + ' [' + Math.round(r.right) + ']');
      }
      const row = document.getElementById('plas-row').getBoundingClientRect(), map = document.querySelector('.pld-map').getBoundingClientRect();
      if (row.right > map.left) spill.push('switch row runs under the map');
      document.querySelector('#plas-viewswitch [data-dview="brain"]').click(); await window.__smoke.sleep(2500);
      try { localStorage.removeItem('cg.plas.view'); } catch (e) { /* private mode */ }
      window.switchMode('learn'); await window.__smoke.frames(3);
      if (de.scrollWidth > de.clientWidth + 1) spill.push('documentElement ' + de.scrollWidth + ' > ' + de.clientWidth);
      if (document.body.scrollWidth > de.clientWidth + 1) spill.push('body ' + document.body.scrollWidth);
      // Only the right edge can create a horizontal scrollbar; the side panel is deliberately parked
      // off-canvas to the LEFT when it is collapsed, and a negative left never widens the document.
      for (const el of document.querySelectorAll('#app > *')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.right > de.clientWidth + 1) {
          spill.push((el.id || el.className) + ' [' + Math.round(r.left) + ',' + Math.round(r.right) + ']');
        }
      }
      return spill;
    })()`);
    if (overflow.length) { ok = false; detail = 'horizontal overflow: ' + overflow.join('; '); }
  } catch (err) { ok = false; detail = err.message; }
  const newErrors = page.errors.slice(before);
  if (newErrors.length) { ok = false; detail = (detail ? detail + ' | ' : '') + newErrors.join(' | '); }
  await page.cdp.send('Emulation.clearDeviceMetricsOverride', {}, page.sessionId);
  return { name: 'mobile 375x700: all 6 modes, no horizontal overflow', ok, detail };
}

/* ------------------------------------------------------------------ main */

async function main() {
  if (!existsSync(DIST)) throw new Error('dist/index.html is missing — run python3 build.py first');
  if (!existsSync(CHROME)) throw new Error('Google Chrome not found at ' + CHROME);

  const profile = mkdtempSync(path.join(tmpdir(), 'cg-smoke-'));
  const server = startServer();
  const chrome = startChrome(profile);
  let failures = 0;

  try {
    await waitFor(async () => (await fetch('http://127.0.0.1:' + HTTP_PORT + '/index.html')).ok, 15000, 'the http server');
    const version = await waitFor(async () => (await fetch('http://127.0.0.1:' + CDP_PORT + '/json/version')).json(),
      20000, 'Chrome DevTools');

    const cdp = new CDP(version.webSocketDebuggerUrl);
    await cdp.connect();

    const targets = [
      ['http://127.0.0.1:' + HTTP_PORT + '/index.html', 'served over http'],
      [pathToFileURL(DIST).href, 'opened from file://'],
    ];

    for (const [url, label] of targets) {
      process.stdout.write('\n=== ' + label + ' — ' + url + '\n');
      const page = await openPage(cdp, url);
      const results = await runSuite(page, label);
      results.push(await runMobile(page, url));
      for (const r of results) {
        const mark = r.ok ? 'PASS' : 'FAIL';
        if (!r.ok) failures++;
        process.stdout.write('  ' + mark + '  ' + r.name + (r.detail ? '\n        ' + r.detail : '') + '\n');
      }
      const stray = page.errors.length;
      process.stdout.write('  ' + (stray ? 'FAIL' : 'PASS') + '  total console errors / exceptions: ' + stray + '\n');
      if (stray) {
        failures++;
        for (const e of page.errors.slice(0, 25)) process.stdout.write('        ' + e + '\n');
      }
      await cdp.send('Target.closeTarget', { targetId: page.targetId });
    }
    cdp.close();
  } finally {
    try { chrome.kill('SIGKILL'); } catch (err) { /* already gone */ }
    try { server.kill('SIGKILL'); } catch (err) { /* already gone */ }
    await sleep(200);
    try { rmSync(profile, { recursive: true, force: true }); } catch (err) { /* leave it */ }
  }

  process.stdout.write('\n' + (failures ? failures + ' FAILING check(s)\n' : 'all checks passed\n'));
  process.exit(failures ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
