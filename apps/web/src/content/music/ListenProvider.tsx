import { GripHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { musicListenSchema, musicStateSchema } from '@runge-bot/contracts/music';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { getDesktopBridge } from '../../desktop/desktopBridge';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';
import { ListenContext, readListening, storeListening } from './listen';

/** YouTube allows no player under 200 x 200. */
const MIN_WIDTH = 320;
const heightOf = (width: number) => Math.round(width * 0.625);
const BAR_HEIGHT = 36;
const MARGIN = 12;
/** How long the state must say that it is over: one asked for just before turning it on may still arrive. */
const SETTLE_MS = 1_000;

interface Point { x: number; y: number }
interface Place extends Point { width: number }
const PLACE_KEY = 'runge-bot-music-player';
/** How late the player can be when something other than a scroll or its own size moves its place. */
const FOLLOW_MS = 200;

/** Where the small player fits whole in the window. */
const inside = ({ x, y, width: wanted }: Place): Place => {
  const width = Math.max(MIN_WIDTH, Math.min(window.innerWidth - 2 * MARGIN, (window.innerHeight - BAR_HEIGHT - 2 * MARGIN) / 0.625, wanted));
  return {
    x: Math.max(MARGIN, Math.min(window.innerWidth - width - MARGIN, x)),
    y: Math.max(MARGIN, Math.min(window.innerHeight - heightOf(width) - BAR_HEIGHT - MARGIN, y)),
    width,
  };
};

const readPlace = (): Place => {
  try {
    const { x, y, width } = JSON.parse(localStorage.getItem(PLACE_KEY) ?? '') as Place;
    if ([x, y, width].every(Number.isFinite)) return { x, y, width };
  } catch {
    // Never moved, or storage off.
  }
  // Above the button of the AI helper.
  return { x: Infinity, y: window.innerHeight - heightOf(MIN_WIDTH) - BAR_HEIGHT - 88, width: MIN_WIDTH };
};

/**
 * The page that plays, over the place Music has for it, or small and wherever it is dragged in the other sections. It is one
 * element for all of them: moved to another place of the page it would load again and stop the song.
 */
const Player = ({ channelId, url, slot, onStop, onLost }: { channelId: string; url: string; slot: HTMLElement | null; onStop: () => void; onLost: () => void }) => {
  const { t } = useTranslation();
  const frame = useRef<HTMLElement>(null);
  const [place, setPlace] = useState(readPlace);
  /** What the pointer does to the small player since it was pressed. */
  const grab = useRef<(pointer: Point) => Place>(undefined);
  const [since] = useState(() => Date.now());
  const { data: state, dataUpdatedAt } = useChannelQuery(channelId, 'music', channelPath(channelId, 'music'), musicStateSchema);
  // Turned off from another window, by going live, or because the server started again.
  const lost = state?.listening === false && dataUpdatedAt > since;
  useEffect(() => {
    if (!lost) return undefined;
    const timer = window.setTimeout(onLost, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [lost, onLost]);

  useEffect(() => {
    if (slot) return undefined;
    const fit = () => setPlace((current) => inside(current));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [slot]);

  // Follows its place in Music: at once when the page scrolls or the place changes size, and shortly after anything else
  // moves it. Looking on every frame cost as much as the video.
  useEffect(() => {
    const node = frame.current;
    if (!slot || !node) return undefined;
    const follow = () => {
      const { left, top, width, height } = slot.getBoundingClientRect();
      const view = slot.closest('[data-testid="page-scroll"]')?.getBoundingClientRect();
      const above = view ? Math.max(0, view.top - top) : 0;
      const below = view ? Math.max(0, top + height - view.bottom) : 0;
      Object.assign(node.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, clipPath: `inset(${above}px 0 ${below}px 0 round 12px)` });
    };
    follow();
    const resized = new ResizeObserver(follow);
    resized.observe(slot);
    // Captured: a scroll of the page's own box does not reach the window otherwise.
    window.addEventListener('scroll', follow, { capture: true, passive: true });
    window.addEventListener('resize', follow);
    const clock = window.setInterval(follow, FOLLOW_MS);
    return () => {
      resized.disconnect();
      window.removeEventListener('scroll', follow, { capture: true });
      window.removeEventListener('resize', follow);
      window.clearInterval(clock);
      node.style.clipPath = '';
    };
  }, [slot]);

  const shown = inside(place);
  const press = (event: PointerEvent, change: (moved: Point) => Place) => {
    const { clientX, clientY } = event;
    grab.current = ({ x, y }) => change({ x: x - clientX, y: y - clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const drag = (event: PointerEvent) => { if (grab.current) setPlace(inside(grab.current({ x: event.clientX, y: event.clientY }))); };
  const drop = () => {
    if (!grab.current) return;
    grab.current = undefined;
    try { localStorage.setItem(PLACE_KEY, JSON.stringify(place)); } catch { /* Storage off: it lasts until the page closes. */ }
  };
  return (
    <section
      ref={frame} aria-label={t('music.listen.player')}
      className={cn('fixed z-20 flex flex-col overflow-hidden', !slot && 'rounded-xl bg-black shadow-pop ring-1 ring-line-strong')}
      style={slot ? undefined : { left: shown.x, top: shown.y, width: shown.width, height: heightOf(shown.width) + BAR_HEIGHT }}
    >
      {!slot && (
        <div
          className="flex shrink-0 cursor-grab touch-none items-center gap-2 bg-surface pr-1 pl-2.5 select-none active:cursor-grabbing" style={{ height: BAR_HEIGHT }}
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest('button')) return;
            press(event, ({ x, y }) => ({ ...shown, x: shown.x + x, y: shown.y + y }));
          }}
          onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop}
        >
          <GripHorizontal aria-hidden className="size-4 shrink-0 text-fg-muted" />
          <span className="min-w-0 flex-1 truncate text-xs text-fg-soft">{state?.queue[0]?.title ?? t('music.listen.label')}</span>
          <Button variant="ghost" size="iconSm" aria-label={t('music.listen.stop')} title={t('music.listen.stop')} onClick={onStop}><X aria-hidden /></Button>
        </div>
      )}
      <iframe className="pointer-events-none min-h-0 w-full flex-1 border-0" src={url} title={t('music.listen.player')} allow="autoplay *" />
      {!slot && (
        <div
          data-testid="music-player-resize" aria-hidden className="absolute right-0 bottom-0 size-4 cursor-nwse-resize touch-none"
          // The corner that stays is the top left one, so it grows as far as the window goes.
          onPointerDown={(event) => press(event, ({ x, y }) => ({ ...shown, width: Math.min(window.innerWidth - shown.x - MARGIN, shown.width + (Math.abs(x) * 0.625 > Math.abs(y) ? x : y / 0.625)) }))}
          onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop}
        />
      )}
    </section>
  );
};

/** Hears the music in RungeBot instead of the overlay (the broadcaster's own channel only), in every section of the panel. */
export const ListenProvider = ({ channel, children }: { channel: PanelChannel | undefined; children: ReactNode }) => {
  const { t } = useTranslation();
  const [listening, setListening] = useState(readListening);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const channelId = channel?.access === 'broadcaster' ? channel.id : undefined;
  const write = useChannelWrite(channelId ?? '', 'music', musicListenSchema);
  const { failed } = useResultToast();

  // The floating window of the desktop app had the music while the panel was closed.
  useEffect(() => {
    let gone = false;
    void getDesktopBridge()?.takeListening().then((found) => { if (found && !gone) setListening(found); }).catch(() => undefined);
    return () => { gone = true; };
  }, []);
  useEffect(() => {
    storeListening(listening);
    void getDesktopBridge()?.setListening(listening ?? null, t('music.listen.window')).catch(() => undefined);
  }, [listening, t]);

  const { mutateAsync, isPending } = write;
  const here = !!listening && listening.channelId === channelId;
  const value = useMemo(() => ({
    setSlot,
    here,
    pending: isPending,
    listen: async (on: boolean) => {
      if (!channelId) return;
      try {
        const { url } = await mutateAsync({ path: channelPath(channelId, 'music', 'listen'), method: 'PUT', body: { on } });
        setListening(url ? { channelId, url } : undefined);
      } catch (error) {
        failed(error);
      }
    },
  }), [channelId, here, mutateAsync, isPending, failed]);
  const [lose] = useState(() => () => setListening(undefined));

  return (
    <ListenContext.Provider value={value}>
      {children}
      {listening && here && (
        <Player key={listening.url} channelId={listening.channelId} url={listening.url} slot={slot} onStop={() => void value.listen(false)} onLost={lose} />
      )}
    </ListenContext.Provider>
  );
};
