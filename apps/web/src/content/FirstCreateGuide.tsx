import { ExternalLink, LifeBuoy } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { CodeValue } from '../docs/shared';
import { Button } from '../ui/Button';
import { trackPanelEvent } from '../telemetry/telemetryClient';
import type { Language } from '../i18n';
import type { en } from '../i18n/en';

export type GuidedResource = 'commands' | 'reactions' | 'events' | 'timers' | 'lists' | 'overlay' | 'music' | 'giveaways' | 'ai';

/** Editable starter copy for the first event, timer, or reaction action. A timer has no viewer context, so its greeting addresses chat. */
export const firstCreateAction = (resource: 'events' | 'timers' | 'reactions', language: Language) => {
  if (resource === 'reactions') return language === 'es'
    ? '¡Hola, {USER.displayName}! Te damos la bienvenida al stream 💜'
    : 'Hi, {USER.displayName}! Welcome to the stream 💜';
  if (resource === 'events') return language === 'es'
    ? '👋 ¡Hola, {USER.displayName}! Gracias por ser parte del stream 💜'
    : '👋 Hi, {USER.displayName}! Thanks for being part of the stream 💜';
  return language === 'es'
    ? '👋 ¡Hola, chat! ¿Cómo andan? 💜'
    : '👋 Hi, chat! How’s everyone doing? 💜';
};

/** The phrases of the first reaction, which greets. */
export const firstReactionPhrases = (language: Language) => (language === 'es' ? 'hola / buenas / buenas noches' : 'hi / hello / good evening');

const doneKey = (channelId: string, resource: GuidedResource) => `runge_bot_manual_${resource}_created:${channelId}`;
const dismissedKey = (channelId: string, resource: GuidedResource) => `runge_bot_manual_${resource}_guide_dismissed:${channelId}`;
const pendingKey = (channelId: string, resource: GuidedResource) => `runge_bot_manual_${resource}_guide:${channelId}`;

/** What pendingKey holds: the first time, or asked for with the help button, which works even after it was finished or skipped. */
const FIRST = '1';
const AGAIN = 'again';
const REOPEN_EVENT = 'runge-guide-reopen';

/** "Need a hand?": opens the guide of the page again. */
export const GuideHelpButton = ({ channelId, resource }: { channelId: string; resource: GuidedResource }) => {
  const { t } = useTranslation();
  return (
    <Button variant="secondary" onClick={() => window.dispatchEvent(new CustomEvent(REOPEN_EVENT, { detail: pendingKey(channelId, resource) }))}>
      <LifeBuoy aria-hidden />{t('firstCreateGuides.help')}
    </Button>
  );
};

/** What a link to the page with the guide shows, like the button. */
export const GuideHelpLabel = () => {
  const { t } = useTranslation();
  return <><LifeBuoy aria-hidden />{t('firstCreateGuides.help')}</>;
};

/**
 * Imports do not count: only a successful manual creation writes this completion marker. The help button opens the guide
 * in the page that is already open, whatever was stored.
 */
export const useFirstCreateGuide = (channelId: string, resource: GuidedResource) => {
  const done = doneKey(channelId, resource);
  const dismissed = dismissedKey(channelId, resource);
  const pending = pendingKey(channelId, resource);
  const [open, setOpen] = useState<'first' | 'again' | undefined>(() => {
    try {
      if (sessionStorage.getItem(pending) === AGAIN) return 'again';
      return localStorage.getItem(done) !== '1' && localStorage.getItem(dismissed) !== '1' && sessionStorage.getItem(pending) === FIRST ? 'first' : undefined;
    } catch { return undefined; }
  });
  const [opened, setOpened] = useState(open ? 1 : 0);
  useEffect(() => {
    // Asked for once: the next visit does not open it.
    try { if (sessionStorage.getItem(pending) === AGAIN) sessionStorage.removeItem(pending); } catch { /* It opens again at most. */ }
    const reopen = (event: Event) => {
      if ((event as CustomEvent<unknown>).detail !== pending) return;
      setOpen((current) => current ?? 'again');
      setOpened((count) => count + 1);
    };
    window.addEventListener(REOPEN_EVENT, reopen);
    return () => window.removeEventListener(REOPEN_EVENT, reopen);
  }, [pending]);
  return {
    active: open !== undefined,
    /** Opened with the help button, not by itself the first time. */
    again: open === 'again',
    /** How many times it was opened in this page: the text it starts with stays after it is closed. */
    opened,
    /** Before going to the page that has the guide: it opens there. */
    openThere: () => {
      try { sessionStorage.setItem(pending, AGAIN); } catch { /* The destination still works without storage. */ }
    },
    begin: () => {
      if (open === 'again') return;
      try { if (localStorage.getItem(done) === '1' || localStorage.getItem(dismissed) === '1') return; sessionStorage.setItem(pending, FIRST); } catch { /* The destination still works without storage. */ }
      trackPanelEvent('first_manual_create_guide_opened', { resource });
      setOpen('first');
      setOpened((count) => count || 1);
    },
    complete: () => {
      let isFirst = true;
      try { isFirst = localStorage.getItem(done) !== '1'; } catch { /* Keep this page view usable without storage. */ }
      try { localStorage.setItem(done, '1'); sessionStorage.removeItem(pending); } catch { /* Completion lasts for this page view. */ }
      if (isFirst && open !== 'again') trackPanelEvent('first_manual_create_guide_completed', { resource });
      setOpen(undefined);
    },
    dismiss: () => {
      try { localStorage.setItem(dismissed, '1'); sessionStorage.removeItem(pending); } catch { /* The guide can still be dismissed for this page view. */ }
      if (open !== 'again') trackPanelEvent('first_manual_create_guide_skipped', { resource });
      setOpen(undefined);
    },
  };
};

type GuideTextKey = {
  [Resource in GuidedResource]: `firstCreateGuides.${Resource}.steps.${keyof typeof en.firstCreateGuides[Resource]['steps'] & string}.${'title' | 'text'}`
}[GuidedResource];

const steps: Record<GuidedResource, readonly string[]> = {
  commands: ['name', 'reply', 'variables', 'save'],
  reactions: ['phrases', 'reply', 'variables', 'save'],
  events: ['name', 'reply', 'variables', 'save'],
  timers: ['name', 'reply', 'variables', 'save'],
  lists: ['name', 'save'],
  overlay: ['alerts', 'source', 'test'],
  giveaways: ['battle', 'source', 'overlay', 'prize', 'command', 'who', 'cry', 'open'],
  music: ['enable', 'source', 'song', 'video', 'commands'],
  ai: ['aiUrl', 'aiApiKey', 'aiModel', 'aiHelperEnabled', 'aiChatEnabled', 'aiMemoryMessages', 'aiCooldownSeconds', 'aiChatLanguage', 'aiTrigger'],
};

interface StepCopy {
  title: GuideTextKey;
  text: GuideTextKey;
  /** A value to copy into the field. */
  example?: string;
  /** Where to get the value. */
  link?: { href: string; label: 'firstCreateGuides.ai.createKey' };
  /** The button that goes on, when it is not "Next". */
  next?: 'overlay.baseAlerts.choose';
}
const guideCopy: Record<GuidedResource, readonly StepCopy[]> = {
  commands: [
    { title: 'firstCreateGuides.commands.steps.name.title', text: 'firstCreateGuides.commands.steps.name.text' },
    { title: 'firstCreateGuides.commands.steps.reply.title', text: 'firstCreateGuides.commands.steps.reply.text' },
    { title: 'firstCreateGuides.commands.steps.variables.title', text: 'firstCreateGuides.commands.steps.variables.text' },
    { title: 'firstCreateGuides.commands.steps.save.title', text: 'firstCreateGuides.commands.steps.save.text' },
  ],
  reactions: [
    { title: 'firstCreateGuides.reactions.steps.phrases.title', text: 'firstCreateGuides.reactions.steps.phrases.text' },
    { title: 'firstCreateGuides.reactions.steps.reply.title', text: 'firstCreateGuides.reactions.steps.reply.text' },
    { title: 'firstCreateGuides.reactions.steps.variables.title', text: 'firstCreateGuides.reactions.steps.variables.text' },
    { title: 'firstCreateGuides.reactions.steps.save.title', text: 'firstCreateGuides.reactions.steps.save.text' },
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
  overlay: [
    { title: 'firstCreateGuides.overlay.steps.alerts.title', text: 'firstCreateGuides.overlay.steps.alerts.text', next: 'overlay.baseAlerts.choose' },
    { title: 'firstCreateGuides.overlay.steps.source.title', text: 'firstCreateGuides.overlay.steps.source.text' },
    { title: 'firstCreateGuides.overlay.steps.test.title', text: 'firstCreateGuides.overlay.steps.test.text' },
  ],
  music: [
    { title: 'firstCreateGuides.music.steps.enable.title', text: 'firstCreateGuides.music.steps.enable.text' },
    { title: 'firstCreateGuides.music.steps.source.title', text: 'firstCreateGuides.music.steps.source.text' },
    { title: 'firstCreateGuides.music.steps.song.title', text: 'firstCreateGuides.music.steps.song.text' },
    { title: 'firstCreateGuides.music.steps.video.title', text: 'firstCreateGuides.music.steps.video.text' },
    { title: 'firstCreateGuides.music.steps.commands.title', text: 'firstCreateGuides.music.steps.commands.text', example: '!sr bohemian rhapsody' },
  ],
  giveaways: [
    { title: 'firstCreateGuides.giveaways.steps.battle.title', text: 'firstCreateGuides.giveaways.steps.battle.text' },
    { title: 'firstCreateGuides.giveaways.steps.source.title', text: 'firstCreateGuides.giveaways.steps.source.text' },
    { title: 'firstCreateGuides.giveaways.steps.overlay.title', text: 'firstCreateGuides.giveaways.steps.overlay.text' },
    { title: 'firstCreateGuides.giveaways.steps.prize.title', text: 'firstCreateGuides.giveaways.steps.prize.text' },
    { title: 'firstCreateGuides.giveaways.steps.command.title', text: 'firstCreateGuides.giveaways.steps.command.text' },
    { title: 'firstCreateGuides.giveaways.steps.who.title', text: 'firstCreateGuides.giveaways.steps.who.text' },
    { title: 'firstCreateGuides.giveaways.steps.cry.title', text: 'firstCreateGuides.giveaways.steps.cry.text' },
    { title: 'firstCreateGuides.giveaways.steps.open.title', text: 'firstCreateGuides.giveaways.steps.open.text' },
  ],
  // Groq is the example provider, like in the documentation's AI page.
  ai: [
    { title: 'firstCreateGuides.ai.steps.aiUrl.title', text: 'firstCreateGuides.ai.steps.aiUrl.text', example: 'https://api.groq.com/openai/v1' },
    {
      title: 'firstCreateGuides.ai.steps.aiApiKey.title',
      text: 'firstCreateGuides.ai.steps.aiApiKey.text',
      link: { href: 'https://console.groq.com/keys', label: 'firstCreateGuides.ai.createKey' },
    },
    { title: 'firstCreateGuides.ai.steps.aiModel.title', text: 'firstCreateGuides.ai.steps.aiModel.text', example: 'openai/gpt-oss-120b' },
    { title: 'firstCreateGuides.ai.steps.aiHelperEnabled.title', text: 'firstCreateGuides.ai.steps.aiHelperEnabled.text' },
    { title: 'firstCreateGuides.ai.steps.aiChatEnabled.title', text: 'firstCreateGuides.ai.steps.aiChatEnabled.text' },
    { title: 'firstCreateGuides.ai.steps.aiMemoryMessages.title', text: 'firstCreateGuides.ai.steps.aiMemoryMessages.text' },
    { title: 'firstCreateGuides.ai.steps.aiCooldownSeconds.title', text: 'firstCreateGuides.ai.steps.aiCooldownSeconds.text' },
    { title: 'firstCreateGuides.ai.steps.aiChatLanguage.title', text: 'firstCreateGuides.ai.steps.aiChatLanguage.text' },
    { title: 'firstCreateGuides.ai.steps.aiTrigger.title', text: 'firstCreateGuides.ai.steps.aiTrigger.text' },
  ],
};

/** Short spotlight guide shared by the first manual create flow for each section and the first AI setup. `onFinish` (default `onClose`) runs after the last step. With `controlled`, the page decides the step from what was done, so there is no way back. `again`: the help button opened it. `onStep` hears each step, for a page that has to show where it is. */
export const FirstCreateCoach = ({ resource, active, again = false, onClose, onFinish = onClose, onStep, showVariablesPanel = false, controlled }: {
  resource: GuidedResource; active: boolean; again?: boolean; onClose: () => void; onFinish?: () => void; onStep?: (step: string) => void; showVariablesPanel?: boolean;
  controlled?: { step: number; onNext: () => void };
}) => {
  const { t } = useTranslation();
  const maskId = `create-tour-${useId().replaceAll(':', '')}`;
  const dialog = useRef<HTMLElement>(null);
  const [ownStep, setStep] = useState(0);
  const step = controlled?.step ?? ownStep;
  const [rect, setRect] = useState<{ x: number; y: number; width: number; height: number; left: number; top: number }>();
  const resourceSteps = steps[resource];
  useEffect(() => { if (active) onStep?.(resourceSteps[step]!); }, [active, onStep, resourceSteps, step]);
  useEffect(() => {
    if (!active) return;
    const targetOf = (name?: string) => document.querySelector<HTMLElement>(`[data-first-create="${resource}-${name}"]`);
    const update = () => {
      const stepName = resourceSteps[step];
      const spotlightVariablesPanel = showVariablesPanel && stepName === 'variables';
      const targetName = spotlightVariablesPanel ? 'variablesPanel' : stepName;
      const target = targetOf(targetName);
      if (!target) return;
      const box = target.getBoundingClientRect();
      const width = 340;
      const height = dialog.current?.offsetHeight || 196;
      const fitsBelow = box.bottom + height + 26 < window.innerHeight;
      // Without room below or above, the text goes beside the field, so it never covers it if it can be avoided.
      const beside = fitsBelow || box.top - height - 14 >= 12 ? undefined
        : [box.right + 14, box.left - width - 14].find((x) => x >= 12 && x + width + 12 <= window.innerWidth);
      const left = spotlightVariablesPanel
        ? Math.max(12, Math.min(window.innerWidth - width - 12, box.left - width - 14))
        : beside ?? Math.max(12, Math.min(window.innerWidth - width - 12, box.left + box.width / 2 - width / 2));
      const top = spotlightVariablesPanel
        ? Math.max(12, Math.min(window.innerHeight - 180, box.top + 160))
        : fitsBelow ? box.bottom + 14
          : beside !== undefined ? Math.max(12, Math.min(window.innerHeight - height - 12, box.top))
            : Math.max(12, box.top - height - 14);
      setRect({ x: box.left - 8, y: box.top - 8, width: box.width + 16, height: box.height + 16, left, top });
    };
    const bringUp = () => {
      const target = targetOf(resourceSteps[step]);
      // The AI's options fill more than a screen: bring the step's one up, with room for the text below it.
      if (resource === 'ai') target?.scrollIntoView({ block: 'start' });
      // Any other form can too, on a small screen or with the guide opened from anywhere on the page: out of sight, not even its text can be reached.
      else target?.scrollIntoView({ block: 'center' });
    };
    /** The page is still opening the part that has the field. */
    let hidden = false;
    // The field grows with its messages, and both when the fonts load.
    const resizes = new ResizeObserver(() => {
      if (hidden && targetOf(resourceSteps[step])?.offsetHeight) {
        hidden = false;
        bringUp();
      }
      update();
    });
    /** Frames left for the page to show a part it has to open for this step. */
    let waits = 60;
    let frame = requestAnimationFrame(function show() {
      const target = targetOf(resourceSteps[step]);
      if (!target && waits > 0) {
        waits -= 1;
        frame = requestAnimationFrame(show);
        return;
      }
      hidden = !!target && !target.offsetHeight;
      bringUp();
      for (const element of [target, dialog.current]) if (element) resizes.observe(element);
      update();
    });
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => { cancelAnimationFrame(frame); resizes.disconnect(); window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, [active, resource, resourceSteps, showVariablesPanel, step]);
  if (!active || typeof document === 'undefined') return null;
  const close = () => { setStep(0); onClose(); };
  const finish = () => { setStep(0); onFinish(); };
  const next = () => step === resourceSteps.length - 1 ? finish() : controlled ? controlled.onNext() : setStep((value) => value + 1);
  const copy = guideCopy[resource][step]!;
  return createPortal(<>
    {rect && <svg aria-hidden className="pointer-events-none fixed inset-0 z-[60] size-full"><defs><mask id={maskId}><rect width="100%" height="100%" fill="white" /><rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} rx="12" fill="black" /></mask></defs><rect width="100%" height="100%" fill="#090a12" fillOpacity=".76" mask={`url(#${maskId})`} /><rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} rx="12" fill="none" stroke="#b8a4ff" strokeWidth="2" /></svg>}
    <section ref={dialog} role="dialog" aria-labelledby="first-create-title" aria-describedby="first-create-text" className="fixed z-[61] flex w-[min(340px,calc(100vw-24px))] flex-col gap-3 rounded-2xl border border-accent/60 bg-surface p-4 shadow-pop" style={{ left: rect?.left ?? 12, top: rect?.top ?? 12 }}>
      <p className="m-0 text-[10px] font-bold tracking-widest text-accent uppercase">{t(again ? 'firstCreateGuides.progressAgain' : 'firstCreateGuides.progress', { current: step + 1, total: resourceSteps.length })}</p>
      <h2 id="first-create-title" className="m-0 text-base font-bold text-fg">{t(copy.title)}</h2>
      <p id="first-create-text" className="m-0 text-sm leading-relaxed text-fg-muted">{t(copy.text)}</p>
      {copy.example && <CodeValue key={copy.example} code={copy.example} />}
      {copy.link && <a href={copy.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-accent no-underline hover:underline">{t(copy.link.label)}<ExternalLink className="size-3.5" aria-hidden /></a>}
      <div className="flex items-center justify-between gap-2"><Button variant="ghost" size="sm" onClick={close}>{t('firstCreateGuides.skip')}</Button><div className="flex gap-2">{step > 0 && !controlled && <Button variant="secondary" size="sm" onClick={() => setStep((value) => value - 1)}>{t('firstCreateGuides.back')}</Button>}<Button variant="primary" size="sm" onClick={next}>{t(copy.next ?? (step === resourceSteps.length - 1 ? 'firstCreateGuides.finish' : 'firstCreateGuides.next'))}</Button></div></div>
    </section>
  </>, document.body);
};
