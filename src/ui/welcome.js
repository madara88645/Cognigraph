// First-run "Start here" card: two ways in and a way out. Shown once; the choice is remembered in
// localStorage (cg.welcome.v1 = 'done'). Reopened from About ("Show the start screen again") and Settings.
// No top-level side effects: main.js calls welcomeInit() from boot().
import { setPanelCollapsed, uiNarrow } from './panels.js';

export const WELCOME_KEY = 'cg.welcome.v1';

const wel = { app: null, switchMode: null, wired: false, panelWasOpen: true, turnedBefore: false };

function welEl(id) { return document.getElementById(id); }

/** True when the reader has already chosen or skipped. Storage errors count as "seen" (never nag). */
export function welcomeSeen(storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    return !s || s.getItem(WELCOME_KEY) === 'done';
  } catch (err) { return true; }
}

function welRemember() {
  try { localStorage.setItem(WELCOME_KEY, 'done'); } catch (err) { /* private mode: it just shows again */ }
}

export function welcomeInit(app, switchMode) {
  wel.app = app; wel.switchMode = switchMode;
  if (!wel.wired) {
    wel.wired = true;
    const on = (id, fn) => { const el = welEl(id); if (el) el.addEventListener('click', fn); };
    on('welcome-watch', () => {
      welcomeClose();
      wel.switchMode('pathways');
      if (typeof pwOpen === 'function') pwOpen('recognize_face');
    });
    on('welcome-learn', () => { welcomeClose(false); wel.switchMode('plasticity'); });   // Plasticity keeps its panel closed
    on('welcome-skip', () => welcomeClose());
  }
  if (!welcomeSeen()) welcomeOpen();
}

export function welcomeOpen() {
  const w = welEl('welcome');
  if (!w || !w.hidden) return;
  const side = welEl('side-panel');
  wel.panelWasOpen = !!(side && !side.classList.contains('collapsed'));
  setPanelCollapsed(true);
  // the brain turns slowly behind the card only; every mode but Plasticity stands still
  const sc = wel.app && wel.app.scene;
  wel.turnedBefore = !!(sc && sc.idleRotate);
  // …unless the system asks for less motion
  let still = false;
  try { still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (err) { /* old browser */ }
  if (sc && sc.setIdleRotate && !still) sc.setIdleRotate(true);
  w.hidden = false;
  welEl('app').classList.add('welcome-on');
  const first = welEl('welcome-watch');
  if (first) first.focus();
}

/**
 * Close the card. Returns true if it was open (panels.js uses that for Escape). Every way out counts
 * as a decision, so the card does not come back on the next visit.
 */
export function welcomeClose(restorePanel = true) {
  const w = welEl('welcome');
  if (!w || w.hidden) return false;
  w.hidden = true;
  welEl('app').classList.remove('welcome-on');
  welRemember();
  const sc = wel.app && wel.app.scene;
  // Plasticity gets back exactly what it had; every other mode stands still
  const turn = !!(wel.app && wel.app.mode && wel.app.mode.id === 'plasticity' && wel.turnedBefore);
  if (sc && sc.setIdleRotate && sc.idleRotate !== turn) sc.setIdleRotate(turn);
  // give the side panel back on wide screens (it was folded away so the card stands alone)
  if (restorePanel !== false && !uiNarrow() && wel.panelWasOpen) setPanelCollapsed(false);
  const stage = welEl('stage');
  if (stage && typeof stage.focus === 'function') { try { stage.focus({ preventScroll: true }); } catch (err) { /* old browser */ } }
  return true;
}
