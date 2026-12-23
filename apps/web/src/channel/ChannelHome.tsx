import { useMutation, useQuery } from '@tanstack/react-query';
import { Activity as ActivityIcon, Bot, MessageSquare, Radio, Send, Wrench } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { channelStatusSchema } from '@runge-bot/contracts/channels';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { apiRequest, isApiError } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';
import { usePanelEvents } from '../events/panelEvents';
import i18n from '../i18n';
import { BotLoginForm } from '../setup/BotLoginForm';
import { getAccountLoginUrl } from '../setup/setup';
import { LoginErrorNotice } from '../setup/LoginErrorNotice';
import { Badge, StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { cn } from '../ui/cn';
import { Field, Input } from '../ui/form';
import { EmptyState, PageHeader } from '../ui/layout';
import { Alert, ErrorMessage, errorMessage, Success } from '../ui/messages';
import { Skeleton } from '../ui/Skeleton';
import { TwitchLoginLink } from '../ui/TwitchButton';
import { BotStatusPill } from './BotStatusPill';
import { useCurrentChannel } from './currentChannel';
import { GuideLink, RecipeLink } from '../docs/GuideLink';
import { StarterPackEntry } from './StarterPack';

const StatusTile = ({ icon, label, children, on }: { icon: ReactNode; label: string; children: ReactNode; on: boolean }) => (
  <div className="flex items-center gap-4 rounded-xl border border-line bg-bg/50 p-4">
    <span
      className={cn('grid size-11 shrink-0 place-items-center rounded-xl [&_svg]:size-5', on ? 'bg-ok-soft text-ok' : 'bg-active text-fg-muted')}
      aria-hidden
    >
      {icon}
    </span>
    <dl className="m-0 flex min-w-0 flex-col gap-1">
      <dt className="text-xs font-medium tracking-wide text-fg-muted uppercase">{label}</dt>
      <dd className="m-0">{children}</dd>
    </dl>
  </div>
);

const StatusCard = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const status = useQuery({
    queryKey: channelResourceKey(channelId, 'status'),
    queryFn: () => apiRequest(`/api/channels/${channelId}/status`, channelStatusSchema),
  });
  return (
    <Card aria-labelledby="status-title">
      <CardHeader id="status-title" title={t('home.status.title')} icon={<Radio aria-hidden />} />
      {status.isPending && (
        <div role="status" aria-label={t('common.loading')} className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-[78px] rounded-xl" />
          <Skeleton className="h-[78px] rounded-xl" />
        </div>
      )}
      <ErrorMessage error={status.error} />
      {status.data && (
        <div className="grid gap-3 xl:grid-cols-2">
          <StatusTile icon={<Bot />} label={t('home.status.bot')} on={status.data.running}>
            <BotStatusPill status={status.data} />
          </StatusTile>
          <StatusTile icon={<Radio />} label={t('home.status.stream')} on={status.data.online}>
            <StatusPill on={status.data.online}>{status.data.online ? t('home.status.live') : t('home.status.offline')}</StatusPill>
          </StatusTile>
        </div>
      )}
    </Card>
  );
};

const SendMessageCard = ({ channelId, channelName }: { channelId: string; channelName: string }) => {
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
    <Card aria-labelledby="say-title">
      <CardHeader id="say-title" title={t('home.say.title')} icon={<MessageSquare aria-hidden />} />
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <Field label={t('home.say.label', { channel: channelName })} htmlFor="message">
          <div className="flex gap-2">
            <Input
              id="message"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                if (!send.isIdle) send.reset();
              }}
              maxLength={500}
              required
            />
            <Button type="submit" variant="primary" disabled={send.isPending || !text.trim()}>
              <Send aria-hidden />
              {t('home.say.send')}
            </Button>
          </div>
        </Field>
        {send.isError && <Alert>{isApiError(send.error, 503) ? t('home.say.botNotRunning') : errorMessage(send.error)}</Alert>}
        {send.isSuccess && <Success>{t('home.say.sent')}</Success>}
      </form>
    </Card>
  );
};

const ActivityCard = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const { activity } = usePanelEvents();
  const items = activity.filter((item) => item.channelId === channelId);
  return (
    <Card aria-labelledby="activity-title" className="lg:col-span-2">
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
 * A channel the bot cannot run: its broadcaster logs in their own account first when its tokens are
 * missing, then the bot.
 */
const FinishSetupCard = ({ channel }: { channel: PanelChannel }) => {
  const { t } = useTranslation();
  const returnTo = `/channels/${channel.id}`;
  return (
  <Card aria-labelledby="finish-setup-title" className="border-warn/30 xl:col-span-2">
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
          <TwitchLoginLink href={getAccountLoginUrl({ role: 'broadcaster', username: channel.name, returnTo })}>
            {t('setup.connectButton')}
          </TwitchLoginLink>
        </div>
      )}
    </div>
  </Card>
  );
};

/** The channel's page: the bot and the stream, a message as the bot, and what the bot runs live. */
export const ChannelHome = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  return (
    <>
      <PageHeader
        title={channel.name}
        description={channel.access === 'moderator' ? t('home.moderator') : t('home.broadcaster')}
        actions={<><GuideLink page={channel.access === 'moderator' ? 'start' : 'channel'} /><RecipeLink group="basics" /></>}
      />
      <div className="mb-5 flex flex-col gap-3"><StarterPackEntry key={channel.id} /></div>
      <div className="grid gap-5 xl:grid-cols-2">
        {channel.access === 'broadcaster' && !channel.ready && <FinishSetupCard channel={channel} />}
        <StatusCard channelId={channel.id} />
        <SendMessageCard channelId={channel.id} channelName={channel.name} />
        <ActivityCard channelId={channel.id} />
      </div>
    </>
  );
};
