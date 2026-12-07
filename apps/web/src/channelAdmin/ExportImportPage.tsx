import { Download, Upload } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { importSummarySchema, type ImportSummary } from '@runge-bot/contracts/channels';
import { apiRequest } from '../api/apiClient';
import { useCurrentChannel } from '../channel/currentChannel';
import { channelPath, useChannelWrite } from '../content/resources';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { cn } from '../ui/cn';
import { ConfirmButton } from '../ui/ConfirmButton';
import { Checkbox, controlClass, Field, FormActions, Hint } from '../ui/form';
import { PageHeader } from '../ui/layout';
import { Alert, ErrorMessage, Success } from '../ui/messages';
import { GuideLink } from '../docs/GuideLink';

/** Saves the channel's export file, the same one `yarn export` writes. */
const ExportCard = () => {
  const { t } = useTranslation();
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
    <Card aria-labelledby="export-title">
      <CardHeader
        id="export-title"
        title={t('data.export.title')}
        icon={<Download aria-hidden />}
        description={t('data.export.description')}
      />
      <ErrorMessage error={error} />
      <FormActions>
        <Button variant="primary" disabled={pending} onClick={() => void download()}>
          <Download aria-hidden />
          {t('data.export.download')}
        </Button>
      </FormActions>
    </Card>
  );
};

const SummaryTable = ({ summary }: { summary: ImportSummary }) => {
  const { t } = useTranslation();
  return (
  <div className="data-table-wrap">
    <table className="data-table" aria-label={t('data.summary.label')}>
      <thead><tr><th>{t('data.summary.part')}</th><th>{t('data.summary.added')}</th><th>{t('data.summary.skipped')}</th></tr></thead>
      <tbody>
        {Object.entries(summary).map(([part, { added, skipped }]) => (
          <tr key={part}>
            <td data-label={t('data.summary.part')} className="font-medium">{part[0]!.toUpperCase() + part.slice(1)}</td>
            <td data-label={t('data.summary.added')} className="text-ok tabular-nums">{added}</td>
            <td data-label={t('data.summary.skipped')} className="text-fg-muted tabular-nums">{skipped}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
  );
};

/** Loads an export file into the channel: it adds what is missing, or with force replaces everything. */
const ImportCard = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const id = useId();
  const importFile = useChannelWrite(channel.id, 'import', importSummarySchema);
  const [file, setFile] = useState<File>();
  const [force, setForce] = useState(false);
  const [fileError, setFileError] = useState<string>();

  const run = async () => {
    importFile.reset();
    if (!file) {
      setFileError(t('data.import.chooseFile'));
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setFileError(t('data.import.invalidJson'));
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
    <Card aria-labelledby="import-title">
      <CardHeader id="import-title" title={t('data.import.title')} icon={<Upload aria-hidden />} description={t('data.import.description')} />
      <form className="flex flex-col gap-4" onSubmit={submit} aria-label={t('data.import.formLabel')}>
        <Field label={t('data.import.file')} htmlFor={`${id}-file`}>
          <input
            id={`${id}-file`}
            className={cn(
              controlClass,
              'h-auto cursor-pointer py-2 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-active file:px-3 file:py-1.5',
              'file:text-sm file:font-semibold file:text-fg hover:file:bg-line-strong',
            )}
            type="file"
            accept=".json,application/json"
            onChange={(event) => { setFile(event.target.files?.[0]); setFileError(undefined); importFile.reset(); }}
          />
        </Field>
        <div className="flex flex-col gap-1">
          <Checkbox checked={force} onChange={(event) => setForce(event.target.checked)} aria-describedby={`${id}-force`}>
            {t('data.import.replace')}
          </Checkbox>
          <Hint id={`${id}-force`} className={force ? 'text-warn' : undefined}>
            {force
              ? t('data.import.replaceHint')
              : t('data.import.addHint')}
          </Hint>
        </div>
        {fileError && <Alert>{fileError}</Alert>}
        <ErrorMessage error={importFile.error} />
        {importFile.data && (
          <>
            <Success>{t('data.import.done')}</Success>
            <SummaryTable summary={importFile.data} />
          </>
        )}
        <FormActions>
          {force ? (
            <ConfirmButton
              size="md"
              icon={false}
              label={t('data.import.replaceLabel')}
              question={t('data.import.replaceQuestion')}
              pending={importFile.isPending}
              onConfirm={() => void run()}
            >
              {t('data.import.replaceButton')}
            </ConfirmButton>
          ) : (
            <Button type="submit" variant="primary" disabled={importFile.isPending}>
              <Upload aria-hidden />
              {t('data.import.button')}
            </Button>
          )}
        </FormActions>
      </form>
    </Card>
  );
};

/** The channel's data as a file, both ways. Only the broadcaster opens it. */
export const ExportImportPage = () => {
  const { t } = useTranslation();
  return (
  <>
    <PageHeader title={t('data.title')} description={t('data.description')} actions={<GuideLink page="channel" section="data" />} />
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <ExportCard />
      <ImportCard />
    </div>
  </>
  );
};
