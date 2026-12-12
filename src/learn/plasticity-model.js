// Plasticity mode's weight model: pure, DOM-free, deterministic. The language model (or a template)
// chooses WHICH connections change, by which mechanism and roughly how much; this file computes every
// number the reader sees — the weights, the learning curve, and what a lesion or a dopamine change does.
//
// It is a textbook soft-bounded rule, not a fitted model:
//   up:   Δw = +η · a · g · (wMax − w)      gains shrink near the ceiling
//   down: Δw = −η · a · g · (w − wMin)      losses shrink near the floor
// with a gate g per mechanism (lesions, dopamine, stress, error size, sleep). Updates inside one round
// are simultaneous: every Δ is computed from the weights at the start of the round, then summed.

export const PLM_DEFAULTS = Object.freeze({
  eta: 0.30,            // learning rate per round
  wMin: 0.02,
  wMax: 1,
  daBaseline: 0.25,     // = MOD_BASELINE.dopamine
  daMaxGain: 1.6,       // = MOD_MAX_FACTOR
  stressThreshold: 0.5, // the Scenario cortisol regime line
  stressGain: 0.6,      // chronic stress impairs hippocampal LTP (direction only)
  errFloor: 0.15,
});

function plmNum(v, d) { return (typeof v === 'number' && Number.isFinite(v)) ? v : d; }
function plmClamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }

/** Mean progress toward each changed link's target direction, 0..1. */
export function plmPerformance(weights, w0, tdir, params = PLM_DEFAULTS) {
  let sum = 0, n = 0;
  for (let k = 0; k < weights.length; k++) {
    if (!tdir[k]) continue;
    n++;
    if (tdir[k] === 'up') {
      const span = params.wMax - w0[k];
      sum += span > 1e-9 ? plmClamp((weights[k] - w0[k]) / span, 0, 1) : 1;
    } else {
      const span = w0[k] - params.wMin;
      sum += span > 1e-9 ? plmClamp((w0[k] - weights[k]) / span, 0, 1) : 1;
    }
  }
  return n ? sum / n : 0;
}

function plmEmpty(params) { return { rounds: [], final: [], blocked: [], w0: [], tdir: [], params }; }

/**
 * Run a validated scenario through the rule.
 * @param {object} scenario {links:[{id,from,to,w0}], stages:[{repeats, sleep, changes:[{link,dir,mech,amount}]}]}
 * @param {object} ctx {lesions: string[]|Set, modulators: {dopamine, cortisol, ...}, params}
 * @returns {{rounds:object[], final:number[], blocked:number[], w0:number[], tdir:string[], params:object}}
 */
export function plmSimulate(scenario, ctx = {}) {
  let params = PLM_DEFAULTS;
  try {
    if (ctx && ctx.params && typeof ctx.params === 'object') params = Object.assign({}, PLM_DEFAULTS, ctx.params);
    if (!scenario || typeof scenario !== 'object' || !Array.isArray(scenario.links) || !Array.isArray(scenario.stages)) return plmEmpty(params);
    const L = new Set(ctx && ctx.lesions ? Array.from(ctx.lesions) : []);
    const mods = (ctx && ctx.modulators) || {};
    const dopamine = plmClamp(plmNum(mods.dopamine, params.daBaseline), 0, 1);
    const cortisol = plmClamp(plmNum(mods.cortisol, 0.2), 0, 1);

    const links = scenario.links.filter((l) => l && typeof l === 'object' && typeof l.id === 'string');
    const K = links.length;
    if (!K) return plmEmpty(params);
    const index = new Map(links.map((l, k) => [l.id, k]));
    const w0 = links.map((l) => plmClamp(plmNum(l.w0, 0.2), params.wMin, params.wMax));
    const blockedFlag = links.map((l) => L.has(l.from) || L.has(l.to));
    const hippo = links.map((l) => l.from === 'hippocampus' || l.to === 'hippocampus');
    const daSrc = (L.has('vta') ? 0 : 1) + (L.has('substantia_nigra') ? 0 : 1);
    const daEff = dopamine * (daSrc === 2 ? 1 : (daSrc === 1 ? 0.5 : 0));
    const daGain = plmClamp(daEff / params.daBaseline, 0, params.daMaxGain);
    const stressed = cortisol > params.stressThreshold;

    const tdir = new Array(K).fill('');
    for (const s of scenario.stages) {
      if (!s || !Array.isArray(s.changes)) continue;
      for (const c of s.changes) {
        const k = c ? index.get(c.link) : undefined;
        if (k !== undefined && !tdir[k] && (c.dir === 'up' || c.dir === 'down')) tdir[k] = c.dir;
      }
    }

    const w = w0.slice();
    const rounds = [];
    let P = 0;
    scenario.stages.forEach((s, si) => {
      if (!s || !Array.isArray(s.changes)) return;
      const reps = Math.max(0, Math.min(16, Math.round(plmNum(s.repeats, 1))));
      for (let r = 0; r < reps; r++) {
        if (rounds.length >= 64) return;
        const deltas = new Array(K).fill(0);
        const gates = new Array(K).fill(-1);
        const changes = [];
        for (const c of s.changes) {
          const k = c ? index.get(c.link) : undefined;
          if (k === undefined) continue;
          const dir = c.dir === 'down' ? 'down' : 'up';
          const a = plmClamp(plmNum(c.amount, 0.5), 0, 1);
          let g;
          if (blockedFlag[k]) g = 0;
          else if (c.mech === 'hebbian_ltp') g = (stressed && hippo[k]) ? params.stressGain : 1;
          else if (c.mech === 'ltd') g = 1;
          else if (c.mech === 'dopamine_gated') g = daGain;
          else if (c.mech === 'error_driven') g = Math.max(params.errFloor, 1 - P);
          else if (c.mech === 'replay_consolidation') g = (s.sleep === true && !L.has('hippocampus')) ? 1 : 0;
          else g = 0;
          const d = dir === 'up'
            ? params.eta * a * g * (params.wMax - w[k])
            : -params.eta * a * g * (w[k] - params.wMin);
          deltas[k] += d;
          gates[k] = g;
          changes.push({ k, dir, mech: c.mech, g });
        }
        for (let k = 0; k < K; k++) {
          const nw = plmClamp(w[k] + deltas[k], params.wMin, params.wMax);
          deltas[k] = nw - w[k];          // the change actually applied, after the clamp
          w[k] = nw;
        }
        P = plmPerformance(w, w0, tdir, params);
        rounds.push({ stage: si, repeat: r, weights: w.slice(), deltas, gates, changes, P });
      }
    });
    const blocked = [];
    blockedFlag.forEach((b, k) => { if (b) blocked.push(k); });
    return { rounds, final: w.slice(), blocked, w0, tdir, params };
  } catch (err) {
    return plmEmpty(params);
  }
}
