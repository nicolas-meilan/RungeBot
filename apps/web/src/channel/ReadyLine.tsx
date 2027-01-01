import { useQuery } from '@tanstack/react-query';
import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { channelStatusSchema, overlaySchema, reactionSchema, timerSchema, commandSchema } from '@runge-bot/contracts/channels';
import { musicStateSchema } from '@runge-bot/contracts/music';
import { overlayCatalogSchema } from '@runge-bot/contracts/overlay';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { z } from 'zod';
import { apiRequest } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';
import { eventListSchema } from '../content/events/events';
import { BrowserSource } from '../content/overlay/BrowserSource';
import { useOverlayConnections } from '../content/overlay/ConnectionStatus';
import { channelPath, useChannelQuery } from '../content/resources';

const commandListSchema = z.array(commandSchema);
const reactionListSchema = z.array(reactionSchema);
const timerListSchema = z.array(timerSchema);

/** Whether the channel has anything for its stream: something the bot says or does, an alert, or the music. */
const useHasContent = (channelId: string): boolean => {
  const commands = useChannelQuery(channelId, 'commands', channelPath(channelId, 'commands'), commandListSchema);
  const events = useChannelQuery(channelId, 'events', channelPath(channelId, 'events'), eventListSchema);
  const reactions = useChannelQuery(channelId, 'reactions', channelPath(channelId, 'reactions'), reactionListSchema);
  const timers = useChannelQuery(channelId, 'timers', channelPath(channelId, 'timers'), timerListSchema);
  const catalog = useChannelQuery(channelId, 'overlay', `${channelPath(channelId, 'overlay')}/catalog`, overlayCatalogSchema);
  const found = !!(commands.data?.length || events.data?.some(({ action }) => action.length > 0) || reactions.data?.length
    || timers.data?.length || catalog.data?.some(({ configured }) => configured));
  // The music is only asked for when nothing else answers it.
  const alone = !found && [commands, events, reactions, timers, catalog].every((query) => query.isSuccess);
  const music = useChannelQuery(channelId, 'music', channelPath(channelId, 'music'), musicStateSchema, { enabled: alone });
  return found || !!music.data?.settings.enabled;
};

/** The way to add the alerts' source to the streaming program, suggested while no page of it ever connected. */
const SourceSuggestion = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const overlay = useChannelQuery(channelId, 'overlay', channelPath(channelId, 'overlay'), overlaySchema);
  const connections = useOverlayConnections(channelId);
  if (!connections || connections.used) return null;
  return (
    <BrowserSource
      channelId={channelId}
      url={overlay.data?.url}
      pending={overlay.isPending}
      trigger={<button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-accent underline underline-offset-2">{t('home.ready.addToStream')}</button>}
    />
  );
};

const Line = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const hasContent = useHasContent(channelId);
  if (!hasContent) return null;
  return (
    <div className="flex items-start gap-2 px-1 text-sm text-fg-soft">
      <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
      <p className="m-0 flex flex-wrap gap-x-3 gap-y-1">
        <span>{t('home.ready.title')}</span>
        <SourceSuggestion channelId={channelId} />
      </p>
    </div>
  );
};

/** One line on the home once the channel can go live: the bot is in the chat and there is something loaded. Never a warning. */
export const ReadyLine = ({ channel }: { channel: PanelChannel }) => {
  const status = useQuery({
    queryKey: channelResourceKey(channel.id, 'status'),
    queryFn: () => apiRequest(`/api/channels/${channel.id}/status`, channelStatusSchema),
  });
  return channel.bot && channel.ready && status.data?.running ? <Line channelId={channel.id} /> : null;
};
