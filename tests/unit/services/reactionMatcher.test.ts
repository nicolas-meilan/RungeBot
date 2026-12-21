import { describe, expect, it } from 'vitest';
import type { ChatReaction } from '@runge-bot/core/domain/reactions';
import { matchReaction, normalizeReactionText } from '@runge-bot/core/services/reactionMatcher';

const reaction = (id: number, ...phrases: string[]): ChatReaction => ({ id, phrases, action: 'x', description: '', cooldownSeconds: 30 });
const fired = (text: string, ...reactions: ChatReaction[]) => {
  const match = matchReaction(reactions, text);
  return match && { id: match.reaction.id, value: match.value };
};

describe('normalizeReactionText', () => {
  it('ignores capitals, accents, and repeated spaces, but not the ñ', () => {
    expect(normalizeReactionText('  ¿QUÉ   Día? ')).toBe('¿que dia?');
    expect(normalizeReactionText('AÑO')).toBe('año');
    expect(normalizeReactionText('n\u0303')).toBe('ñ');
    expect(normalizeReactionText('São Paulo')).toBe('sao paulo');
  });
});

describe('matchReaction', () => {
  it.each([
    ['hola', ''],
    ['HOLA', ''],
    ['  Hola   a  todos ', 'a todos'],
    ['¡Hóla!', ''],
    ['hola, ¿Cómo están?', 'Cómo están?'],
    ['"hola" dijo', '" dijo'],
    ['hola 👋', '👋'],
    ['hola👋', '👋'],
    ['hola @Botty2', '@Botty2'],
  ])('fires with %j and keeps the rest as it was written', (text, value) => {
    expect(fired(text, reaction(1, 'hola'))).toEqual({ id: 1, value });
  });

  it.each(['holanda', 'holaaa', 'hola_', 'hola2', 'chat, hola', '!hola', 'ho la', 'hol', '', '   '])('does not fire with %j', (text) => {
    expect(fired(text, reaction(1, 'hola'))).toBeUndefined();
  });

  it('does not take ano for año', () => {
    expect(fired('ano nuevo', reaction(1, 'año'))).toBeUndefined();
    expect(fired('AÑO nuevo', reaction(1, 'año'))).toEqual({ id: 1, value: 'nuevo' });
  });

  it('fires one reaction, the one with the longest phrase, wherever it is', () => {
    const reactions = [reaction(1, 'chau', 'buenas'), reaction(2, 'buenas noches'), reaction(3, 'buenas n')];
    expect(fired('Buenas noches chat', ...reactions)).toEqual({ id: 2, value: 'chat' });
    expect(fired('Buenas noches chat', ...[...reactions].reverse())).toEqual({ id: 2, value: 'chat' });
    expect(fired('buenas chat', ...reactions)).toEqual({ id: 1, value: 'chat' });
  });

  it('works with phrases that are only symbols or emojis', () => {
    expect(fired('👋👋 gente', reaction(1, '👋'))).toEqual({ id: 1, value: '👋 gente' });
    expect(fired('¿?', reaction(1, '¿?'))).toEqual({ id: 1, value: '' });
    expect(fired('jaja :) bien', reaction(1, ':)'))).toBeUndefined();
  });
});
