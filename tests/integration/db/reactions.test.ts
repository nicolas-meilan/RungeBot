import { beforeEach, describe, expect, it } from 'vitest';
import { bootApp, execute, getBootedRepos, getBootedServices, OWNER_USER_ID, query } from '../../helpers/app';

const OTHER_USER_ID = 2;

beforeEach(async () => {
  await bootApp();
});

const add = (phrases: string[], action = 'Hola', extra: { description?: string; cooldownSeconds?: number } = {}) => (
  getBootedServices().reactions.addReaction(OWNER_USER_ID, { phrases, action, ...extra })
);
const stored = () => getBootedRepos().chatReactions.getChatReactions(OWNER_USER_ID);

describe('reactions', () => {
  it('stores the phrases in lowercase and in order, and the defaults', async () => {
    const reaction = await add(['  ¡QUÉ   Tal! ', 'Buenas\u0007', 'ALÓ'], '  Hola {USER.displayName} ', { description: ' Saludo ' });
    expect(reaction).toEqual({ id: expect.any(Number), phrases: ['¡qué tal!', 'buenas', 'aló'], action: 'Hola {USER.displayName}', description: 'Saludo', cooldownSeconds: 30 });
    await expect(stored()).resolves.toEqual([reaction]);
    expect(await query('SELECT phrase, position FROM chat_reaction_phrase ORDER BY position')).toEqual([
      { phrase: '¡qué tal!', position: 0 }, { phrase: 'buenas', position: 1 }, { phrase: 'aló', position: 2 },
    ]);
  });

  it('replaces a reaction, keeping its own phrases free for itself', async () => {
    const { id } = await add(['hola', 'buenas']);
    await getBootedServices().reactions.updateReaction(OWNER_USER_ID, id, { phrases: ['buenas', 'hóla'], action: 'Chau', cooldownSeconds: 5 });
    await expect(stored()).resolves.toEqual([{ id, phrases: ['buenas', 'hóla'], action: 'Chau', description: '', cooldownSeconds: 5 }]);
  });

  it('removes a reaction with its phrases, which can be used again', async () => {
    const { id } = await add(['hola']);
    await getBootedServices().reactions.removeReaction(OWNER_USER_ID, id);
    await expect(stored()).resolves.toEqual([]);
    expect(await query('SELECT * FROM chat_reaction_phrase')).toEqual([]);
    await expect(add(['hola'])).resolves.toMatchObject({ phrases: ['hola'] });
  });

  it.each([
    [[], 'Hola', {}, 'A reaction needs between 1 and 20 phrases.'],
    [Array.from({ length: 21 }, (_, index) => `frase ${index}`), 'Hola', {}, 'A reaction needs between 1 and 20 phrases.'],
    [['hola', '  '], 'Hola', {}, 'Each phrase must have between 1 and 100 characters.'],
    [['x'.repeat(101)], 'Hola', {}, 'Each phrase must have between 1 and 100 characters.'],
    [['hola/chau'], 'Hola', {}, 'The phrase "hola/chau" cannot have /.'],
    [['hola', 'HÓLA'], 'Hola', {}, 'The phrase "hóla" is repeated.'],
    [['!hola'], 'Hola', {}, '"!hola" is written like a command: remove the symbol at the start.'],
    [['hola'], '  ', {}, 'The reaction action must have between 1 and 4000 characters.'],
    [['hola'], 'x'.repeat(4001), {}, 'The reaction action must have between 1 and 4000 characters.'],
    [['hola'], 'Hola', { description: 'x'.repeat(501) }, 'The reaction description cannot be longer than 500 characters.'],
    [['hola'], 'Hola', { cooldownSeconds: 4 }, 'The reaction wait must be whole seconds between 5 and 86400.'],
    [['hola'], 'Hola', { cooldownSeconds: 5.5 }, 'The reaction wait must be whole seconds between 5 and 86400.'],
    [['hola'], 'Hola', { cooldownSeconds: 86401 }, 'The reaction wait must be whole seconds between 5 and 86400.'],
    [['hola'], '{command=(!nada)}', {}, /nada/],
  ] as Array<[string[], string, { description?: string; cooldownSeconds?: number }, string | RegExp]>)('refuses %j', async (phrases, action, extra, message) => {
    await expect(add(phrases, action, extra)).rejects.toThrow(message);
    await expect(stored()).resolves.toEqual([]);
  });

  it('refuses a phrase of another reaction of the channel, but not of another channel', async () => {
    await add(['¿qué tal?']);
    await expect(add(['hola', '¿QUE tal?'])).rejects.toThrow('The phrase "¿que tal?" already belongs to another reaction.');
    const second = await add(['chau']);
    await expect(getBootedServices().reactions.updateReaction(OWNER_USER_ID, second.id, { phrases: ['¿que tal?'], action: 'x' })).rejects.toThrow('already belongs');
    await expect(getBootedServices().reactions.addReaction(OTHER_USER_ID, { phrases: ['¿qué tal?'], action: 'x' })).resolves.toMatchObject({ id: expect.any(Number) });
  });

  it('refuses phrases that start with the prefix of the channel, which would never be read as phrases', async () => {
    await getBootedServices().channelSettings.setSetting(OWNER_USER_ID, 'commandPrefix', '?');
    await expect(add(['?hola'])).rejects.toThrow('"?hola" is written like a command');
    await expect(add(['!hola'])).rejects.toThrow('"!hola" is written like a command');
  });

  it('never touches the reactions of another channel', async () => {
    const { id } = await add(['hola']);
    const { reactions } = getBootedServices();
    await expect(reactions.updateReaction(OTHER_USER_ID, id, { phrases: ['x'], action: 'x' })).rejects.toThrow(`Reaction ${id} not found.`);
    await expect(reactions.removeReaction(OTHER_USER_ID, id)).rejects.toThrow(`Reaction ${id} not found.`);
    await expect(stored()).resolves.toMatchObject([{ phrases: ['hola'] }]);
  });

  it('keeps them in memory until they change or the cache is refreshed', async () => {
    const { id } = await add(['hola'], 'Hola');
    await stored();
    await execute('UPDATE chat_reaction SET action = ? WHERE id = ?', ['Directo', id]);
    await expect(stored()).resolves.toMatchObject([{ action: 'Hola' }]);
    getBootedRepos().chatReactions.refreshChatReactionCache();
    await expect(stored()).resolves.toMatchObject([{ action: 'Directo' }]);
    await add(['chau']);
    await expect(stored()).resolves.toHaveLength(2);
  });

  it('is guarded by the database too', async () => {
    const { id } = await add(['hola']);
    await expect(execute('UPDATE chat_reaction SET cooldown_seconds = 0')).rejects.toThrow(/CHECK/);
    await expect(execute('INSERT INTO chat_reaction_phrase VALUES (?, ?, ?, 1)', [OWNER_USER_ID, 'HOLA', id])).rejects.toThrow(/CHECK/);
    await expect(execute('INSERT INTO chat_reaction_phrase VALUES (?, ?, ?, 1)', [OWNER_USER_ID, 'hola', id])).rejects.toThrow(/UNIQUE/);
    await execute('DELETE FROM "user" WHERE id = ?', [OWNER_USER_ID]);
    expect(await query('SELECT * FROM chat_reaction')).toEqual([]);
    expect(await query('SELECT * FROM chat_reaction_phrase')).toEqual([]);
  });
});
