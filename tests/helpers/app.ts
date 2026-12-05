import { vi } from 'vitest';
import { CompiledQuery } from 'kysely';
import { getTestDatabase, openTestDatabase } from '../setup/testDatabase';
import type { AccessTokens, ChannelContext } from '../../src/domain/channel';
import type { Repositories } from '../../src/domain/ports';
import { IDLE_CHANNEL_OVERLAY, IDLE_CHANNEL_TIMERS } from '../../src/services/channelContext';
import { createAxiosHttpClient } from '../../src/services/httpClient';

export const OWNER_ID = '1001';
/** Database user ID of the seeded broadcaster: the first user, so the channel ID too. */
export const OWNER_USER_ID = 1;
export const OWNER_USERNAME = 'streamer';
export const BOT_ID = '2002';
export const BOT_USERNAME = 'botty';

// The repositories of the last bootApp/bootSchemaOnly, used by createTestChannel and seedTwitchAccounts.
let bootedRepos: Repositories | undefined;

const REPOSITORY_NAMES = {
  users: true, channels: true, permissions: true, channelSettings: true, chatCommands: true, chatEvents: true,
  chatTimers: true, chatLists: true, userVariables: true, tokens: true, dataTransfer: true,
} satisfies Record<keyof Repositories, true>;

// Only the repositories throw, so matchers can still inspect and compare the object.
const missingRepos = new Proxy({} as Repositories, {
  get: (_target, property) => {
    if (typeof property === 'string' && Object.hasOwn(REPOSITORY_NAMES, property)) {
      throw new Error(`The test channel has no repositories (repos.${property}): boot the app or pass repos.`);
    }
    return undefined;
  },
});

/** Fake access tokens: 'bot-token' for the bot, 'user-token' for any other account. */
export const TEST_ACCESS_TOKENS: AccessTokens = {
  get: async (account) => (account.twitchId === BOT_ID ? 'bot-token' : 'user-token'),
};

/**
 * The context of the seeded channel (broadcaster 1001/streamer, bot 2002/botty), offline unless
 * overridden. Its repositories are those of the last boot, its access tokens TEST_ACCESS_TOKENS,
 * and its requests go through axios (mocked with MSW), unless overridden.
 */
export const createTestChannel = (overrides: Partial<ChannelContext> = {}): ChannelContext => ({
  id: OWNER_USER_ID,
  name: OWNER_USERNAME,
  broadcaster: { twitchId: OWNER_ID, twitchUsername: OWNER_USERNAME },
  bot: { twitchId: BOT_ID, twitchUsername: BOT_USERNAME },
  stream: { isOnline: false },
  repos: bootedRepos ?? missingRepos,
  accessTokens: TEST_ACCESS_TOKENS,
  http: createAxiosHttpClient(),
  timers: IDLE_CHANNEL_TIMERS,
  overlay: IDLE_CHANNEL_OVERLAY,
  ...overrides,
});

/** The repositories of the last boot. */
export const getBootedRepos = (): Repositories => {
  if (!bootedRepos) throw new Error('Boot the app first (bootApp or bootSchemaOnly).');
  return bootedRepos;
};

/** Stores the broadcaster and the bot of their channel, as both Twitch logins would. */
export const seedTwitchAccounts = async (repos: Repositories = getBootedRepos()) => {
  const owner = await repos.users.ensureUser(OWNER_ID, OWNER_USERNAME);
  const botUser = await repos.users.ensureUser(BOT_ID, BOT_USERNAME);
  await repos.channels.assignBotToChannel(owner.id, await repos.channels.ensureBot(botUser.id));
};

/** A new in-memory database with the schema and fresh repositories over it, without data. */
export const bootSchemaOnly = async () => {
  vi.resetModules();
  const db = await openTestDatabase();
  const { migrateDatabase } = await import('../../src/db/migrate');
  await migrateDatabase(db);
  const { createRepositories } = await import('../../src/db/repositories');
  const repos = createRepositories(db);
  bootedRepos = repos;
  return { db, repos };
};

/** bootSchemaOnly plus the seeded accounts and the command runtime, as the bot starts. */
export const bootApp = async () => {
  const { db, repos } = await bootSchemaOnly();
  await seedTwitchAccounts(repos);
  await repos.chatCommands.initializeChatCommandRuntime();
  return { db, repos, chatCommands: repos.chatCommands, channel: createTestChannel() };
};

/** Runs raw SQL on the test database and returns its rows. */
export const query = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> => (
  [...(await getTestDatabase().kysely.executeQuery<T>(CompiledQuery.raw(sql, params))).rows]
);

/** Runs raw SQL on the test database. */
export const execute = async (sql: string, params: unknown[] = []): Promise<void> => {
  await query(sql, params);
};
