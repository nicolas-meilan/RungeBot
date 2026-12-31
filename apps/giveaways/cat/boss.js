import { R, G, W, H, sin, rng, rect, ell, poly, limb, gradient, ease, closed, zzz } from '../engine/pixels.js';

/* A cat the size of the living room, against mice. */
export const boss = {
  close: 142,
  names: { es: 'Michi Colosal', en: 'Colossal Kitty' },
  accent: '#ff9d3c',
  fighters: 'mouse',
  shot: 'yarn',
  music: 46,
  ground: '#5b3a4a',
  background() {
    gradient(['#2a2148', '#3a2b5c', '#4c3568'], 0, 168);
    for (let x = 6; x < W; x += 24)
      for (let y = 8 + (x % 48 ? 0 : 12); y < 150; y += 24) {
        rect(x, y, 2, 2, '#5d4480');
        rect(x - 1, y + 1, 4, 1, '#5d4480');
      }
    /* The window, at the left: the numbers of the fight go on the bare wall. */
    G.save();
    G.translate(-104, 0);
    rect(150, 40, 104, 92, '#8a5a3c');
    rect(155, 45, 94, 82, '#101a3c');
    gradient(['#0c1433', '#1c2c5c', '#33508a'], 45, 127, 155, 249);
    ell(226, 66, 12, 12, '#fff2c8');
    ell(221, 63, 11, 11, '#18264f');
    const r = rng(4);
    for (let i = 0; i < 26; i++) rect(156 + r() * 92, 46 + r() * 56, 1, 1, '#dfe8ff');
    for (let x = 156; x < 248;) {
      const w = 8 + r() * 10,
        h = 10 + r() * 24;
      rect(x, 127 - h, Math.min(w, 249 - x), h, '#0a1026');
      for (let k = 0; k < 3; k++) rect(x + 2 + r() * (w - 4), 130 - h + r() * (h - 6), 1, 2, '#ffd36b');
      x += w;
    }
    rect(200, 45, 4, 82, '#8a5a3c');
    rect(155, 84, 94, 3, '#8a5a3c');
    rect(146, 132, 112, 5, '#a87048');
    poly(
      [
        [140, 34],
        [172, 34],
        [162, 90],
        [146, 134],
        [138, 134],
      ],
      '#b8436a',
    );
    poly(
      [
        [264, 34],
        [232, 34],
        [242, 90],
        [258, 134],
        [266, 134],
      ],
      '#b8436a',
    );
    poly(
      [
        [140, 34],
        [150, 34],
        [144, 134],
        [138, 134],
      ],
      '#8c2c50',
    );
    poly(
      [
        [264, 34],
        [254, 34],
        [260, 134],
        [266, 134],
      ],
      '#8c2c50',
    );
    rect(134, 31, 136, 4, '#d8a05a');
    G.restore();
    /* A picture of a fish. */
    rect(240, 60, 34, 26, '#d8a05a');
    rect(242, 62, 30, 22, '#2f6f86');
    ell(256, 73, 8, 5, '#ffb347');
    poly(
      [
        [262, 73],
        [269, 68],
        [269, 78],
      ],
      '#ff8a4c',
    );
    rect(251, 71, 2, 2, '#1a1020');
    rect(0, 156, W, 11, '#6d4530');
    rect(0, 156, W, 2, '#96633f');
    gradient(['#7a4c34', '#8a5a3c', '#9a6844'], 167, H);
    for (let y = 167, i = 0; y < H; y += 9 + i * 2, i++) {
      rect(0, y, W, 1, '#5c3724');
      for (let x = (i * 71) % 110; x < W; x += 110) rect(x, y, 1, 9 + i * 2, '#5c3724');
    }
    rect(0, 118, 92, 60, '#2c5a78');
    rect(0, 96, 80, 46, '#35708f');
    rect(0, 96, 80, 3, '#4f92b0');
    rect(74, 112, 24, 62, '#35708f');
    rect(74, 112, 24, 4, '#4f92b0');
    rect(0, 142, 74, 14, '#4585a4');
    rect(0, 142, 74, 2, '#68a8c4');
    rect(84, 174, 8, 8, '#2a1a14');
    rect(454, 70, 3, 100, '#3a2a20');
    poly(
      [
        [440, 46],
        [470, 46],
        [478, 72],
        [432, 72],
      ],
      '#ffd98a',
    );
    poly(
      [
        [440, 46],
        [446, 46],
        [440, 72],
        [432, 72],
      ],
      '#fff0c0',
    );
    ell(150, 224, 128, 32, '#7a2f58');
    ell(150, 224, 121, 29, '#e2a0b8');
    ell(150, 224, 114, 26, '#a84a74');
    ell(150, 224, 70, 15, '#c46a90');
    ell(150, 224, 64, 13, '#a84a74');
    ell(292, 246, 10, 10, '#46b8a0');
    for (let i = -2; i < 3; i++)
      limb(
        [
          [284, 246 + i * 3],
          [292, 242 + i * 4],
          [300, 246 + i * 3],
        ],
        0.7,
        0.7,
        '#2c8a78',
        20,
      );
    limb(
      [
        [300, 252],
        [320, 256],
        [336, 250],
        [356, 258],
      ],
      0.7,
      0.7,
      '#46b8a0',
      60,
    );
  },
  weather(t) {
    for (let i = 0; i < 16; i++) {
      const k = (t * 0.03 + i * 0.07) % 1;
      rect((i * 43 + sin(t * 0.6 + i) * 12 + W) % W, 40 + k * 130, 1, 1, '#ffe9b066');
    }
  },
  mouth: (p) => [346, 118 + sin(p.t * 1.5) * 2],
  core: [372, 116],
  draw(p) {
    const y = sin(p.t * 1.5) * 2,
      o = '#f0913a',
      d = '#b8562a',
      l = '#ffb968',
      w = '#fff1dc',
      s = '#c9682c',
      pink = '#ff9db0';
    const tw = sin(p.t * 2.2);
    limb(
      [
        [414, 186],
        [452, 188],
        [466, 160],
        [450, 134 + tw * 5],
        [462 + tw * 6, 108 + tw * 3],
      ],
      12,
      8,
      d,
      40,
    );
    limb(
      [
        [414, 186],
        [452, 188],
        [466, 160],
        [450, 134 + tw * 5],
        [462 + tw * 6, 108 + tw * 3],
      ],
      10,
      6,
      o,
      40,
      -0.1,
      -0.2,
    );
    ell(461 + tw * 6, 109 + tw * 3, 6, 7, w);
    ell(396, 168, 47, 38, d);
    ell(393, 164, 44, 36, o);
    ell(378, 156 + y * 0.4, 38, 42, o);
    for (let i = 0; i < 4; i++)
      limb(
        [
          [428 - i * 2, 140 + i * 11],
          [414, 143 + i * 11],
          [404 + i, 141 + i * 11],
        ],
        3,
        0.6,
        s,
        16,
      );
    ell(362, 156 + y * 0.4, 22, 28, w);
    for (const x of [398, 370]) {
      limb(
        [
          [x, 172],
          [x - 1, 182],
          [x - 1, 192],
        ],
        11,
        11,
        o,
        12,
      );
      ell(x, 194, 15, 8, d);
      ell(x - 1, 192, 14, 7, w);
      rect(x - 5, 191, 1, 6, d);
      rect(x + 2, 191, 1, 6, d);
    }
    const h = y - p.wind * 5 + p.hit * 4,
      x = -p.hit * 8 + p.wind * 4;
    const tri = (a, b, c, k) =>
      poly(
        [a, b, c].map(([q, z]) => [q + x, z + h]),
        k,
      );
    tri([326, 74], [326, 30], [360, 56], d);
    tri([329, 72], [329, 36], [356, 57], o);
    tri([333, 64], [333, 45], [350, 57], pink);
    tri([388, 54], [424, 32], [424, 80], d);
    tri([390, 55], [420, 37], [421, 77], o);
    tri([398, 56], [416, 45], [416, 68], pink);
    ell(374 + x, 92 + h, 55, 41, d);
    ell(371 + x, 89 + h, 52, 38, o);
    ell(362 + x, 66 + h, 28, 9, l);
    for (const [a, b] of [
      [368, 54],
      [356, 57],
      [381, 57],
    ])
      limb(
        [
          [a + x, b + h],
          [a - 1 + x, b + 9 + h],
          [a - 2 + x, b + 16 + h],
        ],
        3.2,
        0.6,
        s,
        12,
      );
    for (let i = 0; i < 3; i++)
      limb(
        [
          [424 + x, 84 + i * 10 + h],
          [414 + x, 86 + i * 9 + h],
          [404 + x, 86 + i * 8 + h],
        ],
        2.6,
        0.6,
        s,
        12,
      );
    ell(352 + x, 108 + h, 17, 13, w);
    ell(372 + x, 108 + h, 17, 13, w);
    ell(361 + x, 115 + h, 17, 11, w);
    const open = p.wind * 5 + p.hit * 13;
    if (open > 1.5) {
      ell(361 + x, 114 + h + open * 0.5, 13, open * 0.75 + 2, '#5a1530');
      ell(361 + x, 118 + h + open * 0.7, 7, open * 0.35, '#ff6f8a');
      poly(
        [
          [350 + x, 110 + h],
          [353 + x, 119 + h],
          [356 + x, 110 + h],
        ],
        '#fff',
      );
      poly(
        [
          [366 + x, 110 + h],
          [369 + x, 119 + h],
          [372 + x, 110 + h],
        ],
        '#fff',
      );
    } else {
      limb(
        [
          [350 + x, 112 + h],
          [355 + x, 116 + h],
          [361 + x, 111 + h],
          [367 + x, 116 + h],
          [373 + x, 112 + h],
        ],
        0.8,
        0.8,
        '#7a2f2a',
        40,
      );
    }
    poly(
      [
        [355 + x, 100 + h],
        [368 + x, 100 + h],
        [361 + x, 107 + h],
      ],
      '#e8607c',
    );
    for (const k of [0, 1, 2]) {
      limb(
        [
          [342 + x, 106 + k * 3 + h],
          [322 + x, 102 + k * 6 + h],
          [304 + x, 100 + k * 8 + h],
        ],
        0.6,
        0.6,
        '#fff',
        30,
      );
      limb(
        [
          [384 + x, 106 + k * 3 + h],
          [404 + x, 102 + k * 6 + h],
          [426 + x, 101 + k * 8 + h],
        ],
        0.6,
        0.6,
        '#fff',
        30,
      );
    }
    const blink = p.t % 4 < 0.14,
      slit = Math.max(1.4, 4.5 - (p.wind + p.hit) * 3.4);
    for (const [ex, r] of [
      [340, 11],
      [387, 12],
    ]) {
      const a = ex + x,
        b = 88 + h;
      ell(a, b, r + 2, r + 1, '#4a1c18');
      if (blink) {
        ell(a, b, r, r - 1, o);
        rect(a - r, b, r * 2, 2, '#4a1c18');
        continue;
      }
      ell(a, b, r, r - 1, '#d9f25a');
      ell(a, b + 3, r - 2, r - 5, '#9ed63a');
      ell(a - 2, b, slit, r - 2, '#16101c');
      rect(a - 5, b - 5, 3, 3, '#fff');
    }
    const f = p.wind,
      z = p.hit,
      paw = [
        [350, 148],
        [322 + f * 8, 156 - f * 50 + z * 4],
        [298 + f * 16 - z * 26, 172 - f * 100 + z * 10],
      ];
    limb(paw, 14, 11, d, 26);
    limb(paw, 12, 9, o, 26, -0.05, -0.15);
    const q = paw[2];
    ell(q[0], q[1], 16, 13, d);
    ell(q[0] - 1, q[1] - 1, 15, 12, w);
    ell(q[0], q[1] + 2, 6, 5, pink);
    for (const [a, b] of [
      [-9, -3],
      [-3, -7],
      [5, -6],
    ])
      ell(q[0] + a, q[1] + b, 2.6, 2.6, pink);
    if (f + z > 0.25)
      for (const a of [-13, -6, 2])
        poly(
          [
            [q[0] + a, q[1] - 9],
            [q[0] + a - 5, q[1] - 18],
            [q[0] + a + 5, q[1] - 10],
          ],
          '#f4f8ff',
        );
  },
  /** Asleep belly up, hugging its yarn. */
  beaten(p) {
    const k = ease(p.off / 0.8),
      d = R((1 - k) * -50),
      o = '#f0913a',
      dk = '#b8562a',
      w = '#fff1dc',
      pink = '#ff9db0',
      breath = sin(p.t * 1.8) * 2;
    ell(380, 199, 98, 7, '#0005');
    limb([[430, 182], [464, 192], [460, 166], [444, 162]], 11, 7, dk, 30);
    limb([[430, 180], [462, 190], [458, 165], [444, 161]], 8, 5, o, 30);
    ell(398, 172 + d, 58, 29 + breath, dk);
    ell(396, 168 + d, 55, 26 + breath, o);
    ell(394, 162 + d, 40, 19 + breath, w);
    for (const [x, y] of [[428, 150], [416, 145]]) limb([[x, y + d], [x + 8, y + 10 + d], [x + 9, y + 22 + d]], 3, 1, '#c9682c', 14);
    /* The paws in the air. */
    for (const [x, sway] of [[368, 1], [424, -1]]) {
      const lift = sin(p.t * 1.8 + x) * 1.5;
      limb([[x, 156 + d], [x + sway * 4, 136 + d + lift]], 10, 9, o, 16);
      ell(x + sway * 4, 133 + d + lift, 11, 9, w);
      ell(x + sway * 4, 134 + d + lift, 4, 3, pink);
    }
    /* The head, on its side. */
    const hx = 324,
      hy = 166 + d;
    poly([[hx - 34, hy - 6], [hx - 40, hy - 38], [hx - 12, hy - 22]], o);
    poly([[hx - 31, hy - 12], [hx - 35, hy - 30], [hx - 18, hy - 20]], pink);
    poly([[hx + 8, hy - 24], [hx + 34, hy - 38], [hx + 32, hy - 6]], o);
    poly([[hx + 14, hy - 22], [hx + 29, hy - 31], [hx + 28, hy - 13]], pink);
    ell(hx, hy, 37, 29, dk);
    ell(hx - 1, hy - 2, 35, 27, o);
    ell(hx - 8, hy + 12, 12, 9, w);
    ell(hx + 8, hy + 12, 12, 9, w);
    closed(hx - 15, hy - 3, 7, '#4a1c18', true);
    closed(hx + 15, hy - 3, 7, '#4a1c18', true);
    poly([[hx - 4, hy + 5], [hx + 4, hy + 5], [hx, hy + 10]], '#e8607c');
    closed(hx - 4, hy + 13, 3, '#7a2f2a', true);
    closed(hx + 4, hy + 13, 3, '#7a2f2a', true);
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++) limb([[hx + s * 14, hy + 10 + i * 3], [hx + s * 48, hy + 4 + i * 8]], 0.6, 0.6, '#ffffff', 26);
    /* The ball of yarn, between its front paws. */
    ell(370, 178 + d, 15, 15, '#2c8a78');
    ell(369, 177 + d, 13, 13, '#46b8a0');
    for (let i = -2; i < 3; i++) limb([[358, 178 + i * 5 + d], [370, 172 + i * 6 + d], [382, 178 + i * 5 + d]], 0.7, 0.7, '#2c8a78', 20);
    limb([[378, 190 + d], [360, 200], [336, 196], [308, 204]], 0.8, 0.8, '#46b8a0', 60);
    limb([[398, 184 + d], [382, 190 + d], [374, 184 + d]], 8, 8, o, 14);
    ell(373, 184 + d, 9, 7, w);
    if (k >= 1) zzz(hx + 6, hy - 40, p.t);
  },
};
