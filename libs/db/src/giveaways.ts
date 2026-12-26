import type { UserRole } from '@runge-bot/core/actions/userRoles';
import type { Giveaway, GiveawayEntry, GiveawaySettings } from '@runge-bot/core/domain/giveaway';
import type { CommandPermissionRepository, GiveawayRepository } from '@runge-bot/core/domain/ports';
import type { Kysely, Selectable } from 'kysely';
import type { Database } from './database';
import type { GiveawayEntryTable, GiveawayTable, Tables } from './tables';

type Permissions = Pick<CommandPermissionRepository, 'parseCommandPermissionRole'>;

/** Finished giveaways a channel keeps. */
const MAX_PAST = 50;

const toEntry = (row: Selectable<GiveawayEntryTable>): GiveawayEntry => ({
  id: row.id, twitchId: row.twitch_id, name: row.name, color: row.color, avatarUrl: row.avatar_url || null,
});

export const createGiveawayRepository = (db: Database, { permissions }: { permissions: Permissions }): GiveawayRepository => {
  const { kysely } = db;

  const toSettings = (row: Selectable<GiveawayTable>): GiveawaySettings => ({
    prize: row.prize,
    command: row.command,
    allowedRoles: (JSON.parse(row.allowed_roles) as string[])
      .map((role) => permissions.parseCommandPermissionRole(role))
      .filter((role): role is UserRole => role !== undefined),
    language: row.language,
    battle: row.battle_id !== null && row.battle_url !== null ? { id: row.battle_id, url: row.battle_url } : null,
    crySeconds: row.cry_seconds,
    durationSeconds: row.duration_seconds,
  });

  const findEntry = async (query: Kysely<Tables>, id: number | null): Promise<GiveawayEntry | null> => {
    if (id === null) return null;
    const row = await query.selectFrom('giveaway_entry').selectAll().where('id', '=', id).executeTakeFirst();
    return row ? toEntry(row) : null;
  };

  const selectCurrent = async (query: Kysely<Tables>, channelId: number): Promise<Giveaway | undefined> => {
    const row = await query.selectFrom('giveaway').selectAll().where('user_id', '=', channelId).where('ended_at', 'is', null).executeTakeFirst();
    return row && {
      ...toSettings(row),
      id: row.id,
      createdAt: row.created_at,
      phase: row.phase,
      phaseAt: row.phase_at,
      foughtAt: row.fought_at,
      round: row.round,
      fightSeconds: row.fight_seconds,
      finalist: await findEntry(query, row.finalist_id),
      fallen: await findEntry(query, row.fallen_id),
      cry: row.cry,
    };
  };

  const fighters = (query: Kysely<Tables>, giveawayId: number) => (
    query.selectFrom('giveaway_entry').where('giveaway_id', '=', giveawayId).where('fallen', '=', 0)
  );

  const countPeople = async (query: Kysely<Tables>, giveawayId: number): Promise<number> => (
    Number((await fighters(query, giveawayId).select(({ fn }) => fn.countAll<number>().as('count')).executeTakeFirstOrThrow()).count)
  );

  return {
    getCurrent: (channelId) => selectCurrent(kysely, channelId),
    getActiveChannels: async () => (
      (await kysely.selectFrom('giveaway').select('user_id').where('ended_at', 'is', null).execute()).map(({ user_id }) => user_id)
    ),
    getLastSettings: async (channelId) => {
      const row = await kysely.selectFrom('giveaway').selectAll().where('user_id', '=', channelId).orderBy('id', 'desc').limit(1).executeTakeFirst();
      return row && toSettings(row);
    },
    getPast: async (channelId, limit) => (
      await kysely.selectFrom('giveaway').select(['id', 'prize', 'phase', 'winner_name', 'people', 'ended_at'])
        .where('user_id', '=', channelId).where('ended_at', 'is not', null)
        .orderBy('ended_at', 'desc').orderBy('id', 'desc').limit(limit).execute()
    ).map(({ id, prize, phase, winner_name: winner, people, ended_at: endedAt }) => ({
      id, prize, winner, cancelled: phase !== 'won' && phase !== 'lost', people, endedAt: endedAt ?? 0,
    })),
    create: (channelId, settings, now, { copyFrom } = {}) => db.transaction(async (trx) => {
      const { insertId } = await trx.insertInto('giveaway').values({
        user_id: channelId,
        prize: settings.prize,
        command: settings.command,
        allowed_roles: JSON.stringify(settings.allowedRoles),
        language: settings.language,
        battle_id: settings.battle?.id ?? null,
        battle_url: settings.battle?.url ?? null,
        cry_seconds: settings.crySeconds,
        duration_seconds: settings.durationSeconds,
        phase: 'open',
        phase_at: now,
        created_at: now,
      }).executeTakeFirstOrThrow();
      const id = Number(insertId);
      if (copyFrom !== undefined) {
        await trx.updateTable('giveaway_entry').set({ giveaway_id: id, place: null, fallen: 0 }).where('giveaway_id', '=', copyFrom).execute();
      }
      const previous = trx.selectFrom('giveaway').select('id').where('user_id', '=', channelId).where('id', '!=', id);
      await trx.deleteFrom('giveaway_entry').where('giveaway_id', 'in', previous).execute();
      const kept = trx.selectFrom('giveaway').select('id').where('user_id', '=', channelId).orderBy('id', 'desc').limit(MAX_PAST + 1);
      await trx.deleteFrom('giveaway').where('user_id', '=', channelId).where('id', 'not in', kept).execute();
      const created = await selectCurrent(trx, channelId);
      if (!created) throw new Error('The giveaway was not created.');
      return created;
    }),
    setPhase: async (giveawayId, from, phase, now, { cry } = {}) => {
      const { numUpdatedRows } = await kysely.updateTable('giveaway')
        .set({ phase, phase_at: now, ...(cry === undefined ? {} : { cry }) })
        .where('id', '=', giveawayId).where('ended_at', 'is', null).where('phase', 'in', from)
        .executeTakeFirst();
      return numUpdatedRows > 0n;
    },
    startFight: (giveawayId, from, draw, now) => db.transaction(async (trx) => {
      const row = await trx.selectFrom('giveaway').select(['phase', 'finalist_id', 'round'])
        .where('id', '=', giveawayId).where('ended_at', 'is', null).executeTakeFirst();
      if (!row || !from.includes(row.phase)) return false;
      const people = await fighters(trx, giveawayId).select('id').orderBy('id').execute();
      const { order, seconds } = draw(people.map(({ id }) => id));
      const fallen = row.phase === 'lost' ? row.finalist_id : null;
      if (fallen !== null) await trx.updateTable('giveaway_entry').set({ fallen: 1, place: null }).where('id', '=', fallen).execute();
      for (const [place, id] of order.entries()) {
        await trx.updateTable('giveaway_entry').set({ place }).where('id', '=', id).where('giveaway_id', '=', giveawayId).execute();
      }
      await trx.updateTable('giveaway').set({
        phase: 'fight', phase_at: now, fought_at: now, round: row.round + 1, fight_seconds: seconds, finalist_id: order[0], fallen_id: fallen, cry: null,
        // The people of a rematch are the same giveaway's.
        ...(row.round === 0 ? { people: order.length } : {}),
      }).where('id', '=', giveawayId).execute();
      return true;
    }),
    finish: (giveawayId, from, now) => db.transaction(async (trx) => {
      const row = await trx.selectFrom('giveaway').select(['phase', 'finalist_id'])
        .where('id', '=', giveawayId).where('ended_at', 'is', null).executeTakeFirst();
      if (!row || !from.includes(row.phase)) return false;
      const winner = row.phase === 'won' ? await findEntry(trx, row.finalist_id) : null;
      await trx.updateTable('giveaway').set({ ended_at: now, winner_name: winner?.name ?? null }).where('id', '=', giveawayId).execute();
      return true;
    }),
    remove: async (giveawayId, from) => {
      const { numDeletedRows } = await kysely.deleteFrom('giveaway')
        .where('id', '=', giveawayId).where('ended_at', 'is', null).where('phase', 'in', from).executeTakeFirst();
      return numDeletedRows > 0n;
    },
    addPerson: (giveawayId, { twitchId, name, color }, now) => db.transaction(async (trx) => {
      const open = await trx.selectFrom('giveaway').select('id')
        .where('id', '=', giveawayId).where('phase', '=', 'open').where('ended_at', 'is', null).executeTakeFirst();
      if (!open) return false;
      const { numInsertedOrUpdatedRows } = await trx.insertInto('giveaway_entry')
        .values({ giveaway_id: giveawayId, twitch_id: twitchId, name, color, joined_at: now })
        .onConflict((conflict) => conflict.columns(['giveaway_id', 'twitch_id']).doNothing())
        .executeTakeFirst();
      return (numInsertedOrUpdatedRows ?? 0n) > 0n;
    }),
    removePerson: async (giveawayId, entryId) => (
      await kysely.deleteFrom('giveaway_entry').where('id', '=', entryId)
        .where('giveaway_id', 'in', kysely.selectFrom('giveaway').select('id').where('id', '=', giveawayId).where('phase', 'in', ['open', 'closed']))
        .returning('name').executeTakeFirst()
    )?.name,
    countPeople: (giveawayId) => countPeople(kysely, giveawayId),
    getLastPeople: async (giveawayId, limit) => (await fighters(kysely, giveawayId).selectAll().orderBy('id', 'desc').limit(limit).execute()).map(toEntry),
    getFighters: async (giveawayId, limit) => (
      await fighters(kysely, giveawayId).selectAll().where('place', 'is not', null).orderBy('place').limit(limit).execute()
    ).map(toEntry),
    getPeopleWithoutAvatar: async (giveawayId, limit) => (
      await fighters(kysely, giveawayId).selectAll().where('avatar_url', 'is', null).orderBy('id', 'desc').limit(limit).execute()
    ).map(toEntry),
    setAvatars: (giveawayId, avatars) => db.transaction(async (trx) => {
      for (const [twitchId, url] of avatars) {
        await trx.updateTable('giveaway_entry').set({ avatar_url: url ?? '' })
          .where('giveaway_id', '=', giveawayId).where('twitch_id', '=', twitchId).execute();
      }
    }),
  };
};
