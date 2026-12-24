import { Link } from '@tanstack/react-router';
import { CornerDownRight, Download, Info, MessageCircle, Pencil, Plus, Timer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { reactionSchema, type Reaction } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button, buttonVariants } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { EmptyState, PageHeader } from '../../ui/layout';
import { ErrorMessage } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { GuideLink, RecipeLink } from '../../docs/GuideLink';
import { RecipeSpotlight } from '../../docs/RecipeSpotlight';
import { exportFileName, useExportArchive } from '../exportArchive';
import { GuideHelpLabel, useFirstCreateGuide } from '../FirstCreateGuide';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';
import { SearchBar, useSearchFilter } from '../searchFilter';
import { PhraseBubble, ReactionOrCommand } from './PhraseBubble';

export const reactionListSchema = z.array(reactionSchema);

const ReactionRow = ({ channelId, canExport, reaction }: { channelId: string; canExport: boolean; reaction: Reaction }) => {
  const { t } = useTranslation();
  const remove = useChannelWrite(channelId, 'reactions');
  const exporter = useExportArchive();
  const { report } = useResultToast();
  const id = String(reaction.id);
  const name = reaction.phrases[0]!;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2">
        <div className="flex flex-wrap gap-1.5">{reaction.phrases.map((phrase) => <PhraseBubble key={phrase}>{phrase}</PhraseBubble>)}</div>
        <p className="m-0 flex gap-2 font-mono text-[13px] leading-relaxed text-fg-soft">
          <CornerDownRight className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
          <span className="min-w-0 [overflow-wrap:anywhere]">{reaction.action}</span>
        </p>
        <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
          <span className="inline-flex items-center gap-1"><Timer className="size-3.5" aria-hidden />{t('reactions.wait', { count: reaction.cooldownSeconds })}</span>
          {reaction.description && <span className="[overflow-wrap:anywhere]">{reaction.description}</span>}
        </p>
      </div>
      <div className="flex gap-1">
        {canExport && (
          <Button
            variant="ghost"
            size="iconSm"
            aria-label={t('reactions.exportLabel', { name })}
            title={t('reactions.export')}
            disabled={exporter.pending}
            onClick={() => void exporter.download(channelPath(channelId, 'export', 'reactions', id), exportFileName(`reaction-${id}`))}
          >
            <Download aria-hidden />
          </Button>
        )}
        <Link
          className={buttonVariants({ variant: 'secondary', size: 'iconSm' })}
          to="/channels/$channelId/reactions/$reactionId"
          params={{ channelId, reactionId: id }}
          aria-label={t('reactions.editLabel', { name })}
          title={t('common.edit')}
        >
          <Pencil aria-hidden />
        </Link>
        <ConfirmButton
          iconOnly
          label={t('reactions.deleteLabel', { name })}
          question={t('reactions.deleteQuestion', { name })}
          pending={remove.isPending}
          onConfirm={() => void report(remove.mutateAsync({ path: channelPath(channelId, 'reactions', id), method: 'DELETE' }), t('toast.reactionDeleted', { name }))}
        />
      </div>
    </li>
  );
};

/** The channel's reactions: what the bot does when a message starts with a phrase, without the ! of the commands. */
export const ReactionsPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const firstCreate = useFirstCreateGuide(channel.id, 'reactions');
  const [search, setSearch] = useSearchFilter();
  const reactions = useChannelQuery(channel.id, 'reactions', channelPath(channel.id, 'reactions'), reactionListSchema);
  const text = search.trim().toLowerCase();
  const shown = (reactions.data ?? []).filter((reaction) => (
    !text || [...reaction.phrases, reaction.action, reaction.description].some((value) => value.toLowerCase().includes(text))
  ));
  // Imported or created before in another browser: whoever has reactions already knows how they work.
  const begin = () => { if (reactions.data?.length === 0) firstCreate.begin(); };
  const help = (
    <Link className={buttonVariants({ variant: 'secondary' })} to="/channels/$channelId/reactions/new" params={{ channelId: channel.id }} onClick={firstCreate.openThere}><GuideHelpLabel /></Link>
  );
  const newReaction = (
    <Link className={buttonVariants({ variant: 'primary' })} to="/channels/$channelId/reactions/new" params={{ channelId: channel.id }} onClick={begin}>
      <Plus aria-hidden />
      {t('reactions.new')}
    </Link>
  );
  return (
    <>
      <PageHeader title={t('reactions.title')} description={t('reactions.description')} actions={<><GuideLink page="reactions" /><RecipeLink group="basics" />{help}{newReaction}</>} />
      <RecipeSpotlight group="basics" topic="reactions" />
      <Card aria-label={t('reactions.title')}>
        <SearchBar
          id="reaction-search"
          label={t('reactions.search')}
          placeholder={t('reactions.searchPlaceholder')}
          value={search}
          onChange={setSearch}
        />
        <p className="m-0 flex items-start gap-2 text-sm text-fg-muted">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('reactions.howItWorks')}
        </p>
        {reactions.isPending && <TableSkeleton />}
        <ErrorMessage error={reactions.error} />
        {reactions.data?.length === 0 && (
          <>
            <EmptyState icon={<MessageCircle />} title={t('reactions.emptyTitle')} secondaryAction={<RecipeLink group="basics" />}>{t('reactions.emptyText')}</EmptyState>
            <ReactionOrCommand channelId={channel.id} />
          </>
        )}
        {reactions.data && reactions.data.length > 0 && shown.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('reactions.noMatch')}</p>}
        {shown.length > 0 && (
          <ul aria-label={t('reactions.title')} className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {shown.map((reaction) => <ReactionRow key={reaction.id} channelId={channel.id} canExport={channel.access === 'broadcaster'} reaction={reaction} />)}
          </ul>
        )}
      </Card>
    </>
  );
};
