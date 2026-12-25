import { W, H, R, sin, cos, PI, rng, rect, ell, poly, limb, gradient } from '../engine/pixels.js';

export const boss = {
  names: { es: 'Titán MK-9', en: 'Titan MK-9' },
  accent: '#ff3d6e',
  fighters: 'ship',
  flying: true,
  shot: 'plasma',
  close: 124,
  music: 40,
  background() {
    gradient(['#081020', '#0d2036', '#174058', '#2f7480', '#f0a060'], 0, 160);
    ell(120, 52, 23, 23, '#ffe9c0');
    ell(113, 47, 5, 5, '#e8c990');
    ell(128, 60, 4, 4, '#e8c990');
    const r = rng(21);
    for (let i = 0; i < 40; i++) rect(r() * W, r() * 70, 1, 1, '#cfe6ff');
    for (const [c, w, base, amp, lit] of [
      ['#123048', 26, 112, 56, '#2f6f86'],
      ['#0b1c2e', 34, 132, 66, '#ffce73'],
    ])
      for (let x = -10; x < W;) {
        const bw = w * (0.6 + r() * 0.8),
          h = 18 + r() * amp,
          y = base + 34 - h;
        rect(x, y, bw, 200, c);
        if (r() > 0.6) rect(x + bw / 2, y - 10, 1, 10, c);
        for (let a = x + 4; a < x + bw - 4; a += 5) for (let b = y + 5; b < 168; b += 7) if (r() > 0.62) rect(a, b, 2, 3, lit);
        x += bw + 2;
      }
    gradient(['#263044', '#323d54', '#3d4a62'], 166, H);
    rect(0, 166, W, 2, '#6f7f9c');
    rect(0, 176, W, 1, '#1b2232');
    for (let x = -40; x < W; x += 74)
      poly(
        [
          [x + 28, 214],
          [x + 66, 214],
          [x + 60, 219],
          [x + 20, 219],
        ],
        '#e8c65a',
      );
    for (let i = 0; i < 9; i++) {
      let x = r() * W,
        y = 184 + r() * 78;
      for (let k = 0; k < 12; k++) {
        rect(x, y, 3, 1, '#161c2a');
        x += r() * 6 - 1;
        y += r() * 2;
      }
    }
    for (const x of [16, 250]) {
      rect(x, 96, 3, 74, '#0a1220');
      rect(x, 96, 20, 2, '#0a1220');
      rect(x + 14, 98, 8, 3, '#fff0b8');
    }
  },
  weather(t) {
    for (let i = 0; i < 2; i++) {
      const a = sin(t * 0.4 + i * 2) * 60;
      poly(
        [
          [60 + i * 150, 166],
          [40 + i * 150 + a, 0],
          [78 + i * 150 + a, 0],
        ],
        '#d8f0ff12',
      );
    }
    for (let i = 0; i < 14; i++) {
      const k = (t * 0.12 + i * 0.071) % 1;
      rect(300 + ((i * 37) % 160) + k * 20, 190 - k * 180, 2, 2, '#8fa0b855');
    }
  },
  mouth: (p) => [322 + p.wind * 6, 62 + sin(p.t * 2) * 1.5],
  core: [370, 122],
  draw(p) {
    const s = R(sin(p.t * 2) * 1.5),
      m = '#8b97ad',
      d = '#566179',
      k = '#343c50',
      l = '#c9d3e6',
      a = '#ff3d6e',
      y0 = '#f2b632';
    const leg = (x) => {
      rect(x - 12, 156, 24, 24, d);
      rect(x - 12, 156, 7, 24, m);
      rect(x - 15, 170, 30, 7, k);
      rect(x - 20, 180, 42, 17, d);
      rect(x - 20, 180, 42, 4, l);
      rect(x - 20, 193, 42, 4, k);
      for (let i = 0; i < 3; i++) rect(x - 17 + i * 6, 187, 3, 3, y0);
    };
    leg(408);
    leg(342);
    rect(340, 144, 72, 18, k);
    rect(346, 146, 60, 6, d);
    const back = [
      [426, 92 + s],
      [452, 116 + s],
      [446, 150 + s + sin(p.t * 2) * 3],
    ];
    limb(back, 11, 8, k, 16);
    ell(446, 156 + s, 12, 12, d);
    for (const q of [-1, 1])
      poly(
        [
          [446 + q * 4, 160 + s],
          [446 + q * 14, 172 + s],
          [446 + q * 3, 176 + s],
        ],
        l,
      );
    poly(
      [
        [322, 76 + s],
        [428, 76 + s],
        [434, 92 + s],
        [418, 150 + s],
        [334, 150 + s],
        [316, 92 + s],
      ],
      d,
    );
    poly(
      [
        [322, 76 + s],
        [398, 76 + s],
        [390, 146 + s],
        [336, 146 + s],
        [318, 92 + s],
      ],
      m,
    );
    poly(
      [
        [326, 78 + s],
        [398, 78 + s],
        [397, 84 + s],
        [324, 84 + s],
      ],
      l,
    );
    for (let i = 0; i < 6; i++)
      poly(
        [
          [338 + i * 9, 140 + s],
          [343 + i * 9, 140 + s],
          [340 + i * 9, 146 + s],
          [335 + i * 9, 146 + s],
        ],
        i % 2 ? k : y0,
      );
    const glow = 0.5 + 0.5 * sin(p.t * 6);
    ell(362, 112 + s, 21, 21, k);
    ell(362, 112 + s, 17, 17, '#6b1032');
    ell(362, 112 + s, 13 + glow * 2 + p.wind * 2, 13 + glow * 2 + p.wind * 2, a);
    ell(360, 110 + s, 7 + p.wind * 4, 7 + p.wind * 4, '#ffd0dc');
    for (let i = 0; i < 8; i++) rect(361 + cos((i * PI) / 4) * 19, 111 + s + sin((i * PI) / 4) * 19, 2, 2, l);
    for (const [x, y] of [
      [326, 98],
      [392, 98],
      [386, 134],
      [340, 134],
    ])
      rect(x, y + s, 3, 3, k);
    rect(356, 66 + s, 26, 12, k);
    const h = s + R(p.wind * -3),
      x = R(p.wind * 6);
    poly(
      [
        [332 + x, 34 + h],
        [392 + x, 28 + h],
        [402 + x, 40 + h],
        [400 + x, 68 + h],
        [340 + x, 72 + h],
        [326 + x, 60 + h],
      ],
      d,
    );
    poly(
      [
        [332 + x, 34 + h],
        [380 + x, 29 + h],
        [380 + x, 66 + h],
        [340 + x, 70 + h],
        [326 + x, 60 + h],
      ],
      m,
    );
    poly(
      [
        [332 + x, 34 + h],
        [391 + x, 28 + h],
        [393 + x, 32 + h],
        [331 + x, 39 + h],
      ],
      l,
    );
    rect(326 + x, 44 + h, 50, 13, '#170d1c');
    const e = 334 + x + (sin(p.t * 1.3) * 0.5 + 0.5) * 30 * (1 - Math.max(p.wind, p.hit));
    rect(e - 5, 47 + h, 14, 7, '#8f1238');
    rect(e - 3, 47 + h, 10, 7, a);
    rect(e, 49 + h, 4, 3, '#fff');
    for (let i = 0; i < 5; i++) rect(338 + x + i * 7, 61 + h, 4, 6, k);
    rect(396 + x, 14 + h, 2, 18, k);
    ell(397 + x, 13 + h, 3, 3, p.t % 1 < 0.5 ? a : '#6b1032');
    const f = p.wind,
      z = p.hit;
    ell(322, 86 + s, 18, 15, d);
    ell(319, 83 + s, 15, 12, m);
    ell(315, 78 + s, 8, 4, l);
    ell(432, 86 + s, 14, 13, d);
    const arm = [
      [318, 92 + s],
      [292 + f * 12, 108 + s - f * 30 + z * 10],
      [272 + f * 14 - z * 26, 128 + s - f * 74 + z * 34],
    ];
    limb(arm, 10, 9, k, 18);
    limb(arm, 7, 6, m, 18, 0, -0.3);
    const q = arm[2];
    rect(q[0] - 15, q[1] - 11, 27, 23, d);
    rect(q[0] - 15, q[1] - 11, 27, 5, l);
    rect(q[0] - 15, q[1] - 6, 8, 18, m);
    for (let i = 0; i < 3; i++) rect(q[0] - 21, q[1] - 9 + i * 7, 8, 5, k);
  },
};
