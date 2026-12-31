import { G, W, H, R, sin, cos, PI, lerp, rng, rect, ell, poly, along, limb, gradient, ease, clamp } from '../engine/pixels.js';

/* A flying saucer that takes a cow away, against farmers. */
/** The cow, at (378, cy), moving its legs. */
const cow = (t, cy) => {
  ell(378, cy, 15, 9, '#f4f0ea');
  ell(384, cy - 2, 5, 4, '#2a2230');
  ell(371, cy + 3, 4, 3, '#2a2230');
  ell(361, cy - 5, 7, 6, '#f4f0ea');
  ell(356, cy - 3, 4, 4, '#f0a6b8');
  rect(360, cy - 7, 2, 2, '#1a1220');
  rect(355, cy - 12, 2, 3, '#e8d8a0');
  rect(364, cy - 12, 2, 3, '#e8d8a0');
  ell(368, cy - 9, 3, 2, '#2a2230');
  for (const [x, a] of [
    [368, 1],
    [374, -1],
    [384, 1],
    [389, -1],
  ]) {
    const q = sin(t * 7) * 2 * a;
    limb(
      [
        [x, cy + 7],
        [x + q, cy + 11],
        [x + q * 1.5, cy + 15],
      ],
      1.6,
      1.4,
      '#e0d8d0',
      8,
    );
    rect(x + q * 1.5 - 1, cy + 15, 3, 2, '#2a2230');
  }
  limb(
    [
      [392, cy - 3],
      [398, cy - 8],
      [401, cy - 3 + sin(t * 5) * 3],
    ],
    1,
    1,
    '#f4f0ea',
    12,
  );
};

export const boss = {
  close: 134,
  names: { es: 'Nave del Cerebrón', en: 'Brainiac Mothership' },
  accent: '#8df04a',
  fighters: 'farmer',
  shot: 'ray',
  music: 42,
  ground: '#3a4a2a',
  background() {
    gradient(['#050a1e', '#0c1a3a', '#16345a', '#2a5a72'], 0, 168);
    const r = rng(33);
    for (let i = 0; i < 110; i++) rect(r() * W, r() * 130, 1, 1, i % 5 ? '#cfe0ff' : '#ffe9a8');
    for (let i = 0; i < 60; i++) {
      const k = r();
      rect(120 + k * 240 + r() * 26, 10 + k * 70 + r() * 26, 2, 1, '#3f5f9a');
    }
    ell(254, 56, 17, 17, '#f4f0d8');
    ell(248, 52, 4, 4, '#d4ceb0');
    ell(259, 62, 3, 3, '#d4ceb0');
    poly(
      [
        [0, 172],
        [0, 140],
        [90, 126],
        [200, 146],
        [330, 130],
        [480, 148],
        [480, 172],
      ],
      '#0f2a36',
    );
    poly(
      [
        [0, 172],
        [0, 156],
        [130, 146],
        [280, 160],
        [480, 150],
        [480, 172],
      ],
      '#0b1f28',
    );
    poly(
      [
        [24, 176],
        [24, 122],
        [58, 96],
        [92, 122],
        [92, 176],
      ],
      '#a8323a',
    );
    poly(
      [
        [92, 122],
        [92, 176],
        [132, 176],
        [132, 126],
      ],
      '#7c2030',
    );
    poly(
      [
        [18, 124],
        [58, 92],
        [98, 124],
        [93, 129],
        [58, 101],
        [23, 129],
      ],
      '#e8e0d0',
    );
    poly(
      [
        [58, 92],
        [102, 96],
        [138, 126],
        [98, 124],
      ],
      '#4a2634',
    );
    rect(44, 140, 28, 36, '#5a1a26');
    for (let i = 0; i < 28; i++) {
      rect(44 + i, 140 + i * 1.28, 2, 2, '#e8e0d0');
      rect(71 - i, 140 + i * 1.28, 2, 2, '#e8e0d0');
    }
    rect(44, 139, 28, 2, '#e8e0d0');
    rect(43, 139, 2, 37, '#e8e0d0');
    rect(71, 139, 2, 37, '#e8e0d0');
    rect(52, 112, 12, 12, '#ffd27a');
    rect(57, 112, 2, 12, '#e8e0d0');
    rect(152, 108, 22, 68, '#7e8ba0');
    rect(152, 108, 7, 68, '#a8b4c6');
    ell(163, 108, 11, 9, '#a8b4c6');
    for (let i = 0; i < 5; i++) rect(152, 120 + i * 11, 22, 1, '#566278');
    gradient(['#2c4a2a', '#3d6030', '#527a38'], 170, H);
    for (let i = 0; i < 260; i++) {
      const y = 172 + r() ** 1.2 * 96;
      rect(r() * W, y, 1, 2 + (y - 170) * 0.04, r() > 0.5 ? '#6f9a44' : '#274422');
    }
    for (let x = 196; x < W; x += 9) {
      const h = 20 + r() * 12;
      rect(x, 176 - h, 2, h, '#4a7a34');
      poly(
        [
          [x, 176 - h * 0.6],
          [x - 6, 170 - h * 0.8],
          [x + 1, 176 - h * 0.45],
        ],
        '#5f9440',
      );
      poly(
        [
          [x + 2, 176 - h * 0.5],
          [x + 8, 170 - h * 0.7],
          [x + 1, 176 - h * 0.35],
        ],
        '#3d662c',
      );
      if (r() > 0.4) rect(x + 1, 166 - h * 0.5, 3, 5, '#f0c84a');
    }
    for (let x = 2; x < 200; x += 24) {
      rect(x, 166, 4, 16, '#d8cfb8');
      rect(x, 166, 1, 16, '#fff8e4');
    }
    rect(0, 170, 200, 3, '#d8cfb8');
    rect(0, 176, 200, 2, '#d8cfb8');
    for (const [x, y] of [
      [258, 250],
      [22, 252],
    ]) {
      ell(x, y, 17, 12, '#c99a34');
      ell(x, y - 1, 15, 10, '#eec45a');
      ell(x, y - 1, 9, 6, '#c99a34');
      ell(x, y - 1, 7, 4, '#eec45a');
    }
  },
  weather(t, p) {
    if (p.off >= 0) return;
    const s = sin(t * 1.3) * 4,
      a = 0.5 + 0.5 * sin(t * 5);
    poly(
      [
        [350, 130 + s],
        [394, 130 + s],
        [432, 196],
        [312, 196],
      ],
      '#b8ff6a2e',
    );
    poly(
      [
        [360, 130 + s],
        [384, 130 + s],
        [412, 196],
        [332, 196],
      ],
      a > 0.5 ? '#dcffa83c' : '#dcffa830',
    );
    ell(372, 196, 60, 9, '#d4ff9a55');
    for (let i = 0; i < 12; i++) {
      const k = (t * 0.5 + i / 12) % 1;
      rect(372 + sin(i * 9) * lerp(44, 14, k), 194 - k * 74, 2, 2, '#eaffc0');
    }
  },
  mouth: (p) => [300, 138 + sin(p.t * 1.3) * 4],
  core: [372, 108],
  draw(p) {
    let s = sin(p.t * 1.3) * 4 - p.wind * 4 + p.hit * 3;
    const m = '#94a3bd',
      d = '#5b6883',
      k = '#333d55',
      l = '#d6e0f0',
      g = '#79d14a',
      gd = '#3f8a3a',
      gl = '#b6f07a';
    if (p.off < 0) cow(p.t, 164 + sin(p.t * 1.1) * 7);
    s += 5;
    ell(372, 74 + s, 47, 42, '#24506a');
    ell(372, 74 + s, 45, 40, '#17364e');
    ell(376, 66 + s, 33, 24, gd);
    ell(373, 63 + s, 31, 22, g);
    for (let i = 0; i < 6; i++)
      limb(
        [
          [348 + i * 9, 48 + s + Math.abs(i - 2.5) * 2],
          [352 + i * 9 + sin(p.t * 3 + i) * 1.5, 56 + s],
          [347 + i * 9, 64 + s],
        ],
        1.2,
        1.2,
        gd,
        16,
      );
    ell(360, 50 + s, 9, 5, gl);
    ell(374, 84 + s, 24, 18, gd);
    ell(372, 82 + s, 23, 17, g);
    for (const [x, r] of [
      [359, 8],
      [385, 9],
    ]) {
      ell(x, 80 + s, r, r + 2, '#150c1e');
      ell(x - 1, 81 + s, r - 3, r - 1, p.wind + p.hit > 0.3 ? '#c8322e' : '#5a2a8a');
      rect(x - 4, 75 + s, 3, 3, '#fff');
    }
    const o = 1 + p.wind * 3 + p.hit * 5;
    ell(370, 95 + s, 8, o, '#1c2a14');
    if (o > 3) for (let i = 0; i < 3; i++) rect(365 + i * 4, 95 + s - o + 1, 2, 2, '#fff');
    for (const [a, b] of [
      [354, 1],
      [392, -1],
    ]) {
      limb(
        [
          [a, 48 + s],
          [a - 8 * b, 40 + s],
          [a - 10 * b, 37 + s + sin(p.t * 4) * 1.5],
        ],
        1,
        1,
        gd,
        10,
      );
      ell(a - 10 * b, 37 + s + sin(p.t * 4) * 1.5, 3, 3, '#ffe04a');
    }
    rect(337, 54 + s, 4, 22, '#ffffff66');
    rect(343, 46 + s, 3, 7, '#ffffff66');
    const u = s + 5;
    ell(372, 112 + u, 92, 20, k);
    ell(372, 106 + u, 96, 21, d);
    ell(372, 102 + u, 94, 19, m);
    ell(366, 97 + u, 80, 12, l);
    ell(372, 98 + u, 56, 11, m);
    ell(372, 97 + u, 50, 9, d);
    for (let i = 0; i < 11; i++) {
      const a = 0.12 + (i / 10) * (PI - 0.24),
        on = (R(p.t * 6) + i) % 3 === 0;
      ell(372 - cos(a) * 84, 107 + u + sin(a) * 13, 4, 3.4, k);
      ell(372 - cos(a) * 84, 106 + u + sin(a) * 13, 3, 2.6, on ? '#fff6a0' : ['#ff5a7a', '#5ad8ff', '#8df04a'][i % 3]);
    }
    ell(372, 124 + u, 34, 8, k);
    ell(372, 123 + u, 28, 5, '#d4ff9a');
    const c = [
      [330, 118 + u],
      [318, 126 + u],
      [312 - p.hit * 5 + p.wind * 8, 128 + u],
    ];
    limb(c, 7, 6, k, 12);
    limb(c, 5, 4, m, 12, 0, -0.3);
    const q = c[2];
    rect(q[0] - 14, q[1] - 6, 16, 12, d);
    rect(q[0] - 14, q[1] - 6, 16, 3, l);
    ell(q[0] - 14, q[1], 4 + p.wind * 5, 6 + p.wind * 5, p.wind + p.hit > 0.1 ? '#d4ff9a' : '#6fe03a');
    const claw = [
      [416, 118 + u],
      [440, 134 + u],
      [446 + sin(p.t * 2) * 5, 156 + u],
    ];
    limb(claw, 5, 4, k, 16);
    for (let i = 1; i < 6; i++) {
      const e = along(claw, i / 6);
      ell(e[0], e[1], 3, 3, m);
    }
    const e = claw[2];
    for (const a of [-1, 1]) limb([e, [e[0] + a * 9, e[1] + 7], [e[0] + a * 4, e[1] + 16]], 3, 1.2, l, 12);
  },
  /** It lets the cow go and flies away. */
  beaten(p) {
    const fall = ease(p.off / 0.7),
      away = clamp((p.off - 0.5) / 1.5) ** 2;
    if (away < 1) {
      G.save();
      G.translate(R(away * 170), R(-away * 230 + sin(p.t * 9) * 3));
      this.draw(p);
      for (let i = 0; i < 4; i++) {
        const q = (p.t * 0.8 + i / 4) % 1;
        ell(330 - q * 20, 110 - q * 30, 4 + q * 8, 4 + q * 7, q < 0.6 ? '#6b6f8499' : '#6b6f8444');
      }
      G.restore();
    }
    /* In the victory it is in front, not here. */
    if (p.won) return;
    ell(372, 204, 24, 4, '#0005');
    cow(p.t * 0.6, lerp(164, 184, fall) - Math.abs(sin(p.t * 5)) * (fall >= 1 ? 6 : 0));
  },
  party(p) {
    const hop = Math.abs(sin(p.t * 5)) * 7;
    ell(136, 214, 40, 6, '#0006');
    G.save();
    G.translate(138, 186 - hop);
    G.scale(1.8, 1.8);
    G.translate(-378, -164);
    cow(p.t, 164);
    poly([[352, 152], [358, 138], [365, 153]], '#ff4f8a');
    ell(358, 137, 3, 3, '#ffd75e');
    G.restore();
  },
};
