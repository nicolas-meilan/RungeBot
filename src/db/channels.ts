import crypto from 'crypto';
import type { TwitchUser, UserRepository } from './users';
import type { Database } from './database';

type UserRow = { id: number; twitch_id: string; username: string; twitch_username: string };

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
  const { run, get, all } = db;

  /** Creates the channel row of a broadcaster, without a bot, when it does not exist yet. */
  const ensureChannelSettings = async (broadcasterUserId: number): Promise<void> => {
    await run(`
      INSERT INTO chat_channel_settings (user_id, overlay_token) VALUES (?, ?)
      ON CONFLICT(user_id) DO NOTHING
    `, [broadcasterUserId, createOverlayToken()]);
  };

  /** Marks a user as a bot account and returns the bot ID. */
  const ensureBot = async (userId: number): Promise<number> => {
    await run('INSERT INTO bot (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING', [userId]);
    const row = await get<{ id: number }>('SELECT id FROM bot WHERE user_id = ?', [userId]);
    if (!row) throw new Error('Bot could not be loaded after saving.');
    return row.id;
  };

  /** Sets the bot that chats in a broadcaster's channel, creating the channel row if needed. */
  const assignBotToChannel = async (broadcasterUserId: number, botId: number): Promise<void> => {
    await ensureChannelSettings(broadcasterUserId);
    await run('UPDATE chat_channel_settings SET bot_id = ? WHERE user_id = ?', [botId, broadcasterUserId]);
  };

  /** The user account of the bot assigned to a broadcaster's channel. */
  const getChannelBot = async (broadcasterUsername: string): Promise<TwitchUser | undefined> => {
    const broadcaster = await users.getUserByUsername(broadcasterUsername);
    if (!broadcaster) return undefined;
    const row = await get<UserRow>(`
      SELECT bot_users.id, bot_users.twitch_id, bot_users.username, bot_users.twitch_username
      FROM chat_channel_settings AS settings
      JOIN bot ON bot.id = settings.bot_id
      JOIN "user" AS bot_users ON bot_users.id = bot.user_id
      WHERE settings.user_id = ?
    `, [broadcaster.id]);
    return row && toTwitchUser(row);
  };

  /**
   * Every channel with a bot assigned whose broadcaster and bot both have stored tokens, by
   * broadcaster login. These are the channels the supervisor starts.
   */
  const getReadyChannels = async (): Promise<ReadyChannel[]> => {
    const rows = await all<{
      b_id: number; b_twitch_id: string; b_username: string; b_twitch_username: string;
      bot_id: number; bot_twitch_id: string; bot_username: string; bot_twitch_username: string;
    }>(`
      SELECT
        broadcaster.id AS b_id, broadcaster.twitch_id AS b_twitch_id,
        broadcaster.username AS b_username, broadcaster.twitch_username AS b_twitch_username,
        bot_users.id AS bot_id, bot_users.twitch_id AS bot_twitch_id,
        bot_users.username AS bot_username, bot_users.twitch_username AS bot_twitch_username
      FROM chat_channel_settings AS settings
      JOIN "user" AS broadcaster ON broadcaster.id = settings.user_id
      JOIN bot ON bot.id = settings.bot_id
      JOIN "user" AS bot_users ON bot_users.id = bot.user_id
      WHERE EXISTS (SELECT 1 FROM oauth_tokens WHERE oauth_tokens.user_id = broadcaster.id)
        AND EXISTS (SELECT 1 FROM oauth_tokens WHERE oauth_tokens.user_id = bot_users.id)
      ORDER BY broadcaster.twitch_username
    `);
    return rows.map((row) => ({
      broadcaster: toTwitchUser({ id: row.b_id, twitch_id: row.b_twitch_id, username: row.b_username, twitch_username: row.b_twitch_username }),
      bot: toTwitchUser({ id: row.bot_id, twitch_id: row.bot_twitch_id, username: row.bot_username, twitch_username: row.bot_twitch_username }),
    }));
  };

  const getAccountRoles = async (userId: number): Promise<{ broadcaster: boolean; bot: boolean }> => {
    const row = await get<{ broadcaster: number; bot: number }>(`
      SELECT
        EXISTS (SELECT 1 FROM chat_channel_settings WHERE user_id = ?) AS broadcaster,
        EXISTS (
          SELECT 1 FROM chat_channel_settings AS settings JOIN bot ON bot.id = settings.bot_id WHERE bot.user_id = ?
        ) AS bot
    `, [userId, userId]);
    return { broadcaster: !!row?.broadcaster, bot: !!row?.bot };
  };

  const getChannelIdByOverlayToken = async (token: string): Promise<number | undefined> => {
    if (!isOverlayToken(token)) return undefined;
    const row = await get<{ user_id: number }>('SELECT user_id FROM chat_channel_settings WHERE overlay_token = ?', [token]);
    return row?.user_id;
  };

  const getOverlayToken = async (broadcasterUserId: number): Promise<string | undefined> => {
    const row = await get<{ overlay_token: string }>(
      'SELECT overlay_token FROM chat_channel_settings WHERE user_id = ?',
      [broadcasterUserId],
    );
    return row?.overlay_token;
  };

  const regenerateOverlayToken = async (broadcasterUserId: number): Promise<string> => {
    const token = createOverlayToken();
    const result = await run('UPDATE chat_channel_settings SET overlay_token = ? WHERE user_id = ?', [token, broadcasterUserId]);
    if (!result.changes) throw new Error('The broadcaster has no channel.');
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
