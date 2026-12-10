import type { NewPanelSession, PanelModeration, StoredPanelSession } from '@runge-bot/core/domain/panelSessions';
import type { PanelSessionRepository } from '@runge-bot/core/domain/ports';
import type { Database } from './database';

const parseTwitchIds = (json: string): string[] => {
  const value: unknown = JSON.parse(json);
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
};

export const createPanelSessionRepository = (db: Database): PanelSessionRepository => {
  const { kysely } = db;

  const create = async (session: NewPanelSession): Promise<void> => {
    await kysely.insertInto('panel_session')
      .values({
        id_hash: session.idHash,
        user_id: session.userId,
        moderated_twitch_ids: JSON.stringify(session.moderatedTwitchIds),
        moderation_checked_at: session.moderationCheckedAt,
        last_seen_at: session.lastSeenAt,
        expires_at: session.expiresAt,
      })
      .execute();
  };

  const find = async (idHash: string): Promise<StoredPanelSession | undefined> => {
    const row = await kysely.selectFrom('panel_session')
      .innerJoin('user', 'user.id', 'panel_session.user_id')
      .select([
        'panel_session.id_hash', 'panel_session.user_id', 'user.twitch_id', 'user.twitch_username',
        'panel_session.moderated_twitch_ids', 'panel_session.moderation_checked_at',
        'panel_session.last_seen_at', 'panel_session.expires_at',
      ])
      .where('panel_session.id_hash', '=', idHash)
      .executeTakeFirst();
    return row && {
      idHash: row.id_hash,
      userId: row.user_id,
      twitchId: row.twitch_id,
      login: row.twitch_username,
      moderatedTwitchIds: parseTwitchIds(row.moderated_twitch_ids),
      moderationCheckedAt: row.moderation_checked_at,
      lastSeenAt: row.last_seen_at,
      expiresAt: row.expires_at,
    };
  };

  const updateModeration = async (idHash: string, moderation: PanelModeration): Promise<void> => {
    await kysely.updateTable('panel_session')
      .set({
        moderated_twitch_ids: JSON.stringify(moderation.moderatedTwitchIds),
        moderation_checked_at: moderation.moderationCheckedAt,
      })
      .where('id_hash', '=', idHash)
      .execute();
  };

  const touch = async (idHash: string, lastSeenAt: number, expiresAt: number): Promise<void> => {
    await kysely.updateTable('panel_session')
      .set({ last_seen_at: lastSeenAt, expires_at: expiresAt })
      .where('id_hash', '=', idHash)
      .execute();
  };

  const remove = async (idHash: string): Promise<void> => {
    await kysely.deleteFrom('panel_session').where('id_hash', '=', idHash).execute();
  };

  const deleteExpired = async (now: number): Promise<number> => {
    const { numDeletedRows } = await kysely.deleteFrom('panel_session').where('expires_at', '<=', now).executeTakeFirst();
    return Number(numDeletedRows);
  };

  const deleteForUser = async (userId: number): Promise<number> => {
    const { numDeletedRows } = await kysely.deleteFrom('panel_session').where('user_id', '=', userId).executeTakeFirst();
    return Number(numDeletedRows);
  };

  return { create, find, updateModeration, touch, delete: remove, deleteExpired, deleteForUser };
};
