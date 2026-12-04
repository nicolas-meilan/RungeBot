import { describe, expect, it } from 'vitest';
import {
  getChatEventSourceType,
  normalizeChatEventKey,
  POWER_UP_CLAIM_EVENT_KEY,
  TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE,
} from '../../../src/configuration/chatEvents';
import {
  ADMIN_COMMANDS,
  getAdminCommands,
  getBuiltinCommands,
  getInfoCommands,
  getModDelegableAdminCommands,
  INFO_COMMANDS,
  isAdminCommand,
  isBuiltinCommand,
  isChannelSettingsCommand,
  isInfoCommand,
} from '../../../src/configuration/builtinCommands';
import {
  BUILTIN_REQUEST_VARIABLES,
  CHAT_EVENT_DATA_ARGUMENT,
  getRequestVariableDefinition,
  isBuiltinVariable,
  isRuntimeVariable,
  isUserVariableName,
  MAX_USER_VARIABLE_NAME_LENGTH,
  MAX_USER_VARIABLE_VALUE_LENGTH,
  normalizeUserVariableName,
  normalizeUserVariableValue,
} from '../../../src/configuration/chatCommandVariables';
import { BASE_AUTH_URL, BASE_URL } from '../../../src/configuration/constants';
import {
  BOT_EVENT_COMMAND_EXECUTED,
  BOT_EVENT_PASSWORD,
  BOT_EVENT_WRONG_PASSWORD,
} from '../../../src/configuration/botEvents';

describe('chat events configuration', () => {
  it('normalizes event keys to trimmed lowercase', () => {
    expect(normalizeChatEventKey('  OnSub ')).toBe('onsub');
  });

  it.each(Object.entries(TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE))(
    'maps the Twitch subscription %s and its key %s to the same eventsub key',
    (subscriptionType, eventKey) => {
      expect(getChatEventSourceType(subscriptionType)).toEqual({ sourceType: 'eventsub', eventKey });
      expect(getChatEventSourceType(eventKey.toUpperCase())).toEqual({ sourceType: 'eventsub', eventKey });
    },
  );

  it('treats the Power Up claim key as an eventsub event', () => {
    expect(getChatEventSourceType(' OnPowerUpClaim ')).toEqual({
      sourceType: 'eventsub',
      eventKey: POWER_UP_CLAIM_EVENT_KEY,
    });
  });

  it('treats any other key as the title of a channel-point reward (Power Up)', () => {
    expect(getChatEventSourceType('  Hidratate YA ')).toEqual({ sourceType: 'powerup', eventKey: 'hidratate ya' });
  });
});

describe('built-in commands', () => {
  it('lists info and admin commands without overlaps', () => {
    const info = getInfoCommands();
    const admin = getAdminCommands();
    expect(info).toEqual(Object.values(INFO_COMMANDS));
    expect(admin).toEqual(Object.values(ADMIN_COMMANDS));
    expect(info.filter((command) => (admin as string[]).includes(command))).toEqual([]);
    expect(getBuiltinCommands()).toEqual([...info, ...admin]);
  });

  it('every built-in command is a lowercase !word', () => {
    getBuiltinCommands().forEach((command) => expect(command).toMatch(/^![a-z]+$/));
  });

  it('classifies commands', () => {
    expect(isInfoCommand('!help')).toBe(true);
    expect(isInfoCommand('!addcommand')).toBe(false);
    expect(isAdminCommand('!addcommand')).toBe(true);
    expect(isAdminCommand('!help')).toBe(false);
    expect(isBuiltinCommand('!help')).toBe(true);
    expect(isBuiltinCommand('!addlist')).toBe(true);
    expect(isBuiltinCommand('!HELP')).toBe(false);
    expect(isBuiltinCommand('!custom')).toBe(false);
  });

  it('only the moderator-permission command changes channel settings and it cannot be delegated', () => {
    expect(isChannelSettingsCommand(ADMIN_COMMANDS.ALLOW_MODS_ADMIN_COMMANDS)).toBe(true);
    expect(isChannelSettingsCommand(ADMIN_COMMANDS.ADD_COMMAND)).toBe(false);
    expect(getModDelegableAdminCommands()).not.toContain(ADMIN_COMMANDS.ALLOW_MODS_ADMIN_COMMANDS);
    expect(getModDelegableAdminCommands()).toHaveLength(getAdminCommands().length - 1);
  });
});

describe('chat command variables configuration', () => {
  it('knows the runtime variables', () => {
    expect(isRuntimeVariable('USER')).toBe(true);
    expect(isRuntimeVariable('ENDPOINT_RESPONSE')).toBe(true);
    expect(isRuntimeVariable('user')).toBe(false);
    expect(isRuntimeVariable('toString')).toBe(false);
    expect(CHAT_EVENT_DATA_ARGUMENT).toBe('{DATA}');
  });

  it('knows the built-in request variables', () => {
    BUILTIN_REQUEST_VARIABLES.forEach(({ name }) => expect(isBuiltinVariable(name)).toBe(true));
    expect(isBuiltinVariable('API_KEY')).toBe(false);
  });

  it('marks access tokens as sensitive Bearer credentials and IDs as public', () => {
    expect(getRequestVariableDefinition('TWITCH_BOT_ACCESS_TOKEN')).toMatchObject({
      source: 'botAccessToken',
      sensitive: true,
      authorizationScheme: 'Bearer',
    });
    expect(getRequestVariableDefinition('TWITCH_BROADCASTER_ID')).toMatchObject({
      source: 'broadcasterAccount',
      accountField: 'twitchId',
      sensitive: false,
    });
    expect(getRequestVariableDefinition('TWITCH_BOT_USERNAME')).toMatchObject({
      source: 'botAccount',
      accountField: 'twitchUsername',
      sensitive: false,
    });
  });

  it('treats any other uppercase name as a sensitive user variable', () => {
    expect(getRequestVariableDefinition('API_KEY')).toEqual({ name: 'API_KEY', source: 'userVariable', sensitive: true });
    expect(getRequestVariableDefinition('api_key')).toBeUndefined();
    expect(getRequestVariableDefinition('USER')).toBeUndefined();
    expect(getRequestVariableDefinition('A'.repeat(MAX_USER_VARIABLE_NAME_LENGTH + 1))).toBeUndefined();
  });

  it('recognizes valid user variable names', () => {
    expect(isUserVariableName('MY_KEY_2')).toBe(true);
    expect(isUserVariableName('2KEY')).toBe(false);
    expect(isUserVariableName('_KEY')).toBe(false);
    expect(isUserVariableName('VALUE')).toBe(false);
    expect(isUserVariableName('TWITCH_APP_CLIENT_ID')).toBe(false);
  });

  it('normalizes user variable names to uppercase with underscores', () => {
    expect(normalizeUserVariableName('  my api key ')).toBe('MY_API_KEY');
    expect(normalizeUserVariableName('x'.repeat(MAX_USER_VARIABLE_NAME_LENGTH))).toBe('X'.repeat(MAX_USER_VARIABLE_NAME_LENGTH));
  });

  it.each(['', '1abc', 'bad-name', 'x'.repeat(MAX_USER_VARIABLE_NAME_LENGTH + 1)])(
    'rejects the invalid variable name %j',
    (name) => {
      expect(() => normalizeUserVariableName(name)).toThrow(/Invalid variable name/);
    },
  );

  it('rejects names of built-in variables', () => {
    expect(() => normalizeUserVariableName('twitch_app_client_id')).toThrow('TWITCH_APP_CLIENT_ID is a built-in variable.');
    expect(() => normalizeUserVariableName('value')).toThrow('VALUE is a built-in variable.');
  });

  it('trims values and enforces their length', () => {
    expect(normalizeUserVariableValue('  secret ')).toBe('secret');
    expect(normalizeUserVariableValue('x'.repeat(MAX_USER_VARIABLE_VALUE_LENGTH))).toHaveLength(MAX_USER_VARIABLE_VALUE_LENGTH);
    expect(() => normalizeUserVariableValue('   ')).toThrow(/between 1 and/);
    expect(() => normalizeUserVariableValue('x'.repeat(MAX_USER_VARIABLE_VALUE_LENGTH + 1))).toThrow(/between 1 and/);
  });
});

describe('constants', () => {
  it('points to the Twitch APIs over HTTPS', () => {
    expect(BASE_AUTH_URL).toBe('https://id.twitch.tv');
    expect(BASE_URL).toBe('https://api.twitch.tv');
  });

  it('has distinct overlay event types', () => {
    expect(new Set([BOT_EVENT_PASSWORD, BOT_EVENT_WRONG_PASSWORD, BOT_EVENT_COMMAND_EXECUTED]).size).toBe(3);
  });
});
