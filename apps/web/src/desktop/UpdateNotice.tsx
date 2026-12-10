import { CircleArrowUp, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DesktopBridge, UpdateState } from '@runge-bot/contracts/desktop';
import { Button } from '../ui/Button';
import { getDesktopBridge } from './desktopBridge';

const ReleaseLink = ({ url }: { url: string }) => {
  const { t } = useTranslation();
  return (
    <a className="inline-flex items-center gap-1 text-xs text-error no-underline hover:underline" href={url} target="_blank" rel="noreferrer">
      {t('update.releaseNotes')}
      <ExternalLink className="size-3" aria-hidden />
    </a>
  );
};

const UpdateCard = ({ bridge }: { bridge: DesktopBridge }) => {
  const { t } = useTranslation();
  const [state, setState] = useState<UpdateState>({ status: 'none' });

  useEffect(() => {
    let active = true;
    const stop = bridge.onUpdate((next) => { if (active) setState(next); });
    void bridge.getUpdate().then((current) => { if (active) setState(current); });
    return () => {
      active = false;
      stop();
    };
  }, [bridge]);

  if (state.status === 'none') return null;
  return (
    <section
      aria-label={t('update.available', { version: state.version })}
      className="flex flex-col gap-2 rounded-xl border border-error/40 bg-error-soft p-3 text-xs text-fg"
    >
      {state.status === 'available' && (
        <>
          <p className="m-0 flex items-center gap-2 font-semibold text-error">
            <CircleArrowUp className="size-4 shrink-0" aria-hidden />
            {t('update.available', { version: state.version })}
          </p>
          <div className="flex items-center justify-between gap-2">
            <Button size="sm" variant="dangerSolid" onClick={() => { void bridge.installUpdate(); }}>
              {state.canInstall ? t('update.install') : t('update.download')}
            </Button>
            <ReleaseLink url={state.releaseUrl} />
          </div>
        </>
      )}
      {state.status === 'downloading' && (
        <>
          <p className="m-0" role="status">{t('update.downloading', { version: state.version, percent: state.percent })}</p>
          <progress className="h-1.5 w-full accent-error" max={100} value={state.percent} />
          <Button size="sm" variant="ghost" className="self-start" onClick={() => { void bridge.cancelUpdate(); }}>
            {t('update.cancel')}
          </Button>
        </>
      )}
      {state.status === 'installing' && (
        <p className="m-0" role="status">{t('update.installing', { version: state.version })}</p>
      )}
      {state.status === 'failed' && (
        <>
          <p className="m-0 text-error" role="alert">{t('update.failed', { version: state.version, message: state.message })}</p>
          <div className="flex items-center justify-between gap-2">
            <Button size="sm" variant="dangerSolid" onClick={() => { void bridge.installUpdate(); }}>{t('update.retry')}</Button>
            <ReleaseLink url={state.releaseUrl} />
          </div>
        </>
      )}
    </section>
  );
};

/** A newer release of the desktop app, its download, and its installation. Only in the app: a browser has no bridge. */
export const UpdateNotice = () => {
  const bridge = getDesktopBridge();
  return bridge ? <UpdateCard bridge={bridge} /> : null;
};
