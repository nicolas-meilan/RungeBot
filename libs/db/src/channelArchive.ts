import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { ExportedData, ImportSummary } from '@runge-bot/core/domain/dataTransfer';
import { MAX_OVERLAY_CHANNEL_BYTES, MAX_OVERLAY_FILE_BYTES } from '@runge-bot/core/domain/overlay';
import type { OverlayRepository } from '@runge-bot/core/domain/ports';
import type { ChannelService } from '@runge-bot/core/useCases/channels';
import { sha256Of, type OverlayAssetLibrary } from './overlayAssets';

/** The data of an export archive; its overlay files go in FILES_DIR named by their SHA-256. */
const DATA_FILE = 'data.json';
const FILES_DIR = 'overlay-assets/';
const MAX_DATA_BYTES = 20 * 1024 * 1024;
/** Largest archive to read: a full overlay library plus its data. */
export const MAX_ARCHIVE_BYTES = MAX_OVERLAY_CHANNEL_BYTES + MAX_DATA_BYTES;

/** Whether the bytes are a ZIP archive (an export of the panel or `yarn export`) and not JSON. */
export const isExportArchive = (bytes: Uint8Array): boolean => (
  bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
);

/** A validated export: its data and the files of its overlay by SHA-256. */
export interface ChannelExport {
  data: ExportedData;
  files: Map<string, Uint8Array>;
}

/**
 * Packs exported data with the files its overlay lists (all of the library for a whole channel, the
 * ones its alerts use for a partial export), from the channel's library.
 */
export const packChannelArchive = async (
  overlay: Pick<OverlayRepository, 'listAssets'>,
  library: Pick<OverlayAssetLibrary, 'read'>,
  channelId: number,
  data: ExportedData,
): Promise<Uint8Array> => {
  const entries: Record<string, Uint8Array> = { [DATA_FILE]: strToU8(`${JSON.stringify(data, null, 2)}\n`) };
  const listed = new Set(data.overlay?.assets.map(({ sha256 }) => sha256));
  for (const asset of await overlay.listAssets(channelId)) {
    // Media is already compressed: storing it as it is keeps the export fast.
    if (listed.has(asset.sha256)) entries[`${FILES_DIR}${asset.sha256}`] = await library.read(asset);
  }
  return zipSync(entries, { level: 0 });
};

/** Packs a channel's data with the files of its overlay library. */
export const writeChannelArchive = async (
  channels: Pick<ChannelService, 'exportData'>,
  overlay: Pick<OverlayRepository, 'listAssets'>,
  library: Pick<OverlayAssetLibrary, 'read'>,
  channelId: number,
): Promise<{ data: ExportedData; archive: Uint8Array }> => {
  const data = await channels.exportData(channelId);
  return { data, archive: await packChannelArchive(overlay, library, channelId, data) };
};

/**
 * Reads an export: a ZIP archive or the JSON of older exports (with no files). Everything is
 * validated before anything is written: the data, and each overlay file against its SHA-256.
 */
export const readChannelExport = (
  bytes: Uint8Array,
  channels: Pick<ChannelService, 'parseExportedData'>,
): ChannelExport => {
  if (!isExportArchive(bytes)) {
    return { data: channels.parseExportedData(JSON.parse(strFromU8(bytes))), files: new Map() };
  }
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new Error('The export archive is too large.');
  let total = 0;
  const entries = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      const limit = name === DATA_FILE ? MAX_DATA_BYTES : MAX_OVERLAY_FILE_BYTES;
      if (name !== DATA_FILE && !name.startsWith(FILES_DIR)) throw new Error(`Unexpected file "${name}" in the export archive.`);
      total += originalSize;
      if (originalSize > limit || total > MAX_ARCHIVE_BYTES) throw new Error('The export archive is too large.');
      return true;
    },
  });
  const raw = entries[DATA_FILE];
  if (!raw) throw new Error(`The export archive has no ${DATA_FILE}.`);
  const data = channels.parseExportedData(JSON.parse(strFromU8(raw)));
  const files = new Map<string, Uint8Array>();
  for (const [name, contents] of Object.entries(entries)) {
    if (name === DATA_FILE || name.endsWith('/')) continue;
    const sha256 = name.slice(FILES_DIR.length);
    if (sha256Of(contents) !== sha256) throw new Error(`Overlay file ${sha256} of the export archive is damaged.`);
    files.set(sha256, contents);
  }
  return { data, files };
};

/**
 * Imports an export into a channel: first the overlay files the channel lacks (reused when it has
 * the same content), then the data in one transaction.
 */
export const importChannelExport = async (
  { channels, overlay, library }: {
    channels: Pick<ChannelService, 'importData'>;
    overlay: Pick<OverlayRepository, 'findAssetBySha256'>;
    library: Pick<OverlayAssetLibrary, 'add'>;
  },
  channelId: number,
  { data, files }: ChannelExport,
  options: { force: boolean; replaceCommands?: boolean },
): Promise<ImportSummary> => {
  const assets = data.overlay?.assets ?? [];
  for (const asset of assets) {
    if (await overlay.findAssetBySha256(channelId, asset.sha256)) continue;
    if (!files.has(asset.sha256)) {
      throw new Error(`The overlay file ${asset.originalName} is not in the export: import the export archive (.zip).`);
    }
  }
  for (const asset of assets) {
    const bytes = files.get(asset.sha256);
    if (bytes) await library.add(channelId, { bytes, name: asset.originalName, hint: asset.mediaType });
  }
  return channels.importData(channelId, data, options.force, options.replaceCommands);
};
