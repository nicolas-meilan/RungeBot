import { vi } from 'vitest';
import { CompiledQuery } from 'kysely';
import { getTestDatabase, openTestDatabase } from '../setup/testDatabase';
import type { AccessTokens, ChannelContext } from '@runge-bot/core/domain/channel';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { IDLE_CHANNEL_OVERLAY, IDLE_CHANNEL_TIMERS } from '../../apps/server/src/services/channelContext';
import { createAxiosHttpClient } from '../../apps/server/src/services/httpClient';
import { createServices as createServicesAtImport, type Services } from '@runge-bot/core/useCases/index';

export const OWNER_ID = '1001';
/** Database user ID of the seeded broadcaster: the first user, so the channel ID too. */
export const OWNER_USER_ID = 1;
export const OWNER_USERNAME = 'streamer';
export const BOT_ID = '2002';
export const BOT_USERNAME = 'botty';

// The repositories of the last bootApp/bootSchemaOnly, used by createTestChannel and seedTwitchAccounts.
let bootedRepos: Repositories | undefined;
// createServices of the modules the last boot loaded: boots reset modules, and services built from
// older modules would throw errors that the freshly imported built-ins do not recognize.
let createBootedServices = createServicesAtImport;

const REPOSITORY_NAMES = {
  users: true, channels: true, permissions: true, channelSettings: true, chatCommands: true, chatEvents: true,
  chatTimers: true, chatReactions: true, chatLists: true, userVariables: true, tokens: true, panelSessions: true, overlay: true, music: true, dataTransfer: true,
  giveaways: true, telemetry: true, streamSummary: true, discord: true,
} satisfies Record<keyof Repositories, true>;

// Only the repositories and services throw, so matchers can still inspect and compare the object.
const missingServices = new Proxy({} as Services, {
  get: (_target, property) => {
    if (typeof property === 'string' && ['commands', 'reactions', 'events', 'timers', 'lists', 'variables', 'channelSettings', 'channels', 'giveaways'].includes(property)) {
      throw new Error(`The test channel has no services (services.${property}): boot the app or pass repos.`);
    }
    return undefined;
  },
});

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
 * overridden. Its repositories are those of the last boot and its services use them, its access
 * tokens are TEST_ACCESS_TOKENS, and its requests go through axios (mocked with MSW), unless overridden.
 */
export const createTestChannel = (overrides: Partial<ChannelContext> = {}): ChannelContext => {
  const repos = overrides.repos ?? bootedRepos;
  return {
    id: OWNER_USER_ID,
    name: OWNER_USERNAME,
    broadcaster: { twitchId: OWNER_ID, twitchUsername: OWNER_USERNAME },
    bot: { twitchId: BOT_ID, twitchUsername: BOT_USERNAME },
    twitchClientId: 'test-client-id',
    stream: { isOnline: false },
    repos: repos ?? missingRepos,
    services: repos ? createBootedServices(repos, { http: createAxiosHttpClient() }) : missingServices,
    accessTokens: TEST_ACCESS_TOKENS,
    chatters: { get: async () => ['Ana', 'Beto', 'Carla', 'Dani'].map((displayName) => ({ username: displayName.toLowerCase(), displayName })) },
    http: createAxiosHttpClient(),
    timers: IDLE_CHANNEL_TIMERS,
    overlay: IDLE_CHANNEL_OVERLAY,
    discord: { post: vi.fn(async () => undefined) },
    commandCooldowns: new Map(),
    musicCooldowns: new Map(),
    ...overrides,
  };
};

/** The repositories of the last boot. */
export const getBootedRepos = (): Repositories => {
  if (!bootedRepos) throw new Error('Boot the app first (bootApp or bootSchemaOnly).');
  return bootedRepos;
};

/** The use cases over the repositories of the last boot. */
export const getBootedServices = (): Services => createBootedServices(getBootedRepos());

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
  const { migrateDatabase } = await import('@runge-bot/db/migrate');
  await migrateDatabase(db);
  const { createRepositories } = await import('@runge-bot/db/repositories');
  const repos = createRepositories(db);
  ({ createServices: createBootedServices } = await import('@runge-bot/core/useCases/index'));
  bootedRepos = repos;
  return { db, repos };
};

/** bootSchemaOnly plus the seeded accounts and the command runtime, as the bot starts. */
export const bootApp = async () => {
  const { db, repos } = await bootSchemaOnly();
  await seedTwitchAccounts(repos);
  await repos.chatCommands.initializeChatCommandRuntime();
  const channel = createTestChannel();
  return { db, repos, chatCommands: repos.chatCommands, services: channel.services, channel };
};

/** Runs raw SQL on the test database and returns its rows. */
export const query = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> => (
  [...(await getTestDatabase().kysely.executeQuery<T>(CompiledQuery.raw(sql, params))).rows]
);

/** Runs raw SQL on the test database. */
export const execute = async (sql: string, params: unknown[] = []): Promise<void> => {
  await query(sql, params);
};
