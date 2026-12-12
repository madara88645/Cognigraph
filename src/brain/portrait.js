export const cgClamp = (n, min, max) => Math.max(min, Math.min(n, max));

/** Fit the specimen in perspective along its current axes. Each constraint is
 * d >= z + |x - centre| / tan(halfFov). Balance the positive and negative
 * extrema separately to avoid the usual drift of an asymmetric silhouette. */
export function tourFit(points, yaw, pitch, aspect, fov) {
  const a = Math.cos(yaw), b = Math.sin(yaw), c = Math.cos(pitch), s = Math.sin(pitch);
  const ty = Math.tan(fov * .5) * .943, tx = ty * aspect;
  let l = -Infinity, r = -Infinity, u = -Infinity, d = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i], y = points[i + 1], z = points[i + 2];
    const side = (a * x - b * z) / tx, front = b * x + a * z;
    const up = (c * y - s * front) / ty, near = s * y + c * front;
    l = Math.max(l, near - side); r = Math.max(r, near + side);
    u = Math.max(u, near + up); d = Math.max(d, near - up);
  }
  return { x: .5 * tx * (r - l), y: .5 * ty * (u - d), distance: .5 * Math.max(l + r, u + d) };
}

/** Shortest angular path across the ±180° seam. No straight chord through the brain. */
export function tourTurn(from, to) {
  return from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function tourEase(t) {
  t = cgClamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Frame the same lateral pose in the app's measured reading area. The field
 * of view belongs to the whole canvas, zoom and the inset to the camera. */
export function portraitPose(points, height, free, zoom, fov, layer) {
  // +X is the anatomical left. A nearly orthogonal view shows the medial
  // wall of the right hemisphere when the left one is lifted away.
  const [azimuth, elevation] = layer === 'cut' ? [90, 3] : layer === 'deep' ? [66, 12] : [83, 13];
  const yaw = azimuth * Math.PI / 180, pitch = elevation * Math.PI / 180;
  const half = Math.tan(fov / 2) * free.h / height / zoom;
  const fit = tourFit(points, yaw, pitch, free.w / free.h, 2 * Math.atan(half));
  return { yaw, pitch, ...fit };
}

/** Keep supersampling bounded even on large external displays. */
export function portraitDpr(width, height, density, tier) {
  const areaLimit = Math.sqrt(4400000 / Math.max(width * height, 1));
  if (tier === 'low') return 1;
  const target = tier === 'high' ? cgClamp(density, 1.45, 2.65) : cgClamp(density, 1.15, 1.5);
  return Math.min(target, Math.max(1, areaLimit));
}
