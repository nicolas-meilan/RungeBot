import fs from 'fs';
import path from 'path';
import {
  getChatCommandEndpointPositionalArgumentNames,
} from '../../services/chatCommandExecutor';
import {
  CHAT_COMMAND_DEFAULT_RESULT_FIELD,
  CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
  normalizeChatCommandDefaultLookup,
  sanitizeChatCommandDefaultText,
} from '../chatCommands';
import { all, run } from './database';
import { loadSeedCommands, normalizeSeedAlias } from './chatCommandData';

type ChatCommandDefaultSeed = {
  alias: string;
  lookupValues: string[];
  targetField: string;
  values: Record<string, string | string[]>;
};

const loadChatCommandDefaults = (): ChatCommandDefaultSeed[] => {
  const commandByAlias = new Map<string, ReturnType<typeof loadSeedCommands>[number]>();
  for (const command of loadSeedCommands()) {
    for (const alias of command.aliases) commandByAlias.set(alias, command);
  }

  const defaultsPaths = [
    'chat-command-defaults.json',
    'game-defaults.json',
  ].map((filename) => path.resolve(__dirname, `../../../data/${filename}`));
  const parsedDefaults = defaultsPaths.flatMap((defaultsPath) => {
    const parsed: unknown = JSON.parse(fs.readFileSync(defaultsPath, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error(`Chat command default seed file ${path.basename(defaultsPath)} must contain an array.`);
    return parsed;
  });

  return parsedDefaults.flatMap((entry: unknown): ChatCommandDefaultSeed[] => {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid chat command default in seed file.');
    const seed = entry as Partial<ChatCommandDefaultSeed>;
    const rawLookupValues = Array.isArray(seed.lookupValues) ? seed.lookupValues : [];
    if (
      typeof seed.alias !== 'string'
      || !seed.alias.trim()
      || rawLookupValues.length === 0
      || rawLookupValues.some((lookup) => typeof lookup !== 'string' || !lookup.trim())
      || typeof seed.targetField !== 'string'
      || !seed.values
      || typeof seed.values !== 'object'
      || Array.isArray(seed.values)
    ) {
      throw new Error('Chat command defaults require one command alias, lookup values, a target field, and values.');
    }

    const alias = normalizeSeedAlias(seed.alias);
    const command = commandByAlias.get(alias);
    if (
      !command
      || typeof command.value === 'string'
    ) {
      throw new Error('Chat command defaults must reference one seeded endpoint command.');
    }

    const requiredArguments = getChatCommandEndpointPositionalArgumentNames(command.value);
    const targetField = seed.targetField.trim().toLowerCase();
    if (
      targetField !== CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD
      && targetField !== CHAT_COMMAND_DEFAULT_RESULT_FIELD
      && !/^[a-z][a-z0-9_]*$/.test(targetField)
    ) {
      throw new Error('Invalid chat command default target field.');
    }
    const lookupValues = [...new Set(rawLookupValues.map(normalizeChatCommandDefaultLookup))];
    if (lookupValues.some((lookup) => !lookup)) throw new Error('Invalid chat command default lookup value.');
    const values: Record<string, string | string[]> = {};
    for (const [rawName, rawValue] of Object.entries(seed.values)) {
      const name = rawName.trim().toLowerCase();
      const normalizeValue = (value: unknown): string => {
        if (typeof value !== 'string') throw new Error('Chat command default values must be strings.');
        const normalized = sanitizeChatCommandDefaultText(value);
        if (!normalized || normalized.length > 500) {
          throw new Error('Chat command default values must contain between 1 and 500 characters.');
        }
        return normalized;
      };
      if (
        (name !== CHAT_COMMAND_DEFAULT_RESULT_FIELD && !/^[a-z][a-z0-9_]*$/.test(name))
        || name in values
      ) {
        throw new Error('Invalid chat command default field.');
      }
      values[name] = Array.isArray(rawValue)
        ? rawValue.map(normalizeValue)
        : normalizeValue(rawValue);
    }
    if (targetField === CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD) {
      if (
        lookupValues.length !== 1
        || lookupValues[0] !== CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP
        || Object.keys(values).length !== requiredArguments.length
        || requiredArguments.some((name) => !(name in values) || Array.isArray(values[name]))
      ) {
        throw new Error('Chat command argument defaults must provide each required endpoint argument.');
      }
    } else if (targetField === CHAT_COMMAND_DEFAULT_RESULT_FIELD) {
      const resultValue = values[CHAT_COMMAND_DEFAULT_RESULT_FIELD];
      if (Object.keys(values).length !== 1 || typeof resultValue !== 'string') {
        throw new Error('Chat command result defaults require one string result value.');
      }
    }

    return lookupValues.map((lookupValue) => ({
      alias,
      lookupValues: [lookupValue],
      targetField,
      values,
    }));
  });
};

export const seedChatCommandDefaultValuesForOwner = async (userId: number, force = false): Promise<void> => {
  for (const defaults of loadChatCommandDefaults()) {
    const commandRows = await all<{ chat_command_value_id: number }>(`
      SELECT chat_command_value_id
      FROM chat_command_alias
      WHERE user_id = ? AND alias = ?
    `, [userId, defaults.alias]);
    if (commandRows.length !== 1) continue;

    await run(`
      INSERT ${force ? 'OR REPLACE' : 'OR IGNORE'} INTO chat_command_default_value
        (chat_command_value_id, lookup_value, target_field, values_json)
      VALUES (?, ?, ?, ?)
    `, [
      commandRows[0].chat_command_value_id,
      defaults.lookupValues[0],
      defaults.targetField,
      JSON.stringify(defaults.values),
    ]);
  }
};
