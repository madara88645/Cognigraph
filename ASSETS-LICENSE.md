# Third-party data in the anatomical brain mesh

The code in this repository is covered by its own licence. These notices cover both editions of the anatomical model.

- `src/assets/brain-mesh.bin`: the compact model produced by `tools/bake_brain.py`.
- `src/assets/colin27.bin` and `src/assets/filaments.bin` contain the detailed model and illustrative vessel paths produced by the scripts in `demo/`.
- `dist/brain-mesh.js`: the model selected by `build.py`, encoded in base64 with these notices.

The asset is a set of triangle meshes (cortex, deep structures, cerebellum, brainstem). We derived them from the datasets below. The atlas volumes themselves are **not** in this repository.

## 1. Allen Human Reference Atlas – 3D, 2020

Used for the cortex and its 13 region labels, the thalamus, hypothalamus, amygdala, hippocampus, striatum, globus pallidus, subthalamic nucleus, nucleus accumbens, substantia nigra, corpus callosum, insula, cerebellum and brainstem.

- **Title:** Allen Human Reference Atlas – 3D, 2020, version 1.0.0 (annotation volume and structure ontology).
- **Copyright:** © 2019 Allen Institute for Brain Science.
- **Citation:** Song-Lin Ding, Joshua J. Royall, Susan M. Sunkin, Benjamin A.C. Facer, Phil Lesnar, Amy Bernard, Lydia Ng, Ed S. Lein (2020). "Allen Human Reference Atlas – 3D, 2020," RRID:SCR_017764, version 1.0.0.
- **Ontology:** Ding S-L, et al. (2016). Comprehensive cellular-resolution atlas of the adult human brain. *J Comp Neurol* 524(16):3127–3481. doi:10.1002/cne.24080.
- **Source:** http://download.alleninstitute.org/informatics-archive/allen_human_reference_atlas_3d_2020/version_1/
- **Licence:** Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/. The atlas README (Terms of Use) says: "These materials are now provided under the Attribution International 4.0 (CC BY 4.0) license as of Sept. 1, 2022, which is available at https://creativecommons.org/licenses/by/4.0/."

## 2. MASSP 2.0 Lifespan Probabilistic Atlas

Used for the ventral tegmental area and the raphe nuclei.

- **Citation** (as given on the dataset page): Bazin, P.L.E.A.; Forstmann, B.U.; Alkemade, Anneke; Miletic, Steven (2024). MASSP 2.0 Lifespan Probabilistic Atlas. University of Amsterdam / Amsterdam University of Applied Sciences. Dataset. https://doi.org/10.21942/uva.27291579.v2
- **Licence:** Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/.

## 3. MNI ICBM 2009b template space

Both atlases are drawn in the MNI ICBM 2009b Nonlinear Symmetric template space. **The outer shape of the cortex is derived from that template's T1-weighted image** (`mni_icbm152_t1_tal_nlin_sym_09b_hires.nii`, from `mni_icbm152_nlin_sym_09b_nifti.zip`, https://www.bic.mni.mcgill.ca/~vfonov/icbm/2009/): the grey-matter / CSF boundary of the T1 gives the open sulci that the binary label volumes cannot. The image itself is not shipped; only the derived surface (vertex positions) is. The Allen labels still decide which part is cerebrum and which region each vertex belongs to.

The archive's own `COPYING` file reads:

> Copyright (C) 1993-2004 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University. Permission to use, copy, modify, and distribute this software and its documentation for any purpose and without fee is hereby granted, provided that the above copyright notice appear in all copies. The authors and McGill University make no representations about the suitability of this software for any purpose. It is provided "as is" without express or implied warranty. The authors are not responsible for any data loss, equipment damage, property loss, or injury to subjects or patients resulting from the use or misuse of this software package.

The Allen atlas README carries only the template's copyright line, with a pointer to the BIC website (http://www.bic.mni.mcgill.ca/ServicesAtlases/ICBM152NLin2009):

> Copyright © 1993–2004 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University

The permission text for the MNI ICBM 2009 templates, as TemplateFlow publishes it (https://github.com/templateflow/tpl-MNI152NLin2009cAsym/blob/master/LICENSE; that file accompanies the 2009c asymmetric template, and the 2009b symmetric template carries the same copyright holder and years), is reproduced here so it appears with the derived data:

> Copyright (C) 1993-2004 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University. Permission to use, copy, modify, and distribute this software and its documentation for any purpose and without fee is hereby granted, provided that the above copyright notice appear in all copies. The authors and McGill University make no representations about the suitability of this software for any purpose. It is provided "as is" without express or implied warranty. The authors are not responsible for any data loss, equipment damage, property loss, or injury to subjects or patients resulting from the use or misuse of this software package.

## Changes made (CC BY 4.0 §3(a)(1)(B))

The meshes are **modified** from the original label volumes:

- **Surface extraction.** Label sets were turned into surfaces (Gaussian blur, then marching cubes), smoothed (Taubin), decimated and re-scaled into the app's frame. The cortex is instead the iso-surface of a field built from the MNI ICBM 2009b T1 template (grey matter brighter than a threshold, sulci carved where the T1 black top-hat marks sulcal CSF), restricted to the Allen cerebrum labels.
- **One hemisphere, mirrored.** Only the left hemisphere is meshed. The right side is drawn as its mirror image; the Allen volume is mirror-symmetric.
- **Region labels.** Allen cortical labels were grouped into the app's 13 teaching regions.
- **Approximations.** Some regions are not in the Allen ontology and are approximated with coordinate rules: V4 (whole occipital fusiform gyrus), MT/V5 (a 16 mm disc around MNI (−45, −70, 2)), FFA (a 15 mm disc on the temporal fusiform gyrus around (−40, −54, −18)), A1 (Heschl's gyrus plus its superior temporal lip) and Wernicke's area (planum temporale plus the posterior superior temporal gyrus), V1 (occipital pole plus the calcarine banks of the cuneus and lingual gyrus). See `tools/bake_brain.py`.
- **Not from an atlas.** The **locus coeruleus** is a small hand-placed ellipsoid at about MNI (−5, −38, −25). Neither source has a label for it.

## No warranty, no endorsement

The datasets are provided "as is", without warranties of any kind. Neither the Allen Institute nor the MASSP authors nor McGill University endorse CogniGraph. This is an educational visualisation, not a clinical or research tool.

## Cinematic surface used in the default build

The default build uses a cortex estimated from the 0.5 mm white and grey matter
fractions of Colin27 2008. One hemisphere is expanded, simplified and mirrored.
The region labels are transferred in template space from the compact brain above.
The same Allen and MASSP structure meshes, coordinate frame and approximations
apply to both builds. The surface vessels are generated illustrations. Their
routes and colours, the lighting visibility and the cerebellar grooves serve
visualisation only. They carry no measured vascular information.

- Source and licence: https://www.bic.mni.mcgill.ca/ServicesAtlases/Colin27Highres
- Input: https://packages.bic.mni.mcgill.ca/mni-models/colin27/mni_colin27_2008_fuzzy_nifti.zip
- Holmes CJ, Hoge R, Collins L, Woods R, Toga AW, Evans AC (1998).
  Enhancement of MR images using registration for signal averaging.
  Journal of Computer Assisted Tomography 22(2), 324-333.

Copyright (C) 1993-2009 Louis Collins, McConnell Brain Imaging Centre, Montreal
Neurological Institute, McGill University. Permission to use, copy, modify, and
distribute this software and its documentation for any purpose and without fee
is hereby granted, provided that the above copyright notice appear in all copies.
The authors and McGill University make no representations about the suitability
of this software for any purpose. It is provided "as is" without express or
implied warranty. The authors are not responsible for any data loss, equipment
damage, property loss, or injury to subjects or patients resulting from the use
or misuse of this software package.
