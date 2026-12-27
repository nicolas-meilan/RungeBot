import { UserRole, type AllowedRoles } from '../actions/userRoles';

/** The command every music command hangs from: `!songs skip`. */
export const MUSIC_COMMAND = '!songs';

/** The same subcommands as Nightbot, so whoever comes from it has nothing to learn. */
export const MUSIC_COMMAND_NAMES = [
  'request', 'current', 'next', 'list', 'playlist', 'skip', 'delete', 'promote', 'pause', 'play', 'volume', 'save',
] as const;
export type MusicCommandName = typeof MUSIC_COMMAND_NAMES[number];

/** Commands of their own that run a subcommand. Each one can be turned off, to leave its name to a command of the channel. */
export const MUSIC_SHORTCUTS = { sr: 'request', currentsong: 'current' } as const satisfies Record<string, MusicCommandName>;
export type MusicShortcutName = keyof typeof MUSIC_SHORTCUTS;
export const MUSIC_SHORTCUT_NAMES = Object.keys(MUSIC_SHORTCUTS) as MusicShortcutName[];

const VIEWER_COMMANDS: readonly MusicCommandName[] = ['request', 'current', 'next', 'list', 'playlist'];

/** Who runs each command until the channel changes it. */
export const defaultMusicCommandRoles = (name: MusicCommandName): AllowedRoles => (
  VIEWER_COMMANDS.includes(name) ? [UserRole.BASIC] : [UserRole.MOD]
);

export const isMusicCommandName = (name: string): name is MusicCommandName => (
  (MUSIC_COMMAND_NAMES as readonly string[]).includes(name)
);

export const isMusicShortcutName = (name: string): name is MusicShortcutName => (
  Object.prototype.hasOwnProperty.call(MUSIC_SHORTCUTS, name)
);

/** Whether a command (with its !, lowercase) belongs to the music. */
export const isMusicCommand = (command: string): boolean => command === MUSIC_COMMAND || isMusicShortcutName(command.slice(1));

/** What `!songs skip` or `!sr <song>` asks for. `!songs` alone is the list; undefined when it names no command. */
export const parseMusicCommand = (
  command: string, value: string,
): { name: MusicCommandName; shortcut?: MusicShortcutName; argument: string } | undefined => {
  const shortcut = command.slice(1);
  if (isMusicShortcutName(shortcut)) return { name: MUSIC_SHORTCUTS[shortcut], shortcut, argument: value.trim() };
  if (command !== MUSIC_COMMAND) return undefined;
  const [first = '', ...rest] = value.trim().split(/\s+/);
  const name = first.toLowerCase() || 'list';
  return isMusicCommandName(name) ? { name, argument: rest.join(' ') } : undefined;
};

/** What each command does and how it is written after `!songs`: for !help and the AI. */
export const MUSIC_COMMAND_DESCRIPTIONS: Readonly<Record<MusicCommandName, { description: string; argument: string }>> = {
  request: { description: 'adds a song to the queue', argument: '<YouTube or Spotify link, or song name>' },
  current: { description: 'says which song is playing, who asked for it, and its link', argument: '' },
  next: { description: 'says which song plays next', argument: '' },
  list: { description: 'lists the songs waiting, with their numbers', argument: '' },
  playlist: { description: 'lists songs of the channel playlist', argument: '' },
  skip: { description: 'skips the song that is playing', argument: '' },
  delete: { description: 'removes a waiting song', argument: '<number in !songs list>' },
  promote: { description: 'makes a waiting song play next', argument: '<number in !songs list>' },
  pause: { description: 'pauses the music', argument: '' },
  play: { description: 'resumes the music', argument: '' },
  volume: { description: 'says the volume of the music, or changes it', argument: '[0-100]' },
  save: { description: 'saves the song that is playing in the channel playlist', argument: '' },
};

export const MUSIC_COMMAND_USAGE = `${MUSIC_COMMAND} ${MUSIC_COMMAND_NAMES.join('|')}`;
