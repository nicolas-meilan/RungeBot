import * as Dialog from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../session/session';
import { BotLoginForm } from '../setup/BotLoginForm';
import { Button } from '../ui/Button';
import { Select } from '../ui/Select';
import { LanguageSelect } from '../i18n/LanguageSelect';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { LoginErrorNotice } from '../setup/LoginErrorNotice';

const skippedKey = (channelId: string) => `runge_bot_first_run_guide_skipped:${channelId}`;
const stepKey = (channelId: string) => `runge_bot_first_run_guide_step:${channelId}`;
const readStep = (channelId: string) => {
  try { return sessionStorage.getItem(stepKey(channelId)) === '2' ? 2 : 0; } catch { return 0; }
};
const STEP_TITLE_KEYS = ['firstRunGuide.steps.language.title', 'firstRunGuide.steps.channel.title', 'firstRunGuide.steps.bot.title'] as const;
const STEP_DESCRIPTION_KEYS = ['firstRunGuide.steps.language.description', 'firstRunGuide.steps.channel.description', 'firstRunGuide.steps.bot.description'] as const;

/** A first visit walkthrough, shown after the starter pack decision and only before a bot is chosen. */
export const FirstRunGuide = ({ channel, readyToShow }: { channel: PanelChannel; readyToShow: boolean }) => {
  const { t } = useTranslation();
  const session = useSession();
  const channels = session.data?.channels.filter((option) => option.access === 'broadcaster') ?? [channel];
  const [step, setStep] = useState(() => readStep(channel.id));
  const [selectedId, setSelectedId] = useState(channel.id);
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(skippedKey(channel.id)) === '1'; } catch { return false; }
  });
  const selected = channels.find((option) => option.id === selectedId) ?? channel;
  const skip = () => {
    try { localStorage.setItem(skippedKey(channel.id), '1'); } catch { /* Keep dismissal for this view. */ }
    try { sessionStorage.removeItem(stepKey(selectedId)); } catch { /* The guide can still close for this view. */ }
    setDismissed(true);
  };
  useEffect(() => {
    if (channel.bot !== null) {
      try { sessionStorage.removeItem(stepKey(channel.id)); } catch { /* The bot state still closes the guide. */ }
    }
  }, [channel.bot, channel.id]);
  const open = readyToShow && channel.access === 'broadcaster' && channel.bot === null && !dismissed;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) skip(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[999] bg-black/65 backdrop-blur-sm" />
        <Dialog.Content aria-describedby="first-run-guide-description" className="fixed top-1/2 left-1/2 z-[1000] flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="m-0 text-xs font-semibold tracking-wide text-accent">{t('firstRunGuide.step', { current: step + 1, total: 3 })}</p>
              <Dialog.Title className="mt-1 mb-0 text-xl font-bold text-fg">{t(STEP_TITLE_KEYS[step]!)}</Dialog.Title>
              <Dialog.Description id="first-run-guide-description" className="mt-1 mb-0 text-sm text-fg-muted">{t(STEP_DESCRIPTION_KEYS[step]!)}</Dialog.Description>
            </div>
            <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
          </div>
          {step === 0 && <LanguageSelect className="w-44" />}
          {step === 1 && <div className="flex flex-col gap-2"><label htmlFor="first-run-channel" className="text-sm font-medium text-fg">{t('firstRunGuide.channelLabel')}</label><Select id="first-run-channel" value={selectedId} onValueChange={setSelectedId} options={channels.map((option) => ({ value: option.id, label: `#${option.name}` }))} /></div>}
          {step === 2 && (selected.broadcasterConnected
            ? <><LoginErrorNotice /><p className="m-0 rounded-xl border border-accent/25 bg-accent-soft/10 px-4 py-3 text-sm text-fg-soft">{t('firstRunGuide.separateAccount')}</p><BotLoginForm channel={selected} returnTo={`/channels/${selected.id}`} /></>
            : <p className="m-0 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-fg-soft">{t('firstRunGuide.connectFirst', { channel: selected.name })}</p>)}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <Button variant="ghost" onClick={skip}>{t('firstRunGuide.skip')}</Button>
            <div className="flex gap-2">
              {step > 0 && <Button variant="secondary" onClick={() => setStep(step - 1)}><ChevronLeft aria-hidden />{t('firstRunGuide.back')}</Button>}
              {step < 2 ? <Button variant="primary" onClick={() => {
                const next = step + 1;
                setStep(next);
                if (next === 2) {
                  try { sessionStorage.setItem(stepKey(selectedId), '2'); } catch { /* Twitch's return keeps the current panel state when storage is unavailable. */ }
                }
              }}>{t('firstRunGuide.next')}<ChevronRight aria-hidden /></Button> : <Button variant="secondary" onClick={skip}>{t('firstRunGuide.finish')}</Button>}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
