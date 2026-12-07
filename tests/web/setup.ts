import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import i18n from '../../apps/web/src/i18n';
import { network } from './helpers';

// What Radix's select needs and happy-dom lacks: pointer capture and scrolling an option into view.
Object.assign(Element.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
  scrollIntoView: () => undefined,
});

beforeAll(() => network.listen({ onUnhandledFrame: 'error' }));
// Every test starts in English, with no language saved.
beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage('en');
});
afterEach(() => {
  // Vitest runs without globals, so Testing Library cannot unmount on its own.
  cleanup();
  network.resetHandlers();
});
afterAll(() => network.close());
