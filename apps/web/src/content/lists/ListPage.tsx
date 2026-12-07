import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useId, useState, type FormEvent } from 'react';
import type { List } from '@twitch-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { parseJsonObject } from '../commands/commandForm';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { AvailabilityButton } from './ListsPage';
import { cellText, expirationLabel, extraFields, listListSchema, TIMESTAMP_FIELD, type ListItem } from './lists';

/** The fields of an item that can change: all but its key and the time it was added. */
const editableFields = (item: ListItem): Record<string, unknown> => Object.fromEntries(
  Object.entries(item).filter(([field]) => field !== 'key' && field !== TIMESTAMP_FIELD),
);

const Expiration = ({ channelId, list }: { channelId: number; list: List }) => {
  const id = useId();
  const save = useChannelWrite(channelId, 'lists');
  const [minutes, setMinutes] = useState(list.expiration ? String(list.expiration.minutes) : '');
  const [action, setAction] = useState(list.expiration?.action ?? '');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const expiration = minutes.trim() ? { minutes: Number(minutes), action } : null;
    save.mutate({ path: channelPath(channelId, 'lists', list.name), method: 'PUT', body: { expiration } });
  };
  return (
    <form className={`${ui.card} ${styles.form}`} onSubmit={submit} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={ui.cardTitle}>Expiration: {expirationLabel(list.expiration)}</h2>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-minutes`}>Items expire after (minutes)</label>
        <input
          id={`${id}-minutes`}
          className={`${ui.input} ${styles.search}`}
          type="number"
          min={1}
          step={1}
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
        />
        <span className={ui.hint}>Empty: items never expire. The bot checks once a day, so an item can stay up to a day longer.</span>
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-action`}>Action when an item expires</label>
        <textarea id={`${id}-action`} className={ui.textarea} value={action} onChange={(event) => setAction(event.target.value)} />
        <span className={ui.hint}>Optional. {'{ITEM...}'} and {'{LIST_NAME}'} hold the expired item and its list.</span>
      </div>
      <ErrorMessage error={save.error} />
      {save.isSuccess && <p role="status" className={ui.success}>Saved.</p>}
      <div className={styles.actions}>
        <button type="submit" className={ui.button} disabled={save.isPending}>Save expiration</button>
      </div>
    </form>
  );
};

/** Adds an item (key and value, plus optional fields), or changes the fields of the one being edited. */
const ItemForm = ({ channelId, list, editing, onDone }: {
  channelId: number; list: List; editing?: ListItem; onDone: () => void;
}) => {
  const id = useId();
  const write = useChannelWrite(channelId, 'lists');
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const [fields, setFields] = useState(editing ? JSON.stringify(editableFields(editing), null, 2) : '');
  const [localError, setLocalError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    let extra: Record<string, unknown> = {};
    try {
      if (fields.trim()) extra = parseJsonObject(fields, 'The fields');
    } catch (error) {
      setLocalError((error as Error).message);
      return;
    }
    setLocalError(undefined);
    const done = { onSuccess: () => { setKey(''); setValue(''); setFields(''); onDone(); } };
    if (editing) {
      write.mutate({ path: channelPath(channelId, 'lists', list.name, 'items', String(editing.key)), method: 'PATCH', body: { changes: extra } }, done);
    } else {
      write.mutate({ path: channelPath(channelId, 'lists', list.name, 'items'), method: 'POST', body: { item: { ...extra, key, value } } }, done);
    }
  };

  return (
    <form className={styles.form} onSubmit={submit} aria-label={editing ? `Edit item ${String(editing.key)}` : 'Add an item'}>
      <h3 className={ui.label}>{editing ? `Edit ${String(editing.key)}` : 'Add an item'}</h3>
      {!editing && (
        <div className={styles.row}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor={`${id}-key`}>Key</label>
            <input id={`${id}-key`} className={ui.input} value={key} onChange={(event) => setKey(event.target.value)} required />
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor={`${id}-value`}>Value</label>
            <input id={`${id}-value`} className={ui.input} value={value} onChange={(event) => setValue(event.target.value)} required />
          </div>
        </div>
      )}
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-fields`}>{editing ? 'Fields (JSON)' : 'More fields (JSON, optional)'}</label>
        <textarea
          id={`${id}-fields`}
          className={ui.textarea}
          value={fields}
          placeholder={'{ "rank": "gold" }'}
          onChange={(event) => setFields(event.target.value)}
        />
      </div>
      {localError && <p role="alert" className={ui.error}>{localError}</p>}
      <ErrorMessage error={write.error} />
      <div className={styles.actions}>
        <button type="submit" className={ui.primary} disabled={write.isPending}>{editing ? 'Save item' : 'Add item'}</button>
        {editing && <button type="button" className={ui.button} onClick={onDone}>Cancel</button>}
      </div>
    </form>
  );
};

const Items = ({ channelId, list }: { channelId: number; list: List }) => {
  const remove = useChannelWrite(channelId, 'lists');
  const clean = useChannelWrite(channelId, 'lists');
  const [editingKey, setEditingKey] = useState<string>();
  const editing = list.items.find((item) => String(item.key) === editingKey);
  const fields = extraFields(list.items);
  return (
    <section className={`${ui.card} ${styles.stack}`} aria-labelledby="items-title">
      <div className={styles.header}>
        <h2 id="items-title" className={ui.cardTitle}>Items ({list.items.length})</h2>
        {list.items.length > 0 && (
          <ConfirmButton
            label={`Remove every item of ${list.name}`}
            question="Remove every item?"
            pending={clean.isPending}
            onConfirm={() => clean.mutate({ path: channelPath(channelId, 'lists', list.name, 'clean'), method: 'POST' })}
          >
            Remove all
          </ConfirmButton>
        )}
      </div>
      <ErrorMessage error={clean.error} />
      {list.items.length === 0 ? <p className={ui.muted}>The list is empty.</p> : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Key</th><th>Value</th>
                {fields.map((field) => <th key={field}>{field}</th>)}
                <th>Added</th><th><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((item) => {
                const key = String(item.key);
                const added = item[TIMESTAMP_FIELD];
                return (
                  <tr key={key}>
                    <td className={styles.name}>{key}</td>
                    <td>{cellText(item.value)}</td>
                    {fields.map((field) => <td key={field}>{cellText(item[field])}</td>)}
                    <td>{typeof added === 'number' ? new Date(added).toLocaleString() : ''}</td>
                    <td>
                      <div className={styles.cellActions}>
                        <button type="button" className={ui.button} aria-label={`Edit ${key}`} onClick={() => setEditingKey(key)}>Edit</button>
                        <ConfirmButton
                          label={`Remove ${key}`}
                          question={`Remove ${key}?`}
                          pending={remove.isPending}
                          onConfirm={() => remove.mutate({ path: channelPath(channelId, 'lists', list.name, 'items', key), method: 'DELETE' })}
                        >
                          Remove
                        </ConfirmButton>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ErrorMessage error={remove.error} />
      {editing
        ? <ItemForm key={`edit-${editingKey}`} channelId={channelId} list={list} editing={editing} onDone={() => setEditingKey(undefined)} />
        : <ItemForm key="add" channelId={channelId} list={list} onDone={() => undefined} />}
    </section>
  );
};

/** One list: its status, expiration, and items. */
export const ListPage = () => {
  const channel = useCurrentChannel();
  const navigate = useNavigate();
  const { name } = useParams({ from: '/channels/$channelId/lists/$name' });
  const lists = useChannelQuery(channel.id, 'lists', channelPath(channel.id, 'lists'), listListSchema);
  const remove = useChannelWrite(channel.id, 'lists');
  const list = lists.data?.find((each) => each.name === name);
  return (
    <>
      <Link className={styles.back} to="/channels/$channelId/lists" params={{ channelId: String(channel.id) }}>← Lists</Link>
      <header className={styles.header}>
        <h1 className={styles.title}>{name}</h1>
        {list && (
          <div className={styles.actions}>
            <AvailabilityButton channelId={channel.id} list={list} />
            <ConfirmButton
              label={`Delete ${list.name}`}
              question={`Delete ${list.name} and its items?`}
              pending={remove.isPending}
              onConfirm={() => remove.mutate(
                { path: channelPath(channel.id, 'lists', list.name), method: 'DELETE' },
                { onSuccess: () => void navigate({ to: '/channels/$channelId/lists', params: { channelId: String(channel.id) } }) },
              )}
            >
              Delete list
            </ConfirmButton>
          </div>
        )}
      </header>
      {lists.isPending && <Loading />}
      <ErrorMessage error={lists.error ?? remove.error} />
      {lists.data && !list && !remove.isPending && <p role="alert" className={ui.error}>List {name} not found.</p>}
      {list && (
        <div className={styles.stack}>
          <Items channelId={channel.id} list={list} />
          <Expiration channelId={channel.id} list={list} />
        </div>
      )}
    </>
  );
};
