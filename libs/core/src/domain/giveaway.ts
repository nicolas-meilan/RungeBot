import type { UserRole } from '../actions/userRoles';

/** A user-facing error about giveaways: the panel shows its message. */
export class GiveawayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GiveawayError';
  }
}

/** Recognized by name, so it works across module instances (tests reset modules). */
export const isGiveawayError = (error: unknown): error is GiveawayError => error instanceof Error && error.name === 'GiveawayError';

export type GiveawayLanguage = 'es' | 'en';

/** Chat vs chat, the battle of the website without a boss: its defeat is told otherwise, and its rematch begins by itself. */
export const VERSUS_BATTLE_ID = 'versus';
/** From that defeat to its rematch: the page shows the soul of who did not write. */
export const VERSUS_REMATCH_SECONDS = 8;

/**
 * `open` and `closed` are the sign-up; `fight` ends in `cry` (the finalist has to write) or in `won`; `lost` waits for a
 * rematch or for its end.
 */
export type GiveawayPhase = 'open' | 'closed' | 'fight' | 'cry' | 'won' | 'lost';

export const MAX_GIVEAWAY_PRIZE_LENGTH = 100;
export const MAX_GIVEAWAY_COMMAND_LENGTH = 25;
export const MAX_GIVEAWAY_CRY_LENGTH = 200;
/** Enough for any chat, and it keeps the draw quick. */
export const MAX_GIVEAWAY_PEOPLE = 20_000;
/** With fewer there is no giveaway: nothing to draw. */
export const MIN_GIVEAWAY_PEOPLE = 2;
/** The times the finalist may have to write; 0: they do not have to. */
export const GIVEAWAY_CRY_SECONDS: readonly number[] = [0, 30, 45, 60];
/** How long a fight may last until one is left; the battle cry comes after it. */
export const MIN_GIVEAWAY_SECONDS = 60;
export const MAX_GIVEAWAY_SECONDS = 600;

/** Whoever joined, as Twitch identifies them. */
export interface GiveawayPerson {
  twitchId: string;
  name: string;
  /** The chat color, #rrggbb. */
  color: string | null;
}

export interface GiveawayEntry extends GiveawayPerson {
  id: number;
  avatarUrl: string | null;
}

export interface GiveawayBattle {
  id: string;
  url: string;
}

export interface GiveawaySettings {
  prize: string;
  /** What people write to join, without ! */
  command: string;
  /** As the ones of a command. */
  allowedRoles: UserRole[];
  language: GiveawayLanguage;
  /** Null: it goes only in the chat. */
  battle: GiveawayBattle | null;
  crySeconds: number;
  /** How long the fight lasts until one is left. */
  durationSeconds: number;
}

export interface Giveaway extends GiveawaySettings {
  /** Another one may get it once this one is deleted: with `createdAt` it is told apart. */
  id: number;
  createdAt: number;
  phase: GiveawayPhase;
  /** When the phase began (ms). */
  phaseAt: number;
  /** When the last fight began (ms); 0 before the first. */
  foughtAt: number;
  /** The fights so far: more than one means a rematch. */
  round: number;
  /** How long the last fight lasts: a rematch, or one without a battle, is shorter than the settings say. */
  fightSeconds: number;
  /** Drawn when the fight begins, so nobody should be told before it is over. */
  finalist: GiveawayEntry | null;
  /** Who did not write in the fight before this one. */
  fallen: GiveawayEntry | null;
  cry: string | null;
}

export interface PastGiveaway {
  id: number;
  prize: string;
  /** Null when the boss won, or when it was cancelled. */
  winner: string | null;
  /** Cancelled after the draw. */
  cancelled: boolean;
  people: number;
  endedAt: number;
}
