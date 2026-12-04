import { vi } from 'vitest';
import { getTestDatabase, openTestDatabase } from '../setup/testDatabase';
import { setTestBroadcaster } from '../setup/activeChannel';
import type { ChannelContext } from '../../src/domain/channel';

export const OWNER_USERNAME = 'streamer';
export const BOT_ID = '2002';
export const BOT_USERNAME = 'botty';

/** The context of the seeded channel (broadcaster 1001/streamer, bot 2002/botty), offline unless overridden. */
export const createTestChannel = (overrides: Partial<ChannelContext> = {}): ChannelContext => ({
  name: OWNER_USERNAME,
  broadcaster: { twitchId: OWNER_ID, twitchUsername: OWNER_USERNAME },
  bot: { twitchId: BOT_ID, twitchUsername: BOT_USERNAME },
  stream: { isOnline: false },
  ...overrides,
});

/** Stores the broadcaster and the bot of their channel, as both Twitch logins would. */
export const seedTwitchAccounts = async () => {
  // Scripts under test set the broadcaster themselves, so it is reset to the seeded one.
  setTestBroadcaster(OWNER_USERNAME);
  const { ensureUser } = await import('../../src/db/users');
  const { assignBotToChannel, ensureBot } = await import('../../src/db/channels');
  const owner = await ensureUser(OWNER_ID, OWNER_USERNAME);
  const botUser = await ensureUser(BOT_ID, BOT_USERNAME);
  await assignBotToChannel(owner.id, await ensureBot(botUser.id));
};

export const bootApp = async () => {
  vi.resetModules();
  await openTestDatabase();
  const { initializeDatabase } = await import('../../src/db/schema');
  await initializeDatabase();
  await seedTwitchAccounts();
  const chatCommands = await import('../../src/db/chatCommands');
  await chatCommands.initializeChatCommandRuntime();
  return { chatCommands };
};

export const bootSchemaOnly = async () => {
  vi.resetModules();
  await openTestDatabase();
  const { initializeDatabase } = await import('../../src/db/schema');
  await initializeDatabase();
};

export const query = <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> => (
  new Promise((resolve, reject) => {
    getTestDatabase().all<T>(sql, params, (error, rows) => (error ? reject(error) : resolve(rows)));
  })
);

export const execute = (sql: string, params: unknown[] = []): Promise<void> => new Promise((resolve, reject) => {
  getTestDatabase().run(sql, params, (error) => (error ? reject(error) : resolve()));
});

export const OWNER_ID = '1001';
