import { Link } from '@tanstack/react-router';
import { z } from 'zod';
import { timerSchema, type Timer } from '@twitch-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';

export const timerListSchema = z.array(timerSchema);

export const everyLabel = (minutes: number): string => (minutes === 1 ? 'Every minute' : `Every ${minutes} minutes`);

const TimerRow = ({ channelId, timer }: { channelId: number; timer: Timer }) => {
  const remove = useChannelWrite(channelId, 'timers');
  return (
    <tr>
      <td className={styles.name}>{timer.name}</td>
      <td>{everyLabel(timer.intervalMinutes)}</td>
      <td className={styles.template}>{timer.action}</td>
      <td>{timer.description || <span className={ui.muted}>—</span>}</td>
      <td>
        <div className={styles.cellActions}>
          <Link
            className={ui.button}
            to="/channels/$channelId/timers/$name"
            params={{ channelId: String(channelId), name: timer.name }}
            aria-label={`Edit ${timer.name}`}
          >
            Edit
          </Link>
          <ConfirmButton
            label={`Delete ${timer.name}`}
            question={`Delete ${timer.name}?`}
            pending={remove.isPending}
            onConfirm={() => remove.mutate({ path: channelPath(channelId, 'timers', timer.name), method: 'DELETE' })}
          />
        </div>
        <ErrorMessage error={remove.error} />
      </td>
    </tr>
  );
};

/** The channel's timers: actions the bot runs every N minutes while the stream is live. */
export const TimersPage = () => {
  const channel = useCurrentChannel();
  const timers = useChannelQuery(channel.id, 'timers', channelPath(channel.id, 'timers'), timerListSchema);
  return (
    <>
      <header className={styles.header}>
        <h1 className={styles.title}>Timers</h1>
        <Link className={ui.primary} to="/channels/$channelId/timers/new" params={{ channelId: String(channel.id) }}>New timer</Link>
      </header>
      <section className={`${ui.card} ${styles.stack}`} aria-label="Timers">
        <p className={ui.muted}>Timers only run while the stream is live.</p>
        {timers.isPending && <Loading />}
        <ErrorMessage error={timers.error} />
        {timers.data?.length === 0 && <p className={ui.muted}>No timers yet.</p>}
        {timers.data && timers.data.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>Timer</th><th>How often</th><th>Action</th><th>Description</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>{timers.data.map((timer) => <TimerRow key={timer.name} channelId={channel.id} timer={timer} />)}</tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
};
