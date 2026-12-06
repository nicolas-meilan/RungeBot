import { useId, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { useCurrentChannel } from '../../channel/currentChannel';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';

const variableNamesSchema = z.object({ names: z.array(z.string()) });

const SetVariable = ({ channelId }: { channelId: number }) => {
  const id = useId();
  const save = useChannelWrite(channelId, 'variables');
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const variable = name.trim();
    save.mutate(
      { path: channelPath(channelId, 'variables', variable), method: 'PUT', body: { value } },
      { onSuccess: () => { setSaved(variable.toUpperCase().replace(/\s+/g, '_')); setName(''); setValue(''); } },
    );
  };
  return (
    <form className={styles.form} onSubmit={submit} aria-label="Set a variable">
      <div className={styles.row}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-name`}>Name</label>
          <input id={`${id}-name`} className={ui.input} value={name} onChange={(event) => { setName(event.target.value); setSaved(undefined); }} required />
          <span className={ui.hint}>Stored in uppercase, with spaces as _. A name that exists gets the new value.</span>
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-value`}>Value</label>
          <input
            id={`${id}-value`}
            className={ui.input}
            type="password"
            autoComplete="off"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            required
          />
        </div>
      </div>
      <ErrorMessage error={save.error} />
      {saved && <p role="status" className={ui.success}>Saved {saved}.</p>}
      <div className={styles.actions}>
        <button type="submit" className={ui.primary} disabled={save.isPending}>Save variable</button>
      </div>
    </form>
  );
};

const VariableRow = ({ channelId, name }: { channelId: number; name: string }) => {
  const remove = useChannelWrite(channelId, 'variables');
  return (
    <tr>
      <td className={styles.name}>{`{${name}}`}</td>
      <td>
        <div className={styles.cellActions}>
          <ConfirmButton
            label={`Delete ${name}`}
            question={`Delete ${name}? Commands that use it will fail.`}
            pending={remove.isPending}
            onConfirm={() => remove.mutate({ path: channelPath(channelId, 'variables', name), method: 'DELETE' })}
          />
        </div>
        <ErrorMessage error={remove.error} />
      </td>
    </tr>
  );
};

/** The channel's secret variables (API keys for command requests): their values are written, never shown. */
export const VariablesPage = () => {
  const channel = useCurrentChannel();
  const variables = useChannelQuery(channel.id, 'variables', channelPath(channel.id, 'variables'), variableNamesSchema);
  return (
    <>
      <header className={styles.header}><h1 className={styles.title}>Variables</h1></header>
      <div className={styles.stack}>
        <section className={`${ui.card} ${styles.stack}`} aria-label="Variables">
          <p className={ui.muted}>
            Secrets for command requests, such as API keys. Use them in request headers as {'{NAME}'}. Their values are encrypted and never shown here.
          </p>
          {variables.isPending && <Loading />}
          <ErrorMessage error={variables.error} />
          {variables.data?.names.length === 0 && <p className={ui.muted}>No variables yet.</p>}
          {variables.data && variables.data.names.length > 0 && (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Variable</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
                <tbody>{variables.data.names.map((name) => <VariableRow key={name} channelId={channel.id} name={name} />)}</tbody>
              </table>
            </div>
          )}
        </section>
        <section className={ui.card} aria-label="Set a variable">
          <SetVariable channelId={channel.id} />
        </section>
      </div>
    </>
  );
};
