import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, ExternalLink, Pause, Play, RefreshCw, UserRound, UsersRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { channelStatusSchema } from '@runge-bot/contracts/channels';
import { apiRequest } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';
import { BotLoginForm } from '../setup/BotLoginForm';
import { LoginErrorNotice } from '../setup/LoginErrorNotice';
import { Badge, StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Avatar, PageHeader, Stack } from '../ui/layout';
import { Alert, ErrorMessage } from '../ui/messages';
import { Skeleton } from '../ui/Skeleton';
import { TwitchLoginAction } from '../session/TwitchLoginAction';
import { BotStatusPill } from './BotStatusPill';
import { useCurrentChannel } from './currentChannel';
import { GuideLink } from '../docs/GuideLink';
import { trackPanelEvent } from '../telemetry/telemetryClient';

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

/** Twitch's page to create an account. */
const TWITCH_SIGNUP_URL = 'https://www.twitch.tv/signup';

/** A channel without a bot: the broadcaster's own account becomes it with one login that adds the chat permissions. */
const OwnAccountCard = ({ channel, returnTo }: { channel: PanelChannel; returnTo: string }) => {
  const { t } = useTranslation();
  return (
    <Card aria-labelledby="bot-own-title">
      <CardHeader id="bot-own-title" title={t('bot.own.title')} description={t('bot.own.description', { channel: channel.name })} icon={<UserRound aria-hidden />} />
      <div>
        <TwitchLoginAction
          target={{ kind: 'account', role: 'bot', username: channel.name, channel: channel.name, returnTo }}
          onStart={() => trackPanelEvent('bot_own_account_chosen')}
        >
          {t('bot.own.button')}
        </TwitchLoginAction>
      </div>
      <p className="m-0 mt-auto text-sm text-fg-muted">{t('bot.own.note')}</p>
    </Card>
  );
};

const Step = ({ number, title, children }: { number: number; title: string; children: ReactNode }) => (
  <li className="flex gap-3.5">
    <span className="grid size-7 shrink-0 place-items-center rounded-full border border-line-strong text-sm font-bold text-accent" aria-hidden>{number}</span>
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <h3 className="m-0 text-sm font-semibold text-fg">{title}</h3>
      {children}
    </div>
  </li>
);

/** A separate account for the bot, in steps: create it, make it a moderator, and log in with it. */
const OtherAccountCard = ({ channel, returnTo }: { channel: PanelChannel; returnTo: string }) => {
  const { t } = useTranslation();
  const example = `${channel.name}_bot`;
  return (
    <Card aria-labelledby="bot-other-title">
      <CardHeader
        id="bot-other-title"
        title={channel.bot ? t('bot.other.ownTitle') : t('bot.other.title')}
        description={t('bot.other.description')}
        icon={<UsersRound aria-hidden />}
      />
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        <Step number={1} title={t('bot.other.createTitle')}>
          <p className="m-0 text-sm text-fg-muted">
            <Trans i18nKey="bot.other.createText" values={{ example }} components={{ strong: <strong className="text-fg-soft" /> }} />{' '}
            <a href={TWITCH_SIGNUP_URL} target="_blank" rel="noreferrer" onClick={() => trackPanelEvent('bot_signup_opened')} className="inline-flex items-center gap-1 text-accent">{t('bot.other.createLink')}<ExternalLink className="size-3.5" aria-hidden /></a>
          </p>
        </Step>
        <Step number={2} title={t('bot.other.modTitle')}>
          <p className="m-0 text-sm text-fg-muted">
            <Trans i18nKey="bot.other.modText" values={{ example }} components={{ code: <code className="rounded bg-bg px-1.5 py-0.5 font-mono text-xs text-fg-soft" /> }} />
          </p>
        </Step>
        <Step number={3} title={t('bot.other.loginTitle')}>
          <p className="m-0 text-sm text-fg-muted">{t('bot.other.loginText')}</p>
          <BotLoginForm channel={channel} returnTo={returnTo} separate />
        </Step>
      </ol>
      {channel.bot && <p className="m-0 text-sm text-fg-muted">{t('bot.change.restart')}</p>}
    </Card>
  );
};

/** The broadcaster's page about their channel's bot: which account it is, its state, and changing it. */
export const BotPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { bot } = channel;
  const returnTo = `/channels/${channel.id}/bot`;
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
            <dl className="m-0 grid gap-3 sm:grid-cols-3">
              <Detail label={t('bot.account.login')}><span className="text-fg-muted">{t('bot.account.nobody')}</span></Detail>
              <Detail label={t('bot.account.status')}><Badge tone="warn">{t('home.status.noBot')}</Badge></Detail>
            </dl>
          )}
        </Card>
        <LoginErrorNotice />
        {!bot && (
          <div className="grid items-stretch gap-5 lg:grid-cols-2">
            <OwnAccountCard channel={channel} returnTo={returnTo} />
            <OtherAccountCard channel={channel} returnTo={returnTo} />
          </div>
        )}
        {/* A separate bot, or one that has to log in again, can be changed or renewed here. */}
        {bot && (bot !== channel.name || !channel.ready) && (
          <Card aria-labelledby="bot-change-title">
            <CardHeader id="bot-change-title" title={t('bot.change.title')} description={t('bot.change.description')} icon={<RefreshCw aria-hidden />} />
            <p className="m-0 text-sm text-fg-muted">{t('bot.change.restart')}</p>
            <BotLoginForm key={bot} channel={channel} returnTo={returnTo} />
          </Card>
        )}
        {bot === channel.name && <OtherAccountCard channel={channel} returnTo={returnTo} />}
        {bot && <PauseCard channelId={channel.id} />}
      </Stack>
    </>
  );
};
