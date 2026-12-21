import { POWER_UP_CLAIM_EVENT_KEY, TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE, normalizeChatEventKey } from '../configuration/chatEvents';
import { CHAT_NAME_SOURCE } from '../domain/names';
import {
  OverlayError, type NewOverlayElement, type OverlayElementType, type OverlaySettings, type OverlayTrigger,
  type OverlayTriggerRef,
} from '../domain/overlay';
import type { ChatCommand } from '../domain/commands';
import type { ChatCommandRepository, OverlayRepository } from '../domain/ports';
import { isBuiltinChatCommandAlias } from './commands';
import { MAX_TEXT_SIZE, MIN_TEXT_SIZE, normalizeRichText, normalizeTextStyle } from './overlayText';

export const MIN_OVERLAY_WIDTH = 320;
export const MAX_OVERLAY_WIDTH = 7680;
export const MIN_OVERLAY_HEIGHT = 240;
export const MAX_OVERLAY_HEIGHT = 4320;
export const MAX_OVERLAY_ELEMENTS = 400;
export const MAX_OVERLAY_SECONDS = 3600;
/** A day: the longest wait between two alerts of a trigger. */
export const MAX_OVERLAY_COOLDOWN_SECONDS = 86400;
const MAX_CODE_LENGTH = 120_000;
const MAX_EVENT_KEY_LENGTH = 120;

/** The Twitch event keys an overlay can react to: every EventSub key plus the claim of any reward. */
export const OVERLAY_EVENTSUB_KEYS: readonly string[] = [...Object.values(TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE), POWER_UP_CLAIM_EVENT_KEY];

const CONFIG_KEYS: Record<OverlayElementType, readonly string[]> = {
  media: ['layout', 'volume'],
  html: ['layout', 'html', 'css', 'js'],
  iframe: ['layout', 'url'],
  text: ['layout', 'content', 'style', 'visible', 'tts', 'ttsVolume', 'ttsVoice'],
};

const isRecord = (value: unknown): value is Record<string, unknown> => (
  !!value && typeof value === 'object' && !Array.isArray(value)
);

const isIntegerBetween = (value: unknown, min: number, max: number): value is number => (
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
);

const PLACEHOLDER = /\{[A-Z][A-Z0-9_]*(?:\.[A-Za-z0-9_-]+)*\}/g;

/**
 * An iframe URL is an https URL that may hold template variables. When it starts with one (for
 * example `{ENDPOINT_RESPONSE.data.0.embed_url}`), the overlay checks the final URL instead.
 */
const isValidIframeUrl = (value: unknown): boolean => {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) return false;
  if (/^\{/.test(value)) return true;
  try {
    const url = new URL(value.replace(PLACEHOLDER, 'x'));
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
};

const validateLayout = (layout: unknown): void => {
  if (layout === undefined) return;
  const valid = isRecord(layout)
    && Object.keys(layout).every((key) => ['x', 'y', 'width', 'height'].includes(key))
    && isIntegerBetween(layout.x, 0, MAX_OVERLAY_WIDTH)
    && isIntegerBetween(layout.y, 0, MAX_OVERLAY_HEIGHT)
    && isIntegerBetween(layout.width, 1, MAX_OVERLAY_WIDTH)
    && isIntegerBetween(layout.height, 1, MAX_OVERLAY_HEIGHT);
  if (!valid) throw new OverlayError('Element layout must contain valid x, y, width, and height coordinates.');
};

/**
 * Validates one element without its file reference: the config keys depend on its type, and
 * `hasFile` says whether it points to a file (only media elements do, and they must).
 */
export const normalizeOverlayElementContent = (raw: unknown, hasFile: boolean): Omit<NewOverlayElement, 'assetId'> => {
  if (!isRecord(raw)) throw new OverlayError('Invalid overlay element.');
  const type = raw.type as OverlayElementType;
  if (!Object.prototype.hasOwnProperty.call(CONFIG_KEYS, type)) throw new OverlayError('Overlay elements are media, html, iframe, or text.');
  const durationSeconds = raw.durationSeconds ?? 10;
  if (!isIntegerBetween(durationSeconds, 1, MAX_OVERLAY_SECONDS)) {
    throw new OverlayError(`Element duration must be between 1 and ${MAX_OVERLAY_SECONDS} seconds.`);
  }
  const delaySeconds = raw.delaySeconds ?? 0;
  if (!isIntegerBetween(delaySeconds, 0, MAX_OVERLAY_SECONDS)) {
    throw new OverlayError(`Element delay must be between 0 and ${MAX_OVERLAY_SECONDS} seconds.`);
  }
  const rawConfig = raw.config ?? {};
  if (!isRecord(rawConfig)) throw new OverlayError('Element configuration must be an object.');
  const config = { ...rawConfig };
  const unknownKey = Object.keys(config).find((key) => !CONFIG_KEYS[type].includes(key));
  if (unknownKey) throw new OverlayError(`${unknownKey} is not valid for ${type} elements.`);
  validateLayout(config.layout);

  if (type === 'media' && !hasFile) throw new OverlayError('Media elements require one file.');
  if (type !== 'media' && hasFile) throw new OverlayError('Only media elements can use a file.');

  if (type === 'media' && config.volume !== undefined && !isIntegerBetween(config.volume, 0, 100)) {
    throw new OverlayError('Volume must be an integer from 0 to 100.');
  }
  if (type === 'text') {
    config.content = normalizeRichText(config.content);
    config.style = normalizeTextStyle(config.style);
    for (const key of ['visible', 'tts'] as const) {
      if (config[key] !== undefined && typeof config[key] !== 'boolean') throw new OverlayError(`Text ${key} must be true or false.`);
    }
    if (config.ttsVolume !== undefined && !isIntegerBetween(config.ttsVolume, 0, 100)) {
      throw new OverlayError('Speech volume must be an integer from 0 to 100.');
    }
    if (config.ttsVoice !== undefined && (typeof config.ttsVoice !== 'string' || config.ttsVoice.length > 100)) {
      throw new OverlayError('The speech voice must be a name of up to 100 characters.');
    }
  }
  if (type === 'html') {
    for (const key of ['html', 'css', 'js'] as const) {
      if (typeof config[key] !== 'string' || (config[key] as string).length > MAX_CODE_LENGTH) {
        throw new OverlayError(`HTML ${key.toUpperCase()} code must be text up to ${MAX_CODE_LENGTH / 1000} KB.`);
      }
    }
  }
  if (type === 'iframe' && !isValidIframeUrl(config.url)) {
    throw new OverlayError('Web page URLs must use HTTPS (or start with a variable) and cannot include credentials.');
  }
  return { type, durationSeconds, delaySeconds, config };
};

/** Whole seconds from 0 (no cooldown) to a day. */
export const normalizeOverlayCooldown = (value: unknown): number => {
  if (!isIntegerBetween(value, 0, MAX_OVERLAY_COOLDOWN_SECONDS)) {
    throw new OverlayError(`The cooldown must be whole seconds from 0 to ${MAX_OVERLAY_COOLDOWN_SECONDS}.`);
  }
  return value as number;
};

/** Validates one element to store, with the ID of its file when it has one. */
export const normalizeOverlayElement = (raw: unknown): NewOverlayElement => {
  if (!isRecord(raw)) throw new OverlayError('Invalid overlay element.');
  const { assetId } = raw;
  if (assetId !== undefined && !isIntegerBetween(assetId, 1, Number.MAX_SAFE_INTEGER)) throw new OverlayError('Invalid overlay file.');
  const element = normalizeOverlayElementContent(raw, assetId !== undefined);
  return assetId === undefined ? element : { ...element, assetId };
};

export const normalizeOverlayElements = (raw: unknown): NewOverlayElement[] => {
  if (!Array.isArray(raw)) throw new OverlayError('Overlay elements must be a list.');
  if (raw.length > MAX_OVERLAY_ELEMENTS) throw new OverlayError(`A trigger has at most ${MAX_OVERLAY_ELEMENTS} elements.`);
  return raw.map(normalizeOverlayElement);
};

export const validateOverlaySettings = ({ width, height }: OverlaySettings): void => {
  if (!isIntegerBetween(width, MIN_OVERLAY_WIDTH, MAX_OVERLAY_WIDTH)) {
    throw new OverlayError(`Overlay width must be between ${MIN_OVERLAY_WIDTH} and ${MAX_OVERLAY_WIDTH} pixels.`);
  }
  if (!isIntegerBetween(height, MIN_OVERLAY_HEIGHT, MAX_OVERLAY_HEIGHT)) {
    throw new OverlayError(`Overlay height must be between ${MIN_OVERLAY_HEIGHT} and ${MAX_OVERLAY_HEIGHT} pixels.`);
  }
};

/** A reward key as the events store it: trimmed, lowercase, 1 to 120 characters. */
/**
 * An element made on one canvas, for another: the same size keeps it as it is; the same proportions
 * scale its box and its text size; other proportions drop its box, so it takes the default one.
 */
export const fitElementToCanvas = (config: Record<string, unknown>, from: OverlaySettings, to: OverlaySettings): Record<string, unknown> => {
  if (from.width === to.width && from.height === to.height) return config;
  const { layout, ...rest } = config;
  if (from.width * to.height !== to.width * from.height) return rest;
  const scale = to.width / from.width;
  const fitted: Record<string, unknown> = { ...rest };
  if (isRecord(layout)) {
    const width = Math.min(to.width, Math.max(1, Math.round(Number(layout.width) * scale)));
    const height = Math.min(to.height, Math.max(1, Math.round(Number(layout.height) * scale)));
    fitted.layout = {
      x: Math.min(to.width - width, Math.max(0, Math.round(Number(layout.x) * scale))),
      y: Math.min(to.height - height, Math.max(0, Math.round(Number(layout.y) * scale))),
      width,
      height,
    };
  }
  if (isRecord(rest.style) && typeof rest.style.size === 'number') {
    fitted.style = { ...rest.style, size: Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, Math.round(rest.style.size * scale))) };
  }
  return fitted;
};

export const normalizeOverlayEventKey = (key: string): string => {
  const normalized = normalizeChatEventKey(key);
  if (!normalized || normalized.length > MAX_EVENT_KEY_LENGTH) throw new OverlayError('Event keys must have between 1 and 120 characters.');
  return normalized;
};

/** Normalizes a trigger: a built-in, a Twitch event the bot subscribes to, or a reward key. */
export const normalizeOverlayTrigger = (ref: OverlayTriggerRef): OverlayTriggerRef => {
  switch (ref.sourceType) {
  case 'command':
    if (!isIntegerBetween(ref.commandId, 1, Number.MAX_SAFE_INTEGER)) throw new OverlayError('Invalid command.');
    return { sourceType: 'command', commandId: ref.commandId };
  case 'builtin': {
    const command = ref.command.trim().toLowerCase().replace(/^!/, '');
    if (!isBuiltinChatCommandAlias(command)) throw new OverlayError(`!${command} is not a built-in command.`);
    return { sourceType: 'builtin', command };
  }
  case 'eventsub': {
    const eventKey = normalizeOverlayEventKey(ref.eventKey);
    if (!OVERLAY_EVENTSUB_KEYS.includes(eventKey)) throw new OverlayError(`${eventKey} is not a Twitch event.`);
    return { sourceType: 'eventsub', eventKey };
  }
  case 'powerup':
    return { sourceType: 'powerup', eventKey: normalizeOverlayEventKey(ref.eventKey) };
  default:
    throw new OverlayError('Unknown overlay trigger.');
  }
};

export interface OverlayService {
  getSettings: (channelId: number) => Promise<OverlaySettings>;
  saveSettings: (channelId: number, settings: OverlaySettings) => Promise<OverlaySettings>;
  listTriggers: (channelId: number) => Promise<OverlayTrigger[]>;
  /** Replaces the elements of a trigger (creating it when needed). */
  saveTrigger: (channelId: number, ref: OverlayTriggerRef, enabled: boolean, elements: unknown, cooldownSeconds?: unknown, queued?: boolean) => Promise<OverlayTrigger>;
  removeTrigger: (channelId: number, ref: OverlayTriggerRef) => Promise<boolean>;
}

export const createOverlayService = ({ overlay, chatCommands }: {
  overlay: OverlayRepository;
  chatCommands: Pick<ChatCommandRepository, 'getChatCommands'>;
}): OverlayService => ({
  getSettings: async (channelId) => {
    const settings = await overlay.getSettings(channelId);
    if (!settings) throw new OverlayError('The channel has no overlay.');
    return settings;
  },
  saveSettings: async (channelId, settings) => {
    validateOverlaySettings(settings);
    if (!await overlay.saveSettings(channelId, settings)) throw new OverlayError('The channel has no overlay.');
    return { width: settings.width, height: settings.height };
  },
  listTriggers: (channelId) => overlay.listTriggers(channelId),
  saveTrigger: (channelId, ref, enabled, elements, cooldownSeconds = 0, queued = false) => {
    const trigger = normalizeOverlayTrigger(ref);
    const normalizedElements = normalizeOverlayElements(elements);
    const cooldown = normalizeOverlayCooldown(cooldownSeconds);
    if (trigger.sourceType === 'command'
      && !chatCommands.getChatCommands(channelId, { includeSubcommands: true }).some(({ id }) => id === trigger.commandId)) {
      throw new OverlayError(`Command ${trigger.commandId} was not found.`);
    }
    return overlay.saveTrigger(channelId, trigger, enabled, normalizedElements, cooldown, queued);
  },
  removeTrigger: (channelId, ref) => overlay.removeTrigger(channelId, normalizeOverlayTrigger(ref)),
});

const ENDPOINT_PATH = /\bENDPOINT_RESPONSE\.([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)/g;
const COMMAND_CALL = new RegExp(`\\{command=\\(\\s*!?(${CHAT_NAME_SOURCE})`, 'gi');

/**
 * The {ENDPOINT_RESPONSE...} paths an overlay element of this command can use, as its templates use
 * them: the overlay receives the answer of the command's own request or, when it has none, that of
 * the commands it calls with {command=(...)} (as the dispatcher reports it), up to `depth` calls deep.
 */
export const endpointResponsePaths = (
  command: Pick<ChatCommand, 'definition'>,
  findCommand: (alias: string) => Pick<ChatCommand, 'definition'> | undefined,
  depth = 3,
): string[] => {
  const paths = new Set<string>();
  const visit = (current: Pick<ChatCommand, 'definition'>, left: number, seen: Set<Pick<ChatCommand, 'definition'>>) => {
    const { response } = current.definition;
    if (current.definition.request) {
      for (const match of response.matchAll(ENDPOINT_PATH)) paths.add(match[1]!);
      return;
    }
    if (left === 0) return;
    for (const match of response.matchAll(COMMAND_CALL)) {
      const called = findCommand(match[1]!.toLowerCase());
      if (called && !seen.has(called)) visit(called, left - 1, new Set([...seen, called]));
    }
  };
  visit(command, depth, new Set([command]));
  return [...paths].sort();
};
