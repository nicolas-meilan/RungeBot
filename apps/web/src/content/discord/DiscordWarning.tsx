import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useCurrentChannel } from '../../channel/currentChannel';
import { useDiscordProblem } from './useDiscord';

/**
 * A warning beside a command or an event that posts in a Discord channel that is not connected or whose webhook
 * was deleted. With `children`, the name it belongs to: the icon never goes to another line without its end.
 */
export const DiscordWarning = ({ config, children }: { config?: { channelId?: number; channelName?: string }; children?: ReactNode }) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const problem = useDiscordProblem(channel.id, config);
  if (!problem) return children;
  const label = problem.kind === 'deleted' ? t('discord.deleted', { name: problem.name })
    : problem.name ? t('discord.notConnected', { name: problem.name }) : t('discord.notConnectedAny');
  const icon = (
    <span role="img" aria-label={label} title={label} className="ml-1.5 inline-flex shrink-0 align-middle text-warn">
      <TriangleAlert className="size-4" aria-hidden />
    </span>
  );
  if (typeof children !== 'string') return <>{children}{icon}</>;
  return <>{children.slice(0, -1)}<span className="whitespace-nowrap">{children.slice(-1)}{icon}</span></>;
};
