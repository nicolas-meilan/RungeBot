import fs from 'fs';
import path from 'path';
import { getBotTokens, getBroadcastTokens } from './twitch/auth';

type ChatCommandVariableSource =
  | 'environment'
  | 'botAccessToken'
  | 'userAccessToken'
  | 'runtime';

export type ChatCommandVariableDefinition = {
  name: string;
  source: ChatCommandVariableSource;
  key?: string;
  sensitive: boolean;
  authorizationScheme?: 'Bearer';
};

const variableDefinitionsPath = path.resolve(__dirname, '../../data/chat-command-variables.json');
let definitionsByName: Map<string, ChatCommandVariableDefinition> | undefined;

const loadDefinitions = (): Map<string, ChatCommandVariableDefinition> => {
  if (definitionsByName) return definitionsByName;
  const parsed: unknown = JSON.parse(fs.readFileSync(variableDefinitionsPath, 'utf8'));
  if (!Array.isArray(parsed)) {
    throw new Error('Chat command variable definitions must contain an array.');
  }

  const definitions = new Map<string, ChatCommandVariableDefinition>();
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') {
      throw new Error('Invalid chat command variable definition.');
    }
    const definition = entry as Partial<ChatCommandVariableDefinition>;
    if (
      typeof definition.name !== 'string'
      || !/^[A-Z][A-Z0-9_]*$/.test(definition.name)
      || !['environment', 'botAccessToken', 'userAccessToken', 'runtime'].includes(definition.source || '')
      || typeof definition.sensitive !== 'boolean'
      || (definition.source === 'environment'
        && (typeof definition.key !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(definition.key)))
      || (definition.authorizationScheme !== undefined && definition.authorizationScheme !== 'Bearer')
      || (definition.source !== 'environment' && definition.source !== 'runtime' && !definition.sensitive)
      || (definition.authorizationScheme !== undefined && !definition.sensitive)
      || definitions.has(definition.name)
    ) {
      throw new Error('Chat command variable definitions require unique names and valid sources.');
    }
    definitions.set(definition.name, definition as ChatCommandVariableDefinition);
  }
  definitionsByName = definitions;
  return definitions;
};

export const getChatCommandVariableDefinition = (
  name: string,
): ChatCommandVariableDefinition | undefined => loadDefinitions().get(name);

export const findChatCommandVariableReferences = (source: string): string[] => (
  [...source.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)]
    .map((match) => match[1])
    .filter((name) => loadDefinitions().has(name))
);

export const assertDeclaredVariablesAreBraced = (source: string): void => {
  for (const name of loadDefinitions().keys()) {
    let searchFrom = 0;
    while (true) {
      const index = source.indexOf(name, searchFrom);
      if (index < 0) break;
      const previous = source[index - 1] || '';
      const next = source[index + name.length] || '';
      const hasIdentifierBoundary = !/[A-Za-z0-9_]/.test(previous) && !/[A-Za-z0-9_]/.test(next);
      if (hasIdentifierBoundary && (previous !== '{' || next !== '}')) {
        throw new Error('Declared chat command variables must use braced placeholders.');
      }
      searchFrom = index + name.length;
    }
  }
};

const resolveVariableValue = async (
  definition: ChatCommandVariableDefinition,
): Promise<string | undefined> => {
  switch (definition.source) {
  case 'environment':
    if (!definition.key) throw new Error('Environment-backed chat command variables require an environment key.');
    return process.env[definition.key];
  case 'botAccessToken':
    return (await getBotTokens({ avoidLogin: true }))?.access_token;
  case 'userAccessToken':
    return (await getBroadcastTokens({ avoidLogin: true }))?.access_token;
  case 'runtime':
    return undefined;
  }
};

export const resolveChatCommandVariables = async (
  names: Iterable<string>,
): Promise<Record<string, string>> => {
  const values: Record<string, string> = {};
  for (const name of new Set(names)) {
    const definition = getChatCommandVariableDefinition(name);
    if (!definition) throw new Error(`Chat command variable "${name}" is not declared.`);
    if (definition.source === 'runtime') continue;
    const value = await resolveVariableValue(definition);
    if (!value) throw new Error(`Required chat command variable "{${name}}" is unavailable.`);
    values[name] = value;
  }
  return values;
};
