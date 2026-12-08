import { z } from 'zod';

export const overlayTriggerSourceSchema = z.enum(['command', 'eventsub', 'powerup']);
export const overlayActionTypeSchema = z.enum(['media', 'html', 'iframe']);
export const overlayAssetRoleSchema = z.enum(['image', 'audio', 'video', 'html', 'css', 'javascript', 'resource']);

export const overlaySettingsSchema = z.object({
  width: z.number().int().min(320).max(7680),
  height: z.number().int().min(240).max(4320),
});
export type OverlaySettingsInput = z.infer<typeof overlaySettingsSchema>;

export const overlayActionAssetInputSchema = z.object({
  assetId: z.number().int().positive(),
  position: z.number().int().min(0).max(49),
  role: overlayAssetRoleSchema,
});

export const overlayActionLayoutSchema = z.object({
  x: z.number().int().min(0).max(7680),
  y: z.number().int().min(0).max(4320),
  width: z.number().int().min(48).max(7680),
  height: z.number().int().min(48).max(4320),
});

export const overlayActionInputSchema = z.object({
  position: z.number().int().min(0).max(19),
  type: overlayActionTypeSchema,
  durationSeconds: z.number().int().min(1).max(3600).default(10),
  config: z.record(z.string(), z.unknown()).default({}),
  assets: z.array(overlayActionAssetInputSchema).max(50).default([]),
}).superRefine((action, context) => {
  if (action.type === 'iframe') {
    const rawUrl = action.config.url;
    let url: URL | undefined;
    try { if (typeof rawUrl === 'string') url = new URL(rawUrl); } catch { /* invalid URL below */ }
    if (!url || url.protocol !== 'https:' || url.username || url.password) {
      context.addIssue({ code: 'custom', path: ['config', 'url'], message: 'Iframe URLs must use HTTPS and cannot include credentials.' });
    }
  }
  if (action.type === 'html' && !action.assets.some(({ role }) => role === 'html')) {
    context.addIssue({ code: 'custom', path: ['assets'], message: 'HTML actions require an HTML asset.' });
  }
  if (action.type === 'media' && action.assets.length === 0) {
    context.addIssue({ code: 'custom', path: ['assets'], message: 'Media actions require at least one asset.' });
  }
  if (action.type === 'media' && action.assets.some(({ role }) => !['image', 'audio', 'video', 'resource'].includes(role))) {
    context.addIssue({ code: 'custom', path: ['assets'], message: 'Media actions can only use image, audio, video, or resource files.' });
  }
  if (action.type === 'iframe' && action.assets.length > 0) {
    context.addIssue({ code: 'custom', path: ['assets'], message: 'Iframe actions use their URL and do not accept uploaded files.' });
  }
  if (action.config.layout !== undefined && !overlayActionLayoutSchema.safeParse(action.config.layout).success) {
    context.addIssue({ code: 'custom', path: ['config', 'layout'], message: 'Action layout must contain valid x, y, width, and height coordinates.' });
  }
});

export const overlayEventInputSchema = z.object({
  source: overlayTriggerSourceSchema,
  eventKey: z.string().trim().min(1).max(120),
  enabled: z.boolean().default(true),
  actions: z.array(overlayActionInputSchema).max(20),
}).superRefine((value, context) => {
  if (new Set(value.actions.map(({ position }) => position)).size !== value.actions.length) {
    context.addIssue({ code: 'custom', path: ['actions'], message: 'Action positions must be unique.' });
  }
  for (const action of value.actions) {
    if (JSON.stringify(action.config).length > 16_000) {
      context.addIssue({ code: 'custom', path: ['actions', action.position, 'config'], message: 'Action configuration exceeds 16 KB.' });
    }
    if (new Set(action.assets.map(({ position }) => position)).size !== action.assets.length) {
      context.addIssue({ code: 'custom', path: ['actions', action.position, 'assets'], message: 'Asset positions must be unique within an action.' });
    }
  }
});
export const overlayEventKeySchema = z.object({ source: overlayTriggerSourceSchema, eventKey: z.string().trim().min(1).max(120) });
export type OverlayEventInput = z.infer<typeof overlayEventInputSchema>;

export const overlayAssetSchema = z.object({
  id: z.number().int(),
  originalName: z.string(),
  mediaType: z.string(),
  sizeBytes: z.number().int(),
  url: z.string(),
});

export const overlayActionAssetSchema = overlayAssetSchema.extend({
  position: z.number().int(),
  role: overlayAssetRoleSchema,
});

export const overlayActionSchema = z.object({
  id: z.number().int(),
  position: z.number().int(),
  type: overlayActionTypeSchema,
  durationSeconds: z.number().int(),
  config: z.record(z.string(), z.unknown()),
  assets: z.array(overlayActionAssetSchema),
});

export const overlayEventSchema = z.object({
  id: z.number().int(),
  source: overlayTriggerSourceSchema,
  eventKey: z.string(),
  enabled: z.boolean(),
  actions: z.array(overlayActionSchema),
});

export const overlayTriggerSchema = z.object({
  source: overlayTriggerSourceSchema,
  eventKey: z.string(),
  label: z.string(),
  description: z.string().optional(),
  configured: z.boolean(),
  enabled: z.boolean().optional(),
  actions: z.array(overlayActionSchema).optional(),
});

export const overlayCatalogSchema = z.array(overlayTriggerSchema);
export type OverlayCatalog = z.infer<typeof overlayCatalogSchema>;

export const overlayPublicConfigSchema = z.object({
  width: z.number().int(),
  height: z.number().int(),
  events: z.array(overlayEventSchema),
});
