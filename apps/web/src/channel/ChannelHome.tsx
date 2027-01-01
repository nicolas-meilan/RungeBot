import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Activity as ActivityIcon, ChevronRight, Send, Star, TriangleAlert, Wrench } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { channelStatusSchema } from '@runge-bot/contracts/channels';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { apiRequest, isApiError } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';
import { usePanelEvents } from '../events/panelEvents';
import i18n from '../i18n';
import { BotLoginForm } from '../setup/BotLoginForm';
import { LoginErrorNotice } from '../setup/LoginErrorNotice';
import { Badge, StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Input } from '../ui/form';
import { EmptyState, PageHeader } from '../ui/layout';
import { Alert, errorMessage, Success } from '../ui/messages';
import { Skeleton } from '../ui/Skeleton';
import { TwitchLoginAction } from '../session/TwitchLoginAction';
import { BotStatusPill } from './BotStatusPill';
import { ChannelIdeas } from './ChannelIdeas';
import { useCurrentChannel } from './currentChannel';
import { StreamSummaryNotice } from './StreamSummary';
import { FirstRunPack } from './FirstRunPack';
import { ReadyLine } from './ReadyLine';
import { GuideLink, RecipeLink } from '../docs/GuideLink';
import { trackPanelEvent } from '../telemetry/telemetryClient';

/** Whether the bot is in the chat and whether the stream is live, under the page's title. */
const StatusPills = ({ channel }: { channel: PanelChannel }) => {
  const { t } = useTranslation();
  const status = useQuery({
    queryKey: channelResourceKey(channel.id, 'status'),
    queryFn: () => apiRequest(`/api/channels/${channel.id}/status`, channelStatusSchema),
  });
  if (status.isPending) return <Skeleton className="h-6 w-48 rounded-full" />;
  if (!status.data) return null;
  return (
    <>
      {channel.bot ? <BotStatusPill status={status.data} /> : <Badge tone="warn">{t('home.status.noBot')}</Badge>}
      <StatusPill on={status.data.online}>{status.data.online ? t('home.status.live') : t('home.status.offline')}</StatusPill>
    </>
  );
};

/** A line on top of the home about the bot's account: missing (a warning), or the broadcaster's own (a recommendation). */
const BotAccountNotice = ({ channel }: { channel: PanelChannel }) => {
  const { t } = useTranslation();
  const toBot = { to: '/channels/$channelId/bot', params: { channelId: channel.id } } as const;
  if (!channel.bot) {
    return (
      <section aria-label={t('home.noBot.title')} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3">
        <TriangleAlert className="size-5 shrink-0 text-warn" aria-hidden />
        <p className="m-0 min-w-0 flex-[1_1_16rem] text-sm text-fg-soft"><strong className="text-warn">{t('home.noBot.title')}</strong> {t('home.noBot.text')}</p>
        <Button asChild size="sm" className="border-0 bg-warn text-bg hover:bg-warn/85 hover:text-bg"><Link {...toBot} onClick={() => trackPanelEvent('bot_notice_clicked', { state: 'no_bot' })}>{t('home.noBot.action')}<ChevronRight aria-hidden /></Link></Button>
      </section>
    );
  }
  if (channel.bot !== channel.name || !channel.ready) return null;
  return (
    <section aria-label={t('home.ownBot.action')} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-accent/35 bg-accent-soft px-4 py-3">
      <Star className="size-5 shrink-0 text-accent" aria-hidden />
      <p className="m-0 min-w-0 flex-[1_1_16rem] text-sm text-fg-soft">
        <Trans i18nKey="home.ownBot.text" values={{ channel: channel.name }} components={{ strong: <strong className="text-fg" /> }} />
      </p>
      <Button asChild size="sm" variant="primary"><Link {...toBot} onClick={() => trackPanelEvent('bot_notice_clicked', { state: 'own_bot' })}>{t('home.ownBot.action')}</Link></Button>
    </section>
  );
};

/** One line to write in the chat as the bot, above the activity so it never scrolls away. */
const SendMessage = ({ channelId, channelName }: { channelId: string; channelName: string }) => {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const send = useMutation({
    mutationFn: (message: string) => apiRequest(`/api/channels/${channelId}/messages`, undefined, {
      method: 'POST', body: { text: message },
    }),
    onSuccess: () => setText(''),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim()) send.mutate(text.trim());
  };

  return (
    <Card aria-labelledby="say-title" className="gap-3 sm:py-4">
      <form className="flex flex-wrap items-center gap-x-4 gap-y-2" onSubmit={submit}>
        <h2 id="say-title" className="m-0 text-sm font-semibold whitespace-nowrap text-fg">{t('home.say.title')}</h2>
        <div className="flex min-w-0 flex-[1_1_18rem] gap-2">
          <Input
            id="message"
            aria-label={t('home.say.label', { channel: channelName })}
            placeholder={t('home.say.label', { channel: channelName })}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (!send.isIdle) send.reset();
            }}
            maxLength={500}
            required
          />
          <Button type="submit" variant="secondary" disabled={send.isPending || !text.trim()}>
            <Send aria-hidden />
            {t('home.say.send')}
          </Button>
        </div>
      </form>
      {send.isError && <Alert>{isApiError(send.error, 503) ? t('home.say.botNotRunning') : errorMessage(send.error)}</Alert>}
      {send.isSuccess && <Success>{t('home.say.sent')}</Success>}
    </Card>
  );
};

/** What the bot runs, as it happens: it takes the rest of the window. */
const ActivityCard = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const { activity } = usePanelEvents();
  const items = activity.filter((item) => item.channelId === channelId);
  return (
    <Card aria-labelledby="activity-title" className="min-h-[18rem] flex-1">
      <CardHeader
        id="activity-title"
        title={t('home.activity.title')}
        icon={<ActivityIcon aria-hidden />}
        description={t('home.activity.description')}
      />
      {items.length === 0 ? (
        <EmptyState icon={<ActivityIcon />} title={t('home.activity.waiting')}>{t('home.activity.empty')}</EmptyState>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-labelledby="activity-title">
          {items.map((item) => (
            <li key={item.id} className="grid grid-cols-[auto_1fr_auto] items-start gap-x-3 gap-y-1 rounded-xl border border-line bg-bg/50 px-4 py-3">
              <Badge tone={item.source === 'event' ? 'warn' : 'accent'} className="mt-0.5 font-mono text-xs">{item.command ?? (item.source === 'event' ? t('home.activity.event') : t('home.activity.command'))}</Badge>
              <span className="min-w-0 text-sm [overflow-wrap:anywhere] text-fg-soft">
                {item.response || <span className="text-fg-muted italic">{t('home.activity.noResponse')}</span>}
              </span>
              <time className="text-xs whitespace-nowrap text-fg-muted tabular-nums" dateTime={item.at.toISOString()}>{item.at.toLocaleTimeString(i18n.language)}</time>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
};

/**
 * A channel with a bot that cannot run: its broadcaster logs in their own account first when its tokens are
 * missing, then the bot logs in again. (A channel without a bot is sent to the bot's page by BotAccountNotice.)
 */
const FinishSetupCard = ({ channel }: { channel: PanelChannel }) => {
  const { t } = useTranslation();
  const returnTo = `/channels/${channel.id}`;
  return (
    <Card aria-labelledby="finish-setup-title" className="border-warn/30">
      <CardHeader
        id="finish-setup-title"
        title={t('home.finish.title')}
        icon={<Wrench aria-hidden />}
        description={channel.broadcasterConnected ? t('home.finish.description') : t('home.finish.connectDescription', { channel: channel.name })}
      />
      <div className="flex flex-col gap-4">
        <LoginErrorNotice />
        {channel.broadcasterConnected ? (
          <BotLoginForm channel={channel} returnTo={returnTo} />
        ) : (
          <div>
            <TwitchLoginAction target={{ kind: 'account', role: 'broadcaster', username: channel.name, returnTo }}>
              {t('setup.connectButton')}
            </TwitchLoginAction>
          </div>
        )}
      </div>
    </Card>
  );
};

/** The channel's page: how the bot is, what to add next, a message as the bot, and what the bot runs live. */
export const ChannelHome = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const broadcaster = channel.access === 'broadcaster';
  return (
    <>
      <PageHeader
        title={channel.name}
        description={broadcaster ? t('home.broadcaster') : t('home.moderator')}
        status={<StatusPills channel={channel} />}
        actions={<><GuideLink page={broadcaster ? 'channel' : 'start'} /><RecipeLink group="basics" /></>}
      />
      <div className="flex flex-1 flex-col gap-5">
        {broadcaster && <BotAccountNotice channel={channel} />}
        {broadcaster && channel.bot && !channel.ready && <FinishSetupCard channel={channel} />}
        {broadcaster && <ReadyLine key={`ready-${channel.id}`} channel={channel} />}
        {broadcaster && <FirstRunPack key={`pack-${channel.id}`} channel={channel} />}
        {broadcaster && <StreamSummaryNotice channelId={channel.id} />}
        <ChannelIdeas key={`ideas-${channel.id}`} channel={channel} />
        <SendMessage channelId={channel.id} channelName={channel.name} />
        <ActivityCard channelId={channel.id} />
      </div>
    </>
  );
};
