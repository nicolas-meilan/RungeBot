export type OverlayTriggerSource = 'command' | 'eventsub' | 'powerup';
export type OverlayActionType = 'media' | 'html' | 'iframe';
export type OverlayAssetRole = 'image' | 'audio' | 'video' | 'html' | 'css' | 'javascript' | 'resource';

export class OverlayStorageLimitError extends Error {
  constructor() {
    super('The channel overlay storage quota is full (500 files or 250 MB).');
    this.name = 'OverlayStorageLimitError';
  }
}

export interface OverlaySettings {
  userId: number;
  width: number;
  height: number;
}

export interface OverlayAsset {
  id: number;
  originalName: string;
  mediaType: string;
  sizeBytes: number;
}

export interface OverlayActionAsset extends OverlayAsset {
  storageKey: string;
  position: number;
  role: OverlayAssetRole;
}

export interface OverlayAction {
  id: number;
  position: number;
  type: OverlayActionType;
  durationSeconds: number;
  config: Record<string, unknown>;
  assets: OverlayActionAsset[];
}

export interface OverlayEventConfiguration {
  id: number;
  source: OverlayTriggerSource;
  eventKey: string;
  enabled: boolean;
  actions: OverlayAction[];
}

export interface NewOverlayAction {
  position: number;
  type: OverlayActionType;
  durationSeconds: number;
  config: Record<string, unknown>;
  assets: Array<{ assetId: number; position: number; role: OverlayAssetRole }>;
}

export interface OverlayAssetRecord extends OverlayAsset {
  overlayId: number;
  storageKey: string;
}
