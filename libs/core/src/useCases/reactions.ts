import { getChannelPrefixOf, INTERNAL_COMMAND_PREFIX } from '../configuration/commandPrefix';
import type { ChannelSettingsRepository, ChatCommandRepository, ChatReactionRepository } from '../domain/ports';
import { ChatReaction, ChatReactionError, NewChatReaction } from '../domain/reactions';
import { normalizeReactionText } from '../services/reactionMatcher';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { normalizeChatAction } from './chatActions';

/** Separates the phrases of a reaction where they are typed as one text, so no phrase can have it. */
export const REACTION_PHRASE_SEPARATOR = '/';
export const MAX_REACTION_PHRASES = 20;
export const MAX_REACTION_PHRASE_LENGTH = 100;
/** Never zero: a reaction answers whatever people write, so without a wait it would flood the chat. */
export const MIN_REACTION_COOLDOWN_SECONDS = 5;
export const MAX_REACTION_COOLDOWN_SECONDS = 86400;
export const DEFAULT_REACTION_COOLDOWN_SECONDS = 30;

/** The phrases as they are stored: lowercase, with single spaces. Two that match the same messages are a repetition. */
export const normalizeReactionPhrases = (rawPhrases: string[]): string[] => {
  const phrases = rawPhrases.map((raw) => sanitizeChatMessageText(raw).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase());
  if (phrases.length < 1 || phrases.length > MAX_REACTION_PHRASES) {
    throw new ChatReactionError(`A reaction needs between 1 and ${MAX_REACTION_PHRASES} phrases.`);
  }
  const seen = new Set<string>();
  for (const phrase of phrases) {
    if (!phrase || phrase.length > MAX_REACTION_PHRASE_LENGTH) {
      throw new ChatReactionError(`Each phrase must have between 1 and ${MAX_REACTION_PHRASE_LENGTH} characters.`);
    }
    if (phrase.includes(REACTION_PHRASE_SEPARATOR)) throw new ChatReactionError(`The phrase "${phrase}" cannot have ${REACTION_PHRASE_SEPARATOR}.`);
    const key = normalizeReactionText(phrase);
    if (seen.has(key)) throw new ChatReactionError(`The phrase "${phrase}" is repeated.`);
    seen.add(key);
  }
  return phrases;
};

export const validateReactionCooldown = (seconds: number): number => {
  if (!Number.isInteger(seconds) || seconds < MIN_REACTION_COOLDOWN_SECONDS || seconds > MAX_REACTION_COOLDOWN_SECONDS) {
    throw new ChatReactionError(`The reaction wait must be whole seconds between ${MIN_REACTION_COOLDOWN_SECONDS} and ${MAX_REACTION_COOLDOWN_SECONDS}.`);
  }
  return seconds;
};

export const validateReactionTexts = (action: string, description: string): void => {
  if (!action || action.length > 4_000) throw new ChatReactionError('The reaction action must have between 1 and 4000 characters.');
  if (description.length > 500) throw new ChatReactionError('The reaction description cannot be longer than 500 characters.');
};

export interface RawChatReaction {
  phrases: string[];
  action: string;
  description?: string;
  /** Default DEFAULT_REACTION_COOLDOWN_SECONDS. */
  cooldownSeconds?: number;
}

/** What the bot does when someone writes a phrase, without a command prefix. */
export interface ReactionService {
  addReaction: (channelId: number, reaction: RawChatReaction) => Promise<ChatReaction>;
  /** Replaces the reaction; fails when it does not exist. */
  updateReaction: (channelId: number, reactionId: number, reaction: RawChatReaction) => Promise<ChatReaction>;
  /** Fails when the reaction does not exist. */
  removeReaction: (channelId: number, reactionId: number) => Promise<void>;
}

export const createReactionService = ({ chatReactions, chatCommands, channelSettings }: {
  chatReactions: ChatReactionRepository;
  chatCommands: ChatCommandRepository;
  channelSettings: ChannelSettingsRepository;
}): ReactionService => {
  const normalize = async (channelId: number, raw: RawChatReaction, ownId?: number): Promise<NewChatReaction> => {
    const phrases = normalizeReactionPhrases(raw.phrases);
    const prefixes = [INTERNAL_COMMAND_PREFIX, getChannelPrefixOf(channelSettings, channelId).toLowerCase()];
    const command = phrases.find((phrase) => prefixes.some((prefix) => phrase.startsWith(prefix)));
    if (command) throw new ChatReactionError(`"${command}" is written like a command: remove the symbol at the start.`);
    const others = (await chatReactions.getChatReactions(channelId)).filter(({ id }) => id !== ownId);
    const taken = new Set(others.flatMap((other) => other.phrases.map(normalizeReactionText)));
    const repeated = phrases.find((phrase) => taken.has(normalizeReactionText(phrase)));
    if (repeated) throw new ChatReactionError(`The phrase "${repeated}" already belongs to another reaction.`);
    const action = normalizeChatAction(chatCommands, channelId, sanitizeChatMessageText(raw.action).trim());
    const description = sanitizeChatMessageText(raw.description ?? '').trim();
    validateReactionTexts(action, description);
    return { phrases, action, description, cooldownSeconds: validateReactionCooldown(raw.cooldownSeconds ?? DEFAULT_REACTION_COOLDOWN_SECONDS) };
  };
  return {
    addReaction: async (channelId, raw) => chatReactions.addChatReaction(channelId, await normalize(channelId, raw)),
    updateReaction: async (channelId, reactionId, raw) => {
      const reaction: ChatReaction = { id: reactionId, ...await normalize(channelId, raw, reactionId) };
      if (!await chatReactions.updateChatReaction(channelId, reaction)) throw new ChatReactionError(`Reaction ${reactionId} not found.`);
      return reaction;
    },
    removeReaction: async (channelId, reactionId) => {
      if (!await chatReactions.removeChatReaction(channelId, reactionId)) throw new ChatReactionError(`Reaction ${reactionId} not found.`);
    },
  };
};
