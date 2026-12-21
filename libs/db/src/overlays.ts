import type { ExpressionBuilder, Kysely } from 'kysely';
import type { OverlayRepository } from '@runge-bot/core/domain/ports';
import {
  MAX_OVERLAY_CHANNEL_BYTES, MAX_OVERLAY_CHANNEL_FILES, OverlayAssetInUseError, OverlayError, OverlayStorageLimitError,
  type OverlayAsset, type OverlayElement, type OverlayMediaType, type OverlayTrigger, type OverlayTriggerRef,
} from '@runge-bot/core/domain/overlay';
import type { Database } from './database';
import type { OverlayAssetTable, OverlayTriggerTable, Tables } from './tables';

type TriggerRow = Pick<OverlayTriggerTable, 'source_type' | 'chat_command_value_id' | 'builtin_command' | 'event_key'> & { id: number; enabled: number };
type AssetRow = Omit<OverlayAssetTable, 'id'> & { id: number };

const toAsset = (row: AssetRow): OverlayAsset => ({
  id: row.id,
  storageKey: row.storage_key,
  sha256: row.sha256,
  originalName: row.original_name,
  mediaType: row.media_type as OverlayMediaType,
  sizeBytes: row.size_bytes,
});

const toRef = (row: TriggerRow): OverlayTriggerRef => {
  switch (row.source_type) {
  case 'command': return { sourceType: 'command', commandId: row.chat_command_value_id! };
  case 'builtin': return { sourceType: 'builtin', command: row.builtin_command! };
  default: return { sourceType: row.source_type, eventKey: row.event_key! };
  }
};

/** The columns that identify a trigger within its overlay. */
const refColumns = (ref: OverlayTriggerRef) => ({
  source_type: ref.sourceType,
  chat_command_value_id: ref.sourceType === 'command' ? ref.commandId : null,
  builtin_command: ref.sourceType === 'builtin' ? ref.command : null,
  event_key: ref.sourceType === 'eventsub' || ref.sourceType === 'powerup' ? ref.eventKey : null,
});

const matchesRef = (ref: OverlayTriggerRef) => (eb: ExpressionBuilder<Tables, 'overlay_trigger'>) => {
  const columns = refColumns(ref);
  return eb.and([
    eb('overlay_trigger.source_type', '=', columns.source_type),
    ref.sourceType === 'command' ? eb('overlay_trigger.chat_command_value_id', '=', ref.commandId)
      : ref.sourceType === 'builtin' ? eb('overlay_trigger.builtin_command', '=', ref.command)
        : eb('overlay_trigger.event_key', '=', ref.eventKey),
  ]);
};

const parseConfig = (raw: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // An unreadable configuration shows the element with the defaults of its type.
  }
  return {};
};

export const createOverlayRepository = (db: Database): OverlayRepository => {
  const { kysely } = db;

  const getOverlayId = async (executor: Kysely<Tables>, channelId: number): Promise<number | undefined> => (
    await executor.selectFrom('overlay').select('id').where('user_id', '=', channelId).executeTakeFirst()
  )?.id;

  const requireOverlayId = async (executor: Kysely<Tables>, channelId: number): Promise<number> => {
    const overlayId = await getOverlayId(executor, channelId);
    if (overlayId === undefined) throw new OverlayError('The channel has no overlay.');
    return overlayId;
  };

  /** The triggers of an overlay with their elements in order (all of them, or one). */
  const readTriggers = async (executor: Kysely<Tables>, overlayId: number, triggerId?: number): Promise<OverlayTrigger[]> => {
    let triggerQuery = executor.selectFrom('overlay_trigger')
      .select(['id', 'source_type', 'chat_command_value_id', 'builtin_command', 'event_key', 'enabled', 'cooldown_seconds', 'queued'])
      .where('overlay_id', '=', overlayId);
    if (triggerId !== undefined) triggerQuery = triggerQuery.where('id', '=', triggerId);
    const triggerRows = await triggerQuery.orderBy('id').execute();
    if (triggerRows.length === 0) return [];
    const elementRows = await executor.selectFrom('overlay_element as element')
      .leftJoin('overlay_asset as asset', 'asset.id', 'element.asset_id')
      .select([
        'element.id', 'element.overlay_trigger_id', 'element.position', 'element.type', 'element.duration_seconds',
        'element.delay_seconds', 'element.config_json', 'asset.id as asset_id', 'asset.overlay_id', 'asset.storage_key',
        'asset.sha256', 'asset.original_name', 'asset.media_type', 'asset.size_bytes', 'asset.created_at',
      ])
      .where('element.overlay_trigger_id', 'in', triggerRows.map(({ id }) => id))
      .orderBy('element.overlay_trigger_id').orderBy('element.position')
      .execute();
    const elementsByTrigger = new Map<number, OverlayElement[]>();
    for (const row of elementRows) {
      const element: OverlayElement = {
        id: row.id,
        position: row.position,
        type: row.type,
        durationSeconds: row.duration_seconds,
        delaySeconds: row.delay_seconds,
        config: parseConfig(row.config_json),
        ...(row.asset_id === null ? {} : {
          asset: toAsset({
            id: row.asset_id,
            overlay_id: row.overlay_id!,
            storage_key: row.storage_key!,
            sha256: row.sha256!,
            original_name: row.original_name!,
            media_type: row.media_type!,
            size_bytes: row.size_bytes!,
            created_at: row.created_at!,
          }),
        }),
      };
      elementsByTrigger.set(row.overlay_trigger_id, [...elementsByTrigger.get(row.overlay_trigger_id) ?? [], element]);
    }
    return triggerRows.map((row) => ({
      ...toRef(row),
      id: row.id,
      enabled: row.enabled === 1,
      cooldownSeconds: row.cooldown_seconds ?? 0,
      queued: row.queued === 1,
      elements: elementsByTrigger.get(row.id) ?? [],
    }));
  };

  const getSettings: OverlayRepository['getSettings'] = async (channelId) => {
    const row = await kysely.selectFrom('overlay').select(['width', 'height']).where('user_id', '=', channelId).executeTakeFirst();
    return row && { width: row.width, height: row.height };
  };

  const saveSettings: OverlayRepository['saveSettings'] = async (channelId, { width, height }) => {
    const { numUpdatedRows } = await kysely.updateTable('overlay').set({ width, height }).where('user_id', '=', channelId).executeTakeFirst();
    return numUpdatedRows > 0n;
  };

  const listTriggers: OverlayRepository['listTriggers'] = async (channelId) => {
    const overlayId = await getOverlayId(kysely, channelId);
    return overlayId === undefined ? [] : readTriggers(kysely, overlayId);
  };

  const findEnabledTriggers: OverlayRepository['findEnabledTriggers'] = async (channelId, refs) => {
    if (refs.length === 0) return [];
    const rows = await kysely.selectFrom('overlay_trigger')
      .innerJoin('overlay', 'overlay.id', 'overlay_trigger.overlay_id')
      .select([
        'overlay_trigger.id', 'overlay_trigger.source_type', 'overlay_trigger.chat_command_value_id',
        'overlay_trigger.builtin_command', 'overlay_trigger.event_key', 'overlay_trigger.enabled', 'overlay_trigger.cooldown_seconds',
      ])
      .where('overlay.user_id', '=', channelId)
      .where('overlay_trigger.enabled', '=', 1)
      .where((eb) => eb.or(refs.map((ref) => matchesRef(ref)(eb))))
      .execute();
    return rows.map((row) => ({ ...toRef(row), id: row.id, cooldownSeconds: row.cooldown_seconds ?? 0 }));
  };

  const saveTrigger: OverlayRepository['saveTrigger'] = (channelId, ref, enabled, elements, cooldownSeconds = 0, queued = false) => db.transaction(async (trx) => {
    const settings = { enabled: enabled ? 1 : 0, cooldown_seconds: cooldownSeconds || null, queued: queued ? 1 : null };
    const overlayId = await requireOverlayId(trx, channelId);
    const assetIds = [...new Set(elements.flatMap(({ assetId }) => assetId === undefined ? [] : [assetId]))];
    if (assetIds.length > 0) {
      const owned = await trx.selectFrom('overlay_asset').select('id')
        .where('overlay_id', '=', overlayId).where('id', 'in', assetIds).execute();
      if (owned.length !== assetIds.length) throw new OverlayError('An overlay element uses a file that is not in the channel library.');
    }
    const existing = await trx.selectFrom('overlay_trigger').select('id')
      .where('overlay_id', '=', overlayId).where(matchesRef(ref)).executeTakeFirst();
    let triggerId: number;
    if (existing) {
      triggerId = existing.id;
      await trx.updateTable('overlay_trigger').set(settings).where('id', '=', triggerId).execute();
      await trx.deleteFrom('overlay_element').where('overlay_trigger_id', '=', triggerId).execute();
    } else {
      const inserted = await trx.insertInto('overlay_trigger')
        .values({ overlay_id: overlayId, ...refColumns(ref), ...settings })
        .executeTakeFirstOrThrow();
      triggerId = Number(inserted.insertId);
    }
    for (const [position, element] of elements.entries()) {
      await trx.insertInto('overlay_element').values({
        overlay_trigger_id: triggerId,
        position,
        type: element.type,
        duration_seconds: element.durationSeconds,
        delay_seconds: element.delaySeconds,
        config_json: JSON.stringify(element.config),
        asset_id: element.assetId ?? null,
      }).execute();
    }
    const [saved] = await readTriggers(trx, overlayId, triggerId);
    return saved;
  });

  const removeTrigger: OverlayRepository['removeTrigger'] = async (channelId, ref) => {
    const overlayId = await getOverlayId(kysely, channelId);
    if (overlayId === undefined) return false;
    const { numDeletedRows } = await kysely.deleteFrom('overlay_trigger')
      .where('overlay_id', '=', overlayId).where(matchesRef(ref)).executeTakeFirst();
    return numDeletedRows > 0n;
  };

  const addAsset: OverlayRepository['addAsset'] = (channelId, asset) => db.transaction(async (trx) => {
    const overlayId = await requireOverlayId(trx, channelId);
    const usage = await trx.selectFrom('overlay_asset').select((eb) => [
      eb.fn.countAll<number>().as('count'),
      eb.fn.coalesce(eb.fn.sum<number>('size_bytes'), eb.val(0)).as('bytes'),
    ]).where('overlay_id', '=', overlayId).executeTakeFirstOrThrow();
    if (Number(usage.count) >= MAX_OVERLAY_CHANNEL_FILES || Number(usage.bytes) + asset.sizeBytes > MAX_OVERLAY_CHANNEL_BYTES) {
      throw new OverlayStorageLimitError();
    }
    const row = await trx.insertInto('overlay_asset').values({
      overlay_id: overlayId,
      storage_key: asset.storageKey,
      sha256: asset.sha256,
      original_name: asset.originalName,
      media_type: asset.mediaType,
      size_bytes: asset.sizeBytes,
      created_at: Date.now(),
    }).returningAll().executeTakeFirstOrThrow();
    return toAsset(row);
  });

  const channelAssets = (channelId: number) => kysely.selectFrom('overlay_asset')
    .innerJoin('overlay', 'overlay.id', 'overlay_asset.overlay_id')
    .selectAll('overlay_asset')
    .where('overlay.user_id', '=', channelId);

  const listAssets: OverlayRepository['listAssets'] = async (channelId) => (
    await channelAssets(channelId).orderBy('overlay_asset.created_at', 'desc').orderBy('overlay_asset.id', 'desc').execute()
  ).map(toAsset);

  const findAssetBySha256: OverlayRepository['findAssetBySha256'] = async (channelId, sha256) => {
    const row = await channelAssets(channelId).where('overlay_asset.sha256', '=', sha256).executeTakeFirst();
    return row && toAsset(row);
  };

  const getAssetByStorageKey: OverlayRepository['getAssetByStorageKey'] = async (storageKey) => {
    const row = await kysely.selectFrom('overlay_asset').selectAll().where('storage_key', '=', storageKey).executeTakeFirst();
    return row && toAsset(row);
  };

  const removeAsset: OverlayRepository['removeAsset'] = (channelId, assetId) => db.transaction(async (trx) => {
    const overlayId = await getOverlayId(trx, channelId);
    if (overlayId === undefined) return undefined;
    const row = await trx.selectFrom('overlay_asset').selectAll()
      .where('id', '=', assetId).where('overlay_id', '=', overlayId).executeTakeFirst();
    if (!row) return undefined;
    const used = await trx.selectFrom('overlay_element').select('id').where('asset_id', '=', assetId).executeTakeFirst();
    if (used) throw new OverlayAssetInUseError();
    await trx.deleteFrom('overlay_asset').where('id', '=', assetId).execute();
    return toAsset(row);
  });

  const listStorageKeys: OverlayRepository['listStorageKeys'] = async () => (
    await kysely.selectFrom('overlay_asset').select('storage_key').execute()
  ).map(({ storage_key }) => storage_key);

  return {
    listStorageKeys,
    getSettings, saveSettings, listTriggers, findEnabledTriggers, saveTrigger, removeTrigger,
    addAsset, listAssets, findAssetBySha256, getAssetByStorageKey, removeAsset,
  };
};
