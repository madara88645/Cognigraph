// Plasticity mode's language-model client: a streamed request that asks a model for a short story of
// how CONNECTIONS between brain regions change with practice, written as JSON Lines so every finished
// line can be validated and animated the moment it arrives.
//
// Rules this file keeps (same as openrouter.js):
//   * the key is passed in by the caller, used only in the Authorization header of one POST to
//     openrouter.ai, and never logged or put anywhere else;
//   * nothing here throws or rejects — every failure is `{ok:false, reason}` in plain English;
//   * every byte the model sends is hostile: unknown region ids are dropped, numbers clamped, counts
//     and text capped, objects rebuilt from named own keys only (so `__proto__` is inert). The CONTENT
//     is not fact-checked — llmScreenText() only flags diagnostic wording so the UI can add a note.
import { REGIONS } from '../data/regions.js';
import { LLM_ENDPOINT, llmResolveModel, llmSamplingParams, llmRegionCatalogue, llmScreenText, llmText, llmExtractJson, llmHttpReason, llmReferer, } from './openrouter.js';

export const PLL_MAX_PROMPT_CHARS = 600;
export const PLL_MAX_TOKENS = 1200;
export const PLL_TEMPERATURE = 0.4;
export const PLL_FIRST_MS = 12000;     // nothing at all arrived
export const PLL_IDLE_MS = 10000;      // gap between two chunks
export const PLL_TOTAL_MS = 40000;     // whole answer
export const PLL_MAX_LINKS = 6;
export const PLL_MAX_STAGES = 6;
export const PLL_MAX_CHANGES = 3;
export const PLL_MAX_ROUNDS = 16;
export const PLL_MAX_LINE = 2000;
export const PLL_MAX_CONTENT = 24000;
export const PLL_KINDS = ['fact', 'skill', 'habit', 'association', 'other'];

/** The five mechanisms, with the direction a change of that kind must have (null = either). */
export const PLL_MECHS = Object.freeze({
  hebbian_ltp: { dir: 'up', short: 'LTP', name: 'Long-term potentiation',
    line: 'Long-term potentiation: a connection used while its target is active gets stronger.' },
  ltd: { dir: 'down', short: 'LTD', name: 'Long-term depression',
    line: 'Long-term depression: a connection that isn’t helping gets weaker.' },
  dopamine_gated: { dir: null, def: 'up', short: 'Dopamine-gated', name: 'Three-factor learning rule',
    line: 'The change only sticks if a dopamine “better than expected” signal arrives soon after.' },
  error_driven: { dir: null, def: 'down', short: 'Error-driven', name: 'Error-driven learning',
    line: 'A mistake sends an error signal that weakens the connections behind it.' },
  replay_consolidation: { dir: 'up', short: 'Sleep replay', name: 'Memory replay',
    line: 'While you sleep, the hippocampus replays the day and cortex slowly learns it.' },
});

const PLL_SYNONYMS = {
  ltp: 'hebbian_ltp', stdp: 'hebbian_ltp', hebbian: 'hebbian_ltp', hebbian_ltp: 'hebbian_ltp',
  ltd: 'ltd', depression: 'ltd',
  three_factor: 'dopamine_gated', reward: 'dopamine_gated', dopamine: 'dopamine_gated', dopamine_gated: 'dopamine_gated',
  cerebellar: 'error_driven', supervised: 'error_driven', error: 'error_driven', error_driven: 'error_driven',
  replay: 'replay_consolidation', consolidation: 'replay_consolidation', sleep: 'replay_consolidation',
  replay_consolidation: 'replay_consolidation',
};

/* ---------- prompt ---------- */

export function pllSystemPrompt(lesions) {
  const ids = (Array.isArray(lesions) ? lesions : []).filter((id) => typeof id === 'string' && id);
  const lesionLine = ids.length
    ? `\n\nLESIONS — the reader has switched these regions off in the Atlas: ${ids.join(', ')}. Do not route learning through them where another route is plausible, and if a kind of learning depends on them, say in the rationale that it would be impaired.`
    : '';
  return `You are a neuroscience educator writing for CogniGraph, an educational 3D brain. The reader describes something being learned. You reply with a short, plausible teaching story of HOW CONNECTIONS BETWEEN BRAIN REGIONS CHANGE with practice. The app animates your story and computes the numbers itself; you only choose the regions, the connections, the mechanisms and the words.

ALLOWED REGION IDS — use only these, spelled exactly. Any other id is discarded by the app.
${llmRegionCatalogue()}${lesionLine}

ALLOWED MECHANISMS (use these exact names)
  hebbian_ltp — long-term potentiation: a connection used while its target is active gets stronger ("cells that fire together wire together")
  ltd — long-term depression: a connection that is unused or mistimed gets weaker
  dopamine_gated — three-factor learning: a strengthening that only sticks if a dopamine "better than expected" signal arrives soon after
  error_driven — an error signal (for example climbing fibres in the cerebellum) adjusts the connections that produced a mistake
  replay_consolidation — during sleep or rest the hippocampus replays the episode and cortical connections slowly strengthen

OUTPUT — JSON Lines: one complete JSON object per line, no markdown fences, no text before, between or after the lines. Write the lines in this order:
{"t":"meta","title":"short name","kind":"fact","confidence":0.5}
{"t":"link","id":"L1","from":"ffa","to":"hippocampus","w0":0.2,"role":"face into the memory index"}
{"t":"stage","label":"First try","repeats":2,"sleep":false,"changes":[{"link":"L1","dir":"up","mech":"hebbian_ltp","amount":0.6}],"text":"One or two plain sentences."}
{"t":"end","takeaway":"One sentence the reader should remember.","rationale":"Two hedged sentences on why these regions and mechanisms."}

RULES
1. kind is one of: fact, skill, habit, association, other.
2. Write 2 to 6 link lines BEFORE the first stage line. A link joins two DIFFERENT allowed ids and should be a real anatomical route (direct, or through one relay you mention in role). w0 is its starting strength, 0.05 to 0.6; use 0.2 if unsure. role is at most 8 words.
3. Then 2 to 6 stage lines in the order they happen. Each stage has 1 to 3 changes; every change names a link id you already declared. dir is "up" or "down". amount is 0.1 to 1, how big this change is compared with the others. repeats is 1 to 4: how many practice rounds this stage lasts.
4. Use replay_consolidation only in a stage with "sleep":true. Use dopamine_gated only where a reward or a better-than-expected outcome actually occurs.
5. text: at most 200 characters of plain English for a first-year student. Explain any technical term in the same sentence. label: at most 5 words.
6. Hedge ("likely", "in most textbook accounts"). Do not invent numbers of synapses, percentages, concentrations or study results.
7. This is an educational visualisation, not medical software. Never diagnose, never suggest treatment, never address the reader as a patient.
8. If the description is not about learning anything, set confidence to 0.2 or below and tell a generic three-stage story of learning a new fact.`;
}

/* ---------- validation ---------- */

let pllIdCache = null;
function pllKnownIds() {
  if (!pllIdCache) pllIdCache = new Set(REGIONS.map((r) => r.id));
  return pllIdCache;
}

function pllHas(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
function pllGet(o, k) { return pllHas(o, k) ? o[k] : undefined; }

function pllNum(v, fallback) {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() ? Number(v) : NaN);
  return Number.isFinite(n) ? n : fallback;
}
function pllClamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
function pllRound(x, d) { const m = Math.pow(10, d); return Math.round(x * m) / m; }

/** Fresh validator state. Pure data; one per stream or per validated object. */
export function pllNewState(opts = {}) {
  const lesions = new Set((opts.lesions instanceof Set ? Array.from(opts.lesions)
    : (Array.isArray(opts.lesions) ? opts.lesions : [])).filter((x) => typeof x === 'string'));
  return {
    lesions,
    meta: null,
    links: [],
    linkIndex: new Map(),
    pairs: new Set(),
    stages: [],
    rounds: 0,
    end: null,
    accepted: 0,
    dropped: { lines: 0, region_ids: 0, links: 0, changes: 0, stages: 0, capped: 0, coerced: 0 },
  };
}

function pllType(o) {
  const t = pllGet(o, 't');
  if (typeof t === 'string') {
    const k = t.trim().toLowerCase();
    if (k === 'meta' || k === 'link' || k === 'stage' || k === 'end') return k;
    return null;
  }
  if (pllHas(o, 'from') && pllHas(o, 'to')) return 'link';
  if (pllHas(o, 'changes')) return 'stage';
  if (pllHas(o, 'takeaway')) return 'end';
  if (pllHas(o, 'title')) return 'meta';
  return null;
}

function pllRegion(v, st) {
  const id = typeof v === 'string' ? v.trim() : '';
  if (!id || !pllKnownIds().has(id)) { st.dropped.region_ids++; return null; }
  return id;
}

function pllAcceptMeta(o, st) {
  if (st.meta) return null;
  const kindRaw = pllGet(o, 'kind');
  const kind = typeof kindRaw === 'string' && PLL_KINDS.indexOf(kindRaw.trim().toLowerCase()) >= 0
    ? kindRaw.trim().toLowerCase() : 'other';
  st.meta = {
    title: llmText(pllGet(o, 'title'), 80) || 'Your learning story',
    kind,
    confidence: pllRound(pllClamp(pllNum(pllGet(o, 'confidence'), 0.5), 0, 1), 2),
  };
  return { type: 'meta', item: st.meta };
}

function pllAcceptLink(o, st) {
  if (st.links.length >= PLL_MAX_LINKS) { st.dropped.capped++; return null; }
  const from = pllRegion(pllGet(o, 'from'), st);
  const to = pllRegion(pllGet(o, 'to'), st);
  if (!from || !to || from === to) { st.dropped.links++; return null; }
  const pair = from + '>' + to;
  if (st.pairs.has(pair)) { st.dropped.links++; return null; }
  const rawId = pllGet(o, 'id');
  let id = (typeof rawId === 'string' && /^[A-Za-z0-9_-]{1,8}$/.test(rawId.trim())) ? rawId.trim() : '';
  if (!id || st.linkIndex.has(id)) {
    let n = st.links.length + 1;
    while (st.linkIndex.has('L' + n)) n++;
    id = 'L' + n;
  }
  const link = {
    id, from, to,
    w0: pllRound(pllClamp(pllNum(pllGet(o, 'w0'), 0.2), 0.05, 0.6), 3),
    role: llmText(pllGet(o, 'role'), 60),
    blocked: st.lesions.has(from) || st.lesions.has(to),
  };
  st.pairs.add(pair);
  st.linkIndex.set(id, st.links.length);
  st.links.push(link);
  return { type: 'link', item: link };
}

function pllAcceptChange(c, st, stageCtx) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  const linkRaw = pllGet(c, 'link');
  const linkId = typeof linkRaw === 'string' ? linkRaw.trim() : '';
  if (!linkId || !st.linkIndex.has(linkId)) return null;
  const mRaw = pllGet(c, 'mech');
  const mech = typeof mRaw === 'string' ? PLL_SYNONYMS[mRaw.trim().toLowerCase()] : undefined;
  if (!mech) return null;
  const info = PLL_MECHS[mech];
  const dRaw = pllGet(c, 'dir');
  const dIn = typeof dRaw === 'string' ? dRaw.trim().toLowerCase() : '';
  let dir;
  if (info.dir) {
    dir = info.dir;
    if (dIn && dIn !== info.dir) st.dropped.coerced++;
  } else {
    dir = (dIn === 'up' || dIn === 'down') ? dIn : info.def;
  }
  if (mech === 'replay_consolidation') stageCtx.needsSleep = true;
  return {
    link: linkId, dir, mech,
    amount: pllRound(pllClamp(pllNum(pllGet(c, 'amount'), 0.5), 0.1, 1), 3),
  };
}

function pllAcceptStage(o, st) {
  if (st.stages.length >= PLL_MAX_STAGES) { st.dropped.capped++; return null; }
  const rawChanges = pllGet(o, 'changes');
  const list = Array.isArray(rawChanges) ? rawChanges : [];
  const ctx = { needsSleep: false };
  const changes = [];
  for (const c of list) {
    if (changes.length >= PLL_MAX_CHANGES) { st.dropped.changes++; continue; }
    const ok = pllAcceptChange(c, st, ctx);
    if (ok) changes.push(ok); else st.dropped.changes++;
  }
  if (!changes.length) { st.dropped.stages++; return null; }
  let repeats = Math.round(pllClamp(pllNum(pllGet(o, 'repeats'), 2), 1, 4));
  const room = PLL_MAX_ROUNDS - st.rounds;
  if (repeats > room) repeats = room;
  if (repeats <= 0) { st.dropped.capped++; return null; }
  const n = st.stages.length + 1;
  const stage = {
    label: llmText(pllGet(o, 'label'), 40) || ('Stage ' + n),
    repeats,
    sleep: pllGet(o, 'sleep') === true || ctx.needsSleep,
    text: llmText(pllGet(o, 'text'), 240),
    changes,
  };
  st.rounds += repeats;
  st.stages.push(stage);
  return { type: 'stage', item: stage };
}

function pllAcceptEnd(o, st) {
  if (st.end) return null;
  st.end = {
    takeaway: llmText(pllGet(o, 'takeaway'), 160),
    rationale: llmText(pllGet(o, 'rationale'), 400),
  };
  return { type: 'end', item: st.end };
}

/** Accept one already-parsed object. Returns {type, item} or null (and counts why). Never throws. */
export function pllAcceptObject(o, st) {
  try {
    if (!o || typeof o !== 'object' || Array.isArray(o)) { st.dropped.lines++; return null; }
    const t = pllType(o);
    let r = null;
    if (t === 'meta') r = pllAcceptMeta(o, st);
    else if (t === 'link') r = pllAcceptLink(o, st);
    else if (t === 'stage') r = pllAcceptStage(o, st);
    else if (t === 'end') r = pllAcceptEnd(o, st);
    else st.dropped.lines++;
    if (r) st.accepted++;
    return r;
  } catch (err) {
    try { st.dropped.lines++; } catch (e2) { /* state itself is broken */ }
    return null;
  }
}

/** Parse one line of model content. Returns {type, item} or null. Pure; never throws. */
export function pllAcceptLine(line, st) {
  try {
    if (typeof line !== 'string') return pllAcceptObject(line, st);
    let s = line.trim();
    if (!s || s.startsWith('```')) return null;
    if (s.length > PLL_MAX_LINE) { st.dropped.lines++; return null; }
    s = s.replace(/^(?:[-*]\s+|data:\s*)/, '');
    if (s[0] !== '{') { if (/[{}]/.test(s)) st.dropped.lines++; return null; }
    s = s.replace(/,\s*$/, '');
    let o;
    try { o = JSON.parse(s); } catch (err) { st.dropped.lines++; return null; }
    return pllAcceptObject(o, st);
  } catch (err) {
    try { st.dropped.lines++; } catch (e2) { /* ignore */ }
    return null;
  }
}

/** Shape the validator state into the result the mode renders. */
export function pllFinish(st, extra = {}) {
  const fields = [];
  const screen = (v, name) => { if (v && llmScreenText(v).flagged) fields.push(name); };
  const meta = st.meta || { title: 'Your learning story', kind: 'other', confidence: 0.5 };
  screen(meta.title, 'title');
  st.links.forEach((l, i) => screen(l.role, 'links[' + i + '].role'));
  st.stages.forEach((s, i) => { screen(s.label, 'stages[' + i + '].label'); screen(s.text, 'stages[' + i + '].text'); });
  const end = st.end || { takeaway: '', rationale: '' };
  screen(end.takeaway, 'takeaway');
  screen(end.rationale, 'rationale');
  const ok = st.links.length >= 1 && st.stages.length >= 1;
  const out = {
    ok,
    partial: !!extra.partial && ok,
    source: extra.source || 'llm',
    model: extra.model || null,
    title: meta.title,
    kind: meta.kind,
    confidence: meta.confidence,
    links: st.links.map((l) => ({ id: l.id, from: l.from, to: l.to, w0: l.w0, role: l.role, blocked: l.blocked })),
    stages: st.stages.map((s) => ({ label: s.label, repeats: s.repeats, sleep: s.sleep, text: s.text,
      changes: s.changes.map((c) => ({ link: c.link, dir: c.dir, mech: c.mech, amount: c.amount })) })),
    takeaway: end.takeaway,
    rationale: end.rationale,
    dropped: Object.assign({}, st.dropped),
    screened: { flagged: fields.length > 0, fields },
  };
  if (!ok) out.reason = extra.reason || 'The model’s answer could not be used (no recognised regions or changes).';
  else if (extra.reason) out.reason = extra.reason;
  return out;
}

/** Feed a whole scenario object (built-in template or a model that ignored JSON Lines). */
function pllFeedObject(obj, st, emit) {
  const send = (r) => { if (r && emit) emit(r); };
  if (Array.isArray(obj)) { for (const it of obj.slice(0, 64)) send(pllAcceptObject(it, st)); return; }
  if (!obj || typeof obj !== 'object') return;
  const meta = { t: 'meta' };
  for (const k of ['title', 'kind', 'confidence']) if (pllHas(obj, k)) meta[k] = obj[k];
  if (pllHas(obj, 'title') || pllHas(obj, 'kind')) send(pllAcceptObject(meta, st));
  const links = pllGet(obj, 'links');
  if (Array.isArray(links)) for (const l of links.slice(0, 32)) send(pllAcceptObject(Object.assign({}, l && typeof l === 'object' && !Array.isArray(l) ? l : {}, { t: 'link' }), st));
  const stages = pllGet(obj, 'stages');
  if (Array.isArray(stages)) for (const s of stages.slice(0, 32)) send(pllAcceptObject(Object.assign({}, s && typeof s === 'object' && !Array.isArray(s) ? s : {}, { t: 'stage' }), st));
  if (pllHas(obj, 'takeaway') || pllHas(obj, 'rationale')) {
    send(pllAcceptObject({ t: 'end', takeaway: pllGet(obj, 'takeaway'), rationale: pllGet(obj, 'rationale') }, st));
  }
}

/** Validate a whole object through the same line rules. Never throws. */
export function pllValidateScenario(obj, opts = {}) {
  const st = pllNewState(opts);
  try { pllFeedObject(obj, st, null); } catch (err) { /* counted below as unusable */ }
  return pllFinish(st, { source: opts.source || 'local', model: opts.model || null });
}

/** Rescue a reply that ignored JSON Lines: a single object with links/stages, or an array of lines. */
function pllRescue(content, st, emit) {
  let s = String(content || '').trim();
  const fence = s.match(/```(?:json|jsonl|JSON)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  let parsed = null;
  try { parsed = JSON.parse(s); } catch (err) { parsed = llmExtractJson(s); }
  if (parsed && typeof parsed === 'object') pllFeedObject(parsed, st, emit);
}

/* ---------- streaming request ---------- */

function pllAbortError() { const e = new Error('aborted'); e.name = 'AbortError'; return e; }

/** Resolve with the promise, or reject as soon as the signal aborts (mock readers ignore signals). */
function pllRace(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(pllAbortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(pllAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then((v) => { signal.removeEventListener('abort', onAbort); resolve(v); },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e); });
  });
}

/**
 * Ask the model for a plasticity story and stream it. Resolves to a validated result; never rejects.
 * @param {string} text
 * @param {object} opts {key, model, lesions, fetchImpl, signal, onEvent, firstMs, idleMs, totalMs}
 */
export async function pllStreamPlasticity(text, opts = {}) {
  const key = String(opts.key == null ? '' : opts.key).trim();
  const model = llmResolveModel(opts.model);
  const content0 = String(text == null ? '' : text).trim().slice(0, PLL_MAX_PROMPT_CHARS);
  const doFetch = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  const lesions = (opts.lesions instanceof Set ? Array.from(opts.lesions) : (Array.isArray(opts.lesions) ? opts.lesions : []))
    .filter((id) => typeof id === 'string' && id);

  if (!key) return { ok: false, reason: 'No OpenRouter key. Add one in Scenario settings, or keep using the local heuristic.' };
  if (!content0) return { ok: false, reason: 'Nothing to classify — describe a moment first.' };
  if (!doFetch) return { ok: false, reason: 'This environment has no fetch, so the LLM path is unavailable.' };

  const onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : null;
  const emit = (ev) => { if (!onEvent) return; try { onEvent(ev); } catch (err) { /* a broken listener never breaks the stream */ } };
  const st = pllNewState({ lesions });
  const emitAccepted = (r) => { if (r) emit({ type: r.type, item: r.item, sofar: { links: st.links.length, stages: st.stages.length } }); };

  // One controller covers the caller's Stop, the first-byte, gap and total timeouts.
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const firstMs = opts.firstMs || PLL_FIRST_MS, idleMs = opts.idleMs || PLL_IDLE_MS, totalMs = opts.totalMs || PLL_TOTAL_MS;
  let timedOut = '', gapTimer = 0, totalTimer = 0, userAborted = false;
  const fire = (why) => { if (!timedOut) timedOut = why; if (ctl) { try { ctl.abort(); } catch (err) { /* ignore */ } } };
  const arm = (ms, why) => { if (gapTimer) clearTimeout(gapTimer); gapTimer = setTimeout(() => fire(why), ms); };
  const clearTimers = () => { if (gapTimer) clearTimeout(gapTimer); if (totalTimer) clearTimeout(totalTimer); gapTimer = totalTimer = 0; };
  let onUserAbort = null;
  if (opts.signal) {
    onUserAbort = () => { userAborted = true; if (ctl) { try { ctl.abort(); } catch (err) { /* ignore */ } } };
    if (opts.signal.aborted) onUserAbort(); else opts.signal.addEventListener('abort', onUserAbort, { once: true });
  }
  const signal = ctl ? ctl.signal : opts.signal;

  const headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key, 'X-Title': 'CogniGraph' };
  const referer = llmReferer();
  if (referer) headers['HTTP-Referer'] = referer;
  const body = {
    model,
    messages: [
      { role: 'system', content: pllSystemPrompt(lesions) },
      { role: 'user', content: 'What is being learned: ' + content0 },
    ],
    stream: true,
    ...llmSamplingParams(model, PLL_TEMPERATURE),
    max_tokens: PLL_MAX_TOKENS,
  };

  let content = '', lineBuf = '', sawDone = false, apiError = '', tooLong = false, interrupted = false;
  let lastProgress = 0;
  const feedContent = (piece) => {
    if (typeof piece !== 'string' || !piece || tooLong) return;
    if (content.length + piece.length > PLL_MAX_CONTENT) { tooLong = true; fire(''); return; }
    content += piece;
    lineBuf += piece;
    let nl;
    while ((nl = lineBuf.indexOf('\n')) >= 0) {
      const line = lineBuf.slice(0, nl);
      lineBuf = lineBuf.slice(nl + 1);
      emitAccepted(pllAcceptLine(line, st));
    }
    if (lineBuf.length > PLL_MAX_LINE * 2) { st.dropped.lines++; lineBuf = ''; }
    const now = Date.now();
    if (now - lastProgress >= 250) { lastProgress = now; emit({ type: 'progress', chars: content.length }); }
  };
  let sseBuf = '';
  const feedSse = (chunk, final) => {
    sseBuf += chunk;
    let nl;
    const lines = [];
    while ((nl = sseBuf.indexOf('\n')) >= 0) { lines.push(sseBuf.slice(0, nl)); sseBuf = sseBuf.slice(nl + 1); }
    if (final && sseBuf) { lines.push(sseBuf); sseBuf = ''; }
    for (let raw of lines) {
      if (sawDone || apiError) return;
      raw = raw.replace(/\r$/, '');
      if (!raw || raw[0] === ':') continue;
      if (!raw.startsWith('data:')) continue;
      const data = raw.slice(5).trim();
      if (data === '[DONE]') { sawDone = true; return; }
      let payload;
      try { payload = JSON.parse(data); } catch (err) { continue; }
      if (!payload || typeof payload !== 'object') continue;
      if (payload.error) {
        const msg = payload.error && typeof payload.error === 'object' ? payload.error.message : payload.error;
        apiError = 'OpenRouter: ' + (llmText(typeof msg === 'string' ? msg : 'error', 200) || 'error');
        return;
      }
      const ch = Array.isArray(payload.choices) ? payload.choices[0] : null;
      const piece = ch && ch.delta && typeof ch.delta.content === 'string' ? ch.delta.content : '';
      if (piece) feedContent(piece);
    }
  };

  const finish = (extra) => {
    clearTimers();
    if (opts.signal && onUserAbort) { try { opts.signal.removeEventListener('abort', onUserAbort); } catch (err) { /* ignore */ } }
    // flush the last line only if it is complete JSON — a cut-off line is discarded
    if (lineBuf.trim()) {
      const s = lineBuf.trim().replace(/,\s*$/, '');
      let parses = false;
      try { JSON.parse(s.replace(/^(?:[-*]\s+|data:\s*)/, '')); parses = true; } catch (err) { parses = false; }
      if (parses) emitAccepted(pllAcceptLine(lineBuf, st)); else if (s.startsWith('{')) st.dropped.lines++;
      lineBuf = '';
    }
    if (st.accepted === 0 && content) pllRescue(content, st, emitAccepted);
    return pllFinish(st, Object.assign({ model, source: 'llm' }, extra));
  };

  totalTimer = setTimeout(() => fire('total'), totalMs);
  arm(firstMs, 'first');

  let res;
  try {
    res = await pllRace(Promise.resolve(doFetch(LLM_ENDPOINT, { method: 'POST', headers, body: JSON.stringify(body), signal })), signal);
  } catch (err) {
    clearTimers();
    if (opts.signal && onUserAbort) { try { opts.signal.removeEventListener('abort', onUserAbort); } catch (e2) { /* ignore */ } }
    if (timedOut) return { ok: false, timedOut, reason: 'The model didn’t answer within ' + Math.round(firstMs / 1000) + ' seconds.' };
    if ((err && err.name === 'AbortError') || userAborted) return { ok: false, aborted: true, reason: 'The request was cancelled.' };
    return { ok: false, blocked: true, reason: 'Could not reach openrouter.ai — the request was blocked before it left the page, or the network is down.' };
  }
  if (!res || typeof res.status !== 'number') { clearTimers(); return { ok: false, reason: 'OpenRouter sent a reply this app could not read.' }; }
  if (!res.ok) { clearTimers(); return { ok: false, status: res.status, reason: llmHttpReason(res.status) }; }

  let ctype = '';
  try { ctype = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('content-type') || '') : ''; } catch (err) { ctype = ''; }
  const jsonReply = /application\/json/i.test(ctype) && !/event-stream/i.test(ctype);

  try {
    if (!jsonReply && res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const dec = new TextDecoder('utf-8');
      arm(firstMs, 'first');
      let gotAny = false;
      for (;;) {
        const { value, done } = await pllRace(reader.read(), signal);
        if (done) break;
        if (!gotAny) gotAny = true;
        arm(idleMs, 'idle');
        const chunk = typeof value === 'string' ? value : dec.decode(value, { stream: true });
        feedSse(chunk, false);
        if (sawDone || apiError || tooLong) break;
      }
      if (!sawDone && !apiError && !tooLong) feedSse(dec.decode(), true);
      try { if (sawDone || apiError || tooLong) reader.cancel && reader.cancel(); } catch (err) { /* ignore */ }
    } else {
      const txt = await pllRace(Promise.resolve(res.text()), signal);
      let parsed = null;
      try { parsed = JSON.parse(txt); } catch (err) { parsed = null; }
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.choices)) {
        const ch = parsed.choices[0];
        const c = ch && ch.message && typeof ch.message.content === 'string' ? ch.message.content : '';
        feedContent(c.endsWith('\n') ? c : c + '\n');
        sawDone = true;
      } else if (parsed && typeof parsed === 'object' && parsed.error) {
        const msg = typeof parsed.error === 'object' ? parsed.error.message : parsed.error;
        apiError = 'OpenRouter: ' + (llmText(typeof msg === 'string' ? msg : 'error', 200) || 'error');
      } else {
        feedSse(String(txt || ''), true);
        if (!sawDone && content) sawDone = true;   // a complete body that just lacks the [DONE] marker
      }
    }
  } catch (err) {
    interrupted = true;
  }

  if (tooLong) return finish({ partial: true, reason: 'The answer was too long.' });
  if (apiError) return finish({ partial: true, reason: apiError });
  if (interrupted || timedOut) {
    const r = finish({ partial: true });
    if (timedOut) r.timedOut = timedOut;
    if (userAborted && !timedOut) r.aborted = true;
    if (!r.ok) {
      r.reason = userAborted && !timedOut ? 'The request was cancelled.'
        : (timedOut === 'first' ? 'The model didn’t answer within ' + Math.round(firstMs / 1000) + ' seconds.'
          : 'The answer stopped before anything usable arrived.');
    }
    return r;
  }
  return finish({ partial: !sawDone && !st.end });
}
