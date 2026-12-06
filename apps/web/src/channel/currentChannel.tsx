import { createContext, useContext } from 'react';
import type { PanelChannel } from '@twitch-bot/contracts/session';

/** The channel the panel shows: one of the session's, picked by the URL. */
export const CurrentChannelContext = createContext<PanelChannel | undefined>(undefined);

export const useCurrentChannel = (): PanelChannel => {
  const channel = useContext(CurrentChannelContext);
  if (!channel) throw new Error('useCurrentChannel needs a channel route.');
  return channel;
};
