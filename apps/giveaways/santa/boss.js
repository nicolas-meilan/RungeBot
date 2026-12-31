import { W, H, R, PI, sin, cos, rng, rect, ell, poly, limb, gradient, lerp, clamp, ease } from '../engine/pixels.js';

const LIGHTS = ['#ff4d5e', '#ffd75e', '#5fd0ff', '#7ee27a'];

/** A present with its bow, standing on (x, y). */
const gift = (x, y, size, i) => {
  const color = LIGHTS[i % 4],
    band = LIGHTS[(i + 1) % 4];
  rect(x - size, y - size * 1.6, size * 2, size * 1.6, color);
  rect(x - size - 1, y - size * 1.6, size * 2 + 2, 3, '#ffffff66');
  rect(x - 2, y - size * 1.6, 4, size * 1.6, band);
  ell(x - 4, y - size * 1.6 - 2, 4, 2.5, band);
  ell(x + 4, y - size * 1.6 - 2, 4, 2.5, band);
};

/** A snowy pine with its lights, standing at (x, y). */
const pine = (x, y, size, lit) => {
  rect(x - 2, y - 4, 4, 5, '#3a2417');
  for (let i = 0; i < 4; i++) {
    const top = y - size + (i * size) / 5,
      half = size * (0.14 + i * 0.09),
      low = top + size * 0.36;
    poly(
      [
        [x, top],
        [x + half, low],
        [x - half, low],
      ],
      i % 2 ? '#1c4a3c' : '#17403a',
    );
    poly(
      [
        [x, top],
        [x + half * 0.5, top + size * 0.15],
        [x - half * 0.5, top + size * 0.13],
      ],
      '#dceaf8',
    );
    if (lit) for (let k = -1; k <= 1; k++) rect(x + k * half * 0.55, low - 3 - Math.abs(k), 2, 2, LIGHTS[(i + k + 4) % 4]);
  }
};
/** A cottage with its windows on. */
const cottage = (x, y, w) => {
  rect(x, y - 22, w, 22, '#4b2c26');
  for (let i = 0; i < 4; i++) rect(x, y - 18 + i * 5, w, 1, '#371d1b');
  poly(
    [
      [x - 6, y - 20],
      [x + w / 2, y - 42],
      [x + w + 6, y - 20],
    ],
    '#e6f0fb',
  );
  poly(
    [
      [x + 2, y - 21],
      [x + w / 2, y - 37],
      [x + w - 2, y - 21],
    ],
    '#6b3b31',
  );
  for (const k of [0.2, 0.66]) {
    rect(x + w * k, y - 16, 7, 8, '#ffd75e');
    rect(x + w * k + 3, y - 16, 1, 8, '#4b2c26');
  }
};

export const boss = {
  names: { es: 'Papá Noel Malvado', en: 'Evil Santa' },
  accent: '#ff4d5e',
  fighters: 'elf',
  shot: 'ice',
  close: 131,
  music: 41,
  background() {
    gradient(['#0a1030', '#131c4a', '#253a70', '#4a5f98'], 0, 160);
    const r = rng(12);
    for (let i = 0; i < 70; i++) rect(r() * W, r() * 110, 1, 1, r() > 0.7 ? '#ffffff' : '#8fa6dd');
    for (let x = 0; x < W; x += 2) {
      const y = 46 + sin(x * 0.02) * 16 + sin(x * 0.05) * 5;
      rect(x, y, 2, 12, '#3fd8a01c');
      rect(x, y + 10, 2, 14, '#3fd8a030');
      rect(x, y + 24, 2, 5, '#7dffcf22');
    }
    for (const [color, base, amp] of [
      ['#34477f', 128, 36],
      ['#2a3a6c', 146, 20],
    ]) {
      const pts = [[0, 180]];
      for (let x = 0; x <= W; x += 30) pts.push([x, base - r() * amp]);
      pts.push([W, 180]);
      poly(pts, color);
    }
    gradient(['#8fa8d8', '#b9cdec', '#e2edfa'], 162, H);
    ell(80, 168, 120, 12, '#a9bfe4');
    ell(300, 170, 150, 12, '#9db5de');
    cottage(196, 168, 34);
    cottage(20, 166, 30);
    for (const [x, y, size] of [
      [74, 170, 46],
      [104, 174, 60],
      [160, 171, 44],
      [262, 172, 50],
      [462, 178, 78],
    ])
      pine(x, y, size, size > 50);
    for (let i = 0; i < 90; i++) {
      const y = 176 + r() * 90;
      rect(r() * W, y, 6 + (y - 170) * 0.2, 1, r() > 0.5 ? '#ffffff' : '#a3b9df');
    }
    for (let i = 0; i < 7; i++) {
      const x = r() * 270,
        y = 190 + r() * 66;
      ell(x, y, 13, 3, '#f7fbff');
    }
  },
  weather(t) {
    for (let i = 0; i < 90; i++) {
      const k = (t * (0.1 + (i % 5) * 0.03) + i * 0.137) % 1,
        size = i % 4 ? 1 : 2;
      rect((i * 67 + sin(t + i) * 9 + k * 30) % W, k * (H + 8) - 6, size, size, i % 3 ? '#ffffffcc' : '#cfe0ff99');
    }
  },
  /** The presents he gives, around the winner. */
  party(p) {
    for (const [i, x] of [150, 172, 312, 336].entries()) gift(x, 212 - Math.abs(sin(p.t * 5 + i)) * 7, 8 + (i % 2) * 3, i);
  },
  mouth: (p) => [306 - p.hit * 4, 94 + sin(p.t * 1.6) * 2],
  core: [366, 124],
  draw(p) {
    /* Beaten, he is good again: green eyes, a smile, and the presents come out of the sack. */
    const good = p.off >= 0,
      s = R(sin(p.t * 1.6) * 2),
      up = good ? 0 : p.wind,
      sl = good ? 0 : p.hit,
      coat = '#b3202f',
      dark = '#6f1024',
      light = '#d9384a',
      fur = '#eef3fb',
      grey = '#b7c3da',
      black = '#1b1420';
    /* The sack, full of something that is not presents. */
    ell(436, 128 + s, 36, 46, '#3a2417');
    ell(433, 124 + s, 32, 41, '#5b3a24');
    ell(424, 106 + s, 14, 18, '#74502f');
    rect(424, 76 + s, 20, 8, '#3a2417');
    for (const [x, y] of [
      [446, 112],
      [434, 134],
    ]) {
      const open = 1 + sin(p.t * 2 + x) * 0.4;
      const color = good ? '#3fe06a' : '#ff3d4f';
      rect(x, y + s, 4, 2 * open + 1, color);
      rect(x + 7, y + s, 4, 2 * open + 1, color);
    }
    /* Boots and trousers. */
    for (const x of [340, 386]) {
      rect(x - 12, 164, 25, 18, dark);
      rect(x - 13, 178, 27, 7, grey);
      rect(x - 13, 178, 27, 4, fur);
      rect(x - 14, 185, 27, 13, black);
      rect(x - 22, 191, 30, 7, black);
      rect(x - 20, 192, 8, 2, '#5a4b66');
    }
    /* The far arm, holding the sack. */
    limb(
      [
        [398, 92 + s],
        [424, 100 + s],
        [434, 84 + s],
      ],
      14,
      10,
      dark,
      20,
    );
    ell(434, 80 + s, 9, 8, black);
    /* The body: a big belly under the coat. */
    ell(366, 128 + s, 53, 49, dark);
    ell(362, 124 + s, 50, 46, coat);
    ell(346, 106 + s, 24, 19, light);
    rect(357, 84 + s, 12, 88, grey);
    rect(357, 84 + s, 8, 88, fur);
    ell(362, 168 + s, 48, 8, grey);
    ell(360, 166 + s, 47, 6, fur);
    rect(312, 136 + s, 102, 11, black);
    rect(312, 136 + s, 102, 2, '#3d3347');
    rect(350, 133 + s, 24, 17, '#ffd75e');
    rect(355, 138 + s, 14, 7, black);
    /* The head: hood of hair, face, and the eyes that glow. */
    const h = s - R(up * 4) + R(sl * 3),
      x = R(-sl * 6);
    ell(360 + x, 66 + h, 32, 29, grey);
    ell(354 + x, 62 + h, 25, 21, '#d99a7c');
    ell(350 + x, 58 + h, 20, 14, '#eab392');
    /* The beard, in locks. */
    for (const [bx, by, br] of [
      [332, 80, 10],
      [344, 90, 13],
      [360, 95, 14],
      [376, 88, 13],
      [386, 76, 11],
      [348, 102, 8],
      [360, 109, 7],
    ]) {
      ell(bx + x + 1, by + h + 2, br, br, grey);
      ell(bx + x, by + h, br - 1, br - 1, fur);
    }
    const o = 4 + up * 4 + sl * 6;
    if (good) {
      /* Ho, ho, ho. */
      ell(348 + x, 81 + h, 13, 8, '#3a0a16');
      rect(334 + x, 72 + h, 28, 8, '#d99a7c');
      rect(340 + x, 80 + h, 16, 3, '#fff6e0');
      ell(348 + x, 87 + h, 6, 2, '#e2705f');
    } else {
      ell(348 + x, 81 + h, 13, o, '#3a0a16');
      for (let i = 0; i < 5; i++) {
        rect(338 + x + i * 5, 81 + h - o + 1, 3, 3, '#fff6e0');
        if (o > 6) rect(339 + x + i * 5, 81 + h + o - 4, 3, 3, '#fff6e0');
      }
    }
    ell(338 + x, 73 + h, 11, 5, fur);
    ell(359 + x, 73 + h, 11, 5, fur);
    ell(345 + x, 67 + h, 6, 5, '#e2705f');
    ell(343 + x, 65 + h, 2, 2, '#ffb3a3');
    const glow = 0.5 + sin(p.t * 5) * 0.2 + up * 0.3;
    for (const [ex, side] of [
      [335, 1],
      [360, -1],
    ]) {
      ell(ex + x, 57 + h, 7, 6, good ? '#f4f8ff' : '#4a1420');
      ell(ex + x, 58 + h, 5, 4, good ? '#2fbf55' : '#ff2f42');
      ell(ex + x - 1, 58 + h, 2, 2 + glow, good ? '#ffffff' : '#fff2b0');
      if (good) {
        /* Calm brows, high and round. */
        ell(ex + x, 47 + h, 9, 3, fur);
        ell(ex + x, 69 + h, 6, 2, '#ff9d8a');
        continue;
      }
      /* The brows, down to the nose. */
      poly(
        [
          [ex + x - 9, 47 + h + (side > 0 ? 0 : 7)],
          [ex + x + 9, 47 + h + (side > 0 ? 7 : 0)],
          [ex + x + 9, 52 + h + (side > 0 ? 7 : 0)],
          [ex + x - 9, 52 + h + (side > 0 ? 0 : 7)],
        ],
        fur,
      );
    }
    /* The hat, with its tip hanging behind. */
    const tip = sin(p.t * 1.6 + 1) * 3 + sl * 6;
    limb(
      [
        [356 + x, 34 + h],
        [372 + x, 14 + h],
        [396 + x, 20 + h],
        [404 + x + tip, 42 + h],
      ],
      20,
      5,
      dark,
      30,
    );
    limb(
      [
        [354 + x, 33 + h],
        [370 + x, 13 + h],
        [394 + x, 18 + h],
        [402 + x + tip, 40 + h],
      ],
      17,
      3,
      coat,
      30,
    );
    ell(350 + x, 24 + h, 7, 5, light);
    ell(405 + x + tip, 47 + h, 8, 8, grey);
    ell(404 + x + tip, 46 + h, 7, 7, fur);
    ell(355 + x, 42 + h, 32, 8, grey);
    ell(354 + x, 40 + h, 31, 7, fur);
    /* The near arm, with a candy cane as big as a club. */
    const elbow = [304 + up * 10 - sl * 8, 118 + s - up * 26 + sl * 6],
      hand = [284 + up * 22 - sl * 18, 126 + s - up * 66 + sl * 22],
      turn = lerp(-0.35, 0.75, up) - sl * 1.5,
      along = (d, side = 0) => [hand[0] + sin(turn) * d + cos(turn) * side, hand[1] - cos(turn) * d + sin(turn) * side];
    const cane = [along(-24), along(8), along(34), along(50, -4), along(52, -18), along(40, -24)];
    limb(cane, 6, 6, '#8d1a2a', 60);
    limb(cane, 5, 5, '#f7f3f6', 60);
    for (let i = 0; i < 11; i++) {
      const d = -22 + i * 6.4;
      if (d < 38) {
        const [cx, cy] = along(d);
        limb(
          [
            [cx - 4, cy + 2],
            [cx + 4, cy - 2],
          ],
          1.6,
          1.6,
          '#e0283c',
          6,
        );
      }
    }
    for (const [d, side] of [
      [49, -5],
      [52, -16],
      [43, -24],
    ]) {
      const [cx, cy] = along(d, side);
      ell(cx, cy, 2.6, 4, '#e0283c');
    }
    limb([[326, 98 + s], elbow, hand], 15, 10, dark, 24);
    limb([[324, 96 + s], elbow, hand], 12, 7, coat, 24, 0, -0.15);
    ell(hand[0] + 5, hand[1] + 3, 10, 10, grey);
    ell(hand[0] + 4, hand[1] + 2, 9, 9, fur);
    ell(hand[0] - 2, hand[1], 8, 7, black);
    /* The presents jump out of the sack and pile up at his feet. */
    if (good)
      for (let i = 0; i < 6; i++) {
        const k = clamp((p.off - 0.2 - i * 0.18) / 0.7);
        if (k <= 0) continue;
        const to = [300, 462, 318, 446, 408, 328][i];
        gift(lerp(430, to, ease(k)), lerp(90, i > 3 ? 188 : 202, k) - sin(k * PI) * 46, 9 + (i % 3) * 2, i);
      }
    /* Snow in front of his feet. */
    for (let i = 0; i < 9; i++) ell(312 + i * 14, 197 + (i % 2) * 2, 12, 4, i % 2 ? '#dfeaf8' : '#f7fbff');
  },
};
