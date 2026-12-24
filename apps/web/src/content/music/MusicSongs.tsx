import type { UseQueryResult } from '@tanstack/react-query';
import { ArrowUpToLine, ListMusic, Music } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { musicPlaylistSchema, type MusicPlaylist, type MusicState } from '@runge-bot/contracts/music';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { cn } from '../../ui/cn';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Input } from '../../ui/form';
import { ErrorMessage } from '../../ui/messages';
import { TableSkeleton } from '../../ui/Skeleton';
import { Toggle } from '../../ui/Switch';
import { channelPath, useChannelQuery } from '../resources';
import { MUSIC_COMMAND } from './music';
import { Song } from './Song';
import { useMusicWrite } from './useMusic';

/** One field for both lists: a link, or a name when the channel has a key. Enter adds it to the queue. */
const AddSong = ({ searches }: { searches: boolean }) => {
  const { t } = useTranslation();
  const { send } = useMusicWrite();
  const [song, setSong] = useState('');
  const [pending, setPending] = useState(false);
  const add = async (list: 'queue' | 'playlist') => {
    setPending(true);
    // What was refused stays written, to correct it.
    if (await send('POST', [list], { song: song.trim() }, t(list === 'queue' ? 'music.toast.queued' : 'music.toast.listed'))) setSong('');
    setPending(false);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void add('queue');
  };
  const label = t(searches ? 'music.songOrLink' : 'music.link');
  const disabled = pending || !song.trim();
  return (
    <form className="flex flex-wrap gap-2" data-first-create="music-song" onSubmit={submit}>
      <Input className="basis-full" maxLength={500} aria-label={label} placeholder={label} value={song} onChange={(event) => setSong(event.target.value)} />
      <Button type="submit" className="flex-1" disabled={disabled}>{t('music.queue.add')}</Button>
      <Button className="flex-1" disabled={disabled} onClick={() => void add('playlist')}>{t('music.playlist.add')}</Button>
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
      <h2 id={id} className={headingClass}>{t('music.queue.title')}</h2>
      {waiting.length === 0 && <p className="mt-2 mb-0 text-sm text-fg-muted">{t('music.queue.empty')}</p>}
      <ol className="m-0 list-none p-0">
        {waiting.map((item, index) => (
          <SongRow key={item.id} tile={index + 1}>
            <Song song={item} detail={item.requestedBy ? t('music.requestedBy', { name: item.requestedBy }) : undefined} />
            {index > 0 && (
              <Button variant="ghost" size="iconSm" disabled={pending} aria-label={t('music.queue.promote', { title: item.title })} title={t('music.queue.promoteShort')}
                onClick={() => void send('POST', ['queue', String(item.id), 'promote'], undefined, t('music.toast.promoted'))}>
                <ArrowUpToLine aria-hidden />
              </Button>
            )}
            <ConfirmButton iconOnly modal label={t('music.queue.remove', { title: item.title })} question={t('music.queue.removeQuestion', { title: item.title })} pending={pending}
              onConfirm={() => void send('DELETE', ['queue', String(item.id)], undefined, t('music.toast.removed'))} />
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
  const { playlistEnabled } = state.settings;
  return (
    <section aria-labelledby={id}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 id={id} className={headingClass}>{t('music.playlist.title')}</h2>
        {isBroadcaster && <Toggle aria-label={t('music.playlist.enabled')} checked={playlistEnabled} disabled={pending} onCheckedChange={(checked) => void saveSettings({ playlistEnabled: checked }, t('music.toast.saved'))} />}
      </div>
      {playlist.isPending && <TableSkeleton rows={2} />}
      <ErrorMessage error={playlist.error} />
      {playlist.data?.length === 0 && <p className="mt-2 mb-0 text-sm text-fg-muted">{t('music.playlist.empty')}</p>}
      <ul className={cn('m-0 list-none p-0', !playlistEnabled && 'opacity-60')}>
        {playlist.data?.map((song) => (
          <SongRow key={song.id} tile={<Music className="size-4" />}>
            <Song song={song} />
            <ConfirmButton iconOnly modal label={t('music.playlist.remove', { title: song.title })} question={t('music.playlist.removeQuestion', { title: song.title })} pending={pending}
              onConfirm={() => void send('DELETE', ['playlist', String(song.id)], undefined, t('music.toast.removed'))} />
          </SongRow>
        ))}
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
          <AddSong searches={state.providers.some((provider) => provider.hasKey)} />
          {isEmpty && (
            <div className="flex flex-col items-center gap-2 text-center">
              <p className="m-0 text-sm text-fg-muted">{t('music.empty.chat')}</p>
              <code className="max-w-full rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[13px] leading-5 [overflow-wrap:anywhere] text-accent">{t('music.empty.example', { command: request })}</code>
            </div>
          )}
        </div>
        {!isEmpty && (
          <div className={cn('-mr-3 flex max-h-[36rem] min-h-0 flex-col gap-6 overflow-y-auto pr-3', isBroadcaster && '@min-[820px]:max-h-none')}>
            <Queue state={state} />
            <Playlist state={state} playlist={playlist} isBroadcaster={isBroadcaster} />
          </div>
        )}
      </div>
    </Card>
  );
};
