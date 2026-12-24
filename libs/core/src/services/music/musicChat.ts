import { ACTION_NOT_ALLOWED, describeAllowedRoles, isBroadcasterUser, userHasAccess, type AllowedRoles } from '../../actions/userRoles';
import {
  MUSIC_COMMAND, MUSIC_COMMAND_DESCRIPTIONS, MUSIC_COMMAND_USAGE, MUSIC_SHORTCUT_NAMES, MUSIC_SHORTCUTS, parseMusicCommand, type MusicCommandName,
} from '../../configuration/musicCommands';
import type { ChannelContext } from '../../domain/channel';
import type { ChatPort, ChatUser } from '../../domain/chat';
import { isMusicError, MusicError, type MusicQueueItem, type MusicSong } from '../../domain/music';
import { truncateChatText } from '../../utils/chatMessage';
import logger from '../../utils/logger';
import { startMusicCooldown } from '../commandCooldowns';
import { songUrl } from './providers';

/** How many songs !songs list and !songs playlist name. */
const LISTED_SONGS = 5;
const MAX_TITLE_LENGTH = 70;

export const quoteSong = ({ title }: Pick<MusicSong, 'title'>): string => `"${truncateChatText(title, MAX_TITLE_LENGTH)}"`;

type MusicCommandParams = { channel: ChannelContext; user: ChatUser; argument: string };

const describe = (item: MusicQueueItem): string => (
  `${quoteSong(item)}${item.artist ? ` by ${truncateChatText(item.artist, 40)}` : ''}`
  + `${item.requester ? `, requested by ${item.requester.name}` : ''} ${songUrl(item)}`
);

const listSongs = (title: string, songs: MusicSong[], total = songs.length): string => {
  const listed = songs.slice(0, LISTED_SONGS).map((song, index) => `${index + 1}. ${quoteSong(song)}`).join(' | ');
  return `${title}: ${listed}${total > LISTED_SONGS ? ` | and ${total - LISTED_SONGS} more` : ''}`;
};

/** The waiting song with that number, as !songs list numbers them. */
const waitingSong = async ({ channel, argument }: MusicCommandParams): Promise<MusicQueueItem> => {
  const position = Number(argument);
  if (!/^\d+$/.test(argument) || position < 1) throw new MusicError(`Write the number of the song: see ${MUSIC_COMMAND} list.`);
  const item = (await channel.services.music.getQueue(channel.id))[position];
  if (!item) throw new MusicError(`There is no song ${position} waiting.`);
  return item;
};

const HANDLERS: Record<MusicCommandName, (params: MusicCommandParams) => Promise<string>> = {
  request: async ({ channel, user, argument }) => {
    const { exemptRoles } = await channel.services.music.getSettings(channel.id);
    const unlimited = userHasAccess(user, exemptRoles, channel);
    const name = user.displayName || user.username;
    const { item, position } = await channel.services.music.request(
      channel.id, argument, { twitchId: user.id || user.username, name }, { limit: unlimited ? 'queue' : 'user' },
    );
    if (position > 0) return `@${name} ${quoteSong(item)} was added at position ${position}.`;
    const { paused } = await channel.services.music.getSettings(channel.id);
    return `@${name} ${quoteSong(item)} ${paused ? 'plays when the music goes on: it is paused.' : 'plays now.'}`;
  },
  current: async ({ channel }) => {
    const [current] = await channel.services.music.getQueue(channel.id);
    return current ? `Now playing: ${describe(current)}` : 'No song is playing.';
  },
  next: async ({ channel }) => {
    const [, next] = await channel.services.music.getQueue(channel.id);
    return next ? `Next song: ${describe(next)}` : 'No song is waiting.';
  },
  list: async ({ channel }) => {
    const waiting = (await channel.services.music.getQueue(channel.id)).slice(1);
    return waiting.length ? listSongs('Waiting', waiting) : 'No song is waiting.';
  },
  playlist: async ({ channel }) => {
    const playlist = await channel.services.music.getPlaylist(channel.id);
    return playlist.length ? listSongs('Playlist', playlist) : 'The playlist is empty.';
  },
  skip: async ({ channel }) => {
    const skipped = await channel.services.music.skip(channel.id);
    return skipped ? `${quoteSong(skipped)} was skipped.` : 'No song is playing.';
  },
  delete: async (params) => {
    const item = await waitingSong(params);
    await params.channel.services.music.remove(params.channel.id, item.id);
    return `${quoteSong(item)} was removed.`;
  },
  promote: async (params) => {
    const item = await waitingSong(params);
    await params.channel.services.music.promote(params.channel.id, item.id);
    return `${quoteSong(item)} plays next.`;
  },
  pause: async ({ channel }) => {
    await channel.services.music.saveSettings(channel.id, { paused: true });
    return 'Music paused.';
  },
  play: async ({ channel }) => {
    await channel.services.music.saveSettings(channel.id, { paused: false });
    return 'Music playing.';
  },
  volume: async ({ channel, argument }) => {
    if (!argument) return `Volume: ${(await channel.services.music.getSettings(channel.id)).volume}.`;
    if (!/^\d{1,3}%?$/.test(argument)) throw new MusicError('The volume goes from 0 to 100.');
    const { volume } = await channel.services.music.saveSettings(channel.id, { volume: Number.parseInt(argument, 10) });
    return `Volume: ${volume}.`;
  },
  save: async ({ channel }) => `${quoteSong(await channel.services.music.saveCurrent(channel.id))} was saved in the playlist.`,
};

/** The commands of the music a channel has on, for !commands: none while it is off. */
export const getActiveMusicCommands = async (channel: ChannelContext): Promise<string[]> => {
  if (!(await channel.services.music.getSettings(channel.id)).enabled) return [];
  const shortcuts = await channel.services.music.getShortcuts(channel.id);
  return [MUSIC_COMMAND, ...MUSIC_SHORTCUT_NAMES.filter((name) => shortcuts.some((shortcut) => shortcut.name === name && shortcut.enabled)).map((name) => `!${name}`)];
};

/** A command of the music that a channel has on, as !help and the AI describe it. */
export interface MusicCommandInfo {
  name: MusicCommandName;
  /** As it is written in the chat: !songs skip. */
  command: string;
  usage: string;
  description: string;
  allowedRoles: AllowedRoles;
}

/** The commands that run now, each one with who may use it: none while the music is off. */
export const describeMusicCommands = async (channel: ChannelContext): Promise<MusicCommandInfo[]> => {
  const { music } = channel.services;
  const active = await getActiveMusicCommands(channel);
  if (!active.length) return [];
  return (await music.getCommands(channel.id)).filter(({ enabled }) => enabled).map(({ name, allowedRoles }) => {
    const command = `${MUSIC_COMMAND} ${name}`;
    const { description, argument } = MUSIC_COMMAND_DESCRIPTIONS[name];
    const shortcuts = MUSIC_SHORTCUT_NAMES.filter((shortcut) => MUSIC_SHORTCUTS[shortcut] === name && active.includes(`!${shortcut}`));
    return { name, command, description, allowedRoles, usage: [command, ...shortcuts.map((shortcut) => `!${shortcut}`)].map((start) => `${start} ${argument}`.trim()).join(' or ') };
  });
};

/** What !help answers about !songs, one of its commands (`songs skip`), or a shortcut. Undefined when it is not of the music, or the music is off. */
export const getMusicHelp = async (channel: ChannelContext, asked: string): Promise<string | undefined> => {
  const [first = '', ...rest] = asked.trim().toLowerCase().split(/\s+/);
  const command = `!${first.replace(/^!/, '')}`;
  if (!(await getActiveMusicCommands(channel)).includes(command)) return undefined;
  const isWhole = command === MUSIC_COMMAND && !rest.length;
  const parsed = isWhole ? undefined : parseMusicCommand(command, rest.join(' '));
  if (!parsed) return `${MUSIC_COMMAND}: request songs and control the music; usage: ${MUSIC_COMMAND_USAGE}. See one with !help ${MUSIC_COMMAND} skip.`;
  const info = (await describeMusicCommands(channel)).find(({ name }) => name === parsed.name);
  if (!info) return `${MUSIC_COMMAND} ${parsed.name} is off in this channel.`;
  return `${parsed.shortcut ? command : info.command}: ${info.description}; usage: ${info.usage}; permission: ${describeAllowedRoles(channel, info.allowedRoles)}.`;
};

/**
 * Runs !songs or one of its shortcuts. False when nothing ran: the music, that command, or that shortcut is off, or
 * the user cannot use it or waits for the cooldown.
 */
export const runMusicCommand = async ({ chat, channel, user, command, value }: {
  chat: ChatPort; channel: ChannelContext; user: ChatUser; command: string; value: string;
}): Promise<boolean> => {
  const { music } = channel.services;
  if (!(await getActiveMusicCommands(channel)).includes(command)) return false;
  // As with the other commands: during the cooldown nothing is answered, and mods and the broadcaster skip it.
  const skipsCooldown = !user.id || user.isMod || isBroadcasterUser(user, channel);
  if (!skipsCooldown && !startMusicCooldown(channel, user.id, (await music.getSettings(channel.id)).cooldownSeconds)) {
    logger.info(`${user.username} waits for the cooldown of the music commands.`);
    return false;
  }
  const say = (message: string): void => {
    logger.info(`BOT: ${message}`);
    void chat.say(channel.name, message);
  };
  const parsed = parseMusicCommand(command, value);
  if (!parsed) {
    say(`Usage: ${MUSIC_COMMAND_USAGE}`);
    return true;
  }
  const settings = (await music.getCommands(channel.id)).find(({ name }) => name === parsed.name);
  if (!settings?.enabled) return false;
  if (!userHasAccess(user, settings.allowedRoles, channel)) {
    say(ACTION_NOT_ALLOWED);
    return false;
  }
  try {
    say(await HANDLERS[parsed.name]({ channel, user, argument: parsed.argument }));
  } catch (error) {
    if (!isMusicError(error)) {
      logger.error(`Music command ${command} failed:`, error instanceof Error ? error.message : error);
      say('Could not run the command.');
    } else say(`@${user.displayName || user.username} ${error.message}`);
  }
  return true;
};
