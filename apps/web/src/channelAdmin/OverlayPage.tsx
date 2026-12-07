import { Copy, Eye, EyeOff, MonitorPlay } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { overlaySchema } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../channel/currentChannel';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ConfirmButton } from '../ui/ConfirmButton';
import { Field, Input } from '../ui/form';
import { PageHeader } from '../ui/layout';
import { Alert, ErrorMessage, Success } from '../ui/messages';
import { FormSkeleton } from '../ui/Skeleton';
import { GuideLink } from '../docs/GuideLink';

/**
 * The URL of the channel's overlay, for an OBS browser source. It carries the overlay's token, so it
 * starts hidden; regenerating it disconnects the overlays that use the old one.
 */
export const OverlayPage = () => {
  const { t } = useTranslation();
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
      setNotice(t('overlay.copied'));
    } catch {
      setNotice(undefined);
      setCopyFailed(true);
    }
  };

  return (
    <>
      <PageHeader titleId={`${id}-title`} title={t('overlay.title')} description={t('overlay.description')} actions={<GuideLink page="channel" section="overlay" />} />
      <Card aria-labelledby={`${id}-title`} className="max-w-3xl">
        <CardHeader
          title={t('overlay.sourceTitle')}
          icon={<MonitorPlay aria-hidden />}
          description={t('overlay.sourceDescription')}
        />
        {overlay.isPending && <FormSkeleton fields={1} />}
        <ErrorMessage error={overlay.error} />
        {url && (
          <>
            <Field label={t('overlay.url')} htmlFor={`${id}-url`}>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id={`${id}-url`}
                  className="font-mono text-[13px]"
                  type={visible ? 'text' : 'password'}
                  value={url}
                  readOnly
                  onFocus={(event) => event.target.select()}
                />
                <div className="flex gap-2">
                  <Button onClick={() => setVisible(!visible)} aria-pressed={visible}>
                    {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                    {visible ? t('overlay.hide') : t('overlay.show')}
                  </Button>
                  <Button variant="primary" onClick={() => void copy()}>
                    <Copy aria-hidden />
                    {t('overlay.copy')}
                  </Button>
                </div>
              </div>
            </Field>
            {copyFailed && <Alert>{t('overlay.copyFailed')}</Alert>}
            {notice && <Success>{notice}</Success>}
            <ErrorMessage error={regenerate.error} />
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <p className="m-0 text-sm text-fg-muted">{t('overlay.leaked')}</p>
              <div>
                <ConfirmButton
                  size="md"
                  icon={false}
                  label={t('overlay.regenerateLabel')}
                  question={t('overlay.regenerateQuestion')}
                  pending={regenerate.isPending}
                  onConfirm={() => {
                    setNotice(undefined);
                    setCopyFailed(false);
                    regenerate.mutate(
                      { path: channelPath(channel.id, 'overlay', 'token'), method: 'POST' },
                      { onSuccess: () => setNotice(t('overlay.regenerated')) },
                    );
                  }}
                >
                  {t('overlay.regenerate')}
                </ConfirmButton>
              </div>
            </div>
          </>
        )}
      </Card>
    </>
  );
};
