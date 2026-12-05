import { beforeEach, describe, expect, it } from 'vitest';
import { bootSchemaOnly, execute, query, getBootedRepos } from '../../helpers/app';
import { getTestDatabase, openTestDatabase } from '../../setup/testDatabase';

beforeEach(async () => {
  await bootSchemaOnly();
});

describe('schema', () => {
  it('creates every table', async () => {
    const tables = (await query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )).map(({ name }) => name);
    expect(tables).toEqual([
      'bot',
      'chat_builtin_command_permission',
      'chat_channel_settings',
      'chat_command_alias',
      'chat_command_default_value',
      'chat_command_value',
      'chat_event',
      'chat_list',
      'chat_list_item',
      'chat_permission_access',
      'chat_permission_role',
      'chat_permission_role_alias',
      'chat_timer',
      'oauth_tokens',
      'user',
      'user_variable',
    ]);
  });

  it('can run again on an existing database without changing it', async () => {
    await execute('INSERT INTO "user" (twitch_id, username, twitch_username) VALUES (?, ?, ?)', ['1', 'someone', 'someone']);
    const { initializeDatabase } = await import('../../../src/db/schema');
    await initializeDatabase(getTestDatabase());
    expect(await query('SELECT twitch_id, username, twitch_username FROM "user"'))
      .toEqual([{ twitch_id: '1', username: 'someone', twitch_username: 'someone' }]);
  });

  it('rolls back and reports the error when a statement fails', async () => {
    const db = await openTestDatabase();
    // An index cannot take the name of a table, even with IF NOT EXISTS: the last statements fail.
    await execute('CREATE TABLE idx_oauth_tokens_user_id (id INTEGER)');
    const { initializeDatabase } = await import('../../../src/db/schema');

    await expect(initializeDatabase(db)).rejects.toThrow('there is already a table named idx_oauth_tokens_user_id');
    expect(await query("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")).toEqual([{ name: 'idx_oauth_tokens_user_id' }]);
  });

  it('enforces the data rules with constraints', async () => {
    await execute('INSERT INTO "user" (twitch_id, username, twitch_username) VALUES (?, ?, ?)', ['1', 'someone', 'someone']);
    await expect(execute('INSERT INTO "user" (twitch_id, username, twitch_username) VALUES (?, ?, ?)', ['2', 'SOMEONE', 'other']))
      .rejects.toThrow(/UNIQUE/);
    await expect(execute('INSERT INTO "user" (twitch_id, username, twitch_username) VALUES (?, ?, ?)', ['2', 'other', 'SOMEONE']))
      .rejects.toThrow(/UNIQUE/);
    await expect(execute('INSERT INTO "user" (twitch_id, username) VALUES (?, ?)', ['3', 'third']))
      .rejects.toThrow(/NOT NULL/);
    await expect(execute('INSERT INTO chat_timer (user_id, name, interval_minutes, action) VALUES (1, ?, 5, ?)', ['Bad Name', 'x']))
      .rejects.toThrow(/CHECK/);
    await expect(execute('INSERT INTO chat_timer (user_id, name, interval_minutes, action) VALUES (1, ?, 0, ?)', ['ok', 'x']))
      .rejects.toThrow(/CHECK/);
    await expect(execute('INSERT INTO user_variable (user_id, name, value) VALUES (1, ?, ?)', ['lower', 'v']))
      .rejects.toThrow(/CHECK/);
    await expect(execute('INSERT INTO chat_event (user_id, source_type, event_key, action) VALUES (1, ?, ?, ?)', ['other', 'x', 'y']))
      .rejects.toThrow(/CHECK/);
  });

  it('deletes everything a user owns when the user is deleted', async () => {
    await execute('INSERT INTO "user" (twitch_id, username, twitch_username) VALUES (?, ?, ?)', ['1', 'someone', 'someone']);
    await execute('INSERT INTO chat_timer (user_id, name, interval_minutes, action) VALUES (1, ?, 5, ?)', ['t', 'x']);
    await execute('INSERT INTO chat_list (user_id, name) VALUES (1, ?)', ['queue']);
    await execute('INSERT INTO chat_list_item (list_id, position, data_json) VALUES (1, 0, ?)', ['{}']);
    await execute('DELETE FROM "user" WHERE id = 1');
    expect(await query('SELECT * FROM chat_timer')).toEqual([]);
    expect(await query('SELECT * FROM chat_list_item')).toEqual([]);
  });
});

describe('users', () => {
  it('creates a user with a normalized username and finds it by ID or username', async () => {
    const users = getBootedRepos().users;
    const user = await users.ensureUser(' 42 ', '@Some_One');
    expect(user).toEqual({ id: expect.any(Number), twitchId: '42', username: 'some_one', twitchUsername: 'some_one' });
    await expect(users.getUserByTwitchId('42')).resolves.toEqual(user);
    await expect(users.getUserByUsername('SOME_ONE')).resolves.toEqual(user);
    await expect(users.getUserByUsername('@some_one')).resolves.toEqual(user);
  });

  it('keeps the same row and updates the username when a Twitch user renames', async () => {
    const users = getBootedRepos().users;
    const first = await users.ensureUser('42', 'old_name');
    const renamed = await users.ensureUser('42', 'new_name');
    expect(renamed).toEqual({ ...first, username: 'new_name', twitchUsername: 'new_name' });
    await expect(users.getUserByUsername('old_name')).resolves.toBeUndefined();
  });

  it('rejects missing IDs and invalid usernames', async () => {
    const users = getBootedRepos().users;
    await expect(users.ensureUser('  ', 'name')).rejects.toThrow('A Twitch user ID and username are required.');
    await expect(users.ensureUser('1', 'bad name')).rejects.toThrow('A Twitch user ID and username are required.');
    await expect(users.getUserByUsername('bad name')).resolves.toBeUndefined();
    await expect(users.getUserByTwitchId('404')).resolves.toBeUndefined();
  });
});

describe('tokens', () => {
  const STREAMER = { user_id: '1001', login: 'streamer' };
  const BOT = { user_id: '2002', login: 'botty' };

  it('stores one pair of tokens per account, encrypted, creating or renaming the user', async () => {
    const { tokens } = getBootedRepos();
    const user = await tokens.saveAccountTokens(BOT, { access_token: 'access-1', refresh_token: 'refresh-1' });
    expect(user).toMatchObject({ twitchId: '2002', twitchUsername: 'botty' });
    await tokens.saveAccountTokens({ ...BOT, login: 'Botty_New' }, { access_token: 'access-2', refresh_token: 'refresh-2' });

    await expect(tokens.loadAccountTokens('2002')).resolves.toEqual({ access_token: 'access-2', refresh_token: 'refresh-2' });
    const rows = await query<Record<string, string>>('SELECT * FROM oauth_tokens');
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toMatch(/access-2|refresh-2/);
    expect(rows[0].access_token).toMatch(/^v1:/);
    expect(rows[0].access_token).not.toBe(rows[0].refresh_token);
    expect(await query('SELECT twitch_id, username FROM "user"')).toEqual([{ twitch_id: '2002', username: 'botty_new' }]);
  });

  it('returns nothing for accounts without tokens', async () => {
    const { tokens, users } = getBootedRepos();
    await expect(tokens.loadAccountTokens('404')).resolves.toBeUndefined();
    await users.ensureUser('9', 'no_tokens');
    await expect(tokens.loadAccountTokens('9')).resolves.toBeUndefined();
  });

  it('deletes the tokens of one account and says whether it had any', async () => {
    const { tokens } = getBootedRepos();
    await tokens.saveAccountTokens(STREAMER, { access_token: 'a', refresh_token: 'r' });
    await tokens.saveAccountTokens(BOT, { access_token: 'b', refresh_token: 'r' });
    await expect(tokens.deleteAccountTokens('1001')).resolves.toBe(true);
    await expect(tokens.deleteAccountTokens('1001')).resolves.toBe(false);
    await expect(tokens.deleteAccountTokens('404')).resolves.toBe(false);
    await expect(tokens.loadAccountTokens('1001')).resolves.toBeUndefined();
    await expect(tokens.loadAccountTokens('2002')).resolves.toBeDefined();
  });

  it('does not delete a bot that still chats in a channel', async () => {
    const { users, channels } = getBootedRepos();
    const owner = await users.ensureUser(STREAMER.user_id, STREAMER.login);
    const bot = await users.ensureUser(BOT.user_id, BOT.login);
    await channels.assignBotToChannel(owner.id, await channels.ensureBot(bot.id));
    await expect(execute('DELETE FROM "user" WHERE twitch_id = ?', [BOT.user_id])).rejects.toThrow(/FOREIGN KEY/);
    await execute('DELETE FROM "user" WHERE twitch_id = ?', [STREAMER.user_id]);
    await execute('DELETE FROM "user" WHERE twitch_id = ?', [BOT.user_id]);
    expect(await query('SELECT * FROM bot')).toEqual([]);
  });
});

describe('account roles', () => {
  it('says whether an account owns a channel and whether it is the bot of any channel', async () => {
    const { users, channels } = getBootedRepos();
    const owner = await users.ensureUser('1001', 'streamer');
    const other = await users.ensureUser('3003', 'other');
    const nobody = await users.ensureUser('9', 'nobody');
    await channels.ensureChannelSettings(owner.id);
    await expect(channels.getAccountRoles(owner.id)).resolves.toEqual({ broadcaster: true, bot: false });

    // streamer is also the bot of other's channel.
    await channels.assignBotToChannel(other.id, await channels.ensureBot(owner.id));
    await expect(channels.getAccountRoles(owner.id)).resolves.toEqual({ broadcaster: true, bot: true });
    await expect(channels.getAccountRoles(other.id)).resolves.toEqual({ broadcaster: true, bot: false });
    await expect(channels.getAccountRoles(nobody.id)).resolves.toEqual({ broadcaster: false, bot: false });
  });

  it('counts a bot row as a bot only while it is assigned to a channel', async () => {
    const { users, channels } = getBootedRepos();
    const bot = await users.ensureUser('2002', 'botty');
    await channels.ensureBot(bot.id);
    await expect(channels.getAccountRoles(bot.id)).resolves.toEqual({ broadcaster: false, bot: false });
  });

  it('finds a channel by its overlay token and regenerates the token', async () => {
    const { users, channels } = getBootedRepos();
    const owner = await users.ensureUser('1001', 'streamer');
    const nobody = await users.ensureUser('9', 'nobody');
    await channels.ensureChannelSettings(owner.id);
    const token = await channels.getOverlayToken(owner.id);
    expect(token).toMatch(/^[\w-]{43}$/);
    await expect(channels.getChannelIdByOverlayToken(token!)).resolves.toBe(owner.id);
    await expect(channels.getChannelIdByOverlayToken('x'.repeat(43))).resolves.toBeUndefined();
    await expect(channels.getChannelIdByOverlayToken(`${token}'`)).resolves.toBeUndefined();
    await expect(channels.getOverlayToken(nobody.id)).resolves.toBeUndefined();

    const regenerated = await channels.regenerateOverlayToken(owner.id);
    expect(regenerated).toMatch(/^[\w-]{43}$/);
    expect(regenerated).not.toBe(token);
    await expect(channels.getOverlayToken(owner.id)).resolves.toBe(regenerated);
    await expect(channels.getChannelIdByOverlayToken(token!)).resolves.toBeUndefined();
    await expect(channels.regenerateOverlayToken(nobody.id)).rejects.toThrow('The broadcaster has no channel.');
  });
});

describe('user variables', () => {
  it('stores values encrypted, lists only names, and decrypts by Twitch ID', async () => {
    const users = getBootedRepos().users;
    const variables = getBootedRepos().userVariables;
    const user = await users.ensureUser('1001', 'streamer');

    await expect(variables.setUserVariable(user.id, 'weather key', '  abc123  ')).resolves.toBe('WEATHER_KEY');
    await variables.setUserVariable(user.id, 'ANOTHER', 'zzz');
    await variables.setUserVariable(user.id, 'weather_key', 'replaced');

    await expect(variables.getUserVariableNames(user.id)).resolves.toEqual(['ANOTHER', 'WEATHER_KEY']);
    await expect(variables.getUserVariableValue('1001', 'WEATHER_KEY')).resolves.toBe('replaced');
    await expect(variables.getUserVariableValue('1001', 'MISSING')).resolves.toBeUndefined();
    await expect(variables.getUserVariableValue('9999', 'WEATHER_KEY')).resolves.toBeUndefined();
    expect(JSON.stringify(await query('SELECT value FROM user_variable'))).not.toContain('replaced');
  });

  it('removes variables and reports whether they existed', async () => {
    const users = getBootedRepos().users;
    const variables = getBootedRepos().userVariables;
    const user = await users.ensureUser('1001', 'streamer');
    await variables.setUserVariable(user.id, 'KEY', 'v');

    await expect(variables.removeUserVariable(user.id, 'key')).resolves.toBe(true);
    await expect(variables.removeUserVariable(user.id, 'key')).resolves.toBe(false);
  });

  it('validates names and values', async () => {
    const users = getBootedRepos().users;
    const variables = getBootedRepos().userVariables;
    const user = await users.ensureUser('1001', 'streamer');
    await expect(variables.setUserVariable(user.id, '1bad', 'v')).rejects.toThrow('Invalid variable name');
    await expect(variables.setUserVariable(user.id, 'TWITCH_APP_CLIENT_ID', 'v')).rejects.toThrow('is a built-in variable');
    await expect(variables.setUserVariable(user.id, 'OK', '   ')).rejects.toThrow('Variable values must contain');
  });
});
