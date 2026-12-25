import { overlaySchema } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { channelPath, useChannelQuery } from '../resources';
import { BrowserSource } from './BrowserSource';

/** The overlay's source in the pages that also show in it: the same dialog, with a small button. Only for the broadcaster. */
export const OverlaySource = ({ guideTarget, outlined, onOpenChange }: { guideTarget?: string; outlined?: boolean; onOpenChange?: (open: boolean) => void }) => {
  const channel = useCurrentChannel();
  const overlay = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay'), overlaySchema);
  return <BrowserSource subtle outlined={outlined} channelId={channel.id} url={overlay.data?.url} pending={overlay.isPending} guideTarget={guideTarget} onOpenChange={onOpenChange} />;
};
