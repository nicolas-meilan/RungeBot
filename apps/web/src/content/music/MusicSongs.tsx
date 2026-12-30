import type { UseQueryResult } from '@tanstack/react-query';
import { ArrowUpToLine, AudioLines, ListMusic, Play } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_MUSIC_IMPORT, musicImportResultSchema, musicPlaylistSchema, type MusicImport, type MusicPlaylist, type MusicState } from '@runge-bot/contracts/music';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { cn } from '../../ui/cn';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Input } from '../../ui/form';
import { ErrorMessage } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { Toggle } from '../../ui/Switch';
import { useToast } from '../../ui/Toast';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';
import { MUSIC_COMMAND } from './music';
import { Song } from './Song';
import { SPOTIFY_PLAYLIST_LIMIT, spotifyPlaylist } from './spotifyPlaylist';
import { useMusicWrite } from './useMusic';
import { readYoutubePlaylist, YOUTUBE_PLAYLIST_LIMIT, youtubePlaylist } from './youtubePlaylist';

/** The playlist of a link: `whole` when it is imported at once, and otherwise only offered. */
const playlistOf = (text: string) => {
  const id = spotifyPlaylist(text);
  if (id) return { from: 'spotify' as const, id, whole: true };
  const playlist = youtubePlaylist(text);
  return playlist && { from: 'youtube' as const, ...playlist };
};

/**
 * Brings a whole playlist to the channel's. YouTube's player says the videos of its own here, and the server reads each one, and
 * the playlists that player refuses or does not give whole. The ones of Spotify are read by the server, which looks for each song on YouTube.
 */
const useImportPlaylist = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { showToast } = useToast();
  const { failed } = useResultToast();
  const write = useChannelWrite(channel.id, 'music', musicImportResultSchema);
  /** Whether it went well, so the link can go. */
  return async ({ from, id }: { from: 'youtube' | 'spotify'; id: string }): Promise<boolean> => {
    let body: MusicImport = { spotifyPlaylistId: id };
    let max = from === 'spotify' ? SPOTIFY_PLAYLIST_LIMIT : MAX_MUSIC_IMPORT;
    /** The first songs of a long one, for when the server cannot read it whole. */
    let first: MusicImport | undefined;
    if (from === 'youtube') {
      try {
        const trackIds = await readYoutubePlaylist(id);
        const read: MusicImport = { provider: 'youtube', trackIds };
        const isWhole = trackIds.length > 0 && trackIds.length < YOUTUBE_PLAYLIST_LIMIT;
        body = isWhole ? read : { provider: 'youtube', playlistId: id };
        if (trackIds.length && !isWhole) first = read;
      } catch {
        showToast({ tone: 'error', title: t('music.import.unreachable') });
        return false;
      }
    }
    try {
      const send = (songs: MusicImport) => write.mutateAsync({ path: channelPath(channel.id, 'music', 'playlist', 'import'), method: 'POST', body: songs });
      const result = await send(body).catch((error: unknown) => {
        if (!first) throw error;
        max = YOUTUBE_PLAYLIST_LIMIT;
        return send(first);
      });
      const total = result.added + result.repeated + result.unplayable + result.noRoom + result.failed;
      const parts = [
        from === 'spotify' ? t('music.import.found', { count: total, added: result.added }) : t('music.import.added', { count: result.added }),
        // How many were not found on YouTube is already in the "15 of 20".
        ...(['repeated', 'unplayable', 'noRoom', 'failed'] as const).flatMap((kind) => (result[kind] && !(from === 'spotify' && kind === 'unplayable') ? [t(`music.import.${kind}`, { count: result[kind] })] : [])),
        ...(total >= max ? [t(from === 'spotify' ? 'music.import.limitSpotify' : 'music.import.limit', { max })] : []),
      ];
      showToast({ tone: result.added || !(result.noRoom || result.failed) ? 'success' : 'error', title: parts.join(' ') });
      return true;
    } catch (error) {
      failed(error);
      return false;
    }
  };
};

/**
 * One field for both lists: a name or a link. Enter adds it to the queue. The link of a playlist
 * imports it, and the link of a video inside one lets the person choose.
 */
const AddSong = () => {
  const { t } = useTranslation();
  const { send } = useMusicWrite();
  const [song, setSong] = useState('');
  const [pending, setPending] = useState(false);
  const [importing, setImporting] = useState(false);
  const importPlaylist = useImportPlaylist();
  const playlist = playlistOf(song);
  const add = async (list: 'queue' | 'playlist') => {
    setPending(true);
    // What was refused stays written, to correct it.
    if (await send('POST', [list], { song: song.trim() }, t(list === 'queue' ? 'music.toast.queued' : 'music.toast.listed'))) setSong('');
    setPending(false);
  };
  const importWhole = async (list: NonNullable<ReturnType<typeof playlistOf>>) => {
    setPending(true);
    setImporting(true);
    if (await importPlaylist(list)) setSong('');
    setImporting(false);
    setPending(false);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void (playlist?.whole ? importWhole(playlist) : add('queue'));
  };
  const label = t('music.songOrLink');
  const disabled = pending || !song.trim();
  return (
    <form className="flex flex-wrap gap-2" data-first-create="music-song" onSubmit={submit}>
      <Input className="basis-full" maxLength={500} aria-label={label} placeholder={label} readOnly={pending} value={song} onChange={(event) => setSong(event.target.value)} />
      {playlist?.whole
        ? <Button type="submit" className="flex-1" disabled={disabled}>{t(importing ? 'music.import.pending' : 'music.import.action')}</Button>
        : (
          <>
            <Button type="submit" className="flex-1" disabled={disabled}>{t('music.queue.add')}</Button>
            <Button className="flex-1" disabled={disabled} onClick={() => void add('playlist')}>{t('music.playlist.add')}</Button>
            {playlist && <Button className="basis-full" disabled={disabled} onClick={() => void importWhole(playlist)}>{t(importing ? 'music.import.pending' : 'music.import.whole')}</Button>}
          </>
        )}
    </form>
  );
};

const tileClass = 'grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-xs font-semibold text-accent tabular-nums';
const headingClass = 'm-0 text-[13px] font-semibold text-fg-muted';

const SongRow = ({ tile, children }: { tile: ReactNode; children: ReactNode }) => (
  <li className="flex items-center gap-3 py-2"><span aria-hidden className={tileClass}>{tile}</span>{children}</li>
);

/** The songs that wait, with the number the commands of the chat use. */
const Queue = ({ state }: { state: MusicState }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send, pending } = useMusicWrite();
  const waiting = state.queue.slice(1);
  return (
    <section aria-labelledby={id}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 id={id} className={headingClass}>{t('music.queue.title')}</h2>
        {waiting.length > 1 && <ConfirmButton modal label={t('music.queue.clear')} question={t('music.queue.clearQuestion', { count: waiting.length })} pending={pending}
          onConfirm={() => void send('DELETE', ['queue'])}>{t('music.clear')}</ConfirmButton>}
      </div>
      {waiting.length === 0 && <p className="mt-2 mb-0 text-sm text-fg-muted">{t('music.queue.empty')}</p>}
      <ol className="m-0 list-none p-0">
        {waiting.map((item, index) => (
          <SongRow key={item.id} tile={index + 1}>
            <Song song={item} detail={item.requestedBy ? t('music.requestedBy', { name: item.requestedBy }) : t('music.fromPlaylist')} />
            {index > 0 && (
              <Button variant="ghost" size="iconSm" disabled={pending} aria-label={t('music.queue.promote', { title: item.title })} title={t('music.queue.promoteShort')}
                onClick={() => void send('POST', ['queue', String(item.id), 'promote'])}>
                <ArrowUpToLine aria-hidden />
              </Button>
            )}
            <ConfirmButton iconOnly modal label={t('music.queue.remove', { title: item.title })} question={t('music.queue.removeQuestion', { title: item.title })} pending={pending}
              onConfirm={() => void send('DELETE', ['queue', String(item.id)])} />
          </SongRow>
        ))}
      </ol>
    </section>
  );
};

/** The songs that play when nobody asks for one. Only the broadcaster turns that on or off. */
const Playlist = ({ state, playlist, isBroadcaster }: { state: MusicState; playlist: UseQueryResult<MusicPlaylist>; isBroadcaster: boolean }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send, saveSettings, pending } = useMusicWrite();
  const { settings: { enabled, playlistEnabled }, queue: [current] } = state;
  const songs = playlist.data?.length ?? 0;
  return (
    <section aria-labelledby={id}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 id={id} className={headingClass}>{t('music.playlist.title')}</h2>
        <div className="flex items-center gap-3">
          {isBroadcaster && <Toggle aria-label={t('music.playlist.enabled')} checked={playlistEnabled} disabled={pending} onCheckedChange={(checked) => void saveSettings({ playlistEnabled: checked })} />}
          {songs > 1 && <ConfirmButton modal label={t('music.playlist.clear')} question={t('music.playlist.clearQuestion', { count: songs })} pending={pending}
            onConfirm={() => void send('DELETE', ['playlist'])}>{t('music.clear')}</ConfirmButton>}
        </div>
      </div>
      {playlist.isPending && <TableSkeleton rows={2} />}
      <ErrorMessage error={playlist.error} />
      {playlist.data?.length === 0 && <p className="mt-2 mb-0 text-sm text-fg-muted">{t('music.playlist.empty')}</p>}
      <ul className={cn('m-0 list-none p-0', !playlistEnabled && 'opacity-60')}>
        {playlist.data?.map((song) => {
          const plays = !!current && current.provider === song.provider && current.trackId === song.trackId;
          return (
            <li key={song.id} aria-current={plays || undefined} className={cn('flex items-center gap-3 py-2', plays && '-mx-2 rounded-lg bg-accent-soft/60 px-2')}>
              {plays
                ? <span role="img" aria-label={t('music.playlist.playing')} title={t('music.playlist.playing')} className={cn(tileClass, 'bg-accent text-on-accent')}><AudioLines aria-hidden className="size-4" /></span>
                : (
                  <button type="button" className={cn(tileClass, 'cursor-pointer border-0 transition-colors hover:bg-accent hover:text-on-accent disabled:pointer-events-none')} disabled={pending || !enabled}
                    aria-label={t('music.playlist.play', { title: song.title })} title={t('music.playlist.playShort')}
                    onClick={() => void send('POST', ['playlist', String(song.id), 'play'])}>
                    <Play aria-hidden className="size-4 fill-current" />
                  </button>
                )}
              <Song song={song} marked={plays} />
              <ConfirmButton iconOnly modal label={t('music.playlist.remove', { title: song.title })} question={t('music.playlist.removeQuestion', { title: song.title })} pending={pending}
              onConfirm={() => void send('DELETE', ['playlist', String(song.id)])} />
            </li>
          );
        })}
      </ul>
    </section>
  );
};

/** What waits and what plays when nothing does, with one field to add to either. With nothing in them, only how a song gets there. */
export const MusicSongs = ({ state, isBroadcaster }: { state: MusicState; isBroadcaster: boolean }) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const playlist = useChannelQuery(channel.id, 'music', channelPath(channel.id, 'music', 'playlist'), musicPlaylistSchema);
  const isEmpty = state.queue.length <= 1 && playlist.data?.length === 0;
  const request = state.shortcuts.some(({ name, enabled }) => name === 'sr' && enabled) ? '!sr' : `${MUSIC_COMMAND} request`;
  return (
    <Card className={cn('relative min-w-0', isBroadcaster && '@min-[820px]:p-0')}>
      {/* Beside the player it is as tall as it: its lists scroll inside, and neither card has a gap. */}
      <div className={cn('flex flex-col gap-6', isBroadcaster && '@min-[820px]:absolute @min-[820px]:inset-0 @min-[820px]:p-6')}>
        {/* The same element with and without songs: the field keeps what is being written in it. */}
        <div className={isEmpty ? 'flex flex-1 flex-col justify-center gap-5' : undefined}>
          {isEmpty && (
            <div className="flex flex-col items-center gap-2 text-center">
              <span aria-hidden className="mb-1 grid size-12 place-items-center rounded-xl bg-accent-soft text-accent"><ListMusic className="size-6" /></span>
              <h2 className="m-0 text-[15px] font-semibold text-fg">{t('music.empty.title')}</h2>
              <p className="m-0 max-w-xs text-sm text-fg-muted">{t('music.empty.text')}</p>
            </div>
          )}
          <AddSong />
          {isEmpty && (
            <div className="flex flex-col items-center gap-2 text-center">
              <p className="m-0 text-sm text-fg-muted">{t('music.empty.chat')}</p>
              <code className="max-w-full rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[13px] leading-5 [overflow-wrap:anywhere] text-accent">{t('music.empty.example', { command: request })}</code>
            </div>
          )}
        </div>
        {!isEmpty && (
          <div className={cn('-mx-3 flex max-h-[36rem] min-h-0 flex-col gap-6 overflow-y-auto px-3', isBroadcaster && '@min-[820px]:max-h-none')}>
            <Queue state={state} />
            <Playlist state={state} playlist={playlist} isBroadcaster={isBroadcaster} />
          </div>
        )}
      </div>
    </Card>
  );
};
