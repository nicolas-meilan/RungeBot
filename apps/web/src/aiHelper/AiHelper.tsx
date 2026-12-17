import { Brain, ChevronDown } from 'lucide-react';
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { settingsSchema } from '@runge-bot/contracts/channels';
import { channelPath, useChannelQuery } from '../content/resources';
import { cn } from '../ui/cn';
import { helperGradientClass } from './look';
import { chatBox, opensRight } from './placement';
import { useLauncher } from './useLauncher';

const AiHelperChat = lazy(async () => ({ default: (await import('./AiHelperChat')).AiHelperChat }));

/**
 * The floating button of the AI helper and its chat, for the broadcaster, while the channel has an AI
 * server and the helper on. Once opened, the chat stays mounted: closing it keeps the draft and the
 * answer on its way. The button can be dragged, and the chat stays next to it, where it fits. `data-ai-helper` makes the shell leave room for the button under the page.
 */
export const AiHelper = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const hintId = useId();
  const settings = useChannelQuery(channelId, 'settings', channelPath(channelId, 'settings'), settingsSchema);
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const { viewport, point, dragging, handlers } = useLauncher(open, () => { setOpened(true); setOpen(!open); });
  const box = chatBox(point, viewport);

  // Closing the chat gives the focus back to the button that opened it.
  useEffect(() => {
    if (wasOpen.current && !open) launcher.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const current = settings.data?.settings;
  if (!current?.aiHelperEnabled || !current.aiUrl) return null;
  return (
    <div data-ai-helper="" className="contents">
      <button
        ref={launcher}
        type="button"
        aria-label={t(open ? 'aiHelper.close' : 'aiHelper.open')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={hintId}
        {...handlers}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false);
          else handlers.onKeyDown(event);
        }}
        style={point}
        className={cn(
          'group fixed z-20 grid size-14.5 touch-none place-items-center rounded-full text-white select-none',
          'shadow-[0_10px_30px_-6px_#c65bea99,0_0_0_1px_#ffffff26] transition-[transform,box-shadow] duration-150',
          'hover:scale-105 hover:shadow-[0_12px_38px_-4px_#c65beacc,0_0_0_1px_#ffffff40] active:scale-100',
          'outline-none focus-visible:ring-4 focus-visible:ring-accent/50',
          helperGradientClass,
          dragging ? 'cursor-grabbing' : 'cursor-pointer',
          // Over a chat that fills the screen it would cover the text field.
          open && !box && 'hidden',
        )}
      >
        {open ? <ChevronDown className="size-7" aria-hidden /> : <Brain className="size-7" aria-hidden />}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute flex flex-col items-start rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-[13px] whitespace-nowrap text-fg shadow-pop',
            opensRight(point, viewport) ? 'left-full ml-3' : 'right-full mr-3',
            'opacity-0 transition-opacity',
            !dragging && !open && 'group-hover:opacity-100 group-focus-visible:opacity-100',
          )}
        >
          {t('aiHelper.open')}
          <span id={hintId} className="text-[11px] text-fg-muted">{t('aiHelper.moveHint')}</span>
        </span>
      </button>
      {opened && (
        <Suspense fallback={null}>
          <AiHelperChat channelId={channelId} open={open} box={box} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </div>
  );
};
