import fs from 'fs';
import path from 'path';
import { UserRole } from '../../actions/userRoles';
import {
  ChatCommandEndpoint,
  parseChatCommandEndpointValue,
  parseChatCommandTextValue,
  validateChatCommandEndpoint,
} from '../../services/chatCommandExecutor';

export type SeedCommand = {
  aliases: string[];
  value: string | ChatCommandEndpoint;
  description: string;
  requiredRole: UserRole;
  isSubcommand: boolean;
};

export const normalizeSeedAlias = (alias: string): string => {
  const normalized = alias.trim().toLowerCase().replace(/^!/, '');
  if (!/^[a-z0-9]+$/.test(normalized)) {
    throw new Error(`Invalid seeded command alias "${alias}".`);
  }
  return normalized;
};

export const loadSeedCommands = (): SeedCommand[] => {
  const seedPath = path.resolve(__dirname, '../../../data/chat-commands.json');
  const parsed: unknown = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('Chat command seed file must contain an array.');

  return parsed.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid chat command in seed file.');
    const command = entry as Partial<SeedCommand>;
    if (
      !Array.isArray(command.aliases)
      || command.aliases.some((alias) => typeof alias !== 'string')
      || (typeof command.value !== 'string' && (!command.value || typeof command.value !== 'object'))
      || typeof command.description !== 'string'
      || !command.description.trim()
    ) {
      throw new Error('Seeded chat commands require aliases, a value, and a description.');
    }

    const requiredRole = command.requiredRole || UserRole.BASIC;
    const isSubcommand = command.isSubcommand ?? false;
    if (!Object.values(UserRole).includes(requiredRole)) {
      throw new Error(`Unsupported permission "${requiredRole}" in chat command seed.`);
    }
    if (typeof isSubcommand !== 'boolean') {
      throw new Error('Seeded chat command subcommand flags must be booleans.');
    }
    // Text commands with argument options are objects with "response" and no url/method; they are
    // stored as their JSON string, like any other text command.
    const textDefinition = command.value && typeof command.value === 'object'
      && !('url' in command.value) && !('method' in command.value)
      ? parseChatCommandTextValue(JSON.stringify(command.value))
      : undefined;
    const endpoint = textDefinition
      ? undefined
      : typeof command.value === 'string'
        ? parseChatCommandEndpointValue(command.value)
        : command.value;
    if (endpoint) validateChatCommandEndpoint(endpoint);
    if (!endpoint && !textDefinition && typeof command.value !== 'string') {
      throw new Error('Seeded command definitions must be text, a text object with response, or a URL request object.');
    }
    const value = endpoint || (textDefinition ? JSON.stringify(textDefinition) : command.value as string);
    if (
      typeof value === 'string'
      && !value.trim()
      && !command.aliases.some((alias) => alias.trim().toLowerCase().replace(/^!/, '') === 'tts')
    ) {
      throw new Error('Seeded text commands require a non-empty value.');
    }

    return {
      aliases: command.aliases.map(normalizeSeedAlias),
      value,
      description: command.description,
      requiredRole,
      isSubcommand,
    };
  });
};
