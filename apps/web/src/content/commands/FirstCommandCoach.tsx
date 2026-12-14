import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import type { Language } from '../../i18n';
import { Button } from '../../ui/Button';
import { useCurrentChannel } from '../../channel/currentChannel';
import { trackPanelEvent } from '../../telemetry/telemetryClient';

const TOUR_KEY = 'runge_bot_first_command_tour';
const targetNames = ['command-name', 'command-response', 'command-save'] as const;
const titleKeys = ['firstCommandTour.steps.name.title', 'firstCommandTour.steps.reply.title', 'firstCommandTour.steps.save.title'] as const;
const textKeys = ['firstCommandTour.steps.name.text', 'firstCommandTour.steps.reply.text', 'firstCommandTour.steps.save.text'] as const;

export const useFirstCommandTour = (channelId: string) => {
  const key = `${TOUR_KEY}:${channelId}`;
  const [active, setActive] = useState(() => {
    try { return sessionStorage.getItem(key) === '1'; } catch { return false; }
  });
  return {
    active,
    begin: () => {
      try { sessionStorage.setItem(key, '1'); } catch { /* The guide still works in this page. */ }
      trackPanelEvent('first_command_guide_opened');
      setActive(true);
    },
    finish: () => {
      try { sessionStorage.removeItem(key); } catch { /* The guide can be skipped for this page view. */ }
      setActive(false);
    },
  };
};

export const GuidedCommandButton = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const navigate = useNavigate();
  const tour = useFirstCommandTour(String(channel.id));
  return (
    <Button variant="secondary" onClick={() => {
      tour.begin();
      void navigate({ to: '/channels/$channelId/commands/new', params: { channelId: String(channel.id) } });
    }}>{t('firstCommandTour.start')}</Button>
  );
};

export const firstCommandInitial = (language: Language) => ({
  aliases: language === 'es' ? '!hola' : '!hello',
  response: language === 'es' ? '¡Hola, {USER.displayName}! Qué bueno verte por aquí 💜' : 'Hi, {USER.displayName}! Great to see you here 💜',
});

/** An accessible, non-blocking spotlight that follows the three fields of a simple text command. */
export const FirstCommandCoach = ({ active, onClose }: { active: boolean; onClose: (outcome: 'completed' | 'skipped') => void }) => {
  const { t } = useTranslation();
  const maskId = `command-tour-${useId().replaceAll(':', '')}`;
  const [position, setPosition] = useState<{ x: number; y: number; width: number; height: number; left: number; top: number }>();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!active) return;
    const update = () => {
      const target = document.querySelector<HTMLElement>(`[data-tour-target="${targetNames[step]}"]`);
      if (!target) return;
      if (step === 0 && target.getBoundingClientRect().top > window.innerHeight) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const rect = target.getBoundingClientRect();
      const width = 340;
      const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left + rect.width / 2 - width / 2));
      const popoverHeight = 192;
      const top = rect.bottom + 14 + popoverHeight < window.innerHeight
        ? rect.bottom + 14
        : Math.max(12, rect.top - popoverHeight - 14);
      setPosition({ x: rect.left - 8, y: rect.top - 8, width: rect.width + 16, height: rect.height + 16, left, top });
    };
    const frame = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [active, step]);

  if (!active || typeof document === 'undefined') return null;
  const next = () => {
    if (step >= targetNames.length - 1) onClose('completed');
    else setStep((value) => value + 1);
  };

  return createPortal(
    <>
      {position && <svg aria-hidden className="pointer-events-none fixed inset-0 z-[60] size-full">
        <defs><mask id={maskId}><rect width="100%" height="100%" fill="white" /><rect x={position.x} y={position.y} width={position.width} height={position.height} rx="12" fill="black" /></mask></defs>
        <rect width="100%" height="100%" fill="#090a12" fillOpacity=".76" mask={`url(#${maskId})`} />
        <rect x={position.x} y={position.y} width={position.width} height={position.height} rx="12" fill="none" stroke="#b8a4ff" strokeWidth="2" />
      </svg>}
      <section role="dialog" aria-labelledby="first-command-tour-title" aria-describedby="first-command-tour-text" className="fixed z-[61] flex w-[min(340px,calc(100vw-24px))] flex-col gap-3 rounded-2xl border border-accent/60 bg-surface p-4 shadow-pop" style={{ left: position?.left ?? 12, top: position?.top ?? 12 }}>
        <p className="m-0 text-[10px] font-bold tracking-widest text-accent uppercase">{t('firstCommandTour.progress', { current: step + 1, total: targetNames.length })}</p>
        <h2 id="first-command-tour-title" className="m-0 text-base font-bold text-fg">{t(titleKeys[step])}</h2>
        <p id="first-command-tour-text" className="m-0 text-sm leading-relaxed text-fg-muted">{t(textKeys[step])}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => onClose('skipped')}>{t('firstCommandTour.skip')}</Button>
          <div className="flex gap-2">
            {step > 0 && <Button variant="secondary" size="sm" onClick={() => setStep((value) => value - 1)}>{t('firstCommandTour.back')}</Button>}
            <Button variant="primary" size="sm" onClick={next}>{t(step === targetNames.length - 1 ? 'firstCommandTour.finish' : 'firstCommandTour.next')}</Button>
          </div>
        </div>
      </section>
    </>,
    document.body,
  );
};
