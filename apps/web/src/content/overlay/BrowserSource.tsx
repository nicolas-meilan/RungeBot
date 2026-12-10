import { Copy, Eye, EyeOff, MonitorPlay, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Input, Label } from '../../ui/form';
import { explainError } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { channelPath, useChannelWrite } from '../resources';

/** The overlay URL for OBS: hidden until shown, copied, or regenerated after confirming. */
export const BrowserSource = ({ id, channelId, url, pending }: { id: string; channelId: string; url: string | undefined; pending: boolean }) => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [visible, setVisible] = useState(false);
  const regenerate = useChannelWrite(channelId, 'overlay');
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showToast({ tone: 'success', title: t('overlay.toast.urlCopied') });
    } catch {
      showToast({ tone: 'error', title: t('overlay.toast.copyUrlFailed') });
    }
  };
  return (
    <Card data-testid="overlay-browser-source" className="w-full shrink-0 flex-row items-center gap-4 p-2 sm:px-4 sm:py-2">
      <div className="flex shrink-0 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-accent-soft text-accent"><MonitorPlay aria-hidden className="size-4" /></span>
          <h2 id={`${id}-source-title`} className="m-0 text-sm font-semibold text-fg">{t('overlay.sourceTitle')}</h2>
        </div>
        {url && <p className="m-0 flex items-center gap-1.5 text-xs text-fg-muted">
          <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warn" />{t('overlay.obsPermissionsWarning')}
        </p>}
      </div>
      {url && <div className="flex min-w-0 flex-1 flex-nowrap items-center justify-end gap-2">
        <Label htmlFor={`${id}-url`} className="sr-only">{t('overlay.url')}</Label>
        <Input id={`${id}-url`} className="w-[min(36vw,42rem)] min-w-0 font-mono text-xs" type={visible ? 'text' : 'password'} value={url} readOnly title={t('overlay.sourceDescription')} onFocus={(event) => event.target.select()} />
        <Button size="sm" onClick={() => setVisible(!visible)} aria-pressed={visible}>{visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{visible ? t('overlay.hide') : t('overlay.show')}</Button>
        <Button size="sm" variant="primary" onClick={() => void copy()}><Copy aria-hidden />{t('overlay.copy')}</Button>
        <ConfirmButton size="sm" icon={false} label={t('overlay.regenerateLabel')} question={t('overlay.regenerateQuestion')} pending={regenerate.isPending}
          onConfirm={() => regenerate.mutate({ path: channelPath(channelId, 'overlay', 'token'), method: 'POST' }, {
            onSuccess: () => showToast({ tone: 'success', title: t('overlay.toast.regenerated') }),
            onError: (error) => showToast({ tone: 'error', title: t('overlay.toast.operationError', { reason: explainError(error) }) }),
          })}
        >{t('overlay.regenerate')}</ConfirmButton>
      </div>}
      {pending && <FormSkeleton fields={1} />}
    </Card>
  );
};
