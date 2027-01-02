import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCurrentChannel } from '../../channel/currentChannel';
import { findDiscordChannel, useDiscord } from './useDiscord';

/** A warning beside a command or an event that posts in a Discord channel that is not connected. */
export const DiscordWarning = ({ config }: { config?: { channelId?: number; channelName?: string } }) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const discord = useDiscord(channel.id, !!config);
  if (!config || !discord.data || findDiscordChannel(discord.data.channels, config)) return null;
  const label = config.channelName ? t('discord.notConnected', { name: config.channelName }) : t('discord.notConnectedAny');
  return (
    <span role="img" aria-label={label} title={label} className="ml-1.5 inline-flex shrink-0 align-middle text-warn">
      <TriangleAlert className="size-4" aria-hidden />
    </span>
  );
};
