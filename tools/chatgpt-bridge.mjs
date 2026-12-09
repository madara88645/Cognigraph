#!/usr/bin/env node
// CogniGraph local ChatGPT bridge.
//
// Lets the CogniGraph page use the signed-in user's ChatGPT plan through OpenAI's documented
// "Sign in with ChatGPT - ChatGPT plan usage" flow for open-source, locally run apps:
//   loopback OAuth (PKCE + nonce) -> token exchange -> ID-token verification -> Responses API.
// Tokens live only in this process and in one owner-only file on this computer; the browser only
// ever talks to http://127.0.0.1:<port>/bridge/* and never sees a token.
//
// Independent implementation of the publicly documented HTTP flow. Node >= 22, standard library only.

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const VERSION = '1.0.0';
export const BRIDGE_NAME = 'cognigraph-chatgpt';
export const AGENT_NAME = 'CogniGraph';
export const DYNAMIC_CLIENT_ID = 'dynamic_agent_client';
export const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
export const IDENTITY_SCOPES = ['openid', 'profile', 'email'];
export const PLAN_SCOPES = ['offline_access', 'resource.invoke', PLAN_SCOPE];
export const REQUESTED_SCOPE = [...IDENTITY_SCOPES, ...PLAN_SCOPES].join(' ');
export const CALLBACK_PATH = '/auth/callback';
export const DEFAULT_CALLBACK_PORT = 1455;
export const DEFAULT_PORT = 8790;
export const USAGE_URL = 'https://chatgpt.com/settings/usage';
export const BRIDGE_HEADER = 'x-cognigraph-bridge';
export const KEY_HEADER = 'x-cognigraph-key';
export const START_PATH = '/auth/start';

// Values from the discovery document (https://auth.openai.com/.well-known/openid-configuration).
export const DEFAULTS = Object.freeze({
  issuer: 'https://auth.openai.com',
  authorizeUrl: 'https://auth.openai.com/api/accounts/authorize',
  tokenUrl: 'https://auth.openai.com/api/accounts/oauth/token',
  revokeUrl: 'https://auth.openai.com/api/accounts/oauth/revoke',
  jwksUrl: 'https://auth.openai.com/.well-known/jwks.json',
  apiBase: 'https://api.openai.com/v1',
  resource: 'https://api.openai.com/v1',
  idTokenAlgs: ['RS256'],
});

// errors-and-recovery.txt, "Refresh errors": unusable refresh token.
export const TERMINAL_REFRESH_ERRORS = new Set([
  'invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
  'refresh_token_invalidated', 'refresh_token_reused',
]);

// preview-limitations.txt, "Unsupported fields" (never sent upstream).
export const UNSUPPORTED_RESPONSES_FIELDS = Object.freeze([
  'background', 'conversation', 'max_output_tokens', 'max_tool_calls', 'metadata', 'moderation',
  'multi_agent', 'prompt', 'prompt_cache_retention', 'safety_identifier', 'temperature',
  'top_logprobs', 'top_p', 'truncation', 'user', 'previous_response_id',
]);

// ---------------------------------------------------------------------------------------------
// Errors

export class BridgeError extends Error {
  constructor(code, status, message, extra = {}) {
    super(message);
    this.code = code;
    this.status = status;
    Object.assign(this, extra);
  }
  toJSON() {
    const error = { code: this.code, message: this.message, status: this.status };
    if (this.param) error.param = this.param;
    if (this.requestId) error.requestId = this.requestId;
    return { error };
  }
}

const SIGN_IN_HINT = 'run "node tools/chatgpt-bridge.mjs login" on this computer';

// Plain-English message per documented (or bridge) error code.
const ERROR_TEXT = {
  not_signed_in: `The bridge is not signed in to ChatGPT yet; ${SIGN_IN_HINT}, then try again.`,
  signin_required: `Your ChatGPT sign-in has ended or was disconnected; ${SIGN_IN_HINT} to sign in again.`,
  plan_usage_not_enabled: `You are signed in, but ChatGPT plan usage was not allowed for CogniGraph; ${SIGN_IN_HINT} and allow plan usage, or use your own API key instead.`,
  invalid_client: 'OpenAI did not accept this bridge\'s app registration; run "node tools/chatgpt-bridge.mjs logout --forget-registration" and then "login" to register again.',
  subscription_sharing_user_not_eligible: 'ChatGPT plan usage is not available for this account, workspace or plan, so the bridge cannot be used with it; use your own API key instead.',
  subscription_sharing_usage_limit_exceeded: `You have reached a ChatGPT usage limit for your plan or for this app; review it at ${USAGE_URL}.`,
  subscription_sharing_usage_unavailable: 'ChatGPT could not check your plan usage right now; please wait a few minutes and try again.',
  subscription_sharing_unsupported_capability: 'ChatGPT plan usage does not support part of this request; remove that option and try again.',
  subscription_sharing_route_not_supported: 'ChatGPT plan usage does not support this kind of request; please report this to the CogniGraph developers.',
  subscription_sharing_invalid_user: `ChatGPT could not confirm your account for this request; ${SIGN_IN_HINT} if this keeps happening.`,
  chatpass_v2_scope_not_authorized: 'Your ChatGPT sign-in does not allow this request; sign in again and allow plan usage, or report this to the CogniGraph developers.',
  chatpass_v2_invalid_authorization_context: 'Your ChatGPT sign-in does not allow this request; sign in again and allow plan usage, or report this to the CogniGraph developers.',
  subscription_sharing_user_unavailable: 'ChatGPT account information is temporarily unavailable; please wait a minute and try again.',
  unauthorized: `ChatGPT did not accept the bridge's sign-in for this request; ${SIGN_IN_HINT} if this keeps happening.`,
  forbidden: 'ChatGPT refused this request because of an account or regional restriction; check your ChatGPT account.',
  service_unavailable: 'ChatGPT plan usage is temporarily unavailable; please try again in a few minutes.',
  refresh_unavailable: 'The bridge could not renew your ChatGPT sign-in because OpenAI could not be reached; check your internet connection and try again.',
  verification_unavailable: 'The bridge could not verify your renewed ChatGPT sign-in right now; check your internet connection and try again.',
  response_failed: 'ChatGPT could not finish this answer; please try again.',
  response_incomplete: 'ChatGPT stopped before finishing this answer; please try again with a shorter request.',
  stream_incomplete: 'The connection to ChatGPT ended before the answer was finished; please try again.',
  upstream_timeout: 'ChatGPT took too long to answer; please try again.',
  upstream_unreachable: 'The bridge could not reach OpenAI; check your internet connection and try again.',
  upstream_bad_response: 'OpenAI sent a reply the bridge could not read; please try again later.',
  no_model: 'No ChatGPT model is available for this account right now; please try again later.',
  bridge_busy: 'The bridge is already handling several requests; wait for them to finish and try again.',
  invalid_request: 'The request to the bridge was not in the expected format.',
  too_many_messages: 'This conversation has too many messages for the bridge; start a shorter one.',
  input_too_long: 'This request is too long for the bridge; shorten it and try again.',
  payload_too_large: 'This request is too large for the bridge; shorten it and try again.',
  unsupported_media_type: 'Send the request as JSON (Content-Type: application/json).',
  invalid_host: 'This address is not allowed; open the bridge at http://127.0.0.1 with its port.',
  forbidden_origin: 'This web page is not allowed to use the ChatGPT bridge; start the bridge with --allow-origin for it if you trust it.',
  missing_bridge_header: 'Requests to the bridge must include the X-CogniGraph-Bridge: 1 header.',
  bridge_key_required: 'This page is not connected to the bridge yet; open the link the bridge printed in its terminal window (it ends with #bridge-key=...).',
  signed_out: 'You signed out of ChatGPT in the bridge, so this request was stopped.',
  not_found: 'Nothing is served at this address.',
  method_not_allowed: 'This method is not allowed here.',
  internal_error: 'The bridge hit an unexpected problem; please try again.',
};

const DEFAULT_STATUS = {
  subscription_sharing_user_not_eligible: 403, subscription_sharing_usage_limit_exceeded: 429,
  subscription_sharing_usage_unavailable: 503, subscription_sharing_unsupported_capability: 400,
  subscription_sharing_route_not_supported: 403, subscription_sharing_invalid_user: 401,
  chatpass_v2_scope_not_authorized: 403, chatpass_v2_invalid_authorization_context: 403,
  subscription_sharing_user_unavailable: 503,
};

export function bridgeError(code, status, extra = {}) {
  let message = ERROR_TEXT[code] || ERROR_TEXT.response_failed;
  if (code === 'subscription_sharing_unsupported_capability' && extra.param) {
    message = `ChatGPT plan usage does not support "${String(extra.param).slice(0, 80)}" in this request; remove that option and try again.`;
  }
  return new BridgeError(code, status || DEFAULT_STATUS[code] || 502, message, extra);
}

// Codes that may be retried with bounded backoff (errors-and-recovery.txt).
export const RETRYABLE_CODES = new Set([
  'subscription_sharing_usage_unavailable', 'subscription_sharing_user_unavailable', 'service_unavailable',
  'upstream_unreachable',
]);

/** Map a non-2xx Responses/models reply (before a stream opens) to a BridgeError. */
export function mapUpstreamError(status, body, requestId) {
  const extra = {};
  if (requestId) extra.requestId = String(requestId).slice(0, 128);
  const err = body && typeof body === 'object' && body.error && typeof body.error === 'object' ? body.error : null;
  const code = err && typeof err.code === 'string' && err.code ? err.code : null;
  if (err && typeof err.param === 'string') extra.param = err.param;
  if (code && (ERROR_TEXT[code] || DEFAULT_STATUS[code])) return bridgeError(code, status, extra);
  if (code) {
    // Unknown structured code: preserve it, generic advice.
    const e = new BridgeError(code, status, status === 429
      ? `ChatGPT is limiting requests right now; please wait a little and try again (see ${USAGE_URL}).`
      : `ChatGPT returned an error (${code.slice(0, 80)}); please try again later.`, extra);
    return e;
  }
  // Direct-admission failures, e.g. {"detail": "..."}: diagnostic text only, mapped by status.
  if (status === 401) return bridgeError('unauthorized', 401, extra);
  if (status === 403) return bridgeError('forbidden', 403, extra);
  if (status === 503) return bridgeError('service_unavailable', 503, extra);
  if (status === 429) return new BridgeError('rate_limited', 429, `ChatGPT is limiting requests right now; please wait a little and try again (see ${USAGE_URL}).`, extra);
  if (status === 400) return new BridgeError('bad_upstream_request', 400, 'ChatGPT did not accept this request; please report this to the CogniGraph developers.', extra);
  // 5xx and unexpected 1xx/3xx (redirects are never followed) become 502, never the bridge's own status.
  return bridgeError('upstream_bad_response', status >= 500 || status < 400 ? 502 : status, extra);
}

/** Map a response.failed / error stream event to a BridgeError. */
export function mapStreamFailure(event, requestId) {
  const err = (event && event.response && event.response.error) || (event && event.error) || event || {};
  const code = typeof err.code === 'string' && err.code ? err.code : 'response_failed';
  const extra = {};
  if (typeof err.param === 'string') extra.param = err.param;
  if (requestId) extra.requestId = String(requestId).slice(0, 128);
  if (ERROR_TEXT[code] || DEFAULT_STATUS[code]) return bridgeError(code, DEFAULT_STATUS[code] || 502, extra);
  return new BridgeError(code, 502, ERROR_TEXT.response_failed, extra);
}

/** Classify a token-endpoint error reply on refresh: 'terminal' | 'invalid_client' | 'temporary'. */
export function classifyRefreshError(status, body) {
  const codes = [];
  if (body && typeof body === 'object') {
    if (typeof body.error === 'string') codes.push(body.error);
    if (body.error && typeof body.error === 'object' && typeof body.error.code === 'string') codes.push(body.error.code);
    if (typeof body.code === 'string') codes.push(body.code);
  }
  if (codes.some((c) => TERMINAL_REFRESH_ERRORS.has(c))) return 'terminal';
  if (codes.includes('invalid_client')) return 'invalid_client';
  return 'temporary';
}

// ---------------------------------------------------------------------------------------------
// Small pure helpers

export const b64url = (buf) => Buffer.from(buf).toString('base64url');
export const randomToken = (bytes = 32) => b64url(crypto.randomBytes(bytes));

/** RFC 7636 S256: verifier is 43 chars of base64url; challenge = BASE64URL(SHA256(verifier)), no padding. */
export function createPkcePair() {
  const verifier = randomToken(32);
  return { verifier, challenge: pkceChallenge(verifier), method: 'S256' };
}
export function pkceChallenge(verifier) {
  return b64url(crypto.createHash('sha256').update(verifier, 'ascii').digest());
}

export function newHostId() { return 'urn:uuid:' + crypto.randomUUID(); }
export function isValidHostId(id) {
  if (typeof id !== 'string' || id.length > 512) return false;
  return /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    || /^urn:ietf:params:oauth:jwk-thumbprint:[A-Za-z0-9-]+:[A-Za-z0-9_-]+$/.test(id)
    || /^did:key:z[1-9A-HJ-NP-Za-km-z]+$/.test(id);
}

export function parseScopes(value) {
  if (Array.isArray(value)) return [...new Set(value.filter((s) => typeof s === 'string' && s))];
  if (typeof value !== 'string') return [];
  return [...new Set(value.split(/\s+/).filter(Boolean))];
}

export function maskEmail(email) {
  if (typeof email !== 'string') return null;
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return null;
  return email[0] + '***' + email.slice(at);
}

/** Parse earliest_refresh_at (format not documented): Unix seconds, Unix ms, or an ISO string -> ms. */
export function parseTimestamp(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v > 1e12 ? v : v * 1000;
  if (typeof v === 'string' && v) {
    if (/^\d+(\.\d+)?$/.test(v)) return parseTimestamp(Number(v));
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
  }
  return null;
}

/**
 * Build the authorization URL (sign-in.txt, step 2).
 * attempt: {clientId, hostId, redirectUri, state, nonce, challenge, idTokenHint?, loginHint?, consent?}
 */
export function buildAuthorizeUrl(authorizeUrl, attempt, { scope = REQUESTED_SCOPE, resource = DEFAULTS.resource } = {}) {
  const first = attempt.clientId === DYNAMIC_CLIENT_ID;
  const p = new URLSearchParams();
  p.set('client_id', attempt.clientId);
  if (first) p.set('agent_name_hint', AGENT_NAME);
  p.set('ext_agent_host_id', attempt.hostId);
  if (!first && attempt.idTokenHint) p.set('id_token_hint', attempt.idTokenHint);
  if (!first && attempt.loginHint) p.set('login_hint', attempt.loginHint);
  p.set('response_type', 'code');
  p.set('redirect_uri', attempt.redirectUri);
  p.set('scope', scope);
  p.set('resource', resource);
  p.set('state', attempt.state);
  p.set('nonce', attempt.nonce);
  p.set('code_challenge_method', 'S256');
  p.set('code_challenge', attempt.challenge);
  if (!first && attempt.consent) p.set('prompt', 'consent');
  // Percent-encode every value (spaces as %20, not "+", so no parser can read them literally).
  const qs = [...p].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return authorizeUrl + (authorizeUrl.includes('?') ? '&' : '?') + qs;
}

/** Remove id_token_hint (and anything token-like) from a URL before it is shown or logged. */
export function redactAuthorizeUrl(url) {
  try {
    const u = new URL(url);
    const q = u.search.slice(1).split('&').filter((kv) => kv && !/^id_token_hint(=|$)/i.test(kv)).join('&');
    return u.origin + u.pathname + (q ? '?' + q : '');
  } catch { return '[unprintable URL]'; }
}

// ---------------------------------------------------------------------------------------------
// JWT / JWKS

const JWS_ALGS = {
  RS256: { kty: 'RSA', hash: 'sha256' }, RS384: { kty: 'RSA', hash: 'sha384' }, RS512: { kty: 'RSA', hash: 'sha512' },
  PS256: { kty: 'RSA', hash: 'sha256', pss: true }, PS384: { kty: 'RSA', hash: 'sha384', pss: true }, PS512: { kty: 'RSA', hash: 'sha512', pss: true },
  ES256: { kty: 'EC', hash: 'sha256', crv: 'P-256' }, ES384: { kty: 'EC', hash: 'sha384', crv: 'P-384' }, ES512: { kty: 'EC', hash: 'sha512', crv: 'P-521' },
  EdDSA: { kty: 'OKP', hash: null },
};

export function decodeJwt(token) {
  if (typeof token !== 'string') throw new Error('not a JWT');
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]*$/.test(p))) throw new Error('not a JWT');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') throw new Error('not a JWT');
  return { header, payload, signingInput: parts[0] + '.' + parts[1], signature: Buffer.from(parts[2], 'base64url') };
}

export function verifyJwsSignature(decoded, jwk) {
  const spec = JWS_ALGS[decoded.header.alg];
  if (!spec) return false;
  if (jwk.kty !== spec.kty) return false;
  if (jwk.alg && jwk.alg !== decoded.header.alg) return false;
  if (jwk.use && jwk.use !== 'sig') return false;
  if (spec.crv && jwk.crv !== spec.crv) return false;
  let key;
  try { key = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { return false; }
  const opts = { key };
  if (spec.pss) { opts.padding = crypto.constants.RSA_PKCS1_PSS_PADDING; opts.saltLength = crypto.constants.RSA_PSS_SALTLEN_DIGEST; }
  if (spec.kty === 'EC') opts.dsaEncoding = 'ieee-p1363';
  try { return crypto.verify(spec.hash, Buffer.from(decoded.signingInput), opts, decoded.signature); } catch { return false; }
}

export function createJwksCache({ jwksUrl, fetchImpl = fetch, now = Date.now, ttlMs = 10 * 60_000, minRefetchMs = 30_000, timeoutMs = 15_000 }) {
  let keys = null; let fetchedAt = 0; let inflight = null;
  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      let res;
      try {
        res = await fetchImpl(jwksUrl, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
      } catch { throw bridgeError('verification_unavailable', 503); }
      if (res.status !== 200) { await discard(res); throw bridgeError('verification_unavailable', 503); }
      let body;
      try { body = await res.json(); } catch { throw bridgeError('verification_unavailable', 503); }
      if (!body || !Array.isArray(body.keys)) throw bridgeError('verification_unavailable', 503);
      keys = body.keys.filter((k) => k && typeof k === 'object');
      fetchedAt = now();
      return keys;
    })();
    try { return await inflight; } finally { inflight = null; }
  }
  return {
    /** refetch: load the key set again even inside minRefetchMs (an unknown kid may be a fresh key). */
    async getKeys(kid, { refetch = false } = {}) {
      const stale = refetch || !keys || now() - fetchedAt > ttlMs;
      if (stale) await load();
      let found = keys.filter((k) => (kid ? k.kid === kid : true));
      if (!found.length && kid && now() - fetchedAt > minRefetchMs) {
        await load(); // key rotation
        found = keys.filter((k) => k.kid === kid);
      }
      return found;
    },
    clear() { keys = null; fetchedAt = 0; },
  };
}

/**
 * Verify an ID token (sign-in.txt step 4): signature against JWKS, alg allow-list, iss, aud = issued
 * client id, exp, nonce (when expected). Throws BridgeError('id_token_invalid') or verification_unavailable.
 */
export async function verifyIdToken(idToken, { jwks, issuer, clientId, nonce, algs = DEFAULTS.idTokenAlgs, now = Date.now, skewSec = 120 }) {
  const bad = (why) => new BridgeError('id_token_invalid', 401, 'OpenAI returned a sign-in that could not be verified, so it was not used; please try signing in again.', { reason: why });
  let d;
  try { d = decodeJwt(idToken); } catch { throw bad('malformed'); }
  const { header, payload } = d;
  if (!algs.includes(header.alg) || !JWS_ALGS[header.alg]) throw bad('alg');
  const kid = typeof header.kid === 'string' ? header.kid : undefined;
  let candidates = await jwks.getKeys(kid);
  if (!candidates.length && kid) candidates = await jwks.getKeys(kid, { refetch: true }); // key rotation
  if (!candidates.length || !candidates.some((k) => verifyJwsSignature(d, k))) throw bad('signature');
  if (payload.iss !== issuer) throw bad('iss');
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(clientId)) throw bad('aud');
  if (aud.length > 1 && payload.azp !== clientId) throw bad('azp');
  const nowSec = Math.floor(now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp + skewSec < nowSec) throw bad('exp');
  if (typeof payload.iat === 'number' && payload.iat - skewSec > nowSec) throw bad('iat');
  if (typeof payload.nbf === 'number' && payload.nbf - skewSec > nowSec) throw bad('nbf');
  if (nonce !== undefined) {
    if (typeof payload.nonce !== 'string' || !safeEqual(payload.nonce, nonce)) throw bad('nonce');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) throw bad('sub');
  return payload;
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------------------------------------------------------------------------------------------
// SSE parsing (handles chunk boundaries inside lines and inside multi-byte UTF-8 sequences)

export function createSseParser(onEvent) {
  const decoder = new TextDecoder('utf-8');
  let buf = ''; let data = []; let eventName = '';
  function line(l) {
    if (l === '') {
      if (data.length) onEvent({ event: eventName || 'message', data: data.join('\n') });
      data = []; eventName = '';
      return;
    }
    if (l[0] === ':') return;
    const i = l.indexOf(':');
    const field = i === -1 ? l : l.slice(0, i);
    let value = i === -1 ? '' : l.slice(i + 1);
    if (value[0] === ' ') value = value.slice(1);
    if (field === 'data') data.push(value);
    else if (field === 'event') eventName = value;
  }
  function drain() {
    for (;;) {
      const m = /\r\n|\n|\r/.exec(buf);
      if (!m) return;
      // A trailing "\r" may be the first half of "\r\n": wait for more input.
      if (m[0] === '\r' && m.index === buf.length - 1) return;
      const l = buf.slice(0, m.index);
      buf = buf.slice(m.index + m[0].length);
      line(l);
    }
  }
  return {
    push(chunk) { buf += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }); drain(); },
    end() {
      buf += decoder.decode();
      if (buf.endsWith('\r')) buf += '\n';
      drain();
      // A final event without its blank line is incomplete and is dropped (per the SSE spec).
      buf = ''; data = []; eventName = '';
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Chat-completions -> Responses translation

export const REASONING_EFFORTS = Object.freeze(['none', 'minimal', 'low', 'medium', 'high', 'xhigh']);
export const LIMITS = Object.freeze({ maxBodyBytes: 256 * 1024, maxMessages: 64, maxInputChars: 120_000 });

function messageText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    let out = '';
    for (const part of content) {
      if (part && part.type === 'text' && typeof part.text === 'string') out += (out ? '\n' : '') + part.text;
      else throw bridgeError('invalid_request', 400);
    }
    return out;
  }
  throw bridgeError('invalid_request', 400);
}

/**
 * Translate {model?, messages, stream?, ...} into a documented Responses request body.
 * Returns {body, stream}. Throws BridgeError on invalid input.
 */
export function chatToResponsesRequest(req, { model, limits = LIMITS } = {}) {
  if (!req || typeof req !== 'object' || Array.isArray(req)) throw bridgeError('invalid_request', 400);
  const msgs = req.messages;
  if (!Array.isArray(msgs) || msgs.length === 0) throw bridgeError('invalid_request', 400);
  if (msgs.length > limits.maxMessages) throw bridgeError('too_many_messages', 400);
  const instructions = []; const input = []; let chars = 0;
  for (const m of msgs) {
    if (!m || typeof m !== 'object') throw bridgeError('invalid_request', 400);
    const text = messageText(m.content);
    chars += text.length;
    if (chars > limits.maxInputChars) throw bridgeError('input_too_long', 413);
    if (m.role === 'system' || m.role === 'developer') instructions.push(text);
    else if (m.role === 'user' || m.role === 'assistant') input.push({ role: m.role, content: text });
    else throw bridgeError('invalid_request', 400);
  }
  if (!input.length) throw bridgeError('invalid_request', 400);
  const body = { model };
  if (instructions.length) body.instructions = instructions.join('\n\n');
  body.input = input;
  // Optional mappings to fields the docs do not list as unsupported.
  const effort = (req.reasoning && typeof req.reasoning === 'object' ? req.reasoning.effort : undefined) ?? req.reasoning_effort;
  // The docs do not list reasoning as unsupported; if a model rejects the value (400 with a
  // "reasoning..." param) the bridge retries once without it (see runResponses).
  if (REASONING_EFFORTS.includes(effort)) body.reasoning = { effort };
  const rf = req.response_format;
  if (rf && typeof rf === 'object') {
    if (rf.type === 'json_object') body.text = { format: { type: 'json_object' } };
    else if (rf.type === 'json_schema' && rf.json_schema && typeof rf.json_schema === 'object' && rf.json_schema.schema) {
      const f = { type: 'json_schema', name: String(rf.json_schema.name || 'response').slice(0, 64), schema: rf.json_schema.schema };
      if (typeof rf.json_schema.strict === 'boolean') f.strict = rf.json_schema.strict;
      body.text = { format: f };
    }
  }
  // A pass-through schema can be nested deeper than JSON.stringify can handle: refuse it here as a
  // bad request instead of failing later inside the network code.
  try { if (body.text) JSON.stringify(body.text); } catch { throw bridgeError('invalid_request', 400); }
  body.store = false;
  body.stream = true;
  for (const f of UNSUPPORTED_RESPONSES_FIELDS) delete body[f];
  return { body, stream: req.stream === true };
}

// ---------------------------------------------------------------------------------------------
// Storage

export function defaultConfigDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (platform === 'win32') {
    const base = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(base, 'CogniGraph', 'chatgpt-bridge');
  }
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'CogniGraph', 'chatgpt-bridge');
  const xdg = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, '.config');
  return path.join(xdg, 'cognigraph', 'chatgpt-bridge');
}

/** Write a file atomically: temp file (0600, O_EXCL) in the same directory, fsync, rename. */
export async function writeFileAtomic(file, data, { _beforeRename } = {}) {
  const dir = path.dirname(file);
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  const fh = await fsp.open(tmp, 'wx', 0o600);
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally { await fh.close(); }
  try {
    if (process.platform !== 'win32') await fsp.chmod(tmp, 0o600);
    if (_beforeRename) await _beforeRename(tmp);
    await fsp.rename(tmp, file);
  } catch (e) {
    await fsp.rm(tmp, { force: true });
    throw e;
  }
}

export function createStore(configDir) {
  const file = path.join(configDir, 'credentials.json');
  const lockFile = path.join(configDir, 'refresh.lock');
  const breakFile = path.join(configDir, 'refresh.lock.break');
  let chain = Promise.resolve();
  let dirChecked = false;
  async function ensureDir() {
    if (dirChecked) return;
    const created = await fsp.mkdir(configDir, { recursive: true, mode: 0o700 });
    // Only tighten a directory we created ourselves; never chmod a directory the user pointed us at.
    if (created && process.platform !== 'win32') await fsp.chmod(configDir, 0o700);
    dirChecked = true;
  }
  async function dirIsPrivate() {
    if (process.platform === 'win32') return true;
    try { return ((await fsp.stat(configDir)).mode & 0o077) === 0; } catch { return true; }
  }
  async function read() {
    let text;
    try { text = await fsp.readFile(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    try {
      const rec = JSON.parse(text);
      return rec && typeof rec === 'object' ? rec : null;
    } catch {
      throw new BridgeError('store_corrupt', 500, `The bridge's saved sign-in file (${file}) is damaged; delete it and sign in again.`);
    }
  }
  function write(record) {
    const run = chain.then(async () => {
      await ensureDir();
      await writeFileAtomic(file, JSON.stringify(record, null, 2) + '\n');
    });
    chain = run.catch(() => {});
    return run;
  }
  /**
   * Cross-process lock for refresh and sign-out (profiles-and-sessions.txt: serialize refreshes
   * across processes). The lock file holds a random owner id: only the owner removes it, and a
   * stale lock (left by a crash) is broken atomically, so two waiters cannot both take over.
   */
  async function withLock(fn, { waitMs = 15_000, staleMs = 60_000 } = {}) {
    await ensureDir();
    const id = `${process.pid}:${randomToken(12)}`;
    const started = Date.now();
    for (;;) {
      let fh = null;
      try { fh = await fsp.open(lockFile, 'wx', 0o600); } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
      if (fh) {
        try { await fh.writeFile(id); } finally { await fh.close(); }
        break;
      }
      if (await breakStaleLock(staleMs)) continue;
      if (Date.now() - started > waitMs) throw bridgeError('refresh_unavailable', 503);
      await new Promise((r) => setTimeout(r, 50));
    }
    try { return await fn(); } finally { await releaseLock(id); }
  }
  /**
   * Remove a stale lock (left by a crash). Breakers take a short second lock first and re-check
   * under it, so a lock that another waiter has just taken is never removed: a fresh lock can only
   * be created once the stale file is gone, and only one breaker at a time can remove it.
   * Returns true when the caller should try to take the lock again at once.
   */
  async function breakStaleLock(staleMs) {
    const isStale = (st) => Date.now() - st.mtimeMs > staleMs;
    let s1;
    try { s1 = await fsp.stat(lockFile); } catch (e) { return e.code === 'ENOENT'; }
    if (!isStale(s1)) return false;
    let bh;
    try { bh = await fsp.open(breakFile, 'wx', 0o600); } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // Another waiter is breaking it. A break lock is held for milliseconds; an old one is a crash.
      try { if (Date.now() - (await fsp.stat(breakFile)).mtimeMs > 10_000) await fsp.rm(breakFile, { force: true }); } catch {}
      return false;
    }
    try {
      await bh.close();
      let s2 = null;
      try { s2 = await fsp.stat(lockFile); } catch {}
      if (s2 && s2.ino === s1.ino && s2.dev === s1.dev && isStale(s2)) await fsp.rm(lockFile, { force: true });
    } finally { await fsp.rm(breakFile, { force: true }); }
    return true;
  }
  async function releaseLock(id) {
    try { if ((await fsp.readFile(lockFile, 'utf8')) === id) await fsp.rm(lockFile, { force: true }); } catch {}
  }
  return { file, configDir, read, write, withLock, ensureDir, dirIsPrivate };
}

// ---------------------------------------------------------------------------------------------
// Browser opening (no shell; URL passed as a single argv element)

export function openSystemBrowser(url, { platform = process.platform, spawn = execFile } = {}) {
  if (!/^https?:\/\//i.test(url)) return false;
  let cmd; let args;
  if (platform === 'darwin') { cmd = 'open'; args = [url]; }
  else if (platform === 'win32') { cmd = 'rundll32'; args = ['url.dll,FileProtocolHandler', url]; }
  else { cmd = 'xdg-open'; args = [url]; }
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', windowsHide: true }, () => {});
    if (child && typeof child.unref === 'function') child.unref();
    if (child && typeof child.on === 'function') child.on('error', () => {});
    return true;
  } catch { return false; }
}

// ---------------------------------------------------------------------------------------------
// HTML pages for the sign-in tab

function page(title, body) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>`
    + '<style>body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:15vh auto;padding:0 1.25rem;color:#1d1d1f}h1{font-size:1.4rem}</style></head>'
    + `<body><h1>${esc(title)}</h1><p>${esc(body)}</p></body></html>`;
}

// ---------------------------------------------------------------------------------------------
// The bridge

export function createBridge(options = {}) {
  const o = {
    ...DEFAULTS,
    port: DEFAULT_PORT,
    callbackPort: DEFAULT_CALLBACK_PORT,
    allowOrigins: [],
    configDir: defaultConfigDir(),
    distFile: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'index.html'),
    openBrowser: (url) => openSystemBrowser(url),
    log: (line) => process.stderr.write(line + '\n'),
    say: (line) => process.stdout.write(line + '\n'),
    now: Date.now,
    fetchImpl: (...a) => fetch(...a),
    signInTimeoutMs: 5 * 60_000,
    httpTimeoutMs: 30_000,
    upstreamTimeoutMs: 180_000,
    retryDelaysMs: [1000, 3000],
    revokeRetryDelaysMs: [500, 1500, 3000],
    refreshMarginMs: 5 * 60_000,
    usagePauseMs: 60_000,
    maxConcurrent: 4,
    defaultModel: null,
    streamOpenAfterMs: 2500, // open a streamed reply with an SSE comment if no text arrived by then
    heartbeatMs: 5000, // then send an SSE comment this often until the answer ends
    bridgeKey: randomToken(32), // per-launch secret every /bridge/* call must present (except status)
    ...LIMITS,
    ...options,
  };
  const allowOrigins = new Set((o.allowOrigins || []).map(normalizeOrigin));
  const store = createStore(o.configDir);
  const jwks = createJwksCache({ jwksUrl: o.jwksUrl, fetchImpl: o.fetchImpl, now: o.now });
  const doFetch = o.fetchImpl;
  const secrets = new Set();
  let record = null; let loaded = false;
  let refreshing = null; let active = 0; let pausedUntil = 0; let signingOut = false;
  const inflight = new Set(); // AbortControllers of running upstream requests
  let modelCache = null; // {at, models}
  let server = null; let boundPort = null;
  const callbackServers = new Set();

  // ---- logging with redaction --------------------------------------------------------------
  function remember(...vals) { for (const v of vals) if (typeof v === 'string' && v.length >= 8) secrets.add(v); }
  function redact(text) {
    let s = String(text);
    for (const t of secrets) if (s.includes(t)) s = s.split(t).join('[redacted]');
    s = s.replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[redacted-jwt]');
    s = s.replace(/([?&](?:id_token_hint|code|access_token|refresh_token|id_token)=)[^&\s]+/g, '$1[redacted]');
    return s;
  }
  const log = (msg) => { try { o.log(redact(msg)); } catch {} };
  const say = (msg) => { try { o.say(redact(msg)); } catch {} };

  // ---- record -------------------------------------------------------------------------------
  async function load() {
    if (!loaded) {
      record = await store.read();
      loaded = true;
      if (record && record.tokens) remember(record.tokens.access_token, record.tokens.refresh_token, record.tokens.id_token);
    }
    return record;
  }
  async function save(next) {
    record = next;
    if (next && next.tokens) remember(next.tokens.access_token, next.tokens.refresh_token, next.tokens.id_token);
    await store.write(next);
  }
  async function ensureHostId() {
    const rec = (await load()) || { version: 1 };
    if (!isValidHostId(rec.ext_agent_host_id)) {
      await save({ ...rec, version: 1, ext_agent_host_id: newHostId() });
    }
    return record.ext_agent_host_id;
  }
  function planUsageOf(rec) { return !!(rec && rec.tokens && Array.isArray(rec.tokens.scopes) && rec.tokens.scopes.includes(PLAN_SCOPE)); }

  // ---- network helpers ----------------------------------------------------------------------
  async function postForm(url, params, { timeoutMs = o.httpTimeoutMs } = {}) {
    const res = await doFetch(url, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
    let body = null;
    const text = await res.text().catch(() => '');
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    return { status: res.status, body };
  }

  // ---- sign-in ------------------------------------------------------------------------------
  function listenCallback(port) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer();
      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => { srv.off('error', reject); resolve(srv); });
    });
  }

  /**
   * Run one sign-in attempt. Returns {signedIn, planUsage, email, firstRegistration}.
   * opts: {enablePlanUsage?: boolean}
   */
  async function login(opts = {}) {
    const hostId = await ensureHostId();
    const rec = record;
    const reg = rec.registration && typeof rec.registration.client_id === 'string' && rec.registration.client_id !== DYNAMIC_CLIENT_ID ? rec.registration : null;
    const first = !reg;
    const clientId = first ? DYNAMIC_CLIENT_ID : reg.client_id;

    // Port: first registration uses the fixed callback port; later sign-ins may use any free port.
    let srv;
    try { srv = await listenCallback(o.callbackPort); } catch (e) {
      if (e.code === 'EADDRINUSE' && !first) srv = await listenCallback(0);
      else if (e.code === 'EADDRINUSE') {
        throw new BridgeError('callback_port_busy', 409, `Port ${o.callbackPort} on this computer is in use by another program, and the first ChatGPT sign-in needs it; close that program and try again.`);
      } else throw e;
    }
    callbackServers.add(srv);
    const port = srv.address().port;
    const pkce = createPkcePair();
    const attempt = {
      clientId, hostId, redirectUri: `http://127.0.0.1:${port}${CALLBACK_PATH}`,
      state: randomToken(32), nonce: randomToken(32), challenge: pkce.challenge, verifier: pkce.verifier,
      idTokenHint: first ? undefined : (rec.tokens && rec.tokens.id_token) || undefined,
      loginHint: first ? undefined : reg.email || undefined,
      consent: !first && (opts.enablePlanUsage === true || (rec.tokens ? !planUsageOf(rec) : rec.plan_usage_declined === true)),
    };
    const url = buildAuthorizeUrl(o.authorizeUrl, attempt, { resource: o.resource });
    // The authorize URL (state, and the ID token as id_token_hint on re-sign-in) never goes on a
    // command line, where other users of this computer could read it (/proc/<pid>/cmdline), nor
    // into the terminal. The browser is sent to a one-time loopback link that redirects to it.
    const startCode = randomToken(24);
    const startUrl = `http://127.0.0.1:${port}${START_PATH}?k=${startCode}`;
    let startUsed = false;

    let finish;
    const done = new Promise((resolve, reject) => { finish = { resolve, reject }; });
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return; settled = true;
      finish.reject(new BridgeError('signin_timeout', 408, 'Sign-in was not completed in time; run the command again when you are ready.'));
    }, o.signInTimeoutMs);
    timer.unref?.();

    srv.on('request', (req, res) => {
      const send = (status, title, text) => {
        res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" });
        res.end(page(title, text));
      };
      const notFound = () => { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end('Not found'); };
      let u;
      try { u = new URL(req.url, 'http://127.0.0.1'); } catch { return notFound(); }
      if (settled || req.method !== 'GET' || req.headers.host !== `127.0.0.1:${port}`) return notFound();
      if (u.pathname === START_PATH) {
        const k = u.searchParams.get('k');
        if (!k || !safeEqual(k, startCode)) return notFound();
        if (startUsed) {
          log('The one-time sign-in link was opened a second time. If that was not you, stop this sign-in (Ctrl+C) and check who else uses this computer.');
          return send(410, 'This sign-in link was already used', 'Finish signing in in the browser tab that opened first, or run the login command again for a new link.');
        }
        startUsed = true;
        res.writeHead(302, { location: url, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-length': 0 });
        return res.end();
      }
      if (u.pathname !== CALLBACK_PATH) return notFound();
      const q = u.searchParams;
      const st = q.get('state');
      if (!st || !safeEqual(st, attempt.state)) return notFound();
      settled = true;
      clearTimeout(timer);
      handleCallback(q, attempt, first, reg).then((result) => {
        const title = result.planUsage ? 'You are signed in' : 'Signed in, but plan usage is off';
        const text = result.planUsage
          ? 'CogniGraph can now use your ChatGPT plan through the bridge on this computer. You can close this tab.'
          : 'You are signed in, but ChatGPT plan usage was not allowed, so CogniGraph cannot use your plan yet. You can close this tab.';
        send(200, title, text);
        finish.resolve(result);
      }, (err) => {
        send(err.code === 'access_denied' ? 200 : 400, 'Sign-in did not finish', (err instanceof BridgeError ? err.message : 'Something went wrong.') + ' You can close this tab.');
        finish.reject(err instanceof BridgeError ? err : bridgeError('internal_error', 500));
      });
    });

    say('Opening your browser to sign in with ChatGPT.');
    say('If it does not open, copy this one-time address into a browser on this computer:');
    say('  ' + startUrl);
    if (o.openBrowser) { try { await o.openBrowser(startUrl); } catch { /* the printed URL still works */ } }

    try {
      return await done;
    } finally {
      clearTimeout(timer);
      callbackServers.delete(srv);
      await closeServer(srv, 250);
    }
  }

  async function handleCallback(q, attempt, first, reg) {
    const error = q.get('error');
    if (error) {
      if (error === 'access_denied') {
        if (record && !record.tokens) await save({ ...record, plan_usage_declined: true });
        throw new BridgeError('access_denied', 403, 'Sign-in was cancelled or permission was declined, so CogniGraph cannot use your ChatGPT plan; run login again if you change your mind.');
      }
      throw new BridgeError('authorization_failed', 400, 'OpenAI could not complete the sign-in; please try again.', { oauthError: error.slice(0, 64) });
    }
    const code = q.get('code');
    if (!code) throw new BridgeError('authorization_failed', 400, 'OpenAI returned to the bridge without a sign-in code; please try again.');
    const cbClient = q.get('client_id');
    let clientId;
    if (first) {
      if (!cbClient || cbClient === DYNAMIC_CLIENT_ID) {
        throw new BridgeError('registration_incomplete', 400, 'OpenAI did not finish registering CogniGraph for your account; please run login again.');
      }
      clientId = cbClient;
      // Retain the issued client id even if the exchange fails (sign-in.txt: start fresh with it).
      await save({ ...record, registration: { client_id: clientId, issuer: o.issuer } });
    } else {
      if (cbClient && cbClient !== attempt.clientId) {
        throw new BridgeError('client_mismatch', 400, 'OpenAI returned a different app registration than the one this bridge uses, so the sign-in was rejected; please try again.');
      }
      clientId = attempt.clientId;
    }

    let r;
    try {
      r = await postForm(o.tokenUrl, {
        grant_type: 'authorization_code', client_id: clientId, code, code_verifier: attempt.verifier,
        redirect_uri: attempt.redirectUri, resource: o.resource,
      });
    } catch { throw bridgeError('upstream_unreachable', 502); }
    if (r.status !== 200 || !r.body || typeof r.body.access_token !== 'string') {
      const c = r.body && typeof r.body.error === 'string' ? r.body.error : '';
      if (c === 'invalid_grant') throw new BridgeError('invalid_grant', 400, 'The sign-in code expired or was already used; please run login again.');
      if (c === 'invalid_client') throw bridgeError('invalid_client', 401);
      throw new BridgeError('token_exchange_failed', 502, 'OpenAI did not complete the sign-in; please try again in a moment.');
    }
    const t = r.body;
    remember(t.access_token, t.refresh_token, t.id_token);
    if (typeof t.id_token !== 'string') throw new BridgeError('id_token_invalid', 401, 'OpenAI returned a sign-in that could not be verified, so it was not used; please try signing in again.');
    const claims = await verifyIdToken(t.id_token, { jwks, issuer: o.issuer, clientId, nonce: attempt.nonce, algs: o.idTokenAlgs, now: o.now });
    if (!first && reg.subject && claims.sub !== reg.subject) {
      throw new BridgeError('account_mismatch', 409, 'You signed in with a different ChatGPT account than the one this bridge is set up for; sign in with that account, or run logout --forget-registration first.');
    }
    const scopes = parseScopes(typeof t.scope === 'string' ? t.scope : q.get('scope') || '');
    const savedAt = o.now();
    const tokens = buildTokens(t, savedAt, scopes, null);
    const email = typeof claims.email === 'string' ? claims.email : (reg && reg.email) || null;
    const next = {
      ...record, version: 1,
      registration: { client_id: clientId, issuer: o.issuer, subject: claims.sub, email },
      tokens,
    };
    delete next.plan_usage_declined;
    await save(next);
    modelCache = null;
    pausedUntil = 0;
    return { signedIn: true, planUsage: scopes.includes(PLAN_SCOPE), email: maskEmail(email), firstRegistration: first };
  }

  function buildTokens(t, savedAt, scopes, prev) {
    const expiresIn = Number.isFinite(Number(t.expires_in)) && Number(t.expires_in) > 0 ? Number(t.expires_in) : 3600;
    return {
      id_token: typeof t.id_token === 'string' ? t.id_token : prev && prev.id_token,
      access_token: t.access_token,
      refresh_token: typeof t.refresh_token === 'string' ? t.refresh_token : prev && prev.refresh_token,
      token_type: typeof t.token_type === 'string' ? t.token_type : 'Bearer',
      expires_in: expiresIn,
      expires_at: savedAt + expiresIn * 1000,
      earliest_refresh_at: parseTimestamp(t.earliest_refresh_at),
      scopes,
      saved_at: new Date(savedAt).toISOString(),
    };
  }

  // ---- refresh ------------------------------------------------------------------------------
  function needsRefresh(tok, now) {
    if (!tok.expires_at) return true;
    if (now < tok.expires_at - o.refreshMarginMs) return false;
    if (tok.earliest_refresh_at && now < tok.earliest_refresh_at && now < tok.expires_at - 30_000) return false;
    return true;
  }

  async function clearTokens(reason) {
    if (!record) return;
    const next = { ...record };
    delete next.tokens;
    await save(next);
    modelCache = null;
    log(`Cleared saved ChatGPT tokens (${reason}).`);
  }

  async function refresh(force = false) {
    if (signingOut) throw bridgeError('signed_out', 401);
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        return await store.withLock(async () => {
          // Another process may have refreshed already: re-read before using the refresh token.
          loaded = false;
          await load();
          const rec = record;
          if (!rec || !rec.tokens || !rec.registration) throw bridgeError('not_signed_in', 401);
          if (!force && !needsRefresh(rec.tokens, o.now())) return rec.tokens;
          if (!rec.tokens.refresh_token) { await clearTokens('no refresh token'); throw bridgeError('signin_required', 401); }
          const clientId = rec.registration.client_id;
          let r;
          try {
            r = await postForm(o.tokenUrl, { grant_type: 'refresh_token', client_id: clientId, refresh_token: rec.tokens.refresh_token, resource: o.resource });
          } catch {
            throw bridgeError('refresh_unavailable', 503);
          }
          if (r.status === 200 && r.body && typeof r.body.access_token === 'string') {
            const t = r.body;
            remember(t.access_token, t.refresh_token, t.id_token);
            const scopes = typeof t.scope === 'string' ? parseScopes(t.scope) : rec.tokens.scopes;
            const tokens = buildTokens(t, o.now(), scopes, rec.tokens);
            // Store and use the replacement at once (the old refresh token is consumed). A new ID
            // token is adopted only once verified; until then the previous one stays as the hint.
            tokens.id_token = rec.tokens.id_token;
            await save({ ...rec, tokens });
            if (typeof t.id_token === 'string') await adoptRefreshedIdToken(t.id_token);
            log('Renewed the ChatGPT sign-in.');
            return record.tokens;
          }
          const kind = classifyRefreshError(r.status, r.body);
          if (kind === 'terminal') { await clearTokens('refresh token no longer usable'); throw bridgeError('signin_required', 401); }
          if (kind === 'invalid_client') throw bridgeError('invalid_client', 401);
          throw bridgeError('refresh_unavailable', 503);
        });
      } finally { refreshing = null; }
    })();
    return refreshing;
  }

  /**
   * Verify an ID token returned by a refresh. The docs require ID-token validation for sign-in, not
   * for refresh, so a token that cannot be verified (keys unreachable, unknown key, clock skew) is
   * simply not adopted. Only a verified token for another account ends the session.
   */
  async function adoptRefreshedIdToken(idToken) {
    const rec = record;
    let claims;
    try {
      claims = await verifyIdToken(idToken, { jwks, issuer: o.issuer, clientId: rec.registration.client_id, algs: o.idTokenAlgs, now: o.now });
    } catch (e) {
      log(`Kept the previous ID token: the renewed one could not be verified (${e.code === 'verification_unavailable' ? 'signing keys unavailable' : (e.reason || e.code || 'error')}).`);
      return;
    }
    if (rec.registration.subject && claims.sub !== rec.registration.subject) {
      await clearTokens('renewed sign-in belongs to another account');
      throw bridgeError('signin_required', 401);
    }
    const registration = { ...rec.registration };
    if (typeof claims.email === 'string') registration.email = claims.email;
    await save({ ...rec, registration, tokens: { ...rec.tokens, id_token: idToken } });
  }

  /** Return a usable access token (refreshing if needed). Throws BridgeError. */
  async function getAccessToken({ requirePlan = true } = {}) {
    if (signingOut) throw bridgeError('signed_out', 401);
    await load();
    if (!record || !record.tokens || !record.registration) throw bridgeError('not_signed_in', 401);
    if (requirePlan && !planUsageOf(record)) throw bridgeError('plan_usage_not_enabled', 403);
    let tok = record.tokens;
    if (needsRefresh(tok, o.now())) {
      try { tok = await refresh(); } catch (e) {
        // Temporary failure but the current access token is still valid: keep using it.
        const cur = record && record.tokens;
        if ((e.code === 'refresh_unavailable') && cur && o.now() < cur.expires_at - 10_000) tok = cur;
        else throw e;
      }
    }
    if (requirePlan && !(tok.scopes || []).includes(PLAN_SCOPE)) throw bridgeError('plan_usage_not_enabled', 403);
    return tok.access_token;
  }

  // ---- logout -------------------------------------------------------------------------------
  /**
   * Sign out (profiles-and-sessions.txt): stop requests, revoke the refresh token, then clear the
   * tokens; keep the host id and the issued client id. Runs after any in-flight refresh and under
   * the same cross-process lock, so the token revoked is the live one and nothing is re-saved.
   */
  async function logout({ forgetRegistration = false } = {}) {
    signingOut = true;
    try {
      for (const ac of inflight) ac.abort(bridgeError('signed_out', 401));
      if (refreshing) await refreshing.catch(() => {});
      let ran = false;
      const doLogout = async () => {
        ran = true;
        loaded = false;
        await load();
        let revoked = null;
        const tok = record && record.tokens;
        if (tok && tok.refresh_token && record.registration) {
          revoked = false;
          const delays = [0, ...o.revokeRetryDelaysMs];
          for (const d of delays) {
            if (d) await sleep(d);
            let r;
            try {
              r = await postForm(o.revokeUrl, { token: tok.refresh_token, token_type_hint: 'refresh_token', client_id: record.registration.client_id });
            } catch { continue; }
            if (r.status === 200) { revoked = true; break; }
            if (r.status < 500) break;
          }
        }
        if (record) {
          const next = { ...record };
          delete next.tokens;
          delete next.plan_usage_declined;
          if (forgetRegistration) delete next.registration;
          await save(next);
        }
        modelCache = null;
        return { revoked };
      };
      try { return await store.withLock(doLogout); } catch (e) {
        // A lock that cannot be taken must not stop a local sign-out.
        if (!ran && e instanceof BridgeError && e.code === 'refresh_unavailable') return await doLogout();
        throw e;
      }
    } finally { signingOut = false; }
  }

  // ---- status / models / chat ----------------------------------------------------------------
  async function status({ authorized = true } = {}) {
    // Without the bridge key only the bridge's identity is revealed (for detection).
    if (!authorized) return { ok: true, bridge: BRIDGE_NAME, version: VERSION, authorized: false };
    await load();
    const signedIn = !!(record && record.tokens && record.registration);
    const pu = signedIn && planUsageOf(record);
    return {
      ok: true, bridge: BRIDGE_NAME, version: VERSION, authorized: true,
      signedIn,
      planUsage: pu,
      account: signedIn ? maskEmail(record.registration.email) : null,
      defaultModel: o.defaultModel || (modelCache && modelCache.models[0] ? modelCache.models[0].id : null),
    };
  }

  async function apiFetch(pathName, init, signal) {
    const token = await getAccessToken();
    return doFetch(o.apiBase.replace(/\/$/, '') + pathName, {
      ...init, redirect: 'manual', signal,
      headers: { ...(init.headers || {}), authorization: 'Bearer ' + token },
    });
  }

  async function readError(res) {
    const text = await res.text().catch(() => '');
    let body = null; try { body = JSON.parse(text); } catch {}
    const err = mapUpstreamError(res.status, body, res.headers.get('x-request-id'));
    // Pause new plan requests on a usage limit, whether it came from /v1/models or /v1/responses.
    if (err.code === 'subscription_sharing_usage_limit_exceeded') pausedUntil = o.now() + o.usagePauseMs;
    if (body && typeof body.detail === 'string') log(`OpenAI admission reply ${res.status}: ${body.detail.slice(0, 200)}`);
    return err;
  }

  async function listModels() {
    if (modelCache && o.now() - modelCache.at < 5 * 60_000) return modelCache.models;
    let res;
    try {
      res = await apiFetch('/models', { method: 'GET', headers: { accept: 'application/json' } }, AbortSignal.timeout(o.httpTimeoutMs));
    } catch (e) {
      if (e instanceof BridgeError) throw e;
      throw bridgeError(e && e.name === 'TimeoutError' ? 'upstream_timeout' : 'upstream_unreachable', e && e.name === 'TimeoutError' ? 504 : 502);
    }
    if (res.status === 401) { await discard(res); await refresh(true); return listModelsOnce(); }
    if (res.status !== 200) throw await readError(res);
    return parseModels(res);
  }
  async function listModelsOnce() {
    let res;
    try { res = await apiFetch('/models', { method: 'GET', headers: { accept: 'application/json' } }, AbortSignal.timeout(o.httpTimeoutMs)); }
    catch (e) { if (e instanceof BridgeError) throw e; throw bridgeError('upstream_unreachable', 502); }
    if (res.status !== 200) throw await readError(res);
    return parseModels(res);
  }
  async function parseModels(res) {
    let body; try { body = await res.json(); } catch { throw bridgeError('upstream_bad_response', 502); }
    const list = body && Array.isArray(body.models) ? body.models : [];
    const models = list
      .filter((m) => m && m.visibility === 'list' && typeof m.slug === 'string' && m.slug)
      .map((m) => ({ id: m.slug, name: typeof m.display_name === 'string' && m.display_name ? m.display_name : m.slug }));
    modelCache = { at: o.now(), models };
    return models;
  }

  /**
   * Pick the model. Errors from the model list keep their code, status and request id; only a
   * transient failure falls back, and only to a model that can be used without the list.
   */
  async function resolveModel(requested) {
    const listedOnly = typeof requested === 'string' && requested && !requested.includes('/') ? requested : null;
    let models;
    try { models = await listModels(); } catch (e) {
      const transient = e instanceof BridgeError
        && (RETRYABLE_CODES.has(e.code) || e.code === 'upstream_timeout' || e.code === 'upstream_bad_response');
      const usable = listedOnly || o.defaultModel;
      if (!transient || !usable) throw e;
      log(`Could not list ChatGPT models (${e.code}); trying model ${usable} anyway.`);
      return usable;
    }
    if (typeof requested === 'string' && models.some((m) => m.id === requested)) return requested;
    if (o.defaultModel && models.some((m) => m.id === o.defaultModel)) return o.defaultModel;
    if (models.length) return models[0].id;
    throw bridgeError('no_model', 503);
  }

  const abortReason = (signal) => (signal.reason instanceof BridgeError ? signal.reason : bridgeError('upstream_timeout', 504));

  /**
   * Run one Responses request and call handlers as the stream progresses.
   * handlers: {onDelta(text)}; resolves {text, usage, model} on response.completed.
   * Retries (bounded backoff) the documented temporary failures, both as HTTP errors and as
   * response.failed/error events that arrive before any text was passed on.
   */
  async function runResponses(body, signal, handlers = {}) {
    let payload;
    try { payload = JSON.stringify(body); } catch { throw bridgeError('invalid_request', 400); }
    let attempt = 0; let reauthed = false; let emitted = false; let droppedReasoning = false;
    const h = { onDelta(t) { emitted = true; handlers.onDelta?.(t); } };
    const backoff = async () => {
      if (attempt >= o.retryDelaysMs.length) return false;
      await sleep(o.retryDelaysMs[attempt++], signal);
      return true;
    };
    for (;;) {
      if (signal.aborted) throw abortReason(signal);
      let res;
      try {
        res = await apiFetch('/responses', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
          body: payload,
        }, signal);
      } catch (e) {
        if (e instanceof BridgeError) throw e;
        if (signal.aborted) throw abortReason(signal);
        if (await backoff()) continue;
        throw bridgeError('upstream_unreachable', 502);
      }
      if (res.status === 401 && !reauthed) {
        reauthed = true; await discard(res);
        await refresh(true); // a terminal refresh error ends here with signin_required
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        const err = await readError(res);
        if (res.status === 400 && body.reasoning && !droppedReasoning && typeof err.param === 'string' && err.param.startsWith('reasoning')) {
          // The model does not take this reasoning setting: send the same request without it, once.
          droppedReasoning = true;
          body = { ...body }; delete body.reasoning; payload = JSON.stringify(body);
          continue;
        }
        if (RETRYABLE_CODES.has(err.code) && await backoff()) continue;
        throw err;
      }
      try {
        return await consumeStream(res, signal, h, body.model, res.headers.get('x-request-id'));
      } catch (e) {
        if (!emitted && !signal.aborted && e instanceof BridgeError && RETRYABLE_CODES.has(e.code) && await backoff()) continue;
        throw e;
      }
    }
  }

  async function consumeStream(res, signal, handlers, model, requestId) {
    let text = ''; let completed = null; let failure = null;
    const withId = (e) => { if (requestId && !e.requestId) e.requestId = String(requestId).slice(0, 128); return e; };
    const parser = createSseParser(({ data }) => {
      if (completed || failure) return;
      if (data === '[DONE]') return;
      let ev; try { ev = JSON.parse(data); } catch { return; }
      if (!ev || typeof ev.type !== 'string') return;
      switch (ev.type) {
        case 'response.output_text.delta':
          if (typeof ev.delta === 'string' && ev.delta) { text += ev.delta; handlers.onDelta?.(ev.delta); }
          break;
        case 'response.completed': completed = ev.response || {}; break;
        case 'response.failed':
          failure = mapStreamFailure(ev, requestId);
          if (failure.code === 'subscription_sharing_usage_limit_exceeded') pausedUntil = o.now() + o.usagePauseMs;
          break;
        case 'response.incomplete': failure = withId(bridgeError('response_incomplete', 502)); break;
        case 'error':
          failure = mapStreamFailure(ev, requestId);
          if (failure.code === 'subscription_sharing_usage_limit_exceeded') pausedUntil = o.now() + o.usagePauseMs;
          break;
        default: break;
      }
    });
    try {
      for await (const chunk of res.body) {
        parser.push(chunk);
        if (completed || failure) break;
      }
      parser.end();
    } catch (e) {
      if (signal.aborted) throw abortReason(signal);
      throw withId(bridgeError('stream_incomplete', 502));
    } finally {
      try { await res.body?.cancel?.(); } catch {}
    }
    if (failure) throw failure;
    if (!completed) throw withId(bridgeError('stream_incomplete', 502));
    if (!text) text = extractOutputText(completed);
    return { text, usage: completed.usage || null, model };
  }

  // ---- HTTP server -------------------------------------------------------------------------
  function ownOrigins() { return [`http://127.0.0.1:${boundPort}`, `http://localhost:${boundPort}`]; }
  function originAllowed(origin) { return ownOrigins().includes(origin) || allowOrigins.has(origin); }

  function baseHeaders(extra = {}) {
    return { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra };
  }
  function corsHeaders(req) {
    const origin = req.headers.origin;
    if (origin !== undefined && allowOrigins.has(origin)) return { 'access-control-allow-origin': origin, vary: 'Origin' };
    return { vary: 'Origin' };
  }
  function sendJson(req, res, status, obj) {
    if (res.headersSent) { res.destroy(); return; }
    const body = JSON.stringify(obj);
    res.writeHead(status, baseHeaders({ 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), ...corsHeaders(req) }));
    res.end(body);
  }
  function sendError(req, res, err) {
    const e = err instanceof BridgeError ? err : bridgeError('internal_error', 500);
    if (!(err instanceof BridgeError)) log('Unexpected error: ' + (err && err.stack ? err.stack : String(err)));
    sendJson(req, res, e.status, e.toJSON());
  }

  async function readBody(req) {
    const len = Number(req.headers['content-length']);
    if (Number.isFinite(len) && len > o.maxBodyBytes) throw bridgeError('payload_too_large', 413);
    const chunks = []; let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > o.maxBodyBytes) throw bridgeError('payload_too_large', 413);
      chunks.push(c);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  async function handle(req, res) {
    let u;
    try { u = new URL(req.url, 'http://127.0.0.1'); } catch { return sendError(req, res, bridgeError('not_found', 404)); }
    // 1. DNS-rebinding protection.
    const host = String(req.headers.host || '').toLowerCase();
    if (host !== `127.0.0.1:${boundPort}` && host !== `localhost:${boundPort}`) return sendError(req, res, bridgeError('invalid_host', 403));
    // 2. Origin allow-list ("null" only when explicitly allowed).
    const origin = req.headers.origin;
    if (origin !== undefined && !originAllowed(origin)) return sendError(req, res, bridgeError('forbidden_origin', 403));
    // 3. Fetch metadata.
    const sfs = req.headers['sec-fetch-site'];
    if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
      const foreignAllowed = origin !== undefined && allowOrigins.has(origin);
      const topNav = u.pathname === '/' && (req.method === 'GET' || req.method === 'HEAD') && req.headers['sec-fetch-mode'] === 'navigate';
      if (!foreignAllowed && !topNav) return sendError(req, res, bridgeError('forbidden_origin', 403));
    }

    if (u.pathname === '/') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendError(req, res, bridgeError('method_not_allowed', 405));
      return serveIndex(req, res);
    }
    if (!u.pathname.startsWith('/bridge/')) return sendError(req, res, bridgeError('not_found', 404));

    if (req.method === 'OPTIONS') return preflight(req, res);
    if (req.headers[BRIDGE_HEADER] !== '1') return sendError(req, res, bridgeError('missing_bridge_header', 403));
    // 4. Per-launch bridge key: other programs and other users of this computer can reach
    //    127.0.0.1 too, so every call that can use or change the sign-in must prove it got the key
    //    from the link printed in the bridge's terminal.
    const key = req.headers[KEY_HEADER];
    const authorized = typeof key === 'string' && safeEqual(key, o.bridgeKey);

    const route = `${req.method} ${u.pathname}`;
    if (route === 'GET /bridge/status') return sendJson(req, res, 200, await status({ authorized }));
    if (!authorized && ['/bridge/models', '/bridge/signout', '/bridge/chat'].includes(u.pathname)) {
      return sendError(req, res, bridgeError('bridge_key_required', 401));
    }
    switch (route) {
      case 'GET /bridge/models': {
        const models = await listModels();
        return sendJson(req, res, 200, { models });
      }
      case 'POST /bridge/signout': {
        const { revoked } = await logout();
        return sendJson(req, res, 200, { ok: true, signedIn: false, revoked });
      }
      case 'POST /bridge/chat': return chat(req, res);
      default:
        if (['/bridge/status', '/bridge/models', '/bridge/signout', '/bridge/chat'].includes(u.pathname)) return sendError(req, res, bridgeError('method_not_allowed', 405));
        return sendError(req, res, bridgeError('not_found', 404));
    }
  }

  function preflight(req, res) {
    const origin = req.headers.origin;
    const method = String(req.headers['access-control-request-method'] || '');
    const hdrs = String(req.headers['access-control-request-headers'] || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
    const okHeaders = hdrs.every((h) => h === 'content-type' || h === BRIDGE_HEADER || h === KEY_HEADER);
    if (origin === undefined || !originAllowed(origin) || !['GET', 'POST'].includes(method) || !okHeaders) {
      res.writeHead(403, baseHeaders({ 'content-length': 0, vary: 'Origin' }));
      return res.end();
    }
    const h = baseHeaders({
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST',
      'access-control-allow-headers': 'Content-Type, X-CogniGraph-Bridge, X-CogniGraph-Key',
      'access-control-max-age': '600',
      vary: 'Origin',
      'content-length': 0,
    });
    if (req.headers['access-control-request-private-network'] === 'true') h['access-control-allow-private-network'] = 'true';
    res.writeHead(204, h);
    res.end();
  }

  async function serveIndex(req, res) {
    let data;
    try {
      const st = await fsp.stat(o.distFile);
      if (!st.isFile()) throw new Error('not a file');
      data = await fsp.readFile(o.distFile);
    } catch {
      const body = 'CogniGraph page not found. Build it first (dist/index.html), or open the app another way.';
      res.writeHead(404, baseHeaders({ 'content-type': 'text/plain; charset=utf-8' }));
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    res.writeHead(200, baseHeaders({
      'content-type': 'text/html; charset=utf-8', 'content-length': data.length,
      'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'",
    }));
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  async function chat(req, res) {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (!ct.startsWith('application/json')) return sendError(req, res, bridgeError('unsupported_media_type', 415));
    const raw = await readBody(req);
    let parsed;
    try { parsed = JSON.parse(raw); } catch { throw bridgeError('invalid_request', 400); }
    // Validate shape before touching the network.
    const { stream } = chatToResponsesRequest(parsed, { model: 'x', limits: o });
    await getAccessToken(); // not signed in / plan usage disabled -> refuse early
    if (o.now() < pausedUntil) throw bridgeError('subscription_sharing_usage_limit_exceeded', 429);
    if (active >= o.maxConcurrent) throw bridgeError('bridge_busy', 429);
    active++;
    const ac = new AbortController();
    inflight.add(ac);
    const timer = setTimeout(() => ac.abort(bridgeError('upstream_timeout', 504)), o.upstreamTimeoutMs);
    timer.unref?.();
    const onClose = () => { if (!res.writableFinished) ac.abort(new BridgeError('client_closed', 499, 'The page closed the request.')); };
    res.on('close', onClose);
    let hbStart = null; let hb = null;
    try {
      const id = 'chatcmpl-bridge-' + crypto.randomBytes(9).toString('base64url');
      const created = Math.floor(o.now() / 1000);
      if (!stream) {
        const model = await resolveModel(parsed.model);
        const { body } = chatToResponsesRequest(parsed, { model, limits: o });
        const out = await runResponses(body, ac.signal);
        const reply = {
          id, object: 'chat.completion', created, model,
          choices: [{ index: 0, message: { role: 'assistant', content: out.text }, finish_reason: 'stop' }],
        };
        if (out.usage) reply.usage = mapUsage(out.usage);
        return sendJson(req, res, 200, reply);
      }
      // The event stream normally opens with the first text, so an early error still gets a JSON
      // reply with the right HTTP status. If nothing arrived after streamOpenAfterMs, it opens with
      // an SSE comment and keeps sending comments, so clients with a first-byte or idle timeout do
      // not give up while the model is still thinking; a later error then arrives as a data event.
      const open = () => {
        if (res.headersSent) return;
        res.writeHead(200, baseHeaders({ 'content-type': 'text/event-stream; charset=utf-8', 'x-accel-buffering': 'no', ...corsHeaders(req) }));
      };
      const comment = (text) => { if (!res.writableEnded && !res.destroyed) { open(); res.write(`: ${text}\n\n`); } };
      hbStart = setTimeout(() => {
        if (!res.headersSent) comment('waiting');
        hb = setInterval(() => comment('keepalive'), o.heartbeatMs);
        hb.unref?.();
      }, o.streamOpenAfterMs);
      hbStart.unref?.();
      let model = null;
      let first = true;
      const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      try {
        model = await resolveModel(parsed.model);
        const { body } = chatToResponsesRequest(parsed, { model, limits: o });
        await runResponses(body, ac.signal, {
          onDelta(t) {
            open();
            res.write(chunk(first ? { role: 'assistant', content: t } : { content: t }));
            first = false;
          },
        });
        open();
        res.write(chunk({}, 'stop'));
        res.write('data: [DONE]\n\n');
        res.end();
      } catch (e) {
        if (!res.headersSent) throw e;
        const be = e instanceof BridgeError ? e : bridgeError('stream_incomplete', 502);
        if (!(e instanceof BridgeError)) log('Unexpected error: ' + (e && e.stack ? e.stack : String(e)));
        if (!res.destroyed) { res.write(`data: ${JSON.stringify(be.toJSON())}\n\n`); res.end(); }
      }
    } finally {
      active--;
      inflight.delete(ac);
      clearTimeout(timer);
      clearTimeout(hbStart);
      clearInterval(hb);
      res.off('close', onClose);
    }
  }

  async function listen({ port = o.port } = {}) {
    server = http.createServer((req, res) => {
      handle(req, res).catch((e) => {
        if (e && e.code === 'client_closed') return;
        sendError(req, res, e);
      });
    });
    server.requestTimeout = 60_000;
    server.headersTimeout = 20_000;
    server.keepAliveTimeout = 5_000;
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); });
    });
    boundPort = server.address().port;
    const url = `http://127.0.0.1:${boundPort}/`;
    // The key travels in the URL fragment, which browsers never send to the server.
    return { port: boundPort, url, appUrl: `${url}#bridge-key=${o.bridgeKey}` };
  }

  async function close() {
    for (const s of callbackServers) await closeServer(s, 0);
    callbackServers.clear();
    if (server) { const s = server; server = null; await closeServer(s, 0); }
  }

  return {
    options: o, store, login, logout, status, getAccessToken, refresh, listModels, listen, close,
    get port() { return boundPort; },
    _redact: redact,
    _record: () => record,
    async reload() { loaded = false; return load(); },
  };
}

// ---------------------------------------------------------------------------------------------

function normalizeOrigin(v) {
  const s = String(v).trim();
  if (s === 'null') return 'null';
  let u;
  try { u = new URL(s); } catch { throw new Error(`--allow-origin "${s}" is not a valid origin (example: https://example.org).`); }
  if (!['http:', 'https:'].includes(u.protocol) || u.origin === 'null' || s.replace(/\/$/, '') !== u.origin) {
    throw new Error(`--allow-origin "${s}" must be just a scheme, host and optional port (example: https://example.org).`);
  }
  return u.origin;
}

function extractOutputText(resp) {
  let out = '';
  for (const item of Array.isArray(resp && resp.output) ? resp.output : []) {
    if (!item || item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const c of item.content) if (c && c.type === 'output_text' && typeof c.text === 'string') out += c.text;
  }
  return out;
}

function mapUsage(u) {
  const p = Number(u.input_tokens) || 0; const c = Number(u.output_tokens) || 0;
  return { prompt_tokens: p, completion_tokens: c, total_tokens: Number(u.total_tokens) || p + c };
}

async function discard(res) { try { await res.body?.cancel?.(); } catch {} }

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(t); reject(signal.reason); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function closeServer(srv, graceMs) {
  return new Promise((resolve) => {
    srv.close(() => resolve());
    if (graceMs) { const t = setTimeout(() => srv.closeAllConnections?.(), graceMs); t.unref?.(); srv.closeIdleConnections?.(); }
    else srv.closeAllConnections?.();
  });
}

// ---------------------------------------------------------------------------------------------
// CLI

export function parseArgs(argv) {
  const out = { command: 'start', port: DEFAULT_PORT, allowOrigins: [], open: true, configDir: null, forgetRegistration: false, model: null, help: false };
  const args = [...argv];
  if (args[0] && !args[0].startsWith('-')) out.command = args.shift();
  while (args.length) {
    const a = args.shift();
    const val = () => { const v = a.includes('=') ? a.slice(a.indexOf('=') + 1) : args.shift(); if (v === undefined) throw new Error(`${a} needs a value.`); return v; };
    const name = a.includes('=') ? a.slice(0, a.indexOf('=')) : a;
    if (name === '--port') { const p = Number(val()); if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('--port must be a number from 1 to 65535.'); out.port = p; }
    else if (name === '--allow-origin') out.allowOrigins.push(normalizeOrigin(val()));
    else if (name === '--no-open') out.open = false;
    else if (name === '--config-dir') out.configDir = path.resolve(val());
    else if (name === '--model') out.model = val();
    else if (name === '--forget-registration') out.forgetRegistration = true;
    else if (name === '--help' || name === '-h') out.help = true;
    else throw new Error(`Unknown option ${a}. Run with --help to see the options.`);
  }
  if (!['start', 'login', 'logout', 'status', 'help'].includes(out.command)) throw new Error(`Unknown command "${out.command}". Use start, login, logout or status.`);
  return out;
}

const HELP = `CogniGraph ChatGPT bridge - use your ChatGPT plan in CogniGraph on this computer.

Usage: node tools/chatgpt-bridge.mjs [command] [options]

Commands:
  start     (default) sign in if needed, then serve CogniGraph at http://127.0.0.1:8790/
  login     sign in with ChatGPT (again)
  logout    sign out and forget the saved tokens on this computer
  status    show whether the bridge is signed in

Options:
  --port <n>              port for the local server (default 8790)
  --allow-origin <origin> let another web page use the bridge (repeatable; only for pages you trust)
  --no-open               do not open the browser automatically (the sign-in address is printed)
  --config-dir <dir>      where to keep the sign-in file
  --model <id>            default ChatGPT model to use
  --forget-registration   with logout: also forget CogniGraph's app registration
`;

export async function main(argv = process.argv.slice(2)) {
  let args;
  try { args = parseArgs(argv); } catch (e) { process.stderr.write(e.message + '\n'); return 2; }
  if (args.help || args.command === 'help') { process.stdout.write(HELP); return 0; }
  const [maj] = process.versions.node.split('.').map(Number);
  if (maj < 22) { process.stderr.write('This bridge needs Node.js 22 or newer.\n'); return 1; }
  const opts = { port: args.port, allowOrigins: args.allowOrigins, defaultModel: args.model };
  if (args.configDir) opts.configDir = args.configDir;
  if (!args.open) opts.openBrowser = null;
  const bridge = createBridge(opts);
  const say = (s) => process.stdout.write(s + '\n');
  try {
    if (!(await bridge.store.dirIsPrivate())) {
      say(`Warning: the folder ${bridge.store.configDir} can be read by other users of this computer; consider using a private folder (--config-dir).`);
    }
    if (args.command === 'status') {
      const s = await bridge.status();
      if (!s.signedIn) say('Not signed in. Run "node tools/chatgpt-bridge.mjs login" to sign in with ChatGPT.');
      else say(`Signed in as ${s.account || 'your ChatGPT account'}. ChatGPT plan usage: ${s.planUsage ? 'on' : 'not enabled'}.`);
      say(`Sign-in file: ${bridge.store.file}`);
      return 0;
    }
    if (args.command === 'logout') {
      const { revoked } = await bridge.logout({ forgetRegistration: args.forgetRegistration });
      if (revoked === false) say('Signed out on this computer, but OpenAI could not confirm the sign-out. To be sure, disconnect CogniGraph in ChatGPT Settings.');
      else say('Signed out. Your ChatGPT tokens were removed from this computer.');
      return 0;
    }
    const s = await bridge.status();
    if (args.command === 'login' || !s.signedIn) {
      const r = await bridge.login();
      say(r.planUsage
        ? `Signed in as ${r.email || 'your ChatGPT account'}. CogniGraph will use your ChatGPT plan. Manage usage at ${USAGE_URL}`
        : `Signed in as ${r.email || 'your ChatGPT account'}, but ChatGPT plan usage was not allowed, so CogniGraph cannot use your plan yet. Run "login" again to allow it.`);
      if (args.command === 'login') return 0;
    }
    const { appUrl } = await bridge.listen({ port: args.port });
    say('CogniGraph is ready. Open this link in your browser (press Ctrl+C here to stop):');
    say(`  ${appUrl}`);
    say('The part after # is a private key for this session: anyone who has it can use your ChatGPT plan');
    say('while the bridge runs, so do not share the link. It changes every time the bridge starts.');
    if (!(await bridge.status()).planUsage) say('Note: ChatGPT plan usage is not enabled for this sign-in, so AI requests will be refused. Run "login" to allow it.');
    if (args.allowOrigins.length) say(`Also accepting requests from: ${args.allowOrigins.join(', ')}`);
    await new Promise((resolve) => {
      const stop = () => { say('Stopping the bridge.'); resolve(); };
      process.once('SIGINT', stop); process.once('SIGTERM', stop);
    });
    await bridge.close();
    return 0;
  } catch (e) {
    if (e && e.code === 'EADDRINUSE') process.stderr.write(`Port ${args.port} is already in use; close the other program or pass --port <another number>.\n`);
    else process.stderr.write((e instanceof BridgeError ? e.message : 'The bridge stopped because of an unexpected problem.') + '\n');
    await bridge.close();
    return 1;
  }
}

const isMain = (() => {
  try { return process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
})();
if (isMain) main().then((code) => { process.exitCode = code; });
