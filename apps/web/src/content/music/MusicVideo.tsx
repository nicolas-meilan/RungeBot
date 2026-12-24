import { MonitorPlay, TriangleAlert } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MusicState } from '@runge-bot/contracts/music';
import { overlayAssetSchema, overlayCatalogSchema, overlaySettingsSchema } from '@runge-bot/contracts/overlay';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { FormActions } from '../../ui/form';
import { ErrorMessage } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { Switch } from '../../ui/Switch';
import { UnsavedChangesGuard } from '../../ui/UnsavedChangesGuard';
import { CanvasStage } from '../overlay/CanvasStage';
import { LayoutFields } from '../overlay/LayoutFields';
import { fitLayout, type Layout } from '../overlay/overlayModel';
import { channelPath, useChannelQuery } from '../resources';
import { alertBoxes, coveredAlerts, MIN_VIDEO_SIZE, sameLayout } from './music';
import { useMusicWrite } from './useMusic';

const VIDEO = 'video';

/** Where the video shows on the overlay's canvas, with the alerts behind it, and whether it shows. */
export const MusicVideoCard = ({ state }: { state: MusicState }) => {
  const { t } = useTranslation();
  const id = useId();
  const channel = useCurrentChannel();
  const { saveSettings, pending } = useMusicWrite();
  const canvas = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay', 'settings'), overlaySettingsSchema);
  const catalog = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay', 'catalog'), overlayCatalogSchema);
  const assets = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay', 'assets'), overlayAssetSchema.array());
  /** The box as it was moved, until it is saved. */
  const [moved, setMoved] = useState<Layout>();
  const { videoVisible, layout: saved } = state.settings;
  const size = canvas.data;
  const alerts = useMemo(
    () => (size && catalog.data && assets.data ? alertBoxes(catalog.data, assets.data, size.width, size.height) : []),
    [size, catalog.data, assets.data],
  );
  const layout = moved ?? saved;
  const dirty = !!moved && !sameLayout(moved, saved);
  return (
    <Card aria-labelledby="music-video-title" className="xl:col-span-2">
      <CardHeader id="music-video-title" title={t('music.video.title')} icon={<MonitorPlay aria-hidden />} description={t('music.video.description')} />
      <Switch id={`${id}-visible`} label={t('music.video.visible')} hint={t('music.video.visibleHint')} checked={videoVisible} disabled={pending}
        onCheckedChange={(checked) => void saveSettings({ videoVisible: checked }, t('music.toast.saved'))} />
      <ErrorMessage error={canvas.error} />
      {canvas.isPending && <FormSkeleton fields={1} />}
      {size && (() => {
        const { width, height } = size;
        // The canvas may have become smaller since the box was saved.
        const box = fitLayout(layout, width, height, MIN_VIDEO_SIZE);
        const covered = videoVisible ? coveredAlerts(box, alerts) : [];
        return (
          <>
            <UnsavedChangesGuard dirty={dirty} />
            <div className="flex justify-center" data-first-create="music-video">
              <CanvasStage
                width={width} height={height} minSize={MIN_VIDEO_SIZE} onLayoutChange={(_, next) => setMoved(next)}
                boxes={[
                  ...alerts.map((alert) => ({ ...alert, fixed: true })),
                  { key: VIDEO, name: t('music.video.name'), layout: box, look: 'selected', content: (
                    <div className={videoVisible ? 'grid size-full place-items-center bg-[#252138] text-xs text-white' : 'grid size-full place-items-center bg-[#252138]/60 text-center text-xs text-white/60'}>
                      {t(videoVisible ? 'music.video.name' : 'music.video.hidden')}
                    </div>
                  ) },
                ]}
              />
            </div>
            {covered.length > 0 && (
              <p role="note" className="m-0 flex items-start gap-1.5 text-xs text-fg-soft">
                <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warn" />{t('music.video.covers', { alerts: covered.join(', ') })}
              </p>
            )}
            <LayoutFields id={`${id}-layout`} name={t('music.video.name')} layout={box} width={width} height={height} minSize={MIN_VIDEO_SIZE} onChange={setMoved} />
            <FormActions>
              <Button variant="primary" disabled={!dirty || pending} onClick={() => void saveSettings({ layout: box }, t('music.toast.saved')).then((done) => { if (done) setMoved(undefined); })}>{t('common.save')}</Button>
              {dirty && <Button variant="ghost" onClick={() => setMoved(undefined)}>{t('common.cancel')}</Button>}
            </FormActions>
          </>
        );
      })()}
    </Card>
  );
};
