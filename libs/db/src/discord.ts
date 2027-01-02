import { sameDiscordName } from '@runge-bot/core/domain/discord';
import type { DiscordRepository } from '@runge-bot/core/domain/discord';
import type { Database } from './database';
import { decrypt, encrypt } from './encryption';

export const createDiscordRepository = (db: Database): DiscordRepository => {
  const { kysely } = db;

  const getSettings: DiscordRepository['getSettings'] = async (channelId) => {
    const row = await kysely.selectFrom('discord_settings').selectAll().where('user_id', '=', channelId).executeTakeFirst();
    return {
      shareSummary: row?.share_summary === 1,
      shareWinners: row?.share_winners === 1,
      shareQuiet: row?.share_quiet === 1,
      ...(row?.shared_stream ? { sharedStream: row.shared_stream } : {}),
      ...(row?.language ? { language: row.language } : {}),
      ...(row?.summary_channel ? { summaryChannelId: row.summary_channel } : {}),
      ...(row?.summary_message ? { summaryMessage: row.summary_message } : {}),
      // Empty is a choice of its own (only the picture); never written means RungeBot's message.
      ...(typeof row?.winner_message === 'string' ? { winnerMessage: row.winner_message } : {}),
      ...(row?.winner_channel ? { winnerChannelId: row.winner_channel } : {}),
    };
  };

  return {
    getSettings,
    getChannels: (channelId) => kysely.selectFrom('discord_channel').select(['id', 'name'])
      .where('user_id', '=', channelId).orderBy('id').execute(),
    addChannel: async (channelId, name, webhookUrl) => {
      // The time as the ID: a removed channel's is never given again, to what still points at it.
      const last = await kysely.selectFrom('discord_channel').select((row) => row.fn.max<number>('id').as('id')).executeTakeFirst();
      const id = Math.max(Date.now(), (last?.id ?? 0) + 1);
      await kysely.insertInto('discord_channel').values({ id, user_id: channelId, name, webhook: encrypt(webhookUrl) }).execute();
      return { id, name };
    },
    removeChannel: async (channelId, discordChannelId) => {
      const { numDeletedRows } = await kysely.deleteFrom('discord_channel')
        .where('user_id', '=', channelId).where('id', '=', discordChannelId).executeTakeFirst();
      return numDeletedRows > 0;
    },
    getWebhook: async (channelId, discordChannelId) => {
      const rows = await kysely.selectFrom('discord_channel').select(['id', 'webhook'])
        .where('user_id', '=', channelId).orderBy('id').execute();
      const row = rows.find(({ id }) => id === discordChannelId) ?? rows[0];
      return row && decrypt(row.webhook);
    },
    getWebhooks: async (channelId) => {
      const rows = await kysely.selectFrom('discord_channel').select(['id', 'webhook']).where('user_id', '=', channelId).orderBy('id').execute();
      return rows.map(({ id, webhook }) => ({ id, url: decrypt(webhook) }));
    },
    setWebhook: async (channelId, discordChannelId, webhookUrl) => {
      await kysely.updateTable('discord_channel').set({ webhook: encrypt(webhookUrl) })
        .where('user_id', '=', channelId).where('id', '=', discordChannelId).execute();
    },
    getPostWebhook: async (channelId, { channelId: discordChannelId, channelName }) => {
      const rows = await kysely.selectFrom('discord_channel').select(['id', 'name', 'webhook'])
        .where('user_id', '=', channelId).orderBy('id').execute();
      // One that was removed and connected again has another ID: its name finds it.
      const row = discordChannelId || channelName
        ? rows.find(({ id }) => id === discordChannelId) ?? rows.find(({ name }) => !!channelName && sameDiscordName(name, channelName))
        : rows[0];
      return row && decrypt(row.webhook);
    },
    saveSettings: async (channelId, changes) => {
      const next = { ...await getSettings(channelId), ...changes };
      const values = {
        share_summary: Number(next.shareSummary), shared_stream: next.sharedStream ?? null, language: next.language ?? null,
        summary_channel: next.summaryChannelId ?? null, share_winners: Number(next.shareWinners),
        share_quiet: Number(next.shareQuiet), summary_message: next.summaryMessage?.trim() || null,
        winner_message: next.winnerMessage?.trim() ?? null, winner_channel: next.winnerChannelId ?? null,
      };
      await kysely.insertInto('discord_settings').values({ user_id: channelId, ...values })
        .onConflict((conflict) => conflict.column('user_id').doUpdateSet(values)).execute();
    },
  };
};
