import type { AccountConsent, ChannelUsage, UsageCount } from '@runge-bot/core/domain/telemetry';
import type { TelemetryRepository } from '@runge-bot/core/domain/ports';
import type { Database } from './database';

type CountRow = { user_id: number; count: number | string | bigint };

/** Counts by account ID. */
const byUser = (rows: CountRow[]): Map<number, number> => new Map(rows.map(({ user_id: id, count }) => [id, Number(count)]));

export const createTelemetryRepository = (db: Database): TelemetryRepository => {
  const { kysely } = db;

  const getInstallationId = async (): Promise<string> => {
    const row = await kysely.selectFrom('installation').select('telemetry_id').where('id', '=', 1).executeTakeFirst();
    if (!row) throw new Error('The installation row is missing: the database was not migrated.');
    return row.telemetry_id;
  };

  const hasAcceptedTerms = async (): Promise<boolean> => !!(
    await kysely.selectFrom('user').select('id').where('terms_accepted_version', 'is not', null).limit(1).executeTakeFirst()
  );

  const getAccountNames = async (): Promise<string[]> => (
    await kysely.selectFrom('user').select(['twitch_username', 'username']).execute()
  ).flatMap(({ twitch_username: login, username }) => [login, username]);

  const getChannelUsage = async (): Promise<ChannelUsage[]> => {
    const channels = await kysely.selectFrom('chat_channel_settings as settings')
      .innerJoin('user', 'user.id', 'settings.user_id')
      .leftJoin('bot', 'bot.id', 'settings.bot_id')
      .leftJoin('channel_state as state', 'state.user_id', 'settings.user_id')
      .select([
        'settings.user_id', 'settings.bot_id', 'settings.ai_url', 'user.telemetry_id', 'user.share_stats',
        'bot.user_id as bot_user_id', 'state.pause_reason',
      ])
      .orderBy('settings.user_id')
      .execute();
    const withTokens = new Set((await kysely.selectFrom('oauth_tokens').select('user_id').execute()).map(({ user_id: id }) => id));
    const count = (table: 'chat_event' | 'chat_timer' | 'chat_list' | 'user_variable') => kysely.selectFrom(table)
      .select(({ fn }) => ['user_id', fn.countAll<number>().as('count')])
      .groupBy('user_id')
      .execute();
    const [commands, events, timers, lists, variables, triggers, elements, files] = await Promise.all([
      kysely.selectFrom('chat_command_alias')
        .select(({ fn }) => ['user_id', fn.count<number>('chat_command_value_id').distinct().as('count')])
        .groupBy('user_id')
        .execute(),
      count('chat_event'),
      count('chat_timer'),
      count('chat_list'),
      count('user_variable'),
      kysely.selectFrom('overlay').innerJoin('overlay_trigger', 'overlay_trigger.overlay_id', 'overlay.id')
        .select(({ fn }) => ['overlay.user_id', fn.countAll<number>().as('count')])
        .groupBy('overlay.user_id')
        .execute(),
      kysely.selectFrom('overlay').innerJoin('overlay_trigger', 'overlay_trigger.overlay_id', 'overlay.id')
        .innerJoin('overlay_element', 'overlay_element.overlay_trigger_id', 'overlay_trigger.id')
        .select(({ fn }) => ['overlay.user_id', fn.countAll<number>().as('count')])
        .groupBy('overlay.user_id')
        .execute(),
      kysely.selectFrom('overlay').innerJoin('overlay_asset', 'overlay_asset.overlay_id', 'overlay.id')
        .select(({ fn }) => ['overlay.user_id', fn.countAll<number>().as('count')])
        .groupBy('overlay.user_id')
        .execute(),
    ].map(async (rows) => byUser(await rows)));
    const botChannels = new Map<number, number>();
    for (const { bot_id: botId } of channels) if (botId !== null) botChannels.set(botId, (botChannels.get(botId) ?? 0) + 1);

    return channels.map((row) => ({
      userId: row.user_id,
      telemetryId: row.telemetry_id,
      platform: 'twitch',
      shareStats: row.share_stats === 1,
      ready: row.bot_user_id !== null && withTokens.has(row.user_id) && withTokens.has(row.bot_user_id),
      pause: row.pause_reason ?? null,
      ownBot: row.bot_user_id === row.user_id,
      sharedBot: row.bot_id !== null && (botChannels.get(row.bot_id) ?? 0) > 1,
      ai: !!row.ai_url,
      commands: commands.get(row.user_id) ?? 0,
      events: events.get(row.user_id) ?? 0,
      timers: timers.get(row.user_id) ?? 0,
      lists: lists.get(row.user_id) ?? 0,
      variables: variables.get(row.user_id) ?? 0,
      overlayTriggers: triggers.get(row.user_id) ?? 0,
      overlayElements: elements.get(row.user_id) ?? 0,
      overlayFiles: files.get(row.user_id) ?? 0,
    }));
  };

  const addUsageCounters = async (counts: readonly UsageCount[]): Promise<void> => {
    const positive = counts.filter(({ count }) => count > 0);
    if (!positive.length) return;
    await db.transaction(async (trx) => {
      const existing = new Set((await trx.selectFrom('user').select('id')
        .where('id', 'in', [...new Set(positive.map(({ userId }) => userId))])
        .execute()).map(({ id }) => id));
      for (const { userId, name, count } of positive) {
        if (!existing.has(userId)) continue;
        await trx.insertInto('telemetry_counter')
          .values({ user_id: userId, name, count })
          .onConflict((conflict) => conflict.columns(['user_id', 'name'])
            .doUpdateSet((eb) => ({ count: eb('telemetry_counter.count', '+', eb.ref('excluded.count')) })))
          .execute();
      }
    });
  };

  const getUsageCounters = async (): Promise<UsageCount[]> => (
    await kysely.selectFrom('telemetry_counter').select(['user_id', 'name', 'count']).orderBy('user_id').orderBy('name').execute()
  ).map(({ user_id: userId, name, count }) => ({ userId, name, count }));

  const getLastHeartbeatAt = async (): Promise<number | null> => (
    (await kysely.selectFrom('installation').select('last_heartbeat_at').where('id', '=', 1).executeTakeFirst())?.last_heartbeat_at ?? null
  );

  const completeHeartbeat = async (at: number): Promise<void> => {
    await db.transaction(async (trx) => {
      await trx.deleteFrom('telemetry_counter').execute();
      await trx.updateTable('installation').set({ last_heartbeat_at: at }).where('id', '=', 1).execute();
    });
  };

  const getAccountConsent = async (userId: number): Promise<AccountConsent | undefined> => {
    const row = await kysely.selectFrom('user').select(['terms_accepted_version', 'share_stats', 'telemetry_id'])
      .where('id', '=', userId)
      .executeTakeFirst();
    return row && { termsAcceptedVersion: row.terms_accepted_version, shareStats: row.share_stats === 1, telemetryId: row.telemetry_id };
  };

  const setAccountConsent = async (userId: number, changes: { termsAcceptedVersion?: string; shareStats?: boolean }): Promise<boolean> => {
    const values = {
      ...(changes.termsAcceptedVersion !== undefined ? { terms_accepted_version: changes.termsAcceptedVersion } : {}),
      ...(changes.shareStats !== undefined ? { share_stats: changes.shareStats ? 1 : 0 } : {}),
    };
    if (!Object.keys(values).length) return !!(await getAccountConsent(userId));
    const result = await kysely.updateTable('user').set(values).where('id', '=', userId).executeTakeFirst();
    return result.numUpdatedRows > 0n;
  };

  return {
    getInstallationId,
    hasAcceptedTerms,
    getAccountNames,
    getChannelUsage,
    addUsageCounters,
    getUsageCounters,
    getLastHeartbeatAt,
    completeHeartbeat,
    getAccountConsent,
    setAccountConsent,
  };
};
