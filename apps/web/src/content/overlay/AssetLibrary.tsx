import { ChevronDown, Upload } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { overlayAssetSchema, type OverlayAsset } from '@runge-bot/contracts/overlay';
import { apiUpload } from '../../api/apiClient';
import { channelResourceKey } from '../../api/keys';
import { Button } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Field, Input } from '../../ui/form';
import { explainError } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { channelPath, useChannelWrite } from '../resources';

const ACCEPTED = '.png,.gif,.jpg,.jpeg,.mp3,.wav,.ogg,.aac,.m4a,.mp4,.webm';

/** The channel's overlay files: upload, list, and delete (the server refuses files in use). */
export const AssetLibrary = ({ id, channelId, assets, pending }: { id: string; channelId: string; assets: OverlayAsset[] | undefined; pending: boolean }) => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const removeAsset = useChannelWrite(channelId, 'overlay');
  const failed = (error: unknown) => showToast({ tone: 'error', title: t('overlay.toast.operationError', { reason: explainError(error) }) });
  const upload = useMutation({
    mutationFn: (file: File) => apiUpload(channelPath(channelId, 'overlay', 'assets'), file, overlayAssetSchema),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: channelResourceKey(channelId, 'overlay') });
      showToast({ tone: 'success', title: t('overlay.toast.assetUploaded') });
    },
    onError: failed,
  });
  return (
    <Card data-testid="overlay-assets-library" aria-labelledby={`${id}-assets-title`} className="order-first">
      <CardHeader id={`${id}-assets-title`} title={t('overlay.assetsTitle')} icon={<Upload aria-hidden />} actions={
        <Button size="sm" variant="ghost" aria-expanded={open} aria-controls={`${id}-asset-library-list`} onClick={() => setOpen((shown) => !shown)}>
          {open ? t('overlay.hideAssets') : t('overlay.showAssets')}
          <ChevronDown aria-hidden className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </Button>
      } />
      <Field label={t('overlay.uploadFiles')} htmlFor={`${id}-files`} hint={t('overlay.uploadHint')}>
        <Input
          id={`${id}-files`} type="file" multiple accept={ACCEPTED} disabled={upload.isPending}
          className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-accent-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-accent"
          onChange={(event) => { for (const file of Array.from(event.target.files ?? [])) upload.mutate(file); event.target.value = ''; }}
        />
      </Field>
      {open && <div id={`${id}-asset-library-list`} className="flex flex-col gap-3">
        {pending && <FormSkeleton fields={2} />}
        <ul className="m-0 flex max-h-48 flex-col gap-2 overflow-y-auto overscroll-contain p-0">
          {(assets ?? []).map((asset) => (
            <li key={asset.id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-line bg-bg/50 px-3 py-2">
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm text-fg">{asset.originalName}</span>
                <span className="text-xs text-fg-muted">{asset.mediaType} · {(asset.sizeBytes / 1024 / 1024).toFixed(1)} MB</span>
              </div>
              <ConfirmButton
                iconOnly modal label={t('overlay.deleteAssetLabel', { name: asset.originalName })}
                question={t('overlay.deleteAssetQuestion', { name: asset.originalName })} pending={removeAsset.isPending}
                onConfirm={() => removeAsset.mutate({ path: channelPath(channelId, 'overlay', 'assets', String(asset.id)), method: 'DELETE' }, {
                  onSuccess: () => showToast({ tone: 'success', title: t('overlay.toast.assetDeleted') }),
                  onError: failed,
                })}
              />
            </li>
          ))}
          {assets?.length === 0 && <li className="list-none text-sm text-fg-muted">{t('overlay.noAssets')}</li>}
        </ul>
      </div>}
    </Card>
  );
};
