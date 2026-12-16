import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Hourglass, Inbox, Pencil, Rows3, Zap } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { List } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Checkbox, Field, FormActions, FormRow, Input, Textarea } from '../../ui/form';
import { BackIcon, backLinkClass, EmptyState, PageHeader, Stack } from '../../ui/layout';
import i18n from '../../i18n';
import { Alert, ErrorMessage, Success } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { parseJsonObject } from '../commands/commandForm';
import { EditorGuide } from '../../docs/EditorGuide';
import { GuideLink } from '../../docs/GuideLink';
import { TemplateHelp, useTemplateField } from '../../docs/TemplateHelp';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { AvailabilityButton } from './ListsPage';
import { cellText, expirationLabel, extraFields, listListSchema, TIMESTAMP_FIELD, type ListItem } from './lists';

/** The fields of an item that can change: all but its key and the time it was added. */
const editableFields = (item: ListItem): Record<string, unknown> => Object.fromEntries(
  Object.entries(item).filter(([field]) => field !== 'key' && field !== TIMESTAMP_FIELD),
);

const Expiration = ({ channelId, list }: { channelId: string; list: List }) => {
  const { t } = useTranslation();
  const id = useId();
  const save = useChannelWrite(channelId, 'lists');
  const [minutes, setMinutes] = useState(list.expiration ? String(list.expiration.minutes) : '');
  const [action, setAction] = useState(list.expiration?.action ?? '');
  const { attach: attachAction, target: actionTarget } = useTemplateField<HTMLTextAreaElement>(action, setAction);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const expiration = minutes.trim() ? { minutes: Number(minutes), action } : null;
    save.mutate({ path: channelPath(channelId, 'lists', list.name), method: 'PUT', body: { expiration } });
  };
  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`}>
      <Card>
        <CardHeader id={`${id}-title`} title={t('list.expiration.title', { label: expirationLabel(list.expiration) })} icon={<Hourglass aria-hidden />} />
        <EditorGuide kind="expiration" contexts={['expiration']} target={actionTarget} compact={Boolean(list.expiration)} />
        <Field
          label={t('list.expiration.minutes')}
          htmlFor={`${id}-minutes`}
          hint={t('list.expiration.minutesHint')}
        >
          <Input
            id={`${id}-minutes`}
            className="sm:max-w-60"
            type="number"
            min={1}
            step={1}
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </Field>
        <Field
          label={t('list.expiration.action')}
          labelAction={<TemplateHelp contexts={['expiration']} target={actionTarget} />}
          htmlFor={`${id}-action`}
          hint={t('list.expiration.actionHint')}
        >
          <Textarea ref={attachAction} id={`${id}-action`} value={action} onChange={(event) => setAction(event.target.value)} />
        </Field>
        <ErrorMessage error={save.error} />
        <FormActions>
          <Button type="submit" disabled={save.isPending}>{t('list.expiration.save')}</Button>
          {save.isSuccess && <Success>{t('common.saved')}</Success>}
        </FormActions>
      </Card>
    </form>
  );
};

const ListActions = ({ channelId, list }: { channelId: string; list: List }) => {
  const { t } = useTranslation();
  const id = useId();
  const save = useChannelWrite(channelId, 'lists');
  const [onAddAction, setOnAddAction] = useState(list.onAddAction ?? '');
  const [onRemoveAction, setOnRemoveAction] = useState(list.onRemoveAction ?? '');
  const [denyDuplicateKeys, setDenyDuplicateKeys] = useState(list.denyDuplicateKeys);
  const { attach: attachAdd, target: addTarget } = useTemplateField<HTMLTextAreaElement>(onAddAction, setOnAddAction);
  const { attach: attachRemove, target: removeTarget } = useTemplateField<HTMLTextAreaElement>(onRemoveAction, setOnRemoveAction);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({ path: channelPath(channelId, 'lists', list.name), method: 'PUT', body: { denyDuplicateKeys, onAddAction, onRemoveAction } });
  };
  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`}>
      <Card>
        <CardHeader id={`${id}-title`} title={t('list.actions.title')} icon={<Zap aria-hidden />} />
        <EditorGuide kind="expiration" contexts={['expiration']} target={addTarget} compact />
        <Field label={t('list.actions.onAdd')} labelAction={<TemplateHelp contexts={['expiration']} target={addTarget} />} htmlFor={`${id}-add`}>
          <Textarea ref={attachAdd} id={`${id}-add`} value={onAddAction} onChange={(event) => setOnAddAction(event.target.value)} />
        </Field>
        <Field label={t('list.actions.onRemove')} labelAction={<TemplateHelp contexts={['expiration']} target={removeTarget} />} htmlFor={`${id}-remove`}>
          <Textarea ref={attachRemove} id={`${id}-remove`} value={onRemoveAction} onChange={(event) => setOnRemoveAction(event.target.value)} />
        </Field>
        <Checkbox checked={denyDuplicateKeys} onChange={(event) => setDenyDuplicateKeys(event.target.checked)}>{t('list.actions.denyDuplicateKeys')}</Checkbox>
        <ErrorMessage error={save.error} />
        <FormActions>
          <Button type="submit" disabled={save.isPending}>{t('list.actions.save')}</Button>
          {save.isSuccess && <Success>{t('common.saved')}</Success>}
        </FormActions>
      </Card>
    </form>
  );
};

/** Adds an item (key and value, plus optional fields), or changes the fields of the one being edited. */
const ItemForm = ({ channelId, list, editing, editingId, onDone }: {
  channelId: string; list: List; editing?: ListItem; editingId?: number; onDone: () => void;
}) => {
  const { t } = useTranslation();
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
      if (fields.trim()) extra = parseJsonObject(fields, t('list.form.fieldsField'));
    } catch (error) {
      setLocalError((error as Error).message);
      return;
    }
    setLocalError(undefined);
    const done = { onSuccess: () => { setKey(''); setValue(''); setFields(''); onDone(); } };
    if (editing) {
      write.mutate({ path: channelPath(channelId, 'lists', list.name, 'items', 'id', String(editingId)), method: 'PATCH', body: { changes: extra } }, done);
    } else {
      write.mutate({ path: channelPath(channelId, 'lists', list.name, 'items'), method: 'POST', body: { item: { ...extra, key, value } } }, done);
    }
  };

  return (
    <form
      className={`flex flex-col gap-4 rounded-xl border p-4 ${editing ? 'border-accent/50 bg-accent-soft/40' : 'border-line bg-bg/40'}`}
      onSubmit={submit}
      aria-label={editing ? t('list.form.editLabel', { key: String(editing.key) }) : t('list.form.addTitle')}
    >
      <h3 className="m-0 text-sm font-semibold text-fg">{editing ? t('list.form.editTitle', { key: String(editing.key) }) : t('list.form.addTitle')}</h3>
      {!editing && (
        <FormRow>
          <Field label={t('list.columns.key')} htmlFor={`${id}-key`}>
            <Input id={`${id}-key`} value={key} onChange={(event) => setKey(event.target.value)} required />
          </Field>
          <Field label={t('list.columns.value')} htmlFor={`${id}-value`}>
            <Input id={`${id}-value`} value={value} onChange={(event) => setValue(event.target.value)} required />
          </Field>
        </FormRow>
      )}
      <Field label={editing ? t('list.form.fields') : t('list.form.moreFields')} htmlFor={`${id}-fields`}>
        <Textarea
          id={`${id}-fields`}
          value={fields}
          placeholder={'{ "rank": "gold" }'}
          onChange={(event) => setFields(event.target.value)}
        />
      </Field>
      {localError && <Alert>{localError}</Alert>}
      <ErrorMessage error={write.error} />
      <FormActions>
        <Button type="submit" variant="primary" disabled={write.isPending}>{editing ? t('list.form.save') : t('list.form.add')}</Button>
        {editing && <Button variant="ghost" onClick={onDone}>{t('common.cancel')}</Button>}
      </FormActions>
    </form>
  );
};

const Items = ({ channelId, list }: { channelId: string; list: List }) => {
  const { t } = useTranslation();
  const remove = useChannelWrite(channelId, 'lists');
  const clean = useChannelWrite(channelId, 'lists');
  const [editingItemId, setEditingItemId] = useState<number>();
  const editingIndex = editingItemId === undefined ? undefined : list.itemIds.findIndex((itemId) => itemId === editingItemId);
  const editing = editingIndex === undefined ? undefined : list.items[editingIndex];
  const fields = extraFields(list.items);
  return (
    <Card aria-labelledby="items-title">
      <CardHeader
        id="items-title"
        title={t('list.items', { count: list.items.length })}
        icon={<Rows3 aria-hidden />}
        actions={list.items.length > 0 && (
          <ConfirmButton
            label={t('list.removeAllLabel', { name: list.name })}
            question={t('list.removeAllQuestion')}
            pending={clean.isPending}
            onConfirm={() => clean.mutate({ path: channelPath(channelId, 'lists', list.name, 'clean'), method: 'POST' })}
          >
            {t('list.removeAll')}
          </ConfirmButton>
        )}
      />
      <ErrorMessage error={clean.error} />
      {list.items.length === 0 ? <EmptyState icon={<Inbox />} title={t('list.empty')} /> : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('list.columns.key')}</th><th>{t('list.columns.value')}</th>
                {fields.map((field) => <th key={field}>{field}</th>)}
                <th>{t('list.columns.added')}</th><th className="w-[92px]"><span className="visually-hidden">{t('common.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((item, index) => {
                const key = String(item.key);
                const itemId = list.itemIds[index];
                const added = item[TIMESTAMP_FIELD];
                return (
                  <tr key={Number.isSafeInteger(itemId) ? itemId : `${key}-${index}`} className={index === editingIndex ? '[&>td]:bg-accent-soft/40' : undefined}>
                    <td data-label={t('list.columns.key')} className="font-semibold [overflow-wrap:anywhere] text-accent">{key}</td>
                    <td data-label={t('list.columns.value')} className="[overflow-wrap:anywhere]">{cellText(item.value)}</td>
                    {fields.map((field) => <td key={field} data-label={field} className="[overflow-wrap:anywhere] text-fg-soft">{cellText(item[field])}</td>)}
                    <td data-label={t('list.columns.added')} className="text-xs text-fg-muted tabular-nums">{typeof added === 'number' ? new Date(added).toLocaleString(i18n.language) : ''}</td>
                    <td data-actions="">
                      <div className="flex justify-end gap-1">
                        <Button size="iconSm" aria-label={t('list.editLabel', { key })} title={t('common.edit')} onClick={() => setEditingItemId(itemId)}>
                          <Pencil aria-hidden />
                        </Button>
                        <ConfirmButton
                          iconOnly
                          label={t('list.removeLabel', { key })}
                          question={t('list.removeQuestion', { key })}
                          pending={remove.isPending}
                          onConfirm={() => remove.mutate({ path: channelPath(channelId, 'lists', list.name, 'items', 'id', String(itemId)), method: 'DELETE' })}
                        >
                          {t('list.remove')}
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
        ? <ItemForm key={`edit-${editingItemId}`} channelId={channelId} list={list} editing={editing} editingId={editingItemId} onDone={() => setEditingItemId(undefined)} />
        : <ItemForm key="add" channelId={channelId} list={list} onDone={() => undefined} />}
    </Card>
  );
};

/** One list: its status, expiration, and items. */
export const ListPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const navigate = useNavigate();
  const [availabilityError, setAvailabilityError] = useState<unknown>();
  const { name } = useParams({ from: '/channels/$channelId/lists/$name' });
  const lists = useChannelQuery(channel.id, 'lists', channelPath(channel.id, 'lists'), listListSchema);
  const remove = useChannelWrite(channel.id, 'lists');
  const list = lists.data?.find((each) => each.name === name);
  return (
    <>
      <PageHeader
        back={(
          <Link className={backLinkClass} to="/channels/$channelId/lists" params={{ channelId: String(channel.id) }}>
            <BackIcon aria-hidden />
            {t('list.back')}
          </Link>
        )}
        title={list ? (
          <span className="inline-flex flex-wrap items-center gap-3">
            <span>{name}</span>
            <AvailabilityButton channelId={channel.id} list={list} onFailure={setAvailabilityError} />
          </span>
        ) : name}
        actions={list && (
          <>
            <GuideLink page="lists" />
            <ConfirmButton
              size="md"
              label={t('lists.deleteLabel', { name: list.name })}
              question={t('lists.deleteQuestion', { name: list.name })}
              pending={remove.isPending}
              onConfirm={() => remove.mutate(
                { path: channelPath(channel.id, 'lists', list.name), method: 'DELETE' },
                { onSuccess: () => void navigate({ to: '/channels/$channelId/lists', params: { channelId: String(channel.id) } }) },
              )}
            >
              {t('list.deleteList')}
            </ConfirmButton>
          </>
        )}
      />
      {lists.isPending && <TableSkeleton />}
      <ErrorMessage error={lists.error ?? remove.error ?? availabilityError} />
      {lists.data && !list && !remove.isPending && <Alert>{t('list.notFound', { name })}</Alert>}
      {list && (
        <Stack>
          <Items channelId={channel.id} list={list} />
          <ListActions channelId={channel.id} list={list} />
          <Expiration channelId={channel.id} list={list} />
        </Stack>
      )}
    </>
  );
};
