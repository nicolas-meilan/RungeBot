import { Download, TriangleAlert, Upload } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { z } from 'zod';
import { commandSchema, importSummarySchema, type ImportSummary } from '@runge-bot/contracts/channels';
import { apiDownload, apiUpload } from '../api/apiClient';
import { changedQueriesKey } from '../api/keys';
import { useCurrentChannel } from '../channel/currentChannel';
import { findDiscordChannel, useDiscord } from '../content/discord/useDiscord';
import { eventListSchema } from '../content/events/events';
import { channelPath, useChannelQuery } from '../content/resources';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { cn } from '../ui/cn';
import { Checkbox, controlClass, Field, FormActions, Hint } from '../ui/form';
import { PageHeader } from '../ui/layout';
import { Alert, ErrorMessage, Success } from '../ui/messages';
import { GuideLink } from '../docs/GuideLink';
import { SettingsTabs } from './SettingsTabs';

/** Saves the channel's export archive, the same one `yarn export` writes. */
const ExportCard = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const download = async () => {
    setPending(true);
    setError(undefined);
    try {
      const file = URL.createObjectURL(await apiDownload(channelPath(channel.id, 'export')));
      const link = document.createElement('a');
      link.href = file;
      link.download = `${channel.name}.zip`;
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
  const hasReplaced = Object.values(summary).some(({ replaced }) => (replaced ?? 0) > 0);
  return (
  <div className="data-table-wrap">
    <table className="data-table" aria-label={t('data.summary.label')}>
      <thead><tr><th>{t('data.summary.part')}</th><th>{t('data.summary.added')}</th>{hasReplaced && <th>{t('data.summary.replaced')}</th>}<th>{t('data.summary.skipped')}</th></tr></thead>
      <tbody>
        {Object.entries(summary).map(([part, { added, skipped }]) => (
          <tr key={part}>
            <td data-label={t('data.summary.part')} className="font-medium">{t(`data.summary.parts.${part}`, { defaultValue: part })}</td>
            <td data-label={t('data.summary.added')} className="text-ok tabular-nums">{added}</td>
            {hasReplaced && <td data-label={t('data.summary.replaced')} className="text-ok tabular-nums">{summary[part as keyof ImportSummary].replaced ?? 0}</td>}
            <td data-label={t('data.summary.skipped')} className="text-fg-muted tabular-nums">{skipped}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
  );
};

const commandListSchema = z.array(commandSchema);

/** After an import: the Discord channels that commands and events name and are not connected here. */
const MissingDiscord = () => {
  const { t, i18n } = useTranslation();
  const channel = useCurrentChannel();
  const discord = useDiscord(channel.id);
  const commands = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands'), commandListSchema);
  const events = useChannelQuery(channel.id, 'events', channelPath(channel.id, 'events'), eventListSchema);
  if (!discord.data || !commands.data || !events.data) return null;
  const missing = [...commands.data.map(({ definition }) => definition.discord), ...events.data.map((event) => event.discord)]
    .flatMap((config) => (config && !findDiscordChannel(discord.data.channels, config) ? [config.channelName ?? ''] : []));
  if (!missing.length) return null;
  const names = [...new Set(missing.filter(Boolean).map((name) => `#${name}`))];
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-soft">
      <TriangleAlert className="size-4 shrink-0 text-warn" aria-hidden />
      {names.length ? t('discord.missing', { names: new Intl.ListFormat(i18n.language).format(names) }) : t('discord.notConnectedAny')}
      <Link className="font-semibold text-accent hover:underline" to="/channels/$channelId/discord" params={{ channelId: channel.id }}>{t('ideas.connectDiscord')}</Link>
    </p>
  );
};

/** Imports data without deleting sections that are absent from the file. */
const ImportCard = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const id = useId();
  const queryClient = useQueryClient();
  const importFile = useMutation({
    mutationFn: ({ file, replace }: { file: File; replace: boolean }) => apiUpload(
      `${channelPath(channel.id, 'import')}${replace ? '?replaceCommands=true' : ''}`, file, importSummarySchema, { named: false },
    ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: changedQueriesKey(channel.id, 'import') }),
  });
  const [file, setFile] = useState<File>();
  const [replaceCommands, setReplaceCommands] = useState(false);
  const [fileError, setFileError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    importFile.reset();
    if (!file) {
      setFileError(t('data.import.chooseFile'));
      return;
    }
    setFileError(undefined);
    importFile.mutate({ file, replace: replaceCommands });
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
            accept=".zip,application/zip,.json,application/json"
            onChange={(event) => { setFile(event.target.files?.[0]); setReplaceCommands(false); setFileError(undefined); importFile.reset(); }}
          />
        </Field>
        <div className="flex flex-col gap-1">
          <Checkbox checked={replaceCommands} onChange={(event) => setReplaceCommands(event.target.checked)} aria-describedby={`${id}-replace-commands`}>
            {t('data.import.replaceCommands')}
          </Checkbox>
          <Hint id={`${id}-replace-commands`}>
            {replaceCommands ? t('data.import.replaceCommandsHint') : t('data.import.addHint')}
          </Hint>
        </div>
        {fileError && <Alert>{fileError}</Alert>}
        <ErrorMessage error={importFile.error} />
        {importFile.data && (
          <>
            <Success>{t('data.import.done')}</Success>
            <MissingDiscord />
            <SummaryTable summary={importFile.data} />
          </>
        )}
        <FormActions>
          <Button type="submit" variant="primary" disabled={importFile.isPending}>
            <Upload aria-hidden />
            {t('data.import.button')}
          </Button>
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
    <PageHeader title={t('settings.title')} description={t('data.description')} actions={<GuideLink page="channel" section="data" />} />
    <SettingsTabs />
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <ExportCard />
      <ImportCard />
    </div>
  </>
  );
};
