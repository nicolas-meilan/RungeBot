/* Pixel-art drawing: shapes without antialiasing, on a 480 x 270 world that is scaled up. */
export const W = 480,
  H = 270;
export const newCanvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: false });
  g.imageSmoothingEnabled = false;
  return g;
};
/** Where the shapes go now. */
export let G = null;
export const on = (g, work) => {
  const old = G;
  G = g;
  work();
  G = old;
};
export const R = Math.round,
  sin = Math.sin,
  cos = Math.cos,
  PI = Math.PI;
export const lerp = (a, b, t) => a + (b - a) * t,
  clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const ease = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
export const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const hash = (text) => {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
};

export const rect = (x, y, w, h, c) => {
  G.fillStyle = c;
  G.fillRect(R(x), R(y), R(w), R(h));
};
export const ell = (cx, cy, rx, ry, c) => {
  G.fillStyle = c;
  cx = R(cx);
  cy = R(cy);
  for (let y = -Math.ceil(ry); y <= ry; y++) {
    const k = 1 - (y * y) / (ry * ry);
    if (k <= 0) continue;
    const h = R(rx * Math.sqrt(k));
    if (h > 0) G.fillRect(cx - h, cy + y, h * 2, 1);
  }
};
export const poly = (pts, c) => {
  G.fillStyle = c;
  let y0 = Infinity,
    y1 = -Infinity;
  for (const p of pts) {
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  for (let y = Math.floor(y0); y <= y1; y++) {
    const xs = [],
      yy = y + 0.5;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length];
      if (a[1] <= yy !== b[1] <= yy) xs.push(a[0] + ((yy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x = R(xs[i]),
        w = R(xs[i + 1]) - x;
      if (w > 0) G.fillRect(x, y, w, 1);
    }
  }
};
/** A point of a smooth curve through the points. */
export const along = (pts, t) => {
  const n = pts.length - 1,
    f = clamp(t) * n,
    i = Math.min(n - 1, Math.floor(f)),
    u = f - i;
  const p0 = pts[Math.max(0, i - 1)],
    p1 = pts[i],
    p2 = pts[i + 1],
    p3 = pts[Math.min(n, i + 2)];
  const q = (k) =>
    0.5 *
    (2 * p1[k] +
      (p2[k] - p0[k]) * u +
      (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u +
      (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * u * u * u);
  return [q(0), q(1)];
};
export const limb = (pts, r0, r1, c, steps = 22, ox = 0, oy = 0) => {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      p = along(pts, t),
      r = lerp(r0, r1, t);
    ell(p[0] + ox * r, p[1] + oy * r, r, r, c);
  }
};
/** Two colors mixed with a checkerboard, from y0 to y1. */
export const gradient = (colors, y0, y1, x0 = 0, x1 = W) => {
  const bands = colors.length - 1,
    h = y1 - y0;
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < h; y++) {
    const f = (y / h) * bands,
      i = Math.min(bands - 1, Math.floor(f)),
      u = f - i;
    rect(x0, y0 + y, x1 - x0, 1, colors[i]);
    G.fillStyle = colors[i + 1];
    for (let x = x0; x < x1; x++) if (u * 16 > bayer[(y % 4) * 4 + (x % 4)] + 0.5) G.fillRect(x, y0 + y, 1, 1);
  }
};
export const tmp = newCanvas(W, H);
/** Paints a layer on the world with a dark outline, and optionally all of one color (a hit). */
export const stamp = (target, layer, { outline = '#0b0712', flash = 0, flashColor = '#fff', dx = 0, dy = 0 } = {}) => {
  tmp.globalCompositeOperation = 'source-over';
  tmp.clearRect(0, 0, W, H);
  tmp.drawImage(layer.canvas, 0, 0);
  tmp.globalCompositeOperation = 'source-in';
  tmp.fillStyle = outline;
  tmp.fillRect(0, 0, W, H);
  for (const [x, y] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ])
    target.drawImage(tmp.canvas, x + dx, y + dy);
  target.drawImage(layer.canvas, dx, dy);
  if (flash > 0) {
    tmp.fillStyle = flashColor;
    tmp.fillRect(0, 0, W, H);
    target.globalAlpha = flash;
    target.drawImage(tmp.canvas, dx, dy);
    target.globalAlpha = 1;
  }
  tmp.globalCompositeOperation = 'source-over';
};
export const shade = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => R(clamp(k < 0 ? v * (1 + k) : v + (255 - v) * k, 0, 255));
  return `#${((1 << 24) | (f(n >> 16) << 16) | (f((n >> 8) & 255) << 8) | f(n & 255)).toString(16).slice(1)}`;
};

/** The eye of a boss; `mad` closes its lid. */
export const eye = (x, y, r, color, mad) => {
  ell(x, y, r, r, '#fff6d8');
  ell(x - r * 0.3, y, r * 0.55, r * 0.75, color);
  rect(x - r * 0.5, y - r * 0.4, 1, Math.max(2, r * 0.9), '#150a12');
  poly(
    [
      [x - r - 1, y - r * (1 - mad * 0.9)],
      [x + r + 1, y - r - 2],
      [x + r + 1, y - r * 0.55 + mad * -1],
      [x - r - 1, y - r * 0.1 + mad * 0.5],
    ],
    '#150a12',
  );
};

/** A closed eye: a happy arc, or a sleeping one with `down`. */
export const closed = (x, y, r, c, down = false) => {
  for (let i = -r; i <= r; i++) rect(x + i, y + (down ? 1 : -1) * R((1 - (i * i) / (r * r)) * r * 0.55), 2, 2, c);
};
/** Little Zs that go up, from somebody asleep. */
export const zzz = (x, y, t, c = '#ffffff') => {
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.4 + i / 3) % 1,
      s = R(5 + k * 6),
      a = R(x + k * 26 + sin(k * 6) * 4),
      b = R(y - k * 46);
    rect(a, b, s, 2, c);
    for (let j = 0; j < s - 2; j++) rect(a + s - 2 - j, b + 2 + (j * (s - 3)) / (s - 2), 2, 2, c);
    rect(a, b + s - 1, s, 2, c);
  }
};
/** Stars that turn around a dizzy head. */
export const dizzy = (x, y, t, r = 26) => {
  for (let i = 0; i < 4; i++) {
    const a = t * 4 + (i * PI) / 2,
      px = x + cos(a) * r,
      py = y + sin(a) * r * 0.25;
    rect(px - 3, py, 7, 1, '#fff2ae');
    rect(px, py - 3, 1, 7, '#fff2ae');
    rect(px - 1, py - 1, 3, 3, '#ffd75e');
  }
};
