import fs from 'fs';
import { strFromU8, unzipSync } from 'fflate';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, OWNER_ID, query, getBootedRepos, OWNER_USER_ID, getBootedServices } from '../../helpers/app';
import { getTestDatabase } from '../../setup/testDatabase';
import type { TwitchUser } from '@runge-bot/core/domain/accounts';

const originalArgv = process.argv;
let temporaryDirectory: string;
let log: ReturnType<typeof vi.spyOn>;
let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await bootApp();
  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-scripts-'));
  log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubEnv('INIT_CWD', temporaryDirectory);
});

afterEach(() => {
  process.argv = originalArgv;
  process.exitCode = undefined;
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

const SCRIPTS = {
  variables: () => import('../../../apps/cli/src/variables'),
  exportData: () => import('../../../apps/cli/src/exportData'),
  importData: () => import('../../../apps/cli/src/importData'),
  deleteUserTokens: () => import('../../../apps/cli/src/deleteUserTokens'),
  backupDatabase: () => import('../../../apps/cli/src/backupDatabase'),
  addChannel: () => import('../../../apps/cli/src/addChannel'),
  overlayUrl: () => import('../../../apps/cli/src/overlayUrl'),
  channelConfig: () => import('../../../apps/cli/src/channelConfig'),
};

const runScript = async (name: keyof typeof SCRIPTS, args: string[]) => {
  process.argv = ['node', `${name}.js`, ...args];
  const db = getTestDatabase();
  let closed = false;
  // The scripts close the database they open; the test keeps the shared in-memory one open.
  const close = vi.spyOn(db, 'close').mockImplementation(async () => {
    closed = true;
  });
  vi.resetModules();
  await SCRIPTS[name]();
  await vi.waitFor(() => expect(closed || process.exitCode === 1).toBe(true));
  await new Promise((resolve) => setImmediate(resolve));
  close.mockRestore();
  return {
    output: log.mock.calls.map((call: unknown[]) => call.join(' ')),
    errors: errorLog.mock.calls.map((call: unknown[]) => call.map((part) => (part instanceof Error ? part.message : part)).join(' ')),
    exitCode: process.exitCode,
    closed,
  };
};

const reboot = () => bootApp();


describe('variables script', () => {
  it('sets, lists, and removes encrypted user variables', async () => {
    await expect(runScript('variables', ['set', '@Streamer', 'api_key', 'secreto', 'con', 'espacios'])).resolves.toMatchObject({
      output: ['Variable API_KEY saved for streamer. Use it in command requests as {API_KEY}.'],
      closed: true,
    });
    const [stored] = await query<{ value: string }>('SELECT * FROM user_variable');
    expect(JSON.stringify(stored)).not.toContain('secreto');

    log.mockClear();
    await expect(runScript('variables', ['list', 'streamer'])).resolves.toMatchObject({ output: ['API_KEY'] });
    log.mockClear();
    await expect(runScript('variables', ['remove', 'streamer', 'API_KEY'])).resolves.toMatchObject({ output: ['Variable removed for streamer.'] });
    log.mockClear();
    await expect(runScript('variables', ['remove', 'streamer', 'API_KEY'])).resolves.toMatchObject({ output: ['streamer has no such variable.'] });
    log.mockClear();
    await expect(runScript('variables', ['list', 'streamer'])).resolves.toMatchObject({ output: ['streamer has no variables.'] });
  });

  it.each([
    [[]],
    [['get', 'streamer', 'A']],
    [['set', 'streamer']],
    [['remove', 'streamer', 'A', 'extra']],
    [['list', '!!!']],
  ])('prints the usage for %j', async (args) => {
    const result = await runScript('variables', args);
    expect(result.exitCode).toBe(1);
    expect(result.errors[0]).toMatch(/^Usage:\n {2}yarn variable:set/);
    expect(result.closed).toBe(false);
  });

  it('fails for users that are not in the database, and still closes it', async () => {
    const result = await runScript('variables', ['list', 'nadie']);
    expect(result).toMatchObject({
      exitCode: 1,
      closed: true,
      errors: ['User "nadie" is not in the database. Start the bot or import data for it first.'],
    });
  });

  it('reports invalid variable names', async () => {
    const result = await runScript('variables', ['set', 'streamer', 'mal-nombre', 'x']);
    expect(result.exitCode).toBe(1);
    expect(result.errors).toHaveLength(1);
  });
});

describe('export and import scripts', () => {
  const seed = async () => {
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['hola', 'hi'], { response: 'Hola!' }, 'saluda');
    await getBootedServices().reactions.addReaction(OWNER_USER_ID, { phrases: ['buenas'], action: 'Hola!' });
    await getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', 'onsub', 'Gracias!');
    await getBootedServices().timers.addTimer(OWNER_USER_ID, 'redes', 15, 'Seguime');
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'cola', { initialItem: { key: 'a', value: 'A' } });
    await getBootedServices().channelSettings.setSetting(OWNER_USER_ID, 'aiModel', 'Modelo');
  };

  it('exports a user to the given archive, relative to where yarn was run', async () => {
    await seed();
    const result = await runScript('exportData', ['@streamer', 'backup.zip']);
    const file = path.join(temporaryDirectory, 'backup.zip');
    expect(result.output).toEqual([`Exported 1 commands, 1 reactions, 1 events, 1 timers, 1 lists to ${file}.`]);
    const archive = unzipSync(fs.readFileSync(file));
    expect(Object.keys(archive)).toEqual(['data.json']);
    const data = JSON.parse(strFromU8(archive['data.json']!));
    expect(data.commands[0]).toMatchObject({ aliases: ['!hola', '!hi'], description: 'saluda', definition: { response: 'Hola!' } });
    expect(data.reactions).toEqual([{ phrases: ['buenas'], action: 'Hola!', description: '', cooldownSeconds: 30 }]);
    expect(data.lists[0]).toMatchObject({ name: 'cola', items: [{ key: 'a', value: 'A' }] });
  });

  it('exports to backup/<username>.zip by default', async () => {
    const mkdir = vi.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined);
    const write = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);
    await runScript('exportData', ['streamer']);
    const expected = path.resolve(__dirname, '../../../backup/streamer.zip');
    expect(mkdir).toHaveBeenCalledWith(path.dirname(expected), { recursive: true });
    expect(write).toHaveBeenCalledWith(expected, expect.any(Uint8Array));
  });

  it('exports to <DATA_DIR>/backup/<username>.zip when DATA_DIR is set', async () => {
    const dataDir = path.join(temporaryDirectory, 'data');
    vi.stubEnv('DATA_DIR', dataDir);
    vi.stubEnv('INIT_CWD', os.tmpdir());
    const result = await runScript('exportData', ['streamer']);
    const file = path.join(dataDir, 'backup', 'streamer.zip');
    expect(result.output).toEqual([`Exported 0 commands, 0 reactions, 0 events, 0 timers, 0 lists to ${file}.`]);
    expect(fs.existsSync(file)).toBe(true);
  });

  it.each([
    [[], 'Export failed: Usage: yarn export <twitch-username> [file.zip]. Without a file, backup/<twitch-username>.zip is written: the channel data and its overlay files.'],
    [['streamer', 'a.json', 'extra'], 'Export failed: Usage: yarn export <twitch-username> [file.zip]. Without a file, backup/<twitch-username>.zip is written: the channel data and its overlay files.'],
    [['nadie', 'a.json'], 'Export failed: User "nadie" is not in the database.'],
  ])('export fails for %j', async (args, message) => {
    const result = await runScript('exportData', args);
    expect(result).toMatchObject({ exitCode: 1, errors: [message] });
  });

  it('imports a file into an existing user, adding only what is missing, or replacing everything with --force', async () => {
    await seed();
    await runScript('exportData', ['streamer', 'backup.zip']);
    await reboot();
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['hola'], { response: 'Otro saludo' }, '');
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['extra'], { response: 'Extra' }, '');
    log.mockClear();

    const result = await runScript('importData', ['streamer', 'backup.zip']);
    expect(result.output).toEqual([
      'Import for streamer finished:',
      '  settings: 1 added',
      '  commands: 0 added, 1 already existed',
      '  reactions: 1 added',
      '  events: 1 added',
      '  timers: 1 added',
      '  lists: 1 added',
      '  overlay: 0 added',
    ]);
    expect(await query('SELECT alias FROM chat_command_alias ORDER BY alias')).toEqual([{ alias: 'extra' }, { alias: 'hola' }]);

    await reboot();
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['extra'], { response: 'Extra' }, '');
    log.mockClear();
    const forced = await runScript('importData', ['--force', 'streamer', path.join(temporaryDirectory, 'backup.zip')]);
    expect(forced.output[0]).toBe('Forced import for streamer finished:');
    expect(await query('SELECT alias FROM chat_command_alias ORDER BY alias')).toEqual([{ alias: 'hi' }, { alias: 'hola' }]);
  });

  it('logs a new user in to resolve its account id before importing', async () => {
    fs.writeFileSync(path.join(temporaryDirectory, 'data.json'), JSON.stringify({ commands: [], events: [], timers: [], lists: [] }));
    // The real login stores the user from the identity Twitch returns for the token.
    const session = {
      throughServer: false,
      ensureBroadcaster: vi.fn(async (username: string) => {
        const account = await getBootedRepos().users.ensureUser('7777', username);
        return { account, channel: account, channelReady: false };
      }),
      close: vi.fn(async () => undefined),
    };
    vi.doMock('../../../apps/cli/src/accountLogin', () => ({ openLoginSession: async () => session }));
    try {
      const result = await runScript('importData', ['NuevoCanal', 'data.json']);
      expect(result.exitCode).toBeUndefined();
      expect(session.ensureBroadcaster).toHaveBeenCalledWith('nuevocanal');
      expect(session.close).toHaveBeenCalledOnce();
      expect(await query('SELECT twitch_id, twitch_username FROM "user" WHERE twitch_username = ?', ['nuevocanal'])).toEqual([
        { twitch_id: '7777', twitch_username: 'nuevocanal' },
      ]);
    } finally {
      vi.doUnmock('../../../apps/cli/src/accountLogin');
    }
  });

  it.each([
    [[], "Import failed: Usage: yarn import <twitch-username> <file.zip|file.json>, or yarn import:force <twitch-username> <file> to replace all of the user's data with the file."],
    [['streamer'], "Import failed: Usage: yarn import <twitch-username> <file.zip|file.json>, or yarn import:force <twitch-username> <file> to replace all of the user's data with the file."],
    [['streamer', 'a.json', 'b.json'], "Import failed: Usage: yarn import <twitch-username> <file.zip|file.json>, or yarn import:force <twitch-username> <file> to replace all of the user's data with the file."],
  ])('import fails for %j', async (args, message) => {
    await expect(runScript('importData', args)).resolves.toMatchObject({ exitCode: 1, errors: [message] });
  });

  it('validates the whole file before touching the database', async () => {
    await seed();
    fs.writeFileSync(path.join(temporaryDirectory, 'bad.json'), JSON.stringify({ commands: 'nope' }));
    const result = await runScript('importData', ['--force', 'streamer', 'bad.json']);
    expect(result.exitCode).toBe(1);
    expect(result.errors[0]).toMatch(/^Import failed: /);
    expect(result.closed).toBe(true);
  });

  it('fails on files that are not JSON, keeping the existing data', async () => {
    await seed();
    fs.writeFileSync(path.join(temporaryDirectory, 'broken.json'), '{not json');
    const result = await runScript('importData', ['--force', 'streamer', 'broken.json']);
    expect(result.exitCode).toBe(1);
    expect(result.errors[0]).toMatch(/^Import failed: /);
    expect(await query('SELECT alias FROM chat_command_alias ORDER BY alias')).toEqual([{ alias: 'hi' }, { alias: 'hola' }]);
  });
});

describe('deleteUserTokens script', () => {
  const saveTokens = () => Promise.all([
    getBootedRepos().tokens.saveAccountTokens({ user_id: '2002', login: 'botty' }, { access_token: 'a', refresh_token: 'b' }),
    getBootedRepos().tokens.saveAccountTokens({ user_id: OWNER_ID, login: 'streamer' }, { access_token: 'c', refresh_token: 'd' }),
  ]);

  it('deletes only the tokens of the given account', async () => {
    await saveTokens();
    const result = await runScript('deleteUserTokens', ['@Streamer']);
    expect(result).toMatchObject({ exitCode: undefined, closed: true, output: ['Tokens of streamer deleted.'] });
    expect(await query('SELECT "user".twitch_username FROM oauth_tokens JOIN "user" ON "user".id = oauth_tokens.user_id')).toEqual([{ twitch_username: 'botty' }]);

    log.mockClear();
    await expect(runScript('deleteUserTokens', ['streamer'])).resolves.toMatchObject({ output: ['streamer had no tokens.'] });
  });

  it('fails for users that are not in the database', async () => {
    await expect(runScript('deleteUserTokens', ['nadie'])).resolves.toMatchObject({
      exitCode: 1,
      closed: true,
      errors: ['Failed to delete Twitch tokens: User "nadie" is not in the database.'],
    });
  });

  it.each([[[]], [['streamer', 'extra']]])('requires one username before opening the database: %j', async (args) => {
    const result = await runScript('deleteUserTokens', args);
    expect(result).toMatchObject({
      exitCode: 1,
      closed: false,
      errors: ['Failed to delete Twitch tokens: Usage: yarn deleteUserTokens <twitch-username>. Usernames may include an optional leading @.'],
    });
  });
});

describe('channel:add script', () => {
  const session = {
    throughServer: false,
    ensureBroadcaster: vi.fn(async (username: string) => {
      const account = await getBootedRepos().users.ensureUser('7777', username);
      await getBootedRepos().channels.ensureChannelSettings(account.id);
      return { account, channel: account, channelReady: false };
    }),
    ensureBot: vi.fn(async (broadcaster: TwitchUser, username: string) => ({
      account: await getBootedRepos().users.ensureUser('8888', username), channel: broadcaster, channelReady: true,
    })),
    close: vi.fn(async () => undefined),
  };

  beforeEach(() => {
    session.throughServer = false;
    session.ensureBroadcaster.mockClear();
    session.ensureBot.mockClear();
    session.close.mockClear();
    vi.doMock('../../../apps/cli/src/accountLogin', () => ({ openLoginSession: async () => session }));
  });

  afterEach(() => {
    vi.doUnmock('../../../apps/cli/src/accountLogin');
  });

  it('logs in the broadcaster, then the bot of their channel', async () => {
    const result = await runScript('addChannel', ['@NuevoCanal', 'NuevoBot']);
    expect(result).toMatchObject({
      exitCode: undefined,
      closed: true,
      output: [
        'Channel nuevocanal is ready with the bot nuevobot. Start the bot with yarn start.',
        expect.stringMatching(/^Overlay \(OBS browser source, keep it secret\): http:\/\/localhost:7788\/overlay\/[\w-]{43}$/),
      ],
    });
    expect(session.ensureBroadcaster).toHaveBeenCalledWith('nuevocanal');
    expect(session.ensureBot).toHaveBeenCalledWith(expect.objectContaining({ twitchId: '7777' }), 'nuevobot');
    expect(session.ensureBroadcaster.mock.invocationCallOrder[0]).toBeLessThan(session.ensureBot.mock.invocationCallOrder[0]);
    expect(session.close).toHaveBeenCalledOnce();
  });

  it('says that the running server started the channel when the logins went through it', async () => {
    session.throughServer = true;
    const result = await runScript('addChannel', ['nuevocanal', 'nuevobot']);
    expect(result.output[0]).toBe('Channel nuevocanal is ready with the bot nuevobot. The running server started it.');
  });

  it('reports a failed login and still closes the login session and the database', async () => {
    session.ensureBot.mockRejectedValueOnce(new Error('Twitch authorized "otro", not "nuevobot".'));
    await expect(runScript('addChannel', ['nuevocanal', 'nuevobot'])).resolves.toMatchObject({
      exitCode: 1,
      closed: true,
      errors: ['Adding the channel failed: Twitch authorized "otro", not "nuevobot".'],
    });
    expect(session.close).toHaveBeenCalledOnce();
  });

  it.each([[[]], [['nuevocanal']], [['nuevocanal', '!!!']], [['a', 'b', 'c']]])('requires a broadcaster and a bot: %j', async (args) => {
    const result = await runScript('addChannel', args);
    expect(result).toMatchObject({
      exitCode: 1,
      closed: false,
      errors: ["Adding the channel failed: Usage: yarn channel:add <broadcaster> <bot>. The bot may be the broadcaster's own account. Usernames may include an optional leading @."],
    });
    expect(session.ensureBroadcaster).not.toHaveBeenCalled();
  });
});

describe('channel:config script', () => {
  it('lists, changes, and resets the settings of a channel', async () => {
    await expect(runScript('channelConfig', ['@Streamer'])).resolves.toMatchObject({
      exitCode: undefined,
      closed: true,
      output: [
        'allowModAdminCommands = false (default)',
        'aiUrl = (empty) (default)',
        'aiHelperEnabled = true (default)',
        'aiChatEnabled = true (default)',
        'aiChatLanguage = en (default)',
        'aiModel = (empty) (default)',
        'aiMemoryMessages = 5 (default)',
        'aiCooldownSeconds = 5 (default)',
        'aiTrigger = (empty) (default)',
        'allowModPanel = false (default)',
        'commandPrefix = ! (default)',
      ],
    });

    log.mockClear();
    await expect(runScript('channelConfig', ['streamer', 'aiModel', 'Qwen', '3'])).resolves.toMatchObject({
      output: ['aiModel of streamer set to Qwen 3. Restart the bot to apply it.'],
    });
    await runScript('channelConfig', ['streamer', 'aiUrl', 'http://localhost:1234/v1']);
    expect(await query('SELECT ai_url, ai_model FROM chat_channel_settings')).toEqual([{ ai_url: 'http://localhost:1234/v1', ai_model: 'Qwen 3' }]);

    log.mockClear();
    await expect(runScript('channelConfig', ['streamer', 'aiurl', '--reset'])).resolves.toMatchObject({
      output: ['aiUrl of streamer is back to its default. Restart the bot to apply it.'],
    });
    log.mockClear();
    const { output } = await runScript('channelConfig', ['streamer']);
    expect(output).toContain('aiModel = Qwen 3');
    expect(output).toContain('aiUrl = (empty) (default)');
  });

  it('reports invalid values and accounts without a channel, and still closes the database', async () => {
    await expect(runScript('channelConfig', ['streamer', 'aiMemoryMessages', '100'])).resolves.toMatchObject({
      exitCode: 1, closed: true, errors: ['aiMemoryMessages must be a whole number between 1 and 50.'],
    });
    errorLog.mockClear();
    await expect(runScript('channelConfig', ['nadie'])).resolves.toMatchObject({
      exitCode: 1, closed: true, errors: ['nadie has no channel: add it with yarn channel:add.'],
    });
  });

  it.each([[[]], [['streamer', 'aiUrl']]])('requires a broadcaster, and a value after the setting: %j', async (args) => {
    const result = await runScript('channelConfig', args);
    expect(result).toMatchObject({ exitCode: 1, closed: false });
    expect(result.errors[0]).toMatch(/^Usage:/);
  });
});

describe('overlay:url script', () => {
  const tokenOf = async () => (await query<{ overlay_token: string }>('SELECT token AS overlay_token FROM overlay'))[0].overlay_token;
  const urlLine = (token: string) => `Overlay of streamer (OBS browser source, keep it secret): http://localhost:7788/overlay/${token}`;

  it('prints the overlay URL of a channel', async () => {
    const token = await tokenOf();
    await expect(runScript('overlayUrl', ['@Streamer'])).resolves.toMatchObject({
      exitCode: undefined, closed: true, output: [urlLine(token)],
    });
    expect(await tokenOf()).toBe(token);
  });

  it('regenerates the token before printing the URL', async () => {
    const token = await tokenOf();
    const result = await runScript('overlayUrl', ['--regenerate', 'streamer']);
    const regenerated = await tokenOf();
    expect(regenerated).not.toBe(token);
    expect(result).toMatchObject({
      exitCode: undefined,
      closed: true,
      output: ['Overlay token regenerated. Update the browser source in OBS.', urlLine(regenerated)],
    });
  });

  it('fails for a user without a channel', async () => {
    await expect(runScript('overlayUrl', ['nadie'])).resolves.toMatchObject({
      exitCode: 1, closed: true, errors: ['Getting the overlay URL failed: nadie has no channel: add it with yarn channel:add.'],
    });
  });

  it.each([[[]], [['--regenerate']], [['streamer', 'otro']], [['streamer', '--regenerate', '--regenerate']]])('requires one broadcaster: %j', async (args) => {
    await expect(runScript('overlayUrl', args)).resolves.toMatchObject({
      exitCode: 1,
      closed: false,
      errors: ['Getting the overlay URL failed: Usage: yarn overlay:url <broadcaster> [--regenerate]. Usernames may include an optional leading @.'],
    });
  });
});

describe('backup script', () => {
  it('writes a full copy of the database to the given file, relative to where yarn was run', async () => {
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['hola'], { response: 'Hola!' }, 'saluda');
    const result = await runScript('backupDatabase', ['copy.db']);
    const file = path.join(temporaryDirectory, 'copy.db');
    expect(result).toMatchObject({ exitCode: undefined, closed: true, output: [`Database backed up to ${file}.`] });

    const BetterSqlite3 = (await import('better-sqlite3')).default;
    const copy = new BetterSqlite3(file, { readonly: true });
    const rows = copy.prepare('SELECT alias FROM chat_command_alias').all();
    copy.close();
    expect(rows).toEqual([{ alias: 'hola' }]);
  });

  it('writes to <DATA_DIR>/backup/database-<date>-<time>.db without a file', async () => {
    const dataDir = path.join(temporaryDirectory, 'data');
    vi.stubEnv('DATA_DIR', dataDir);
    const result = await runScript('backupDatabase', []);
    expect(result).toMatchObject({ exitCode: undefined, closed: true });
    expect(fs.readdirSync(path.join(dataDir, 'backup'))).toEqual([expect.stringMatching(/^database-\d{8}-\d{6}\.db$/)]);
  });

  it('does not overwrite an existing file', async () => {
    fs.writeFileSync(path.join(temporaryDirectory, 'copy.db'), 'previous');
    const result = await runScript('backupDatabase', ['copy.db']);
    expect(result).toMatchObject({ exitCode: 1, closed: false, errors: [`Backup failed: ${path.join(temporaryDirectory, 'copy.db')} already exists.`] });
    expect(fs.readFileSync(path.join(temporaryDirectory, 'copy.db'), 'utf8')).toBe('previous');
  });

  it('rejects extra arguments', async () => {
    const result = await runScript('backupDatabase', ['a.db', 'b.db']);
    expect(result).toMatchObject({
      exitCode: 1,
      closed: false,
      errors: ['Backup failed: Usage: yarn backup [file.db]. Without a file, backup/database-<date>-<time>.db is written.'],
    });
  });
});

describe('dataTransferScript helpers', () => {
  it('names backups with the local date and time, and an optional label', async () => {
    const { backupFileName } = await import('@runge-bot/db/backup');
    expect(backupFileName(new Date(2026, 0, 2, 3, 4, 5))).toBe('database-20260102-030405.db');
    expect(backupFileName(new Date(2026, 0, 2, 3, 4, 5), 'pre-migration')).toBe('database-20260102-030405-pre-migration.db');
  });

  it('resolves paths against INIT_CWD, or the current directory without it', async () => {
    const { resolveUserPath } = await import('../../../apps/cli/src/dataTransferScript');
    expect(resolveUserPath('a.json')).toBe(path.join(temporaryDirectory, 'a.json'));
    vi.stubEnv('INIT_CWD', '');
    expect(resolveUserPath('a.json')).toBe(path.resolve(process.cwd(), 'a.json'));
  });
});
