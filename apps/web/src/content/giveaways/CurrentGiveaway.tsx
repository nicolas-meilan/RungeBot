import { Check, Gift, MonitorPlay, RotateCcw, Swords, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { VERSUS_BATTLE_ID } from '@runge-bot/contracts/battle';
import { MIN_GIVEAWAY_PEOPLE, type Battle, type Giveaway, type GiveawayPerson } from '@runge-bot/contracts/giveaway';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { cn } from '../../ui/cn';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Field, Input } from '../../ui/form';
import { ConnectionPill } from '../overlay/ConnectionStatus';
import { BattleOnStream } from './BattleFrame';
import { useGiveawayWrite } from './useGiveaways';

type Actions = ReturnType<typeof useGiveawayWrite>;

const bigButton = 'h-12 text-base';

const Avatar = ({ person: { name, color, avatar }, big = false }: { person: GiveawayPerson; big?: boolean }) => {
  const size = big ? 'size-12 text-xl' : 'size-8 text-sm';
  return avatar
    ? <img src={avatar} alt="" loading="lazy" referrerPolicy="no-referrer" className={cn('shrink-0 rounded-lg object-cover', size)} />
    : <span aria-hidden style={color ? { background: color } : undefined} className={cn('grid shrink-0 place-items-center rounded-lg bg-active font-bold text-white uppercase', size)}>{name[0]}</span>;
};

const Finalist = ({ person, detail }: { person: GiveawayPerson | null; detail: string }) => person && (
  <div className="flex items-center gap-3">
    <Avatar big person={person} />
    <div className="min-w-0">
      <p className="m-0 truncate text-xl font-bold text-fg">{person.name}</p>
      <p className="m-0 text-sm text-fg-muted">{detail}</p>
    </div>
  </div>
);

const Cancel = ({ actions, drawn = false }: { actions: Actions; drawn?: boolean }) => {
  const { t } = useTranslation();
  return (
    <ConfirmButton modal label={t('giveaways.cancel')} question={t(drawn ? 'giveaways.cancelDrawnQuestion' : 'giveaways.cancelQuestion')} pending={actions.pending} onConfirm={() => void actions.act({ action: 'cancel' })}>
      {t('giveaways.cancelShort')}
    </ConfirmButton>
  );
};

const SignUp = ({ giveaway: { count, command, phase, people }, actions }: { giveaway: Giveaway; actions: Actions }) => {
  const { t } = useTranslation();
  const open = phase === 'open';
  return (
    <>
      <div>
        <p role="status" className="m-0 text-2xl leading-tight font-bold text-fg tabular-nums">{t('giveaways.people', { count })}</p>
        <p className="mt-1.5 mb-0 text-sm text-fg-muted">
          {open ? <>{t('giveaways.joinWith')} <code className="rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[13px] text-accent">!{command}</code></> : t('giveaways.closed')}
        </p>
      </div>
      <Button variant="primary" className={bigButton} disabled={count < MIN_GIVEAWAY_PEOPLE || actions.pending} onClick={() => void actions.act({ action: 'fight' })}><Swords aria-hidden />{t('giveaways.fight')}</Button>
      {count < MIN_GIVEAWAY_PEOPLE && <p className="m-0 text-sm text-fg-muted">{count ? t('giveaways.tooFew', { count: MIN_GIVEAWAY_PEOPLE }) : t('giveaways.empty')}</p>}
      <ul className="-mx-2 my-0 flex max-h-72 min-h-0 flex-1 list-none flex-col overflow-y-auto p-0">
        {people.map((person) => (
          <li key={person.id} className="flex items-center gap-3 px-2 py-1.5">
            <Avatar person={person} />
            <span className="min-w-0 flex-1 truncate text-sm text-fg">{person.name}</span>
            <Button variant="ghost" size="iconSm" aria-label={t('giveaways.remove', { name: person.name })} disabled={actions.pending} onClick={() => void actions.removePerson(person.id)}><X aria-hidden /></Button>
          </li>
        ))}
      </ul>
      {count > people.length && <p className="m-0 text-xs text-fg-muted">{t('giveaways.onlyLast', { count: people.length })}</p>}
      <div className="flex items-center gap-2 border-t border-line pt-4">
        <Button className="flex-1" disabled={actions.pending} onClick={() => void actions.act({ action: open ? 'close' : 'reopen' })}>{t(open ? 'giveaways.close' : 'giveaways.reopen')}</Button>
        <Cancel actions={actions} />
      </div>
    </>
  );
};

const Fight = ({ giveaway: { count, prize }, actions }: { giveaway: Giveaway; actions: Actions }) => {
  const { t } = useTranslation();
  return (
    <>
      <div>
        <p role="status" className="m-0 text-2xl font-bold text-fg">{t('giveaways.fighting')}</p>
        <p className="mt-1.5 mb-0 text-sm text-fg-muted">{t('giveaways.fightingText', { count, prize })}</p>
      </div>
      <div className="mt-auto"><Cancel actions={actions} drawn /></div>
    </>
  );
};

/** The seconds left, from what the server said when the page read it. */
const useSecondsLeft = (seconds: number, readAt: number): number => {
  const [now, setNow] = useState(readAt);
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(clock);
  }, []);
  return Math.max(0, seconds - Math.max(0, now - readAt) / 1000);
};

const Cry = ({ giveaway: { count, finalist, secondsLeft, crySeconds, battleId }, readAt, actions }: { giveaway: Giveaway; readAt: number; actions: Actions }) => {
  const { t } = useTranslation();
  const left = useSecondsLeft(secondsLeft ?? 0, readAt);
  const shown = Math.ceil(left);
  return (
    <>
      <Finalist person={finalist} detail={t('giveaways.lastStanding', { count })} />
      <div>
        <p className="m-0 text-sm text-fg-soft">{t('giveaways.waiting')}</p>
        <p role="timer" className="my-1 text-5xl leading-none font-bold text-fg tabular-nums">{Math.floor(shown / 60)}:{String(shown % 60).padStart(2, '0')}</p>
        <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-active">
          <div className="h-full rounded-full bg-accent transition-[width] duration-300 ease-linear" style={{ width: `${(left / crySeconds) * 100}%` }} />
        </div>
      </div>
      <p className="m-0 text-sm text-fg-muted">{t('giveaways.anyMessage')}</p>
      <div className="mt-auto flex flex-col gap-2">
        <Button disabled={actions.pending} onClick={() => void actions.act({ action: 'win' })}><Check aria-hidden />{t('giveaways.present')}</Button>
        <Button variant="ghost" disabled={actions.pending} onClick={() => void actions.act({ action: 'lose' })}>{t(battleId === VERSUS_BATTLE_ID ? 'giveaways.versus.absent' : 'giveaways.absent')}</Button>
      </div>
    </>
  );
};

const Lost = ({ giveaway: { count, finalist, battleId }, actions }: { giveaway: Giveaway; actions: Actions }) => {
  const { t } = useTranslation();
  const name = finalist?.name ?? '';
  const left = count - 1;
  const versus = battleId === VERSUS_BATTLE_ID;
  return (
    <>
      <div>
        <p role="status" className="m-0 text-2xl font-bold text-fg">{t(versus ? 'giveaways.versus.lost' : 'giveaways.lost')}</p>
        <p className="mt-1.5 mb-0 text-sm text-fg-muted">{t('giveaways.lostText', { name })}{versus && left > 0 && ` ${t('giveaways.versus.fury')}`}</p>
      </div>
      {left > 0 && (
        <>
          <Button variant="primary" className={bigButton} disabled={actions.pending} onClick={() => void actions.act({ action: 'rematch' })}>
            <RotateCcw aria-hidden /><span className="truncate">{t('giveaways.rematch', { name })}</span>
          </Button>
          <p className="m-0 text-sm text-fg-muted">{t('giveaways.rematchText', { count: left })}</p>
        </>
      )}
      <Button variant="ghost" className="mt-auto" disabled={actions.pending} onClick={() => void actions.act({ action: 'finish' })}>{t('giveaways.endLost')}</Button>
    </>
  );
};

const Won = ({ giveaway: { count, finalist, prize, cry }, actions }: { giveaway: Giveaway; actions: Actions }) => {
  const { t } = useTranslation();
  const [again, setAgain] = useState(false);
  const [nextPrize, setNextPrize] = useState('');
  return (
    <>
      <Finalist person={finalist} detail={t('giveaways.won', { prize, count })} />
      {cry && <blockquote className="m-0 rounded-xl bg-raised px-4 py-3 text-[15px] break-words text-fg">«{cry}»</blockquote>}
      <Button variant="primary" className={bigButton} disabled={actions.pending} onClick={() => void actions.act({ action: 'finish' })}><Gift aria-hidden />{t('giveaways.new')}</Button>
      {again ? (
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void actions.act({ action: 'again', prize: nextPrize }); }}>
          <Field label={t('giveaways.prize')} htmlFor="giveaway-next-prize">
            {/* eslint-disable-next-line jsx-a11y/no-autofocus -- it opens because the person asked for it. */}
            <Input id="giveaway-next-prize" autoFocus required maxLength={100} value={nextPrize} onChange={(event) => setNextPrize(event.target.value)} />
          </Field>
          <Button type="submit" disabled={actions.pending}>{t('giveaways.againOpen')}</Button>
        </form>
      ) : <Button onClick={() => setAgain(true)}>{t('giveaways.again')}</Button>}
      <p className="mt-auto mb-0 flex items-center gap-2 text-sm text-fg-muted"><MonitorPlay aria-hidden className="size-4 shrink-0" />{t('giveaways.announced')}</p>
    </>
  );
};

/** The giveaway that goes on: what the overlay is showing, and what can be done now. */
export const CurrentGiveaway = ({ giveaway, readAt, battle, overlayConnected }: { giveaway: Giveaway; readAt: number; battle: Battle | undefined; overlayConnected: boolean }) => {
  const { t } = useTranslation();
  const actions = useGiveawayWrite();
  const { phase, stage } = giveaway;
  const controls = { giveaway, actions };
  const fighting = phase === 'fight' || phase === 'cry';
  const onStream = !overlayConnected ? 'giveaways.onStream.closed' : fighting ? 'giveaways.onStream.fight' : 'giveaways.onStream.giveaway';
  return (
    <Card className={cn('grid gap-x-8 gap-y-6', stage && '@min-[820px]:grid-cols-[minmax(0,1fr)_340px]')}>
      {stage && (
        <div className="flex min-w-0 flex-col gap-3">
          <BattleOnStream thumbnail={battle?.thumbnail} text={t(onStream)} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ConnectionPill connected={overlayConnected} />
            <span className="text-[13px] text-fg-muted">{t(fighting ? 'giveaways.alertsHeld' : 'giveaways.alertsShown')}</span>
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-4">
        {!stage && <p className="m-0 text-sm text-fg-muted">{t('giveaways.chatOnly')}</p>}
        {(phase === 'open' || phase === 'closed') && <SignUp {...controls} />}
        {phase === 'fight' && <Fight {...controls} />}
        {phase === 'cry' && <Cry {...controls} readAt={readAt} />}
        {phase === 'lost' && <Lost {...controls} />}
        {phase === 'won' && <Won {...controls} />}
      </div>
    </Card>
  );
};
