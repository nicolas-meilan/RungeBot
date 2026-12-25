import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BATTLE_CONTRACT, BATTLE_DONE, BATTLE_ORIGIN, BATTLE_READY, BATTLE_VOLUME, battleDemoUrl, createBattleDriver, type BattleLanguage, type BattleStage,
} from '@runge-bot/contracts/battle';

const Frame = ({ image, children }: { image?: string; children: ReactNode }) => (
  <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-line bg-black bg-cover bg-center" style={image ? { backgroundImage: `url("${image}")` } : undefined}>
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

/** A battle of made-up people that plays by itself. Give it a `key` per battle; the language and the sound change without starting again. */
export const BattlePreview = ({ url, thumbnail, title, language, sound }: { url: string; thumbnail: string; title: string; language: BattleLanguage; sound: boolean }) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const [address] = useState(() => battleDemoUrl(url, language, sound ? BATTLE_VOLUME : 0));
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: 'RUNGE_BATTLE', v: BATTLE_CONTRACT, lang: language, volume: sound ? BATTLE_VOLUME : 0 }, BATTLE_ORIGIN);
  }, [language, sound]);
  return <Frame image={thumbnail}><iframe ref={frame} title={title} src={address} {...pageProps} /></Frame>;
};

/** The real one, as the overlay shows it but without sound. Give it a `key` per giveaway. */
export const LiveBattle = ({ stage, thumbnail, title }: { stage: BattleStage; thumbnail: string | undefined; title: string }) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const driver = useRef<ReturnType<typeof createBattleDriver>>(undefined);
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
  return <Frame image={done ? thumbnail : undefined}><iframe ref={frame} title={title} src={stage.url} {...pageProps} /></Frame>;
};
