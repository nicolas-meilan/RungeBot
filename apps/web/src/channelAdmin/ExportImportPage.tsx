import { useId, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { importSummarySchema, type ImportSummary } from '@twitch-bot/contracts/channels';
import { apiRequest } from '../api/apiClient';
import { useCurrentChannel } from '../channel/currentChannel';
import styles from '../content/content.module.css';
import { channelPath, useChannelWrite } from '../content/resources';
import { ConfirmButton } from '../ui/ConfirmButton';
import { ErrorMessage } from '../ui/messages';
import ui from '../ui/ui.module.css';

/** Saves the channel's export file, the same one `yarn export` writes. */
const ExportCard = () => {
  const channel = useCurrentChannel();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const download = async () => {
    setPending(true);
    setError(undefined);
    try {
      const data = await apiRequest(channelPath(channel.id, 'export'), z.unknown());
      const file = URL.createObjectURL(new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = file;
      link.download = `${channel.name}.json`;
      link.click();
      URL.revokeObjectURL(file);
    } catch (failure) {
      setError(failure);
    } finally {
      setPending(false);
    }
  };
  return (
    <section className={`${ui.card} ${styles.stack}`} aria-labelledby="export-title">
      <h2 id="export-title" className={ui.cardTitle}>Export</h2>
      <p className={ui.muted}>
        A JSON file with the settings, commands, events, timers, and lists of the channel. Variables stay out: their values are secret.
      </p>
      <ErrorMessage error={error} />
      <div className={styles.actions}>
        <button type="button" className={ui.primary} disabled={pending} onClick={() => void download()}>Download export</button>
      </div>
    </section>
  );
};

const SummaryTable = ({ summary }: { summary: ImportSummary }) => (
  <div className={styles.tableWrap}>
    <table className={styles.table} aria-label="Import summary">
      <thead><tr><th>Part</th><th>Added</th><th>Skipped</th></tr></thead>
      <tbody>
        {Object.entries(summary).map(([part, { added, skipped }]) => (
          <tr key={part}><td>{part[0]!.toUpperCase() + part.slice(1)}</td><td>{added}</td><td>{skipped}</td></tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Loads an export file into the channel: it adds what is missing, or with force replaces everything. */
const ImportCard = () => {
  const channel = useCurrentChannel();
  const id = useId();
  const importFile = useChannelWrite(channel.id, 'import', importSummarySchema);
  const [file, setFile] = useState<File>();
  const [force, setForce] = useState(false);
  const [fileError, setFileError] = useState<string>();

  const run = async () => {
    importFile.reset();
    if (!file) {
      setFileError('Choose an export file first.');
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setFileError('The file is not valid JSON.');
      return;
    }
    setFileError(undefined);
    importFile.mutate({ path: channelPath(channel.id, 'import'), method: 'POST', body: { data, force } });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Replacing everything only runs from its confirmation.
    if (!force) void run();
  };

  return (
    <section className={`${ui.card} ${styles.stack}`} aria-labelledby="import-title">
      <h2 id="import-title" className={ui.cardTitle}>Import</h2>
      <form className={styles.form} onSubmit={submit} aria-label="Import a file">
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-file`}>Export file</label>
          <input
            id={`${id}-file`}
            className={ui.input}
            type="file"
            accept=".json,application/json"
            onChange={(event) => { setFile(event.target.files?.[0]); setFileError(undefined); importFile.reset(); }}
          />
        </div>
        <div className={ui.field}>
          <label className={ui.checkbox}>
            <input type="checkbox" checked={force} onChange={(event) => setForce(event.target.checked)} aria-describedby={`${id}-force`} />
            Replace everything
          </label>
          <span id={`${id}-force`} className={ui.hint}>
            {force
              ? 'Deletes the settings, commands, events, timers, and lists of the channel and loads the file. Variables are kept.'
              : 'Adds only what the channel does not have yet: what exists is kept as it is.'}
          </span>
        </div>
        {fileError && <p role="alert" className={ui.error}>{fileError}</p>}
        <ErrorMessage error={importFile.error} />
        {importFile.data && (
          <>
            <p role="status" className={ui.success}>Imported.</p>
            <SummaryTable summary={importFile.data} />
          </>
        )}
        <div className={styles.actions}>
          {force ? (
            <ConfirmButton
              label="Import and replace everything"
              question="Replace the channel's data with the file? What is not in it is deleted."
              pending={importFile.isPending}
              onConfirm={() => void run()}
            >
              Import and replace
            </ConfirmButton>
          ) : (
            <button type="submit" className={ui.primary} disabled={importFile.isPending}>Import</button>
          )}
        </div>
      </form>
    </section>
  );
};

/** The channel's data as a file, both ways. Only the broadcaster opens it. */
export const ExportImportPage = () => (
  <>
    <header className={styles.header}><h1 className={styles.title}>Export &amp; import</h1></header>
    <div className={styles.stack}>
      <ExportCard />
      <ImportCard />
    </div>
  </>
);
