# Interactive tour and full app

The Turkish tour visits five regions in about 32 seconds. Surface, cutaway and
deep views share the full app's mesh, tissue shaders and projection helpers.
The full app keeps the six teaching modes, English and Turkish text, keyboard
navigation and local Scenario presets.

## Build

Run these commands from the repository root. Both builds use the Python standard
library. The 3D view requires WebGL 2.

```sh
python3 build.py
node --test 'tests/*.test.mjs'
python3 demo/build_demo.py
python3 -m http.server 8765 --directory demo-dist
```

Open `http://localhost:8765/` for the full app. The previous address
`/app.html` still works. The optional five-stop tour lives at `/tour.html`.
The standard `dist/` build always opens the full app.
Keep the generated `brain-mesh.js` alongside the HTML. These normal builds
load Three.js and the fonts from the CDNs listed in the project contract.

For the smaller ICBM model use a separate output folder.

```sh
python3 build.py --compact --out /tmp/cognigraph-compact
```

### Optional offline copies

The preview builder can read unpacked, local copies of Three.js 0.170.0,
Fontsource Variable Manrope 5.3.2 and Newsreader 5.3.1. The resource directory
has subdirectories `three`, `@fontsource-variable/manrope` and
`@fontsource-variable/newsreader`, including the packages' original licences.
The builder follows addon imports, embeds the relevant modules and Latin
font subsets, and preserves the MIT and OFL notices.

```sh
python3 demo/build_demo.py --resources /path/to/resources \
  --single demo-dist/tour-offline.html \
  --single-app demo-dist/app-offline.html
```

Each offline file includes its own model and can travel alone. Optional
OpenRouter requests still require a network connection and a user-supplied
key. No key is needed to view the model or run the local scenarios.

## Controls

Drag to orbit. Pinch or use the wheel to zoom. On a keyboard, use **+** and
**−** to zoom, **R** to reset, **D** to toggle rotation and **F** for full
screen where the browser supports it. The tour also accepts **B** or **/**
for region search and **←** or **→** to step through regions. The tour waits
for the reader to start it.

## Preparing the model

The binary assets are checked in. Only changes to the geometry or texture
require the following offline process. The surface is an educational estimate.
It uses one mirrored hemisphere and approximate labels transferred from the
project's atlas. The vessel paths, material grain and cerebellar bands are
illustrative. See [notices and data sources](../ASSETS-LICENSE.md) for credit
and licence terms.

1. Use the committed `src/assets/brain-mesh.bin` as the base. Its preparation,
   the Allen annotation volume and the structure graph are documented in
   [tools/README.md](../tools/README.md).
2. Extract `WM.nii` and `GM.nii` from the
   [Colin27 2008 fuzzy NIfTI archive](https://packages.bic.mni.mcgill.ca/mni-models/colin27/mni_colin27_2008_fuzzy_nifti.zip).
3. In an isolated environment use the packages listed below. Node reads the
   base with the app's own CGBM decoder. Run the surface bake before the vessel
   bake, then rebuild the application and rerun its tests.

```sh
OPENBLAS_NUM_THREADS=1 python3 demo/bake_colin27.py \
  --wm /path/to/WM.nii --gm /path/to/GM.nii \
  --allen /path/to/annotation_full.nii.gz --ontology /path/to/16.json
python3 demo/bake_filaments.py
python3 build.py
node --test 'tests/*.test.mjs'
```

The reference run used Python 3.12, Node 24, numpy 2.3.5, scipy 1.17.0,
scikit-image 0.26.0, nibabel 5.5.0, fast_simplification 0.2.0, meshoptimizer
0.2.30a0, pymeshlab 2025.7.post1, embreex 4.4.0.post1 and libigl 2.6.3. The
runtime and normal builds do not use these scientific packages.

### Reference SHA-256 values

```text
3ede0660d140627cbfaff800c002fcf9c69d49a403fb643ed12ed30f9691c4c9  WM.nii
7c0fba59f028fe36d21279306231da1bdeda0cf2aaa49a5d72d39f0eaffa1ad3  GM.nii
a071e78637a361f1f77dac260dc137de742d8534116b5feed9e4983a1c9deebe  brain-mesh.bin
5bc4d67a6de70da9eaaf4c62472ab5e9ab4472ad73e8067fbcf213ce483bad51  colin27.bin
c300c5044538724a8c25ca2eabb6605f1db492b09783a8f7ce2d9907c9a58828  filaments.bin
```
