import { W, H, R, sin, lerp, rng, rect, ell, poly, along, limb, gradient } from '../engine/pixels.js';

export const boss = {
  names: { es: 'Kraken del Abismo', en: 'Kraken of the Deep' },
  accent: '#37d3c4',
  fighters: 'pirate',
  shot: 'ink',
  close: 142,
  music: 43,
  background() {
    gradient(['#0a1220', '#12243a', '#1c3f55', '#2f6670'], 0, 130);
    const r = rng(9);
    for (let i = 0; i < 16; i++) {
      const x = r() * W,
        y = r() * 46;
      ell(x, y, 44 + r() * 30, 9 + r() * 8, i % 2 ? '#0b1626' : '#142a40');
    }
    gradient(['#1d5560', '#123a4c', '#0b2436'], 126, 200);
    for (let i = 0; i < 90; i++) {
      const y = 130 + r() * 60;
      rect(r() * W, y, 5 + r() * 14, 1, r() > 0.6 ? '#4fa3a5' : '#1a4c5c');
    }
    for (let y = 178, i = 0; y < H; y += 11 + i * 1.2, i++) {
      rect(0, y, W, 12 + i * 2, ['#7a4e30', '#6e452a', '#80553a'][i % 3]);
      rect(0, y, W, 1, '#a87548');
      rect(0, y + 11 + i, W, 2, '#3d2417');
      for (let x = (i * 57) % 90; x < W; x += 90) {
        rect(x, y, 1, 12 + i, '#3d2417');
        rect(x + 3, y + 4, 1, 1, '#d8b070');
        rect(x - 3, y + 4, 1, 1, '#d8b070');
      }
      for (let k = 0; k < 9; k++) rect(r() * W, y + 3 + r() * 6, 12 + r() * 20, 1, '#5d3a24');
    }
    rect(0, 172, W, 5, '#8f5f3a');
    rect(0, 172, W, 1, '#c99258');
    rect(0, 177, W, 2, '#2e1a10');
    for (let x = 8; x < W; x += 26) {
      rect(x, 158, 5, 15, '#7a4e30');
      rect(x, 158, 2, 15, '#a87548');
    }
    rect(0, 154, W, 5, '#8f5f3a');
    rect(0, 154, W, 1, '#d29b60');
    rect(26, 0, 15, 200, '#5d3a24');
    rect(26, 0, 5, 200, '#8f5f3a');
    for (const y of [40, 96, 150]) rect(25, y, 17, 4, '#c9b48a');
    rect(0, 22, 140, 6, '#6e452a');
    poly(
      [
        [0, 28],
        [132, 28],
        [118, 84],
        [60, 98],
        [0, 88],
      ],
      '#c8c0a8',
    );
    poly(
      [
        [0, 28],
        [132, 28],
        [126, 50],
        [60, 58],
        [0, 52],
      ],
      '#e6dfca',
    );
    ell(66, 58, 11, 10, '#2a2030');
    rect(60, 64, 12, 6, '#2a2030');
    rect(61, 55, 4, 5, '#e6dfca');
    rect(68, 55, 4, 5, '#e6dfca');
    for (let i = 0; i < 3; i++)
      limb(
        [
          [132, 24],
          [180 + i * 14, 90],
          [214 + i * 20, 172],
        ],
        0.8,
        0.8,
        '#2e2018',
        90,
      );
  },
  weather(t) {
    for (let i = 0; i < 70; i++) {
      const k = (t * (1.6 + (i % 4) * 0.2) + i * 0.173) % 1;
      rect((i * 53 + 90 - k * 60 + W) % W, k * 280 - 8, 1, 6, i % 3 ? '#7fb8c455' : '#b9e4ea77');
    }
    const l = t % 6.5;
    if (l < 0.22 && R(l * 30) % 2 === 0) {
      rect(0, 0, W, H, '#cfeeff44');
    }
  },
  mouth: (p) => [330, 128 + sin(p.t * 1.4) * 3],
  core: [360, 96],
  draw(p) {
    const s = sin(p.t * 1.4),
      y = s * 3,
      c = '#7a3fa0',
      d = '#4f2676',
      l = '#a862c8',
      u = '#f0a6b8';
    const tent = (pts, r, front) => {
      limb(pts, r, 2.4, d, 52);
      limb(pts, r - 2.5, 1.2, front ? l : c, 52, -0.12, -0.2);
      for (let i = 2; i < 13; i++) {
        const t = i / 13,
          q = along(pts, t),
          z = lerp(r, 2.4, t);
        ell(q[0] - z * 0.55, q[1] + z * 0.45, z * 0.3 + 0.4, z * 0.3 + 0.4, u);
      }
    };
    const w = (k, a) => sin(p.t * 1.7 + k) * a;
    tent(
      [
        [396, 160],
        [440, 130],
        [452 + w(1, 6), 80],
        [424 + w(2, 10), 40 + w(1, 5)],
        [446 + w(3, 8), 18],
      ],
      13,
    );
    tent(
      [
        [330, 164],
        [292, 142],
        [284 + w(4, 5), 92],
        [306 + w(5, 9), 54],
        [286 + w(6, 9), 28 + w(2, 5)],
      ],
      12,
    );
    ell(368, 74 + y, 47, 55, d);
    ell(364, 70 + y, 43, 51, c);
    ell(352, 48 + y, 25, 24, l);
    ell(347, 40 + y, 11, 9, '#cf95e4');
    for (const [x, yy, r] of [
      [384, 38, 5],
      [396, 56, 4],
      [374, 26, 3],
      [392, 76, 3],
      [340, 72, 2],
    ])
      ell(x, yy + y, r, r, d);
    ell(362, 122 + y, 46, 32, d);
    ell(359, 118 + y, 43, 28, c);
    for (const [x, r] of [
      [334, 8],
      [376, 10],
    ]) {
      ell(x, 108 + y, r + 4, r + 3, d);
      ell(x, 109 + y, r, r, '#fff6d8');
      ell(x - r * 0.3, 109 + y, r * 0.6, r * 0.78, '#ffd23f');
      rect(x - r * 0.4, 109 + y - r * 0.55, 2, r * 1.1, '#150a12');
    }
    const o = 5 + p.wind * 5 + p.hit * 8;
    ell(350, 133 + y, 14, o, '#1c0a26');
    for (let i = 0; i < 5; i++) {
      poly(
        [
          [339 + i * 5, 134 + y - o],
          [341 + i * 5, 139 + y - o],
          [343 + i * 5, 134 + y - o],
        ],
        '#fff0d8',
      );
      poly(
        [
          [339 + i * 5, 133 + y + o],
          [341 + i * 5, 128 + y + o],
          [343 + i * 5, 133 + y + o],
        ],
        '#fff0d8',
      );
    }
    const up = p.wind,
      sl = p.hit;
    tent(
      [
        [332, 172],
        [300, 168 - up * 20],
        [262 + up * 30 - sl * 20, 140 - up * 70 + sl * 40],
        [226 + up * 50 - sl * 60, 150 - up * 124 + sl * 54 + w(1, 4)],
        [196 + up * 90 - sl * 72, 164 - up * 128 + sl * 48 + w(2, 4)],
      ],
      14,
      true,
    );
    tent(
      [
        [398, 174],
        [424, 160],
        [446 + w(2, 4), 140 + w(1, 5)],
        [462 + w(2, 5), 164],
        [446, 184],
      ],
      14,
      true,
    );
    tent(
      [
        [360, 176],
        [352, 168],
        [334 + w(3, 3), 172 + w(4, 3)],
        [312 + w(4, 6), 186],
        [296 + w(5, 6), 178],
      ],
      12,
      true,
    );
    for (let i = 0; i < 14; i++) ell(300 + i * 12, 166 + (i % 2) * 2 + sin(p.t * 3 + i) * 2, 8, 4, i % 2 ? '#8fd3d3' : '#4fa3a5');
  },
};
