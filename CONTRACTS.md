# CogniGraph v2 (codename NeuroScope) — module contracts & working rules

Read this before touching anything. The orchestrator owns the skeleton; two workers own disjoint files.
The deliverable is `dist/index.html` (the whole app in one file) plus one data file next to it, `dist/brain-mesh.js` (the anatomical brain mesh); `python3 build.py` produces both from `src/`. Without `brain-mesh.js` the app still runs, on the procedural brain.

## Build model (why the code looks the way it does)
- `build.py` concatenates `src/head.html` → `<style>` (all `src/styles/*.css`, sorted) → `src/body.html`
  → one `<script type="module">` containing `lib/*.js, data/*.js, brain/*.js, ui/*.js, modes/*.js, main.js` (sorted inside each dir).
- Source files are real ES modules (`export`, relative `import`) so `node --test` can import the pure ones.
  At build time local imports are dropped and `export ` is stripped: **everything shares one scope**.
  Consequences: (1) no two files may declare the same top-level name; prefix private helpers
  (e.g. `atlasRenderList`, `nsimStep`). (2) **No top-level side effects** anywhere except `main.js`
  (no DOM access, no `new THREE.*` at top level; do it inside functions). (3) Only `main.js` may
  `import` CDN modules for orchestration; feature files may `import * as THREE from 'three'` and
  `three/addons/...` — those imports are hoisted and de-duplicated.
- CDN allowlist (Artifact sandbox CSP): scripts only from `cdn.jsdelivr.net/npm/` (three@0.170.0 core+addons, already in the importmap)
  and `cdnjs.cloudflare.com`; fonts from Google Fonts. **No other hosts, no external images/GLB/JSON/fetch.** Inline everything else.
  **One exception:** the anatomical brain mesh, `dist/brain-mesh.js`. It is a same-origin sibling script that `build.py` writes
  from `src/assets/brain-mesh.bin`, and it is loaded with a `<script>` element so it also works from `file://`.
  Where it is missing or blocked (for example, inside an Artifact host), the app uses the procedural brain. See "Anatomical brain" below.
- `dist/index.html` is body-only (no doctype/html/head/body) because the Artifact host wraps it. It still opens from `file://`.

## File ownership (hard rule — edit only your files; ask the orchestrator for skeleton changes)
| Owner | Files |
|---|---|
| Orchestrator | `build.py`, `src/head.html`, `src/body.html`, `src/styles/00-base.css`, `src/main.js`, `src/ui/panels.js`, `tests/build.test.mjs`, `tests/data-counts.test.mjs`, `CONTRACTS.md`, `tools/` |
| Language (Phase 6) | `src/lib/i18n.js`, `src/lib/i18n-data.js`, `src/lib/i18n-tr-*.js`, `src/styles/05-i18n.css`, `tests/i18n.test.mjs`, `tests/i18n-tr-content.test.mjs`, `tests/i18n-tr-llm.test.mjs`, `tests/i18n-tr-plasticity.test.mjs`; every other file wraps its own strings with `i18nT` (see "Phase 6") |
| Worker A — brain & atlas | `src/lib/noise.js`, `src/brain/geometry.js`, `src/brain/parcellation.js`, `src/brain/scene.js`, `src/modes/atlas.js`, `src/styles/10-brain.css`, `src/styles/11-atlas.css`, `tests/noise.test.mjs`, `tests/parcellation.test.mjs`, `tests/scene-contract.test.mjs` |
| Worker B — content, pathways, neurons, scenario | `src/data/*.js`, `src/ui/glossary.js`, `src/modes/pathways.js`, `src/modes/neurons-core.js`, `src/modes/neurons-guide.js`, `src/modes/neurons-ui.js`, `src/modes/scenario.js`, `src/llm/*.js`, `src/data/howitworks.js`, `src/styles/20-pathways.css`, `src/styles/30-neurons.css`, `src/styles/40-scenario.css`, `tests/glossary.test.mjs`, `tests/neurons-core.test.mjs`, `tests/neurons-guide.test.mjs`, `tests/pathways-data.test.mjs`, `tests/classify-local.test.mjs`, `tests/openrouter.test.mjs` |

Body DOM ids you may use (defined in `src/body.html`, do not add ids to the skeleton — create your own elements inside your containers):
`#stage` (WebGL canvas) · `#side-panel-body` (mode controls, via `setSidePanel`) · `#explain-*` (via `explain`) · `#timeline`, `#timeline-track`, `#timeline-readout`, `#tl-prev/#tl-play/#tl-next` (Pathways) · `#neuron-plots`, `#plot-raster/#plot-trace/#plot-rate/#plot-phase` (Neurons) · `#glossary-popover`, `#gp-term/#gp-def/#gp-more` (glossary) · `#hover-label` (via `hoverLabel`) · `#cortex-opacity`, `#reset-view`, `#quality-toggle` (wired by panels.js → scene API; since Phase 5 they sit in the eye-button menu `#view-btn` → `#view-menu`, not the top bar) · `#settings-btn`, `#help-btn`, `#mode-menu-btn` (phones), `#welcome` (first-run card, `src/ui/welcome.js`).

CSS: the base stylesheet already provides `.glass, .list, .list-item(.active), .dot, .search, .toggle-row, .slider-row, .badge(.ok/.mid/.low), .note, .muted, .kv, .text-btn(.primary/.active), .icon-btn, .mono, .term`. Mode accent is `var(--accent)` (switches with `#app[data-mode]`). Add only mode-specific rules in your own CSS file. Dark theme only; never use pure grey — tokens are in `:root`.

## Scene API — `createScene(canvas, {quality}) → Promise<scene>` (Worker A implements; a placeholder already satisfies it)
```
scene.THREE, scene.renderer, scene.camera, scene.scene, scene.controls   // escape hatches
scene.regionIds: string[]                       // every REGIONS id present in 3D (must be all 28)
scene.centroid(id, side?) -> THREE.Vector3      // world-space centre; side 'left'|'right'|'both'|'near' for paired regions
                                                // (default: 'left', fixed and camera-independent, so it can be cached;
                                                //  'near' = the side nearer the camera at the moment of the call)
scene.highlight(id, weight=1, colorHex)         // set target glow (smoothed internally); weight 0 clears that id
scene.clearHighlights()
scene.setLesion(id, on) / scene.clearLesions()  // grey + dim the structure/patch
scene.flyTo(id | Vector3, {distance, duration}) // eased camera move; never snaps
scene.resetView({ifMoved}?)                     // eased return to the home pose; {ifMoved:true} skips it when already home
                                                // (main.js calls that on every mode switch, before enter())
scene.setCortexOpacity(0..1)                    // 1 (default) = opaque surface; lower cross-fades into the glass
                                                // shell (fully glass at 0.4), below 0.4 the glass itself fades out
scene.setCortexStyle('auto'|'surface'|'glass')  // 'auto' (default): glass while a deep structure is highlighted,
                                                // lesioned or pulsed (held 1.2 s after), surface otherwise
scene.glass -> 0..1 ; scene.cortexStyle         // read-only: current glass amount / requested style
scene.setQuality('auto'|'high'|'low')           // high: bloom + DPR ≤ 2; auto falls back to 'reduced' (no bloom,
                                                // DPR ≤ 1.5) on slow frames; low: DPR 1. scene.qualityTier reads it
scene.onPick(cb(id|null, {x,y}))                // click (not drag). id is a REGIONS id or null
scene.onHover(cb(id|null, {x,y}))               // pointermove; cheap (throttled raycast ok)
scene.pulse(fromId, toId, {color, duration}) -> Promise   // one traveling particle along a curve between centroids
scene.addOverlay(obj3d) / scene.removeOverlay(obj3d)      // modes may add custom objects (Neurons uses this)
scene.setIdleRotate(on)                          // slow camera drift when idle (scene default on); main.js sets it on only in Plasticity, welcome.js only behind the first-run card (never under reduced motion)
scene.setGhost(0..1) ; scene.ghost              // fade the brain behind the overlays (default 0 = untouched); Neurons only, reset to 0 on its exit
scene.update(dt) ; scene.render()               // called every frame by main.js
scene.anatomy -> 'atlas'|'procedural'           // read-only: which brain geometry is on screen
scene.regionPoints(id) -> Vector3[]             // a few points on the region's outer edge (fit these to keep a whole region on screen)
scene.brainBox() -> Box3                        // world bounds of the whole brain (a copy)
scene.refit()                                   // re-frame the home pose after the side panel folds/opens (panels.js calls it)
```
Cortical regions are patches on the hemisphere mesh (per-vertex regionId), not separate meshes; picking must still resolve to a REGIONS id. Regions that are not in the parcellation resolve to `null` (hover shows nothing).

## Anatomical brain (Stage 2)

**What is built.** `createScene` first tries the atlas-derived mesh:
- the file is `dist/brain-mesh.js`, which sets `window.CG_BRAIN_MESH` to the base64 of `src/assets/brain-mesh.bin`;
- `build.py` writes it deterministically;
- `tools/bake_brain.py` bakes it offline from the Allen Human Reference Atlas 3D 2020 and MASSP 2.0, both CC BY 4.0. See `ASSETS-LICENSE.md` and `tools/README.md`.

**When it falls back.** It uses the procedural `buildBrain()` when any of these is true:
- the asset is missing, malformed or times out (12 s; `build.py` also writes a `<link rel="preload">` so the download starts in parallel with three.js, and the scene shows a "Loading the brain model…" note while it waits);
- WebGL has no 32-bit indices;
- the URL has `?brain=procedural` (`proc` and `fallback` also work);
- `createScene(canvas, {anatomy:'procedural'})` is called.

The fallback is silent from our code: at most one `console.warn`, never a `console.error`. One exception cannot be avoided from JS: where `brain-mesh.js` is absent (an Artifact host that only receives `index.html`, a partial deploy), the browser itself logs the failed request (404) for the preload and the script element. `?brain=procedural` with the file present costs one unused-preload warning.

**What stays the same.** Both brains return the same descriptor, so the Scene API above, the 28 region ids, picking and highlighting are identical.
- The atlas cortex is ONE baked left hemisphere. The right hemisphere is drawn as its mirror image (`scale.x = -1`).
- Broca and Wernicke are left-only.
- Paired deep structures are mirrored as `<id>-r`.

| File | Prefix | Role |
|---|---|---|
| `src/brain/meshcodec.js` | `bmc` / `BMC_` | pure decoder for the `CGBM` container, plus pure loader helpers (node-tested) |
| `src/brain/anatomy.js` | `bana` / `BANA_` | three.js: script loading, geometry, `brainLoadAnatomy()` / `brainBuildAnatomy()` |
| `src/assets/brain-mesh.bin` | — | the baked binary (not JS; only `build.py` reads it) |

**Credits.** `ASSETS-LICENSE.md` holds the notices; `build.py` copies its full text into the header comment of `dist/brain-mesh.js` (the repo file is not deployed). In the app, `createScene` puts a small `<details class="brain-credit">` over the canvas, under the top bar on the right, in every mode and at every width; it opens to the full citation (URLs as plain text) and the four approximated regions. Its text follows `scene.anatomy` (the procedural fallback says it is a schematic). Keep `ASSETS-LICENSE.md`, `MESH_HEADER` in `build.py` and `BRAIN_CREDIT_ATLAS` in `src/brain/scene.js` in sync. Do not cover that spot with mode chrome.

**Words about the brain follow `scene.anatomy` too.** Any text that describes how the brain itself was made (the Atlas intro card's "More: about this model", the insula and approximated-region notes in Atlas region cards, the Rendering drawer tab, which `main.js` registers with `atlasRegisterRenderingTab(app.scene.anatomy)`) has an `'atlas'` wording (shape from open atlases of real brains, colours are simplified teaching regions, V4 / MT/V5 / FFA approximate, locus coeruleus a thickened hand-placed marker) and a `'procedural'` wording (drawn by code, proportional, not MNI). Do not write "not scanned" or "drawn by code" anywhere that shows with the atlas brain.

**Other scene additions.** `scene.setRegionTint(0..1 | 'atlas' | 'quiet')` sets how strongly the 13 cortical patches are coloured at rest (`main.js` asks for 'atlas' in the Atlas and 'quiet' elsewhere). `scene.creditElement` is the credit node. Cortex picking uses a uniform triangle grid (`brainBuildTriGrid`), not three's per-triangle `Mesh.raycast`.

**CI.** The diff check covers `dist/brain-mesh.js` as well as `dist/index.html`.

## Mode API (each `modes/*.js` exports one object; `main.js` registers `AtlasMode`, `PathwaysMode`, `NeuronsMode`)
```
{ id, label, accent /*hex number*/,
  enter(app), exit(app),               // exit must remove overlays, stop timers, hide its chrome
  update(dt, app),                     // per frame
  lateUpdate?(dt, app),                // optional, per frame AFTER scene.update moved the camera (screen-pinned overlays)
  onPick(id, app, pos), onHover(id, app, pos),
  onKey(e, app) -> bool }              // return true if handled (main calls preventDefault)
```
`app` = `{ scene, mode, modes, selection, lesions:Set, quality, time }`. Modes must not touch each other's state.

## UI helpers (`src/ui/panels.js`, orchestrator-owned)
`explain({title, html, badge, badgeClass})` · `setSidePanel(htmlOrElement) -> body element` · `showTimeline(bool)` · `showNeuronPlots(bool)`
· `toast(msg)` · `registerDrawerTab(id, label, html)` (add "How this works" tabs; Worker B registers Timing model / Neuron equations / Metaphor vs physiology / Glossary; Worker A registers Rendering) · `openDrawer(tabId)` · `hoverLabel(text|null, pos)`.
`explain()` and `openDrawer()` pass HTML through `linkTerms(html)` if it exists (Worker B).

## Glossary contract (`src/ui/glossary.js`, Worker B)
`linkTerms(html) -> html` wraps glossary terms in `<span class="term" data-term="...">` (longest-match-first, word-boundary,
case-insensitive, never inside tags/attributes or an existing `.term`, idempotent). `initGlossary(app)` delegates clicks on `.term`
to the popover `#glossary-popover` (position near the click, flip at viewport edges, close on outside click/Escape), and `#gp-more` opens the drawer glossary tab.

## Data (`src/data/*.js`, Worker B edits; shapes are fixed)
`REGIONS[28]` `{id,name,group,one_liner,plain,lesion_plain,functions[],key_connections[],lesion_effects,famous_case_or_evidence?,approx_location}` (`plain` / `lesion_plain`: the same content in everyday words, shown first; added in Phase 5)
`PATHWAYS[8]` `{id,title,scenario_sentence,caveat_plain,steps[{region_ids[],approx_ms,what_happens,plain,why_it_matters,evidence_or_method?}],accuracy_caveats?}` (`plain` ≤ 150 chars and `caveat_plain`: everyday-words layer, Phase 5)
`GLOSSARY[40+]` `{term,plain_definition}` · `NEUROMOD_DEFS[6]` `{modulator,parameter_effect,plain_explanation,confidence}` ·
`NEURON_PRESETS{RS,IB,CH,FS,LTS,TC}` `{name,a,b,c,d,note}` · `ACCURACY_PITFALLS[13+]` · `NEURON_MODEL{...}`.
Worker A may READ data files, never edit them. `tests/data-counts.test.mjs` asserts the counts.

## Phase 2 additions — Scenario mode (CogniGraph v2)
- 4th mode `scenario` (pill exists in body.html, key `4`, accent `--accent-scenario`). Bundle order now: lib, data, llm, brain, ui, modes, main.
- `src/llm/classify-local.js`: `classifyLocal(text) -> ScenarioResult` (pure, deterministic, no key).
- `src/llm/openrouter.js`: `classifyWithOpenRouter(text, {key, model, fetchImpl}) -> Promise<ScenarioResult>`; `validateScenarioResult(raw) -> ScenarioResult` (hardening: unknown region ids dropped, numbers clamped 0..1, missing fields defaulted, never throws on bad JSON — returns `{ok:false, reason}`). Key/model live ONLY in localStorage (`cg.openrouter.key`, `cg.openrouter.model`); never logged, never sent anywhere but `https://openrouter.ai/api/v1/chat/completions`.
- `ScenarioResult = { ok, source:'llm'|'local', title, steps:[{region_ids[], what_happens, why_it_matters, approx_ms|null}], neuromodulators:{dopamine,acetylcholine,noradrenaline,serotonin,gaba,cortisol}, intensity, rationale, confidence, model? }`.
- Pathways must export `pwPlayExternal(pathwayLike)` (plays a PATHWAYS-shaped object without adding it to the list); Neurons must export `nsApplyModulators(profile)` (sets the six sliders + params and refreshes the UI).
- Honesty: results carry `.badge.low` "LLM-generated, not evidence" (or "Local heuristic") in the Explain panel; rationale shown verbatim.
- In the Artifact sandbox `fetch` to OpenRouter is blocked by CSP: detect the failure and explain that Scenario needs the hosted version or the local file; local heuristic still works there.

## Phase 3 — one connected system (decided 2026-09-06; features chosen by Mehmet)
Bundle order now: lib, data, llm, lab, learn, brain, ui, modes, main. New pill `learn` (key 5, accent `--accent-learn`), containers `#ask-panel` (bottom-right, hidden) and `#lab-overlay` (full-stage overlay, hidden). `window.switchMode(id)` exists.
Shared state on `app`: `app.lesions:Set<regionId>` (Atlas writes) · `app.modulators` {dopamine, acetylcholine, noradrenaline, serotonin, gaba, cortisol} 0..1 (Neurons + Scenario write, Pathways reads; defaults in main.js) · `app.measure` (lab writes, e.g. `measure.stroop`).
| Owner | Files |
|---|---|
| Worker P — pathways system | `src/modes/pathways.js`, `src/data/pathways.js` (add `evidence_tier` per step: 'human_direct' \| 'animal_inferred' \| 'estimated', with a one-line `tier_reason`), `src/data/modulation.js` (new: which steps speed up/slow down under which modulator, direction + honesty), `src/lab/stroop.js` (new), `src/styles/20-pathways.css`, `src/styles/70-lab.css`, tests for these |
| Worker Q — scenario / neurons / learn / ask | `src/modes/scenario.js`, `src/modes/neurons-ui.js`, `src/llm/*.js` (incl. new `ask.js`), `src/learn/*.js` (new: `quiz.js` question generation, `leitner.js` pure scheduler), `src/modes/learn.js`, `src/ui/ask.js` (new), `src/styles/40-scenario.css`, `src/styles/30-neurons.css`, `src/styles/50-learn.css`, `src/styles/60-ask.css`, tests for these |
Features: (1) lesions break pathway steps with the region's real deficit text; (2) modulators scale step timing with a "direction only" badge; (3) Scenario respects lesions (local + LLM prompt); (4) hypothesis card in Neurons after Send-to-Neurons: predicted vs observed; (5) Stroop task → `app.measure.stroop` shown beside group-average ms; (6) Learn mode: quiz from data + Leitner boxes in localStorage; (7) evidence tier badges on timeline markers and step cards; (8) grounded LLM "Ask about this" (key-gated) citing record ids, ungrounded answers flagged.

## Phase 4 — Plasticity mode (LLM-written learning stories, animated in 3D)
Learn is demoted to **Quiz** (same id `learn`, label "Quiz", quieter pill after a `.mode-sep`). New mode `plasticity` (label "Plasticity", accent `--accent-plasticity` `#ec8fd0`). Number keys follow DOM pill order: Pathways 1, Atlas 2, Neurons 3, Scenario 4, **Plasticity 5, Quiz 6**.
| File | Prefix | Role |
|---|---|---|
| `src/llm/plasticity-llm.js` | `pll` / `PLL_` | prompt, streaming client, never-throwing line validator |
| `src/learn/plasticity-model.js` | `plm` / `PLM_` | pure weight model (no DOM) |
| `src/data/plasticity-examples.js` | `plx` / `PLX_` | 3 hand-written archetypes (`name`, `bike`, `bell`), each stage with a `plain` line and a `text` detail line; `PLX_PLAIN_NAMES` (everyday name for every region id); keyword pick for the no-key path |
| `src/learn/plasticity-pace.js` | `plp` / `PLP_` | pure pacing: one page per stage (`plpPages`), page timings `PLP_PACE`, autoplay hold `plpHoldSeconds(words) = max(6 s, words / 2.5)` |
| `src/modes/plasticity-3d.js` | `plv` | Three.js layer: tube links, pulses, synapse close-up bubble, close-up labels, plain region/link tags (`plvSetTags`, `#plas-tags`); every resource tracked in `plv.bag` and disposed on exit |
| `src/modes/plasticity.js` | `plas` / `PLAS_` | the mode: one story card (`#plas-card`), "← Stories" (`#plas-home`), the "Details for the curious" side panel, drawer tab |
| `src/styles/45-plasticity.css` | `.plas-*` | styles |
| `src/learn/plasticity-graph.js` | `plg` / `PLG_` | pure diagram geometry (no DOM): `plgPiece`, `plgLayers`, `plgLayout`, `plgBends`, `plgEdge`, `plgWrap`; the one strength rule `plgStrands(w) = 24·w` threads (fractional, absolute from 0) with `plgGlow(w) = 0.5 + 0.5·w` brightness and `plgSlot(i)` (a flat bundle filled from the middle out); and `plgPlace` / `plgBoxCost`, the label placer (candidate boxes scored against shapes, bundles, chrome and each other) (node-tested) |
| `src/modes/plasticity-diagram.js` | `pld` / `PLD_` | the Diagram view's conductor: layout, extraction-film timing, crisp SVG names and readout pills placed by `plgPlace` at rest and carried with the 3D stage in between, the one-line legend, the whole-story map and the Reset view button; created lazily by plasticity.js, reads `plas` every frame, owns no clock |
| `src/modes/plasticity-stage.js` | `pls` / `PLS_` | the Diagram view's 3D "lifted anatomy" stage: its own Scene + camera on the app renderer (rendered from `PlasticityMode.lateUpdate`), the real area shapes (cortical patches copied, smoothed and given thickness; deep structures wrap their shared geometry, never disposed here; a pebble fallback), weight-driven fibre bundles of hair-fine screen-space threads (thread count and brightness from the weight; threads a step added stay warm, threads it took away stay as a dotted cool ghost; a fine chevron near the target; one signal per page, a still highlight at the head with reduced motion), own OrbitControls with limits (the brain's controls are disabled meanwhile), optional bloom on the high tier; everything disposed in `plsClose()` |
| `src/styles/46-plasticity-diagram.css` | `.pld-*` | diagram styles, the Brain \| Diagram switch |

**Wire format (model → app): JSON Lines**, one object per line, in order: `{"t":"meta",title,hook,kind,confidence}`, 2–6 × `{"t":"link",id,from,to,w0,role}`, 2–6 × `{"t":"stage",label,repeats,sleep,changes:[{link,dir,mech,amount}],plain,text}`, `{"t":"end",takeaway,takeaway_detail,rationale}`. **Two levels of text:** `plain` (default, beginner level: bracketed asides stripped, ≤ `PLL_MAX_PLAIN` 140 chars cut at a sentence) and `text` (the terms, shown under "More", ≤ `PLL_MAX_DETAIL` 240). A missing `plain` falls back to a plain sentence for the stage's first change (`pllMechSentence`), never to the science text. `hook` ≤ 90, `takeaway` ≤ 160 (asides stripped), `takeaway_detail` ≤ 240; missing new fields default to `''`. Over-long text is counted in `dropped.trimmed`. Mechanisms have on-screen words (`pllMechPlain(mech, dir)`: "used together → stronger", "used less → weaker", "a good surprise makes it stick" / "worse than expected → weaker", "mistakes tune it", "replayed in sleep"); the abbreviations only appear under "More". Mechanisms: `hebbian_ltp` (up), `ltd` (down), `dopamine_gated` (either, default up), `error_driven` (either, default down), `replay_consolidation` (up, forces `sleep:true`). Synonyms (ltp, stdp, reward, replay, …) are mapped; fixed-direction mechanisms coerce `dir`. Caps: 6 links, 6 stages, 3 changes/stage, 16 rounds total, repeats 1–4, w0 0.05–0.6, amount 0.1–1, 2000 chars/line, 24000 chars/answer. Unknown region ids, self-links, duplicate pairs, and changes on undeclared links are dropped and counted in `dropped`. A reply that ignores JSON Lines (one object with `links`/`stages`, or fenced JSON) is rescued through the same rules. All model text goes through `llmText` + `plasEsc`; it is never put into `innerHTML` raw. Fields are screened with `llmScreenText`.

`pllStreamPlasticity(text, {key, model, lesions, fetchImpl, signal, onEvent, firstMs, idleMs, totalMs}) → Promise<Result>` **never rejects**. It POSTs `stream:true` (the only streamed call in the app) to `LLM_ENDPOINT`, parses SSE across arbitrary byte/UTF-8 boundaries, and emits `onEvent({type:'meta'|'link'|'stage'|'end'|'progress', item})` as soon as each line validates. Timeouts 12 s first byte / 10 s gap / 40 s total, under one AbortController that also takes the caller's Stop. Result = `pllFinish` shape `{ok, partial, source, model, title, hook, kind, confidence, links[], stages[], takeaway, takeaway_detail, rationale, dropped, screened, reason?}` plus `timedOut` / `aborted` / `blocked` / `status` on failure. A cut-off answer with ≥1 link and ≥1 stage is `ok:true, partial:true`. `pllValidateScenario(obj, {lesions, source})` runs templates through the same validator.

**Weight model** (`plmSimulate(scenario, {lesions, modulators, params}) → {rounds:[{stage, repeat, weights, deltas, gates, changes, P}], final, blocked, w0, tdir, params}`): soft-bounded, η = 0.3, w ∈ [0.02, 1]. up: Δw = +η·a·g·(wMax − w); down: Δw = −η·a·g·(w − wMin). Updates within a round are simultaneous (all Δ from the start-of-round weights). Gates g: link touching a lesioned region → 0; `hebbian_ltp` → 1 (0.6 on hippocampal links when cortisol > 0.5); `ltd` → 1; `dopamine_gated` → clamp(D_eff / 0.25, 0, 1.6), with D_eff halved per lesioned dopamine source (VTA, substantia nigra); `error_driven` → max(0.15, 1 − P); `replay_consolidation` → 1 only in a sleep stage with the hippocampus intact. P = mean progress of each changed link toward its target direction. The LLM never supplies numbers the reader sees; the app computes them.

Shared state: Plasticity reads `app.lesions` and **writes** `app.modulators.dopamine` / `.cortisol` from its "what if" sliders (same keys Neurons/Scenario write). The Scenario settings tab is now the shared **"LLM key"** tab; saving/clearing the key or changing the model dispatches `document` event `cg-llm-key`, which Plasticity listens to while active. Scenario now exports `scSandboxed`, `SC_REFUSALS`, `scOpenSettings`; `openrouter.js` exports `llmText`, `llmExtractJson`, `llmReferer`, `llmHttpReason`. The sensitive-input gate (crisis/medical → refusal card) runs in `plasRun` before the key is read.

**Reading pace (reader-led).** A story is one page per stage. Each page: frame the story regions (1.2 s), signals run (from 1.6 s), the bars and links grow over 2.2 s, a ring marks the change, and the animation is done at 4.4 s (0.7 s with `prefers-reduced-motion`). Then it waits: nothing advances or disappears on a timer. Next/→/Space and Back/← move a page; Next gets a soft glow after 2 s. Autoplay is opt-in (under "More"), holds each page `max(6 s, words / 2.5 s)`, and pauses while the pointer or focus is on the card. The synapse close-up is opt-in ("Zoom in") and steps by hand: `plvCloseupNext` / `plvCloseupPrev` (words and labels only; the picture keeps what happened) / `plvCloseupBack` (fly home) / `plvCloseupStep`, holds in `PLV_CU.hold`, labels appear one step at a time, and it never closes by itself (`plvCloseupSkip` is gone). The Explain panel and the Ask box are hidden while Plasticity is active; the science lives in the "Details for the curious" side panel (collapsed by default).

**Diagram view (Brain | Diagram).** A switch `#plas-viewswitch` sits in the row `#plas-row` next to "← Stories" on story pages and the end card. "Diagram" shows the same story, card, Back/Next and model numbers with only the step's piece lifted out of the brain onto a 3D stage: one real area shape per brain area (never single cells: the model knows nothing finer), one fibre bundle per link. Strength is drawn on an absolute scale from 0 by thread count and brightness together: `plgStrands(w) = 24·w` hair-fine threads (fractional: the edge thread is drawn as far along as the weight reaches, so 0.51 → 0.47 is a visible thread) and `plgGlow(w)`, from the page's `before`/`after` (or `sim.final` against `w0` / `ghost.final` on the end card). Once a change happens the threads it added stay a little warmer, spread through the bundle (never as an outline), and the threads it took away stay as a quiet dotted cool ghost while the rest keep the accent; while the bundle changes it takes a warm (stronger) or cool (weaker) flush. The end card and the whole-story links show the thread count and the lost-thread ghost only (no warm tint), and a phone's end picture carries no pills (the card rows say the same). Each bundle end sits on a real surface point of the shape that faces the other end (cached per direction) and runs a few px into it; a very weak link keeps a faint glow round its middle thread. A replay-in-sleep step keeps the memory hub on stage, dimmed and marked "replaying in sleep", because the model's gate needs it. A fine chevron near the target end gives the direction in a still. One signal per page travels each changing link (with reduced motion a still highlight at the head instead). A gate-blocked change keeps its threads at the unchanged weight in a muted colour ("no change"); a link with a lesioned end is grey dotted ("switched off") and a lesioned area is grey and hatched, never hidden. By default only the step's piece is drawn (the page's changed links and their ends); the whole wiring is opt-in (the map button `.pld-map`, `plas.dwhole`, reset on every page) and on the end card. Words are crisp SVG over the canvas, one system: each area's name under or beside its shape (with a hairline leader when it has to sit further out) and each changing link's readout as a small pill beside the bundle ("▲ stronger 0.20 → 0.37", the card's wording). `plgPlace` chooses their spots (a pill never covers another bundle or a shape and pays for sitting near another bundle; a name never sits nearer another shape than its own) against the shapes, the bundles, each other, the legend, the card, the top bar, the map and the reset button only when the picture is at rest (the film's last beat, a page's glides done, the camera still after a drag); in between they ride with their shapes, and a word that must move fades out and back in. The legend is one quiet line above the card: every key the picture will need has its slot from the start of the page and shows once that kind of mark is on screen (so the line never moves), with the one caption on its own smaller line (shapes not to scale, each from one side of the brain; the real brain uses many more areas); the card's badge is the only "Simplified model". A "Reset view" button `.pld-reset` sits under the map on desktops (on phones it shows only while the stage is turned); the stage also eases home 2.6 s after a drag, and a double-click resets it. On phones with more than two columns the layout is a zigzag (one area per row, alternating left and right) so links stay long. Inside a column, and for left and right, the areas keep the order they have in the brain's home view (`plsHomeXY`; the picture is mirrored when the brain shows a story's effects left of its causes), so on the way out no two paths cross; from page to page the areas that stay keep their spots and only an arriving one finds a new spot (`plgSettle`, chained from the story's first page so a page always looks the same), the group sliding as one to stay centred. On a phone a link bows at most a quarter of its length. The choice is saved as `cg.plas.view` ('brain' default); a press plays the extraction film (about 3.6 s: the step's areas light up in place inside the brain, wearing the brain view's own highlight colour, while the brain view's own links fade (`plvSetVeil`); they come loose along a line half outward and half toward their spot on the stage with a short stagger, turning to porcelain as they go, and the places they leave turn a quiet glass slate (`ctx.brainVeil`) with a fine rose outline for a moment, so no area is ever shown twice; names wait until the areas settle; only then does the camera glide back to the stage while the brain dissolves; the areas settle, the bundles draw in thread by thread from source to target, the names come in at their spots, then the pills; a 0.3 s cross-fade with reduced motion), driven by one timeline value so it can stop or turn round at any frame; "Brain" plays it backwards in half the time, and the brain view's own links only fade back in (0.3 s, `ctx.brainLand`) once the areas have landed. Between pages an area that leaves the step sinks away below and behind its spot and one that joins rises into its spot that way (a path that never crosses another specimen); a step's readout pill comes as its change starts. On the way back every word and the legend go within 0.15 s, before the taller Brain card can cover them. While the diagram is up, `#plas-tags` is hidden by `#app.pld-on`, idle rotation is off, the brain's OrbitControls are disabled (the stage has its own, limited drag), hover and pick on the hidden brain are ignored, and `PlasticityMode.sceneHidden()` lets `main.js` skip `scene.render()`: the stage renders in `lateUpdate` instead (during the film it draws the brain itself, through the stage camera, which it lends to `scene.camera` for that draw only and puts back the same frame, so the brain recedes with the glide). The close-up ("Zoom in") is not offered in diagram view. Card rows use `plasChangeRowHtml(scen, c, {pill:'', compact:true})` (no bar). `pldClose()` removes everything on exit, on "← Stories" and at the end of the drop.

Mode API addition: an optional `sceneHidden(app) -> bool`; while it returns true, `main.js` skips `app.scene.render()` for that frame.

Scene API additions: `flyTo(id, {…, ease:'inOutCubic'})` (default stays outCubic) and `flyToPose(pos, target, {duration, ease})` for the close-up camera.

Scene API addition (sharpness round): `viewFor(ids, {distance, focus}) -> {key, pos, target} | null`. On the atlas brain a back, underside or orbital-adjacent cortical patch (V1, V4, FFA) is *view-dependent*: it counts as hidden (and calls the glass) only while too little of it is in view from where the camera is or is flying to (ray-tested against both hemispheres, the cerebellum and the brainstem, weighted by how squarely it faces the camera). `viewFor` returns the pose from which the given cortical regions are best in view on the SOLID brain, or null when home already shows them or when a deep structure / medial patch is involved (those still use the glass). Pathways (`pwFrameStep`) and Atlas (`atlasSelect`) fly there with `flyToPose`. Only a hidden region lit at a weight above 0.3 calls the glass, so Pathways' faint after-glow of earlier steps never turns a surface step into haze. `visibleFraction(id, pos?)` is exposed for checks. `setCut('left'|'right'|null)` / `cut`: the medial cut hides one hemisphere and the deep structures on its side (picking skips hidden meshes) so the other hemisphere's medial wall is seen solid; a medial-wall patch (ACC) is view-dependent and `viewFor` returns `cut: 'left'` for it. `resetView()` and `flyTo()` clear the cut, so `switchMode` and every mode's home do too; midline structures at the cut take a neutral grey instead of the fissure's near-black.

Gotcha: `tests/helpers/full-bundle.mjs` collapses only the FIRST multi-line `import {…}` per file, so keep imports single-line in new files.

## Phase 5 — a calmer shell (2026-12)
One primary action per screen, science words one click away, nothing important on a timer.
- **Top bar**: brand, six pills (Quiz quiet and last), then `#settings-btn` (gear) and `#help-btn` (?). Quality moved out of the bar into the eye-button view menu (`#view-btn` → `#view-menu`: see-through slider, Quality, Reset view). At ≤ 760 px (`UI_NARROW_PX`) the pills collapse into one `#mode-menu-btn` dropdown with a one-line description per mode; the side panel is a closed overlay there, opened by ☰ or by a mode's `[data-open-panel]` button (delegated in panels.js), and closed again after a choice (`uiPanelDone()`). On desktop the modes in `UI_PANEL_FOLD` (Pathways, Atlas, Neurons, Scenario) open with the panel folded; the reader's own choice is `cg.panel.<mode>` ('open' / 'closed', written only by ☰, ‹ and `[data-open-panel]`, desktop only), `cg.panel.hint.<mode>` marks the one-visit "Your lists and controls are here." line as seen, and a folded panel is `inert`.
- **Settings** is its own drawer view: `uiOpenSettings()` / `openDrawer(UI_SETTINGS_TAB)` (`'scenario-settings'`) shows only that tab, titled "Settings". Every other tab shows under "How it works".
- **Disclosure**: every mode uses `<details class="more">` (styled in 00-base.css) for the long text; the default card is a title, one plain sentence, the honesty note or badge, and the next action.
- **First run** (`src/ui/welcome.js`, prefix `welcome`/`WELCOME_`): `#welcome` card with two choices (Watch a moment → Pathways `recognize_face`; Watch practice change the brain → Plasticity) and "Just let me look around". Dismissal is stored as `cg.welcome.v1 = 'done'`; storage errors count as seen. About → "Show the start screen again" (`[data-welcome-open]`).
- **Plain words**: Pathways, Scenario and Atlas name regions with `PLX_PLAIN_NAMES` and lead with `plain` / `lesion_plain` / `caveat_plain`; evidence tiers read "Measured in people" / "Mostly animal studies" / "Educated guess" (the old tier names stay under "More"). Scenario shows a one-line `scChemLine(profile)` ("Brain chemistry: stress hormone higher than usual") and keeps the bars under "More".
- **Pacing**: selecting a pathway opens it **paused** on step 1 (`pwOpen(id)` is exported for the welcome card). "Next step ›" moves by hand; ▶ plays with each step held `plpHoldSeconds(words)` = max(6 s, words / 2.5). Scenario never auto-plays; "Play it on the brain" opens step 1 and waits for Next (`pwPlayExternal(p, {autoplay:false})`); "Watch it play by itself" on the last step uses the same reading-paced clock.
- **Keys**: Escape closes only the topmost thing (mode menu → view menu → welcome card → drawer/popover); it no longer re-opens the side panel. The Ask button is hidden until an OpenRouter key is saved.
- **Disclaimer** `#disclaimer` is always visible (centred in the gap between the panels; full width in Plasticity; hidden on phones in Plasticity only, where the bottom sheet covers it and carries its own "Simplified model" badge).
- **Neurons guide** (simple-first step 11): four reader-paced cards over the dot disc (Step n of 4, ‹ Back / Next ›, ←/→; nothing advances by itself). The reader's place is `cg.neurons.level` (`1`..`4`, or `all` once they chose All controls, which offers "Start the guide again"); the Scenario hand-off lands in All controls without changing it. Bundled before `neurons-ui.js` (modes sort by name). `cg.neurons.hint.push` marks the one-time "More push, more flashes." line as seen.
- **Motion**: `#app.reduced-motion` / `prefers-reduced-motion` turn off the micro-animations; a global `:focus-visible` ring is in 00-base.css.

| File | Prefix | Role |
|---|---|---|
| `src/modes/neurons-guide.js` | `nsg` / `NSG_` | pure guide: card text per step (`nsgCard`), the stored place, step maths, group dim factors, raster row → cell, changed-settings check (node-tested); `neurons-ui.js` renders and wires it |

## Phase 6 — Turkish (language support, 2026-12)
The whole app reads in English or Turkish. English is the source language and the lookup key, and with English chosen every string is exactly what it was.

| File | Prefix | Role |
|---|---|---|
| `src/lib/i18n.js` | `i18n` / `I18N_` | core: the page language, `i18nT` / `i18nTC` / `i18nK` / `i18nTK`, `i18nN`, `i18nLower` / `i18nUpper`, `i18nList`, the first-visit rule `i18nPickLang`, the boot `i18nInit`, the skeleton walker `i18nApplyStatic` (and its pure twin `i18nStaticKeys`), `i18nSetLang`, the Settings picker `i18nSettingsHtml`, the merged dictionary |
| `src/lib/i18n-data.js` | `i18n` / `I18N_` | the content overlay: the field whitelist `I18N_FIELDS`, the never-overlay list `I18N_NEVER`, `i18nOverlayList`, `i18nApplyData` (lays the Turkish over REGIONS, PATHWAYS, MODULATION, NEUROMOD_UI, ACCURACY_PITFALLS and the three Plasticity stories `PLX_ARCHETYPES` (`i18nOverlayArchetypes`: story fields, link `role`, stage `label` / `plain` / `text`) once at boot, Turkish only), and the display lookups for fields that are never overlaid: `i18nRegionName`, `i18nPlainName`, `i18nGroup`, `i18nConn`, `i18nRegionKeywords` (Atlas search), `i18nGlossary`, `i18nNeuroConfidence`, `i18nModName`, `i18nPreset`, `i18nModelNote` |
| `src/lib/i18n-tr-*.js` | `I18N_TR_` / `I18N_TRD_` | the Turkish tables: plain object literals, no calls. `I18N_TR_*` are dictionaries keyed by the English text (`I18N_TR_SHELL`, `I18N_TR_PATHWAYS`, `I18N_TR_ATLAS`, `I18N_TR_GLOSSARY`, `I18N_TR_HOW`, `I18N_TR_NEURONS`, `I18N_TR_SCENARIO`, `I18N_TR_PLASTICITY`, `I18N_TR_LEARN`) and the core merges every one in `i18nDict()`. `I18N_TRD_*` are data tables keyed by id (region id, pathway id, `pathway#step#modulator`, glossary English term, modulator key, preset key) and read only by `i18n-data.js`; the `D` keeps them out of the dictionary checks. Files: `i18n-tr-shell.js`, `-regions.js`, `-pathways.js`, `-atlas.js`, `-glossary.js`, `-how.js`, `-neurons.js` (Neurons guide and panel), `-scenario.js` (Scenario, the Ask box, the OpenRouter reasons and the keyword rules' text), `-plasticity.js` (Plasticity, its Diagram view and close-up, the mechanism words, the validator and stream reasons, and `I18N_TRD_ARCHETYPES`, the three stories keyed by archetype id), `-learn.js` (Quiz and the Stroop lab, with the Turkish colour words KIRMIZI / YEŞİL / MAVİ / SARI). The no-key Plasticity pick reads Turkish stems (`PLX_SKILL_WORDS_TR`, `PLX_ASSOC_WORDS_TR` in `plasticity-examples.js`) only on the Turkish page. `pllFinish` adds `code: 'unusable'` to an answer it could not use, so `plasFailNote` no longer depends on the English reason text. Quiz item ids (Leitner keys) and the Stroop trial table never change with the language; only the shown words do. The Turkish cue words the keyword rules match are logic and live in `classify-local.js` (`LLM_PATH_CUES_TR`, `LLM_MOD_CUES_TR`); the language-model prompts stay English and only append a LANGUAGE block in Turkish (`llmLanguageBlock`), so JSON keys, ids and enumerated values never change |
| `src/styles/05-i18n.css` | `.i18n-*` | the language picker |
| `tests/i18n.test.mjs` | — | core, first-visit rule, literal lint, coverage, placeholder and markup parity, typography, overlay whitelist, the shell in Turkish |
| `tests/i18n-tr-content.test.mjs` | — | the data tables: every id covered, only whitelisted fields, equal array lengths, plain-layer lengths and abbreviations, plain names fit the 110 px label, typography, hedges kept, the Turkish overlay in the bundle leaves every field code reads unchanged, Turkish glossary linking with suffixes |
| `tests/i18n-tr-llm.test.mjs` | — | the language-model layer: English prompts unchanged, the Turkish LANGUAGE block, stubbed Turkish replies (Ask, Scenario, Plasticity stream), the Turkish "can't tell" line in any case, the Turkish safety screen (advice to the reader flagged, general or negated sentences not), the Turkish keyword rules (whole-word short stems, English cues skipping Turkish words such as "restoran"), English classification unchanged |
| `tests/i18n-tr-plasticity.test.mjs` | — | Plasticity stories in Turkish (coverage, display fields only, validator limits with nothing trimmed, plain words, hedges kept, code fields unchanged), the Turkish card and close-up, `code: 'unusable'`, English Plasticity unchanged, the Turkish no-key pick, the phone captions, Quiz ids and Turkish questions and masking, English Quiz word for word, Stroop words and trials |

The i18n files live in `src/lib/` (first in the bundle, already in every directory list), so neither `build.py` nor the test helpers change. Two references are bundle globals with no import, guarded by `typeof` (an import would be circular): `i18n.js` calls `toast` (panels.js), and `i18n-data.js` reads `REGIONS`, `PATHWAYS`, `GLOSSARY` and the other data tables it overlays. Under plain `node --test` imports the overlay therefore does nothing; only the bundle-level test in `i18n-tr-content.test.mjs` (`loadFullScope`) exercises it.

**Storage.** `cg.lang` (`'en'` | `'tr'`) is written only by the Settings picker. `cg.lang.resume` (`{mode, settings}`) is a one-shot written just before the reload that switches language and removed when it is read.

**Choosing.** `i18nInit()` is the first line of `boot()` in `main.js`, before `createScene` and `initUI`. A stored choice wins. With none, a browser language starting with `tr` gets Turkish and everyone else English, automated browsers included. The automatic choice is not stored. A browser test that reads English text must pin the language itself: `tests/smoke/smoke.mjs` starts Chrome with `--lang=en-US` and stores `cg.lang = 'en'` before each page loads, so it runs in English on a Turkish machine too; a Playwright script uses an `en-US` locale or sets `cg.lang`. The language goes on the root element and on `#app` (`lang`), so CSS uppercase gives İ / I correctly and screen readers switch voice. In Turkish the boot walker translates the skeleton (`src/body.html` text and `title` / `aria-label` / `placeholder`; `body.html` itself is not edited) and lays the Turkish data over the English. Nothing in the test path calls `i18nInit`, so unit tests are English.

**Switching reloads the page.** Drawer tabs, caches, the data overlay and labels made at mode entry are built once, so a live switch could leave English and Turkish mixed. The picker is the first section of Settings: a bilingual heading ("Language · Dil" / "Dil · Language") and two radios, each language written in its own words. Changing it stores `cg.lang` and `cg.lang.resume` and reloads; boot comes back to the same mode with Settings open and a toast ("Language: English" / "Dil: Türkçe"). If storage is blocked nothing changes and a toast says so.

**How to add a string.**
1. Wrap the English where it is used: `i18nT('Next step ›')`, or with values `i18nT('Step {n} of {total}', { n, total })`. The first argument is always a string literal (`'…'`, `"…"`, or a backtick literal without `${`); a test lints this. Values go in `{camelName}` placeholders; escape them yourself when they go into HTML. Inline markup (`strong`, `em`, `code`, `span.term`) may stay inside the key.
2. Add the Turkish to the matching `src/lib/i18n-tr-*.js` table, keyed by the same English (whitespace does not matter: keys are collapsed). The test fails on a key with no Turkish entry, on a Turkish entry no code uses, and on a Turkish entry whose placeholders or tags differ from the English.
3. One key per sentence or label, never per fragment: Turkish word order differs, so build whole sentences with placeholders, and choose between two whole keys for singular and plural.
4. Never call `i18nT` at module top level (it would always give English): a top-level table marks its literals with `i18nK('…')` and is translated where it is read with `i18nTK(value)`. Use `i18nTC('context', 'Off')` only when one short English word needs two Turkish words.
5. Never pass an LLM prompt through `i18nT`; prompts take a language argument instead.
6. Text that code compares or parses (region `name`, `group`, `key_connections`, glossary `term`, `NEUROMOD_DEFS.confidence`, any `modulator`, stored ids such as the Leitner slugs) stays English; translate it where it is shown.
7. Data text (a region's `plain`, a step's `what_happens`, …) is not wrapped: add it to the `I18N_TRD_*` table for that data, keyed by id, and only for fields in `I18N_FIELDS`. A new data id without a Turkish entry fails `i18n-tr-content.test.mjs`.
8. Turkish style: plain everyday words first and the science word second where the English does the same, the informal "sen", established terms (hipokampus, amigdala, sinaps, nöron, dopamin…), ç ğ ı İ ö ş ü everywhere, ’ before a suffix (Broca’nın), decimal comma (`i18nN`), hedges kept as hedges.

Text that describes the brain still follows `scene.anatomy`, in both languages. Strings that live in `src/brain/` (the loading note, the credit summary and its lines, the schematic-brain notes in `scene.js`) are still English: whoever next edits those files routes them through `i18nT` and adds the Turkish keys in the same commit.

## Verification rules (both workers)
- `python3 build.py && node --test 'tests/*.test.mjs'` must pass before you report.
- Browser: the dev server `neuroscope` (port 8765, serves `dist/`) is started with `preview_start {name:"neuroscope"}` (reused if running).
  **Create your own tab** (`tabs_create`) and pass its `tabId` on every browser call; never touch other tabs. The pane may be hidden:
  take a `screenshot` (any scale) before clicking so the viewport has a size. `window.NeuroScope` exposes `app` for checks
  (e.g. `NeuroScope.scene.centroid('ffa').project(NeuroScope.scene.camera)` to find a region on screen).
- Zero console errors is the bar. Report the exact console output if not.
- Do NOT `git commit`, do not run `preview_stop`, do not edit files outside your ownership, do not add CDN hosts.
- Report back: files touched, what works (with evidence), what does not, anything you need from the skeleton.
