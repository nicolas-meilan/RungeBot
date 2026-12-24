import { ArrowUpToLine, MonitorPlay, Music, Pause, Play, Plus, SkipForward } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { musicPlaylistSchema, type MusicSong, type MusicState } from '@runge-bot/contracts/music';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Input, Label } from '../../ui/form';
import { ErrorMessage } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { Volume } from '../../ui/Volume';
import { channelPath, useChannelQuery } from '../resources';
import { useMusicWrite } from './useMusic';

/** Between the last move of the volume and saving it. */
const VOLUME_DELAY_MS = 300;

/** The title of a song, linked to YouTube, and who made it. */
const Song = ({ song, detail, big = false }: { song: MusicSong; detail?: string; big?: boolean }) => (
  <div className="min-w-0 flex-1">
    <a className={cn('block truncate text-fg no-underline hover:underline', big ? 'text-lg font-semibold' : 'text-sm font-medium')} href={`https://youtu.be/${song.trackId}`} target="_blank" rel="noreferrer" title={song.title}>{song.title}</a>
    <span className={cn('block truncate text-fg-muted', big ? 'text-sm' : 'text-xs')}>{[song.artist, detail].filter(Boolean).join(' · ')}</span>
  </div>
);

const SongList = ({ label, children }: { label: string; children: ReactNode }) => (
  <ol aria-label={label} className="m-0 flex max-h-96 list-none flex-col gap-1 overflow-y-auto p-0">{children}</ol>
);

const songRowClass = 'flex min-h-12 items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-raised/60';
const columnClass = 'flex min-w-0 flex-col gap-4 p-5 sm:p-6';

const ColumnTitle = ({ id, title, description }: { id: string; title: string; description: string }) => (
  <div>
    <h2 id={id} className="m-0 text-base font-semibold text-fg">{title}</h2>
    <p className="mt-1 mb-0 text-sm text-fg-muted">{description}</p>
  </div>
);

/** Adds a song by its link, or by its name when the channel has a key. */
const AddSong = ({ label, searches, guideTarget, onAdd }: { label: string; searches: boolean; guideTarget?: string; onAdd: (song: string) => Promise<boolean> }) => {
  const { t } = useTranslation();
  const id = useId();
  const [song, setSong] = useState('');
  const [pending, setPending] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    // What was refused stays written, to correct it.
    if (await onAdd(song.trim())) setSong('');
    setPending(false);
  };
  return (
    <form className="flex items-center gap-2" aria-label={label} data-first-create={guideTarget} onSubmit={(event) => void submit(event)}>
      <Label htmlFor={id} className="sr-only">{label}</Label>
      <Input id={id} maxLength={500} placeholder={t(searches ? 'music.songOrLink' : 'music.link')} value={song} onChange={(event) => setSong(event.target.value)} />
      <Button type="submit" disabled={pending || !song.trim()}><Plus aria-hidden />{t('music.add')}</Button>
    </form>
  );
};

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
  return <Volume id={id} label={t('music.volume', { volume: value })} value={value} onChange={change} />;
};

/** What plays, and its controls. */
export const NowPlaying = ({ state }: { state: MusicState }) => {
  const { t } = useTranslation();
  const { send, pending } = useMusicWrite();
  const { settings, queue: [current], playerConnected, overlayConnected } = state;
  const playing = settings.enabled && playerConnected && !settings.paused && !!current;
  // With a source of its own, the overlay can be open and the music still have nowhere to play.
  const missing = !settings.separateSource ? 'openOverlay' : overlayConnected ? 'addSource' : 'openSource';
  return (
    <section aria-labelledby="music-player-title" className="flex flex-col gap-4 p-5 sm:p-6">
      <h2 id="music-player-title" className="sr-only">{t('music.player.title')}</h2>
      {settings.enabled && !playerConnected && (
        <p role="status" className="m-0 flex items-start gap-2.5 rounded-lg border border-accent/30 bg-accent-soft/40 px-3.5 py-2.5 text-sm text-fg-soft">
          <MonitorPlay aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />{t(`music.player.${missing}`)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-[1_1_18rem] items-center gap-4">
          <span className={cn('grid size-14 shrink-0 place-items-center rounded-xl', playing ? 'bg-accent text-on-accent' : 'bg-accent-soft text-accent')}><Music aria-hidden className="size-6" /></span>
          {current
            ? <Song song={current} big detail={current.requestedBy ? t('music.requestedBy', { name: current.requestedBy }) : t('music.fromPlaylist')} />
            : <p className="m-0 text-sm text-fg-muted">{t(settings.enabled ? 'music.player.nothing' : 'music.player.off')}</p>}
        </div>
        <div className="flex gap-2">
          <Button
            variant="primary" disabled={!settings.enabled || pending}
            onClick={() => void send('POST', ['player'], { action: settings.paused ? 'play' : 'pause' }, t(settings.paused ? 'music.toast.playing' : 'music.toast.paused'))}
          >
            {settings.paused ? <Play aria-hidden /> : <Pause aria-hidden />}{t(settings.paused ? 'music.play' : 'music.pause')}
          </Button>
          <Button disabled={!settings.enabled || pending || !current} onClick={() => void send('POST', ['player'], { action: 'skip' }, t('music.toast.skipped'))}>
            <SkipForward aria-hidden />{t('music.skip')}
          </Button>
        </div>
        <div className="w-full sm:w-60"><VolumeControl volume={settings.volume} /></div>
      </div>
    </section>
  );
};

/** The songs that wait. */
export const Queue = ({ state, searches }: { state: MusicState; searches: boolean }) => {
  const { t } = useTranslation();
  const { send, pending } = useMusicWrite();
  const waiting = state.queue.slice(1);
  return (
    <section aria-labelledby="music-queue-title" className={columnClass}>
      <ColumnTitle id="music-queue-title" title={t('music.queue.title')} description={t('music.queue.description')} />
      <AddSong guideTarget="music-song" label={t('music.queue.add')} searches={searches} onAdd={(song) => send('POST', ['queue'], { song }, t('music.toast.queued'))} />
      {waiting.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('music.queue.empty')}</p>}
      {waiting.length > 0 && (
        <SongList label={t('music.queue.title')}>
          {waiting.map((item, index) => (
            <li key={item.id} className={songRowClass}>
              <span className="w-5 shrink-0 text-right text-xs text-fg-muted tabular-nums">{index + 1}</span>
              <Song song={item} detail={item.requestedBy ? t('music.requestedBy', { name: item.requestedBy }) : undefined} />
              {index > 0 && (
                <Button variant="ghost" size="iconSm" disabled={pending} aria-label={t('music.queue.promote', { title: item.title })} title={t('music.queue.promoteShort')}
                  onClick={() => void send('POST', ['queue', String(item.id), 'promote'], undefined, t('music.toast.promoted'))}>
                  <ArrowUpToLine aria-hidden />
                </Button>
              )}
              <ConfirmButton iconOnly modal label={t('music.queue.remove', { title: item.title })} question={t('music.queue.removeQuestion', { title: item.title })} pending={pending}
                onConfirm={() => void send('DELETE', ['queue', String(item.id)], undefined, t('music.toast.removed'))} />
            </li>
          ))}
        </SongList>
      )}
    </section>
  );
};

/** The songs that play when nobody asks for one. */
export const Playlist = ({ searches }: { searches: boolean }) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { send, pending } = useMusicWrite();
  const playlist = useChannelQuery(channel.id, 'music', channelPath(channel.id, 'music', 'playlist'), musicPlaylistSchema);
  return (
    <section aria-labelledby="music-playlist-title" className={columnClass}>
      <ColumnTitle id="music-playlist-title" title={t('music.playlist.title')} description={t('music.playlist.description')} />
      <AddSong label={t('music.playlist.add')} searches={searches} onAdd={(song) => send('POST', ['playlist'], { song }, t('music.toast.saved'))} />
      {playlist.isPending && <TableSkeleton rows={2} />}
      <ErrorMessage error={playlist.error} />
      {playlist.data?.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('music.playlist.empty')}</p>}
      {!!playlist.data?.length && (
        <SongList label={t('music.playlist.title')}>
          {playlist.data.map((song) => (
            <li key={song.id} className={songRowClass}>
              <Song song={song} />
              <ConfirmButton iconOnly modal label={t('music.playlist.remove', { title: song.title })} question={t('music.playlist.removeQuestion', { title: song.title })} pending={pending}
                onConfirm={() => void send('DELETE', ['playlist', String(song.id)], undefined, t('music.toast.removed'))} />
            </li>
          ))}
        </SongList>
      )}
    </section>
  );
};
