import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Pause, Play, RefreshCw, Unplug } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { channelStatusSchema } from '@runge-bot/contracts/channels';
import { apiRequest } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';
import { BotLoginForm } from '../setup/BotLoginForm';
import { LoginErrorNotice } from '../setup/SetupPage';
import { useDisconnectAccount } from '../session/session';
import { Badge, StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Avatar, PageHeader, Stack } from '../ui/layout';
import { Alert, ErrorMessage } from '../ui/messages';
import { Skeleton } from '../ui/Skeleton';
import { BotStatusPill } from './BotStatusPill';
import { useCurrentChannel } from './currentChannel';
import { GuideLink } from '../docs/GuideLink';

const Detail = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-line bg-bg/50 p-4">
    <dt className="text-xs font-medium tracking-wide text-fg-muted uppercase">{label}</dt>
    <dd className="m-0 flex min-w-0 flex-wrap items-center gap-2">{children}</dd>
  </div>
);

/** The bot's status in the channel: the same the channel's home reads (panel events keep it current). */
const useChannelStatus = (channelId: string) => useQuery({
  queryKey: channelResourceKey(channelId, 'status'),
  queryFn: () => apiRequest(`/api/channels/${channelId}/status`, channelStatusSchema),
});

/** Whether the bot is in the chat now. */
const RunningState = ({ channelId }: { channelId: string }) => {
  const status = useChannelStatus(channelId);
  if (status.isPending) return <Skeleton className="h-6 w-28" />;
  if (status.isError) return <ErrorMessage error={status.error} />;
  return <BotStatusPill status={status.data} />;
};

/** Pausing the bot: it leaves the chat and stops receiving events until it is resumed. */
const PauseCard = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const status = useChannelStatus(channelId);
  const change = useMutation({
    mutationFn: (action: 'pause' | 'resume') => apiRequest(`/api/channels/${channelId}/status/${action}`, channelStatusSchema, { method: 'POST' }),
    onSuccess: (next) => queryClient.setQueryData(channelResourceKey(channelId, 'status'), next),
  });
  const paused = status.data?.paused ?? null;
  return (
    <Card aria-labelledby="bot-pause-title">
      <CardHeader id="bot-pause-title" title={t('bot.pause.title')} description={t('bot.pause.description')} icon={paused ? <Play aria-hidden /> : <Pause aria-hidden />} />
      {paused === 'inactive' && <Alert>{t('bot.pause.inactive')}</Alert>}
      {paused === 'manual' && <p className="m-0 text-sm text-fg-muted">{t('bot.pause.manual')}</p>}
      {status.isError && <ErrorMessage error={status.error} />}
      {change.isError && <ErrorMessage error={change.error} />}
      <div>
        <Button
          variant={paused ? 'primary' : 'secondary'}
          disabled={!status.data || change.isPending}
          onClick={() => change.mutate(paused ? 'resume' : 'pause')}
        >
          {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          {paused ? t('bot.pause.resume') : t('bot.pause.pause')}
        </Button>
      </div>
    </Card>
  );
};

/** Disconnecting the account from RungeBot: the bot leaves its channels until it logs in again. */
const DisconnectCard = () => {
  const { t } = useTranslation();
  const disconnect = useDisconnectAccount();
  return (
    <Card aria-labelledby="account-disconnect-title">
      <CardHeader id="account-disconnect-title" title={t('bot.disconnect.title')} description={t('bot.disconnect.description')} icon={<Unplug aria-hidden />} />
      {disconnect.isError && <ErrorMessage error={disconnect.error} />}
      <div>
        <Dialog.Root>
          <Dialog.Trigger asChild>
            <Button variant="danger" disabled={disconnect.isPending}>
              <Unplug aria-hidden />
              {t('bot.disconnect.action')}
            </Button>
          </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
          <Dialog.Content
            role="alertdialog"
            aria-describedby="account-disconnect-confirmation"
            className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none"
          >
            <Dialog.Title className="m-0 text-lg font-semibold text-fg">{t('bot.disconnect.confirmationTitle')}</Dialog.Title>
            <Dialog.Description id="account-disconnect-confirmation" className="mt-2 mb-0 text-sm text-fg-muted">
              {t('bot.disconnect.confirmationText')}
            </Dialog.Description>
            <div className="mt-6 flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button variant="secondary">{t('common.cancel')}</Button>
              </Dialog.Close>
              <Dialog.Close asChild>
                <Button variant="dangerSolid" onClick={() => disconnect.mutate()} disabled={disconnect.isPending}>
                  {t('bot.disconnect.confirm')}
                </Button>
              </Dialog.Close>
            </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </Card>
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
        {bot && <PauseCard channelId={channel.id} />}
        <DisconnectCard />
      </Stack>
    </>
  );
};
