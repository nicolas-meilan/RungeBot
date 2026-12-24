import { useTranslation } from 'react-i18next';
import { overlayConnectionsSchema } from '@runge-bot/contracts/overlay';
import { StatusPill } from '../../ui/Badge';
import { cn } from '../../ui/cn';
import { channelPath, useChannelQuery } from '../resources';

/** Which pages of the overlay are open, live. `music` is null while it has no source of its own. */
export const useOverlayConnections = (channelId: string) => (
  useChannelQuery(channelId, 'overlay-connections', channelPath(channelId, 'overlay', 'connections'), overlayConnectionsSchema).data
);

/** Whether a page of the overlay is open right now, in any program. Closed is normal: nothing is wrong. */
export const ConnectionPill = ({ connected, children }: { connected: boolean; children?: string }) => {
  const { t } = useTranslation();
  return <StatusPill role="status" on={connected}>{children ?? t(connected ? 'overlay.connection.on' : 'overlay.connection.off')}</StatusPill>;
};

/** The same under the URL of a source, with what to do when it is closed. */
export const ConnectionStatus = ({ connected, children }: { connected: boolean; children: string }) => (
  <span role="status" className="inline-flex items-center gap-2 text-xs text-fg-muted">
    <span aria-hidden className={cn('size-2 shrink-0 rounded-full', connected ? 'bg-ok-dot' : 'border border-fg-muted')} />
    {children}
  </span>
);
