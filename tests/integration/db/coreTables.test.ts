import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootSchemaOnly, execute, query } from '../../helpers/app';
import { getTestDatabase } from '../../setup/testDatabase';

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
    await initializeDatabase();
    expect(await query('SELECT twitch_id, username, twitch_username FROM "user"'))
      .toEqual([{ twitch_id: '1', username: 'someone', twitch_username: 'someone' }]);
  });

  it('rolls back and reports the error when a statement fails', async () => {
    const db = getTestDatabase();
    const originalRun = db.run.bind(db);
    const run = vi.spyOn(db, 'run').mockImplementation(((sql: string, ...rest: unknown[]) => {
      if (sql.includes('CREATE TABLE IF NOT EXISTS chat_timer')) {
        const callback = rest.find((value) => typeof value === 'function') as (error: Error | null) => void;
        callback(new Error('disk full'));
        return db;
      }
      return (originalRun as (...args: unknown[]) => unknown)(sql, ...rest);
    }) as typeof db.run);
    const { initializeDatabase } = await import('../../../src/db/schema');

    await expect(initializeDatabase()).rejects.toThrow('disk full');
    expect(run.mock.calls.map(([sql]) => sql)).toContain('ROLLBACK');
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
    const users = await import('../../../src/db/users');
    const user = await users.ensureUser(' 42 ', '@Some_One');
    expect(user).toEqual({ id: expect.any(Number), twitchId: '42', username: 'some_one', twitchUsername: 'some_one' });
    await expect(users.getUserByTwitchId('42')).resolves.toEqual(user);
    await expect(users.getUserByUsername('SOME_ONE')).resolves.toEqual(user);
    await expect(users.getUserByUsername('@some_one')).resolves.toEqual(user);
  });

  it('keeps the same row and updates the username when a Twitch user renames', async () => {
    const users = await import('../../../src/db/users');
    const first = await users.ensureUser('42', 'old_name');
    const renamed = await users.ensureUser('42', 'new_name');
    expect(renamed).toEqual({ ...first, username: 'new_name', twitchUsername: 'new_name' });
    await expect(users.getUserByUsername('old_name')).resolves.toBeUndefined();
  });

  it('rejects missing IDs and invalid usernames', async () => {
    const users = await import('../../../src/db/users');
    await expect(users.ensureUser('  ', 'name')).rejects.toThrow('A Twitch user ID and username are required.');
    await expect(users.ensureUser('1', 'bad name')).rejects.toThrow('A Twitch user ID and username are required.');
    await expect(users.getUserByUsername('bad name')).resolves.toBeUndefined();
    await expect(users.getUserByTwitchId('404')).resolves.toBeUndefined();
  });
});

describe('tokens', () => {
  const STREAMER = { user_id: '1001', login: 'streamer' };
  const BOT = { user_id: '2002', login: 'botty' };

  // The broadcaster logs in first; BOT_USER is the bot of their channel (BROADCAST_USERNAME is "streamer").
  const loginBroadcaster = async () => {
    const tokens = await import('../../../src/db/tokensdb');
    await tokens.saveTokens('streamer', { access_token: 'ua', refresh_token: 'ur' }, STREAMER);
    return tokens;
  };

  it('stores bot tokens encrypted in oauth_tokens, as a user, and assigns the bot to the channel', async () => {
    const tokens = await loginBroadcaster();
    await tokens.saveTokens('BOT_USER', { access_token: 'access-1', refresh_token: 'refresh-1' }, BOT);
    await tokens.saveTokens('BOT_USER', { access_token: 'access-2', refresh_token: 'refresh-2' }, { ...BOT, login: 'botty_new' });

    await expect(tokens.loadTokens('BOT_USER')).resolves.toEqual({ access_token: 'access-2', refresh_token: 'refresh-2' });
    const rows = await query<Record<string, string>>('SELECT * FROM oauth_tokens');
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toMatch(/access-2|refresh-2/);
    for (const row of rows) {
      expect(row.access_token).toMatch(/^v1:/);
      expect(row.access_token).not.toBe(row.refresh_token);
    }
    expect(await query(`
      SELECT users.twitch_id, users.username
      FROM chat_channel_settings AS settings
      JOIN bot ON bot.id = settings.bot_id
      JOIN "user" AS users ON users.id = bot.user_id
    `)).toEqual([{ twitch_id: '2002', username: 'botty_new' }]);
    expect(await query('SELECT COUNT(*) AS bots FROM bot')).toEqual([{ bots: 1 }]);
  });

  it('stores user tokens with the Twitch identity, creating the user and their channel', async () => {
    const tokens = await loginBroadcaster();

    const loaded = await tokens.loadTokens('Streamer');
    expect(loaded).toEqual({ access_token: 'ua', refresh_token: 'ur', userId: expect.any(Number) });
    expect(await query('SELECT twitch_id, username FROM "user"')).toEqual([{ twitch_id: '1001', username: 'streamer' }]);
    expect(JSON.stringify(await query('SELECT * FROM oauth_tokens'))).not.toContain('ua');
    const [settings] = await query<{ bot_id: number | null; overlay_token: string; allow_mod_admin_commands: number | null }>(
      'SELECT bot_id, overlay_token, allow_mod_admin_commands FROM chat_channel_settings',
    );
    expect(settings).toEqual({ bot_id: null, overlay_token: expect.stringMatching(/^[\w-]{43}$/), allow_mod_admin_commands: null });

    await tokens.saveTokens('streamer', { access_token: 'ua2', refresh_token: 'ur2' }, STREAMER);
    expect(await query('SELECT overlay_token FROM chat_channel_settings')).toEqual([{ overlay_token: settings.overlay_token }]);
  });

  it('requires the identity for bot and user tokens', async () => {
    const tokens = await import('../../../src/db/tokensdb');
    await expect(tokens.saveTokens('streamer', { access_token: 'a', refresh_token: 'r' }))
      .rejects.toThrow('Twitch identity is required to store OAuth tokens.');
    await expect(tokens.saveTokens('BOT_USER', { access_token: 'a', refresh_token: 'r' }))
      .rejects.toThrow('Twitch identity is required to store OAuth tokens.');
  });

  it('requires the broadcaster to log in before the bot', async () => {
    const tokens = await import('../../../src/db/tokensdb');
    await expect(tokens.saveTokens('BOT_USER', { access_token: 'a', refresh_token: 'r' }, BOT))
      .rejects.toThrow('Log in with the broadcaster account before the bot account.');
    expect(await query('SELECT * FROM "user"')).toEqual([]);
  });

  it('rejects the broadcaster account as the bot, keeping the broadcaster tokens', async () => {
    const tokens = await loginBroadcaster();
    await expect(tokens.saveTokens('BOT_USER', { access_token: 'a', refresh_token: 'r' }, STREAMER))
      .rejects.toThrow('The bot must be a different Twitch account than the broadcaster.');
    await expect(tokens.loadTokens('streamer')).resolves.toMatchObject({ access_token: 'ua' });
    expect(await query('SELECT * FROM bot')).toEqual([]);
  });

  it('does not delete a bot that still chats in a channel', async () => {
    const tokens = await loginBroadcaster();
    await tokens.saveTokens('BOT_USER', { access_token: 'a', refresh_token: 'r' }, BOT);
    await expect(execute('DELETE FROM "user" WHERE twitch_id = ?', [BOT.user_id])).rejects.toThrow(/FOREIGN KEY/);
    await execute('DELETE FROM "user" WHERE twitch_id = ?', [STREAMER.user_id]);
    await execute('DELETE FROM "user" WHERE twitch_id = ?', [BOT.user_id]);
    expect(await query('SELECT * FROM bot')).toEqual([]);
  });

  it('returns nothing for accounts without tokens', async () => {
    const tokens = await import('../../../src/db/tokensdb');
    await expect(tokens.loadTokens('BOT_USER')).resolves.toBeUndefined();
    await expect(tokens.loadTokens('nobody')).resolves.toBeUndefined();
    const users = await import('../../../src/db/users');
    await users.ensureUser('9', 'no_tokens');
    await expect(tokens.loadTokens('no_tokens')).resolves.toBeUndefined();
    await loginBroadcaster();
    await expect(tokens.loadTokens('BOT_USER')).resolves.toBeUndefined();
  });

  it('deletes tokens per account and logs it', async () => {
    const tokens = await loginBroadcaster();
    const { default: logger } = await import('../../../src/utils/logger');
    await tokens.saveTokens('BOT_USER', { access_token: 'a', refresh_token: 'r' }, BOT);

    await tokens.deleteTokens('streamer');
    await expect(tokens.loadTokens('streamer')).resolves.toBeUndefined();
    await expect(tokens.loadTokens('BOT_USER')).resolves.toBeDefined();
    await tokens.deleteTokens('BOT_USER');
    await expect(tokens.loadTokens('BOT_USER')).resolves.toBeUndefined();
    await tokens.deleteTokens('unknown_user');
    expect(logger.info).toHaveBeenCalledWith('Tokens for account streamer have been deleted.');
  });

  it('logs and rethrows database errors while deleting', async () => {
    const tokens = await loginBroadcaster();
    const { default: logger } = await import('../../../src/utils/logger');
    await execute('DROP TABLE oauth_tokens');
    await expect(tokens.deleteTokens('streamer')).rejects.toThrow(/no such table/);
    expect(logger.error).toHaveBeenCalledWith('Error deleting tokens for account streamer:', expect.any(Error));
  });
});

describe('user variables', () => {
  it('stores values encrypted, lists only names, and decrypts by Twitch ID', async () => {
    const users = await import('../../../src/db/users');
    const variables = await import('../../../src/db/userVariables');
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
    const users = await import('../../../src/db/users');
    const variables = await import('../../../src/db/userVariables');
    const user = await users.ensureUser('1001', 'streamer');
    await variables.setUserVariable(user.id, 'KEY', 'v');

    await expect(variables.removeUserVariable(user.id, 'key')).resolves.toBe(true);
    await expect(variables.removeUserVariable(user.id, 'key')).resolves.toBe(false);
  });

  it('validates names and values', async () => {
    const users = await import('../../../src/db/users');
    const variables = await import('../../../src/db/userVariables');
    const user = await users.ensureUser('1001', 'streamer');
    await expect(variables.setUserVariable(user.id, '1bad', 'v')).rejects.toThrow('Invalid variable name');
    await expect(variables.setUserVariable(user.id, 'TWITCH_APP_CLIENT_ID', 'v')).rejects.toThrow('is a built-in variable');
    await expect(variables.setUserVariable(user.id, 'OK', '   ')).rejects.toThrow('Variable values must contain');
  });
});
