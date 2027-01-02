import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Copy, Download, X } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { streamSummarySchema, type StreamSummary } from '@runge-bot/contracts/streamSummary';
import { IMAGE_HEIGHT, IMAGE_WIDTH, summaryTexts, summarySky, type NameSpot, type Sprite } from '@runge-bot/contracts/streamSummaryImage';
import { apiRequest, apiSend } from '../api/apiClient';
import { channelKey } from '../api/keys';
import { useDiscord } from '../content/discord/useDiscord';
import { saveFile } from '../content/exportArchive';
import { useResultToast } from '../content/resultToast';
import i18n, { currentLanguage, type Language } from '../i18n';
import { trackPanelEvent, usePanelTelemetryActive } from '../telemetry/telemetryClient';
import { DiscordIcon } from '../ui/DiscordIcon';
import { Button, buttonVariants } from '../ui/Button';
import { cn } from '../ui/cn';
import { Skeleton } from '../ui/Skeleton';
import goldLogo from './goldLogo.png';
import trophy from './trophy.png';
import { useChannelStatus } from './useChannelStatus';
import './streamSummary.css';
import { drawStreamSummary, loadSummaryImages } from './streamSummaryImage';

/** The end of a stream is noticed within this time while the panel is open. */
const REFRESH_MS = 30_000;
/** The dialog opens by itself this long after a stream ends: a dropped connection is back by then. */
export const AUTO_OPEN_MS = 5 * 60 * 1000;
/** The last stream whose dialog already opened, by channel. */
const shownKey = (channelId: string) => `runge_bot_stream_summary_shown:${channelId}`;

const summaryPath = (channelId: string, query = '') => `/api/channels/${channelId}/stream-summary${query}`;

const minutesOf = (summary: StreamSummary): number => Math.max(1, Math.round((summary.endedAt - summary.startedAt) / 60_000));

const streamLength = (minutes: number): string => (
  minutes < 60
    ? i18n.t('streamSummary.minutes', { minutes })
    : i18n.t('streamSummary.hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
);

interface Drawn {
  /** The image in two layers, without the parts that move: the sky, and what is on it. */
  sky: string;
  front: string;
  sprites: (Sprite & { url: string })[];
  name: NameSpot | null;
  blob: Blob;
}

/** Draws the image to save, the same one without its moving parts, and each of those parts on its own. */
const toPng = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));

const draw = async (summary: StreamSummary, channelName: string, photos: Record<string, string>): Promise<Drawn | undefined> => {
  const texts = summaryTexts(summary, channelName, currentLanguage());
  const images = await loadSummaryImages(photos);
  const [full, sky, front] = [0, 1, 2].map(() => document.createElement('canvas'));
  const { sprites } = drawStreamSummary(full, summary, texts, images);
  drawStreamSummary(sky, summary, texts, images, 'sky');
  const { name } = drawStreamSummary(front, summary, texts, images, 'front');
  const blob = await toPng(full);
  if (!blob) return undefined;
  return {
    blob,
    name,
    sky: sky.toDataURL('image/png'),
    front: front.toDataURL('image/png'),
    sprites: sprites.map((sprite) => {
      const part = document.createElement('canvas');
      part.width = sprite.width;
      part.height = sprite.height;
      part.getContext('2d')?.drawImage(full, sprite.x, sprite.y, sprite.width, sprite.height, 0, 0, sprite.width, sprite.height);
      return { ...sprite, url: part.toDataURL('image/png') };
    }),
  };
};

/** Posts the picture of a stream in Discord, drawn in the language chosen for it, which may not be the panel's. */
const shareToDiscord = async (
  channelId: string, channelName: string, summary: StreamSummary, photos: Record<string, string>, drawn: Blob, language: Language,
): Promise<void> => {
  let picture = drawn;
  if (language !== currentLanguage()) {
    const canvas = document.createElement('canvas');
    drawStreamSummary(canvas, summary, summaryTexts(summary, channelName, language), await loadSummaryImages(photos));
    picture = await toPng(canvas) ?? drawn;
  }
  const message = i18n.t('discord.summaryMessage', { lng: language });
  await apiSend(`/api/channels/${channelId}/discord/summary?stream=${summary.startedAt}&message=${encodeURIComponent(message)}`, picture);
};

const percent = (value: number, total: number): string => `${(value / total) * 100}%`;

const STARS = summarySky().glowing;

const place = ({ x, y, width, height }: Sprite) => ({
  left: percent(x, IMAGE_WIDTH), top: percent(y, IMAGE_HEIGHT), width: percent(width, IMAGE_WIDTH), height: percent(height, IMAGE_HEIGHT),
});

/** The metal of each place of the podium, first to third. */
const METALS = ['summary-coin-gold', 'summary-coin-silver', 'summary-coin-bronze'];

/** A profile picture of the podium: under the mouse it turns into a coin of its metal, with the logo on its back. */
const Coin = ({ sprite, picture, metal }: { sprite: Sprite; picture: string; metal: string }) => (
  <div className={cn('summary-coin', metal)} style={place(sprite)}>
    <span className="summary-coin-glow" />
    <div className="summary-coin-body">
      {[-3, -2, -1, 0, 1, 2, 3].map((depth) => <span key={depth} className="summary-coin-edge" style={{ transform: `translateZ(${depth}px)` }} />)}
      <span className="summary-coin-front"><img src={picture} alt="" /></span>
      <span className="summary-coin-back"><img src={goldLogo} alt="" /></span>
    </div>
  </div>
);

/** The image on screen, alive: the stars twinkle, the podium pictures turn like coins, and the rows lift. */
const Picture = ({ drawn }: { drawn: Drawn }) => {
  const { t } = useTranslation();
  return (
    <div className="relative mx-auto aspect-[4/5] h-full overflow-hidden rounded-xl border border-line-strong">
      <img src={drawn.sky} alt="" className="absolute inset-0 size-full" />
      {STARS.map(({ x, y, radius }, index) => (
        <span
          key={index}
          className="summary-star"
          style={{
            left: percent(x - radius, IMAGE_WIDTH), top: percent(y - radius, IMAGE_HEIGHT), width: percent(2 * radius, IMAGE_WIDTH),
            // Each one at its own pace.
            animationDuration: `${1.4 + (index % 7) * 0.35}s`, animationDelay: `${-(index % 11) * 0.4}s`,
          }}
        />
      ))}
      <img src={drawn.front} alt={t('streamSummary.title')} className="absolute inset-0 size-full" />
      {drawn.name && (
        <div className="summary-name-layer">
          <span
            className="summary-name summary-shine"
            style={{
              left: percent(drawn.name.x, IMAGE_WIDTH),
              // The top of a line as tall as the letters, from their baseline.
              top: percent(drawn.name.y - drawn.name.size * 0.86, IMAGE_HEIGHT),
              fontSize: `${(drawn.name.size / IMAGE_WIDTH) * 100}cqw`,
            }}
          >
            {drawn.name.text}
          </span>
        </div>
      )}
      {/* The round ones are drawn in the order of the podium. */}
      {drawn.sprites.map((sprite) => (sprite.round
        ? <Coin key={`${sprite.x}:${sprite.y}`} sprite={sprite} picture={sprite.url} metal={METALS[drawn.sprites.filter((other) => other.round).indexOf(sprite)]} />
        : <img key={`${sprite.x}:${sprite.y}`} src={sprite.url} alt="" className="summary-row" style={place(sprite)} />))}
    </div>
  );
};

/** The shape of the image while it is asked for and drawn. */
const PictureSkeleton = () => {
  const { t } = useTranslation();
  return (
    <div role="status" className="mx-auto flex aspect-[4/5] h-full flex-col overflow-hidden rounded-xl border border-line-strong p-[6%]">
      <span className="sr-only">{t('common.loading')}</span>
      <Skeleton className="h-[3%] w-1/3" />
      <Skeleton className="mt-[4%] h-[6%] w-3/4" />
      <Skeleton className="mt-[3%] h-[6%] w-1/2" />
      <div className="mt-auto mb-[5%] flex h-[30%] items-end gap-[3%]">
        <Skeleton className="h-2/3 flex-1" />
        <Skeleton className="h-full flex-1" />
        <Skeleton className="h-1/2 flex-1" />
      </div>
      {[0, 1, 2].map((row) => <Skeleton key={row} className="mt-[2%] h-[7%] w-full rounded-lg" />)}
    </div>
  );
};

/** What the dialog shows while open: it goes through the finished streams, and closing it drops everything. */
const SummaryViewer = ({ channelId, channelName, how }: { channelId: string; channelName: string; how: OpenedBy }) => {
  const { t, i18n: { language } } = useTranslation();
  const { report, failed } = useResultToast();
  const discord = useDiscord(channelId);
  const [sharing, setSharing] = useState(false);
  const [sharedImage, setSharedImage] = useState<Blob>();
  const [at, setAt] = useState(0);
  const [result, setResult] = useState<{ from: unknown; drawn: Drawn }>();
  const [copiedImage, setCopiedImage] = useState<Blob>();
  // Each is counted once per opening. The panel's telemetry may still be loading when it opens by itself.
  const telemetry = usePanelTelemetryActive();
  const counted = useRef({ opened: false, older: false });
  useEffect(() => {
    if (!telemetry || counted.current.opened) return;
    counted.current.opened = true;
    trackPanelEvent('stream_summary_opened', { how });
  }, [telemetry, how]);
  const query = useQuery({
    queryKey: [...channelKey(channelId), 'stream-summary', at],
    queryFn: () => apiRequest(summaryPath(channelId, `?at=${at}&photos=1`), streamSummarySchema),
    // The photos are big: nothing of them stays once the dialog closes.
    gcTime: 0,
  });
  const summary = query.data?.summary;
  // The arrows stay where they are while another stream loads.
  const [total, setTotal] = useState(0);
  if (query.data && query.data.total !== total) setTotal(query.data.total);

  // A drawing of another stream is not shown while the next one loads.
  const drawn = result && result.from === query.data ? result.drawn : undefined;
  useEffect(() => {
    let current = true;
    const answer = query.data;
    if (answer?.summary) {
      void draw(answer.summary, channelName, answer.photos).then((image) => {
        if (current && image) setResult({ from: answer, drawn: image });
      });
    }
    return () => { current = false; };
  }, [query.data, channelName, language]);

  const copy = async () => {
    if (!drawn) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': drawn.blob })]);
      setCopiedImage(drawn.blob);
      trackPanelEvent('stream_summary_copied');
    } catch (error) {
      failed(error);
    }
  };

  const save = () => {
    if (!drawn || !summary) return;
    try {
      saveFile(drawn.blob, `rungebot-${channelName}-${new Date(summary.startedAt).toISOString().slice(0, 10)}.png`);
      trackPanelEvent('stream_summary_saved');
    } catch (error) {
      failed(error);
    }
  };

  const copied = !!drawn && copiedImage === drawn.blob;
  const shared = !!drawn && sharedImage === drawn.blob;
  // With automatic sharing there is nothing to press.
  const connected = !!discord.data?.channels.length;
  const showShare = !!discord.data && (!connected || !discord.data.shareSummary);
  const share = async () => {
    if (!drawn || !summary) return;
    setSharing(true);
    await report(shareToDiscord(channelId, channelName, summary, query.data?.photos ?? {}, drawn.blob, discord.data?.language ?? currentLanguage()).then(() => {
      setSharedImage(drawn.blob);
      trackPanelEvent('stream_summary_shared');
    }), t('discord.summarySent'));
    setSharing(false);
  };

  const arrow = (older: boolean) => total > 1 && (
    <Button
      variant="secondary"
      size="iconSm"
      className={cn('absolute top-1/2 z-10 -translate-y-1/2 rounded-full', older ? 'left-0' : 'right-0')}
      aria-label={t(older ? 'streamSummary.older' : 'streamSummary.newer')}
      disabled={older ? at >= total - 1 : at === 0}
      onClick={() => {
        setAt(at + (older ? 1 : -1));
        if (!older || counted.current.older) return;
        counted.current.older = true;
        trackPanelEvent('stream_summary_older_viewed');
      }}
    >
      {older ? <ChevronLeft aria-hidden /> : <ChevronRight aria-hidden />}
    </Button>
  );

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <Dialog.Title className="m-0 text-lg font-semibold text-fg">{t('streamSummary.greeting')}</Dialog.Title>
        <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
      </div>
      <Dialog.Description className="mt-1 mb-3 text-sm text-fg-muted">
        {t('streamSummary.invite')}
        {total > 1 && <span className="tabular-nums"> · {t('streamSummary.position', { position: total - at, total })}</span>}
      </Dialog.Description>
      <div className="summary-frame relative aspect-[4/5] w-full">
        {drawn ? <Picture drawn={drawn} /> : !query.isError && <PictureSkeleton />}
        {arrow(true)}
        {arrow(false)}
      </div>
      <div className="mt-3 grid auto-cols-fr grid-flow-col gap-2">
        <Button variant="primary" aria-label={t('streamSummary.save')} title={t('streamSummary.save')} disabled={!drawn || !summary} onClick={save}>
          <Download aria-hidden />
        </Button>
        <Button variant="secondary" aria-label={copied ? t('streamSummary.copied') : t('streamSummary.copy')} title={copied ? t('streamSummary.copied') : t('streamSummary.copy')} disabled={!drawn} onClick={() => void copy()}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        </Button>
        {showShare && (connected ? (
          <Button variant="secondary" aria-label={shared ? t('discord.summaryShared') : t('discord.shareOne')} title={shared ? t('discord.summaryShared') : t('discord.shareOne')} disabled={!drawn || !summary || sharing} onClick={() => void share()}>
            {shared ? <Check aria-hidden /> : <DiscordIcon />}
          </Button>
        ) : (
          <Dialog.Close asChild>
            <Link className={buttonVariants({ variant: 'secondary' })} aria-label={t('discord.shareOne')} title={t('discord.shareOne')} to="/channels/$channelId/discord" params={{ channelId }}>
              <DiscordIcon />
            </Link>
          </Dialog.Close>
        ))}
      </div>
    </div>
  );
};

/** The last finished stream of a channel, asked again while the panel is open. */
const useLastStream = (channelId: string) => useQuery({
  queryKey: [...channelKey(channelId), 'stream-summary', 'last'],
  queryFn: () => apiRequest(summaryPath(channelId), streamSummarySchema),
  refetchInterval: REFRESH_MS,
});

/** Whether the dialog opened by itself or from the home's line. */
type OpenedBy = 'auto' | 'home';

const OpenSummary = createContext<() => void>(() => undefined);

const wasShown = (channelId: string, startedAt: number): boolean => {
  try {
    return localStorage.getItem(shownKey(channelId)) === String(startedAt);
  } catch {
    return true;
  }
};

const Summary = ({ channelId, channelName, children }: { channelId: string; channelName: string; children: ReactNode }) => {
  const [open, setOpen] = useState<OpenedBy | false>(false);
  const [offered, setOffered] = useState<number>();
  const last = useLastStream(channelId);
  const summary = last.data?.summary;
  const status = useChannelStatus(channelId).data;
  // Whether the stream is live is only known once the bot is in the channel, or paused there.
  const offline = !!status && !status.online && (status.running || status.paused !== null);

  // By itself, once per stream, on whatever page is open: a few minutes after it ends, or when the panel opens
  // later; never while live again.
  if (summary && offline && offered !== summary.startedAt && last.dataUpdatedAt - summary.endedAt >= AUTO_OPEN_MS) {
    setOffered(summary.startedAt);
    if (!wasShown(channelId, summary.startedAt)) setOpen((current) => current || 'auto');
  }
  useEffect(() => {
    if (offered === undefined) return;
    try {
      localStorage.setItem(shownKey(channelId), String(offered));
    } catch {
      // Without storage it does not open by itself.
    }
  }, [offered, channelId]);

  return (
    <OpenSummary
      value={() => {
        // Seen from the home counts: it will not open by itself.
        setOffered(summary?.startedAt);
        setOpen('home');
      }}
    >
      {children}
      <Dialog.Root open={open !== false} onOpenChange={(next) => { if (!next) setOpen(false); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
          <Dialog.Content className="summary-dialog fixed top-1/2 left-1/2 z-50 max-h-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-pop outline-none">
            {open && <SummaryViewer channelId={channelId} channelName={channelName} how={open} />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </OpenSummary>
  );
};

/** The dialog with the summary of the stream, for the broadcaster's pages. */
export const StreamSummaryProvider = ({ channel, children }: {
  channel: { id: string; name: string; access: string } | undefined;
  children: ReactNode;
}) => (
  channel?.access === 'broadcaster'
    ? <Summary key={channel.id} channelId={channel.id} channelName={channel.name}>{children}</Summary>
    : <>{children}</>
);

/** Where the stars of the home's card are, as percentages of it, and their size in pixels. */
const CARD_STARS = [[9, 20, 3], [33, 12, 2], [46, 24, 3], [66, 78, 4], [68, 18, 2], [79, 30, 3], [87, 68, 2], [94, 22, 3]];

/** A card on top of the home when the last stream ended: the whole of it opens the image to share. */
export const StreamSummaryNotice = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const open = useContext(OpenSummary);
  const summary = useLastStream(channelId).data?.summary;
  if (!summary) return null;
  return (
    <section aria-label={t('streamSummary.title')}>
      <button
        type="button"
        onClick={open}
        className="summary-card relative flex w-full cursor-pointer items-center gap-4 overflow-hidden rounded-xl border border-accent/45 px-4 py-3 text-left shadow-[0_14px_36px_-16px] shadow-accent/70 transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-accent motion-reduce:transition-none"
      >
        {CARD_STARS.map(([x, y, size]) => (
          <span
            key={x}
            className="summary-star"
            style={{ left: `${x}%`, top: `${y}%`, width: size }}
            aria-hidden
          />
        ))}
        {/* A picture, so it looks the same everywhere: each system draws its own emoji. */}
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent/15" aria-hidden><img src={trophy} alt="" className="size-7" /></span>
        <span className="min-w-0 flex-1">
          <strong className="summary-shine block w-fit text-[15px]">{t('streamSummary.cardTitle')}</strong>
          <span className="block text-sm text-fg-muted">{t('streamSummary.cardText', { length: streamLength(minutesOf(summary)) })}</span>
        </span>
        <ChevronRight className="size-6 shrink-0 text-accent" aria-hidden />
      </button>
    </section>
  );
};
