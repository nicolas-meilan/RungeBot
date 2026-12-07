import { useId, useState, type FormEvent } from 'react';
import { commandDefaultsSchema, type CommandDefaults as Defaults } from '@twitch-bot/contracts/channels';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { parseJsonObject } from './commandForm';

type Entry = Defaults[number];

const valuesText = (values: Entry['values']): string => JSON.stringify(values);

const removePath = (channelId: number, alias: string, { targetField, lookupValue }: Entry): string => (
  `${channelPath(channelId, 'commands', alias, 'defaults')}?${new URLSearchParams({ targetField, lookupValue }).toString()}`
);

const AddDefault = ({ channelId, alias }: { channelId: number; alias: string }) => {
  const id = useId();
  const save = useChannelWrite(channelId, 'commands');
  const [targetField, setTargetField] = useState('$result');
  const [lookupValue, setLookupValue] = useState('');
  const [values, setValues] = useState('');
  const [localError, setLocalError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    let parsed: Record<string, unknown>;
    try {
      parsed = parseJsonObject(values, 'The values');
    } catch (error) {
      setLocalError((error as Error).message);
      return;
    }
    setLocalError(undefined);
    save.mutate(
      { path: channelPath(channelId, 'commands', alias, 'defaults'), method: 'PUT', body: { targetField, lookupValue, values: parsed } },
      { onSuccess: () => { setLookupValue(''); setValues(''); } },
    );
  };

  return (
    <form className={styles.form} onSubmit={submit} aria-label="Add default values">
      <div className={styles.row}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-field`}>Field</label>
          <input id={`${id}-field`} className={ui.input} value={targetField} onChange={(event) => setTargetField(event.target.value)} required />
          <span className={ui.hint}>$result, $arguments, or a request body field.</span>
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-lookup`}>When the argument is</label>
          <input id={`${id}-lookup`} className={ui.input} value={lookupValue} onChange={(event) => setLookupValue(event.target.value)} required />
        </div>
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-values`}>Values (JSON)</label>
        <textarea
          id={`${id}-values`}
          className={ui.textarea}
          value={values}
          placeholder={'{ "$result": "Gold" }'}
          onChange={(event) => setValues(event.target.value)}
          required
        />
      </div>
      {localError && <p role="alert" className={ui.error}>{localError}</p>}
      <ErrorMessage error={save.error} />
      <div className={styles.actions}>
        <button type="submit" className={ui.button} disabled={save.isPending}>Save default values</button>
      </div>
    </form>
  );
};

/** The default values of a command: what it answers, or the arguments it uses, for a given lookup key. */
export const CommandDefaults = ({ channelId, alias }: { channelId: number; alias: string }) => {
  const defaults = useChannelQuery(channelId, 'commands', channelPath(channelId, 'commands', alias, 'defaults'), commandDefaultsSchema);
  const remove = useChannelWrite(channelId, 'commands');
  return (
    <section className={`${ui.card} ${styles.stack}`} aria-labelledby="defaults-title">
      <h2 id="defaults-title" className={ui.cardTitle}>Default values</h2>
      {defaults.isPending && <Loading />}
      <ErrorMessage error={defaults.error} />
      {defaults.data?.length === 0 && <p className={ui.muted}>None.</p>}
      {defaults.data && defaults.data.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Field</th><th>Argument</th><th>Values</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {defaults.data.map((entry) => (
                <tr key={`${entry.targetField}\n${entry.lookupValue}`}>
                  <td className={styles.name}>{entry.targetField}</td>
                  <td>{entry.lookupValue}</td>
                  <td className={styles.template}>{valuesText(entry.values)}</td>
                  <td>
                    <div className={styles.cellActions}>
                      <ConfirmButton
                        label={`Delete the ${entry.targetField} values of ${entry.lookupValue}`}
                        question="Delete these values?"
                        pending={remove.isPending}
                        onConfirm={() => remove.mutate({ path: removePath(channelId, alias, entry), method: 'DELETE' })}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrorMessage error={remove.error} />
      <AddDefault channelId={channelId} alias={alias} />
    </section>
  );
};
