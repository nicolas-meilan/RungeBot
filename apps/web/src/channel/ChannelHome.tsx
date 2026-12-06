import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { channelStatusSchema } from '@twitch-bot/contracts/channels';
import type { PanelChannel } from '@twitch-bot/contracts/session';
import { apiRequest, isApiError } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';
import { usePanelEvents, type Activity } from '../events/panelEvents';
import { ErrorMessage, errorMessage, Loading } from '../ui/messages';
import { BotLoginForm } from '../setup/BotLoginForm';
import { LoginErrorNotice } from '../setup/SetupPage';
import ui from '../ui/ui.module.css';
import styles from './ChannelHome.module.css';
import { useCurrentChannel } from './currentChannel';

const BOT_NOT_RUNNING = 'The bot is not running this channel, so it cannot send messages. Start the bot and try again.';

const StatusCard = ({ channelId }: { channelId: number }) => {
  const status = useQuery({
    queryKey: channelResourceKey(channelId, 'status'),
    queryFn: () => apiRequest(`/api/channels/${channelId}/status`, channelStatusSchema),
  });
  return (
    <section className={ui.card} aria-labelledby="status-title">
      <h2 id="status-title" className={ui.cardTitle}>Status</h2>
      {status.isPending && <Loading />}
      <ErrorMessage error={status.error} />
      {status.data && (
        <dl className={styles.statusList}>
          <dt>Bot</dt>
          <dd><span className={status.data.running ? ui.pillOk : ui.pill}>{status.data.running ? 'Bot running' : 'Bot stopped'}</span></dd>
          <dt>Stream</dt>
          <dd><span className={status.data.online ? ui.pillOk : ui.pill}>{status.data.online ? 'Stream live' : 'Stream offline'}</span></dd>
        </dl>
      )}
    </section>
  );
};

const SendMessageCard = ({ channelId, channelName }: { channelId: number; channelName: string }) => {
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
    <section className={ui.card} aria-labelledby="say-title">
      <h2 id="say-title" className={ui.cardTitle}>Send a message</h2>
      <form className={styles.form} onSubmit={submit}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="message">Message to #{channelName}, as the bot</label>
          <input
            id="message"
            className={ui.input}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (!send.isIdle) send.reset();
            }}
            maxLength={500}
            required
          />
        </div>
        {send.isError && (
          <p role="alert" className={ui.error}>{isApiError(send.error, 503) ? BOT_NOT_RUNNING : errorMessage(send.error)}</p>
        )}
        {send.isSuccess && <p role="status" className={ui.success}>Sent.</p>}
        <button type="submit" className={ui.primary} disabled={send.isPending || !text.trim()}>Send</button>
      </form>
    </section>
  );
};

const activityLabel = (item: Activity): string => item.command ?? (item.source === 'event' ? 'Event' : 'Command');

const ActivityCard = ({ channelId }: { channelId: number }) => {
  const { activity } = usePanelEvents();
  const items = activity.filter((item) => item.channelId === channelId);
  return (
    <section className={`${ui.card} ${styles.wide}`} aria-labelledby="activity-title">
      <h2 id="activity-title" className={ui.cardTitle}>Live activity</h2>
      {items.length === 0 ? (
        <p className={ui.muted}>Nothing yet. Commands and events the bot runs show up here while this page is open.</p>
      ) : (
        <ol className={styles.feed} aria-labelledby="activity-title">
          {items.map((item) => (
            <li key={item.id} className={styles.item}>
              <span className={styles.command}>{activityLabel(item)}</span>
              <span className={styles.response}>{item.response || <span className={ui.muted}>No response</span>}</span>
              <time className={styles.time} dateTime={item.at.toISOString()}>{item.at.toLocaleTimeString()}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};

/** A channel without a bot that can run it: its broadcaster logs one in. */
const FinishSetupCard = ({ channel }: { channel: PanelChannel }) => (
  <section className={`${ui.card} ${styles.wide}`} aria-labelledby="finish-setup-title">
    <h2 id="finish-setup-title" className={ui.cardTitle}>Finish setup</h2>
    <div className={styles.form}>
      <LoginErrorNotice />
      <BotLoginForm channel={channel} returnTo={`/channels/${channel.id}`} />
    </div>
  </section>
);

/** The channel's page: the bot and the stream, a message as the bot, and what the bot runs live. */
export const ChannelHome = () => {
  const channel = useCurrentChannel();
  return (
    <>
      <h1 className={styles.title}>{channel.name}</h1>
      <div className={styles.grid}>
        {channel.access === 'broadcaster' && !channel.ready && <FinishSetupCard channel={channel} />}
        <StatusCard channelId={channel.id} />
        <SendMessageCard channelId={channel.id} channelName={channel.name} />
        <ActivityCard channelId={channel.id} />
      </div>
    </>
  );
};
