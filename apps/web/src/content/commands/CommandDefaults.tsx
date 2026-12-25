import { Braces } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { commandDefaultsSchema, type CommandDefaults as Defaults } from '@runge-bot/contracts/channels';
import { Button } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Field, FormActions, FormRow, Input, Textarea } from '../../ui/form';
import { ErrorMessage } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';
import { parseJsonObject } from './commandForm';

type Entry = Defaults[number];

const valuesText = (values: Entry['values']): string => JSON.stringify(values);

const removePath = (channelId: string, alias: string, { targetField, lookupValue }: Entry): string => (
  `${channelPath(channelId, 'commands', alias, 'defaults')}?${new URLSearchParams({ targetField, lookupValue }).toString()}`
);

const AddDefault = ({ channelId, alias }: { channelId: string; alias: string }) => {
  const { t } = useTranslation();
  const id = useId();
  const save = useChannelWrite(channelId, 'commands');
  const [targetField, setTargetField] = useState('$result');
  const [lookupValue, setLookupValue] = useState('');
  const [values, setValues] = useState('');
  const { failed, report } = useResultToast();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    let parsed: Record<string, unknown>;
    try {
      parsed = parseJsonObject(values, t('defaults.add.valuesField'));
    } catch (error) {
      failed((error as Error).message);
      return;
    }
    void report(save.mutateAsync(
      { path: channelPath(channelId, 'commands', alias, 'defaults'), method: 'PUT', body: { targetField, lookupValue, values: parsed } },
      { onSuccess: () => { setLookupValue(''); setValues(''); } },
    ), t('toast.defaultSaved'));
  };

  return (
    <form className="flex flex-col gap-4 rounded-xl border border-line bg-bg/40 p-4" onSubmit={submit} aria-label={t('defaults.add.title')}>
      <h3 className="m-0 text-sm font-semibold text-fg">{t('defaults.add.title')}</h3>
      <FormRow>
        <Field label={t('defaults.add.field')} htmlFor={`${id}-field`} hint={t('defaults.add.fieldHint')}>
          <Input id={`${id}-field`} className="font-mono" value={targetField} onChange={(event) => setTargetField(event.target.value)} required />
        </Field>
        <Field label={t('defaults.add.lookup')} htmlFor={`${id}-lookup`}>
          <Input id={`${id}-lookup`} value={lookupValue} onChange={(event) => setLookupValue(event.target.value)} required />
        </Field>
      </FormRow>
      <Field label={t('defaults.add.values')} htmlFor={`${id}-values`}>
        <Textarea
          id={`${id}-values`}
          value={values}
          placeholder={'{ "$result": "Gold" }'}
          onChange={(event) => setValues(event.target.value)}
          required
        />
      </Field>
      <FormActions>
        <Button type="submit" disabled={save.isPending}>{t('defaults.add.save')}</Button>
      </FormActions>
    </form>
  );
};

/**
 * The default values of a command: what it answers, or the arguments it uses, for a given lookup key. Hidden while they
 * are not `useful` to it, unless it has some.
 */
export const CommandDefaults = ({ channelId, alias, useful }: { channelId: string; alias: string; useful: boolean }) => {
  const { t } = useTranslation();
  const defaults = useChannelQuery(channelId, 'commands', channelPath(channelId, 'commands', alias, 'defaults'), commandDefaultsSchema);
  const remove = useChannelWrite(channelId, 'commands');
  const { report } = useResultToast();
  if (!useful && !defaults.data?.length) return null;
  return (
    <Card id="defaultvalues" aria-labelledby="defaults-title">
      <CardHeader
        id="defaults-title"
        title={t('defaults.title')}
        icon={<Braces aria-hidden />}
        description={t('defaults.description')}
      />
      {defaults.isPending && <TableSkeleton rows={2} />}
      <ErrorMessage error={defaults.error} />
      {defaults.data?.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('defaults.none')}</p>}
      {defaults.data && defaults.data.length > 0 && (
        <div className="data-table-wrap">
          <table className="data-table">
            <colgroup><col className="w-[20%]" /><col className="w-[22%]" /><col /><col className="w-[64px]" /></colgroup>
            <thead><tr><th>{t('defaults.columns.field')}</th><th>{t('defaults.columns.argument')}</th><th>{t('defaults.columns.values')}</th><th><span className="visually-hidden">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {defaults.data.map((entry) => (
                <tr key={`${entry.targetField}\n${entry.lookupValue}`}>
                  <td data-label={t('defaults.columns.field')} className="font-mono text-[13px] font-semibold text-accent">{entry.targetField}</td>
                  <td data-label={t('defaults.columns.argument')} className="[overflow-wrap:anywhere]">{entry.lookupValue}</td>
                  <td data-label={t('defaults.columns.values')} className="font-mono text-[12.5px] [overflow-wrap:anywhere] text-fg-soft">{valuesText(entry.values)}</td>
                  <td data-actions="">
                    <div className="flex justify-end">
                      <ConfirmButton
                        iconOnly
                        label={t('defaults.deleteLabel', { field: entry.targetField, lookup: entry.lookupValue })}
                        question={t('defaults.deleteQuestion')}
                        pending={remove.isPending}
                        onConfirm={() => void report(remove.mutateAsync({ path: removePath(channelId, alias, entry), method: 'DELETE' }), t('toast.defaultDeleted'))}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AddDefault channelId={channelId} alias={alias} />
    </Card>
  );
};
