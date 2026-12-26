import { G, W, H, R, sin, cos, PI, lerp, clamp, ease, rng, rect, ell, poly, limb, gradient } from '../engine/pixels.js';

/*
 * The streamer: a golden knight on an armored horse, against knights. The face is the picture of the streamer, which the engine paints at the
 * place that `face` says; without one, the helmet is closed and only its eyes shine.
 */
const GOLD = '#f0b429',
  DEEP = '#a8641a',
  DARK = '#6b3812',
  LIGHT = '#ffe58a',
  SHINE = '#fff8d8',
  CLOTH = '#7a2bd0',
  CLOTH_DARK = '#4c1790',
  COAT = '#f1ecf7',
  COAT_DARK = '#b7aacb';
/** The size of the picture. */
const FACE = 36,
  /** How much lower everything stands: the duel looks closer, and the bar of its life would cover the picture. */
  SINK = 8;
const sunk = (work) => {
  G.save();
  G.translate(0, SINK);
  work();
  G.restore();
};

/** Moves points of the resting pose: they turn `a` around (ox, oy) and go (dx, dy) further. Shapes painted through it. */
const placed = (ox, oy, a, dx = 0, dy = 0) => {
  const c = cos(a),
    s = sin(a);
  const at = (x, y) => [ox + (x - ox) * c - (y - oy) * s + dx, oy + (x - ox) * s + (y - oy) * c + dy];
  const all = (pts) => pts.map(([x, y]) => at(x, y));
  return {
    at,
    ell: (x, y, rx, ry, k) => ell(...at(x, y), rx, ry, k),
    poly: (pts, k) => poly(all(pts), k),
    limb: (pts, ...rest) => limb(all(pts), ...rest),
  };
};

/** Where everything is now. Once beaten, the horse throws the rider and runs away. */
const pose = (p) => {
  const beaten = p.off >= 0,
    off = Math.max(0, p.off),
    breath = beaten ? 0 : sin(p.t * 2) * 1.4,
    rear = beaten ? sin(clamp(off / 0.7) * PI) * 0.42 : p.wind * 0.2 - p.hit * 0.03,
    run = beaten ? Math.max(0, off - 0.45) : 0;
  const horse = placed(432, 196, rear, beaten ? run * run * 190 : -p.hit * 12, breath * 0.5);
  if (!beaten) {
    const [hx, hy] = horse.at(402, 122);
    return { horse, run, seated: true, rider: placed(402, 122, rear * 0.35 - p.hit * 0.1, hx - 402, hy - 122 + breath * 0.5) };
  }
  /* A turn in the air, and sitting on the ground. */
  const k = clamp(off / 0.85),
    x = lerp(0, -50, k),
    y = lerp(0, 66, k) - sin(k * PI) * 52;
  return { horse, run, seated: false, rider: placed(402, 100, -k * PI * 2, x, y), landed: k >= 1 };
};
/** The middle of the head. */
const headOf = (p) => {
  const { rider, landed } = pose(p);
  if (landed) return [354, 146 + R(sin(p.t * 3))];
  const [x, y] = rider.at(400, 68);
  return [R(x), R(y)];
};
/** The lance: its hand, its direction, and its point. */
const lanceOf = (p) => {
  const { rider } = pose(p),
    [x, y] = rider.at(382 - p.hit * 10 + p.wind * 10, 112 - p.wind * 6),
    a = PI + 0.74 + p.wind * 0.2 - p.hit * 0.86;
  return { x, y, a, to: (k, side = 0) => [x + cos(a) * k - sin(a) * side, y + sin(a) * k + cos(a) * side] };
};

const aura = (p) => {
  const off = Math.max(0, p.off),
    force = (p.off >= 0 ? clamp(1 - off * 3) : 1) * (0.85 + p.wind * 0.5 + (1 - p.life) * 0.35);
  if (force <= 0.02) return;
  /* Tongues of light that rise from the back of the horse and the rider. */
  const from = [
    [306, 124, 16],
    [326, 100, 20],
    [348, 132, 24],
    [362, 172, 22],
    [372, 104, 26],
    [384, 72, 28],
    [402, 58, 32],
    [420, 74, 28],
    [432, 108, 26],
    [446, 140, 24],
    [458, 170, 20],
    [408, 176, 26],
  ];
  const hot = p.life < 0.35;
  const tones = hot
    ? [
        ['#d0281038', 1.35],
        ['#d8501050', 1],
        ['#e0903070', 0.7],
      ]
    : [
        ['#c25a0a30', 1.25],
        ['#c8780a48', 0.95],
        ['#d8a83c70', 0.66],
      ];
  const { rider, horse } = pose(p);
  /* Light adds up: over the night it would look like mud. */
  G.globalCompositeOperation = 'lighter';
  for (const [tone, size] of tones)
    from.forEach(([x0, y0, r0], i) => {
      const [x, y] = (y0 < 110 && x0 > 366 && x0 < 430 ? rider : horse).at(x0, y0),
        r = r0 * size * (0.8 + force * 0.25),
        beat = (p.t * 2.2 + i * 0.37) % 1,
        tall = r * (1.5 + sin(p.t * 9 + i * 2.1) * 0.25 + force * 0.5),
        lean = sin(p.t * 5 + i) * 5 + (x - 390) * 0.12;
      poly(
        [
          [x - r, y + r * 0.3],
          [x - r * 0.72, y - r * 0.5],
          [x - r * 0.4 + lean * 0.4, y - tall * 0.75],
          [x + lean, y - tall],
          [x + r * 0.3 + lean * 0.4, y - tall * 0.6],
          [x + r * 0.78, y - r * 0.42],
          [x + r, y + r * 0.3],
          [x, y + r * 0.8],
        ],
        tone,
      );
      if (size > 1.1) rect(x + lean + sin(i * 3 + p.t) * r * 0.5, y - tall - beat * 26, 2, 3 - beat * 2, hot ? '#ffb36a' : '#ffe79a');
    });
  G.globalCompositeOperation = 'source-over';
};

const drawHorse = (p, { horse, run, seated }) => {
  const h = horse,
    step = run > 0 ? run * 22 : 0,
    lift = clamp(p.wind * 1.2 + (p.off >= 0 && p.off < 0.7 ? 1 : 0)),
    paw = !lift && !step ? Math.max(0, sin(p.t * 1.7)) * 5 : 0;
  /* A back hoof stays on the ground while the horse rears; a front one goes up with it. */
  const leg = (hip, hoof, far, front, phase) => {
    const c = far ? COAT_DARK : COAT,
      a = h.at(...hip);
    let b = front ? h.at(hoof[0] - lift * 10, hoof[1] - lift * 20 - (far ? 0 : paw)) : [hoof[0] + (h.at(432, 196)[0] - 432), hoof[1]];
    if (step) b = [a[0] + (hoof[0] - hip[0]) + sin(step + phase) * 20, Math.min(197, hoof[1] - Math.max(0, cos(step + phase)) * 16)];
    const knee = [(a[0] + b[0]) / 2 + (front ? -5 - lift * 9 : 5), (a[1] + b[1]) / 2 - (front ? paw * 0.4 : 0)];
    limb([a, knee, b], 9, 4.5, shaded(c), 18);
    limb([a, knee, b], 7.4, 3.2, c, 18, -0.12, -0.05);
    ell(...knee, 5, 5, far ? DEEP : GOLD);
    rect(b[0] - 6, b[1] - 5, 11, 6, far ? DARK : DEEP);
    rect(b[0] - 6, b[1] - 5, 11, 2, far ? DEEP : GOLD);
  };
  const shaded = (c) => (c === COAT ? '#9c8fb4' : '#7f7299');
  const sway = sin(p.t * 2.2);
  /* Tail. */
  h.limb(
    [
      [450, 128],
      [468, 136 + sway * 2],
      [470, 160 + sway * 4],
      [462, 180 + sway * 5],
    ],
    8,
    2,
    '#e09a2a',
    22,
  );
  h.limb(
    [
      [450, 127],
      [466, 135 + sway * 2],
      [467, 158 + sway * 4],
    ],
    5,
    1.5,
    '#ffd65c',
    20,
  );
  leg([428, 154], [440, 196], true, false, 1);
  leg([364, 154], [374, 196], true, true, 4);
  leg([442, 152], [454, 197], false, false, 0);
  leg([352, 154], [348, 197], false, true, 3);
  /* Body, and the cloth over it. */
  h.ell(432, 140, 25, 23, '#9c8fb4');
  h.ell(431, 138, 23, 21, COAT);
  h.ell(358, 140, 23, 23, '#9c8fb4');
  h.ell(356, 138, 21, 21, COAT);
  h.ell(396, 142, 40, 22, COAT);
  const hem = (x, i) => [x, 170 + sin(p.t * 3 + i * 0.9) * 2 + (i % 2 ? 6 : 0) + (run ? sin(step + i) * 3 : 0)];
  const edge = Array.from({ length: 13 }, (_, i) => hem(457 - i * 10, i));
  h.poly([[340, 122], [362, 116], [398, 122], [440, 117], [456, 130], ...edge, [334, 146]], CLOTH_DARK);
  h.poly([[342, 124], [362, 118], [398, 124], [438, 119], [452, 131], ...edge.map(([x, y]) => [x - 1, y - 4]), [336, 146]], CLOTH);
  h.poly(
    [
      [342, 124],
      [362, 118],
      [398, 124],
      [438, 119],
      [444, 125],
      [398, 131],
      [362, 125],
      [340, 132],
    ],
    '#a45cf0',
  );
  edge.forEach(([x, y], i) => {
    if (i) for (let k = 0; k <= 1; k += 0.2) h.ell(lerp(edge[i - 1][0], x, k), lerp(edge[i - 1][1], y, k) - 3, 1.6, 1.6, GOLD);
  });
  for (const [k, r] of [
    [DEEP, 3.6],
    [GOLD, 2.2],
  ])
    h.limb(
      [
        [337, 126],
        [346, 136],
        [366, 134],
        [384, 124],
      ],
      r,
      r,
      k,
      30,
    );
  /* The play sign of the banners. */
  for (const x of [354, 436]) {
    h.ell(x, 152, 9.5, 9.5, DEEP);
    h.ell(x, 152, 8, 8, GOLD);
    h.poly(
      [
        [x - 3, 147],
        [x + 6, 152],
        [x - 3, 157],
      ],
      '#3a1070',
    );
  }
  /* Neck and head. */
  const nod = seated ? sin(p.t * 1.7) * 1.5 - p.hit * 3 : 0;
  const neck = [
    [364, 118],
    [348, 107],
    [334, 90 + nod],
  ];
  for (let i = 0; i < 9; i++) {
    const k = i / 8,
      x = lerp(368, 340, k),
      y = lerp(118, 78 + nod, k);
    h.poly(
      [
        [x - 8, y - 6],
        [x + 13 + sin(p.t * 4 + i) * 3, y - 1 + i * 0.2],
        [x + 4, y + 12],
      ],
      i % 2 ? '#ffd65c' : '#e09a2a',
    );
  }
  h.limb(neck, 14, 11, '#9c8fb4', 22);
  h.limb(neck, 12.4, 9.5, COAT, 22, -0.05, -0.05);
  for (let i = 0; i < 5; i++) {
    const x = lerp(362, 340, i / 4),
      y = lerp(118, 84 + nod, i / 4);
    h.ell(x, y, 9 - i * 0.6, 6, DEEP);
    h.ell(x - 1, y - 1, 7.6 - i * 0.6, 4.6, i % 2 ? GOLD : '#ffcf4a');
  }
  h.poly(
    [
      [336, 80 + nod],
      [342, 64 + nod],
      [346, 82 + nod],
    ],
    COAT_DARK,
  );
  h.poly(
    [
      [329, 80 + nod],
      [333, 63 + nod],
      [339, 80 + nod],
    ],
    COAT,
  );
  const skull = [
    [334, 88 + nod],
    [320, 97 + nod],
    [306, 112 + nod],
  ];
  h.limb(skull, 13, 8, '#9c8fb4', 20);
  h.limb(skull, 11.5, 6.6, COAT, 20, -0.05, -0.1);
  h.poly(
    [
      [338, 76 + nod],
      [326, 80 + nod],
      [308, 98 + nod],
      [303, 108 + nod],
      [310, 109 + nod],
      [322, 98 + nod],
      [338, 90 + nod],
    ],
    DEEP,
  );
  h.poly(
    [
      [336, 77 + nod],
      [326, 81 + nod],
      [309, 98 + nod],
      [305, 106 + nod],
      [311, 105 + nod],
      [322, 94 + nod],
      [336, 87 + nod],
    ],
    GOLD,
  );
  h.poly(
    [
      [321, 84 + nod],
      [308, 66 + nod],
      [328, 80 + nod],
    ],
    SHINE,
  );
  h.ell(326, 92 + nod, 3, 3, '#1a0f24');
  h.ell(325, 91 + nod, 1, 1, p.wind + p.hit > 0.3 ? '#ffdf5a' : '#fff');
  h.ell(302, 113 + nod, 1.6, 1.6, '#4a3a60');
  h.limb(
    [
      [308, 116 + nod],
      [326, 118 + nod],
      [352, 120],
      [374, 114],
    ],
    1.4,
    1.4,
    DARK,
    40,
  );
  if (!seated) return;
  h.poly(
    [
      [382, 118],
      [424, 118],
      [430, 108],
      [434, 122],
      [418, 128],
      [386, 128],
      [376, 112],
    ],
    DARK,
  );
};

const drawLance = (p) => {
  const { to } = lanceOf(p);
  poly([to(-26, -2.5), to(10, -4), to(108, -0.8), to(112, 0), to(108, 0.8), to(10, 4), to(-26, 2.5)], DEEP);
  poly([to(-25, -1.5), to(10, -3), to(106, -0.6), to(106, 0.4), to(10, 1.5), to(-25, 0.6)], SHINE);
  for (let i = 0; i < 7; i++) {
    const k = 20 + i * 12,
      w = 3.6 - i * 0.4;
    poly([to(k, -w), to(k + 4, -w), to(k + 9, w), to(k + 5, w)], CLOTH);
  }
  ell(...to(-26), 4, 4, DEEP);
  ell(...to(-26), 2.6, 2.6, GOLD);
  const g = to(8);
  poly([to(4, -9), to(10, -10), to(15, 0), to(10, 10), to(4, 9)], DEEP);
  poly([to(5, -8), to(9, -8.5), to(13, 0), to(9, 8), to(5, 7)], GOLD);
  ell(g[0], g[1], 3, 3, LIGHT);
  /* A pennant. */
  const f = (k, side) => {
    const [x, y] = to(k, side);
    return [x + sin(p.t * 6 + k) * 1.5, y + sin(p.t * 7 + side) * 1.5];
  };
  poly([to(84, 1), to(66, 2), f(60, 20), f(72, 13), f(78, 22)], '#e0394f');
  const load = Math.max(p.wind, p.hit);
  if (load > 0.05) {
    const [x, y] = to(110),
      r = load * (9 + sin(p.t * 30) * 1.5);
    ell(x, y, r * 1.7, r * 1.7, '#ffc93c55');
    ell(x, y, r, r, '#ffe58a');
    ell(x, y, r * 0.55, r * 0.55, '#ffffff');
    for (let i = 0; i < 6; i++) {
      const a = p.t * 5 + (i * PI) / 3,
        d = r * 1.9 + (1 - p.wind) * 4;
      rect(x + cos(a) * d, y + sin(a) * d, 2, 2, SHINE);
    }
  }
};

const drawHelmet = (p, [x, y]) => {
  const furious = p.life < 0.35;
  /* Wings, a crown, and a gold frame around the face. */
  for (const side of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const flap = sin(p.t * 3) * 1.5;
      poly(
        [
          [x + side * 21, y - 4 + i * 5],
          [x + side * (40 - i * 4), y - 26 + i * 8 - flap],
          [x + side * (35 - i * 3), y - 9 + i * 7 - flap * 0.5],
          [x + side * 21, y + 3 + i * 5],
        ],
        i % 2 ? '#e4d3a4' : SHINE,
      );
    }
  poly(
    [
      [x - 24, y - 14],
      [x - 16, y - 23],
      [x + 16, y - 23],
      [x + 24, y - 14],
      [x + 25, y + 12],
      [x + 17, y + 23],
      [x - 17, y + 23],
      [x - 25, y + 12],
    ],
    DEEP,
  );
  poly(
    [
      [x - 22, y - 13],
      [x - 15, y - 21],
      [x + 14, y - 21],
      [x + 22, y - 13],
      [x + 22, y + 11],
      [x + 15, y + 21],
      [x - 16, y + 21],
      [x - 23, y + 11],
    ],
    GOLD,
  );
  rect(x - 20, y - 15, 3, 24, LIGHT);
  for (let i = -2; i <= 2; i++) {
    const tall = i ? (Math.abs(i) === 1 ? 7 : 9) : 12;
    poly(
      [
        [x + i * 8 - 5, y - 21],
        [x + i * 8, y - 21 - tall],
        [x + i * 8 + 5, y - 21],
      ],
      i % 2 ? GOLD : LIGHT,
    );
    ell(x + i * 8, y - 21 - tall, 2, 2, i % 2 ? '#7fe0ff' : '#ff4b6b');
  }
  rect(x - 21, y - 22, 42, 4, LIGHT);
  rect(x - 21, y - 19, 42, 1, DEEP);
  /* The closed helmet, which the picture covers. */
  const s = FACE / 2;
  rect(x - s - 1, y - s + 1, FACE + 2, FACE - 4, DARK);
  rect(x - s + 3, y + s - 4, FACE - 6, 5, DARK);
  rect(x - s, y - s + 1, FACE, FACE - 5, DEEP);
  rect(x - s + 3, y + s - 5, FACE - 6, 5, DEEP);
  rect(x - s, y - 7, FACE, 9, '#150a1c');
  for (const e of [-9, 5]) {
    rect(x + e, y - 5, 6, 4, furious ? '#ff5a3a' : '#ffd23f');
    rect(x + e + 1, y - 4, 3, 2, '#fff');
  }
  for (let i = 0; i < 5; i++) rect(x - 11 + i * 5, y + 6, 2, 8, '#150a1c');
  rect(x - 1, y - s + 1, 2, 11, LIGHT);
};

/** A shoulder guard of three plates. */
const plates = (b, x, y, side) => {
  for (let i = 2; i >= 0; i--) {
    const w = 10 - i,
      top = y - 9 + i * 6;
    b.poly(
      [
        [x - w, top + 3],
        [x - w + 4, top],
        [x + w - 4, top],
        [x + w, top + 3],
        [x + w + side * i, top + 10],
        [x - w + side * i, top + 10],
      ],
      DARK,
    );
    b.poly(
      [
        [x - w + 1, top + 4],
        [x - w + 4, top + 1],
        [x + w - 4, top + 1],
        [x + w - 1, top + 4],
        [x + w - 1 + side * i, top + 8],
        [x - w + 1 + side * i, top + 8],
      ],
      i % 2 ? '#d99a22' : GOLD,
    );
    b.poly(
      [
        [x - w + 2, top + 4],
        [x - w + 4, top + 2],
        [x + w - 6, top + 2],
        [x + w - 8, top + 4],
      ],
      LIGHT,
    );
  }
};
const drawRider = (p, body) => {
  const { rider: b, seated, landed } = body,
    sway = sin(p.t * 2.6) * 4 + p.hit * 6;
  if (landed) {
    /* On the ground, with the legs ahead. */
    const x = 352,
      y = 176;
    ell(x + 2, 196, 34, 5, '#0004');
    for (const [d, c, l] of [
      [4, DARK, DEEP],
      [0, DEEP, GOLD],
    ]) {
      limb(
        [
          [x, y + 8],
          [x - 20, y + 6 - d],
          [x - 36, y + 16 - d],
        ],
        9,
        6,
        c,
        18,
      );
      limb(
        [
          [x, y + 7],
          [x - 20, y + 5 - d],
          [x - 36, y + 15 - d],
        ],
        7,
        4.5,
        l,
        18,
      );
      ell(x - 40, y + 13 - d, 4, 7, c);
    }
    poly(
      [
        [x + 8, y - 10],
        [x + 22, y - 8],
        [x + 44, y + 18],
        [x + 14, y + 21],
      ],
      '#8e1f3c',
    );
    poly(
      [
        [x + 8, y - 10],
        [x + 20, y - 7],
        [x + 36, y + 17],
        [x + 14, y + 19],
      ],
      '#e0394f',
    );
    ell(x - 20, y + 5, 6, 6, DEEP);
    ell(x - 21, y + 4, 4.6, 4.6, LIGHT);
    poly(
      [
        [x - 15, y - 14],
        [x + 19, y - 14],
        [x + 21, y + 4],
        [x + 16, y + 17],
        [x - 10, y + 17],
        [x - 17, y + 2],
      ],
      DARK,
    );
    poly(
      [
        [x - 14, y - 13],
        [x + 18, y - 13],
        [x + 19, y + 3],
        [x + 14, y + 15],
        [x - 9, y + 15],
        [x - 15, y + 2],
      ],
      GOLD,
    );
    poly(
      [
        [x - 14, y - 13],
        [x - 5, y - 13],
        [x - 8, y + 14],
        [x - 15, y + 2],
      ],
      LIGHT,
    );
    for (const d of [7, 11]) rect(x - 12, y + d, 28, 1, DARK);
    poly(
      [
        [x - 1, y - 6],
        [x + 9, y],
        [x - 1, y + 6],
      ],
      '#ff4b6b',
    );
    limb(
      [
        [x + 14, y - 8],
        [x + 24, y + 2],
        [x + 26, y + 16],
      ],
      6,
      5,
      DEEP,
      14,
    );
    plates(placed(0, 0, 0), x + 17, y - 7, 1);
    return;
  }
  /* Cape. */
  b.poly(
    [
      [404, 88],
      [424, 92],
      [452, 118 + sway],
      [470, 150 + sway * 1.4],
      [452, 146 + sway],
      [444, 158 + sway * 1.2],
      [428, 142 + sway * 0.6],
      [408, 128],
    ],
    '#8e1f3c',
  );
  b.poly(
    [
      [404, 88],
      [420, 91],
      [446, 118 + sway],
      [460, 143 + sway * 1.4],
      [444, 136 + sway],
      [424, 128 + sway * 0.4],
    ],
    '#e0394f',
  );
  /* The arm of the reins, behind. */
  b.limb(
    [
      [384, 100],
      [372, 110],
      [367, 115],
    ],
    6,
    4,
    DARK,
    14,
  );
  b.limb(
    [
      [384, 100],
      [372, 110],
      [367, 115],
    ],
    4.6,
    2.8,
    DEEP,
    14,
  );
  /* The leg, on the side that is seen. */
  const leg = seated
    ? [
        [404, 122],
        [386, 136],
        [390, 158],
      ]
    : [
        [404, 120],
        [386, 130],
        [372, 146],
      ];
  b.limb(leg, 11, 7, DEEP, 20);
  b.limb(leg, 9, 5.4, GOLD, 20, -0.1, -0.1);
  b.ell(leg[1][0], leg[1][1], 8, 8, DEEP);
  b.ell(leg[1][0] - 1, leg[1][1] - 1, 6, 6, LIGHT);
  b.ell(leg[2][0] - 5, leg[2][1] + 4, 11, 5, DEEP);
  b.ell(leg[2][0] - 6, leg[2][1] + 3, 9, 3.5, GOLD);
  /* Breastplate: hard edges, and plates one over the other. */
  for (let i = 2; i >= 0; i--) {
    const y = 117 + i * 5,
      w = 15 + i * 2.5;
    b.poly(
      [
        [401 - w, y],
        [401 + w, y],
        [402 + w, y + 6],
        [401, y + 9],
        [400 - w, y + 6],
      ],
      DARK,
    );
    b.poly(
      [
        [402 - w, y],
        [400 + w, y],
        [401 + w, y + 4],
        [401, y + 7],
        [401 - w, y + 4],
      ],
      i % 2 ? GOLD : '#d99a22',
    );
  }
  b.poly(
    [
      [383, 90],
      [419, 90],
      [422, 104],
      [416, 119],
      [401, 123],
      [386, 119],
      [379, 104],
    ],
    DARK,
  );
  b.poly(
    [
      [384, 91],
      [418, 91],
      [420, 104],
      [415, 117],
      [401, 121],
      [387, 117],
      [381, 104],
    ],
    GOLD,
  );
  b.poly(
    [
      [384, 91],
      [398, 91],
      [396, 119],
      [387, 116],
      [381, 104],
    ],
    '#ffcf4a',
  );
  b.poly(
    [
      [405, 91],
      [418, 91],
      [420, 104],
      [415, 117],
      [407, 119],
    ],
    '#cf8f22',
  );
  b.poly(
    [
      [384, 91],
      [390, 91],
      [386, 103],
      [388, 114],
      [382, 104],
    ],
    LIGHT,
  );
  b.poly(
    [
      [398, 100],
      [408, 106],
      [398, 112],
    ],
    DARK,
  );
  b.poly(
    [
      [399, 102],
      [406, 106],
      [399, 110],
    ],
    '#ff4b6b',
  );
  b.poly(
    [
      [386, 118],
      [416, 118],
      [416, 122],
      [386, 122],
    ],
    '#5a2a12',
  );
  b.poly(
    [
      [398, 117],
      [406, 117],
      [406, 123],
      [398, 123],
    ],
    LIGHT,
  );
  /* The far shoulder. */
  plates(b, 380, 95, -1);
};
/** The arm that holds the lance goes in front of everything. */
const drawArm = (p, { rider: b }) => {
  const { x, y } = lanceOf(p),
    shoulder = b.at(420, 99),
    elbow = [(shoulder[0] + x) / 2 + 9, Math.max(shoulder[1], y) + 9 - p.wind * 6];
  drawLance(p);
  limb([shoulder, elbow, [x, y]], 9, 6.5, DEEP, 20);
  limb([shoulder, elbow, [x, y]], 7.4, 5, GOLD, 20, -0.1, -0.15);
  ell(x, y, 7, 6.5, DEEP);
  ell(x - 1, y - 1, 5.4, 5, LIGHT);
  plates(b, 421, 97, 1);
};

const paint = (p) => {
  const body = pose(p),
    at = headOf(p),
    [hx] = body.horse.at(400, 196);
  ell(hx, 197, 62, 6, '#0005');
  drawHorse(p, body);
  drawRider(p, body);
  drawHelmet(p, at);
  if (body.seated) drawArm(p, body);
  if (!body.landed) return;
  /* Stars around the head, and the white flag. */
  for (let i = 0; i < 5; i++) {
    const a = p.t * 4 + (i * PI * 2) / 5,
      x = at[0] + cos(a) * 30,
      y = at[1] - 30 + sin(a) * 7;
    rect(x - 2, y, 5, 1, '#fff2ae');
    rect(x, y - 2, 1, 5, '#fff2ae');
    rect(x - 1, y - 1, 3, 3, '#ffd75e');
  }
  const up = ease((p.off - 0.9) * 4) * 34;
  rect(386, 176 - up, 2, 18 + up, '#c98544');
  poly(
    [
      [388, 176 - up],
      [412, 179 - up + sin(p.t * 6) * 2],
      [410, 194 - up + sin(p.t * 6 + 1) * 2],
      [388, 192 - up],
    ],
    '#ffffff',
  );
};

export const boss = {
  names: { es: 'El Streamer', en: 'The Streamer' },
  accent: '#ffc93c',
  fighters: 'knight',
  shot: 'light',
  close: 130,
  music: 43,
  stays: true,
  background() {
    gradient(['#070b24', '#141546', '#32246e', '#62368e', '#a94f8c'], 0, 160);
    const r = rng(31);
    for (let i = 0; i < 90; i++) rect(r() * W, r() * 95, 1, 1, i % 4 ? '#8f8fd0' : '#ffffff');
    /* Rays from behind the streamer. */
    G.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 11; i++) {
      const a = PI * 0.62 + i * 0.17,
        w = 0.035 + (i % 3) * 0.012;
      poly(
        [
          [396, 168],
          [396 + cos(a - w) * 460, 168 - Math.abs(sin(a - w)) * 460],
          [396 + cos(a + w) * 460, 168 - Math.abs(sin(a + w)) * 460],
        ],
        '#a050281c',
      );
    }
    G.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 9; i++) ell(r() * W, 96 + r() * 44, 34 + r() * 40, 3 + r() * 2, '#e07aa033');
    /* The castle. */
    const wall = (x, y, w, h, c, light) => {
      rect(x, y, w, h, c);
      rect(x, y, 3, h, light);
      for (let i = 0; i < w; i += 8) rect(x + i, y - 5, 5, 5, c);
    };
    const tower = (x, y, w, roof) => {
      wall(x, y, w, 172 - y, '#1d1648', '#30266a');
      if (roof) {
        poly(
          [
            [x - 5, y - 2],
            [x + w / 2, y - 36],
            [x + w + 5, y - 2],
          ],
          '#4c1790',
        );
        poly(
          [
            [x - 5, y - 2],
            [x + w / 2, y - 36],
            [x + w / 2 - 3, y - 2],
          ],
          '#6a2bb4',
        );
        rect(x + w / 2, y - 48, 1, 13, '#d9c7ff');
        poly(
          [
            [x + w / 2 + 1, y - 48],
            [x + w / 2 + 13, y - 44],
            [x + w / 2 + 1, y - 40],
          ],
          '#ffc93c',
        );
      }
      for (let k = y + 12; k < 145; k += 20) {
        rect(x + w / 2 - 2, k, 4, 8, '#ffcf6a');
        rect(x + w / 2 - 1, k - 1, 2, 1, '#ffcf6a');
      }
    };
    poly(
      [
        [0, 172],
        [0, 140],
        [70, 126],
        [150, 138],
        [260, 128],
        [360, 142],
        [480, 124],
        [480, 172],
      ],
      '#2a1c5c',
    );
    wall(176, 128, 130, 44, '#231a55', '#30266a');
    tower(170, 112, 22, true);
    tower(214, 96, 28, true);
    tower(264, 108, 22, true);
    tower(300, 122, 18, false);
    rect(222, 148, 14, 24, '#0d0a26');
    ell(229, 149, 7, 7, '#0d0a26');
    /* The stands, full of people, behind the fence of the tournament. */
    for (const [x, w] of [
      [-6, 162],
      [330, 160],
    ]) {
      rect(x, 138, w, 36, '#181038');
      for (let row = 0; row < 4; row++)
        for (let i = 0; i < w / 6; i++) {
          const a = x + i * 6 + (row % 2) * 3,
            y = 141 + row * 8 + R(r() * 2);
          rect(a, y + 3, 5, 5, ['#57408f', '#6d4a9c', '#443a86', '#80528f'][(r() * 4) | 0]);
          rect(a + 1, y, 3, 3, ['#c79a94', '#a87986', '#8a6480', '#d8b0a0'][(r() * 4) | 0]);
        }
      poly(
        [
          [x - 4, 138],
          [x + 6, 122],
          [x + w - 6, 122],
          [x + w + 4, 138],
        ],
        '#34186e',
      );
      for (let i = 0; i < w; i += 20)
        poly(
          [
            [x + i, 138],
            [x + i + 5, 122],
            [x + i + 14, 122],
            [x + i + 10, 138],
          ],
          '#7a2bd0',
        );
      for (let i = 0; i < w; i += 10) ell(x + i + 5, 138, 5, 3, i % 20 ? '#34186e' : '#7a2bd0');
    }
    gradient(['#4a3558', '#5d4360', '#775568'], 172, H);
    for (let i = 0; i < 150; i++) {
      const y = 176 + r() ** 1.2 * 92;
      rect(r() * W, y, 4 + (y - 170) * 0.16, 1, r() > 0.5 ? '#3f2d50' : '#8d6a7a');
    }
    for (let i = 0; i < 26; i++) {
      const x = r() * W,
        y = 186 + r() * 76;
      rect(x, y, 5, 2, '#46324f');
      rect(x + 1, y + 2, 3, 1, '#8d6a7a');
    }
    rect(0, 166, W, 3, '#c98f4a');
    rect(0, 169, W, 2, '#7a4a34');
    rect(0, 174, W, 2, '#a8703c');
    for (let x = 6; x < W; x += 24) {
      rect(x, 161, 5, 19, '#7a4a34');
      rect(x, 161, 2, 19, '#c98f4a');
    }
    for (const x of [160]) {
      rect(x, 92, 3, 88, '#3a2450');
      rect(x - 1, 89, 5, 4, '#ffc93c');
      poly(
        [
          [x + 3, 96],
          [x + 25, 96],
          [x + 25, 134],
          [x + 14, 127],
          [x + 3, 134],
        ],
        '#7a2bd0',
      );
      rect(x + 3, 96, 22, 2, '#ffc93c');
      poly(
        [
          [x + 10, 105],
          [x + 20, 111],
          [x + 10, 117],
        ],
        '#ffe58a',
      );
    }
  },
  weather(t, p) {
    /* Torches of the fence. */
    for (const x of [30, 126, 222, 270]) {
      rect(x, 150, 3, 14, '#5a3524');
      for (let i = 0; i < 4; i++) {
        const k = (t * 1.8 + i * 0.25 + x) % 1;
        ell(x + 1 + sin(t * 8 + i) * 1.4, 149 - k * 11, 4 - k * 3, 4 - k * 3, i % 2 ? '#ffb347' : '#ffe08a');
      }
    }
    if (p) sunk(() => aura(p));
    for (let i = 0; i < 22; i++) {
      const k = (t * (0.08 + (i % 4) * 0.03) + i * 0.171) % 1;
      rect(300 + ((i * 47) % 170) + sin(t * 1.5 + i) * 8, 200 - k * 175, 1 + (i % 3 === 0), 1 + (i % 3 === 0), i % 2 ? '#ffd75e' : '#fff2ae');
    }
  },
  mouth: (p) => {
    const [x, y] = lanceOf(p).to(110);
    return [x, y + SINK];
  },
  core: [392, 130],
  /** The picture of the streamer: its middle, its size, and its turn. */
  face(p) {
    const { landed } = pose(p),
      [x, y] = headOf(p);
    return { at: [x, y + SINK], size: FACE, turn: p.off >= 0 && !landed ? -clamp(p.off / 0.85) * PI * 2 : 0 };
  },
  draw: (p) => sunk(() => paint(p)),
};
