import { randomInt } from 'crypto';
import { normalizeAllowedRoles } from '../actions/userRoles';
import { MUSIC_COMMAND, MUSIC_SHORTCUT_NAMES } from '../configuration/musicCommands';
import { stripCommandPrefix } from '../configuration/commandPrefix';
import {
  GIVEAWAY_CRY_SECONDS, GiveawayError, MAX_GIVEAWAY_COMMAND_LENGTH, MAX_GIVEAWAY_CRY_LENGTH, MAX_GIVEAWAY_PEOPLE, MAX_GIVEAWAY_PRIZE_LENGTH, MAX_GIVEAWAY_SECONDS, MIN_GIVEAWAY_PEOPLE, MIN_GIVEAWAY_SECONDS, VERSUS_BATTLE_ID, VERSUS_REMATCH_SECONDS,
  type Giveaway, type GiveawayEntry, type GiveawayPerson, type GiveawayPhase, type GiveawaySettings, type PastGiveaway,
} from '../domain/giveaway';
import { isChatName } from '../domain/names';
import type { ChatCommandRepository, GiveawayRepository } from '../domain/ports';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { isBuiltinChatCommandAlias } from './commands';

/** Everybody already saw the long one. */
const REMATCH_SECONDS = MIN_GIVEAWAY_SECONDS;
/** When one person is left for the rematch there is nobody to fight: only what the page shows before asking them to write. */
const LONE_REMATCH_SECONDS = 11;
/** Without a battle on the screen nobody has anything to look at. */
const CHAT_FIGHT_SECONDS = 5;
/** From the duel to the victory when nobody has to write: the page needs it (FINAL_BLOW_SECONDS of the contracts). */
const FINAL_BLOW_SECONDS = 8;
/** The message of the finalist may be on its way when their time ends. */
const CRY_GRACE_SECONDS = 1;
const PAST_GIVEAWAYS = 20;

const JOINING: readonly GiveawayPhase[] = ['open', 'closed'];
const DRAWN: readonly GiveawayPhase[] = ['fight', 'cry'];

const oneLine = (text: string): string => sanitizeChatMessageText(text).replace(/\s+/g, ' ').trim();

/** When the phase ends by itself (ms); undefined when somebody has to do something. */
export const giveawayPhaseEnd = ({ phase, phaseAt, fightSeconds, crySeconds, battle }: Giveaway): number | undefined => {
  if (phase === 'fight') return phaseAt + (fightSeconds + (crySeconds || !battle ? 0 : FINAL_BLOW_SECONDS)) * 1000;
  if (phase === 'cry') return phaseAt + (crySeconds + CRY_GRACE_SECONDS) * 1000;
  // With nobody left for a rematch there is nothing to move: who asks has to check it.
  if (phase === 'lost' && battle?.id === VERSUS_BATTLE_ID) return phaseAt + VERSUS_REMATCH_SECONDS * 1000;
  return undefined;
};

/** Giveaways: people join with a command, fight a boss, and the last one standing wins. The server draws, the overlay only shows it. */
export interface GiveawayService {
  getCurrent: (channelId: number) => Promise<Giveaway | undefined>;
  getLastSettings: (channelId: number) => Promise<GiveawaySettings | undefined>;
  getPast: (channelId: number) => Promise<PastGiveaway[]>;
  countPeople: (giveaway: Giveaway) => Promise<number>;
  /** The newest first. */
  getLastPeople: (giveaway: Giveaway, limit: number) => Promise<GiveawayEntry[]>;
  /** The finalist first, and then from the last one to fall to the first. */
  getFighters: (giveaway: Giveaway, limit: number) => Promise<GiveawayEntry[]>;
  /** Fails while another goes on, or when the command is one of the channel, of the music, or of the bot. One that was won is finished. */
  open: (channelId: number, settings: GiveawaySettings) => Promise<Giveaway>;
  /** After a victory: another prize, with the same settings and the same people. */
  again: (channelId: number, prize: string) => Promise<Giveaway>;
  /** False when they cannot join: they are in, or it is not open. */
  join: (channelId: number, person: GiveawayPerson) => Promise<boolean>;
  /** Gives the giveaway and the name of who is no longer in it. */
  removePerson: (channelId: number, entryId: number) => Promise<{ giveaway: Giveaway; name: string }>;
  setOpen: (channelId: number, open: boolean) => Promise<void>;
  /** Draws, and begins the fight. After a defeat it is the rematch, without the one who did not write. */
  fight: (channelId: number) => Promise<void>;
  /** What the finalist wrote. False when nobody waits for it any more. */
  cry: (channelId: number, text: string) => Promise<boolean>;
  /** The streamer decides for the finalist: they are here, or they are not. */
  decide: (channelId: number, wins: boolean) => Promise<void>;
  /** Leaves one that ended, with or without a winner. */
  finish: (channelId: number) => Promise<void>;
  /** Leaves one that has no winner yet, and gives it. One that was already drawn stays among the previous ones, so nobody can draw again unseen. */
  cancel: (channelId: number) => Promise<Giveaway>;
  /** Moves on a phase whose time ended: in chat vs chat, also a defeat, to its rematch. False when there was nothing to move. */
  advance: (channelId: number) => Promise<boolean>;
  /** After a restart: who had to write could not be heard meanwhile, so their time starts again. */
  restartCry: (channelId: number) => Promise<void>;
}

export const createGiveawayService = (
  { giveaways, chatCommands }: { giveaways: GiveawayRepository; chatCommands: Pick<ChatCommandRepository, 'getChatCommand'> },
  { now = Date.now, random = (max: number) => randomInt(max) }: { now?: () => number; random?: (max: number) => number } = {},
): GiveawayService => {
  const normalizePrize = (raw: string): string => {
    const prize = oneLine(raw);
    if (!prize) throw new GiveawayError('Write what the giveaway is for.');
    if (prize.length > MAX_GIVEAWAY_PRIZE_LENGTH) throw new GiveawayError(`The prize has at most ${MAX_GIVEAWAY_PRIZE_LENGTH} characters.`);
    return prize;
  };

  /** The command people join with, by the rule of the commands and with a name nobody uses. */
  const normalizeCommand = (channelId: number, raw: string): string => {
    const command = stripCommandPrefix(raw.trim().toLowerCase());
    if (!isChatName(command)) throw new GiveawayError('The command to join only has letters without accents, numbers, and underscores.');
    if (command.length > MAX_GIVEAWAY_COMMAND_LENGTH) throw new GiveawayError(`The command to join has at most ${MAX_GIVEAWAY_COMMAND_LENGTH} characters.`);
    if (isBuiltinChatCommandAlias(command)) throw new GiveawayError(`!${command} is a command of the bot. Use another name to join.`);
    // Taken even while the music is off: turning it on in the middle of the giveaway would take the name away.
    if (command === stripCommandPrefix(MUSIC_COMMAND) || (MUSIC_SHORTCUT_NAMES as readonly string[]).includes(command)) {
      throw new GiveawayError(`!${command} is a music command. Use another name to join.`);
    }
    if (chatCommands.getChatCommand(channelId, command)) throw new GiveawayError(`!${command} is already a command of the channel. Use another name to join.`);
    return command;
  };

  const requireCurrent = async (channelId: number, phases: readonly GiveawayPhase[]): Promise<Giveaway> => {
    const current = await giveaways.getCurrent(channelId);
    if (!current) throw new GiveawayError('There is no giveaway.');
    if (!phases.includes(current.phase)) throw new GiveawayError('The giveaway already moved on.');
    return current;
  };

  const requireChange = (changed: boolean): void => {
    if (!changed) throw new GiveawayError('The giveaway already moved on.');
  };

  /** All of them in a random order (Fisher-Yates): who wins, and when each one falls. */
  const shuffle = (ids: number[]): number[] => {
    const order = [...ids];
    for (let i = order.length - 1; i > 0; i--) {
      const other = random(i + 1);
      [order[i], order[other]] = [order[other], order[i]];
    }
    return order;
  };

  const fight = async (channelId: number): Promise<void> => {
    const current = await requireCurrent(channelId, [...JOINING, 'lost']);
    const { id, phase, finalist, battle, durationSeconds } = current;
    requireChange(await giveaways.startFight(id, [phase], (everybody) => {
      const people = everybody.filter((person) => phase !== 'lost' || person !== finalist?.id);
      if (!people.length && phase === 'lost') throw new GiveawayError('Nobody is left for a rematch.');
      if (phase !== 'lost' && people.length < MIN_GIVEAWAY_PEOPLE) throw new GiveawayError('A giveaway needs at least 2 people.');
      const rematch = people.length === 1 ? LONE_REMATCH_SECONDS : REMATCH_SECONDS;
      const seconds = !battle ? CHAT_FIGHT_SECONDS : phase === 'lost' ? rematch : durationSeconds;
      return { order: shuffle(people), seconds };
    }, now()));
  };

  return {
    getCurrent: (channelId) => giveaways.getCurrent(channelId),
    getLastSettings: (channelId) => giveaways.getLastSettings(channelId),
    getPast: (channelId) => giveaways.getPast(channelId, PAST_GIVEAWAYS),
    countPeople: ({ id }) => giveaways.countPeople(id),
    getLastPeople: ({ id }, limit) => giveaways.getLastPeople(id, limit),
    getFighters: ({ id }, limit) => giveaways.getFighters(id, limit),
    open: async (channelId, settings) => {
      const current = await giveaways.getCurrent(channelId);
      if (current && current.phase !== 'won') throw new GiveawayError('Another giveaway goes on. Finish it first.');
      const prize = normalizePrize(settings.prize);
      const command = normalizeCommand(channelId, settings.command);
      const allowedRoles = normalizeAllowedRoles(settings.allowedRoles);
      if (!GIVEAWAY_CRY_SECONDS.includes(settings.crySeconds)) throw new GiveawayError('That time to write is not valid.');
      if (!Number.isInteger(settings.durationSeconds) || settings.durationSeconds < MIN_GIVEAWAY_SECONDS || settings.durationSeconds > MAX_GIVEAWAY_SECONDS) {
        throw new GiveawayError(`The fight lasts from ${MIN_GIVEAWAY_SECONDS / 60} to ${MAX_GIVEAWAY_SECONDS / 60} minutes.`);
      }
      if (current) requireChange(await giveaways.finish(current.id, ['won'], now()));
      return giveaways.create(channelId, { ...settings, prize, command, allowedRoles }, now());
    },
    again: async (channelId, rawPrize) => {
      const { id, command, allowedRoles, language, battle, crySeconds, durationSeconds } = await requireCurrent(channelId, ['won']);
      const prize = normalizePrize(rawPrize);
      requireChange(await giveaways.finish(id, ['won'], now()));
      return giveaways.create(channelId, { prize, command, allowedRoles, language, battle, crySeconds, durationSeconds }, now(), { copyFrom: id });
    },
    join: async (channelId, person) => {
      const current = await giveaways.getCurrent(channelId);
      if (current?.phase !== 'open' || await giveaways.countPeople(current.id) >= MAX_GIVEAWAY_PEOPLE) return false;
      return giveaways.addPerson(current.id, person, now());
    },
    removePerson: async (channelId, entryId) => {
      const giveaway = await requireCurrent(channelId, JOINING);
      const name = await giveaways.removePerson(giveaway.id, entryId);
      if (name === undefined) throw new GiveawayError('That person is no longer in the giveaway.');
      return { giveaway, name };
    },
    setOpen: async (channelId, open) => {
      const { id } = await requireCurrent(channelId, JOINING);
      requireChange(await giveaways.setPhase(id, JOINING, open ? 'open' : 'closed', now()));
    },
    fight,
    cry: async (channelId, raw) => {
      const current = await giveaways.getCurrent(channelId);
      if (current?.phase !== 'cry') return false;
      return giveaways.setPhase(current.id, ['cry'], 'won', now(), { cry: [...oneLine(raw)].slice(0, MAX_GIVEAWAY_CRY_LENGTH).join('') });
    },
    decide: async (channelId, wins) => {
      const { id } = await requireCurrent(channelId, ['cry']);
      requireChange(await giveaways.setPhase(id, ['cry'], wins ? 'won' : 'lost', now()));
    },
    finish: async (channelId) => {
      const { id } = await requireCurrent(channelId, ['won', 'lost']);
      requireChange(await giveaways.finish(id, ['won', 'lost'], now()));
    },
    cancel: async (channelId) => {
      const current = await requireCurrent(channelId, [...JOINING, ...DRAWN]);
      requireChange(DRAWN.includes(current.phase)
        ? await giveaways.finish(current.id, DRAWN, now())
        : await giveaways.remove(current.id, JOINING));
      return current;
    },
    advance: async (channelId) => {
      const current = await giveaways.getCurrent(channelId);
      const end = current && giveawayPhaseEnd(current);
      if (!current || end === undefined || now() < end) return false;
      if (current.phase === 'lost') {
        // The one who did not write still counts: a rematch needs somebody else.
        if (await giveaways.countPeople(current.id) < 2) return false;
        await fight(channelId);
        return true;
      }
      if (current.phase === 'cry') return giveaways.setPhase(current.id, ['cry'], 'lost', now());
      return giveaways.setPhase(current.id, ['fight'], current.crySeconds ? 'cry' : 'won', now());
    },
    restartCry: async (channelId) => {
      const current = await giveaways.getCurrent(channelId);
      if (current?.phase === 'cry') await giveaways.setPhase(current.id, ['cry'], 'cry', now());
    },
  };
};
