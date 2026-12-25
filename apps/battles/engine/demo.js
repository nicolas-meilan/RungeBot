/* Made-up avatars for the demo: drawn here, of nobody. */
export const makeAvatar = (i) => {
  const c = document.createElement('canvas');
  c.width = c.height = 70;
  const g = c.getContext('2d'),
    P = ['#ff6f61', '#3f7fe0', '#38b26a', '#ffb84d', '#8a4de0', '#ff7ac8', '#19b8a6', '#2b2440', '#f5e663', '#e8e4f4'];
  const bg = P[(i * 7) % 10],
    fg = P[(i * 3 + 4) % 10] === bg ? '#fff' : P[(i * 3 + 4) % 10];
  g.fillStyle = bg;
  g.fillRect(0, 0, 70, 70);
  const o = (x, y, r, k, ry = r) => {
      g.fillStyle = k;
      g.beginPath();
      g.ellipse(x, y, r, ry, 0, 0, 7);
      g.fill();
    },
    t = (p, k) => {
      g.fillStyle = k;
      g.beginPath();
      p.forEach(([x, y], n) => (n ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.fill();
    };
  const eyes = (y, d = 12, r = 5, k = '#17121f') => {
    o(35 - d, y, r, k);
    o(35 + d, y, r, k);
    o(33 - d, y - 2, r * 0.35, '#fff');
    o(33 + d, y - 2, r * 0.35, '#fff');
  };
  [
    () => {
      t(
        [
          [10, 34],
          [14, 6],
          [32, 20],
        ],
        fg,
      );
      t(
        [
          [60, 34],
          [56, 6],
          [38, 20],
        ],
        fg,
      );
      o(35, 42, 26, fg, 23);
      eyes(38);
      t(
        [
          [31, 48],
          [39, 48],
          [35, 53],
        ],
        '#ff8aa8',
      );
    },
    () => {
      o(35, 32, 23, '#fff');
      g.fillRect(12, 32, 46, 26);
      for (let k = 0; k < 4; k++) o(18 + k * 11.5, 58, 6, '#fff');
      eyes(32, 9, 5);
    },
    () => {
      o(35, 37, 27, '#ffd98a');
      eyes(33, 10, 4);
      g.strokeStyle = '#17121f';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(35, 40, 12, 0.2, 2.9);
      g.stroke();
      g.fillStyle = fg;
      g.fillRect(6, 8, 58, 15);
    },
    () => {
      g.fillStyle = '#fff';
      g.font = '900 50px system-ui';
      g.textAlign = 'center';
      g.fillText('KZMRX'[i % 5], 35, 53);
    },
    () => {
      o(35, 30, 24, '#f0ecf8');
      g.fillStyle = '#f0ecf8';
      g.fillRect(22, 40, 26, 20);
      o(26, 32, 7, '#17121f');
      o(45, 32, 7, '#17121f');
      for (let k = 0; k < 3; k++) {
        g.fillStyle = '#17121f';
        g.fillRect(27 + k * 7, 51, 2, 9);
      }
    },
    () => {
      t(
        [
          [0, 70],
          [22, 26],
          [44, 70],
        ],
        '#2b2440',
      );
      t(
        [
          [26, 70],
          [50, 34],
          [74, 70],
        ],
        '#40365c',
      );
      o(50, 20, 10, '#fff2ae');
    },
    () => {
      o(35, 30, 28, '#e0453c', 20);
      o(20, 26, 6, '#fff');
      o(46, 22, 7, '#fff');
      g.fillStyle = '#ffe9c9';
      g.fillRect(20, 40, 30, 24);
      eyes(50, 7, 3);
    },
    () => {
      o(35, 40, 25, '#8fdc6b', 22);
      o(20, 20, 10, '#8fdc6b');
      o(50, 20, 10, '#8fdc6b');
      o(20, 20, 6, '#fff');
      o(50, 20, 6, '#fff');
      o(21, 20, 3, '#17121f');
      o(51, 20, 3, '#17121f');
      g.strokeStyle = '#2c6b26';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(35, 38, 14, 0.3, 2.8);
      g.stroke();
    },
    () => {
      o(35, 26, 25, '#5a3220', 22);
      o(35, 40, 20, '#f0bd92', 22);
      g.fillStyle = '#5a3220';
      g.fillRect(14, 20, 42, 12);
      eyes(40, 8, 3);
      g.strokeStyle = '#17121f';
      g.lineWidth = 3;
      g.strokeRect(19, 34, 13, 11);
      g.strokeRect(38, 34, 13, 11);
      g.fillStyle = '#c25b4e';
      g.fillRect(29, 52, 12, 3);
    },
    () => {
      g.fillStyle = '#c9d3e6';
      g.fillRect(12, 18, 46, 40);
      g.fillStyle = '#17121f';
      g.fillRect(18, 28, 34, 14);
      eyes(35, 8, 4, '#4ff0d0');
      g.fillStyle = '#8b97ad';
      g.fillRect(33, 6, 4, 12);
      o(35, 7, 5, '#ff3d6e');
    },
  ][i % 10]();
  return c.toDataURL('image/png');
};
export const DEMO_NAMES = [
  'sofi_gg',
  'elmate',
  'LuchoTV',
  'nanaaa_',
  'pixelina',
  'tincho99',
  'CamiPlays',
  'Gordo_K',
  'valen_ok',
  'rodri',
  'juanchi',
  'MicaLive',
  'dark_toto',
  'agus_exe',
  'FlorDeLis',
  'Nico77',
  'petu',
  'La_Brujis',
  'zurdo10',
  'kiwi_',
  'mati_dev',
  'LolaSnow',
  'panchito',
  'RoxyRex',
  'tomi_afk',
  'gatubela',
  'ElProfe',
  'nubecita',
  'santi_ow',
  'abril__',
  'cacho',
  'Vicky_V',
  'PolarBear',
  'el_tano',
  'jaz_min',
  'Beto3000',
  'lunaaa',
  'chuletaa',
  'PepaPig4',
  'migue_uy',
  'dani_ok',
  'Ferchu',
  'ratatui',
  'xime_xd',
  'Turbo_T',
  'guille_',
  'Melon',
  'ari_ari',
  'Topo_gg',
  'cielito',
];
let demoAvatars;
/** Made-up people, in random order. */
export const demoPlayers = (n) => {
  demoAvatars ??= Array.from({ length: 50 }, (_, i) => makeAvatar(i));
  const start = (Math.random() * 50) | 0,
    all = Array.from({ length: n }, (_, i) => ({
      name: i < 50 ? DEMO_NAMES[i] : `${DEMO_NAMES[i % 50]}${i}`,
      color: ['#ff6f61', '#5fb0ff', '#7fdc6b', '#ffb84d', '#c77dff', '#ff8ad8', '#4fe0c8', '#f5e663'][(i * 5 + start) % 8],
      avatar: demoAvatars[(i * 7 + start) % 50],
    }));
  for (let i = n - 1; i > 0; i--) {
    const k = (Math.random() * (i + 1)) | 0;
    [all[i], all[k]] = [all[k], all[i]];
  }
  return all;
};
