import { KeyRound, Lock, Plus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useCurrentChannel } from '../../channel/currentChannel';
import { SettingsTabs } from '../../channelAdmin/SettingsTabs';
import { Button } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Field, FormActions, FormRow, Input } from '../../ui/form';
import { EmptyState, PageHeader } from '../../ui/layout';
import { ErrorMessage, Success } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { GuideLink } from '../../docs/GuideLink';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';

const variableNamesSchema = z.object({ names: z.array(z.string()) });

const SetVariable = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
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
    <form className="flex flex-col gap-4" onSubmit={submit} aria-label={t('variables.set.title')}>
      <FormRow>
        <Field label={t('common.name')} htmlFor={`${id}-name`} hint={t('variables.set.nameHint')}>
          <Input
            id={`${id}-name`}
            className="font-mono uppercase"
            placeholder="API_KEY"
            value={name}
            onChange={(event) => { setName(event.target.value); setSaved(undefined); }}
            required
          />
        </Field>
        <Field label={t('variables.set.value')} htmlFor={`${id}-value`} hint={t('variables.set.valueHint')}>
          <Input
            id={`${id}-value`}
            type="password"
            autoComplete="off"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            required
          />
        </Field>
      </FormRow>
      <ErrorMessage error={save.error} />
      <FormActions>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          <Plus aria-hidden />
          {t('variables.set.save')}
        </Button>
        {saved && <Success>{t('variables.set.saved', { name: saved })}</Success>}
      </FormActions>
    </form>
  );
};

const VariableRow = ({ channelId, name }: { channelId: string; name: string }) => {
  const { t } = useTranslation();
  const remove = useChannelWrite(channelId, 'variables');
  return (
    <tr>
      <td data-label={t('variables.column')}>
        <span className="inline-flex items-center gap-2 font-mono text-[13px] font-semibold text-accent">
          <Lock className="size-3.5 text-fg-muted" aria-hidden />
          {`{${name}}`}
        </span>
      </td>
      <td data-actions="">
        <div className="flex justify-end">
          <ConfirmButton
            iconOnly
            label={t('variables.deleteLabel', { name })}
            question={t('variables.deleteQuestion', { name })}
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
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const variables = useChannelQuery(channel.id, 'variables', channelPath(channel.id, 'variables'), variableNamesSchema);
  return (
    <>
      <PageHeader
        title={t('settings.title')}
        description={t('variables.description')}
        actions={<GuideLink page="variables" />}
      />
      <SettingsTabs />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card aria-label={t('variables.listLabel')}>
          <CardHeader title={t('variables.stored')} icon={<KeyRound aria-hidden />} />
          {variables.isPending && <TableSkeleton rows={3} />}
          <ErrorMessage error={variables.error} />
          {variables.data?.names.length === 0 && <EmptyState icon={<KeyRound />} title={t('variables.empty')} />}
          {variables.data && variables.data.names.length > 0 && (
            <div className="data-table-wrap">
              <table className="data-table">
                <colgroup><col /><col className="w-[64px]" /></colgroup>
                <thead><tr><th>{t('variables.column')}</th><th><span className="visually-hidden">{t('common.actions')}</span></th></tr></thead>
                <tbody>{variables.data.names.map((name) => <VariableRow key={name} channelId={channel.id} name={name} />)}</tbody>
              </table>
            </div>
          )}
        </Card>
        <Card aria-label={t('variables.set.title')}>
          <CardHeader title={t('variables.set.title')} icon={<Plus aria-hidden />} />
          <SetVariable channelId={channel.id} />
        </Card>
      </div>
    </>
  );
};
