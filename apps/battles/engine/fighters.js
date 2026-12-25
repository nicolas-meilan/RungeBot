import { G, newCanvas, on, sin, rng, hash, rect, ell, poly, shade } from './pixels.js';
/*
 * Who fights: a body drawn here, with the Twitch avatar of each one as its face, and their chat color on what they wear. Each battle has its own
 * kind: soldiers, pirates, elves, partygoers, or ships. Without an avatar (or until it loads) the face is a drawn one.
 */
export const SW = 30,
  SH = 34,
  FX = 13,
  FY = 31,
  HEAD = [6, 6, 13];
export const SKIN = ['#ffd9b3', '#f2b98a', '#c98a5b', '#8d5a3a'],
  HAIR = ['#2b1b17', '#6b3a1e', '#c9762b', '#f1d06b', '#d8d8e8', '#b0413e'];
export const legs = (step, a, b, boot) => {
  const l = [0, 2, 0, -1][step],
    k = [0, -1, 0, 2][step];
  rect(8 + l, 26, 3, 5, a);
  rect(13 + k, 26, 3, 5, b);
  rect(8 + l, 29, 4, 2, boot);
  rect(13 + k, 29, 4, 2, boot);
};
/** `body` goes under the face and `over` on top of it. */
export const KINDS = {
  soldier: {
    weapons: ['sword', 'bow', 'spear', 'hammer'],
    ranged: ['bow'],
    shot: 'bow',
    body(o, step, hit) {
      const c = o.color,
        dark = shade(c, -0.4);
      if (o.r > 0.5)
        poly(
          [
            [7, 19],
            [2, 27],
            [8, 28],
          ],
          shade(c, -0.55),
        );
      legs(step, '#6d7690', '#8b95ad', '#3b4258');
      rect(7, 19, 11, 8, '#9aa4bc');
      rect(9, 19, 7, 9, c);
      rect(9, 19, 2, 9, dark);
      rect(12, 21, 2, 5, '#fff6d8');
      rect(11, 22, 4, 2, '#fff6d8');
      rect(7, 25, 11, 1, '#4a3322');
      const y = hit ? 20 : 22,
        w = o.weapon;
      rect(16, y, 4, 2, '#c3ccdf');
      if (w === 'sword') {
        if (hit) {
          rect(20, y - 1, 1, 4, '#c79a3a');
          rect(21, y, 8, 2, '#eef2ff');
          rect(21, y + 1, 8, 1, '#9aa6c4');
        } else {
          rect(20, 11, 2, 10, '#eef2ff');
          rect(21, 11, 1, 10, '#9aa6c4');
          rect(18, 21, 6, 1, '#c79a3a');
        }
      }
      if (w === 'hammer') {
        if (hit) {
          rect(20, y, 5, 1, '#8a5a34');
          rect(24, y - 4, 5, 8, '#8f98ad');
          rect(24, y - 4, 5, 2, '#d7ddec');
        } else {
          rect(21, 13, 1, 14, '#8a5a34');
          rect(20, 9, 8, 5, '#8f98ad');
          rect(20, 9, 8, 1, '#d7ddec');
        }
      }
      if (w === 'spear') {
        if (hit) {
          rect(12, y, 13, 1, '#a9713f');
          rect(25, y - 1, 4, 3, '#eef2ff');
        } else {
          rect(21, 8, 1, 21, '#a9713f');
          rect(20, 5, 3, 4, '#eef2ff');
        }
      }
      if (w === 'bow') {
        rect(23, 15, 1, 11, '#c98544');
        rect(21, 13, 2, 2, '#c98544');
        rect(21, 26, 2, 2, '#c98544');
        rect(hit ? 18 : 21, 15, 1, 11, '#e9e4d8');
        if (hit) rect(18, 20, 10, 1, '#fff');
      }
    },
    over(o) {
      rect(4, 3, 16, 4, '#aab4cb');
      rect(4, 3, 16, 1, '#eef2ff');
      rect(4, 7, 3, 9, '#7f8aa3');
      rect(4, 7, 1, 9, '#aab4cb');
      rect(18, 7, 2, 4, '#7f8aa3');
      if (o.r < 0.6) {
        rect(8, 0, 8, 3, o.color);
        rect(5, 1, 4, 4, shade(o.color, -0.3));
      } else rect(10, 1, 4, 2, '#eef2ff');
    },
  },
  pirate: {
    weapons: ['cutlass', 'pistol', 'hook', 'cutlass'],
    ranged: ['pistol'],
    shot: 'ball',
    body(o, step, hit) {
      legs(step, '#3a2c3f', '#4c3b52', '#1f1622');
      rect(7, 19, 11, 8, '#f0ead8');
      for (let i = 0; i < 4; i++) rect(7, 20 + i * 2, 11, 1, '#4a6fa8');
      rect(7, 19, 3, 8, o.color);
      rect(15, 19, 3, 8, shade(o.color, -0.25));
      rect(7, 25, 11, 2, '#5b2f1c');
      rect(12, 25, 2, 2, '#ffd75e');
      const y = hit ? 20 : 22;
      rect(16, y, 4, 2, '#f0ead8');
      if (o.weapon === 'cutlass') {
        if (hit) {
          rect(20, y - 1, 1, 4, '#ffd75e');
          rect(21, y, 7, 2, '#eef2ff');
          rect(26, y - 1, 3, 2, '#eef2ff');
        } else {
          rect(20, 13, 2, 8, '#eef2ff');
          rect(21, 11, 2, 4, '#eef2ff');
          rect(18, 21, 6, 1, '#ffd75e');
        }
      }
      if (o.weapon === 'pistol') {
        rect(19, y - 1, 7, 2, '#8b95ad');
        rect(19, y + 1, 2, 3, '#7a4a2a');
        if (hit) {
          rect(26, y - 2, 3, 4, '#ffe08a');
        }
      }
      if (o.weapon === 'hook') {
        rect(20, y, 2, 2, '#8a5a34');
        rect(22, y - 3, 1, 4, '#d7ddec');
        rect(22, y - 4, 5, 1, '#d7ddec');
        rect(26, y - 3, 1, 3, '#d7ddec');
      }
    },
    over(o) {
      if (o.r < 0.55) {
        poly(
          [
            [1, 7],
            [6, 1],
            [19, 1],
            [24, 7],
          ],
          '#241a2c',
        );
        rect(1, 6, 23, 2, '#241a2c');
        rect(1, 7, 23, 1, '#ffd75e');
        rect(11, 2, 4, 3, '#f0ead8');
        rect(12, 3, 1, 1, '#241a2c');
        rect(14, 3, 1, 1, '#241a2c');
      } else {
        rect(5, 3, 15, 4, o.color);
        rect(5, 6, 15, 1, shade(o.color, -0.3));
        rect(2, 6, 3, 2, o.color);
        rect(1, 8, 2, 4, shade(o.color, -0.2));
        for (const x of [8, 13, 17]) rect(x, 4, 1, 1, '#fff');
      }
    },
  },
  elf: {
    weapons: ['cane', 'snowball', 'cane', 'snowball', 'star'],
    ranged: ['snowball'],
    shot: 'snow',
    body(o, step, hit) {
      legs(step, '#e8433f', '#f7f3f6', '#2f7a43');
      rect(7, 19, 11, 8, '#2f9a56');
      rect(7, 19, 3, 8, '#23713f');
      rect(7, 26, 11, 1, '#f7fbff');
      rect(9, 19, 7, 2, o.color);
      rect(7, 23, 11, 2, '#3a2417');
      rect(12, 23, 2, 2, '#ffd75e');
      /* The ears stick out of the face. */
      rect(3, 11, 3, 3, '#f2b98a');
      rect(2, 10, 2, 2, '#f2b98a');
      rect(19, 11, 3, 3, '#f2b98a');
      rect(21, 10, 2, 2, '#f2b98a');
      const y = hit ? 20 : 22;
      rect(16, y, 4, 2, '#2f9a56');
      if (o.weapon === 'cane') {
        if (hit) for (let i = 0; i < 5; i++) rect(19 + i * 2, y, 2, 2, i % 2 ? '#ffffff' : '#ff4d5e');
        else {
          for (let i = 0; i < 6; i++) rect(20, 12 + i * 2, 2, 2, i % 2 ? '#ffffff' : '#ff4d5e');
          rect(21, 10, 4, 2, '#ffffff');
          rect(25, 10, 2, 4, '#ff4d5e');
        }
      }
      if (o.weapon === 'snowball') ell(21, y - (hit ? 3 : 0), 3, 3, '#ffffff');
      if (o.weapon === 'star') {
        rect(21, y - 6, 1, 9, '#d8b070');
        rect(19, y - 9, 5, 5, '#ffd75e');
        rect(21, y - 11, 1, 9, '#fff2ae');
      }
    },
    over(o) {
      poly(
        [
          [5, 6],
          [11, -1],
          [17, 0],
          [20, 6],
        ],
        o.color,
      );
      rect(16, 0, 5, 3, shade(o.color, -0.25));
      rect(20, 2, 3, 4, shade(o.color, -0.25));
      ell(22, 7, 2, 2, '#ffffff');
      rect(4, 5, 17, 3, '#f7fbff');
      rect(4, 7, 17, 1, '#c5d3ea');
    },
  },
  party: {
    weapons: ['rocket', 'sparkler', 'rocket', 'bottle'],
    ranged: ['rocket', 'bottle'],
    shot: 'rocket',
    body(o, step, hit) {
      legs(step, '#2a2c4a', '#3a3d64', '#14142a');
      rect(7, 19, 11, 8, '#f3f0fa');
      rect(7, 19, 3, 8, '#3a3d64');
      rect(15, 19, 3, 8, '#2a2c4a');
      rect(11, 19, 4, 2, o.color);
      rect(12, 21, 1, 1, '#2a2c4a');
      rect(12, 24, 1, 1, '#2a2c4a');
      const y = hit ? 20 : 22;
      rect(16, y, 4, 2, '#3a3d64');
      if (o.weapon === 'rocket') {
        rect(21, y - 3, 1, 9, '#c98544');
        if (!hit) {
          rect(20, y - 9, 3, 7, o.color);
          rect(20, y - 7, 3, 1, '#ffffff');
          rect(21, y - 11, 1, 2, '#ffd75e');
        }
      }
      if (o.weapon === 'sparkler') {
        const [x, q] = hit ? [27, y] : [21, 11];
        if (hit) rect(20, y, 6, 1, '#c3ccdf');
        else rect(21, 12, 1, 11, '#c3ccdf');
        rect(x - 3, q, 7, 1, '#ffd75e');
        rect(x, q - 3, 1, 7, '#ffd75e');
        for (const k of [-2, 2]) {
          rect(x + k, q - 2, 1, 1, '#fff6c8');
          rect(x + k, q + 2, 1, 1, '#fff6c8');
        }
        rect(x - 1, q - 1, 3, 3, '#ffffff');
      }
      if (o.weapon === 'bottle') {
        rect(19, y - 2, 5, 4, '#2f7a43');
        rect(24, y - 1, 3, 2, '#ffd75e');
        rect(20, y - 1, 3, 2, '#f4ead2');
        if (hit) rect(27, y - 2, 3, 3, '#ffffff');
      }
    },
    over(o) {
      if (o.r < 0.6) {
        poly(
          [
            [6, 7],
            [12, -4],
            [19, 7],
          ],
          o.color,
        );
        rect(9, 3, 7, 1, '#ffffff');
        rect(7, 5, 11, 1, shade(o.color, -0.35));
        rect(11, 0, 3, 2, '#ffd75e');
      } else {
        rect(6, 0, 13, 5, '#2a2c4a');
        rect(6, 3, 13, 2, o.color);
        rect(3, 5, 19, 2, '#2a2c4a');
        rect(6, 0, 13, 1, '#4a4e80');
      }
    },
  },
  ship: {
    weapons: ['laser', 'laser', 'ram'],
    ranged: ['laser'],
    shot: 'laser',
    body(o, step, hit) {
      const c = o.color,
        d = shade(c, -0.4),
        l = shade(c, 0.4);
      rect(0, 21 + (step % 2), 5, 2, '#ffb347');
      rect(2, 21, 4, 3, '#fff2ae');
      poly(
        [
          [7, 23],
          [1, 30],
          [12, 27],
        ],
        d,
      );
      poly(
        [
          [5, 19],
          [23, 18],
          [29, 22],
          [23, 26],
          [6, 26],
        ],
        c,
      );
      rect(6, 19, 17, 1, l);
      poly(
        [
          [6, 24],
          [26, 24],
          [22, 27],
          [8, 27],
        ],
        d,
      );
      rect(4, 19, 3, 7, '#8b95ad');
      rect(24, 21, 5, 2, '#d7ddec');
      if (hit) ell(28, 22, 3, 3, '#ffffff');
      rect(10, 22, 2, 2, l);
      rect(14, 22, 2, 2, l);
    },
    over(o) {
      rect(4, 3, 1, 14, '#bfe9ff');
      rect(20, 5, 1, 13, '#bfe9ff');
      rect(5, 2, 14, 2, '#bfe9ff');
      rect(19, 3, 1, 2, '#bfe9ff');
      rect(16, 6, 2, 5, '#ffffff66');
      rect(4, 17, 17, 2, shade(o.color, -0.4));
    },
  },
};
/** What is left where each one falls. */
export const GRAVES = {
  soldier(x, y, k, gold) {
    const a = gold ? '#ffd75e' : '#8d90a5',
      b = gold ? '#fff2b0' : '#b9bccd';
    rect(x - 4, y - 10 * k, 8, 10 * k, a);
    rect(x - 3, y - 11 * k, 6, 1, a);
    rect(x - 4, y - 10 * k, 2, 10 * k, b);
    rect(x, y - 8 * k, 1, 5 * k, '#4b4d60');
    rect(x - 1, y - 7 * k, 3, 1, '#4b4d60');
  },
  pirate(x, y, k, gold) {
    rect(x - 1, y - 13 * k, 3, 13 * k, gold ? '#ffd75e' : '#4a2c1a');
    rect(x - 5, y - 10 * k, 11, 3, gold ? '#fff2b0' : '#5f3a22');
    rect(x - 1, y - 13 * k, 3, 1, '#d8b070');
    rect(x + 2, y - 7 * k, 3, 4, '#c0392b');
  },
  elf(x, y, k, gold) {
    rect(x - 5, y - 9 * k, 11, 9 * k, gold ? '#ffd75e' : '#c9364a');
    rect(x - 5, y - 9 * k, 3, 9 * k, gold ? '#fff2b0' : '#e25a69');
    rect(x, y - 9 * k, 2, 9 * k, '#f7fbff');
    rect(x - 3, y - 12 * k, 3, 3, '#f7fbff');
    rect(x + 2, y - 12 * k, 3, 3, '#f7fbff');
  },
  party(x, y, k, gold) {
    poly(
      [
        [x - 6, y],
        [x, y - 13 * k],
        [x + 6, y],
      ],
      gold ? '#ffd75e' : '#8a4de0',
    );
    rect(x - 3, y - 6 * k, 6, 1, gold ? '#fff2b0' : '#ff8ad8');
    rect(x - 5, y - 2 * k, 10, 1, gold ? '#fff2b0' : '#4fe0c8');
    rect(x - 1, y - 14 * k, 3, 3, '#fff2ae');
  },
  ship(x, y, k, gold, clock) {
    poly(
      [
        [x - 7, y],
        [x - 5, y - 4 * k],
        [x + 3, y - 5 * k],
        [x + 8, y],
      ],
      gold ? '#ffd75e' : '#4a5166',
    );
    rect(x - 3, y - 6 * k, 5, 2, '#2a3040');
    for (let i = 0; i < 3; i++) {
      const t = (clock * 0.5 + i / 3 + x * 0.1) % 1;
      ell(x + sin(t * 5) * 2, y - 7 - t * 16, 2 + t * 2, 2 + t * 2, '#aab4cb33');
    }
  },
};
export const drawnFace = (h) => {
  const g = newCanvas(13, 13),
    r = rng(h),
    skin = SKIN[(r() * 4) | 0],
    hair = HAIR[(r() * 6) | 0];
  on(g, () => {
    rect(0, 0, 13, 13, skin);
    rect(0, 0, 2, 13, shade(skin, -0.18));
    rect(0, 0, 13, 4, hair);
    rect(0, 4, 2, 5, hair);
    rect(6, 6, 1, 3, '#1a1220');
    rect(10, 6, 1, 3, '#1a1220');
    rect(7, 10, 3, 1, shade(skin, -0.45));
  });
  return g.canvas;
};
export const lookOf = (player, kind, crowd) => {
  const h = hash(player.name),
    r = rng(h),
    K0 = KINDS[kind],
    weapon = K0.weapons[(r() * K0.weapons.length) | 0];
  const o = { color: player.color || '#a98bff', weapon, r: r(), ranged: K0.ranged.includes(weapon), shot: K0.shot };
  let face = drawnFace(h),
    loaded = false;
  const cache = new Map();
  if (player.avatar) {
    const image = new Image();
    image.onload = () => {
      face = image;
      loaded = true;
      cache.clear();
    };
    image.src = player.avatar;
  }
  const frame = (pose, big = false, gold = false) => {
    const p = crowd && !big ? (pose === 4 ? 4 : pose & 1) : pose,
      key = `${p}${big}${gold}`;
    if (cache.has(key)) return cache.get(key);
    const q = big ? 14 : crowd ? 2 : 4,
      step = p === 4 ? 0 : p,
      b = kind !== 'ship' && step % 2 ? 1 : 0,
      body = newCanvas(SW, SH),
      over = newCanvas(SW, SH);
    on(body, () => {
      K0.body(o, step, p === 4);
      rect(HEAD[0], HEAD[1] + b, HEAD[2], HEAD[2], '#000');
    });
    on(over, () => {
      G.translate(0, b);
      K0.over(o);
    });
    const all = newCanvas(SW, SH);
    all.drawImage(body.canvas, 0, 0);
    all.drawImage(over.canvas, 0, 0);
    all.globalCompositeOperation = 'source-in';
    all.fillStyle = gold ? '#ffd75e' : '#120b1a';
    all.fillRect(0, 0, SW, SH);
    const out = newCanvas(SW * q, SH * q);
    for (const [x, y] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ])
      out.drawImage(all.canvas, x * q, y * q, SW * q, SH * q);
    out.drawImage(body.canvas, 0, 0, SW * q, SH * q);
    out.imageSmoothingEnabled = loaded;
    out.imageSmoothingQuality = 'high';
    out.drawImage(face, HEAD[0] * q, (HEAD[1] + b) * q, HEAD[2] * q, HEAD[2] * q);
    out.imageSmoothingEnabled = false;
    out.drawImage(over.canvas, 0, 0, SW * q, SH * q);
    cache.set(key, out.canvas);
    return out.canvas;
  };
  return { ...o, frame, face: () => face };
};
