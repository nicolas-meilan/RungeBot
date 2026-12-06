import { Link } from '@tanstack/react-router';
import { EVENTSUB_EVENT_KEYS, type Event } from '@twitch-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { EVENT_LABELS, eventLabel, eventListSchema, type EventSource } from './events';

const EventActions = ({ channelId, sourceType, eventKey, event }: {
  channelId: number; sourceType: EventSource; eventKey: string; event?: Event;
}) => {
  const remove = useChannelWrite(channelId, 'events');
  const label = eventLabel(sourceType, eventKey);
  return (
    <>
      <div className={styles.cellActions}>
        <Link
          className={ui.button}
          to="/channels/$channelId/events/$sourceType/$eventKey"
          params={{ channelId: String(channelId), sourceType, eventKey }}
          aria-label={`${event ? 'Edit' : 'Set up'} ${label}`}
        >
          {event ? 'Edit' : 'Set up'}
        </Link>
        {event && (
          <ConfirmButton
            label={`Delete ${label}`}
            question={`Delete the action of ${label}?`}
            pending={remove.isPending}
            onConfirm={() => remove.mutate({ path: channelPath(channelId, 'events', sourceType, eventKey), method: 'DELETE' })}
          />
        )}
      </div>
      <ErrorMessage error={remove.error} />
    </>
  );
};

const ActionCell = ({ event }: { event?: Event }) => (
  <td className={styles.template}>{event ? event.action : <span className={ui.muted}>Not set</span>}</td>
);

/** The actions of the channel's Twitch events and channel point rewards. */
export const EventsPage = () => {
  const channel = useCurrentChannel();
  const events = useChannelQuery(channel.id, 'events', channelPath(channel.id, 'events'), eventListSchema);
  const find = (sourceType: EventSource, eventKey: string) => events.data?.find((event) => (
    event.sourceType === sourceType && event.eventKey === eventKey
  ));
  const rewards = (events.data ?? []).filter((event) => event.sourceType === 'powerup');

  return (
    <>
      <header className={styles.header}>
        <h1 className={styles.title}>Events</h1>
        <Link className={ui.primary} to="/channels/$channelId/events/new" params={{ channelId: String(channel.id) }}>New reward action</Link>
      </header>
      {events.isPending && <Loading />}
      <ErrorMessage error={events.error} />
      {events.data && (
        <div className={styles.stack}>
          <section className={ui.card} aria-labelledby="twitch-events-title">
            <h2 id="twitch-events-title" className={ui.cardTitle}>Twitch events</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Event</th><th>When</th><th>Action</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
                <tbody>
                  {EVENTSUB_EVENT_KEYS.map((eventKey) => (
                    <tr key={eventKey}>
                      <td className={styles.name}>{EVENT_LABELS[eventKey].label}</td>
                      <td>{EVENT_LABELS[eventKey].when}</td>
                      <ActionCell event={find('eventsub', eventKey)} />
                      <td><EventActions channelId={channel.id} sourceType="eventsub" eventKey={eventKey} event={find('eventsub', eventKey)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className={ui.card} aria-labelledby="rewards-title">
            <h2 id="rewards-title" className={ui.cardTitle}>Channel point rewards</h2>
            {rewards.length === 0 ? (
              <p className={ui.muted}>No reward has its own action. Add one with the exact title of the reward.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th>Reward</th><th>Action</th><th>Description</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
                  <tbody>
                    {rewards.map((event) => (
                      <tr key={event.eventKey}>
                        <td className={styles.name}>{event.eventKey}</td>
                        <ActionCell event={event} />
                        <td>{event.description || <span className={ui.muted}>—</span>}</td>
                        <td><EventActions channelId={channel.id} sourceType="powerup" eventKey={event.eventKey} event={event} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
};
