// Pure geometry helpers shared by physics, layout and renderer.
// Playfield coordinates are millimetres: x to the right, y UP the table (away from player),
// z = height above the playfield surface.

export function arcPoints(cx, cy, r, a0Deg, a1Deg, step = 6) {
  const a0 = (a0Deg * Math.PI) / 180;
  const a1 = (a1Deg * Math.PI) / 180;
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) * r / step));
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

/** Centripetal-ish uniform Catmull-Rom through 3D control points, sampled evenly by arc length. */
export function sampleSpline3(ctrl, spacing = 4) {
  const dense = [];
  const n = ctrl.length;
  const get = (i) => ctrl[Math.max(0, Math.min(n - 1, i))];
  const stepsPer = 40;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    for (let k = 0; k < stepsPer; k += 1) {
      const t = k / stepsPer;
      const t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), f(p0[2], p1[2], p2[2], p3[2])]);
    }
  }
  dense.push([...ctrl[n - 1]]);

  // cumulative length
  const cum = [0];
  for (let i = 1; i < dense.length; i += 1) {
    const a = dense[i - 1], b = dense[i];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  const total = cum[cum.length - 1];
  const count = Math.max(2, Math.ceil(total / spacing) + 1);
  // packed: x,y,z,tx,ty,tz per sample
  const data = new Float32Array(count * 6);
  let j = 0;
  for (let i = 0; i < count; i += 1) {
    const s = (total * i) / (count - 1);
    while (j < cum.length - 2 && cum[j + 1] < s) j += 1;
    const seg = cum[j + 1] - cum[j] || 1;
    const u = (s - cum[j]) / seg;
    const a = dense[j], b = dense[j + 1];
    data[i * 6] = a[0] + (b[0] - a[0]) * u;
    data[i * 6 + 1] = a[1] + (b[1] - a[1]) * u;
    data[i * 6 + 2] = Math.max(0, a[2] + (b[2] - a[2]) * u);
  }
  for (let i = 0; i < count; i += 1) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(count - 1, i + 1);
    let tx = data[i1 * 6] - data[i0 * 6];
    let ty = data[i1 * 6 + 1] - data[i0 * 6 + 1];
    let tz = data[i1 * 6 + 2] - data[i0 * 6 + 2];
    const l = Math.hypot(tx, ty, tz) || 1;
    data[i * 6 + 3] = tx / l;
    data[i * 6 + 4] = ty / l;
    data[i * 6 + 5] = tz / l;
  }
  return { data, count, length: total, spacing: total / (count - 1) };
}

/** Sample a packed path at arc-length s → {x,y,z,tx,ty,tz}. */
export function samplePath(path, s, out = {}) {
  const f = Math.max(0, Math.min(path.count - 1.0001, s / path.spacing));
  const i = Math.floor(f);
  const u = f - i;
  const d = path.data;
  const a = i * 6, b = (i + 1) * 6;
  out.x = d[a] + (d[b] - d[a]) * u;
  out.y = d[a + 1] + (d[b + 1] - d[a + 1]) * u;
  out.z = d[a + 2] + (d[b + 2] - d[a + 2]) * u;
  out.tx = d[a + 3] + (d[b + 3] - d[a + 3]) * u;
  out.ty = d[a + 4] + (d[b + 4] - d[a + 4]) * u;
  out.tz = d[a + 5] + (d[b + 5] - d[a + 5]) * u;
  return out;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

export function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutCubic(t) {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}
