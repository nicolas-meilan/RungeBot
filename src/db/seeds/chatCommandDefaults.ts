import fs from 'fs';
import path from 'path';
import logger from '../../utils/logger';
import {
  getChatCommandEndpointPositionalArgumentNames,
} from '../../services/chatCommandExecutor';
import {
  CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
} from '../chatCommands';
import { all, run } from './database';
import { loadSeedCommands, normalizeSeedAlias } from './chatCommandData';

type ChatCommandDefaultSeed = {
  aliases: string[];
  lookupValue: string;
  targetField: string;
  values: Record<string, string>;
};

const loadChatCommandDefaults = (): ChatCommandDefaultSeed[] => {
  const commandByAlias = new Map<string, ReturnType<typeof loadSeedCommands>[number]>();
  for (const command of loadSeedCommands()) {
    for (const alias of command.aliases) commandByAlias.set(alias, command);
  }

  const defaultsPath = path.resolve(__dirname, '../../../data/chat-command-defaults.json');
  const parsedDefaults: unknown = JSON.parse(fs.readFileSync(defaultsPath, 'utf8'));
  if (!Array.isArray(parsedDefaults)) throw new Error('Chat command default seed file must contain an array.');

  return parsedDefaults.map((entry: unknown): ChatCommandDefaultSeed => {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid chat command default in seed file.');
    const seed = entry as Partial<ChatCommandDefaultSeed>;
    if (
      !Array.isArray(seed.aliases)
      || seed.aliases.length === 0
      || seed.aliases.some((alias) => typeof alias !== 'string')
      || typeof seed.lookupValue !== 'string'
      || seed.lookupValue.trim().toUpperCase() !== 'VOID_ARGUMENTS'
      || seed.targetField !== CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD
      || !seed.values
      || typeof seed.values !== 'object'
      || Array.isArray(seed.values)
    ) {
      throw new Error('Chat command argument defaults require aliases, VOID_ARGUMENTS, and named values.');
    }

    const aliases = seed.aliases.map(normalizeSeedAlias);
    if (new Set(aliases).size !== aliases.length) {
      throw new Error('Chat command default aliases must be unique.');
    }
    const command = commandByAlias.get(aliases[0]);
    if (
      !command
      || typeof command.value === 'string'
      || aliases.some((alias) => commandByAlias.get(alias) !== command)
    ) {
      throw new Error('Chat command defaults must reference aliases of one seeded endpoint command.');
    }

    const requiredArguments = getChatCommandEndpointPositionalArgumentNames(command.value);
    const values: Record<string, string> = {};
    for (const [rawName, rawValue] of Object.entries(seed.values)) {
      const name = rawName.trim().toLowerCase();
      const value = typeof rawValue === 'string' ? rawValue.trim() : '';
      if (
        !/^[a-z][a-z0-9_]*$/.test(name)
        || !value
        || value.length > 500
        || name in values
      ) {
        throw new Error('Chat command default values must be non-empty named strings.');
      }
      values[name] = value;
    }
    if (
      Object.keys(values).length !== requiredArguments.length
      || requiredArguments.some((name) => !(name in values))
    ) {
      throw new Error('Chat command argument defaults must provide each required endpoint argument.');
    }

    return {
      aliases,
      lookupValue: CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
      targetField: CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD,
      values,
    };
  });
};

export const seedEndpointArgumentDefaultsForOwner = async (userId: number, force = false): Promise<void> => {
  for (const defaults of loadChatCommandDefaults()) {
    const placeholders = defaults.aliases.map(() => '?').join(', ');
    const aliases = await all<{ chat_command_value_id: number }>(`
      SELECT chat_command_value_id
      FROM chat_command_alias
      WHERE user_id = ? AND alias IN (${placeholders})
    `, [userId, ...defaults.aliases]);
    const commandValueIds = new Set(aliases.map(({ chat_command_value_id }) => chat_command_value_id));
    if (commandValueIds.size !== 1) {
      if (commandValueIds.size > 1) {
        logger.warn(`Skipping conflicting command defaults: ${defaults.aliases.join(', ')}`);
      }
      continue;
    }

    await run(`
      INSERT ${force ? 'OR REPLACE' : 'OR IGNORE'} INTO chat_command_default_value
        (chat_command_value_id, lookup_value, target_field, values_json)
      VALUES (?, ?, ?, ?)
    `, [
      aliases[0].chat_command_value_id,
      defaults.lookupValue,
      defaults.targetField,
      JSON.stringify(defaults.values),
    ]);
  }
};
