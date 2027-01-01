import * as Dialog from '@radix-ui/react-dialog';
import { Copy, Eye, EyeOff, MonitorPlay, TriangleAlert, X } from 'lucide-react';
import { useId, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { OVERLAY_SOURCE_PARAM } from '@runge-bot/contracts/overlay';
import { Button } from '../../ui/Button';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Input, Label } from '../../ui/form';
import { explainError } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { channelPath, useChannelWrite } from '../resources';
import { ConnectionStatus, useOverlayConnections } from './ConnectionStatus';

/** The same page, only with the music: its token is the overlay's, so regenerating it changes both. */
export const musicSourceUrl = (url: string): string => {
  const target = new URL(url, window.location.href);
  target.searchParams.set(OVERLAY_SOURCE_PARAM, 'music');
  return target.toString();
};

/** A secret URL, hidden until shown, and whether something has it open. */
const SourceUrl = ({ label, copyLabel, url, connected, off }: { label: string; copyLabel?: string; url: string; connected?: boolean; off: string }) => {
  const { t } = useTranslation();
  const id = useId();
  const { showToast } = useToast();
  const [visible, setVisible] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      showToast({ tone: 'success', title: t('overlay.toast.urlCopied') });
    } catch {
      showToast({ tone: 'error', title: t('overlay.toast.copyUrlFailed') });
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex min-w-0 items-center gap-2">
        <Input id={id} className="min-w-0 flex-1 font-mono text-xs" type={visible ? 'text' : 'password'} value={url} readOnly onFocus={(event) => event.target.select()} />
        <Button size="sm" onClick={() => setVisible(!visible)} aria-pressed={visible}>{visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{visible ? t('overlay.hide') : t('overlay.show')}</Button>
        <Button size="sm" variant="primary" aria-label={copyLabel} onClick={() => void copy()}><Copy aria-hidden />{t('overlay.copy')}</Button>
      </div>
      {connected !== undefined && <ConnectionStatus connected={connected}>{connected ? t('overlay.connection.sourceOn') : off}</ConnectionStatus>}
    </div>
  );
};

/** The overlay URL for OBS, in a dialog opened from the page header: hidden until shown, copied, or regenerated after confirming. */
export const BrowserSource = ({ channelId, url, pending, guideTarget = 'overlay-source', subtle = false, outlined = !subtle, trigger, onOpenChange }: {
  channelId: string; url: string | undefined; pending: boolean;
  /** Its name for the step-by-step guide of the page. */
  guideTarget?: string;
  /** A small button beside other things, not one of the page's main ones. */
  subtle?: boolean;
  /** With the border of a button: the subtle one has none unless asked for. */
  outlined?: boolean;
  /** What opens it, instead of its button. */
  trigger?: ReactElement;
  onOpenChange?: (open: boolean) => void;
}) => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const connections = useOverlayConnections(channelId);
  /** With a source of its own, the music gets its URL too. */
  const music = connections?.music ?? undefined;
  const regenerate = useChannelWrite(channelId, 'overlay');
  return (
    <Dialog.Root onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        {trigger ?? <Button variant={outlined ? 'secondary' : 'ghost'} size={subtle ? 'sm' : undefined} data-first-create={guideTarget}><MonitorPlay aria-hidden />{t('overlay.sourceTitle')}</Button>}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          data-testid="overlay-browser-source"
          className="fixed top-1/2 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><MonitorPlay aria-hidden className="size-[18px]" /></span>
              <div className="min-w-0">
                <Dialog.Title className="m-0 text-base font-semibold text-fg">{t('overlay.sourceTitle')}</Dialog.Title>
                <Dialog.Description className="mt-1 mb-0 text-sm text-fg-muted">{t('overlay.sourceDescription')}</Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
          </div>
          {pending && <FormSkeleton fields={1} />}
          {url && <>
            <SourceUrl label={t('overlay.url')} url={url} connected={connections?.alerts} off={t('overlay.connection.sourceOff')} />
            {music !== undefined && <SourceUrl label={t('overlay.musicUrl')} copyLabel={t('overlay.copyMusicUrl')} url={musicSourceUrl(url)} connected={music} off={t('overlay.connection.musicOff')} />}
            <p className="m-0 flex items-start gap-1.5 text-xs text-fg-muted">
              <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warn" />{t('overlay.obsPermissionsWarning')}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="m-0 min-w-0 flex-1 basis-56 text-xs text-fg-muted">{t('overlay.leaked')}</p>
              <ConfirmButton size="sm" icon={false} label={t('overlay.regenerateLabel')} question={t(music !== undefined ? 'overlay.regenerateBothQuestion' : 'overlay.regenerateQuestion')} pending={regenerate.isPending}
                onConfirm={() => regenerate.mutate({ path: channelPath(channelId, 'overlay', 'token'), method: 'POST' }, {
                  onSuccess: () => showToast({ tone: 'success', title: t('overlay.toast.regenerated') }),
                  onError: (error) => showToast({ tone: 'error', title: t('overlay.toast.operationError', { reason: explainError(error) }) }),
                })}
              >{t('overlay.regenerate')}</ConfirmButton>
            </div>
          </>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
