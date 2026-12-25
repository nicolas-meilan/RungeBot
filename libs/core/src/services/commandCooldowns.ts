import type { ChannelContext } from '../domain/channel';
import type { ChatCommand } from '../domain/commands';

/** A day: the longest cooldown of a command. */
export const MAX_COMMAND_COOLDOWN_SECONDS = 86400;

type CooldownCommand = Pick<ChatCommand, 'id' | 'definition'>;

/** Whether the command ran from the chat of this channel less than its cooldown ago. */
export const isCommandCoolingDown = (channel: Pick<ChannelContext, 'commandCooldowns'>, command: CooldownCommand, now = Date.now()): boolean => {
  const seconds = command.definition.cooldownSeconds;
  if (!seconds) return false;
  const last = channel.commandCooldowns.get(command.id);
  return last !== undefined && now - last < seconds * 1000;
};

/** Starts the cooldown of a command that just ran (nothing when it has none). */
export const startCommandCooldown = (channel: Pick<ChannelContext, 'commandCooldowns'>, command: CooldownCommand, now = Date.now()): void => {
  if (command.definition.cooldownSeconds) channel.commandCooldowns.set(command.id, now);
};

type MusicChannel = Pick<ChannelContext, 'musicCooldowns'>;

/** Whether the person used a music command less than its cooldown ago. */
export const isMusicCoolingDown = ({ musicCooldowns }: MusicChannel, userId: string, seconds: number, now = Date.now()): boolean => {
  const last = musicCooldowns.get(userId);
  return last !== undefined && now - last < seconds * 1000;
};

/**
 * Starts the wait of a person between two music commands, whichever they are. False while they still wait for the one before:
 * it goes on from there, so writing again does not make it longer.
 */
export const startMusicCooldown = (channel: MusicChannel, userId: string, seconds: number, now = Date.now()): boolean => {
  const { musicCooldowns } = channel;
  for (const id of [...musicCooldowns.keys()]) if (!isMusicCoolingDown(channel, id, seconds, now)) musicCooldowns.delete(id);
  if (musicCooldowns.has(userId)) return false;
  if (seconds > 0) musicCooldowns.set(userId, now);
  return true;
};
