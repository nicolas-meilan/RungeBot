import * as Dialog from '@radix-ui/react-dialog';
import { Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Command } from '@runge-bot/contracts/channels';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { currentLanguage, type Language } from '../i18n';
import { LanguageSelect } from '../i18n/LanguageSelect';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/form';
import { useToast } from '../ui/Toast';
import { trackPanelEvent, usePanelTelemetryActive } from '../telemetry/telemetryClient';
import { useIdeaText } from './ChannelIdeas';
import { ideaKey, useChannelIdeas, useEmptyChannel, type Idea } from './ideas';

/*
 * The first thing a new channel sees: a few commands and what the bot says for the common events, all checked,
 * added with one click. What is left out stays among the ideas of the home.
 */

const PACK: Idea[] = [
  { kind: 'command', id: 'followage' }, { kind: 'command', id: 'uptime' }, { kind: 'command', id: 'clip' }, { kind: 'command', id: 'shoutout' },
  { kind: 'event', id: 'onfollow' }, { kind: 'event', id: 'onsub' }, { kind: 'event', id: 'ongift' }, { kind: 'event', id: 'onbits' }, { kind: 'event', id: 'onraid' },
];

/** Kept from the starter pack this replaced, so whoever already answered it is not asked again. */
const promptedKey = (channelId: string) => `runge_bot_starter_pack_prompted:${channelId}`;
const completedKey = (channelId: string) => `runge_bot_starter_pack_completed:${channelId}`;

const wasAsked = (channelId: string): boolean => {
  try {
    return localStorage.getItem(promptedKey(channelId)) === '1' || localStorage.getItem(completedKey(channelId)) === '1';
  } catch {
    return false;
  }
};

/** Offers the pack once, to the broadcaster of a channel with nothing in it yet. */
export const FirstRunPack = ({ channel }: { channel: PanelChannel }) => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const textOf = useIdeaText();
  const empty = useEmptyChannel(channel.id);
  const ideas = useChannelIdeas(channel.id, true);
  const [asked, setAsked] = useState(() => wasAsked(channel.id));
  const [language, setLanguage] = useState<Language>(currentLanguage);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(PACK.map(ideaKey)));
  const [saving, setSaving] = useState(false);
  const [startLanguage] = useState<Language>(currentLanguage);
  const shown = !asked && empty === true && ideas.loaded;

  // Once, when the panel sends: the pack opens before posthog-js loads.
  const telemetry = usePanelTelemetryActive();
  const reported = useRef(false);
  useEffect(() => {
    if (!shown || !telemetry || reported.current) return;
    reported.current = true;
    trackPanelEvent('first_run_pack_shown', { bot_ready: channel.ready });
  }, [shown, telemetry, channel.ready]);

  const close = () => {
    try { localStorage.setItem(promptedKey(channel.id), '1'); } catch { /* It stays closed for this page view. */ }
    setAsked(true);
  };
  if (!shown) return null;
  const skip = () => {
    trackPanelEvent('first_run_pack_skipped');
    close();
  };

  const selected = PACK.filter((idea) => chosen.has(ideaKey(idea)));
  const toggle = (idea: Idea, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(ideaKey(idea)); else next.delete(ideaKey(idea));
    setChosen(next);
  };
  const apply = async () => {
    setSaving(true);
    let stored: Command[] = ideas.commands;
    let failures = 0;
    for (const idea of selected) {
      try {
        stored = [...stored, ...await ideas.add(idea, language, stored)];
      } catch {
        failures += 1;
      }
    }
    setSaving(false);
    trackPanelEvent('first_run_pack_completed', {
      commands: selected.filter(({ kind }) => kind === 'command').length,
      events: selected.filter(({ kind }) => kind === 'event').length,
      unchecked: PACK.length - selected.length,
      failed: failures,
      language_changed: language !== startLanguage,
    });
    showToast(failures ? { tone: 'error', title: t('firstRunPack.error') } : { tone: 'success', title: t('firstRunPack.done') });
    close();
  };

  const group = (kind: Idea['kind'], title: string) => (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 text-xs font-semibold tracking-wide text-fg-muted uppercase">{title}</legend>
      {PACK.filter((idea) => idea.kind === kind).map((idea) => {
        const { title: name, description } = textOf(idea, language);
        return (
          <div key={ideaKey(idea)} className="flex items-center gap-3 rounded-lg border border-line bg-raised px-3 py-2">
            <Checkbox checked={chosen.has(ideaKey(idea))} onChange={(change) => toggle(idea, change.target.checked)}>
              <span className="font-semibold text-fg">{name}</span>
            </Checkbox>
            <span className="ml-auto truncate text-xs text-fg-muted" lang={language}>{description}</span>
          </div>
        );
      })}
    </fieldset>
  );

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !saving) skip(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/65 backdrop-blur-sm" style={{ zIndex: 999 }} />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none"
          style={{ zIndex: 1000 }}
        >
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Sparkles aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="m-0 text-xl font-bold text-fg">{channel.ready ? t('firstRunPack.title') : t('firstRunPack.titleWithoutBot')}</Dialog.Title>
              <Dialog.Description className="mt-1 mb-0 text-sm text-fg-muted">{t('firstRunPack.description')}</Dialog.Description>
            </div>
            <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')} disabled={saving}><X aria-hidden /></Button></Dialog.Close>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium text-fg-soft">{t('firstRunPack.language')}</span>
            <LanguageSelect value={language} onValueChange={setLanguage} ariaLabel={t('firstRunPack.language')} className="w-40" />
          </div>
          {group('command', t('firstRunPack.commands'))}
          {group('event', t('firstRunPack.events'))}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <Badge>{t('firstRunPack.selected', { count: selected.length })}</Badge>
            <div className="flex gap-2">
              <Button variant="ghost" disabled={saving} onClick={skip}>{t('firstRunPack.later')}</Button>
              <Button variant="primary" disabled={saving || selected.length === 0} onClick={() => void apply()}>
                {saving ? t('firstRunPack.adding') : t('firstRunPack.add', { count: selected.length })}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
