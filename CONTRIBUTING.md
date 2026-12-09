# Contributing

CogniGraph v2 is a static, client-side app: ES modules in `src/` are concatenated by `build.py` into one file, `dist/index.html`. No backend, no npm, no `.env`.

## Setup

You need Python 3 (stdlib only) and Node 22 (for tests). Nothing to install.

```bash
python3 build.py                                   # src/ -> dist/index.html
node --test 'tests/*.test.mjs'                     # unit tests
python3 -m http.server 8765 --directory dist       # open http://localhost:8765
```

## Rules

- Read [CONTRACTS.md](CONTRACTS.md) first. After the build all JS shares **one scope**: give top-level names a unique prefix, keep top-level side effects in `src/main.js` only, use only the allowed CDNs (three@0.170.0 from `cdn.jsdelivr.net`, Google Fonts), and add no dependencies.
- **Commit the rebuilt `dist/index.html`** with every `src/` change. CI rebuilds it and fails if the committed file is stale.
- Keep the honesty features (evidence tiers, "not evidence" badges, the educational disclaimer). UI copy is English.
- `legacy/` is the retired v1 backend. Do not change it.

## Layout

| Path | Role |
|------|------|
| `src/head.html`, `src/body.html`, `src/styles/` | Page shell and CSS |
| `src/main.js` | Entry point: scene, modes, wiring |
| `src/brain/` | Three.js brain and parcellation |
| `src/modes/` | Pathways, Atlas, Neurons, Scenario, Learn |
| `src/data/` | Regions, pathways, glossary, neuromodulation content |
| `src/llm/` | Local scenario heuristic and the optional OpenRouter client (key in browser localStorage) |
| `src/learn/`, `src/lab/`, `src/ui/` | Quiz/Leitner, Stroop lab, shared panels |
| `tests/` | `node --test` unit tests; `tests/smoke/` is a local-only browser smoke test |

Agent-specific notes are in [AGENTS.md](AGENTS.md).
