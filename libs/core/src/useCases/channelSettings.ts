import type { ChannelSettingsRepository } from '../domain/ports';
import {
  CHANNEL_SETTING_KEYS,
  ChannelSettingKey,
  ChannelSettings,
  DEFAULT_CHANNEL_SETTINGS,
  StoredChannelSettings,
} from '../domain/settings';
import { COMMAND_PREFIXES, isCommandPrefix } from '../configuration/commandPrefix';

export const MAX_AI_URL_LENGTH = 500;
export const MAX_AI_MODEL_LENGTH = 200;
export const MAX_AI_TRIGGER_LENGTH = 50;
export const MIN_AI_MEMORY_MESSAGES = 1;
export const MAX_AI_MEMORY_MESSAGES = 50;
export const MAX_AI_COOLDOWN_SECONDS = 3600;

const hasControlCharacters = (text: string): boolean => [...text].some((character) => {
  const code = character.charCodeAt(0);
  return code < 32 || code === 127;
});

const requireText = (key: ChannelSettingKey, value: unknown, maxLength: number): string => {
  if (typeof value !== 'string') throw new Error(`${key} must be text.`);
  const text = value.trim();
  if (!text || text.length > maxLength || hasControlCharacters(text)) {
    throw new Error(`${key} must have between 1 and ${maxLength} characters.`);
  }
  return text;
};

const normalizeAiUrl = (value: unknown): string => {
  const text = requireText('aiUrl', value, MAX_AI_URL_LENGTH);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error('aiUrl must be an http or https URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('aiUrl must be an http or https URL.');
  return text;
};

const normalizeAiTrigger = (value: unknown): string => {
  const trigger = requireText('aiTrigger', value, MAX_AI_TRIGGER_LENGTH);
  if (/\s/.test(trigger)) throw new Error('aiTrigger cannot contain spaces.');
  if (isCommandPrefix(trigger[0])) {
    throw new Error(`aiTrigger cannot start with ${trigger[0]}, which can start commands.`);
  }
  return trigger;
};

const normalizeCommandPrefix = (value: unknown): string => {
  const prefix = typeof value === 'string' ? value.trim() : '';
  if (!isCommandPrefix(prefix)) {
    throw new Error(`commandPrefix must be one of these symbols: ${COMMAND_PREFIXES.join(' ')}`);
  }
  return prefix;
};

const normalizeAiMemoryMessages = (value: unknown): number => {
  if (
    typeof value !== 'number'
    || !Number.isInteger(value)
    || value < MIN_AI_MEMORY_MESSAGES
    || value > MAX_AI_MEMORY_MESSAGES
  ) {
    throw new Error(`aiMemoryMessages must be a whole number between ${MIN_AI_MEMORY_MESSAGES} and ${MAX_AI_MEMORY_MESSAGES}.`);
  }
  return value;
};

const normalizeAiCooldownSeconds = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_AI_COOLDOWN_SECONDS) {
    throw new Error(`aiCooldownSeconds must be a whole number between 0 and ${MAX_AI_COOLDOWN_SECONDS}.`);
  }
  return value;
};

const normalizeAiChatLanguage = (value: unknown): 'en' | 'es' => {
  if (value !== 'en' && value !== 'es') throw new Error('aiChatLanguage must be en or es.');
  return value;
};

const normalizeBoolean = (key: ChannelSettingKey, value: unknown): boolean => {
  if (typeof value !== 'boolean') throw new Error(`${key} must be true or false.`);
  return value;
};

const NORMALIZERS: { [Key in ChannelSettingKey]: (value: unknown) => ChannelSettings[Key] } = {
  allowModAdminCommands: (value) => normalizeBoolean('allowModAdminCommands', value),
  aiUrl: normalizeAiUrl,
  aiHelperEnabled: (value) => normalizeBoolean('aiHelperEnabled', value),
  aiChatEnabled: (value) => normalizeBoolean('aiChatEnabled', value),
  aiChatLanguage: normalizeAiChatLanguage,
  aiModel: (value) => requireText('aiModel', value, MAX_AI_MODEL_LENGTH),
  aiMemoryMessages: normalizeAiMemoryMessages,
  aiCooldownSeconds: normalizeAiCooldownSeconds,
  aiTrigger: normalizeAiTrigger,
  allowModPanel: (value) => normalizeBoolean('allowModPanel', value),
  commandPrefix: normalizeCommandPrefix,
};

/** Validates and normalizes a setting value of the right type (from the chat or an export file). */
export const normalizeChannelSetting = <Key extends ChannelSettingKey>(key: Key, value: unknown): ChannelSettings[Key] => (
  NORMALIZERS[key](value)
);

/** The setting with that name, in any case. */
export const parseChannelSettingKey = (rawKey: string): ChannelSettingKey => {
  const key = CHANNEL_SETTING_KEYS.find((name) => name.toLowerCase() === rawKey.trim().toLowerCase());
  if (!key) throw new Error(`Unknown setting "${rawKey}". Settings: ${CHANNEL_SETTING_KEYS.join(', ')}.`);
  return key;
};

/** Converts the text typed for a setting (true/false or on/off, whole numbers) and validates it. */
export const parseChannelSettingText = <Key extends ChannelSettingKey>(key: Key, rawValue: string): ChannelSettings[Key] => {
  const text = rawValue.trim();
  const defaultValue = DEFAULT_CHANNEL_SETTINGS[key];
  if (typeof defaultValue === 'boolean') {
    const value = { true: true, on: true, false: false, off: false }[text.toLowerCase()];
    return normalizeChannelSetting(key, value ?? text);
  }
  if (typeof defaultValue === 'number') {
    return normalizeChannelSetting(key, /^\d+$/.test(text) ? Number(text) : text);
  }
  return normalizeChannelSetting(key, text);
};

/** Per-channel options. */
export interface ChannelSettingsService {
  getSettings: (channelId: number) => ChannelSettings;
  /** Only the settings the channel changed. */
  getStoredSettings: (channelId: number) => StoredChannelSettings;
  /** Lets moderators use the admin commands, except the one that changes this option. */
  setAllowModAdminCommands: (channelId: number, allow: boolean) => Promise<void>;
  /** Saves a setting typed as text and returns it as stored. */
  setSetting: (channelId: number, rawKey: string, rawValue: string) => Promise<{ key: ChannelSettingKey; value: ChannelSettings[ChannelSettingKey] }>;
  /** Saves a setting already of its type (normalizeChannelSetting). */
  updateSetting: <Key extends ChannelSettingKey>(channelId: number, key: Key, value: ChannelSettings[Key]) => Promise<void>;
  /** Puts a setting back to its default and returns its name. */
  resetSetting: (channelId: number, rawKey: string) => Promise<ChannelSettingKey>;
}

export const createChannelSettingsService = ({ channelSettings }: {
  channelSettings: ChannelSettingsRepository;
}): ChannelSettingsService => ({
  getSettings: (channelId) => channelSettings.getChannelSettings(channelId),
  getStoredSettings: (channelId) => channelSettings.getStoredChannelSettings(channelId),
  setAllowModAdminCommands: (channelId, allow) => channelSettings.saveChannelSettings(channelId, { allowModAdminCommands: allow }),
  setSetting: async (channelId, rawKey, rawValue) => {
    const key = parseChannelSettingKey(rawKey);
    const value = parseChannelSettingText(key, rawValue);
    await channelSettings.saveChannelSettings(channelId, { [key]: value });
    return { key, value };
  },
  updateSetting: async (channelId, key, value) => {
    await channelSettings.saveChannelSettings(channelId, { [key]: normalizeChannelSetting(key, value) });
  },
  resetSetting: async (channelId, rawKey) => {
    const key = parseChannelSettingKey(rawKey);
    await channelSettings.saveChannelSettings(channelId, { [key]: null });
    return key;
  },
});
