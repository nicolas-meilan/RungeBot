/** Separates the phrases of a reaction in its field: hello / hi / good morning. */
const SEPARATOR = '/';

/** The phrases of the field, as the server keeps them: lowercase, with single spaces. */
export const parsePhrases = (text: string): string[] => text.split(SEPARATOR)
  .map((phrase) => phrase.trim().replace(/\s+/g, ' ').toLowerCase())
  .filter(Boolean);

export const joinPhrases = (phrases: string[]): string => phrases.join(` ${SEPARATOR} `);

/** Written like a command: the server refuses it. */
export const isCommandLike = (phrase: string): boolean => phrase.startsWith('!');

/** So short that it starts many messages about something else. */
export const isVeryShort = (phrase: string): boolean => [...phrase].length <= 2;

/**
 * Messages that fire a reaction with this phrase and messages that do not, for the preview of the editor.
 * tests/unit/reactionPhrases.test.ts checks them against the bot's own matching.
 */
export const messageExamples = (phrase: string, words: { after: string; before: string }): { fires: string[]; ignored: string[] } => {
  const lastCharacter = [...phrase].slice(-1)[0] ?? '';
  return {
    fires: [phrase.toUpperCase(), `${phrase} ${words.after}`],
    ignored: [
      `${words.before} ${phrase}`,
      ...(/\p{L}/u.test(lastCharacter) ? [`${phrase}${lastCharacter.repeat(2)}`] : []),
      `!${phrase}`,
    ],
  };
};
