import type { Canvas } from './elements';

/** What the server says to play: whole every time (contracts/music.ts, MusicPlayerMessage). */
export interface MusicState {
  type: 'MUSIC_STATE';
  song: { id: number; provider: string; trackId: string; startSeconds: number } | null;
  paused: boolean;
  volume: number;
  visible: boolean;
  layout: { x: number; y: number; width: number; height: number };
}

/** The part of YouTube's player (IFrame API) this page uses. */
interface YouTubePlayer {
  loadVideoById: (video: { videoId: string; startSeconds: number }) => void;
  cueVideoById: (video: { videoId: string; startSeconds: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  setVolume: (volume: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getVideoData: () => { isLive?: boolean };
  destroy: () => void;
}

interface YouTubeApi {
  Player: new (node: HTMLElement, options: Record<string, unknown>) => YouTubePlayer;
}

declare global {
  interface Window {
    YT?: Partial<YouTubeApi>;
    onYouTubeIframeAPIReady?: () => void;
    /** OBS gives it to its browser sources. */
    obsstudio?: unknown;
  }
}

const API_URL = 'https://www.youtube.com/iframe_api';
const API_RETRY_MS = 30_000;
const PROGRESS_MS = 5_000;
/** Paused this long, YouTube's player closes: it holds some 250 MB for a video nobody is watching. */
const SLEEP_MS = 5 * 60_000;
/** YouTube does not allow a smaller player. In pixels of the page: OBS may show a big canvas in a small source. */
const MIN_SIZE = 200;
const ENDED = 0;
const PLAYING = 1;

let api: Promise<YouTubeApi> | undefined;

/** Loads YouTube's player once, only when there is a song to play. */
const loadApi = (): Promise<YouTubeApi> => {
  api ??= new Promise<YouTubeApi>((resolve, reject) => {
    if (window.YT?.Player) {
      resolve(window.YT as YouTubeApi);
      return;
    }
    window.onYouTubeIframeAPIReady = () => resolve(window.YT as YouTubeApi);
    const script = document.createElement('script');
    script.src = API_URL;
    script.onerror = () => {
      script.remove();
      api = undefined;
      reject(new Error('The YouTube player could not be loaded.'));
    };
    document.head.append(script);
  });
  return api;
};

export const isMusicState = (value: unknown): value is MusicState => {
  const message = value as Partial<MusicState> | null;
  return !!message && message.type === 'MUSIC_STATE' && typeof message.volume === 'number' && !!message.layout
    && (message.song === null || (typeof message.song === 'object' && typeof message.song.trackId === 'string'));
};

/**
 * Plays the YouTube songs in a layer of its own, in front of the alerts (nothing may cover YouTube's player). `send` tells the
 * server how the song goes. When the connection drops the song goes on, and the next state finds it playing.
 * `fills`: the page is only this player (the one of RungeBot), which the place on the canvas and hiding it do not touch.
 */
export const createMusicPlayer = (parent: HTMLElement, getCanvas: () => Canvas | undefined, send: (message: Record<string, unknown>) => void, fills = false) => {
  let state: MusicState | undefined;
  let layer: HTMLElement | undefined;
  let player: YouTubePlayer | undefined;
  /** The song the player has, and whether it was already told that it started. */
  let loaded: { id: number; paused: boolean; started: boolean; startSeconds: number } | undefined;
  /** Counts the pause; `asleep` once the player closed for it, until the music goes on. */
  let sleeper: number | undefined;
  let asleep = false;
  /** Where the song was when the player closed: the server only knows where it was up to PROGRESS_MS before. */
  let resume: { id: number; seconds: number } | undefined;
  let opening = false;
  let progress: number | undefined;
  let retry: number | undefined;
  let active = document.visibilityState !== 'hidden';

  const place = (): void => {
    if (fills) {
      // While nobody sees it, it is as small as YouTube allows, which then has no reason to send a large video.
      const size = document.visibilityState === 'hidden' ? `${MIN_SIZE}px` : '100%';
      if (layer) Object.assign(layer.style, { left: '0', top: '0', width: size, height: size });
      return;
    }
    const canvas = getCanvas();
    if (!layer || !state || !canvas) return;
    const width = Math.min(canvas.width, Math.max(MIN_SIZE, (MIN_SIZE * canvas.width) / window.innerWidth, state.layout.width));
    const height = Math.min(canvas.height, Math.max(MIN_SIZE, (MIN_SIZE * canvas.height) / window.innerHeight, state.layout.height));
    const x = Math.max(0, Math.min(canvas.width - width, state.layout.x));
    const y = Math.max(0, Math.min(canvas.height - height, state.layout.y));
    layer.style.left = `${(x / canvas.width) * 100}%`;
    layer.style.top = `${(y / canvas.height) * 100}%`;
    layer.style.width = `${(width / canvas.width) * 100}%`;
    layer.style.height = `${(height / canvas.height) * 100}%`;
    // Paused, YouTube would leave its still picture and buttons on the stream.
    layer.style.visibility = state.visible && !state.paused ? 'visible' : 'hidden';
  };

  const close = (): void => {
    window.clearInterval(progress);
    window.clearTimeout(retry);
    player?.destroy();
    layer?.remove();
    player = undefined;
    layer = undefined;
    loaded = undefined;
  };

  const sleep = (): void => {
    sleeper = undefined;
    if (loaded) resume = { id: loaded.id, seconds: loaded.started ? player?.getCurrentTime() || 0 : loaded.startSeconds };
    if (loaded?.started) send({ type: 'MUSIC_PROGRESS', id: loaded.id, seconds: resume!.seconds });
    close();
    asleep = true;
  };

  const wake = (): void => {
    window.clearTimeout(sleeper);
    sleeper = undefined;
    asleep = false;
  };

  const onStateChange = ({ data }: { data: number }): void => {
    if (!player || !loaded) return;
    if (data === ENDED) send({ type: 'MUSIC_ENDED', id: loaded.id });
    // YouTube may start the song by itself while the music is paused, for example when an ad ends.
    if (data === PLAYING && loaded.paused) player.pauseVideo();
    if (data !== PLAYING || loaded.started) return;
    loaded.started = true;
    send({ type: 'MUSIC_STARTED', id: loaded.id, duration: player.getDuration() || 0, live: player.getVideoData().isLive === true });
  };

  /** Brings the open player to the state: another song, paused or not, its volume. */
  const update = (): void => {
    if (!player || !state?.song) return;
    const { song, paused, volume } = state;
    player.setVolume(volume);
    if (loaded?.id !== song.id) {
      const startSeconds = resume?.id === song.id ? resume.seconds : song.startSeconds;
      resume = undefined;
      loaded = { id: song.id, paused, started: false, startSeconds };
      const video = { videoId: song.trackId, startSeconds };
      if (paused) player.cueVideoById(video);
      else player.loadVideoById(video);
    } else if (loaded.paused !== paused) {
      loaded.paused = paused;
      if (paused) player.pauseVideo();
      else player.playVideo();
    }
  };

  const open = async (): Promise<void> => {
    opening = true;
    try {
      const { Player } = await loadApi();
      if (!state?.song) return;
      layer = document.createElement('section');
      layer.id = 'music';
      layer.className = 'pointer-events-none absolute z-50 overflow-hidden bg-black';
      const opened = layer;
      const node = document.createElement('div');
      layer.append(node);
      parent.append(layer);
      place();
      const created: YouTubePlayer = new Player(node, {
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0, origin: window.location.origin },
        events: {
          onReady: () => {
            // It was stopped while it opened.
            if (opened !== layer) {
              created.destroy();
              return;
            }
            player = created;
            update();
            progress = window.setInterval(() => {
              if (player && loaded?.started && !loaded.paused) send({ type: 'MUSIC_PROGRESS', id: loaded.id, seconds: player.getCurrentTime() || 0 });
            }, PROGRESS_MS);
          },
          onStateChange,
          onError: ({ data }: { data: number }) => { if (loaded) send({ type: 'MUSIC_ERROR', id: loaded.id, code: data }); },
          onAutoplayBlocked: () => send({ type: 'MUSIC_BLOCKED' }),
        },
      });
    } catch {
      close();
      retry = window.setTimeout(() => apply(state), API_RETRY_MS);
    } finally {
      opening = false;
    }
  };

  const apply = (next: MusicState | undefined): void => {
    state = next;
    // This page only knows how to play YouTube.
    if (state?.song?.provider !== 'youtube') {
      wake();
      resume = undefined;
      close();
      return;
    }
    if (!state.paused) wake();
    else if (!asleep) sleeper ??= window.setTimeout(sleep, SLEEP_MS);
    if (asleep) return;
    place();
    if (player) update();
    else if (!layer && !opening) void open();
  };

  const announce = (): void => send({ type: 'MUSIC_READY', active });
  const setActive = (next: boolean): void => {
    if (next === active) return;
    active = next;
    announce();
  };
  window.addEventListener('obsSourceActiveChanged', (event) => {
    const detail = (event as CustomEvent<{ active?: unknown }>).detail;
    if (typeof detail?.active === 'boolean') setActive(detail.active);
  });
  window.addEventListener('resize', place);
  if (fills) document.addEventListener('visibilitychange', place);
  if (!window.obsstudio) document.addEventListener('visibilitychange', () => setActive(document.visibilityState !== 'hidden'));

  return {
    /** Tells the server that this page can play: when it connects. */
    announce,
    apply,
    /** The canvas changed. */
    place,
    stop: () => apply(undefined),
  };
};
