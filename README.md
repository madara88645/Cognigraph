# CogniGraph

An interactive, fully client-side 3D brain for learning cognitive neuroscience (v2 rewrite of CogniGraph). One HTML file, no backend; an LLM key is optional.

- **Pathways** — eight everyday moments (recognising a face, recalling a word, a fear response, making a decision, reading a sentence, learning a motor skill, shifting attention, sleep consolidation) replayed hub by hub with the evidence behind each step.
- **Atlas** — 28 regions (13 cortical patches + 15 modelled structures): function, connections, what breaks when damaged, famous cases. Lesion mode lets you knock regions out.
- **Neurons** — 150 Izhikevich point neurons running live, with six neuromodulator sliders that say exactly what they change and how well-supported that mapping is.
- **Scenario** — describe a moment ("I recognised a friend in a crowd") and watch it routed through the brain, step by step.
- **Plasticity** — say what you are learning ("riding a bike", "a friend's name") and watch practice rewire the connections between regions in 3D: links thicken or fade, signals pulse along them, and a synapse close-up shows vesicles and receptors at the moment a change happens. A language model writes the story live; the app's own soft-bounded weight model computes every number, and Atlas lesions or a dopamine/stress "what if" change the outcome.
- **Quiz** — short questions drawn from the app's own data, with Leitner-box repetition stored in your browser.

**Optional LLM key.** Scenario and Plasticity can use your own [OpenRouter](https://openrouter.ai) key, entered in the app's *LLM key* settings and kept only in this browser's localStorage; it is sent nowhere but `openrouter.ai`. Without a key, Scenario uses a local keyword heuristic and Plasticity plays one of two hand-written templates (clearly labelled as such). Model output is always labelled "LLM-generated, not evidence".

Every technical term is clickable, and the **How this simulation works** drawer separates physiology from metaphor.

> Educational simulation. Not medical software. Regions are simplified hubs, not the whole story.

## Run

Open `dist/index.html` in a browser (needs internet for Three.js from jsdelivr and fonts), or serve `dist/`:

```bash
python3 -m http.server 8765 --directory dist
```

## Develop

Source lives in `src/` as small ES modules; `build.py` (stdlib only) concatenates them into the single `dist/index.html`.

```bash
python3 build.py && node --test 'tests/*.test.mjs'
```

`CONTRACTS.md` documents the build model, file ownership and the Scene / Mode / UI APIs. `research/` holds the content research and the plan the build followed.

Browser smoke test (local only, needs a real Chrome — not part of `node --test` or CI): `node tests/smoke/smoke.mjs`.

## Credits

Built with [three.js](https://threejs.org/) (r170). Colours are chosen for distinguishability, not realism.

The brain's shape comes from two open atlases, both licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/):

- **Allen Human Reference Atlas – 3D, 2020**, © 2019 Allen Institute for Brain Science (Ding et al. 2020, RRID:SCR_017764): the cortex, its regions, and most deep structures.
- **MASSP 2.0** (Bazin, Forstmann, Alkemade, Miletic 2024, doi:10.21942/uva.27291579.v2): the VTA and the raphe nuclei.

The meshes were extracted, smoothed, simplified and relabelled by `tools/bake_brain.py`. Some regions are approximations: V4, MT/V5 and the FFA are coordinate-based, and the locus coeruleus is a hand-placed marker. Full notices and the list of changes are in [ASSETS-LICENSE.md](ASSETS-LICENSE.md).

If the mesh cannot load, the app falls back to a procedural brain. Its positions are proportional, not MNI coordinates. To force it, add `?brain=procedural` to the URL.
