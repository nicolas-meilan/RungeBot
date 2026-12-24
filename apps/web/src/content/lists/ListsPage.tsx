import { Link, useNavigate } from '@tanstack/react-router';
import { Download, ListChecks, Plus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { List } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { StatusPill } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { allowNextUnsavedNavigation, UnsavedChangesGuard } from '../../ui/UnsavedChangesGuard';
import { Card } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Field, Input } from '../../ui/form';
import { EmptyState, PageHeader } from '../../ui/layout';
import { ErrorMessage, explainError } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { GuideLink, RecipeLink } from '../../docs/GuideLink';
import { RecipeSpotlight } from '../../docs/RecipeSpotlight';
import { exportFileName, useExportArchive } from '../exportArchive';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';
import { SearchBar, useSearchFilter } from '../searchFilter';
import { expirationLabel, listListSchema } from './lists';
import { FirstCreateCoach, GuideHelpButton, useFirstCreateGuide } from '../FirstCreateGuide';

/** Opens or closes a list: while closed, commands cannot add items. */
export const AvailabilityButton = ({ channelId, list }: { channelId: string; list: List }) => {
  const { t } = useTranslation();
  const write = useChannelWrite(channelId, 'lists');
  const { report } = useResultToast();
  return (
    <button
      type="button"
      className="cursor-pointer rounded-full border-0 bg-transparent p-0 transition-opacity hover:opacity-80 disabled:opacity-50 justify-center flex items-center"
      aria-pressed={list.isAvailable}
      aria-label={t('lists.openLabel', { name: list.name })}
      title={list.isAvailable ? t('lists.closeTitle') : t('lists.openTitle')}
      disabled={write.isPending}
      onClick={() => void report(
        write.mutateAsync({ path: channelPath(channelId, 'lists', list.name, 'availability'), method: 'PUT', body: { available: !list.isAvailable } }),
        t(list.isAvailable ? 'toast.listClosed' : 'toast.listOpened', { name: list.name }),
      )}
    >
      <StatusPill on={list.isAvailable}>{list.isAvailable ? t('lists.open') : t('lists.closed')}</StatusPill>
    </button>
  );
};

const ListRow = ({ channelId, canExport, list }: { channelId: string; canExport: boolean; list: List }) => {
  const { t } = useTranslation();
  const remove = useChannelWrite(channelId, 'lists');
  const exporter = useExportArchive();
  const { report } = useResultToast();
  return (
    <tr>
      <td data-label={t('lists.columns.list')} className="font-semibold [overflow-wrap:anywhere]">
        <Link to="/channels/$channelId/lists/$name" params={{ channelId: String(channelId), name: list.name }}>{list.name}</Link>
      </td>
      <td data-label={t('lists.columns.items')} className="tabular-nums">{list.items.length}</td>
      <td data-label={t('lists.columns.status')}><AvailabilityButton channelId={channelId} list={list} /></td>
      <td data-label={t('lists.columns.expire')} className="text-fg-soft">{expirationLabel(list.expiration)}</td>
      <td data-actions="">
        <div className="flex justify-end gap-1">
          {canExport && (
            <Button
              variant="ghost"
              size="iconSm"
              aria-label={t('lists.exportLabel', { name: list.name })}
              title={t('lists.export')}
              disabled={exporter.pending}
              onClick={() => void exporter.download(channelPath(channelId, 'export', 'lists', list.name), exportFileName(list.name))}
            >
              <Download aria-hidden />
            </Button>
          )}
          <ConfirmButton
            iconOnly
            label={t('lists.deleteLabel', { name: list.name })}
            question={t('lists.deleteQuestion', { name: list.name })}
            pending={remove.isPending}
            onConfirm={() => void report(remove.mutateAsync({ path: channelPath(channelId, 'lists', list.name), method: 'DELETE' }), t('toast.listDeleted', { name: list.name }))}
          />
        </div>
      </td>
    </tr>
  );
};

const NewList = ({ channelId, onCreated }: { channelId: string; onCreated: (name: string) => void }) => {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const create = useChannelWrite(channelId, 'lists');
  const firstCreate = useFirstCreateGuide(String(channelId), 'lists');
  const [name, setName] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const listName = name.trim().replace(/\s+/g, '_');
    create.mutate(
      { path: channelPath(channelId, 'lists', name.trim()), method: 'PUT', body: {} },
      {
        onSuccess: () => {
          allowNextUnsavedNavigation();
          firstCreate.complete();
          setName('');
          onCreated(listName);
          showToast({
            tone: 'success',
            title: t('toast.listAdded.title', { name: listName }),
            description: t('toast.listAdded.description'),
            target: { to: '/channels/$channelId/lists/$name', params: { channelId: String(channelId), name: listName } },
          });
          void navigate({
            to: '/channels/$channelId/lists',
            params: { channelId: String(channelId) },
            search: { search: listName },
            replace: true,
          });
        },
        onError: (error) => showToast({
          tone: 'error',
          title: t('toast.listError.title', { reason: explainError(error) }),
        }),
      },
    );
  };
  return (
    <>
    <FirstCreateCoach key={firstCreate.opened} resource="lists" active={firstCreate.active} again={firstCreate.again} onClose={firstCreate.dismiss} />
    <UnsavedChangesGuard dirty={!create.isSuccess && name.trim().length > 0} />
    <form className="flex flex-col gap-3" onSubmit={submit} aria-label={t('lists.createLabel')}>
      <div className="flex flex-wrap items-end gap-2.5">
        <Field label={t('lists.newLabel')} htmlFor={`${id}-name`} className="w-full sm:w-80">
          <Input id={`${id}-name`} data-first-create={firstCreate.active ? 'lists-name' : undefined} placeholder={t('lists.newPlaceholder')} value={name} onFocus={firstCreate.begin} onChange={(event) => setName(event.target.value)} required />
        </Field>
        <Button type="submit" variant="primary" disabled={create.isPending} data-first-create={firstCreate.active ? 'lists-save' : undefined}>
          <Plus aria-hidden />
          {t('lists.create')}
        </Button>
      </div>
    </form>
    </>
  );
};

/** The channel's lists: queues, giveaways, anything commands keep items in. */
export const ListsPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const [search, setSearch] = useSearchFilter();
  const lists = useChannelQuery(channel.id, 'lists', channelPath(channel.id, 'lists'), listListSchema);
  const text = search.trim().toLowerCase();
  const normalizedText = text.replace(/\s+/g, '_');
  const shown = (lists.data ?? []).filter((list) => {
    if (!text) return true;
    const listName = list.name.toLowerCase();
    return listName.includes(text) || listName.replace(/\s+/g, '_').includes(normalizedText);
  });
  return (
    <>
      <PageHeader title={t('lists.title')} description={t('lists.description')} actions={<><GuideLink page="lists" /><RecipeLink group="lists" /><GuideHelpButton channelId={channel.id} resource="lists" /></>} />
      <RecipeSpotlight group="lists" topic="lists" />
      <Card aria-label={t('lists.title')}>
        <NewList channelId={channel.id} onCreated={setSearch} />
        <SearchBar
          id="list-search"
          label={t('lists.search')}
          placeholder={t('lists.searchPlaceholder')}
          value={search}
          onChange={setSearch}
        />
        {lists.isPending && <TableSkeleton />}
        <ErrorMessage error={lists.error} />
        {lists.data?.length === 0 && (
          <EmptyState icon={<ListChecks />} title={t('lists.emptyTitle')} secondaryAction={<RecipeLink group="lists" />}>{t('lists.emptyText')}</EmptyState>
        )}
        {lists.data && lists.data.length > 0 && shown.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('lists.noMatch')}</p>}
        {shown.length > 0 && (
          <div className="data-table-wrap">
            <table className="data-table">
              <colgroup><col /><col className="w-[12%]" /><col className="w-[16%]" /><col className="w-[22%]" /><col className="w-[64px]" /></colgroup>
              <thead><tr><th>{t('lists.columns.list')}</th><th>{t('lists.columns.items')}</th><th>{t('lists.columns.status')}</th><th>{t('lists.columns.expire')}</th><th><span className="visually-hidden">{t('common.actions')}</span></th></tr></thead>
              <tbody>{shown.map((list) => <ListRow key={list.name} channelId={channel.id} canExport={channel.access === 'broadcaster'} list={list} />)}</tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
};
