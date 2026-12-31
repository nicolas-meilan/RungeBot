import { closed, W, H, R, sin, lerp, rng, rect, ell, poly, along, limb, gradient, ease } from '../engine/pixels.js';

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
    /* Under the head, down to the deck, behind the tentacles. */
    ell(368, 156, 34, 22, d);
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
  },
  /** Served: an octopus dish on a giant platter, with potatoes and lemon. */
  beaten(p) {
    const k = ease(p.off / 0.8),
      d = R((1 - k) * -120),
      skin = '#e8763a',
      deep = '#a83c28',
      pale = '#ffd9bc';
    ell(372, 200, 108, 16, '#0004');
    ell(372, 188, 108, 24, '#8f9ab4');
    ell(372, 185, 106, 22, '#e8eef8');
    ell(372, 185, 90, 17, '#c3ccdf');
    ell(372, 184, 88, 15, '#f6f9ff');
    for (const [x, y] of [[292, 184], [308, 193], [446, 180], [434, 194], [330, 196], [410, 197], [456, 189]]) {
      ell(x, y + d, 13, 7, '#c98a2c');
      ell(x, y - 1 + d, 11, 5, '#ffd86a');
    }
    const tent = (pts) => {
      const moved = pts.map(([x, y]) => [x, y + d]);
      limb(moved, 11, 3, deep, 36);
      limb(moved, 8.5, 2, skin, 36, -0.1, -0.15);
      for (let i = 2; i < 9; i++) {
        const q = along(moved, i / 10),
          z = lerp(11, 3, i / 10);
        ell(q[0], q[1] + z * 0.45, z * 0.28 + 0.5, z * 0.28 + 0.5, pale);
      }
    };
    tent([[350, 170], [318, 174], [294, 172], [288, 158], [300, 152], [306, 160]]);
    tent([[392, 170], [424, 176], [450, 168], [456, 150], [442, 146], [440, 156]]);
    tent([[356, 180], [330, 188], [312, 180], [316, 170], [326, 174]]);
    tent([[388, 180], [414, 190], [432, 182], [428, 170], [418, 174]]);
    ell(372, 150 + d, 37, 34, deep);
    ell(370, 147 + d, 34, 31, skin);
    ell(360, 133 + d, 14, 11, '#ff9c5c');
    closed(358, 152 + d, 6, '#4a1810', true);
    closed(386, 152 + d, 6, '#4a1810', true);
    ell(372, 165 + d, 5, 3, '#4a1810');
    tent([[372, 178], [366, 190], [348, 196], [336, 190], [342, 184]]);
    /* Paprika, parsley, and the lemon. */
    for (let i = 0; i < 46; i++) {
      const r = rng(i + 3);
      rect(312 + r() * 120, 136 + r() * 56 + d, 2, 1, i % 3 ? '#8d1a1a' : '#3f9a3a');
    }
    for (const [x, y] of [[440, 180], [300, 196]]) {
      poly([[x - 15, y + d], [x + 15, y + d], [x + 9, y + 10 + d], [x - 9, y + 10 + d]], '#ffe23c');
      rect(x - 13, y + 1 + d, 26, 2, '#fff8c0');
    }
    /* A fork stuck in it, and the steam. */
    limb([[388, 122 + d], [404, 96 + d], [414, 80 + d]], 2.4, 3.6, '#c9d3e6', 30);
    for (const a of [-4, 0, 4]) limb([[386 + a, 112 + d], [384 + a, 128 + d]], 1, 1, '#c9d3e6', 14);
    if (k >= 1)
      for (let i = 0; i < 4; i++) {
        const q = (p.t * 0.35 + i / 4) % 1;
        for (let j = 0; j < 8; j++) rect(326 + i * 30 + sin(q * 6 + j * 0.8 + i) * 4, 122 - q * 50 - j * 3, 2, 2, q < 0.6 ? '#ffffff88' : '#ffffff33');
      }
  },
};
