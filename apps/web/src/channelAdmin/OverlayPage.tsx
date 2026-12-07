import { useId, useState } from 'react';
import { overlaySchema } from '@twitch-bot/contracts/channels';
import { useCurrentChannel } from '../channel/currentChannel';
import styles from '../content/content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';
import { ConfirmButton } from '../ui/ConfirmButton';
import { ErrorMessage, Loading } from '../ui/messages';
import ui from '../ui/ui.module.css';

/**
 * The URL of the channel's overlay, for an OBS browser source. It carries the overlay's token, so it
 * starts hidden; regenerating it disconnects the overlays that use the old one.
 */
export const OverlayPage = () => {
  const channel = useCurrentChannel();
  const id = useId();
  const overlay = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay'), overlaySchema);
  const regenerate = useChannelWrite(channel.id, 'overlay');
  const [visible, setVisible] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [copyFailed, setCopyFailed] = useState(false);
  const url = overlay.data?.url;

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopyFailed(false);
      setNotice('URL copied.');
    } catch {
      setNotice(undefined);
      setCopyFailed(true);
    }
  };

  return (
    <>
      <header className={styles.header}><h1 id={`${id}-title`} className={styles.title}>Overlay</h1></header>
      <section className={`${ui.card} ${styles.stack}`} aria-labelledby={`${id}-title`}>
        <p className={ui.muted}>
          Add this URL in OBS as a browser source: it shows what the bot sends to the overlay. Keep it private, because anyone with it sees the overlay.
        </p>
        {overlay.isPending && <Loading />}
        <ErrorMessage error={overlay.error} />
        {url && (
          <>
            <div className={ui.field}>
              <label className={ui.label} htmlFor={`${id}-url`}>Overlay URL</label>
              <input
                id={`${id}-url`}
                className={ui.input}
                type={visible ? 'text' : 'password'}
                value={url}
                readOnly
                onFocus={(event) => event.target.select()}
              />
            </div>
            <div className={styles.actions}>
              <button type="button" className={ui.button} onClick={() => setVisible(!visible)} aria-pressed={visible}>
                {visible ? 'Hide' : 'Show'}
              </button>
              <button type="button" className={ui.primary} onClick={() => void copy()}>Copy</button>
              <ConfirmButton
                label="Regenerate the overlay URL"
                question="Regenerate the URL? Overlays open with the current one disconnect, and OBS needs the new one."
                pending={regenerate.isPending}
                onConfirm={() => {
                  setNotice(undefined);
                  setCopyFailed(false);
                  regenerate.mutate(
                    { path: channelPath(channel.id, 'overlay', 'token'), method: 'POST' },
                    { onSuccess: () => setNotice('New URL ready: update it in OBS.') },
                  );
                }}
              >
                Regenerate
              </ConfirmButton>
            </div>
            {copyFailed && <p role="alert" className={ui.error}>Could not copy. Show the URL, select it, and copy it.</p>}
            {notice && <p role="status" className={ui.success}>{notice}</p>}
            <ErrorMessage error={regenerate.error} />
          </>
        )}
      </section>
    </>
  );
};
