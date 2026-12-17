import { beforeEach, describe, expect, it } from 'vitest';
import { parseListChanges, writeListChanges } from '@runge-bot/core/services/aiHelper/listChanges';
import { checkCommandTemplates } from '@runge-bot/core/services/aiHelper/templateCheck';
import type { Reply } from '../../../apps/web/src/docs/model';
import { bootApp, createTestChannel, getBootedRepos, getBootedServices, OWNER_USER_ID } from '../../helpers/app';
import { createFakeChat } from '../../helpers/chat';
import { playTurns } from '../../helpers/docs';

// What the AI helper asks to do to the lists, written as templates, works in the chat.

const save = async (alias: string, changes: object[], response: string, otherwise?: string) => {
  const template = writeListChanges(parseListChanges(changes, (name) => name), response, otherwise);
  await checkCommandTemplates({ channelId: OWNER_USER_ID, repos: getBootedRepos() }, { aliases: [alias], definition: { response: template }, isSubcommand: false });
  await getBootedServices().commands.addCommand(OWNER_USER_ID, [alias], { response: template });
};

const play = async (...turns: Array<[user: 'viewer' | 'mod', message: string, ...replies: string[]]>) => {
  await playTurns(
    turns.map(([user, message, ...replies]) => ({ kind: 'chat' as const, user, message, replies: replies as unknown as Reply[] })),
    { chat: createFakeChat(), channel: createTestChannel({ stream: { isOnline: true } }) },
  );
};

beforeEach(async () => {
  await bootApp();
  await getBootedServices().lists.saveList(OWNER_USER_ID, 'lista');
});

describe('AI helper list changes', () => {
  it('adds, says who was already there, and removes', async () => {
    await save('unirme', [{ do: 'add', list: 'lista' }], 'Listo (estás adentro) y/o "jugando"', 'Ya estabas');
    await save('salir', [{ do: 'remove', list: 'lista' }], 'Chau', 'No estabas / nunca entraste');
    await play(
      ['viewer', '!unirme', 'Listo (estás adentro) y/o "jugando"'], ['viewer', '!unirme', 'Ya estabas'],
      ['viewer', '!salir', 'Chau'], ['viewer', '!salir', 'No estabas / nunca entraste'],
    );
  });

  it('does not ask if something is missing right after adding it', async () => {
    const add = (response: string) => () => writeListChanges(parseListChanges([{ do: 'add', list: 'lista' }], (name) => name), response, 'Ya estabas');
    for (const what of ['value', 'value.0', 'find({USER.username}).value']) {
      expect(add(`{if=( {LIST.lista.${what}} == void / Te uniste / Ya estabas )}`), what).toThrow(/without that if/);
    }
    // Whether there is a second one, or another list, are real questions.
    expect(add('{if=({LIST.lista.value.1} == void / Falta uno / Arrancamos)}')).not.toThrow();
    expect(add('{if=({LIST.otra.value} == void / Vacía / Con gente)}')).not.toThrow();
  });

  it('counts from zero, for each one or for a fixed key, and sets a value', async () => {
    await save('trabajar', [{ do: 'increase', list: 'lista', by: 10 }], 'Tenés {LIST.lista.find({USER.username}).value}');
    await save('perder', [{ do: 'increase', list: 'lista', by: -3 }], 'Tenés {LIST.lista.find({USER.username}).value}');
    await save('muerte', [{ do: 'increase', list: 'lista', key: 'muertes' }], 'Muertes: {LIST.lista.find(muertes).value}');
    await save('titulo', [{ do: 'set', list: 'lista', key: 'titulo', value: '{VALUE}' }], '{LIST.lista.find(titulo).value}');
    await play(
      ['viewer', '!trabajar', 'Tenés 10'], ['viewer', '!trabajar', 'Tenés 20'], ['mod', '!trabajar', 'Tenés 10'], ['viewer', '!perder', 'Tenés 17'],
      ['viewer', '!muerte', 'Muertes: 1'], ['mod', '!muerte', 'Muertes: 2'],
      ['viewer', '!titulo uno', 'uno'], ['viewer', '!titulo dos', 'dos'],
    );
  });

  it('empties after showing what there was', async () => {
    await save('unirme', [{ do: 'add', list: 'lista' }], 'Adentro');
    await save('sortear', [{ do: 'empty', list: 'lista' }], '{if=({LIST.lista.value.0} == void / Nadie / Ganó alguien)}');
    await play(['viewer', '!unirme', 'Adentro'], ['mod', '!sortear', 'Ganó alguien'], ['mod', '!sortear', 'Nadie']);
  });

  it('says what is wrong with them', () => {
    const parse = (changes: unknown) => () => parseListChanges(changes, (name) => name);
    expect(parse('add')).toThrow(/must be a list/);
    expect(parse([{ do: 'borrar', list: 'lista' }])).toThrow(/do must be add, remove/);
    expect(parse([{ do: 'add' }])).toThrow(/needs its list/);
    expect(parse([{ do: 'increase', list: 'lista', by: 'mucho' }])).toThrow(/by must be a number/);
  });
});
