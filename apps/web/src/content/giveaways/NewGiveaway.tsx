import { Gift, Play, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { BattleList, GiveawayInput, GiveawayState } from '@runge-bot/contracts/giveaway';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { cn } from '../../ui/cn';
import { Field, Hint, Input } from '../../ui/form';
import { Alert, errorMessage, explainError } from '../../ui/messages';
import { Select } from '../../ui/Select';
import { Toggle } from '../../ui/Switch';
import { RoleChoice } from '../commands/RoleChoice';
import { ConnectionPill } from '../overlay/ConnectionStatus';
import { OverlaySource } from '../overlay/OverlaySource';
import { useResultToast } from '../resultToast';
import { BattlePreview } from './BattleFrame';
import { useGiveawayWrite } from './useGiveaways';

const CRY_SECONDS = [30, 45, 60];
const DEFAULT_CRY_SECONDS = 45;
const DEFAULT_COMMANDS = { es: 'participar', en: 'join' };
/** The server's messages about the command, which go beside it: a taken name, or one that is not valid. */
const COMMAND_ERROR = /^(?:!\S+ is |The command to join )/;

/** The form of a new giveaway, with the settings of the last one, beside a preview of each battle. */
export const NewGiveaway = ({ state: { last, overlayConnected }, battles: { battles, failed }, onSourceOpenChange, onOpened }: {
  state: GiveawayState;
  battles: BattleList;
  /** The dialog of the overlay's source opened or closed. */
  onSourceOpenChange: (open: boolean) => void;
  onOpened: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const { open, test, pending } = useGiveawayWrite();
  const { failed: showFailure } = useResultToast();
  const isBroadcaster = useCurrentChannel().access === 'broadcaster';
  const [prize, setPrize] = useState('');
  const [language, setLanguage] = useState(last?.language ?? (i18n.language.startsWith('es') ? 'es' : 'en'));
  const [typedCommand, setCommand] = useState(last && `!${last.command}`);
  const [allowedRoles, setAllowedRoles] = useState<string[]>(last?.allowedRoles ?? ['BASIC']);
  const [cry, setCry] = useState(last?.crySeconds !== 0);
  const [crySeconds, setCrySeconds] = useState(last?.crySeconds || DEFAULT_CRY_SECONDS);
  const [chosen, setChosen] = useState(last?.battleId);
  const [sound, setSound] = useState(false);
  const [commandError, setCommandError] = useState<string>();
  const battle = battles.find(({ id }) => id === chosen) ?? battles[0];
  const picker = useRef<HTMLDivElement>(null);
  // In a phone the battles are a row that scrolls: it starts at the one of the last giveaway.
  useEffect(() => {
    const chosenButton = picker.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (picker.current && chosenButton) picker.current.scrollLeft = chosenButton.offsetLeft - picker.current.offsetLeft;
  }, []);
  const command = typedCommand ?? `!${DEFAULT_COMMANDS[language]}`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setCommandError(undefined);
    try {
      await open({
        prize, command, allowedRoles: allowedRoles as GiveawayInput['allowedRoles'], language, battleId: battle?.id ?? null, crySeconds: cry ? crySeconds : 0,
      });
      onOpened();
    } catch (error) {
      if (COMMAND_ERROR.test(errorMessage(error))) setCommandError(explainError(error));
      else showFailure(error);
    }
  };

  return (
    <Card className={cn('grid gap-x-8 gap-y-6', battle && '@min-[820px]:grid-cols-[minmax(0,1fr)_340px]')}>
      {battle && (
        <div className="flex min-w-0 flex-col gap-3">
          <BattlePreview key={battle.id} url={battle.url} thumbnail={battle.thumbnail} title={t('giveaways.preview')} language={language} sound={sound} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" aria-pressed={sound} onClick={() => setSound(!sound)}>
              {sound ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}{t(sound ? 'giveaways.mute' : 'giveaways.sound')}
            </Button>
            <div data-first-create="giveaways-overlay" className="flex flex-1 flex-wrap items-center gap-2">
            <Button size="sm" disabled={!overlayConnected || pending} title={overlayConnected ? undefined : t('giveaways.testOffline')}
              onClick={() => void test({ battleId: battle.id, language }, t('giveaways.testSent'))}>
              <Play aria-hidden />{t('giveaways.test')}
            </Button>
            {isBroadcaster && <OverlaySource onOpenChange={onSourceOpenChange} guideTarget="giveaways-source" />}
            <span className="ml-auto"><ConnectionPill connected={overlayConnected} /></span>
            </div>
          </div>
          <div ref={picker} data-first-create="giveaways-battle" role="radiogroup" aria-label={t('giveaways.battle')}
            className="flex snap-x gap-2.5 overflow-x-auto pb-1 sm:grid sm:grid-cols-4 sm:overflow-visible sm:pb-0">
            {battles.map(({ id, name, fighters, thumbnail }) => (
              <button key={id} type="button" role="radio" aria-checked={battle.id === id} onClick={() => setChosen(id)}
                className={cn(
                  'w-[42%] min-w-0 shrink-0 cursor-pointer snap-start overflow-hidden sm:w-auto rounded-xl border-2 bg-transparent p-0 text-left transition-colors',
                  battle.id === id ? 'border-accent' : 'border-transparent opacity-75 hover:opacity-100',
                )}>
                <img className="block aspect-video w-full object-cover" src={thumbnail} alt="" referrerPolicy="no-referrer" />
                <span className="flex flex-col px-2 py-1.5">
                  <span className="truncate text-sm font-semibold text-fg">{name[language]}</span>
                  <span className="truncate text-xs text-fg-muted">{fighters[language]}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      <form className="flex min-w-0 flex-col gap-4" onSubmit={(event) => void submit(event)}>
        {failed && <Alert>{t('giveaways.battlesFailed')}</Alert>}
        <Field label={t('giveaways.prize')} htmlFor="giveaway-prize">
          <Input id="giveaway-prize" data-first-create="giveaways-prize" required maxLength={100} value={prize} placeholder={t('giveaways.prizePlaceholder')} onChange={(event) => setPrize(event.target.value)} />
        </Field>
        <Field label={t('giveaways.command')} htmlFor="giveaway-command">
          <Input id="giveaway-command" data-first-create="giveaways-command" required maxLength={31} value={command} aria-invalid={!!commandError} aria-describedby={commandError ? 'giveaway-command-error' : undefined}
            onChange={(event) => { setCommand(event.target.value); setCommandError(undefined); }} />
          {commandError && <Hint id="giveaway-command-error" role="alert" className="text-error">{commandError}</Hint>}
        </Field>
        <div data-first-create="giveaways-who"><RoleChoice id="giveaway-roles" legend={t('giveaways.who')} hint={t('giveaways.whoHint')} allowedRoles={allowedRoles} onChange={setAllowedRoles} /></div>
        <Field label={t('giveaways.language')} htmlFor="giveaway-language">
          <Select id="giveaway-language" value={language} onValueChange={(value) => setLanguage(value === 'es' ? 'es' : 'en')}
            options={[{ value: 'es', label: 'Español' }, { value: 'en', label: 'English' }]} />
        </Field>
        <div data-first-create="giveaways-cry" className="flex flex-col gap-3 border-t border-line pt-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="m-0 text-sm font-medium text-fg">{t('giveaways.cry')}</p>
              <p id="giveaway-cry-hint" className="mt-0.5 mb-0 text-xs text-fg-muted">{t('giveaways.cryHint')}</p>
            </div>
            <Toggle aria-label={t('giveaways.cry')} aria-describedby="giveaway-cry-hint" checked={cry} onCheckedChange={setCry} />
          </div>
          {cry && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-medium text-fg">{t('giveaways.cryTime')}</span>
              <Select aria-label={t('giveaways.cryTime')} className="w-36" value={String(crySeconds)} onValueChange={(value) => setCrySeconds(Number(value))}
                options={CRY_SECONDS.map((seconds) => ({ value: String(seconds), label: t('giveaways.crySeconds', { count: seconds }) }))} />
            </div>
          )}
        </div>
        <Button type="submit" variant="primary" data-first-create="giveaways-open" className="mt-auto" disabled={pending}><Gift aria-hidden />{t('giveaways.open')}</Button>
      </form>
    </Card>
  );
};
