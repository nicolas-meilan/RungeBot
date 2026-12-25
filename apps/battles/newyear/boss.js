import { W, H, R, sin, cos, PI, lerp, clamp, ease, rng, rect, ell, poly, limb, gradient, shade } from '../engine/pixels.js';

/** The year that comes. In January, the one that has just begun. */
const today = new Date();
const YEAR = String(today.getFullYear() + (today.getMonth() === 0 ? 0 : 1));

/* The digits of the sign, 5 x 7 each: a row is five bits. */
const DIGITS = [
  [14, 17, 17, 17, 17, 17, 14],
  [4, 12, 4, 4, 4, 4, 14],
  [14, 17, 1, 2, 4, 8, 31],
  [30, 1, 1, 14, 1, 1, 30],
  [18, 18, 18, 31, 2, 2, 2],
  [31, 16, 30, 1, 1, 17, 14],
  [14, 16, 30, 17, 17, 17, 14],
  [31, 1, 2, 4, 4, 8, 8],
  [14, 17, 17, 14, 17, 17, 14],
  [14, 17, 17, 15, 1, 1, 14],
];
const writeYear = (x, y, size, color) => {
  [...YEAR].forEach((digit, i) =>
    DIGITS[digit].forEach((bits, row) => {
      for (let col = 0; col < 5; col++) if (bits & (16 >> col)) rect(x + (i * 6 + col) * size, y + row * size, size, size, color);
    }),
  );
};

const X = 376,
  RADIUS = 43,
  TOP = 86,
  BOTTOM = 154,
  LIT = ['#ff5fa8', '#ffd75e', '#5fe0ff', '#a98bff', '#ffffff'],
  SPARKS = ['#ff6fa8', '#ffd75e', '#7ce0ff', '#a98bff', '#8ef0a0', '#ff8a4c'];
/** Where the ball is: down the pole as it loses life. */
const height = (p) => lerp(BOTTOM, TOP, clamp(p.life));
const PEOPLE = Array.from({ length: 74 }, (_, i) => {
  const r = rng(i * 97 + 5);
  return {
    x: (i % 37) * 13.4 + r() * 8 - 4,
    row: i < 37 ? 0 : 1,
    beat: r() * 6,
    color: SPARKS[(r() * 6) | 0],
    hat: r(),
    arms: r() > 0.45,
    light: r() > 0.72,
  };
});
/** One firework: it opens, falls, and goes out. `k` goes from 0 to 1. */
const firework = (x, y, k, size, color, seed, thick = 1) => {
  const rays = 18,
    reach = size * (1 - (1 - k) ** 3);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * PI * 2 + seed;
    for (let j = 0; j < 4; j++) {
      const d = reach * (1 - j * 0.16);
      if ((i + j + R(k * 20)) % 5 < k * 5 - 1) continue;
      rect(x + cos(a) * d, y + sin(a) * d + k * k * size * 0.35, (j ? 1 : 2) * thick, (j ? 1 : 2) * thick, j === 0 && k < 0.6 ? '#ffffff' : color);
    }
  }
};

export const boss = {
  names: { es: `La Bola del ${YEAR}`, en: `The ${YEAR} Ball` },
  accent: '#5fd0ff',
  fighters: 'party',
  shot: 'bolt',
  close: 142,
  music: 47,
  stays: true,
  background() {
    gradient(['#0a0a24', '#171242', '#33206a', '#6a2f86', '#a84a8c'], 0, 160);
    const r = rng(2026);
    for (let i = 0; i < 60; i++) rect(r() * W, r() * 70, 1, 1, '#dfe4ff');
    for (const [color, width, base, tall, chance] of [
      ['#2a1f5c', 24, 74, 50, 0.72],
      ['#17123c', 34, 96, 58, 0.6],
    ])
      for (let x = -8; x < W;) {
        const w = width * (0.7 + r() * 0.7),
          y = base - r() * tall + Math.abs(x - 230) * 0.06;
        rect(x, y, w, 180 - y, color);
        rect(x, y, w, 1, shade(color, 0.25));
        if (r() > 0.6) rect(x + w / 2, y - 9, 1, 9, color);
        for (let a = x + 3; a < x + w - 4; a += 5)
          for (let b = y + 5; b < 150; b += 7) if (r() > chance) rect(a, b, 2, 3, r() > 0.25 ? '#ffd98a' : '#8fd8ff');
        x += w + 1;
      }
    /* The signs of the avenue. */
    for (const [x, y, w, h, a, b] of [
      [150, 106, 26, 40, '#ff4f8a', '#ffd0e0'],
      [190, 112, 46, 26, '#28c8b8', '#d8fff8'],
      [264, 58, 26, 52, '#ffb02e', '#fff2c0'],
      [446, 62, 28, 50, '#7a5cff', '#e0d8ff'],
      [6, 108, 40, 28, '#3f8cff', '#d8e8ff'],
      [112, 112, 26, 34, '#ff7a3f', '#ffe4c8'],
    ]) {
      rect(x - 2, y - 2, w + 4, h + 4, '#0b0820');
      rect(x, y, w, h, a);
      rect(x, y, w, 2, b);
      ell(x + w / 2, y + h * 0.45, Math.min(w, h) * 0.27, Math.min(w, h) * 0.27, b);
      for (let i = 0; i < 2; i++) rect(x + 4, y + h - 9 + i * 4, w - 8 - i * 7, 2, b);
    }
    gradient(['#2a2350', '#3a3062', '#4c3f78'], 166, H);
    rect(0, 166, W, 3, '#8a7cb8');
    rect(0, 169, W, 1, '#15102e');
    for (let i = 0; i < 9; i++) {
      const x = -30 + i * 62;
      poly(
        [
          [x + 18, 246],
          [x + 50, 246],
          [x + 40, 268],
          [x, 268],
        ],
        '#7d70a8',
      );
    }
    /* The lights of the signs on the wet street, and confetti. */
    for (let i = 0; i < 90; i++) rect(r() * W, 172 + r() * 94, 6 + r() * 16, 1, ['#ff4f8a44', '#28c8b844', '#ffb02e44', '#7a5cff55'][i % 4]);
    for (let i = 0; i < 110; i++) rect(r() * W, 172 + r() * 96, 2, 1, SPARKS[i % 6]);
  },
  weather(t, p) {
    /* Now and then a firework far away; when the ball goes out, the whole sky. */
    const finale = p.off >= 0;
    for (let i = 0; i < (finale ? 14 : 2); i++) {
      const every = finale ? 1.3 : 3.4,
        clock = (finale ? p.off - (i % 7) * 0.18 : t) / every + (finale ? 0 : i * 0.5),
        turn = Math.floor(clock),
        k = clock - turn,
        r = rng(turn * 53 + i * 17);
      if (clock < 0) continue;
      firework(
        finale ? 30 + r() * 420 : 180 + r() * 120,
        (finale ? 34 : 40) + r() * (finale ? 70 : 24),
        k,
        (finale ? 34 : 14) + r() * (finale ? 24 : 6),
        SPARKS[(r() * 6) | 0],
        r() * 3,
        finale && i % 2 ? 2 : 1,
      );
    }
    for (const q of PEOPLE) {
      const jump = Math.max(0, sin(t * (finale ? 9 : 5) + q.beat)) * (finale ? 5 : 2.5),
        y = (q.row ? 162 : 153) - jump,
        skin = q.row ? '#2c2456' : '#1f1944';
      rect(q.x - 5, y + 4, 10, 170 - y, skin);
      ell(q.x, y, 4, 4, skin);
      if (q.hat > 0.4)
        poly(
          [
            [q.x - 4, y - 3],
            [q.x, y - 11],
            [q.x + 4, y - 3],
          ],
          shade(q.color, q.row ? -0.25 : -0.5),
        );
      if (q.arms) {
        rect(q.x - 7, y - 5, 2, 12, skin);
        rect(q.x + 6, y - 7, 2, 14, skin);
        if (q.light) {
          const on = R(t * 8 + q.beat) % 2;
          rect(q.x + 6 - on, y - 10 - on, 2 + on * 2, 2 + on * 2, '#fff2ae');
        }
      }
    }
    rect(0, 163, W, 2, '#a99cd0');
    rect(0, 165, W, 1, '#5a4c8a');
    for (let x = 6; x < W; x += 30) rect(x, 163, 2, 10, '#8a7cb8');
    for (let i = 0; i < 44; i++) {
      const k = (t * (0.06 + (i % 5) * 0.015) + i * 0.137) % 1;
      if ((i + R(t * 6)) % 4) rect((i * 59 + sin(t * 1.4 + i) * 12 + W) % W, k * H, 2, 1, SPARKS[i % 6]);
    }
  },
  mouth: (p) => [X - 24, height(p) + 8],
  core: (p) => [X, height(p)],
  draw(p) {
    const off = p.off >= 0,
      shake = off ? 0 : p.wind * sin(p.t * 40) * 1.6,
      x = X + shake,
      y = height(p) + (off ? 0 : sin(p.t * 2) * 0.8),
      radius = RADIUS + (off ? 0 : p.wind * 2);
    /* The pole and its stand. The lights of the part it already came down stay on. */
    rect(X - 3, 34, 7, 156, '#5a5f80');
    rect(X - 3, 34, 2, 156, '#aab0d0');
    ell(X, 33, 5, 5, '#ffd75e');
    for (let q = 42; q < 192; q += 8) rect(X - 1, q, 3, 3, q < y - radius ? LIT[(q / 8 + R(p.t * 5)) & 3] : '#34385a');
    poly(
      [
        [X - 40, 200],
        [X - 30, 188],
        [X + 30, 188],
        [X + 40, 200],
      ],
      '#4a4f74',
    );
    rect(X - 30, 188, 60, 2, '#aab0d0');
    rect(X - 40, 200, 80, 4, '#343858');
    for (let i = 0; i < 9; i++) rect(X - 32 + i * 8, 194, 3, 3, off || (i + R(p.t * 6)) % 3 ? '#7a6a3a' : '#ffe08a');
    /* The crown it hangs from. */
    rect(x - 9, y - radius - 6, 19, 8, '#8a90b4');
    rect(x - 9, y - radius - 6, 19, 2, '#dfe4ff');
    /* The mirrors, that turn. As it loses life they go out, one after another. */
    ell(x, y, radius, radius, '#1a1c38');
    const tile = 7;
    for (let row = -6; row <= 6; row++) {
      const dy = row * tile,
        half = Math.sqrt(Math.max(0, (radius - 1) ** 2 - dy * dy));
      if (half < 5) continue;
      const count = 9,
        turn = p.t * (off ? 0 : 0.35) + row * 0.5;
      for (let i = -1; i <= count; i++) {
        const spin = turn % 1,
          a = ((i + spin) / count) * PI - PI / 2,
          b = ((i + 1 + spin) / count) * PI - PI / 2,
          x0 = sin(clamp(a, -PI / 2, PI / 2)) * half,
          x1 = sin(clamp(b, -PI / 2, PI / 2)) * half;
        if (x1 - x0 < 1.5) continue;
        const id = (((i - Math.floor(turn)) * 7 + row * 13) % 97) + 97,
          chance = ((id * 37) % 100) / 100,
          lit = !off && chance < 0.3 + p.life * 0.75 && !(p.life < 0.3 && R(p.t * 14 + id) % 5 === 0),
          light = clamp(0.35 - (x0 + dy * 1.1) / (radius * 2.6), -0.45, 0.6),
          color = lit ? LIT[(id + R(p.t * 2.4)) % 5] : '#3c4166';
        rect(x + x0, y + dy - tile / 2, x1 - x0 - 1, tile - 1, shade(color, lit ? light - 0.12 : light * 0.6));
      }
    }
    if (!off) {
      ell(x - 21, y - 25, 6, 4, '#ffffffcc');
      ell(x - 27, y - 17, 2, 2, '#ffffffcc');
    }
    /* The face looks at the people. The lids come down in anger. */
    const hot = clamp(p.wind + p.hit);
    for (const [ex, r] of [
      [x - 21, 8],
      [x + 8, 9.5],
    ]) {
      const ey = y - 11;
      ell(ex, ey, r + 2, r + 2, '#120d2a');
      if (off) {
        for (let i = -4; i <= 4; i++) {
          rect(ex + i, ey + i, 2, 2, '#8a90b4');
          rect(ex + i, ey - i, 2, 2, '#8a90b4');
        }
        continue;
      }
      ell(ex, ey, r, r, hot > 0.4 ? '#fff6b0' : '#ffffff');
      ell(ex - 2.5, ey + 1, r * 0.5, r * 0.6, hot > 0.4 ? '#ff3b3b' : '#d0247a');
      rect(ex - 4, ey, 2, 4, '#120d2a');
      const inner = ex < x ? 1 : -1;
      poly(
        [
          [ex - inner * (r + 2), ey - r - 3],
          [ex + inner * (r + 2), ey - r - 3],
          [ex + inner * (r + 2), ey - 1],
          [ex - inner * (r + 2), ey - r + 1],
        ],
        '#120d2a',
      );
    }
    const open = off ? 2 : 4 + p.wind * 2 + p.hit * 4;
    rect(x - 25, y + 4, 34, open + 4, '#120d2a');
    if (!off)
      for (let i = 0; i < 5; i++) {
        poly(
          [
            [x - 24 + i * 6.6, y + 4],
            [x - 18 + i * 6.6, y + 4],
            [x - 21 + i * 6.6, y + 8 + p.hit],
          ],
          '#ffffff',
        );
        if (open > 5)
          poly(
            [
              [x - 24 + i * 6.6, y + 8 + open],
              [x - 18 + i * 6.6, y + 8 + open],
              [x - 21 + i * 6.6, y + 5 + open],
            ],
            '#ffffff',
          );
      }
    /* The year, on its sign across the ball. */
    const sign = y + 18 + (off ? 0 : p.hit * 3);
    rect(x - 35, sign - 3, 70, 20, '#120d2a');
    rect(x - 35, sign - 3, 70, 1, off ? '#4a4f74' : '#ffd75e');
    rect(x - 35, sign + 16, 70, 1, off ? '#4a4f74' : '#ffd75e');
    writeYear(x - 23, sign, 2, off ? '#4a4f74' : hot > 0.4 && R(p.t * 20) % 2 ? '#ffffff' : '#ffe45e');
    /* Sparks around it before each bolt. */
    if (!off && (hot > 0.15 || p.life < 0.3))
      for (let i = 0; i < 5; i++) {
        const r = rng(R(p.t * 16) * 11 + i),
          a = r() * PI * 2,
          far = radius + 6 + r() * 12 * Math.max(hot, 0.3);
        limb(
          [
            [x + cos(a) * radius, y + sin(a) * radius],
            [x + cos(a + 0.15) * (radius + 5), y + sin(a + 0.15) * (radius + 5)],
            [x + cos(a - 0.08) * far, y + sin(a - 0.08) * far],
          ],
          1,
          0.6,
          i % 2 ? '#ffffff' : '#9fe8ff',
          12,
        );
      }
    /* Smoke, once it is out. */
    if (off)
      for (let i = 0; i < 4; i++) {
        const k = (p.off * 0.5 + i / 4) % 1;
        ell(x - 10 + i * 8 + sin(k * 6 + i) * 4, y - radius - k * 40, 3 + ease(k) * 5, 3 + ease(k) * 4, '#9aa0c0' + (k < 0.5 ? '66' : '33'));
      }
  },
};
