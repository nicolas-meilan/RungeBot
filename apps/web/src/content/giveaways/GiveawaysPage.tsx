import { Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PastGiveaway } from '@runge-bot/contracts/giveaway';
import { useCurrentChannel } from '../../channel/currentChannel';
import { GuideLink } from '../../docs/GuideLink';
import { cn } from '../../ui/cn';
import { PageHeader } from '../../ui/layout';
import { ErrorMessage } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { FirstCreateCoach, GuideHelpButton, useFirstCreateGuide } from '../FirstCreateGuide';
import { CurrentGiveaway } from './CurrentGiveaway';
import { NewGiveaway } from './NewGiveaway';
import { useBattles, useGiveawayState } from './useGiveaways';

const Past = ({ past }: { past: PastGiveaway[] }) => {
  const { t, i18n } = useTranslation();
  const date = new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long' });
  return (
    <section aria-labelledby="past-giveaways">
      <h2 id="past-giveaways" className="m-0 mb-1 px-1 text-[13px] font-semibold text-fg-muted">{t('giveaways.past')}</h2>
      <ul className="m-0 list-none p-0">
        {past.map(({ id, prize, winner, cancelled, people, endedAt }) => (
          <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-line px-1 py-2.5 text-sm">
            <span className="min-w-0 flex-[1_1_10rem] font-medium break-words text-fg">{prize}</span>
            <span className={cn('flex flex-[1_1_8rem] items-center gap-1.5', winner ? 'text-accent' : 'text-fg-muted')}>
              {winner && <Trophy aria-hidden className="size-3.5" />}{winner ?? t(cancelled ? 'giveaways.cancelled' : 'giveaways.noWinner')}
            </span>
            <span className="text-xs text-fg-muted">{t('giveaways.pastPeople', { count: people })} · {date.format(endedAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** Giveaways: open one, run its battle, and see who won the ones before. For the broadcaster and the moderators. */
export const GiveawaysPage = () => {
  const { t } = useTranslation();
  const giveaways = useGiveawayState();
  const battles = useBattles();
  const state = giveaways.data;
  const current = state?.current;
  const channel = useCurrentChannel();
  const guide = useFirstCreateGuide(channel.id, 'giveaways');
  const [sourceOpen, setSourceOpen] = useState(false);
  /** The form of a new one, which is what the guide explains. */
  const isNew = !!state && !current && !!battles.data;
  // The first visit starts the guide, unless it was skipped or finished before, or giveaways were already done.
  const startsGuide = isNew && !state.past.length && !battles.data.failed;
  useEffect(() => {
    if (startsGuide && !guide.active) guide.begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page loads: not again after it is closed.
  }, [startsGuide]);
  return (
    <>
      <PageHeader title={t('giveaways.title')} description={current?.prize ?? t('giveaways.description')} actions={<>
        {isNew && <GuideHelpButton channelId={channel.id} resource="giveaways" />}
        <GuideLink page="giveaways" />
      </>} />
      {(giveaways.isPending || battles.isPending) && <FormSkeleton fields={4} />}
      <ErrorMessage error={giveaways.error ?? battles.error} />
      {state && battles.data && (
        <div className="@container flex flex-col gap-7">
          {current
            ? <CurrentGiveaway giveaway={current} readAt={giveaways.dataUpdatedAt} overlayConnected={state.overlayConnected} battle={battles.data.battles.find(({ id }) => id === current.battleId)} />
            : <NewGiveaway state={state} battles={battles.data} onSourceOpenChange={setSourceOpen} onOpened={guide.complete} />}
          {!current && state.past.length > 0 && <Past past={state.past} />}
        </div>
      )}
      <FirstCreateCoach resource="giveaways" active={isNew && guide.active && !sourceOpen} again={guide.again} onClose={guide.dismiss} onFinish={guide.complete} />
    </>
  );
};
