import * as Dialog from '@radix-ui/react-dialog';
import { Check, Copy, ExternalLink, Info, Link2, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { translateServerError } from '../api/serverErrors';
import {
  isOtherAccount, returnPathOf, useDeviceLogin, type DeviceLoginView, type LoginTarget,
} from '../session/deviceLogin';
import { Button } from '../ui/Button';
import { Alert } from '../ui/messages';
import { TwitchIcon } from '../ui/TwitchButton';
import { getDesktopBridge } from './desktopBridge';
import { trackPanelEvent } from '../telemetry/telemetryClient';

/** Twitch's activation page as people type it, without the code. */
const ACTIVATE_PAGE = 'twitch.tv/activate';

const openOutside = (url: string) => {
  const bridge = getDesktopBridge();
  if (bridge) void bridge.openExternal(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
};

const Code = ({ code }: { code: string }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () => { void navigator.clipboard.writeText(code).then(() => setCopied(true), () => undefined); };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line-strong bg-raised px-4 py-3">
      <div className="flex flex-col">
        <span className="text-xs text-fg-muted">{t('deviceLogin.code')}</span>
        <output aria-label={t('deviceLogin.code')} className="font-mono text-2xl font-semibold tracking-[0.2em] text-fg">{code}</output>
      </div>
      <Button variant="secondary" size="sm" className="ml-auto" onClick={copy}>
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        {copied ? t('deviceLogin.copied') : t('deviceLogin.copy')}
      </Button>
    </div>
  );
};

/** Copies the activation link with its code, to open it in another browser or send it to a phone. */
const CopyLink = ({ url }: { url: string }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    trackPanelEvent('device_login_link_copied');
    void navigator.clipboard.writeText(url).then(() => setCopied(true), () => undefined);
  };
  return (
    <Button variant="secondary" onClick={copy}>
      {copied ? <Check aria-hidden /> : <Link2 aria-hidden />}
      {copied ? t('deviceLogin.linkCopied') : t('deviceLogin.copyLink')}
    </Button>
  );
};

const Waiting = ({ text }: { text: string }) => (
  <p role="status" className="m-0 flex items-center gap-2.5 text-sm text-fg-muted">
    <LoaderCircle className="size-4 shrink-0 animate-spin text-accent" aria-hidden />
    {text}
  </p>
);

const Body = ({ target, view, retry, onClose }: {
  target: LoginTarget;
  view: DeviceLoginView;
  retry: () => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const other = isOtherAccount(target);
  if (view.phase === 'starting') return <Waiting text={t('deviceLogin.starting')} />;
  if (view.phase === 'done') return <Waiting text={t('deviceLogin.done', { account: view.account })} />;
  if (view.phase === 'failed') {
    return (
      <>
        <Alert>{translateServerError(view.error)}</Alert>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={retry}>{t('deviceLogin.retry')}</Button>
          <Button variant="ghost" className="ml-auto" onClick={onClose}>{t('common.cancel')}</Button>
        </div>
      </>
    );
  }
  const { state } = view;
  return (
    <>
      {state.again ? (
        <p className="m-0 text-sm text-fg-muted">{t('deviceLogin.again')}</p>
      ) : other ? (
        <p className="m-0 text-sm text-fg-muted">
          <Trans i18nKey="deviceLogin.otherText" values={{ account: state.account, page: ACTIVATE_PAGE }} components={{ strong: <strong className="text-fg" /> }} />
        </p>
      ) : (
        <p className="m-0 text-sm text-fg-muted">{t('deviceLogin.text')}</p>
      )}
      <Code code={state.userCode} />
      <p role="note" className="m-0 flex items-start gap-2.5 rounded-lg bg-accent-soft px-3.5 py-2.5 text-sm text-fg-soft">
        <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        <span><Trans i18nKey="deviceLogin.activateNote" components={{ strong: <strong className="text-fg" /> }} /></span>
      </p>
      <Waiting text={t('deviceLogin.waiting')} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={other ? 'secondary' : 'primary'} onClick={() => openOutside(state.verificationUri)}>
          <ExternalLink aria-hidden />
          {other ? t('deviceLogin.openHere') : t('deviceLogin.openAgain')}
        </Button>
        {other && <CopyLink url={state.verificationUri} />}
        <Button variant="ghost" className="ml-auto" onClick={onClose}>{t('common.cancel')}</Button>
      </div>
    </>
  );
};

/**
 * A Twitch login with a code, in the desktop app: Twitch's pages refuse Google and other services inside an app, so the
 * person authorizes the code on Twitch's activation page in their browser (opened at once) or on their phone (a bot
 * that is another account). Closing it gives the login up; when it ends well, the panel loads `returnTo` again.
 */
export const DeviceLoginDialog = ({ target, onClose }: { target: LoginTarget; onClose: () => void }) => {
  const { t } = useTranslation();
  const { view, retry } = useDeviceLogin(target, () => { window.location.assign(returnPathOf(target.returnTo)); });
  const opened = useRef<string | undefined>(undefined);
  const other = isOtherAccount(target);

  // The person's own account: their browser goes to the code at once (a second code, too).
  useEffect(() => {
    if (view.phase !== 'pending' || other || opened.current === view.state.userCode) return;
    opened.current = view.state.userCode;
    openOutside(view.state.verificationUri);
  }, [view, other]);

  const title = view.phase === 'pending' && view.state.account && other
    ? t('deviceLogin.otherTitle', { account: view.state.account })
    : t('deviceLogin.title');
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1010] bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          // Coming back from the browser with a click must not give the login up.
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed top-1/2 left-1/2 z-[1010] flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-twitch text-white [&_svg]:size-[22px]" aria-hidden>
              <TwitchIcon />
            </span>
            <Dialog.Title className="m-0 text-lg font-semibold break-words text-fg">{title}</Dialog.Title>
          </div>
          <Dialog.Description className="sr-only">{t('deviceLogin.description')}</Dialog.Description>
          <Body target={target} view={view} retry={retry} onClose={onClose} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
