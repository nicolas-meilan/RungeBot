import type { UserRole } from '@runge-bot/core/actions/userRoles';
import { isMusicCommandName, isMusicShortcutName, type MusicCommandName, type MusicShortcutName } from '@runge-bot/core/configuration/musicCommands';
import {
  DEFAULT_MUSIC_SETTINGS, isSameSong, MAX_MUSIC_PLAYLIST, MusicError,
  type MusicCommandSettings, type MusicPlaylistItem, type MusicQueueItem, type MusicSettings, type MusicSong,
} from '@runge-bot/core/domain/music';
import type { CommandPermissionRepository, MusicRepository } from '@runge-bot/core/domain/ports';
import type { Kysely, Updateable } from 'kysely';
import type { Database } from './database';
import { decrypt, encrypt } from './encryption';
import type { MusicSettingsTable, Tables } from './tables';

type Permissions = Pick<CommandPermissionRepository, 'getCommandPermissionRoleId' | 'parseCommandPermissionRole'>;

export const selectMusicSettings = async (query: Kysely<Tables>, permissions: Permissions, channelId: number): Promise<MusicSettings> => {
  const row = await query.selectFrom('music_settings').selectAll().where('user_id', '=', channelId).executeTakeFirst();
  if (!row) return { ...DEFAULT_MUSIC_SETTINGS, layout: { ...DEFAULT_MUSIC_SETTINGS.layout } };
  const exempt = await query.selectFrom('music_exempt_role as exempt')
    .innerJoin('chat_permission_role as roles', 'roles.id', 'exempt.role_id')
    .select('roles.role_key')
    .where('exempt.user_id', '=', channelId)
    .orderBy('roles.sort_order')
    .execute();
  return {
    enabled: row.enabled === 1,
    videoVisible: row.video_visible === 1,
    separateSource: row.separate_source === 1,
    layout: { x: row.x, y: row.y, width: row.width, height: row.height },
    volume: row.volume,
    paused: row.paused === 1,
    queueLimit: row.queue_limit,
    userLimit: row.user_limit,
    exemptRoles: exempt.map(({ role_key }) => permissions.parseCommandPermissionRole(role_key)).filter((role): role is UserRole => role !== undefined),
    maxDurationSeconds: row.max_duration_seconds,
    playlistEnabled: row.playlist_enabled === 1,
    playlistOnly: row.playlist_only === 1,
  };
};

const flag = (value: boolean | undefined): number | undefined => (value === undefined ? undefined : Number(value));

const toColumns = (changes: Partial<MusicSettings>): Updateable<MusicSettingsTable> => {
  const columns: Updateable<MusicSettingsTable> = {
    enabled: flag(changes.enabled),
    video_visible: flag(changes.videoVisible),
    separate_source: flag(changes.separateSource),
    ...changes.layout && { x: changes.layout.x, y: changes.layout.y, width: changes.layout.width, height: changes.layout.height },
    volume: changes.volume,
    paused: flag(changes.paused),
    queue_limit: changes.queueLimit,
    user_limit: changes.userLimit,
    max_duration_seconds: changes.maxDurationSeconds,
    playlist_enabled: flag(changes.playlistEnabled),
    playlist_only: flag(changes.playlistOnly),
  };
  return Object.fromEntries(Object.entries(columns).filter(([, value]) => value !== undefined));
};

export const saveMusicSettings = async (
  trx: Kysely<Tables>, permissions: Permissions, channelId: number, changes: Partial<MusicSettings>,
): Promise<void> => {
  const { numInsertedOrUpdatedRows } = await trx.insertInto('music_settings').values({ user_id: channelId }).onConflict((conflict) => conflict.doNothing()).executeTakeFirst();
  const columns = toColumns(changes);
  if (Object.keys(columns).length) await trx.updateTable('music_settings').set(columns).where('user_id', '=', channelId).execute();
  // Without rows only the broadcaster is exempt, so a new channel gets the default ones.
  const exemptRoles = changes.exemptRoles ?? (numInsertedOrUpdatedRows ? DEFAULT_MUSIC_SETTINGS.exemptRoles : undefined);
  if (!exemptRoles) return;
  await trx.deleteFrom('music_exempt_role').where('user_id', '=', channelId).execute();
  if (!exemptRoles.length) return;
  await trx.insertInto('music_exempt_role')
    .values(exemptRoles.map((role) => ({ user_id: channelId, role_id: permissions.getCommandPermissionRoleId(role) })))
    .execute();
};

export const selectMusicCommands = async (
  query: Kysely<Tables>, permissions: Permissions, channelId: number,
): Promise<Map<MusicCommandName, MusicCommandSettings>> => {
  const commands = await query.selectFrom('music_command').select(['command', 'enabled']).where('user_id', '=', channelId).execute();
  const roles = await query.selectFrom('music_command_role as command_roles')
    .innerJoin('chat_permission_role as roles', 'roles.id', 'command_roles.role_id')
    .select(['command_roles.command', 'roles.role_key'])
    .where('command_roles.user_id', '=', channelId)
    .orderBy('roles.sort_order')
    .execute();
  return new Map(commands.flatMap(({ command, enabled }) => (isMusicCommandName(command) ? [[command, {
    enabled: enabled === 1,
    allowedRoles: roles.filter((role) => role.command === command)
      .map(({ role_key }) => permissions.parseCommandPermissionRole(role_key))
      .filter((role): role is UserRole => role !== undefined),
  }] as const] : [])));
};

export const saveMusicCommand = async (
  trx: Kysely<Tables>, permissions: Permissions, channelId: number, name: MusicCommandName, { enabled, allowedRoles }: MusicCommandSettings,
): Promise<void> => {
  await trx.insertInto('music_command')
    .values({ user_id: channelId, command: name, enabled: Number(enabled) })
    .onConflict((conflict) => conflict.columns(['user_id', 'command']).doUpdateSet({ enabled: Number(enabled) }))
    .execute();
  await trx.deleteFrom('music_command_role').where('user_id', '=', channelId).where('command', '=', name).execute();
  if (!allowedRoles.length) return;
  await trx.insertInto('music_command_role')
    .values(allowedRoles.map((role) => ({ user_id: channelId, command: name, role_id: permissions.getCommandPermissionRoleId(role) })))
    .execute();
};

export const selectDisabledMusicShortcuts = async (query: Kysely<Tables>, channelId: number): Promise<MusicShortcutName[]> => (
  (await query.selectFrom('music_command').select('command').where('user_id', '=', channelId).where('enabled', '=', 0).execute())
    .map(({ command }) => command)
    .filter(isMusicShortcutName)
);

/** A shortcut is a row of its own; its roles are the ones of the command it runs. */
export const saveMusicShortcut = async (query: Kysely<Tables>, channelId: number, name: MusicShortcutName, enabled: boolean): Promise<void> => {
  await query.insertInto('music_command')
    .values({ user_id: channelId, command: name, enabled: Number(enabled) })
    .onConflict((conflict) => conflict.columns(['user_id', 'command']).doUpdateSet({ enabled: Number(enabled) }))
    .execute();
};

export const selectMusicPlaylist = (query: Kysely<Tables>, channelId: number): Promise<MusicPlaylistItem[]> => (
  query.selectFrom('music_playlist_item')
    .select(['id', 'provider', 'track_id as trackId', 'title', 'artist'])
    .where('user_id', '=', channelId)
    .orderBy('position')
    .execute()
);

/** Adds a song at the end of the playlist; undefined when it is already there. */
export const insertMusicPlaylistItem = async (trx: Kysely<Tables>, channelId: number, song: MusicSong): Promise<MusicPlaylistItem | undefined> => {
  const { provider, trackId, title, artist } = song;
  const items = await trx.selectFrom('music_playlist_item').select(['provider', 'track_id', 'position']).where('user_id', '=', channelId).orderBy('position').execute();
  if (items.some((item) => item.provider === provider && item.track_id === trackId)) return undefined;
  if (items.length >= MAX_MUSIC_PLAYLIST) throw new MusicError(`A playlist has at most ${MAX_MUSIC_PLAYLIST} songs.`);
  const { insertId } = await trx.insertInto('music_playlist_item')
    .values({ user_id: channelId, position: items.length ? items[items.length - 1].position + 1 : 0, provider, track_id: trackId, title, artist })
    .executeTakeFirstOrThrow();
  return { id: Number(insertId), provider, trackId, title, artist };
};

export const createMusicRepository = (db: Database, { permissions }: { permissions: Permissions }): MusicRepository => {
  const { kysely } = db;
  /** An ID is never used twice, even after its song left: the overlay tells the songs apart by it. */
  let lastQueueItemId = 0;
  const played = new Map<number, readonly MusicQueueItem[]>();

  const selectQueue = async (query: Kysely<Tables>, channelId: number): Promise<MusicQueueItem[]> => (
    (await query.selectFrom('music_queue_item').selectAll().where('user_id', '=', channelId).orderBy('position').orderBy('id').execute())
      .map((row) => ({
        id: row.id,
        provider: row.provider,
        trackId: row.track_id,
        title: row.title,
        artist: row.artist,
        requester: row.requester_name === null ? null : { twitchId: row.requester_twitch_id, name: row.requester_name },
      }))
  );

  const insertQueueItem = async (
    trx: Kysely<Tables>, channelId: number, position: number, { provider, trackId, title, artist }: MusicSong, requester: MusicQueueItem['requester'],
  ): Promise<MusicQueueItem> => {
    lastQueueItemId = Math.max(Date.now(), lastQueueItemId + 1);
    const id = lastQueueItemId;
    await trx.insertInto('music_queue_item')
      .values({
        id,
        user_id: channelId,
        position,
        provider,
        track_id: trackId,
        title,
        artist,
        requester_twitch_id: requester?.twitchId ?? null,
        requester_name: requester?.name ?? null,
        created_at: Date.now(),
      })
      .execute();
    return { id, provider, trackId, title, artist, requester };
  };

  /** Writes the order again from 0, after a song left or moved. */
  const saveOrder = async (trx: Kysely<Tables>, items: MusicQueueItem[]): Promise<void> => {
    for (const [position, { id }] of items.entries()) {
      await trx.updateTable('music_queue_item').set({ position }).where('id', '=', id).execute();
    }
  };

  return {
    getSettings: (channelId) => selectMusicSettings(kysely, permissions, channelId),
    saveSettings: (channelId, changes) => db.transaction((trx) => saveMusicSettings(trx, permissions, channelId, changes)),
    pauseAll: async () => {
      await kysely.updateTable('music_settings').set({ paused: 1 }).where('enabled', '=', 1).execute();
    },
    getProviderKey: async (channelId, provider) => {
      const row = await kysely.selectFrom('music_provider_key').select('api_key').where('user_id', '=', channelId).where('provider', '=', provider).executeTakeFirst();
      return row && decrypt(row.api_key);
    },
    setProviderKey: async (channelId, provider, key) => {
      if (key === null) {
        await kysely.deleteFrom('music_provider_key').where('user_id', '=', channelId).where('provider', '=', provider).execute();
        return;
      }
      const api_key = encrypt(key);
      await kysely.insertInto('music_provider_key')
        .values({ user_id: channelId, provider, api_key })
        .onConflict((conflict) => conflict.columns(['user_id', 'provider']).doUpdateSet({ api_key }))
        .execute();
    },
    getCommands: (channelId) => selectMusicCommands(kysely, permissions, channelId),
    saveCommand: (channelId, name, settings) => db.transaction((trx) => saveMusicCommand(trx, permissions, channelId, name, settings)),
    getDisabledShortcuts: (channelId) => selectDisabledMusicShortcuts(kysely, channelId),
    saveShortcut: (channelId, name, enabled) => saveMusicShortcut(kysely, channelId, name, enabled),
    getQueue: (channelId) => selectQueue(kysely, channelId),
    addToQueue: (channelId, song, requester, limits) => db.transaction(async (trx) => {
      const queue = await selectQueue(trx, channelId);
      const waiting = queue.slice(1);
      if (queue.some((item) => isSameSong(item, song))) return 'repeated';
      if (limits.queue !== undefined && waiting.length >= limits.queue) return 'queue-full';
      const own = waiting.filter((item) => item.requester && item.requester.twitchId === requester.twitchId).length;
      if (limits.user !== undefined && own >= limits.user) return 'user-limit';
      return { item: await insertQueueItem(trx, channelId, queue.length, song, requester), position: queue.length };
    }),
    addToEmptyQueue: (channelId, song) => db.transaction(async (trx) => {
      if ((await selectQueue(trx, channelId)).length) return false;
      await insertQueueItem(trx, channelId, 0, song, null);
      return true;
    }),
    playNow: (channelId, song, { keepCurrent = false } = {}) => db.transaction(async (trx) => {
      const [current, ...waiting] = await selectQueue(trx, channelId);
      if (current && isSameSong(current, song)) return undefined;
      const left = keepCurrent ? undefined : current;
      if (left) await trx.deleteFrom('music_queue_item').where('id', '=', left.id).execute();
      const chosen = waiting.find((item) => isSameSong(item, song)) ?? await insertQueueItem(trx, channelId, 0, song, song.requester ?? null);
      await saveOrder(trx, [chosen, ...(current && !left ? [current] : []), ...waiting.filter((item) => item !== chosen)]);
      return left;
    }),
    getPlayed: (channelId) => played.get(channelId) ?? [],
    setPlayed: (channelId, songs) => void played.set(channelId, songs),
    removeFromQueue: (channelId, itemId) => db.transaction(async (trx) => {
      const queue = await selectQueue(trx, channelId);
      const removed = queue.find(({ id }) => id === itemId);
      if (!removed) return undefined;
      await trx.deleteFrom('music_queue_item').where('id', '=', itemId).execute();
      await saveOrder(trx, queue.filter((item) => item !== removed));
      return removed;
    }),
    clearQueue: (channelId) => db.transaction(async (trx) => {
      const waiting = (await selectQueue(trx, channelId)).slice(1);
      for (const { id } of waiting) await trx.deleteFrom('music_queue_item').where('id', '=', id).execute();
      return waiting.length;
    }),
    promoteInQueue: (channelId, itemId) => db.transaction(async (trx) => {
      const [current, ...waiting] = await selectQueue(trx, channelId);
      const promoted = waiting.find(({ id }) => id === itemId);
      if (!current || !promoted) return false;
      await saveOrder(trx, [current, promoted, ...waiting.filter((item) => item !== promoted)]);
      return true;
    }),
    getPlaylist: (channelId) => selectMusicPlaylist(kysely, channelId),
    addToPlaylist: (channelId, song) => db.transaction((trx) => insertMusicPlaylistItem(trx, channelId, song)),
    removeFromPlaylist: async (channelId, itemId) => {
      const { numDeletedRows } = await kysely.deleteFrom('music_playlist_item')
        .where('user_id', '=', channelId)
        .where('id', '=', itemId)
        .executeTakeFirst();
      return numDeletedRows > 0n;
    },
    clearPlaylist: async (channelId) => {
      const { numDeletedRows } = await kysely.deleteFrom('music_playlist_item').where('user_id', '=', channelId).executeTakeFirst();
      return Number(numDeletedRows);
    },
  };
};
