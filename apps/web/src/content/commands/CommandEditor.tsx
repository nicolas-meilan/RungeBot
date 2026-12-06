import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useId, useState, type FormEvent } from 'react';
import { COMMAND_ROLES, commandSchema, type Command, type CreateCommand } from '@twitch-bot/contracts/channels';
import { apiRequest } from '../../api/apiClient';
import { channelResourceKey } from '../../api/keys';
import { useCurrentChannel } from '../../channel/currentChannel';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { channelPath, useChannelQuery } from '../resources';
import { CommandDefaults } from './CommandDefaults';
import {
  aliasLabel, EMPTY_COMMAND_FORM, REQUEST_METHODS, ROLE_LABELS, toCommandBody, toCommandForm, type CommandForm, type Header,
} from './commandForm';

/** Saves the command (POST without `alias`, PUT with it) and reloads the channel's commands. */
const useSaveCommand = (channelId: number, alias?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateCommand) => apiRequest(
      alias ? channelPath(channelId, 'commands', alias) : channelPath(channelId, 'commands'),
      commandSchema,
      { method: alias ? 'PUT' : 'POST', body },
    ),
    // Not awaited: a renamed command leaves its page right away, before its old address reloads.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: channelResourceKey(channelId, 'commands') });
    },
  });
};

const HeaderRows = ({ headers, onChange }: { headers: Header[]; onChange: (headers: Header[]) => void }) => {
  const update = (index: number, change: Partial<Header>) => onChange(headers.map((header, at) => (at === index ? { ...header, ...change } : header)));
  return (
    <div className={styles.pairs}>
      <span className={ui.label}>Headers</span>
      {headers.map((header, index) => (
        <div key={index} className={styles.pair}>
          <input
            className={ui.input}
            aria-label={`Header ${index + 1} name`}
            placeholder="Name"
            value={header.name}
            onChange={(event) => update(index, { name: event.target.value })}
          />
          <input
            className={ui.input}
            aria-label={`Header ${index + 1} value`}
            placeholder="Value"
            value={header.value}
            onChange={(event) => update(index, { value: event.target.value })}
          />
          <button type="button" className={ui.button} onClick={() => onChange(headers.filter((_, at) => at !== index))}>
            Remove<span className="visually-hidden"> header {index + 1}</span>
          </button>
        </div>
      ))}
      <div>
        <button type="button" className={ui.button} onClick={() => onChange([...headers, { name: '', value: '' }])}>Add header</button>
      </div>
      <span className={ui.hint}>Tokens and variables such as {'{TWITCH_BOT_ACCESS_TOKEN}'} only go in headers.</span>
    </div>
  );
};

/** The fields of a command. The server checks the rules and answers with the chat's message. */
const CommandFormView = ({ initial, submitLabel, onSave, saving, saveError, saved }: {
  initial: CommandForm;
  submitLabel: string;
  onSave: (body: CreateCommand) => void;
  saving: boolean;
  saveError: unknown;
  saved: boolean;
}) => {
  const id = useId();
  const [form, setForm] = useState(initial);
  const [localError, setLocalError] = useState<string>();
  const set = <K extends keyof CommandForm>(key: K, value: CommandForm[K]) => setForm((previous) => ({ ...previous, [key]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      const body = toCommandBody(form);
      setLocalError(undefined);
      onSave(body);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <form className={`${ui.card} ${styles.form}`} onSubmit={submit} aria-label="Command">
      <div className={styles.row}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-aliases`}>Aliases</label>
          <input id={`${id}-aliases`} className={ui.input} value={form.aliases} onChange={(event) => set('aliases', event.target.value)} required />
          <span className={ui.hint}>One or more, separated by spaces: !hello !hi</span>
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-role`}>Who can use it</label>
          <select id={`${id}-role`} className={ui.input} value={form.requiredRole} onChange={(event) => set('requiredRole', event.target.value)}>
            {COMMAND_ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
          </select>
        </div>
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-response`}>Response</label>
        <textarea id={`${id}-response`} className={ui.textarea} value={form.response} onChange={(event) => set('response', event.target.value)} required />
        <span className={ui.hint}>A template: {'{user}'}, {'{args}'}, {'{result.field}'}, and the rest of the language in the README.</span>
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-description`}>Description</label>
        <input id={`${id}-description`} className={ui.input} value={form.description} onChange={(event) => set('description', event.target.value)} />
        <span className={ui.hint}>What !help shows for it.</span>
      </div>
      <div className={styles.row}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-optional`}>Optional arguments</label>
          <input id={`${id}-optional`} className={ui.input} value={form.optionalArguments} onChange={(event) => set('optionalArguments', event.target.value)} />
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-separator`}>Argument separator</label>
          <input
            id={`${id}-separator`}
            className={ui.input}
            value={form.argumentSeparator}
            maxLength={1}
            onChange={(event) => set('argumentSeparator', event.target.value)}
          />
        </div>
      </div>
      <label className={ui.checkbox}>
        <input type="checkbox" checked={form.isSubcommand} onChange={(event) => set('isSubcommand', event.target.checked)} />
        Subcommand (only other commands call it)
      </label>
      <label className={ui.checkbox}>
        <input type="checkbox" checked={form.hasRequest} onChange={(event) => set('hasRequest', event.target.checked)} />
        Call an API before answering
      </label>
      {form.hasRequest && (
        <fieldset className={styles.fieldset}>
          <legend>Request</legend>
          <div className={styles.row}>
            <div className={ui.field}>
              <label className={ui.label} htmlFor={`${id}-method`}>Method</label>
              <select id={`${id}-method`} className={ui.input} value={form.method} onChange={(event) => set('method', event.target.value)}>
                {REQUEST_METHODS.map((method) => <option key={method}>{method}</option>)}
              </select>
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor={`${id}-url`}>URL</label>
              <input id={`${id}-url`} className={ui.input} value={form.url} onChange={(event) => set('url', event.target.value)} required />
            </div>
          </div>
          <HeaderRows headers={form.headers} onChange={(headers) => set('headers', headers)} />
          <div className={ui.field}>
            <label className={ui.label} htmlFor={`${id}-body`}>Body (JSON)</label>
            <textarea id={`${id}-body`} className={ui.textarea} value={form.body} onChange={(event) => set('body', event.target.value)} />
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor={`${id}-error`}>Message when the request fails</label>
            <input id={`${id}-error`} className={ui.input} value={form.requestError} onChange={(event) => set('requestError', event.target.value)} required />
          </div>
        </fieldset>
      )}
      {localError && <p role="alert" className={ui.error}>{localError}</p>}
      <ErrorMessage error={saveError} />
      {saved && <p role="status" className={ui.success}>Saved.</p>}
      <div className={styles.actions}>
        <button type="submit" className={ui.primary} disabled={saving}>{submitLabel}</button>
      </div>
    </form>
  );
};

const BackToCommands = ({ channelId }: { channelId: number }) => (
  <Link className={styles.back} to="/channels/$channelId/commands" params={{ channelId: String(channelId) }}>← Commands</Link>
);

export const NewCommandPage = () => {
  const channel = useCurrentChannel();
  const navigate = useNavigate();
  const save = useSaveCommand(channel.id);
  return (
    <>
      <BackToCommands channelId={channel.id} />
      <header className={styles.header}><h1 className={styles.title}>New command</h1></header>
      <CommandFormView
        initial={EMPTY_COMMAND_FORM}
        submitLabel="Create command"
        saving={save.isPending}
        saveError={save.error}
        saved={false}
        onSave={(body) => save.mutate(body, {
          // Its page, where defaults can be added.
          onSuccess: (command) => void navigate({
            to: '/channels/$channelId/commands/$alias', params: { channelId: String(channel.id), alias: command.aliases[0] },
          }),
        })}
      />
    </>
  );
};

const EditCommand = ({ channelId, command }: { channelId: number; command: Command }) => {
  const navigate = useNavigate();
  const [alias] = command.aliases;
  const save = useSaveCommand(channelId, alias);
  return (
    <div className={styles.stack}>
      <CommandFormView
        initial={toCommandForm(command)}
        submitLabel="Save"
        saving={save.isPending}
        saveError={save.error}
        saved={save.isSuccess}
        onSave={(body) => save.mutate(body, {
          // The address follows the command when its first alias changed.
          onSuccess: (saved) => {
            if (saved.aliases[0] !== alias) {
              void navigate({ to: '/channels/$channelId/commands/$alias', params: { channelId: String(channelId), alias: saved.aliases[0] }, replace: true });
            }
          },
        })}
      />
      <CommandDefaults channelId={channelId} alias={alias} />
    </div>
  );
};

export const EditCommandPage = () => {
  const channel = useCurrentChannel();
  const { alias } = useParams({ from: '/channels/$channelId/commands/$alias' });
  const command = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands', alias), commandSchema);
  return (
    <>
      <BackToCommands channelId={channel.id} />
      <header className={styles.header}>
        <h1 className={styles.title}>{command.data ? command.data.aliases.map(aliasLabel).join(', ') : aliasLabel(alias)}</h1>
      </header>
      {command.isPending && <Loading />}
      <ErrorMessage error={command.error} />
      {command.data && <EditCommand key={command.data.id} channelId={channel.id} command={command.data} />}
    </>
  );
};
