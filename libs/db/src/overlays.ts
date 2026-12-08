import type { OverlayRepository } from '@runge-bot/core/domain/ports';
import { OverlayStorageLimitError } from '@runge-bot/core/domain/overlay';
import type { NewOverlayAction, OverlayAction, OverlayAssetRecord, OverlayEventConfiguration, OverlaySettings, OverlayTriggerSource } from '@runge-bot/core/domain/overlay';
import type { Database } from './database';

const parseConfig = (raw: string): Record<string, unknown> => {
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Stored overlay action config is invalid.');
  return value as Record<string, unknown>;
};

export const createOverlayRepository = (db: Database): OverlayRepository => {
  const { kysely } = db;

  const getOverlayId = async (channelId: number): Promise<number | undefined> => (
    await kysely.selectFrom('overlay').select('id').where('user_id', '=', channelId).executeTakeFirst()
  )?.id;

  const toAsset = (row: { id: number; overlay_id: number; storage_key: string; original_name: string; media_type: string; size_bytes: number }): OverlayAssetRecord => ({
    id: row.id,
    overlayId: row.overlay_id,
    storageKey: row.storage_key,
    originalName: row.original_name,
    mediaType: row.media_type,
    sizeBytes: row.size_bytes,
  });

  const getSettings = async (channelId: number): Promise<OverlaySettings | undefined> => {
    const row = await kysely.selectFrom('overlay').select(['user_id', 'width', 'height']).where('user_id', '=', channelId).executeTakeFirst();
    return row && { userId: row.user_id, width: row.width, height: row.height };
  };

  const saveSettings = async (channelId: number, width: number, height: number): Promise<OverlaySettings> => {
    const { numUpdatedRows } = await kysely.updateTable('overlay').set({ width, height }).where('user_id', '=', channelId).executeTakeFirst();
    if (!numUpdatedRows) throw new Error('The broadcaster has no overlay.');
    return { userId: channelId, width, height };
  };

  const getEvent = async (channelId: number, source: OverlayTriggerSource, eventKey: string): Promise<OverlayEventConfiguration | undefined> => {
    const overlayId = await getOverlayId(channelId);
    if (overlayId === undefined) return undefined;
    const event = await kysely.selectFrom('overlay_event').selectAll()
      .where('overlay_id', '=', overlayId).where('source', '=', source).where('event_key', '=', eventKey).executeTakeFirst();
    if (!event) return undefined;
    const rows = await kysely.selectFrom('overlay_action as action')
      .leftJoin('overlay_action_asset as actionAsset', 'actionAsset.overlay_action_id', 'action.id')
      .leftJoin('overlay_asset as asset', 'asset.id', 'actionAsset.overlay_asset_id')
      .select([
        'action.id as action_id', 'action.position as action_position', 'action.type as action_type',
        'action.duration_seconds', 'action.config_json', 'actionAsset.position as asset_position',
        'actionAsset.role as asset_role', 'asset.id as asset_id', 'asset.storage_key', 'asset.original_name',
        'asset.media_type', 'asset.size_bytes',
      ])
      .where('action.overlay_event_id', '=', event.id)
      .orderBy('action.position').orderBy('actionAsset.position').execute();
    const actions = new Map<number, OverlayAction>();
    for (const row of rows) {
      let action = actions.get(row.action_id);
      if (!action) {
        action = {
          id: row.action_id,
          position: row.action_position,
          type: row.action_type as OverlayAction['type'],
          durationSeconds: row.duration_seconds,
          config: parseConfig(row.config_json),
          assets: [],
        };
        actions.set(action.id, action);
      }
      if (row.asset_id !== null && row.asset_position !== null && row.asset_role !== null) {
        action.assets.push({
          id: row.asset_id,
          storageKey: row.storage_key!,
          position: row.asset_position,
          role: row.asset_role as OverlayAction['assets'][number]['role'],
          originalName: row.original_name!,
          mediaType: row.media_type!,
          sizeBytes: row.size_bytes!,
        });
      }
    }
    return {
      id: event.id,
      source: event.source as OverlayTriggerSource,
      eventKey: event.event_key,
      enabled: event.enabled === 1,
      actions: [...actions.values()],
    };
  };

  const listEvents = async (channelId: number): Promise<OverlayEventConfiguration[]> => {
    const overlayId = await getOverlayId(channelId);
    if (overlayId === undefined) return [];
    const rows = await kysely.selectFrom('overlay_event').select(['source', 'event_key'])
      .where('overlay_id', '=', overlayId).orderBy('source').orderBy('event_key').execute();
    const result = await Promise.all(rows.map(({ source, event_key }) => getEvent(channelId, source as OverlayTriggerSource, event_key)));
    return result.filter((event): event is OverlayEventConfiguration => !!event);
  };

  const saveEvent = async (
    channelId: number,
    source: OverlayTriggerSource,
    eventKey: string,
    enabled: boolean,
    actions: NewOverlayAction[],
  ): Promise<OverlayEventConfiguration> => {
    const overlayId = await getOverlayId(channelId);
    if (overlayId === undefined) throw new Error('The broadcaster has no overlay.');
    await db.transaction(async (trx) => {
      await trx.insertInto('overlay_event').values({ overlay_id: overlayId, source, event_key: eventKey, enabled: enabled ? 1 : 0 })
        .onConflict((conflict) => conflict.columns(['overlay_id', 'source', 'event_key']).doUpdateSet({ enabled: enabled ? 1 : 0 }))
        .execute();
      const event = await trx.selectFrom('overlay_event').select('id').where('overlay_id', '=', overlayId)
        .where('source', '=', source).where('event_key', '=', eventKey).executeTakeFirstOrThrow();
      await trx.deleteFrom('overlay_action').where('overlay_event_id', '=', event.id).execute();
      for (const action of actions) {
        const inserted = await trx.insertInto('overlay_action').values({
          overlay_event_id: event.id,
          position: action.position,
          type: action.type,
          duration_seconds: action.durationSeconds,
          config_json: JSON.stringify(action.config),
        }).returning('id').executeTakeFirstOrThrow();
        for (const asset of action.assets) {
          const owned = await trx.selectFrom('overlay_asset').select(['id', 'media_type'])
            .where('id', '=', asset.assetId).where('overlay_id', '=', overlayId).executeTakeFirst();
          if (!owned) throw new Error('An overlay action references a missing or foreign asset.');
          const roleMatches = asset.role === 'resource'
            || (asset.role === 'image' && owned.media_type.startsWith('image/'))
            || (asset.role === 'audio' && owned.media_type.startsWith('audio/'))
            || (asset.role === 'video' && owned.media_type.startsWith('video/'))
            || (asset.role === 'html' && owned.media_type === 'text/html')
            || (asset.role === 'css' && owned.media_type === 'text/css')
            || (asset.role === 'javascript' && owned.media_type === 'text/javascript');
          if (!roleMatches) throw new Error(`Overlay asset type does not match the ${asset.role} role.`);
          await trx.insertInto('overlay_action_asset').values({
            overlay_action_id: inserted.id,
            overlay_asset_id: asset.assetId,
            position: asset.position,
            role: asset.role,
          }).execute();
        }
      }
    });
    const saved = await getEvent(channelId, source, eventKey);
    if (!saved) throw new Error('Overlay event could not be loaded after saving.');
    return saved;
  };

  const removeEvent = async (channelId: number, source: OverlayTriggerSource, eventKey: string): Promise<boolean> => {
    const overlayId = await getOverlayId(channelId);
    if (overlayId === undefined) return false;
    const { numDeletedRows } = await kysely.deleteFrom('overlay_event').where('overlay_id', '=', overlayId)
      .where('source', '=', source).where('event_key', '=', eventKey).executeTakeFirst();
    return numDeletedRows > 0;
  };

  const addAsset: OverlayRepository['addAsset'] = async (channelId, asset) => {
    const overlayId = await getOverlayId(channelId);
    if (overlayId === undefined) throw new Error('The broadcaster has no overlay.');
    const row = await db.transaction(async (trx) => {
      const usage = await trx.selectFrom('overlay_asset').select((eb) => [
        eb.fn.count<number>('id').as('count'),
        eb.fn.coalesce(eb.fn.sum<number>('size_bytes'), eb.val(0)).as('bytes'),
      ]).where('overlay_id', '=', overlayId).executeTakeFirstOrThrow();
      if (Number(usage.count) >= 500 || Number(usage.bytes) + asset.sizeBytes > 250 * 1024 * 1024) throw new OverlayStorageLimitError();
      return trx.insertInto('overlay_asset').values({
        overlay_id: overlayId,
        storage_key: asset.storageKey,
        original_name: asset.originalName,
        media_type: asset.mediaType,
        size_bytes: asset.sizeBytes,
        created_at: Date.now(),
      }).returningAll().executeTakeFirstOrThrow();
    });
    return toAsset(row);
  };

  const getAsset = async (channelId: number, assetId: number): Promise<OverlayAssetRecord | undefined> => {
    const row = await kysely.selectFrom('overlay_asset').innerJoin('overlay', 'overlay.id', 'overlay_asset.overlay_id')
      .select(['overlay_asset.id', 'overlay_asset.overlay_id', 'overlay_asset.storage_key', 'overlay_asset.original_name', 'overlay_asset.media_type', 'overlay_asset.size_bytes'])
      .where('overlay.user_id', '=', channelId).where('overlay_asset.id', '=', assetId).executeTakeFirst();
    return row && toAsset(row);
  };

  const getAssetByKey: OverlayRepository['getAssetByKey'] = async (storageKey) => {
    const row = await kysely.selectFrom('overlay_asset').selectAll().where('storage_key', '=', storageKey).executeTakeFirst();
    return row && toAsset(row);
  };

  const listAssets: OverlayRepository['listAssets'] = async (channelId) => {
    const overlayId = await getOverlayId(channelId);
    if (overlayId === undefined) return [];
    const rows = await kysely.selectFrom('overlay_asset').selectAll().where('overlay_id', '=', overlayId)
      .orderBy('created_at', 'desc').orderBy('id', 'desc').execute();
    return rows.map(toAsset);
  };

  const removeAsset: OverlayRepository['removeAsset'] = async (channelId, assetId) => {
    const asset = await getAsset(channelId, assetId);
    if (!asset) return undefined;
    await kysely.deleteFrom('overlay_asset').where('id', '=', assetId).where('overlay_id', '=', asset.overlayId).execute();
    return asset;
  };

  const getAssetUsage: OverlayRepository['getAssetUsage'] = async (channelId) => {
    const overlayId = await getOverlayId(channelId);
    if (overlayId === undefined) return { count: 0, bytes: 0 };
    const row = await kysely.selectFrom('overlay_asset').select((eb) => [
      eb.fn.count<number>('id').as('count'),
      eb.fn.coalesce(eb.fn.sum<number>('size_bytes'), eb.val(0)).as('bytes'),
    ]).where('overlay_id', '=', overlayId).executeTakeFirstOrThrow();
    return { count: Number(row.count), bytes: Number(row.bytes) };
  };

  return { getSettings, saveSettings, listEvents, getEvent, saveEvent, removeEvent, addAsset, listAssets, getAsset, getAssetByKey, removeAsset, getAssetUsage };
};
