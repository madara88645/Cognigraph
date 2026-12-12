// Plasticity mode's pacing and page model: pure, DOM-free. The story is shown as PAGES the reader
// steps through (one page per stage); nothing that must be read disappears on a timer. Autoplay is an
// opt-in that holds each page for its reading time. The weight numbers come from plmSimulate().

/** Seconds. The default pace is the slow one: one change at a time, slow enough to watch happen. */
export const PLP_PACE = Object.freeze({
  frame: 1.2,         // camera eases to the story's regions (first page only)
  signal: 1.6,        // signals travel along the page's links before anything changes
  grow: 2.2,          // the link visibly thickens or thins (3D tube and the card's bar together)
  settle: 0.6,        // a breath after the change before Next invites a click
  nudge: 2.0,         // idle seconds after the animation before the Next button glows
  autoMin: 6,         // autoplay: never hold a page for less than this
  wordsPerSec: 2.5,   // autoplay: reading speed while also watching (about 150 words a minute)
  reducedSignal: 0.3, // prefers-reduced-motion: the change is a short cross-fade
  reducedGrow: 0.4,
});

/** Total seconds of one page's animation (without the first page's camera move). */
export function plpPageSeconds(reduced) {
  return reduced ? PLP_PACE.reducedSignal + PLP_PACE.reducedGrow : PLP_PACE.signal + PLP_PACE.grow + PLP_PACE.settle;
}

/** Words in a string (anything else counts as 0). */
export function plpWords(text) {
  if (typeof text !== 'string') return 0;
  const m = text.trim().match(/[^\s]+/g);
  return m ? m.length : 0;
}

/** Autoplay hold for a page whose readable text has `words` words: max(6 s, words / 2.5 per s). */
export function plpHoldSeconds(words) {
  const n = typeof words === 'number' && Number.isFinite(words) && words > 0 ? words : 0;
  return Math.max(PLP_PACE.autoMin, n / PLP_PACE.wordsPerSec);
}

/** Bar fill for a weight, in percent (never fully empty, so a weak link is still visible). */
export function plpFill(w) {
  const x = typeof w === 'number' && Number.isFinite(w) ? w : 0;
  return Math.max(3, Math.min(100, Math.round(x * 100)));
}

/** 'up' | 'down' | 'none' for a weight change, with a small dead band. */
export function plpDir(delta) {
  if (!(typeof delta === 'number' && Number.isFinite(delta))) return 'none';
  if (delta > 0.004) return 'up';
  if (delta < -0.004) return 'down';
  return 'none';
}

/**
 * One page per stage that has rounds: the weights before and after the whole stage, and one entry
 * per changed link (first mention wins) with its mechanism, the direction the story asked for, the
 * direction that actually happened, and whether it was blocked (gate ~0 in every round).
 * @param {object} scen validated scenario {links, stages}
 * @param {object} sim plmSimulate() result
 * @returns {Array<{stage:number, r0:number, r1:number, rounds:number, before:number[], after:number[], changes:object[]}>}
 */
export function plpPages(scen, sim) {
  const out = [];
  if (!scen || !Array.isArray(scen.links) || !Array.isArray(scen.stages) || !sim || !Array.isArray(sim.rounds)) return out;
  const w0 = scen.links.map((l) => (typeof l.w0 === 'number' ? l.w0 : 0.2));
  const startOf = (i) => (i <= 0 ? w0.slice() : sim.rounds[i - 1].weights.slice());
  scen.stages.forEach((st, si) => {
    let r0 = -1, r1 = -1;
    sim.rounds.forEach((r, i) => { if (r.stage === si) { if (r0 < 0) r0 = i; r1 = i; } });
    if (r0 < 0) return;
    const before = startOf(r0);
    const after = sim.rounds[r1].weights.slice();
    const byK = new Map();
    for (let i = r0; i <= r1; i++) {
      for (const c of sim.rounds[i].changes) {
        const e = byK.get(c.k);
        if (!e) byK.set(c.k, { k: c.k, link: scen.links[c.k] ? scen.links[c.k].id : '', mech: c.mech, want: c.dir, gate: c.g });
        else e.gate = Math.max(e.gate, c.g);
      }
    }
    const changes = Array.from(byK.values()).map((e) => {
      const delta = after[e.k] - before[e.k];
      return Object.assign(e, { before: before[e.k], after: after[e.k], delta, dir: plpDir(delta), blocked: e.gate <= 0.02 });
    });
    out.push({ stage: si, r0, r1, rounds: r1 - r0 + 1, before, after, changes });
  });
  return out;
}
