import { lerp, PI, R, W, H, sin, cos, rng, rect, ell, poly, along, limb, gradient, eye, ease, closed, dizzy } from '../engine/pixels.js';

/* A Japanese demon under a red moon, against ninjas. */
export const boss = {
  close: 142,
  names: { es: 'Oni de la Luna Roja', en: 'Oni of the Red Moon' },
  accent: '#ff4b5c',
  fighters: 'ninja',
  shot: 'foxfire',
  music: 45,
  ground: '#2a2a44',
  background() {
    gradient(['#0b0a20', '#1b1238', '#3a1a4c', '#7a2a54', '#c04a56'], 0, 170);
    ell(300, 82, 62, 62, '#d8324a');
    ell(300, 82, 57, 57, '#ee4a55');
    ell(286, 66, 9, 7, '#d8324a');
    ell(318, 100, 13, 9, '#d8324a');
    ell(276, 104, 6, 4, '#d8324a');
    const r = rng(12);
    for (let i = 0; i < 50; i++) rect(r() * W, r() * 80, 1, 1, '#f6d8ff');
    for (let i = 0; i < 7; i++) {
      const a = 60 + r() * 380,
        b = 104 + r() * 30;
      ell(a, b, 40 + r() * 30, 3, '#5a2350aa');
    }
    poly(
      [
        [90, 172],
        [190, 88],
        [208, 84],
        [226, 88],
        [330, 172],
      ],
      '#2a1a48',
    );
    poly(
      [
        [184, 93],
        [190, 88],
        [208, 84],
        [226, 88],
        [234, 95],
        [222, 102],
        [212, 96],
        [202, 104],
        [194, 97],
      ],
      '#a894c8',
    );
    poly(
      [
        [0, 172],
        [0, 138],
        [50, 128],
        [120, 150],
        [200, 146],
        [300, 156],
        [400, 140],
        [480, 132],
        [480, 172],
      ],
      '#170f30',
    );
    for (const [a, b] of [[146, 134]]) {
      for (let i = 0; i < 3; i++) {
        const w = 40 - i * 10,
          y = b - i * 17;
        poly(
          [
            [a - w, y],
            [a - w + 8, y - 6],
            [a + w - 8, y - 6],
            [a + w, y],
            [a + w - 6, y + 3],
            [a - w + 6, y + 3],
          ],
          '#0c081c',
        );
        rect(a - w + 12, y + 3, (w - 12) * 2, 12, '#241640');
        for (let x = a - w + 16; x < a + w - 14; x += 7) rect(x, y + 6, 3, 6, '#ffb84d');
      }
      rect(a - 1, b - 52, 2, 12, '#0c081c');
    }
    gradient(['#23233f', '#34345a', '#43446c'], 168, H);
    for (let i = 0; i < 46; i++) {
      const y = 170 + r() ** 1.2 * 98,
        w = 14 + (y - 165) * 0.4,
        x = r() * W;
      rect(x, y, w, 1, '#1c1c34');
      rect(x, y + 1, w * 0.7, 1, '#565784');
    }
    for (const x of [18, 108]) {
      rect(x, 92, 9, 90, '#c5303c');
      rect(x, 92, 3, 90, '#ee5a55');
      rect(x - 2, 176, 13, 8, '#1a1226');
    }
    poly(
      [
        [-14, 72],
        [62, 80],
        [146, 72],
        [142, 84],
        [-8, 84],
      ],
      '#1a1226',
    );
    poly(
      [
        [-8, 80],
        [62, 86],
        [140, 80],
        [138, 90],
        [-4, 90],
      ],
      '#c5303c',
    );
    rect(8, 108, 118, 7, '#c5303c');
    rect(8, 108, 118, 2, '#ee5a55');
    rect(56, 88, 14, 22, '#1a1226');
    rect(58, 90, 10, 18, '#e8c65a');
    for (const x of [252]) {
      rect(x - 3, 158, 7, 20, '#6b6c86');
      rect(x - 9, 178, 19, 5, '#85869f');
      rect(x - 8, 146, 17, 13, '#85869f');
      rect(x - 5, 149, 11, 8, '#ffd27a');
      poly(
        [
          [x - 14, 147],
          [x, 137],
          [x + 14, 147],
        ],
        '#6b6c86',
      );
    }
    limb(
      [
        [480, 120],
        [446, 96],
        [420, 60],
        [380, 44],
      ],
      7,
      1.5,
      '#241430',
      40,
    );
    for (let i = 0; i < 60; i++) {
      const q = along(
        [
          [480, 112],
          [446, 90],
          [420, 52],
          [372, 40],
        ],
        r(),
      );
      ell(q[0] + (r() - 0.5) * 40, q[1] + (r() - 0.6) * 26, 4 + r() * 5, 3 + r() * 4, ['#ff9ec4', '#e8709f', '#ffc8dc'][i % 3]);
    }
  },
  weather(t) {
    for (let i = 0; i < 36; i++) {
      const k = (t * (0.07 + (i % 4) * 0.02) + i * 0.171) % 1;
      rect((i * 61 + 480 - k * 130 + sin(t * 2 + i) * 9 + W) % W, k * 260, 2, 1 + (i % 2), i % 3 ? '#ff9ec4' : '#ffd2e2');
    }
  },
  mouth: (p) => [346, 100 + sin(p.t * 1.5) * 2],
  core: [376, 126],
  draw(p) {
    const y = sin(p.t * 1.5) * 2,
      c = '#d23a3f',
      d = '#8c1f38',
      l = '#f26a55',
      ivory = '#fff0cc',
      hair = '#f0ecff',
      hd = '#b9b2dc';
    for (const x of [352, 412]) {
      limb(
        [
          [x + 4, 158],
          [x, 178],
          [x - 2, 190],
        ],
        17,
        13,
        d,
        14,
      );
      limb(
        [
          [x + 2, 158],
          [x - 2, 178],
          [x - 4, 190],
        ],
        14,
        11,
        c,
        14,
      );
      ell(x - 7, 195, 20, 7, d);
      ell(x - 8, 194, 18, 5, c);
      for (let i = 0; i < 3; i++)
        poly(
          [
            [x - 28 + i * 8, 199],
            [x - 25 + i * 8, 191],
            [x - 20 + i * 8, 199],
          ],
          ivory,
        );
      rect(x - 14, 176, 26, 4, '#e8c65a');
    }
    limb(
      [
        [424, 100 + y],
        [456, 122 + y],
        [446, 154 + y],
      ],
      17,
      11,
      d,
      20,
    );
    limb(
      [
        [424, 100 + y],
        [454, 122 + y],
        [444, 154 + y],
      ],
      14,
      9,
      c,
      20,
    );
    ell(442, 158 + y, 12, 11, d);
    ell(440, 157 + y, 10, 9, c);
    for (let i = 0; i < 11; i++) {
      const a = -0.3 + i * 0.36,
        k = 44 + (i % 2) * 14 + sin(p.t * 2 + i) * 2;
      poly(
        [
          [376 + cos(a - 0.3) * 32, 82 + y - sin(a - 0.3) * 30],
          [376 + cos(a) * k, 78 + y - sin(a) * k * 0.86],
          [376 + cos(a + 0.3) * 32, 82 + y - sin(a + 0.3) * 30],
        ],
        i % 2 ? hair : hd,
      );
    }
    ell(386, 128 + y * 0.6, 50, 40, d);
    ell(382, 125 + y * 0.6, 47, 37, c);
    ell(362, 114 + y * 0.6, 19, 12, l);
    ell(394, 114 + y * 0.6, 19, 12, l);
    rect(377, 106 + y * 0.6, 2, 24, d);
    for (let i = 0; i < 3; i++) {
      rect(362, 132 + i * 8 + y * 0.6, 13, 1, d);
      rect(381, 132 + i * 8 + y * 0.6, 13, 1, d);
    }
    for (let i = 0; i < 6; i++) ell(346 + i * 13, 100 + y + sin(i * 0.63) * 12, 5, 5, i % 2 ? '#3f58c8' : '#6f8cf0');
    poly(
      [
        [336, 148],
        [432, 148],
        [438, 172],
        [424, 166],
        [414, 180],
        [400, 168],
        [384, 184],
        [370, 168],
        [354, 180],
        [346, 166],
        [330, 172],
      ],
      '#eab13a',
    );
    for (let i = 0; i < 9; i++)
      poly(
        [
          [340 + i * 11, 150],
          [346 + i * 11, 150],
          [342 + i * 10, 164],
        ],
        '#2a1420',
      );
    rect(334, 145, 100, 6, '#5a2a8a');
    ell(378, 150, 7, 6, '#7a44b8');
    const h = y - p.wind * 4 + p.hit * 4,
      x = -p.hit * 8 + p.wind * 4;
    poly(
      [
        [348 + x, 62 + h],
        [332 + x, 38 + h],
        [366 + x, 52 + h],
      ],
      ivory,
    );
    poly(
      [
        [388 + x, 52 + h],
        [414 + x, 36 + h],
        [404 + x, 64 + h],
      ],
      ivory,
    );
    poly(
      [
        [336 + x, 44 + h],
        [332 + x, 38 + h],
        [343 + x, 42 + h],
      ],
      '#c98a4a',
    );
    poly(
      [
        [407 + x, 41 + h],
        [414 + x, 36 + h],
        [411 + x, 46 + h],
      ],
      '#c98a4a',
    );
    ell(374 + x, 80 + h, 37, 32, d);
    ell(371 + x, 78 + h, 35, 29, c);
    ell(364 + x, 60 + h, 20, 7, l);
    for (let i = 0; i < 5; i++)
      poly(
        [
          [350 + i * 10 + x, 50 + h],
          [360 + i * 10 + x, 50 + h],
          [353 + i * 9 + x, 62 + h],
        ],
        hair,
      );
    eye(354 + x, 76 + h, 7, '#ffcf2e', 1);
    const ex = 385 + x,
      ey = 76 + h;
    ell(ex, ey, 8, 8, '#fff6d8');
    ell(ex - 2, ey, 4.5, 6, '#ffcf2e');
    rect(ex - 3, ey - 3, 2, 7, '#150a12');
    poly(
      [
        [ex - 11, ey - 2],
        [ex + 10, ey - 11],
        [ex + 10, ey - 6],
        [ex - 9, ey + 1],
      ],
      '#150a12',
    );
    ell(364 + x, 86 + h, 8, 5, d);
    ell(363 + x, 85 + h, 6, 4, l);
    const o = 4 + p.wind * 3 + p.hit * 8;
    ell(367 + x, 98 + h, 19, o, '#3a0a1c');
    for (let i = 0; i < 5; i++)
      poly(
        [
          [352 + i * 6 + x, 97 + h - o * 0.8],
          [358 + i * 6 + x, 97 + h - o * 0.8],
          [355 + i * 6 + x, 101 + h - o * 0.8],
        ],
        '#fff',
      );
    poly(
      [
        [348 + x, 102 + h],
        [351 + x, 88 + h],
        [356 + x, 103 + h],
      ],
      ivory,
    );
    poly(
      [
        [380 + x, 103 + h],
        [386 + x, 87 + h],
        [388 + x, 101 + h],
      ],
      ivory,
    );
    const f = p.wind,
      z = p.hit,
      arm = [
        [340, 104 + y],
        [308 + f * 14, 118 + y - f * 38 + z * 8],
        [300 + f * 10 - z * 14, 146 + y - f * 72 + z * 12],
      ],
      q = arm[2],
      a = -2.05 - f * 0.35 - z * 0.85,
      ca = cos(a),
      sa = sin(a),
      club = (k) => [q[0] + ca * k, q[1] + sa * k];
    limb([club(-14), club(18), club(58)], 4, 14, '#1c1a2c', 40);
    limb([club(-14), club(18), club(58)], 2.6, 12, '#4c4a68', 40, -0.05, -0.1);
    for (let i = 0; i < 4; i++)
      for (const e of [-1, 0, 1]) {
        const m = club(28 + i * 11),
          n = 5 + i * 2;
        ell(m[0] - sa * e * n, m[1] + ca * e * n, 2.4, 2.4, '#d8d6f0');
      }
    ell(club(-15)[0], club(-15)[1], 4, 4, '#e8c65a');
    limb(arm, 17, 11, d, 24);
    limb(arm, 14, 9, c, 24, -0.05, -0.15);
    ell(q[0], q[1], 13, 12, d);
    ell(q[0] - 1, q[1] - 1, 11, 10, c);
    for (let i = 0; i < 3; i++) rect(q[0] - 9 + i * 6, q[1] - 2, 1, 7, d);
  },
  /** Its mask fell: a shy face, a bump, and an apology. */
  beaten(p) {
    const k = ease(p.off / 0.8),
      d = R((1 - k) * -40),
      c = '#d23a3f',
      dk = '#8c1f38',
      face = '#ffb4a0',
      hair = '#f0ecff',
      ivory = '#fff0cc',
      bow = R(Math.max(0, sin(p.t * 1.6)) * 5);
    ell(384, 199, 86, 7, '#0005');
    ell(388, 154 + d, 44, 36, dk);
    ell(385, 151 + d, 41, 33, c);
    /* Sitting, with the legs folded ahead. */
    for (const s of [-1, 1]) {
      limb([[385 + s * 16, 178 + d], [385 + s * 52, 184 + d], [385 + s * 14, 196]], 15, 10, dk, 24);
      limb([[385 + s * 16, 176 + d], [385 + s * 50, 182 + d], [385 + s * 14, 194]], 12, 8, c, 24);
    }
    poly([[356, 168 + d], [414, 168 + d], [420, 188 + d], [404, 182 + d], [386, 192 + d], [368, 182 + d], [350, 188 + d]], '#eab13a');
    for (let i = 0; i < 5; i++) poly([[360 + i * 11, 170 + d], [366 + i * 11, 170 + d], [362 + i * 10.5, 180 + d]], '#2a1420');
    rect(354, 165 + d, 62, 5, '#5a2a8a');
    const hx = 383,
      hy = 108 + d + bow;
    for (let i = 0; i < 9; i++) {
      const a = -0.25 + i * 0.45;
      ell(hx + cos(a) * 30, hy - sin(a) * 24, 11, 11, i % 2 ? hair : '#b9b2dc');
    }
    ell(hx, hy + 2, 29, 26, dk);
    ell(hx, hy, 27, 24, face);
    /* The bump. */
    ell(hx + 8, hy - 28, 10, 10, '#e2606a');
    ell(hx + 6, hy - 31, 4, 3, '#ff9ca0');
    closed(hx - 10, hy, 5, '#4a1420');
    closed(hx + 10, hy, 5, '#4a1420');
    limb([[hx - 17, hy - 11], [hx - 6, hy - 7]], 1, 1, '#4a1420', 12);
    limb([[hx + 17, hy - 11], [hx + 6, hy - 7]], 1, 1, '#4a1420', 12);
    ell(hx - 17, hy + 8, 5, 3, '#ff6f7a');
    ell(hx + 17, hy + 8, 5, 3, '#ff6f7a');
    closed(hx, hy + 13, 5, '#4a1420', true);
    const tear = (p.t * 0.9) % 1;
    ell(hx - 15, hy + 6 + tear * 14, 2, 3, '#9fdcff');
    /* The hands together. */
    for (const s of [-1, 1]) {
      limb([[385 + s * 34, 138 + d], [385 + s * 34, 164 + d], [385 + s * 5, 146 + d + bow * 0.5]], 11, 7, dk, 24);
      limb([[385 + s * 34, 136 + d], [385 + s * 32, 160 + d], [385 + s * 5, 144 + d + bow * 0.5]], 8, 5, c, 24);
      ell(385 + s * 4, 140 + d + bow * 0.5, 6, 11, face);
    }
    /* The mask, on the floor. */
    const mx = 312,
      my = lerp(96, 186, k) - sin(k * PI) * 30;
    poly([[mx - 17, my - 10], [mx - 30, my - 28], [mx - 6, my - 18]], ivory);
    poly([[mx + 17, my - 10], [mx + 30, my - 28], [mx + 6, my - 18]], ivory);
    ell(mx, my, 24, 19, dk);
    ell(mx, my - 1, 22, 17, c);
    for (const s of [-1, 1]) {
      ell(mx + s * 9, my - 4, 6, 4, '#1c0a14');
      limb([[mx + s * 18, my - 13], [mx + s * 3, my - 7]], 1.6, 1.6, '#1c0a14', 14);
    }
    rect(mx - 12, my + 5, 24, 7, '#3a0a1c');
    for (let i = 0; i < 4; i++) rect(mx - 10 + i * 6, my + 5, 3, 3, '#ffffff');
    if (k >= 1) dizzy(hx + 8, hy - 40, p.t, 18);
  },
};
