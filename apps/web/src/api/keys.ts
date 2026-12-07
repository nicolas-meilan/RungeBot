import type { ChannelResource } from '@runge-bot/contracts/events';

/** Every query of a channel starts with ['channels', id], so a change can reload one resource or all of them. */
export const channelKey = (channelId: string) => ['channels', channelId] as const;
export const channelResourceKey = (channelId: string, resource: ChannelResource | 'status') => (
  [...channelKey(channelId), resource] as const
);

/** The queries a change to that resource makes stale: every query of the channel after an import. */
export const changedQueriesKey = (channelId: string, resource: ChannelResource): readonly unknown[] => (
  resource === 'import' ? channelKey(channelId) : channelResourceKey(channelId, resource)
);
