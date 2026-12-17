import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../..');

const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');

const readVersion = (manifest: string): string => (JSON.parse(read(manifest)) as { version: string }).version;

/** The package.json of every workspace (libs/*, apps/*). */
const workspaceManifests = ['libs', 'apps'].flatMap((folder) => (
  fs.readdirSync(path.join(ROOT, folder))
    .map((name) => `${folder}/${name}/package.json`)
    .filter((manifest) => fs.existsSync(path.join(ROOT, manifest)))
));

const filesIn = (folder: string, extension: string): string[] => fs.readdirSync(path.join(ROOT, folder))
  .filter((name) => name.endsWith(extension))
  .map((name) => `${folder}/${name}`);

/** RungeBot's versions written as numbers in a text: in a package's name, a release's tag, or a command. Not those of other tools. */
const writtenVersions = (text: string): string[] => [
  /\$version\s*=\s*['"]v?(\d+\.\d+\.\d+)/gi,
  /RungeBot(?:-(?:Setup|Portable|Store))?[-_]v?(\d+\.\d+\.\d+)/g,
  /RungeBot\/releases\/(?:download|tag)\/v(\d+\.\d+\.\d+)/g,
  /smoke:desktop\s+["']?v?(\d+\.\d+\.\d+)/g,
].flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1]!));

describe('package versions', () => {
  // The panel shows the root's version and local desktop builds take the one of apps/desktop.
  it('are the same in the root and in every workspace', () => {
    const version = readVersion('package.json');
    expect(workspaceManifests).toContain('apps/desktop/package.json');
    expect(workspaceManifests.filter((manifest) => readVersion(manifest) !== version)).toEqual([]);
  });

  it('is the one the README writes', () => {
    const written = writtenVersions(read('README.md'));
    expect(written.length).toBeGreaterThan(0);
    expect(new Set(written)).toEqual(new Set([readVersion('package.json')]));
  });

  // A number written there would be left behind by the next release.
  it('is never written in what builds and publishes the packages, which take it from package.json or the tag', () => {
    const desktop = JSON.parse(read('apps/desktop/package.json')) as { scripts: object; build: object };
    const sources = [
      ...[...filesIn('scripts', '.mjs'), ...filesIn('.github/workflows', '.yml')].map((file) => [file, read(file)] as const),
      ['package.json scripts', JSON.stringify((JSON.parse(read('package.json')) as { scripts: object }).scripts)] as const,
      ['apps/desktop/package.json', JSON.stringify([desktop.scripts, desktop.build])] as const,
    ];
    expect(sources.filter(([, text]) => writtenVersions(text).length > 0 || text.includes(readVersion('package.json'))).map(([file]) => file)).toEqual([]);
    const artifactNames = [...JSON.stringify(desktop.build).matchAll(/"artifactName":"([^"]*)"/g)].map((match) => match[1]!);
    expect(artifactNames.length).toBeGreaterThan(0);
    expect(artifactNames.filter((name) => !name.includes('${version}'))).toEqual([]);
  });
});
