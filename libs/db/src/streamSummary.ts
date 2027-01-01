import type { StreamSummaryRepository } from '@runge-bot/core/domain/ports';
import type { StreamSummary } from '@runge-bot/core/domain/streamSummary';
import { sql, type Kysely } from 'kysely';
import type { Database } from './database';
import type { Tables } from './tables';

/** The archived summaries a channel keeps: with the last stream, MAX_STREAM_SUMMARIES. */
const MAX_HISTORY = 29;

export const createStreamSummaryRepository = (db: Database): StreamSummaryRepository => {
  const { kysely } = db;

  const find = (query: Kysely<Tables>, channelId: number) => (
    query.selectFrom('stream_summary').selectAll().where('user_id', '=', channelId).executeTakeFirst()
  );

  return {
    open: (channelId, twitchStartedAt, now, goesOn) => db.transaction(async (trx) => {
      if (goesOn) {
        await trx.updateTable('stream_summary').set({ twitch_started_at: twitchStartedAt, seen_at: now, ended_at: null })
          .where('user_id', '=', channelId).execute();
        return;
      }
      await trx.deleteFrom('stream_summary_viewer').where('user_id', '=', channelId).execute();
      await trx.deleteFrom('stream_summary').where('user_id', '=', channelId).execute();
      await trx.insertInto('stream_summary').values({
        user_id: channelId, started_at: twitchStartedAt, twitch_started_at: twitchStartedAt, seen_at: now, ended_at: null,
        top_raid_id: null, top_raid_name: null,
      }).execute();
    }),
    close: async (channelId, endedAt) => {
      await kysely.updateTable('stream_summary')
        .set({ ended_at: endedAt === undefined ? sql<number>`seen_at` : endedAt })
        .where('user_id', '=', channelId).where('ended_at', 'is', null).execute();
    },
    addMessages: (channelId, viewers) => db.transaction(async (trx) => {
      for (const { twitchId, name, messages } of viewers) {
        await trx.insertInto('stream_summary_viewer').values({ user_id: channelId, twitch_id: twitchId, name, messages })
          .onConflict((conflict) => conflict.columns(['user_id', 'twitch_id'])
            .doUpdateSet({ name, messages: sql<number>`messages + ${messages}` }))
          .execute();
      }
    }),
    addSong: async (channelId, { twitchId, name }) => {
      if ((await find(kysely, channelId))?.ended_at !== null) return;
      await kysely.insertInto('stream_summary_viewer').values({ user_id: channelId, twitch_id: twitchId, name, songs: 1 })
        .onConflict((conflict) => conflict.columns(['user_id', 'twitch_id']).doUpdateSet({ name, songs: sql<number>`songs + 1` }))
        .execute();
    },
    addEvent: async (channelId, event) => {
      const open = kysely.updateTable('stream_summary').where('user_id', '=', channelId).where('ended_at', 'is', null);
      if (event.type === 'raid') {
        const { twitchId, name, viewers } = event;
        // SQLite reads the row as it was before the update, so the three keep the same raid.
        const bigger = sql`top_raid_id IS NULL OR ${viewers} > top_raid_viewers`;
        await open.set({
          raids: sql<number>`raids + 1`,
          top_raid_id: sql<string>`CASE WHEN ${bigger} THEN ${twitchId} ELSE top_raid_id END`,
          top_raid_name: sql<string>`CASE WHEN ${bigger} THEN ${name} ELSE top_raid_name END`,
          top_raid_viewers: sql<number>`CASE WHEN ${bigger} THEN ${viewers} ELSE top_raid_viewers END`,
        }).execute();
      } else {
        const column = event.type === 'follow' ? 'followers' : 'subs';
        await open.set({ [column]: sql<number>`${sql.ref(column)} + 1` }).execute();
      }
    },
    getTimes: async (channelId) => {
      const row = await find(kysely, channelId);
      return row && { twitchStartedAt: row.twitch_started_at, seenAt: row.seen_at, endedAt: row.ended_at };
    },
    get: async (channelId) => {
      const row = await find(kysely, channelId);
      if (!row) return undefined;
      const viewers = await kysely.selectFrom('stream_summary_viewer').selectAll().where('user_id', '=', channelId)
        .orderBy('name').execute();
      return {
        startedAt: row.started_at,
        twitchStartedAt: row.twitch_started_at,
        seenAt: row.seen_at,
        endedAt: row.ended_at,
        followers: row.followers,
        subs: row.subs,
        raids: row.top_raid_id === null ? null : {
          count: row.raids,
          top: { twitchId: row.top_raid_id, name: row.top_raid_name ?? '', viewers: row.top_raid_viewers },
        },
        viewers: viewers.map(({ twitch_id: twitchId, name, messages, songs }) => ({ twitchId, name, messages, songs })),
      };
    },
    // A won giveaway stays current until the next one opens, so its winner may still be only an entry.
    getWinners: async (channelId, from, to) => {
      const rows = await kysely.selectFrom('giveaway')
        .leftJoin('giveaway_entry as finalist', 'finalist.id', 'giveaway.finalist_id')
        .select((eb) => [
          'giveaway.prize', 'giveaway.winner_name', 'giveaway.people', 'finalist.name as finalist_name', 'finalist.twitch_id as finalist_twitch_id',
          eb.selectFrom('giveaway_entry').whereRef('giveaway_entry.giveaway_id', '=', 'giveaway.id').where('fallen', '=', 0)
            .select(({ fn }) => fn.countAll<number>().as('count')).as('entries'),
        ])
        .where('giveaway.user_id', '=', channelId).where('giveaway.phase', '=', 'won')
        .where('giveaway.phase_at', '>=', from).where('giveaway.phase_at', '<=', to)
        .orderBy('giveaway.phase_at').execute();
      return rows.flatMap(({ prize, winner_name: winner, finalist_name: finalist, finalist_twitch_id: twitchId, people, entries }) => {
        const name = winner ?? finalist;
        return name ? [{ twitchId: twitchId ?? null, prize, name, people: people || Number(entries ?? 0) }] : [];
      });
    },
    archive: (channelId, summary) => db.transaction(async (trx) => {
      const values = { user_id: channelId, started_at: summary.startedAt, data_json: JSON.stringify(summary) };
      await trx.insertInto('stream_summary_history').values(values)
        .onConflict((conflict) => conflict.columns(['user_id', 'started_at']).doUpdateSet({ data_json: values.data_json })).execute();
      await trx.deleteFrom('stream_summary_history').where('user_id', '=', channelId)
        .where('started_at', 'not in', trx.selectFrom('stream_summary_history').select('started_at')
          .where('user_id', '=', channelId).orderBy('started_at', 'desc').limit(MAX_HISTORY))
        .execute();
    }),
    getHistory: async (channelId) => (
      await kysely.selectFrom('stream_summary_history').select('data_json').where('user_id', '=', channelId)
        .orderBy('started_at', 'desc').execute()
    ).map(({ data_json: data }) => JSON.parse(data) as StreamSummary),
  };
};
