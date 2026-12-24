import { useQueryClient } from '@tanstack/react-query';
import { musicStateSchema, type MusicSettingsChanges } from '@runge-bot/contracts/music';
import { changedQueriesKey } from '../../api/keys';
import { useCurrentChannel } from '../../channel/currentChannel';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';

export const useMusicState = () => {
  const channel = useCurrentChannel();
  return useChannelQuery(channel.id, 'music', channelPath(channel.id, 'music'), musicStateSchema);
};

/**
 * Writes to the music of the channel, and answers whether each went well. A failure always says so with a toast; `done` is
 * only for what the page does not show by itself, so the player, the volume, or a switch do not fill the screen with them.
 */
export const useMusicWrite = () => {
  const channel = useCurrentChannel();
  const write = useChannelWrite(channel.id, 'music');
  const { report } = useResultToast();
  const queryClient = useQueryClient();
  const send = (method: 'POST' | 'PUT' | 'DELETE', parts: string[], body?: unknown, done?: string): Promise<boolean> => (
    report(write.mutateAsync({ path: channelPath(channel.id, 'music', ...parts), method, ...(body === undefined ? {} : { body }) }), done)
  );
  return {
    pending: write.isPending,
    send,
    saveSettings: async (changes: MusicSettingsChanges, done?: string): Promise<boolean> => {
      const saved = await send('PUT', ['settings'], changes, done);
      // Which source plays the music is part of what the overlay's dialog shows.
      if (changes.separateSource !== undefined) void queryClient.invalidateQueries({ queryKey: changedQueriesKey(channel.id, 'overlay-connections') });
      return saved;
    },
  };
};
