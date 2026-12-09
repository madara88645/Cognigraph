#!/usr/bin/env python3
"""Bake CogniGraph's anatomical brain mesh from open atlases (OFFLINE tool, not part of build.py).

Inputs (not committed; see tools/README.md for where to download them):
  --allen      annotation_full.nii.gz   Allen Human Reference Atlas - 3D, 2020 (CC BY 4.0)
  --ontology   16.json                  Allen structure graph 16 (names / hierarchy)
  --massp      ahead-massp2_avg-bestlabel_decade-18to80.nii.gz   MASSP 2.0 (CC BY 4.0), for VTA + raphe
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


def clean_labels(lab, f, passes=3, min_island=40):
    """Majority filter over the 1-ring, then fold islands smaller than min_island into their surroundings."""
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
    v, f, pieces = surface_from_mask(allen, hemi, args.cortex_sigma, args.cortex_level, args.cortex_taubin, args.cortex_verts)
    nm, opn = nonmanifold_edges(f)
    log(f'cortex: {len(v)} verts {len(f)} tris (mc pieces {pieces}, non-manifold {nm}, open {opn})  {time.time()-t0:.0f}s')

    # nearest gyral voxel near the surface
    gyral = descendants_in(present, by_acr['CeG'], parent) if 'CeG' in by_acr else []
    gmask = np.isin(A, gyral) & LEFT
    shell = gmask & ~ndimage.binary_erosion(hemi, iterations=6)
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
    lab = clean_labels(lab, f)
    bd = border_distance(v, f, lab)
    border = np.where(lab > 0, np.clip(bd / 3.0, 0, 1), 0)
    crown, convex = sulcal_depth_and_curv(v, f)

    # ---------------- frame: MNI mm -> app (+x subject LEFT, +y up, +z anterior)
    lenAP = v[:, 1].max() - v[:, 1].min()
    S = APP_LENGTH / lenAP
    C = np.array([0.0, v[:, 2].max() - APP_TOP / S, 0.5 * (v[:, 1].max() + v[:, 1].min())])  # (x, z_sup, y_ant) in mm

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
    sv, sf, _ = surface_from_mask(allen, cb_full, 0.6, 0.5, 4, int(14000 * ss))
    emit('cerebellum', 'cerebellum', 'structure', False, sv, sf)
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
