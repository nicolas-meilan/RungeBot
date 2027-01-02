import { z } from 'zod';
import { channelStatusSchema } from './channels';

/** What changed in a channel through the API: the panels showing it reload that part. */
export const channelResourceSchema = z.enum([
  'commands', 'reactions', 'events', 'timers', 'lists', 'variables', 'settings', 'overlay', 'overlay-connections', 'music', 'giveaways', 'discord', 'import', 'messages',
]);
export type ChannelResource = z.infer<typeof channelResourceSchema>;

/**
 * Messages of the panel's WebSocket (/api/events), only from the server, each about one channel the
 * session can manage.
 */
export const panelEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('channel.changed'), channelId: z.string().uuid(), resource: channelResourceSchema }),
  z.object({ type: z.literal('channel.status'), channelId: z.string().uuid(), status: channelStatusSchema }),
  z.object({
    type: z.literal('command.executed'),
    channelId: z.string().uuid(),
    command: z.string().nullable(),
    source: z.enum(['chat', 'event', 'command']),
    response: z.string(),
  }),
]);
export type PanelEvent = z.infer<typeof panelEventSchema>;
