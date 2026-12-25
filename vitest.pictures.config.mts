import { defineConfig } from 'vitest/config';
import base from './vitest.e2e.config.mts';

// `yarn docs:pictures`: takes the pictures of the guide in a real browser. Not a test: it writes them.
export default defineConfig({ ...base, test: { ...base.test, include: ['tests/pictures/**/*.pictures.ts'] } });
