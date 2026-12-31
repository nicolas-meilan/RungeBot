import { W, H, R, sin, cos, PI, lerp, clamp, rng, rect, ell, poly, along, limb, gradient, eye, ease, closed, dizzy } from '../engine/pixels.js';

export const boss = {
  names: { es: 'Dragón de las Cenizas', en: 'Ashen Dragon' },
  accent: '#ff7a2f',
  fighters: 'soldier',
  shot: 'fire',
  close: 142,
  music: 45,
  background() {
    gradient(['#120a1c', '#1f0f28', '#3b1430', '#74222c', '#c2471f'], 0, 150);
    ell(250, 158, 120, 34, '#e8702a');
    ell(250, 160, 90, 24, '#ffb347');
    ell(250, 162, 52, 13, '#ffe08a');
    const r = rng(5);
    for (const [c, base, amp] of [
      ['#4c1a30', 128, 34],
      ['#2c1226', 144, 22],
    ]) {
      const pts = [[0, 175]];
      for (let x = 0; x <= W; x += 24) pts.push([x, base - r() * amp]);
      pts.push([W, 175]);
      poly(pts, c);
    }
    for (let i = 0; i < 26; i++) {
      const x = i * 20 + r() * 12,
        h = 14 + r() * 46 * (Math.abs(x - 240) / 240 + 0.25);
      poly(
        [
          [x - 10, 0],
          [x + 10, 0],
          [x + r() * 4, h],
        ],
        '#0c0714',
      );
    }
    poly(
      [
        [0, 0],
        [64, 0],
        [44, 60],
        [52, 110],
        [30, 170],
        [0, 180],
      ],
      '#0c0714',
    );
    poly(
      [
        [W, 0],
        [432, 0],
        [450, 70],
        [440, 120],
        [462, 175],
        [W, 180],
      ],
      '#0c0714',
    );
    gradient(['#2b1b33', '#432c42', '#5a3b48'], 160, H);
    for (let i = 0; i < 120; i++) {
      const y = 164 + r() ** 1.3 * 104,
        x = r() * W,
        w = 6 + (y - 160) * 0.22;
      rect(x, y, w, 1, r() > 0.5 ? '#2a1a30' : '#70495199');
    }
    for (let i = 0; i < 7; i++) {
      let x = r() * W,
        y = 170 + r() * 80;
      for (let k = 0; k < 14; k++) {
        rect(x, y, 4, 1, k % 3 ? '#ff7a2f' : '#ffd05e');
        x += 3 + r() * 3;
        y += R(r() * 2 - 0.8);
      }
    }
    for (let i = 0; i < 90; i++) {
      const a = r() * PI,
        d = Math.sqrt(r());
      rect(420 + cos(a) * 62 * d, 186 - sin(a) * 18 * d, 2, 1, ['#ffd75e', '#e0a52e', '#fff2ae'][i % 3]);
    }
  },
  weather(t) {
    for (let i = 0; i < 34; i++) {
      const k = (t * (0.05 + (i % 5) * 0.02) + i * 0.137) % 1;
      rect((i * 71 + sin(t + i) * 14) % W, 200 - k * 200, 1 + (i % 7 === 0), 1, i % 3 ? '#ff9a3f' : '#ffd98a');
    }
  },
  mouth: (p) => {
    const y = sin(p.t * 1.6) * 3;
    return [270 - p.hit * 12 + p.wind * 26, 92 + y - p.wind * 16 + p.hit * 10];
  },
  core: [372, 128],
  draw(p) {
    const s = sin(p.t * 1.6),
      y = s * 3,
      flap = sin(p.t * 2.4) * (0.6 + p.wind * 0.6);
    const red = '#b3262f',
      dark = '#7c1730',
      deep = '#4d1029',
      light = '#e0503c',
      bellyC = '#f2b36b',
      bellyD = '#cc7f49';
    const wing = (x0, y0, k, front) => {
      const a = [x0, y0],
        tip = [x0 + 28 * k + 52, y0 - 78 - flap * 26],
        w1 = [x0 + 84, y0 - 30 - flap * 12],
        w2 = [x0 + 78, y0 + 14 - flap * 4],
        w3 = [x0 + 48, y0 + 38];
      const elbow = [x0 + 6 * k + 8, y0 - 52 - flap * 18];
      poly(
        [
          a,
          elbow,
          tip,
          [lerp(tip[0], w1[0], 0.5) - 12, lerp(tip[1], w1[1], 0.55) + 4],
          w1,
          [lerp(w1[0], w2[0], 0.5) - 13, lerp(w1[1], w2[1], 0.5) + 2],
          w2,
          [lerp(w2[0], w3[0], 0.5) - 6, lerp(w2[1], w3[1], 0.5) - 8],
          w3,
        ],
        front ? '#d1573a' : '#6b1a33',
      );
      for (const e of [tip, w1, w2])
        limb([elbow, [lerp(elbow[0], e[0], 0.5), lerp(elbow[1], e[1], 0.5) - 3], e], 2.2, 0.8, front ? dark : deep, 18);
      limb([a, elbow], 5, 2.6, front ? red : deep, 14);
      poly(
        [
          [elbow[0] - 3, elbow[1]],
          [elbow[0] - 6, elbow[1] - 9],
          [elbow[0] + 2, elbow[1] - 2],
        ],
        '#f6e3bd',
      );
    };
    wing(368, 112 + y, 1, false);
    const tail = [
      [416, 168],
      [452, 178],
      [468, 150 + s * 4],
      [452, 128 + s * 8],
      [462, 108 + s * 9],
    ];
    limb(tail, 20, 2.5, dark, 34);
    limb(tail, 14, 1, red, 34, -0.15, -0.3);
    {
      const q = tail[4];
      poly(
        [
          [q[0] - 7, q[1] + 2],
          [q[0] + 2, q[1] - 14],
          [q[0] + 9, q[1] + 3],
        ],
        '#f6e3bd',
      );
    }
    ell(428, 168, 27, 24, dark);
    ell(426, 164, 24, 20, red);
    for (const x of [424, 352]) {
      rect(x - 10, 176, 20, 18, dark);
      ell(x - 5, 195, 17, 6, dark);
      for (let i = 0; i < 3; i++)
        poly(
          [
            [x - 24 + i * 9, 200],
            [x - 19 + i * 9, 191],
            [x - 14 + i * 9, 200],
          ],
          '#f6e3bd',
        );
    }
    ell(388, 146 + y * 0.5, 50, 44, dark);
    ell(384, 141 + y * 0.5, 46, 39, red);
    ell(376, 120 + y * 0.5, 26, 12, light);
    ell(366, 154 + y * 0.5, 27, 33, bellyD);
    ell(363, 153 + y * 0.5, 24, 31, bellyC);
    for (let i = 0; i < 7; i++) rect(343 + Math.abs(i - 3) * 2, 130 + i * 8 + y * 0.5, 40 - Math.abs(i - 3) * 4, 1, bellyD);
    const hx = 304 - p.hit * 14 + p.wind * 24,
      hy = 76 + y - p.wind * 18 + p.hit * 12;
    const neck = [
      [376, 128 + y * 0.5],
      [350, 112 + y],
      [340 + p.wind * 10, 88 + y],
      [hx + 12, hy],
    ];
    for (let i = 1; i < 8; i++) {
      const q = along(neck, i / 8);
      poly(
        [
          [q[0] + 4, q[1] - 12],
          [q[0] + 18, q[1] - 20 + i],
          [q[0] + 14, q[1] - 2],
        ],
        '#f6e3bd',
      );
    }
    limb(neck, 26, 14, dark, 26);
    limb(neck, 23, 12, red, 26, -0.05, -0.1);
    limb(neck, 13, 7, bellyD, 26, -0.85, 0.35);
    limb(neck, 11, 5.5, bellyC, 26, -0.95, 0.35);
    if (p.wind > 0)
      for (let i = 0; i < 4; i++) {
        const q = along(neck, clamp(p.wind * 1.2 - i * 0.12));
        ell(q[0] - 8, q[1] + 3, 6 - i, 6 - i, i ? '#ff9a3f' : '#ffe08a');
      }
    const open = p.hit * 13 + p.wind * 4 + 2 + (s > 0.8 ? 1 : 0);
    poly(
      [
        [hx + 14, hy - 8],
        [hx + 46, hy - 30],
        [hx + 26, hy - 2],
      ],
      '#f6e3bd',
    );
    poly(
      [
        [hx + 8, hy - 10],
        [hx + 30, hy - 36],
        [hx + 20, hy - 6],
      ],
      '#d9bd8b',
    );
    poly(
      [
        [hx + 6, hy + 6],
        [hx - 30, hy + 9 + open],
        [hx - 32, hy + 13 + open],
        [hx - 8, hy + 17 + open * 0.7],
        [hx + 12, hy + 14],
      ],
      dark,
    );
    poly(
      [
        [hx + 2, hy + 6],
        [hx - 27, hy + 9 + open],
        [hx - 4, hy + 12 + open * 0.5],
      ],
      '#ff8c5a',
    );
    for (let i = 0; i < 4; i++)
      poly(
        [
          [hx - 27 + i * 7, hy + 10 + open * (1 - i * 0.2)],
          [hx - 25 + i * 7, hy + 5 + open * (1 - i * 0.2)],
          [hx - 23 + i * 7, hy + 10 + open * (1 - i * 0.2)],
        ],
        '#fff6e0',
      );
    ell(hx + 6, hy, 18, 15, dark);
    ell(hx + 5, hy - 2, 16, 13, red);
    poly(
      [
        [hx + 4, hy - 12],
        [hx - 18, hy - 7],
        [hx - 35, hy - 6],
        [hx - 38, hy + 2],
        [hx - 34, hy + 7],
        [hx + 4, hy + 9],
      ],
      red,
    );
    poly(
      [
        [hx + 2, hy - 12],
        [hx - 18, hy - 7],
        [hx - 34, hy - 6],
        [hx - 18, hy - 3],
        [hx + 2, hy - 7],
      ],
      light,
    );
    for (let i = 0; i < 5; i++)
      poly(
        [
          [hx - 34 + i * 7, hy + 6],
          [hx - 32 + i * 7, hy + 12],
          [hx - 29 + i * 7, hy + 6],
        ],
        '#fff6e0',
      );
    rect(hx - 34, hy - 3, 4, 2, '#2a0a16');
    if (p.t % 3 < 0.5) ell(hx - 38, hy - 6 - (p.t % 3) * 14, 2, 2, '#c9b2b8');
    eye(hx - 3, hy - 4, 5, p.wind + p.hit > 0 ? '#ff3b1f' : '#f5a623', 1);
    wing(382, 118 + y, 1.2, true);
  },
  /** Knocked out on the floor: the tongue out and a thread of smoke. */
  beaten(p) {
    const k = ease(p.off / 0.8),
      drop = R((1 - k) * -40),
      red = '#b3262f',
      dark = '#7c1730',
      deep = '#4d1029',
      bellyC = '#f2b36b';
    ell(378, 199, 100, 7, '#0005');
    /* The wings, fallen at its sides. */
    poly([[396, 164 + drop], [430, 130 + drop * 2], [478, 196], [446, 186], [434, 198], [414, 186]], '#6b1a33');
    poly([[360, 168 + drop], [342, 142 + drop * 2], [302, 172], [322, 174], [320, 188], [350, 182]], '#6b1a33');
    limb([[404, 188], [440, 196], [466, 188], [470, 168]], 14, 2.5, dark, 30);
    ell(396, 172 + drop, 50, 27, dark);
    ell(393, 168 + drop, 46, 23, red);
    ell(386, 181 + drop, 32, 14, bellyC);
    for (const x of [368, 428]) {
      ell(x, 196, 17, 6, dark);
      for (let i = 0; i < 3; i++) poly([[x - 14 + i * 9, 201], [x - 10 + i * 9, 193], [x - 5 + i * 9, 201]], '#f6e3bd');
    }
    /* The neck and the head, flat on the ground. */
    const hy = 184 + drop;
    limb([[376, 164 + drop], [350, 158 + drop], [338, 182 + drop], [318, hy]], 20, 12, dark, 26);
    limb([[376, 161 + drop], [350, 155 + drop], [338, 179 + drop], [318, hy - 3]], 17, 9, red, 26);
    poly([[322, hy - 12], [348, hy - 28], [334, hy - 6]], '#f6e3bd');
    ell(316, hy, 19, 14, dark);
    ell(315, hy - 2, 17, 12, red);
    poly([[312, hy - 10], [280, hy - 4], [274, hy + 4], [280, hy + 11], [316, hy + 12]], red);
    rect(280, hy + 7, 36, 4, deep);
    for (let i = 0; i < 4; i++) poly([[284 + i * 8, hy + 7], [287 + i * 8, hy + 13], [290 + i * 8, hy + 7]], '#fff6e0');
    limb([[292, hy + 10], [282, hy + 17], [268, hy + 15], [262, hy + 19]], 4, 5, '#ff6f8a', 18);
    rect(278, hy - 2, 4, 2, '#2a0a16');
    closed(315, hy - 3, 5, '#2a0a16', true);
    for (let i = 0; i < 3; i++) {
      const q = (p.t * 0.45 + i / 3) % 1;
      ell(278 + sin(q * 7 + i) * 4, hy - 8 - q * 40, 2 + q * 4, 2 + q * 3, q < 0.6 ? '#e8d8de99' : '#e8d8de44');
    }
    if (k >= 1) dizzy(316, hy - 24, p.t);
  },
};
