import { Brain } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { settingsSchema } from '@runge-bot/contracts/channels';
import { channelPath, useChannelQuery } from '../content/resources';
import { cn } from '../ui/cn';
import { helperGradientClass } from './look';

const AiHelperChat = lazy(async () => ({ default: (await import('./AiHelperChat')).AiHelperChat }));

/**
 * The floating button of the AI helper and its chat, for the broadcaster, while the channel has an AI
 * server and the helper on. Once opened, the chat stays mounted: closing it keeps the draft and the
 * answer on its way. `data-ai-helper` makes the shell leave room for the button under the page.
 */
export const AiHelper = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const settings = useChannelQuery(channelId, 'settings', channelPath(channelId, 'settings'), settingsSchema);
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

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
        aria-label={t('aiHelper.open')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => { setOpened(true); setOpen(true); }}
        className={cn(
          'group fixed right-4 bottom-4 z-20 grid size-14.5 cursor-pointer place-items-center rounded-full text-white lg:right-6.5 lg:bottom-6.5',
          'shadow-[0_10px_30px_-6px_#c65bea99,0_0_0_1px_#ffffff26] transition-[transform,box-shadow] duration-150',
          'hover:scale-105 hover:shadow-[0_12px_38px_-4px_#c65beacc,0_0_0_1px_#ffffff40] active:scale-100',
          'outline-none focus-visible:ring-4 focus-visible:ring-accent/50',
          helperGradientClass,
          open && 'hidden',
        )}
      >
        <Brain className="size-7" aria-hidden />
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute right-full mr-3 rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-[13px] whitespace-nowrap text-fg shadow-pop',
            'opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100',
          )}
        >
          {t('aiHelper.open')}
        </span>
      </button>
      {opened && (
        <Suspense fallback={null}>
          <AiHelperChat channelId={channelId} open={open} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </div>
  );
};
