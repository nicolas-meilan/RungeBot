import { musicStateSchema, type MusicSettingsChanges } from '@runge-bot/contracts/music';
import { useCurrentChannel } from '../../channel/currentChannel';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';

export const useMusicState = () => {
  const channel = useCurrentChannel();
  return useChannelQuery(channel.id, 'music', channelPath(channel.id, 'music'), musicStateSchema);
};

/** Writes to the music of the channel; each says with a toast how it ended, and answers whether it went well. */
export const useMusicWrite = () => {
  const channel = useCurrentChannel();
  const write = useChannelWrite(channel.id, 'music');
  const { report } = useResultToast();
  const send = (method: 'POST' | 'PUT' | 'DELETE', parts: string[], body: unknown, done: string): Promise<boolean> => (
    report(write.mutateAsync({ path: channelPath(channel.id, 'music', ...parts), method, ...(body === undefined ? {} : { body }) }), done)
  );
  return {
    pending: write.isPending,
    send,
    saveSettings: (changes: MusicSettingsChanges, done: string) => send('PUT', ['settings'], changes, done),
  };
};
