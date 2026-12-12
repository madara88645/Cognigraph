#!/usr/bin/env python3
"""Illustrative 3D vascular texture. Paths follow the surface, not a segmentation of real vessels."""

import struct
from pathlib import Path

import igl
import numpy as np
from bake_colin27 import bb, read_branch
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra


def paths(points, faces, ao, vein, rng, count=500, calibre=1.0):
    # Approximate origins of diverging supply / converging drainage patterns.
    if vein:
        targets = [
            [-17, 44, 44],
            [-14, 12, 64],
            [-13, -20, 70],
            [-12, -57, 59],
            [-21, -82, 37],
            [-39, -76, -14],
            [-56, -47, -16],
            [-59, 1, -25],
            [-26, 55, -7],
        ]
    else:
        targets = [
            [-53, 12, 0],
            [-50, -8, 5],
            [-45, -32, -1],
            [-28, -43, -17],
            [-20, 46, 12],
            [-22, -68, 14],
            [-52, -64, 5],
            [-30, 0, -31],
        ]
    source = []
    for t in targets:
        costs = np.linalg.norm(points - (np.array(t) + rng.normal(size=3) * 3.0), axis=1)
        costs += abs(ao - 0.38) * 15.0
        source.append(np.argmin(costs))
    nodes = len(points)
    adj = bb.adjacency(nodes, faces)
    r, c = adj.nonzero()
    # Draw paths near the sulci. Avoid marching into blind pits.
    amount = rng.normal(size=nodes)
    A = bb.smoother(nodes, faces)
    for _ in range(7):
        amount = 0.50 * amount + 0.50 * (A @ amount)
    amount /= np.std(amount)
    penalty = (
        1.0
        + 0.62 * np.clip((ao - 0.53) * 2.0, 0.0, 1.0) ** 2
        + 3.6 * np.clip((0.45 - ao) * 2.7, 0.0, 1.0) ** 2
    )
    penalty *= np.exp(amount * 0.19)
    length = np.linalg.norm(points[r] - points[c], axis=1)
    costs = length * (penalty[r] + penalty[c]) * 0.5
    graph = csr_matrix((costs, (r, c)), shape=(nodes, nodes))
    dist, pred, _ = dijkstra(graph, indices=np.array(source), min_only=True, return_predecessors=True)
    prob = np.clip(ao - 0.32, 0.0, 1.0) ** 1.15
    prob[points[:, 0] > -4.0] = 0.0
    ends = rng.choice(nodes, size=count, p=prob / prob.sum(), replace=False)
    mass = np.zeros(nodes)
    mass[ends] = rng.uniform(0.5, 1.7, len(ends))
    for i in np.argsort(dist)[::-1]:
        if mass[i] and pred[i] >= 0:
            mass[pred[i]] += mass[i]
    used = np.zeros(nodes, bool)
    strands = []
    for end in ends[np.argsort(dist[ends])[::-1]]:
        j = end
        ids = []
        while j >= 0 and not used[j]:
            ids.append(j)
            j = pred[j]
        if j >= 0:
            ids.append(j)
        if len(ids) < 4:
            continue
        used[ids] = True
        strands.append(ids[::-1])
    # Smooth all polylines with shared endpoints, then reproject onto the triangles.
    normals = bb.normals(points, faces)
    moved = points.copy()
    mesh = igl.AABB()
    faces = faces.astype(np.int64)
    mesh.init(points, faces)
    splines = []
    for ids in strands:
        q = moved[ids].copy()
        low = gaussian_filter1d(q, 1.9, axis=0, mode="nearest")
        med = gaussian_filter1d(q, 0.90, axis=0, mode="nearest")
        z = low * 0.53 + med * 0.47
        z[0] = q[0]
        z[-1] = q[-1]
        if len(z) > 5:
            z[1] = 0.65 * z[1] + 0.35 * (z[0] + z[2]) * 0.5
        moved[ids] = z
        s = np.cumsum(np.r_[0.0, np.linalg.norm(np.diff(z, axis=0), axis=1)])
        if s[-1] < 1.4 or np.any(np.diff(s) < 1e-8):
            continue
        t = np.linspace(0, s[-1], int(np.ceil(s[-1] / 0.52)) + 1)
        p = CubicSpline(s, z, axis=0, bc_type="natural")(t)
        k = np.searchsorted(s, t)
        tang = np.gradient(p, axis=0)
        side = np.cross(tang, normals[np.asarray(ids)[k]])
        side /= np.maximum(1e-7, np.linalg.norm(side, axis=1, keepdims=True))
        # Small, correlated meanders preserve the branching shape at close range.
        wobble = rng.uniform(0.07, 0.17) * np.sin(t * rng.uniform(0.84, 1.5) + rng.uniform(0, 6.28))
        wobble += 0.038 * np.sin(t * 2.3 + rng.uniform(0, 6.28))
        wobble *= np.clip(np.minimum(t, s[-1] - t), 0.0, 1.0)
        p += side * wobble[:, None]
        flow = mass[ids].copy()
        flow[0] = flow[1]
        radius = calibre * (0.101 if vein else 0.087) * np.maximum(0.25, flow) ** 0.417
        radius = gaussian_filter1d(np.interp(t, s, radius), 2.3)
        radius *= rng.uniform(0.75, 1.16)
        radius *= np.clip((s[-1] - t) / 4.5, 0.12, 1.0) ** 0.7
        radius = np.clip(radius, 0.012, 0.64)
        splines.append((p, radius))
    all_points = np.vstack([p for p, radii in splines])
    _, _, projected = mesh.squared_distance(points, faces, all_points)
    start = 0
    out = []
    for p, rad in splines:
        pts = projected[start : start + len(p)].copy()
        start += len(p)
        if np.max(np.linalg.norm(np.diff(pts, axis=0), axis=1)) > 2.0:
            # Skip a segment which changes banks of a very tight sulcus.
            breaks = np.where(np.linalg.norm(np.diff(pts, axis=0), axis=1) > 2.0)[0] + 1
            for a, b in zip(np.split(pts, breaks), np.split(rad, breaks)):
                if len(a) > 4:
                    out.append((a, b))
        else:
            out.append((pts, rad))
    print(
        "vein" if vein else "artery",
        len(out),
        "strands",
        sum(len(a) for a, b in out),
        "samples",
        flush=True,
    )
    return out


def build(filename, destination, seed=837):
    src = Path(filename)
    head, raw, parts = read_branch(src)
    v, f, _ = parts["cortex"]
    meta = head["meshes"][0]
    k, size = meta["attrs"]["ao"]
    ao = np.cumsum(np.frombuffer(raw[k : k + size], dtype="u1"), dtype="i4") % 256 / 255.0
    frame = head["frame"]
    scale = frame["scale"]
    centre = np.asarray(frame["centreMNI"])
    data = bytearray()
    rng = np.random.default_rng(seed)
    for vein, n in [(False, 735), (True, 430)]:
        for pts, rad in paths(v, f, ao, vein, rng, n):
            p = (pts - centre)[:, [0, 2, 1]] * [-scale, scale, scale]
            data.extend(struct.pack("<H", len(pts)))
            q = np.empty((len(pts), 4), dtype="<i2")
            q[:, :3] = np.round(p * 20000)
            q[:, 3] = np.round(rad * scale * 1000000) * (-1 if vein else 1)
            data.extend(q.tobytes())
    Path(destination).write_bytes(data)
    print(len(data), "bytes", flush=True)


if __name__ == "__main__":
    import argparse

    base = Path(__file__).resolve().parent.parent / "src/assets"
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--mesh", type=Path, default=base / "colin27.bin")
    ap.add_argument("--out", type=Path, default=base / "filaments.bin")
    args = ap.parse_args()
    build(args.mesh, args.out)
