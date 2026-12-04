import crypto from 'crypto';
import type { TwitchUser, UserRepository } from './users';
import type { Database } from './database';

type UserRow = { id: number; twitch_id: string; username: string; twitch_username: string };

const OVERLAY_TOKEN_BYTES = 32;

/** Random secret that identifies a channel's overlay connection. It cannot be guessed from the channel. */
export const createOverlayToken = (): string => crypto.randomBytes(OVERLAY_TOKEN_BYTES).toString('base64url');

/** Channel rows and the bot assigned to each channel. */
export interface ChannelRepository {
  ensureChannelSettings: (broadcasterUserId: number) => Promise<void>;
  ensureBot: (userId: number) => Promise<number>;
  assignBotToChannel: (broadcasterUserId: number, botId: number) => Promise<void>;
  getChannelBot: (broadcasterUsername: string) => Promise<TwitchUser | undefined>;
}

export const createChannelRepository = (db: Database, { users }: { users: UserRepository }): ChannelRepository => {
  const { run, get } = db;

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
    return row && {
      id: row.id,
      twitchId: row.twitch_id,
      username: row.username,
      twitchUsername: row.twitch_username,
    };
  };

  return {
    ensureChannelSettings,
    ensureBot,
    assignBotToChannel,
    getChannelBot,
  };
};
