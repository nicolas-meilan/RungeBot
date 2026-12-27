import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isSameSongAs, rankMatches, searchTextOf, type SongCandidate, type WantedSong } from '@runge-bot/core/services/music/songMatch';

/** What YouTube really answered for 104 songs, and the video a person agreed with. `yarn check:spotify` asks it again. */
const REAL = JSON.parse(readFileSync(path.join(__dirname, '../../fixtures/songMatches.json'), 'utf8')) as {
  song: WantedSong; videos: [title: string, artist: string, seconds: number][]; best: number;
}[];

const video = (title: string, artist: string, seconds = 200, trackId = title): SongCandidate => ({ trackId, title, artist, seconds });
const song = (title: string, artist = 'Radiohead', seconds = 200): WantedSong => ({ title, artists: artist.split(', '), seconds });
const best = (wanted: WantedSong, ...videos: SongCandidate[]) => rankMatches(wanted, videos)[0]?.trackId;

describe('rankMatches', () => {
  it.each(REAL.map((real) => [`${real.song.title} · ${real.song.artists.join(', ')}`, real] as const))('finds %s', (_name, { song: wanted, videos, best: index }) => {
    const found = rankMatches(wanted, videos.map(([title, artist, seconds], position) => ({ trackId: String(position), title, artist, seconds })))[0];
    expect(found && videos[Number(found.trackId)]).toEqual(videos[index]);
  });

  it('takes nothing from what is of another song', () => {
    REAL.forEach(({ song: wanted }, index) => {
      const others = REAL.filter((other, position) => position !== index && !other.song.title.toLowerCase().includes(wanted.title.toLowerCase())
        && !wanted.artists.some((artist) => other.song.artists.includes(artist)));
      const taken = others.flatMap(({ videos }) => videos).filter(([title, artist]) => isSameSongAs(wanted, { title, artist }));
      expect(taken, wanted.title).toEqual([]);
    });
  });

  it('prefers the artist, then who says it is official, and among them the closest length', () => {
    const creep = song('Creep', 'Radiohead', 239);
    const lyrics = video('Radiohead - Creep (Lyrics)', 'Lyrics4U', 239);
    const official = video('Radiohead - Creep (Official Audio)', 'A label', 240);
    const long = video('Radiohead - Creep (Official Video)', 'Radiohead', 300);
    const close = video('Creep', 'Radiohead - Topic', 236);
    expect(rankMatches(creep, [lyrics, official, long, close])).toEqual([close, long, official, lyrics]);
    // "Official" in the title of somebody else, with another length, says nothing.
    expect(best(creep, video('Radiohead - Creep [Official Video]', 'Monkey', 404), lyrics)).toBe(lyrics.trackId);
  });

  it.each([
    ['a live one', 'Radiohead - Creep (Live at Glastonbury)'], ['en vivo', 'Radiohead - Creep (En Vivo)'], ['a cover', 'Creep - Radiohead (cover by Somebody)'], ['a karaoke', 'Creep Radiohead KARAOKE'],
    ['a remix', 'Radiohead - Creep (Remix)'], ['an acoustic one', 'Radiohead - Creep (Acoustic)'], ['a faster one', 'Radiohead - Creep (sped up)'], ['a slower one', 'Radiohead - Creep (slowed + reverb)'],
    ['an 8D one', 'Radiohead - Creep (8D Audio)'], ['a demo', 'Radiohead - Creep (Demo)'], ['an instrumental', 'Radiohead - Creep (Instrumental)'], ['a tutorial', 'Creep Radiohead guitar tutorial'],
    ['a reaction', 'Radiohead - Creep REACTION'], ['another song', 'Radiohead - No Surprises'], ['somebody else', 'TLC - Creep'],
  ])('refuses %s', (_what, title) => {
    expect(best(song('Creep'), video(title, 'Somebody'))).toBeUndefined();
  });

  it('refuses a piece of it and a video of an hour', () => {
    expect(best(song('Creep'), video('Radiohead - Creep', 'Radiohead', 60), video('Radiohead - Creep', 'Radiohead', 3600))).toBeUndefined();
  });

  it('asks for the version that was asked for', () => {
    const live = video('Radiohead - Creep (Live)', 'Radiohead');
    const studio = video('Radiohead - Creep', 'Radiohead');
    expect(best(song('Creep - Live'), studio, live)).toBe(live.trackId);
    expect(best(song('Creep - Live'), studio)).toBeUndefined();
    expect(best(song('Live Forever', 'Oasis'), video('Oasis - Live Forever (Live)', 'Oasis'), video('Oasis - Live Forever', 'Oasis'))).toBe('Oasis - Live Forever');
    expect(best(song('Lightning Crashes', 'Live'), video('Live - Lightning Crashes', 'LiveVEVO'))).toBe('Live - Lightning Crashes');
  });

  it('reads the names however they are written', () => {
    for (const [wanted, title, channel] of [
      [song('Persiana Americana - Remasterizado 2007', 'Soda Stereo'), 'Soda Stereo - Persiana Americana (Official Video)', 'sodastereoVEVO'],
      [song('Corazón Espinado (feat. Maná)', 'Santana, Maná'), 'Santana - Corazon Espinado ft. Mana', 'SantanaVEVO'],
      [song('TiK ToK', 'Kesha'), 'Ke$ha - TiK ToK', 'KeshaVEVO'],
      [song('So What', 'P!nk'), 'Pink - So What', 'somebody'],
      [song('Don’t Stop', 'Foster The People'), "Foster the People - Don't Stop", 'fosterthepeopleVEVO'],
      [song('残酷な天使のテーゼ', '高橋洋子'), '高橋洋子「残酷な天使のテーゼ」', 'king record'],
      [song('???', 'Somebody'), '???', 'Somebody'],
    ] as const) expect(isSameSongAs(wanted, { title, artist: channel }), title).toBe(true);
  });
});

describe('searchTextOf', () => {
  it('leaves out what follows the title and most of the artists', () => {
    expect(searchTextOf(song('Bohemian Rhapsody - Remastered 2011', 'Queen'))).toBe('Bohemian Rhapsody Queen');
    expect(searchTextOf(song('Thrift Shop (feat. Wanz)', 'Macklemore & Ryan Lewis, Wanz, Another'))).toBe('Thrift Shop Macklemore & Ryan Lewis Wanz');
    expect(searchTextOf(song("(I Can't Get No) Satisfaction", 'The Rolling Stones'))).toBe('Satisfaction The Rolling Stones');
    expect(searchTextOf(song('a'.repeat(500)))).toHaveLength(200);
  });
});
