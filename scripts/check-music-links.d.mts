import type { HttpClient } from '@runge-bot/core/domain/http';
import type { MusicProvider } from '@runge-bot/core/services/music/providers';
import type { readSpotifyPlaylist, readSpotifyTrack } from '@runge-bot/core/services/music/spotify';

type Run = (http: HttpClient) => Promise<void>;
export function runCheck(http: HttpClient, run: Run, options?: { attempts?: number; wait?: () => Promise<void> }): Promise<{ outcome: 'ok' | 'unanswered' | 'changed'; reason?: string }>;
export function musicChecks(readers: {
  youtube: MusicProvider; readSpotifyTrack: typeof readSpotifyTrack; readSpotifyPlaylist: typeof readSpotifyPlaylist;
}): [name: string, run: Run][];
