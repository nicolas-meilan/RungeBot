import { z } from 'zod';

/*
 * Overlay editor API (/api/channels/:channelId/overlay/...), its public config (/overlay/:token/config),
 * and the triggers of its events. The server validates the element rules; these schemas check shapes.
 */

/** What makes the overlay show elements: a stored command by ID, a built-in, or a Twitch event or reward. */
export const overlayTriggerRefSchema = z.discriminatedUnion('sourceType', [
  z.object({ sourceType: z.literal('command'), commandId: z.number().int().positive() }).strict(),
  z.object({ sourceType: z.literal('builtin'), command: z.string().trim().min(1).max(50) }).strict(),
  z.object({ sourceType: z.enum(['eventsub', 'powerup']), eventKey: z.string().trim().min(1).max(120) }).strict(),
]);
export type OverlayTriggerRef = z.infer<typeof overlayTriggerRefSchema>;
export type OverlayTriggerSourceType = OverlayTriggerRef['sourceType'];

/** One string per trigger, the same in the config and in the events: `command:12`, `eventsub:onfollow`, ... */
export const overlayTriggerKey = (ref: OverlayTriggerRef): string => {
  switch (ref.sourceType) {
  case 'command': return `command:${ref.commandId}`;
  case 'builtin': return `builtin:${ref.command}`;
  default: return `${ref.sourceType}:${ref.eventKey}`;
  }
};

/**
 * What an open page of the overlay is for: everything, only the music (when it has a source of its own), or listening to the
 * music in RungeBot (`panel`), which needs the key that turning it on gave (PUT /music/listen).
 */
export const overlaySourceSchema = z.enum(['alerts', 'music', 'panel']);
export type OverlaySource = z.infer<typeof overlaySourceSchema>;
/** The query parameter with the source, in the page's address and in the one of its events: /overlay/<token>?source=music */
export const OVERLAY_SOURCE_PARAM = 'source';
export const OVERLAY_KEY_PARAM = 'key';

/** GET /overlay/connections: which pages are open now, in any program or browser. `music` is null while it has no source of its own. */
/** `used`: whether a page of the overlay ever connected. */
export const overlayConnectionsSchema = z.object({ alerts: z.boolean(), music: z.boolean().nullable(), used: z.boolean() });
export type OverlayConnections = z.infer<typeof overlayConnectionsSchema>;

export const overlayElementTypeSchema = z.enum(['media', 'html', 'iframe', 'text']);
export type OverlayElementType = z.infer<typeof overlayElementTypeSchema>;

/** PUT /overlay/settings */
export const overlaySettingsSchema = z.object({
  width: z.number().int(),
  height: z.number().int(),
}).strict();
export type OverlaySettings = z.infer<typeof overlaySettingsSchema>;

export const overlayElementLayoutSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
});
export type OverlayElementLayout = z.infer<typeof overlayElementLayoutSchema>;

/** An element to save: the order of the list is its position. */
export const overlayElementInputSchema = z.object({
  type: overlayElementTypeSchema,
  durationSeconds: z.number().int(),
  delaySeconds: z.number().int().default(0),
  config: z.record(z.string(), z.unknown()).default({}),
  assetId: z.number().int().positive().optional(),
}).strict();
export type OverlayElementInput = z.input<typeof overlayElementInputSchema>;

/** PUT /overlay/triggers */
export const overlayTriggerInputSchema = z.object({
  trigger: overlayTriggerRefSchema,
  enabled: z.boolean().default(true),
  /** Seconds after an alert during which the trigger sends no other (0: none). */
  cooldownSeconds: z.number().int().default(0),
  /** Its alerts wait for the other queued ones to end, instead of showing at once. */
  queued: z.boolean().default(false),
  elements: z.array(overlayElementInputSchema),
}).strict();
export type OverlayTriggerInput = z.input<typeof overlayTriggerInputSchema>;

/** POST /overlay/triggers/remove */
export const overlayTriggerRemovalSchema = z.object({ trigger: overlayTriggerRefSchema }).strict();

export const overlayAssetSchema = z.object({
  id: z.number().int(),
  originalName: z.string(),
  mediaType: z.string(),
  sizeBytes: z.number().int(),
  url: z.string(),
});
export type OverlayAsset = z.infer<typeof overlayAssetSchema>;

export const overlayElementSchema = z.object({
  id: z.number().int(),
  position: z.number().int(),
  type: overlayElementTypeSchema,
  durationSeconds: z.number().int(),
  delaySeconds: z.number().int(),
  config: z.record(z.string(), z.unknown()),
  asset: overlayAssetSchema.optional(),
});
export type OverlayElement = z.infer<typeof overlayElementSchema>;

/** A saved trigger with its elements; `key` is overlayTriggerKey of `trigger`. */
export const overlayTriggerSchema = z.object({
  key: z.string(),
  trigger: overlayTriggerRefSchema,
  enabled: z.boolean(),
  cooldownSeconds: z.number().int().default(0),
  queued: z.boolean().default(false),
  elements: z.array(overlayElementSchema),
});
export type OverlayTrigger = z.infer<typeof overlayTriggerSchema>;

/** GET /overlay/catalog: every trigger the channel can configure, with its saved configuration. */
export const overlayCatalogItemSchema = z.object({
  key: z.string(),
  trigger: overlayTriggerRefSchema,
  label: z.string(),
  aliases: z.array(z.string()).optional(),
  description: z.string().optional(),
  isSubcommand: z.boolean().optional(),
  /** A command's argument names: the fields of {DATA...} its elements can use. */
  arguments: z.array(z.string()).optional(),
  /** The {ENDPOINT_RESPONSE...} paths the command's templates use (or those of the commands it calls). */
  endpointFields: z.array(z.string()).optional(),
  configured: overlayTriggerSchema.omit({ key: true, trigger: true }).optional(),
});
export type OverlayCatalogItem = z.infer<typeof overlayCatalogItemSchema>;
export const overlayCatalogSchema = z.array(overlayCatalogItemSchema);

/** GET /overlay/:token/config, read by the overlay page. */
export const overlayPublicConfigSchema = z.object({
  width: z.number().int(),
  height: z.number().int(),
  triggers: z.array(overlayTriggerSchema),
});
export type OverlayPublicConfig = z.infer<typeof overlayPublicConfigSchema>;

/** A one-off trigger preview sent by the authenticated panel to the channel's connected overlays. */
export const overlayPreviewSchema = z.object({
  type: z.literal('RUNGE_OVERLAY_PREVIEW'),
  config: z.object({
    width: z.number().int().min(1).max(16384),
    height: z.number().int().min(1).max(16384),
    triggers: z.array(z.object({
      key: z.string().min(1).max(200),
      trigger: overlayTriggerRefSchema,
      enabled: z.boolean(),
      elements: z.array(overlayElementSchema).max(40),
    }).strict()).length(1),
  }).strict(),
  event: z.record(z.string(), z.unknown()),
}).strict();
export type OverlayPreview = z.infer<typeof overlayPreviewSchema>;

/**
 * POST /overlay/<token>/errors: an error of the overlay page, sent to the server, which reports it (redacted) with the
 * installation's telemetry when the channel shares its statistics. Never more than a message and a stack.
 */
export const overlayErrorReportSchema = z.object({
  /** The error's name (TypeError, ...). */
  name: z.string().max(100).optional(),
  message: z.string().max(1000),
  stack: z.string().max(8000).optional(),
  /** Where the page caught it. */
  source: z.enum(['error', 'unhandledrejection', 'config', 'events']),
});
export type OverlayErrorReport = z.infer<typeof overlayErrorReportSchema>;
