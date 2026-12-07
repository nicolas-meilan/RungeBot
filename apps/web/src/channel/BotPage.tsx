import { useQuery } from '@tanstack/react-query';
import { Bot, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { channelStatusSchema } from '@runge-bot/contracts/channels';
import { apiRequest } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';
import { BotLoginForm } from '../setup/BotLoginForm';
import { LoginErrorNotice } from '../setup/SetupPage';
import { Badge, StatusPill } from '../ui/Badge';
import { Card, CardHeader } from '../ui/Card';
import { Avatar, PageHeader, Stack } from '../ui/layout';
import { ErrorMessage } from '../ui/messages';
import { Skeleton } from '../ui/Skeleton';
import { useCurrentChannel } from './currentChannel';
import { GuideLink } from '../docs/GuideLink';

const Detail = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-line bg-bg/50 p-4">
    <dt className="text-xs font-medium tracking-wide text-fg-muted uppercase">{label}</dt>
    <dd className="m-0 flex min-w-0 flex-wrap items-center gap-2">{children}</dd>
  </div>
);

/** Whether the bot is in the chat now: the same status the channel's home reads. */
const RunningState = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const status = useQuery({
    queryKey: channelResourceKey(channelId, 'status'),
    queryFn: () => apiRequest(`/api/channels/${channelId}/status`, channelStatusSchema),
  });
  if (status.isPending) return <Skeleton className="h-6 w-28" />;
  if (status.isError) return <ErrorMessage error={status.error} />;
  return (
    <StatusPill on={status.data.running}>
      {status.data.running ? t('home.status.botRunning') : t('home.status.botStopped')}
    </StatusPill>
  );
};

/** The broadcaster's page about their channel's bot: which account it is, its state, and changing it. */
export const BotPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { bot } = channel;
  return (
    <>
      <PageHeader title={t('bot.title')} description={t('bot.description')} actions={<GuideLink page="channel" section="bot" />} />
      <Stack>
        <Card aria-labelledby="bot-account-title">
          <CardHeader id="bot-account-title" title={t('bot.account.title')} icon={<Bot aria-hidden />} />
          {bot ? (
            <dl className="m-0 grid gap-3 sm:grid-cols-3">
              <Detail label={t('bot.account.login')}>
                <Avatar name={bot} className="size-7 text-xs" />
                <span className="truncate font-semibold text-fg">{bot}</span>
                <Badge>{bot === channel.name ? t('bot.account.own') : t('bot.account.separate')}</Badge>
              </Detail>
              <Detail label={t('bot.account.state')}>
                <StatusPill on={channel.ready}>
                  {channel.ready ? t('bot.account.ready') : channel.broadcasterConnected ? t('bot.account.needsLogin') : t('bot.account.waitingChannel')}
                </StatusPill>
              </Detail>
              <Detail label={t('bot.account.running')}>
                <RunningState channelId={channel.id} />
              </Detail>
            </dl>
          ) : (
            <p className="m-0 text-sm text-fg-muted">{t('bot.account.none')}</p>
          )}
        </Card>
        <Card aria-labelledby="bot-change-title">
          <CardHeader
            id="bot-change-title"
            title={bot ? t('bot.change.title') : t('bot.change.firstTitle')}
            description={bot ? t('bot.change.description') : t('bot.change.firstDescription')}
            icon={<RefreshCw aria-hidden />}
          />
          <LoginErrorNotice />
          {bot && <p className="m-0 text-sm text-fg-muted">{t('bot.change.restart')}</p>}
          <BotLoginForm key={bot ?? ''} channel={channel} returnTo={`/channels/${channel.id}/bot`} />
        </Card>
      </Stack>
    </>
  );
};
