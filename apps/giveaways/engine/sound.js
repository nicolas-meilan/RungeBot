/* The sounds and the music, composed here and played by the browser: no audio files and no noise, only notes. */
export const Sound = (() => {
  const LOOKAHEAD = 0.15;
  /** How loud everything is, after the limiter: before it, the limiter would take most of it back. */
  const LOUDNESS = 1.5;
  let ctx,
    out,
    bus,
    timer,
    mode = '',
    root = 45,
    beat = 0,
    next = 0,
    tension = 0,
    silent = false;
  const hz = (n) => 440 * 2 ** ((n - 69) / 12);
  const volume = (v) => {
    if (!v && !ctx) return;
    if (!ctx) {
      ctx = new AudioContext();
      out = ctx.createGain();
      const limit = ctx.createDynamicsCompressor();
      out.connect(limit);
      const loud = ctx.createGain();
      loud.gain.value = LOUDNESS;
      limit.connect(loud);
      loud.connect(ctx.destination);
      bus = ctx.createGain();
      bus.connect(out);
      next = ctx.currentTime + 0.05;
    }
    void ctx.resume?.().catch(() => undefined);
    out.gain.value = v;
  };
  /** One note: from f0 to f1, with a soft start when `attack` is given, and its highs cut at `cut`. Those of the music go through their own bus, which fades. */
  const note = (f0, f1, dur, { type = 'square', gain = 0.1, at = 0, attack = 0.004, cut = 0, to = out } = {}) => {
    if (!ctx || silent || !out.gain.value) return;
    const t = Math.max(ctx.currentTime, at),
      o = ctx.createOscillator(),
      g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    if (cut) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cut;
      o.connect(f);
      f.connect(g);
    } else o.connect(g);
    g.connect(to);
    o.start(t);
    o.stop(t + dur + 0.02);
  };
  const play = (n, dur, options) => note(hz(n), hz(n), dur, { to: bus, ...options });
  const drum = (from, to, dur, gain, at) => note(from, to, dur, { type: 'sine', gain, at, to: bus });

  /** Each song writes one step (a sixteenth) and says how long it lasts. */
  const SONGS = {
    fight(i, at) {
      const chord = [0, 0, -4, -2][(i >> 4) % 4],
        bass = [0, 0, 12, 0, 0, 12, 0, 10][i % 8];
      play(root + chord + bass - 12, 0.13, { type: 'sawtooth', gain: 0.09, cut: 1400, at });
      if (i % 4 === 0) drum(150, 40, 0.14, 0.4, at);
      if (i % 8 === 4) note(330, 120, 0.09, { type: 'triangle', gain: 0.16, at, to: bus });
      const lead = [12, null, 15, null, 19, 18, null, 15, 12, null, 10, 12, null, 15, null, 14][i % 16];
      if (lead !== null && (i >> 5) % 2) play(root + chord + lead + 12, 0.16, { gain: 0.035, cut: 3200, at });
      return 60 / 148 / 4;
    },
    /** While the finalist has to write: a heartbeat, two notes that rub, and a climb that speeds up as the time runs out. */
    duel(i, at) {
      const k = tension,
        bar = i >> 4;
      if (i % 8 === 0) drum(74, 38, 0.24, 0.6, at);
      if (i % 8 === 2) drum(64, 34, 0.2, 0.36, at);
      if (i % 2 === 0)
        play(root + [0, 0, 1, 0, 0, 0, 1, 3][(i >> 1) % 8] + (k > 0.6 ? 12 : 0), 0.15, {
          type: 'sawtooth',
          gain: 0.05 + k * 0.035,
          cut: 500 + k * 1500,
          at,
        });
      if (i % 16 === 0) {
        const top = root + 24 + Math.min(12, bar);
        for (const n of [top, top + 1 - (bar % 2) * 2])
          play(n, 1.9, { type: 'sawtooth', gain: 0.016 + k * 0.014, cut: 900 + k * 1200, attack: 0.7, at });
      }
      if (k > 0.45 && i % 4 === 0) play(root + 36 + (i % 8 ? 1 : 0), 0.07, { type: 'triangle', gain: 0.05 + k * 0.05, at });
      return 60 / (88 + k * 64) / 4;
    },
    /** After the defeat, until the rematch: a slow music box over long chords. */
    sad(i, at) {
      const bar = (i >> 4) % 8,
        step = i % 16,
        chord = [
          [0, 3, 7],
          [-4, 0, 3],
          [-9, -5, 3],
          [-5, -1, 2],
          [0, 3, 7],
          [-7, -4, 0],
          [-5, -1, 2],
          [0, 3, 7],
        ][bar];
      if (step === 0) for (const n of chord) play(root + 12 + n, 3.4, { type: 'triangle', gain: 0.06, attack: 0.5, cut: 900, at });
      if (step === 0) play(root + chord[0] - (chord[0] < -4 ? 0 : 12), 3.2, { type: 'sine', gain: 0.17, attack: 0.08, at });
      if (step % 4 === 2) play(root + 24 + chord[(step >> 2) % 3], 1.1, { type: 'sine', gain: 0.05, at });
      const tune = [
        [0, 15, 6],
        [8, 14, 4],
        [12, 12, 4],
        [16, 15, 8],
        [28, 12, 4],
        [32, 19, 8],
        [42, 15, 6],
        [48, 14, 12],
        [64, 15, 6],
        [72, 14, 4],
        [76, 12, 4],
        [80, 17, 8],
        [90, 15, 6],
        [96, 14, 6],
        [104, 11, 6],
        [112, 12, 14],
      ].find(([when]) => when === i % 128);
      if (tune) {
        play(root + 24 + tune[1], tune[2] * 0.26 + 0.6, { type: 'sine', gain: 0.14, at });
        play(root + 36 + tune[1], tune[2] * 0.12 + 0.3, { type: 'sine', gain: 0.03, at });
      }
      return 60 / 62 / 4;
    },
  };
  const pump = () => {
    if (!ctx || !mode) return;
    if (next < ctx.currentTime - 0.3) next = ctx.currentTime;
    while (next < ctx.currentTime + LOOKAHEAD) next += SONGS[mode](beat++, next);
  };
  /** Changes the music; what was still sounding fades. */
  const music = (name, base = root) => {
    if (ctx) {
      const old = bus,
        t = ctx.currentTime;
      old.gain.setValueAtTime(1, t);
      old.gain.linearRampToValueAtTime(0, t + 0.5);
      setTimeout(() => old.disconnect(), 700);
      bus = ctx.createGain();
      bus.connect(out);
      next = t + (name ? 0.1 : 0);
    }
    mode = name;
    root = base;
    beat = 0;
    tension = 0;
    clearInterval(timer);
    if (name) timer = setInterval(pump, 50);
  };
  const now = () => (ctx ? ctx.currentTime : 0),
    run = (notes, gap, dur, options) => notes.forEach((n, i) => note(hz(root + n), hz(root + n), dur, { ...options, at: now() + i * gap }));
  return {
    volume,
    /** While it is on nothing new sounds: the page goes through some time at once. */
    quiet: (on) => {
      silent = on;
    },
    music,
    /** How close the end of the time to write is, from 0 to 1. */
    tension: (k) => {
      tension = k;
    },
    hit: () => note(300 + Math.random() * 300, 120, 0.06, { gain: 0.03, cut: 2400 }),
    roar: () => {
      note(150, 45, 1.1, { type: 'sawtooth', gain: 0.3, cut: 700, attack: 0.05 });
      note(97, 38, 1.2, { type: 'sawtooth', gain: 0.24, cut: 500, attack: 0.05 });
      note(103, 41, 1.2, { gain: 0.1, cut: 600, attack: 0.05 });
    },
    boom: () => {
      note(120, 28, 0.6, { type: 'sine', gain: 0.65 });
      note(210, 40, 0.3, { type: 'triangle', gain: 0.25 });
    },
    fall: () => note(520, 90, 0.35, { gain: 0.05, cut: 2400 }),
    join: () => note(520, 780, 0.09, { gain: 0.05, cut: 3000 }),
    slash: () => {
      note(2100, 260, 0.32, { type: 'triangle', gain: 0.3 });
      note(1400, 180, 0.38, { type: 'sawtooth', gain: 0.1, cut: 3000 });
    },
    shout: () => run([24, 28, 31, 36], 0.05, 0.5, { gain: 0.05, cut: 3500 }),
    sacrifice: () => run([24, 27, 31, 36, 39], 0.62, 1.5, { type: 'sine', gain: 0.13, attack: 0.03 }),
    awaken: () => {
      run([24, 28, 31, 36, 40, 43, 48], 0.07, 0.9, { gain: 0.05, cut: 4000 });
      note(80, 160, 1.2, { type: 'sawtooth', gain: 0.2, cut: 900 });
    },
    win: () => {
      const t = now() + 0.1;
      for (const [a, n, d] of [
        [0, 60, 0.18],
        [0.18, 60, 0.18],
        [0.36, 60, 0.18],
        [0.54, 60, 0.45],
        [1, 56, 0.4],
        [1.4, 58, 0.4],
        [1.8, 60, 0.3],
        [2.15, 58, 0.15],
        [2.3, 60, 1.3],
      ])
        for (const [o, g] of [
          [12, 0.09],
          [7, 0.05],
          [0, 0.07],
        ])
          note(hz(n + o), hz(n + o), d * 1.2, { gain: g, cut: 4000, at: t + a });
    },
  };
})();
