import type { ExportedCommand, ExportedData, ExportedList } from '../domain/dataTransfer';

const stringsIn = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value && typeof value === 'object') return Object.values(value).flatMap(stringsIn);
  return [];
};

const referencedAliases = (value: unknown): string[] => stringsIn(value).flatMap((text) => (
  [...text.matchAll(/\{(?:command|withevent)\s*=\s*\(\s*!([a-z0-9]+)/gi)].map((match) => match[1]!.toLowerCase())
));

const referencedLists = (value: unknown): string[] => stringsIn(value).flatMap((text) => (
  [...text.matchAll(/\{LIST\.([^.{}]+)\./gi)].map((match) => match[1]!.trim().replace(/\s+/g, '_').toLowerCase())
));

const commandAliases = (command: ExportedCommand): string[] => command.aliases.map((alias) => alias.replace(/^!/, '').toLowerCase());
const listName = (list: ExportedList): string => list.name.trim().replace(/\s+/g, '_').toLowerCase();

/** Exports one command and every stored command/list it references, including transitive references. */
export const exportCommandTree = (data: ExportedData, rootAlias: string): ExportedData | undefined => {
  const commandsByAlias = new Map(data.commands.flatMap((command) => commandAliases(command).map((alias) => [alias, command] as const)));
  const listsByName = new Map(data.lists.map((list) => [listName(list), list] as const));
  const includedCommands = new Set<ExportedCommand>();
  const includedLists = new Set<ExportedList>();
  const pendingCommands: ExportedCommand[] = [];
  const pendingLists: ExportedList[] = [];
  const root = commandsByAlias.get(rootAlias.replace(/^!/, '').toLowerCase());
  if (!root) return undefined;
  pendingCommands.push(root);

  while (pendingCommands.length || pendingLists.length) {
    while (pendingCommands.length) {
      const command = pendingCommands.pop()!;
      if (includedCommands.has(command)) continue;
      includedCommands.add(command);
      for (const alias of referencedAliases(command)) {
        const dependency = commandsByAlias.get(alias);
        if (dependency && !includedCommands.has(dependency)) pendingCommands.push(dependency);
      }
      for (const name of referencedLists(command)) {
        const dependency = listsByName.get(name);
        if (dependency && !includedLists.has(dependency)) pendingLists.push(dependency);
      }
    }

    while (pendingLists.length) {
      const list = pendingLists.pop()!;
      if (includedLists.has(list)) continue;
      includedLists.add(list);
      for (const alias of referencedAliases(list.onExpire)) {
        const dependency = commandsByAlias.get(alias);
        if (dependency && !includedCommands.has(dependency)) pendingCommands.push(dependency);
      }
      for (const name of referencedLists(list.onExpire)) {
        const dependency = listsByName.get(name);
        if (dependency && !includedLists.has(dependency)) pendingLists.push(dependency);
      }
    }
  }

  return {
    commands: data.commands.filter((command) => includedCommands.has(command)),
    events: [],
    timers: [],
    lists: data.lists.filter((list) => includedLists.has(list)),
  };
};
