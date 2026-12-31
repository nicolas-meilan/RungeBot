import { Link } from '@tanstack/react-router';
import { Clock, Download, Info, Pencil, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import i18n from '../../i18n';
import { timerSchema, type Timer } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Badge } from '../../ui/Badge';
import { Button, buttonVariants } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { EmptyState, PageHeader } from '../../ui/layout';
import { ErrorMessage } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { GuideLink, RecipeLink } from '../../docs/GuideLink';
import { RecipeSpotlight } from '../../docs/RecipeSpotlight';
import { exportFileName, useExportArchive } from '../exportArchive';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';
import { SearchBar, useSearchFilter } from '../searchFilter';
import { GuideHelpLabel, useFirstCreateGuide } from '../FirstCreateGuide';

export const timerListSchema = z.array(timerSchema);

export const everyLabel = (minutes: number): string => i18n.t('timers.every', { count: minutes });

const TimerRow = ({ channelId, canExport, timer }: { channelId: string; canExport: boolean; timer: Timer }) => {
  const { t } = useTranslation();
  const remove = useChannelWrite(channelId, 'timers');
  const exporter = useExportArchive();
  const { report } = useResultToast();
  return (
    <tr>
      <td data-label={t('timers.columns.timer')} className="font-semibold [overflow-wrap:anywhere] text-fg">{timer.name}</td>
      <td data-label={t('timers.columns.every')}><Badge tone="accent">{everyLabel(timer.intervalMinutes)}</Badge>
        {timer.minChatLines > 0 && <span className="mt-1 block text-xs text-fg-muted">{t('timers.minChatLines', { count: timer.minChatLines })}</span>}
      </td>
      <td data-label={t('common.action')} className="font-mono text-[13px] [overflow-wrap:anywhere] text-fg-soft">{timer.action}</td>
      <td data-label={t('common.description')} className="text-fg-soft">{timer.description || <span className="text-fg-muted">—</span>}</td>
      <td data-actions="">
        <div className="flex justify-end gap-1">
          {canExport && (
            <Button
              variant="ghost"
              size="iconSm"
              aria-label={t('timers.exportLabel', { name: timer.name })}
              title={t('timers.export')}
              disabled={exporter.pending}
              onClick={() => void exporter.download(channelPath(channelId, 'export', 'timers', timer.name), exportFileName(timer.name))}
            >
              <Download aria-hidden />
            </Button>
          )}
          <Link
            className={buttonVariants({ variant: 'secondary', size: 'iconSm' })}
            to="/channels/$channelId/timers/$name"
            params={{ channelId: String(channelId), name: timer.name }}
            aria-label={t('timers.editLabel', { name: timer.name })}
            title={t('common.edit')}
          >
            <Pencil aria-hidden />
          </Link>
          <ConfirmButton
            iconOnly
            label={t('timers.deleteLabel', { name: timer.name })}
            question={t('timers.deleteQuestion', { name: timer.name })}
            pending={remove.isPending}
            onConfirm={() => void report(remove.mutateAsync({ path: channelPath(channelId, 'timers', timer.name), method: 'DELETE' }), t('toast.timerDeleted', { name: timer.name }))}
          />
        </div>
      </td>
    </tr>
  );
};

/** The channel's timers: actions the bot runs every N minutes while the stream is live. */
export const TimersPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const firstCreate = useFirstCreateGuide(String(channel.id), 'timers');
  const [search, setSearch] = useSearchFilter();
  const timers = useChannelQuery(channel.id, 'timers', channelPath(channel.id, 'timers'), timerListSchema);
  const text = search.trim().toLowerCase();
  const shown = (timers.data ?? []).filter((timer) => (
    !text || [timer.name, timer.action, timer.description].some((value) => value.toLowerCase().includes(text))
  ));
  const help = (
    <Link className={buttonVariants({ variant: 'secondary' })} to="/channels/$channelId/timers/new" params={{ channelId: String(channel.id) }} onClick={firstCreate.openThere}><GuideHelpLabel /></Link>
  );
  const newTimer = (
    <Link className={buttonVariants({ variant: 'primary' })} to="/channels/$channelId/timers/new" params={{ channelId: String(channel.id) }} onClick={firstCreate.begin}>
      <Plus aria-hidden />
      {t('timers.new')}
    </Link>
  );
  return (
    <>
      <PageHeader title={t('timers.title')} description={t('timers.description')} actions={<><GuideLink page="timers" /><RecipeLink group="events" />{help}{newTimer}</>} />
      <RecipeSpotlight group="events" topic="timers" />
      <Card aria-label={t('timers.title')}>
        <SearchBar
          id="timer-search"
          label={t('timers.search')}
          placeholder={t('timers.searchPlaceholder')}
          value={search}
          onChange={setSearch}
        />
        <p className="m-0 flex items-center gap-2 text-sm text-fg-muted">
          <Info className="size-4 shrink-0" aria-hidden />
          {t('timers.liveOnly')}
        </p>
        {timers.isPending && <TableSkeleton />}
        <ErrorMessage error={timers.error} />
        {timers.data?.length === 0 && <EmptyState icon={<Clock />} title={t('timers.emptyTitle')} secondaryAction={<RecipeLink group="events" />}>{t('timers.emptyText')}</EmptyState>}
        {timers.data && timers.data.length > 0 && shown.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('timers.noMatch')}</p>}
        {shown.length > 0 && (
          <div className="data-table-wrap">
            <table className="data-table">
              <colgroup><col className="w-[16%]" /><col className="w-[16%]" /><col /><col className="w-[20%]" /><col className="w-[92px]" /></colgroup>
              <thead><tr><th>{t('timers.columns.timer')}</th><th>{t('timers.columns.every')}</th><th>{t('common.action')}</th><th>{t('common.description')}</th><th><span className="visually-hidden">{t('common.actions')}</span></th></tr></thead>
              <tbody>{shown.map((timer) => <TimerRow key={timer.name} channelId={channel.id} canExport={channel.access === 'broadcaster'} timer={timer} />)}</tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
};
