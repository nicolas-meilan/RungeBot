import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useId, useState, type FormEvent } from 'react';
import type { Event } from '@twitch-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { EVENT_LABELS, eventLabel, eventListSchema, isEventSource, type EventSource } from './events';

const BackToEvents = ({ channelId }: { channelId: number }) => (
  <Link className={styles.back} to="/channels/$channelId/events" params={{ channelId: String(channelId) }}>← Events</Link>
);

/** The action of one event; without `eventKey`, a new channel point reward (its title is the key). */
const EventForm = ({ channelId, sourceType, eventKey, event }: {
  channelId: number; sourceType: EventSource; eventKey?: string; event?: Event;
}) => {
  const id = useId();
  const navigate = useNavigate();
  const save = useChannelWrite(channelId, 'events');
  const [reward, setReward] = useState('');
  const [action, setAction] = useState(event?.action ?? '');
  const [description, setDescription] = useState(event?.description ?? '');

  const submit = (formEvent: FormEvent) => {
    formEvent.preventDefault();
    save.mutate(
      { path: channelPath(channelId, 'events', sourceType, eventKey ?? reward.trim()), method: 'PUT', body: { action, description } },
      { onSuccess: () => void navigate({ to: '/channels/$channelId/events', params: { channelId: String(channelId) } }) },
    );
  };

  return (
    <form className={`${ui.card} ${styles.form}`} onSubmit={submit} aria-label="Event">
      {eventKey === undefined && (
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-reward`}>Reward title</label>
          <input id={`${id}-reward`} className={ui.input} value={reward} onChange={(change) => setReward(change.target.value)} required />
          <span className={ui.hint}>The exact title of the channel point reward (case does not matter).</span>
        </div>
      )}
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-action`}>Action</label>
        <textarea id={`${id}-action`} className={ui.textarea} value={action} onChange={(change) => setAction(change.target.value)} required />
        <span className={ui.hint}>A template, an endpoint, or a command call. The event payload is in {'{DATA...}'}.</span>
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-description`}>Description</label>
        <input id={`${id}-description`} className={ui.input} value={description} onChange={(change) => setDescription(change.target.value)} />
      </div>
      <ErrorMessage error={save.error} />
      <div className={styles.actions}>
        <button type="submit" className={ui.primary} disabled={save.isPending}>Save</button>
      </div>
    </form>
  );
};

export const NewRewardEventPage = () => {
  const channel = useCurrentChannel();
  return (
    <>
      <BackToEvents channelId={channel.id} />
      <header className={styles.header}><h1 className={styles.title}>New reward action</h1></header>
      <EventForm channelId={channel.id} sourceType="powerup" />
    </>
  );
};

export const EditEventPage = () => {
  const channel = useCurrentChannel();
  const { sourceType, eventKey } = useParams({ from: '/channels/$channelId/events/$sourceType/$eventKey' });
  const events = useChannelQuery(channel.id, 'events', channelPath(channel.id, 'events'), eventListSchema);
  if (!isEventSource(sourceType)) {
    return (
      <>
        <BackToEvents channelId={channel.id} />
        <p role="alert" className={ui.error}>There is no event source {sourceType}.</p>
      </>
    );
  }
  const event = events.data?.find((each) => each.sourceType === sourceType && each.eventKey === eventKey.toLowerCase());
  const when = sourceType === 'eventsub' ? EVENT_LABELS[eventKey as keyof typeof EVENT_LABELS]?.when : 'When someone redeems this reward.';
  return (
    <>
      <BackToEvents channelId={channel.id} />
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{eventLabel(sourceType, eventKey)}</h1>
          {when && <p className={ui.muted}>{when}</p>}
        </div>
      </header>
      {events.isPending && <Loading />}
      <ErrorMessage error={events.error} />
      {events.data && <EventForm channelId={channel.id} sourceType={sourceType} eventKey={eventKey} event={event} />}
    </>
  );
};
