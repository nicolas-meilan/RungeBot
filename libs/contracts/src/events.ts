import { z } from 'zod';
import { channelStatusSchema } from './channels';

/** What changed in a channel through the API: the panels showing it reload that part. */
export const channelResourceSchema = z.enum([
  'commands', 'events', 'timers', 'lists', 'variables', 'settings', 'overlay', 'import', 'messages',
]);
export type ChannelResource = z.infer<typeof channelResourceSchema>;

/**
 * Messages of the panel's WebSocket (/api/events), only from the server, each about one channel the
 * session can manage.
 */
export const panelEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('channel.changed'), channelId: z.number().int(), resource: channelResourceSchema }),
  z.object({ type: z.literal('channel.status'), channelId: z.number().int(), status: channelStatusSchema }),
  z.object({
    type: z.literal('command.executed'),
    channelId: z.number().int(),
    command: z.string().nullable(),
    source: z.enum(['chat', 'event', 'command']),
    response: z.string(),
  }),
]);
export type PanelEvent = z.infer<typeof panelEventSchema>;
