import type { ChannelStatus } from '@runge-bot/contracts/channels';
import { useTranslation } from 'react-i18next';
import { StatusPill } from '../ui/Badge';

/** Whether the bot is in the chat, or why not when it is paused. */
export const BotStatusPill = ({ status }: { status: ChannelStatus }) => {
  const { t } = useTranslation();
  const text = status.running ? t('home.status.botRunning')
    : status.paused === 'manual' ? t('home.status.botPaused')
      : status.paused === 'inactive' ? t('home.status.botPausedInactive')
        : t('home.status.botStopped');
  return <StatusPill on={status.running}>{text}</StatusPill>;
};
