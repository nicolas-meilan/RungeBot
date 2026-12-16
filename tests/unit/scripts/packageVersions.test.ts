import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../..');

const readVersion = (manifest: string): string => (
  (JSON.parse(fs.readFileSync(path.join(ROOT, manifest), 'utf8')) as { version: string }).version
);

/** The package.json of every workspace (libs/*, apps/*). */
const workspaceManifests = ['libs', 'apps'].flatMap((folder) => (
  fs.readdirSync(path.join(ROOT, folder))
    .map((name) => `${folder}/${name}/package.json`)
    .filter((manifest) => fs.existsSync(path.join(ROOT, manifest)))
));

describe('package versions', () => {
  // The panel shows the root's version and local desktop builds take the one of apps/desktop.
  it('are the same in the root and in every workspace', () => {
    const version = readVersion('package.json');
    expect(workspaceManifests).toContain('apps/desktop/package.json');
    expect(workspaceManifests.filter((manifest) => readVersion(manifest) !== version)).toEqual([]);
  });
});
