# CogniGraph

Explore how people and simple artificial models learn with an interactive 3D brain. CogniGraph v2 runs in your browser. The standard build uses one HTML page and one brain-model file. An LLM key is optional.

- **Pathways** — eight everyday moments (recognising a face, recalling a word, a fear response, making a decision, reading a sentence, learning a motor skill, shifting attention, sleep consolidation), one step at a time: each step names the brain areas in everyday words ("Face area", "Memory hub") with one plain sentence, you press *Next step* when you are ready, and ▶ plays at reading pace. The science names, timings and evidence are one click away under "More".
- **Atlas** — 28 regions (13 cortical patches + 15 modelled structures), each with a one-line everyday description; function, connections, what breaks when damaged and famous cases sit under "More". *Switch off regions* lets you knock regions out.
- **Neurons** — 150 Izhikevich point neurons running live, with six neuromodulator sliders that say exactly what they change and how well-supported that mapping is.
- **Scenario** — describe a moment ("I recognised a friend in a crowd") and see which brain areas join in, in order, with a one-line "brain chemistry" summary; *Play it on the brain* replays it at reading pace.
- **Plasticity** — pick a story ("Learning a new name", "Riding a bike") or say what you are learning, and step through it one page at a time: each page has one plain sentence, the connections it changes grow or fade in 3D, and you press Next when you are ready. The science words are one tap away under "More", an optional zoom shows one connection up close (sending cell, gap, receivers) step by step, and the end card asks "What if there's no good surprise?". A language model can write the story from your own words; the app's own soft-bounded weight model computes every number, and Atlas lesions or the dopamine/stress sliders in "Details for the curious" change the outcome.
- **Quiz** — short questions drawn from the app's own data, with Leitner-box repetition stored in your browser.

**Optional LLM key.** Scenario and Plasticity can use your own [OpenRouter](https://openrouter.ai) key, entered in the app's *Settings* (gear icon) and kept only in this browser's localStorage; it is sent nowhere but `openrouter.ai`. Without a key, Scenario uses a local keyword heuristic and Plasticity offers its hand-written example stories (labelled "Simplified model", with how sure science is). Model output is always labelled as such ("Written by an AI, not evidence"; in Plasticity, "Written by an AI, not checked").

First visit shows a skippable *Start here* card (remembered as `cg.welcome.v1`; About → "Show the start screen again"). Rendering quality and the see-through slider live under the eye button. On phones the six modes sit in one dropdown.

## Try a learning experiment

Choose **You and AI** from the first screen or **Plasticity**. Make eight predictions about a bell and food. For each round the app records your choice, reveals the outcome and updates one artificial neuron's estimate. After the fourth round the outcome changes. Compare your choices with the model's predictions and replay the same observations at three learning rates. The chart starts at 50% and shows each update. The table lists the predictions made before each outcome.

**Try it with music** uses the same rule on an invented listening history. What should a model conclude if you skip one song? What if you skip the next three as well? The first five observations match, so you can see the cost of a quick reaction to a single exception. The exercise runs locally, requires no API key and reads no listening history. The brain regions illustrate hearing and reward. Only the artificial model uses the displayed equation.

## Explore the full app

- Use **Surface**, **Cutaway** and **Inner structures** on the start screen or in Atlas. Pick a region on the start screen to open its Atlas entry. In Atlas, turn on **Switch off regions** before choosing a region to simulate a lesion.
- **H** hides the controls for an unobstructed view. **F** requests fullscreen on supported browsers. **Escape** or the return button restores the interface.
- Open **Neurons → All controls** and expand the plots to see spikes, membrane variables, firing rates and the phase portrait. Pause to inspect the same samples at both sizes. On larger screens, move the panel by its handle or focus the handle and use the arrow keys.

**The brain model.** The shape of the brain comes from two open brain atlases, 3D maps made from scans of real human brains (see *Credits* below; a small credit line over the brain opens to the full citation). On it sit 28 simplified teaching regions in invented colours: 13 areas on the outer layer and 15 deeper parts. The outer layer is solid until a deep part matters, then it turns into a see-through "glass" shell. If the model cannot load (for example when only `index.html` is copied somewhere), the app falls back to a simpler brain drawn by code and says so in its credit line and in How it works → Rendering.

Every technical term is clickable, and the **How it works** drawer (?) separates physiology from metaphor.

> Educational simulation. Not medical software. Regions are simplified hubs, not the whole story.

## Run

Open `dist/index.html` in a browser (needs internet for Three.js from jsdelivr and fonts), or serve `dist/`. Keep `dist/brain-mesh.js` next to it: that file is the brain model (about 1.8 MB). Without it you get the fallback brain.

```bash
python3 -m http.server 8765 --directory dist
```

## Develop

Run the standard-library build to combine the modules in `src/` into `dist/index.html` and package the selected anatomical model as `dist/brain-mesh.js`. Commit both files. CI compares them with a fresh build.

```bash
python3 build.py && node --test 'tests/*.test.mjs'
```

The default build uses a high-detail reconstruction of Colin27. For the smaller ICBM model, run `python3 build.py --compact --out /tmp/cognigraph-compact`. See the [interactive tour and offline builds](demo/README.md) for the five-stop camera tour, self-contained editions, controls and model preparation.

`CONTRACTS.md` documents the build model, file ownership and the Scene / Mode / UI APIs. `research/` holds the content research and the plan the build followed.

Browser smoke test (local only, needs a real Chrome — not part of `node --test` or CI): `node tests/smoke/smoke.mjs`.

## Credits

Built with [three.js](https://threejs.org/) (r170). The default cortex is an estimate from the [Colin27 2008 single-subject template](https://www.bic.mni.mcgill.ca/ServicesAtlases/Colin27Highres), © 1993–2009 Louis Collins, McGill University. The two sides share a mirrored surface. The fine vessels are illustrative. The compact edition uses the MNI ICBM 2009b template.

Two open atlases provide the educational labels and underlying structures under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

- **Allen Human Reference Atlas – 3D, 2020**, © 2019 Allen Institute for Brain Science (Ding et al. 2020, RRID:SCR_017764): the cortical region labels, cerebellum, brainstem and most deep structures.
- **MASSP 2.0** (Bazin, Forstmann, Alkemade, Miletic 2024, doi:10.21942/uva.27291579.v2): the VTA and the raphe nuclei.

The preparation scripts in `tools/` and `demo/` extract, smooth, simplify and relabel the meshes. V4, MT/V5 and the FFA are coordinate-based, and the locus coeruleus is a hand-placed marker. Full notices and the list of changes are in [ASSETS-LICENSE.md](ASSETS-LICENSE.md).

If the mesh cannot load, the app falls back to a procedural brain. Its positions are proportional, not MNI coordinates. To force it, add `?brain=procedural` to the URL.
