import { G, W, H, R, PI, sin, cos, rng, rect, ell, poly, limb, gradient, lerp, clamp, ease } from '../engine/pixels.js';

/*
 * The Coal Colossus, for the night of the Three Kings: it wants every present turned into coal. The Kings are never against anybody: they are far
 * away during the fight, and ride in when it is won.
 */
const HOUSES = [
  [8, 34, 28],
  [52, 26, 40],
  [86, 40, 24],
  [136, 30, 34],
  [176, 38, 26],
  [224, 28, 44],
  [262, 40, 22],
];
const COLORS = ['#ff4d5e', '#ffd75e', '#5fd0ff', '#7ee27a'];

/** The star, with its rays. */
const star = (x, y, size) => {
  for (const [w, h, color] of [
    [2, size * 2, '#fff2a844'],
    [size * 2, 2, '#fff2a844'],
    [2, size, '#fff6c8'],
    [size, 2, '#fff6c8'],
  ])
    rect(x - w / 2, y - h / 2, w, h, color);
  ell(x, y, 4, 4, '#ffffff');
};
/** A piece of coal with its faces; the same seed gives the same shape. */
const lump = (cx, cy, r, seed) => {
  const next = rng(seed),
    points = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI * 2,
      k = 0.82 + next() * 0.3;
    points.push([cx + cos(a) * r * k, cy + sin(a) * r * k]);
  }
  poly(points, '#2b2430');
  poly([points[5], points[6], points[7], [cx, cy - r * 0.15]], '#4a4150');
  poly([points[4], points[5], [cx, cy - r * 0.15]], '#372f3e');
};
/** A crack with the fire inside. */
const crack = (points, glow) => {
  limb(points, 2.2, 1, '#e8481f', 30);
  limb(points, 1, 0.5, glow, 30);
};
/** A present with its bow, standing on (x, y). */
const gift = (x, y, size, i) => {
  const color = COLORS[i % 4],
    band = COLORS[(i + 1) % 4];
  rect(x - size, y - size * 1.6, size * 2, size * 1.6, color);
  rect(x - size - 1, y - size * 1.6, size * 2 + 2, 3, '#ffffff66');
  rect(x - 2, y - size * 1.6, 4, size * 1.6, band);
  ell(x - 4, y - size * 1.6 - 2, 4, 2.5, band);
  ell(x + 4, y - size * 1.6 - 2, 4, 2.5, band);
};
/** The presents it had taken, jumping out of the heap once it is beaten. */
const presents = (p) => {
  for (let i = 0; i < 7; i++) {
    const k = clamp((p.off - 0.5 - i * 0.13) / 0.6);
    if (k <= 0) continue;
    const to = [330, 460, 356, 432, 304, 400, 470][i];
    gift(lerp(388, to, ease(k)), lerp(160, i > 3 ? 226 : 214, k) - sin(k * PI) * 62, 10 + (i % 3) * 2, i);
  }
};
/** A camel walking to the left, standing on (x, y). */
const camel = (x, y, step) => {
  const coat = '#c79259',
    dark = '#9a6b3b';
  for (const [i, dx] of [-15, -9, 9, 15].entries()) {
    const s = i % 2 ? -step : step;
    limb(
      [
        [x + dx, y - 20],
        [x + dx + s, y - 10],
        [x + dx + s * 1.5, y],
      ],
      3,
      2,
      i === 1 || i === 2 ? dark : coat,
      14,
    );
    rect(x + dx + s * 1.5 - 4, y - 1, 6, 2, '#4a2f1c');
  }
  ell(x, y - 26, 21, 10, coat);
  ell(x + 2, y - 34, 11, 9, coat);
  limb(
    [
      [x - 16, y - 27],
      [x - 28, y - 26],
      [x - 29, y - 45],
    ],
    6,
    3.5,
    coat,
    24,
  );
  ell(x - 33, y - 46, 7, 4.5, coat);
  rect(x - 30, y - 53, 2, 4, dark);
  rect(x - 35, y - 48, 2, 2, '#1a1220');
  limb(
    [
      [x + 21, y - 28],
      [x + 26, y - 18],
    ],
    1.5,
    1,
    dark,
    10,
  );
};
/** One of the Kings on their camel, with their present. */
const king = (x, y, t, { robe, cape, skin, beard }) => {
  const h = y - 40 + R(sin(t * 4));
  camel(x, y, R(sin(t * 4) * 2));
  ell(x + 2, y - 38, 12, 5, robe);
  poly(
    [
      [x + 5, h - 14],
      [x + 18, h + 8],
      [x - 2, h + 4],
    ],
    cape,
  );
  poly(
    [
      [x + 9, h + 6],
      [x + 4, h - 14],
      [x - 6, h - 14],
      [x - 11, h + 6],
    ],
    robe,
  );
  rect(x - 8, h - 4, 14, 2, '#ffd75e');
  ell(x - 1, h - 20, 6, 6, skin);
  if (beard) {
    ell(x - 2, h - 15, 5, 5, beard);
    rect(x + 1, h - 20, 3, 8, beard);
  }
  rect(x - 5, h - 22, 2, 2, '#1a1220');
  rect(x - 8, h - 29, 13, 4, '#ffd75e');
  for (const dx of [-8, -3, 3]) rect(x + dx, h - 33, 2, 4, '#ffd75e');
  rect(x - 2, h - 28, 2, 2, '#e0453c');
  limb(
    [
      [x - 3, h - 10],
      [x - 12, h - 4],
    ],
    3,
    2,
    robe,
    8,
  );
  rect(x - 18, h - 9, 7, 6, '#ffd75e');
  rect(x - 18, h - 9, 7, 2, '#fff2b0');
};
const KINGS = [
  { robe: '#8a2f4f', cape: '#5c1c36', skin: '#eab392', beard: '#eef3fb' },
  { robe: '#2f5fa8', cape: '#1f3f73', skin: '#d99a6c', beard: '#8a4a24' },
  { robe: '#2f8a5b', cape: '#1d5c3c', skin: '#6e432a', beard: null },
];
/** The three of them far away, as shapes against the sky. */
const farKings = (x, y, color) => {
  for (let i = 0; i < 3; i++) {
    const cx = x + i * 22;
    ell(cx, y - 7, 7, 3, color);
    ell(cx + 1, y - 10, 3, 3, color);
    rect(cx - 5, y - 6, 2, 6, color);
    rect(cx + 3, y - 6, 2, 6, color);
    rect(cx - 7, y - 13, 2, 6, color);
    rect(cx - 10, y - 14, 4, 2, color);
    rect(cx - 2, y - 17, 4, 7, color);
    rect(cx - 2, y - 20, 4, 2, color);
  }
};

/*
 * The pieces of its body, back to front: where each one is, its size, its seed, and where it ends up in the heap once beaten. The last one is the
 * near fist, which the attacks move.
 */
const LEGS = [
  [346, 184, 24, 3, 340, 196],
  [428, 184, 26, 4, 428, 194],
  [336, 202, 18, 5, 316, 204],
  [440, 202, 19, 6, 456, 204],
];
const BACK_ARM = [
  [448, 108, 22, 8, 446, 186],
  [462, 142, 19, 9, 466, 196],
  [462, 172, 23, 10, 440, 204],
];
const TRUNK = [
  [388, 128, 62, 11, 388, 214],
  [342, 96, 26, 12, 334, 188],
  [434, 90, 28, 13, 416, 180],
];
const HEAD = [378, 68, 32, 21, 376, 172];
const SHOULDER = [326, 114, 20, 30, 360, 190];
/** Seconds it takes to fall apart. */
const CRUMBLE = 1.3;
/** The eyes and the mouth, around the head at (x, y): angry, or closed once beaten. */
const face = (x, y, p, open) => {
  const beaten = p.off >= 0;
  for (const dx of [-20, 4]) {
    rect(x + dx, y - 10, 14, 7, '#160d14');
    if (beaten) rect(x + dx + 2, y - 7, 10, 2, '#8a7f90');
    else {
      rect(x + dx + 2, y - 8, 10, 4, '#ff7a2f');
      rect(x + dx + 4, y - 7, 5, 2, '#fff2ae');
    }
  }
  if (beaten) {
    ell(x - 3, y + 14, 9, 3, '#160d14');
    return;
  }
  for (const side of [-1, 1])
    poly(
      [
        [x - 3 + side * 21, y - 16],
        [x - 3 + side, y - 9],
        [x - 3 + side * 3, y - 6],
        [x - 3 + side * 21, y - 11],
      ],
      '#160d14',
    );
  ell(x - 3, y + 14, 15, 4 + open, '#160d14');
  ell(x - 3, y + 15, 11, 2 + open * 0.8, '#e8481f');
};

export const boss = {
  names: { es: 'Coloso de Carbón', en: 'Coal Colossus' },
  accent: '#ff7a2f',
  fighters: 'page',
  shot: 'ember',
  close: 131,
  music: 43,
  background() {
    gradient(['#070b22', '#131a44', '#2b2c66', '#6a4a70'], 0, 168);
    const r = rng(7);
    for (let i = 0; i < 90; i++) rect(r() * W, r() * 120, 1, 1, r() > 0.8 ? '#ffffff' : '#8a90c8');
    /* The star of Bethlehem. */
    star(272, 66, 15);
    poly(
      [
        [0, 168],
        [0, 138],
        [90, 122],
        [190, 146],
        [300, 126],
        [390, 140],
        [480, 118],
        [480, 168],
      ],
      '#3a2f62',
    );
    farKings(44, 130, '#140f2c');
    for (const [x, w, h] of HOUSES) {
      rect(x, 168 - h, w, h, '#241c44');
      rect(x - 1, 165 - h, w + 2, 3, '#2f2554');
      if (w > 27) ell(x + w / 2, 165 - h, w / 3, 7, '#2f2554');
      for (let wx = x + 5; wx < x + w - 6; wx += 11) rect(wx, 176 - h, 4, 6, r() > 0.45 ? '#ffc96a' : '#3a2f62');
    }
    gradient(['#7a5a72', '#8a6670', '#5c4560'], 168, H);
    for (let i = 0; i < 160; i++) {
      const y = 172 + r() * 96;
      rect(r() * W, y, 4 + (y - 168) * 0.12, 1, r() > 0.5 ? '#9c7a7c' : '#4e3a56');
    }
  },
  /** Embers while it burns; once beaten, the night is calm. */
  weather(t, p) {
    if (p?.off > CRUMBLE) return;
    for (let i = 0; i < 45; i++) {
      const k = (t * (0.08 + (i % 4) * 0.02) + i * 0.173) % 1,
        size = i % 5 ? 1 : 2;
      rect(280 + ((i * 53) % 200) + sin(t + i) * 8, 215 - k * 190, size, size, k < 0.5 ? '#ffb347' : '#e8481f88');
    }
  },
  /** The presents, and the Kings, who ride in from the left: mirrored, so they face the winner. */
  party(p) {
    presents(p);
    const k = ease((p.off - 2) / 2.5);
    G.save();
    G.translate(W, 0);
    G.scale(-1, 1);
    for (const [i, one] of KINGS.entries()) king(lerp(560, 330, k) + i * 58, 214, p.t + i, one);
    G.restore();
  },
  mouth: (p) => [354 - p.hit * 4, 86 + sin(p.t * 1.5) * 2],
  core: [382, 128],
  draw(p) {
    const s = R(sin(p.t * 1.5) * 2),
      up = p.wind,
      glow = sin(p.t * 5) > 0 ? '#fff2ae' : '#ffb347',
      lift = s - R(up * 4),
      fist = [308 + up * 14 - p.hit * 18, 150 + s - up * 64 + p.hit * 12],
      elbow = [(SHOULDER[0] + fist[0]) / 2, (SHOULDER[1] + fist[1]) / 2 + 12];
    for (const [x, y, r, seed] of LEGS) lump(x, y, r, seed);
    for (const [x, y, r, seed] of BACK_ARM) lump(x, y + s, r, seed);
    const [[x, y, r, seed], ...shoulders] = TRUNK;
    lump(x, y + s, r, seed);
    crack(
      [
        [360, 100 + s],
        [378, 126 + s],
        [370, 146 + s],
        [388, 168 + s],
      ],
      glow,
    );
    crack(
      [
        [378, 126 + s],
        [406, 120 + s],
        [420, 140 + s],
      ],
      glow,
    );
    ell(388, 132 + s, 11 + sin(p.t * 4) * 2, 11, '#e8481f');
    ell(388, 132 + s, 6, 6, glow);
    for (const [sx, sy, sr, sseed] of shoulders) lump(sx, sy + s, sr, sseed);
    lump(HEAD[0], HEAD[1] + lift, HEAD[2], HEAD[3]);
    face(HEAD[0], HEAD[1] + lift, p, up * 4 + p.hit * 5);
    lump(SHOULDER[0], SHOULDER[1] + s, SHOULDER[2], SHOULDER[3]);
    lump(elbow[0], elbow[1], 17, 31);
    lump(fist[0], fist[1], 26, 32);
    crack(
      [
        [fist[0] - 12, fist[1] - 6],
        [fist[0] + 2, fist[1] + 2],
        [fist[0] + 12, fist[1] - 8],
      ],
      glow,
    );
  },
  /** It falls apart into a heap of cold coal, and the presents it had taken come out of it. */
  beaten(p) {
    const pieces = [...BACK_ARM, ...TRUNK, ...LEGS, SHOULDER, [317, 132, 17, 31, 342, 206], [308, 150, 26, 32, 302, 200], HEAD];
    let head;
    for (const [i, [x, y, r, seed, tx, ty]] of pieces.entries()) {
      /* Each one a little after the other, from below. */
      const k = clamp((p.off - (i % 5) * 0.07) / (CRUMBLE - 0.3)),
        cx = lerp(x, tx, k),
        cy = lerp(y, ty, k * k) - Math.abs(sin(clamp(k * 1.4 - 0.4) * PI)) * 6,
        size = lerp(r, r * 0.8, k);
      lump(cx, cy, size, seed);
      head = [cx, cy];
    }
    face(head[0], head[1], p, 0);
    presents(p);
  },
};
