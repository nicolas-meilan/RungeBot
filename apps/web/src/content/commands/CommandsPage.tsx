import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { z } from 'zod';
import { commandSchema, type Command } from '@twitch-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { ErrorMessage, Loading } from '../../ui/messages';
import ui from '../../ui/ui.module.css';
import styles from '../content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { aliasLabel, ROLE_LABELS } from './commandForm';

const commandListSchema = z.array(commandSchema);

const matches = (command: Command, search: string): boolean => {
  const text = search.trim().toLowerCase().replace(/^!/, '');
  return !text || [...command.aliases, command.description, command.definition.response]
    .some((value) => value.toLowerCase().includes(text));
};

const CommandRow = ({ channelId, command }: { channelId: number; command: Command }) => {
  const remove = useChannelWrite(channelId, 'commands');
  const [alias] = command.aliases;
  const name = command.aliases.map(aliasLabel).join(', ');
  // Removing an alias keeps the command while it has others: delete them all, one after the other.
  const removeAll = async () => {
    for (const each of command.aliases) await remove.mutateAsync({ path: channelPath(channelId, 'commands', each), method: 'DELETE' });
  };
  return (
    <tr>
      <td className={styles.name}>
        {name}
        {command.isSubcommand && <> <span className={ui.badge}>Subcommand</span></>}
      </td>
      <td className={styles.template}>{command.definition.request ? <span className={ui.badge}>Request</span> : null} {command.definition.response}</td>
      <td>{ROLE_LABELS[command.requiredRole] ?? command.requiredRole}</td>
      <td>{command.description || <span className={ui.muted}>—</span>}</td>
      <td>
        <div className={styles.cellActions}>
          <Link
            className={ui.button}
            to="/channels/$channelId/commands/$alias"
            params={{ channelId: String(channelId), alias }}
            aria-label={`Edit ${aliasLabel(alias)}`}
          >
            Edit
          </Link>
          <ConfirmButton
            label={`Delete ${aliasLabel(alias)}`}
            question={`Delete ${name}?`}
            pending={remove.isPending}
            onConfirm={() => void removeAll().catch(() => undefined)}
          />
        </div>
        <ErrorMessage error={remove.error} />
      </td>
    </tr>
  );
};

/** The channel's commands: search, open one to edit it, or delete it. */
export const CommandsPage = () => {
  const channel = useCurrentChannel();
  const [search, setSearch] = useState('');
  const commands = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands'), commandListSchema);
  const shown = (commands.data ?? []).filter((command) => matches(command, search));

  return (
    <>
      <header className={styles.header}>
        <h1 className={styles.title}>Commands</h1>
        <Link className={ui.primary} to="/channels/$channelId/commands/new" params={{ channelId: String(channel.id) }}>New command</Link>
      </header>
      <section className={`${ui.card} ${styles.stack}`} aria-label="Commands">
        <div className={`${ui.field} ${styles.search}`}>
          <label className={ui.label} htmlFor="command-search">Search</label>
          <input id="command-search" className={ui.input} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        {commands.isPending && <Loading />}
        <ErrorMessage error={commands.error} />
        {commands.data?.length === 0 && <p className={ui.muted}>No commands yet. Create one, or add them from the chat with !addcommand.</p>}
        {commands.data && commands.data.length > 0 && shown.length === 0 && <p className={ui.muted}>No command matches the search.</p>}
        {shown.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>Command</th><th>Response</th><th>Who can use it</th><th>Description</th><th><span className="visually-hidden">Actions</span></th></tr>
              </thead>
              <tbody>
                {shown.map((command) => <CommandRow key={command.id} channelId={channel.id} command={command} />)}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
};
