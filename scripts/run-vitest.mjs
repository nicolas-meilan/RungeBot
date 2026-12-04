import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// On Windows, a cwd of c: instead of C: makes Vitest load itself twice and every test fails.
process.chdir(realpathSync.native(process.cwd()));

const require = createRequire(path.join(process.cwd(), 'package.json'));
const vitestDirectory = path.dirname(require.resolve('vitest/package.json'));
await import(pathToFileURL(path.join(vitestDirectory, 'vitest.mjs')).href);
