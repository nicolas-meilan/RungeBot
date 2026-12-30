import { describe, expect, it } from 'vitest';
import type { Command, CreateCommand } from '@runge-bot/contracts/channels';
import { fitSubcommands, isSameDefinition, twitchPreset, twitchPresets } from '../../apps/web/src/content/commands/twitchPresets';

const ROLES = ['BASIC', 'SUBSCRIPTOR', 'VIP', 'MOD', 'BOT'];
const preset = twitchPreset('en', 'followage-of');
const userId = preset.subcommands[0]!;
const store = (command: CreateCommand, changes: Partial<Command> = {}): Command => ({
  id: 1, description: '', allowedRoles: ['BASIC'], isSubcommand: true, counter: 0, ...command, ...changes,
});
const taken = store({ aliases: ['userid'], definition: { response: 'hi' } });
/** The name the preset calls its subcommand by, in both places it appears. */
const calledName = (stored: Command[]) => {
  const { command, subcommands } = fitSubcommands(preset, stored);
  const alias = subcommands[0]!.aliases[0]!;
  expect(JSON.stringify(command.definition)).toContain(`(!${alias} {user})`);
  return alias;
};

describe('the subcommands of a Twitch preset', () => {
  it('are found by what they do, under any name', () => {
    expect(calledName([])).toBe('userid');
    expect(calledName([store(userId)])).toBe('userid');
    expect(calledName([store(userId, { aliases: ['findid'] })])).toBe('findid');
    expect(calledName([taken, store(userId, { aliases: ['findid'] })])).toBe('findid');
    expect(calledName([store(userId, { aliases: ['findid'] }), store(userId)])).toBe('userid');
  });

  it('are the same with another description, error text, or the default separator', () => {
    const definition = { ...userId.definition, argumentSeparator: '/', request: { ...userId.definition.request, error: 'Nope' } };
    expect(calledName([store(userId, { description: 'Mine', definition })])).toBe('userid');
  });

  it('get a free name when the one with theirs cannot be used', () => {
    expect(calledName([taken])).toBe('userid2');
    expect(calledName([taken, { ...taken, aliases: ['userid2'] }])).toBe('userid3');
    expect(calledName([store(userId, { allowedRoles: ['MOD'] })])).toBe('userid2');
    expect(calledName([store(userId, { isSubcommand: false })])).toBe('userid2');
    expect(calledName([store(userId, { definition: { ...userId.definition, request: { ...userId.definition.request, headers: {} } } })])).toBe('userid2');
  });

  it('keep their own calls when one has the original name of another', () => {
    const resolve = twitchPreset('en', 'resolve-prediction');
    const [predictionId, winnerId] = resolve.subcommands;
    const { command } = fitSubcommands(resolve, [store(predictionId!, { aliases: ['winnerid'] }), store(winnerId!, { id: 2, aliases: ['predictionid'] })]);
    expect(command.definition.request).toMatchObject({ body: { id: '{command=(!winnerid)}', winning_outcome_id: '{command=(!predictionid {winner})}' } });
  });
});

describe.each(['es', 'en'] as const)('every Twitch preset (%s)', (language) => {
  it.each(twitchPresets(language).map((each) => [each.id, each] as const))('%s is complete: valid roles, and only the subcommands it calls', (_id, { command, subcommands }) => {
    expect(command.allowedRoles!.every((role) => ROLES.includes(role))).toBe(true);
    expect(command.description).toBeTruthy();
    const called = [...JSON.stringify(command.definition).matchAll(/\{command=\(!(\w+)/g)].map(([, alias]) => alias);
    expect([...new Set(called)].sort()).toEqual(subcommands.map(({ aliases }) => aliases[0]).sort());
    expect(subcommands.every(({ isSubcommand }) => isSubcommand)).toBe(true);
  });

  it.each(twitchPresets(language).map((each) => [each.id, each] as const))('%s stays as it is in an empty channel', (_id, each) => {
    expect(fitSubcommands(each, [])).toEqual(each);
  });

  it('never takes one preset for another', () => {
    const presets = twitchPresets(language);
    for (const first of presets) {
      expect(presets.filter(({ command }) => isSameDefinition(first.command.definition, command.definition)).map(({ id }) => id)).toEqual([first.id]);
    }
  });
});
