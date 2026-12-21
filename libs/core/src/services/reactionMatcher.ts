import type { ChatReaction } from '../domain/reactions';
import { sanitizeChatMessageText } from '../utils/chatMessage';

/** One character without capitals or accents. The ñ is a letter of its own (año is not ano). */
const normalizeCharacter = (character: string): string => (
  character.toLowerCase().normalize('NFD').replace(/(?<!n)\u0303|[\u0300-\u0302\u0304-\u036f]/g, '').normalize('NFC')
);

const singleSpaced = (text: string): string => sanitizeChatMessageText(text).normalize('NFC').trim().replace(/\s+/g, ' ');

/** A text as phrases and messages are compared: without capitals, accents, or repeated spaces. */
export const normalizeReactionText = (text: string): string => [...singleSpaced(text)].map(normalizeCharacter).join('');

const isWordCharacter = (character: string | undefined): boolean => character !== undefined && /[\p{L}\p{N}_]/u.test(character);

/**
 * The text after the phrase when the message starts with it as whole words, or undefined. The phrase is
 * already normalized; the text keeps its capitals and accents, without the punctuation that follows the phrase.
 */
const textAfterPhrase = (message: string[], phrase: string): string | undefined => {
  let compared = '';
  let index = 0;
  while (index < message.length && compared.length < phrase.length) {
    compared += normalizeCharacter(message[index]!);
    index += 1;
  }
  if (compared !== phrase) return undefined;
  if (isWordCharacter([...phrase].slice(-1)[0]) && isWordCharacter(message[index])) return undefined;
  return message.slice(index).join('').replace(/^[\s,.;:!?¡¿…]+/u, '');
};

/** The reaction a message fires, with the rest of the message: the one with the longest phrase it starts with. */
export const matchReaction = (reactions: ChatReaction[], text: string): { reaction: ChatReaction; value: string } | undefined => {
  const message = singleSpaced(text);
  // "¡Hola!" starts with hola; a phrase that starts with one of these symbols still matches the message as it is.
  const starts = [...new Set([message, message.replace(/^[¡¿"'(*\s]+/u, '')])].map((start) => [...start]);
  let best: { reaction: ChatReaction; value: string; length: number } | undefined;
  for (const reaction of reactions) {
    for (const rawPhrase of reaction.phrases) {
      const phrase = normalizeReactionText(rawPhrase);
      if (!phrase || (best && phrase.length <= best.length)) continue;
      for (const start of starts) {
        const value = textAfterPhrase(start, phrase);
        if (value === undefined) continue;
        best = { reaction, value, length: phrase.length };
        break;
      }
    }
  }
  return best && { reaction: best.reaction, value: best.value };
};
