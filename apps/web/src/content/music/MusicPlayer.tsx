import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { overlaySchema } from '@runge-bot/contracts/channels';
import type { MusicState } from '@runge-bot/contracts/music';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Toggle } from '../../ui/Switch';
import { Volume } from '../../ui/Volume';
import { BrowserSource } from '../overlay/BrowserSource';
import { ConnectionPill } from '../overlay/ConnectionStatus';
import { channelPath, useChannelQuery } from '../resources';
import { MusicVideo } from './MusicVideo';
import { Song } from './Song';
import { useMusicWrite } from './useMusic';

/** Between the last move of the volume and saving it. */
const VOLUME_DELAY_MS = 300;

const VolumeControl = ({ volume }: { volume: number }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send } = useMusicWrite();
  /** What was moved, until it is saved. */
  const [moved, setMoved] = useState<number>();
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const value = moved ?? volume;
  const change = (next: number) => {
    setMoved(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void send('POST', ['player'], { action: 'volume', volume: next }, t('music.toast.volume', { volume: next })).then(() => setMoved(undefined));
    }, VOLUME_DELAY_MS);
  };
  return <Volume inline id={id} label={t('music.volume', { volume: value })} value={value} onChange={change} />;
};

/** The source is the overlay's, so it is the same dialog. */
const MusicSource = ({ onOpenChange }: { onOpenChange: (open: boolean) => void }) => {
  const channel = useCurrentChannel();
  const overlay = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay'), overlaySchema);
  return <BrowserSource subtle channelId={channel.id} url={overlay.data?.url} pending={overlay.isPending} guideTarget="music-source" onOpenChange={onOpenChange} />;
};

/** What plays and its controls and, for the broadcaster, where its video shows. `onSourceOpenChange` is for the guide, which gives way to that dialog. */
export const MusicPlayer = ({ state, onSourceOpenChange }: { state: MusicState; onSourceOpenChange?: (open: boolean) => void }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send, saveSettings, pending } = useMusicWrite();
  const { settings, queue: [current], hasPrevious, playerConnected, overlayConnected } = state;
  const { enabled, paused, separateSource, videoVisible } = settings;
  // With a source of its own, the overlay can be open and the music still have nowhere to play.
  const missing = !separateSource ? 'openOverlay' : overlayConnected ? 'addSource' : 'openSource';
  const source = separateSource ? t(playerConnected ? 'music.separate.connected' : 'music.separate.disconnected') : undefined;
  const playLabel = t(paused ? 'music.play' : 'music.pause');
  const PlayIcon = enabled && !paused ? Pause : Play;
  return (
    <Card aria-label={t('music.player.title')} className="min-w-0 gap-5">
      <div className="flex items-center gap-x-5 gap-y-3">
        {current
          ? <Song song={current} big detail={current.requestedBy ? t('music.requestedBy', { name: current.requestedBy }) : t('music.fromPlaylist')} />
          : (
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[22px] leading-tight font-semibold tracking-tight text-fg">{t(enabled ? 'music.player.nothing' : 'music.player.off')}</p>
              <p className="mt-1 mb-0 text-sm text-fg-muted">{t(!enabled ? 'music.player.offHint' : paused ? 'music.player.pausedHint' : 'music.player.nothingHint')}</p>
            </div>
          )}
        {(current || (enabled && (paused || hasPrevious))) && <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" className="size-11 p-0 text-fg [&_svg]:size-5 [&_svg]:fill-current" aria-label={t('music.previous')} title={t('music.previous')} disabled={!enabled || pending || !hasPrevious}
            onClick={() => void send('POST', ['player'], { action: 'previous' }, t('music.toast.previous'))}>
            <SkipBack aria-hidden />
          </Button>
          <Button
            variant="primary" className="size-12 rounded-full p-0 [&_svg]:size-5 [&_svg]:fill-current" aria-label={playLabel} title={playLabel} disabled={!enabled || pending}
            onClick={() => void send('POST', ['player'], { action: paused ? 'play' : 'pause' }, t(paused ? 'music.toast.playing' : 'music.toast.paused'))}
          >
            <PlayIcon aria-hidden />
          </Button>
          <Button variant="ghost" className="size-11 p-0 text-fg [&_svg]:size-5 [&_svg]:fill-current" aria-label={t('music.skip')} title={t('music.skip')} disabled={!enabled || pending || !current}
            onClick={() => void send('POST', ['player'], { action: 'skip' }, t('music.toast.skipped'))}>
            <SkipForward aria-hidden />
          </Button>
        </div>}
      </div>
      {onSourceOpenChange && <MusicVideo state={state} />}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-xs flex-[1_1_14rem]"><VolumeControl volume={settings.volume} /></div>
        {onSourceOpenChange && (
          <div className="flex items-center gap-2.5" title={t('music.video.visibleHint')}>
            <label htmlFor={`${id}-visible`} className="cursor-pointer text-sm text-fg-soft">{t('music.video.visible')}</label>
            <Toggle id={`${id}-visible`} aria-describedby={videoVisible ? undefined : `${id}-visible-hint`} checked={videoVisible} disabled={pending}
              onCheckedChange={(checked) => void saveSettings({ videoVisible: checked }, t('music.toast.saved'))} />
          </div>
        )}
      </div>
      {onSourceOpenChange && !videoVisible && <p id={`${id}-visible-hint`} className="-mt-3 mb-0 text-right text-xs text-fg-muted">{t('music.video.visibleHint')}</p>}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3.5">
        <ConnectionPill connected={playerConnected}>{source}</ConnectionPill>
        {onSourceOpenChange && <MusicSource onOpenChange={onSourceOpenChange} />}
        {enabled && !playerConnected && <p className="m-0 basis-full text-[13px] text-fg-muted">{t(`music.player.${missing}`)}</p>}
      </div>
    </Card>
  );
};
