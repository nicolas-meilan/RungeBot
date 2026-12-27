import { Move, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MusicState } from '@runge-bot/contracts/music';
import { overlayAssetSchema, overlayCatalogSchema, overlaySettingsSchema } from '@runge-bot/contracts/overlay';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { ErrorMessage } from '../../ui/messages';
import { Toggle } from '../../ui/Switch';
import { Skeleton } from '../../ui/Skeleton';
import { CanvasStage } from '../overlay/CanvasStage';
import { LayoutFields } from '../overlay/LayoutFields';
import { fitLayout, type Layout } from '../overlay/overlayModel';
import { channelPath, useChannelQuery } from '../resources';
import { alertBoxes, coveredAlerts, MIN_VIDEO_SIZE, sameLayout } from './music';
import { useMusicWrite } from './useMusic';

const VIDEO = 'video';
/** Between the last number written and saving the place. */
const SAVE_DELAY_MS = 600;

/** Where the video shows on the overlay's canvas, with the alerts behind it. It is saved where it is dropped. */
export const MusicVideo = ({ state }: { state: MusicState }) => {
  const { t } = useTranslation();
  const id = useId();
  const channel = useCurrentChannel();
  const { saveSettings, pending } = useMusicWrite();
  const canvas = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay', 'settings'), overlaySettingsSchema);
  const catalog = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay', 'catalog'), overlayCatalogSchema);
  const assets = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay', 'assets'), overlayAssetSchema.array());
  /** The box as it was moved, until it is saved. */
  const [moved, setMoved] = useState<Layout>();
  const last = useRef<Layout>(undefined);
  const timer = useRef<number>(undefined);
  const [exact, setExact] = useState(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const { videoVisible, layout: saved } = state.settings;
  const size = canvas.data;
  const alerts = useMemo(
    () => (size && catalog.data && assets.data ? alertBoxes(catalog.data, assets.data, size.width, size.height) : []),
    [size, catalog.data, assets.data],
  );
  const move = (layout: Layout) => {
    last.current = layout;
    setMoved(layout);
  };
  const save = () => {
    window.clearTimeout(timer.current);
    const layout = last.current;
    if (!layout) return;
    const forget = () => {
      // Moved again meanwhile: that one is saved after.
      if (last.current !== layout) return;
      last.current = undefined;
      setMoved(undefined);
    };
    if (sameLayout(layout, saved)) forget();
    else void saveSettings({ layout }).then(forget);
  };
  if (canvas.error) return <ErrorMessage error={canvas.error} />;
  if (!size) return <Skeleton className="aspect-video w-full rounded-xl" />;
  const { width, height } = size;
  // The canvas may have become smaller since the box was saved.
  const box = fitLayout(moved ?? saved, width, height, MIN_VIDEO_SIZE);
  const covered = videoVisible ? coveredAlerts(box, alerts) : [];
  return (
    <div className="flex flex-col gap-2">
      <div data-first-create="music-video" className="flex justify-center">
        <CanvasStage
          width={width} height={height} minSize={MIN_VIDEO_SIZE} maxHeight="65dvh" onLayoutChange={(_, next) => move(next)} onLayoutEnd={save}
          boxes={[
            ...alerts.map(({ key, names, layout }) => ({ key, name: names.join(', '), layout, fixed: true })),
            { key: VIDEO, name: t('music.video.name'), layout: box, look: 'selected', content: (
              <div className={videoVisible ? 'grid size-full place-items-center bg-[#252138] text-center text-xs text-white' : 'grid size-full place-items-center bg-[#252138]/60 text-center text-xs text-white/60'}>
                {t(videoVisible ? 'music.video.here' : 'music.video.hidden')}
              </div>
            ) },
          ]}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-2.5" title={t('music.video.visibleHint')}>
          <Toggle id={`${id}-visible`} aria-describedby={videoVisible ? undefined : `${id}-visible-hint`} checked={videoVisible} disabled={pending}
            onCheckedChange={(checked) => void saveSettings({ videoVisible: checked })} />
          <label htmlFor={`${id}-visible`} className="cursor-pointer text-sm text-fg-soft">{t('music.video.visible')}</label>
        </div>
        <Button variant="ghost" size="sm" className="text-xs text-fg-muted" aria-expanded={exact} aria-controls={`${id}-exact`} onClick={() => setExact(!exact)}><Move aria-hidden />{t('music.video.exact')}</Button>
        {!videoVisible && <p id={`${id}-visible-hint`} className="m-0 basis-full text-xs text-fg-muted">{t('music.video.visibleHint')}</p>}
        {covered.length > 0 && (
          <p role="note" className="m-0 flex min-w-0 basis-full items-start gap-1.5 text-xs text-fg-soft">
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warn" />{t('music.video.covers', { alerts: covered.join(', ') })}
          </p>
        )}
      </div>
      <div id={`${id}-exact`} hidden={!exact}>
        <LayoutFields id={`${id}-layout`} name={t('music.video.name')} layout={box} width={width} height={height} minSize={MIN_VIDEO_SIZE} onChange={(layout) => {
          move(layout);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(save, SAVE_DELAY_MS);
        }} />
      </div>
    </div>
  );
};
