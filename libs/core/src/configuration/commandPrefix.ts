import { ChannelContext } from '../domain/channel';
import type { ChannelSettingsRepository } from '../domain/ports';
import { CHAT_NAME_CHARACTERS } from '../domain/names';

/**
 * The symbols a channel can start its commands with (the commandPrefix setting). Not / or ., which
 * Twitch takes as its own chat commands, nor @ (mentions and the AI trigger) or the symbols of the
 * template language.
 */
export const COMMAND_PREFIXES: readonly string[] = ['!', '#', '$', '%', '&', '*', '+', '-', ':', ';', '=', '?', '^', '~', '|'];

/**
 * How commands are named inside the bot, whatever the channel's prefix: built-in names, stored
 * aliases shown in chat, templates ({command=(!alias)}), the AI, and the overlay events.
 */
export const INTERNAL_COMMAND_PREFIX = '!';

export const isCommandPrefix = (value: string): boolean => COMMAND_PREFIXES.includes(value);

export const getChannelPrefixOf = (channelSettings: ChannelSettingsRepository, channelId: number): string => (
  channelSettings.getChannelSettings(channelId).commandPrefix
);

export const getCommandPrefix = (channel: ChannelContext): string => getChannelPrefixOf(channel.repos.channelSettings, channel.id);

/** An alias typed with any prefix symbol (or none) without it: ?game and !game are both game. */
export const stripCommandPrefix = (alias: string): string => (
  alias && isCommandPrefix(alias[0]) ? alias.slice(1) : alias
);

/**
 * A chat message as the internal command it runs (?game valorant → !game valorant), or undefined
 * when it does not start with the channel's prefix.
 */
export const toInternalCommandMessage = (message: string, prefix: string): string | undefined => (
  message.startsWith(prefix) ? `${INTERNAL_COMMAND_PREFIX}${message.slice(prefix.length)}` : undefined
);

/** An internal command name as the channel's chat writes it: !game → ?game. */
export const displayCommand = (channel: ChannelContext, command: string): string => (
  command.startsWith(INTERNAL_COMMAND_PREFIX)
    ? `${getCommandPrefix(channel)}${command.slice(INTERNAL_COMMAND_PREFIX.length)}`
    : command
);

/**
 * A text for the chat with every command name in it (! and a letter or number, at the start or
 * after a space, comma, bar, or bracket) written with the channel's prefix. Template references
 * such as {command=(!alias)} keep their !, which is how templates name commands.
 */
export const displayCommandsInText = (channel: ChannelContext, text: string): string => {
  const prefix = getCommandPrefix(channel);
  if (prefix === INTERNAL_COMMAND_PREFIX) return text;
  return text.replace(new RegExp(`(^|[\\s,|[])!(?=[${CHAT_NAME_CHARACTERS}])`, 'gi'), (_match, before: string) => `${before}${prefix}`);
};
