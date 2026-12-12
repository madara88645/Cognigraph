// Plasticity fuzz: 300 seeded random "model answers" (valid lines, broken JSON, prototype-pollution
// keys, HTML/script payloads, unknown regions, huge numbers, fences, unicode) streamed through
// pllStreamPlasticity in random byte chunks. Whatever arrives, the result must keep its invariants:
// never rejects, caps respected, only known region ids, weights in range, no prototype pollution,
// and the mode's HTML helpers (plasEsc / plasStageHtml) never emit live markup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pllStreamPlasticity, PLL_MAX_LINKS, PLL_MAX_STAGES, PLL_MAX_CHANGES, PLL_MAX_ROUNDS, PLL_MECHS } from '../src/llm/plasticity-llm.js';
import { REGIONS } from '../src/data/regions.js';
import { plmSimulate } from '../src/learn/plasticity-model.js';
import { loadFullScope } from './helpers/full-bundle.mjs';

const N = 300;
const IDS = REGIONS.map((r) => r.id);
const KNOWN = new Set(IDS);

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const NASTY = [
  '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '"><svg onload=alert(1)>', 'javascript:alert(1)',
  '&lt;b&gt;', '🙂 ø ç ğ İ', '\u0000‮', 'x'.repeat(500), '{{constructor}}', '${7*7}',
];

function lineFor(r, i) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  const region = () => (r() < 0.8 ? pick(IDS) : pick(['nope', '', '__proto__', 'Hippocampus', 42, null]));
  const num = () => pick([0.2, 0.5, -3, 99, 'NaN', '0.4', null, 1e308, Infinity]);
  const text = () => (r() < 0.5 ? pick(NASTY) : 'plain words ' + i);
  const mech = () => pick([...Object.keys(PLL_MECHS), 'magic', 'LTP', 'hebbian', '']);
  const kind = Math.floor(r() * 12);
  switch (kind) {
    case 0: return JSON.stringify({ t: 'meta', title: text(), kind: pick(['fact', 'skill', 'weird']), confidence: num() });
    case 1: case 2: case 3:
      return JSON.stringify({ t: 'link', id: pick(['L1', 'L2', 'L3', 'L4', '__proto__', 'x y', 'L' + i]), from: region(), to: region(), w0: num(), role: text() });
    case 4: case 5: case 6: {
      const changes = [];
      const n = Math.floor(r() * 5);
      for (let k = 0; k < n; k++) changes.push({ link: pick(['L1', 'L2', 'L3', 'L4', 'L9']), dir: pick(['up', 'down', 'sideways']), mech: mech(), amount: num() });
      return JSON.stringify({ t: 'stage', label: text(), repeats: pick([1, 2, 4, 9, -1, '3']), sleep: r() < 0.3, changes, text: text() });
    }
    case 7: return JSON.stringify({ t: 'end', takeaway: text(), rationale: text() });
    case 8: return '{"__proto__":{"polluted":true},"t":"link","from":"' + pick(IDS) + '","to":"' + pick(IDS) + '"}';
    case 9: return '{"t":"stage","changes":[{"link":"L1"'; // cut-off JSON
    case 10: return pick(['```json', '```', '- {"t":"end","takeaway":"x"}', 'Sure! Here is the answer:', 'data: {"t":"meta","title":"t"}']);
    default: return JSON.stringify({ constructor: { prototype: { polluted: true } }, t: 'meta', title: text() });
  }
}

function sseFrom(content, r) {
  let s = r() < 0.5 ? ': OPENROUTER PROCESSING\n\n' : '';
  for (let i = 0; i < content.length;) {
    const n = 1 + Math.floor(r() * 40);
    s += 'data: ' + JSON.stringify({ choices: [{ delta: { content: content.slice(i, i + n) } }] }) + '\n\n';
    i += n;
  }
  if (r() < 0.85) s += 'data: [DONE]\n\n';
  return s;
}

function fetchFor(sse, r) {
  const bytes = new TextEncoder().encode(sse);
  return async () => {
    let i = 0;
    return {
      ok: true, status: 200, headers: { get: () => 'text/event-stream' },
      body: { getReader() { return { async read() {
        if (i >= bytes.length) return { done: true, value: undefined };
        const n = 1 + Math.floor(r() * 97);
        const v = bytes.slice(i, i + n); i += n;
        return { done: false, value: v };
      }, cancel() {} }; } },
    };
  };
}

test(`${N} seeded random streams: never rejects, caps hold, ids known, numbers in range, no pollution`, async () => {
  let okCount = 0;
  for (let seed = 1; seed <= N; seed++) {
    const r = rng(seed);
    const lines = [];
    const n = 1 + Math.floor(r() * 24);
    for (let i = 0; i < n; i++) lines.push(lineFor(r, i));
    const content = lines.join(r() < 0.5 ? '\n' : '\r\n') + (r() < 0.7 ? '\n' : '');
    const events = [];
    const lesions = r() < 0.3 ? ['hippocampus'] : [];
    const res = await pllStreamPlasticity('learning something ' + seed, {
      key: 'sk-or-v1-FUZZ', fetchImpl: fetchFor(sseFrom(content, r), r), lesions,
      onEvent: (ev) => events.push(ev.type), firstMs: 2000, idleMs: 2000, totalMs: 4000,
    });
    const tag = `seed ${seed}`;
    assert.ok(res && typeof res === 'object', tag);
    assert.equal(typeof res.ok, 'boolean', tag);
    assert.equal(({}).polluted, undefined, `${tag}: Object.prototype polluted`);
    if (!res.ok) { assert.equal(typeof res.reason, 'string', tag); continue; }
    okCount++;
    assert.ok(res.links.length >= 1 && res.links.length <= PLL_MAX_LINKS, tag);
    assert.ok(res.stages.length >= 1 && res.stages.length <= PLL_MAX_STAGES, tag);
    const ids = new Set(res.links.map((l) => l.id));
    assert.equal(ids.size, res.links.length, `${tag}: duplicate link ids`);
    let rounds = 0;
    for (const l of res.links) {
      assert.ok(KNOWN.has(l.from) && KNOWN.has(l.to) && l.from !== l.to, `${tag}: bad link ${l.from}->${l.to}`);
      assert.ok(l.w0 >= 0.05 && l.w0 <= 0.6, `${tag}: w0 ${l.w0}`);
      assert.equal(l.blocked, lesions.includes(l.from) || lesions.includes(l.to), tag);
    }
    for (const s of res.stages) {
      assert.ok(s.repeats >= 1 && s.repeats <= 4, `${tag}: repeats ${s.repeats}`);
      rounds += s.repeats;
      assert.ok(s.changes.length >= 1 && s.changes.length <= PLL_MAX_CHANGES, tag);
      for (const c of s.changes) {
        assert.ok(ids.has(c.link), `${tag}: change on unknown link ${c.link}`);
        assert.ok(PLL_MECHS[c.mech], `${tag}: unknown mech ${c.mech}`);
        assert.ok(c.dir === 'up' || c.dir === 'down', tag);
        assert.ok(c.amount >= 0.1 && c.amount <= 1, tag);
        if (c.mech === 'replay_consolidation') assert.equal(s.sleep, true, `${tag}: replay outside sleep`);
      }
      assert.ok(s.label.length <= 40 && s.text.length <= 240 && typeof s.plain === 'string' && s.plain.length <= 140, tag);
      assert.ok(!/[()]/.test(s.plain), `${tag}: brackets left in the plain line`);
    }
    assert.ok(rounds <= PLL_MAX_ROUNDS, `${tag}: ${rounds} rounds`);
    // the weight model accepts whatever the validator accepted, and stays in [0,1]
    const sim = plmSimulate(res, { lesions });
    for (const round of sim.rounds) for (const w of Object.values(round.weights)) assert.ok(w >= 0 && w <= 1 && Number.isFinite(w), `${tag}: weight ${w}`);
    assert.equal(events.filter((e) => e === 'link').length, res.links.length, `${tag}: link events vs result`);
  }
  assert.ok(okCount >= N / 5, `only ${okCount}/${N} streams produced a usable scenario; the fuzz is not exercising the success path`);
});

test('plasEsc and the story-card HTML (plasPageHtml / plasChangeRowHtml) never emit live markup for hostile text', () => {
  const scope = loadFullScope(['plasEsc', 'plasPageHtml', 'plasChangeRowHtml', 'pllValidateScenario', 'plmSimulate', 'plpPages']);
  for (const s of NASTY.concat(['<', '>', '"', "'", '&', null, undefined, 42, { toString() { return '<b>'; } }])) {
    const e = scope.plasEsc(s);
    assert.ok(!/[<>"]/.test(e), `plasEsc left markup in ${JSON.stringify(e)}`);
  }
  // the only tags the card template itself writes
  const OWN = /^<\/?(div|span|p|h2|button|details|summary|label|input|ul|li|strong)\b/i;
  const r = rng(7);
  for (let i = 0; i < 200; i++) {
    const pick = (a) => a[Math.floor(r() * a.length)];
    const raw = {
      title: pick(NASTY), hook: pick(NASTY),
      links: [{ id: 'L1', from: 'ffa', to: 'hippocampus', w0: 0.2, role: pick(NASTY) }, { id: 'L2', from: 'a1', to: 'amygdala', w0: 0.3, role: pick(NASTY) }],
      stages: [{ label: pick(NASTY), plain: pick(NASTY), text: pick(NASTY), repeats: 2, sleep: r() < 0.5,
        changes: [{ link: pick(['L1', 'L2', '<x>']), dir: pick(['up', 'down']), mech: pick(Object.keys(PLL_MECHS).concat(['<script>x</script>'])), amount: 0.5 }] }],
    };
    const v = scope.pllValidateScenario(raw);
    if (!v.ok) continue;
    const pages = scope.plpPages(v, scope.plmSimulate(v, { lesions: r() < 0.3 ? ['ffa'] : [] }));
    for (const pg of pages) {
      const html = scope.plasPageHtml(v, pg, { index: 0, total: pages.length, name: pick(NASTY), hook: v.hook, notice: pick(NASTY),
        streaming: r() < 0.5, zoomHere: r() < 0.5, auto: r() < 0.5, lesioned: (id) => id === 'ffa' })
        + pg.changes.map((c) => scope.plasChangeRowHtml(v, c)).join('');
      assert.ok(!/<script/i.test(html), `card emitted <script: ${html}`);
      const tags = html.match(/<\/?[a-z][^>]*>/gi) || [];
      for (const t of tags) assert.ok(OWN.test(t), `card emitted a foreign tag ${t}`);
      for (const t of tags) assert.ok(!/\son[a-z]+=/i.test(t), `event-handler attribute in ${t}`);
      const stripped = html.replace(/<\/?(div|span|p|h2|button|details|summary|label|input|ul|li|strong)\b[^>]*>/gi, '');
      assert.ok(!/[<>]/.test(stripped.replace(/→|←/g, '')), `raw angle bracket left in text: ${stripped}`);
    }
  }
});
