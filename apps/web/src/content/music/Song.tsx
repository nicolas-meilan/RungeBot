import type { MusicSong } from '@runge-bot/contracts/music';
import { cn } from '../../ui/cn';

/** The title of a song, linked to YouTube, and who made it. */
export const Song = ({ song, detail, big = false, marked = false }: { song: MusicSong; detail?: string; big?: boolean; marked?: boolean }) => (
  <div className="min-w-0 flex-1">
    <a
      className={cn('no-underline hover:underline', marked ? 'text-accent' : 'text-fg', big ? 'line-clamp-2 text-[22px] leading-tight font-semibold tracking-tight' : 'block truncate text-sm font-medium')}
      href={`https://youtu.be/${song.trackId}`} target="_blank" rel="noreferrer" title={song.title}
    >
      {song.title}
    </a>
    <span className={cn('block truncate text-fg-muted', big ? 'mt-1 text-sm' : 'text-xs')}>{[song.artist, detail].filter(Boolean).join(' · ')}</span>
  </div>
);
