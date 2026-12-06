import type { ChannelResource } from '@twitch-bot/contracts/events';

/** Every query of a channel starts with ['channels', id], so a change can reload one resource or all of them. */
export const channelKey = (channelId: number) => ['channels', channelId] as const;
export const channelResourceKey = (channelId: number, resource: ChannelResource | 'status') => (
  [...channelKey(channelId), resource] as const
);
