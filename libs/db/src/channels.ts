import crypto from 'crypto';
import type { Kysely } from 'kysely';
import type { ChannelState, TwitchUser } from '@runge-bot/core/domain/accounts';
import type { ChannelRepository, UserRepository } from '@runge-bot/core/domain/ports';
import type { Database } from './database';
import type { Tables } from './tables';

type UserRow = { id: number; public_id: string; twitch_id: string; username: string; twitch_username: string };

/** A broadcaster's channel row joined with its bot and the bot's user account. */
const channelsWithBots = (kysely: Kysely<Tables>) => kysely.selectFrom('chat_channel_settings as settings')
  .innerJoin('bot', 'bot.id', 'settings.bot_id')
  .innerJoin('user as bot_users', 'bot_users.id', 'bot.user_id');

const toTwitchUser = (row: UserRow): TwitchUser => ({
  id: row.id,
  publicId: row.public_id,
  twitchId: row.twitch_id,
  username: row.username,
  twitchUsername: row.twitch_username,
});

type StateRow = { last_active_at: number; paused_at: number | null; pause_reason: 'manual' | 'inactive' | null };

const toChannelState = (row: StateRow): ChannelState => ({
  lastActiveAt: row.last_active_at,
  pause: row.paused_at !== null && row.pause_reason ? { reason: row.pause_reason, at: row.paused_at } : null,
});

const OVERLAY_TOKEN_BYTES = 32;

/** Random secret that identifies a channel's overlay connection. It cannot be guessed from the channel. */
export const createOverlayToken = (): string => crypto.randomBytes(OVERLAY_TOKEN_BYTES).toString('base64url');

/** Creates the state row of a new channel (active from now); keeps an existing one. */
export const ensureChannelStateRow = async (kysely: Kysely<Tables>, broadcasterUserId: number): Promise<void> => {
  await kysely.insertInto('channel_state')
    .values({ user_id: broadcasterUserId, last_active_at: Date.now() })
    .onConflict((conflict) => conflict.column('user_id').doNothing())
    .execute();
};

/** Whether a value has the shape of an overlay token, before looking it up. */
export const isOverlayToken = (value: string): boolean => /^[A-Za-z0-9_-]{43}$/.test(value);

export const createChannelRepository = (db: Database, { users }: { users: UserRepository }): ChannelRepository => {
  const { kysely } = db;

  /** Creates the channel row of a broadcaster, without a bot, when it does not exist yet. */
  const ensureChannelSettings = async (broadcasterUserId: number): Promise<void> => {
    await kysely.insertInto('chat_channel_settings')
      .values({ user_id: broadcasterUserId })
      .onConflict((conflict) => conflict.column('user_id').doNothing())
      .execute();
    await kysely.insertInto('overlay')
      .values({ user_id: broadcasterUserId, token: createOverlayToken() })
      .onConflict((conflict) => conflict.column('user_id').doNothing())
      .execute();
    await ensureChannelStateRow(kysely, broadcasterUserId);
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

  /** The user account of the bot assigned to a broadcaster's channel, by the broadcaster's Twitch login. */
  const getChannelBot = async (broadcasterTwitchUsername: string): Promise<TwitchUser | undefined> => {
    const broadcaster = await users.getUserByTwitchUsername(broadcasterTwitchUsername);
    if (!broadcaster) return undefined;
    const row = await channelsWithBots(kysely)
      .select(['bot_users.id', 'bot_users.public_id', 'bot_users.twitch_id', 'bot_users.username', 'bot_users.twitch_username'])
      .where('settings.user_id', '=', broadcaster.id)
      .executeTakeFirst();
    return row && toTwitchUser(row);
  };

  /** The broadcaster of every channel (ready or not), by login. */
  const getChannels: ChannelRepository['getChannels'] = async (only) => {
    let query = kysely.selectFrom('chat_channel_settings as settings')
      .innerJoin('user', 'user.id', 'settings.user_id')
      .select(['user.id', 'user.public_id', 'user.twitch_id', 'user.username', 'user.twitch_username'])
      .orderBy('user.twitch_username');
    if (only) query = 'id' in only ? query.where('user.id', '=', only.id) : query.where('user.public_id', '=', only.publicId);
    return (await query.execute()).map(toTwitchUser);
  };

  /**
   * Every channel with a bot assigned whose broadcaster and bot both have stored tokens, by
   * broadcaster login. These are the channels the supervisor starts.
   */
  const getReadyChannels: ChannelRepository['getReadyChannels'] = async (channelIds) => {
    let query = channelsWithBots(kysely)
      .innerJoin('user as broadcaster', 'broadcaster.id', 'settings.user_id')
      .innerJoin('channel_state as state', 'state.user_id', 'settings.user_id')
      .select([
        'state.last_active_at', 'state.paused_at', 'state.pause_reason',
        'broadcaster.id as b_id', 'broadcaster.twitch_id as b_twitch_id',
        'broadcaster.public_id as b_public_id',
        'broadcaster.username as b_username', 'broadcaster.twitch_username as b_twitch_username',
        'bot_users.id as bot_id', 'bot_users.twitch_id as bot_twitch_id',
        'bot_users.public_id as bot_public_id',
        'bot_users.username as bot_username', 'bot_users.twitch_username as bot_twitch_username',
      ])
      .where(({ exists, selectFrom }) => exists(
        selectFrom('oauth_tokens').select('oauth_tokens.user_id').whereRef('oauth_tokens.user_id', '=', 'broadcaster.id'),
      ))
      .where(({ exists, selectFrom }) => exists(
        selectFrom('oauth_tokens').select('oauth_tokens.user_id').whereRef('oauth_tokens.user_id', '=', 'bot_users.id'),
      ))
      .orderBy('broadcaster.twitch_username');
    if (channelIds) query = query.where('settings.user_id', 'in', channelIds);
    return (await query.execute()).map((row) => ({
      broadcaster: toTwitchUser({ id: row.b_id, public_id: row.b_public_id, twitch_id: row.b_twitch_id, username: row.b_username, twitch_username: row.b_twitch_username }),
      bot: toTwitchUser({ id: row.bot_id, public_id: row.bot_public_id, twitch_id: row.bot_twitch_id, username: row.bot_username, twitch_username: row.bot_twitch_username }),
      state: toChannelState(row),
    }));
  };

  const getChannelState = async (broadcasterUserId: number): Promise<ChannelState | undefined> => {
    const row = await kysely.selectFrom('channel_state')
      .select(['last_active_at', 'paused_at', 'pause_reason'])
      .where('user_id', '=', broadcasterUserId)
      .executeTakeFirst();
    return row && toChannelState(row);
  };

  const recordChannelActivity = async (broadcasterUserId: number, at: number): Promise<void> => {
    await kysely.updateTable('channel_state')
      .set({ last_active_at: at })
      .where('user_id', '=', broadcasterUserId)
      .where('last_active_at', '<', at)
      .execute();
  };

  const setChannelPause = async (broadcasterUserId: number, pause: ChannelState['pause']): Promise<void> => {
    const { numUpdatedRows } = await kysely.updateTable('channel_state')
      .set({ paused_at: pause?.at ?? null, pause_reason: pause?.reason ?? null })
      .where('user_id', '=', broadcasterUserId)
      .executeTakeFirst();
    if (!numUpdatedRows) throw new Error('The broadcaster has no channel.');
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
    const row = await kysely.selectFrom('overlay').select('user_id').where('token', '=', token).executeTakeFirst();
    return row?.user_id;
  };

  const getOverlayToken = async (broadcasterUserId: number): Promise<string | undefined> => {
    const row = await kysely.selectFrom('overlay')
      .select('token')
      .where('user_id', '=', broadcasterUserId)
      .executeTakeFirst();
    return row?.token;
  };

  const hasUsedOverlay = async (broadcasterUserId: number): Promise<boolean> => {
    const row = await kysely.selectFrom('overlay').select('used').where('user_id', '=', broadcasterUserId).executeTakeFirst();
    return !!row?.used;
  };

  const markOverlayUsed = async (broadcasterUserId: number): Promise<void> => {
    await kysely.updateTable('overlay').set({ used: 1 }).where('user_id', '=', broadcasterUserId).where('used', '=', 0).execute();
  };

  const regenerateOverlayToken = async (broadcasterUserId: number): Promise<string> => {
    const token = createOverlayToken();
    const { numUpdatedRows } = await kysely.updateTable('overlay')
      .set({ token })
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
    getChannels,
    getReadyChannels,
    getAccountRoles,
    getChannelIdByOverlayToken,
    getOverlayToken,
    regenerateOverlayToken,
    hasUsedOverlay,
    markOverlayUsed,
    getChannelState,
    recordChannelActivity,
    setChannelPause,
  };
};
