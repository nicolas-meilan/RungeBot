import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  BATTLE_CONTRACT, BATTLE_DONE, BATTLE_ORIGIN, BATTLE_READY, BATTLE_VOLUME, battleDemoUrl, createBattleDriver, type BattleLanguage, type BattleStage, type BattleStreamer,
} from '@runge-bot/contracts/battle';

const isPageInUse = () => !document.hidden && document.hasFocus();

/**
 * Whether the person is looking at it: neither scrolled away nor in a window that is hidden, minimized, or not the one in
 * use (the system does not always say when another window covers it). A battle that nobody looks at is taken out of the
 * page, so it does not draw, sound, or hold memory. The overlay in OBS is another page: it never stops.
 */
const useSeen = (box: RefObject<HTMLElement | null>): boolean => {
  const [inUse, setInUse] = useState(isPageInUse);
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const update = () => setInUse(isPageInUse());
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    const observer = new IntersectionObserver((entries) => setInView(entries.at(-1)!.isIntersecting));
    observer.observe(box.current!);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      observer.disconnect();
    };
  }, [box]);
  return inUse && inView;
};

const Frame = ({ box, image, children }: { box: RefObject<HTMLDivElement | null>; image?: string; children: ReactNode }) => (
  <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-xl border border-line bg-black bg-cover bg-center" style={image ? { backgroundImage: `url("${image}")` } : undefined}>
    {children}
  </div>
);

/** Half the frames of the overlay: enough for its size here, at about half the cost. */
const atPanelPace = (address: string): string => {
  const url = new URL(address);
  url.searchParams.set('fps', '30');
  return url.href;
};

/** What every battle page may do: its own scripts and sounds, and nothing of the panel. It never takes the focus: the panel would not hear that its window lost it. */
const pageProps = {
  className: 'pointer-events-none absolute inset-0 h-full w-full border-0',
  tabIndex: -1,
  sandbox: 'allow-scripts allow-same-origin',
  allow: 'autoplay',
  referrerPolicy: 'no-referrer',
} as const;

/** A battle of made-up people that plays by itself while it is seen. Give it a `key` per battle; the language and the sound change without starting again. */
export const BattlePreview = ({ url, thumbnail, title, language, sound, streamer }: { url: string; thumbnail: string; title: string; language: BattleLanguage; sound: boolean; streamer?: BattleStreamer }) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  // Another address would start the battle again: it changes only when the battle comes back into sight.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const address = useMemo(() => atPanelPace(battleDemoUrl(url, language, sound ? BATTLE_VOLUME : 0, streamer)), [url, seen]);
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: 'RUNGE_BATTLE', v: BATTLE_CONTRACT, lang: language, volume: sound ? BATTLE_VOLUME : 0 }, BATTLE_ORIGIN);
  }, [language, sound]);
  return <Frame box={box} image={thumbnail}>{seen && <iframe ref={frame} title={title} src={address} {...pageProps} />}</Frame>;
};

/** The real one, as the overlay shows it but without sound; back in sight, it goes on from where the fight is. Give it a `key` per giveaway. */
export const LiveBattle = ({ stage, thumbnail, title }: { stage: BattleStage; thumbnail: string | undefined; title: string }) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const driver = useRef<ReturnType<typeof createBattleDriver>>(undefined);
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  const [done, setDone] = useState(false);
  useEffect(() => {
    driver.current ??= createBattleDriver((message) => frame.current?.contentWindow?.postMessage(message, BATTLE_ORIGIN));
    driver.current.show(stage);
  }, [stage]);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (!event.source || event.source !== frame.current?.contentWindow) return;
      const type = (event.data as { type?: unknown } | null)?.type;
      if (type === BATTLE_READY) driver.current?.ready();
      else if (type === BATTLE_DONE) setDone(true);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  return <Frame box={box} image={done || !seen ? thumbnail : undefined}>{seen && !done && <iframe ref={frame} title={title} src={atPanelPace(stage.url)} {...pageProps} />}</Frame>;
};
