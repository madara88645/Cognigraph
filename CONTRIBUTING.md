# Contributing to CogniGraph

The browser runs the entire application. Python combines the modules in `src/` and packages the selected anatomical model. The checked-in files in `dist/` are what Vercel serves.

## Work locally

Use Python 3.12 and Node.js 22 to match [CI](.github/workflows/v2-build-test.yml). Both the standard build and the unit tests use the runtimes’ built-in libraries.

```sh
python3 build.py
node --test 'tests/*.test.mjs'
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Open [the local app](http://127.0.0.1:8765/). The standard build loads Three.js and fonts over the network. See [the offline build guide](demo/README.md#optional-offline-copies) when you need a standalone file.

## Find the right module

| Path | Responsibility |
| --- | --- |
| `src/head.html`, `src/body.html`, `src/styles/` | Page shell and responsive layouts |
| `src/main.js`, `src/ui/` | Entry point, mode switching, camera controls, panels and glossary |
| `src/brain/`, `src/assets/` | Three.js scene, materials, anatomy, picking and model data |
| `src/modes/` | Pathways, Atlas, Neurons, Scenario, Plasticity and Quiz |
| `src/learn/`, `src/lab/` | Learning models, quiz scheduling and the timed Stroop lab |
| `src/data/`, `src/lib/` | Scientific content, translations and shared utilities |
| `src/llm/` | Local keyword matching and optional OpenRouter clients |
| `demo/`, `tools/` | Separate tour, standalone packaging and offline model preparation |
| `tests/` | Node tests and the optional browser smoke test |

## Before you submit

- Read [the module contracts](CONTRACTS.md). The build gives all JavaScript one shared scope. Prefix top-level names and keep startup side effects in `src/main.js`.
- Keep the standard build dependency-free. Its allowed CDNs serve Three.js 0.170.0 from jsDelivr and fonts from Google Fonts.
- Preserve evidence levels, AI labels, fallback messages and the educational disclaimer. Keep local features usable without an API key. Never include a real key in a test, log, screenshot or commit.
- English source strings act as translation keys. Keep existing strings stable and add Turkish entries in the matching `src/lib/i18n-tr-*.js` table for new copy.
- Add tests for the behaviour you change. For UI work, check English and Turkish, a desktop viewport and a narrow phone. Switch away from the changed mode and back. Check focus, keyboard controls, overflow and the browser console.
- Rebuild after any `src/` change. Include both `dist/index.html` and `dist/brain-mesh.js` if they changed. After committing, run the build again and verify `git diff --exit-code -- dist/index.html dist/brain-mesh.js`.
- Keep `legacy/` untouched. It contains the retired v1 backend.

For the optional browser suite, run `node tests/smoke/smoke.mjs` with desktop Chrome. Set `CG_CHROME` to the browser executable if it lives outside the default macOS path. The suite exercises both HTTP and local files and requires working WebGL and CDN access.

See [the anatomical asset notices](ASSETS-LICENSE.md) before changing model data or publishing derived assets.
