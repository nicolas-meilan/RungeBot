/** A song known by its title, artists, and length, to be found in a provider. */
export interface WantedSong {
  title: string;
  /** The main one first. */
  artists: string[];
  seconds?: number | undefined;
}

/** A video that may be that song. */
export interface SongCandidate {
  trackId: string;
  title: string;
  /** Who uploaded it. */
  artist: string;
  seconds?: number | undefined;
}

/** What makes another version of a song: both sides have it, or neither. */
const VERSIONS: readonly RegExp[] = [
  /^(?:live|vivo|directo|unplugged|concert|concierto|tour)$/, /^(?:cover|covers|tribute|tributo)$/, /^(?:karaoke|instrumental|backing)$/,
  /^(?:remix|rmx|mashup|bootleg|nightcore)$/, /^(?:acoustic|acustico|acustica)$/, /^(?:sped|speed)$/, /^(?:slowed|reverb)$/, /^8d$/,
  /^(?:alternate|alternative|demo|rehearsal|outtake|ensayo)$/,
];
/** Videos about a song, not the song. */
const NOT_A_SONG = /^(?:reaction|reaccion|tutorial|lesson|teaser|trailer|loop|hour|hours|hora|horas|cifra|tab|tabs|drumless|parody|parodia)$/;
/** Words that people write or not. */
const OPTIONAL = new Set(['the', 'and', 'y', 'n']);
/** A video shorter than this part of the song is a piece of it, and one longer than this many times has more than it. */
const SHORTEST = 0.5;
const LONGEST = 2.5;
/** Anybody can write "official" in a title: it is believed when the length is about the same. */
const CLOSE_SECONDS = 60;

const MAX_SEARCH_LENGTH = 200;

const wordsOf = (text: string): string[] => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/['’`´]/g, '').replace(/(?<=\p{L})\$|\$(?=\p{L})/gu, 's').replace(/(?<=\p{L})!(?=\p{L})/gu, 'i')
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((word) => (word === 'part' || word === 'parte' ? 'pt' : word));

const needed = (words: string[]): string[] => {
  const kept = words.filter((word) => !OPTIONAL.has(word));
  return kept.length ? kept : words;
};

/** The title without what follows it: "- 2011 Remaster", "(feat. Somebody)". */
const nameOf = (title: string): string => {
  const [start = title] = title.split(/\s[-–—]\s/);
  const name = start.replace(/\s*[([][^)\]]*[)\]]/g, ' ').trim();
  return wordsOf(name).length ? name : start;
};

/** What to write in the search of a provider. */
export const searchTextOf = ({ title, artists }: WantedSong): string => `${nameOf(title)} ${artists.slice(0, 2).join(' ')}`.slice(0, MAX_SEARCH_LENGTH);

/** Whether the artist is who uploaded it: "Radiohead", "RadioheadVEVO", "Queen Official", "The Killers - Topic". */
const isChannelOf = (channel: string, artist: string): boolean => {
  const name = needed(wordsOf(artist)).join('');
  const own = needed(wordsOf(channel)).join('');
  return !!name && (own === name || (own.startsWith(name) && /^(?:vevo|official|oficial|topic|tv|music|band|channel|musicofficial|officialmusic|officialvevo)$/.test(own.slice(name.length))));
};

/** Whether a video is that song: its title, one of its artists, and the same version. Not its length. */
export const isSameSongAs = (wanted: WantedSong, { title, artist }: Pick<SongCandidate, 'title' | 'artist'>): boolean => {
  const videoWords = wordsOf(title);
  const titleWords = new Set(videoWords);
  const name = needed(wordsOf(nameOf(wanted.title)));
  // A title of symbols only ("???") has no words to compare.
  if (name.length ? !name.every((word) => titleWords.has(word)) : !title.includes(wanted.title)) return false;
  const all = new Set([...titleWords, ...wordsOf(artist)]);
  if (!wanted.artists.some((one) => isChannelOf(artist, one) || (wordsOf(one).length > 0 && needed(wordsOf(one)).every((word) => all.has(word))))) return false;
  const wantedWords = wordsOf(wanted.title);
  const artistWords = wanted.artists.flatMap(wordsOf);
  if (videoWords.some((word) => NOT_A_SONG.test(word) && !wantedWords.includes(word) && !artistWords.includes(word))) return false;
  // Counted, because "Live Forever (Live)" is another version of "Live Forever", and "Live" is also a band.
  return VERSIONS.every((version) => {
    const count = (words: string[]): number => words.filter((word) => version.test(word)).length;
    const asked = count(wantedWords);
    return count(videoWords) <= asked + count(artistWords) && (asked === 0 || count(videoWords) > 0);
  });
};

/**
 * The videos that are that song, best first: the ones of the artist's own channel, then the ones that say they are official,
 * then the rest; among equals, the one whose length is the closest to the song's.
 */
export const rankMatches = (wanted: WantedSong, candidates: readonly SongCandidate[]): SongCandidate[] => {
  const difference = ({ seconds }: SongCandidate): number => (seconds && wanted.seconds ? Math.abs(seconds - wanted.seconds) : 0);
  const official = (candidate: SongCandidate): number => {
    if (wanted.artists.some((one) => isChannelOf(candidate.artist, one))) return 2;
    return /\b(?:official|oficial)\b/i.test(candidate.title) && difference(candidate) <= CLOSE_SECONDS ? 1 : 0;
  };
  const fits = ({ seconds }: SongCandidate): boolean => (
    !seconds || !wanted.seconds || (seconds >= wanted.seconds * SHORTEST && seconds <= wanted.seconds * LONGEST)
  );
  return candidates.filter((candidate) => fits(candidate) && isSameSongAs(wanted, candidate))
    .map((candidate) => ({ candidate, official: official(candidate), difference: difference(candidate) }))
    .sort((a, b) => b.official - a.official || a.difference - b.difference)
    .map(({ candidate }) => candidate);
};
