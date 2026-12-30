import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { Language } from '../i18n';
import { cn } from '../ui/cn';
import { previewAlertUrl } from './previewAlert';
import { PREVIEW_EVENTS, PREVIEW_SAMPLE, previewThanks } from './previewSamples';

/** If the page never says it ended (it did not load), the next one comes anyway. */
const FALLBACK_MS = 9000;

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};
const subscribeOnline = (listener: () => void) => {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
};

/**
 * The chat and the stream of a channel with the pack: each event in turn, the bot's thanks in the chat and the real
 * base alert on screen (the public site's page, silent). Only while it is shown: closing the pack removes the page.
 */
export const FirstRunPreview = ({ botName, language }: { botName: string; language: Language }) => {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const visible = useSyncExternalStore(subscribeVisibility, () => document.visibilityState !== 'hidden', () => true);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const event = PREVIEW_EVENTS[index]!;

  useEffect(() => {
    if (!visible) return undefined;
    const next = () => setIndex((current) => (current + 1) % PREVIEW_EVENTS.length);
    const ended = (message: MessageEvent) => {
      const alert = frame.current?.contentWindow;
      if (alert && message.source === alert && (message.data as { type?: unknown } | null)?.type === 'RUNGE_PAGE_DONE') next();
    };
    window.addEventListener('message', ended);
    const timer = window.setTimeout(next, online ? FALLBACK_MS : FALLBACK_MS / 2);
    return () => {
      window.removeEventListener('message', ended);
      window.clearTimeout(timer);
    };
  }, [index, visible, online]);

  const sample = { user: PREVIEW_SAMPLE.user_name, total: PREVIEW_SAMPLE.total, months: PREVIEW_SAMPLE.cumulative_months, bits: PREVIEW_SAMPLE.bits, raider: PREVIEW_SAMPLE.from_broadcaster_user_name, viewers: PREVIEW_SAMPLE.viewers };
  const thanks = previewThanks(language, event);
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_1.15fr]">
      <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-bg p-3.5 text-[13px]" aria-label={t('firstRunPack.chatTitle')} role="group">
        <span className="text-[11px] font-bold tracking-wider text-fg-muted uppercase">{t('firstRunPack.chatTitle')}</span>
        <p className="m-0 text-xs text-fg-muted italic" lang={language}>★ {t(`firstRunPack.preview.${event}`, { ...sample, lng: language })}</p>
        <p className="m-0 -mx-1.5 rounded-lg bg-accent-soft px-1.5 py-1 leading-snug" lang={language} data-testid="first-run-thanks">
          <BotName name={botName} />{thanks}
        </p>
        <p className="m-0 leading-snug max-[700px]:hidden [@media(max-height:700px)]:hidden"><span className="font-bold text-chat">pepe_gamer</span>: !followage</p>
        <p className="m-0 leading-snug max-[700px]:hidden [@media(max-height:700px)]:hidden" lang={language}>
          <BotName name={botName} />{t('firstRunPack.preview.followage', { user: 'pepe_gamer', lng: language })}
        </p>
      </div>
      <div
        className="relative min-h-40 min-w-0 overflow-hidden rounded-xl border border-line bg-[radial-gradient(120%_90%_at_70%_20%,#3b2a6b_0%,#14121f_60%)] sm:aspect-video"
        role="group" aria-label={t('firstRunPack.streamTitle')}
      >
        <span className="absolute top-2.5 left-3 z-10 text-[11px] font-bold tracking-wider text-white/65 uppercase">{t('firstRunPack.streamTitle')}</span>
        {visible && online ? (
          <iframe
            key={`${index}:${language}`} ref={frame} title={t('firstRunPack.streamTitle')} src={previewAlertUrl(language, event)}
            referrerPolicy="no-referrer" tabIndex={-1} aria-hidden
            // The page sizes itself to its box (min(1vw, 3vh)): a 3:1 box as wide as the stage keeps its text readable.
            className="pointer-events-none absolute top-1/2 left-1/2 aspect-[3/1] w-[94%] -translate-x-1/2 -translate-y-1/2 border-0 bg-transparent"
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center p-6">
            <p className="m-0 rounded-xl border border-accent/50 bg-black/60 px-4 py-2.5 text-center text-sm font-semibold text-white" lang={language}>{thanks}</p>
          </div>
        )}
        <div className="absolute inset-x-0 bottom-2 z-10 flex justify-center gap-1.5" aria-hidden>
          {PREVIEW_EVENTS.map((key, position) => (
            <span key={key} className={cn('h-1.5 rounded-full bg-white/30 transition-all', position === index ? 'w-4 bg-white' : 'w-1.5')} />
          ))}
        </div>
      </div>
    </div>
  );
};

const BotName = ({ name }: { name: string }) => (
  <>
    <span className="mr-1 rounded bg-accent px-1 align-[1px] text-[10px] font-extrabold text-on-accent">BOT</span>
    <span className="font-bold text-accent">{name}</span>:{' '}
  </>
);
