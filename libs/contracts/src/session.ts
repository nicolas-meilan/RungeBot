import { z } from 'zod';

/** What a panel user is in a channel: its broadcaster, or a moderator the channel lets in (allowModPanel). */
export const channelAccessSchema = z.enum(['broadcaster', 'moderator']);
export type ChannelAccess = z.infer<typeof channelAccessSchema>;

export const panelChannelSchema = z.object({
  /** The channel ID: its broadcaster's database user ID. Every /api/channels/:channelId route takes it. */
  id: z.number().int(),
  /** The broadcaster's Twitch login. */
  name: z.string(),
  access: channelAccessSchema,
});
export type PanelChannel = z.infer<typeof panelChannelSchema>;

/** GET /api/session: who is logged in to the panel and the channels they can manage. */
export const sessionSchema = z.object({
  user: z.object({ twitchId: z.string(), login: z.string() }),
  channels: z.array(panelChannelSchema),
});
export type Session = z.infer<typeof sessionSchema>;
