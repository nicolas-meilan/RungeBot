import { z } from 'zod';
import { discordConfigSchema } from './discord';

/*
 * The panel API of one channel: /api/channels/:channelId/... Request schemas check the shape; the
 * use cases of the core check the rules (names, lengths, templates) and answer 400 with their message.
 */

const text = z.string().max(10_000);
const name = z.string().min(1).max(200);
const defaultValues = z.record(z.string(), z.union([z.string(), z.array(z.string())]));
const listItem = z.record(z.string(), z.unknown());

// Commands

export const commandDefinitionSchema = z.object({
  response: text,
  argumentSeparator: z.string().max(10).optional(),
  optionalArguments: z.array(z.string().max(100)).max(50).optional(),
  /** Seconds after a run from the chat during which the command does not run again. */
  cooldownSeconds: z.number().int().optional(),
  /** An endpoint request (url, method, headers, body, ...), validated by the template engine. */
  request: z.record(z.string(), z.unknown()).optional(),
  discord: discordConfigSchema.optional(),
});
export type CommandDefinition = z.infer<typeof commandDefinitionSchema>;

export const commandSchema = z.object({
  id: z.number().int(),
  aliases: z.array(z.string()),
  definition: commandDefinitionSchema,
  description: z.string(),
  /** Who can run it, each role on its own: [BASIC] is everyone, [] only the broadcaster (who always can). */
  allowedRoles: z.array(z.string()),
  isSubcommand: z.boolean(),
  /** What {COUNTER} shows. */
  counter: z.number().int(),
});
export type Command = z.infer<typeof commandSchema>;

/** The roles a command can let in, each on its own; the broadcaster always can, so it is not one of them. */
export const COMMAND_ROLES = ['BASIC', 'SUBSCRIPTOR', 'VIP', 'MOD', 'BOT'] as const;

/** POST /commands, and PUT /commands/:alias (replaces the whole command; its defaults stay). */
export const createCommandSchema = z.object({
  aliases: z.array(name).min(1).max(20),
  definition: commandDefinitionSchema,
  description: z.string().max(500).optional(),
  /** Default [BASIC] (everyone). */
  allowedRoles: z.array(z.string().max(20)).max(6).optional(),
  isSubcommand: z.boolean().optional(),
});
export type CreateCommand = z.infer<typeof createCommandSchema>;

/** PATCH /commands/:alias */
export const updateCommandSchema = z.object({ description: z.string().max(500) });
export type UpdateCommand = z.infer<typeof updateCommandSchema>;

/** PUT /commands/:alias/counter */
export const setCommandCounterSchema = z.object({ counter: z.number().int().min(0).max(999_999_999) });
export type SetCommandCounter = z.infer<typeof setCommandCounterSchema>;

/** POST /templates/preview: a text as it is being written. */
export const previewTemplateSchema = z.object({
  kind: z.enum(['command', 'reaction', 'event']),
  text: z.string().max(4_000),
  eventKey: z.string().max(200).optional(),
  hasRequest: z.boolean().optional(),
  alias: z.string().max(100).optional(),
});
export type PreviewTemplate = z.infer<typeof previewTemplateSchema>;

export const templatePreviewSchema = z.object({
  /** Null when what the bot would say cannot be shown. */
  preview: z.string().nullable(),
  problem: z.object({
    code: z.enum(['unknownVariable', 'unknownFunction', 'onlyInCommands', 'noCounter', 'noEventField', 'noList', 'noCommand', 'random', 'if', 'brackets', 'other']),
    name: z.string(),
  }).nullable(),
  /** The whole text corrected. */
  fix: z.string().nullable(),
});
export type TemplatePreview = z.infer<typeof templatePreviewSchema>;

/** PUT /commands/:alias/defaults: the values of one target field ($result, $arguments, or a body field) and lookup key. */
export const setCommandDefaultsSchema = z.object({
  targetField: name,
  lookupValue: z.string().min(1).max(500),
  values: defaultValues,
});
export type SetCommandDefaults = z.infer<typeof setCommandDefaultsSchema>;

/** GET /commands/:alias/defaults: one entry per target field and lookup key. */
export const commandDefaultsSchema = z.array(z.object({ targetField: z.string(), lookupValue: z.string(), values: defaultValues }));
export type CommandDefaults = z.infer<typeof commandDefaultsSchema>;

// Reactions

export const reactionSchema = z.object({
  id: z.number().int(),
  /** Lowercase; a message that starts with one of them fires the reaction. */
  phrases: z.array(z.string()),
  action: z.string(),
  description: z.string(),
  /** Seconds after a run during which it does nothing. */
  cooldownSeconds: z.number().int(),
});
export type Reaction = z.infer<typeof reactionSchema>;

/** POST /reactions, and PUT /reactions/:id (replaces the whole reaction) */
export const saveReactionSchema = z.object({
  phrases: z.array(z.string().max(500)).max(100),
  action: text,
  description: z.string().max(500).optional(),
  /** Default 30. */
  cooldownSeconds: z.number().int().optional(),
});
export type SaveReaction = z.infer<typeof saveReactionSchema>;

// Events

export const eventSourceTypeSchema = z.enum(['eventsub', 'powerup']);

/**
 * The keys of the Twitch events (source eventsub), in the order the panel shows them. Channel point
 * rewards (source powerup) use the reward's name as key.
 */
export const EVENTSUB_EVENT_KEYS = [
  'onfollow', 'onsub', 'onresub', 'ongift', 'onbits', 'onraid', 'onpowerup', 'onpowerupclaim', 'onchannelupdate', 'onstreamonline', 'onstreamoffline',
] as const;

export const eventSchema = z.object({
  sourceType: eventSourceTypeSchema,
  eventKey: z.string(),
  action: z.string(),
  description: z.string(),
  discord: discordConfigSchema.optional(),
  cooldownSeconds: z.number().int().optional(),
});
export type Event = z.infer<typeof eventSchema>;

/** PUT /events/:sourceType/:eventKey */
export const saveEventSchema = z.object({ action: text, description: z.string().max(500).optional(), discord: discordConfigSchema.nullable().optional(), cooldownSeconds: z.number().int().nullable().optional() });
export type SaveEvent = z.infer<typeof saveEventSchema>;

// Timers

export const timerSchema = z.object({
  name: z.string(),
  intervalMinutes: z.number().int(),
  minChatLines: z.number().int(),
  action: z.string(),
  description: z.string(),
});
export type Timer = z.infer<typeof timerSchema>;

/** PUT /timers/:name */
export const saveTimerSchema = z.object({
  intervalMinutes: z.number().int(),
  minChatLines: z.number().int().optional(),
  action: text,
  description: z.string().max(500).optional(),
});
export type SaveTimer = z.infer<typeof saveTimerSchema>;

// Lists

export const listSchema = z.object({
  name: z.string(),
  /** Off: commands cannot add items. */
  isAvailable: z.boolean(),
  /** Items expire this long after they were added, running `action` (null: no expiration). */
  expiration: z.object({ minutes: z.number().int(), action: z.string().nullable() }).nullable(),
  items: z.array(listItem),
});
export type List = z.infer<typeof listSchema>;

/** PUT /lists/:name: creates the list, or changes its expiration (null: off) and adds `initialItem`. */
export const saveListSchema = z.object({
  initialItem: listItem.optional(),
  expiration: z.object({ minutes: z.number().int(), action: z.string().max(10_000).optional() }).nullable().optional(),
});
export type SaveList = z.infer<typeof saveListSchema>;

/** POST /lists/:name/items */
export const addListItemSchema = z.object({ item: listItem });
export type AddListItem = z.infer<typeof addListItemSchema>;

/** PATCH /lists/:name/items/:key */
export const updateListItemSchema = z.object({ changes: listItem });
export type UpdateListItem = z.infer<typeof updateListItemSchema>;

/** PUT /lists/:name/availability */
export const listAvailabilitySchema = z.object({ available: z.boolean() });
export type ListAvailability = z.infer<typeof listAvailabilitySchema>;

// Variables (names only: values are secrets)

/** PUT /variables/:name */
export const setVariableSchema = z.object({ value: z.string().max(10_000) });
export type SetVariable = z.infer<typeof setVariableSchema>;

// Settings

/** Every setting of a channel with its value (the core's ChannelSettings, repeated: the contracts cannot import it). */
export const channelSettingsSchema = z.object({
  allowModAdminCommands: z.boolean(),
  aiUrl: z.string(),
  aiHelperEnabled: z.boolean(),
  aiChatEnabled: z.boolean(),
  aiChatLanguage: z.enum(['en', 'es']),
  aiModel: z.string(),
  aiMemoryMessages: z.number().int(),
  aiCooldownSeconds: z.number().int(),
  aiTrigger: z.string(),
  allowModPanel: z.boolean(),
});
export type ChannelSettings = z.infer<typeof channelSettingsSchema>;
export type ChannelSettingKey = keyof ChannelSettings;

/**
 * GET /settings: every setting (`settings`), the ones the channel changed (`stored`; the rest use their default), and
 * whether it saved an API key for the AI (`aiApiKey`; the key itself is never sent back).
 */
export const settingsSchema = z.object({
  settings: channelSettingsSchema,
  stored: channelSettingsSchema.partial(),
  aiApiKey: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;

/** PUT /settings/:key, with the value of its type (true/false, a number, or text). */
export const setSettingSchema = z.object({ value: z.union([z.string(), z.number(), z.boolean()]) });
export type SetSetting = z.infer<typeof setSettingSchema>;

/** PUT /settings/ai-api-key: the AI server's API key. */
export const setAiApiKeySchema = z.object({ value: z.string().max(10_000) });
export type SetAiApiKey = z.infer<typeof setAiApiKeySchema>;

// Chat, overlay, status, and export

/** POST /messages: the bot says it in the channel's chat. */
export const sendMessageSchema = z.object({ text: z.string().min(1).max(500) });
export type SendMessage = z.infer<typeof sendMessageSchema>;

/** GET /overlay and POST /overlay/token (a new token: overlays with the old one disconnect). */
export const overlaySchema = z.object({ url: z.string() });
export type Overlay = z.infer<typeof overlaySchema>;

/** GET /status */
export const channelStatusSchema = z.object({
  /** Whether the bot runs the channel (false while it is not ready, or in `api` mode). */
  running: z.boolean(),
  online: z.boolean(),
  /**
   * Why the bot does not run the channel: 'manual' (the broadcaster paused it) or 'inactive' (no stream
   * or panel use for a while; it runs again when the stream starts or the panel is used). Null otherwise.
   */
  paused: z.enum(['manual', 'inactive']).nullable(),
});
export type ChannelStatus = z.infer<typeof channelStatusSchema>;

/**
 * GET /login-permissions: which of the channel's accounts logged in before RungeBot asked Twitch for some
 * permission, so they have to log in again to grant it. A bot that is the broadcaster counts as the broadcaster.
 */
export const loginPermissionsSchema = z.object({ missing: z.array(z.enum(['broadcaster', 'bot'])) });
export type LoginPermissions = z.infer<typeof loginPermissionsSchema>;

/**
 * POST /import takes the export file as it is (the .zip archive, or the .json of older exports) with
 * `?force=true` (replace everything) or `?replaceCommands=true` (replace the matching commands).
 * GET /export answers the archive.
 */
export const EXPORT_ARCHIVE_TYPE = 'application/zip';

/** The answer of POST /import: what it added or skipped, and optionally which commands it replaced. */
export const importSummarySchema = z.record(z.string(), z.object({ added: z.number().int(), skipped: z.number().int(), replaced: z.number().int().optional() }));
export type ImportSummary = z.infer<typeof importSummarySchema>;
