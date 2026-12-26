import {
  BATTLE_DONE, BATTLE_LOW_VOLUME, BATTLE_ORIGIN, BATTLE_READY, BATTLE_VOLUME, CRY_BLOW_SECONDS, VICTORY_SECONDS,
  battleDemoUrl, createBattleDriver, isBattleUrl, type BattleStage, type GiveawayOverlayMessage,
} from '@runge-bot/contracts/battle';

/** A page that is not ready by then does not hold the alerts any longer. */
const READY_MS = 8_000;
/** A page that never says it is done leaves a while after its victory. */
const VICTORY_MS = (CRY_BLOW_SECONDS + VICTORY_SECONDS + 5) * 1000;
/** The fall of the finalist and who won, before the alerts come back over the defeat. */
const DEFEAT_MS = 5_000;
/** The test: the fight, the last blow, and the victory of a demo, before it begins again. */
const TEST_MS = 45_000;

export const isGiveawayMessage = (value: unknown): value is GiveawayOverlayMessage => {
  const message = value as { type?: unknown; url?: unknown; stage?: { url?: unknown } | null } | null;
  if (message?.type === 'GIVEAWAY_TEST') return typeof message.url === 'string' && isBattleUrl(message.url);
  if (message?.type !== 'GIVEAWAY_STATE') return false;
  return message.stage === null || (typeof message.stage?.url === 'string' && isBattleUrl(message.stage.url));
};

/**
 * Shows the battle of the current giveaway, a page of the website, behind the alerts. `onHold` says whether the alerts
 * have to wait: from the beginning of the fight until the victory ends, or until a defeat was seen, which then waits for the streamer.
 */
export const createGiveawayPlayer = (parent: HTMLElement, onHold: (held: boolean) => void) => {
  let page: { frame: HTMLIFrameElement; url: string; driver: ReturnType<typeof createBattleDriver> | undefined } | undefined;
  let stage: BattleStage | undefined;
  /** The round that already ended here, or whose page did not open: the same state again does not bring it back. */
  let over: string | undefined;
  let held = false;
  let quiet = false;
  let timer: number | undefined;
  let release: number | undefined;

  const hold = (next: boolean): void => {
    if (next === held) return;
    held = next;
    onHold(next);
  };

  const close = (): void => {
    window.clearTimeout(timer);
    window.clearTimeout(release);
    page?.frame.remove();
    page = undefined;
    hold(false);
  };

  const open = (address: string): HTMLIFrameElement => {
    close();
    const frame = document.createElement('iframe');
    frame.id = 'battle';
    frame.title = 'Giveaway';
    frame.className = 'pointer-events-none absolute inset-0 h-full w-full border-0 bg-transparent';
    frame.allow = 'autoplay';
    // Its own origin, which is never this page's, is what lets it load its files.
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    frame.referrerPolicy = 'no-referrer';
    frame.src = address;
    // First, so the alerts and the music are in front.
    parent.prepend(frame);
    return frame;
  };

  const endRound = (): void => {
    over = stage?.round;
    close();
  };

  window.addEventListener('message', (event: MessageEvent) => {
    if (!page?.driver || !event.source || event.source !== page.frame.contentWindow) return;
    const type = (event.data as { type?: unknown } | null)?.type;
    if (type === BATTLE_READY) {
      if (stage?.phase !== 'won') window.clearTimeout(timer);
      page.driver.ready();
    } else if (type === BATTLE_DONE && stage?.phase === 'won') endRound();
  });

  return {
    apply: (message: GiveawayOverlayMessage): void => {
      if (message.type === 'GIVEAWAY_TEST') {
        // The real one is never replaced.
        if (page?.driver) return;
        const frame = open(battleDemoUrl(message.url, message.lang, BATTLE_VOLUME, message.streamer));
        page = { frame, url: message.url, driver: undefined };
        timer = window.setTimeout(close, TEST_MS);
        return;
      }
      const next = message.stage;
      if (!next) {
        stage = undefined;
        close();
        return;
      }
      const changed = stage?.round !== next.round || stage.phase !== next.phase;
      stage = next;
      if (next.round === over) return;
      if (!page?.driver || page.url !== next.url) {
        const frame = open(next.url);
        const driver = createBattleDriver((data) => frame.contentWindow?.postMessage(data, BATTLE_ORIGIN));
        driver.setVolume(quiet ? BATTLE_LOW_VOLUME : BATTLE_VOLUME);
        page = { frame, url: next.url, driver };
        timer = window.setTimeout(endRound, READY_MS);
      }
      page.driver?.show(next);
      if (changed && next.phase === 'won') {
        window.clearTimeout(timer);
        timer = window.setTimeout(endRound, VICTORY_MS);
      }
      if (next.phase === 'lost') {
        if (changed && held) release = window.setTimeout(() => hold(false), DEFEAT_MS);
        return;
      }
      window.clearTimeout(release);
      hold(next.phase === 'fight' || next.phase === 'won');
    },
    /** Lower while an alert is on the screen. */
    setQuiet: (next: boolean): void => {
      quiet = next;
      page?.driver?.setVolume(next ? BATTLE_LOW_VOLUME : BATTLE_VOLUME);
    },
    stop: close,
  };
};
