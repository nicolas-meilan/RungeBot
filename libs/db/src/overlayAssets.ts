import crypto from 'crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'fs/promises';
import path from 'path';
import { getOverlayAssetsDir } from '@runge-bot/config/paths';
import {
  MAX_OVERLAY_FILE_BYTES, OverlayError, type OverlayAsset, type OverlayMediaType,
} from '@runge-bot/core/domain/overlay';
import type { OverlayRepository } from '@runge-bot/core/domain/ports';

const STORAGE_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0): boolean => (
  bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte)
);
const ascii = (text: string): number[] => [...text].map((character) => character.charCodeAt(0));

/**
 * The media type of a file from its content. The declared type or the name only settle what the
 * content cannot: an MPEG-4 or WebM file holding only audio, and AAC against MP3 frames.
 */
export const detectOverlayMediaType = (bytes: Uint8Array, hint = ''): OverlayMediaType | undefined => {
  const declared = hint.toLowerCase();
  const audioOnly = declared.startsWith('audio/') || /\.(m4a|weba|aac)$/.test(declared);
  if (startsWith(bytes, [137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png';
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return 'image/gif';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WAVE'), 8)) return 'audio/wav';
  if (startsWith(bytes, ascii('OggS'))) return 'audio/ogg';
  if (startsWith(bytes, ascii('ftyp'), 4)) return audioOnly ? 'audio/mp4' : 'video/mp4';
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return audioOnly ? 'audio/webm' : 'video/webm';
  if (startsWith(bytes, ascii('ID3'))) return 'audio/mpeg';
  // MPEG frame sync: ADTS (AAC) has layer bits 00, MP3 frames do not.
  if (bytes.length > 1 && bytes[0] === 0xff && (bytes[1] & 0xf0) === 0xf0 && (bytes[1] & 0x06) === 0) return 'audio/aac';
  if (bytes.length > 1 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  return undefined;
};

/** A file name to show: the base name without control characters, up to 200 characters. */
export const cleanOverlayFileName = (raw: string | undefined): string => {
  const base = (raw ?? '').replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = [...base].filter((character) => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127;
  }).join('').trim().slice(0, 200);
  return cleaned || 'file';
};

export const sha256Of = (bytes: Uint8Array): string => crypto.createHash('sha256').update(bytes).digest('hex');

export interface NewOverlayFile {
  bytes: Uint8Array;
  name?: string;
  /** The declared media type or the file name: only used where the content is ambiguous. */
  hint?: string;
}

export interface OverlayAssetLibrary {
  /** The path of a stored file, or undefined for a key that cannot be one. */
  filePath: (storageKey: string) => string | undefined;
  read: (asset: Pick<OverlayAsset, 'storageKey'>) => Promise<Buffer>;
  /** Stores a file in the channel library; the same content returns the file it already has. */
  add: (channelId: number, file: NewOverlayFile) => Promise<OverlayAsset>;
  /** Deletes a file no element uses (OverlayAssetInUseError otherwise). */
  remove: (channelId: number, assetId: number) => Promise<OverlayAsset | undefined>;
  /** Deletes the files of the folder no channel has anymore (deleted accounts, interrupted uploads). */
  removeUnused: () => Promise<number>;
}

/**
 * The overlay files: bytes in DATA_DIR/overlay-assets under a random UUID, metadata in the
 * database. A file is written before its row and removed after it, so a row always has its file.
 */
export const createOverlayAssetLibrary = (overlay: OverlayRepository): OverlayAssetLibrary => {
  const filePath = (storageKey: string): string | undefined => (
    STORAGE_KEY.test(storageKey) ? path.join(getOverlayAssetsDir(), storageKey) : undefined
  );

  const add: OverlayAssetLibrary['add'] = async (channelId, { bytes, name, hint }) => {
    if (bytes.length < 1 || bytes.length > MAX_OVERLAY_FILE_BYTES) {
      throw new OverlayError(`Overlay files must be between 1 byte and ${MAX_OVERLAY_FILE_BYTES / 1024 / 1024} MB.`);
    }
    const mediaType = detectOverlayMediaType(bytes, hint ?? name);
    if (!mediaType) throw new OverlayError('Overlay files must be PNG, GIF, JPEG, MP3, WAV, OGG, AAC, MP4, or WebM.');
    const sha256 = sha256Of(bytes);
    const existing = await overlay.findAssetBySha256(channelId, sha256);
    if (existing) return existing;
    const storageKey = crypto.randomUUID();
    const file = filePath(storageKey)!;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    try {
      return await overlay.addAsset(channelId, {
        storageKey, sha256, mediaType, sizeBytes: bytes.length, originalName: cleanOverlayFileName(name),
      });
    } catch (error) {
      await rm(file, { force: true });
      throw error;
    }
  };

  const remove: OverlayAssetLibrary['remove'] = async (channelId, assetId) => {
    const asset = await overlay.removeAsset(channelId, assetId);
    if (asset) await rm(filePath(asset.storageKey)!, { force: true });
    return asset;
  };

  const removeUnused: OverlayAssetLibrary['removeUnused'] = async () => {
    let names: string[];
    try {
      names = await readdir(getOverlayAssetsDir());
    } catch {
      return 0;
    }
    const used = new Set(await overlay.listStorageKeys());
    const unused = names.filter((name) => STORAGE_KEY.test(name) && !used.has(name));
    await Promise.all(unused.map((name) => rm(filePath(name)!, { force: true })));
    return unused.length;
  };

  return {
    filePath,
    read: ({ storageKey }) => readFile(filePath(storageKey)!),
    add,
    remove,
    removeUnused,
  };
};
