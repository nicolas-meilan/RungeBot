import { Link } from '@tanstack/react-router';
import { Download, Gift, Pencil, Plus, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EVENTSUB_EVENT_KEYS, type Event } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Badge } from '../../ui/Badge';
import { Button, buttonVariants } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { cn } from '../../ui/cn';
import { EmptyState, PageHeader } from '../../ui/layout';
import { ErrorMessage } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { GuideLink, RecipeLink } from '../../docs/GuideLink';
import { RecipeSpotlight } from '../../docs/RecipeSpotlight';
import { DiscordWarning } from '../discord/DiscordWarning';
import { exportFileName, useExportArchive } from '../exportArchive';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';
import { SearchBar, useSearchFilter } from '../searchFilter';
import { GuideHelpLabel, useFirstCreateGuide } from '../FirstCreateGuide';
import { eventLabel, eventListSchema, eventSubLabel, eventSubWhen, type EventSource } from './events';

/** A part of the page's card: the Twitch events, or the channel point rewards. */
const SECTION_CLASS = 'flex flex-col gap-4';

const EventActions = ({ channelId, canExport, sourceType, eventKey, event, onFirstSetup }: {
  channelId: string; canExport: boolean; sourceType: EventSource; eventKey: string; event?: Event; onFirstSetup: () => void;
}) => {
  const { t } = useTranslation();
  const remove = useChannelWrite(channelId, 'events');
  const exporter = useExportArchive();
  const { report } = useResultToast();
  const label = eventLabel(sourceType, eventKey);
  return (
    <>
      <div className="flex justify-end gap-1">
        {event && canExport && (
          <Button
            variant="ghost"
            size="iconSm"
            aria-label={t('events.exportLabel', { event: label })}
            title={t('events.export')}
            disabled={exporter.pending}
            onClick={() => void exporter.download(channelPath(channelId, 'export', 'events', sourceType, eventKey), exportFileName(eventKey))}
          >
            <Download aria-hidden />
          </Button>
        )}
        <Link
          className={event ? buttonVariants({ variant: 'secondary', size: 'iconSm' }) : buttonVariants({ variant: 'secondary', size: 'sm' })}
          to="/channels/$channelId/events/$sourceType/$eventKey"
          params={{ channelId: String(channelId), sourceType, eventKey }}
          onClick={() => { if (!event) onFirstSetup(); }}
          aria-label={event ? t('events.editLabel', { event: label }) : t('events.setUpLabel', { event: label })}
          title={event ? t('common.edit') : undefined}
        >
          {event ? <Pencil aria-hidden /> : <><Plus aria-hidden />{t('events.setUp')}</>}
        </Link>
        {event && (
          <ConfirmButton
            iconOnly
            label={t('events.deleteLabel', { event: label })}
            question={t('events.deleteQuestion', { event: label })}
            pending={remove.isPending}
            onConfirm={() => void report(remove.mutateAsync({ path: channelPath(channelId, 'events', sourceType, eventKey), method: 'DELETE' }), t('toast.eventDeleted', { name: label }))}
          />
        )}
      </div>
    </>
  );
};

const ActionCell = ({ event }: { event?: Event }) => {
  const { t } = useTranslation();
  return (
    <td data-label={t('common.action')} className="font-mono text-[13px] [overflow-wrap:anywhere] text-fg-soft">
      {event ? event.action : <Badge className="font-sans">{t('events.notSet')}</Badge>}
    </td>
  );
};

/** The actions of the channel's Twitch events and channel point rewards. */
export const EventsPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const firstCreate = useFirstCreateGuide(String(channel.id), 'events');
  const [search, setSearch] = useSearchFilter();
  const events = useChannelQuery(channel.id, 'events', channelPath(channel.id, 'events'), eventListSchema);
  const find = (sourceType: EventSource, eventKey: string) => events.data?.find((event) => (
    event.sourceType === sourceType && event.eventKey === eventKey
  ));
  // The guide configures an event: the first one that has no action.
  const freeEvent = events.data && EVENTSUB_EVENT_KEYS.find((eventKey) => find('eventsub', eventKey) === undefined);
  const text = search.trim().toLowerCase();
  const matchingEventKeys = EVENTSUB_EVENT_KEYS.filter((eventKey) => {
    if (!text) return true;
    const current = find('eventsub', eventKey);
    return [eventKey, eventSubLabel(eventKey), eventSubWhen(eventKey) ?? '', current?.action ?? '', current?.description ?? '']
      .some((value) => value.toLowerCase().includes(text));
  });
  const orderedEventKeys = [
    ...matchingEventKeys.filter((eventKey) => find('eventsub', eventKey) !== undefined),
    ...matchingEventKeys.filter((eventKey) => find('eventsub', eventKey) === undefined),
  ];
  const rewards = (events.data ?? []).filter((event) => event.sourceType === 'powerup');
  const matchingRewards = rewards.filter((event) => (
    !text || [event.eventKey, event.action, event.description].some((value) => value.toLowerCase().includes(text))
  ));

  return (
    <>
      <PageHeader
        title={t('events.title')}
        description={t('events.description')}
        actions={(
          <>
            <GuideLink page="events" />
            <RecipeLink group="events" />
            {freeEvent
              ? <Link className={buttonVariants({ variant: 'secondary' })} to="/channels/$channelId/events/$sourceType/$eventKey" params={{ channelId: channel.id, sourceType: 'eventsub', eventKey: freeEvent }} onClick={firstCreate.openThere}><GuideHelpLabel /></Link>
              : <Link className={buttonVariants({ variant: 'secondary' })} to="/channels/$channelId/events/new" params={{ channelId: channel.id }} onClick={firstCreate.openThere}><GuideHelpLabel /></Link>}
            <Link className={buttonVariants({ variant: 'primary' })} to="/channels/$channelId/events/new" params={{ channelId: String(channel.id) }} onClick={firstCreate.begin}>
              <Plus aria-hidden />
              {t('events.newReward')}
            </Link>
          </>
        )}
      />
      <RecipeSpotlight group="events" topic="events" />
      <Card aria-label={t('events.title')}>
        <SearchBar
          id="event-search"
          label={t('events.search')}
          placeholder={t('events.searchPlaceholder')}
          value={search}
          onChange={setSearch}
        />
        {events.isPending && <TableSkeleton />}
        <ErrorMessage error={events.error} />
        {events.data && <>
          <section aria-labelledby="twitch-events-title" className={SECTION_CLASS}>
            <CardHeader id="twitch-events-title" title={t('events.twitchTitle')} icon={<Zap aria-hidden />} />
            {orderedEventKeys.length === 0 ? (
              <p className="m-0 text-sm text-fg-muted">{t('events.noMatch')}</p>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <colgroup><col className="w-[18%]" /><col className="w-[24%]" /><col /><col className="w-[112px]" /></colgroup>
                  <thead><tr><th>{t('events.columns.event')}</th><th>{t('events.columns.when')}</th><th>{t('common.action')}</th><th><span className="visually-hidden">{t('common.actions')}</span></th></tr></thead>
                      <tbody>
                    {orderedEventKeys.map((eventKey) => (
                      <tr key={eventKey}>
                        <td data-label={t('events.columns.event')} className="font-semibold text-fg"><DiscordWarning config={find('eventsub', eventKey)?.discord}>{eventSubLabel(eventKey)}</DiscordWarning></td>
                        <td data-label={t('events.columns.when')} className="text-fg-muted">{eventSubWhen(eventKey)}</td>
                        <ActionCell event={find('eventsub', eventKey)} />
                        <td data-actions=""><EventActions channelId={channel.id} canExport={channel.access === 'broadcaster'} sourceType="eventsub" eventKey={eventKey} event={find('eventsub', eventKey)} onFirstSetup={firstCreate.begin} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section aria-labelledby="rewards-title" className={cn(SECTION_CLASS, 'border-t border-line pt-5')}>
            <CardHeader id="rewards-title" title={t('events.rewardsTitle')} icon={<Gift aria-hidden />} />
            {rewards.length === 0 ? (
              <EmptyState icon={<Gift />} title={t('events.rewardsEmptyTitle')} secondaryAction={<RecipeLink group="events" />}>
                {t('events.rewardsEmpty')}
              </EmptyState>
            ) : matchingRewards.length === 0 ? (
              <p className="m-0 text-sm text-fg-muted">{t('events.noMatch')}</p>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <colgroup><col className="w-[22%]" /><col /><col className="w-[22%]" /><col className="w-[112px]" /></colgroup>
                  <thead><tr><th>{t('events.columns.reward')}</th><th>{t('common.action')}</th><th>{t('common.description')}</th><th><span className="visually-hidden">{t('common.actions')}</span></th></tr></thead>
                  <tbody>
                    {matchingRewards.map((event) => (
                      <tr key={event.eventKey}>
                        <td data-label={t('events.columns.reward')} className="font-semibold [overflow-wrap:anywhere] text-fg"><DiscordWarning config={event.discord}>{event.eventKey}</DiscordWarning></td>
                        <ActionCell event={event} />
                        <td data-label={t('common.description')} className="text-fg-soft">{event.description || <span className="text-fg-muted">—</span>}</td>
                        <td data-actions=""><EventActions channelId={channel.id} canExport={channel.access === 'broadcaster'} sourceType="powerup" eventKey={event.eventKey} event={event} onFirstSetup={firstCreate.begin} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>}
      </Card>
    </>
  );
};
