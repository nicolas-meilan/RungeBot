import { W, H, newCanvas, on, R, sin, cos, PI, lerp, clamp, ease, rng, hash, rect, ell, poly, gradient } from './pixels.js';
import { lookOf, SW, SH, FX, FY } from './fighters.js';
import { Sound } from './sound.js';

/*
 * Chat vs chat: no boss, everybody against everybody. It speaks the same messages as battle.js (the contract of docs/ROADMAP-J.md):
 * players[0] wins and the last one falls first. The last two land the last blow at once; the one who stays is badly hurt, the doctors come, and
 * while `cry` runs they have to write to be saved. Without it the doctors save them by themselves. After 'lost' their soul waits for the rematch,
 * where everybody else gets up from their own grave. Nothing on the screen may tell who wins before the end: where each one stands, how they
 * move, whom they hit, and on which side of the duel they end up never depend on the order of `players`.
 */
const params = new URLSearchParams(location.search);
/** `?fps=30`: fewer pictures a second, for the small ones of the panel. */
const PAUSE = Number(params.get('fps')) > 0 ? 1000 / Number(params.get('fps')) : 0;
const TEXTS = {
  es: {
    name: 'CHAT CONTRA CHAT',
    join: 'Escribe',
    join2: 'para pelear',
    in: 'ANOTADOS',
    left: 'EN PIE',
    duel: 'DUELO FINAL',
    blow: '¡ÚLTIMO GOLPE!',
    one: '¡QUEDA UNO!',
    hurt: '¡RECIBISTE MUCHO DAÑO!',
    help: 'escribe en el chat para que te salven',
    saved: '¡SALVADO!',
    dead: 'no sobrevivió',
    fury: 'LA FURIA DEL CHAT',
    awake: 'ha despertado',
    win: '¡VICTORIA!',
    winner: 'GANA EL SORTEO',
  },
  en: {
    name: 'CHAT VS CHAT',
    join: 'Type',
    join2: 'to fight',
    in: 'FIGHTERS',
    left: 'STANDING',
    duel: 'FINAL DUEL',
    blow: 'LAST BLOW!',
    one: 'ONE LEFT!',
    hurt: 'YOU ARE BADLY HURT!',
    help: 'type in the chat to be saved',
    saved: 'SAVED!',
    dead: 'did not make it',
    fury: "THE CHAT'S FURY",
    awake: 'has awakened',
    win: 'VICTORY!',
    winner: 'WINS THE GIVEAWAY',
  },
};
let T = TEXTS.es;
const speak = (lang) => {
  T = TEXTS[lang] ?? TEXTS.en;
};
speak(params.get('lang') ?? 'es');

const STEP = 1 / 60,
  /* The last two, before the time to write begins. */
  DUEL = 6,
  RISE = 6,
  HEAL = 4.6,
  SIGN = 228,
  BIG_PICTURES = 60,
  GROUND = 182;
/** The streamer puts their camera in the top left corner: no text goes there, and nobody fights under it. */
const CAMERA = { w: 164, h: 98 };

let canvas, view;
const back = newCanvas(W, H),
  sky = newCanvas(W, 1);
let S;
const reset = () => {
  S = {
    phase: 'lobby',
    t: 0,
    clock: 0,
    frame: 0,
    title: '',
    command: '',
    count: 0,
    seconds: 26,
    cry: 0,
    fighters: [],
    places: [],
    byName: new Map(),
    feed: [],
    sparks: [],
    fallen: null,
    text: '',
    right: true,
    power: false,
    flash: 0,
    done: 0,
    rand: rng(1),
  };
};
reset();
/** Where each one was left in the last fight: the rematch gets them up from there. */
const graveOf = new Map();

const go = (phase) => {
  S.phase = phase;
  S.t = 0;
};
const tell = (message) => {
  if (parent !== window) parent.postMessage(message, '*');
};

/* Who fights. */
const halton = (i, b) => {
  let f = 1,
    r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
};
/** Inside the field, and out of the camera's corner: the names are over the heads. */
const inside = (x, y) => {
  const X = clamp(x, 14, 466);
  return [X, clamp(y, X < CAMERA.w + 16 ? 142 : 84, 262)];
};
const colorOf = (color) => (/^#[0-9a-f]{6}$/i.test(color ?? '') ? color : undefined);
const smaller = (avatar) => avatar?.replace(/-300x300(\.\w+)$/, '-70x70$1');
const dress = (f, p) =>
  Object.assign(f, {
    avatar: p.avatar,
    color: colorOf(p.color) ?? '#a98bff',
    look: lookOf({ ...p, color: colorOf(p.color) }, hash(p.name) & 1 ? 'knight' : 'soldier', S.crowd, f.look),
  });
const addFighter = (p) => {
  const f = { ...p, x: W / 2 + 110, y: SIGN, hx: 0, hy: 0, state: 'alive', at: 0, hit: 9, dx: 1, side: 1, moving: false, gx: 0, gy: 0, until: 0, foe: null };
  dress(f, p);
  S.fighters.push(f);
  S.byName.set(p.name, f);
  return f;
};
/** At random, the same in every page that shows it: it starts from the names in alphabetical order, so the order of the draw cannot change it. */
const scatter = (players, round) => {
  const list = [...players].sort((a, b) => (a.name < b.name ? -1 : 1)),
    r = rng(hash(`${round}|${list.map((p) => p.name).join('|')}`));
  for (let i = list.length - 1; i > 0; i--) {
    const k = (r() * (i + 1)) | 0;
    [list[i], list[k]] = [list[k], list[i]];
  }
  return list;
};
const sync = (players) => {
  const names = new Set(players.map((p) => p.name));
  S.fighters = S.fighters.filter((f) => names.has(f.name) || !S.byName.delete(f.name));
  let added = 0;
  for (const p of players) {
    const f = S.byName.get(p.name);
    if (!f) {
      addFighter(p);
      added++;
    } else if (p.avatar && p.avatar !== f.avatar) dress(f, p);
  }
  if (added > 0 && added < 3) Sound.join();
  const shown = Math.min(S.fighters.length, 11);
  S.fighters.forEach((f, i) => {
    const k = i - (S.fighters.length - shown);
    f.hidden = k < 0;
    f.hx = W / 2 + (k - (shown - 1) / 2) * 17;
    f.hy = SIGN;
  });
};

const alive = () => S.places.filter((f) => f.state === 'alive');
const nearest = (of, list) => {
  let found = null,
    best = Infinity;
  for (const f of list) {
    if (f === of) continue;
    const d = (f.x - of.x) ** 2 + (f.y - of.y) ** 2;
    if (d < best) {
      best = d;
      found = f;
    }
  }
  return found;
};
const scale = (count) => (count > 250 ? 0.55 : count > 120 ? 0.68 : count > 60 ? 0.85 : count > 30 ? 1 : 1.2);
const kill = (f, live) => {
  f.state = 'dead';
  f.at = 0;
  const by = nearest(f, live);
  f.side = by && by.x > f.x ? -1 : 1;
  if (by) {
    by.hit = 0;
    by.dx = f.x > by.x ? 1 : -1;
  }
  graveOf.set(f.name, { x: f.x, y: f.y });
  S.feed.unshift({ text: f.name, at: S.clock });
  S.feed.length = Math.min(S.feed.length, 3);
  Sound.fall();
};
/** When each one falls: faster at first, and the last two are left for the duel. */
const plan = () => {
  const victims = S.fighters.slice(2).reverse(),
    from = Math.min(2.6, S.length * 0.2),
    time = Math.max(1, S.length - from - 1);
  victims.forEach((f, i) => {
    f.falls = from + time * ((i + 1) / victims.length) ** 1.3;
  });
  for (const f of S.fighters.slice(0, 2)) f.falls = Infinity;
};
/** A free for all: each one goes to places of their own all over the field, and hits whoever is at hand. */
const roam = (dt) => {
  const live = alive(),
    size = scale(live.length),
    room = 30 * size,
    cells = new Map(),
    cell = (x, y) => ((x / 40) | 0) * 100 + ((y / 40) | 0);
  for (const f of live) {
    const k = cell(f.x, f.y);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(f);
  }
  S.frame++;
  live.forEach((f, i) => {
    f.hit += dt;
    /* With a crowd, a fourth of them think in each step. */
    const think = live.length < 120 || (i + S.frame) % 4 === 0;
    if (think) {
      if (S.t > f.until) {
        [f.gx, f.gy] = inside(10 + f.rand() * 460, f.rand() < 0.5 ? 84 + f.rand() * 90 : 170 + f.rand() * 92);
        f.until = S.t + 1.6 + f.rand() * 2;
      }
      const near = [],
        k = cell(f.x, f.y);
      for (const d of [-101, -100, -99, -1, 0, 1, 99, 100, 101]) for (const o of cells.get(k + d) ?? []) if (o !== f && near.length < 14) near.push(o);
      const foe = nearest(f, near);
      f.foe = foe;
      let vx = 0,
        vy = 0;
      const gx = f.gx - f.x,
        gy = f.gy - f.y,
        g = Math.hypot(gx, gy) || 1;
      if (g > 6) {
        vx += (gx / g) * 44;
        vy += (gy / g) * 40;
      }
      for (const o of near) {
        const ex = f.x - o.x,
          ey = (f.y - o.y) * 1.3,
          e = Math.hypot(ex, ey) || 1;
        if (e < room) {
          vx += (ex / e) * (room - e) * 6;
          vy += (ey / e) * (room - e) * 5;
        }
      }
      f.vx = vx;
      f.vy = vy;
    }
    f.moving = Math.hypot(f.vx ?? 0, f.vy ?? 0) > 14;
    [f.x, f.y] = inside(f.x + (f.vx ?? 0) * dt, f.y + (f.vy ?? 0) * dt);
    if (f.foe) {
      if (Math.abs(f.foe.x - f.x) > 2) f.dx = f.foe.x > f.x ? 1 : -1;
      if (f.hit > f.wait && Math.hypot(f.foe.x - f.x, f.foe.y - f.y) < 42 * size) {
        f.hit = 0;
        f.wait = 0.6 + f.rand() * 0.8;
        if (i % 5 === 0) Sound.hit();
      }
    }
  });
};

const duelists = () => [S.fighters[0], S.fighters[1]];
/** Where the finalist ends up, and where the other one falls: a coin of the round, which says nothing of who is who. */
const spots = () => (S.right ? { win: 296, lose: 150 } : { win: 92, lose: 330 });
const Y = 214;
const finish = (text) => {
  S.text = text;
  go('heal');
  Sound.music('');
  Sound.awaken();
};
/** The finalist is alone: their best picture, for the end. */
const champion = () => {
  const champ = S.fighters[0];
  champ.x = spots().win;
  champ.y = Y;
  if (champ.portrait && champ.portrait !== champ.avatar) dress(champ, { ...champ, avatar: champ.portrait });
};
const toDown = () => {
  champion();
  go('down');
  Sound.music('duel', 45);
};

const tick = (dt) => {
  S.t += dt;
  S.clock += dt;
  S.flash = Math.max(0, S.flash - dt * 2.6);
  for (const f of S.fighters) f.at += dt;
  if (S.phase === 'lobby') {
    for (const f of S.fighters) {
      const d = Math.hypot(f.hx - f.x, f.hy - f.y);
      f.moving = d > 2;
      if (f.moving) {
        const v = Math.min(d, 85 * dt);
        f.x += ((f.hx - f.x) / d) * v;
        f.y += ((f.hy - f.y) / d) * v;
      }
    }
    return;
  }
  if (S.phase === 'rise') {
    if (S.t > 0.5 && S.t - dt <= 0.5) Sound.sacrifice();
    if (S.t > 1.9 && S.t - dt <= 1.9) {
      Sound.awaken();
      S.flash = 0.7;
    }
    if (S.t >= RISE) {
      go('fight');
      Sound.music('fight', 48);
    }
    return;
  }
  if (S.phase === 'fight') {
    if (S.t < S.enter) {
      for (const f of S.places) {
        const k = ease(S.t / S.enter);
        f.x = lerp(f.from, f.hx, k);
        f.y = f.hy;
        f.moving = k < 1;
      }
    } else {
      roam(dt);
      const live = alive();
      for (const f of live) if (S.t >= f.falls) kill(f, live);
    }
    if (S.t >= S.length) {
      for (const f of S.fighters.slice(2)) if (f.state === 'alive') kill(f, alive());
      if (S.fighters.length === 1) toDown();
      else {
        /* The one of the two whose name comes first begins at the left: whoever wins. */
        const [a, b] = duelists().sort((p, q) => (p.name < q.name ? -1 : 1));
        a.from = { x: a.x, y: a.y };
        b.from = { x: b.x, y: b.y };
        S.leftOne = a;
        go('duel');
        Sound.music('duel', 45);
      }
    }
    return;
  }
  if (S.phase === 'duel') {
    Sound.tension(0.5);
    if (S.t > 1 && S.t < 2.6 && (S.t % 0.5) < dt) Sound.hit();
    if (S.t > 3 && S.t - dt <= 3) {
      Sound.slash();
      S.flash = 1;
    }
    if (S.t > 4.3 && S.t - dt <= 4.3) Sound.fall();
    if (S.t >= DUEL) {
      const loser = S.fighters[1];
      loser.state = 'dead';
      loser.at = 9;
      loser.x = spots().lose;
      loser.y = Y - 4;
      graveOf.set(loser.name, { x: loser.x, y: loser.y });
      toDown();
    }
    return;
  }
  if (S.phase === 'down') {
    Sound.tension(S.cry ? clamp(S.t / S.cry) : 0.3);
    if (S.t > 4.4 && (S.t - 4.4) % 0.667 < dt) Sound.boom();
    if (!S.cry && S.t > 5.5) finish('');
    return;
  }
  if (S.phase === 'heal' && S.t >= HEAL) {
    go('win');
    Sound.win();
    S.done = 11;
  }
  if (S.phase === 'lose' && S.t > 1.4 && S.t - dt <= 1.4) Sound.music('sad', 45);
  if (S.phase === 'win' && S.done && S.t > S.done) {
    S.done = 0;
    tell({ type: 'RUNGE_BATTLE_DONE' });
  }
};

/* The place: a field at night, with fires. */
const background = () => {
  const r = rng(11);
  gradient(['#070a1c', '#121a38', '#24305a'], 0, 62);
  for (let i = 0; i < 80; i++) rect(r() * W, r() * 40, 1, 1, '#cfd8ff');
  ell(430, 18, 9, 9, '#f4f0d0');
  poly(
    [
      [0, 62],
      [60, 34],
      [130, 56],
      [220, 28],
      [310, 58],
      [400, 36],
      [W, 54],
      [W, 68],
      [0, 68],
    ],
    '#0e1530',
  );
  gradient(['#1c3230', '#26443a', '#1a302c'], 64, H);
  for (let i = 0; i < 1100; i++) rect(r() * W, 68 + r() * 200, 1, 2, i % 2 ? '#3a6248' : '#15261f');
};
const FIRES = [
  [34, 176],
  [448, 190],
  [262, 80],
];

/* The texts and the shapes on the screen. Coordinates are the world's. */
let K = 1,
  ox = 0,
  oy = 0;
/** Each pixel of the world takes a whole number of the view's, so all of them are the same size. */
const measure = () => {
  const dpr = Math.min(2, devicePixelRatio || 1),
    fit = Math.min(innerWidth / W, innerHeight / H) * dpr || 1;
  K = clamp(Math.ceil(fit - 0.02), 1, 8);
  const cw = Math.max(W * K, R(((innerWidth * dpr) / fit) * K)),
    ch = Math.max(H * K, R(((innerHeight * dpr) / fit) * K));
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  ox = Math.floor((cw - W * K) / 2);
  oy = S.phase === 'lobby' ? ch - H * K : Math.floor((ch - H * K) / 2);
};
const cover = (style) => {
  view.fillStyle = style;
  view.fillRect(-ox, -oy, canvas.width, canvas.height);
};
/** What a canvas that is not 16:9 shows around the field: the sides mirrored, the sky and the ground going on. */
const surround = () => {
  const w = W * K,
    h = H * K;
  if (ox)
    for (let n = 1; n * w < ox + w; n++)
      for (const side of [-1, 1]) {
        view.save();
        view.translate(side * n * w + (n % 2 ? w : 0), 0);
        view.scale(n % 2 ? -1 : 1, 1);
        view.drawImage(back.canvas, 0, 0, w, h);
        view.restore();
      }
  if (oy) {
    view.drawImage(sky.canvas, 0, -oy, w, oy + 1);
    const floor = (h * (H - GROUND)) / H;
    for (let n = 0; h + n * floor < h + oy; n++) view.drawImage(back.canvas, 0, GROUND, W, H - GROUND, 0, h + n * floor, w, floor);
  }
};
const box = (x, y, w, h, c) => {
  view.fillStyle = c;
  view.fillRect(R(x * K), R(y * K), R(w * K), R(h * K));
};
const oval = (x, y, rx, ry, c) => {
  view.fillStyle = c;
  view.beginPath();
  view.ellipse(x * K, y * K, rx * K, ry * K, 0, 0, PI * 2);
  view.fill();
};
const line = (x0, y0, x1, y1, c, w) => {
  view.strokeStyle = c;
  view.lineWidth = w * K;
  view.beginPath();
  view.moveTo(x0 * K, y0 * K);
  view.lineTo(x1 * K, y1 * K);
  view.stroke();
};
const aura = (x, y, r, c) => {
  const g = view.createRadialGradient(x * K, y * K, 0, x * K, y * K, r * K);
  g.addColorStop(0, c);
  g.addColorStop(1, 'transparent');
  view.fillStyle = g;
  view.fillRect((x - r) * K, (y - r) * K, 2 * r * K, 2 * r * K);
};
const text = (value, x, y, size, color = '#fff', { align = 'center', stroke = '#0b0712', max = 0, width = 0.22 } = {}) => {
  view.font = `${size * K}px Pixel, "Segoe UI Emoji", system-ui, sans-serif`;
  view.textAlign = align;
  view.textBaseline = 'alphabetic';
  view.lineJoin = 'round';
  const m = max ? max * K : undefined;
  if (stroke) {
    view.lineWidth = size * K * width;
    view.strokeStyle = stroke;
    view.strokeText(value, x * K, y * K + size * K * 0.05, m);
  }
  view.fillStyle = color;
  view.fillText(value, x * K, y * K, m);
};
const widthOf = (value, size) => {
  view.font = `${size * K}px Pixel, system-ui, sans-serif`;
  return view.measureText(value).width / K;
};

/** A fighter with the feet at (x, y). `angle` tips them over. */
const man = (f, x, y, { s = 1.2, flip = false, pose = 0, z = 0, fury = false, angle = 0, big = false, alpha = 1 } = {}) => {
  view.globalAlpha = alpha;
  if (Math.abs(angle) < 0.5) oval(x, y, 7 * s, 2.2 * s, '#0006');
  if (fury) aura(x, y - 12 * s - z, 24 * s, '#ff0018cc');
  view.save();
  view.translate(x * K, (y - z) * K);
  if (angle) view.rotate(angle);
  if (flip) view.scale(-1, 1);
  view.drawImage(f.look.frame(pose, big), -FX * s * K, -FY * s * K, SW * s * K, SH * s * K);
  view.restore();
  view.globalAlpha = 1;
};
const clash = (x, y, s = 1) => {
  for (let k = 0; k < 6; k++) {
    const a = (k * PI) / 3 + x;
    box(x + cos(a) * 6 * s, y + sin(a) * 5 * s, 2 * s, 2 * s, k % 2 ? '#fff' : '#ffd75e');
  }
  box(x - 2 * s, y - 2 * s, 4 * s, 4 * s, '#fff');
};
const stars = (x, y) => {
  for (let i = 0; i < 3; i++) {
    const a = S.clock * 4 + i * 2.1;
    box(x + cos(a) * 20, y + sin(a) * 5, 3, 3, '#ffd75e');
  }
};
const grave = (f, x, y, k = 1) => {
  const h = 18 * k;
  oval(x, y, 11, 3, '#0005');
  box(x - 8, y - h + 3, 16, Math.max(0, h - 3), '#8d93a8');
  box(x - 6, y - h + 1, 12, 2, '#8d93a8');
  box(x - 4, y - h, 8, 1, '#8d93a8');
  if (k > 0.9) view.drawImage(f.look.face(), (x - 5) * K, (y - h + 4) * K, 10 * K, 10 * K);
  box(x - 10, y - 1, 20, 3, '#3b2c22');
};
/** The graves of the fallen: with a crowd they would hide everything. */
const graves = (skip) => {
  if (S.fighters.length > 80) return;
  for (const f of [...S.places].sort((a, b) => a.y - b.y)) if (f.state === 'dead' && f !== skip && f.at > 0.7) grave(f, f.x, f.y);
};

/** The doctors of the time: the beak, the goggles, the big hat, and a red cross so nobody doubts. */
const doctor = (x, y, { flip = false, walk = false, kneel = false, sad = false, cheer = 0, arms = true, bag = false } = {}) => {
  const s = 2.5,
    d = kneel ? 5 : 0,
    st = walk && R(S.clock * 9) & 1 ? 2 : 0;
  oval(x, y, 9 * s, 2.4 * s, '#0006');
  view.save();
  view.translate(x * K, (y - cheer) * K);
  view.scale(flip ? -s * K : s * K, s * K);
  const r = (a, b, w, h, c) => {
    view.fillStyle = c;
    view.fillRect(a, b, w, h);
  };
  if (!kneel) {
    r(-6, -7, 5, 7 - st, '#0b0712');
    r(1, -7, 5, 5 + st, '#0b0712');
    r(-5, -7, 3, 5 - st, '#4a3322');
    r(2, -7, 3, 3 + st, '#4a3322');
  }
  const c = -21 + d;
  r(-10, c - 1, 20, kneel ? 17 : 18, '#0b0712');
  r(-9, c, 18, 16, '#2b2438');
  r(-10, c + 11, 20, 5, '#2b2438');
  r(-4, c, 9, 13, '#f4ead2');
  r(-1, c + 2, 3, 9, '#d7192f');
  r(-4, c + 5, 9, 3, '#d7192f');
  r(-9, c + 12, 18, 2, '#8a5a34');
  const h = c - 13 + (sad ? 4 : 0);
  r(-7, h - 1, 14, 14, '#0b0712');
  r(-6, h, 12, 13, '#3b3050');
  r(-2, h + 3, 10, 8, '#0b0712');
  r(-1, h + 4, 8, 6, '#efe6cf');
  r(7, h + 5, 6, 6, '#0b0712');
  r(7, h + 6, 5, 4, '#efe6cf');
  r(12, h + 8, 4, 4, '#0b0712');
  r(12, h + 9, 3, 2, '#c9bd9c');
  r(0, h + 4, 4, 4, '#c79a3a');
  r(1, h + 5, 2, 2, '#7fe0ff');
  r(5, h + 4, 3, 3, '#c79a3a');
  r(-11, h - 1, 23, 4, '#0b0712');
  r(-10, h, 21, 2, '#3b3050');
  r(-6, h - 8, 13, 8, '#0b0712');
  r(-5, h - 7, 11, 7, '#3b3050');
  r(-5, h - 3, 11, 3, '#d7192f');
  if (arms) {
    if (cheer > 0) {
      for (const a of [-13, 9]) {
        r(a, c - 9, 4, 12, '#2b2438');
        r(a, c - 12, 4, 4, '#c79a6b');
      }
    } else if (!sad) {
      r(6, c + 3, 8, 4, '#2b2438');
      r(14, c + 3, 3, 4, '#c79a6b');
    } else {
      r(8, c + 2, 3, 11, '#2b2438');
      r(8, c + 13, 3, 3, '#c79a6b');
    }
  }
  if (bag) {
    r(9, -13, 14, 12, '#0b0712');
    r(10, -12, 12, 10, '#8a5a34');
    r(13, -16, 6, 4, '#0b0712');
    r(14, -10, 4, 7, '#f4ead2');
    r(15, -9, 2, 5, '#d7192f');
    r(14, -8, 4, 2, '#d7192f');
  }
  view.restore();
};
/** The defibrillator of the time: two paddles pressed on the chest, wired to a jar of lightning. */
const shocking = () => (S.clock * 1.5) % 1 < 0.22;
const paddles = (cx, cy) => {
  box(cx - 72, cy + 2, 16, 20, '#0b0712');
  box(cx - 70, cy + 4, 12, 16, '#9fd8e8');
  box(cx - 72, cy - 1, 16, 5, '#8a5a34');
  box(cx - 66, cy + 8, 3, 9, '#fff6a0');
  [cx - 11, cx + 11].forEach((px, i) => {
    line(cx - 64, cy, px, cy - 8, '#c79a3a', 1.2);
    line(cx + (i ? 12 : -12), cy - 28, px, cy - 9, '#4a3f63', 5);
    box(px - 8, cy - 7, 16, 8, '#0b0712');
    box(px - 7, cy - 6, 14, 3, '#d0d6e4');
    box(px - 7, cy - 3, 14, 3, '#8a93ad');
    box(px - 4, cy - 13, 8, 7, '#c79a6b');
  });
  if (!shocking()) return;
  for (const px of [cx - 11, cx + 11]) {
    aura(px, cy, 20, '#bfefffaa');
    for (let j = 0; j < 5; j++) {
      const z = rng(R(S.clock * 30) * 7 + j + R(px));
      let x = px,
        y = cy;
      for (let k = 0; k < 3; k++) {
        const nx = x + (z() - 0.5) * 24,
          ny = y + (z() - 0.5) * 14;
        line(x, y, nx, ny, k ? '#4fc8ff' : '#fff', 1.2);
        x = nx;
        y = ny;
      }
    }
  }
  text('¡ZAP!', cx - 34, cy - 34, 13, '#fff6a0');
};
/** The ambulance of the time: a horse and a wagon with a white cover. */
const wagon = (x, y, moving) => {
  const q = (a, b, w, h, c) => box(x + a, y + b, w, h, c),
    st = moving && R(S.clock * 10) & 1 ? 3 : 0;
  oval(x + 44, y + 2, 52, 6, '#0007');
  q(2, -28, 28, 16, '#0b0712');
  q(3, -27, 26, 14, '#7a4a2a');
  q(-6, -42, 14, 22, '#0b0712');
  q(-5, -41, 12, 20, '#7a4a2a');
  q(-12, -40, 10, 10, '#0b0712');
  q(-11, -39, 9, 8, '#7a4a2a');
  q(3, -42, 4, 16, '#2b1b17');
  q(-7, -37, 2, 2, '#fff');
  for (const [lx, o] of [
    [4, st],
    [10, 0],
    [20, 0],
    [25, st],
  ]) {
    q(lx, -14, 4, 14 - o, '#0b0712');
    q(lx + 1, -14, 2, 12 - o, '#5a3620');
  }
  q(28, -18, 10, 3, '#8a5a34');
  q(36, -28, 56, 18, '#0b0712');
  q(38, -26, 52, 14, '#8a5a34');
  q(40, -52, 48, 26, '#0b0712');
  q(42, -50, 44, 24, '#f4ead2');
  q(46, -54, 36, 5, '#f4ead2');
  q(60, -47, 8, 19, '#d7192f');
  q(54, -41, 20, 7, '#d7192f');
  for (const w of [46, 82]) {
    oval(x + w, y - 7, 9, 9, '#0b0712');
    oval(x + w, y - 7, 7, 7, '#a9713f');
    for (let i = 0; i < 4; i++) {
      const a = (moving ? S.clock * 9 : 0) + (i * PI) / 4;
      line(x + w - cos(a) * 6, y - 7 - sin(a) * 6, x + w + cos(a) * 6, y - 7 + sin(a) * 6, '#4a2c18', 1);
    }
  }
};
/** The heart monitor: it beats while there is time, and goes flat without it. */
const monitor = (x, y, w, h, life) => {
  box(x - 4, y - 4, w + 8, h + 8, '#8a5a34');
  box(x, y, w, h, '#f0e2bd');
  view.strokeStyle = life <= 0 ? '#b3121f' : life < 0.33 ? '#c96a10' : '#3a2418';
  view.lineWidth = 1.4 * K;
  view.beginPath();
  for (let i = 0; i <= w; i += 2) {
    const p = ((i + S.clock * 70) % 48) / 48,
      beat = life <= 0 ? 0 : p > 0.4 && p < 0.45 ? -0.25 : p >= 0.45 && p < 0.5 ? 1 : p >= 0.5 && p < 0.56 ? -0.55 : 0,
      yy = y + h * 0.62 - beat * h * 0.5 * (0.35 + 0.65 * life);
    if (i) view.lineTo((x + i) * K, yy * K);
    else view.moveTo((x + i) * K, yy * K);
  }
  view.stroke();
};
/** On a stretcher, with the chest bare and the picture of the finalist. */
const patient = (f, x, y) => {
  oval(x + 40, y + 3, 62, 8, '#0008');
  box(x - 16, y - 6, 110, 11, '#0b0712');
  box(x - 14, y - 5, 106, 8, '#d8cbaa');
  box(x - 13, y - 17, 14, 13, '#0b0712');
  box(x - 11, y - 15, 11, 9, '#5a3620');
  box(x - 1, y - 16, 28, 12, '#0b0712');
  box(x, y - 14, 27, 8, '#5a6480');
  box(x + 25, y - 20, 34, 16, '#0b0712');
  box(x + 26, y - 18, 32, 13, '#f2b98a');
  box(x + 26, y - 18, 4, 13, '#8a5a34');
  box(x + 32, y - 7, 24, 2, '#c98a5b');
  box(x + 43, y - 17, 1, 9, '#c98a5b');
  box(x + 57, y - 27, 26, 25, '#0b0712');
  view.drawImage(f.look.face(), (x + 59) * K, (y - 25) * K, 22 * K, 21 * K);
};
/** Wrapped up like a mummy, from the helmet to the boots; only the picture stays bare. */
const mummy = (f, x, y, s, pose) => {
  const sprite = f.look.frame(pose, true),
    q = sprite.width / SW || 1;
  const wrapped = newCanvas(sprite.width, sprite.height);
  wrapped.drawImage(sprite, 0, 0);
  wrapped.globalCompositeOperation = 'source-atop';
  wrapped.fillStyle = 'rgba(239,230,204,.8)';
  wrapped.fillRect(0, 0, sprite.width, sprite.height);
  for (let i = 0; i < 28; i++) {
    const at = 1 + i * 1.25,
      tilt = [1.6, -1.1, -1.2, 0, 0.9][i % 5];
    wrapped.strokeStyle = i % 2 ? '#8d7e58' : '#fffaea';
    wrapped.lineWidth = (i % 2 ? 0.45 : 0.6) * q;
    wrapped.beginPath();
    wrapped.moveTo(0, (at - tilt) * q);
    wrapped.lineTo(sprite.width, (at + tilt) * q);
    wrapped.stroke();
  }
  oval(x, y, 7 * s, 2.2 * s, '#0006');
  const X = x - FX * s,
    top = y - FY * s;
  view.drawImage(wrapped.canvas, X * K, top * K, SW * s * K, SH * s * K);
  for (const [ex, ey, dir] of [
    [-8, -14, -1],
    [8, -8, 1],
  ]) {
    const swing = sin(S.clock * 5 + ex) * 2;
    box(x + ex * s + (dir < 0 ? -6 * s : 0), y + ey * s, 6 * s, 1.6 * s, '#efe6cc');
    box(x + ex * s + dir * 6 * s - (dir < 0 ? 0 : 1.6 * s), y + ey * s, 1.6 * s, (5 + swing) * s, '#efe6cc');
  }
  const fx = X + 5 * s,
    fy = top + 5 * s;
  box(fx, fy, 15 * s, 15 * s, '#0b0712');
  box(fx + 0.5 * s, fy + 0.5 * s, 14 * s, 14 * s, '#efe6cc');
  view.imageSmoothingEnabled = true;
  view.drawImage(f.look.face(), (fx + s) * K, (fy + s) * K, 13 * s * K, 13 * s * K);
  view.imageSmoothingEnabled = false;
};
/** The soul of who did not write: their picture, throwing red energy. With less `left`, it goes. */
const soul = (f, x, y, r, left = 1) => {
  if (left <= 0) return;
  r *= 0.4 + 0.6 * left;
  y -= (1 - left) * 40;
  aura(x, y, r * 3.2, '#ff0018aa');
  for (let i = 0; i < 14; i++) {
    let a = (i * PI) / 7 + S.clock * 0.5,
      px = x,
      py = y;
    const long = (130 + ((i * 53) % 110)) * left,
      z = rng(R(S.clock * 14) * 31 + i);
    for (let j = 1; j <= 8; j++) {
      const qx = x + (cos(a) * long * j) / 8 + (z() - 0.5) * 16,
        qy = y + ((sin(a) * long * j) / 8) * 0.75 + (z() - 0.5) * 16;
      view.globalAlpha = 1 - j / 10;
      line(px, py, qx, qy, j < 4 ? '#ff8a70' : '#ff1226', (9 - j) * 0.45);
      px = qx;
      py = qy;
    }
  }
  view.globalAlpha = 1;
  oval(x, y, r + 4, r + 4, '#ff2a3a');
  oval(x, y, r + 2, r + 2, '#fff');
  view.save();
  view.beginPath();
  view.arc(x * K, y * K, r * K, 0, PI * 2);
  view.clip();
  view.drawImage(f.look.face(), (x - r) * K, (y - r) * K, 2 * r * K, 2 * r * K);
  view.restore();
};

const field = () => {
  view.drawImage(back.canvas, 0, 0, W * K, H * K);
  for (const [x, y] of FIRES) {
    const flick = sin(S.clock * 11 + x) * 2;
    oval(x, y + 4, 24, 9, '#c8702a33');
    box(x - 7, y + 2, 14, 3, '#4a2c18');
    box(x - 5, y - 6 - flick, 10, 8 + flick, '#ff7a2f');
    box(x - 2, y - 2 - flick, 5, 5 + flick, '#ffd75e');
  }
};
const dim = (strength) => {
  const g = view.createRadialGradient((W * K) / 2, H * K * 0.6, H * K * 0.25, (W * K) / 2, H * K * 0.6, H * K * 1.05);
  g.addColorStop(0, 'transparent');
  g.addColorStop(1, `rgba(8,4,14,${strength})`);
  cover(g);
};
const counter = (n) => {
  text(String(n), CAMERA.w + 11, 30, 24, '#ffd75e', { align: 'left' });
  text(T.left, CAMERA.w + 11, 40, 8, '#fff', { align: 'left' });
};
const paintFight = () => {
  const live = alive(),
    s = scale(live.length),
    few = S.fighters.length <= 20 || live.length <= 12,
    sorted = [...S.places].sort((a, b) => a.y - b.y);
  graves();
  for (const f of sorted) {
    if (f.state === 'dead') {
      if (f.at > 0.7) continue;
      const k = f.at / 0.7;
      man(f, f.x + f.side * k * 26, f.y, { s, z: sin(k * PI) * 22, angle: (f.side * k * PI) / 2, alpha: 1 - k * 0.4, fury: S.power });
      clash(f.x, f.y - 16, 1.4 * s);
      continue;
    }
    const k = f.hit / 0.3,
      hit = k < 1 && S.t > S.enter,
      step = hit ? sin(k * PI) * 8 : 0;
    man(f, f.x + f.dx * step, f.y, {
      s,
      flip: f.dx < 0,
      pose: hit ? 4 : f.moving ? R(S.clock * 9 + f.seed) & 3 : 0,
      z: hit ? sin(k * PI) * 5 : 0,
      fury: S.power,
    });
    if (hit && k > 0.4 && k < 0.8) clash(f.x + f.dx * (step + 14 * s), f.y - 16 * s, 0.9 * s);
  }
  if (few && S.t >= S.enter) for (const f of live) text(f.name, f.x, f.y - 35 * s, 6.5, f.color, { width: 0.4, max: 60 });
  S.feed.forEach((f, i) => {
    if (S.clock - f.at < 2.5) text(`✝ ${f.text}`, W - 16, 20 + i * 12, 8, '#fff', { align: 'right', max: 90 });
  });
  counter(live.length);
};
const paintDuel = () => {
  const [win, lose] = duelists(),
    t = S.t,
    { win: WX, lose: LX } = spots(),
    a = S.leftOne,
    b = a === win ? lose : win,
    k = (t * 2) % 1,
    striking = t > 1 && t < 2.6,
    lunge = striking ? sin(clamp(k / 0.5) * PI) * 14 : 0;
  graves(lose);
  dim(0.7);
  const at = (f, dir) => {
    const end = f === win ? WX : LX,
      meet = 223 - dir * 30 + (dir < 0 ? 34 : 0),
      back = meet - dir * 22,
      go = ease(t);
    let x = lerp(f.from.x, meet, go) + dir * lunge,
      y = lerp(f.from.y, Y, go),
      angle = 0,
      pose = striking && k < 0.5 ? 4 : 0;
    if (t >= 2.6 && t < 3) x = lerp(meet, back, (t - 2.6) / 0.4);
    if (t >= 3) {
      x = lerp(back, end, ease((t - 3) / 0.45));
      pose = t < 3.5 ? 4 : 0;
      angle = sin(t * (f === a ? 5.2 : 4.6)) * 0.18 * clamp((t - 3.4) / 0.5);
    }
    return { x, y, angle, pose };
  };
  const pa = at(a, 1),
    pb = at(b, -1),
    pw = a === win ? pa : pb,
    pl = a === win ? pb : pa;
  const fall = ease((t - 4.3) / 0.8),
    toward = pl.x < pw.x ? -1 : 1;
  if (t < 5.3) man(lose, pl.x, pl.y, { s: 2.6, flip: pl.x > pw.x, pose: pl.pose, angle: lerp(pl.angle, (toward * PI) / 2, fall), alpha: 1 - clamp((t - 5) / 0.3), big: true });
  if (t >= 5) grave(lose, LX, Y - 4, ease((t - 5) / 0.4));
  man(win, pw.x, pw.y, { s: 2.6, flip: pw.x > pl.x, pose: pw.pose, angle: pw.angle, big: true });
  if (striking && k > 0.2 && k < 0.4) clash(240, Y - 36, 2.5);
  if (t >= 3 && t < 3.35) clash(240, Y - 38, 6);
  if (t > 3.6) stars(pw.x, pw.y - 72);
  if (t > 3.6 && t < 4.5) stars(pl.x, pl.y - 72);
  text(win.name, pw.x, pw.y + 20, 11, win.color, { max: 110 });
  if (t < 5) text(lose.name, pl.x, pl.y + 20, 11, lose.color, { max: 110 });
  text(t < 2.6 ? T.duel : t < 5 ? T.blow : T.one, W / 2, 68, 22, '#ffd75e', { max: 250 });
  counter(t < 5 ? 2 : 1);
};
/** The camera gets close to the patient, at whichever side they are. */
const zoomIn = (z, draw) => {
  const { win: x } = spots(),
    fx = x + 46,
    tx = clamp((S.right ? 356 : 140) - fx * z, W * (1 - z), 0),
    ty = clamp(168 - (Y - 22) * z, H * (1 - z), 0);
  view.save();
  view.translate(tx * K, ty * K);
  view.scale(z, z);
  field();
  draw(x);
  view.restore();
};
const paintCard = (champ, x, left) => {
  box(x, 100, 224, 92, '#0b0712f0');
  box(x, 100, 224, 2, '#ff3b4b');
  text(`@${champ.name}`, x + 112, 116, 12, '#ffd75e', { stroke: '', max: 210 });
  text(T.hurt, x + 112, 132, 15, '#fff', { stroke: '', max: 214 });
  text(T.help, x + 112, 144, 8, '#d6cfe4', { stroke: '', max: 214 });
  monitor(x + 10, 151, 170, 32, left);
  text(String(Math.ceil(left * S.cry)), x + 202, 176, 18, left < 0.33 ? '#ff6b6b' : '#3dff8a', { stroke: '' });
};
/** Where the doctors and the wagon stand around the patient; from `t` 0 to 2.4 they arrive. */
const paintDown = () => {
  const champ = S.fighters[0],
    t = S.t,
    arrive = ease((t - 0.4) / 1.2),
    k = ease((t - 1) / 1.4),
    slow = ease((t - 2.2) / 1.8),
    down = t >= 4.1,
    treating = t >= 4.4;
  zoomIn(1 + 0.35 * ease((t - 0.8) / 1.6), (x) => {
    graves();
    dim(0.8);
    wagon(lerp(520, x + 88, arrive), Y - 52, t > 0.4 && arrive < 1);
    if (t > 1) doctor(lerp(x + 100, x + 42, k), Y - 12, { walk: k < 1, kneel: down, arms: !treating });
    if (!down) {
      man(champ, x + 16, Y, { s: 2.8, angle: lerp(sin(t * 5.2) * 0.17 * (1 - slow), PI / 2, slow), big: true });
      if (slow < 0.4) stars(x + 16, Y - 76);
    } else patient(champ, x, Y - (treating && shocking() ? 3 : 0));
    if (treating) paddles(x + 42, Y - 15 - (shocking() ? 3 : 0));
    if (t > 1) doctor(lerp(x + 140, x + 114, k), Y + 8, { flip: true, walk: k < 1, kneel: down, bag: true });
    text(champ.name, x + 40, Y + 19, 11, '#fff', { max: 100 });
  });
  if (S.cry && t > 1.2) paintCard(champ, S.right ? 14 : 242, clamp(1 - t / S.cry));
};
const paintHeal = () => {
  const champ = S.fighters[0],
    t = S.t,
    hop = Math.abs(sin(t * 6)) * 12;
  zoomIn(1.2, (x) => {
    graves();
    dim(0.6);
    wagon(x + 88, Y - 52, false);
    aura(x + 16, Y - 30, 90, '#7fdc6b88');
    mummy(champ, x + 16, Y - hop, 2.8, R(t * 5) % 2 ? 4 : 0);
    doctor(x - 56, Y + 8, { cheer: Math.abs(sin(t * 6 + 1)) * 8 + 1 });
    doctor(x + 106, Y + 10, { flip: true, cheer: Math.abs(sin(t * 6 + 2)) * 8 + 1 });
    text(champ.name, x + 16, Y + 24, 13, '#fff', { max: 110 });
  });
  const x = S.right ? 100 : 380;
  text(T.saved, x, 130, 30, '#7fdc6b', { max: 180 });
  monitor(x - 75, 144, 150, 32, 1);
  if (S.text) {
    const w = Math.min(200, widthOf(S.text, 13) + 16);
    box(x - w / 2, 188, w, 24, '#fff');
    text(S.text, x, 205, 13, '#1a1020', { stroke: '', max: w - 12 });
  }
};
const paintLose = () => {
  const champ = S.fighters[0],
    t = S.t,
    gone = ease((t - 1.4) / 0.5);
  zoomIn(1 + 0.35 * (1 - ease(t - 1)), (x) => {
    graves(champ);
    dim(0.95);
    if (t < 1.4) {
      patient(champ, x, Y);
      view.globalAlpha = 1 - clamp((t - 0.8) / 0.6);
      wagon(x + 88, Y - 52, false);
      doctor(x - 20, Y + 10, { sad: true });
      doctor(x + 106, Y + 8, { flip: true, sad: true });
      view.globalAlpha = 1;
      monitor(x - 10, Y - 76, 90, 26, 0);
    } else grave(champ, x, Y, gone);
    if (t > 0.7) {
      const k = ease((t - 0.7) / 1.6);
      soul(champ, lerp(x, 240, k), lerp(Y - 20, 96, k) + sin(S.clock * 2.5) * 4, lerp(12, 30, k));
    }
  });
  if (t > 2) text(`${champ.name} ${T.dead}`, W / 2, 250, 20, '#ff8a80', { max: 440 });
};
/** Everybody else gets up from their own grave, and takes the energy of the soul, which goes. */
const paintRise = () => {
  const t = S.t,
    list = [...S.places].sort((a, b) => a.y - b.y),
    left = 1 - clamp((t - 0.5) / 1.4);
  cover('rgba(60,0,8,.45)');
  const crowd = list.length > 80;
  list.forEach((f, i) => {
    const k = ease((t - 0.3 - (i % 8) * 0.14) / 1.1);
    if (!crowd) grave(f, f.x, f.y, 1 - k * 0.6);
    if (k <= 0) return;
    view.save();
    view.beginPath();
    view.rect(0, 0, W * K, (f.y + 3) * K);
    view.clip();
    man(f, f.x, f.y + (1 - k) * 44, { s: scale(list.length), fury: !crowd, pose: k > 0.95 ? 4 : 0 });
    view.restore();
  });
  if (S.fallen) {
    soul(S.fallen, W / 2, 96 + sin(S.clock * 2.5) * 4, 30, left);
    if (left > 0 && t > 0.3)
      list.slice(0, 60).forEach((f) => {
        for (let j = 0; j < 3; j++) {
          const q = (t * 1.8 + j / 3 + f.x * 0.013) % 1;
          oval(lerp(W / 2, f.x, q), lerp(96, f.y - 14, q), 3 * (1 - q * 0.4), 3 * (1 - q * 0.4), j % 2 ? '#ff1226' : '#ff8a70');
        }
      });
  }
  if (t > 1.6) {
    text(T.fury, W / 2, 168, 32, '#ff3b4b', { max: 440 });
    text(T.awake, W / 2, 186, 12, '#ffe3e3', { max: 440 });
  }
};
const paintWin = () => {
  const champ = S.fighters[0],
    t = S.t;
  field();
  cover(`rgba(14,8,24,${0.72 * ease(t * 2)})`);
  view.save();
  view.translate((W * K) / 2, 158 * K);
  view.rotate(t * 0.3);
  for (let i = 0; i < 14; i++) {
    view.rotate(PI / 7);
    view.fillStyle = i % 2 ? '#ffd75e22' : '#ffd75e12';
    view.beginPath();
    view.moveTo(0, 0);
    view.lineTo(900 * K, -90 * K);
    view.lineTo(900 * K, 90 * K);
    view.fill();
  }
  view.restore();
  mummy(champ, W / 2, 206 - Math.abs(sin(t * 4)) * 9, 3.9, R(t * 4) % 2 ? 4 : 0);
  const r = rng(3);
  for (let i = 0; i < 90; i++) {
    const x = r() * W,
      y = (r() * H + t * (30 + r() * 40)) % H;
    box(x, y, 3, 3, ['#ffd75e', '#ff6fa8', '#7ce0ff', '#8ef0a0'][i % 4]);
  }
  text(T.win, W / 2 + 14, 52, 34, '#ffd75e');
  text(champ.name, W / 2, 231, 28, '#fff', { max: 440 });
  text(T.winner, W / 2, 246, 11, '#ffd75e');
  if (S.title) text(S.title, W / 2, 262, 13, '#fff', { max: 440 });
};
/** While people join: a small sign at the bottom, over the game, with the last ones on it. */
const paintLobby = () => {
  for (const f of S.fighters) if (!f.hidden) man(f, f.x, f.y, { s: 1, pose: f.moving ? R(S.clock * 9) & 3 : 0 });
  const last = S.fighters[S.fighters.length - 1];
  if (last && last.at < 4) text(last.name, last.x, last.y - 34, 8, last.color, { max: 80, width: 0.4 });
  const a = widthOf(T.join, 13),
    b = widthOf(S.command, 13),
    w = Math.max(200, a + b + widthOf(T.join2, 13) + 60);
  let x = W / 2 - w / 2;
  box(x, SIGN, w, 34, '#0b0712f0');
  box(x, SIGN, w, 1, '#ff5b3b');
  text(String(S.count), x + w - 10, SIGN + 21, 18, '#ffd75e', { align: 'right', stroke: '' });
  text(T.in, x + w - 10, SIGN + 29, 6, '#cfc8dc', { align: 'right', stroke: '' });
  text(S.title, x + 9, SIGN + 11, 9, '#ffd75e', { align: 'left', stroke: '', max: w - 50 });
  x += 9;
  text(T.join, x, SIGN + 26, 13, '#fff', { align: 'left', stroke: '' });
  box(x + a + 4, SIGN + 15, b + 8, 15, '#ffd75e');
  text(S.command, x + a + 8, SIGN + 26, 13, '#1a1020', { align: 'left', stroke: '' });
  text(T.join2, x + a + b + 16, SIGN + 26, 13, '#fff', { align: 'left', stroke: '' });
};

const draw = () => {
  measure();
  view.imageSmoothingEnabled = false;
  view.setTransform(1, 0, 0, 1, 0, 0);
  view.globalAlpha = 1;
  view.clearRect(0, 0, canvas.width, canvas.height);
  view.setTransform(1, 0, 0, 1, ox, oy);
  if (S.phase === 'lobby') {
    paintLobby();
    return;
  }
  if (S.phase === 'end') return;
  surround();
  if (S.phase === 'fight' || S.phase === 'rise' || S.phase === 'duel') field();
  if (S.phase === 'fight') {
    if (S.power) dim(0.6);
    if (S.power) cover('rgba(154,0,22,.18)');
    paintFight();
    if (S.t < 3 && !S.power) text(T.name, W / 2, 62, 28 * (1.6 - 0.6 * ease(S.t * 3)), '#fff', { max: 300 });
  }
  if (S.phase === 'duel') paintDuel();
  if (S.phase === 'down') paintDown();
  if (S.phase === 'heal') paintHeal();
  if (S.phase === 'lose') paintLose();
  if (S.phase === 'rise') paintRise();
  if (S.phase === 'win') paintWin();
  if (S.flash > 0) cover(`rgba(255,255,255,${S.flash})`);
};

/** Goes through some time at once, in silence. */
const skip = (work) => {
  Sound.quiet(true);
  work();
  Sound.quiet(false);
};
/** The end came while the page was still fighting: a browser that is not seen, or a slow computer, runs late. */
const reachDown = () => {
  if (!['rise', 'fight', 'duel'].includes(S.phase)) return;
  skip(() => {
    while (S.phase !== 'down' && S.phase !== 'heal') tick(STEP);
  });
};
const start = (m) => {
  const again = !!m.fallen,
    small = m.players.length > BIG_PICTURES,
    round = m.round ?? m.title ?? '',
    title = m.title ?? S.title,
    places = scatter(m.players, round).map((p) => ({ ...p, avatar: small ? smaller(p.avatar) : p.avatar }));
  if (!again) graveOf.clear();
  if (S.phase !== 'lobby') reset();
  S.fighters = [];
  S.byName = new Map();
  S.title = title;
  S.cry = m.cry || 0;
  S.crowd = m.players.length > 90;
  for (const p of places) addFighter(p);
  S.places = places.map((p) => S.byName.get(p.name));
  S.fighters = m.players.map((p) => S.byName.get(p.name));
  S.fighters[0].portrait = m.players[0].avatar;
  S.right = !!(hash(`side|${round}|${places.map((p) => p.name).join('|')}`) & 1);
  S.places.forEach((f, i) => {
    const r = rng(hash(`${round}|${f.name}`));
    [f.hx, f.hy] = inside(14 + halton(i + 1, 2) * 452, 90 + halton(i + 1, 3) * 172);
    f.rand = r;
    f.seed = r() * 10;
    f.wait = 0.4 + r();
    f.from = r() < 0.5 ? -40 - r() * 60 : W + 40 + r() * 60;
    const lay = again && graveOf.get(f.name);
    [f.x, f.y] = lay ? [lay.x, lay.y] : [f.hx, f.hy];
    if (!again) f.x = f.from;
    [f.gx, f.gy] = [f.x, f.y];
  });
  S.power = again;
  S.enter = again ? 0 : Math.min(2.4, m.seconds * 0.1);
  if (again) {
    const h = m.fallen;
    S.fallen = { name: h.name };
    dress(S.fallen, h);
  }
  go(again ? 'rise' : 'fight');
  S.length = Math.max(2, m.seconds - (m.players.length > 1 ? DUEL : 0) - (again ? RISE : 0));
  plan();
  Sound.music(again ? '' : 'fight', 45);
};
const receive = (m) => {
  if (m.lang) speak(m.lang);
  if (m.volume !== undefined) Sound.volume(clamp(m.volume / 100) * 0.7);
  if (m.phase === 'lobby') {
    if (S.phase !== 'lobby') {
      reset();
      Sound.music('');
    }
    S.title = m.title ?? '';
    S.command = m.command ?? '';
    S.count = m.count ?? m.players.length;
    sync(m.players);
  }
  if (m.phase === 'fight') start(m);
  if (m.phase === 'won' || m.phase === 'lost') reachDown();
  if (m.phase === 'won' && S.phase === 'down') finish(String(m.text ?? '').slice(0, 80));
  if (m.phase === 'lost' && S.phase === 'down') {
    go('lose');
    Sound.music('');
    Sound.roar();
  }
  if (m.phase === 'end') {
    reset();
    S.phase = 'end';
    Sound.music('');
  }
  skip(() => {
    for (let i = 0; i < (m.elapsed ?? 0) * 60; i++) tick(STEP);
  });
};
let last = 0,
  rest = 0;
const loop = (now) => {
  const began = PAUSE && performance.now();
  rest += Math.min(0.1, (now - last) / 1000);
  last = now;
  let moved = false;
  while (rest >= STEP) {
    tick(STEP);
    rest -= STEP;
    moved = true;
  }
  if (moved) draw();
  if (PAUSE) setTimeout(() => requestAnimationFrame(loop), Math.max(0, PAUSE - (performance.now() - began) - 4));
  else requestAnimationFrame(loop);
};
/** Opened by itself, or in the picker of the panel: a fight of made-up people, again and again. */
const demo = async () => {
  const { demoPlayers } = await import('./demo.js');
  const people = clamp(Number(params.get('demo')) || 24, 1, 500);
  for (;;) {
    receive({ phase: 'fight', title: '', players: demoPlayers(people), round: String(Math.random()), seconds: 26, cry: 0, volume: Number(params.get('volume')) || 0 });
    await new Promise((done) => setTimeout(done, 50_000));
  }
};

/** Starts the page: with `demo` in its address, or opened by itself, it plays alone; otherwise it does what its parent says. */
export const startMelee = async () => {
  canvas = document.getElementById('battle');
  view = canvas.getContext('2d');
  on(back, background);
  /* The top row without its stars: going up, they would be lines. */
  sky.fillStyle = '#070a1c';
  sky.fillRect(0, 0, W, 1);
  await document.fonts.load('20px Pixel', 'Añ').catch(() => undefined);
  const alone = parent === window || params.has('demo');
  addEventListener('message', (e) => {
    if (parent === window || e.source !== parent || e.data?.type !== 'RUNGE_BATTLE') return;
    receive(alone ? { lang: e.data.lang, volume: e.data.volume } : e.data);
  });
  last = performance.now();
  requestAnimationFrame(loop);
  if (alone) await demo();
  else tell({ type: 'RUNGE_BATTLE_READY', v: 1 });
};
