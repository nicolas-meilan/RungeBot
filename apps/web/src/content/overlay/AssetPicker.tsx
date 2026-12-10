import * as Dialog from '@radix-ui/react-dialog';
import { Check, FileAudio, Upload, X } from 'lucide-react';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { overlayAssetSchema, type OverlayAsset } from '@runge-bot/contracts/overlay';
import { apiUpload } from '../../api/apiClient';
import { channelResourceKey } from '../../api/keys';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { cn } from '../../ui/cn';
import { explainError } from '../../ui/messages';
import { useToast } from '../../ui/Toast';
import { channelPath, useChannelWrite } from '../resources';
import { MAX_CHANNEL_BYTES, MAX_CHANNEL_FILES } from './overlayModel';

const ACCEPTED = '.png,.gif,.jpg,.jpeg,.mp3,.wav,.ogg,.aac,.m4a,.mp4,.webm';
const KINDS = ['all', 'image', 'video', 'audio'] as const;
type Kind = typeof KINDS[number];

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

/** What a file looks like in the grid: the image, the first frame of the video (it plays on hover), or an audio icon. */
const Thumbnail = ({ asset, url }: { asset: OverlayAsset; url: string }) => {
  if (asset.mediaType.startsWith('image/')) {
    return <img src={url} alt="" loading="lazy" draggable={false} className="size-full object-contain" />;
  }
  if (asset.mediaType.startsWith('video/')) {
    return (
      <video
        src={url} muted loop playsInline preload="metadata" className="size-full object-contain"
        onMouseEnter={(event) => { void event.currentTarget.play().catch(() => undefined); }}
        onMouseLeave={(event) => { event.currentTarget.pause(); }}
      />
    );
  }
  return <FileAudio aria-hidden className="size-10 text-fg-muted" />;
};

/**
 * The channel's file library in a dialog: newest first (the server's order), with a preview of each
 * file, to pick the one an element shows. Files are uploaded (button or drop) and deleted here.
 */
export const AssetPicker = ({ assets, currentId, assetUrl, onChoose, children }: {
  assets: OverlayAsset[];
  /** The file the element has now: selected when the dialog opens, and not deletable from here. */
  currentId: number | undefined;
  assetUrl: (asset: OverlayAsset) => string;
  onChoose: (asset: OverlayAsset) => void;
  /** The button that opens the dialog. */
  children: ReactNode;
}) => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const channel = useCurrentChannel();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<number>();
  const [kind, setKind] = useState<Kind>('all');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const removeAsset = useChannelWrite(channel.id, 'overlay');
  const failed = (error: unknown) => showToast({ tone: 'error', title: t('overlay.toast.operationError', { reason: explainError(error) }) });
  const upload = useMutation({
    mutationFn: (file: File) => apiUpload(channelPath(channel.id, 'overlay', 'assets'), file, overlayAssetSchema),
    onSuccess: (asset) => {
      void queryClient.invalidateQueries({ queryKey: channelResourceKey(channel.id, 'overlay') });
      setKind('all');
      setSelected(asset.id);
      showToast({ tone: 'success', title: t('overlay.toast.assetUploaded') });
    },
    onError: failed,
  });
  const uploadAll = (files: FileList | null) => { for (const file of Array.from(files ?? [])) upload.mutate(file); };

  const visible = assets.filter((asset) => kind === 'all' || asset.mediaType.startsWith(`${kind}/`));
  const chosen = assets.find((asset) => asset.id === selected);
  const usedBytes = assets.reduce((total, asset) => total + asset.sizeBytes, 0);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    uploadAll(event.dataTransfer.files);
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => {
      setOpen(next);
      if (next) { setSelected(currentId); setKind('all'); }
    }}>
      <Dialog.Trigger asChild>{children}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          data-testid="overlay-asset-picker"
          className={cn(
            'fixed top-1/2 left-1/2 z-50 flex max-h-[min(90dvh,52rem)] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col',
            'rounded-2xl border bg-surface shadow-pop outline-none',
            dragging ? 'border-accent ring-4 ring-accent/30' : 'border-line',
          )}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
          onDragLeave={(event) => { if (event.currentTarget === event.target) setDragging(false); }}
          onDrop={drop}
        >
          <div className="flex items-start justify-between gap-3 border-b border-line p-4 sm:px-6">
            <div className="min-w-0">
              <Dialog.Title className="m-0 text-base font-semibold text-fg">{t('overlay.library.title')}</Dialog.Title>
              <Dialog.Description className="mt-1 mb-0 text-[13px] text-fg-muted">
                {t('overlay.library.usage', { size: megabytes(usedBytes), max: megabytes(MAX_CHANNEL_BYTES), count: assets.length, maxCount: MAX_CHANNEL_FILES })}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button>
            </Dialog.Close>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
            <div role="group" aria-label={t('overlay.library.kind')} className="flex flex-wrap gap-1 rounded-lg border border-line bg-bg p-1">
              {KINDS.map((option) => (
                <button key={option} type="button" aria-pressed={kind === option} onClick={() => setKind(option)}
                  className={cn('rounded-md px-3 py-1.5 text-xs font-medium', kind === option ? 'bg-active text-fg shadow-card' : 'text-fg-muted hover:text-fg')}>
                  {t(`overlay.library.kinds.${option}`)}
                </button>
              ))}
            </div>
            <input
              ref={fileInput} type="file" multiple accept={ACCEPTED} className="sr-only" tabIndex={-1} aria-label={t('overlay.library.upload')}
              onChange={(event) => { uploadAll(event.target.files); event.target.value = ''; }}
            />
            <Button size="sm" variant="primary" disabled={upload.isPending} onClick={() => fileInput.current?.click()}>
              <Upload aria-hidden />{upload.isPending ? t('overlay.library.uploading') : t('overlay.library.upload')}
            </Button>
          </div>
          <p className="m-0 px-4 pt-2 text-xs text-fg-muted sm:px-6">{t('overlay.uploadHint')} {t('overlay.library.dropHint')}</p>

          <div className="min-h-40 flex-1 overflow-y-auto overscroll-contain p-4 sm:px-6">
            {visible.length === 0
              ? <p className="m-0 grid min-h-40 place-items-center rounded-xl border border-dashed border-line-strong px-6 text-center text-sm text-fg-muted">
                {assets.length === 0 ? t('overlay.library.empty') : t('overlay.library.noMatches')}
              </p>
              : <ul aria-label={t('overlay.library.title')} className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3 p-0">
                {visible.map((asset) => {
                  const active = asset.id === selected;
                  return (
                    <li key={asset.id} className={cn('relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-bg/50', active ? 'border-accent ring-2 ring-accent/40' : 'border-line')}>
                      <button
                        type="button" aria-pressed={active} aria-label={asset.originalName} title={asset.originalName}
                        onClick={() => setSelected(asset.id)} onDoubleClick={() => { onChoose(asset); setOpen(false); }}
                        className="flex min-w-0 flex-col text-left hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
                      >
                        <span className="grid aspect-video w-full place-items-center overflow-hidden bg-[#11141c]"><Thumbnail asset={asset} url={assetUrl(asset)} /></span>
                        <span className="flex min-w-0 flex-col gap-0.5 px-2.5 py-2">
                          <span className="truncate text-sm text-fg">{asset.originalName}</span>
                          <span className="text-xs text-fg-muted">{asset.mediaType} · {megabytes(asset.sizeBytes)} MB</span>
                        </span>
                      </button>
                      {asset.mediaType.startsWith('audio/') && <audio aria-label={t('overlay.playAudio', { name: asset.originalName })} src={assetUrl(asset)} controls preload="none" className="h-8 w-full px-1.5 pb-1.5">
                        <track kind="captions" src="data:text/vtt,WEBVTT" srcLang="en" label="Captions" />
                      </audio>}
                      {active && <span className="pointer-events-none absolute top-2 left-2 grid size-6 place-items-center rounded-full bg-accent text-on-accent"><Check aria-hidden className="size-4" /></span>}
                      {asset.id !== currentId && <span className="absolute top-1.5 right-1.5 rounded-md bg-surface/90">
                        <ConfirmButton
                          iconOnly modal label={t('overlay.deleteAssetLabel', { name: asset.originalName })}
                          question={t('overlay.deleteAssetQuestion', { name: asset.originalName })} pending={removeAsset.isPending}
                          onConfirm={() => removeAsset.mutate({ path: channelPath(channel.id, 'overlay', 'assets', String(asset.id)), method: 'DELETE' }, {
                            onSuccess: () => {
                              setSelected((current) => (current === asset.id ? undefined : current));
                              showToast({ tone: 'success', title: t('overlay.toast.assetDeleted') });
                            },
                            onError: failed,
                          })}
                        />
                      </span>}
                    </li>
                  );
                })}
              </ul>}
          </div>

          <div className="flex justify-end gap-2 border-t border-line p-4 sm:px-6">
            <Dialog.Close asChild><Button>{t('common.cancel')}</Button></Dialog.Close>
            <Button variant="primary" disabled={!chosen} onClick={() => { if (chosen) { onChoose(chosen); setOpen(false); } }}>{t('overlay.library.use')}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
