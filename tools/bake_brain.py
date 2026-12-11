#!/usr/bin/env python3
"""Bake CogniGraph's anatomical brain mesh from open atlases (OFFLINE tool, not part of build.py).

Inputs (not committed; see tools/README.md for where to download them):
  --allen      annotation_full.nii.gz   Allen Human Reference Atlas - 3D, 2020 (CC BY 4.0)
  --ontology   16.json                  Allen structure graph 16 (names / hierarchy)
  --massp      ahead-massp2_avg-bestlabel_decade-18to80.nii.gz   MASSP 2.0 (CC BY 4.0), for VTA + raphe
  --t1         mni_icbm152_t1_tal_nlin_sym_09b_hires.nii   MNI ICBM 152 2009b symmetric T1 (optional; same 0.5 mm
               grid as the Allen volume). With it the CORTEX surface comes from the T1 instead of the label mask:
               the label mask closes most sulci (the two grey-matter banks touch), the T1 shows the CSF between them.
               Shipped recipe: --t1 ... --t1-level 50 --tophat-r 3 --tophat-t 2 --field-sigma 0.9
               --cleft-gain 0.6 --cleft-min 0.9 --cleft-max 1.8 --cleft-pit 400 --cleft-slot 8
               --pit-r 3.5 --pit-ext 10 --pit-depth 8 --label-min-share 0.15
               --drop-olfactory --t1-post 4 --cb-close 1.5 --cb-verts 8000 --cb-sigma 1.2 --cb-smooth 10
               --cb-post 6 --stem-cap   (tools/README.md has the full command)
Output:
  --out        src/assets/brain-mesh.bin   (build.py wraps it as dist/brain-mesh.js)

Dependencies (offline only): numpy, scipy, scikit-image, nibabel, fast_simplification, meshoptimizer.

What it does
  * Cortex: ONE hemisphere (the subject's LEFT). The Allen volume is exactly mirror-symmetric about
    x = 0, so the right hemisphere is the same surface mirrored at runtime (scale.x = -1); only the
    labels differ (Broca / Wernicke are left-only, the client drops them on the right).
    Mask = every forebrain label more than --fissure mm (default 0.75) left of the midline (the
    gap hides the corpus callosum seam on top), holes filled -> Gaussian blur -> marching cubes ->
    largest connected piece -> Taubin smoothing -> quadric decimation.
  * Per vertex: the app's cortical region (nearest gyral voxel, mapped through APP_MAP plus the
    coordinate rules for wernicke / v1 / v4 / mt_v5 / ffa), sulcal depth (position vs a heavily
    smoothed copy, along the smoothed normal), mean curvature, and the geodesic distance to the
    region border (the shader cuts the selection edge on it).
  * Structures: one mesh per app region (paired ones: left side only, mirrored at runtime), plus
    the brainstem as context. VTA and raphe come from MASSP 2.0; the locus coeruleus is a
    PROCEDURAL marker (no permissively licensed LC atlas was found).
  * Frame: MNI RAS mm -> app frame (+x = subject's LEFT, +y = superior, +z = anterior), scaled and
    centred to the procedural brain's proportions so the camera, overlays and ground keep working.

Container format (little endian), decoded by src/brain/meshcodec.js:
  'CGBM' | u32 version | u32 jsonLength | JSON (utf-8, space-padded to 4) | blob
  JSON.meshes[i] = {name, region, kind, mirror, nv, nt, qmin[3], qstep[3], pos:[off,len], idx:[off,len],
                    attrs:{label|border|depth|curv:[off,len]}}
  pos   : x / y / z quantised to --qbits (default 14) over the mesh's box, each axis as zigzag-delta LEB128 varints, planar (all x, all y, all z)
  idx   : per index, varint (highWater - index), vertices numbered in first-use order
  label : u8 raw (0 = none, k = CORTICAL[k-1]); border / depth / curv: u8, delta-coded mod 256
"""
import argparse, json, os, struct, sys, time

import numpy as np
import nibabel as nib
from scipy import ndimage
from scipy import sparse
from scipy.sparse import csgraph
from scipy.spatial import cKDTree
from skimage import measure
import fast_simplification
import meshoptimizer as mo

VERSION = 1

# The app's cortical ids, in the order of src/brain/parcellation.js CORTICAL_PATCHES.
CORTICAL = ['v1', 'v4', 'mt_v5', 'ffa', 'a1', 'wernicke', 'broca', 'm1', 'dlpfc', 'vmpfc_ofc', 'acc', 's1', 'ppc']
LEFT_ONLY = ['broca', 'wernicke']

# Allen structure acronym -> app cortical id (direct label matches)
APP_MAP = {
    'PrCG': 'm1', 'PCLr': 'm1',                       # precentral gyrus + rostral paracentral lobule (leg area)
    'PoCG': 's1', 'PCLc': 's1',                       # postcentral gyrus + caudal paracentral lobule
    'TTG': 'a1',                                      # Heschl's gyrus
    'IFGop': 'broca', 'IFGtr': 'broca',
    'PLT': 'wernicke',                                # + posterior STG by coordinate (below)
    'MFG': 'dlpfc',
    'ReG': 'vmpfc_ofc', 'MOrG': 'vmpfc_ofc', 'AOrG': 'vmpfc_ofc', 'POrG': 'vmpfc_ofc', 'LOrG': 'vmpfc_ofc',
    'CgGr': 'acc',
    'SPL': 'ppc', 'SMG': 'ppc', 'AnG': 'ppc',
    'OP': 'v1',                                       # + calcarine banks of cuneus / lingual (below)
    'FuGo': 'v4',                                     # occipital fusiform: ventral occipital stand-in for V4
}
# Coordinate rules (MNI mm, LEFT hemisphere, so x < 0)
WERNICKE_STG_Y = -28.0
# Heschl's gyrus lies on the superior temporal plane, inside the lateral fissure, so on an opaque
# surface it cannot be seen from outside. The lip of the STG next to it (within A1_LIP_MM of a TTG
# voxel, in front of the Wernicke cut) is added to a1 so the region can be seen and clicked.
A1_LIP_MM = 9.0            # STG vertices behind this y join the planum temporale as Wernicke
CALCARINE_MM = 5.0                # Cun / LiG vertices this close to the other one (and y < -62) are V1
CALCARINE_Y = -62.0
MT_CENTRE, MT_RADIUS = (-45.0, -70.0, 2.0), 16.0          # hMT+ (Dumoulin 2000, ~ +-44 -67 0 Talairach)
MT_LABELS = ['IOG', 'MTG', 'ITG', 'SOG']
FFA_CENTRE, FFA_RADIUS = (-40.0, -54.0, -18.0), 15.0      # mid-fusiform face area
FFA_LABELS = ['FuGt']

# Structures: app id -> (Allen acronyms, paired?, target vertices for ONE side)
STRUCTURES = [
    ('thalamus',          ['THM', 'ANC', 'LD', 'MD', 'Re', 'LP', 'Pul', 'VA', 'VL', 'VPL', 'VPM', 'DLG', 'MG', 'CM', 'Pf', 'MiN'], True, 2200),
    ('hypothalamus',      ['HTH', 'HTHpo', 'HTHso', 'HTHtub', 'HTHma'], False, 900),
    ('amygdala',          ['AMY', 'AAA', 'CEN', 'La', 'BL', 'BM', 'CoA', 'CoP', 'Me', 'AHA'], True, 1100),
    ('hippocampus',       ['HiH', 'HiB', 'HiT'], True, 1800),
    ('striatum',          ['CaH', 'CaB', 'CaT', 'Pu', 'PuPV'], True, 3200),
    ('globus_pallidus',   ['GPe', 'GPi'], True, 700),
    ('stn',               ['STH'], True, 300),
    ('nucleus_accumbens', ['NAC'], True, 450),
    ('substantia_nigra',  ['SN'], True, 500),
    ('corpus_callosum',   ['cc'], False, 3000),
    ('insula',            ['SIG', 'LIG', 'LI'], True, 1800),
]
# MASSP 2.0 labels (bestlabel volume): 23 = VTA left, 58 = dorsal raphe, 59 = median raphe
MASSP_VTA_LEFT = [23]
MASSP_RAPHE = [58, 59]
# Locus coeruleus marker: MNI centre (left) and semi-axes in mm (exaggerated to stay visible)
LC_CENTRE, LC_AXES = (-5.0, -38.0, -25.0), (2.2, 2.6, 7.0)

CEREBELLUM_ACR = ['CBV', 'CBPV', 'CBL', 'CbDN']
BRAINSTEM_ROOTS = ['M', 'H']          # midbrain + hindbrain, minus cerebellum and ventricles
VENTRICLE_ACR = ['3V', '4V', 'Aq', 'cec', 'aLV', 'bLV', 'pLV', 'iLV', 'xLV']

# Target size of the procedural brain the rest of the app was tuned for (world units)
APP_LENGTH = 2.30                     # front-to-back length of the cerebrum
APP_TOP = 0.80                        # y of the vertex (top of the cerebrum)


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# ------------------------------------------------------------------------------- ontology
def load_ontology(path):
    g = json.load(open(path))
    by_acr, parent, acr_of = {}, {}, {}

    def walk(n, par):
        by_acr[n['acronym']] = n['id']; acr_of[n['id']] = n['acronym']; parent[n['id']] = par
        for c in n.get('children', []):
            walk(c, n['id'])
    for r in g['msg']:
        walk(r, None)
    return by_acr, parent, acr_of


def descendants_in(ids_present, root_id, parent):
    out = []
    for i in ids_present:
        p = i
        while p is not None:
            if p == root_id:
                out.append(i); break
            p = parent.get(p)
    return out


# --------------------------------------------------------------------------- mesh helpers
def adjacency(nv, f):
    i = np.concatenate([f[:, 0], f[:, 1], f[:, 2], f[:, 1], f[:, 2], f[:, 0]])
    j = np.concatenate([f[:, 1], f[:, 2], f[:, 0], f[:, 0], f[:, 1], f[:, 2]])
    A = sparse.coo_matrix((np.ones(len(i)), (i, j)), shape=(nv, nv)).tocsr()
    A.data[:] = 1
    return A


def smoother(nv, f):
    A = adjacency(nv, f)
    d = np.asarray(A.sum(axis=1)).ravel(); d[d == 0] = 1
    return sparse.diags(1.0 / d) @ A


def normals(v, f):
    n = np.zeros_like(v)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    l = np.linalg.norm(n, axis=1, keepdims=True); l[l == 0] = 1
    return n / l


def taubin(v, f, it, lam=0.5, mu=-0.53):
    P = smoother(len(v), f)
    for _ in range(it):
        v = v + lam * (P @ v - v)
        v = v + mu * (P @ v - v)
    return v


def largest_component(v, f):
    n, lab = csgraph.connected_components(adjacency(len(v), f), directed=False)
    if n <= 1:
        return v, f, 1
    keep = np.argmax(np.bincount(lab))
    vm = lab == keep
    remap = -np.ones(len(v), np.int64); remap[vm] = np.arange(vm.sum())
    fk = f[vm[f[:, 0]]]
    return v[vm], remap[fk], n


def drop_unused(v, f, *attrs):
    used = np.zeros(len(v), bool); used[f.ravel()] = True
    remap = -np.ones(len(v), np.int64); remap[used] = np.arange(used.sum())
    return (v[used], remap[f]) + tuple(a[used] for a in attrs)


def decimate(v, f, target):
    if len(v) <= target:
        return v, f
    v2, f2 = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_reduction=1 - target / len(v))
    return v2.astype(np.float64), f2.astype(np.int64)


def outward(v, f):
    """Make the winding counter-clockwise seen from outside (three.js front faces)."""
    n = normals(v, f)
    if np.mean(np.einsum('ij,ij->i', n, v - v.mean(axis=0))) < 0:
        f = f[:, [0, 2, 1]]
    return f


def nonmanifold_edges(f):
    e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), axis=1)
    _, c = np.unique(e, axis=0, return_counts=True)
    return int((c > 2).sum()), int((c == 1).sum())


# ------------------------------------------------------------------------------- volumes
class Vol:
    def __init__(self, path):
        img = nib.load(path)
        self.A = np.asarray(img.dataobj).astype(np.int64)
        self.aff = img.affine

    def vox2mm(self, ijk):
        return ijk @ self.aff[:3, :3].T + self.aff[:3, 3]

    def mm2vox(self, xyz):
        inv = np.linalg.inv(self.aff)
        return xyz @ inv[:3, :3].T + inv[:3, 3]


def surface_from_mask(vol, mask, sigma, level, smooth_it, target, keep_largest=True, pad=3, post_smooth=2):
    """Gaussian-blurred binary mask -> marching cubes (cropped) -> MNI mm mesh."""
    idx = np.argwhere(mask)
    lo = np.maximum(idx.min(0) - pad - int(3 * sigma) - 1, 0)
    hi = np.minimum(idx.max(0) + pad + int(3 * sigma) + 2, mask.shape)
    sub = mask[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]].astype(np.float32)
    sub = np.pad(sub, 2)
    if sigma > 0:
        sub = ndimage.gaussian_filter(sub, sigma)
    vv, ff, _, _ = measure.marching_cubes(sub, level)
    vv = vv - 2 + lo
    v = vol.vox2mm(vv)
    f = ff.astype(np.int64)
    pieces = 1
    if keep_largest:
        v, f, pieces = largest_component(v, f)
    if smooth_it:
        v = taubin(v, f, smooth_it)
    v, f = decimate(v, f, target)
    v, f = drop_unused(v, f)
    if keep_largest:
        v, f, _ = largest_component(v, f)
    if post_smooth:
        v = taubin(v, f, post_smooth)          # takes the facets the decimation leaves off
    f = outward(v, f)
    return v, f, pieces


def narrow_sulci(F, vs, K, args, L, Lp=None, frame=None):
    """Grow the carved solid back into each sulcus until only a narrow cleft is left.

    The T1 / top-hat field opens the sulci as wide channels (the template's sulcal CSF is blurred
    over 4 to 6 mm). Inside the hull (the solid closed by --cleft-r mm), every sulcal voxel knows
    its distance D to the nearest bank and, through a local maximum, the half-width M of the
    channel it sits in. The banks are moved towards the middle until a half-gap
    g = clip(--cleft-gain * M, --cleft-min, --cleft-max) is left, so a cleft keeps its depth and
    its course, wide channels narrow the most, and narrow ones stay as they are. Distances in mm."""
    S = F > 0
    R = args.cleft_r
    dout = ndimage.distance_transform_edt(~S).astype(np.float32) * vs     # mm to the nearest bank
    dil = dout <= R
    # pad with outside: the EDT does not count the array border as background, so without the pad
    # everything near the crop's edge (the midline side is only a few mm away) would join the hull
    dd = ndimage.distance_transform_edt(np.pad(dil, 1))[1:-1, 1:-1, 1:-1]
    hull = S | (dd.astype(np.float32) * vs >= R - 0.5 * vs)
    del dd
    del dil
    V = hull & ~S
    w = 2 * int(np.ceil(R / vs)) + 1
    M = ndimage.maximum_filter(np.where(V, dout, 0).astype(np.float32), size=w)
    M = ndimage.gaussian_filter(M, 0.5 * R / vs)    # the cube maximum is blocky: without this the banks terrace
    g = np.clip(args.cleft_gain * M, args.cleft_min, args.cleft_max)
    grow = (K * (M - g - dout)).astype(np.float32)
    grow = np.minimum(grow, L)
    out = np.where(V, np.maximum(F, grow), F).astype(np.float32)
    nslot = 0
    if args.cleft_slot > 0:
        # short openings: where the template's averaged sulcus surfaces only for a few mm (a slot
        # or pockmark in the middle of a gyrus, often over a channel that runs on under the
        # surface), the opening reads as a hole punched through the tissue. Close every opening
        # shorter than cleft_slot mm down to 3 mm below the hull; the channel under it stays hidden.
        gap = V & (out <= 0)
        ext = ~hull
        mouth = gap & ndimage.binary_dilation(ext, structure=np.ones((3, 3, 3), bool))
        lab, n = ndimage.label(mouth, structure=np.ones((3, 3, 3), bool))
        if n:
            short = np.zeros(n + 1, bool)
            for k, sl_ in enumerate(ndimage.find_objects(lab), 1):
                ext_mm = max(s.stop - s.start for s in sl_) * vs
                short[k] = ext_mm < args.cleft_slot
            nslot = int(short.sum())
            dext = ndimage.distance_transform_edt(hull).astype(np.float32) * vs
            _, ind = ndimage.distance_transform_edt(~mouth, return_indices=True)
            near = lab[ind[0], ind[1], ind[2]]
            del ind
            close = gap & (dext < 3.0) & short[near]
            out[close] = np.maximum(out[close], np.minimum(2.0 * K, L[close]))
            del near, close, dext
        del lab, mouth, gap
    nfill = 0
    if args.cleft_pit > 0:
        # what is left of a sulcus as a short, separate slot or pit (the template's averaged sulci
        # come and go) reads as a pockmark or a tunnel: fill every gap piece smaller than cleft_pit mm^3
        gap = V & (out <= 0)
        lab, n = ndimage.label(gap, structure=np.ones((3, 3, 3), bool))
        if n:
            size = np.bincount(lab.ravel())
            small = size * vs ** 3 < args.cleft_pit
            small[0] = False
            fill = small[lab]
            nfill = int(small.sum())
            out[fill] = np.maximum(out[fill], np.minimum(2.0 * K, L[fill]))
            del fill
        del lab
    npit = 0
    if args.pit_r > 0:
        # isolated round pits: a dimple in a gyral crown that is not part of any cleft. Close the
        # solid with a ball of radius pit_r mm; near the hull, a piece of what that closing adds that
        # is shorter than pit_ext mm in every direction is a pit on its own (a cleft, closed the
        # same way, joins the whole sulcal network and stays open). Fill those pieces only.
        S2 = out > 0
        p = int(np.ceil(args.pit_r / vs)) + 2
        dil = np.pad(ndimage.distance_transform_edt(~S2) * vs <= args.pit_r, p)
        clo = (ndimage.distance_transform_edt(dil) * vs > args.pit_r)[p:-p, p:-p, p:-p]
        del dil
        dext = ndimage.distance_transform_edt(hull).astype(np.float32) * vs
        add = clo & ~S2 & hull & (dext < args.pit_depth)
        del clo
        lab, n = ndimage.label(add, structure=np.ones((3, 3, 3), bool))
        # The Allen hemisphere mask has the same dimples (it is what keeps them open: the surface may
        # not leave it by more than --t1-dilate mm), so a pit is filled up to the bounds WITHOUT that
        # term (Lp: midline gap, cerebellum / brainstem side), never past them.
        B = L if Lp is None else Lp
        pits = []
        for k, sl_ in enumerate(ndimage.find_objects(lab), 1):
            ext_mm = max(s.stop - s.start for s in sl_) * vs
            if ext_mm < args.pit_ext:
                m = lab[sl_] == k
                if m.sum() * vs ** 3 < 2.0:
                    continue        # specks: nothing to see
                o = out[sl_]
                o[m] = np.maximum(o[m], np.minimum(2.0 * K, B[sl_][m]))
                c = [float(s.start + (s.stop - s.start) / 2) for s in sl_]
                pits.append((c, round(ext_mm, 1), round(float(m.sum()) * vs ** 3, 1)))
        npit = len(pits)
        for c, e, vol_ in pits:
            mm = frame[0].vox2mm(np.array([c]) + frame[1])[0] if frame else c
            log(f'    round pit at MNI {[round(float(x), 1) for x in mm]} mm: {e} mm across, {vol_} mm^3')
        del lab, add, dext
    log(f'  cleft: hull {int(hull.sum())} vox, sulcal {int(V.sum())}, filled {int((V & (grow > 0)).sum())}, slots closed {nslot}, pits filled {nfill}, round pits filled {npit}')
    return out


def surface_from_t1(vol, t1, hemi, core, other, args, t2=None):
    """Cortex from the template T1 (sub-voxel grey-matter / CSF boundary, so sulci stay open).

    Field (positive inside, in T1 intensity units) =
        max( min( T1_blurred - level,                    # grey matter brighter than sulcal CSF
                  K * (sd(hemi) + dilate),               # not more than `dilate` mm outside the Allen hemisphere
                  K * (d(other) - d(hemi)) / 2 ),        # nearer the cerebrum than to cerebellum / brainstem
             K * (sd(core) - erode) )                     # deep labels (white matter, nuclei, ventricles) stay solid
    where sd() is a signed distance in mm (positive inside). Marching cubes at 0."""
    K = args.t1_k
    idx = np.argwhere(hemi)
    pad = int(np.ceil(args.t1_dilate / 0.5)) + 6
    lo = np.maximum(idx.min(0) - pad, 0)
    hi = np.minimum(idx.max(0) + pad + 1, hemi.shape)
    sl = tuple(slice(a, b) for a, b in zip(lo, hi))
    vs = float(abs(vol.aff[0, 0]))
    I = t1[sl].astype(np.float32)
    if t2 is not None and args.t2_weight > 0:
        # sulcal CSF is bright on the T2: subtract its excess over grey matter so the banks part
        I = I - np.minimum(args.t2_weight * np.maximum(t2[sl].astype(np.float32) - args.t2_gm, 0), args.t2_cap)
    if args.t1_sigma > 0:
        I = ndimage.gaussian_filter(I, args.t1_sigma)
    h, c, o = hemi[sl], core[sl], other[sl]
    tophat = None
    if args.tophat_r > 0:
        # black top-hat: how much darker a voxel is than its grey-scale closing with a ball of
        # radius tophat_r mm. Narrow dark valleys (sulcal CSF) score high whatever the local
        # brightness of the template, so the sulci open without the dim regions falling apart.
        r = int(round(args.tophat_r / vs))
        g = np.mgrid[-r:r + 1, -r:r + 1, -r:r + 1]
        ball = (g ** 2).sum(0) <= r * r + 0.5
        tophat = ndimage.grey_closing(I, footprint=ball) - I

    def sd(m):
        return (ndimage.distance_transform_edt(m) - ndimage.distance_transform_edt(~m)) * vs
    dh = ndimage.distance_transform_edt(~h) * vs
    do = ndimage.distance_transform_edt(~o) * vs if o.any() else np.full(h.shape, 1e3)
    xi = np.arange(lo[0], hi[0], dtype=float)
    xmm = vol.aff[0, 0] * xi + vol.aff[0, 3]
    # the bounds that do not come from the T1: within `dilate` mm of the Allen hemisphere, nearer the
    # cerebrum than cerebellum / brainstem, and the midline gap stays where it was
    L = np.minimum(K * (sd(h) + args.t1_dilate), K * (do - dh) / 2)
    L = np.minimum(L, K * (-args.fissure - xmm)[:, None, None]).astype(np.float32)
    Lp = np.minimum(K * (do - dh) / 2, K * (-args.fissure - xmm)[:, None, None]).astype(np.float32) if args.pit_r > 0 else None
    F = np.minimum(I - args.t1_level, L)
    if tophat is not None:
        F = np.minimum(F, args.tophat_gain * (args.tophat_t - tophat))
        del tophat
    F = np.maximum(F, K * (sd(c) - args.t1_erode)).astype(np.float32)
    if args.cleft_gain > 0:
        F = narrow_sulci(F, vs, K, args, L, Lp, frame=(vol, lo))   # the clefts grow back only inside the same bounds
    del L, Lp
    if args.field_sigma > 0:
        F = ndimage.gaussian_filter(F, args.field_sigma)   # melts slivers and rounds the cut lips
    F = np.pad(F, 2, constant_values=-100)
    vv, ff, _, _ = measure.marching_cubes(F, 0.0)
    vv = vv - 2 + lo
    v = vol.vox2mm(vv)
    f = ff.astype(np.int64)
    v, f, pieces = largest_component(v, f)
    log(f'  t1 marching cubes: {len(v)} verts, {pieces} pieces')
    if args.cortex_taubin:
        v = taubin(v, f, args.cortex_taubin)
    v, f = decimate(v, f, args.cortex_verts)
    v, f = drop_unused(v, f)
    v, f, _ = largest_component(v, f)
    if args.t1_post:
        v = taubin(v, f, args.t1_post)
    f = outward(v, f)
    inside = np.zeros(hemi.shape, bool)
    inside[sl] = F[2:-2, 2:-2, 2:-2] > 0
    inside = ndimage.binary_fill_holes(inside)
    return v, f, pieces, inside


def cerebellum_from_t1(vol, t1, mask, args):
    """Cerebellum with its major fissures as real grooves.

    The template T1 shows the major cerebellar fissures as thin dark lines a few mm in (single
    folia, ~1 mm, are averaged away; at the surface the lines fade into the partial-volume rim).
    The surface is the closed label mask, cut where the T1 black top-hat (radius --cb-groove-r mm,
    carried out from --cb-groove-proj mm deep) exceeds --cb-groove-t, never deeper than
    --cb-groove-depth mm, so the grooves stay shallow and the body stays one piece. In mask mode
    (--cb-groove-min) specks are dropped and the cut is widened by --cb-groove-halfw mm; --cb-open
    removes the thin ridges left between close grooves; then the field is blurred by --field-sigma
    voxels so the grooves have rounded lips. The fine folia are shaded in the app (scene.js)."""
    K = args.t1_k
    vs = float(abs(vol.aff[0, 0]))
    idx = np.argwhere(mask)
    lo = np.maximum(idx.min(0) - 8, 0)
    hi = np.minimum(idx.max(0) + 9, mask.shape)
    sl = tuple(slice(a, b) for a, b in zip(lo, hi))
    m = mask[sl]
    I = t1[sl].astype(np.float32)
    r = int(round(args.cb_groove_r / vs))
    g = np.mgrid[-r:r + 1, -r:r + 1, -r:r + 1]
    ball = (g ** 2).sum(0) <= r * r + 0.5
    th = ndimage.grey_closing(I, footprint=ball) - I
    sd = (ndimage.distance_transform_edt(m) - ndimage.distance_transform_edt(~m)) * vs
    sd = ndimage.gaussian_filter(sd.astype(np.float32), 1.0)
    if args.cb_groove_proj > 0:
        # at the surface the fissures fade into the partial-volume rim; a few mm in they are clear.
        # Each voxel of the outer shell takes the top-hat of the nearest point --cb-groove-proj mm
        # deep (the fissures run roughly along the radius, so this carries them out to the surface)
        inner = sd > args.cb_groove_proj
        _, ind = ndimage.distance_transform_edt(~inner, return_indices=True)
        thp = ndimage.maximum_filter(th, size=3)[ind[0], ind[1], ind[2]]
        del ind
        th = np.where(inner, th, np.maximum(th, thp))
        th = ndimage.gaussian_filter(th, args.cb_groove_smooth)   # continuous grooves, rounded lips
    if args.cb_groove_min > 0:
        # as a mask: drop groove specks (they read as pits) and close tiny gaps between grooves
        # (the ridges left between them read as nubs), then carve by distance to the mask
        cut = (th > args.cb_groove_t) & (sd < args.cb_groove_depth + 1.0)
        cut = ndimage.binary_closing(cut, structure=ndimage.generate_binary_structure(3, 1))
        lab, n = ndimage.label(cut, structure=np.ones((3, 3, 3), bool))
        if n:
            size = np.bincount(lab.ravel()); keep = size >= args.cb_groove_min; keep[0] = False
            cut = keep[lab]
        del lab
        dcut = ndimage.distance_transform_edt(~cut).astype(np.float32) * vs
        G = K * (dcut - args.cb_groove_halfw)
        F = np.minimum(K * sd, G)
        del dcut, G, cut
    else:
        F = np.minimum(K * sd, args.cb_groove_gain * (args.cb_groove_t - th))
    F = np.maximum(F, K * (sd - args.cb_groove_depth)).astype(np.float32)
    if args.cb_open > 0:
        # thin ridges left between two close grooves stand up as slug-like nubs: a grey-scale
        # opening of the field removes anything solid narrower than about 2 x cb_open mm
        r = int(round(args.cb_open / vs))
        g = np.mgrid[-r:r + 1, -r:r + 1, -r:r + 1]
        F = ndimage.grey_opening(F, footprint=(g ** 2).sum(0) <= r * r + 0.5).astype(np.float32)
    if args.field_sigma > 0:
        F = ndimage.gaussian_filter(F, args.field_sigma)
    F = np.pad(F, 2, constant_values=-100)
    vv, ff, _, _ = measure.marching_cubes(F, 0.0)
    v = vol.vox2mm(vv - 2 + lo)
    f = ff.astype(np.int64)
    v, f, pieces = largest_component(v, f)
    v = taubin(v, f, 4)
    v, f = decimate(v, f, int(args.cb_verts * args.struct_scale))
    v, f = drop_unused(v, f)
    v, f, _ = largest_component(v, f)
    v = taubin(v, f, args.cb_post)
    f = outward(v, f)
    nm, opn = nonmanifold_edges(f)
    log(f'  cerebellum from T1: {len(v)} verts, {pieces} mc pieces, non-manifold {nm}, open {opn}')
    return v, f


def ellipsoid(centre, axes, subdiv=2):
    """Icosphere scaled to an ellipsoid (MNI mm)."""
    t = (1 + 5 ** 0.5) / 2
    v = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
         (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6),
         (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    v = [np.array(p, float) / np.linalg.norm(p) for p in v]
    for _ in range(subdiv):
        cache, nf = {}, []

        def mid(a, b):
            k = (min(a, b), max(a, b))
            if k not in cache:
                m = v[a] + v[b]; v.append(m / np.linalg.norm(m)); cache[k] = len(v) - 1
            return cache[k]
        for a, b, c in f:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            nf += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        f = nf
    V = np.array(v) * np.array(axes) + np.array(centre)
    F = np.array(f, np.int64)
    return V, outward(V, F)


# ---------------------------------------------------------------------- cortex attributes
def sulcal_depth_and_curv(v, f, passes=60):
    P = smoother(len(v), f)
    n = normals(v, f)
    s = v.copy()
    for _ in range(passes):
        s = 0.5 * s + 0.5 * (P @ s)
    ns = normals(s, f)
    depth = np.einsum('ij,ij->i', s - v, ns)          # + inside a sulcus
    for _ in range(2):
        depth = P @ depth
    lo, hi = np.percentile(depth, [6, 94])
    crown = 1 - np.clip((depth - lo) / (hi - lo), 0, 1)   # 1 = gyral crown, 0 = sulcal floor
    curv = np.einsum('ij,ij->i', v - P @ v, n)          # + convex ridge
    for _ in range(3):
        curv = P @ curv
    lo, hi = np.percentile(curv, [2, 98])
    convex = np.clip((curv - lo) / (hi - lo), 0, 1)
    return crown, convex


def clean_labels(lab, f, passes=3, min_island=40, min_share=0.0):
    """Majority filter over the 1-ring, then fold islands smaller than min_island into their surroundings
    (and, with min_share > 0, labelled pieces smaller than that share of their label's whole patch)."""
    nv = len(lab)
    A = adjacency(nv, f)
    nlab = int(lab.max()) + 1
    for _ in range(passes):
        onehot = sparse.csr_matrix((np.ones(nv), (np.arange(nv), lab)), shape=(nv, nlab))
        votes = (A @ onehot).toarray() + 1.5 * onehot.toarray()
        lab = votes.argmax(1)
    for _ in range(3):
        r, c = A.nonzero()
        keep = lab[r] == lab[c]
        G = sparse.coo_matrix((np.ones(keep.sum()), (r[keep], c[keep])), shape=(nv, nv)).tocsr()
        ncomp, comp = csgraph.connected_components(G, directed=False)
        sizes = np.bincount(comp)
        small = sizes[comp] < min_island
        if min_share > 0:
            total = np.bincount(lab, minlength=nlab).astype(float)
            small |= (lab > 0) & (sizes[comp] < min_share * total[lab])
        if not small.any():
            break
        onehot = sparse.csr_matrix((np.ones(nv), (np.arange(nv), lab)), shape=(nv, nlab))
        votes = (A @ sparse.diags((~small).astype(float)) @ onehot).toarray()
        best = votes.argmax(1)
        has = votes.max(1) > 0
        lab = np.where(small & has, best, lab)
    return lab


def border_distance(v, f, lab):
    """Geodesic distance (mm, along mesh edges) from each vertex to the nearest region border."""
    r, c = adjacency(len(v), f).nonzero()
    w = np.linalg.norm(v[r] - v[c], axis=1)
    G = sparse.coo_matrix((w, (r, c)), shape=(len(v), len(v))).tocsr()
    bnd = np.unique(r[lab[r] != lab[c]])
    if len(bnd) == 0:
        return np.full(len(v), 1e9)
    d = csgraph.dijkstra(G, directed=False, indices=bnd, min_only=True, limit=20.0)
    return np.minimum(d, 1e9)


# ----------------------------------------------------------------------------- encoding
def varint(vals):
    out = bytearray()
    for x in vals.tolist():
        while True:
            b = x & 0x7F; x >>= 7
            if x:
                out.append(b | 0x80)
            else:
                out.append(b); break
    return bytes(out)


def zigzag(d):
    d = d.astype(np.int64)
    return np.where(d >= 0, 2 * d, -2 * d - 1)


def reorder(v, f, attrs):
    """Vertex-cache order for triangles, then vertices numbered in first-use order."""
    idx = f.astype(np.uint32).ravel().copy()
    out = np.zeros_like(idx)
    mo.optimize_vertex_cache(out, idx, len(idx), len(v))
    remap = np.zeros(len(v), np.uint32)
    n = mo.optimize_vertex_fetch_remap(remap, out, len(out), len(v))
    assert n == len(v)
    nf = remap[out].reshape(-1, 3).astype(np.int64)
    inv = np.zeros(len(v), np.int64); inv[remap] = np.arange(len(v))
    return v[inv], nf, {k: a[inv] for k, a in attrs.items()}


QBITS = 14


def encode_mesh(v, f, attrs, blob, meta):
    lo = v.min(0); hi = v.max(0)
    step = np.maximum(hi - lo, 1e-9) / float((1 << QBITS) - 1)
    q = np.round((v - lo) / step).astype(np.int64)
    pos = b''.join(varint(zigzag(np.diff(q[:, k], prepend=0))) for k in range(3))
    codes = []
    hw = 0
    for i in f.ravel().tolist():
        codes.append(hw - i)
        if i == hw:
            hw += 1
        elif i > hw:
            raise ValueError('vertices are not in first-use order')
    idx = varint(np.array(codes, np.int64))

    def put(b):
        off = len(blob); blob.extend(b)
        while len(blob) % 4:
            blob.append(0)
        return [off, len(b)]
    meta.update(nv=int(len(v)), nt=int(len(f)), qmin=[float(x) for x in lo], qstep=[float(x) for x in step])
    meta['pos'] = put(pos)
    meta['idx'] = put(idx)
    meta['attrs'] = {}
    for k, a in attrs.items():
        a = a.astype(np.uint8)
        if k != 'label':
            a = (np.diff(a.astype(np.int64), prepend=0) % 256).astype(np.uint8)
        meta['attrs'][k] = put(a.tobytes())
    return meta


# ------------------------------------------------------------------------------------ main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--allen', required=True)
    ap.add_argument('--ontology', required=True)
    ap.add_argument('--massp', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--stats', default=None, help='optional JSON with per-mesh statistics')
    ap.add_argument('--cortex-verts', type=int, default=60000)
    ap.add_argument('--cortex-sigma', type=float, default=0.65)
    ap.add_argument('--cortex-level', type=float, default=0.5)
    ap.add_argument('--cortex-taubin', type=int, default=6)
    ap.add_argument('--fissure', type=float, default=0.75, help='half-width (mm) of the midline gap cut out of the cortex')
    ap.add_argument('--t1', default=None, help='MNI ICBM 152 2009b sym T1 (0.5 mm); if given, the cortex is meshed from it')
    ap.add_argument('--t1-level', type=float, default=52.0, help='T1 iso level (GM ~59, WM ~76, sulcal CSF lower)')
    ap.add_argument('--t1-sigma', type=float, default=0.0, help='Gaussian pre-blur of the T1 (voxels)')
    ap.add_argument('--t1-dilate', type=float, default=1.0, help='mm the surface may lie outside the Allen hemisphere')
    ap.add_argument('--t1-erode', type=float, default=1.0, help='mm the deep-label core is eroded before it forces solid')
    ap.add_argument('--t2', default=None, help='MNI ICBM 152 2009b sym T2 (0.5 mm), optional: opens the sulci further')
    ap.add_argument('--t2-weight', type=float, default=0.5, help='T1 units removed per T2 unit above --t2-gm')
    ap.add_argument('--t2-gm', type=float, default=65.0, help='T2 intensity of grey matter (CSF is brighter)')
    ap.add_argument('--t2-cap', type=float, default=1e9, help='largest T1 drop the T2 term may cause')
    ap.add_argument('--tophat-r', type=float, default=0.0, help='mm; >0 carves sulci where the T1 black top-hat exceeds --tophat-t')
    ap.add_argument('--tophat-t', type=float, default=6.0)
    ap.add_argument('--tophat-gain', type=float, default=2.0)
    ap.add_argument('--field-sigma', type=float, default=0.0, help='Gaussian blur (voxels) of the final field')
    ap.add_argument('--cleft-gain', type=float, default=0.0, help='>0 narrows the carved sulci to clefts: half-gap kept = gain * channel half-width')
    ap.add_argument('--cleft-min', type=float, default=0.5, help='mm, smallest half-gap a narrowed cleft keeps')
    ap.add_argument('--cleft-max', type=float, default=1.25, help='mm, largest half-gap a narrowed cleft keeps')
    ap.add_argument('--cleft-pit', type=float, default=0.0, help='mm^3; gap pieces left smaller than this are filled (pockmarks, short slots)')
    ap.add_argument('--cleft-slot', type=float, default=0.0, help='mm; sulcal openings shorter than this are closed near the surface (slots, pockmarks)')
    ap.add_argument('--pit-r', type=float, default=0.0, help='mm; >0 fills isolated round pits narrower than 2 * pit-r (see narrow_sulci)')
    ap.add_argument('--pit-ext', type=float, default=8.0, help='mm; a pit is shorter than this in every direction')
    ap.add_argument('--pit-depth', type=float, default=4.0, help='mm; only pits within this depth of the hull are filled')
    ap.add_argument('--label-min-share', type=float, default=0.0, help='a detached piece of a cortical patch smaller than this share of the patch joins its surroundings')
    ap.add_argument('--cb-verts', type=int, default=14000, help='cerebellum vertex target')
    ap.add_argument('--cb-close', type=float, default=0.0, help='mm; closing radius of the cerebellum mask before meshing')
    ap.add_argument('--cb-groove-t', type=float, default=0.0, help='>0 (with --t1): cerebellar fissures cut where the T1 top-hat exceeds this')
    ap.add_argument('--cb-groove-r', type=float, default=1.5, help='mm, top-hat radius for the cerebellar fissures')
    ap.add_argument('--cb-groove-proj', type=float, default=0.0, help='mm; >0 carries the fissures seen this deep out to the surface')
    ap.add_argument('--cb-groove-smooth', type=float, default=0.8, help='voxels; blur of the projected top-hat')
    ap.add_argument('--cb-groove-min', type=int, default=0, help='>0: groove mask mode, groove pieces smaller than this many voxels dropped')
    ap.add_argument('--cb-groove-halfw', type=float, default=0.4, help='mm the groove mask is widened by on each side (mask mode)')
    ap.add_argument('--cb-open', type=float, default=0.0, help='mm; grey-scale opening of the cerebellum field (removes thin ridges between grooves)')
    ap.add_argument('--cb-post', type=int, default=2, help='Taubin passes on the cerebellum after decimation')
    ap.add_argument('--cb-groove-gain', type=float, default=2.0)
    ap.add_argument('--cb-sigma', type=float, default=0.6, help='voxels; blur of the cerebellum mask (no grooves: a smooth body)')
    ap.add_argument('--cb-smooth', type=int, default=4, help='Taubin passes on the cerebellum before decimation (no grooves)')
    ap.add_argument('--stem-cap', action='store_true', help='close the central canal in the brainstem mask (no pit at its cut end)')
    ap.add_argument('--cb-groove-depth', type=float, default=2.5, help='mm, deepest a cerebellar groove may cut')
    ap.add_argument('--drop-olfactory', action='store_true', help='leave the olfactory bulb and tract out of the cortex')
    ap.add_argument('--cleft-r', type=float, default=5.0, help='mm, closing radius of the hull the clefts are narrowed in')
    ap.add_argument('--t1-k', type=float, default=10.0, help='intensity units per mm for the distance terms')
    ap.add_argument('--t1-post', type=int, default=2, help='Taubin passes after decimation')
    ap.add_argument('--qbits', type=int, default=14, help='position quantisation bits')
    ap.add_argument('--struct-scale', type=float, default=1.0, help='multiplies every structure vertex target')
    args = ap.parse_args()
    global QBITS
    QBITS = args.qbits
    t0 = time.time()

    allen = Vol(args.allen)
    A = allen.A
    by_acr, parent, acr_of = load_ontology(args.ontology)
    present = [int(x) for x in np.unique(A) if x]
    ids = lambda acrs: [by_acr[a] for a in acrs if a in by_acr and by_acr[a] in present]

    # voxel x index of the midline (x = 0 mm)
    mid = int(round(-allen.aff[0, 3] / allen.aff[0, 0]))
    xs = np.arange(A.shape[0])
    xmm = allen.vox2mm(np.stack([xs, np.zeros_like(xs), np.zeros_like(xs)], 1).astype(float))[:, 0]
    left_x = xmm < -1e-6
    # the cortex mask also leaves out the voxels within args.fissure mm of the midline: the Allen
    # labels run the two medial walls together, and a hairline gap shows the callosum as a bright seam
    ctx_x = xmm < -args.fissure - 1e-6
    CTXL = np.zeros(A.shape, bool); CTXL[ctx_x] = True
    LEFT = np.zeros(A.shape, bool); LEFT[left_x] = True

    forebrain = descendants_in(present, by_acr['F'], parent)
    fb_ids = [i for i in forebrain if acr_of[i] not in VENTRICLE_ACR]
    log('forebrain labels', len(fb_ids))

    # ---------------- cortex (left hemisphere)
    hemi = np.isin(A, forebrain) & CTXL        # ventricles included so the solid has no cavities
    hemi = ndimage.binary_fill_holes(hemi)
    if args.drop_olfactory:
        # the olfactory bulb and tract hang under the frontal lobe as a thin strand; meshed with
        # the cortex they read as a stray flap of surface, so they are left out
        olf = []
        for a in ('OB', 'OlfP', 'olt'):
            if a in by_acr:
                olf += descendants_in(present, by_acr[a], parent)
        hemi &= ~np.isin(A, olf)
        log('olfactory labels left out', len(olf))
    if args.t1:
        t1 = np.asarray(nib.load(args.t1).dataobj)
        if t1.shape != A.shape or not np.allclose(nib.load(args.t1).affine, allen.aff):
            raise SystemExit('the T1 is not on the Allen grid')
        fss = descendants_in(present, by_acr['FSS'], parent)
        core = hemi & np.isin(A, forebrain) & ~np.isin(A, fss)
        other = (A > 0) & ~np.isin(A, forebrain)
        t2 = None
        if args.t2:
            t2 = np.asarray(nib.load(args.t2).dataobj)
            if t2.shape != A.shape or not np.allclose(nib.load(args.t2).affine, allen.aff):
                raise SystemExit('the T2 is not on the Allen grid')
        v, f, pieces, inside = surface_from_t1(allen, t1, hemi, core, other, args, t2)
        del t2
    else:
        v, f, pieces = surface_from_mask(allen, hemi, args.cortex_sigma, args.cortex_level, args.cortex_taubin, args.cortex_verts)
        inside = None
    nm, opn = nonmanifold_edges(f)
    log(f'cortex: {len(v)} verts {len(f)} tris (mc pieces {pieces}, non-manifold {nm}, open {opn})  {time.time()-t0:.0f}s')

    # nearest gyral voxel near the surface
    gyral = descendants_in(present, by_acr['CeG'], parent) if 'CeG' in by_acr else []
    gmask = np.isin(A, gyral) & LEFT
    if inside is None:
        shell = gmask & ~ndimage.binary_erosion(hemi, iterations=6)
    else:   # same shell rule on the T1 solid; voxels in the opened sulci are outside it, so a bank takes its own gyrus
        shell = gmask & inside & ~ndimage.binary_erosion(inside, iterations=6)
    gv = np.argwhere(shell)
    tree = cKDTree(allen.vox2mm(gv.astype(float)))
    dist, ix = tree.query(v)
    acr = np.array([acr_of[int(A[tuple(gv[k])])] for k in ix])
    near = dist < 3.0
    lab = np.zeros(len(v), np.int64)
    for k, a in enumerate(acr):
        if near[k] and a in APP_MAP:
            lab[k] = CORTICAL.index(APP_MAP[a]) + 1
    # coordinate rules
    W, V1, MT, FFA = (CORTICAL.index(x) + 1 for x in ('wernicke', 'v1', 'mt_v5', 'ffa'))
    ttg = np.argwhere(gmask & np.isin(A, ids(['TTG'])))
    dttg = cKDTree(allen.vox2mm(ttg.astype(float))).query(v)[0]
    lab[near & (acr == 'STG') & (dttg < A1_LIP_MM) & (v[:, 1] >= WERNICKE_STG_Y)] = CORTICAL.index('a1') + 1
    lab[near & (acr == 'STG') & (v[:, 1] < WERNICKE_STG_Y)] = W
    cun = np.argwhere(gmask & np.isin(A, ids(['Cun']))); lig = np.argwhere(gmask & np.isin(A, ids(['LiG'])))
    dcun = cKDTree(allen.vox2mm(cun.astype(float))).query(v)[0]
    dlig = cKDTree(allen.vox2mm(lig.astype(float))).query(v)[0]
    calc = near & (v[:, 1] < CALCARINE_Y) & (((acr == 'Cun') & (dlig < CALCARINE_MM)) | ((acr == 'LiG') & (dcun < CALCARINE_MM)))
    lab[calc] = V1
    lab[near & np.isin(acr, MT_LABELS) & (np.linalg.norm(v - np.array(MT_CENTRE), axis=1) < MT_RADIUS)] = MT
    lab[near & np.isin(acr, FFA_LABELS) & (np.linalg.norm(v - np.array(FFA_CENTRE), axis=1) < FFA_RADIUS)] = FFA
    lab = clean_labels(lab, f, min_share=args.label_min_share)
    bd = border_distance(v, f, lab)
    border = np.where(lab > 0, np.clip(bd / 3.0, 0, 1), 0)
    crown, convex = sulcal_depth_and_curv(v, f)

    # ---------------- frame: MNI mm -> app (+x subject LEFT, +y up, +z anterior)
    lenAP = v[:, 1].max() - v[:, 1].min()
    S = APP_LENGTH / lenAP
    C = np.array([0.0, v[:, 2].max() - APP_TOP / S, 0.5 * (v[:, 1].max() + v[:, 1].min())])  # (x, z_sup, y_ant) in mm

    log(f'  app frame: S {S:.6f} per mm, C {[round(float(x), 3) for x in C]}')

    def to_app(p):
        return np.stack([-p[:, 0] * S, (p[:, 2] - C[1]) * S, (p[:, 1] - C[2]) * S], 1)

    def flip(f):
        return f   # (x,y,z) -> (-x, z, y) has determinant +1: winding is preserved

    blob = bytearray()
    meshes, stats = [], {}

    def emit(name, region, kind, mirror, vmm, f, attrs=None):
        va = to_app(vmm)
        vr, fr, ar = reorder(va, flip(f), attrs or {})
        meta = encode_mesh(vr, fr, ar, blob, {'name': name, 'region': region, 'kind': kind, 'mirror': mirror})
        meshes.append(meta)
        nm, opn = nonmanifold_edges(fr)
        stats[name] = {'verts': int(len(vr)), 'tris': int(len(fr)), 'nonManifold': nm, 'open': opn,
                       'min': va.min(0).round(4).tolist(), 'max': va.max(0).round(4).tolist()}
        log(f'  {name:22s} {len(vr):6d} v {len(fr):6d} t  bytes so far {len(blob)}')

    emit('cortex', None, 'cortex', True, v, f, {
        'label': lab, 'border': np.round(border * 255), 'depth': np.round(crown * 255), 'curv': np.round(convex * 255)})
    stats['cortex']['labelCounts'] = {CORTICAL[k - 1]: int((lab == k).sum()) for k in range(1, len(CORTICAL) + 1)}
    stats['cortex']['unlabelled'] = int((lab == 0).sum())

    ss = args.struct_scale
    for region, acrs, paired, target in STRUCTURES:
        m = np.isin(A, ids(acrs))
        if paired:
            m &= LEFT
        # a little inside the voxel boundary (level > 0.5): where a structure meets the cortical
        # surface (insula, hippocampus) the shell must cover it, not z-fight with it
        lvl = 0.72 if region == 'insula' else 0.6
        sv, sf, _ = surface_from_mask(allen, m, 0.8, lvl, 4, max(120, int(target * ss)))
        emit(region, region, 'structure', paired, sv, sf)

    # cerebellum: cortex labels + the hindbrain white matter nearer to them than to the brainstem
    cb = np.isin(A, ids(CEREBELLUM_ACR))
    hind = descendants_in(present, by_acr['H'], parent) + descendants_in(present, by_acr['M'], parent)
    stem_ids = [i for i in hind if acr_of[i] not in CEREBELLUM_ACR + VENTRICLE_ACR + ['HWM']]
    stem = np.isin(A, stem_ids)
    hwm = A == by_acr['HWM']
    dcb = ndimage.distance_transform_edt(~cb); dst = ndimage.distance_transform_edt(~stem)
    cb_full = ndimage.binary_fill_holes(cb | (hwm & (dcb < dst)))
    stem_full = ndimage.binary_fill_holes(stem | (hwm & (dcb >= dst)))
    if args.cb_close > 0:
        # the label mask leaves notches and fold-backs on the cerebellar surface; closing it first
        # removes them (audit: 692 fold-backs and 24 non-manifold edges -> about a dozen and none)
        r = int(round(args.cb_close / 0.5))
        g = np.mgrid[-r:r + 1, -r:r + 1, -r:r + 1]
        cb_full = ndimage.binary_closing(np.pad(cb_full, r + 1), structure=(g ** 2).sum(0) <= r * r + 0.5)[r + 1:-r - 1, r + 1:-r - 1, r + 1:-r - 1]
        cb_full = ndimage.binary_fill_holes(cb_full)
    if args.t1 and args.cb_groove_t > 0:
        sv, sf = cerebellum_from_t1(allen, t1, cb_full, args)
    else:
        sv, sf, _ = surface_from_mask(allen, cb_full, args.cb_sigma, 0.5, args.cb_smooth, int(args.cb_verts * ss), post_smooth=args.cb_post)
    emit('cerebellum', 'cerebellum', 'structure', False, sv, sf)
    if args.stem_cap:
        # the central canal and the fourth ventricle are left out of the stem labels, so the canal
        # opened as a pit at the stem's cut lower end: take them in and fill every axial slice
        canal = np.isin(A, ids(['cec', '4V', 'Aq'])) & (ndimage.distance_transform_edt(~stem) < 3)
        stem_full = stem_full | canal
        for k in range(stem_full.shape[2]):
            stem_full[:, :, k] = ndimage.binary_fill_holes(stem_full[:, :, k])
    sv, sf, _ = surface_from_mask(allen, stem_full, 1.0, 0.5, 6, int(4500 * ss))
    emit('brainstem', None, 'context', False, sv, sf)

    # MASSP 2.0: VTA (left, mirrored) and the raphe (midline). Resampled onto the Allen grid via the affines.
    massp = Vol(args.massp)

    def massp_mask(labels, dilate=0):
        pts = np.argwhere(np.isin(massp.A, labels)).astype(float)
        vox = np.round(allen.mm2vox(massp.vox2mm(pts))).astype(int)
        m = np.zeros(A.shape, bool); m[tuple(vox.T)] = True
        if dilate:
            m = ndimage.binary_dilation(m, iterations=dilate)
        return m
    sv, sf, _ = surface_from_mask(allen, massp_mask(MASSP_VTA_LEFT), 0.8, 0.5, 4, int(450 * ss))
    emit('vta', 'vta', 'structure', True, sv, sf)
    # the raphe nuclei are 75 and 48 mm^3: dilated by 1 mm so they stay visible at all
    sv, sf, _ = surface_from_mask(allen, massp_mask(MASSP_RAPHE, dilate=2), 0.8, 0.5, 4, int(500 * ss), keep_largest=False)
    emit('raphe_nuclei', 'raphe_nuclei', 'structure', False, sv, sf)
    sv, sf = ellipsoid(LC_CENTRE, LC_AXES, 2)
    emit('locus_coeruleus', 'locus_coeruleus', 'structure', True, sv, sf)

    head = {
        'version': VERSION,
        'cortical': CORTICAL, 'leftOnly': LEFT_ONLY,
        'frame': {'scale': S, 'centreMNI': [0.0, float(C[2]), float(C[1])],
                  'note': 'app = (-x, z - c_z, y - c_y) * scale; +x = subject left'},
        'source': 'Allen Human Reference Atlas - 3D, 2020 (CC BY 4.0); MASSP 2.0 (CC BY 4.0); LC marker procedural',
        'meshes': meshes,
    }
    js = json.dumps(head, separators=(',', ':'), sort_keys=True).encode('utf-8')
    while len(js) % 4:
        js += b' '
    data = b'CGBM' + struct.pack('<II', VERSION, len(js)) + js + bytes(blob)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, 'wb') as fh:
        fh.write(data)
    log(f'wrote {args.out}: {len(data)} bytes in {time.time()-t0:.0f}s')
    if args.stats:
        json.dump({'bytes': len(data), 'frame': head['frame'], 'meshes': stats}, open(args.stats, 'w'), indent=1)


if __name__ == '__main__':
    main()
