import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { trackPanelEvent } from '../telemetry/telemetryClient';
import type { Language } from '../i18n';

export type GuidedResource = 'commands' | 'events' | 'timers' | 'lists';

/** Editable starter copy for the first event/timer action. A timer has no viewer context, so its greeting addresses chat. */
export const firstCreateAction = (resource: 'events' | 'timers', language: Language) => {
  if (resource === 'events') return language === 'es'
    ? '👋 ¡Hola, {USER.displayName}! Gracias por ser parte del stream 💜'
    : '👋 Hi, {USER.displayName}! Thanks for being part of the stream 💜';
  return language === 'es'
    ? '👋 ¡Hola, chat! ¿Cómo andan? 💜'
    : '👋 Hi, chat! How’s everyone doing? 💜';
};

const doneKey = (channelId: string, resource: GuidedResource) => `runge_bot_manual_${resource}_created:${channelId}`;
const dismissedKey = (channelId: string, resource: GuidedResource) => `runge_bot_manual_${resource}_guide_dismissed:${channelId}`;
const pendingKey = (channelId: string, resource: GuidedResource) => `runge_bot_manual_${resource}_guide:${channelId}`;

/** Imports do not count: only a successful manual creation writes this completion marker. */
export const useFirstCreateGuide = (channelId: string, resource: GuidedResource) => {
  const done = doneKey(channelId, resource);
  const dismissed = dismissedKey(channelId, resource);
  const pending = pendingKey(channelId, resource);
  const [active, setActive] = useState(() => {
    try { return localStorage.getItem(done) !== '1' && localStorage.getItem(dismissed) !== '1' && sessionStorage.getItem(pending) === '1'; } catch { return false; }
  });
  return {
    active,
    begin: () => {
      try { if (localStorage.getItem(done) === '1' || localStorage.getItem(dismissed) === '1') return; sessionStorage.setItem(pending, '1'); } catch { /* The destination still works without storage. */ }
      trackPanelEvent('first_manual_create_guide_opened', { resource });
      setActive(true);
    },
    complete: () => {
      let isFirst = true;
      try { isFirst = localStorage.getItem(done) !== '1'; } catch { /* Keep this page view usable without storage. */ }
      try { localStorage.setItem(done, '1'); sessionStorage.removeItem(pending); } catch { /* Completion lasts for this page view. */ }
      if (isFirst) trackPanelEvent('first_manual_create_guide_completed', { resource });
      setActive(false);
    },
    dismiss: () => {
      try { localStorage.setItem(dismissed, '1'); sessionStorage.removeItem(pending); } catch { /* The guide can still be dismissed for this page view. */ }
      trackPanelEvent('first_manual_create_guide_skipped', { resource });
      setActive(false);
    },
  };
};

const steps: Record<GuidedResource, readonly string[]> = {
  commands: ['name', 'reply', 'variables', 'save'],
  events: ['name', 'reply', 'variables', 'save'],
  timers: ['name', 'reply', 'variables', 'save'],
  lists: ['name', 'save'],
};
const guideCopy = {
  commands: [
    { title: 'firstCreateGuides.commands.steps.name.title', text: 'firstCreateGuides.commands.steps.name.text' },
    { title: 'firstCreateGuides.commands.steps.reply.title', text: 'firstCreateGuides.commands.steps.reply.text' },
    { title: 'firstCreateGuides.commands.steps.variables.title', text: 'firstCreateGuides.commands.steps.variables.text' },
    { title: 'firstCreateGuides.commands.steps.save.title', text: 'firstCreateGuides.commands.steps.save.text' },
  ],
  events: [
    { title: 'firstCreateGuides.events.steps.name.title', text: 'firstCreateGuides.events.steps.name.text' },
    { title: 'firstCreateGuides.events.steps.reply.title', text: 'firstCreateGuides.events.steps.reply.text' },
    { title: 'firstCreateGuides.events.steps.variables.title', text: 'firstCreateGuides.events.steps.variables.text' },
    { title: 'firstCreateGuides.events.steps.save.title', text: 'firstCreateGuides.events.steps.save.text' },
  ],
  timers: [
    { title: 'firstCreateGuides.timers.steps.name.title', text: 'firstCreateGuides.timers.steps.name.text' },
    { title: 'firstCreateGuides.timers.steps.reply.title', text: 'firstCreateGuides.timers.steps.reply.text' },
    { title: 'firstCreateGuides.timers.steps.variables.title', text: 'firstCreateGuides.timers.steps.variables.text' },
    { title: 'firstCreateGuides.timers.steps.save.title', text: 'firstCreateGuides.timers.steps.save.text' },
  ],
  lists: [
    { title: 'firstCreateGuides.lists.steps.name.title', text: 'firstCreateGuides.lists.steps.name.text' },
    { title: 'firstCreateGuides.lists.steps.save.title', text: 'firstCreateGuides.lists.steps.save.text' },
  ],
} as const;

/** Short spotlight guide shared by the first manual create flow for each section. */
export const FirstCreateCoach = ({ resource, active, onClose, showVariablesPanel = false }: {
  resource: GuidedResource; active: boolean; onClose: () => void; showVariablesPanel?: boolean;
}) => {
  const { t } = useTranslation();
  const maskId = `create-tour-${useId().replaceAll(':', '')}`;
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<{ x: number; y: number; width: number; height: number; left: number; top: number }>();
  const resourceSteps = steps[resource];
  useEffect(() => {
    if (!active) return;
    const update = () => {
      const stepName = resourceSteps[step];
      const spotlightVariablesPanel = showVariablesPanel && stepName === 'variables';
      const targetName = spotlightVariablesPanel ? 'variablesPanel' : stepName;
      const target = document.querySelector<HTMLElement>(`[data-first-create="${resource}-${targetName}"]`);
      if (!target) return;
      const box = target.getBoundingClientRect();
      const width = 340;
      const left = spotlightVariablesPanel
        ? Math.max(12, Math.min(window.innerWidth - width - 12, box.left - width - 14))
        : Math.max(12, Math.min(window.innerWidth - width - 12, box.left + box.width / 2 - width / 2));
      const top = spotlightVariablesPanel
        ? Math.max(12, Math.min(window.innerHeight - 180, box.top + 160))
        : box.bottom + 210 < window.innerHeight ? box.bottom + 14 : Math.max(12, box.top - 200);
      setRect({ x: box.left - 8, y: box.top - 8, width: box.width + 16, height: box.height + 16, left, top });
    };
    const frame = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, [active, resource, resourceSteps, showVariablesPanel, step]);
  if (!active || typeof document === 'undefined') return null;
  const close = () => { setStep(0); onClose(); };
  const next = () => step === resourceSteps.length - 1 ? close() : setStep((value) => value + 1);
  const copy = guideCopy[resource][step]!;
  return createPortal(<>
    {rect && <svg aria-hidden className="pointer-events-none fixed inset-0 z-[60] size-full"><defs><mask id={maskId}><rect width="100%" height="100%" fill="white" /><rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} rx="12" fill="black" /></mask></defs><rect width="100%" height="100%" fill="#090a12" fillOpacity=".76" mask={`url(#${maskId})`} /><rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} rx="12" fill="none" stroke="#b8a4ff" strokeWidth="2" /></svg>}
    <section role="dialog" aria-labelledby="first-create-title" aria-describedby="first-create-text" className="fixed z-[61] flex w-[min(340px,calc(100vw-24px))] flex-col gap-3 rounded-2xl border border-accent/60 bg-surface p-4 shadow-pop" style={{ left: rect?.left ?? 12, top: rect?.top ?? 12 }}>
      <p className="m-0 text-[10px] font-bold tracking-widest text-accent uppercase">{t('firstCreateGuides.progress', { current: step + 1, total: resourceSteps.length })}</p>
      <h2 id="first-create-title" className="m-0 text-base font-bold text-fg">{t(copy.title)}</h2>
      <p id="first-create-text" className="m-0 text-sm leading-relaxed text-fg-muted">{t(copy.text)}</p>
      <div className="flex items-center justify-between gap-2"><Button variant="ghost" size="sm" onClick={close}>{t('firstCreateGuides.skip')}</Button><div className="flex gap-2">{step > 0 && <Button variant="secondary" size="sm" onClick={() => setStep((value) => value - 1)}>{t('firstCreateGuides.back')}</Button>}<Button variant="primary" size="sm" onClick={next}>{t(step === resourceSteps.length - 1 ? 'firstCreateGuides.finish' : 'firstCreateGuides.next')}</Button></div></div>
    </section>
  </>, document.body);
};
