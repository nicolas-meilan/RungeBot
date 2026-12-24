import { describe, expect, it } from 'vitest';
import { getChatCommandArgumentNames, type ChatCommandDefinition } from '@runge-bot/core/services/chatCommandExecutor';
import { argumentNames, EMPTY_COMMAND_FORM, toCommandBody, toCommandForm } from '../../apps/web/src/content/commands/commandForm';
import { twitchPresets } from '../../apps/web/src/content/commands/twitchPresets';

const definitionOf = (change: Partial<typeof EMPTY_COMMAND_FORM>) => toCommandBody({ ...EMPTY_COMMAND_FORM, aliases: '!x', ...change }).definition;

describe('the arguments of the command form', () => {
  const request = { method: 'POST', headers: { 'X-Key': '{header}' } };
  it.each<[string, Record<string, unknown>]>([
    ['none', { response: 'Hola {USER.displayName} {VALUE} {random=(1,6)}' }],
    ['in the response, once each', { response: '{b} y {a} y {b} {if=({c} = 1, x, y)} {Name} {a b}' }],
    ['of the request first', { response: '{d} {a}', request: { ...request, url: 'https://api.test/{a}?q={b}', body: { x: '{c}', y: { z: '{b}' } }, error: 'No {e}' } }],
  ])('are the ones the engine reads: %s', (_case, definition) => {
    expect(argumentNames(toCommandForm({ aliases: ['x'], definition: definition as ChatCommandDefinition })))
      .toEqual(getChatCommandArgumentNames(definition as ChatCommandDefinition));
  });

  it('are the ones the engine reads in every Twitch preset', () => {
    for (const { command, subcommands } of [...twitchPresets('es'), ...twitchPresets('en')]) {
      for (const { aliases, definition } of [command, ...subcommands]) {
        expect(argumentNames(toCommandForm({ aliases, definition }))).toEqual(getChatCommandArgumentNames(definition as ChatCommandDefinition));
      }
    }
  });

  it('do not count what a request that is off says', () => {
    expect(argumentNames({ ...EMPTY_COMMAND_FORM, response: '{a}', url: 'https://api.test/{b}' })).toEqual(['a']);
  });

  it('are saved with a separator only when there is something to separate', () => {
    expect(definitionOf({ response: '{a} {b}', argumentSeparator: ',' })).toEqual({ response: '{a} {b}', argumentSeparator: ',' });
    expect(definitionOf({ response: '{a} {b}', argumentSeparator: '/' })).toEqual({ response: '{a} {b}' });
    expect(definitionOf({ response: '{a}', argumentSeparator: ',' })).toEqual({ response: '{a}' });
  });

  it('are saved as optional only while the command has them', () => {
    expect(definitionOf({ response: '{a} {b}', optionalArguments: 'gone b' })).toEqual({ response: '{a} {b}', optionalArguments: ['b'] });
    expect(definitionOf({ response: '{a}', optionalArguments: 'gone' })).toEqual({ response: '{a}' });
  });
});
