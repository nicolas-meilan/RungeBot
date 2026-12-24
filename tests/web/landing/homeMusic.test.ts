import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '../../../apps/web/src/i18n/en';
import { es } from '../../../apps/web/src/i18n/es';

/** The landing's texts are read as source: they import the panel's about info through an alias only Astro knows. */
const texts = (language: 'en' | 'es') => readFileSync(path.resolve(process.cwd(), `apps/landing/src/i18n/${language}.ts`), 'utf8');

describe('the Music page the home shows', () => {
  it.each([['en', en], ['es', es]] as const)('has the words of the panel in %s', (language, { music }) => {
    const landing = texts(language);
    expect(landing).toContain(`page: '${music.title}',`);
    expect(landing).toContain(`fromPlaylist: '${music.fromPlaylist}',`);
    expect(landing).toContain(`requestedBy: '${music.requestedBy.replace('{{name}}', '{name}')}',`);
    expect(landing).toContain(`queueTitle: '${music.queue.title}',`);
    expect(landing).toContain(`playlistTitle: '${music.playlist.title}',`);
    expect(landing).toContain(`videoHere: '${music.video.here}',`);
  });
});
