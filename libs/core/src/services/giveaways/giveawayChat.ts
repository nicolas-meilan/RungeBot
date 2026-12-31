import { ACTION_NOT_ALLOWED, UserRole, userHasAccess } from '../../actions/userRoles';
import { COMMAND_PREFIX } from '../../configuration/commandPrefix';
import type { ChannelContext } from '../../domain/channel';
import type { ChatPort, ChatUser } from '../../domain/chat';
import { VERSUS_BATTLE_ID, type Giveaway, type GiveawayLanguage } from '../../domain/giveaway';
import { parseCommandMessage } from '../../commandDispatcher';

const ROLE_NAMES: Record<GiveawayLanguage, Partial<Record<UserRole, string>>> = {
  es: { [UserRole.SUBSCRIPTOR]: 'suscriptores', [UserRole.VIP]: 'VIP', [UserRole.MOD]: 'moderadores' },
  en: { [UserRole.SUBSCRIPTOR]: 'subscribers', [UserRole.VIP]: 'VIPs', [UserRole.MOD]: 'moderators' },
};

const joined = (names: string[], and: string): string => (
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`
);

/** What the bot says when a giveaway enters a phase; undefined when it says nothing. In the language of the giveaway. */
export const describeGiveawayPhase = (giveaway: Giveaway): string | undefined => {
  const { phase, prize, command, language, allowedRoles, crySeconds, battle, finalist, fallen } = giveaway;
  const spanish = language === 'es';
  const join = `${COMMAND_PREFIX}${command}`;
  const name = `@${finalist?.name ?? ''}`;
  const versus = battle?.id === VERSUS_BATTLE_ID;
  switch (phase) {
  case 'open': {
    const roles = allowedRoles.length
      ? joined(allowedRoles.map((role) => ROLE_NAMES[language][role]).filter((role): role is string => !!role), spanish ? 'y' : 'and')
      : spanish ? 'el streamer' : 'the streamer';
    return spanish
      ? `🎁 ¡Sorteo de ${prize}! Escribe ${join} para participar${roles ? ` (solo ${roles})` : ''}.`
      : `🎁 Giveaway: ${prize}! Type ${join} to join${roles ? ` (${roles} only)` : ''}.`;
  }
  case 'closed':
    return spanish ? `🔒 Ya no se puede participar en el sorteo de ${prize}.` : `🔒 The giveaway of ${prize} is closed.`;
  case 'fight':
    if (fallen) {
      return spanish
        ? `✨ El sacrificio de ${fallen.name} no fue en vano: la verdadera fuerza del chat ha despertado. ¡Revancha!`
        : `✨ The sacrifice of ${fallen.name} was not in vain: the true power of the chat has awakened. Rematch!`;
    }
    if (!battle) return spanish ? `⚔️ ¡Empieza el sorteo de ${prize}!` : `⚔️ The giveaway of ${prize} begins!`;
    return spanish ? '⚔️ ¡Empieza la pelea! El último en pie gana.' : '⚔️ The fight begins! The last one standing wins.';
  case 'cry':
    if (versus) {
      return spanish
        ? `🚑 ${name}, ¡recibiste mucho daño! Escribe lo que quieras en el chat en ${crySeconds} segundos para que te salven.`
        : `🚑 ${name}, you are badly hurt! Write anything in the chat within ${crySeconds} seconds to be saved.`;
    }
    return spanish
      ? `📣 ${name}, ¡eres el último en pie! Escribe lo que quieras en el chat en ${crySeconds} segundos para ganar.`
      : `📣 ${name}, you are the last one standing! Write anything in the chat within ${crySeconds} seconds to win.`;
  case 'won':
    return spanish ? `🏆 ¡${name} gana ${prize}!` : `🏆 ${name} wins ${prize}!`;
  case 'lost':
    if (versus) return spanish ? `💀 ${name} no escribió a tiempo y no sobrevivió.` : `💀 ${name} did not write in time and did not make it.`;
    return spanish ? `💀 ${name} no escribió a tiempo. Gana la calamidad.` : `💀 ${name} did not write in time. The boss wins.`;
  }
};

/** What the bot says when a giveaway is cancelled after the draw, so nobody draws again unseen. */
export const describeGiveawayCancelled = ({ prize, language }: Giveaway): string => (
  language === 'es'
    ? `⚠️ Se canceló el sorteo de ${prize} con la pelea ya empezada. No hay ganador.`
    : `⚠️ The giveaway of ${prize} was cancelled after the fight began. There is no winner.`
);

/** More would not fit in a message. */
const MAX_REMOVED_NAMES = 8;

/** What the bot says when the panel takes people out of the sign-up. */
export const describeGiveawayRemoved = ({ prize, language }: Giveaway, names: readonly string[]): string => {
  const spanish = language === 'es';
  const rest = names.length - MAX_REMOVED_NAMES;
  const listed = rest > 0 ? [...names.slice(0, MAX_REMOVED_NAMES), spanish ? `${rest} más` : `${rest} more`] : [...names];
  const who = joined(listed, spanish ? 'y' : 'and');
  if (spanish) return `⚠️ ${who} ${names.length === 1 ? 'quedó' : 'quedaron'} fuera del sorteo de ${prize}.`;
  return `⚠️ ${who} ${names.length === 1 ? 'was' : 'were'} removed from the giveaway of ${prize}.`;
};

/** The answers to people who cannot join, by channel: one every so often, or a crowd would fill the chat. */
const REFUSAL_WAIT_MS = 10_000;
const refusedAt = new WeakMap<ChannelContext, number>();

/**
 * A chat message for the giveaway that goes on: the battle cry of the finalist, or somebody who joins. True when it was
 * for it, so nothing else answers it.
 */
export const handleGiveawayMessage = async ({ chat, channel, user, text }: {
  chat: ChatPort; channel: ChannelContext; user: ChatUser; text: string;
}): Promise<boolean> => {
  if (!user.id) return false;
  const { giveaways } = channel.services;
  const current = await giveaways.getCurrent(channel.id);
  if (!current) return false;
  if (current.phase === 'cry' && current.finalist?.twitchId === user.id) return giveaways.cry(channel.id, text);
  if (parseCommandMessage(text).command !== `${COMMAND_PREFIX}${current.command}`) return false;
  // Late, or twice: nobody answers each person, not even to say it.
  if (current.phase !== 'open') return true;
  if (!userHasAccess(user, current.allowedRoles, channel)) {
    const now = Date.now();
    if (now - (refusedAt.get(channel) ?? 0) >= REFUSAL_WAIT_MS) {
      refusedAt.set(channel, now);
      await chat.say(channel.name, ACTION_NOT_ALLOWED);
    }
    return true;
  }
  await giveaways.join(channel.id, { twitchId: user.id, name: user.displayName || user.username, color: user.color ?? null });
  return true;
};
