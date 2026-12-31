import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { Copy, Download, Image as ImageIcon, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { streamSummarySchema, type StreamSummary } from '@runge-bot/contracts/streamSummary';
import { apiRequest } from '../api/apiClient';
import { channelKey } from '../api/keys';
import { saveFile } from '../content/exportArchive';
import { useResultToast } from '../content/resultToast';
import i18n from '../i18n';
import { Button } from '../ui/Button';
import { drawStreamSummary, type SummaryTexts } from './streamSummaryImage';

/** The end of a stream is noticed within this time while the page is open. */
const REFRESH_MS = 30_000;

/** The dialog with the image of the stream, to save or copy it. */
const SummaryDialog = ({ summary, channelName }: { summary: StreamSummary; channelName: string }) => {
  const { t } = useTranslation();
  const { failed } = useResultToast();
  const [image, setImage] = useState<{ url: string; blob: Blob }>();
  const [copied, setCopied] = useState(false);

  const texts = (): SummaryTexts => {
    const minutes = Math.max(1, Math.round((summary.endedAt - summary.startedAt) / 60_000));
    const day = new Date(summary.startedAt).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long' });
    return {
      date: t('streamSummary.image.date', { day, length: streamLength(minutes) }),
      title: t('streamSummary.image.title'),
      channel: (name) => t('streamSummary.image.channel', { channel: name }),
      chatters: t('streamSummary.image.chatters'),
      messages: (count) => t('streamSummary.image.messages', { count }),
      won: t('streamSummary.image.won'),
      people: (count) => t('streamSummary.image.people', { count }),
      requester: t('streamSummary.image.requester'),
      songs: (count) => t('streamSummary.image.songs', { count }),
    };
  };

  const draw = async (open: boolean) => {
    if (!open) return;
    setCopied(false);
    const canvas = document.createElement('canvas');
    await drawStreamSummary(canvas, summary, channelName, texts());
    canvas.toBlob((blob) => {
      if (blob) setImage({ url: canvas.toDataURL('image/png'), blob });
    }, 'image/png');
  };

  const copy = async () => {
    if (!image) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': image.blob })]);
      setCopied(true);
    } catch (error) {
      failed(error);
    }
  };

  return (
    <Dialog.Root onOpenChange={(open) => void draw(open)}>
      <Dialog.Trigger asChild><Button size="sm" variant="primary">{t('streamSummary.open')}</Button></Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-pop outline-none">
          <div className="mb-3 flex items-center justify-between gap-3">
            <Dialog.Title className="m-0 text-base font-semibold text-fg">{t('streamSummary.title')}</Dialog.Title>
            <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
          </div>
          <div className="aspect-[4/5] max-h-[65vh] w-full">
            {image && <img src={image.url} alt={t('streamSummary.title')} className="mx-auto h-full rounded-xl border border-line-strong object-contain" />}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="primary" disabled={!image} onClick={() => image && saveFile(image.blob, `rungebot-${channelName}-${new Date(summary.startedAt).toISOString().slice(0, 10)}.png`)}>
              <Download aria-hidden />{t('streamSummary.save')}
            </Button>
            <Button variant="secondary" disabled={!image} onClick={() => void copy()}>
              <Copy aria-hidden />{copied ? t('streamSummary.copied') : t('streamSummary.copy')}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

const streamLength = (minutes: number): string => (
  minutes < 60
    ? i18n.t('streamSummary.minutes', { minutes })
    : i18n.t('streamSummary.hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
);

/** A line on top of the home when the last stream ended: it opens the image to share. */
export const StreamSummaryNotice = ({ channelId, channelName }: { channelId: string; channelName: string }) => {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: [...channelKey(channelId), 'stream-summary'],
    queryFn: () => apiRequest(`/api/channels/${channelId}/stream-summary`, streamSummarySchema),
    refetchInterval: REFRESH_MS,
  });
  const summary = query.data?.summary;
  if (!summary) return null;
  const length = streamLength(Math.max(1, Math.round((summary.endedAt - summary.startedAt) / 60_000)));
  const winner = summary.winners.at(-1)?.name;
  return (
    <section aria-label={t('streamSummary.title')} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-accent/35 bg-accent-soft px-4 py-3">
      <ImageIcon className="size-5 shrink-0 text-accent" aria-hidden />
      <p className="m-0 min-w-0 flex-[1_1_16rem] text-sm text-fg-soft">
        <strong className="text-fg">{t('streamSummary.last')}</strong> {winner ? t('streamSummary.lineWinner', { length, winner }) : t('streamSummary.line', { length })}
      </p>
      <SummaryDialog summary={summary} channelName={channelName} />
    </section>
  );
};
