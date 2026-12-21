import { describe, expect, it } from 'vitest';
import { matchReaction } from '@runge-bot/core/services/reactionMatcher';
import { normalizeReactionPhrases } from '@runge-bot/core/useCases/reactions';
import { isCommandLike, isVeryShort, joinPhrases, messageExamples, parsePhrases } from '../../apps/web/src/content/reactions/phrases';
import { en } from '../../apps/web/src/i18n/en';
import { es } from '../../apps/web/src/i18n/es';

describe('phrases of the reaction editor', () => {
  it('reads the phrases of the field as the server stores them', () => {
    const phrases = parsePhrases(' Hola /BUENAS   Noches / / chau/');
    expect(phrases).toEqual(['hola', 'buenas noches', 'chau']);
    expect(normalizeReactionPhrases(phrases)).toEqual(phrases);
    expect(parsePhrases(joinPhrases(phrases))).toEqual(phrases);
    expect(parsePhrases(' / ')).toEqual([]);
  });

  it('knows the ones written like a command and the very short ones', () => {
    expect([isCommandLike('!hola'), isCommandLike('hola!')]).toEqual([true, false]);
    expect([isVeryShort('gg'), isVeryShort('👋'), isVeryShort('hey')]).toEqual([true, true, false]);
  });

  // The panel cannot import the core, so what its preview promises is checked here.
  it.each([...['hola', 'buenas noches', 'qué día es hoy', 'gg', '¿cuándo?', '👋', 'año'].flatMap((phrase) => (
    [['en', phrase, en], ['es', phrase, es]] as const
  ))])('shows examples that are true (%s: %s)', (_language, phrase, texts) => {
    const reaction = { id: 1, phrases: [phrase], action: 'x', description: '', cooldownSeconds: 30 };
    const { fires, ignored } = messageExamples(phrase, texts.reactionEditor.preview);
    for (const message of fires) expect(matchReaction([reaction], message), message).toBeDefined();
    for (const message of ignored) expect(matchReaction([reaction], message), message).toBeUndefined();
  });
});
