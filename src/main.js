// CogniGraph (v2, codename NeuroScope) boot. Owned by the orchestrator. Modes register themselves via the MODES map below.
// Every other file defines functions/consts only — no top-level side effects except here.
import { createScene } from './brain/scene.js';
import { initUI, setModeChrome, explain, toast, uiOpenSettings } from './ui/panels.js';
import { i18nInit, i18nT } from './lib/i18n.js';
import { initGlossary } from './ui/glossary.js';
import { welcomeInit, welcomeClose } from './ui/welcome.js';
import { uiCameraTools } from './ui/camera-tools.js';
import { AtlasMode } from './modes/atlas.js';
import { PathwaysMode, pwOpenCue } from './modes/pathways.js';
import { NeuronsMode } from './modes/neurons-ui.js';
import { ScenarioMode } from './modes/scenario.js';
import { LearnMode } from './modes/learn.js';
import { PlasticityMode } from './modes/plasticity.js';

const app = {
  scene: null,
  mode: null,          // active mode object
  modes: {},           // id -> mode object
  selection: null,     // currently selected regionId (atlas)
  lesions: new Set(),  // lesioned regionIds (atlas)
  quality: 'auto',
  time: 0,
  // shared neuromodulator state (0..1, baseline = the Neurons slider defaults). Written by Neurons/Scenario, read by Pathways timing.
  modulators: { dopamine: 0.25, acetylcholine: 0.3, noradrenaline: 0.3, serotonin: 0.5, gaba: 0.5, cortisol: 0.2 },
  measure: {},          // personal measurements (e.g. measure.stroop = {meanRt, interference, n, at}) loaded from localStorage by lab/
};
window.switchMode = (id) => switchMode(id);

async function boot() {
  // first: the language decides the skeleton's words and the data before anything reads them
  const resume = i18nInit();
  window.CogniGraph = app; window.NeuroScope = app; // debug/verification handles (used by browser checks)
  const canvas = document.getElementById('stage');
  app.scene = await createScene(canvas, { quality: app.quality });
  app.modes = { atlas: AtlasMode, pathways: PathwaysMode, neurons: NeuronsMode, scenario: ScenarioMode, plasticity: PlasticityMode, learn: LearnMode };
  initUI(app, switchMode);
  const updateTools = uiCameraTools(app);
  if (typeof initGlossary === 'function') initGlossary(app);
  // drawer tabs are registered at boot so the ? button shows all of them before any mode has been visited
  // (all files share one module scope after the build, so plain identifiers resolve; typeof guards keep stubs harmless)
  try { if (typeof atlasRegisterRenderingTab === 'function') atlasRegisterRenderingTab(app.scene.anatomy, app.scene.brain?.surface); } catch (e) { console.warn('rendering tab', e); }
  try { if (typeof registerHowTabs === 'function') registerHowTabs(); } catch (e) { console.warn('how tabs', e); }
  try { if (typeof scRegisterSettings === 'function') scRegisterSettings(); } catch (e) { console.warn('settings tab', e); }
  try { if (typeof plasRegisterHowTab === 'function') plasRegisterHowTab(); } catch (e) { console.warn('plasticity tab', e); }

  const inspecting = () => document.getElementById('app').classList.contains('stage-only');
  app.scene.onPick((id, pos) => {
    if (inspecting()) return;
    // A part chosen on the welcome screen or while inspecting a layer
    // before the first Pathways step opens the actual Atlas entry.
    // Never send this first click through the lesion switch or take over a lesson.
    const exploring = app.mode === PathwaysMode && app.scene.inspection && document.getElementById('pw-start');
    if (id && (welcomeClose(false) || exploring)) {
      app.selection = id;
      switchMode('atlas');
      app.mode.reveal(app);
      return;
    }
    app.mode?.onPick?.(id, app, pos);
  });
  app.scene.onHover((id, pos) => { if (!inspecting()) app.mode?.onHover?.(id, app, pos); });

  // land on the narrating mode (Atlas assumes you already know what you want), or, right after a
  // language switch, back where the reader was
  switchMode(resume && app.modes[resume.mode] ? resume.mode : 'pathways');
  const stroopLink = new URLSearchParams(location.search).get('experiment') === 'stroop' && app.mode === PathwaysMode;
  try { welcomeInit(app, switchMode, { skip: stroopLink }); } catch (e) { console.warn('welcome', e); }
  if (stroopLink) pwOpenCue();
  if (resume) {
    if (resume.settings) uiOpenSettings();
    toast(i18nT('Language: English'), 3500);
  }
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now; app.time += dt;
    if (app.mode && app.mode.update) app.mode.update(dt, app);
    app.scene.update(dt);
    updateTools();
    // after the camera has moved this frame: for overlays pinned to the screen (the Neurons disc)
    if (app.mode && app.mode.lateUpdate) app.mode.lateUpdate(dt, app);
    // a mode that covers the whole brain (Plasticity's diagram view) lets the 3D render rest; the scene still updates
    if (!(app.mode && app.mode.sceneHidden && app.mode.sceneHidden(app))) app.scene.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function switchMode(id) {
  if (!app.modes[id] || app.mode === app.modes[id]) return;
  if (app.mode && app.mode.exit) app.mode.exit(app);
  app.scene.clearHighlights();
  app.scene.setOrbit(false);
  app.mode = app.modes[id];
  // Only Plasticity keeps the idle drift. The welcome screen holds its pose.
  // Runs after the old mode's exit(), so it also overrides what that exit() left behind.
  if (app.scene.setIdleRotate) app.scene.setIdleRotate(id === 'plasticity');
  // Every mode starts from the home framing: a close-up left by Atlas, Learn or Plasticity would
  // otherwise crop the brain in the next mode. Modes that frame their own view fly from here in enter().
  app.scene.resetView({ ifMoved: true });
  if (app.scene.setRegionTint) app.scene.setRegionTint(id === 'atlas' ? 'atlas' : 'quiet'); // Atlas shows its regions in colour
  setModeChrome(id, app.mode);
  app.mode.enter(app);
}

boot().catch((err) => {
  console.error(err);
  explain({ title: i18nT('Could not start'), html: `<p class="muted">${String(err && err.message || err)}</p>` });
});
