/** The part of YouTube's player (IFrame API) that reads a playlist. */
interface PlaylistPlayer {
  cuePlaylist: (playlist: { listType: 'playlist'; list: string }) => void;
  getPlaylist: () => string[] | null | undefined;
  destroy: () => void;
}

interface YouTubeApi {
  Player: new (node: HTMLElement, options: Record<string, unknown>) => PlaylistPlayer;
}

/** What the API's script leaves in the window. */
type ApiWindow = Omit<Window, 'YT' | 'onYouTubeIframeAPIReady'> & { YT?: Partial<YouTubeApi>; onYouTubeIframeAPIReady?: () => void };

/** The player gives this many videos of a playlist at most, without saying whether there are more. */
export const YOUTUBE_PLAYLIST_LIMIT = 200;
const API_URL = 'https://www.youtube.com/iframe_api';
/** A playlist that is private, does not exist, or cannot be embedded gets no answer at all, not an error. */
const READ_TIMEOUT_MS = 6_000;
/** Between the playlist being ready and its list of videos. */
const LIST_DELAY_MS = 300;
const CUED = 5;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);

/** Watch later, liked videos, and the mixes YouTube makes for each person: nobody else can read them. */
const PERSONAL_LIST = /^(?:WL|LL|LM|RD)/;

/**
 * The playlist of a link. `whole` when the link is to the playlist; a link to a video inside one is that video, as when it is
 * requested, so the playlist is only offered.
 */
export const youtubePlaylist = (text: string): { id: string; whole: boolean } | undefined => {
  try {
    const url = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
    const host = url.hostname.toLowerCase();
    const path = url.pathname.replace(/\/$/, '');
    const id = url.searchParams.get('list');
    if (!id || !/^[\w-]{2,100}$/.test(id)) return undefined;
    if (HOSTS.has(host) && path === '/playlist') return { id, whole: true };
    const isVideo = host === 'youtu.be' ? path.length > 1 : HOSTS.has(host) && path === '/watch' && url.searchParams.has('v');
    return isVideo && !PERSONAL_LIST.test(id) ? { id, whole: false } : undefined;
  } catch {
    return undefined;
  }
};

let api: Promise<YouTubeApi> | undefined;

const loadApi = (): Promise<YouTubeApi> => {
  api ??= new Promise<YouTubeApi>((resolve, reject) => {
    const target = window as unknown as ApiWindow;
    if (target.YT?.Player) {
      resolve(target.YT as YouTubeApi);
      return;
    }
    target.onYouTubeIframeAPIReady = () => resolve(target.YT as YouTubeApi);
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

/**
 * The videos of a playlist, in its order, read with YouTube's own player: it needs no key, and nothing plays. Empty when the
 * playlist is private, empty, does not exist, or cannot be embedded (the player does not tell which); rejects when YouTube cannot be reached.
 */
export const readYoutubePlaylist = async (list: string): Promise<string[]> => {
  const { Player } = await loadApi();
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.inert = true;
  // Of the size YouTube asks for, out of sight and out of the page's flow.
  box.style.cssText = 'position:fixed;top:0;left:0;width:200px;height:200px;opacity:0;pointer-events:none;z-index:-1';
  const node = document.createElement('div');
  box.append(node);
  document.body.append(box);
  let player: PlaylistPlayer | undefined;
  let timeout: number | undefined;
  try {
    return await new Promise<string[]>((resolve) => {
      const finish = () => resolve(player?.getPlaylist?.() ?? []);
      timeout = window.setTimeout(finish, READ_TIMEOUT_MS);
      player = new Player(node, {
        width: 200,
        height: 200,
        playerVars: { origin: window.location.origin },
        events: {
          onReady: () => player?.cuePlaylist({ listType: 'playlist', list }),
          onStateChange: ({ data }: { data: number }) => { if (data === CUED) window.setTimeout(finish, LIST_DELAY_MS); },
          onError: finish,
        },
      });
    });
  } finally {
    window.clearTimeout(timeout);
    player?.destroy();
    box.remove();
  }
};
