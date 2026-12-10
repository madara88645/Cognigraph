// Plasticity mode's streamed LLM client: prompt contents, request shape, SSE parsing across awkward
// chunk boundaries (mid-line, mid-"data:", mid-UTF-8), partial answers, error mapping, and the rule
// that it never rejects. Everything runs against fake fetch/readers — no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pllSystemPrompt, pllStreamPlasticity, pllAcceptLine, pllNewState, pllValidateScenario,
  PLL_MAX_TOKENS, PLL_MECHS, pllMechSentence, pllPlainLine,
} from '../src/llm/plasticity-llm.js';
import { LLM_ENDPOINT, llmHttpReason, classifyWithOpenRouter } from '../src/llm/openrouter.js';
import { REGIONS } from '../src/data/regions.js';

const KEY = 'sk-or-v1-TESTKEY-plasticity';

const LINES = [
  '{"t":"meta","title":"Learning “Hej” in Danish → ø","kind":"fact","confidence":0.55}',
  '{"t":"link","id":"L1","from":"a1","to":"wernicke","w0":0.2,"role":"sound to word 🙂"}',
  '{"t":"link","id":"L2","from":"wernicke","to":"hippocampus","w0":0.2,"role":"word into the index"}',
  '{"t":"stage","label":"First hearing","repeats":2,"sleep":false,"changes":[{"link":"L1","dir":"up","mech":"hebbian_ltp","amount":0.6}],"text":"The sound and the word arrive together, so the link strengthens (LTP)."}',
  '{"t":"stage","label":"Sleep","repeats":1,"sleep":true,"changes":[{"link":"L2","dir":"up","mech":"replay_consolidation","amount":0.5}],"text":"Replay during sleep."}',
  '{"t":"end","takeaway":"Repetition and sleep both help.","rationale":"Likely, in most textbook accounts."}',
];

function sseOf(contentLines, { done = true, comment = true } = {}) {
  const content = contentLines.join('\n') + '\n';
  // split the content into small deltas so lines straddle SSE events
  const deltas = [];
  for (let i = 0; i < content.length; i += 17) deltas.push(content.slice(i, i + 17));
  let s = comment ? ': OPENROUTER PROCESSING\n\n' : '';
  for (const d of deltas) s += 'data: ' + JSON.stringify({ choices: [{ delta: { content: d } }] }) + '\n\n';
  if (done) s += 'data: [DONE]\n\n';
  return s;
}

/** A body whose reader hands out the given byte chunks. */
function readerBody(bytes, chunkSizes) {
  let i = 0, k = 0;
  return {
    getReader() {
      return {
        async read() {
          if (i >= bytes.length) return { done: true, value: undefined };
          const n = chunkSizes[k++ % chunkSizes.length];
          const v = bytes.slice(i, i + n); i += n;
          return { done: false, value: v };
        },
        cancel() {},
      };
    },
  };
}

function streamFetch(sse, chunkSizes = [7, 1, 3, 64, 2, 5], calls) {
  const bytes = new TextEncoder().encode(sse);
  return async (url, init) => {
    if (calls) calls.push({ url, init });
    return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: readerBody(bytes, chunkSizes) };
  };
}

test('prompt lists every REGIONS id and all five mechanisms; the lesion line only appears with lesions', () => {
  const p = pllSystemPrompt([]);
  for (const r of REGIONS) assert.ok(p.includes('  ' + r.id + ' — '), 'missing ' + r.id);
  for (const m of Object.keys(PLL_MECHS)) assert.ok(p.includes(m), 'missing mech ' + m);
  assert.ok(!p.includes('LESIONS'));
  const q = pllSystemPrompt(['hippocampus']);
  assert.ok(q.includes('LESIONS') && q.includes('in the Atlas: hippocampus.'));
});

test('request shape: endpoint, stream:true, model resolution, sampling params, max_tokens, no response_format; key only in Authorization', async () => {
  const calls = [];
  await pllStreamPlasticity('a new word', { key: KEY, model: 'openai/gpt-4o', fetchImpl: streamFetch(sseOf(LINES), [999], calls) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, LLM_ENDPOINT);
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.stream, true);
  assert.equal(body.model, 'openai/gpt-6-luna', 'a retiring id maps to Luna');
  assert.equal(body.temperature, undefined);
  assert.deepEqual(body.reasoning, { effort: 'none' });
  assert.equal(body.max_tokens, PLL_MAX_TOKENS);
  assert.equal(body.max_tokens, 1200);
  assert.equal(body.response_format, undefined);
  assert.equal(body.messages[1].content, 'What is being learned: a new word');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer ' + KEY);
  assert.ok(!calls[0].init.body.includes(KEY), 'key must not be in the body');
  const other = [];
  await pllStreamPlasticity('x', { key: KEY, model: 'anthropic/claude-haiku-4.5', fetchImpl: streamFetch(sseOf(LINES), [999], other) });
  const b2 = JSON.parse(other[0].init.body);
  assert.equal(b2.temperature, 0.4);
  assert.equal(b2.reasoning, undefined);
});

test('SSE split at every awkward boundary (mid-line, mid-data:, mid-UTF-8) yields the same story', async () => {
  const sse = sseOf(LINES);
  let ref = null;
  for (const sizes of [[1], [2, 3], [5, 1, 9], [13], [64, 1], [4096]]) {
    const r = await pllStreamPlasticity('word', { key: KEY, fetchImpl: streamFetch(sse, sizes) });
    assert.equal(r.ok, true, 'sizes ' + sizes);
    assert.equal(r.partial, false);
    assert.equal(r.links.length, 2);
    assert.equal(r.stages.length, 2);
    assert.equal(r.title, 'Learning “Hej” in Danish → ø');
    assert.equal(r.links[0].role, 'sound to word 🙂');
    if (ref) assert.deepEqual(r, ref); else ref = r;
  }
});

test('events arrive in order meta → links → stages → end; a change to an undeclared link is dropped', async () => {
  const lines = LINES.slice();
  lines.splice(1, 0, '{"t":"stage","label":"too early","changes":[{"link":"L1","dir":"up","mech":"ltp","amount":0.5}]}');
  const seen = [];
  const r = await pllStreamPlasticity('w', { key: KEY, fetchImpl: streamFetch(sseOf(lines)), onEvent: (e) => { if (e.type !== 'progress') seen.push(e.type); } });
  assert.deepEqual(seen, ['meta', 'link', 'link', 'stage', 'stage', 'end']);
  assert.equal(r.dropped.changes, 1);
  assert.equal(r.dropped.stages, 1);
});

test('an onEvent that throws does not reject the promise', async () => {
  const r = await pllStreamPlasticity('w', { key: KEY, fetchImpl: streamFetch(sseOf(LINES)), onEvent: () => { throw new Error('boom'); } });
  assert.equal(r.ok, true);
});

test('[DONE] ends the stream; comments are ignored; missing [DONE] and end line → partial', async () => {
  const r = await pllStreamPlasticity('w', { key: KEY, fetchImpl: streamFetch(sseOf(LINES.slice(0, 4), { done: false })) });
  assert.equal(r.ok, true);
  assert.equal(r.partial, true);
  const tail = sseOf(LINES) + 'data: ' + JSON.stringify({ choices: [{ delta: { content: '{"t":"link","from":"v1","to":"v4"}\n' } }] }) + '\n\n';
  const r2 = await pllStreamPlasticity('w', { key: KEY, fetchImpl: streamFetch(tail) });
  assert.equal(r2.links.length, 2, 'content after [DONE] is ignored');
});

test('an error payload mid-stream keeps the stages that already arrived, partial:true', async () => {
  const head = sseOf(LINES.slice(0, 4), { done: false });
  const sse = head + 'data: {"error":{"message":"Provider returned error"}}\n\n' + sseOf(LINES.slice(4), { comment: false });
  const r = await pllStreamPlasticity('w', { key: KEY, fetchImpl: streamFetch(sse) });
  assert.equal(r.ok, true);
  assert.equal(r.partial, true);
  assert.equal(r.stages.length, 1);
  assert.match(r.reason, /^OpenRouter: Provider returned error/);
});

test('a truncated final line is discarded, and code fences inside the content are tolerated', async () => {
  const lines = ['```jsonl', ...LINES.slice(0, 4), '```', '{"t":"stage","label":"cut","changes":[{"link":"L1","dir":"up","mech":"ltp"'];
  const content = lines.join('\n');   // no trailing newline: the last line is cut mid-object
  const sse = 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n';
  const r = await pllStreamPlasticity('w', { key: KEY, fetchImpl: streamFetch(sse) });
  assert.equal(r.ok, true);
  assert.equal(r.stages.length, 1);
  assert.equal(r.stages[0].label, 'First hearing');
});

test('non-streamed application/json completion works (res.text path)', async () => {
  const f = async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' },
    text: async () => JSON.stringify({ choices: [{ message: { content: LINES.join('\n') } }] }) });
  const r = await pllStreamPlasticity('w', { key: KEY, fetchImpl: f });
  assert.equal(r.ok, true);
  assert.equal(r.partial, false);
  assert.equal(r.stages.length, 2);
});

test('a model that ignores JSON Lines and returns one object is rescued', async () => {
  const obj = { title: 'One blob', kind: 'skill', links: [{ id: 'A', from: 's1', to: 'cerebellum' }],
    stages: [{ label: 'x', changes: [{ link: 'A', dir: 'down', mech: 'error' }] }], takeaway: 't' };
  const f = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: 'Here you go:\n```json\n' + JSON.stringify(obj, null, 2) + '\n```' } }] }) });
  const r = await pllStreamPlasticity('w', { key: KEY, fetchImpl: f });
  assert.equal(r.ok, true);
  assert.equal(r.title, 'One blob');
  assert.equal(r.stages[0].changes[0].mech, 'error_driven');
});

test('HTTP errors map to llmHttpReason; TypeError → blocked; abort → aborted; missing inputs match classifyWithOpenRouter', async () => {
  for (const status of [401, 402, 404, 429, 500]) {
    const r = await pllStreamPlasticity('w', { key: KEY, fetchImpl: async () => ({ ok: false, status }) });
    assert.equal(r.ok, false); assert.equal(r.status, status); assert.equal(r.reason, llmHttpReason(status));
  }
  const b = await pllStreamPlasticity('w', { key: KEY, fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  assert.equal(b.blocked, true);
  const ctl = new AbortController();
  const p = pllStreamPlasticity('w', { key: KEY, signal: ctl.signal, fetchImpl: () => new Promise(() => {}) });
  ctl.abort();
  const a = await p;
  assert.equal(a.aborted, true);
  for (const [text, opts] of [['w', { key: '' }], ['', { key: KEY }], ['w', { key: KEY, fetchImpl: null }]]) {
    const mine = await pllStreamPlasticity(text, { ...opts, fetchImpl: opts.fetchImpl === null ? undefined : opts.fetchImpl });
    const theirs = await classifyWithOpenRouter(text, { ...opts, fetchImpl: opts.fetchImpl === null ? undefined : opts.fetchImpl });
    assert.equal(mine.ok, false);
    assert.equal(mine.reason, theirs.reason);
  }
});

test('user Stop after two stages keeps what arrived', async () => {
  const ctl = new AbortController();
  const content = LINES.slice(0, 5).join('\n') + '\n';
  const bytes = new TextEncoder().encode('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n');
  let n = 0;
  const f = async () => ({ ok: true, status: 200, body: { getReader: () => ({
    read: () => (n++ === 0 ? Promise.resolve({ done: false, value: bytes }) : new Promise(() => {})), cancel() {} }) } });
  const p = pllStreamPlasticity('w', { key: KEY, fetchImpl: f, signal: ctl.signal,
    onEvent: (e) => { if (e.type === 'stage' && e.sofar.stages === 2) setTimeout(() => ctl.abort(), 0); } });
  const r = await p;
  assert.equal(r.ok, true);
  assert.equal(r.partial, true);
  assert.equal(r.aborted, true);
  assert.equal(r.stages.length, 2);
});

test('first-byte timeout with nothing arrived returns timedOut and the 12-second sentence', async () => {
  const r = await pllStreamPlasticity('w', { key: KEY, firstMs: 30, fetchImpl: () => new Promise(() => {}) });
  assert.equal(r.ok, false);
  assert.equal(r.timedOut, 'first');
  assert.match(r.reason, /didn’t answer within/);
});

test('idle gap timeout after some stages keeps the partial story', async () => {
  const content = LINES.slice(0, 4).join('\n') + '\n';
  const bytes = new TextEncoder().encode('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n');
  let n = 0;
  const f = async () => ({ ok: true, status: 200, body: { getReader: () => ({
    read: () => (n++ === 0 ? Promise.resolve({ done: false, value: bytes }) : new Promise(() => {})), cancel() {} }) } });
  const r = await pllStreamPlasticity('w', { key: KEY, fetchImpl: f, idleMs: 30 });
  assert.equal(r.ok, true);
  assert.equal(r.partial, true);
  assert.equal(r.timedOut, 'idle');
});

test('line rules: synonyms, coerced directions, sleep forced by replay, id reassignment, lesion flag, rounds cap', () => {
  const st = pllNewState({ lesions: ['hippocampus'] });
  pllAcceptLine('- {"t":"link","id":"bad id!","from":"ffa","to":"hippocampus","w0":9},', st);
  pllAcceptLine('{"from":"ffa","to":"hippocampus"}', st);      // duplicate pair
  pllAcceptLine('{"from":"ffa","to":"ffa"}', st);              // same ends
  pllAcceptLine('{"from":"nope","to":"v1"}', st);              // unknown id
  assert.equal(st.links.length, 1);
  assert.equal(st.links[0].id, 'L1');
  assert.equal(st.links[0].w0, 0.6);
  assert.equal(st.links[0].blocked, true);
  assert.equal(st.dropped.links, 3);
  assert.equal(st.dropped.region_ids, 1);
  const r = pllAcceptLine('{"changes":[{"link":"L1","dir":"down","mech":"Replay","amount":5}],"repeats":9}', st);
  assert.equal(r.type, 'stage');
  assert.equal(r.item.sleep, true);
  assert.equal(r.item.repeats, 4);
  assert.equal(r.item.changes[0].dir, 'up');
  assert.equal(r.item.changes[0].amount, 1);
  assert.equal(st.dropped.coerced, 1);
  for (let i = 0; i < 6; i++) pllAcceptLine('{"changes":[{"link":"L1","mech":"ltp"}],"repeats":4}', st);
  assert.equal(st.stages.length, 4, 'rounds capped at 16');
  assert.equal(st.stages.reduce((a, s) => a + s.repeats, 0), 16);
  assert.equal(pllValidateScenario(null).ok, false);
});

// ---- two levels of text: plain by default, the terms one tap away ----

test('prompt asks for a beginner reader, two levels (plain + text), a hook, one change in the first stage, and bans jargon in plain', () => {
  const p = pllSystemPrompt([]);
  assert.ok(/curious beginner/.test(p) && /15-year-old/.test(p));
  for (const k of ['"plain"', '"hook"', '"takeaway_detail"']) assert.ok(p.includes(k), 'prompt example lacks ' + k);
  assert.ok(/FIRST stage has exactly one change/.test(p));
  assert.ok(/In plain NEVER use abbreviations \(LTP, LTD, FFA, M1, S1, PFC\)/.test(p));
  assert.ok(!/neuroscience educator/.test(p), 'the old persona invited jargon');
});

test('validator: plain is kept, stripped of bracketed terms and capped at a sentence; missing plain falls back to a plain mechanism sentence', () => {
  const st = pllNewState();
  pllAcceptLine('{"t":"link","id":"L1","from":"ffa","to":"hippocampus","w0":0.2,"role":"face → memory hub"}', st);
  const withPlain = pllAcceptLine(JSON.stringify({ t: 'stage', label: 'You hear it once', repeats: 1,
    changes: [{ link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.5 }],
    plain: 'The face and name arrive together (LTP), so the link gets stronger.', text: 'Detail with terms (LTP).' }), st);
  assert.equal(withPlain.item.plain, 'The face and name arrive together, so the link gets stronger.');
  assert.equal(withPlain.item.text, 'Detail with terms (LTP).');
  const noPlain = pllAcceptLine(JSON.stringify({ t: 'stage', label: 'Old model', repeats: 1,
    changes: [{ link: 'L1', dir: 'up', mech: 'ltp', amount: 0.5 }],
    text: 'Face and name arrive together, so the hippocampus links them (LTP). A second sentence.' }), st);
  assert.equal(noPlain.item.plain, pllMechSentence('hebbian_ltp', 'up'));
  assert.ok(!/hippocampus|LTP/.test(noPlain.item.plain), 'the fallback never copies the science text');
  assert.equal(pllPlainLine('', 'First sentence (LTP). Second.'), 'First sentence.', 'old saved stories with no changes info still get a line');
  const long = 'This sentence is about the memory hub and it keeps going for quite a while. ' + 'More words here again '.repeat(12);
  const capped = pllAcceptLine(JSON.stringify({ t: 'stage', label: 'Long', repeats: 1,
    changes: [{ link: 'L1', dir: 'up', mech: 'ltp', amount: 0.5 }], plain: long, text: long + long + long + long }), st);
  assert.equal(capped.item.plain, 'This sentence is about the memory hub and it keeps going for quite a while.');
  assert.ok(capped.item.text.length <= 240);
  assert.equal(st.dropped.trimmed, 1, 'an over-long stage is counted once under dropped.trimmed');
});

test('validator: hook and takeaway_detail are accepted, capped and screened; absent fields default to empty', () => {
  const v = pllValidateScenario({
    title: 'T', hook: 'You meet someone new and hear their name. '.repeat(5),
    links: [{ id: 'L1', from: 'ffa', to: 'hippocampus', w0: 0.2, role: 'r' }],
    stages: [{ label: 'S', repeats: 1, changes: [{ link: 'L1', dir: 'up', mech: 'ltp', amount: 0.5 }], text: 'x.' }],
    takeaway: 'Short (with a term).', takeaway_detail: 'You should take this medication for your diagnosis.',
  });
  assert.ok(v.hook.length <= 90 && v.hook.startsWith('You meet someone new'));
  assert.equal(v.takeaway, 'Short.');
  assert.ok(v.takeaway_detail.length > 0);
  assert.ok(v.screened.fields.includes('takeaway_detail'), JSON.stringify(v.screened));
  const bare = pllValidateScenario({ links: [{ from: 'ffa', to: 'hippocampus' }], stages: [{ changes: [{ link: 'L1', mech: 'ltp' }], text: 'Only text here.' }] });
  assert.equal(bare.hook, '');
  assert.equal(bare.takeaway_detail, '');
  assert.equal(bare.stages[0].plain, pllMechSentence('hebbian_ltp', 'up'));
  for (const m of ['hebbian_ltp', 'ltd', 'dopamine_gated', 'error_driven', 'replay_consolidation', 'x'])
    for (const d of ['up', 'down']) assert.ok(!/LTP|LTD|dopamine|synap|potentiation|cerebell|hippocamp/i.test(pllMechSentence(m, d)), m + d);
  assert.match(pllMechSentence('error_driven', 'down'), /weakens/);
  assert.match(pllMechSentence('error_driven', 'up'), /stronger/);
});

test('mechanism words on screen are plain and follow the direction', async () => {
  const { pllMechPlain } = await import('../src/llm/plasticity-llm.js');
  assert.equal(pllMechPlain('hebbian_ltp', 'up'), 'used together → stronger');
  assert.equal(pllMechPlain('ltd', 'down'), 'used less → weaker');
  assert.equal(pllMechPlain('dopamine_gated', 'up'), 'a good surprise makes it stick');
  assert.equal(pllMechPlain('dopamine_gated', 'down'), 'worse than expected → weaker');
  for (const m of Object.keys(PLL_MECHS)) for (const d of ['up', 'down']) assert.ok(!/\b(LTP|LTD|dopamine|consolidation)\b/i.test(pllMechPlain(m, d)), m + d);
});
