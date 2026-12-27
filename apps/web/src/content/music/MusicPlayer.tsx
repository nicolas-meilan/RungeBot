import { Download, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { musicPlaylistSchema, type MusicState } from '@runge-bot/contracts/music';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Toggle } from '../../ui/Switch';
import { Volume } from '../../ui/Volume';
import { saveFile } from '../exportArchive';
import { OverlaySource } from '../overlay/OverlaySource';
import { ConnectionPill } from '../overlay/ConnectionStatus';
import { channelPath, useChannelQuery } from '../resources';
import { useListen } from './listen';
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
      void send('POST', ['player'], { action: 'volume', volume: next }).then(() => setMoved(undefined));
    }, VOLUME_DELAY_MS);
  };
  return <Volume inline id={id} label={t('music.volume', { volume: value })} value={value} onChange={change} />;
};

/** Saves the playlist, alone, as an export file: Export & import adds its songs to a channel. Nothing without songs. */
const ExportPlaylist = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { data: playlist = [] } = useChannelQuery(channel.id, 'music', channelPath(channel.id, 'music', 'playlist'), musicPlaylistSchema);
  if (!playlist.length) return null;
  const save = () => {
    const songs = playlist.map(({ provider, trackId, title, artist }) => ({ provider, trackId, title, artist }));
    const data = { music: { commands: [], disabledShortcuts: [], playlist: songs } };
    saveFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'runge-bot-playlist.json');
  };
  return <div className="basis-full"><Button variant="ghost" size="sm" className="-ml-3" onClick={save}><Download aria-hidden />{t('music.playlist.export')}</Button></div>;
};

/** How long the page that plays may be missing (it loads again, it moves to another window) before this one takes the music. */
const TAKE_DELAY_MS = 1_000;

/** What plays and its controls and, for the broadcaster, where its video shows. `onSourceOpenChange` is for the guide, which gives way to that dialog. */
export const MusicPlayer = ({ state, onSourceOpenChange }: { state: MusicState; onSourceOpenChange?: (open: boolean) => void }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send, pending } = useMusicWrite();
  const { listen, pending: moving, here, setSlot } = useListen();
  const { settings, queue: [current], hasPrevious, playerConnected, overlayConnected, listening } = state;
  const { enabled, paused, separateSource } = settings;
  // The window that played it was closed: the music waits here, paused, for the person to go on.
  const orphan = !!onSourceOpenChange && !!current && enabled && listening && paused && !playerConnected && !here && !moving;
  const tried = useRef(false);
  useEffect(() => {
    if (!listening || playerConnected) tried.current = false;
    if (!orphan || tried.current) return undefined;
    const timer = window.setTimeout(() => {
      tried.current = true;
      void listen(true);
    }, TAKE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [orphan, listening, playerConnected, listen]);
  // With a source of its own, the overlay can be open and the music still have nowhere to play.
  const missing = !separateSource ? 'openOverlay' : overlayConnected ? 'addSource' : 'openSource';
  const source = listening ? t('music.listen.here') : separateSource ? t(playerConnected ? 'music.separate.connected' : 'music.separate.disconnected') : undefined;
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
            onClick={() => void send('POST', ['player'], { action: 'previous' })}>
            <SkipBack aria-hidden />
          </Button>
          <Button
            variant="primary" className="size-12 rounded-full p-0 [&_svg]:size-5 [&_svg]:fill-current" aria-label={playLabel} title={playLabel} disabled={!enabled || pending}
            onClick={() => void send('POST', ['player'], { action: paused ? 'play' : 'pause' })}
          >
            <PlayIcon aria-hidden />
          </Button>
          <Button variant="ghost" className="size-11 p-0 text-fg [&_svg]:size-5 [&_svg]:fill-current" aria-label={t('music.skip')} title={t('music.skip')} disabled={!enabled || pending || !current}
            onClick={() => void send('POST', ['player'], { action: 'skip' })}>
            <SkipForward aria-hidden />
          </Button>
        </div>}
      </div>
      {onSourceOpenChange && (listening
        ? <div ref={setSlot} className="grid aspect-video w-full place-items-center rounded-xl bg-black p-4 text-center text-sm text-white/70">{!current ? t('music.listen.nothing') : !here && playerConnected && t('music.listen.elsewhere')}</div>
        : <MusicVideo state={state} />)}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {onSourceOpenChange && (
          <div className="flex items-center gap-2.5" title={t('music.listen.hint')}>
            <Toggle id={`${id}-listen`} checked={listening} disabled={moving || (!enabled && !listening)} onCheckedChange={(on) => void listen(on)} />
            <label htmlFor={`${id}-listen`} className="cursor-pointer text-sm text-fg-soft">{t('music.listen.label')}</label>
          </div>
        )}
        <div className="min-w-0 max-w-xs flex-[1_1_12rem]"><VolumeControl volume={settings.volume} /></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3.5">
        <ConnectionPill connected={playerConnected || listening}>{source}</ConnectionPill>
        {onSourceOpenChange && !listening && <OverlaySource guideTarget="music-source" onOpenChange={onSourceOpenChange} />}
        {enabled && !playerConnected && !listening && <p className="m-0 basis-full text-[13px] text-fg-muted">{t(`music.player.${missing}`)}</p>}
        <ExportPlaylist />
      </div>
    </Card>
  );
};
