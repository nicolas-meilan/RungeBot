import * as Dialog from '@radix-ui/react-dialog';
import { CircleAlert, Download, ExternalLink, Rocket, X } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { DesktopBridge, UpdateState } from '@runge-bot/contracts/desktop';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { getDesktopBridge } from './desktopBridge';

type DesktopUpdate = { state: UpdateState; open: () => void };

const DesktopUpdateContext = createContext<DesktopUpdate>({ state: { status: 'none' }, open: () => undefined });

/** The update state as the main process reports it: `none` in a browser, which has no bridge. */
const useUpdateState = (bridge: DesktopBridge | undefined): UpdateState => {
  const [state, setState] = useState<UpdateState>({ status: 'none' });
  useEffect(() => {
    if (!bridge) return undefined;
    let active = true;
    const stop = bridge.onUpdate((next) => { if (active) setState(next); });
    void bridge.getUpdate().then((current) => { if (active) setState(current); });
    return () => {
      active = false;
      stop();
    };
  }, [bridge]);
  return state;
};

const ReleaseLink = ({ url }: { url: string }) => {
  const { t } = useTranslation();
  return (
    <a className="inline-flex items-center gap-1 text-sm no-underline hover:underline" href={url} target="_blank" rel="noreferrer">
      {t('update.releaseNotes')}
      <ExternalLink className="size-3.5" aria-hidden />
    </a>
  );
};

/** What the modal shows for each state: the offer, the download, the installation, or the error. */
const UpdateContent = ({ bridge, state, close }: { bridge: DesktopBridge; state: Exclude<UpdateState, { status: 'none' }>; close: () => void }) => {
  const { t } = useTranslation();
  const icon = state.status === 'failed' ? <CircleAlert aria-hidden /> : state.status === 'available' ? <Rocket aria-hidden /> : <Download aria-hidden />;
  const title = {
    available: t('update.title'),
    downloading: t('update.downloadingTitle', { version: state.version }),
    installing: t('update.installingTitle', { version: state.version }),
    failed: t('update.failedTitle', { version: state.version }),
  }[state.status];
  return (
    <>
      <div className="flex flex-col items-center gap-3 text-center">
        <span
          className={cn(
            'grid size-14 place-items-center rounded-2xl [&_svg]:size-7',
            state.status === 'failed' ? 'bg-error-soft text-error' : 'bg-accent-soft text-accent',
          )}
        >
          {icon}
        </span>
        <Dialog.Title className="m-0 text-xl font-bold tracking-tight text-fg">{title}</Dialog.Title>
        <Dialog.Description className="m-0 text-sm text-fg-muted">
          {state.status === 'available' && t('update.text', { version: state.version, current: bridge.version })}
          {state.status === 'downloading' && t('update.downloadingText')}
          {state.status === 'installing' && t('update.installing')}
          {state.status === 'failed' && state.message}
        </Dialog.Description>
      </div>
      {state.status === 'available' && (
        <div className="flex flex-col gap-1.5 border-t border-line pt-4 text-sm text-fg-soft">
          <span>{state.canInstall ? t('update.whileRunning') : t('update.manual')}</span>
          {state.canInstall && <span>{t('update.restarts')}</span>}
          <ReleaseLink url={state.releaseUrl} />
        </div>
      )}
      {state.status === 'downloading' && (
        <div className="flex flex-col gap-1.5">
          <progress
            className="h-2 w-full overflow-hidden rounded-full bg-active accent-accent [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-active [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-accent"
            max={100}
            value={state.percent}
            aria-label={t('update.progress')}
          />
          <div className="flex justify-between text-xs text-fg-muted">
            <span role="status">{t('update.percent', { percent: state.percent })}</span>
            <span>{t('update.restartsShort')}</span>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {state.status === 'failed' && <span className="mr-auto"><ReleaseLink url={state.releaseUrl} /></span>}
        {state.status === 'available' && (
          <>
            <Button variant="secondary" onClick={close}>{t('update.later')}</Button>
            <Button variant="primary" onClick={() => { void bridge.installUpdate(); }}>
              {state.canInstall ? t('update.install') : t('update.download')}
            </Button>
          </>
        )}
        {state.status === 'downloading' && (
          <Button variant="secondary" onClick={() => { void bridge.cancelUpdate(); }}>{t('update.cancel')}</Button>
        )}
        {state.status === 'failed' && (
          <>
            <Button variant="secondary" onClick={close}>{t('common.close')}</Button>
            <Button variant="primary" onClick={() => { void bridge.installUpdate(); }}>{t('update.retry')}</Button>
          </>
        )}
      </div>
    </>
  );
};

/**
 * A newer release of the desktop app: the logo shows a badge (UpdateBadge) that opens this modal, which offers it and
 * follows its download and installation. Only in the app: a browser has no bridge.
 */
export const DesktopUpdateProvider = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  const bridge = getDesktopBridge();
  const state = useUpdateState(bridge);
  const [open, setOpen] = useState(false);
  // The download, its installation, and its errors open the modal again, even after it was closed (or when the tray
  // started them): adjusted while rendering, when the status changes.
  const [shownStatus, setShownStatus] = useState(state.status);
  if (state.status !== shownStatus) {
    setShownStatus(state.status);
    if (state.status === 'downloading' || state.status === 'installing' || state.status === 'failed') setOpen(true);
  }
  const close = () => setOpen(false);
  return (
    <DesktopUpdateContext.Provider value={{ state, open: () => setOpen(true) }}>
      {children}
      {bridge && state.status !== 'none' && (
        <Dialog.Root open={open} onOpenChange={(next) => { if (!next) close(); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
            <Dialog.Content
              className="fixed top-1/2 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-5 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none"
            >
              <Dialog.Close asChild>
                <Button variant="ghost" size="iconSm" className="absolute top-3 right-3" aria-label={t('common.close')} title={t('common.close')}>
                  <X aria-hidden />
                </Button>
              </Dialog.Close>
              <UpdateContent bridge={bridge} state={state} close={close} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </DesktopUpdateContext.Provider>
  );
};

/**
 * The logo, with a red "New" badge (a dot when `compact`) that opens the update modal while a newer release is
 * available. Without one it is only the logo.
 */
export const UpdateBadge = ({ compact = false, children }: { compact?: boolean; children: ReactNode }) => {
  const { t } = useTranslation();
  const { state, open } = useContext(DesktopUpdateContext);
  if (state.status === 'none') return <>{children}</>;
  return (
    <button
      type="button"
      className="relative flex shrink-0 cursor-pointer items-center rounded-xl border-0 bg-transparent p-0"
      aria-label={t('update.open', { version: state.version })}
      title={t('update.open', { version: state.version })}
      onClick={open}
    >
      {children}
      <span
        className={cn(
          'absolute rounded-full border-2 border-nav bg-red-500 font-bold text-white',
          compact ? 'top-0.5 right-0.5 size-3' : 'top-0 -right-2.5 px-1.5 text-[10px] leading-4',
        )}
        aria-hidden
      >
        {!compact && t('update.badge')}
      </span>
    </button>
  );
};
