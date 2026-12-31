import { W, H, R, sin, cos, PI, rng, rect, ell, poly, limb, gradient, ease, dizzy } from '../engine/pixels.js';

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
  /** Out of power: it sits down with its core dark and raises a little white flag. */
  beaten(p) {
    const k = ease(p.off / 0.8),
      d = R((1 - k) * -40),
      m = '#8b97ad',
      dk = '#566179',
      ink = '#343c50',
      l = '#c9d3e6',
      y0 = '#f2b632';
    ell(374, 199, 98, 7, '#0005');
    poly([[336, 100 + d], [422, 104 + d], [424, 176 + d], [344, 178 + d]], dk);
    poly([[336, 100 + d], [398, 102 + d], [394, 172 + d], [346, 174 + d]], m);
    poly([[340, 102 + d], [398, 104 + d], [398, 110 + d], [338, 108 + d]], l);
    ell(372, 136 + d, 20, 20, ink);
    ell(372, 136 + d, 15, 15, '#1c1420');
    ell(367, 131 + d, 3, 3, '#6b6880');
    rect(348, 164 + d, 60, 14, ink);
    /* The legs, stretched ahead. */
    for (const [x, to] of [[356, 306], [400, 446]]) {
      limb([[x, 176 + d], [to, 186]], 12, 11, dk, 24);
      limb([[x, 173 + d], [to, 183]], 7, 7, m, 24);
      rect(to - 18, 174, 36, 26, dk);
      rect(to - 18, 174, 36, 5, l);
      for (let i = 0; i < 3; i++) rect(to - 12 + i * 10, 190, 4, 4, y0);
    }
    /* The head, hanging to a side. */
    const x = 366,
      y = 78 + d;
    poly([[x - 36, y - 18], [x + 24, y - 10], [x + 30, y + 6], [x + 20, y + 30], [x - 36, y + 24], [x - 46, y + 8]], dk);
    poly([[x - 36, y - 18], [x + 14, y - 11], [x + 10, y + 27], [x - 34, y + 22], [x - 44, y + 8]], m);
    poly([[x - 36, y - 18], [x + 23, y - 11], [x + 24, y - 6], [x - 38, y - 13]], l);
    poly([[x - 40, y - 4], [x + 14, y + 2], [x + 13, y + 16], [x - 41, y + 10]], '#170d1c');
    for (const ex of [x - 27, x - 1])
      for (let i = -4; i <= 4; i++) {
        rect(ex + i, y + 6 + i, 2, 2, '#8a90b4');
        rect(ex + i, y + 6 - i, 2, 2, '#8a90b4');
      }
    rect(x + 16, y - 26, 2, 16, ink);
    ell(x + 17, y - 27, 3, 3, '#6b1032');
    ell(336, 110 + d, 16, 14, m);
    ell(424, 112 + d, 15, 13, dk);
    limb([[332, 116 + d], [312, 150 + d], [318, 178]], 10, 8, ink, 24);
    rect(304, 172, 28, 22, dk);
    rect(304, 172, 28, 5, l);
    /* The arm with the flag. */
    const up = ease((p.off - 0.5) * 2),
      fx = 456,
      fy = 140 - up * 24;
    limb([[424, 118 + d], [448, 148 + d], [fx, fy]], 10, 7, ink, 24);
    ell(fx, fy, 10, 10, dk);
    rect(fx - 1, fy - 40, 3, 42, '#c98544');
    poly([[fx + 2, fy - 40], [fx + 22, fy - 36 + sin(p.t * 6) * 2], [fx + 21, fy - 20 + sin(p.t * 6 + 1) * 2], [fx + 2, fy - 23]], '#ffffff');
    for (let i = 0; i < 3; i++) {
      const q = (p.t * 0.4 + i / 3) % 1;
      ell(384 + sin(q * 6 + i) * 6, y - 20 - q * 34, 3 + q * 4, 3 + q * 3, q < 0.6 ? '#9aa0c099' : '#9aa0c044');
    }
    if (k >= 1) dizzy(x - 8, y - 30, p.t, 24);
  },
};
