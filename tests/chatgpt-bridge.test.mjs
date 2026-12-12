// Hermetic tests for the CogniGraph ChatGPT bridge. A fake OpenAI (authorize step simulated by
// calling the loopback callback, token endpoint with rotating refresh tokens, JWKS, /v1/models,
// /v1/responses streaming) runs on 127.0.0.1 with a freshly generated key pair. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createBridge, createPkcePair, pkceChallenge, buildAuthorizeUrl, redactAuthorizeUrl, chatToResponsesRequest,
  createSseParser, mapUpstreamError, mapStreamFailure, classifyRefreshError, maskEmail, isValidHostId, newHostId,
  writeFileAtomic, parseArgs, defaultConfigDir, verifyIdToken, createJwksCache, parseTimestamp, openSystemBrowser,
  DYNAMIC_CLIENT_ID, REQUESTED_SCOPE, PLAN_SCOPE, UNSUPPORTED_RESPONSES_FIELDS, USAGE_URL, createStore,
} from '../tools/chatgpt-bridge.mjs';

const ISSUER = 'https://auth.test.example';
const ISSUED_CLIENT = 'oaiapp_test_client_123';
const SUB = 'user-sub-42';
const EMAIL = 'mehmet.tester@example.com';
const FULL_SCOPE = 'chatgpt.tokens.use.direct email offline_access openid profile resource.invoke';
// The documented contract, written out here independently of the bridge's own constants.
const DOC_SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const DOC_RESOURCE = 'https://api.openai.com/v1';
const DOC_UNSUPPORTED = ['background', 'conversation', 'max_output_tokens', 'max_tool_calls', 'metadata', 'moderation', 'multi_agent', 'prompt',
  'prompt_cache_retention', 'safety_identifier', 'temperature', 'top_logprobs', 'top_p', 'truncation', 'user', 'previous_response_id'];
const KNOWN_RESPONSES_FIELDS = new Set(['model', 'instructions', 'input', 'store', 'stream', 'reasoning', 'text']);
const FIRST_PARAMS = ['agent_name_hint', 'client_id', 'code_challenge', 'code_challenge_method', 'ext_agent_host_id', 'nonce', 'redirect_uri', 'resource', 'response_type', 'scope', 'state'];
const AGAIN_PARAMS = new Set(['client_id', 'code_challenge', 'code_challenge_method', 'ext_agent_host_id', 'id_token_hint', 'login_hint', 'nonce', 'prompt', 'redirect_uri', 'resource', 'response_type', 'scope', 'state']);

// Everything the bridge ever said over HTTP or logged, checked for token leaks at the end.
const OBSERVED = [];
const ALL_TOKENS = new Set();
const OBSERVED_KEYS = new Set(); // bridge keys: must never come back in an HTTP response either

// ---------------------------------------------------------------------------------------------
// JWT helpers

const MAIN_KEY = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const OTHER_KEY = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const MAIN_JWK = { ...MAIN_KEY.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const ROTATED_JWK = { ...OTHER_KEY.publicKey.export({ format: 'jwk' }), kid: 'k2', alg: 'RS256', use: 'sig' };
const EC_KEY = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const EC_JWK = { ...EC_KEY.publicKey.export({ format: 'jwk' }), kid: 'e1', use: 'sig' };

function signJwt(payload, { key = MAIN_KEY.privateKey, kid = 'k1', alg = 'RS256' } = {}) {
  const h = Buffer.from(JSON.stringify({ alg, kid, typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = alg === 'none' ? '' : crypto.sign('sha256', Buffer.from(h + '.' + p), key).toString('base64url');
  return `${h}.${p}.${sig}`;
}

// ---------------------------------------------------------------------------------------------
// Fake OpenAI

async function startFake() {
  const f = {
    clock: { offset: 0 },
    now() { return Date.now() + this.clock.offset; },
    codes: new Map(),
    refreshTokens: new Map(), // token -> {clientId, sub, used}
    accessTokens: new Map(), // token -> granted scope string
    calls: { token: [], revoke: [], models: [], responses: [], jwks: 0 },
    tokenHook: null, // (params) => {status, body} | undefined
    idTokenMutate: null, // (claims) => {claims, signOpts}
    scopeOverride: null,
    earliestRefreshAt: 'now', // documented as part of every token response; 'now' = issue time
    refreshOmitsIdToken: false,
    extraJwks: [],
    modelsHandler: null,
    firstRegPort: null,
    reasoningEfforts: ['low', 'medium', 'high'],
    revokeStatus: 200,
    responsesHandler: null,
    responsesClosed: [],
    tokenDelayMs: 0,
    models: [
      { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2 Sol', visibility: 'list' },
      { slug: 'hidden-model', display_name: 'Hidden', visibility: 'hide' },
      { slug: 'gpt-6.1-sol', display_name: 'GPT-6.1 Sol', visibility: 'list' },
    ],
  };
  f.issue = ({ clientId, sub = SUB, nonce, scope }) => {
    const access = 'at-' + crypto.randomBytes(18).toString('base64url');
    const refresh = 'rt-' + crypto.randomBytes(18).toString('base64url');
    let claims = { iss: ISSUER, aud: clientId, sub, email: EMAIL, iat: Math.floor(f.now() / 1000), exp: Math.floor(f.now() / 1000) + 3600 };
    if (nonce) claims.nonce = nonce;
    let signOpts = {};
    if (f.idTokenMutate) ({ claims, signOpts = {} } = f.idTokenMutate(claims));
    const id = signJwt(claims, signOpts);
    const granted = f.scopeOverride ?? scope ?? FULL_SCOPE;
    f.accessTokens.set(access, granted);
    f.refreshTokens.set(refresh, { clientId, sub, used: false, scope: granted });
    for (const t of [access, refresh, id]) ALL_TOKENS.add(t);
    const body = { access_token: access, refresh_token: refresh, id_token: id, token_type: 'Bearer', expires_in: 3600, scope: granted };
    if (f.earliestRefreshAt === 'now') body.earliest_refresh_at = Math.floor(f.now() / 1000);
    else if (f.earliestRefreshAt !== undefined) body.earliest_refresh_at = f.earliestRefreshAt;
    return body;
  };
  /** Check an authorize URL against the documented contract; throws on any deviation. */
  f.checkAuthorize = (url) => {
    const u = new URL(url);
    const q = u.searchParams;
    assert.equal(u.origin + u.pathname, f.base + '/authorize');
    const first = q.get('client_id') === DYNAMIC_CLIENT_ID;
    const keys = [...q.keys()];
    assert.equal(new Set(keys).size, keys.length, 'no repeated parameters');
    if (first) assert.deepEqual(keys.sort(), [...FIRST_PARAMS].sort());
    else {
      for (const k of keys) assert.ok(AGAIN_PARAMS.has(k), 'unexpected parameter ' + k);
      assert.ok(!q.has('agent_name_hint'));
    }
    if (first) assert.equal(q.get('agent_name_hint'), 'CogniGraph');
    assert.equal(q.get('response_type'), 'code');
    assert.equal(q.get('scope'), DOC_SCOPE);
    assert.equal(q.get('resource'), DOC_RESOURCE);
    assert.equal(q.get('code_challenge_method'), 'S256');
    assert.match(q.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
    assert.ok(q.get('state').length >= 32 && q.get('nonce').length >= 32);
    assert.match(q.get('ext_agent_host_id'), /^urn:uuid:[0-9a-f-]{36}$/);
    const cb = new URL(q.get('redirect_uri'));
    assert.equal(cb.protocol, 'http:'); assert.equal(cb.hostname, '127.0.0.1');
    assert.equal(cb.pathname, '/auth/callback'); assert.equal(cb.search, '');
    if (first && f.firstRegPort) assert.equal(Number(cb.port), f.firstRegPort);
    return q;
  };
  /** Simulate the browser + OpenAI authorize page; returns the loopback callback URL. */
  f.authorize = (url, { clientIdInCallback = 'auto', error, scope = FULL_SCOPE, state } = {}) => {
    const q = f.checkAuthorize(url);
    const cb = new URL(q.get('redirect_uri'));
    if (error) { cb.searchParams.set('error', error); cb.searchParams.set('state', state ?? q.get('state')); return cb.toString(); }
    const clientId = q.get('client_id') === DYNAMIC_CLIENT_ID ? ISSUED_CLIENT : q.get('client_id');
    const code = 'code-' + crypto.randomBytes(12).toString('base64url');
    ALL_TOKENS.add(code);
    f.codes.set(code, { clientId, challenge: q.get('code_challenge'), redirectUri: q.get('redirect_uri'), resource: q.get('resource'), nonce: q.get('nonce') });
    cb.searchParams.set('code', code);
    cb.searchParams.set('scope', scope);
    cb.searchParams.set('state', state ?? q.get('state'));
    const cid = clientIdInCallback === 'auto' ? (q.get('client_id') === DYNAMIC_CLIENT_ID ? ISSUED_CLIENT : null) : clientIdInCallback;
    if (cid) cb.searchParams.set('client_id', cid);
    return cb.toString();
  };

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString();
    const json = (status, obj, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
    if (u.pathname === '/jwks.json') {
      f.calls.jwks++;
      if (f.jwksFail) return json(503, { error: 'down' });
      return json(200, { keys: [MAIN_JWK, ...f.extraJwks] });
    }
    if (u.pathname === '/oauth/token' && req.method === 'POST') {
      const p = Object.fromEntries(new URLSearchParams(raw));
      f.calls.token.push(p);
      if (f.tokenDelayMs) await new Promise((r) => setTimeout(r, f.tokenDelayMs));
      if (f.tokenHook) { const r = f.tokenHook(p); if (r) return json(r.status, r.body, r.headers); }
      if (p.client_secret !== undefined) return json(400, { error: 'invalid_request' });
      if (p.resource !== 'https://api.openai.com/v1') return json(400, { error: 'invalid_target' });
      if (p.grant_type === 'authorization_code') {
        const c = f.codes.get(p.code);
        if (!c) return json(400, { error: 'invalid_grant' });
        f.codes.delete(p.code);
        if (c.clientId !== p.client_id || c.redirectUri !== p.redirect_uri || c.resource !== p.resource) return json(400, { error: 'invalid_grant' });
        const expect = crypto.createHash('sha256').update(p.code_verifier || '').digest('base64url');
        if (expect !== c.challenge) return json(400, { error: 'invalid_grant' });
        return json(200, f.issue({ clientId: c.clientId, nonce: c.nonce }));
      }
      if (p.grant_type === 'refresh_token') {
        if (p.scope !== undefined) return json(400, { error: 'invalid_scope' });
        const r = f.refreshTokens.get(p.refresh_token);
        if (!r) return json(400, { error: 'invalid_grant' });
        if (r.used) return json(400, { error: 'refresh_token_reused' });
        if (r.clientId !== p.client_id) return json(401, { error: 'invalid_client' });
        r.used = true;
        const out = f.issue({ clientId: r.clientId, sub: r.sub, scope: r.scope });
        if (f.refreshOmitsIdToken) delete out.id_token;
        return json(200, out);
      }
      return json(400, { error: 'unsupported_grant_type' });
    }
    if (u.pathname === '/oauth/revoke' && req.method === 'POST') {
      f.calls.revoke.push(Object.fromEntries(new URLSearchParams(raw)));
      res.writeHead(typeof f.revokeStatus === 'function' ? f.revokeStatus() : f.revokeStatus); return res.end();
    }
    const bearer = String(req.headers.authorization || '').replace(/^Bearer /, '');
    const admitted = () => f.accessTokens.has(bearer) && f.accessTokens.get(bearer).split(' ').includes('chatgpt.tokens.use.direct');
    if (u.pathname === '/v1/models' && req.method === 'GET') {
      f.calls.models.push({ bearer });
      if (!admitted()) return json(401, { detail: 'bad token' });
      if (f.modelsHandler) return f.modelsHandler(req, res, f.calls.models.length);
      return json(200, { models: f.models });
    }
    if (u.pathname === '/v1/responses' && req.method === 'POST') {
      const body = JSON.parse(raw);
      f.calls.responses.push({ body, bearer, headers: req.headers });
      res.on('close', () => f.responsesClosed.push(res.writableFinished));
      if (!admitted()) return json(401, { detail: 'Signed identity was not accepted.' });
      // The documented request contract (preview-limitations.txt), enforced like the real service.
      const unsupported = (param) => json(400, { error: { code: 'subscription_sharing_unsupported_capability', param, message: 'x' } });
      for (const k of Object.keys(body)) if (DOC_UNSUPPORTED.includes(k) || !KNOWN_RESPONSES_FIELDS.has(k)) return unsupported(k);
      if (body.store !== false) return unsupported('store');
      if (body.stream !== true) return unsupported('stream');
      if (!Array.isArray(body.input) || body.input.some((i) => i.role === 'system' || (i.type === 'message' && i.role === 'system'))) return unsupported('input');
      if (!f.models.some((m) => m.slug === body.model)) return unsupported('model');
      if (body.reasoning && !f.reasoningEfforts.includes(body.reasoning.effort)) return json(400, { error: { code: 'unsupported_value', param: 'reasoning.effort', message: 'x' } });
      if (f.responsesHandler) return f.responsesHandler(req, res, body, f.calls.responses.length);
      return sse(res, helloEvents());
    }
    json(404, { error: 'nope' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  f.base = `http://127.0.0.1:${server.address().port}`;
  f.close = () => new Promise((r) => { server.close(r); server.closeAllConnections(); });
  return f;
}

function helloEvents(text = ['Hel', 'lo, ', 'world!']) {
  return [
    { type: 'response.created', response: { id: 'resp_1', status: 'in_progress' } },
    ...text.map((d) => ({ type: 'response.output_text.delta', delta: d })),
    { type: 'response.completed', response: { id: 'resp_1', status: 'completed', usage: { input_tokens: 5, output_tokens: 3, total_tokens: 8 } } },
  ];
}

/** Write events as SSE; optional byte-level splitting and early end. */
async function sse(res, events, { splitEvery = 0, endEarly = false } = {}) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const text = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  const buf = Buffer.from(text);
  if (!splitEvery) res.write(buf);
  else for (let i = 0; i < buf.length; i += splitEvery) { res.write(buf.subarray(i, i + splitEvery)); await new Promise((r) => setImmediate(r)); }
  if (endEarly) { await new Promise((r) => setTimeout(r, 30)); return res.destroy(); }
  res.end();
}

// ---------------------------------------------------------------------------------------------
// Harness

async function makeEnv(extra = {}) {
  const fake = await startFake();
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cg-bridge-'));
  const distDir = path.join(dir, 'dist');
  await fsp.mkdir(distDir);
  const distFile = path.join(distDir, 'index.html');
  await fsp.writeFile(distFile, '<!doctype html><title>CogniGraph</title><p>brain</p>');
  await fsp.writeFile(path.join(distDir, 'secret.txt'), 'do not serve');
  const logs = [];
  const opened = [];
  let onOpen = null;
  const bridge = createBridge({
    configDir: path.join(dir, 'config'),
    distFile,
    port: 0,
    callbackPort: 0,
    issuer: ISSUER,
    authorizeUrl: fake.base + '/authorize',
    tokenUrl: fake.base + '/oauth/token',
    revokeUrl: fake.base + '/oauth/revoke',
    jwksUrl: fake.base + '/jwks.json',
    apiBase: fake.base + '/v1',
    now: () => fake.now(),
    openBrowser: (url) => { opened.push(url); if (onOpen) setImmediate(() => onOpen(url)); },
    log: (l) => { logs.push(l); OBSERVED.push(l); },
    say: (l) => { logs.push(l); OBSERVED.push(l); },
    signInTimeoutMs: 4000,
    retryDelaysMs: [5, 5],
    revokeRetryDelaysMs: [5, 5],
    usagePauseMs: 0,
    ...extra,
  });
  const env = {
    fake, bridge, dir, logs, opened, distFile, authUrls: [],
    setDriver(fn) { onOpen = fn; },
    async listen() {
      const r = await bridge.listen(); env.port = r.port;
      env.key = new URL(r.appUrl).hash.replace(/^#bridge-key=/, '');
      OBSERVED_KEYS.add(env.key);
      return r;
    },
    async close() { await bridge.close(); await fake.close(); await fsp.rm(dir, { recursive: true, force: true }); },
  };
  return env;
}

/** Follow the bridge's one-time loopback start link to the authorize URL (like the browser does). */
async function follow(env, startUrl) {
  const u = new URL(startUrl);
  assert.equal(u.hostname, '127.0.0.1'); assert.equal(u.pathname, '/auth/start');
  // Not recorded in OBSERVED: this redirect is the documented hand-over of id_token_hint to the
  // authorization endpoint, made by the sign-in listener to the user's own browser.
  const r = await rawRequest({ port: Number(u.port), path: u.pathname + u.search, record: false });
  assert.equal(r.status, 302);
  env.authUrls.push(r.headers.location);
  return r.headers.location;
}

/** Full sign-in through the loopback callback. */
async function signIn(env, authOpts = {}) {
  let driven; let driverError = null;
  env.setDriver((url) => {
    driven = (async () => { env.lastCallback = await rawGet(env.fake.authorize(await follow(env, url), authOpts)); })()
      .catch((e) => { driverError = e; });
  });
  try {
    return await env.bridge.login();
  } catch (e) {
    await driven;
    throw driverError || e;
  } finally {
    env.setDriver(null);
    await driven;
  }
}

function rawRequest({ port, method = 'GET', path: p = '/', headers = {}, body, hostHeader, record = true }) {
  return new Promise((resolve, reject) => {
    const h = { host: hostHeader ?? `127.0.0.1:${port}`, ...headers };
    if (body !== undefined && h['content-length'] === undefined && h['transfer-encoding'] === undefined) h['content-length'] = Buffer.byteLength(body);
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: h, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        if (record) OBSERVED.push(text, JSON.stringify(res.headers));
        resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (Array.isArray(body)) for (const part of body) req.write(part);
    else if (body !== undefined) req.write(body);
    req.end();
  });
}
function rawGet(url) {
  const u = new URL(url);
  return rawRequest({ port: Number(u.port), path: u.pathname + u.search });
}
const B = { 'x-cognigraph-bridge': '1' };
function api(env, method, p, body, headers = {}) {
  const h = { ...B, 'x-cognigraph-key': env.key, ...headers };
  for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
  if (body !== undefined && !h['content-type']) h['content-type'] = 'application/json';
  return rawRequest({ port: env.port, method, path: p, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
}
const chatBody = (extra = {}) => ({ messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Say hello' }], ...extra });

function parseSseText(text) {
  return text.split('\n\n').filter(Boolean).map((b) => b.replace(/^data: /, ''));
}

// ---------------------------------------------------------------------------------------------
// Pure functions

test('PKCE: RFC 7636 vector and fresh S256 pairs', () => {
  assert.equal(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  const a = createPkcePair(); const b = createPkcePair();
  assert.match(a.verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(a.method, 'S256');
  assert.equal(a.challenge, crypto.createHash('sha256').update(a.verifier).digest('base64url'));
  assert.ok(!a.challenge.includes('='));
  assert.notEqual(a.verifier, b.verifier);
});

test('authorize URL: exact documented parameters for first registration and re-sign-in', () => {
  const base = { hostId: 'urn:uuid:1b4e28ba-2fa1-41d2-883f-0016d3cca427', redirectUri: 'http://127.0.0.1:1455/auth/callback', state: 'S', nonce: 'N', challenge: 'C' };
  const first = new URL(buildAuthorizeUrl('https://auth.openai.com/api/accounts/authorize', { ...base, clientId: DYNAMIC_CLIENT_ID, idTokenHint: 'x', loginHint: 'y' }));
  assert.equal(first.origin + first.pathname, 'https://auth.openai.com/api/accounts/authorize');
  assert.deepEqual([...first.searchParams.keys()].sort(), ['agent_name_hint', 'client_id', 'code_challenge', 'code_challenge_method', 'ext_agent_host_id', 'nonce', 'redirect_uri', 'resource', 'response_type', 'scope', 'state'].sort());
  const q = first.searchParams;
  assert.equal(q.get('client_id'), 'dynamic_agent_client');
  assert.equal(q.get('agent_name_hint'), 'CogniGraph');
  assert.equal(q.get('scope'), 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct');
  assert.equal(q.get('resource'), 'https://api.openai.com/v1');
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.equal(q.get('redirect_uri'), 'http://127.0.0.1:1455/auth/callback');
  assert.ok(first.search.includes('redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback'), 'values are URL-encoded');
  assert.ok(first.search.includes('scope=openid%20profile%20email%20offline_access%20resource.invoke%20chatgpt.tokens.use.direct'));

  const again = new URL(buildAuthorizeUrl('https://auth.openai.com/api/accounts/authorize', { ...base, clientId: ISSUED_CLIENT, idTokenHint: 'ID.TOK.EN', loginHint: 'user@example.com' }));
  assert.deepEqual([...again.searchParams.keys()].sort(), ['client_id', 'code_challenge', 'code_challenge_method', 'ext_agent_host_id', 'id_token_hint', 'login_hint', 'nonce', 'redirect_uri', 'resource', 'response_type', 'scope', 'state'].sort());
  assert.equal(again.searchParams.get('client_id'), ISSUED_CLIENT);
  assert.ok(again.search.includes('login_hint=user%40example.com'));
  const red = redactAuthorizeUrl(again.toString());
  assert.ok(!red.includes('id_token_hint') && !red.includes('ID.TOK.EN') && red.includes('login_hint'));
  const consent = new URL(buildAuthorizeUrl('https://a/x', { ...base, clientId: ISSUED_CLIENT, consent: true }));
  assert.equal(consent.searchParams.get('prompt'), 'consent');
});

test('host id format, masked email, timestamps, args, config dir', () => {
  const id = newHostId();
  assert.ok(isValidHostId(id) && id.startsWith('urn:uuid:'));
  assert.ok(isValidHostId('urn:ietf:params:oauth:jwk-thumbprint:sha-256:NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs'));
  assert.ok(!isValidHostId('user@example.com') && !isValidHostId('urn:uuid:nope'));
  assert.equal(maskEmail('mehmet@example.com'), 'm***@example.com');
  assert.equal(maskEmail('bad'), null);
  assert.equal(parseTimestamp(1700000000), 1700000000000);
  assert.equal(parseTimestamp('2026-01-01T00:00:00Z'), Date.parse('2026-01-01T00:00:00Z'));
  assert.equal(parseTimestamp(undefined), null);
  const a = parseArgs(['--port', '9000', '--allow-origin', 'https://cognigraph.example/', '--no-open']);
  assert.deepEqual([a.command, a.port, a.allowOrigins, a.open], ['start', 9000, ['https://cognigraph.example'], false]);
  assert.throws(() => parseArgs(['--allow-origin', 'https://x.example/path']));
  assert.throws(() => parseArgs(['--allow-origin', '*']));
  assert.deepEqual(parseArgs(['--allow-origin', 'null']).allowOrigins, ['null']);
  assert.equal(parseArgs(['logout', '--forget-registration']).forgetRegistration, true);
  assert.equal(defaultConfigDir({ XDG_CONFIG_HOME: '/x/cfg' }, 'linux', '/home/u'), '/x/cfg/cognigraph/chatgpt-bridge');
  assert.equal(defaultConfigDir({}, 'linux', '/home/u'), '/home/u/.config/cognigraph/chatgpt-bridge');
  assert.equal(defaultConfigDir({}, 'darwin', '/Users/u'), '/Users/u/Library/Application Support/CogniGraph/chatgpt-bridge');
  assert.ok(defaultConfigDir({ APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32', 'C:\\Users\\u').includes('CogniGraph'));
});

test('browser opener never uses a shell and passes the URL as one argument', () => {
  const calls = [];
  const spawn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { unref() {}, on() {} }; };
  const url = 'https://auth.openai.com/api/accounts/authorize?a=1&b=$(rm -rf ~)&c="x"';
  for (const platform of ['darwin', 'win32', 'linux']) openSystemBrowser(url, { platform, spawn });
  assert.deepEqual(calls.map((c) => c.cmd), ['open', 'rundll32', 'xdg-open']);
  for (const c of calls) { assert.equal(c.args[c.args.length - 1], url); assert.ok(!c.opts.shell); }
  assert.equal(openSystemBrowser('file:///etc/passwd', { spawn }), false);
});

test('chat translation: system -> instructions, unsupported fields never sent, store:false/stream:true', () => {
  const { body, stream } = chatToResponsesRequest({
    model: 'ignored', stream: true, temperature: 0.2, max_tokens: 100, top_p: 1, user: 'u', metadata: { a: 1 },
    reasoning: { effort: 'none' }, response_format: { type: 'json_object' }, store: true, previous_response_id: 'r',
    messages: [
      { role: 'system', content: 'Rule one.' },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello' },
      { role: 'system', content: 'Rule two.' },
      { role: 'user', content: [{ type: 'text', text: 'Part A' }, { type: 'text', text: 'Part B' }] },
    ],
  }, { model: 'gpt-6.2-sol' });
  assert.equal(stream, true);
  assert.deepEqual(body, {
    model: 'gpt-6.2-sol',
    instructions: 'Rule one.\n\nRule two.',
    input: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }, { role: 'user', content: 'Part A\nPart B' }],
    reasoning: { effort: 'none' },
    text: { format: { type: 'json_object' } },
    store: false,
    stream: true,
  });
  for (const f of UNSUPPORTED_RESPONSES_FIELDS) assert.ok(!(f in body), f);
  assert.ok(!body.input.some((i) => i.role === 'system'));
  assert.deepEqual(chatToResponsesRequest({ messages: [{ role: 'user', content: 'x' }], reasoning_effort: 'high' }, { model: 'm' }).body.reasoning, { effort: 'high' });
  assert.equal(chatToResponsesRequest({ messages: [{ role: 'user', content: 'x' }] }, { model: 'm' }).stream, false);
  assert.throws(() => chatToResponsesRequest({ messages: [] }, { model: 'm' }), { code: 'invalid_request' });
  assert.throws(() => chatToResponsesRequest({ messages: [{ role: 'system', content: 'only' }] }, { model: 'm' }), { code: 'invalid_request' });
  assert.throws(() => chatToResponsesRequest({ messages: [{ role: 'tool', content: 'x' }] }, { model: 'm' }), { code: 'invalid_request' });
  assert.throws(() => chatToResponsesRequest({ messages: [{ role: 'user', content: [{ type: 'image_url' }] }] }, { model: 'm' }), { code: 'invalid_request' });
  assert.throws(() => chatToResponsesRequest({ messages: Array(65).fill({ role: 'user', content: 'x' }) }, { model: 'm' }), { code: 'too_many_messages' });
  assert.throws(() => chatToResponsesRequest({ messages: [{ role: 'user', content: 'x'.repeat(120_001) }] }, { model: 'm' }), { code: 'input_too_long' });
});

test('SSE parser: every chunk boundary, CRLF, multi-byte characters, comments', () => {
  const events = [{ type: 'response.output_text.delta', delta: 'Beyin 🧠 çalışıyor — ğüşöç' }, { type: 'response.completed', response: {} }];
  const text = ': keepalive\r\n' + events.map((e) => `event: ${e.type}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`).join('');
  const bytes = Buffer.from(text);
  for (let cut = 1; cut < bytes.length; cut++) {
    const got = [];
    const p = createSseParser((e) => got.push(e));
    p.push(bytes.subarray(0, cut)); p.push(bytes.subarray(cut)); p.end();
    assert.equal(got.length, 2, `cut ${cut}`);
    assert.equal(JSON.parse(got[0].data).delta, events[0].delta);
    assert.equal(got[0].event, 'response.output_text.delta');
  }
  const got = []; const p = createSseParser((e) => got.push(e));
  for (const b of bytes) p.push(Buffer.from([b]));
  p.end();
  assert.equal(JSON.parse(got[0].data).delta, events[0].delta);
  const multi = []; const q = createSseParser((e) => multi.push(e));
  q.push('data: a\ndata: b\n\ndata: unterminated'); q.end();
  assert.deepEqual(multi.map((e) => e.data), ['a\nb']);
});

test('error mapping: documented codes preserved with plain-English messages', () => {
  const lim = mapStreamFailure({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } });
  assert.equal(lim.code, 'subscription_sharing_usage_limit_exceeded'); assert.equal(lim.status, 429);
  assert.ok(lim.message.includes(USAGE_URL));
  const ne = mapUpstreamError(403, { error: { code: 'subscription_sharing_user_not_eligible' } }, 'req_1');
  assert.deepEqual(ne.toJSON().error.code, 'subscription_sharing_user_not_eligible');
  assert.equal(ne.toJSON().error.requestId, 'req_1');
  assert.match(ne.message, /not available for this account/);
  const uc = mapUpstreamError(400, { error: { code: 'subscription_sharing_unsupported_capability', param: 'tools' } });
  assert.equal(uc.param, 'tools'); assert.match(uc.message, /"tools"/);
  assert.equal(mapUpstreamError(401, { detail: 'x' }).code, 'unauthorized');
  assert.equal(mapUpstreamError(503, { detail: 'x' }).code, 'service_unavailable');
  assert.equal(mapUpstreamError(403, null).code, 'forbidden');
  for (const c of ['chatpass_v2_scope_not_authorized', 'chatpass_v2_invalid_authorization_context', 'subscription_sharing_route_not_supported', 'subscription_sharing_invalid_user', 'subscription_sharing_user_unavailable', 'subscription_sharing_usage_unavailable']) {
    const e = mapUpstreamError(500, { error: { code: c } });
    assert.equal(e.code, c); assert.ok(e.message.length > 20 && !e.message.includes('\n'));
  }
  for (const c of ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']) {
    assert.equal(classifyRefreshError(400, { error: c }), 'terminal', c);
  }
  assert.equal(classifyRefreshError(400, { error: { code: 'refresh_token_reused' } }), 'terminal');
  assert.equal(classifyRefreshError(401, { error: 'invalid_client' }), 'invalid_client');
  assert.equal(classifyRefreshError(500, null), 'temporary');
  assert.equal(classifyRefreshError(400, { error: 'invalid_request' }), 'temporary');
});

test('atomic writes: failure before rename keeps the old file; no temp files left; 0600', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cg-atomic-'));
  const file = path.join(dir, 'rec.json');
  await writeFileAtomic(file, '{"v":1}');
  await assert.rejects(writeFileAtomic(file, '{"v":2}', { _beforeRename: async () => { throw new Error('crash'); } }));
  assert.equal(await fsp.readFile(file, 'utf8'), '{"v":1}');
  await Promise.all(Array.from({ length: 20 }, (_, i) => writeFileAtomic(file, JSON.stringify({ v: i }))));
  JSON.parse(await fsp.readFile(file, 'utf8'));
  assert.deepEqual(await fsp.readdir(dir), ['rec.json']);
  if (process.platform !== 'win32') assert.equal((await fsp.stat(file)).mode & 0o777, 0o600);
  await fsp.rm(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------
// Sign-in

test('first sign-in and re-sign-in follow the documented flow; record is 0600 in a 0700 dir', async () => {
  const env = await makeEnv();
  try {
    const r = await signIn(env);
    assert.deepEqual(r, { signedIn: true, planUsage: true, email: 'm***@example.com', firstRegistration: true });
    assert.equal(env.lastCallback.status, 200);
    assert.match(env.lastCallback.text, /You are signed in/);
    const q1 = new URL(env.authUrls[0]).searchParams;
    assert.equal(q1.get('client_id'), DYNAMIC_CLIENT_ID);
    assert.equal(q1.get('agent_name_hint'), 'CogniGraph');
    assert.match(q1.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
    assert.equal(q1.get('scope'), REQUESTED_SCOPE);
    assert.ok(!q1.has('id_token_hint') && !q1.has('login_hint'));
    // code exchange parameters
    const ex = env.fake.calls.token[0];
    assert.deepEqual(Object.keys(ex).sort(), ['client_id', 'code', 'code_verifier', 'grant_type', 'redirect_uri', 'resource']);
    assert.equal(ex.client_id, ISSUED_CLIENT); assert.equal(ex.grant_type, 'authorization_code');
    assert.equal(ex.redirect_uri, q1.get('redirect_uri'));
    // record
    const file = env.bridge.store.file;
    const rec = JSON.parse(await fsp.readFile(file, 'utf8'));
    assert.ok(isValidHostId(rec.ext_agent_host_id));
    assert.equal(rec.ext_agent_host_id, q1.get('ext_agent_host_id'));
    assert.deepEqual(rec.registration, { client_id: ISSUED_CLIENT, issuer: ISSUER, subject: SUB, email: EMAIL });
    assert.ok(rec.tokens.scopes.includes(PLAN_SCOPE) && rec.tokens.refresh_token && rec.tokens.id_token);
    if (process.platform !== 'win32') {
      assert.equal((await fsp.stat(file)).mode & 0o777, 0o600);
      assert.equal((await fsp.stat(path.dirname(file))).mode & 0o777, 0o700);
    }
    assert.deepEqual((await fsp.readdir(path.dirname(file))).filter((f) => f.endsWith('.tmp')), []);
    // listener closed after the callback
    await assert.rejects(rawGet(q1.get('redirect_uri') + '?state=x'));

    // Re-sign-in: issued client id, same host id, hints, no agent_name_hint.
    const idTok = rec.tokens.id_token;
    const r2 = await signIn(env);
    assert.equal(r2.firstRegistration, false);
    const u2 = new URL(env.authUrls[1]);
    assert.deepEqual([...u2.searchParams.keys()].sort(), ['client_id', 'code_challenge', 'code_challenge_method', 'ext_agent_host_id', 'id_token_hint', 'login_hint', 'nonce', 'redirect_uri', 'resource', 'response_type', 'scope', 'state'].sort());
    assert.equal(u2.searchParams.get('client_id'), ISSUED_CLIENT);
    assert.equal(u2.searchParams.get('ext_agent_host_id'), rec.ext_agent_host_id);
    assert.equal(u2.searchParams.get('id_token_hint'), idTok);
    assert.equal(u2.searchParams.get('login_hint'), EMAIL);
    assert.notEqual(u2.searchParams.get('state'), q1.get('state'));
    assert.notEqual(u2.searchParams.get('nonce'), q1.get('nonce'));
    assert.notEqual(u2.searchParams.get('code_challenge'), q1.get('code_challenge'));
    // The browser is opened (and the user is shown) only a one-time loopback link: the ID token,
    // state and authorize URL never go on a command line or into the terminal.
    for (const o of env.opened) {
      assert.match(o, /^http:\/\/127\.0\.0\.1:\d+\/auth\/start\?k=[A-Za-z0-9_-]{32}$/);
      assert.ok(env.logs.some((l) => l.includes(o)), 'the same link is printed');
    }
    assert.ok(!env.opened.some((o) => o.includes(idTok) || o.includes('id_token_hint') || o.includes('state=')));
    assert.ok(!env.logs.some((l) => l.includes('id_token_hint') || l.includes(idTok) || l.includes('/authorize')));
  } finally { await env.close(); }
});

test('callback: wrong state, path, method or host get 404 and the attempt continues', async () => {
  const env = await makeEnv();
  try {
    env.setDriver(async (startUrl) => {
      const start = new URL(startUrl);
      // start link: wrong key or wrong Host -> 404
      assert.equal((await rawRequest({ port: Number(start.port), path: '/auth/start?k=nope' })).status, 404);
      assert.equal((await rawRequest({ port: Number(start.port), path: start.pathname + start.search, hostHeader: `localhost:${start.port}` })).status, 404);
      const url = await follow(env, startUrl);
      // one-time: a second use does not reveal the authorize URL again
      const again = await rawRequest({ port: Number(start.port), path: start.pathname + start.search, record: false });
      assert.equal(again.status, 410); assert.equal(again.headers.location, undefined);
      const q = new URL(url).searchParams;
      const cb = new URL(q.get('redirect_uri'));
      const port = Number(cb.port);
      assert.equal((await rawGet(env.fake.authorize(url, { state: 'forged' }))).status, 404);
      assert.equal((await rawRequest({ port, path: '/callback?state=' + q.get('state') })).status, 404);
      assert.equal((await rawRequest({ port, path: '/auth/callback?state=' + q.get('state'), hostHeader: `localhost:${port}` })).status, 404);
      assert.equal((await rawRequest({ port, method: 'POST', path: '/auth/callback?state=' + q.get('state'), body: '' })).status, 404);
      assert.equal((await rawRequest({ port, path: '/' })).status, 404);
      env.lastCallback = await rawGet(env.fake.authorize(url));
    });
    const r = await env.bridge.login();
    assert.equal(r.signedIn, true);
    assert.equal(env.fake.calls.token.length, 1);
  } finally { await env.close(); }
});

test('callback: access_denied stops without a code exchange', async () => {
  const env = await makeEnv();
  try {
    await assert.rejects(signIn(env, { error: 'access_denied' }), { code: 'access_denied' });
    assert.equal(env.fake.calls.token.length, 0);
    assert.match(env.lastCallback.text, /did not finish/);
    assert.equal((await env.bridge.status()).signedIn, false);
  } finally { await env.close(); }
});

test('callback: missing issued client id = incomplete registration; mismatching client id rejected', async () => {
  const env = await makeEnv();
  try {
    await assert.rejects(signIn(env, { clientIdInCallback: null }), { code: 'registration_incomplete' });
    await assert.rejects(signIn(env, { clientIdInCallback: DYNAMIC_CLIENT_ID }), { code: 'registration_incomplete' });
    assert.equal(env.fake.calls.token.length, 0);
    await signIn(env);
    await assert.rejects(signIn(env, { clientIdInCallback: 'oaiapp_someone_else' }), { code: 'client_mismatch' });
  } finally { await env.close(); }
});

test('sign-in times out cleanly and closes the listener', async () => {
  const env = await makeEnv({ signInTimeoutMs: 150 });
  try {
    await assert.rejects(env.bridge.login(), { code: 'signin_timeout' });
    await assert.rejects(rawGet(env.opened[0]));
  } finally { await env.close(); }
});

for (const [name, mutate, reason] of [
  ['bad signature', (c) => ({ claims: c, signOpts: { key: OTHER_KEY.privateKey } }), 'signature'],
  ['unknown kid', (c) => ({ claims: c, signOpts: { kid: 'nope' } }), 'signature'],
  ['alg none', (c) => ({ claims: c, signOpts: { alg: 'none' } }), 'alg'],
  ['wrong issuer', (c) => ({ claims: { ...c, iss: 'https://evil.example' } }), 'iss'],
  ['wrong audience', (c) => ({ claims: { ...c, aud: 'oaiapp_other' } }), 'aud'],
  ['wrong nonce', (c) => ({ claims: { ...c, nonce: 'other' } }), 'nonce'],
  ['expired', (c) => ({ claims: { ...c, exp: c.iat - 3600 } }), 'exp'],
]) {
  test(`ID token rejected: ${name}`, async () => {
    const env = await makeEnv();
    try {
      env.fake.idTokenMutate = mutate;
      await assert.rejects(signIn(env), (e) => e.code === 'id_token_invalid' && e.reason === reason);
      assert.equal((await env.bridge.status()).signedIn, false);
      const rec = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8'));
      assert.equal(rec.tokens, undefined);
    } finally { await env.close(); }
  });
}

test('verifyIdToken accepts a valid token and caches JWKS', async () => {
  const fake = await startFake();
  try {
    const jwks = createJwksCache({ jwksUrl: fake.base + '/jwks.json' });
    const now = Math.floor(Date.now() / 1000);
    const tok = signJwt({ iss: ISSUER, aud: 'c1', sub: 's', exp: now + 60, iat: now, nonce: 'n' });
    const claims = await verifyIdToken(tok, { jwks, issuer: ISSUER, clientId: 'c1', nonce: 'n' });
    assert.equal(claims.sub, 's');
    await verifyIdToken(tok, { jwks, issuer: ISSUER, clientId: 'c1', nonce: 'n' });
    assert.equal(fake.calls.jwks, 1);
    fake.jwksFail = true;
    const j2 = createJwksCache({ jwksUrl: fake.base + '/jwks.json' });
    await assert.rejects(verifyIdToken(tok, { jwks: j2, issuer: ISSUER, clientId: 'c1' }), { code: 'verification_unavailable' });
  } finally { await fake.close(); }
});

test('missing plan-usage scope: signed in, but plan usage off and inference refused', async () => {
  const env = await makeEnv();
  try {
    env.fake.scopeOverride = 'openid profile email offline_access';
    const r = await signIn(env, { scope: 'openid profile email offline_access' });
    assert.equal(r.planUsage, false);
    assert.match(env.lastCallback.text, /plan usage is off/);
    await env.listen();
    const s = (await api(env, 'GET', '/bridge/status')).json();
    assert.equal(s.signedIn, true); assert.equal(s.planUsage, false);
    const c = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(c.status, 403);
    assert.equal(c.json().error.code, 'plan_usage_not_enabled');
    assert.equal(env.fake.calls.responses.length, 0);
    // A later "login" (user chose to enable it) asks for consent again with the full scope set.
    env.fake.scopeOverride = null;
    await signIn(env);
    const q = new URL(env.authUrls[1]).searchParams;
    assert.equal(q.get('prompt'), 'consent');
    assert.equal(q.get('scope'), REQUESTED_SCOPE);
    assert.equal((await api(env, 'GET', '/bridge/status')).json().planUsage, true);
  } finally { await env.close(); }
});

// ---------------------------------------------------------------------------------------------
// Local API

test('status, models (filtered, ordered) and non-stream chat', async () => {
  const env = await makeEnv();
  try {
    await env.listen();
    let s = (await api(env, 'GET', '/bridge/status')).json();
    assert.deepEqual(s, { ok: true, bridge: 'cognigraph-chatgpt', version: s.version, authorized: true, signedIn: false, planUsage: false, account: null, defaultModel: null });
    const ns = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(ns.status, 401); assert.equal(ns.json().error.code, 'not_signed_in');
    await signIn(env);
    const m = await api(env, 'GET', '/bridge/models');
    assert.deepEqual(m.json(), { models: [{ id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' }, { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' }] });
    s = (await api(env, 'GET', '/bridge/status')).json();
    assert.equal(s.account, 'm***@example.com'); assert.equal(s.defaultModel, 'gpt-6.2-sol');
    const c = await api(env, 'POST', '/bridge/chat', chatBody({ model: 'deepseek/deepseek-v4-flash', temperature: 0.3, max_tokens: 50 }));
    assert.equal(c.status, 200);
    const j = c.json();
    assert.equal(j.model, 'gpt-6.2-sol');
    assert.deepEqual(j.choices, [{ index: 0, message: { role: 'assistant', content: 'Hello, world!' }, finish_reason: 'stop' }]);
    assert.deepEqual(j.usage, { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 });
    const sent = env.fake.calls.responses[0];
    assert.equal(sent.body.store, false); assert.equal(sent.body.stream, true);
    assert.equal(sent.body.instructions, 'Be brief.');
    assert.deepEqual(sent.body.input, [{ role: 'user', content: 'Say hello' }]);
    for (const f of UNSUPPORTED_RESPONSES_FIELDS) assert.ok(!(f in sent.body), f);
    assert.ok(!('max_tokens' in sent.body));
    // a listed model is honoured
    await api(env, 'POST', '/bridge/chat', chatBody({ model: 'gpt-6.1-sol' }));
    assert.equal(env.fake.calls.responses[1].body.model, 'gpt-6.1-sol');
  } finally { await env.close(); }
});

test('stream chat: chat-completions chunks ending with [DONE]; split upstream bytes', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    env.fake.responsesHandler = (req, res) => sse(res, helloEvents(['Nöron ', '🧠 ', 'ateşledi']), { splitEvery: 3 });
    const c = await api(env, 'POST', '/bridge/chat', chatBody({ stream: true }));
    assert.equal(c.status, 200);
    assert.match(c.headers['content-type'], /text\/event-stream/);
    const parts = parseSseText(c.text);
    assert.equal(parts.at(-1), '[DONE]');
    const chunks = parts.slice(0, -1).map((p) => JSON.parse(p));
    assert.equal(chunks.map((ch) => ch.choices[0].delta.content || '').join(''), 'Nöron 🧠 ateşledi');
    assert.equal(chunks[0].choices[0].delta.role, 'assistant');
    assert.equal(chunks.at(-1).choices[0].finish_reason, 'stop');
  } finally { await env.close(); }
});

test('stream that ends without response.completed is an error (both modes)', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    env.fake.responsesHandler = (req, res) => sse(res, helloEvents().slice(0, 3));
    const a = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(a.status, 502); assert.equal(a.json().error.code, 'stream_incomplete');
    env.fake.responsesHandler = (req, res) => sse(res, helloEvents().slice(0, 3), { endEarly: true });
    const b = await api(env, 'POST', '/bridge/chat', chatBody({ stream: true }));
    assert.equal(b.status, 200);
    const parts = parseSseText(b.text);
    assert.ok(!parts.includes('[DONE]'));
    assert.equal(JSON.parse(parts.at(-1)).error.code, 'stream_incomplete');
    env.fake.responsesHandler = (req, res) => sse(res, [helloEvents()[0], { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }]);
    const c = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(c.json().error.code, 'response_incomplete');
  } finally { await env.close(); }
});

test('response.failed codes are mapped; before any text the HTTP status is preserved', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    const fail = (code) => (req, res) => sse(res, [helloEvents()[0], { type: 'response.failed', response: { error: { code, message: 'x' } } }]);
    env.fake.responsesHandler = fail('subscription_sharing_usage_limit_exceeded');
    for (const stream of [false, true]) {
      const r = await api(env, 'POST', '/bridge/chat', chatBody({ stream }));
      assert.equal(r.status, 429);
      assert.equal(r.json().error.code, 'subscription_sharing_usage_limit_exceeded');
      assert.ok(r.json().error.message.includes('https://chatgpt.com/settings/usage'));
    }
    env.fake.responsesHandler = (req, res) => sse(res, [helloEvents()[1], { type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }]);
    const mid = await api(env, 'POST', '/bridge/chat', chatBody({ stream: true }));
    assert.equal(mid.status, 200);
    assert.equal(JSON.parse(parseSseText(mid.text).at(-1)).error.code, 'subscription_sharing_usage_limit_exceeded');
    env.fake.responsesHandler = fail('server_error');
    const o = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(o.status, 502); assert.equal(o.json().error.code, 'server_error');
    env.fake.responsesHandler = (req, res) => sse(res, [{ type: 'error', code: 'subscription_sharing_user_unavailable', message: 'x' }]);
    assert.equal((await api(env, 'POST', '/bridge/chat', chatBody())).json().error.code, 'subscription_sharing_user_unavailable');
  } finally { await env.close(); }
});

test('pre-stream errors: not eligible is not retried; 503 retried with bounded backoff; admission {detail}', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    env.fake.responsesHandler = (req, res) => { res.writeHead(403, { 'content-type': 'application/json', 'x-request-id': 'req_abc' }); res.end(JSON.stringify({ error: { code: 'subscription_sharing_user_not_eligible', message: 'no' } })); };
    let r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 403);
    assert.deepEqual(Object.keys(r.json().error).sort(), ['code', 'message', 'requestId', 'status']);
    assert.equal(r.json().error.code, 'subscription_sharing_user_not_eligible');
    assert.equal(r.json().error.requestId, 'req_abc');
    assert.equal(env.fake.calls.responses.length, 1);
    assert.equal(env.fake.calls.token.length, 1, 'no OAuth loop');

    env.fake.calls.responses.length = 0;
    env.fake.responsesHandler = (req, res) => { res.writeHead(503, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { code: 'subscription_sharing_usage_unavailable' } })); };
    r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 503); assert.equal(env.fake.calls.responses.length, 3); // 1 + 2 bounded retries

    env.fake.calls.responses.length = 0;
    env.fake.responsesHandler = (req, res, body, n) => (n === 1
      ? (res.writeHead(503, { 'content-type': 'application/json' }), res.end('{"detail":"Direct routing unavailable"}'))
      : sse(res, helloEvents()));
    r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 200); assert.equal(env.fake.calls.responses.length, 2);

    env.fake.calls.responses.length = 0;
    env.fake.responsesHandler = (req, res) => { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { code: 'subscription_sharing_unsupported_capability', param: 'tools' } })); };
    r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 400); assert.equal(r.json().error.param, 'tools'); assert.equal(env.fake.calls.responses.length, 1);
  } finally { await env.close(); }
});

test('client disconnect aborts the upstream request', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    let upstreamOpen;
    const opened = new Promise((r) => { upstreamOpen = r; });
    const closed = new Promise((r) => { env.fake.onResponsesClose = r; });
    env.fake.responsesHandler = (req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'thinking' })}\n\n`);
      res.on('close', () => env.fake.onResponsesClose(true));
      upstreamOpen();
      // never completes
    };
    const body = JSON.stringify(chatBody({ stream: true }));
    const req = http.request({ host: '127.0.0.1', port: env.port, method: 'POST', path: '/bridge/chat', agent: false, headers: { host: `127.0.0.1:${env.port}`, ...B, 'x-cognigraph-key': env.key, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } });
    req.on('error', () => {});
    req.on('response', (res) => { res.once('data', () => req.destroy()); res.on('error', () => {}); });
    req.end(body);
    await opened;
    assert.equal(await closed, true);
  } finally { await env.close(); }
});

test('401 from Responses triggers one forced refresh and a single retry', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    env.fake.responsesHandler = (req, res, body, n) => (n === 1
      ? (res.writeHead(401, { 'content-type': 'application/json' }), res.end('{"detail":"expired"}'))
      : sse(res, helloEvents()));
    const r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 200);
    assert.equal(env.fake.calls.token.filter((p) => p.grant_type === 'refresh_token').length, 1);
    assert.notEqual(env.fake.calls.responses[0].bearer, env.fake.calls.responses[1].bearer);
  } finally { await env.close(); }
});

// ---------------------------------------------------------------------------------------------
// Refresh

test('refresh: rotation stored atomically, single-flight under concurrent requests', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    await api(env, 'GET', '/bridge/models');
    const before = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).tokens;
    env.fake.clock.offset = 3400 * 1000; // inside the 5-minute refresh window
    env.fake.tokenDelayMs = 50;
    const rs = await Promise.all(Array.from({ length: 4 }, () => api(env, 'POST', '/bridge/chat', chatBody())));
    assert.deepEqual(rs.map((r) => r.status), [200, 200, 200, 200]);
    const refreshes = env.fake.calls.token.filter((p) => p.grant_type === 'refresh_token');
    assert.equal(refreshes.length, 1);
    assert.deepEqual(Object.keys(refreshes[0]).sort(), ['client_id', 'grant_type', 'refresh_token', 'resource']);
    assert.equal(refreshes[0].client_id, ISSUED_CLIENT);
    assert.equal(refreshes[0].refresh_token, before.refresh_token);
    const after = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).tokens;
    assert.notEqual(after.refresh_token, before.refresh_token);
    assert.notEqual(after.access_token, before.access_token);
    assert.equal(after.pending_verification, undefined);
    assert.ok(env.fake.calls.responses.every((c) => c.bearer === after.access_token));
    assert.equal(env.fake.refreshTokens.get(before.refresh_token).used, true);
    if (process.platform !== 'win32') assert.equal((await fsp.stat(env.bridge.store.file)).mode & 0o777, 0o600);
  } finally { await env.close(); }
});

test('refresh honours earliest_refresh_at while the access token is still valid', async () => {
  const env = await makeEnv();
  try {
    env.fake.earliestRefreshAt = Math.floor(Date.now() / 1000) + 3500;
    await env.listen(); await signIn(env);
    env.fake.clock.offset = 3400 * 1000;
    assert.equal((await api(env, 'POST', '/bridge/chat', chatBody())).status, 200);
    assert.equal(env.fake.calls.token.filter((p) => p.grant_type === 'refresh_token').length, 0);
    env.fake.clock.offset = 3510 * 1000;
    assert.equal((await api(env, 'POST', '/bridge/chat', chatBody())).status, 200);
    assert.equal(env.fake.calls.token.filter((p) => p.grant_type === 'refresh_token').length, 1);
  } finally { await env.close(); }
});

test('terminal refresh error clears tokens (keeps host id and client id); temporary keeps them', async () => {
  for (const code of ['invalid_grant', 'refresh_token_reused', 'refresh_token_expired']) {
    const env = await makeEnv();
    try {
      await env.listen(); await signIn(env);
      const host = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).ext_agent_host_id;
      env.fake.clock.offset = 3700 * 1000; // access token expired
      env.fake.tokenHook = (p) => (p.grant_type === 'refresh_token' ? { status: 400, body: { error: code } } : undefined);
      const r = await api(env, 'POST', '/bridge/chat', chatBody());
      assert.equal(r.status, 401); assert.equal(r.json().error.code, 'signin_required');
      const rec = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8'));
      assert.equal(rec.tokens, undefined);
      assert.equal(rec.ext_agent_host_id, host);
      assert.equal(rec.registration.client_id, ISSUED_CLIENT);
      assert.equal((await api(env, 'GET', '/bridge/status')).json().signedIn, false);
    } finally { await env.close(); }
  }
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    env.fake.clock.offset = 3700 * 1000;
    env.fake.tokenHook = (p) => (p.grant_type === 'refresh_token' ? { status: 500, body: { error: 'server_error' } } : undefined);
    const r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 503); assert.equal(r.json().error.code, 'refresh_unavailable');
    const rec = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8'));
    assert.ok(rec.tokens && rec.tokens.refresh_token);
    // still valid access token + temporary failure: keep serving with the current token
    env.fake.clock.offset = 3400 * 1000;
    assert.equal((await api(env, 'POST', '/bridge/chat', chatBody())).status, 200);
    env.fake.tokenHook = null;
    env.fake.clock.offset = 3700 * 1000;
    assert.equal((await api(env, 'POST', '/bridge/chat', chatBody())).status, 200);
  } finally { await env.close(); }
});

test('refreshed ID token for another account is rejected and tokens are cleared', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    env.fake.clock.offset = 3700 * 1000;
    env.fake.idTokenMutate = (c) => ({ claims: { ...c, sub: 'someone-else' } });
    const r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.json().error.code, 'signin_required');
    assert.equal(JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).tokens, undefined);
  } finally { await env.close(); }
});

// ---------------------------------------------------------------------------------------------
// Sign-out

test('sign-out revokes the refresh token as documented and keeps host id + client id', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    const rec = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8'));
    const r = await api(env, 'POST', '/bridge/signout');
    assert.deepEqual(r.json(), { ok: true, signedIn: false, revoked: true });
    assert.deepEqual(env.fake.calls.revoke, [{ token: rec.tokens.refresh_token, token_type_hint: 'refresh_token', client_id: ISSUED_CLIENT }]);
    const after = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8'));
    assert.equal(after.tokens, undefined);
    assert.equal(after.ext_agent_host_id, rec.ext_agent_host_id);
    assert.equal(after.registration.client_id, ISSUED_CLIENT);
    // next sign-in reuses the client id, without id_token_hint (signed out) but with login_hint
    await signIn(env);
    const q = new URL(env.authUrls.at(-1)).searchParams;
    assert.equal(q.get('client_id'), ISSUED_CLIENT);
    assert.ok(!q.has('id_token_hint') && !q.has('agent_name_hint'));
    assert.equal(q.get('login_hint'), EMAIL);
    // 5xx revocation: bounded retries, then local sign-out reported as unconfirmed
    env.fake.calls.revoke.length = 0;
    env.fake.revokeStatus = 503;
    const out = await env.bridge.logout();
    assert.equal(out.revoked, false);
    assert.equal(env.fake.calls.revoke.length, 3);
    assert.equal((await env.bridge.status()).signedIn, false);
  } finally { await env.close(); }
});

// ---------------------------------------------------------------------------------------------
// Security

test('security: Host, Origin, null origin, custom header, fetch metadata, content type, body size', async () => {
  const env = await makeEnv();
  try {
    const { port } = await env.listen();
    const code = async (r) => [r.status, r.text ? JSON.parse(r.text).error?.code : undefined];
    assert.deepEqual(await code(await rawRequest({ port, path: '/bridge/status', headers: B, hostHeader: 'evil.example:' + port })), [403, 'invalid_host']);
    assert.deepEqual(await code(await rawRequest({ port, path: '/', hostHeader: 'evil.example' })), [403, 'invalid_host']);
    assert.deepEqual(await code(await rawRequest({ port, path: '/bridge/status', headers: B, hostHeader: '127.0.0.1:1' })), [403, 'invalid_host']);
    assert.equal((await rawRequest({ port, path: '/bridge/status', headers: B, hostHeader: `localhost:${port}` })).status, 200);
    assert.deepEqual(await code(await api(env, 'GET', '/bridge/status', undefined, { origin: 'https://evil.example' })), [403, 'forbidden_origin']);
    assert.deepEqual(await code(await api(env, 'GET', '/bridge/status', undefined, { origin: 'null' })), [403, 'forbidden_origin']);
    assert.deepEqual(await code(await api(env, 'POST', '/bridge/chat', chatBody(), { origin: 'https://evil.example' })), [403, 'forbidden_origin']);
    assert.equal((await api(env, 'GET', '/bridge/status', undefined, { origin: `http://127.0.0.1:${port}` })).status, 200);
    assert.deepEqual(await code(await rawRequest({ port, path: '/bridge/status' })), [403, 'missing_bridge_header']);
    assert.deepEqual(await code(await rawRequest({ port, path: '/bridge/status', headers: { 'x-cognigraph-bridge': 'yes' } })), [403, 'missing_bridge_header']);
    assert.deepEqual(await code(await rawRequest({ port, method: 'POST', path: '/bridge/signout' })), [403, 'missing_bridge_header']);
    assert.deepEqual(await code(await api(env, 'GET', '/bridge/status', undefined, { 'sec-fetch-site': 'cross-site' })), [403, 'forbidden_origin']);
    assert.deepEqual(await code(await api(env, 'GET', '/bridge/status', undefined, { 'sec-fetch-site': 'same-site' })), [403, 'forbidden_origin']);
    assert.equal((await api(env, 'GET', '/bridge/status', undefined, { 'sec-fetch-site': 'same-origin' })).status, 200);
    assert.equal((await rawRequest({ port, path: '/', headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } })).status, 200);
    assert.equal((await rawRequest({ port, path: '/', headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' } })).status, 403);
    assert.deepEqual(await code(await api(env, 'POST', '/bridge/chat', JSON.stringify(chatBody()), { 'content-type': 'text/plain' })), [415, 'unsupported_media_type']);
    const big = JSON.stringify(chatBody({ pad: 'x'.repeat(300 * 1024) }));
    assert.deepEqual(await code(await api(env, 'POST', '/bridge/chat', big)), [413, 'payload_too_large']);
    assert.deepEqual(await code(await api(env, 'POST', '/bridge/chat', '{not json')), [400, 'invalid_request']);
    assert.deepEqual(await code(await api(env, 'GET', '/bridge/chat')), [405, 'method_not_allowed']);
    assert.deepEqual(await code(await api(env, 'GET', '/bridge/nope')), [404, 'not_found']);
    // preflight: denied for foreign origins, no CORS headers
    const denied = await rawRequest({ port, method: 'OPTIONS', path: '/bridge/chat', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-cognigraph-bridge' } });
    assert.equal(denied.status, 403); assert.equal(denied.headers['access-control-allow-origin'], undefined);
    // error replies never carry wildcard CORS
    const errs = await api(env, 'GET', '/bridge/status', undefined, { origin: 'https://evil.example' });
    assert.equal(errs.headers['access-control-allow-origin'], undefined);
  } finally { await env.close(); }
});

test('security: --allow-origin enables exact CORS (and "null" only when passed explicitly)', async () => {
  const env = await makeEnv({ allowOrigins: ['https://cognigraph.example', 'null'] });
  try {
    const { port } = await env.listen();
    const pre = await rawRequest({ port, method: 'OPTIONS', path: '/bridge/chat', headers: { origin: 'https://cognigraph.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'Content-Type, X-CogniGraph-Bridge', 'access-control-request-private-network': 'true' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers['access-control-allow-origin'], 'https://cognigraph.example');
    assert.equal(pre.headers['access-control-allow-methods'], 'GET, POST');
    assert.equal(pre.headers['access-control-allow-headers'], 'Content-Type, X-CogniGraph-Bridge, X-CogniGraph-Key');
    assert.equal(pre.headers['access-control-allow-private-network'], 'true');
    assert.equal(pre.headers['access-control-allow-credentials'], undefined);
    const badHdr = await rawRequest({ port, method: 'OPTIONS', path: '/bridge/chat', headers: { origin: 'https://cognigraph.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization' } });
    assert.equal(badHdr.status, 403);
    const badMethod = await rawRequest({ port, method: 'OPTIONS', path: '/bridge/chat', headers: { origin: 'https://cognigraph.example', 'access-control-request-method': 'DELETE' } });
    assert.equal(badMethod.status, 403);
    const s = await api(env, 'GET', '/bridge/status', undefined, { origin: 'https://cognigraph.example', 'sec-fetch-site': 'cross-site' });
    assert.equal(s.status, 200);
    assert.equal(s.headers['access-control-allow-origin'], 'https://cognigraph.example');
    const n = await api(env, 'GET', '/bridge/status', undefined, { origin: 'null', 'sec-fetch-site': 'cross-site' });
    assert.equal(n.status, 200);
    assert.equal((await api(env, 'GET', '/bridge/status', undefined, { origin: 'https://other.example' })).status, 403);
    assert.equal((await rawRequest({ port, path: '/bridge/status', headers: { origin: 'https://cognigraph.example' } })).status, 403, 'custom header still required');
  } finally { await env.close(); }
});

test('concurrency cap answers bridge_busy', async () => {
  const env = await makeEnv({ maxConcurrent: 1 });
  try {
    await env.listen(); await signIn(env);
    await api(env, 'GET', '/bridge/models');
    let release; const gate = new Promise((r) => { release = r; });
    env.fake.responsesHandler = async (req, res) => { await gate; sse(res, helloEvents()); };
    const first = api(env, 'POST', '/bridge/chat', chatBody());
    while (env.fake.calls.responses.length < 1) await new Promise((r) => setTimeout(r, 5));
    const second = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(second.status, 429); assert.equal(second.json().error.code, 'bridge_busy');
    release();
    assert.equal((await first).status, 200);
  } finally { await env.close(); }
});

test('static serving: only the one file at /', async () => {
  const env = await makeEnv();
  try {
    const { port } = await env.listen();
    const r = await rawRequest({ port, path: '/' });
    assert.equal(r.status, 200);
    assert.equal(r.text, await fsp.readFile(env.distFile, 'utf8'));
    assert.match(r.headers['content-type'], /text\/html/);
    assert.equal(r.headers['x-frame-options'], 'DENY');
    assert.equal((await rawRequest({ port, path: '/?v=2' })).status, 200);
    const head = await rawRequest({ port, method: 'HEAD', path: '/' });
    assert.equal(head.status, 200); assert.equal(head.text, '');
    for (const p of ['/index.html', '/secret.txt', '/dist/index.html', '/../secret.txt', '/%2e%2e/secret.txt', '//etc/passwd', '/bridge', '/static/x.js']) {
      const x = await rawRequest({ port, path: p });
      assert.equal(x.status, 404, p);
      assert.ok(!x.text.includes('do not serve') && !x.text.includes('<p>brain'), p);
    }
    assert.equal((await rawRequest({ port, method: 'POST', path: '/', body: '' })).status, 405);
  } finally { await env.close(); }
});


// ---------------------------------------------------------------------------------------------
// Review fixes: local bridge key, sign-in start link, upstream hardening

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 3000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timed out waiting'); await sleepMs(5); }
}
/** A second server that must never be contacted (redirect target). */
async function startTrap() {
  const t = { hits: 0 };
  const srv = http.createServer((req, res) => { t.hits++; res.end('{}'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.url = `http://127.0.0.1:${srv.address().port}/trap`;
  t.close = () => new Promise((r) => { srv.close(r); srv.closeAllConnections(); });
  return t;
}
/** Raw TCP request, as any local program (or another OS user) could send it. */
function tcpRequest(port, text) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1', () => sock.end(text));
    const chunks = [];
    sock.on('data', (c) => chunks.push(c));
    sock.on('end', () => { const out = Buffer.concat(chunks).toString(); OBSERVED.push(out); resolve(out); });
    sock.on('error', reject);
  });
}

test('local key: without the per-launch key nothing can use or change the sign-in', async () => {
  const env = await makeEnv();
  try {
    const r = await env.listen(); await signIn(env);
    assert.match(r.appUrl, /^http:\/\/127\.0\.0\.1:\d+\/#bridge-key=[A-Za-z0-9_-]{43}$/);
    assert.notEqual(env.key, createBridge({ configDir: env.dir }).options.bridgeKey, 'fresh key per launch');
    const before = await fsp.readFile(env.bridge.store.file, 'utf8');
    for (const key of [null, 'wrong', env.key.slice(0, -1), env.key + 'x']) {
      const st = await api(env, 'GET', '/bridge/status', undefined, { 'x-cognigraph-key': key });
      assert.equal(st.status, 200);
      assert.deepEqual(st.json(), { ok: true, bridge: 'cognigraph-chatgpt', version: st.json().version, authorized: false });
      for (const [m, p, b] of [['POST', '/bridge/chat', chatBody()], ['GET', '/bridge/models'], ['POST', '/bridge/signout']]) {
        const x = await api(env, m, p, b, { 'x-cognigraph-key': key });
        assert.equal(x.status, 401, p); assert.equal(x.json().error.code, 'bridge_key_required');
      }
    }
    // A local program speaking raw HTTP, with every header a browser check looks for absent.
    const body = JSON.stringify(chatBody());
    const raw = await tcpRequest(env.port, `POST /bridge/chat HTTP/1.1\r\nHost: 127.0.0.1:${env.port}\r\nX-CogniGraph-Bridge: 1\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
    assert.match(raw, /^HTTP\/1\.1 401 /);
    const out = await tcpRequest(env.port, `POST /bridge/signout HTTP/1.1\r\nHost: 127.0.0.1:${env.port}\r\nX-CogniGraph-Bridge: 1\r\nConnection: close\r\n\r\n`);
    assert.match(out, /^HTTP\/1\.1 401 /);
    assert.equal(env.fake.calls.responses.length, 0); assert.equal(env.fake.calls.models.length, 0);
    assert.equal(env.fake.calls.revoke.length, 0);
    assert.equal(await fsp.readFile(env.bridge.store.file, 'utf8'), before);
    // with the key everything works, and the full status is shown
    assert.equal((await api(env, 'GET', '/bridge/status')).json().account, 'm***@example.com');
    assert.equal((await api(env, 'POST', '/bridge/chat', chatBody())).status, 200);
  } finally { await env.close(); }
});

test('redirects from token, JWKS-free and API hosts are never followed', async () => {
  const trap = await startTrap();
  const env = await makeEnv();
  try {
    await env.listen();
    env.fake.tokenHook = () => ({ status: 302, body: {}, headers: { location: trap.url } });
    await assert.rejects(signIn(env), { code: 'token_exchange_failed' });
    env.fake.tokenHook = null;
    await signIn(env);
    env.fake.responsesHandler = (req, res) => { res.writeHead(302, { location: trap.url }); res.end(); };
    const r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 502); assert.equal(r.json().error.code, 'upstream_bad_response');
    env.fake.clock.offset = 3700 * 1000;
    env.fake.tokenHook = (p) => (p.grant_type === 'refresh_token' ? { status: 307, body: {}, headers: { location: trap.url } } : undefined);
    const r2 = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r2.json().error.code, 'refresh_unavailable');
    assert.equal(trap.hits, 0);
  } finally { await env.close(); await trap.close(); }
});

test('re-sign-in with a different account is rejected and keeps the stored credentials', async () => {
  const env = await makeEnv();
  try {
    await signIn(env);
    const before = await fsp.readFile(env.bridge.store.file, 'utf8');
    env.fake.idTokenMutate = (c) => ({ claims: { ...c, sub: 'someone-else' } });
    await assert.rejects(signIn(env), { code: 'account_mismatch' });
    assert.equal(await fsp.readFile(env.bridge.store.file, 'utf8'), before);
  } finally { await env.close(); }
});

test('ID token: algorithm allow-list, key type, azp, iat and nbf', async () => {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: ISSUER, aud: 'c1', sub: 's', exp: now + 60, iat: now };
  const stub = (keys) => ({ async getKeys() { return keys; } });
  const signWith = (alg, key, kid, sign) => {
    const h = Buffer.from(JSON.stringify({ alg, kid })).toString('base64url');
    const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${h}.${p}.${sign(Buffer.from(h + '.' + p), key).toString('base64url')}`;
  };
  // ES256 token with a matching EC key: valid when ES256 is allowed, refused under RS256 only.
  const es = signWith('ES256', EC_KEY.privateKey, 'e1', (d, k) => crypto.sign('sha256', d, { key: k, dsaEncoding: 'ieee-p1363' }));
  assert.equal((await verifyIdToken(es, { jwks: stub([EC_JWK]), issuer: ISSUER, clientId: 'c1', algs: ['ES256'] })).sub, 's');
  await assert.rejects(verifyIdToken(es, { jwks: stub([EC_JWK]), issuer: ISSUER, clientId: 'c1', algs: ['RS256'] }), { reason: 'alg' });
  // PS256 with the RSA key: refused under the RS256 allow-list.
  const ps = signWith('PS256', MAIN_KEY.privateKey, 'k1', (d, k) => crypto.sign('sha256', d, { key: k, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }));
  assert.equal((await verifyIdToken(ps, { jwks: stub([{ ...MAIN_JWK, alg: undefined }]), issuer: ISSUER, clientId: 'c1', algs: ['PS256'] })).sub, 's');
  await assert.rejects(verifyIdToken(ps, { jwks: stub([MAIN_JWK]), issuer: ISSUER, clientId: 'c1' }), { reason: 'alg' });
  // A token claiming RS256 but signed with an EC key (DER ECDSA) must not verify against an EC JWK.
  const lie = signWith('RS256', EC_KEY.privateKey, 'e1', (d, k) => crypto.sign('sha256', d, k));
  await assert.rejects(verifyIdToken(lie, { jwks: stub([EC_JWK]), issuer: ISSUER, clientId: 'c1' }), { reason: 'signature' });
  // azp with several audiences; iat / nbf in the future
  const tok = (extra) => signJwt({ ...claims, ...extra });
  const j = stub([MAIN_JWK]);
  await assert.rejects(verifyIdToken(tok({ aud: ['c1', 'other'], azp: 'other' }), { jwks: j, issuer: ISSUER, clientId: 'c1' }), { reason: 'azp' });
  assert.equal((await verifyIdToken(tok({ aud: ['c1', 'other'], azp: 'c1' }), { jwks: j, issuer: ISSUER, clientId: 'c1' })).sub, 's');
  await assert.rejects(verifyIdToken(tok({ iat: now + 3600 }), { jwks: j, issuer: ISSUER, clientId: 'c1' }), { reason: 'iat' });
  await assert.rejects(verifyIdToken(tok({ nbf: now + 3600 }), { jwks: j, issuer: ISSUER, clientId: 'c1' }), { reason: 'nbf' });
});

test('two callbacks with the valid state: only one code exchange', async () => {
  const env = await makeEnv();
  try {
    let results;
    env.setDriver(async (startUrl) => {
      const cb = env.fake.authorize(await follow(env, startUrl));
      results = await Promise.all([rawGet(cb), rawGet(cb)]);
    });
    assert.equal((await env.bridge.login()).signedIn, true);
    await waitFor(() => results);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 404]);
    assert.equal(env.fake.calls.token.length, 1);
  } finally { await env.close(); }
});

test('first registration needs the fixed callback port; later sign-ins fall back to a free port', async () => {
  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const fixed = probe.address().port;
  const env = await makeEnv({ callbackPort: fixed });
  env.fake.firstRegPort = fixed;
  try {
    await assert.rejects(env.bridge.login(), { code: 'callback_port_busy' });
    assert.equal(env.opened.length, 0, 'no browser opened');
    await new Promise((r) => probe.close(r));
    await signIn(env);
    assert.equal(new URL(new URL(env.authUrls[0]).searchParams.get('redirect_uri')).port, String(fixed));
    await new Promise((r) => probe.listen(fixed, '127.0.0.1', r)); // busy again
    await signIn(env);
    const p2 = new URL(new URL(env.authUrls[1]).searchParams.get('redirect_uri')).port;
    assert.notEqual(p2, String(fixed));
  } finally { await env.close(); await new Promise((r) => probe.close(r)); }
});

test('per-request upstream timeout answers upstream_timeout and closes the upstream request', async () => {
  const env = await makeEnv({ upstreamTimeoutMs: 150 });
  try {
    await env.listen(); await signIn(env);
    env.fake.responsesHandler = (req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify(helloEvents()[0])}\n\n`); };
    const r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 504); assert.equal(r.json().error.code, 'upstream_timeout');
    await waitFor(() => env.fake.responsesClosed.length === 1);
  } finally { await env.close(); }
});

test('log redaction: remembered tokens and JWT-shaped strings', async () => {
  const env = await makeEnv();
  try {
    await signIn(env);
    const rec = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8'));
    const foreignJwt = signJwt({ sub: 'x', note: 'never seen by the bridge' });
    const out = env.bridge._redact(`a ${rec.tokens.access_token} b ${rec.tokens.refresh_token} c ${foreignJwt} d ?code=abc123&x=1`);
    assert.ok(!out.includes(rec.tokens.access_token) && !out.includes(rec.tokens.refresh_token) && !out.includes(foreignJwt));
    assert.ok(!out.includes('abc123'));
    assert.equal((out.match(/\[redacted\]/g) || []).length, 3);
    assert.ok(out.includes('[redacted-jwt]'));
  } finally { await env.close(); }
});

test('chunked bodies are capped too, and a schema too deep to serialise is a bad request', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    const parts = Array.from({ length: 20 }, () => 'x'.repeat(16 * 1024));
    parts[0] = '{"messages":[],"pad":"' + parts[0];
    const r = await api(env, 'POST', '/bridge/chat', parts, { 'transfer-encoding': 'chunked' });
    assert.equal(r.status, 413); assert.equal(r.json().error.code, 'payload_too_large');
    const depth = 40_000;
    const deep = '{"messages":[{"role":"user","content":"x"}],"response_format":{"type":"json_schema","json_schema":{"name":"n","schema":'
      + '{"a":'.repeat(depth) + '1' + '}'.repeat(depth) + '}}}';
    const t0 = Date.now();
    const d = await api(env, 'POST', '/bridge/chat', deep);
    assert.equal(d.status, 400); assert.equal(d.json().error.code, 'invalid_request');
    assert.ok(Date.now() - t0 < 1000, 'no retries');
    assert.equal(env.fake.calls.responses.length, 0);
  } finally { await env.close(); }
});

test('refresh lock: owner-only release, stale lock broken once, fresh lock respected', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cg-lock-'));
  try {
    const store = createStore(dir);
    const lock = path.join(dir, 'refresh.lock');
    // A lock that is not ours (e.g. someone broke ours after a long stall) is not removed by us.
    await store.withLock(async () => { await fsp.rm(lock); await fsp.writeFile(lock, 'other-process'); });
    assert.equal(await fsp.readFile(lock, 'utf8'), 'other-process');
    // ... and it blocks while fresh
    await assert.rejects(store.withLock(async () => {}, { waitMs: 100 }), { code: 'refresh_unavailable' });
    // Several waiters on a stale lock: exactly one inside at a time.
    const old = new Date(Date.now() - 120_000);
    await fsp.utimes(lock, old, old);
    let inside = 0; let max = 0; let runs = 0;
    await Promise.all(Array.from({ length: 8 }, () => store.withLock(async () => {
      inside++; runs++; max = Math.max(max, inside); await sleepMs(5); inside--;
    }, { staleMs: 60_000 })));
    assert.equal(runs, 8); assert.equal(max, 1);
    // A breaker that crashed leaves an old break file: it is cleaned up, the stale lock is still broken.
    await fsp.writeFile(lock, 'crashed'); await fsp.utimes(lock, old, old);
    await fsp.writeFile(lock + '.break', ''); await fsp.utimes(lock + '.break', old, old);
    let ran = false;
    await store.withLock(async () => { ran = true; });
    assert.ok(ran);
    assert.deepEqual(await fsp.readdir(dir), [], 'no lock or stale files left');
  } finally { await fsp.rm(dir, { recursive: true, force: true }); }
});

test('sign-out during a refresh revokes the live replacement token and nothing is re-saved', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    const old = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).tokens.refresh_token;
    env.fake.clock.offset = 3700 * 1000;
    env.fake.tokenDelayMs = 200;
    const chat = api(env, 'POST', '/bridge/chat', chatBody());
    await waitFor(() => env.fake.calls.token.some((p) => p.grant_type === 'refresh_token'));
    const out = await api(env, 'POST', '/bridge/signout');
    assert.equal(out.json().revoked, true);
    const c = await chat;
    assert.equal(c.status, 401);
    assert.equal(env.fake.calls.responses.length, 0);
    assert.equal(env.fake.calls.revoke.length, 1);
    const revoked = env.fake.calls.revoke[0].token;
    assert.notEqual(revoked, old, 'the consumed token is not the one revoked');
    assert.equal(env.fake.refreshTokens.get(revoked).used, false, 'the live replacement was revoked');
    assert.equal(JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).tokens, undefined);
    assert.equal((await api(env, 'GET', '/bridge/status')).json().signedIn, false);
  } finally { await env.close(); }
});

test('sign-out stops running requests', async () => {
  const env = await makeEnv({ streamOpenAfterMs: 20 });
  try {
    await env.listen(); await signIn(env);
    env.fake.responsesHandler = (req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify(helloEvents()[1])}\n\n`); };
    const chat = api(env, 'POST', '/bridge/chat', chatBody({ stream: true }));
    await waitFor(() => env.fake.calls.responses.length === 1);
    await api(env, 'POST', '/bridge/signout');
    const c = await chat;
    const last = JSON.parse(parseSseText(c.text).at(-1));
    assert.equal(last.error.code, 'signed_out');
    await waitFor(() => env.fake.responsesClosed.length === 1);
  } finally { await env.close(); }
});

test('model-list failures keep their code, status and request id', async () => {
  const env = await makeEnv({ usagePauseMs: 60_000 });
  try {
    await env.listen(); await signIn(env);
    env.fake.modelsHandler = (req, res) => { res.writeHead(403, { 'content-type': 'application/json', 'x-request-id': 'req_m1' }); res.end('{"detail":"region"}'); };
    let r = await api(env, 'POST', '/bridge/chat', chatBody({ model: 'openai/gpt-6-luna' }));
    assert.equal(r.status, 403); assert.equal(r.json().error.code, 'forbidden'); assert.equal(r.json().error.requestId, 'req_m1');
    r = await api(env, 'GET', '/bridge/models');
    assert.equal(r.status, 403); assert.equal(r.json().error.code, 'forbidden');
    env.fake.modelsHandler = (req, res) => { res.writeHead(503, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { code: 'subscription_sharing_usage_unavailable' } })); };
    r = await api(env, 'POST', '/bridge/chat', chatBody({ model: 'openai/gpt-6-luna' }));
    assert.equal(r.status, 503); assert.equal(r.json().error.code, 'subscription_sharing_usage_unavailable');
    // transient list failure + a model usable without the list -> the request goes ahead
    r = await api(env, 'POST', '/bridge/chat', chatBody({ model: 'gpt-6.1-sol' }));
    assert.equal(r.status, 200); assert.equal(r.json().model, 'gpt-6.1-sol');
    env.fake.modelsHandler = (req, res) => { res.writeHead(429, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { code: 'subscription_sharing_usage_limit_exceeded' } })); };
    const before = env.fake.calls.responses.length;
    r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 429); assert.equal(r.json().error.code, 'subscription_sharing_usage_limit_exceeded');
    env.fake.modelsHandler = null;
    r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 429, 'usage pause applies after a limit from /v1/models too');
    assert.equal(env.fake.calls.responses.length, before);
  } finally { await env.close(); }
  const env2 = await makeEnv();
  try {
    await env2.listen(); await signIn(env2);
    env2.fake.models = [];
    const r = await api(env2, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 503); assert.equal(r.json().error.code, 'no_model');
  } finally { await env2.close(); }
});

test('stream: opens with an SSE comment and heartbeats while the model is slow', async () => {
  const env = await makeEnv({ streamOpenAfterMs: 30, heartbeatMs: 30 });
  try {
    await env.listen(); await signIn(env);
    let release; const gate = new Promise((r) => { release = r; });
    env.fake.responsesHandler = async (req, res) => { await gate; sse(res, helloEvents()); };
    const got = await new Promise((resolve, reject) => {
      const body = JSON.stringify(chatBody({ stream: true }));
      const req = http.request({ host: '127.0.0.1', port: env.port, method: 'POST', path: '/bridge/chat', agent: false,
        headers: { host: `127.0.0.1:${env.port}`, ...B, 'x-cognigraph-key': env.key, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
        let text = ''; let sawHeadersBeforeText = false;
        res.on('data', (c) => { text += c; if (/: keepalive/.test(text) && !sawHeadersBeforeText) { sawHeadersBeforeText = !text.includes('data:'); release(); } });
        res.on('end', () => { OBSERVED.push(text); resolve({ status: res.statusCode, type: res.headers['content-type'], text, sawHeadersBeforeText }); });
      });
      req.on('error', reject);
      req.end(body);
    });
    assert.equal(got.status, 200); assert.match(got.type, /event-stream/);
    assert.ok(got.sawHeadersBeforeText);
    assert.ok(got.text.startsWith(': waiting\n\n'));
    const data = got.text.split('\n\n').filter((b) => b.startsWith('data: ')).map((b) => b.slice(6));
    assert.equal(data.at(-1), '[DONE]');
    assert.equal(data.slice(0, -1).map((d) => JSON.parse(d).choices[0].delta.content || '').join(''), 'Hello, world!');
    // an error after the stream opened arrives as a data event, never with [DONE]
    env.fake.responsesHandler = async (req, res) => { await sleepMs(80); res.writeHead(403, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { code: 'subscription_sharing_user_not_eligible' } })); };
    const e = await api(env, 'POST', '/bridge/chat', chatBody({ stream: true }));
    assert.equal(e.status, 200);
    assert.ok(e.text.startsWith(': waiting'));
    assert.ok(!e.text.includes('[DONE]'));
    assert.equal(JSON.parse(parseSseText(e.text).at(-1)).error.code, 'subscription_sharing_user_not_eligible');
  } finally { await env.close(); }
});

test('reasoning effort is passed on; if the model rejects it the request is sent once without it', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    let r = await api(env, 'POST', '/bridge/chat', chatBody({ reasoning: { effort: 'none' } }));
    assert.equal(r.status, 200);
    assert.deepEqual(env.fake.calls.responses.map((c) => c.body.reasoning), [{ effort: 'none' }, undefined]);
    env.fake.calls.responses.length = 0;
    env.fake.reasoningEfforts.push('none');
    r = await api(env, 'POST', '/bridge/chat', chatBody({ reasoning: { effort: 'none' } }));
    assert.equal(r.status, 200); assert.equal(env.fake.calls.responses.length, 1);
  } finally { await env.close(); }
});

test('temporary failures inside the stream are retried only before any text; request id kept', async () => {
  const env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    const failed = (code) => ({ type: 'response.failed', response: { error: { code } } });
    env.fake.responsesHandler = (req, res, body, n) => (n === 1 ? sse(res, [helloEvents()[0], failed('subscription_sharing_usage_unavailable')]) : sse(res, helloEvents()));
    let r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 200); assert.equal(env.fake.calls.responses.length, 2);
    env.fake.calls.responses.length = 0;
    env.fake.responsesHandler = (req, res) => sse(res, [helloEvents()[1], failed('subscription_sharing_usage_unavailable')]);
    r = await api(env, 'POST', '/bridge/chat', chatBody({ stream: true }));
    assert.equal(JSON.parse(parseSseText(r.text).at(-1)).error.code, 'subscription_sharing_usage_unavailable');
    assert.equal(env.fake.calls.responses.length, 1, 'not retried after text');
    const withId = (events, opts) => (req, res) => { res.setHeader('x-request-id', 'req_stream_1'); return sse(res, events, opts); };
    env.fake.responsesHandler = withId([helloEvents()[0], failed('subscription_sharing_usage_limit_exceeded')]);
    r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 429); assert.equal(r.json().error.requestId, 'req_stream_1');
    env.fake.responsesHandler = withId(helloEvents().slice(0, 2));
    r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.json().error.code, 'stream_incomplete'); assert.equal(r.json().error.requestId, 'req_stream_1');
  } finally { await env.close(); }
});

test('refresh: an ID token that cannot be verified is not adopted, and the new access token is used', async () => {
  // (a) signing keys unreachable after a key rotation
  let env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    const oldId = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).tokens.id_token;
    env.fake.idTokenMutate = (c) => ({ claims: c, signOpts: { key: OTHER_KEY.privateKey, kid: 'k2' } });
    env.fake.jwksFail = true;
    env.fake.clock.offset = 3700 * 1000;
    const r = await api(env, 'POST', '/bridge/chat', chatBody());
    assert.equal(r.status, 200);
    const rec = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8'));
    assert.equal(rec.tokens.id_token, oldId);
    assert.equal(env.fake.calls.responses.at(-1).bearer, rec.tokens.access_token);
    // (b) bad signature: same, nothing cleared
    env.fake.jwksFail = false;
    env.fake.idTokenMutate = (c) => ({ claims: c, signOpts: { key: OTHER_KEY.privateKey } });
    env.fake.clock.offset = 2 * 3700 * 1000;
    assert.equal((await api(env, 'POST', '/bridge/chat', chatBody())).status, 200);
    assert.equal(JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).tokens.id_token, oldId);
    // (c) refresh response without an ID token
    env.fake.idTokenMutate = null; env.fake.refreshOmitsIdToken = true;
    env.fake.clock.offset = 3 * 3700 * 1000;
    assert.equal((await api(env, 'POST', '/bridge/chat', chatBody())).status, 200);
    assert.equal(JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).tokens.id_token, oldId);
  } finally { await env.close(); }
  // (d) a new signing key used seconds after the last JWKS fetch is fetched and adopted
  env = await makeEnv();
  try {
    await env.listen(); await signIn(env);
    env.fake.extraJwks = [ROTATED_JWK];
    env.fake.idTokenMutate = (c) => ({ claims: c, signOpts: { key: OTHER_KEY.privateKey, kid: 'k2' } });
    env.fake.responsesHandler = (req, res, body, n) => (n === 1 ? (res.writeHead(401, { 'content-type': 'application/json' }), res.end('{"detail":"expired"}')) : sse(res, helloEvents()));
    assert.equal((await api(env, 'POST', '/bridge/chat', chatBody())).status, 200);
    const id = JSON.parse(await fsp.readFile(env.bridge.store.file, 'utf8')).tokens.id_token;
    assert.equal(JSON.parse(Buffer.from(id.split('.')[0], 'base64url')).kid, 'k2');
  } finally { await env.close(); }
});

// Must stay last: checks everything collected above.
test('no token (or code) substring ever appears in a bridge HTTP response or log line', () => {
  assert.ok(ALL_TOKENS.size > 20, 'tokens were issued during the run');
  assert.ok(OBSERVED.length > 50);
  const hay = OBSERVED.join('\n');
  for (const t of ALL_TOKENS) {
    for (const piece of [t, t.slice(0, 16), t.slice(-16)]) assert.ok(!hay.includes(piece), 'leaked token material');
  }
  assert.ok(OBSERVED_KEYS.size > 5);
  for (const k of OBSERVED_KEYS) assert.ok(!hay.includes(k.slice(0, 16)), 'bridge key echoed back');
});
