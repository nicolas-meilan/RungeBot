import { UserRole, allowedRolesFromRequiredRole, normalizeAllowedRoles } from '../actions/userRoles';
import { isCommandCounter, MAX_COMMAND_COUNTER } from '../services/commandCounters';
import { isChatName } from '../domain/names';
import { normalizeChatEventKey } from '../configuration/chatEvents';
import {
  CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD,
  CHAT_COMMAND_DEFAULT_RESULT_FIELD,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
} from '../domain/commands';
import type {
  ExportedCommand, ExportedCommandDefault, ExportedData, ExportedEvent, ExportedList, ExportedMusic, ExportedOverlay, ExportedOverlayAsset,
  ExportedOverlayTrigger, ExportedOverlayTriggerRef, ExportedReaction, ExportedTimer,
} from '../domain/dataTransfer';
import { MAX_OVERLAY_CHANNEL_FILES, MAX_OVERLAY_FILE_BYTES, OVERLAY_MEDIA_TYPES, type OverlayMediaType } from '../domain/overlay';
import { CHAT_LIST_TIMESTAMP_FIELD } from '../domain/lists';
import { DEFAULT_MUSIC_SETTINGS, isMusicProviderId, MAX_MUSIC_PLAYLIST, type MusicCommand, type MusicSettings, type MusicSong } from '../domain/music';
import { isMusicCommandName, isMusicShortcutName } from '../configuration/musicCommands';
import type { CommandPermissionRepository } from '../domain/ports';
import { isChannelSettingKey, StoredChannelSettings } from '../domain/settings';
import {
  ChatCommandDefinition,
  getChatCommandPositionalArgumentNames,
  validateChatCommandDefinition,
} from '../services/chatCommandExecutor';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { normalizeChannelSetting } from './channelSettings';
import { normalizeOverlayCooldown, normalizeOverlayElementContent, normalizeOverlayTrigger, validateOverlaySettings } from './overlay';
import { isBuiltinChatCommandAlias, normalizeChatCommandDefaultLookup, sanitizeChatCommandDefaultText } from './commands';
import { MAX_LIST_EXPIRATION_MINUTES, normalizeChatListItem, validateChatListName } from './lists';
import { MUSIC_PROVIDERS } from '../services/music/providers';
import { fitMusicLayout, validateMusicLayout, validateMusicSettings } from './music';
import type { DiscordConfig } from '../domain/discord';
import { validateDiscordConfig } from '../services/chatCommandExecutor';
import { normalizeDiscordConfig, portableDiscordConfig } from './discord';
import { validateEventCooldown } from './events';
import { normalizeReactionText } from '../services/reactionMatcher';
import { DEFAULT_REACTION_COOLDOWN_SECONDS, normalizeReactionPhrases, validateReactionCooldown, validateReactionTexts } from './reactions';
import { normalizeChatTimerName, parseChatTimerChatLines, parseChatTimerMinutes, validateChatTimerTexts } from './timers';

type DefaultValues = Record<string, string | string[]>;

const isRecord = (value: unknown): value is Record<string, unknown> => (
  !!value && typeof value === 'object' && !Array.isArray(value)
);

const asArray = (value: unknown, section: string): unknown[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`"${section}" must be an array.`);
  return value;
};

const normalizeAlias = (rawAlias: unknown): string => {
  const alias = typeof rawAlias === 'string' ? rawAlias.trim().toLowerCase().replace(/^!/, '') : '';
  if (!isChatName(alias)) throw new Error(`Invalid command alias "${String(rawAlias)}".`);
  if (isBuiltinChatCommandAlias(alias)) throw new Error(`!${alias} is a built-in command.`);
  return alias;
};

const normalizeDefaultValue = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Default values must be strings.');
  const normalized = sanitizeChatCommandDefaultText(value);
  if (!normalized || normalized.length > 500) {
    throw new Error('Default values must contain between 1 and 500 characters.');
  }
  return normalized;
};

const parseCommandDefault = (
  entry: unknown,
  definition: ChatCommandDefinition,
): ExportedCommandDefault => {
  if (!isRecord(entry)) throw new Error('Invalid default value.');
  const rawLookupValues = entry.lookupValues;
  if (
    typeof entry.targetField !== 'string'
    || !Array.isArray(rawLookupValues)
    || rawLookupValues.length === 0
    || rawLookupValues.some((lookup) => typeof lookup !== 'string' || !lookup.trim())
    || !isRecord(entry.values)
  ) {
    throw new Error('Default values require targetField, lookupValues, and values.');
  }

  const targetField = entry.targetField.trim().toLowerCase();
  if (
    targetField !== CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD
    && targetField !== CHAT_COMMAND_DEFAULT_RESULT_FIELD
    && !/^[a-z][a-z0-9_]*$/.test(targetField)
  ) {
    throw new Error(`Invalid default target field "${entry.targetField}".`);
  }
  const lookupValues = [...new Set((rawLookupValues as string[]).map(normalizeChatCommandDefaultLookup))];
  if (lookupValues.some((lookup) => !lookup)) throw new Error('Invalid default lookup value.');

  const values: DefaultValues = {};
  for (const [rawName, rawValue] of Object.entries(entry.values)) {
    const name = rawName.trim().toLowerCase();
    if ((name !== CHAT_COMMAND_DEFAULT_RESULT_FIELD && !/^[a-z][a-z0-9_]*$/.test(name)) || name in values) {
      throw new Error(`Invalid default field "${rawName}".`);
    }
    values[name] = Array.isArray(rawValue) ? rawValue.map(normalizeDefaultValue) : normalizeDefaultValue(rawValue);
  }

  if (targetField === CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD) {
    const requiredArguments = getChatCommandPositionalArgumentNames(definition);
    if (
      lookupValues.length !== 1
      || lookupValues[0] !== CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP
      || Object.keys(values).length !== requiredArguments.length
      || requiredArguments.some((name) => !(name in values) || Array.isArray(values[name]))
    ) {
      throw new Error('Argument defaults must use VOID_ARGUMENTS and provide each required argument.');
    }
  } else if (targetField === CHAT_COMMAND_DEFAULT_RESULT_FIELD) {
    if (Object.keys(values).length !== 1 || typeof values[CHAT_COMMAND_DEFAULT_RESULT_FIELD] !== 'string') {
      throw new Error('Result defaults require one string result value.');
    }
  }

  return { targetField, lookupValues, values };
};

const parseCommand = (entry: unknown, seenAliases: Set<string>, permissions: CommandPermissionRepository): ExportedCommand => {
  if (!isRecord(entry) || !Array.isArray(entry.aliases) || entry.aliases.length === 0) {
    throw new Error('Commands require an aliases array.');
  }
  const aliases = entry.aliases.map(normalizeAlias);
  const label = `!${aliases[0]}`;
  try {
    for (const alias of aliases) {
      if (seenAliases.has(alias)) throw new Error(`!${alias} is repeated.`);
      seenAliases.add(alias);
    }
    if (entry.description !== undefined && typeof entry.description !== 'string') {
      throw new Error('description must be text.');
    }
    const parseRole = (value: unknown): UserRole => {
      const role = typeof value === 'string' ? permissions.parseCommandPermissionRole(value) : undefined;
      if (!role) throw new Error(`Unknown permission "${String(value)}".`);
      return role;
    };
    let allowedRoles: UserRole[];
    if (entry.allowedRoles !== undefined) {
      if (!Array.isArray(entry.allowedRoles)) throw new Error('allowedRoles must be an array.');
      allowedRoles = normalizeAllowedRoles(entry.allowedRoles.map(parseRole));
    } else {
      // Older exports have one role: it becomes that role alone.
      allowedRoles = allowedRolesFromRequiredRole(entry.requiredRole === undefined ? UserRole.BASIC : parseRole(entry.requiredRole));
    }
    if (entry.isSubcommand !== undefined && typeof entry.isSubcommand !== 'boolean') {
      throw new Error('isSubcommand must be a boolean.');
    }
    if (entry.counter !== undefined && !isCommandCounter(entry.counter)) {
      throw new Error(`counter must be a whole number between 0 and ${MAX_COMMAND_COUNTER}.`);
    }
    const rawDefinition = entry.definition as ChatCommandDefinition;
    validateChatCommandDefinition(rawDefinition);
    const definition = {
      ...rawDefinition,
      response: sanitizeChatMessageText(rawDefinition.response).trim(),
      // A channel the file names would be another one here.
      ...(rawDefinition.discord ? { discord: portableDiscordConfig(normalizeDiscordConfig(rawDefinition.discord)) } : {}),
    };
    const defaults = asArray(entry.defaults, 'defaults').map((value) => parseCommandDefault(value, definition));

    return {
      aliases,
      description: sanitizeChatMessageText(entry.description || '').replace(/\s+/g, ' ').trim(),
      allowedRoles,
      isSubcommand: entry.isSubcommand === true,
      definition,
      defaults,
      ...(entry.counter === undefined ? {} : { counter: entry.counter }),
    };
  } catch (error) {
    throw new Error(`Command ${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const parseEvent = (entry: unknown, seen: Set<string>): ExportedEvent => {
  if (
    !isRecord(entry)
    || (entry.sourceType !== 'eventsub' && entry.sourceType !== 'powerup')
    || typeof entry.eventKey !== 'string'
    || typeof entry.action !== 'string'
    || (entry.description !== undefined && typeof entry.description !== 'string')
  ) {
    throw new Error('Events require sourceType (eventsub or powerup), eventKey, and action.');
  }
  const eventKey = normalizeChatEventKey(sanitizeChatMessageText(entry.eventKey));
  const action = sanitizeChatMessageText(entry.action).trim();
  const description = sanitizeChatMessageText(entry.description || '').trim();
  const discord = isRecord(entry.discord) ? portableDiscordConfig(normalizeDiscordConfig(entry.discord as DiscordConfig)) : undefined;
  if (discord) validateDiscordConfig(discord);
  if (!eventKey || eventKey.length > 120 || (!action && !discord?.message) || action.length > 4_000 || description.length > 500) {
    throw new Error(`Event "${entry.eventKey}" exceeds the allowed lengths.`);
  }
  const key = `${entry.sourceType}:${eventKey}`;
  if (seen.has(key)) throw new Error(`Event "${eventKey}" is repeated.`);
  seen.add(key);
  if (entry.cooldownSeconds !== undefined && typeof entry.cooldownSeconds !== 'number') throw new Error(`Event "${eventKey}" has an invalid wait.`);
  const cooldownSeconds = validateEventCooldown(entry.cooldownSeconds);
  return {
    sourceType: entry.sourceType, eventKey, action, description, ...(discord ? { discord } : {}), ...(cooldownSeconds ? { cooldownSeconds } : {}),
  };
};

const parseReaction = (entry: unknown, seen: Set<string>): ExportedReaction => {
  if (
    !isRecord(entry)
    || !Array.isArray(entry.phrases)
    || entry.phrases.some((phrase) => typeof phrase !== 'string')
    || typeof entry.action !== 'string'
    || (entry.description !== undefined && typeof entry.description !== 'string')
    || (entry.cooldownSeconds !== undefined && typeof entry.cooldownSeconds !== 'number')
  ) {
    throw new Error('Reactions require phrases (an array of texts) and action.');
  }
  const phrases = normalizeReactionPhrases(entry.phrases as string[]);
  const action = sanitizeChatMessageText(entry.action).trim();
  const description = sanitizeChatMessageText(entry.description || '').trim();
  validateReactionTexts(action, description);
  for (const phrase of phrases) {
    const key = normalizeReactionText(phrase);
    if (seen.has(key)) throw new Error(`The phrase "${phrase}" belongs to two reactions.`);
    seen.add(key);
  }
  return { phrases, action, description, cooldownSeconds: validateReactionCooldown(entry.cooldownSeconds ?? DEFAULT_REACTION_COOLDOWN_SECONDS) };
};

const parseTimer = (entry: unknown, seen: Set<string>): ExportedTimer => {
  if (
    !isRecord(entry)
    || typeof entry.name !== 'string'
    || typeof entry.intervalMinutes !== 'number'
    || typeof entry.action !== 'string'
    || (entry.description !== undefined && typeof entry.description !== 'string')
  ) {
    throw new Error('Timers require name, intervalMinutes, and action.');
  }
  const name = normalizeChatTimerName(entry.name);
  const intervalMinutes = parseChatTimerMinutes(entry.intervalMinutes);
  const action = sanitizeChatMessageText(entry.action).trim();
  const description = sanitizeChatMessageText(entry.description || '').trim();
  // Files from before this setting have none.
  const minChatLines = parseChatTimerChatLines((entry.minChatLines ?? 0) as number);
  validateChatTimerTexts(action, description);
  if (seen.has(name)) throw new Error(`Timer "${name}" is repeated.`);
  seen.add(name);
  return { name, intervalMinutes, minChatLines, action, description };
};

const parseList = (entry: unknown, seen: Set<string>): ExportedList => {
  if (!isRecord(entry) || typeof entry.name !== 'string' || !Array.isArray(entry.items)) {
    throw new Error('Lists require a name and an items array.');
  }
  let name: string;
  try {
    name = validateChatListName(entry.name);
  } catch {
    throw new Error(`Invalid list name "${entry.name}".`);
  }
  if (seen.has(name)) throw new Error(`List "${name}" is repeated.`);
  seen.add(name);
  if (entry.isAvailable !== undefined && typeof entry.isAvailable !== 'boolean') {
    throw new Error(`isAvailable of list "${name}" must be a boolean.`);
  }
  const { expireAfterMinutes, onExpire } = entry;
  if (expireAfterMinutes !== undefined && (
    typeof expireAfterMinutes !== 'number'
    || !Number.isInteger(expireAfterMinutes)
    || expireAfterMinutes < 1
    || expireAfterMinutes > MAX_LIST_EXPIRATION_MINUTES
  )) {
    throw new Error(`expireAfterMinutes of list "${name}" must be a whole number between 1 and ${MAX_LIST_EXPIRATION_MINUTES}.`);
  }
  const normalizedOnExpire = typeof onExpire === 'string' ? onExpire.trim() : undefined;
  if (onExpire !== undefined) {
    if (typeof onExpire !== 'string' || onExpire.length > 4_000) {
      throw new Error(`onExpire of list "${name}" must be text of up to 4000 characters.`);
    }
    if (normalizedOnExpire && expireAfterMinutes === undefined) {
      throw new Error(`onExpire of list "${name}" requires expireAfterMinutes.`);
    }
  }
  const keys = new Set<string>();
  const items = entry.items.map((item) => {
    const { [CHAT_LIST_TIMESTAMP_FIELD]: timestamp, ...fields }: Record<string, unknown> = isRecord(item) ? item : {};
    if (timestamp !== undefined && (typeof timestamp !== 'number' || !Number.isSafeInteger(timestamp) || timestamp < 0)) {
      throw new Error(`The ${CHAT_LIST_TIMESTAMP_FIELD} of the items of list "${name}" must be milliseconds since 1970.`);
    }
    const normalized = normalizeChatListItem(isRecord(item) ? fields : item);
    const key = String(normalized.key);
    if (keys.has(key)) throw new Error(`Key "${key}" is repeated in list "${name}".`);
    keys.add(key);
    return timestamp === undefined ? normalized : { ...normalized, [CHAT_LIST_TIMESTAMP_FIELD]: timestamp };
  });
  return {
    name,
    isAvailable: entry.isAvailable !== false,
    ...(expireAfterMinutes === undefined ? {} : { expireAfterMinutes }),
    ...(normalizedOnExpire ? { onExpire: normalizedOnExpire } : {}),
    items,
  };
};

/** Settings that no longer exist: the exports of older versions can have them, and they are left out. */
const RETIRED_SETTINGS: readonly string[] = ['commandPrefix'];

/** Only the settings in the file: the ones it leaves out keep their default. */
const parseSettings = (value: unknown): StoredChannelSettings | undefined => {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error('"settings" must be an object.');
  const settings: Record<string, unknown> = {};
  for (const [key, setting] of Object.entries(value)) {
    if (RETIRED_SETTINGS.includes(key)) continue;
    if (!isChannelSettingKey(key)) throw new Error(`Unknown setting "${key}".`);
    settings[key] = normalizeChannelSetting(key, setting);
  }
  return settings as StoredChannelSettings;
};

/**
 * Validates a whole export file before anything is written, and normalizes it like the use cases
 * normalize what the chat sends.
 */
const SHA256 = /^[0-9a-f]{64}$/;

const parseOverlayAsset = (entry: unknown, seen: Set<string>): ExportedOverlayAsset => {
  if (!isRecord(entry)) throw new Error('Invalid overlay file.');
  const { sha256, originalName, mediaType, sizeBytes } = entry;
  if (typeof sha256 !== 'string' || !SHA256.test(sha256)) throw new Error('Overlay files need their SHA-256.');
  if (seen.has(sha256)) throw new Error(`Overlay file ${sha256} is listed twice.`);
  seen.add(sha256);
  if (typeof originalName !== 'string' || !originalName.trim() || originalName.length > 200) throw new Error('Overlay files need a name of up to 200 characters.');
  if (!OVERLAY_MEDIA_TYPES.includes(mediaType as OverlayMediaType)) throw new Error(`Overlay file ${originalName} has an unsupported type.`);
  if (typeof sizeBytes !== 'number' || !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_OVERLAY_FILE_BYTES) {
    throw new Error(`Overlay file ${originalName} has an invalid size.`);
  }
  return { sha256, originalName, mediaType: mediaType as OverlayMediaType, sizeBytes };
};

const parseOverlayTrigger = (entry: unknown, assets: Set<string>, seen: Set<string>): ExportedOverlayTrigger => {
  if (!isRecord(entry)) throw new Error('Invalid overlay trigger.');
  const { sourceType, enabled, cooldownSeconds, queued } = entry;
  let ref: ExportedOverlayTriggerRef;
  if (sourceType === 'command') {
    ref = { sourceType, command: `!${normalizeAlias(entry.command)}` };
  } else if (sourceType === 'builtin') {
    const builtin = normalizeOverlayTrigger({ sourceType, command: String(entry.command ?? '') }) as { command: string };
    ref = { sourceType, command: `!${builtin.command}` };
  } else if (sourceType === 'eventsub' || sourceType === 'powerup') {
    const event = normalizeOverlayTrigger({ sourceType, eventKey: String(entry.eventKey ?? '') }) as { eventKey: string };
    ref = { sourceType, eventKey: event.eventKey };
  } else {
    throw new Error('Overlay triggers are command, builtin, eventsub, or powerup.');
  }
  const key = `${ref.sourceType}:${'command' in ref ? ref.command : ref.eventKey}`;
  if (seen.has(key)) throw new Error(`Overlay trigger ${key} is listed twice.`);
  seen.add(key);
  if (enabled !== undefined && typeof enabled !== 'boolean') throw new Error('Overlay trigger "enabled" must be true or false.');
  const elements = asArray(entry.elements, 'overlay elements').map((raw) => {
    if (!isRecord(raw)) throw new Error('Invalid overlay element.');
    const { asset, ...rest } = raw;
    if (asset !== undefined && (typeof asset !== 'string' || !assets.has(asset))) throw new Error('An overlay element uses a file that is not in the export.');
    const element = normalizeOverlayElementContent(rest, asset !== undefined);
    return {
      type: element.type,
      durationSeconds: element.durationSeconds,
      ...(element.delaySeconds ? { delaySeconds: element.delaySeconds } : {}),
      config: element.config,
      ...(asset === undefined ? {} : { asset: asset as string }),
    };
  });
  if (queued !== undefined && typeof queued !== 'boolean') throw new Error('The "queued" of an overlay trigger must be true or false.');
  const cooldown = cooldownSeconds === undefined ? 0 : normalizeOverlayCooldown(cooldownSeconds);
  return { ...ref, enabled: enabled !== false, ...(cooldown ? { cooldownSeconds: cooldown } : {}), ...(queued === true ? { queued } : {}), elements };
};

const parseOverlay = (raw: unknown): ExportedOverlay | undefined => {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw new Error('"overlay" must be an object.');
  const width = raw.width ?? 1920;
  const height = raw.height ?? 1080;
  validateOverlaySettings({ width: width as number, height: height as number });
  const seenAssets = new Set<string>();
  const assets = asArray(raw.assets, 'overlay assets').map((entry) => parseOverlayAsset(entry, seenAssets));
  if (assets.length > MAX_OVERLAY_CHANNEL_FILES) throw new Error(`An overlay has at most ${MAX_OVERLAY_CHANNEL_FILES} files.`);
  const seenTriggers = new Set<string>();
  const triggers = asArray(raw.triggers, 'overlay triggers').map((entry) => parseOverlayTrigger(entry, seenAssets, seenTriggers));
  return { width: width as number, height: height as number, triggers, assets };
};

const parseAllowedRoles = (raw: unknown, name: string, permissions: CommandPermissionRepository): UserRole[] => (
  normalizeAllowedRoles(asArray(raw, name).map((value) => {
    const role = typeof value === 'string' ? permissions.parseCommandPermissionRole(value) : undefined;
    if (!role) throw new Error(`Unknown permission "${String(value)}".`);
    return role;
  }))
);

const parseMusicSettings = (raw: unknown, canvas: { width: number; height: number }, permissions: CommandPermissionRepository): MusicSettings => {
  if (!isRecord(raw)) throw new Error('The music needs its "settings".');
  const settings = { ...DEFAULT_MUSIC_SETTINGS, ...raw } as Record<keyof MusicSettings, unknown>;
  for (const key of Object.keys(settings) as (keyof MusicSettings)[]) {
    if (!(key in DEFAULT_MUSIC_SETTINGS)) throw new Error(`Unknown music setting "${key}".`);
    const expected = key === 'maxDurationSeconds' ? 'number' : typeof DEFAULT_MUSIC_SETTINGS[key];
    if (settings[key] === null ? key !== 'maxDurationSeconds' : typeof settings[key] !== expected) throw new Error(`The music setting "${key}" is not valid.`);
  }
  const { x, y, width, height } = settings.layout as MusicSettings['layout'];
  // The canvas may be smaller than when the box was saved.
  const parsed = {
    ...settings, exemptRoles: parseAllowedRoles(settings.exemptRoles, 'exemptRoles', permissions), layout: fitMusicLayout({ x, y, width, height }, canvas),
  } as MusicSettings;
  validateMusicSettings(parsed);
  validateMusicLayout(parsed.layout, canvas);
  return parsed;
};

const parseMusic = (raw: unknown, overlay: ExportedOverlay | undefined, permissions: CommandPermissionRepository): ExportedMusic => {
  if (!isRecord(raw)) throw new Error('"music" must be an object.');
  // The panel also exports the playlist alone.
  const settings = raw.settings === undefined ? undefined : parseMusicSettings(raw.settings, overlay ?? { width: 1920, height: 1080 }, permissions);
  const commands = asArray(raw.commands, 'music commands').map((entry): MusicCommand => {
    if (!isRecord(entry) || typeof entry.name !== 'string' || !isMusicCommandName(entry.name) || typeof entry.enabled !== 'boolean') {
      throw new Error('Music commands need a known name and "enabled".');
    }
    return { name: entry.name, enabled: entry.enabled, allowedRoles: parseAllowedRoles(entry.allowedRoles, 'allowedRoles', permissions) };
  });
  const disabledShortcuts = asArray(raw.disabledShortcuts, 'disabledShortcuts').map((name) => {
    if (typeof name !== 'string' || !isMusicShortcutName(name)) throw new Error(`Unknown music command "${String(name)}".`);
    return name;
  });
  const seen = new Set<string>();
  const playlist = asArray(raw.playlist, 'playlist').map((entry): MusicSong => {
    if (!isRecord(entry) || !isMusicProviderId(entry.provider) || typeof entry.trackId !== 'string'
      || !MUSIC_PROVIDERS[entry.provider].isTrackId(entry.trackId) || typeof entry.title !== 'string') {
      throw new Error('The songs of the playlist need a known provider, its ID there, and a title.');
    }
    const key = `${entry.provider}:${entry.trackId}`;
    if (seen.has(key)) throw new Error(`The song "${entry.title}" is repeated in the playlist.`);
    seen.add(key);
    const text = (value: unknown) => (typeof value === 'string' ? sanitizeChatMessageText(value).trim().slice(0, 200) : '');
    return { provider: entry.provider, trackId: entry.trackId, title: text(entry.title), artist: text(entry.artist) };
  });
  if (playlist.length > MAX_MUSIC_PLAYLIST) throw new Error(`A playlist has at most ${MAX_MUSIC_PLAYLIST} songs.`);
  return { settings, commands, disabledShortcuts, playlist };
};

export const parseExportedData = (raw: unknown, permissions: CommandPermissionRepository): ExportedData => {
  if (!isRecord(raw)) throw new Error('The file must contain a JSON object.');
  const unknownSection = Object.keys(raw).find((key) => !['settings', 'commands', 'reactions', 'events', 'timers', 'lists', 'overlay', 'music'].includes(key));
  if (unknownSection) throw new Error(`Unknown section "${unknownSection}".`);

  const seenAliases = new Set<string>();
  const seenPhrases = new Set<string>();
  const seenEvents = new Set<string>();
  const seenTimers = new Set<string>();
  const seenLists = new Set<string>();
  const overlay = parseOverlay(raw.overlay);
  return {
    settings: parseSettings(raw.settings),
    commands: asArray(raw.commands, 'commands').map((entry) => parseCommand(entry, seenAliases, permissions)),
    reactions: asArray(raw.reactions, 'reactions').map((entry) => parseReaction(entry, seenPhrases)),
    events: asArray(raw.events, 'events').map((entry) => parseEvent(entry, seenEvents)),
    timers: asArray(raw.timers, 'timers').map((entry) => parseTimer(entry, seenTimers)),
    lists: asArray(raw.lists, 'lists').map((entry) => parseList(entry, seenLists)),
    ...(raw.overlay === undefined ? {} : { overlay }),
    ...(raw.music === undefined ? {} : { music: parseMusic(raw.music, overlay, permissions) }),
  };
};
