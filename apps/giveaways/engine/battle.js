import { W, H, newCanvas, on, R, sin, cos, PI, lerp, clamp, ease, rng, hash, rect, ell, stamp, shade } from './pixels.js';
import { lookOf, GRAVES, SW, SH, FX, FY } from './fighters.js';
import { Sound } from './sound.js';

/*
 * The battle page. Whoever embeds it (the overlay of RungeBot) posts RUNGE_BATTLE messages and the page only shows them: it draws no winner.
 *   { type: 'RUNGE_BATTLE', v: 1, phase, elapsed, lang, volume, title, command, count, players, seconds, cry, text, fallen }
 *   phase    'lobby'  people are joining (sent again after each one)
 *            'fight'  players[0] wins and the last one falls first; `seconds` until the duel; `cry` seconds the finalist has to write, 0 for none;
 *                     `fallen` is who did not write, in a rematch: a player that is not in `players`
 *            'won'    the finalist wrote `text` (only with a cry: without it, the page goes on by itself)
 *            'lost'   nobody wrote in time: the boss wins. It stays, with sad music, until the rematch or the 'end'
 *            'end'    leave the screen
 *   players  { name, color, avatar } each; the avatar is an image address
 *   streamer { name, avatar } of the owner of the channel, in the lobby and in the fight: only a battle with a `face` shows it
 *   round    another text for each fight: it moves everybody to other places
 *   elapsed  seconds since the phase began, so a page that opens late takes it from there
 * Nothing on the screen may tell who wins before the end: where each one stands, what they do, and how they look never depend on their order.
 * Without a `phase` only `lang` and `volume` change. `count` is how many people there are: in the lobby `players` has the last ones only.
 * It answers { type: 'RUNGE_BATTLE_READY', v: 1 } once loaded, { type: 'RUNGE_BATTLE_WON' } when the victory appears, and { type: 'RUNGE_BATTLE_DONE' } when it has nothing else to show.
 */
const params = new URLSearchParams(location.search);
/** `?fps=30`: fewer pictures a second, for the small ones of the panel. Without it, as many as the screen shows. */
const PAUSE = Number(params.get('fps')) > 0 ? 1000 / Number(params.get('fps')) : 0;
/**
 * The battle: the boss.js of its folder. `background()` and `weather(t)` paint the place, `draw(p)` the boss: p has the clock `t`, the wind-up
 * of an attack `wind`, and the attack itself `hit` (0 to 1), its `life` (0 to 1), and `off`, the seconds since the last blow (-1 before it).
 * `mouth(p)` is where its shots leave from, `core` where it is hit (or `core(p)`, for one that moves), `close` the height the camera looks at in
 * the duel, `music` the root note of its song, `fighters` one of KINDS, and `shot` one of SHOT. The last blow does not make a boss disappear: it
 * stays beaten (`stays` marks the ones whose end was made before: no sparks, and the victory dims them more),, drawn by `beaten(p)` (or by `draw`, which sees `off`), also behind the victory, where `party(p)` may add something in front. With `face(p)`, the boss is the streamer: it says where their picture goes, its size, and its turn.
 * `weather` gets the same p.
 */
let B;
const TEXTS = {
  es: {
    join: 'Escribe',
    join2: 'para pelear',
    left: 'EN PIE',
    in: 'ANOTADOS',
    cry: 'ESCRIBE EN EL CHAT',
    cry2: 'para dar el golpe final',
    win: '¡VICTORIA!',
    winner: 'GANA EL SORTEO',
    lose: 'GANA LA CALAMIDAD',
    lose2: 'no dio su grito de guerra',
    versus: 'CONTRA',
    final: '¡GOLPE FINAL!',
    fallen: 'El sacrificio de',
    vain: 'no fue en vano.',
    wake: 'La verdadera fuerza del chat',
    wake2: 'ha despertado',
  },
  en: {
    join: 'Type',
    join2: 'to fight',
    left: 'STANDING',
    in: 'FIGHTERS',
    cry: 'TYPE IN THE CHAT',
    cry2: 'to land the final blow',
    win: 'VICTORY!',
    winner: 'WINS THE GIVEAWAY',
    lose: 'THE BOSS WINS',
    lose2: 'gave no battle cry',
    versus: 'VERSUS',
    final: 'FINAL BLOW!',
    fallen: 'The sacrifice of',
    vain: 'was not in vain.',
    wake: 'The true power of the chat',
    wake2: 'has awakened',
  },
};
let lang = 'es',
  T = TEXTS.es;
const speak = (next) => {
  lang = TEXTS[next] ? next : 'en';
  T = TEXTS[lang];
};
speak(params.get('lang') ?? 'es');
const INTRO = 4.2,
  REMATCH = 7.4,
  STEP = 1 / 60;
const canvas = document.getElementById('battle'),
  view = canvas.getContext('2d');
const world = newCanvas(W, H),
  fx = newCanvas(W, H),
  layer = newCanvas(W, H),
  party = newCanvas(W, H),
  back = newCanvas(W, H),
  sky = newCanvas(W, 1);
let S;
const reset = () => {
  S = {
    phase: 'lobby',
    t: 0,
    clock: 0,
    title: '',
    command: '',
    count: 0,
    cry: true,
    seconds: 45,
    fighters: [],
    /* The same people in the order of their places, which says nothing of who falls. */
    places: [],
    byName: new Map(),
    shots: [],
    parts: [],
    nums: [],
    feed: [],
    waves: [],
    hp: 1,
    shown: 1,
    wind: 0,
    hit: 0,
    hurt: 0,
    shake: 0,
    flash: 0,
    off: -1,
    length: 30,
    size: 1,
    from: 1,
    power: false,
    fallen: null,
    text: '',
    chunks: null,
    rand: rng(1),
  };
};
reset();

/** What the boss is doing now, for its drawing. */
const state = (more) => ({ t: S.clock, wind: S.wind, hit: S.hit, life: S.shown, off: S.off, won: S.phase === 'win', ...more });
const core = () => (typeof B.core === 'function' ? B.core(state()) : B.core);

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
const SIGN = 228;
const homes = () => {
  const list = S.phase === 'lobby' ? S.fighters : S.places,
    n = list.length;
  /* While people join, the last ones stand on the sign and the rest wait out of view. */
  if (S.phase === 'lobby') {
    const shown = Math.min(n, 11);
    list.forEach((f, i) => {
      const k = i - (n - shown);
      f.hidden = k < 0;
      f.hx = W / 2 + (k - (shown - 1) / 2) * 17;
      f.hy = SIGN;
    });
    return;
  }
  list.forEach((f, i) => {
    f.hidden = false;
    if (B.flying) {
      if (n <= 20) {
        const cols = Math.ceil(n / 4),
          c = Math.floor(i / 4),
          k = i % 4;
        f.hx = 34 + (c + 0.5) * (210 / cols) + (k % 2 ? 10 : -10);
        f.hy = 122 + k * 35 + cos(i * 5) * 5;
      } else {
        f.hx = 14 + halton(i + 1, 2) * 246;
        f.hy = 112 + halton(i + 1, 3) * 148;
      }
      return;
    }
    if (n <= 20) {
      const rows = n <= 4 ? 2 : n <= 12 ? 3 : 4,
        cols = Math.ceil(n / rows),
        c = Math.floor(i / rows),
        r = i % rows;
      f.hx = 34 + (c + 0.5) * (222 / cols) + (r % 2 ? 13 : -13) + sin(i * 7) * 3;
      f.hy = 184 + (r + 0.5) * (76 / rows) + cos(i * 5) * 2;
    } else {
      f.hx = 14 + halton(i + 1, 2) * 248;
      f.hy = 182 + halton(i + 1, 3) * 80;
    }
  });
};
/** With more people each one is drawn small, and all of them get the small picture: a better one would tell who wins. */
const BIG_PICTURES = 60;
const smaller = (avatar) => avatar?.replace(/-300x300(\.\w+)$/, '-70x70$1');
/** Puts on their clothes and their picture. The one they had stays until the new one loads. */
const dress = (f, p) => Object.assign(f, { avatar: p.avatar, look: lookOf({ ...p, color: colorOf(p.color) }, B.fighters, S.crowd, f.look) });
/**
 * Where each one stands in a fight: at random, but the same in every page that shows it, and in one that opens late. It starts from the names in
 * alphabetical order, so the order of the draw, which says who wins, cannot change it.
 */
const scatter = (players, round) => {
  const list = [...players].sort((a, b) => (a.name < b.name ? -1 : 1)),
    r = rng(hash(`${round}|${list.map((p) => p.name).join('|')}`));
  for (let i = list.length - 1; i > 0; i--) {
    const k = (r() * (i + 1)) | 0;
    [list[i], list[k]] = [list[k], list[i]];
  }
  return list;
};
const addFighter = (p) => {
  const h = rng(hash(p.name));
  const f = {
    ...p,
    x: S.phase === 'lobby' ? W / 2 + 110 : -14,
    y: S.phase === 'lobby' ? SIGN : (B.flying ? 110 : 200) + h() * 50,
    hx: 0,
    hy: 0,
    z: 0,
    vz: 0,
    state: 'idle',
    at: 0,
    seed: h() * 10,
    next: h() * 2.4,
    face: 1,
  };
  dress(f, p);
  S.fighters.push(f);
  S.byName.set(p.name, f);
  return f;
};
/** The colors are mixed as #rrggbb. */
const colorOf = (color) => (/^#[0-9a-f]{6}$/i.test(color ?? '') ? color : undefined);
/** The people of the lobby: the new ones come in, and who is no longer there leaves. */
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
  homes();
};

/** Seconds between two attacks of the boss, more or less, and the least people that fall one by one at the end. */
const ATTACK_EVERY = 3.2,
  ONE_BY_ONE = 4;
/**
 * The attacks of the boss. With a crowd, big waves first and the last ones one by one. In a long fight, or with few people, there are more attacks
 * than people to fall: the rest miss, so the time between two falls is never empty.
 */
const plan = (seed) => {
  const victims = S.fighters.slice(1).reverse(),
    time = S.length - 4,
    total = Math.max(1, Math.min(9, victims.length), R(time / ATTACK_EVERY)),
    solo = Math.min(ONE_BY_ONE, victims.length),
    many = victims.length - solo,
    groups = Math.min(many, total - solo),
    waves = [];
  /* The first group is about three times the last. */
  const until = (g) => R((many * g * (3 - g / groups)) / (2 * groups));
  for (let g = 0; g < groups; g++) waves.push(victims.slice(until(g), until(g + 1)));
  for (let i = many; i < victims.length; i++) waves.push([victims[i]]);
  const falls = waves.filter((who) => who.length),
    r = rng(seed),
    attacks = Array.from({ length: total }, () => []);
  /* Each fall in a part of the fight of its own, at any of its attacks; the last one, at the end. */
  falls.forEach((who, k) => {
    const from = Math.floor((k * total) / falls.length),
      to = Math.floor(((k + 1) * total) / falls.length);
    attacks[k === falls.length - 1 ? total - 1 : from + ((r() * (to - from)) | 0)] = who;
  });
  return attacks.map((who, k) => ({ at: Math.min(2.4, S.length * 0.12) + (time / total) * (k + 0.4), who, done: false }));
};
/** Shots that hit the ground, beside some of the ones who stand: whoever they are. */
const miss = (x, y, live) => {
  for (let i = Math.min(3, live.length); i > 0; i--) {
    const near = live[(Math.random() * live.length) | 0],
      side = Math.random() < 0.5 ? -1 : 1;
    S.shots.push({
      boss: true,
      x,
      y,
      sx: x,
      sy: y,
      tx: clamp(near.x + side * (18 + Math.random() * 14), 8, 290),
      ty: clamp(near.y + (Math.random() - 0.5) * 16, 0, 264),
      age: -Math.random() * 0.5,
      dur: 0.5,
      big: true,
      sound: true,
    });
  }
};
const burst = (x, y, n, colors, speed = 60, life = 0.7, size = 2, grav = 120) => {
  for (let i = 0; i < n && S.parts.length < 1400; i++) {
    const a = Math.random() * PI * 2,
      v = speed * (0.3 + Math.random());
    S.parts.push({
      x,
      y,
      vx: cos(a) * v,
      vy: sin(a) * v - speed * 0.4,
      life: life * (0.5 + Math.random() * 0.7),
      age: 0,
      c: colors[(Math.random() * colors.length) | 0],
      s: size * (0.6 + Math.random()),
      grav,
    });
  }
};
const GOLD = ['#fff6c8', '#ffd75e', '#ffb02e'];
const SHOT = {
  fire: ['#fff2ae', '#ffb347', '#ff7a2f', '#c2371f'],
  ink: ['#cf95e4', '#7a3fa0', '#3a1c5a', '#37d3c4'],
  plasma: ['#ffffff', '#ffb3c8', '#ff3d6e', '#8f1238'],
  yarn: ['#ffd9ec', '#ff8cc0', '#e0508f', '#a02a63'],
  foxfire: ['#ffffff', '#a8f0ff', '#46a6ff', '#2b4bd0'],
  ray: ['#ffffff', '#d4ff9a', '#6fe03a', '#2a8a2a'],
  curse: ['#f6ffd0', '#7dffb0', '#1fc98a', '#d8a531'],
  bolt: ['#ffffff', '#fff6b0', '#7fe0ff', '#4a7dff'],
  ice: ['#ffffff', '#cfeaff', '#7fbcf5', '#3f6fc0'],
  light: ['#ffffff', '#fff2a8', '#ffc93c', '#d9821a'],
  ember: ['#fff2ae', '#ffa02e', '#e8481f', '#3a2a30'],
};
const say = (text) => {
  S.feed.unshift({ text, at: S.clock });
  S.feed.length = Math.min(S.feed.length, 3);
};
const kill = (f) => {
  if (f.state === 'dead') return;
  f.state = 'dead';
  f.at = 0;
  f.poof = S.crowd;
  f.vx = -40 - Math.random() * 70;
  f.vz = 130 + Math.random() * 70;
  f.spin = (Math.random() - 0.5) * 16;
  f.angle = 0;
  burst(f.x, f.y - 8 - f.z, S.crowd ? 4 : 14, SHOT[B.shot], 70);
  say(f.name);
  Sound.fall();
  S.shake = Math.max(S.shake, 2);
};
const alive = () => S.fighters.filter((f) => f.state !== 'dead');
const tell = (message) => {
  if (parent !== window) parent.postMessage(message, '*');
};
const go = (phase) => {
  S.phase = phase;
  S.t = 0;
};

const tick = (dt) => {
  S.t += dt;
  S.clock += dt;
  if (S.off >= 0) S.off += dt;
  const r = Math.random,
    live = alive(),
    champ = S.fighters[0];
  S.shake *= 0.9;
  S.flash = Math.max(0, S.flash - dt * 2.2);
  S.hurt = Math.max(0, S.hurt - dt * 6);
  let wind = 0,
    hit = 0;
  if (S.phase === 'intro') {
    if (S.t > 1.9 && S.t - dt <= 1.9) {
      Sound.roar();
      S.shake = 9;
    }
    wind = clamp(1 - Math.abs(S.t - 1.7) * 2.5);
    hit = S.t > 1.9 && S.t < 3 ? 1 : 0;
    if (S.t >= INTRO) {
      go('fight');
      Sound.music('fight', B.music);
    }
  }
  if (S.phase === 'fight') {
    for (const w of S.waves) {
      const d = S.t - w.at;
      if (d > -1 && d < 0) wind = Math.max(wind, d + 1);
      if (d >= 0 && d < (w.who.length > 12 ? 1.8 : 0.8)) hit = 1;
      if (!w.done && d >= 0) {
        w.done = true;
        Sound.roar();
        S.shake = 5;
        const [mx, my] = B.mouth(state({ wind: 0, hit: 1 }));
        if (!w.who.length) miss(mx, my, live);
        w.who.forEach((f, i) => {
          const delay = w.who.length > 12 ? clamp((262 - f.x) / 250) * 1.5 + r() * 0.15 : w.who.length > 1 ? r() * 0.6 : 0;
          S.shots.push({ boss: true, x: mx, y: my, sx: mx, sy: my, f, age: -delay, dur: 0.5, big: w.who.length < 4, sound: i < 5 });
        });
        /* Also the ones it aims at: who does not jump would be who falls. */
        for (const f of live) if (f.state === 'idle' && r() < 0.75) f.jump = 0.25 + r() * 0.5;
      }
    }
    if (S.t >= S.length) {
      for (const f of S.fighters.slice(1)) if (f.state !== 'dead') kill(f);
      go('duel');
      Sound.music('duel', B.music);
      champ.state = 'idle';
      if (champ.portrait && champ.portrait !== champ.avatar) dress(champ, { ...champ, avatar: champ.portrait });
    }
  }
  if (S.phase === 'duel') {
    Sound.tension(S.cry ? clamp(S.t / S.seconds) : 0.3);
    champ.hx = 196;
    champ.hy = B.flying ? 206 : 222;
    wind = 0.35 + sin(S.t * 2) * 0.25;
    if (!S.cry && S.t > 3.2) finish('');
  }
  if (S.phase === 'finish') {
    if (S.t > 1.7 && S.t - dt <= 1.7) {
      Sound.slash();
      S.flash = 1;
      S.shake = 12;
      S.hp = 0;
      S.cut = 0;
    }
    if (S.t > 2.5 && S.t - dt <= 2.5) {
      Sound.boom();
      S.flash = 1;
      S.shake = 16;
      explode();
    }
    if (S.cut !== undefined) S.cut += dt;
    if (S.t > 4.7) {
      go('win');
      tell({ type: 'RUNGE_BATTLE_WON' });
      Sound.win();
      S.done = 11;
    }
  }
  if (S.phase === 'rematch') {
    if (S.t > 0.9 && S.t < 4.3 && r() < 0.7) {
      const a = r() * PI * 2;
      S.parts.push({
        x: 240 + cos(a) * 60,
        y: 104 + sin(a) * 40,
        vx: -cos(a) * 80,
        vy: -sin(a) * 54,
        life: 0.7,
        age: 0,
        c: GOLD[(r() * 3) | 0],
        s: 3,
        grav: 0,
      });
    }
    if (S.t > 4.4 && S.t - dt <= 4.4) {
      Sound.awaken();
      S.flash = 1;
      S.shake = 12;
      S.power = true;
      S.from = 0.6;
      S.hp = 0.6;
      for (const f of S.fighters) {
        Object.assign(f, { state: 'idle', x: f.hx, y: f.hy, z: 0, vz: 90 + r() * 60, at: 0, next: r() * 2, moving: false });
        if (!S.crowd || r() < 0.3) burst(f.x, f.y - 8, S.crowd ? 3 : 12, GOLD, 60, 0.9, 3, -40);
      }
    }
    if (S.t >= REMATCH) {
      go('fight');
      Sound.music('fight', B.music + 3);
    }
  }
  if (S.power && r() < 0.5) {
    const f = live[(r() * live.length) | 0];
    if (f)
      S.parts.push({
        x: f.x + (r() - 0.5) * 12,
        y: f.y - r() * 10,
        vx: 0,
        vy: -22,
        life: 0.8,
        age: 0,
        c: GOLD[(r() * 3) | 0],
        s: 2,
        grav: -30,
      });
  }
  if (S.done && S.t > S.done) {
    S.done = 0;
    tell({ type: 'RUNGE_BATTLE_DONE' });
  }
  if (S.phase === 'lose') {
    if (S.t > 2.2 && S.t - dt <= 2.2) Sound.music('sad', 45);
    wind = clamp(S.t / 0.7) * (S.t < 0.8 ? 1 : 0);
    hit = S.t >= 0.8 && S.t < 2 ? 1 : 0;
    if (S.t > 0.8 && S.t - dt <= 0.8) {
      Sound.roar();
      const [mx, my] = B.mouth(state({ wind: 0, hit: 1 }));
      S.shots.push({ boss: true, x: mx, y: my, sx: mx, sy: my, f: champ, age: 0, dur: 0.45, big: true, sound: true });
    }
  }
  if (S.phase === 'win' && S.parts.length < 260 && r() < 0.6)
    S.parts.push({
      x: r() * W,
      y: -4,
      vx: (r() - 0.5) * 20,
      vy: 20 + r() * 30,
      life: 7,
      age: 0,
      c: ['#ffd75e', '#ff6fa8', '#7ce0ff', '#a98bff', '#8ef0a0'][(r() * 5) | 0],
      s: 2 + r() * 2,
      grav: 8,
      flutter: r() * 6,
    });
  S.wind += (wind - S.wind) * 0.2;
  S.hit += (hit - S.hit) * 0.3;
  /* A crowd is drawn small, and grows as it shrinks. */
  {
    const c = S.phase === 'lobby' ? 1 : live.length,
      size = c > 250 ? 0.5 : c > 120 ? 0.62 : c > 60 ? 0.8 : 1;
    S.size += (size - S.size) * (S.t < 0.05 ? 1 : 0.02);
  }
  S.shown += (S.hp - S.shown) * 0.08;

  const pace = Math.min(1, 16 / live.length);
  for (const f of S.fighters) {
    f.at += dt;
    if (f.state === 'dead') {
      if (f.poof) continue;
      if (f.at < 1.4) {
        f.x += f.vx * dt;
        f.z += f.vz * dt;
        f.vz -= 420 * dt;
        f.angle += f.spin * dt;
        if (f.z < 0) {
          f.z = 0;
          f.vz *= -0.3;
          f.vx *= 0.4;
          f.spin = 0;
          f.angle = -PI / 2;
        }
      }
      continue;
    }
    const dx = f.hx - f.x,
      dy = f.hy - f.y,
      d = Math.hypot(dx, dy);
    if (f.state === 'idle') {
      f.moving = d > 2;
      if (f.moving) {
        const v = Math.min(d, (S.phase === 'lobby' ? 85 : 95) * dt);
        f.x += (dx / d) * v;
        f.y += (dy / d) * v;
      }
      if (f.jump) {
        f.jump -= dt;
        if (f.jump <= 0) {
          f.jump = 0;
          f.vz = 120;
        }
      }
      if (S.phase === 'win' || (S.phase === 'lobby' && r() < 0.0015)) if (f.z === 0) f.vz = 80;
      if (S.phase === 'fight' && !f.moving) {
        f.next -= dt * pace;
        if (f.next <= 0) {
          f.next = 0.9 + r() * 1.6;
          f.at = 0;
          if (f.look.ranged) {
            f.state = 'cast';
          } else {
            f.state = 'lunge';
            f.tx = core()[0] - 62 + r() * 30;
            f.ty = B.flying ? core()[1] + 20 + r() * 50 : 196 + r() * 14;
            /* How high it jumps: up to a boss that hangs in the air, too. */
            f.leap = typeof B.core === 'function' ? Math.max(46, f.ty - core()[1] - 14) : 46;
          }
        }
      }
    } else if (f.state === 'cast') {
      if (f.at > 0.18 && !f.shot) {
        f.shot = true;
        S.shots.push({
          mine: true,
          x: f.x + 8,
          y: f.y - 11,
          sx: f.x + 8,
          sy: f.y - 11,
          tx: core()[0] - 14 + (r() - 0.5) * 50,
          ty: core()[1] + (r() - 0.5) * 50,
          age: 0,
          dur: 0.38,
          kind: f.look.shot,
          c: shade(f.look.color, 0.3),
        });
      }
      if (f.at > 0.4) {
        f.state = 'idle';
        f.shot = false;
      }
    } else if (f.state === 'lunge') {
      const k = f.at / 0.9;
      if (k < 0.45) {
        const u = k / 0.45;
        f.lx = lerp(f.x, f.tx, u);
        f.ly = lerp(f.y, f.ty, u);
        f.lz = f.leap > 46 ? sin((u * PI) / 2) * f.leap : sin(u * PI * 0.8) * 46;
      } else if (!f.struck) {
        f.struck = true;
        damage(f.tx + 12, f.ty - (B.flying ? 10 : f.leap > 46 ? f.leap : 40) - r() * 30);
      }
      if (k >= 0.45) {
        const u = clamp((k - 0.5) / 0.5);
        f.lx = lerp(f.tx, f.x, u);
        f.ly = lerp(f.ty, f.y, u);
        f.lz = f.leap > 46 ? f.leap * (1 - u * u) : sin((1 - u) * PI * 0.9) * 30;
      }
      if (k >= 1) {
        f.state = 'idle';
        f.struck = false;
      }
    }
    if (f.vz || f.z) {
      f.z += f.vz * dt;
      f.vz -= 420 * dt;
      if (f.z <= 0) {
        f.z = 0;
        f.vz = 0;
      }
    }
  }
  for (const q of S.shots) {
    q.age += dt;
    if (q.age < 0) continue;
    const u = clamp(q.age / q.dur);
    const tx = q.f ? q.f.x : q.tx,
      ty = q.f ? q.f.y - 8 : q.ty;
    q.x = lerp(q.sx, tx, u);
    q.y = lerp(q.sy, ty, u) - sin(u * PI) * (q.boss ? 14 : 18);
    if (q.boss && S.shots.length < 40)
      S.parts.push({
        x: q.x,
        y: q.y,
        vx: (r() - 0.5) * 12,
        vy: (r() - 0.5) * 12,
        life: 0.35,
        age: 0,
        c: SHOT[B.shot][1 + ((r() * 3) | 0)],
        s: q.big ? 5 : 3,
        grav: -20,
      });
    if (u >= 1) {
      q.end = true;
      if (q.boss) {
        if (q.f) kill(q.f);
        if (q.sound) Sound.boom();
        if (q.big) {
          burst(tx, ty, 40, SHOT[B.shot], 110, 0.8, 4);
          S.shake = 6;
        }
      } else {
        if (q.kind === 'rocket') burst(tx, ty, 10, [q.c, '#ffffff', q.c], 90, 0.6, 2, 40);
        damage(q.tx, q.ty);
      }
    }
  }
  S.shots = S.shots.filter((q) => !q.end);
  for (const p of S.parts) {
    p.age += dt;
    p.vy += p.grav * dt;
    p.x += (p.vx + (p.flutter ? sin(p.age * 5 + p.flutter) * 14 : 0)) * dt;
    p.y += p.vy * dt;
    if (p.floor && p.y > p.floor) {
      p.y = p.floor;
      p.vy *= -0.35;
      p.vx *= 0.7;
    }
  }
  S.parts = S.parts.filter((p) => p.age < p.life && p.y < H + 8);
  S.nums = S.nums.filter((q) => (q.age += dt) < 0.8);
};
/** The least life a blow takes, and the points of a full bar. */
const BLOW = 0.022,
  LIFE = 9999;
/**
 * A blow that lands. Only blows take life from the boss, never the clock: `due` is the life it should have left by now, and the blow that finds
 * at least BLOW over it takes it all at once, with its number. The ones in between only make sparks, or a crowd would drain it like a clock.
 */
const damage = (x, y) => {
  burst(x, y, 6, ['#fff', '#ffe08a', '#ffb347'], 60, 0.35, 2);
  Sound.hit();
  S.hurt = Math.min(1, S.hurt + 0.15);
  if (S.phase !== 'fight') return;
  const due = lerp(S.from, 0.05, clamp(S.t / S.length)),
    lost = S.hp - due;
  if (lost < BLOW) return;
  S.hp = due;
  S.hurt = 1;
  S.nums.push({ x, y, age: 0, v: R(lost * LIFE), strong: lost > BLOW * 1.6 });
};
const finish = (text) => {
  S.text = text;
  S.phase = 'finish';
  S.t = 0;
  Sound.music('');
  Sound.shout();
};
/** The boss falls: it does not go away, it stays beaten. */
const explode = () => {
  S.off = 0;
  if (B.stays) return;
  const [cx, cy] = core();
  burst(cx, cy, 70, ['#ffffff', '#ffe08a', B.accent], 90, 0.9, 3, 60);
};

/** Who the boss is, for one with a `face`: { name, avatar }. Their picture goes on it once it loads. */
let streamer = null,
  portrait = null;
const meet = (next) => {
  if (next?.avatar !== streamer?.avatar) {
    portrait = null;
    if (next?.avatar) {
      const image = new Image();
      image.onload = () => {
        if (streamer?.avatar === next.avatar) portrait = image;
      };
      image.src = next.avatar;
    }
  }
  streamer = next;
};
const nameOf = () => (B.face && streamer?.name) || B.names[lang];
/** How the boss is stamped now: moved, and with some of a flat color over it. */
let stance = {};
/** On the view, as the faces of the fighters: it keeps its detail. */
const paintFace = (at, zoom) => {
  if (!B.face || !portrait) return;
  const {
      at: [x, y],
      size,
      turn,
    } = B.face(state()),
    [a, b] = at(x + stance.dx, y + stance.dy),
    u = zoom * K,
    h = size / 2;
  view.save();
  view.translate(a * K, b * K);
  view.rotate(turn);
  view.scale(u, u);
  /* In steps, as the helmet around it. */
  view.beginPath();
  for (const [cut, from, to] of [
    [3, 0, 1],
    [1, 1, 3],
    [0, 3, size - 6],
    [2, size - 6, size - 3],
    [5, size - 3, size],
  ])
    view.rect(cut - h, from - h, size - cut * 2, to - from);
  view.clip();
  view.imageSmoothingEnabled = true;
  view.imageSmoothingQuality = 'high';
  view.drawImage(portrait, -h, -h, size, size);
  view.imageSmoothingEnabled = false;
  /* The shadow of the helmet, and the color of a blow or of the entrance. */
  view.fillStyle = '#1a0a1055';
  view.fillRect(-h, -h, size, 3);
  view.fillRect(-h, -h, 2, size);
  if (stance.flash > 0) {
    view.globalAlpha = stance.flash;
    view.fillStyle = stance.flashColor;
    view.fillRect(-h, -h, size, size);
  }
  view.restore();
};

const paintBoss = () => {
  layer.clearRect(0, 0, W, H);
  on(layer, () => (S.off >= 0 && B.beaten ? B.beaten(state()) : B.draw(state())));
};
/** What a beaten boss brings to the victory, in front of the dimmed battle. */
const paintParty = () => {
  layer.clearRect(0, 0, W, H);
  on(layer, () => B.party(state()));
  party.clearRect(0, 0, W, H);
  stamp(party, layer);
  view.drawImage(party.canvas, 0, 0, W * K, H * K);
};
const paintWorld = () => {
  const g = world;
  if (S.phase === 'lobby') {
    fx.clearRect(0, 0, W, H);
    return;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(back.canvas, 0, 0);
  on(g, () => {
    B.weather(S.clock, state());
    {
      paintBoss();
      const enter = S.phase === 'intro' ? ease(S.t / 1.4) : 1;
      const dy = R(lerp(26, 0, enter));
      /* From the last blow until it falls; then it is left alone, to be seen. */
      const struck = S.phase === 'finish' && S.t > 1.7 && (S.off < 0 || (B.stays && !B.face));
      stance = {
        dy,
        dx: struck ? R((Math.random() - 0.5) * 6) : 0,
        flash: S.phase === 'intro' ? 0.82 * (1 - enter) : Math.min(0.55, S.hurt * 0.4) + (struck ? 0.4 * (R(S.t * 20) % 2) : 0),
        flashColor: S.phase === 'intro' ? '#0b0712' : '#ffffff',
      };
      stamp(g, layer, stance);
    }
    if (S.fighters.length <= 80)
      for (const f of S.fallen ? [...S.fighters, S.fallen] : S.fighters) {
        if (f.state !== 'dead' || f.at < 1.1) continue;
        const x = R(f.x),
          y = R(f.y),
          k = f === S.fallen && S.phase !== 'lose' ? 1 : clamp((f.at - 1.1) * 4);
        ell(x, y, 7, 2, '#0006');
        GRAVES[B.fighters](x, y, k, f === S.fallen, S.clock);
      }
  });
  fx.clearRect(0, 0, W, H);
  on(fx, () => {
    for (const q of S.shots) {
      if (q.age < 0) continue;
      if (q.mine) {
        if (q.kind === 'bow') {
          rect(q.x - 5, q.y, 8, 1, '#f4ead2');
          rect(q.x + 3, q.y - 1, 2, 3, '#fff');
        } else {
          if (q.kind === 'rocket') {
            rect(q.x - 4, q.y, 6, 2, q.c);
            rect(q.x + 2, q.y, 2, 2, '#ffffff');
            for (let i = 0; i < 4; i++)
              rect(q.x - 6 - i * 3, q.y + ((i + R(S.clock * 30)) % 2), 2, 1, ['#fff6c8', '#ffd75e', '#ff9a3f', '#ff5a3f'][i]);
          } else if (q.kind === 'laser') {
            rect(q.x - 7, q.y, 14, 2, q.c);
            rect(q.x - 3, q.y, 8, 1, '#fff');
          } else {
            ell(q.x, q.y, 4, 4, q.c);
            ell(q.x, q.y, 2, 2, '#fff');
          }
        }
      } else {
        const z = q.big ? 1.7 : 1,
          c = SHOT[B.shot];
        /* Lightning: a new zigzag in each frame, only for some, or a crowd would be all lines. */
        if (B.shot === 'bolt' && q.sound)
          for (const [k, width] of [
            [2, q.big ? 5 : 3],
            [0, q.big ? 2 : 1],
          ]) {
            const zigzag = rng(R(S.clock * 24) * 31 + R(q.sx + (q.f?.x ?? q.tx) * 7));
            let [x0, y0] = [q.sx, q.sy];
            for (let i = 1; i <= 8; i++) {
              const jag = i < 8 ? 18 : 0,
                x1 = lerp(q.sx, q.x, i / 8) + (zigzag() - 0.5) * jag,
                y1 = lerp(q.sy, q.y, i / 8) + (zigzag() - 0.5) * jag,
                steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1));
              for (let j = 0; j <= steps; j++) rect(lerp(x0, x1, j / steps) - width / 2, lerp(y0, y1, j / steps) - width / 2, width, width, c[k]);
              [x0, y0] = [x1, y1];
            }
          }
        ell(q.x, q.y, 6 * z, 6 * z, c[2]);
        ell(q.x, q.y, 4 * z, 4 * z, c[1]);
        ell(q.x, q.y, 2 * z, 2 * z, c[0]);
      }
    }
    for (const p of S.parts) {
      const k = p.flutter || p.floor ? 1 : 1 - (p.age / p.life) * 0.7;
      rect(p.x, p.y, Math.max(1, p.s * k), Math.max(1, p.s * k), p.c);
    }
  });
};

/** The fighters, on the view and not on the world: their avatars keep their detail. `at` places a point of the world. */
const paintFighters = (at, zoom) => {
  if (S.phase === 'win') return;
  const place = (f) => (f.state === 'lunge' && f.lx !== undefined ? f.ly : f.y);
  for (const f of [...(S.phase === 'lobby' ? S.fighters : S.places)].sort((a, b) => place(a) - place(b))) {
    if (f.hidden) continue;
    const lunge = f.state === 'lunge' && f.lx !== undefined;
    let x = lunge ? f.lx : f.x,
      y = lunge ? f.ly : f.y,
      z = lunge ? f.lz : f.z;
    if (f.state === 'dead') {
      if (f.poof || f.at >= 1.1) continue;
      const u = K * zoom * S.size,
        [a, b] = at(x, y - z - 10);
      view.save();
      view.translate(a * K, b * K);
      view.rotate(f.angle);
      view.globalAlpha = clamp((1.1 - f.at) * 3);
      view.drawImage(f.look.frame(0), -FX * u, -17 * u, SW * u, SH * u);
      view.restore();
      continue;
    }
    const champ = f === S.fighters[0] && ['duel', 'finish', 'lose'].includes(S.phase),
      s = champ ? 2 : S.size,
      u = K * zoom;
    let pose = f.state === 'cast' || (lunge && f.at > 0.3) ? 4 : f.moving ? R(S.clock * 9 + f.seed) & 3 : 0;
    if (champ && S.phase === 'finish' && S.t > 1.35) {
      const a = clamp((S.t - 1.35) / 0.35);
      x = lerp(196, 420, ease(a));
      z = sin(a * PI) * 70;
      pose = 4;
      if (S.t > 2.6) {
        const v = clamp((S.t - 2.6) / 0.8);
        x = lerp(420, 220, ease(v));
        z = sin(v * PI) * 30;
      }
    }
    const wave = B.flying
      ? sin(S.clock * 3 + f.seed) * 2
      : !f.moving && f.state === 'idle' && z === 0 && (S.clock * 2.4 + f.seed) % 1 < 0.5
        ? 0.6
        : 0;
    const [a, b] = at(R(x), R(y)),
      [, top] = at(0, y - z);
    if (!B.flying || champ) {
      view.fillStyle = '#0007';
      view.beginPath();
      view.ellipse(a * K, b * K, 7 * s * u, 2.2 * s * u, 0, 0, PI * 2);
      view.fill();
    }
    if (S.power || champ) {
      const g = view.createRadialGradient(a * K, (top - 10 * s * zoom) * K, 0, a * K, (top - 10 * s * zoom) * K, 19 * s * u);
      g.addColorStop(0, S.power ? '#ffd75eb0' : `${f.look.color}99`);
      g.addColorStop(1, 'transparent');
      view.fillStyle = g;
      view.fillRect((a - 20 * s * zoom) * K, (top - 30 * s * zoom) * K, 40 * s * u, 40 * s * u);
    }
    view.drawImage(f.look.frame(pose, champ, S.power), (a - FX * s * zoom) * K, (top - (FY - wave) * s * zoom) * K, SW * s * u, SH * s * u);
  }
};

/** The streamer puts their camera in the top left corner: no text goes there, in any battle. */
const CAMERA = { w: 164, h: 98 };

/* The texts, on top, at the size of the screen. Coordinates are the world's. */
let K = 1;
/* Where the 16:9 stage begins on the view: a canvas of another shape has something at its sides, or above and below. */
let ox = 0,
  oy = 0;
/**
 * Each pixel of the world takes a whole number of the view's (4 on 1920 x 1080), so all of them are the same size, and the
 * browser fits the view to a canvas that is not a multiple. Without it some rows are wider than others and it looks stretched.
 */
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
  // The sign of the lobby stays at the bottom of the screen.
  oy = S.phase === 'lobby' ? ch - H * K : Math.floor((ch - H * K) / 2);
};
/** Paints over the whole view, whatever its shape. */
const cover = (style) => {
  view.fillStyle = style;
  view.fillRect(-ox, -oy, canvas.width, canvas.height);
};
/** Below it there is only ground, in every battle. */
const GROUND = 182;
/** The top row of the background, without its stars: they would be lines. */
const clearSky = () => {
  sky.drawImage(back.canvas, 0, 0);
  const row = sky.getImageData(0, 0, W, 1),
    px = new Uint32Array(row.data.buffer);
  for (let x = 1; x < W - 2; x++) {
    if (px[x] === px[x - 1]) continue;
    if (px[x + 1] === px[x - 1] || px[x + 2] === px[x - 1]) px[x] = px[x - 1];
  }
  sky.putImageData(row, 0, 0);
};
/** What a canvas that is not 16:9 shows around the stage: the ground and the sides mirrored, the sky going on up, and all of it darker. */
const surround = (x, y, w, h) => {
  const tile = (dx, flip) => {
    view.save();
    view.translate(dx + (flip ? w : 0), y);
    view.scale(flip ? -1 : 1, 1);
    view.drawImage(back.canvas, 0, 0, w, h);
    view.restore();
  };
  const fade = (x0, y0, x1, y1) => {
    const g = view.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, '#0b071200');
    g.addColorStop(1, '#0b0712d9');
    return g;
  };
  if (ox) {
    for (let n = 1; n * w < ox + w; n++) {
      tile(x - n * w, n % 2);
      tile(x + n * w, n % 2);
    }
    view.fillStyle = fade(0, 0, -ox, 0);
    view.fillRect(-ox, 0, ox, H * K);
    view.fillStyle = fade(W * K, 0, W * K + ox, 0);
    view.fillRect(W * K, 0, ox + 1, H * K);
  }
  if (oy) {
    view.drawImage(sky.canvas, x, -oy, w, y + oy + 1);
    // Only the ground, back and forth: what stands on it would be upside down.
    const floor = (h * (H - GROUND)) / H;
    for (let n = 0; y + h + n * floor < H * K + oy; n++) {
      view.save();
      view.translate(x, y + h + (n % 2 ? n : n + 1) * floor);
      view.scale(1, n % 2 ? 1 : -1);
      view.drawImage(back.canvas, 0, GROUND, W, H - GROUND, 0, 0, w, floor);
      view.restore();
    }
    view.fillStyle = fade(0, 0, 0, -oy);
    view.fillRect(0, -oy, W * K, oy);
    view.fillStyle = fade(0, H * K, 0, H * K + oy);
    view.fillRect(0, H * K, W * K, oy + 1);
  }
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
  return Math.min(m ?? Infinity, view.measureText(value).width) / K;
};
const box = (x, y, w, h, c) => {
  view.fillStyle = c;
  view.fillRect(R(x * K), R(y * K), R(w * K), R(h * K));
};
const panel = (x, y, w, h, c = '#0b0712d9', edge = '#ffffff30') => {
  box(x + 1, y, w - 2, h, c);
  box(x, y + 1, 1, h - 2, c);
  box(x + w - 1, y + 1, 1, h - 2, c);
  box(x + 1, y, w - 2, 1, edge);
  box(x + 1, y + h - 1, w - 2, 1, edge);
  box(x, y + 1, 1, h - 2, edge);
  box(x + w - 1, y + 1, 1, h - 2, edge);
};
const wrap = (value, max, size, lines = 3) => {
  view.font = `${size * K}px Pixel, system-ui, sans-serif`;
  const out = [''];
  for (const w of value.split(/\s+/)) {
    const next = out[out.length - 1] ? `${out[out.length - 1]} ${w}` : w;
    if (view.measureText(next).width / K <= max) out[out.length - 1] = next;
    else out.push(w);
  }
  if (out.length > lines) {
    out.length = lines;
    out[lines - 1] += '…';
  }
  return out;
};
const bar = () => {
  if (!['fight', 'duel', 'finish', 'intro', 'lose', 'rematch'].includes(S.phase) || S.off >= 0) return;
  const a = S.phase === 'intro' ? ease((S.t - 2.2) / 0.8) : 1;
  if (a <= 0) return;
  view.globalAlpha = a;
  const x = CAMERA.w + 12,
    y = 20,
    w = W - 16 - x;
  text(nameOf(), x + w, y - 5, 10, '#fff', { align: 'right' });
  panel(x - 2, y - 2, w + 4, 12);
  const f = S.phase === 'intro' ? a : S.shown,
    z = S.phase === 'intro' ? a : S.hp;
  box(x + w - w * f, y, w * f, 8, '#fff2ae');
  box(x + w - w * z, y, w * z, 8, z < 0.25 ? '#ff3b3b' : B.accent);
  box(x + w - w * z, y, w * z, 2, '#ffffff55');
  for (let i = 1; i < 10; i++) box(x + (w * i) / 10, y, 1, 8, '#0b071266');
  view.globalAlpha = 1;
};
const names = () => {
  /* In the order of their places: where two names overlap, the one behind says nothing. */
  const live = (S.phase === 'lobby' ? S.fighters : S.places).filter((f) => f.state !== 'dead'),
    few = S.fighters.length <= 20 || live.length <= 12;
  if (S.phase === 'finish' || S.phase === 'win' || S.phase === 'duel' || S.phase === 'lose' || (S.phase === 'rematch' && S.t < 4.4)) return;
  for (const f of live) {
    if (!few && !(S.phase === 'lobby' && f === S.fighters[S.fighters.length - 1])) continue;
    if (f.state === 'lunge') continue;
    text(f.name, f.x, f.y - f.z - (B.flying ? 24 : 32), 7.5, shade(f.look.color, 0.55), { max: 60, width: 0.4 });
  }
};
const draw = () => {
  measure();
  const cw = W * K,
    ch = H * K;
  paintWorld();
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
  /* Long enough for the rays to reach the corners of any canvas. */
  const far = K * Math.max(1, canvas.width / cw, canvas.height / ch);
  const champ = S.fighters[0],
    close =
      S.phase === 'duel'
        ? ease(S.t / 1.2)
        : S.phase === 'finish'
          ? S.t < 1.7
            ? 1
            : 1 - ease((S.t - 1.7) / 0.6)
          : S.phase === 'lose'
            ? 1 - ease((S.t - 1.6) / 0.8)
            : 0;
  const z = 1 + close * 0.28,
    cx = lerp(W / 2, 286, close),
    cy = lerp(H / 2, B.close, close),
    sx = (Math.random() - 0.5) * S.shake,
    sy = (Math.random() - 0.5) * S.shake;
  const vw = W / z,
    vh = H / z,
    vx = clamp(cx - vw / 2 + sx, 0, W - vw),
    vy = clamp(cy - vh / 2 + sy, 0, H - vh);
  const whole = [-vx * z * K, -vy * z * K, W * z * K, H * z * K];
  surround(...whole);
  view.drawImage(world.canvas, ...whole);
  const at = (x, y) => [(x - vx) * z, (y - vy) * z];
  paintFace(at, z);
  const dim = S.phase === 'duel' || S.phase === 'finish' ? close * 0.45 : 0;
  if (dim) {
    const g = view.createRadialGradient(cw * 0.5, ch * 0.6, ch * 0.3, cw * 0.5, ch * 0.6, ch * 1.05);
    g.addColorStop(0, 'transparent');
    g.addColorStop(1, `rgba(8,4,14,${dim * 2})`);
    cover(g);
  }
  paintFighters(at, z);
  view.drawImage(fx.canvas, ...whole);
  names();
  bar();
  for (const q of S.nums) {
    const [x, y] = at(q.x, q.y - q.age * 26);
    text(String(q.v), x, y, q.strong ? 13 : 11, q.strong ? '#ffd75e' : '#fff');
  }

  if (S.phase === 'intro' && S.t > 1.9) {
    const k = ease((S.t - 1.9) * 5);
    text(B.names[lang].toUpperCase(), W / 2, 132, 34 * (2 - k), '#fff', { max: 460 });
    box(W / 2 - 120 * k, 142, 240 * k, 2, B.accent);
    if (nameOf() !== B.names[lang]) text(nameOf(), W / 2, 162, 18, B.accent, { max: 300 });
  }
  if (S.phase === 'fight') {
    const x = CAMERA.w + 11;
    text(String(alive().length), x, 53, 24, '#ffd75e', { align: 'left' });
    text(T.left, x, 63, 8, '#fff', { align: 'left' });
    S.feed.forEach((f, i) => {
      const age = S.clock - f.at;
      if (age > 4) return;
      view.globalAlpha = clamp((4 - age) * 1.5) * (1 - i * 0.15);
      const y = 76 + i * 10;
      box(x, y - 5, 5, 4, '#e7e3f0');
      box(x + 1, y - 1, 3, 1, '#e7e3f0');
      box(x + 1, y - 4, 1, 1, '#0b0712');
      box(x + 3, y - 4, 1, 1, '#0b0712');
      text(f.text, x + 9, y, 7.5, '#e7e3f0', { align: 'left', max: 60 });
      view.globalAlpha = 1;
    });
  }
  if (S.phase === 'duel' || (S.phase === 'finish' && S.t < 1.7)) {
    const [x, y] = at(champ.x, champ.y);
    text(champ.name, x, y + 14, 13, '#fff', { max: 150 });
  }
  if (S.phase === 'duel') {
    const k = ease((S.t - 0.5) * 2.5);
    if (S.cry && k > 0) {
      view.globalAlpha = k;
      const left = Math.max(0, S.seconds - S.t),
        pulse = 1 + sin(S.t * 6) * 0.02;
      panel(12, 101, 186, 50, '#0b0712e6', B.accent);
      text(`@${champ.name}`, 105, 114, 12, '#ffd75e', { max: 172, stroke: '' });
      text(T.cry, 105, 129, 15 * pulse, '#fff', { max: 176, stroke: '' });
      text(T.cry2, 105, 139, 9, '#d6cfe4', { max: 172, stroke: '' });
      box(20, 143, 170, 5, '#ffffff22');
      box(20, 143, (170 * left) / S.seconds, 5, left < 10 ? '#ff4b4b' : '#ffd75e');
      view.globalAlpha = 1;
      text(String(Math.ceil(left)), 206, 151, 22, left < 10 ? '#ff6b6b' : '#fff', { align: 'left' });
    } else if (k > 0) text(T.final, 110, 132, 24 * (1.6 - 0.6 * k), '#ffd75e', { max: 200 });
  }
  if (S.phase === 'finish') {
    if (S.t < 1.75 && S.text) {
      const k = ease(S.t * 6),
        lines = wrap(S.text, 200, 17),
        w =
          Math.max(
            ...lines.map((l) => {
              view.font = `${17 * K}px Pixel, system-ui, sans-serif`;
              return view.measureText(l).width / K;
            }),
          ) + 26,
        h = lines.length * 19 + 16,
        [x, y] = at(champ.x, champ.y - 50),
        bx = clamp(x - w * 0.35, 8, W - w - 8),
        by = Math.max(CAMERA.h + 4, y - h - 14);
      view.save();
      view.translate(x * K, y * K);
      view.scale(k, k);
      view.translate(-x * K, -y * K);
      box(bx - 2, by, w + 4, h, '#0b0712');
      box(bx, by - 2, w, h + 4, '#0b0712');
      box(bx, by, w, h, '#fff');
      for (let i = 0; i < 6; i++) box(x - 2, by + h + i * 2, 12 - i * 2, 2, '#fff');
      lines.forEach((l, i) => text(l, bx + w / 2, by + 21 + i * 19, 17, '#1a1020', { stroke: '' }));
      view.restore();
    }
    if (S.cut !== undefined && S.cut < 0.55) {
      const k = S.cut / 0.55,
        t = (1 - k) * 16;
      view.fillStyle = '#fff';
      view.beginPath();
      view.moveTo(-10 * K, 236 * K);
      view.lineTo(250 * K, (128 - t) * K);
      view.lineTo(500 * K, 30 * K);
      view.lineTo(250 * K, (128 + t) * K);
      view.fill();
    }
  }
  if (S.phase === 'win') {
    const k = ease(S.t * 2);
    /* Light enough to see how the boss ended. */
    cover(`rgba(14,8,24,${(B.stays ? 0.72 : 0.4) * k})`);
    view.save();
    view.translate(cw / 2, 158 * K);
    for (let i = 0; i < 14; i++) {
      view.rotate(PI / 7);
      view.fillStyle = i % 2 ? '#ffd75e22' : '#ffd75e12';
      view.beginPath();
      view.moveTo(0, 0);
      view.lineTo(420 * far, -46 * far);
      view.lineTo(420 * far, 46 * far);
      view.fill();
      if (i === 0) view.rotate(S.t * 0.15);
    }
    view.restore();
    if (B.party) paintParty();
    for (const p of S.parts) box(p.x, p.y, p.s, p.s, p.c);
    const hop = Math.abs(sin(S.t * 4)) * 9,
      s = 3.9;
    view.fillStyle = '#0008';
    view.beginPath();
    view.ellipse(cw / 2, 206 * K, 34 * K, 6 * K, 0, 0, PI * 2);
    view.fill();
    view.drawImage(champ.look.frame(R(S.t * 4) % 2 ? 4 : 0, true, S.power), (W / 2 - FX * s) * K, (206 - hop - FY * s) * K, SW * s * K, SH * s * K);
    text(T.win, W / 2 + 14, 52, 34 * (1.5 - 0.5 * k), '#ffd75e');
    text(champ.name, W / 2, 231, 28, '#fff', { max: 440 });
    text(T.winner, W / 2, 246, 11, '#ffd75e');
    if (S.title) text(S.title, W / 2, 262, 13, '#fff', { max: 440 });
  }
  if (S.phase === 'lose' && S.t > 2.2) {
    const k = ease((S.t - 2.2) * 2);
    cover(`rgba(30,4,12,${0.5 * k})`);
    text(T.lose, 130, 134, 32 * (1.5 - 0.5 * k), '#ff5b5b', { max: 236 });
    text(champ.name, 130, 158, 18, '#fff', { max: 230 });
    text(T.lose2, 130, 171, 10, '#f2c9cf', { max: 230 });
  }
  if (S.phase === 'rematch') {
    const name = S.fallen?.name ?? '',
      dark = S.t < 4.4 ? 0.72 : 0.72 * (1 - ease((S.t - 4.4) / 0.8));
    cover(`rgba(10,6,22,${dark})`);
    if (S.t < 4.4 && S.fallen) {
      const k = ease(S.t / 1.3),
        x = lerp(S.fallen.x, 240, k),
        y = lerp(S.fallen.y - 10, 104, k),
        size = 18 + sin(S.t * 5) * 1.5 + ease((S.t - 3) / 1.4) * 30,
        g = view.createRadialGradient(x * K, y * K, 0, x * K, y * K, size * 3 * K);
      g.addColorStop(0, '#fff2b0');
      g.addColorStop(0.3, '#ffd75e88');
      g.addColorStop(1, 'transparent');
      cover(g);
      view.drawImage(fx.canvas, 0, 0, cw, ch);
      view.save();
      view.globalAlpha = 0.92;
      const tile = S.fallen.look.face();
      if (tile) view.drawImage(tile, (x - 16) * K, (y - 16) * K, 32 * K, 32 * K);
      view.restore();
      view.globalAlpha = ease((S.t - 0.8) * 2);
      text(`${T.fallen} ${name}`, W / 2, 176, 22, '#ffe9a6', { max: 450 });
      text(T.vain, W / 2, 198, 22, '#ffe9a6', { max: 450 });
      view.globalAlpha = 1;
    }
    if (S.t >= 4.4) {
      const k = ease((S.t - 4.4) * 3),
        o = clamp((REMATCH - S.t) * 2.5);
      view.globalAlpha = o;
      view.save();
      view.translate(cw / 2, 100 * K);
      view.rotate(S.t * 0.2);
      for (let i = 0; i < 12; i++) {
        view.rotate(PI / 6);
        view.fillStyle = '#ffd75e1c';
        view.beginPath();
        view.moveTo(0, 0);
        view.lineTo(500 * far, -40 * far);
        view.lineTo(500 * far, 40 * far);
        view.fill();
      }
      view.restore();
      text(T.wake, W / 2, 124, 26, '#fff', { max: 450 });
      text(T.wake2.toUpperCase(), W / 2, 160, 38 * (1.6 - 0.6 * k), '#ffd75e', { max: 450 });
      view.globalAlpha = 1;
    }
  }
  if (S.flash > 0) {
    cover(`rgba(255,255,255,${S.flash})`);
  }
};

/** While people join: a small sign at the bottom, over the game, with the last ones on it. */
const paintLobby = () => {
  const y = SIGN;
  paintFighters((a, b) => [a, b], 1);
  const last = S.fighters[S.fighters.length - 1];
  if (last && last.at < 4) text(last.name, last.x, last.y - 34, 8, shade(last.look.color, 0.55), { max: 80, width: 0.4 });
  view.font = `${13 * K}px Pixel`;
  const a = view.measureText(T.join).width / K,
    b = view.measureText(S.command).width / K,
    c = view.measureText(T.join2).width / K,
    w = Math.max(200, a + b + c + 60);
  let x = W / 2 - w / 2;
  panel(x, y, w, 34, '#0b0712f0', B.accent);
  text(String(S.count), x + w - 10, y + 21, 18, '#ffd75e', { align: 'right', stroke: '' });
  text(T.in, x + w - 10, y + 29, 6, '#cfc8dc', { align: 'right', stroke: '' });
  text(S.title, x + 9, y + 11, 9, '#ffd75e', { align: 'left', stroke: '', max: w - 50 });
  x += 9;
  text(T.join, x, y + 26, 13, '#fff', { align: 'left', stroke: '' });
  box(x + a + 4, y + 15, b + 8, 15, '#ffd75e');
  text(S.command, x + a + 8, y + 26, 13, '#1a1020', { align: 'left', stroke: '' });
  text(T.join2, x + a + b + 16, y + 26, 13, '#fff', { align: 'left', stroke: '' });
};

/** Goes through some time at once, in silence. */
const skip = (work) => {
  Sound.quiet(true);
  work();
  Sound.quiet(false);
};
/** The end came while the page was still fighting: a browser that is not seen, or a slow computer, runs late. */
const reachDuel = () => {
  if (!['intro', 'rematch', 'fight'].includes(S.phase)) return;
  skip(() => {
    while (S.phase !== 'duel') tick(STEP);
  });
};
const receive = (m) => {
  if (m.lang) speak(m.lang);
  if (m.volume !== undefined) Sound.volume(clamp(m.volume / 100) * 0.7);
  if (m.streamer !== undefined) meet(m.streamer);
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
  if (m.phase === 'fight') {
    const again = !!m.fallen,
      small = m.players.length > BIG_PICTURES,
      round = m.round ?? m.title ?? '',
      places = scatter(m.players, round).map((p) => ({ ...p, avatar: small ? smaller(p.avatar) : p.avatar }));
    if (again && S.phase !== 'lose') {
      reset();
      S.phase = 'rematch';
      for (const p of [...places, m.fallen]) addFighter(p);
      S.places = places.map((p) => S.byName.get(p.name));
      S.fighters = [...S.places, S.byName.get(m.fallen.name)];
      homes();
      for (const f of S.fighters) Object.assign(f, { x: f.hx, y: f.hy, state: 'dead', at: 9 });
    }
    if (again) {
      S.fallen = S.byName.get(m.fallen.name);
      S.waves = [];
      S.hp = S.shown = 0.05;
      S.power = false;
    } else if (S.phase !== 'lobby') reset();
    S.title = m.title ?? S.title;
    S.cry = m.cry > 0;
    S.seconds = m.cry || 0;
    S.crowd = m.players.length > 90;
    for (const p of places) {
      const f = S.byName.get(p.name);
      if (!f) addFighter(p);
      else if (p.avatar && p.avatar !== f.avatar) dress(f, p);
    }
    S.places = places.map((p) => S.byName.get(p.name));
    S.fighters = m.players.map((p) => S.byName.get(p.name));
    /* Their best picture, for the end. */
    S.fighters[0].portrait = m.players[0].avatar;
    go(again ? 'rematch' : 'intro');
    homes();
    if (!again)
      for (const f of S.fighters) {
        f.x = f.hx - 60 - f.seed * 13;
        f.y = f.hy;
      }
    S.length = Math.max(3, m.seconds - (again ? REMATCH : INTRO));
    S.waves = plan(hash(`${round}|${places.map((p) => p.name).join('|')}`));
    if (again) {
      Sound.music('');
      Sound.sacrifice();
    }
  }
  if (m.phase === 'won' || m.phase === 'lost') reachDuel();
  if (m.phase === 'won' && S.phase === 'duel') finish(String(m.text ?? '').slice(0, 80));
  if (m.phase === 'lost' && S.phase === 'duel') {
    go('lose');
    Sound.music('');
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
  // Not `now`: the browser may call well after the time it says, and the wait would come out short.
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
  // A frame that is not asked for costs nothing, so the wait goes before asking; it ends a little early, not to miss the screen's own.
  if (PAUSE) setTimeout(() => requestAnimationFrame(loop), Math.max(0, PAUSE - (performance.now() - began) - 4));
  else requestAnimationFrame(loop);
};
/** Who the demo is of, when the panel or the overlay says it in the address. The picture can only be one of Twitch. */
const demoStreamer = () => {
  const name = params.get('streamer')?.slice(0, 25),
    avatar = params.get('avatar');
  return name ? { name, avatar: avatar?.startsWith('https://static-cdn.jtvnw.net/') ? avatar : undefined } : null;
};
/** Opened by itself, or in the picker of the panel: a fight of made-up people, again and again. */
const demo = async () => {
  const { demoPlayers } = await import('./demo.js');
  meet(demoStreamer());
  const people = clamp(Number(params.get('demo')) || 24, 1, 500);
  for (;;) {
    receive({
      phase: 'fight',
      title: '',
      players: demoPlayers(people),
      round: String(Math.random()),
      seconds: 26,
      cry: 0,
      volume: Number(params.get('volume')) || 0,
    });
    await new Promise((done) => setTimeout(done, 46_000));
  }
};

/** Starts the page of a battle: with `demo` in its address, or opened by itself, it plays alone; otherwise it does what its parent says. */
export const startBattle = async (boss) => {
  B = boss;
  on(back, () => B.background());
  clearSky();
  await document.fonts.load('20px Pixel', 'Añ').catch(() => undefined);
  const alone = parent === window || params.has('demo');
  addEventListener('message', (e) => {
    if (parent === window || e.source !== parent || e.data?.type !== 'RUNGE_BATTLE') return;
    // The panel only changes the language and the volume of a demo.
    receive(alone ? { lang: e.data.lang, volume: e.data.volume } : e.data);
  });
  last = performance.now();
  requestAnimationFrame(loop);
  if (alone) await demo();
  else tell({ type: 'RUNGE_BATTLE_READY', v: 1 });
};
