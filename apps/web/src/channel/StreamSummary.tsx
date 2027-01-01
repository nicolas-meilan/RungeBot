import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Copy, Download, Image as ImageIcon, X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { streamSummarySchema, type StreamSummary } from '@runge-bot/contracts/streamSummary';
import { apiRequest } from '../api/apiClient';
import { channelKey } from '../api/keys';
import { saveFile } from '../content/exportArchive';
import { useResultToast } from '../content/resultToast';
import i18n from '../i18n';
import { trackPanelEvent, usePanelTelemetryActive } from '../telemetry/telemetryClient';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { useChannelStatus } from './useChannelStatus';
import { drawStreamSummary, IMAGE_HEIGHT, IMAGE_WIDTH, loadSummaryImages, type Sprite, type SummaryTexts } from './streamSummaryImage';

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

const summaryTexts = (summary: StreamSummary, channelName: string): SummaryTexts => {
  const { messages, people, followers, subs, winner, giveaways, requester, raids } = summary;
  const number = (value: number) => value.toLocaleString(i18n.language, { useGrouping: true });
  const messagesText = (count: number) => i18n.t('streamSummary.image.messages', { count, number: number(count) });
  const day = new Date(summary.startedAt).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long' });
  return {
    date: i18n.t('streamSummary.image.date', { day, length: streamLength(minutesOf(summary)) }),
    title: i18n.t('streamSummary.image.title'),
    channel: i18n.t('streamSummary.image.channel', { channel: channelName }),
    activity: messages ? i18n.t('streamSummary.image.activity', {
      messages: messagesText(messages),
      people: i18n.t('streamSummary.image.people', { count: people }),
    }) : '',
    news: [
      ...(followers ? [i18n.t('streamSummary.image.followers', { count: followers })] : []),
      ...(subs ? [i18n.t('streamSummary.image.subs', { count: subs })] : []),
    ].join(i18n.t('streamSummary.image.and')),
    messages: messagesText,
    winner: {
      label: i18n.t('streamSummary.image.winner'),
      detail: winner ? `${winner.prize} · ${giveaways > 1
        ? i18n.t('streamSummary.image.giveaways', { count: giveaways })
        : i18n.t('streamSummary.image.entrants', { count: winner.people })}` : '',
    },
    requester: { label: i18n.t('streamSummary.image.requester'), detail: i18n.t('streamSummary.image.songs', { count: requester?.songs ?? 0 }) },
    raids: {
      label: i18n.t('streamSummary.image.raids', { count: raids?.count ?? 0 }),
      detail: raids ? i18n.t(raids.count > 1 ? 'streamSummary.image.biggestRaid' : 'streamSummary.image.raid', { count: raids.top.viewers }) : '',
    },
  };
};

interface Drawn {
  /** The image without the parts that move. */
  still: string;
  sprites: (Sprite & { url: string })[];
  blob: Blob;
}

/** Draws the image to save, the same one without its moving parts, and each of those parts on its own. */
const draw = async (summary: StreamSummary, channelName: string, photos: Record<string, string>): Promise<Drawn | undefined> => {
  const texts = summaryTexts(summary, channelName);
  const images = await loadSummaryImages(photos);
  const full = document.createElement('canvas');
  const still = document.createElement('canvas');
  const sprites = drawStreamSummary(full, summary, texts, images);
  drawStreamSummary(still, summary, texts, images, { still: true });
  const blob = await new Promise<Blob | null>((resolve) => full.toBlob(resolve, 'image/png'));
  if (!blob) return undefined;
  return {
    blob,
    still: still.toDataURL('image/png'),
    sprites: sprites.map((sprite) => {
      const part = document.createElement('canvas');
      part.width = sprite.width;
      part.height = sprite.height;
      part.getContext('2d')?.drawImage(full, sprite.x, sprite.y, sprite.width, sprite.height, 0, 0, sprite.width, sprite.height);
      return { ...sprite, url: part.toDataURL('image/png') };
    }),
  };
};

const percent = (value: number, total: number): string => `${(value / total) * 100}%`;

/** The image on screen: under the mouse, the profile pictures of the podium turn like a coin and the rows grow a little. */
const Picture = ({ drawn }: { drawn: Drawn }) => {
  const { t } = useTranslation();
  return (
    <div className="relative mx-auto aspect-[4/5] h-full overflow-hidden rounded-xl border border-line-strong">
      <img src={drawn.still} alt={t('streamSummary.title')} className="block size-full" />
      {drawn.sprites.map((sprite) => (
        <img
          key={`${sprite.x}:${sprite.y}`}
          src={sprite.url}
          alt=""
          className={cn(
            'absolute',
            sprite.round
              ? 'rounded-full motion-safe:hover:animate-[summary-coin_0.9s_ease-in-out]'
              : 'rounded-[2.6%/25%] motion-safe:transition-transform motion-safe:duration-300 motion-safe:hover:scale-[1.04]',
          )}
          style={{
            left: percent(sprite.x, IMAGE_WIDTH), top: percent(sprite.y, IMAGE_HEIGHT),
            width: percent(sprite.width, IMAGE_WIDTH), height: percent(sprite.height, IMAGE_HEIGHT),
          }}
        />
      ))}
    </div>
  );
};

/** What the dialog shows while open: it goes through the finished streams, and closing it drops everything. */
const SummaryViewer = ({ channelId, channelName, how }: { channelId: string; channelName: string; how: OpenedBy }) => {
  const { t, i18n: { language } } = useTranslation();
  const { failed } = useResultToast();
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
    <>
      <div className="flex items-start justify-between gap-3">
        <Dialog.Title className="m-0 text-lg font-semibold text-fg">{t('streamSummary.greeting')}</Dialog.Title>
        <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
      </div>
      <Dialog.Description className="mt-1 mb-3 text-sm text-fg-muted">
        {t('streamSummary.invite')}
        {total > 1 && <span className="tabular-nums"> · {t('streamSummary.position', { position: total - at, total })}</span>}
      </Dialog.Description>
      <div className="relative aspect-[4/5] max-h-[62vh] w-full">
        {drawn && <Picture drawn={drawn} />}
        {arrow(true)}
        {arrow(false)}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="primary" disabled={!drawn || !summary} onClick={save}>
          <Download aria-hidden />{t('streamSummary.save')}
        </Button>
        <Button variant="secondary" disabled={!drawn} onClick={() => void copy()}>
          <Copy aria-hidden />{drawn && copiedImage === drawn.blob ? t('streamSummary.copied') : t('streamSummary.copy')}
        </Button>
      </div>
    </>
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
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-pop outline-none">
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

/** A line on top of the home when the last stream ended: it opens the image to share. */
export const StreamSummaryNotice = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const open = useContext(OpenSummary);
  const summary = useLastStream(channelId).data?.summary;
  if (!summary) return null;
  const length = streamLength(minutesOf(summary));
  const winner = summary.winner?.name;
  return (
    <section aria-label={t('streamSummary.title')} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-accent/35 bg-accent-soft px-4 py-3">
      <ImageIcon className="size-5 shrink-0 text-accent" aria-hidden />
      <p className="m-0 min-w-0 flex-[1_1_16rem] text-sm text-fg-soft">
        <strong className="text-fg">{t('streamSummary.last')}</strong> {winner ? t('streamSummary.lineWinner', { length, winner }) : t('streamSummary.line', { length })}
      </p>
      <Button size="sm" variant="primary" onClick={open}>{t('streamSummary.open')}</Button>
    </section>
  );
};
