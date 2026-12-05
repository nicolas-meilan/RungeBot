import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getAccountTokens: vi.fn() }));
const userVariables = vi.hoisted(() => ({ getUserVariableValue: vi.fn() }));
vi.mock('../../../src/services/twitch/auth', () => auth);

import {
  assertDeclaredVariablesAreBraced,
  findChatCommandVariableReferences,
  getChatCommandVariableDefinition,
  resolveChatCommandVariables,
} from '../../../src/services/chatCommandVariables';
import { createTestChannel } from '../../helpers/app';
import type { Repositories } from '../../../src/db/repositories';

const repos = { userVariables } as unknown as Repositories;
const channel = createTestChannel({ repos });

describe('findChatCommandVariableReferences', () => {
  it('returns built-in request variables and uppercase user variables, in order', () => {
    expect(findChatCommandVariableReferences(
      'https://x.test/{TWITCH_BROADCASTER_ID}?k={API_KEY}&a={name}&u={USER}&t={TWITCH_BOT_ACCESS_TOKEN}',
    )).toEqual(['TWITCH_BROADCASTER_ID', 'API_KEY', 'TWITCH_BOT_ACCESS_TOKEN']);
  });

  it('ignores runtime variables, lowercase arguments, and unbraced names', () => {
    expect(findChatCommandVariableReferences('{VALUE} {name} API_KEY {USER.username}')).toEqual([]);
  });

  it('delegates definitions to the configuration', () => {
    expect(getChatCommandVariableDefinition('TWITCH_APP_CLIENT_ID')).toMatchObject({ source: 'appClientId', sensitive: false });
    expect(getChatCommandVariableDefinition('TWITCH_BOT_USERNAME')).toMatchObject({ source: 'botAccount', accountField: 'twitchUsername' });
    expect(getChatCommandVariableDefinition('value')).toBeUndefined();
  });
});

describe('assertDeclaredVariablesAreBraced', () => {
  it('accepts built-in variables written as {NAME}', () => {
    expect(() => assertDeclaredVariablesAreBraced('Bearer {TWITCH_USER_ACCESS_TOKEN}')).not.toThrow();
  });

  it('rejects built-in variables written without braces', () => {
    expect(() => assertDeclaredVariablesAreBraced('Bearer TWITCH_USER_ACCESS_TOKEN'))
      .toThrow('Declared chat command variables must use braced placeholders.');
    expect(() => assertDeclaredVariablesAreBraced('{TWITCH_APP_CLIENT_ID')).toThrow();
  });

  it('does not confuse longer identifiers that contain a variable name', () => {
    expect(() => assertDeclaredVariablesAreBraced('MY_TWITCH_APP_CLIENT_ID_2 and TWITCH_APP_CLIENT_IDS')).not.toThrow();
  });
});

describe('resolveChatCommandVariables', () => {
  beforeEach(() => {
    auth.getAccountTokens.mockImplementation(async (_repos: unknown, account: { twitchUsername: string }) => (
      { access_token: account.twitchUsername === 'botty' ? 'bot-token' : 'user-token', refresh_token: 'r' }
    ));
    userVariables.getUserVariableValue.mockResolvedValue('api-secret');
  });

  it('resolves each source once, without starting a login', async () => {
    const values = await resolveChatCommandVariables([
      'TWITCH_BOT_ACCESS_TOKEN',
      'TWITCH_USER_ACCESS_TOKEN',
      'TWITCH_APP_CLIENT_ID',
      'TWITCH_BROADCASTER_ID',
      'TWITCH_BROADCASTER_USERNAME',
      'TWITCH_BOT_USER_ID',
      'TWITCH_BOT_USERNAME',
      'API_KEY',
      'API_KEY',
    ], channel);
    expect(values).toEqual({
      TWITCH_BOT_ACCESS_TOKEN: 'bot-token',
      TWITCH_USER_ACCESS_TOKEN: 'user-token',
      TWITCH_APP_CLIENT_ID: 'test-client-id',
      TWITCH_BROADCASTER_ID: '1001',
      TWITCH_BROADCASTER_USERNAME: 'streamer',
      TWITCH_BOT_USER_ID: '2002',
      TWITCH_BOT_USERNAME: 'botty',
      API_KEY: 'api-secret',
    });
    expect(auth.getAccountTokens).toHaveBeenCalledWith(repos, channel.bot);
    expect(auth.getAccountTokens).toHaveBeenCalledWith(repos, channel.broadcaster);
    expect(userVariables.getUserVariableValue).toHaveBeenCalledTimes(1);
    expect(userVariables.getUserVariableValue).toHaveBeenCalledWith('1001', 'API_KEY');
  });

  it('reads the app client ID from the configuration', async () => {
    expect(await resolveChatCommandVariables(['TWITCH_APP_CLIENT_ID'], channel)).toEqual({ TWITCH_APP_CLIENT_ID: 'test-client-id' });
  });

  it('fails when a name is not a request variable', async () => {
    await expect(resolveChatCommandVariables(['lowercase'], channel)).rejects.toThrow('Chat command variable "lowercase" is not declared.');
  });

  it('explains how to set a missing user variable', async () => {
    userVariables.getUserVariableValue.mockResolvedValue(undefined);
    await expect(resolveChatCommandVariables(['API_KEY'], channel))
      .rejects.toThrow('Variable {API_KEY} is not set. Set it with: yarn variable:set <twitch-username> API_KEY <value>.');
  });

  it('fails when a built-in value is unavailable', async () => {
    auth.getAccountTokens.mockResolvedValue(undefined);
    await expect(resolveChatCommandVariables(['TWITCH_BOT_ACCESS_TOKEN'], channel))
      .rejects.toThrow('Required chat command variable "{TWITCH_BOT_ACCESS_TOKEN}" is unavailable.');
  });

  it('reads the accounts and user variables of the channel that runs the command', async () => {
    const other = createTestChannel({
      name: 'other',
      broadcaster: { twitchId: '7007', twitchUsername: 'other' },
      bot: { twitchId: '8008', twitchUsername: 'otherbot' },
      repos,
    });
    await expect(resolveChatCommandVariables(['TWITCH_BROADCASTER_ID', 'TWITCH_BOT_USERNAME', 'API_KEY'], other))
      .resolves.toEqual({ TWITCH_BROADCASTER_ID: '7007', TWITCH_BOT_USERNAME: 'otherbot', API_KEY: 'api-secret' });
    expect(userVariables.getUserVariableValue).toHaveBeenLastCalledWith('7007', 'API_KEY');
  });

  it('leaves account variables unavailable without a channel', async () => {
    await expect(resolveChatCommandVariables(['TWITCH_BROADCASTER_ID'], undefined)).rejects.toThrow(/unavailable/);
    await expect(resolveChatCommandVariables(['TWITCH_APP_CLIENT_ID'], undefined)).resolves.toEqual({ TWITCH_APP_CLIENT_ID: 'test-client-id' });
  });
});
