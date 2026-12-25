import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  BATTLE_CONTRACT, BATTLE_DONE, BATTLE_ORIGIN, BATTLE_READY, BATTLE_VOLUME, battleDemoUrl, createBattleDriver, type BattleLanguage, type BattleStage,
} from '@runge-bot/contracts/battle';

/**
 * Whether the person can see it: neither scrolled away nor in a hidden or minimized window. A battle that nobody sees is
 * taken out of the page, so it does not draw, sound, or hold memory. The overlay in OBS is another page: it never stops.
 */
const useSeen = (box: RefObject<HTMLElement | null>): boolean => {
  const [pageShown, setPageShown] = useState(() => !document.hidden);
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const update = () => setPageShown(!document.hidden);
    document.addEventListener('visibilitychange', update);
    const observer = new IntersectionObserver((entries) => setInView(entries.at(-1)!.isIntersecting));
    observer.observe(box.current!);
    return () => {
      document.removeEventListener('visibilitychange', update);
      observer.disconnect();
    };
  }, [box]);
  return pageShown && inView;
};

const Frame = ({ box, image, children }: { box: RefObject<HTMLDivElement | null>; image?: string; children: ReactNode }) => (
  <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-xl border border-line bg-black bg-cover bg-center" style={image ? { backgroundImage: `url("${image}")` } : undefined}>
    {children}
  </div>
);

/** What every battle page may do: its own scripts and sounds, and nothing of the panel. */
const pageProps = {
  className: 'absolute inset-0 h-full w-full border-0',
  sandbox: 'allow-scripts allow-same-origin',
  allow: 'autoplay',
  referrerPolicy: 'no-referrer',
} as const;

/** A battle of made-up people that plays by itself while it is seen. Give it a `key` per battle; the language and the sound change without starting again. */
export const BattlePreview = ({ url, thumbnail, title, language, sound }: { url: string; thumbnail: string; title: string; language: BattleLanguage; sound: boolean }) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  // Another address would start the battle again: it changes only when the battle comes back into sight.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const address = useMemo(() => battleDemoUrl(url, language, sound ? BATTLE_VOLUME : 0), [url, seen]);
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
  return <Frame box={box} image={done || !seen ? thumbnail : undefined}>{seen && !done && <iframe ref={frame} title={title} src={stage.url} {...pageProps} />}</Frame>;
};
