import crypto from 'crypto';
import type { Kysely } from 'kysely';
import type { TwitchUser, UserRepository } from './users';
import type { Database } from './database';
import type { Tables } from './tables';

type UserRow = { id: number; twitch_id: string; username: string; twitch_username: string };

/** A broadcaster's channel row joined with its bot and the bot's user account. */
const channelsWithBots = (kysely: Kysely<Tables>) => kysely.selectFrom('chat_channel_settings as settings')
  .innerJoin('bot', 'bot.id', 'settings.bot_id')
  .innerJoin('user as bot_users', 'bot_users.id', 'bot.user_id');

/** A channel the bot can run: its broadcaster and its bot, both with stored tokens. */
export interface ReadyChannel {
  broadcaster: TwitchUser;
  bot: TwitchUser;
}

const toTwitchUser = (row: UserRow): TwitchUser => ({
  id: row.id,
  twitchId: row.twitch_id,
  username: row.username,
  twitchUsername: row.twitch_username,
});

const OVERLAY_TOKEN_BYTES = 32;

/** Random secret that identifies a channel's overlay connection. It cannot be guessed from the channel. */
export const createOverlayToken = (): string => crypto.randomBytes(OVERLAY_TOKEN_BYTES).toString('base64url');

/** Whether a value has the shape of an overlay token, before looking it up. */
export const isOverlayToken = (value: string): boolean => /^[A-Za-z0-9_-]{43}$/.test(value);

/** Channel rows and the bot assigned to each channel. */
export interface ChannelRepository {
  ensureChannelSettings: (broadcasterUserId: number) => Promise<void>;
  ensureBot: (userId: number) => Promise<number>;
  assignBotToChannel: (broadcasterUserId: number, botId: number) => Promise<void>;
  getChannelBot: (broadcasterUsername: string) => Promise<TwitchUser | undefined>;
  getReadyChannels: () => Promise<ReadyChannel[]>;
  /** Whether a user owns a channel and whether it is the bot of any channel. */
  getAccountRoles: (userId: number) => Promise<{ broadcaster: boolean; bot: boolean }>;
  /** The channel (its broadcaster's user ID) whose overlay uses this token. */
  getChannelIdByOverlayToken: (token: string) => Promise<number | undefined>;
  /** The overlay token of a channel, by its broadcaster's user ID. */
  getOverlayToken: (broadcasterUserId: number) => Promise<string | undefined>;
  /** Replaces the overlay token of a broadcaster's channel and returns the new one. */
  regenerateOverlayToken: (broadcasterUserId: number) => Promise<string>;
}

export const createChannelRepository = (db: Database, { users }: { users: UserRepository }): ChannelRepository => {
  const { kysely } = db;

  /** Creates the channel row of a broadcaster, without a bot, when it does not exist yet. */
  const ensureChannelSettings = async (broadcasterUserId: number): Promise<void> => {
    await kysely.insertInto('chat_channel_settings')
      .values({ user_id: broadcasterUserId, overlay_token: createOverlayToken() })
      .onConflict((conflict) => conflict.column('user_id').doNothing())
      .execute();
  };

  /** Marks a user as a bot account and returns the bot ID. */
  const ensureBot = async (userId: number): Promise<number> => {
    await kysely.insertInto('bot').values({ user_id: userId }).onConflict((conflict) => conflict.column('user_id').doNothing()).execute();
    const row = await kysely.selectFrom('bot').select('id').where('user_id', '=', userId).executeTakeFirst();
    if (!row) throw new Error('Bot could not be loaded after saving.');
    return row.id;
  };

  /** Sets the bot that chats in a broadcaster's channel, creating the channel row if needed. */
  const assignBotToChannel = async (broadcasterUserId: number, botId: number): Promise<void> => {
    await ensureChannelSettings(broadcasterUserId);
    await kysely.updateTable('chat_channel_settings').set({ bot_id: botId }).where('user_id', '=', broadcasterUserId).execute();
  };

  /** The user account of the bot assigned to a broadcaster's channel. */
  const getChannelBot = async (broadcasterUsername: string): Promise<TwitchUser | undefined> => {
    const broadcaster = await users.getUserByUsername(broadcasterUsername);
    if (!broadcaster) return undefined;
    const row = await channelsWithBots(kysely)
      .select(['bot_users.id', 'bot_users.twitch_id', 'bot_users.username', 'bot_users.twitch_username'])
      .where('settings.user_id', '=', broadcaster.id)
      .executeTakeFirst();
    return row && toTwitchUser(row);
  };

  /**
   * Every channel with a bot assigned whose broadcaster and bot both have stored tokens, by
   * broadcaster login. These are the channels the supervisor starts.
   */
  const getReadyChannels = async (): Promise<ReadyChannel[]> => {
    const rows = await channelsWithBots(kysely)
      .innerJoin('user as broadcaster', 'broadcaster.id', 'settings.user_id')
      .select([
        'broadcaster.id as b_id', 'broadcaster.twitch_id as b_twitch_id',
        'broadcaster.username as b_username', 'broadcaster.twitch_username as b_twitch_username',
        'bot_users.id as bot_id', 'bot_users.twitch_id as bot_twitch_id',
        'bot_users.username as bot_username', 'bot_users.twitch_username as bot_twitch_username',
      ])
      .where(({ exists, selectFrom }) => exists(
        selectFrom('oauth_tokens').select('oauth_tokens.user_id').whereRef('oauth_tokens.user_id', '=', 'broadcaster.id'),
      ))
      .where(({ exists, selectFrom }) => exists(
        selectFrom('oauth_tokens').select('oauth_tokens.user_id').whereRef('oauth_tokens.user_id', '=', 'bot_users.id'),
      ))
      .orderBy('broadcaster.twitch_username')
      .execute();
    return rows.map((row) => ({
      broadcaster: toTwitchUser({ id: row.b_id, twitch_id: row.b_twitch_id, username: row.b_username, twitch_username: row.b_twitch_username }),
      bot: toTwitchUser({ id: row.bot_id, twitch_id: row.bot_twitch_id, username: row.bot_username, twitch_username: row.bot_twitch_username }),
    }));
  };

  const getAccountRoles = async (userId: number): Promise<{ broadcaster: boolean; bot: boolean }> => {
    const [broadcaster, bot] = await Promise.all([
      kysely.selectFrom('chat_channel_settings').select('user_id').where('user_id', '=', userId).executeTakeFirst(),
      channelsWithBots(kysely).select('settings.user_id').where('bot.user_id', '=', userId).executeTakeFirst(),
    ]);
    return { broadcaster: !!broadcaster, bot: !!bot };
  };

  const getChannelIdByOverlayToken = async (token: string): Promise<number | undefined> => {
    if (!isOverlayToken(token)) return undefined;
    const row = await kysely.selectFrom('chat_channel_settings').select('user_id').where('overlay_token', '=', token).executeTakeFirst();
    return row?.user_id;
  };

  const getOverlayToken = async (broadcasterUserId: number): Promise<string | undefined> => {
    const row = await kysely.selectFrom('chat_channel_settings')
      .select('overlay_token')
      .where('user_id', '=', broadcasterUserId)
      .executeTakeFirst();
    return row?.overlay_token;
  };

  const regenerateOverlayToken = async (broadcasterUserId: number): Promise<string> => {
    const token = createOverlayToken();
    const { numUpdatedRows } = await kysely.updateTable('chat_channel_settings')
      .set({ overlay_token: token })
      .where('user_id', '=', broadcasterUserId)
      .executeTakeFirst();
    if (!numUpdatedRows) throw new Error('The broadcaster has no channel.');
    return token;
  };

  return {
    ensureChannelSettings,
    ensureBot,
    assignBotToChannel,
    getChannelBot,
    getReadyChannels,
    getAccountRoles,
    getChannelIdByOverlayToken,
    getOverlayToken,
    regenerateOverlayToken,
  };
};
