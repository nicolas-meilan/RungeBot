import { G, newCanvas, on, sin, rng, hash, rect, ell, poly, limb, shade } from './pixels.js';
/*
 * Who fights: a body drawn here, with the Twitch avatar of each one as its face, and their chat color on what they wear. Each battle has its own
 * kind: soldiers, pirates, mice, ninjas, elves, ships, and so on. Without an avatar (or until it loads) the face is a drawn one.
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
/** What is held upright, and points ahead in a blow; `tip` paints its end. */
const held = {
  stick(hit, y, c, tip) {
    if (hit) {
      rect(16, y, 10, 1, c);
      tip(26, y, true);
    } else {
      rect(21, 10, 1, 18, c);
      tip(21, 9, false);
    }
  },
};
/** `body` goes under the face and `over` on top of it. */
export const KINDS = {
  /* The pages of the Three Kings: turban with its feather, tunic in their color, a staff or a lantern. */
  page: {
    weapons: ['staff', 'lantern'],
    ranged: ['lantern'],
    shot: 'orb',
    body(o, step, hit) {
      const c = o.color,
        dark = shade(c, -0.4),
        y = hit ? 20 : 22;
      legs(step, '#4a3322', '#6b4a30', '#7a2f2f');
      poly(
        [
          [8, 19],
          [17, 19],
          [20, 28],
          [5, 28],
        ],
        c,
      );
      poly(
        [
          [8, 19],
          [11, 19],
          [9, 28],
          [5, 28],
        ],
        dark,
      );
      rect(7, 24, 11, 2, '#ffd75e');
      if (o.weapon === 'staff') {
        if (hit) {
          rect(18, y + 1, 11, 1, '#a9713f');
          ell(28, y + 1, 2, 2, '#ffd75e');
        } else {
          rect(21, 8, 1, 20, '#a9713f');
          ell(22, 7, 3, 3, '#ffd75e');
        }
      } else {
        const x = hit ? 22 : 19;
        rect(x + 2, y - 4, 1, 4, '#c79a3a');
        rect(x, y, 5, 6, '#c79a3a');
        rect(x + 1, y + 1, 3, 4, '#fff2a8');
      }
      rect(16, y, 4, 3, '#f2b98a');
    },
    over(o) {
      ell(12, 5, 8, 4, '#f4ead2');
      ell(12, 3, 5, 3, '#f4ead2');
      rect(4, 6, 16, 2, o.color);
      rect(13, 0, 2, 4, shade(o.color, 0.3));
      rect(11, 2, 3, 3, '#e0453c');
    },
  },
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
  knight: {
    weapons: ['sword', 'lance', 'mace', 'crossbow', 'axe'],
    ranged: ['crossbow'],
    shot: 'bow',
    body(o, step, hit) {
      const c = o.color,
        dark = shade(c, -0.35);
      /* A cape for some. */
      if (o.r > 0.45)
        poly(
          [
            [8, 19],
            [1, 28],
            [9, 29],
          ],
          dark,
        );
      legs(step, '#8f9ab4', '#b4bed4', '#5a6480');
      rect(7, 19, 11, 8, '#b4bed4');
      rect(7, 19, 11, 1, '#eef2ff');
      rect(9, 20, 8, 7, c);
      rect(12, 20, 2, 7, '#fff6d8');
      rect(9, 22, 8, 2, '#fff6d8');
      rect(8, 27, 3, 2, c);
      rect(14, 27, 3, 2, dark);
      const y = hit ? 20 : 22,
        w = o.weapon;
      if (w === 'sword') {
        if (hit) {
          rect(20, y - 2, 1, 6, '#ffd75e');
          rect(21, y, 9, 2, '#f4f8ff');
          rect(21, y + 1, 8, 1, '#9aa6c4');
        } else {
          rect(20, 8, 2, 13, '#f4f8ff');
          rect(21, 8, 1, 13, '#9aa6c4');
          rect(18, 21, 6, 1, '#ffd75e');
          rect(20, 22, 2, 3, '#6b3a1e');
        }
      }
      if (w === 'lance') {
        if (hit) {
          rect(12, y + 1, 18, 1, '#f4ead2');
          rect(16, y - 1, 2, 5, '#9aa6c4');
        } else {
          rect(21, 3, 1, 26, '#f4ead2');
          for (let i = 0; i < 6; i++) rect(21, 5 + i * 4, 1, 2, c);
          rect(22, 4, 5, 3, c);
          rect(22, 7, 3, 1, dark);
        }
      }
      if (w === 'mace') {
        const [x, q] = hit ? [26, y + 1] : [21, 11];
        if (hit) rect(19, y + 1, 6, 1, '#8a5a34');
        else rect(21, 13, 1, 13, '#8a5a34');
        rect(x - 3, q, 7, 1, '#d7ddec');
        rect(x, q - 3, 1, 7, '#d7ddec');
        rect(x - 2, q - 2, 5, 5, '#8f98ad');
        rect(x - 1, q - 1, 2, 2, '#eef2ff');
      }
      if (w === 'axe') {
        if (hit) {
          rect(18, y + 1, 11, 1, '#8a5a34');
          rect(25, y - 2, 3, 3, '#8f98ad');
          rect(24, y + 2, 5, 3, '#d7ddec');
          rect(23, y + 5, 7, 1, '#f4f8ff');
        } else {
          rect(21, 9, 1, 18, '#8a5a34');
          rect(22, 11, 2, 3, '#8f98ad');
          rect(24, 10, 2, 5, '#d7ddec');
          rect(26, 8, 1, 9, '#f4f8ff');
          rect(19, 11, 2, 3, '#8f98ad');
        }
      }
      if (w === 'crossbow') {
        rect(18, y, 9, 2, '#8a5a34');
        rect(25, y - 4, 1, 10, '#c98544');
        rect(hit ? 25 : 21, y - 3, 1, 8, '#e9e4d8');
      }
      rect(16, y, 4, 3, '#d7ddec');
      /* The shield, with their color. */
      poly(
        [
          [2, 19],
          [9, 19],
          [9, 25],
          [5.5, 29],
          [2, 25],
        ],
        '#eef2ff',
      );
      poly(
        [
          [3, 20],
          [8, 20],
          [8, 25],
          [5.5, 28],
          [3, 25],
        ],
        c,
      );
      rect(5, 20, 1, 7, '#fff6d8');
      rect(3, 22, 5, 1, '#fff6d8');
    },
    over(o) {
      /* A great helmet with its visor up, and feathers. */
      rect(4, 3, 16, 4, '#c3ccdf');
      rect(5, 2, 14, 1, '#eef2ff');
      rect(4, 6, 17, 2, '#8f9ab4');
      rect(4, 6, 17, 1, '#f4f8ff');
      for (let i = 0; i < 4; i++) rect(8 + i * 3, 4, 1, 2, '#3b4258');
      rect(4, 8, 2, 11, '#aab4cb');
      rect(3, 8, 1, 10, '#7f8aa3');
      rect(18, 8, 2, 4, '#aab4cb');
      rect(5, 17, 14, 2, '#aab4cb');
      rect(5, 17, 14, 1, '#d7ddec');
      if (o.r < 0.7) {
        rect(9, 0, 6, 2, o.color);
        rect(5, 0, 5, 3, shade(o.color, 0.25));
        rect(2, 1, 4, 5, o.color);
        rect(1, 4, 2, 5, shade(o.color, -0.3));
      } else {
        rect(4, 0, 2, 4, '#f0ead8');
        rect(2, 0, 2, 2, '#f0ead8');
        rect(18, 0, 2, 4, '#f0ead8');
        rect(20, 0, 2, 2, '#f0ead8');
      }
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

  mouse: {
    weapons: ['needle', 'fork', 'cheese'],
    ranged: ['cheese'],
    shot: 'ball',
    body(o, step, hit) {
      limb(
        [
          [8, 26],
          [3, 28],
          [1, 23],
          [3, 19],
        ],
        0.8,
        0.6,
        '#f0a0b4',
        20,
      );
      legs(step, '#8d8a9c', '#aaa7ba', '#f0a0b4');
      rect(7, 19, 11, 8, '#aaa7ba');
      rect(7, 19, 11, 5, o.color);
      rect(11, 19, 3, 8, '#e6e3f0');
      rect(7, 24, 11, 1, shade(o.color, -0.35));
      const y = hit ? 20 : 22;
      rect(16, y, 4, 2, '#aaa7ba');
      if (o.weapon === 'needle') {
        if (hit) {
          rect(19, y, 10, 1, '#eef2ff');
          rect(19, y - 1, 2, 3, '#ff5a7a');
        } else {
          rect(20, 9, 1, 13, '#eef2ff');
          rect(19, 21, 3, 2, '#ff5a7a');
        }
      }
      if (o.weapon === 'fork')
        held.stick(hit, y, '#d7ddec', (x, q, flat) => {
          for (const i of [-2, 0, 2])
            if (flat) rect(x - 1, q + i, 4, 1, '#eef2ff');
            else rect(x + i, q - 4, 1, 5, '#eef2ff');
          if (flat) rect(x - 1, q - 2, 1, 5, '#eef2ff');
          else rect(x - 2, q, 5, 1, '#eef2ff');
        });
      if (o.weapon === 'cheese') {
        poly(
          [
            [18, y + 2],
            [27, y - 3],
            [27, y + 3],
            [18, y + 3],
          ],
          '#ffce4a',
        );
        rect(22, y + 1, 1, 1, '#c98a1e');
        rect(25, y, 1, 1, '#c98a1e');
      }
    },
    over(o) {
      for (const x of [4, 21]) {
        ell(x, 5, 4.5, 4.5, '#aaa7ba');
        ell(x, 5, 2.6, 2.6, '#f7b0c2');
      }
      rect(7, 3, 11, 3, '#aaa7ba');
      rect(7, 3, 11, 1, '#cbc8d8');
      if (o.r < 0.5) {
        rect(9, 1, 7, 3, o.color);
        rect(7, 3, 11, 1, shade(o.color, -0.3));
      }
      for (const x of [2, 19]) {
        rect(x, 14, 4, 1, '#ffffffaa');
        rect(x, 17, 4, 1, '#ffffffaa');
      }
    },
  },
  ninja: {
    weapons: ['katana', 'kunai', 'staff', 'katana'],
    ranged: ['kunai'],
    shot: 'bow',
    body(o, step, hit) {
      const c = '#4a4a78',
        l = '#6d6ea6';
      legs(step, c, l, '#24223c');
      rect(7, 19, 11, 8, c);
      poly(
        [
          [8, 19],
          [13, 25],
          [17, 19],
        ],
        l,
      );
      rect(7, 24, 11, 2, o.color);
      rect(5, 24, 2, 5, o.color);
      const y = hit ? 20 : 22;
      rect(16, y, 4, 2, l);
      if (o.weapon === 'katana') {
        if (hit) {
          rect(19, y - 1, 1, 4, '#ffd75e');
          rect(20, y, 10, 1, '#f4f8ff');
          rect(20, y + 1, 9, 1, '#9aa6c4');
        } else {
          rect(20, 9, 1, 12, '#f4f8ff');
          rect(21, 8, 1, 12, '#9aa6c4');
          rect(19, 21, 4, 1, '#ffd75e');
          rect(20, 22, 1, 3, o.color);
        }
      }
      if (o.weapon === 'kunai') {
        rect(20, y, 3, 1, '#8a5a34');
        poly(
          [
            [23, y - 1],
            [28, y + 0.5],
            [23, y + 2],
          ],
          '#d7ddec',
        );
      }
      if (o.weapon === 'staff') held.stick(hit, y, '#c98544', (x, q) => rect(x, q, 2, 2, '#ffd75e'));
    },
    over(o) {
      rect(4, 3, 16, 4, '#4a4a78');
      rect(4, 3, 16, 1, '#8384bd');
      rect(4, 6, 3, 13, '#4a4a78');
      rect(18, 6, 2, 13, '#4a4a78');
      rect(4, 7, 16, 2, o.color);
      rect(10, 6, 5, 3, '#c3ccdf');
      rect(1, 7, 3, 2, o.color);
      rect(0, 9, 2, 4, shade(o.color, -0.25));
      rect(6, 17, 13, 2, '#4a4a78');
    },
  },
  farmer: {
    weapons: ['pitchfork', 'shovel', 'corn', 'pitchfork'],
    ranged: ['corn'],
    shot: 'ball',
    body(o, step, hit) {
      legs(step, '#33589a', '#4470b8', '#5b3a22');
      rect(7, 19, 11, 8, o.color);
      rect(8, 21, 9, 6, '#4470b8');
      rect(8, 19, 2, 3, '#4470b8');
      rect(15, 19, 2, 3, '#4470b8');
      rect(9, 21, 1, 1, '#ffd75e');
      rect(15, 21, 1, 1, '#ffd75e');
      rect(11, 23, 3, 2, '#33589a');
      const y = hit ? 20 : 22;
      rect(16, y, 4, 2, o.color);
      if (o.weapon === 'pitchfork')
        held.stick(hit, y, '#a9713f', (x, q, flat) => {
          for (const i of [-3, 0, 3])
            if (flat) rect(x - 2, q + i, 5, 1, '#d7ddec');
            else rect(x + i, q - 5, 1, 6, '#d7ddec');
          if (flat) rect(x - 2, q - 3, 1, 7, '#d7ddec');
          else rect(x - 3, q, 7, 1, '#d7ddec');
        });
      if (o.weapon === 'shovel')
        held.stick(hit, y, '#a9713f', (x, q, flat) => {
          if (flat) rect(x - 2, q - 2, 5, 5, '#aab4cb');
          else rect(x - 2, q - 5, 5, 6, '#aab4cb');
        });
      if (o.weapon === 'corn') {
        rect(19, y - 1, 7, 3, '#ffd24a');
        for (let i = 0; i < 3; i++) rect(20 + i * 2, y, 1, 1, '#d89a1e');
        rect(17, y - 1, 3, 3, '#5f9440');
        if (hit) rect(27, y, 2, 1, '#fff');
      }
    },
    over(o) {
      ell(12, 6, 13, 2.4, '#c99a34');
      ell(12, 5, 13, 2, '#f0cc66');
      rect(6, 0, 13, 5, '#f0cc66');
      rect(6, 0, 13, 1, '#ffe89a');
      rect(6, 3, 13, 2, o.r < 0.5 ? '#a8323a' : o.color);
    },
  },
  explorer: {
    weapons: ['torch', 'pistol', 'pick', 'torch'],
    ranged: ['pistol'],
    shot: 'ball',
    body(o, step, hit) {
      legs(step, '#8a6a40', '#a5824f', '#4a2c1a');
      rect(5, 19, 3, 8, '#6b4426');
      rect(7, 19, 11, 8, '#d8bc84');
      rect(7, 19, 3, 8, '#b89a62');
      poly(
        [
          [8, 19],
          [13, 23],
          [17, 19],
        ],
        o.color,
      );
      rect(7, 25, 11, 1, '#5b2f1c');
      rect(12, 25, 2, 1, '#ffd75e');
      const y = hit ? 20 : 22;
      rect(16, y, 4, 2, '#d8bc84');
      if (o.weapon === 'torch') {
        const [x, q] = hit ? [27, y] : [21, 13];
        if (hit) rect(19, y, 7, 2, '#7a4a2a');
        else rect(20, 15, 2, 9, '#7a4a2a');
        ell(x, q, 3, 3.6, '#ff7a2f');
        ell(x, q + 1, 1.6, 2.2, '#ffe08a');
      }
      if (o.weapon === 'pistol') {
        rect(19, y - 1, 7, 2, '#8b95ad');
        rect(19, y + 1, 2, 3, '#7a4a2a');
        if (hit) rect(26, y - 2, 3, 4, '#ffe08a');
      }
      if (o.weapon === 'pick')
        held.stick(hit, y, '#8a5a34', (x, q, flat) => {
          if (flat) {
            rect(x, q - 4, 2, 9, '#aab4cb');
            rect(x - 1, q - 5, 2, 2, '#eef2ff');
          } else {
            rect(x - 4, q, 9, 2, '#aab4cb');
            rect(x + 4, q + 1, 2, 2, '#eef2ff');
          }
        });
    },
    over(o) {
      if (o.r < 0.55) {
        ell(12, 6, 12, 1.8, '#6b4426');
        rect(6, 0, 13, 6, '#8a5a34');
        rect(6, 0, 13, 1, '#b07a48');
        rect(11, 0, 3, 1, '#6b4426');
        rect(6, 4, 13, 2, o.color);
      } else {
        ell(12, 6, 11, 1.8, '#c9b282');
        ell(12, 4, 8, 4, '#eadbb0');
        rect(5, 5, 15, 1, o.color);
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
  page(x, y, k, gold) {
    /* Their turban, on the chest they carried. */
    rect(x - 5, y - 4 * k, 10, 4 * k, gold ? '#ffd75e' : '#8a5a34');
    ell(x, y - 7 * k, 5, 4 * k, gold ? '#fff2b0' : '#f4ead2');
    rect(x - 1, y - 11 * k, 2, 3, '#e0453c');
  },
  soldier(x, y, k, gold) {
    const a = gold ? '#ffd75e' : '#8d90a5',
      b = gold ? '#fff2b0' : '#b9bccd';
    rect(x - 4, y - 10 * k, 8, 10 * k, a);
    rect(x - 3, y - 11 * k, 6, 1, a);
    rect(x - 4, y - 10 * k, 2, 10 * k, b);
    rect(x, y - 8 * k, 1, 5 * k, '#4b4d60');
    rect(x - 1, y - 7 * k, 3, 1, '#4b4d60');
  },
  knight(x, y, k, gold) {
    /* Their sword, and the helmet on it. */
    rect(x, y - 12 * k, 2, 12 * k, gold ? '#fff2b0' : '#d7ddec');
    rect(x - 3, y - 7 * k, 8, 1, '#ffd75e');
    rect(x - 3, y - 15 * k, 8, 6 * k, gold ? '#ffd75e' : '#aab4cb');
    rect(x - 3, y - 15 * k, 8, 1, gold ? '#fff2b0' : '#eef2ff');
    rect(x - 2, y - 12 * k, 6, 1, '#1a1220');
    ell(x + 1, y - 1, 6, 2, '#46324f');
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

  mouse(x, y, k, gold) {
    poly(
      [
        [x - 7, y],
        [x + 6, y - 9 * k],
        [x + 7, y],
      ],
      gold ? '#ffd75e' : '#f0b83a',
    );
    poly(
      [
        [x - 7, y],
        [x + 7, y - 3 * k],
        [x + 7, y],
      ],
      gold ? '#fff2b0' : '#ffd76a',
    );
    rect(x + 2, y - 6 * k, 2, 2, '#b87a1e');
  },
  ninja(x, y, k, gold) {
    rect(x, y - 13 * k, 2, 9 * k, gold ? '#fff2b0' : '#c9d3e6');
    rect(x - 2, y - 13 * k, 6, 1, '#ffd75e');
    rect(x, y - 17 * k, 2, 4, gold ? '#ffd75e' : '#5a2a8a');
    rect(x + 2, y - 16 * k, 4, 1, '#ee5a55');
    ell(x, y - 1, 6, 2, '#454268');
  },
  farmer(x, y, k, gold) {
    ell(x, y - 2 * k, 8, 4 * k, gold ? '#ffd75e' : '#d8a840');
    ell(x, y - 5 * k, 6, 1.4, '#f0cc66');
    rect(x - 3, y - 9 * k, 6, 4 * k, '#f0cc66');
    rect(x - 3, y - 6 * k, 6, 1, '#a8323a');
  },
  explorer(x, y, k, gold) {
    ell(x, y - 1, 7, 2, '#b98a46');
    ell(x, y - 5 * k, 4, 4 * k, gold ? '#ffd75e' : '#f0ead8');
    rect(x - 3, y - 6 * k, 2, 2, '#2a180c');
    rect(x + 1, y - 6 * k, 2, 2, '#2a180c');
    ell(x, y - 9 * k, 7, 1.4, '#6b4426');
    rect(x - 4, y - 12 * k, 8, 3 * k, '#8a5a34');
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
export const lookOf = (player, kind, crowd, before) => {
  const h = hash(player.name),
    r = rng(h),
    K0 = KINDS[kind],
    weapon = K0.weapons[(r() * K0.weapons.length) | 0];
  const o = { color: player.color || '#a98bff', weapon, r: r(), ranged: K0.ranged.includes(weapon), shot: K0.shot };
  let face = before?.face() ?? drawnFace(h),
    loaded = before?.loaded() ?? false;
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
  return { ...o, frame, face: () => face, loaded: () => loaded };
};
