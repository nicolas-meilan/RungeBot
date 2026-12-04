import { getBotTokens, getBroadcastTokens } from './twitch/auth';
import {
  BUILTIN_REQUEST_VARIABLES,
  RequestVariableDefinition,
  getRequestVariableDefinition,
} from '../configuration/chatCommandVariables';
import { getAppConfig } from '../config/appConfig';
import { ChannelContext, TwitchAccount } from '../domain/channel';

export const getChatCommandVariableDefinition = (
  name: string,
): RequestVariableDefinition | undefined => getRequestVariableDefinition(name);

/** Request variables referenced as {NAME}: built-in ones and uppercase user variables. */
export const findChatCommandVariableReferences = (source: string): string[] => (
  [...source.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)]
    .map((match) => match[1])
    .filter((name) => getRequestVariableDefinition(name) !== undefined)
);

/** Built-in request variables must always be written in braces. */
export const assertDeclaredVariablesAreBraced = (source: string): void => {
  for (const { name } of BUILTIN_REQUEST_VARIABLES) {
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

const readAccountField = (
  account: TwitchAccount | undefined,
  definition: RequestVariableDefinition,
): string | undefined => {
  if (!definition.accountField) throw new Error('Account-backed chat command variables require an account field.');
  return account?.[definition.accountField];
};

const resolveVariableValue = async (
  definition: RequestVariableDefinition,
  channel: ChannelContext | undefined,
): Promise<string | undefined> => {
  switch (definition.source) {
  case 'appClientId':
    return getAppConfig().twitch.clientId;
  case 'botAccessToken':
    return channel && (await getBotTokens(channel.repos, { avoidLogin: true }))?.access_token;
  case 'userAccessToken':
    return channel && (await getBroadcastTokens(channel.repos, { avoidLogin: true }))?.access_token;
  case 'broadcasterAccount':
    return readAccountField(channel?.broadcaster, definition);
  case 'botAccount':
    return readAccountField(channel?.bot, definition);
  case 'userVariable':
    return channel ? channel.repos.userVariables.getUserVariableValue(channel.broadcaster.twitchId, definition.name) : undefined;
  }
};

/** Resolves request variables. Tokens, accounts, and user variables need the channel that runs the command; without one they are unavailable. */
export const resolveChatCommandVariables = async (
  names: Iterable<string>,
  channel: ChannelContext | undefined,
): Promise<Record<string, string>> => {
  const values: Record<string, string> = {};
  for (const name of new Set(names)) {
    const definition = getChatCommandVariableDefinition(name);
    if (!definition) throw new Error(`Chat command variable "${name}" is not declared.`);
    const value = await resolveVariableValue(definition, channel);
    if (!value) {
      throw new Error(definition.source === 'userVariable'
        ? `Variable {${name}} is not set. Set it with: yarn variable:set <twitch-username> ${name} <value>.`
        : `Required chat command variable "{${name}}" is unavailable.`);
    }
    values[name] = value;
  }
  return values;
};
