import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useId, useState, type FormEvent } from 'react';
import type { Timer } from '@twitch-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { timerListSchema } from './TimersPage';

const BackToTimers = ({ channelId }: { channelId: number }) => (
  <Link className={styles.back} to="/channels/$channelId/timers" params={{ channelId: String(channelId) }}>← Timers</Link>
);

/** A timer; without `timer`, a new one (its name cannot change later). */
const TimerForm = ({ channelId, timer }: { channelId: number; timer?: Timer }) => {
  const id = useId();
  const navigate = useNavigate();
  const save = useChannelWrite(channelId, 'timers');
  const [name, setName] = useState(timer?.name ?? '');
  const [minutes, setMinutes] = useState(String(timer?.intervalMinutes ?? 15));
  const [action, setAction] = useState(timer?.action ?? '');
  const [description, setDescription] = useState(timer?.description ?? '');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      { path: channelPath(channelId, 'timers', name.trim()), method: 'PUT', body: { intervalMinutes: Number(minutes), action, description } },
      { onSuccess: () => void navigate({ to: '/channels/$channelId/timers', params: { channelId: String(channelId) } }) },
    );
  };

  return (
    <form className={`${ui.card} ${styles.form}`} onSubmit={submit} aria-label="Timer">
      <div className={styles.row}>
        {!timer && (
          <div className={ui.field}>
            <label className={ui.label} htmlFor={`${id}-name`}>Name</label>
            <input id={`${id}-name`} className={ui.input} value={name} onChange={(event) => setName(event.target.value)} required />
          </div>
        )}
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-minutes`}>Every (minutes)</label>
          <input
            id={`${id}-minutes`}
            className={ui.input}
            type="number"
            min={1}
            step={1}
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
            required
          />
        </div>
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-action`}>Action</label>
        <textarea id={`${id}-action`} className={ui.textarea} value={action} onChange={(event) => setAction(event.target.value)} required />
        <span className={ui.hint}>A template, an endpoint, or a command call, as in an event.</span>
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-description`}>Description</label>
        <input id={`${id}-description`} className={ui.input} value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <ErrorMessage error={save.error} />
      <div className={styles.actions}>
        <button type="submit" className={ui.primary} disabled={save.isPending}>{timer ? 'Save' : 'Create timer'}</button>
      </div>
    </form>
  );
};

export const NewTimerPage = () => {
  const channel = useCurrentChannel();
  return (
    <>
      <BackToTimers channelId={channel.id} />
      <header className={styles.header}><h1 className={styles.title}>New timer</h1></header>
      <TimerForm channelId={channel.id} />
    </>
  );
};

export const EditTimerPage = () => {
  const channel = useCurrentChannel();
  const { name } = useParams({ from: '/channels/$channelId/timers/$name' });
  const timers = useChannelQuery(channel.id, 'timers', channelPath(channel.id, 'timers'), timerListSchema);
  const timer = timers.data?.find((each) => each.name === name);
  return (
    <>
      <BackToTimers channelId={channel.id} />
      <header className={styles.header}><h1 className={styles.title}>{name}</h1></header>
      {timers.isPending && <Loading />}
      <ErrorMessage error={timers.error} />
      {timers.data && !timer && <p role="alert" className={ui.error}>Timer {name} not found.</p>}
      {timer && <TimerForm channelId={channel.id} timer={timer} />}
    </>
  );
};
