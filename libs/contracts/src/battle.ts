/*
 * The battles of the giveaways: web pages of rungebot.app that show a fight whose result the server already drew, and the
 * messages the overlay and the panel send them. No Zod here: the overlay page imports this file. The pages are in
 * apps/giveaways, and the contract is explained in docs/ROADMAP-J.md: a page already published has to keep working.
 */

/** The version of the messages. A battle of the catalog that asks for another is not offered. */
export const BATTLE_CONTRACT = 1;
/** Where the battles live: nothing is loaded from, or sent to, another place. */
export const BATTLE_ORIGIN = 'https://rungebot.app';
/** Chat vs chat: the panel words its defeat otherwise. The core has its own copy, which a test keeps equal. */
export const VERSUS_BATTLE_ID = 'versus';
/** The people a page is given at most; the finalist is always one of them. */
export const MAX_BATTLE_PLAYERS = 500;
/** The last people who joined, which is all a page shows during the sign-up. */
export const MAX_LOBBY_PLAYERS = 24;

/** Seconds from the duel to the victory when nobody has to write. */
export const FINAL_BLOW_SECONDS = 8;
/** Seconds from the battle cry to the victory. */
export const CRY_BLOW_SECONDS = 5;
/** Seconds the victory stays on the screen before the page says it is done. */
export const VICTORY_SECONDS = 11;

/** What a page posts. */
export const BATTLE_READY = 'RUNGE_BATTLE_READY';
export const BATTLE_DONE = 'RUNGE_BATTLE_DONE';

export type BattleLanguage = 'es' | 'en';

export interface BattlePlayer {
  name: string;
  /** The chat color, #rrggbb. */
  color?: string;
  /** The address of the Twitch avatar. Without one the page draws a face. */
  avatar?: string;
}

/** The owner of the channel. Every battle gets it, and only the ones that need it show it. */
export interface BattleStreamer {
  name: string;
  /** The address of the Twitch avatar. */
  avatar?: string;
}

/** What a page has to show, whole every time. */
export interface BattleStage {
  /** Another for each fight: a rematch is a new round. */
  round: string;
  url: string;
  lang: BattleLanguage;
  /** `fight` goes on while the finalist has to write. */
  phase: 'lobby' | 'fight' | 'won' | 'lost';
  title: string;
  command: string;
  /** Missing when Twitch did not say who it is. */
  streamer?: BattleStreamer;
  /** How many people there are; `players` may have less. */
  count: number;
  /** In a fight, the first one is the finalist and the last one falls first. */
  players: BattlePlayer[];
  /** Until the duel. */
  seconds: number;
  /** What the finalist has to write, 0 when they do not have to. */
  cry: number;
  /** Seconds since the fight began. */
  elapsed: number;
  /** Who did not write in the last fight: this one is the rematch. */
  fallen?: BattlePlayer;
  /** The battle cry. */
  text?: string;
}

/** What the server sends to the overlays of the alerts of a channel. */
export type GiveawayOverlayMessage =
  /** Null: there is nothing to show (any more). */
  | { type: 'GIVEAWAY_STATE'; stage: BattleStage | null }
  /** A fight of made-up people, once. */
  | { type: 'GIVEAWAY_TEST'; url: string; lang: BattleLanguage; streamer?: BattleStreamer };

/** What an overlay sends when it connects, to get the state. */
export const GIVEAWAY_READY = 'GIVEAWAY_READY';

/** The volume of the pages, and the one they go down to while an alert sounds. */
export const BATTLE_VOLUME = 60;
export const BATTLE_LOW_VOLUME = 12;

/** Whether an address is one of the battles of the website. */
export const isBattleUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.origin === BATTLE_ORIGIN && !url.username && !url.password && url.pathname.startsWith('/giveaways/') && url.href === value;
  } catch {
    return false;
  }
};

/** The address where a battle plays by itself, with made-up people. */
export const battleDemoUrl = (url: string, lang: BattleLanguage, volume = 0, streamer?: BattleStreamer): string => {
  const demo = new URL(url);
  demo.search = new URLSearchParams({
    demo: '24', lang, volume: String(volume), ...(streamer ? { streamer: streamer.name } : {}), ...(streamer?.avatar ? { avatar: streamer.avatar } : {}),
  }).toString();
  return demo.href;
};

/**
 * Brings a page to the state, one message at a time: a page that opens in the middle of a fight first gets the fight, and
 * then how it ended. `post` sends to the page; call `ready` when it says it is.
 */
export const createBattleDriver = (post: (message: Record<string, unknown>) => void, now: () => number = Date.now) => {
  let ready = false;
  let volume = 0;
  let stage: BattleStage | undefined;
  let receivedAt = 0;
  /** What the page already has. */
  let shown: { round: string; phase: BattleStage['phase'] } | undefined;

  const send = (message: Record<string, unknown>): void => post({ type: 'RUNGE_BATTLE', v: BATTLE_CONTRACT, volume, ...message });

  const flush = (): void => {
    if (!ready || !stage) return;
    const { round, phase, lang, title, command, count, players, seconds, cry, fallen, text } = stage;
    const streamer = stage.streamer ? { streamer: stage.streamer } : {};
    if (phase === 'lobby') {
      send({ phase, lang, title, command, count, players, ...streamer });
    } else {
      if (shown?.round !== round || shown.phase === 'lobby') {
        const elapsed = Math.min(stage.elapsed + (now() - receivedAt) / 1000, seconds + cry);
        send({ phase: 'fight', round, lang, title, count, players, seconds, cry, elapsed: elapsed < 1 ? 0 : elapsed, ...streamer, ...(fallen ? { fallen } : {}) });
        shown = { round, phase: 'fight' };
      }
      if (phase !== shown.phase) send(phase === 'won' ? { phase, lang, text: text ?? '' } : { phase, lang });
    }
    shown = { round, phase };
  };

  return {
    ready: (): void => {
      ready = true;
      shown = undefined;
      flush();
    },
    show: (next: BattleStage): void => {
      stage = next;
      receivedAt = now();
      flush();
    },
    setVolume: (next: number): void => {
      if (next === volume) return;
      volume = next;
      if (ready) send({});
    },
    end: (): void => {
      if (ready) send({ phase: 'end' });
    },
  };
};
