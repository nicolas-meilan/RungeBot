/** What can make an overlay show its elements. Builtins are named by their alias, without `!`. */
export type OverlayTriggerSourceType = 'command' | 'builtin' | 'eventsub' | 'powerup';

/**
 * One trigger of a channel's overlay. A stored command is referenced by its ID (the database
 * deletes its triggers with it), a built-in by its alias, and Twitch events and rewards by key.
 */
export type OverlayTriggerRef =
  | { sourceType: 'command'; commandId: number }
  | { sourceType: 'builtin'; command: string }
  | { sourceType: 'eventsub' | 'powerup'; eventKey: string };

export type OverlayElementType = 'media' | 'html' | 'iframe' | 'text';

/** Media types an overlay file may have: images, audio, and video only. */
export const OVERLAY_MEDIA_TYPES = [
  'image/png', 'image/gif', 'image/jpeg',
  'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/aac', 'audio/mp4', 'audio/webm',
  'video/mp4', 'video/webm',
] as const;
export type OverlayMediaType = typeof OVERLAY_MEDIA_TYPES[number];

export const DEFAULT_OVERLAY_WIDTH = 1920;
export const DEFAULT_OVERLAY_HEIGHT = 1080;
export const MAX_OVERLAY_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_OVERLAY_CHANNEL_FILES = 500;
export const MAX_OVERLAY_CHANNEL_BYTES = 250 * 1024 * 1024;

/** A user-facing overlay error: the API answers it with 400 and its message. */
export class OverlayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OverlayError';
  }
}

export class OverlayStorageLimitError extends OverlayError {
  constructor() {
    super(`The channel overlay storage quota is full (${MAX_OVERLAY_CHANNEL_FILES} files or ${MAX_OVERLAY_CHANNEL_BYTES / 1024 / 1024} MB).`);
    this.name = 'OverlayStorageLimitError';
  }
}

export class OverlayAssetInUseError extends OverlayError {
  constructor() {
    super('Remove this file from its overlay elements before deleting it.');
    this.name = 'OverlayAssetInUseError';
  }
}

export interface OverlaySettings {
  width: number;
  height: number;
}

export interface OverlayAsset {
  id: number;
  originalName: string;
  mediaType: OverlayMediaType;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
}

export interface OverlayElement {
  id: number;
  position: number;
  type: OverlayElementType;
  durationSeconds: number;
  /** Seconds between the trigger and the element showing up. */
  delaySeconds: number;
  config: Record<string, unknown>;
  asset?: OverlayAsset;
}

export type OverlayTrigger = OverlayTriggerRef & {
  id: number;
  enabled: boolean;
  /** Seconds after an alert during which the trigger sends no other (0: none). */
  cooldownSeconds: number;
  /** Its alerts wait for the other queued ones to end, instead of showing at once. */
  queued: boolean;
  elements: OverlayElement[];
};

/** An enabled trigger that a run fired, with what the bot needs to hold it back. */
export type OverlayFiredTrigger = OverlayTriggerRef & { id: number; cooldownSeconds: number };

/** An element to store: the order of the list is its position. */
export interface NewOverlayElement {
  type: OverlayElementType;
  durationSeconds: number;
  delaySeconds: number;
  config: Record<string, unknown>;
  assetId?: number;
}

export type NewOverlayAsset = Omit<OverlayAsset, 'id'>;
