import type { StreamSummaryRepository } from '@runge-bot/core/domain/ports';
import { sql, type Kysely } from 'kysely';
import type { Database } from './database';
import type { Tables } from './tables';

/** A stream that starts this soon after the last one ended is the same one, after a dropped connection. */
const RESUME_MS = 15 * 60 * 1000;

export const createStreamSummaryRepository = (db: Database): StreamSummaryRepository => {
  const { kysely } = db;

  const find = (query: Kysely<Tables>, channelId: number) => (
    query.selectFrom('stream_summary').selectAll().where('user_id', '=', channelId).executeTakeFirst()
  );

  return {
    open: (channelId, twitchStartedAt, now) => db.transaction(async (trx) => {
      const row = await find(trx, channelId);
      const goesOn = row && (row.twitch_started_at === twitchStartedAt || twitchStartedAt - (row.ended_at ?? row.seen_at) < RESUME_MS);
      if (goesOn) {
        await trx.updateTable('stream_summary').set({ twitch_started_at: twitchStartedAt, seen_at: now, ended_at: null })
          .where('user_id', '=', channelId).execute();
        return;
      }
      await trx.deleteFrom('stream_summary_viewer').where('user_id', '=', channelId).execute();
      const values = { started_at: twitchStartedAt, twitch_started_at: twitchStartedAt, seen_at: now, ended_at: null };
      await trx.insertInto('stream_summary').values({ user_id: channelId, ...values })
        .onConflict((conflict) => conflict.column('user_id').doUpdateSet(values)).execute();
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
    get: async (channelId) => {
      const row = await find(kysely, channelId);
      if (!row) return undefined;
      const viewers = await kysely.selectFrom('stream_summary_viewer').selectAll().where('user_id', '=', channelId)
        .orderBy('name').execute();
      return {
        startedAt: row.started_at,
        endedAt: row.ended_at,
        viewers: viewers.map(({ twitch_id: twitchId, name, messages, songs }) => ({ twitchId, name, messages, songs })),
      };
    },
    // A won giveaway stays current until the next one opens, so its winner may still be only an entry.
    getWinners: async (channelId, from, to) => {
      const rows = await kysely.selectFrom('giveaway')
        .leftJoin('giveaway_entry as finalist', 'finalist.id', 'giveaway.finalist_id')
        .select((eb) => [
          'giveaway.prize', 'giveaway.winner_name', 'giveaway.people', 'finalist.name as finalist_name',
          eb.selectFrom('giveaway_entry').whereRef('giveaway_entry.giveaway_id', '=', 'giveaway.id').where('fallen', '=', 0)
            .select(({ fn }) => fn.countAll<number>().as('count')).as('entries'),
        ])
        .where('giveaway.user_id', '=', channelId).where('giveaway.phase', '=', 'won')
        .where('giveaway.phase_at', '>=', from).where('giveaway.phase_at', '<=', to)
        .orderBy('giveaway.phase_at').execute();
      return rows.flatMap(({ prize, winner_name: winner, finalist_name: finalist, people, entries }) => {
        const name = winner ?? finalist;
        return name ? [{ prize, name, people: people || Number(entries ?? 0) }] : [];
      });
    },
  };
};
