import { describe, expect, it } from 'vitest';
import { toCommandBody, toCommandForm } from '../../apps/web/src/content/commands/commandForm';
import { twitchPresets } from '../../apps/web/src/content/commands/twitchPresets';

// The command editor turns a preset into text fields and back: nothing may be lost on the way.
describe.each(['es', 'en'] as const)('every Twitch preset in the form (%s)', (language) => {
  it.each(twitchPresets(language).map(({ id, command }) => [id, command] as const))('%s is saved as it is', (_id, command) => {
    expect(toCommandBody(toCommandForm(command))).toEqual({
      ...command, aliases: command.aliases.map((alias) => `!${alias}`), isSubcommand: false,
    });
  });
});
