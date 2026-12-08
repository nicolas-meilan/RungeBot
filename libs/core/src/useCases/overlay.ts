import type { OverlayRepository } from '../domain/ports';
import type { NewOverlayAction, OverlayEventConfiguration, OverlaySettings, OverlayTriggerSource } from '../domain/overlay';

export interface OverlayService {
  getSettings: (channelId: number) => Promise<OverlaySettings>;
  saveSettings: (channelId: number, width: number, height: number) => Promise<OverlaySettings>;
  listEvents: (channelId: number) => Promise<OverlayEventConfiguration[]>;
  getEvent: (channelId: number, source: OverlayTriggerSource, eventKey: string) => Promise<OverlayEventConfiguration | undefined>;
  saveEvent: (channelId: number, source: OverlayTriggerSource, eventKey: string, enabled: boolean, actions: NewOverlayAction[]) => Promise<OverlayEventConfiguration>;
  removeEvent: (channelId: number, source: OverlayTriggerSource, eventKey: string) => Promise<boolean>;
}

const normalizeKey = (source: OverlayTriggerSource, key: string): string => (
  source === 'command' ? key.trim().replace(/^!/, '').toLowerCase() : key.trim().toLowerCase()
);

export const createOverlayService = (repository: OverlayRepository): OverlayService => ({
  getSettings: async (channelId) => {
    const settings = await repository.getSettings(channelId);
    if (!settings) throw new Error('The broadcaster has no overlay.');
    return settings;
  },
  saveSettings: async (channelId, width, height) => {
    if (!Number.isInteger(width) || width < 320 || width > 7680) throw new Error('Overlay width must be between 320 and 7680 pixels.');
    if (!Number.isInteger(height) || height < 240 || height > 4320) throw new Error('Overlay height must be between 240 and 4320 pixels.');
    return repository.saveSettings(channelId, width, height);
  },
  listEvents: (channelId) => repository.listEvents(channelId),
  getEvent: (channelId, source, eventKey) => repository.getEvent(channelId, source, normalizeKey(source, eventKey)),
  saveEvent: (channelId, source, eventKey, enabled, actions) => {
    const key = normalizeKey(source, eventKey);
    if (!key || key.length > 120) throw new Error('The overlay event key must have between 1 and 120 characters.');
    return repository.saveEvent(channelId, source, key, enabled, actions);
  },
  removeEvent: (channelId, source, eventKey) => repository.removeEvent(channelId, source, normalizeKey(source, eventKey)),
});
