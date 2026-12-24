import { useTranslation } from 'react-i18next';
import { overlayConnectionsSchema } from '@runge-bot/contracts/overlay';
import { cn } from '../../ui/cn';
import { channelPath, useChannelQuery } from '../resources';

/** Which pages of the overlay are open, live. `music` is null while it has no source of its own. */
export const useOverlayConnections = (channelId: string) => (
  useChannelQuery(channelId, 'overlay-connections', channelPath(channelId, 'overlay', 'connections'), overlayConnectionsSchema).data
);

/** Whether a page of the overlay is open right now, in any program. Closed is normal: nothing is wrong. */
export const ConnectionStatus = ({ connected, children, className }: { connected: boolean; children?: string; className?: string }) => {
  const { t } = useTranslation();
  return (
    <span role="status" className={cn('inline-flex items-center gap-2 text-xs text-fg-muted', className)}>
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', connected ? 'bg-ok-dot' : 'border border-fg-muted')} />
      {children ?? t(connected ? 'overlay.connection.on' : 'overlay.connection.off')}
    </span>
  );
};
