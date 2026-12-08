import { describe, expect, it } from 'vitest';
import type { ExportedData } from '@runge-bot/core/domain/dataTransfer';
import { exportCommandTree } from '@runge-bot/core/useCases/commandExport';

describe('exportCommandTree', () => {
  it('includes transitive command calls and referenced lists, including list expiration actions', () => {
    const data: ExportedData = {
      commands: [
        { aliases: ['!root'], description: '', definition: { response: '{if=({command=(!inner)} / {LIST.queue.value})}' } },
        { aliases: ['!inner'], description: '', isSubcommand: true, definition: { response: '{withevent=(!leaf)} {LIST.roster.name}' } },
        { aliases: ['!leaf'], description: '', isSubcommand: true, definition: { response: 'Done' } },
        { aliases: ['!expiry'], description: '', isSubcommand: true, definition: { response: 'Expired' } },
        { aliases: ['!unused'], description: '', definition: { response: 'Unrelated' } },
      ],
      events: [],
      timers: [],
      lists: [
        { name: 'queue', isAvailable: true, items: [], onExpire: '{command=(!expiry)}' },
        { name: 'roster', isAvailable: true, items: [] },
        { name: 'unused', isAvailable: true, items: [] },
      ],
    };

    const result = exportCommandTree(data, '!root');

    expect(result?.commands.map(({ aliases }) => aliases[0])).toEqual(['!root', '!inner', '!leaf', '!expiry']);
    expect(result?.lists.map(({ name }) => name)).toEqual(['queue', 'roster']);
    expect(result?.events).toEqual([]);
    expect(result?.timers).toEqual([]);
  });

  it('returns undefined when the requested command is missing', () => {
    expect(exportCommandTree({ commands: [], events: [], timers: [], lists: [] }, 'missing')).toBeUndefined();
  });
});
