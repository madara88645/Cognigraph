# CogniGraph ChatGPT bridge

> **Status: experimental, not wired into the app yet.**
> - The bridge program and its tests are here, but the CogniGraph page does **not** talk to it yet.
>   The "Using ChatGPT plan" indicator and the settings option described below are the planned
>   integration (Part 2), not something the current build shows.
> - It has **never been run against the real OpenAI service**. It follows OpenAI's published
>   "Sign in with ChatGPT" documentation and is tested against a local fake server written from
>   those documents. Expect rough edges on the first real sign-in.

## Part 1: README section for users

### Use your ChatGPT plan in CogniGraph (optional)

**What it is.** A small program (`tools/chatgpt-bridge.mjs`) that you run on your own computer.
It signs in with your ChatGPT account and lets CogniGraph's AI features (Scenario mode, Ask, and
synaptic learning) use your ChatGPT plan, so you don't need an API key. Your sign-in stays inside
this program and one private file on your computer. The CogniGraph web page never sees it.

**Who can use it.** People with an eligible **ChatGPT Plus or Pro** plan. Some accounts,
workspaces or regions are not eligible. If yours isn't, the bridge tells you, and you can keep using
your own OpenRouter key.

**What you need.** [Node.js](https://nodejs.org) version 22 or newer. Nothing else gets installed.

**How to run it**

1. Open a terminal in the CogniGraph folder.
2. Run:
   ```
   node tools/chatgpt-bridge.mjs
   ```
3. The first time, your browser opens a ChatGPT sign-in page. Sign in, choose the workspace, check
   the name "CogniGraph", and allow it to use your ChatGPT plan. If the browser doesn't open, copy the
   `http://127.0.0.1:.../auth/start?k=...` address printed in the terminal into a browser **on this
   computer**. It works once and only during this sign-in, and it forwards you to OpenAI's page.
4. When the tab says "You are signed in", go back to the terminal. It shows something like:
   ```
   CogniGraph is ready. Open this link in your browser (press Ctrl+C here to stop):
     http://127.0.0.1:8790/#bridge-key=Xy3...
   ```
5. Open **that whole link** (including the part after `#`). CogniGraph shows "Using ChatGPT plan"
   when it is using your plan. If you open just `http://127.0.0.1:8790/`, CogniGraph asks you for the
   link from the terminal.

You only sign in once. The bridge renews the sign-in by itself. Next time, just run step 2 again
and open the new link: the part after `#` changes every time the bridge starts.

**Other commands**

| Command | What it does |
|---|---|
| `node tools/chatgpt-bridge.mjs status` | Shows whether you are signed in, and whether plan usage is on |
| `node tools/chatgpt-bridge.mjs login` | Signs in again (for example, to allow plan usage after you said no) |
| `node tools/chatgpt-bridge.mjs logout` | Signs out and deletes your tokens from this computer |
| `--port 9000` | Uses a different port instead of 8790 |
| `--no-open` | Doesn't open the browser. Copy the printed address yourself. |
| `--config-dir <folder>` | Saves the sign-in file somewhere else |

**How to disconnect.** Run `node tools/chatgpt-bridge.mjs logout`. This asks OpenAI to end the
session, then deletes the tokens from your computer. If OpenAI can't confirm the sign-out, the
bridge tells you. You can also remove CogniGraph's access at any time in ChatGPT Settings. Do this
right away if you think your computer or the sign-in file was compromised.

**Usage and limits.** Requests count against your ChatGPT plan. You can review usage and set a
limit for CogniGraph at **https://chatgpt.com/settings/usage**. On Plus, the five-hour usage limit
is shared by every app that uses your plan. Pro has no five-hour limit. When you hit a limit,
CogniGraph stops and links you to that page. It never switches to another way of paying without
asking you.

**Privacy and safety**

- Your tokens are kept in one file that only you can read. It is in `~/.config/cognigraph/chatgpt-bridge/`
  on Linux (or `$XDG_CONFIG_HOME/...`), `~/Library/Application Support/CogniGraph/chatgpt-bridge/`
  on macOS, and `%APPDATA%\CogniGraph\chatgpt-bridge\` on Windows. Never share this file and never
  commit it.
- The bridge only listens on `127.0.0.1`, so other computers can't reach it.
- The part of the link after `#bridge-key=` is a private key for this run of the bridge. Other
  programs, and other user accounts on the same computer, can reach `127.0.0.1` too, but without
  that key they can't use your plan, see your account or sign you out. Don't share the link. If you
  save the bridge's terminal output to a file, keep that file private. Stop the bridge (Ctrl+C) when
  you're done, and the key stops working.
- Other websites you visit can't use the bridge. It rejects requests from any page except
  CogniGraph at `http://127.0.0.1:<port>/`.
- When you sign in again, the browser is opened with a one-time `127.0.0.1` link instead of the
  full sign-in address, so your sign-in details are not visible to other users of the computer in
  the list of running programs.
- Messages are sent with `store: false`. The bridge doesn't give CogniGraph access to your ChatGPT
  conversations.
- **The hosted CogniGraph website can't use the bridge** unless you allow it when you start the
  bridge:
  `node tools/chatgpt-bridge.mjs --allow-origin https://<the-site-you-trust>`.
  Only do this for a site you trust, because that site can then use your ChatGPT plan while the
  bridge runs. That site also needs the link (or key) from the terminal. Opening CogniGraph with the
  link the bridge prints is simpler and safer. A page opened
  directly from a file (`file://`) can't use the bridge unless you pass `--allow-origin null`.
  That is not recommended.

**About this tool.** The bridge is an independent implementation of OpenAI's publicly documented
"Sign in with ChatGPT" flow for ChatGPT plan usage in open-source, locally run apps. It is not made
or endorsed by OpenAI and uses no OpenAI code. It needs no extra packages.

---

## Part 2: Wiring the browser side (for the CogniGraph engineer)

### Detecting the bridge

- **Preferred:** the page is served by the bridge (`location.origin` is `http://127.0.0.1:<port>`
  or `http://localhost:<port>`). Use **relative URLs** (`/bridge/status`) so every call is
  same-origin. Don't mix the two host names: a page on `localhost` calling `127.0.0.1` is
  cross-site and is rejected.
- **Otherwise** (hosted site or `file://`): try `http://127.0.0.1:8790/bridge/status`. This only
  works if the user started the bridge with `--allow-origin <your origin>`. Treat any failure as
  "bridge not available". Use a short timeout (for example 1.5 s) and don't show an error. Some
  browsers block public-site to localhost requests (Private Network Access, Safari mixed-content).
  The bridge answers PNA preflights for allowed origins.
- **Every** `/bridge/*` request **must** send the header `X-CogniGraph-Bridge: 1`. Without it the
  reply is `403 missing_bridge_header`. POST bodies must be `Content-Type: application/json`.
- **Bridge key.** Each run of the bridge has a random key. The bridge prints the app link as
  `http://127.0.0.1:<port>/#bridge-key=<key>`; the fragment never reaches any server. Send it on
  every `/bridge/*` request as `X-CogniGraph-Key: <key>`. Without a valid key, `/bridge/models`,
  `/bridge/chat` and `/bridge/signout` answer `401 bridge_key_required`, and `/bridge/status` only
  answers `{"ok":true,"bridge":"cognigraph-chatgpt","version":"…","authorized":false}`.
  - On load: if `location.hash` has `bridge-key=`, save it (`localStorage`, key
    `cognigraph.bridgeKey`; it is scoped to `http://127.0.0.1:<port>` and useless after the bridge
    restarts) and remove the fragment with `history.replaceState`.
  - If status says `authorized:false` (or you get `bridge_key_required`), drop the saved key and
    ask the user to open the link printed in the bridge's terminal, or to paste it (accept the
    whole link and extract the key). Hosted pages allowed with `--allow-origin` must use this paste
    path.
  - Never put the key in a URL query, analytics or logs.
- Bridge detection: `GET /bridge/status` returns `200`, and `bridge === "cognigraph-chatgpt"`.
- Never send an `Authorization` header and never store anything token-like apart from the bridge
  key above. The page has no OpenAI tokens.

```js
const KEY_STORE = 'cognigraph.bridgeKey';
function bridgeKey() {
  const m = /(?:^#|&)bridge-key=([A-Za-z0-9_-]{20,})/.exec(location.hash);
  if (m) {
    localStorage.setItem(KEY_STORE, m[1]);
    history.replaceState(null, '', location.pathname + location.search);
  }
  return localStorage.getItem(KEY_STORE) || '';
}
function bridgeHeaders(extra = {}) {
  return { 'X-CogniGraph-Bridge': '1', 'X-CogniGraph-Key': bridgeKey(), ...extra };
}
async function detectBridge(base = '') {          // '' when served by the bridge
  try {
    const r = await fetch(base + '/bridge/status', { headers: bridgeHeaders(), signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    if (!r.ok || j.bridge !== 'cognigraph-chatgpt') return null;
    if (!j.authorized) localStorage.removeItem(KEY_STORE);   // show "open the link from the terminal"
    return j;
  } catch { return null; }
}
```

### Endpoints

All responses are JSON unless stated otherwise. Each has `Cache-Control: no-store`.

**`GET /bridge/status`**
```json
{"ok":true,"bridge":"cognigraph-chatgpt","version":"1.0.0","authorized":true,"signedIn":true,
 "planUsage":true,"account":"m***@example.com","defaultModel":"gpt-6.2-sol"}
```
- `authorized: false` (no or wrong key): only `ok`, `bridge`, `version` and `authorized` are sent.
- `signedIn: false` means the user must run `node tools/chatgpt-bridge.mjs login` in the terminal.
  The page can't start the sign-in.
- `signedIn: true, planUsage: false` means they're signed in but declined plan usage. Show the
  "not enabled" choice (see UI rules).
- `defaultModel` stays `null` until models have been listed once. Call `/bridge/models` to fill the
  picker.

**`GET /bridge/models`**
```json
{"models":[{"id":"gpt-6.2-sol","name":"GPT-6.2 Sol"},{"id":"gpt-6.1-sol","name":"GPT-6.1 Sol"}]}
```
These are the account's own models, in the server's order, with hidden ones already removed. Show
`name` and send `id` as `model`. Refresh this list when the account changes. If OpenAI refuses the
model list, you get its error unchanged (same `code`, status and `requestId`), for example
`subscription_sharing_usage_limit_exceeded` or `forbidden`.

**`POST /bridge/chat`** (chat-completions-compatible)

Request:
```json
{"model":"gpt-6.2-sol","stream":false,
 "messages":[{"role":"system","content":"You are ..."},{"role":"user","content":"..."}],
 "response_format":{"type":"json_object"},"temperature":0.2,"max_tokens":600}
```
- `model` is optional. If it is missing, or is not one of the account's models (for example an
  OpenRouter id like `deepseek/...`), the bridge uses `defaultModel` or the account's first model
  (the server's own order). The reply's `model` says which one it used. The bridge needs the model
  list for this: if the list call fails, its error is returned, except for a temporary failure when
  the request names a ChatGPT model id (or `--model` was given), in which case that model is tried.
- Roles are `system` | `user` | `assistant` (`developer` is treated like `system`). `content` is a
  string, or an array of `{type:"text",text}` parts. Images aren't accepted.
- Limits: 64 messages, 120,000 input characters, 256 KiB body. At most 4 chats run at once
  (otherwise you get `429 bridge_busy`).
- How extra fields are handled:
  - Dropped: `temperature`, `max_tokens`, `top_p`, `user`, `metadata`. The docs list these as
    unsupported for plan usage.
  - Mapped: `response_format` `json_object`/`json_schema` becomes Responses `text.format`.
  - Mapped: `reasoning.effort` or `reasoning_effort` of `none`/`minimal`/`low`/`medium`/`high`/
    `xhigh` becomes `reasoning: {effort}` (the docs don't list `reasoning` as unsupported). If the
    model rejects it (HTTP 400 whose `param` starts with `reasoning`), the bridge sends the request
    once more without it. Other values are dropped.

Non-stream reply (`stream` false or missing):
```json
{"id":"chatcmpl-bridge-…","object":"chat.completion","created":1781000000,"model":"gpt-6.2-sol",
 "choices":[{"index":0,"message":{"role":"assistant","content":"…"},"finish_reason":"stop"}],
 "usage":{"prompt_tokens":5,"completion_tokens":3,"total_tokens":8}}
```
The current `payload.choices[0].message.content` code works unchanged.

Stream reply (`"stream": true`) is `Content-Type: text/event-stream`:
```
data: {"id":"…","object":"chat.completion.chunk","created":…,"model":"…","choices":[{"index":0,"delta":{"role":"assistant","content":"Hel"},"finish_reason":null}]}

data: {"id":"…","object":"chat.completion.chunk",…,"choices":[{"index":0,"delta":{"content":"lo"},"finish_reason":null}]}

data: {"id":"…",…,"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]
```
- Success means `data: [DONE]` arrived. A stream that ends without `[DONE]` is a failure.
- If nothing (no text, no error) has arrived after about 2.5 s, the bridge opens the stream with an
  SSE comment line `: waiting` and then sends `: keepalive` every 5 s until the answer ends. Comment
  lines start with `:` and must be ignored; they keep first-byte and idle timers (for example the
  12 s ones in `plasticity-llm.js`) from firing while the model is still thinking.
- If something fails **before the stream opened**, you get a normal JSON error with the real HTTP
  status, not a stream.
- If it fails **after the stream opened** (after a comment or after text), the last event is
  `data: {"error":{…}}` with the same error shape and no `[DONE]`. Discard or mark any partial
  answer. So a streaming client must handle both: a non-200 JSON reply, and a 200 stream whose last
  `data:` is an error object.
- To cancel, abort the `fetch` with `AbortController`. The bridge then cancels the upstream request
  too.

**`POST /bridge/signout`** (empty body is fine; still send the custom header)
```json
{"ok":true,"signedIn":false,"revoked":true}
```
Sign-out first stops any running chats (they end with `signed_out`), waits for a token renewal in
progress, then revokes the current refresh token and deletes the tokens. `revoked` can also be:
- `false`: the tokens were removed locally, but OpenAI couldn't confirm the sign-out. Tell the user
  they can disconnect CogniGraph in ChatGPT Settings.
- `null`: there was nothing to revoke.

### Error shape

```json
{"error":{"code":"subscription_sharing_usage_limit_exceeded","status":429,
          "message":"You have reached a ChatGPT usage limit for your plan or for this app; review it at https://chatgpt.com/settings/usage.",
          "param":"(only for unsupported_capability)","requestId":"(when OpenAI sent one)"}}
```
`requestId` is OpenAI's `x-request-id`, kept for errors before the stream and for errors inside it.
`message` is one plain sentence you can show as it is. Switch on `code`:

| code | HTTP | UI action |
|---|---|---|
| `bridge_key_required` | 401 | The page lacks the bridge key: ask the user to open (or paste) the link printed in the bridge's terminal |
| `not_signed_in`, `signin_required`, `signed_out` | 401 | Tell the user to run `node tools/chatgpt-bridge.mjs login` |
| `plan_usage_not_enabled` | 403 | "Plan usage not enabled" choice (see below) |
| `subscription_sharing_user_not_eligible` | 403 | Explain that plan usage isn't available for this account. Offer the OpenRouter key. **Don't retry or loop sign-in.** |
| `subscription_sharing_usage_limit_exceeded` | 429 | "Usage limit reached" modal or compact message (below). Don't retry automatically. The bridge also pauses new plan requests for 60 s. |
| `subscription_sharing_usage_unavailable`, `subscription_sharing_user_unavailable`, `service_unavailable` | 503 | Temporary. The bridge already retried twice (after 1 s and 3 s), both for HTTP errors and for `response.failed`/`error` events that came before any text. A failure after text has started is not retried. Suggest trying again later. |
| `refresh_unavailable` | 503 | The sign-in could not be renewed right now (network or OpenAI problem). Not retried by the bridge; the saved sign-in is kept. Suggest trying again later. |
| `subscription_sharing_unsupported_capability` | 400 | A bug in our request (`param` says which field). Don't resend it unchanged. |
| `subscription_sharing_route_not_supported`, `chatpass_v2_*`, `invalid_client` | 403/401 | Configuration problem. Show the message and don't retry. |
| `subscription_sharing_invalid_user`, `unauthorized` | 401 | Show the message. Suggest signing in again if it keeps happening. |
| `stream_incomplete`, `response_incomplete`, `response_failed`, other upstream codes | 502 | "Try again" |
| `upstream_timeout` / `upstream_unreachable` | 504/502 | Network problem |
| `bridge_busy` | 429 | Wait for the running requests to finish |
| `invalid_request`, `too_many_messages`, `input_too_long`, `payload_too_large`, `unsupported_media_type` | 4xx | Our bug, or the input is too big |
| `forbidden_origin`, `invalid_host`, `missing_bridge_header` | 403 | The page isn't allowed (see detection) |

**Never fall back to OpenRouter silently** when a plan error happens. The user must choose it.

### UI wording and branding rules

Everything in this section is required by OpenAI's UI/UX guidelines (`ui-ux-guidelines.txt`) or
Quickstart (`quickstart.txt`) unless it is under **CogniGraph policy** at the end. The approved
button artwork and branding details are in OpenAI's website guide, which was **not** reviewed here:
get the assets from there before using any logo.

**Allowed labels** (Quickstart: "The recommended labels are Continue with ChatGPT and Sign in with
ChatGPT")

- Sign-in button: **"Continue with ChatGPT"** (UI/UX: use it "when the action starts the sign-in
  flow") or **"Sign in with ChatGPT"**.
- A compact button may show the **ChatGPT logo with the label "ChatGPT"** (Quickstart), using
  "approved OpenAI branding".
- Place it with the other connection option (the OpenRouter key) and "give it comparable visual
  prominence" (Quickstart).
- In our case, the button explains how to start the bridge, or re-checks `/bridge/status`. Sign-in
  itself happens in the bridge, not in the page.

**Settings / onboarding**

- Show a section titled **"Use your ChatGPT plan"**, with text like "Complete eligible AI requests
  in this app with usage included in your ChatGPT plan or credits balance." and the **"Continue with
  ChatGPT"** action.
- Make it clear that this is different from using an OpenRouter key, which is billed by OpenRouter.
- Show the active account (`account`, for example `m***@example.com`).
- Offer a sign-out button that calls `POST /bridge/signout`.

**First-time confirmation (once only)**

- Show this modal the first time plan usage is enabled. Don't show it on later sign-ins. Remember
  it with a non-secret `localStorage` flag.
- Title: **"You're using your ChatGPT plan"**
- Body: **"Eligible usage in this app uses your ChatGPT plan. Manage usage in your ChatGPT
  settings."**
- Action: **"Got it"**

**While in use**

- Show **"Using ChatGPT plan"** near the composer or model selector, with a **"Manage usage"** link
  to `https://chatgpt.com/settings/usage`.
- On any usage page or summary, put a **"Manage usage"** link next to it.

**Usage limit reached**

- Use a modal, or a compact message that keeps the ChatGPT identity visible.
- Title: **"Usage limit reached"**
- Body: **"Review your plan or this app's limit in ChatGPT settings."**
- The **primary** action is **"Manage usage"**, which opens the usage page.
- The docs allow a secondary "Buy app credits" action only for apps that sell their own credits.
  CogniGraph doesn't, so leave it out.
- You may offer "Use my OpenRouter key instead" as a secondary, user-chosen action.
- Don't guess a reset time. The limit may be the plan's or CogniGraph's own app limit.

**Plan usage not enabled** (`planUsage:false` or `plan_usage_not_enabled`)

Offer a clear choice:
- Enable ChatGPT plan usage: the user runs `login` again. The bridge then asks for consent with
  the full scope set.
- Or use their own API key (OpenRouter).

**Required "don'ts" from the docs**

- Don't show the welcome modal more than once (UI/UX: "Do not show it again on later sign-ins").
- Don't force a consent prompt on ordinary sign-ins (errors-and-recovery: "should not force consent
  on every ordinary sign-in"; the bridge handles this).
- Don't switch to another way of paying when a plan error happens (errors-and-recovery: OpenAI
  "does not silently switch the request to another billing path"; our UI must not either).
- Don't keep OpenAI tokens in the browser or in logs (profiles-and-sessions: "Keep tokens out of
  browser storage, source control, logs, analytics"). The page never has them.
- Where plans are listed, link "Learn more" to the OpenAI Help Center (UI/UX). The Quickstart says
  eligible users are **ChatGPT Plus and Pro** users.

**CogniGraph policy (our own caution, not stated in the docs reviewed)**

- Don't draw, recolor or alter the ChatGPT/OpenAI logo; when in doubt, use the text-only button.
- Don't imply that OpenAI built or endorses CogniGraph.
- Don't call this an "OpenAI API key" option.
- Don't put anything from the bridge into URLs, analytics or logs, apart from `code` and
  `requestId` for diagnostics. Never the bridge key.
