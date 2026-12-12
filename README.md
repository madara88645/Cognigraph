# <img src="src/assets/cognigraph.svg" width="36" alt=""> CogniGraph

**An interactive 3D brain for exploring perception, memory and learning.** Trace a thought through the brain, watch simulated neurons fire and test how a small AI model learns from feedback.

[**Open CogniGraph**](https://cognigraph-tau.vercel.app/) · [Try Colour or word?](https://cognigraph-tau.vercel.app/?experiment=stroop) · [Run locally](#run-locally) · [Build an offline copy](demo/README.md#optional-offline-copies)

[![CogniGraph’s start screen with the 3D cortex, six mode tabs and controls for viewing the surface, a cutaway and inner structures](media/cognigraph.webp)](https://cognigraph-tau.vercel.app/)

CogniGraph runs in your browser, in English or Turkish. You can explore all six modes without an account or an API key.

## Start with a familiar face

1. Choose **Watch a moment** on the start screen. Follow the steps from seeing a face to recognising a friend. Select **More** to see the scientific names and evidence behind a step.
2. Open **Atlas** and select a highlighted area. Explore its connections, then try **Switch off regions**. Go back to **Pathways** and look for the steps affected by your change.
3. Restore the region. In **Scenario**, type *I spot a friend in a crowd.* Play the proposed sequence on the brain and compare it with the guided pathway.

On a phone, tap the current mode at the top to switch views. To bring the start screen back, open **? → About → Show the start screen again**.

## Six ways to explore

| Mode | What you can do |
| --- | --- |
| **Pathways** | Step through eight everyday experiences, from reading a sentence to learning a movement. Play them at reading pace or advance by hand. |
| **Atlas** | Rotate the brain, look inside and select any of 28 teaching regions. Simulate a lesion and see which pathways and learning connections depend on that region. |
| **Neurons** | Adjust the input to 150 simulated Izhikevich neurons. Open **All controls**, expand the four live plots and pause to inspect the spikes, firing rates and state of a cell. |
| **Scenario** | Describe an event in your own words. Inspect the proposed sequence of regions, replay it and check how it was generated. |
| **Plasticity** | Follow a learning story on the brain or in a wiring diagram. Compare connection strengths before and after practice, then zoom in on a synapse in the brain view. |
| **Quiz** | Answer questions drawn from the same material. A Leitner system keeps track of which questions to revisit in this browser. |

| Activity in a spiking network | Learning from an outcome |
| --- | --- |
| [![The Neurons simulation with its input controls and live plots](media/neurons.webp)](media/neurons.webp) | [![A comparison of eight predictions with the changing estimate of a single artificial neuron](media/predictions.webp)](media/predictions.webp) |

## How do the brain and AI learn?

**[Colour or word?](https://cognigraph-tau.vercel.app/?experiment=stroop)** shows the word *RED* printed in blue. Name the ink, then read the word. The card stays the same. The instruction changes which answer is right. Follow the brain areas involved in seeing the card and resolving the conflict, then teach a model to choose between two cues. Switch the training labels and retest the original card.

The model receives the word and ink colour as separate inputs. Two learned scores determine which cue it follows. It has no image recognition system. This activity is untimed. A separate, optional Stroop test measures reaction time.

**You and AI** asks you to predict whether food will follow a bell. After four rounds the pattern changes. A single artificial neuron starts at 50% and updates its estimate after each outcome. Replay the eight rounds at **Slow**, **Medium** and **Fast** to see how the learning rate affects its response to the change.

Both activities run locally. The examples train the models. Your answers are kept separate so you can compare your choices with the models’ predictions. The equations describe the artificial models. The highlighted brain areas illustrate related biological processes.

[Two-cue model](src/learn/stroop-cues.js) · [Prediction model](src/learn/prediction.js) · [Plasticity model](src/learn/plasticity-model.js) · [Spiking network](src/modes/neurons-core.js)

## Moving around

Drag to orbit. Pinch or scroll to zoom. The start screen and Atlas offer **Surface**, **Cutaway** and **Inner structures**. The eye menu controls rendering quality and cortical opacity.

| Keys | Action |
| --- | --- |
| `+` / `−` · `R` | Zoom in or out · reset the camera |
| `D` · `H` · `F` | Toggle rotation · hide controls · enter fullscreen where supported |
| `Esc` · `?` | Leave a focused view or stop rotation · open **How it works** |
| `1`–`6` | Switch modes in tab order. During a quiz, the answer keys take priority. |

On a wide screen, drag the expanded plot panel by its handle, or focus the handle and move it with the arrow keys. **Settings → Language** switches between English and Türkçe.

## What the simulation represents

CogniGraph is an educational simulation. It cannot measure an individual’s brain activity, diagnose a condition or predict the effects of an injury. A highlighted route is a simplified account of a process that can involve many overlapping networks. The evidence notes and **How it works** drawer explain the assumptions behind each view.

The default surface is an estimate derived from the [Colin27 2008 single-subject template](https://www.bic.mni.mcgill.ca/ServicesAtlases/Colin27Highres) © 1993–2009 Louis Collins, McGill University. It mirrors one hemisphere. The small vessels, texture and cerebellar bands are illustrative. The compact edition uses the MNI ICBM 2009b template.

- The **Allen Human Reference Atlas – 3D (2020)**, © 2019 Allen Institute for Brain Science, supplies the cortical labels, brainstem, cerebellum and most deep structures (Ding et al., RRID:SCR_017764).
- **[MASSP 2.0](https://doi.org/10.21942/uva.27291579.v2)** supplies the ventral tegmental area and raphe nuclei (Bazin, Forstmann, Alkemade and Miletic, 2024).

Both atlases are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The 28 regions comprise 13 cortical patches and 15 internal structures. The locations of V4, MT/V5 and the fusiform face area are approximate. The locus coeruleus is a hand-placed marker. See [data licences, citations and modifications](ASSETS-LICENSE.md) for the full terms.

## Run locally

The checked-in version is ready to serve. Use a WebGL 2 browser with hardware acceleration enabled for the best experience.

```sh
git clone https://github.com/madara88645/Cognigraph.git
cd Cognigraph
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Open [localhost:8765](http://127.0.0.1:8765/). Keep `dist/index.html` and `dist/brain-mesh.js` together. The second file contains the detailed brain model, about 3.4 MiB. If it fails to load, the app identifies the fallback schematic in the model credit. Add `?brain=procedural` to try it deliberately.

The standard build fetches [Three.js r170](https://threejs.org/) from jsDelivr and fonts from Google Fonts. For a classroom without connectivity, [build a self-contained HTML file](demo/README.md#optional-offline-copies). The [five-stop tour](demo/README.md) is an optional introduction. The normal entry point always opens the full application.

### Privacy and optional language models

Settings, quiz progress and optional timed-test results stay in browser storage. Scenario uses a local keyword matcher by default. Plasticity includes hand-written stories.

You can add your own [OpenRouter](https://openrouter.ai/) key in **Settings** to generate scenarios and learning stories or ask about the current view. The browser stores the key in `localStorage` and sends it only to OpenRouter. Requests include the relevant input and context, which a model provider may process. Avoid sensitive information and remove the key on a shared computer. Generated text is labelled in the app. CogniGraph calculates the changes in connection strength locally.

## Develop and verify

Use Python 3.12 and Node.js 22 to match CI. The standard build uses the Python standard library. The unit tests run without a network or API key.

```sh
python3 build.py
node --test 'tests/*.test.mjs'
git diff --exit-code -- dist/index.html dist/brain-mesh.js
```

The last command checks that the committed build is current. When you edit `src/`, rebuild and include the generated changes in your commit. For a smaller build in a separate directory, run `python3 build.py --compact --out /tmp/cognigraph-compact`.

The optional [browser smoke test](tests/smoke/smoke.mjs) runs a local server and drives Chrome. It needs WebGL and internet access for the standard build. Set `CG_CHROME` to your Chrome or Chromium executable outside the default macOS location.

```sh
CG_CHROME=/usr/bin/chromium node tests/smoke/smoke.mjs
```

[Contributing](CONTRIBUTING.md) · [Architecture and module contracts](CONTRACTS.md) · [Model preparation](demo/README.md#preparing-the-model) · [MIT code licence](LICENSE) · [Anatomical asset terms](ASSETS-LICENSE.md)
