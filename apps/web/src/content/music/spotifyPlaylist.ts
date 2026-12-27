/** Spotify gives this many songs of a playlist at most, without saying how many it has. */
export const SPOTIFY_PLAYLIST_LIMIT = 100;

/** The ID of the playlist a Spotify link leads to. The links of songs go to the server as they are, like any other song. */
export const spotifyPlaylist = (text: string): string | undefined => (
  /^(?:(?:https?:\/\/)?(?:open|play|www)\.spotify\.com\/(?:[\w-]+\/)*playlist\/|spotify:(?:user:[^:]+:)?playlist:)([A-Za-z0-9]{22})(?![A-Za-z0-9])/i.exec(text.trim())?.[1]
);
