import * as Dialog from '@radix-ui/react-dialog';
import { Link } from '@tanstack/react-router';
import { Check, Copy, MonitorPlay, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { overlaySchema, type Command } from '@runge-bot/contracts/channels';
import { overlaySettingsSchema } from '@runge-bot/contracts/overlay';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { currentLanguage, type Language } from '../i18n';
import { LanguageSelect } from '../i18n/LanguageSelect';
import { twitchPreset } from '../content/commands/twitchPresets';
import { channelPath, useChannelQuery } from '../content/resources';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { trackPanelEvent, usePanelTelemetryActive } from '../telemetry/telemetryClient';
import { FirstRunPreview } from './FirstRunPreview';
import { useChannelIdeas, useEmptyChannel, type Idea } from './ideas';

/*
 * The first thing a new channel sees: what its bot will do, and one button that adds it all (a few commands, the
 * bot's thanks for the common events, and their alerts). Only the language of the messages can change; whatever
 * is not wanted is edited or removed later, and what is left out stays among the ideas of the home.
 */

const COMMANDS = ['followage', 'uptime', 'clip', 'shoutout', 'title', 'category', 'playing', 'dice', 'lurk'] as const;
const EVENTS = ['onfollow', 'onsub', 'onresub', 'ongift', 'onbits', 'onraid'] as const;

/** The clip's goes after its command, which it needs. */
const ALERTS = [...EVENTS, 'clip'] as const;

export const PACK: Exclude<Idea, { kind: 'reaction' }>[] = [
  ...COMMANDS.map((id) => ({ kind: 'command', id }) as const),
  ...EVENTS.map((id) => ({ kind: 'event', id }) as const),
  ...ALERTS.map((id) => ({ kind: 'alert', id }) as const),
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

const Summary = ({ title, text }: { title: string; text: string }) => (
  <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-line bg-raised px-3 py-2.5 sm:flex-col sm:items-start sm:gap-1">
    <span className="flex items-center gap-2 font-bold whitespace-nowrap text-fg">
      <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-ok-soft text-ok"><Check className="size-3" strokeWidth={3} aria-hidden /></span>
      {title}
    </span>
    <span className="ml-auto min-w-0 truncate text-xs text-fg-muted sm:ml-0 sm:whitespace-normal">{text}</span>
  </div>
);

const Header = ({ icon, title, description }: { icon?: ReactNode; title: string; description: string }) => {
  const { t } = useTranslation();
  return (
    <div className="flex items-start gap-3">
      {icon && <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">{icon}</span>}
      <div className="min-w-0 flex-1">
        <Dialog.Title className="m-0 text-xl font-bold text-fg">{title}</Dialog.Title>
        <Dialog.Description className="mt-1 mb-0 text-sm text-fg-muted">{description}</Dialog.Description>
      </div>
      <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
    </div>
  );
};

/** After alerts are added: where to paste the overlay in OBS, or they never show. */
const ObsStep = ({ channel, alerts, onDone }: { channel: PanelChannel; alerts: number; onDone: () => void }) => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const overlayPath = channelPath(channel.id, 'overlay');
  const overlay = useChannelQuery(channel.id, 'overlay', overlayPath, overlaySchema);
  const canvas = useChannelQuery(channel.id, 'overlay', `${overlayPath}/settings`, overlaySettingsSchema);
  const [copied, setCopied] = useState(false);
  const url = overlay.data?.url;
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      trackPanelEvent('first_run_pack_obs_copied');
    } catch {
      showToast({ tone: 'error', title: t('overlay.toast.copyUrlFailed') });
    }
  };
  return (
    <>
      <Header icon={<MonitorPlay aria-hidden />} title={t('firstRunPack.obs.title')} description={t('firstRunPack.obs.description', { count: alerts })} />
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-xs font-bold tracking-wide text-fg-muted uppercase">{t('firstRunPack.obs.url')}</span>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {/* The token stays hidden: the link is copied, never shown, so it does not end up on stream. */}
          <output aria-label={t('firstRunPack.obs.url')} className="flex h-10 min-w-0 flex-[1_1_14rem] items-center truncate rounded-lg border border-line-strong bg-bg px-3 font-mono text-xs text-fg-soft">
            {url ? `${url.slice(0, url.lastIndexOf('/') + 1)}••••••••••••` : '…'}
          </output>
          <Button variant="secondary" disabled={!url} onClick={() => void copy()}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}{copied ? t('firstRunPack.obs.copied') : t('firstRunPack.obs.copy')}
          </Button>
        </div>
      </div>
      <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5 text-sm text-fg-soft">
        <li>{t('firstRunPack.obs.step1')}</li>
        <li>{t('firstRunPack.obs.step2', { width: canvas.data?.width ?? 1920, height: canvas.data?.height ?? 1080 })}</li>
        <li>{t('firstRunPack.obs.step3')}</li>
      </ol>
      <p className="m-0 text-xs text-fg-muted">{t('firstRunPack.obs.secret')}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <Button asChild variant="ghost"><Link to="/channels/$channelId/overlay" params={{ channelId: channel.id }} onClick={onDone}>{t('firstRunPack.obs.toOverlay')}</Link></Button>
        <Button variant="primary" onClick={onDone}>{t('firstRunPack.obs.done')}</Button>
      </div>
    </>
  );
};

/** Offers the pack once, to the broadcaster of a channel with nothing in it yet. */
export const FirstRunPack = ({ channel }: { channel: PanelChannel }) => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const empty = useEmptyChannel(channel.id);
  const ideas = useChannelIdeas(channel.id, true);
  const [asked, setAsked] = useState(() => wasAsked(channel.id));
  const [language, setLanguage] = useState<Language>(currentLanguage);
  const [startLanguage] = useState<Language>(currentLanguage);
  const [saving, setSaving] = useState(false);
  /** Alerts added: then the pack shows where to put the overlay in OBS before it closes. */
  const [obsFor, setObsFor] = useState(0);
  const shown = (!asked && empty === true && ideas.loaded) || obsFor > 0;

  // Once, when the panel sends: the pack opens before posthog-js loads.
  const telemetry = usePanelTelemetryActive();
  const reported = useRef(false);
  useEffect(() => {
    if (!shown || !telemetry || reported.current) return;
    reported.current = true;
    trackPanelEvent('first_run_pack_shown', { bot_ready: channel.ready });
  }, [shown, telemetry, channel.ready]);

  if (!shown) return null;

  const remember = () => {
    try { localStorage.setItem(promptedKey(channel.id), '1'); } catch { /* It stays closed for this page view. */ }
    setAsked(true);
  };
  const close = () => {
    remember();
    setObsFor(0);
  };
  const skip = () => {
    if (obsFor === 0) trackPanelEvent('first_run_pack_skipped');
    close();
  };
  const apply = async () => {
    setSaving(true);
    let stored: Command[] = ideas.commands;
    const added = { command: 0, event: 0, alert: 0 };
    let failures = 0;
    for (const idea of PACK) {
      try {
        stored = [...stored, ...await ideas.add(idea, language, stored)];
        added[idea.kind as keyof typeof added] += 1;
      } catch {
        failures += 1;
      }
    }
    setSaving(false);
    trackPanelEvent('first_run_pack_completed', {
      commands: added.command, events: added.event, alerts: added.alert, failed: failures, language_changed: language !== startLanguage,
    });
    showToast(failures ? { tone: 'error', title: t('firstRunPack.error') } : { tone: 'success', title: t('firstRunPack.done') });
    remember();
    setObsFor(added.alert);
  };

  const commandNames = COMMANDS.map((id) => `!${twitchPreset(language, id).command.aliases[0]}`).join(' · ');
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !saving) skip(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/65 backdrop-blur-sm" style={{ zIndex: 999 }} />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[54rem] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-pop outline-none sm:p-6"
          style={{ zIndex: 1000 }}
        >
          {obsFor > 0 ? <ObsStep channel={channel} alerts={obsFor} onDone={close} /> : (
            <>
              <Header title={channel.ready ? t('firstRunPack.title') : t('firstRunPack.titleWithoutBot')} description={t('firstRunPack.description')} />
              <FirstRunPreview botName={channel.bot ?? channel.name} language={language} />
              <div className="grid gap-2 sm:grid-cols-3">
                <Summary title={t('firstRunPack.commands', { count: COMMANDS.length })} text={commandNames} />
                <Summary title={t('firstRunPack.thanks', { count: EVENTS.length })} text={t('firstRunPack.thanksText')} />
                <Summary title={t('firstRunPack.alerts', { count: ALERTS.length })} text={t('firstRunPack.alertsText')} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <LanguageSelect value={language} onValueChange={setLanguage} ariaLabel={t('firstRunPack.language')} className="w-40" />
                <div className="flex flex-[1_1_auto] justify-end gap-2">
                  <Button variant="ghost" disabled={saving} onClick={skip}>{t('firstRunPack.later')}</Button>
                  <Button variant="primary" className="max-sm:flex-1" disabled={saving} onClick={() => void apply()}>
                    {saving ? t('firstRunPack.adding') : t('firstRunPack.add')}
                  </Button>
                </div>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
