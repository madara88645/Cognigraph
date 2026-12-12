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
b2ca5ca7c94471f0ca77b64485c0d9655737b9029ec19ef7486ab89f1ce4bf79  mni_icbm152_t1_tal_nlin_sym_09b_hires.nii
```

Since the T1 cortex (see below) the bake also reads the MNI ICBM 152 2009b **symmetric** T1 template:

| File | Source | Licence |
|---|---|---|
| `mni_icbm152_t1_tal_nlin_sym_09b_hires.nii` (inside `mni_icbm152_nlin_sym_09b_nifti.zip`, 364 MB) | https://www.bic.mni.mcgill.ca/~vfonov/icbm/2009/ | MNI/McGill permission notice (copy, modify, distribute with the copyright notice); quoted in `ASSETS-LICENSE.md` |

It is on exactly the Allen grid (394 x 466 x 378, 0.5 mm, same affine); the bake checks that and stops otherwise.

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
  --t1      /path/to/mni_icbm152_t1_tal_nlin_sym_09b_hires.nii \
  --t1-level 50 --tophat-r 3 --tophat-t 2 --field-sigma 0.9 \
  --cleft-gain 0.6 --cleft-min 0.9 --cleft-max 1.8 --cleft-pit 400 --cleft-slot 8 \
  --pit-r 3.5 --pit-ext 10 --pit-depth 8 \
  --label-min-share 0.15 --drop-olfactory --t1-post 4 \
  --cb-close 1.5 --cb-verts 8000 --cb-sigma 1.2 --cb-smooth 10 --cb-post 6 --stem-cap \
  --out     src/assets/brain-mesh.bin \
  --stats   /tmp/brain-stats.json
python3 build.py && node --test 'tests/*.test.mjs'
```

- **T1 cortex.** With `--t1` the cortex is the zero set of a field: T1 minus `--t1-level` (grey matter is about 59, white matter 76, sulcal CSF lower), cut where the T1 black top-hat (radius `--tophat-r` mm) exceeds `--tophat-t` (narrow dark valleys = sulci, whatever the local brightness), kept within `--t1-dilate` mm of the Allen cerebrum and away from cerebellum / brainstem, with the deep labels (white matter, nuclei, ventricles) forced solid, then blurred by `--field-sigma` voxels to melt slivers.
- **Narrow clefts.** The template's sulcal CSF is blurred over 4 to 6 mm, so the carved sulci come out as wide channels and the gyri as separate noodles. `--cleft-gain` grows each bank back towards the middle of its channel (inside the solid closed by `--cleft-r` mm, and never past the bounds above) until a half-gap of `gain` times the channel's half-width, clipped to `--cleft-min`..`--cleft-max` mm, is left: real sulci become clefts about 1.8 to 3.6 mm wide in the field (narrower after smoothing), keeping their depth and course. `--cleft-slot` closes, down to 3 mm, every opening shorter than that many mm (slots and pockmarks where the averaged sulcus surfaces for a moment); `--cleft-pit` fills gap pieces smaller than that many mm³. `--label-min-share` folds a detached piece of a cortical patch smaller than that share of the patch into its surroundings (V4 otherwise splits across the collateral sulcus).
- **Round pits.** `--pit-r 3.5 --pit-ext 10 --pit-depth 8` fills the isolated round pits left in the gyral crowns (a deep, narrow hole with a short mouth, not part of any cleft: the parietal one on the supramarginal gyrus, two on the medial wall above the cingulate, and a few small ones round the midline). The solid is closed with a 3.5 mm ball; within 8 mm of the hull, a piece of what that closing adds that is shorter than 10 mm in every direction is a pit, and only those pieces are filled (a cleft closed the same way joins the sulcal network and stays open). The Allen hemisphere mask has the same holes, so a pit is filled past the `--t1-dilate` bound, but never past the midline gap or the cerebellum / brainstem side. The bake log lists each pit in MNI mm. It fills the holes only: the shallow, broad bowl the template has round some of them stays as a soft dimple (lifting it left a crater rim and was dropped).
- `--drop-olfactory` leaves the olfactory bulb and tract out of the cortex (meshed with it they hung under the frontal lobe as a stray flap). `--t1-post 4` smooths the decimated cortex a little more (fewer flat facets on broad gyri).
- **Cerebellum.** `--cb-close 1.5` closes the cerebellum label mask by 1.5 mm before meshing (the audit found 692 fold-backs and 24 non-manifold edges on the unclosed mask). The shipped cerebellum is a smooth closed body: the mask blurred by `--cb-sigma` voxels, `--cb-smooth` Taubin passes before and `--cb-post` after decimation to `--cb-verts`. The app draws the folia on it as thin lines (scene.js). The `--cb-groove-*` / `--cb-open` options still exist (with `--t1` and `--cb-groove-t` they carve the template's major fissures as grooves), but a review found the carved grooves read as warts and raised worms, so the recipe no longer uses them; the smaller cerebellum also keeps the frame inside the 345k-triangle budget once the load-time border cut is counted.
- **Brainstem.** `--stem-cap` takes the central canal and the fourth ventricle into the brainstem mask and fills every axial slice, so the stem's cut lower end is closed (it showed a pit).
- Labels, border, depth and curvature are computed exactly as before, the label shell taken from the T1 solid. Without `--t1` the old label-mask cortex is baked.
- **Determinism.** The recipe above reproduces the committed asset byte for byte, given the same inputs and package versions; without `--t1` the bake gives the old label-mask cortex. Both use a 60 000-vertex hemisphere and 14-bit positions.
- **Run time.** About 2.5 minutes with the recipe above.
- **Tuning knobs.** `--cortex-verts`, `--cortex-sigma`, `--cortex-taubin`, `--fissure` and `--qbits`; see `--help`.
- **Size trade-off.** `tests/brain-asset.test.mjs` caps `dist/brain-mesh.js` at 2.0 MB raw and 1.25 MB gzipped. Measured at the time of writing (base64 script):

  | Cortex | Raw | gzip -9 | brotli 11 |
  |---|---|---|---|
  | 40k vertices | 1.40 MB | 0.81 MB | 0.75 MB |
  | 60k vertices (label-mask cortex, before the T1) | 1.80 MB | 1.03 MB | 0.95 MB |
  | 60k vertices, T1 cortex, wide channels | 1.84 MB | 1.06 MB | - |
  | 60k vertices, T1 cortex, narrow clefts, 17.5k-vertex T1 cerebellum | 1.89 MB | 1.08 MB | - |
  | 60k vertices, T1 cortex, narrow clefts, 8k-vertex smooth cerebellum (shipped) | 1.74 MB | 1.00 MB | - |
  | 100k vertices, T1 cortex | 2.65 MB | 1.49 MB | - |
  | 150k vertices, T1+T2 cortex | 3.63 MB | 2.01 MB | - |
  | 80k vertices | 2.19 MB | 1.24 MB | 1.14 MB |

  The 80k level is over the raw cap.

**Attribution.** If you change the sources, update `ASSETS-LICENSE.md` and the header in `build.py` (`MESH_HEADER`). That header must travel with the asset.
