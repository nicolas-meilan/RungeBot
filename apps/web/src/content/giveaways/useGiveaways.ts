import { battleListSchema, giveawayStateSchema, type GiveawayAction, type GiveawayInput, type GiveawayTest } from '@runge-bot/contracts/giveaway';
import { useCurrentChannel } from '../../channel/currentChannel';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';

export const useGiveawayState = () => {
  const channel = useCurrentChannel();
  return useChannelQuery(channel.id, 'giveaways', channelPath(channel.id, 'giveaways'), giveawayStateSchema);
};

export const useBattles = () => {
  const channel = useCurrentChannel();
  return useChannelQuery(channel.id, 'giveaways', channelPath(channel.id, 'giveaways', 'battles'), battleListSchema);
};

/** Writes to the giveaway. A failure says so with a toast, but `open`, which throws it for the form; a success is seen in the page. */
export const useGiveawayWrite = () => {
  const channel = useCurrentChannel();
  const write = useChannelWrite(channel.id, 'giveaways');
  const { report } = useResultToast();
  const path = (...parts: string[]) => channelPath(channel.id, 'giveaways', ...parts);
  return {
    pending: write.isPending,
    open: (body: GiveawayInput) => write.mutateAsync({ path: path(), method: 'POST', body }),
    act: (body: GiveawayAction) => report(write.mutateAsync({ path: path('current'), method: 'POST', body })),
    removePerson: (id: number) => report(write.mutateAsync({ path: path('current', 'people', String(id)), method: 'DELETE' })),
    test: (body: GiveawayTest, done: string) => report(write.mutateAsync({ path: path('test'), method: 'POST', body }), done),
  };
};
