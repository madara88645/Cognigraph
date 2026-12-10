# tools/

These are offline helpers. None of them run during `python3 build.py`, and CI does not run them either.

| Script | What it does |
|---|---|
| `transcribe.py` | One-shot conversion from `research/research.json` to `src/data/*.js`. It is historical; do not re-run it blindly. |
| `bake_brain.py` | Bakes the anatomical brain mesh `src/assets/brain-mesh.bin` from two open atlases. |

## Baking the anatomical brain

The app ships `src/assets/brain-mesh.bin`, a committed binary of about 1.3 MB. `build.py` wraps it as `dist/brain-mesh.js`: a script that sets `window.CG_BRAIN_MESH` to base64, with an attribution header. A script element is used rather than `fetch()` so that the app still loads from `file://`.

**When the asset is missing, broken, or switched off with `?brain=procedural`, the app uses the procedural brain.** So re-baking is only needed if you want to change the mesh.

### 1. Download the inputs

Put them anywhere outside the repository and **do not commit them**.

| File | Source | Licence |
|---|---|---|
| `annotation_full.nii.gz` | Allen Human Reference Atlas – 3D, 2020: http://download.alleninstitute.org/informatics-archive/allen_human_reference_atlas_3d_2020/version_1/ | CC BY 4.0 |
| `16.json` (structure graph 16) | https://api.brain-map.org/api/v2/structure_graph_download/16.json | Allen Institute Terms of Use (published on alleninstitute.org); no CC BY statement for it was found. The README's CC BY 4.0 statement covers the files in the version_1 download directory, which do not include this API graph. It is read at bake time only, to turn label ids into acronyms; nothing from it is written into the asset or redistributed. |
| `ahead-massp2_avg-bestlabel_decade-18to80.nii.gz` | MASSP 2.0, https://doi.org/10.21942/uva.27291579.v2 (direct: https://ndownloader.figshare.com/files/50077917) | CC BY 4.0 |

These are the SHA-256 checksums of the files the committed asset was baked from. Re-downloads may differ if the hosts re-pack them.

```
2b05581e39c44f2623d9b0a69f64e3df0823c20d054abef92973812313335dc3  annotation_full.nii.gz
316efa7e73e0b7592c30ed0529ab504cbde91a2c8196e2c14e28b6372492e9ac  16.json
3881cda78503f31b4ec2e7d900b71a1e8160fdff0dd6925b1d578b92a407e21f  ahead-massp2_avg-bestlabel_decade-18to80.nii.gz
```

### 2. Install the Python packages

Use a virtualenv. These packages are for baking only; the app and the tests never need them.

```bash
python3 -m venv .venv-bake && . .venv-bake/bin/activate
pip install numpy scipy scikit-image nibabel fast_simplification meshoptimizer
```

### 3. Bake, rebuild, test

```bash
python3 tools/bake_brain.py \
  --allen   /path/to/annotation_full.nii.gz \
  --ontology /path/to/16.json \
  --massp   /path/to/ahead-massp2_avg-bestlabel_decade-18to80.nii.gz \
  --out     src/assets/brain-mesh.bin \
  --stats   /tmp/brain-stats.json
python3 build.py && node --test 'tests/*.test.mjs'
```

- **Determinism.** The defaults reproduce the committed asset byte for byte, given the same inputs and package versions. They are a 60 000-vertex hemisphere and 14-bit positions.
- **Run time.** About 70 s.
- **Tuning knobs.** `--cortex-verts`, `--cortex-sigma`, `--cortex-taubin`, `--fissure` and `--qbits`; see `--help`.
- **Size trade-off.** `tests/brain-asset.test.mjs` caps `dist/brain-mesh.js` at 2.0 MB raw and 1.25 MB gzipped. Measured at the time of writing (base64 script):

  | Cortex | Raw | gzip -9 | brotli 11 |
  |---|---|---|---|
  | 40k vertices | 1.40 MB | 0.81 MB | 0.75 MB |
  | 60k vertices (shipped) | 1.80 MB | 1.03 MB | 0.95 MB |
  | 80k vertices | 2.19 MB | 1.24 MB | 1.14 MB |

  The 80k level is over the raw cap.

**Attribution.** If you change the sources, update `ASSETS-LICENSE.md` and the header in `build.py` (`MESH_HEADER`). That header must travel with the asset.
