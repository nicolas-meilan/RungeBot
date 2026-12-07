import { Link, useNavigate } from '@tanstack/react-router';
import { useId, useState, type FormEvent } from 'react';
import type { List } from '@twitch-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { expirationLabel, listListSchema } from './lists';

/** Opens or closes a list: while closed, commands cannot add items. */
export const AvailabilityButton = ({ channelId, list }: { channelId: number; list: List }) => {
  const write = useChannelWrite(channelId, 'lists');
  return (
    <>
      <button
        type="button"
        className={ui.button}
        aria-pressed={list.isAvailable}
        aria-label={`${list.name} open`}
        disabled={write.isPending}
        onClick={() => write.mutate({ path: channelPath(channelId, 'lists', list.name, 'availability'), method: 'PUT', body: { available: !list.isAvailable } })}
      >
        <span className={list.isAvailable ? ui.pillOk : ui.pill}>{list.isAvailable ? 'Open' : 'Closed'}</span>
      </button>
      <ErrorMessage error={write.error} />
    </>
  );
};

const ListRow = ({ channelId, list }: { channelId: number; list: List }) => {
  const remove = useChannelWrite(channelId, 'lists');
  return (
    <tr>
      <td className={styles.name}>
        <Link to="/channels/$channelId/lists/$name" params={{ channelId: String(channelId), name: list.name }}>{list.name}</Link>
      </td>
      <td>{list.items.length}</td>
      <td><AvailabilityButton channelId={channelId} list={list} /></td>
      <td>{expirationLabel(list.expiration)}</td>
      <td>
        <div className={styles.cellActions}>
          <ConfirmButton
            label={`Delete ${list.name}`}
            question={`Delete ${list.name} and its items?`}
            pending={remove.isPending}
            onConfirm={() => remove.mutate({ path: channelPath(channelId, 'lists', list.name), method: 'DELETE' })}
          />
        </div>
        <ErrorMessage error={remove.error} />
      </td>
    </tr>
  );
};

const NewList = ({ channelId }: { channelId: number }) => {
  const id = useId();
  const navigate = useNavigate();
  const create = useChannelWrite(channelId, 'lists');
  const [name, setName] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate(
      { path: channelPath(channelId, 'lists', name.trim()), method: 'PUT', body: {} },
      { onSuccess: () => void navigate({ to: '/channels/$channelId/lists/$name', params: { channelId: String(channelId), name: name.trim().replace(/\s+/g, '_') } }) },
    );
  };
  return (
    <form className={styles.form} onSubmit={submit} aria-label="Create a list">
      <div className={styles.actions}>
        <div className={`${ui.field} ${styles.search}`}>
          <label className={ui.label} htmlFor={`${id}-name`}>New list</label>
          <input id={`${id}-name`} className={ui.input} value={name} onChange={(event) => setName(event.target.value)} required />
        </div>
        <button type="submit" className={ui.primary} disabled={create.isPending}>Create list</button>
      </div>
      <ErrorMessage error={create.error} />
    </form>
  );
};

/** The channel's lists: queues, giveaways, anything commands keep items in. */
export const ListsPage = () => {
  const channel = useCurrentChannel();
  const lists = useChannelQuery(channel.id, 'lists', channelPath(channel.id, 'lists'), listListSchema);
  return (
    <>
      <header className={styles.header}><h1 className={styles.title}>Lists</h1></header>
      <section className={`${ui.card} ${styles.stack}`} aria-label="Lists">
        <NewList channelId={channel.id} />
        {lists.isPending && <Loading />}
        <ErrorMessage error={lists.error} />
        {lists.data?.length === 0 && <p className={ui.muted}>No lists yet.</p>}
        {lists.data && lists.data.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>List</th><th>Items</th><th>Status</th><th>Items expire</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>{lists.data.map((list) => <ListRow key={list.name} channelId={channel.id} list={list} />)}</tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
};
