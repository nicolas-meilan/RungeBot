import { R, W, H, sin, cos, PI, lerp, rng, rect, ell, poly, along, limb, gradient, ease, clamp, closed, zzz } from '../engine/pixels.js';

/* A mummy in its tomb, against explorers. */
export const boss = {
  close: 142,
  names: { es: 'Faraón Maldito', en: 'Cursed Pharaoh' },
  accent: '#2fd8a0',
  fighters: 'explorer',
  shot: 'curse',
  music: 42,
  ground: '#6a4a2c',
  background() {
    gradient(['#1a100c', '#38220f', '#5f3c18', '#7c5222'], 0, 172);
    const r = rng(17);
    for (let y = 0, i = 0; y < 170; y += 17, i++) {
      rect(0, y, W, 1, '#2a180c');
      for (let x = (i % 2) * 26; x < W; x += 52) {
        rect(x, y, 1, 17, '#2a180c');
        rect(x + 1, y + 1, 50, 1, '#8f622c55');
      }
    }
    const glyph = [
      (x, y) => {
        ell(x, y, 5, 3, '#d8a040');
        ell(x, y, 2, 2, '#2a180c');
        rect(x - 1, y + 4, 1, 5, '#d8a040');
        rect(x + 3, y + 3, 4, 1, '#d8a040');
      },
      (x, y) => {
        ell(x, y - 2, 3, 4, '#d8a040');
        ell(x, y - 2, 1, 2, '#5f3c18');
        rect(x - 1, y + 2, 2, 8, '#d8a040');
        rect(x - 4, y + 3, 9, 2, '#d8a040');
      },
      (x, y) => {
        poly(
          [
            [x - 5, y + 7],
            [x + 1, y - 5],
            [x + 7, y + 7],
          ],
          '#d8a040',
        );
      },
      (x, y) => {
        for (let i = 0; i < 3; i++) for (let k = 0; k < 6; k++) rect(x - 6 + k * 2, y - 2 + i * 4 + (k % 2), 2, 1, '#d8a040');
      },
      (x, y) => {
        rect(x - 4, y - 3, 6, 4, '#d8a040');
        poly(
          [
            [x + 1, y - 4],
            [x + 7, y - 2],
            [x + 1, y],
          ],
          '#d8a040',
        );
        poly(
          [
            [x - 6, y + 1],
            [x + 3, y + 1],
            [x - 2, y + 7],
          ],
          '#d8a040',
        );
        rect(x - 2, y + 6, 1, 4, '#d8a040');
      },
    ];
    /* The writing, low on the wall: the numbers of the fight go over it. */
    rect(152, 106, 104, 48, '#4a2d12');
    rect(154, 108, 100, 44, '#6b4419');
    for (let i = 0; i < 10; i++) glyph[(i * 3 + Math.floor(i / 5) * 2 + 1) % 5](166 + (i % 5) * 19, 117 + Math.floor(i / 5) * 21);
    for (const x of [104, 276]) {
      rect(x, 0, 30, 172, '#a87434');
      rect(x, 0, 8, 172, '#cf9848');
      rect(x + 23, 0, 7, 172, '#6f4a20');
      for (const y of [16, 60, 140]) {
        rect(x - 2, y, 34, 7, '#2f9a8a');
        rect(x - 2, y, 34, 2, '#5fd0ba');
        rect(x - 2, y + 7, 34, 2, '#e8b84a');
      }
      rect(x - 5, 160, 40, 13, '#8f602a');
      rect(x - 5, 160, 40, 3, '#cf9848');
    }
    gradient(['#5a3c1e', '#7c5628', '#9c7034'], 170, H);
    for (let i = 0; i < 150; i++) {
      const y = 172 + r() * 96;
      rect(r() * W, y, 4 + r() * 16, 1, r() > 0.5 ? '#b98a46' : '#54371a');
    }
    for (const [cx, cy, w, h] of [
      [452, 192, 44, 26],
      [212, 176, 26, 9],
    ]) {
      for (let i = 0; i < w * 6; i++) {
        const a = r() * PI,
          k = Math.sqrt(r());
        rect(cx + cos(a) * w * k, cy - sin(a) * h * k, 2, 1, ['#ffd75e', '#e0a52e', '#fff2ae'][i % 3]);
      }
    }
    for (const x of [142, 262]) {
      poly(
        [
          [x - 5, 118],
          [x + 6, 118],
          [x + 3, 134],
          [x - 2, 134],
        ],
        '#3a2412',
      );
      rect(x - 6, 115, 13, 4, '#e8b84a');
    }
  },
  weather(t) {
    for (const x of [142, 262]) {
      const f = sin(t * 11 + x) * 2;
      ell(x, 108, 11, 14, '#ff9a3f22');
      ell(x + f * 0.4, 109, 5, 8 + f, '#ff7a2f');
      ell(x + f * 0.6, 110, 3, 5 + f, '#ffd05e');
      ell(x, 113, 2, 3, '#fff6c8');
    }
    for (let i = 0; i < 26; i++) {
      const k = (t * 0.04 + i * 0.097) % 1;
      rect((i * 67 + t * 6) % W, 170 - k * 150, 1, 1, '#ffe0a077');
    }
  },
  mouth: (p) => [354, 106 + sin(p.t * 1.3) * 2],
  core: [376, 128],
  draw(p) {
    const y = sin(p.t * 1.3) * 2,
      b = '#e6d6ae',
      bd = '#a88e5e',
      bl = '#fff6da',
      gap = '#54401f',
      gold = '#f2b93a',
      gd = '#b87a1e',
      blue = '#2b5fc0',
      bdk = '#1b3a80',
      eyeC = '#5dffb0';
    const wrapOn = (pts, r0, r1, n) => {
      limb(pts, r0, r1, bd, 26);
      limb(pts, r0 - 2, r1 - 2, b, 26, -0.05, -0.12);
      for (let i = 1; i < n; i++) {
        const q = along(pts, i / n),
          w = along(pts, i / n + 0.02),
          a = Math.atan2(w[1] - q[1], w[0] - q[0]) + PI / 2 + (i % 2 ? 0.3 : -0.25),
          r = lerp(r0, r1, i / n) - 1;
        limb([[q[0] - cos(a) * r, q[1] - sin(a) * r], q, [q[0] + cos(a) * r, q[1] + sin(a) * r]], 0.7, 0.7, i % 3 ? bd : gap, 24);
      }
    };
    wrapOn(
      [
        [418, 114 + y],
        [448, 128 + y],
        [440, 160 + y + sin(p.t * 1.8) * 3],
      ],
      15,
      11,
      7,
    );
    const hq = [438, 164 + y + sin(p.t * 1.8) * 3];
    ell(hq[0], hq[1], 12, 10, bd);
    ell(hq[0] - 1, hq[1] - 1, 10, 8, b);
    limb(
      [
        [hq[0] + 6, 196],
        [hq[0], 150],
        [hq[0] - 6, 96 + y],
      ],
      2.4,
      2.4,
      gd,
      70,
    );
    limb(
      [
        [hq[0] + 5, 196],
        [hq[0] - 1, 150],
        [hq[0] - 7, 96 + y],
      ],
      1.2,
      1.2,
      gold,
      70,
    );
    limb(
      [
        [hq[0] - 7, 98 + y],
        [hq[0] + 3, 84 + y],
        [hq[0] - 12, 82 + y],
      ],
      4,
      2.5,
      gold,
      20,
    );
    poly(
      [
        [334, 100 + y],
        [420, 100 + y],
        [428, 124 + y],
        [414, 176],
        [344, 176],
        [328, 124 + y],
      ],
      bd,
    );
    poly(
      [
        [336, 102 + y],
        [412, 102 + y],
        [418, 124 + y],
        [404, 176],
        [348, 176],
        [332, 124 + y],
      ],
      b,
    );
    for (let i = 0; i < 7; i++) {
      const a = 118 + i * 9 + y * 0.6;
      poly(
        [
          [334 + i * 2, a + (i % 2) * 6],
          [416 - i * 2, a + 6 - (i % 2) * 6],
          [416 - i * 2, a + 8 - (i % 2) * 6],
          [334 + i * 2, a + 2 + (i % 2) * 6],
        ],
        i % 3 === 1 ? gap : bd,
      );
    }
    poly(
      [
        [340, 128 + y],
        [364, 124 + y],
        [362, 132 + y],
        [342, 134 + y],
      ],
      bl,
    );
    ell(376, 104 + y, 46, 17, gd);
    ell(374, 102 + y, 44, 15, gold);
    ell(374, 100 + y, 36, 12, blue);
    ell(374, 98 + y, 28, 9, gold);
    for (let i = 0; i < 9; i++) {
      const a = 0.25 + i * 0.33;
      ell(374 - cos(a) * 40, 102 + y + sin(a) * 13, 2, 2, i % 2 ? '#e8504a' : '#2fd8a0');
    }
    const g = 0.5 + 0.5 * sin(p.t * 5);
    ell(374, 126 + y, 9, 8, gd);
    ell(374, 126 + y, 7, 6, gold);
    ell(374, 126 + y, 4 + g + p.wind * 2, 4 + g + p.wind * 2, eyeC);
    for (const a of [-1, 1])
      poly(
        [
          [374 + a * 8, 124 + y],
          [374 + a * 26, 118 + y],
          [374 + a * 22, 128 + y],
          [374 + a * 9, 129 + y],
        ],
        gold,
      );
    poly(
      [
        [318, 170],
        [432, 170],
        [444, 200],
        [306, 200],
      ],
      gd,
    );
    poly(
      [
        [320, 172],
        [424, 172],
        [432, 198],
        [310, 198],
      ],
      gold,
    );
    rect(316, 178, 114, 4, blue);
    rect(313, 188, 118, 4, blue);
    for (let i = 0; i < 9; i++) ell(322 + i * 12.5, 184, 2.4, 2.4, i % 2 ? '#e8504a' : '#2fd8a0');
    const h = y - p.wind * 4 + p.hit * 4,
      x = -p.hit * 8 + p.wind * 4,
      P = (pts, c) =>
        poly(
          pts.map(([a, q]) => [a + x, q + h]),
          c,
        );
    P(
      [
        [346, 44],
        [404, 42],
        [422, 70],
        [428, 114],
        [402, 122],
        [396, 90],
        [344, 92],
        [342, 120],
        [322, 114],
        [328, 68],
      ],
      bdk,
    );
    P(
      [
        [347, 46],
        [398, 44],
        [416, 70],
        [420, 110],
        [404, 116],
        [396, 84],
        [344, 90],
        [340, 114],
        [326, 110],
        [331, 68],
      ],
      gold,
    );
    for (let i = 0; i < 6; i++) {
      P(
        [
          [329 - i * 0.6, 72 + i * 8],
          [343, 74 + i * 7],
          [342, 77 + i * 7],
          [328 - i * 0.6, 76 + i * 8],
        ],
        blue,
      );
      P(
        [
          [400, 72 + i * 7],
          [418 + i * 0.6, 70 + i * 8],
          [419 + i * 0.6, 74 + i * 8],
          [401, 75 + i * 7],
        ],
        blue,
      );
    }
    for (let i = 0; i < 5; i++)
      P(
        [
          [350 + i * 11, 46],
          [355 + i * 11, 46],
          [353 + i * 9.6, 60],
          [349 + i * 9.6, 60],
        ],
        blue,
      );
    ell(372 + x, 82 + h, 31, 29, bd);
    ell(369 + x, 81 + h, 29, 27, b);
    P(
      [
        [340, 58],
        [402, 57],
        [403, 64],
        [339, 65],
      ],
      gd,
    );
    P(
      [
        [340, 58],
        [402, 57],
        [402, 61],
        [340, 62],
      ],
      '#ffdf7a',
    );
    for (const [a, q, c] of [
      [68, 73, bd],
      [92, 88, bd],
      [98, 95, gap],
      [88, 82, bd],
    ])
      P(
        [
          [342, a],
          [398, q],
          [398, q + 2],
          [342, a + 2],
        ],
        c,
      );
    const hot = p.wind + p.hit;
    for (const [e, r] of [
      [354, 7],
      [384, 8],
    ]) {
      ell(e + x, 80 + h, r + 2, r, '#1c1208');
      ell(e + x, 80 + h, r - 2 + hot, r - 3 + hot, '#0f8a5a');
      ell(e - 1 + x, 80 + h, r - 4 + hot, r - 4 + hot, eyeC);
      rect(e - 2 + x, 78 + h, 2, 2, '#fff');
    }
    P(
      [
        [343, 72],
        [364, 78],
        [364, 74],
        [343, 67],
      ],
      bd,
    );
    P(
      [
        [374, 77],
        [396, 69],
        [396, 65],
        [374, 73],
      ],
      bd,
    );
    const o = 2 + p.wind * 3 + p.hit * 9;
    ell(367 + x, 99 + h, 13, o, '#1c1208');
    for (let i = 0; i < 4; i++) rect(358 + i * 5 + x, 98 + h - o, 3, 3, bl);
    if (p.hit > 0.2) ell(367 + x, 100 + h, 6, o * 0.5, eyeC);
    rect(364 + x, 106 + h + p.hit * 6, 8, 18, gd);
    rect(364 + x, 106 + h + p.hit * 6, 5, 18, blue);
    for (let i = 0; i < 4; i++) rect(364 + x, 109 + i * 4 + h + p.hit * 6, 8, 1, gold);
    limb(
      [
        [371 + x, 58 + h],
        [371 + x, 48 + h],
        [364 + x, 44 + h],
        [366 + x, 38 + h],
      ],
      4,
      2.6,
      gd,
      20,
    );
    limb(
      [
        [370 + x, 58 + h],
        [370 + x, 48 + h],
        [363 + x, 44 + h],
        [365 + x, 38 + h],
      ],
      2.6,
      1.8,
      '#2fd8a0',
      20,
    );
    rect(361 + x, 37 + h, 2, 1, '#e8504a');
    const f = p.wind,
      z = p.hit,
      arm = [
        [338, 114 + y],
        [308 + f * 10, 122 + y - f * 34 + z * 4],
        [286 + f * 18 - z * 22, 132 + y - f * 84 + z * 6],
      ],
      q = arm[2];
    wrapOn(arm, 15, 10, 8);
    limb(
      [
        [q[0] + 8, q[1] + 8],
        [q[0] + 13 + sin(p.t * 3) * 2, q[1] + 22],
        [q[0] + 8 + sin(p.t * 3) * 5, q[1] + 38],
      ],
      2.4,
      1,
      b,
      24,
    );
    ell(q[0], q[1], 11, 10, bd);
    ell(q[0] - 1, q[1] - 1, 9, 8, b);
    for (let i = 0; i < 4; i++) {
      const a = PI * 0.72 + i * 0.38 + f * 0.5;
      limb([q, [q[0] + cos(a) * 14, q[1] + sin(a) * -4 + (i - 1.5) * 5], [q[0] + cos(a) * 21, q[1] + (i - 1) * 7]], 3.6, 1.6, i % 2 ? b : bl, 12);
    }
  },
  /** Its bandages came loose, and it goes back to sleep in its sarcophagus. */
  beaten(p) {
    const k = ease(p.off / 0.8),
      d = R((1 - k) * -60),
      b = '#e6d6ae',
      bd = '#a88e5e',
      gold = '#f2b93a',
      gd = '#b87a1e',
      blue = '#2b5fc0';
    const coffin = (x, y, s, color) =>
      poly(
        [[x - 22 * s, y - 62 * s], [x - 14 * s, y - 76 * s], [x + 14 * s, y - 76 * s], [x + 22 * s, y - 62 * s], [x + 40 * s, y - 30 * s], [x + 26 * s, y + 70 * s], [x - 26 * s, y + 70 * s], [x - 40 * s, y - 30 * s]],
        color,
      );
    ell(380, 199, 90, 7, '#0005');
    coffin(378, 128 + d, 1.02, gd);
    coffin(378, 128 + d, 0.92, gold);
    coffin(378, 129 + d, 0.76, '#2a1c10');
    /* Inside, in its bandages, with the eyes shut. */
    ell(378, 160 + d, 22, 32, bd);
    ell(377, 159 + d, 20, 30, b);
    for (let i = 0; i < 6; i++) rect(358, 140 + i * 9 + d + (i % 2) * 2, 40, 1, bd);
    ell(378, 107 + d, 22, 22, bd);
    ell(377, 106 + d, 20, 20, b);
    rect(358, 94 + d, 40, 2, bd);
    rect(359, 118 + d, 38, 2, bd);
    closed(369, 105 + d, 5, '#4a3418', true);
    closed(387, 105 + d, 5, '#4a3418', true);
    closed(378, 117 + d, 4, '#4a3418', true);
    for (const s of [-1, 1]) {
      limb([[378 + s * 18, 140 + d], [378 - s * 10, 158 + d]], 6, 5, bd, 20);
      limb([[378 + s * 18, 139 + d], [378 - s * 10, 157 + d]], 4, 3.5, b, 20);
    }
    for (let i = 0; i < 6; i++) rect(350 + i * 10, 186 + d, 6, 4, i % 2 ? blue : '#e8504a');
    /* The lid, leaning beside it. */
    const lid = lerp(520, 452, k);
    coffin(lid, 140, 0.78, gd);
    coffin(lid, 140, 0.68, gold);
    ell(lid, 108, 12, 12, blue);
    ell(lid, 109, 8, 8, '#e6d6ae');
    for (let i = 0; i < 5; i++) rect(lid - 16, 132 + i * 10, 32, 3, i % 2 ? blue : '#2fd8a0');
    /* Loose bandages. */
    const loose = clamp(p.off / 1.6);
    for (const [from, mid, to] of [
      [[360, 176], [322, 176], [300, 198]],
      [[396, 150], [426, 184], [412, 204]],
      [[362, 122], [332, 134], [318, 188]],
    ]) limb([from, [lerp(from[0], mid[0], loose), lerp(from[1], mid[1], loose) + sin(p.t * 2 + to[0]) * 2], [lerp(from[0], to[0], loose), lerp(from[1], to[1], loose)]], 2.6, 2, b, 50);
    if (k >= 1) zzz(396, 88, p.t, '#ffe9a8');
  },
};
