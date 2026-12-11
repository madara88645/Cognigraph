#!/usr/bin/env python3
"""Build the detailed Colin27 CGBM. No atlas files or Python dependencies at runtime.

See README.md for sources and versions. The original atlas remains the authority for
the teaching labels and context meshes. The reconstructed surface is an illustration.
"""

import argparse
import base64
import json
import struct
import subprocess
import sys
from pathlib import Path

import nibabel as nib
import numpy as np
import pymeshlab as ml
from embreex import mesh_construction, rtcore_scene
from scipy import ndimage as ndi
from scipy.sparse import csgraph
from scipy.spatial import cKDTree
from skimage import measure

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "tools"))
import bake_brain as bb

# The region of interest lies on the 0.5 mm Allen grid in MNI millimetres.
CROP = np.s_[26:200, 36:436, 10:342]
ORIGIN = np.array([-85.0, -116.0, -67.0])
STEP = 0.5


def read_branch(path):
    """Use the project's own decoder for the input, rather than maintain a second codec."""
    script = """
        import fs from 'node:fs';
        import {bmcDecode} from './src/brain/meshcodec.js';
        const {meshes} = bmcDecode(fs.readFileSync(process.argv[1]));
        for (const m of meshes.filter(x => ['cortex','brainstem','cerebellum'].includes(x.name))) {
          const pack = array => Buffer.from(array.buffer).toString('base64');
          console.log(JSON.stringify([m.name, pack(m.positions), pack(m.indices), m.attrs.label && pack(m.attrs.label)]));
        }
    """
    raw = path.read_bytes()
    start = 12 + struct.unpack_from("<I", raw, 8)[0]
    header = json.loads(raw[12:start])
    frame = header["frame"]
    centre, scale = np.array(frame["centreMNI"]), frame["scale"]
    data = subprocess.check_output(
        ["node", "--input-type=module", "-e", script, str(path.resolve())], cwd=ROOT
    )
    meshes = {}
    for row in data.splitlines():
        name, pos, idx, labels = json.loads(row)
        v = np.frombuffer(base64.b64decode(pos), "<f4").reshape(-1, 3)
        v = v[:, [0, 2, 1]] * [-1 / scale, 1 / scale, 1 / scale] + centre
        f = np.frombuffer(base64.b64decode(idx), "<u4").reshape(-1, 3)
        meshes[name] = (v, f, np.frombuffer(base64.b64decode(labels), "u1") if labels else None)
    return header, raw[start:], meshes


def fields(allen, ontology, wm, gm):
    atlas = nib.load(allen)
    full = np.asarray(atlas.dataobj)
    if not np.allclose(atlas.affine[:3, :3], STEP * np.eye(3)) or not np.allclose(
        atlas.affine[:3, 3] + STEP * np.array([26, 36, 10]), ORIGIN
    ):
        raise ValueError("Expected the Allen 2020 0.5 mm MNI grid")
    by_acr, parent, _ = bb.load_ontology(str(ontology))
    present = np.unique(full)
    keep = set(bb.descendants_in(present, by_acr["F"], parent))
    for part in ("OB", "OlfP", "olt"):
        if part in by_acr:
            keep.difference_update(bb.descendants_in(present, by_acr[part], parent))
    a = full[CROP]
    mask = np.isin(a, list(keep))

    def blur(x, s):
        return ndi.gaussian_filter(x.astype(np.float32), s)

    # Allow room for individual folds but exclude the cerebellum, stem and olfactory tract.
    envelope = blur(ndi.maximum_filter(mask, size=21), 1.8)
    envelope *= 1.0 - blur(ndi.maximum_filter((a > 0) & ~mask, size=3), 1.5)
    white, grey = nib.load(wm), nib.load(gm)
    if not np.allclose(white.affine, grey.affine):
        raise ValueError("Mismatched Colin27 fraction maps")
    # The original NIfTI's unscaled voxels already contain fractions in [0, 1].
    w, g = white.dataobj.get_unscaled(), grey.dataobj.get_unscaled()
    transform = np.linalg.inv(white.affine) @ atlas.affine
    transform[:3, 3] += transform[:3, :3] @ [26.0, 36.0, 10.0]

    def align(x):
        return ndi.affine_transform(x, transform, output_shape=mask.shape, order=1) * envelope

    total = blur(align(np.minimum(g + w, 1.0)), 1.4)
    surface = blur(align(w), 1.58)
    core = mask & ~np.isin(a, bb.descendants_in(np.unique(a), by_acr["FSS"], parent))
    surface = np.maximum(
        surface, blur(core, 2.0) * 0.96 * np.clip((blur(mask, 10.0) - 0.66) * 5.0, 0.0, 1.0)
    )
    surface[169:] = 0
    for axis in range(3):
        np.moveaxis(surface, axis, 0)[[0, -1]] = 0
    inside = surface > 0.43
    distance = ndi.distance_transform_edt(~inside).astype(np.float32) * STEP
    distance -= ndi.distance_transform_edt(inside).astype(np.float32) * STEP
    distance = blur(np.sign(distance) * (abs(distance) - STEP / 2), 0.8)
    return surface, distance, total


def meshset(v, f, **kwargs):
    ms = ml.MeshSet()
    ms.add_mesh(ml.Mesh(v, np.int32(f), **kwargs))
    return ms


def simplify(v, f, triangles):
    ms = meshset(v, f)
    ms.meshing_decimation_quadric_edge_collapse(
        targetfacenum=triangles, qualitythr=0.38, preservetopology=True, preservenormal=True
    )
    m = ms.current_mesh()
    return m.vertex_matrix(), m.face_matrix()


def expand(white, distance, tissue):
    # A simple outer isosurface would fuse neighbouring banks of narrow sulci.
    # Start at white matter instead. The distance gradient cancels between the banks.
    field = white - 0.44
    field[169:] = -1
    for axis in range(3):
        np.moveaxis(field, axis, 0)[[0, -1]] = -1
    v, f, _, _ = measure.marching_cubes(field, 0.0, allow_degenerate=False)
    v, f, _ = bb.largest_component(v * STEP + ORIGIN, f)
    v, f = simplify(bb.taubin(v, f, 4), f, 410000)
    v = bb.taubin(v, f, 4)
    f = bb.outward(v, f)
    mean = bb.smoother(len(v), f)
    gradients = np.gradient(ndi.gaussian_filter(distance, 2.42), STEP)
    for _ in range(23):
        normals = bb.normals(v, f)
        voxel = ((v - ORIGIN) / STEP).T

        def sample(grid, voxel=voxel):
            return ndi.map_coordinates(grid, voxel, order=1)

        speed = np.clip((sample(tissue) - 0.19) * 3.5, 0.0, 1.0)
        speed *= np.clip((3.45 - sample(distance)) * 1.9, 0.0, 1.0)
        push = np.column_stack([sample(g) for g in gradients]) * 0.18 * speed[:, None]
        lap = mean @ v - v
        along = (lap * normals).sum(1)
        tangent = lap - along[:, None] * normals
        shift = push + normals * (along * 0.20)[:, None] + 0.39 * tangent
        v = v + shift * 0.74 + (mean @ shift) * 0.26
        v[:, 0] = np.minimum(v[:, 0], -0.8)
    v, f = simplify(bb.taubin(v, f, 3), f, 223000)
    v = bb.taubin(v, f, 5)
    return v, bb.outward(v, f)


def quantized(v):
    step = np.ptp(v, axis=0) / (2**bb.QBITS - 1)
    base = v.min(0)
    return np.round((v - base) / step) * step + base


def intersections(v, f):
    ms = meshset(quantized(v), f)
    ms.compute_selection_by_self_intersections_per_face()
    return ms.current_mesh().face_selection_array()


def repair(v, f):
    # Only relax intersecting banks. A final microscopic folded handle may need
    # removal. Check the quantized mesh, not just the double-precision original.
    mean = bb.smoother(len(v), f)
    for i in range(3):
        hit = intersections(v, f)
        if not hit.any():
            break
        weight = np.zeros(len(v))
        weight[np.unique(f[hit])] = 1.0
        weight = np.maximum(weight, (mean @ weight) * 1.3)
        v -= bb.normals(v, f) * (0.2 * weight[:, None])
        for _ in range(i + 1):
            v += (mean @ v - v) * weight[:, None] * 0.42
    hit = intersections(v, f)
    if hit.any():
        if hit.sum() > 40:
            raise ValueError("Too many contacts to repair locally")
        ms = meshset(v, f, f_scalar_array=hit.astype(float))
        ms.compute_selection_by_condition_per_face(condselect="fq > 0.5")
        for _ in range(2):
            ms.apply_selection_dilatation()
        ms.meshing_remove_selected_faces()
        ms.meshing_remove_unreferenced_vertices()
        ms.meshing_repair_non_manifold_edges()
        ms.meshing_repair_non_manifold_vertices()
        ms.meshing_close_holes(maxholesize=120, selfintersection=True)
        m = ms.current_mesh()
        v, f = m.vertex_matrix(), m.face_matrix()
    topo = meshset(quantized(v), f).get_topological_measures()
    if topo["boundary_edges"] or not topo["is_mesh_two_manifold"] or intersections(v, f).any():
        raise ValueError("Invalid quantized hemisphere")
    return v, f


def transfer(v, f, previous):
    old, _, label = previous
    distances, index = cKDTree(old).query(v, k=12)
    weights = np.exp(-0.5 * (distances / 2.5) ** 2)
    votes = np.zeros((len(v), len(bb.CORTICAL) + 1))
    for i in range(index.shape[1]):
        votes[np.arange(len(v)), label[index[:, i]]] += weights[:, i]
    lab = votes.argmax(1)
    lab[distances[:, 0] > 9.0] = 0
    lab = bb.clean_labels(lab, f, passes=5, min_island=42, min_share=0.2)
    adj = bb.adjacency(len(v), f)
    for i, name in enumerate(bb.CORTICAL, 1):
        ids = np.where(lab == i)[0]
        _, comp = csgraph.connected_components(adj[ids][:, ids], directed=False)
        sizes = np.bincount(comp)
        if not len(sizes) or sizes.max() < 200:
            raise ValueError(f"Lost region {name}")
        lab[ids[comp != sizes.argmax()]] = 0
    return lab


def visibility(v, f, meshes, samples=256):
    """Object-space ambient visibility, with soft distance falloff in millimetres."""
    va, fa, _ = meshes["brainstem"]
    vb, fb, _ = meshes["cerebellum"]
    end = len(v) + len(va) + len(vb)
    faces = np.concatenate([f, fa + len(v), fb + len(v) + len(va), f[:, ::-1] + end])
    points = np.vstack([v, va, vb, v * [-1, 1, 1]])
    scene = rtcore_scene.EmbreeScene()
    mesh = mesh_construction.TriangleMesh(scene, np.float32(points), np.int32(faces))
    normals = bb.normals(points, faces)
    p = np.arange(samples) + 0.5
    r = np.sqrt(p / samples)
    phi = p * (np.sqrt(5.0) - 1.0) * np.pi
    x, y, z = np.cos(phi) * r, np.sin(phi) * r, np.sqrt(1.0 - r * r)
    values, moments = [], []
    for start in range(0, end, 4096):
        sl = slice(start, min(start + 4096, end))
        w = normals[sl].astype(np.float32)
        t = np.cross(w, np.eye(3)[np.argmin(abs(w), axis=1)])
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        b = np.cross(w, t)
        directions = (
            w[:, None, :] * z[None, :, None]
            + t[:, None, :] * x[None, :, None]
            + b[:, None, :] * y[None, :, None]
        ).astype(np.float32)
        origins = np.repeat((points[sl] + 0.13 * w).astype(np.float32), samples, axis=0)
        hits = scene.run(origins, directions.reshape(-1, 3), query="DISTANCE").reshape(-1, samples)
        sky = 1.0 - np.exp(-hits / 18.0)
        values.append(sky.mean(axis=1))
        moments.append((directions * sky[:, :, None]).mean(axis=1))
    del mesh
    ao = np.concatenate(values)
    mean = bb.smoother(end, faces[: -len(f)])
    ao = 0.6 * ao + 0.4 * (mean @ ao)
    # The first directional moment of unoccluded sky is a bent normal. Store it
    # in the app frame using octahedral encoding (two bytes per vertex).
    moment = np.concatenate(moments)[:, [0, 2, 1]] * [-1.0, 1.0, 1.0]
    moment = 0.76 * moment + 0.24 * (mean @ moment)
    octa = moment / np.maximum(np.abs(moment).sum(axis=1, keepdims=True), 1e-9)
    lower = octa[:, 2] < 0.0
    xy = octa[lower, :2]
    octa[lower, :2] = (1.0 - np.abs(xy[:, ::-1])) * np.where(xy >= 0.0, 1.0, -1.0)
    fields = np.column_stack([ao, 0.5 + 0.5 * octa[:, :2]])
    return dict(
        zip(["cortex", "brainstem", "cerebellum"], np.split(fields, [len(v), len(v) + len(va)]))
    )


def encode(out, v, f, labels, ao, header, original):
    def byte(a):
        return np.round(np.clip(a, 0.0, 1.0) * 255.0).astype("u1")

    frame = header["frame"]
    crown, convex = bb.sulcal_depth_and_curv(v, f)
    border = np.where(labels > 0, bb.border_distance(v, f, labels) / 3.0, 0.0)

    def lighting(name):
        return {field: byte(ao[name][:, i]) for i, field in enumerate(["ao", "bentX", "bentY"])}

    attrs = dict(
        label=labels, border=byte(border), depth=byte(crown), curv=byte(convex), **lighting("cortex")
    )
    app = (v - frame["centreMNI"])[:, [0, 2, 1]] * [-1.0, 1.0, 1.0] * frame["scale"]
    app, f, attrs = bb.reorder(app, f, attrs)
    blob = bytearray()

    def put(data):
        offset = len(blob)
        blob.extend(data)
        blob.extend(bytes((-len(blob)) % 4))
        return [offset, len(data)]

    def copy(key):
        offset, size = key
        return put(original[offset : offset + size])

    for m in header["meshes"]:
        if m["kind"] == "cortex":
            bb.encode_mesh(app, f, attrs, blob, m)
        else:
            m["pos"], m["idx"] = copy(m["pos"]), copy(m["idx"])
            m["attrs"] = {k: copy(ref) for k, ref in m["attrs"].items()}
            if m["name"] in ao:
                for field, values in lighting(m["name"]).items():
                    delta = np.diff(values.astype("i4"), prepend=0) % 256
                    m["attrs"][field] = put(delta.astype("u1").tobytes())
    header["surface"] = "colin27"
    header["source"] += (
        "; Colin27 2008 (C) 1993-2009 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University"
    )
    meta = json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    meta += b" " * ((-len(meta)) % 4)
    out.write_bytes(b"CGBM" + struct.pack("<II", bb.VERSION, len(meta)) + meta + blob)
    print(f"{out}: {len(v)} vertices, {len(f)} triangles, {out.stat().st_size} bytes")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ("allen", "ontology", "wm", "gm"):
        ap.add_argument("--" + name, type=Path, required=True)
    ap.add_argument("--base", type=Path, default=ROOT / "src/assets/brain-mesh.bin")
    ap.add_argument("--out", type=Path, default=ROOT / "src/assets/colin27.bin")
    args = ap.parse_args()
    header, original, meshes = read_branch(args.base)
    print("Reconstructing the cortical surface...", flush=True)
    v, f = repair(*expand(*fields(args.allen, args.ontology, args.wm, args.gm)))
    labels = transfer(v, f, meshes["cortex"])
    print("Baking ambient visibility...", flush=True)
    ao = visibility(v, f, meshes)
    encode(args.out, v, f, labels, ao, header, original)


if __name__ == "__main__":
    main()
